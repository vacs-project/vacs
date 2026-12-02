use crate::app::state::signaling::AppStateSignalingExt;
use crate::app::state::webrtc::AppStateWebrtcExt;
use crate::app::state::{AppState, AppStateInner};
use crate::audio::source_type::{SourceType, load_ring_clip};
use crate::audio::{AudioConfig, PlaybackDeviceType, RingSoundType};
use crate::error::{Error, FrontendError};
use parking_lot::RwLock;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{broadcast, mpsc};
use vacs_audio::EncodedAudioFrame;
use vacs_audio::backend::AudioBackend;
use vacs_audio::device::{AudioBackendExt, DeviceType, Fallback, StreamDevice};
use vacs_audio::error::AudioError;
use vacs_audio::sources::opus::OpusSource;
use vacs_audio::sources::wav::WavClip;
use vacs_audio::sources::{AudioSource, AudioSourceId};
use vacs_audio::stream::capture::{CaptureStream, InputLevel};
use vacs_audio::stream::playback::PlaybackStream;
use vacs_signaling::protocol::ws::shared::CallErrorReason;

const AUDIO_STREAM_ERROR_CHANNEL_SIZE: usize = 32;

const RESTART_COOLDOWN: Duration = Duration::from_secs(2);

type SourceMap = HashMap<SourceType, AudioSourceId>;
type RingClipMap = HashMap<RingSoundType, WavClip>;

/// Why a stream is started, which decides whether it may move to another device when the
/// configured one fails to start.
#[derive(Clone, Copy, Debug)]
pub enum StreamStart {
    /// Startup or an implicit attach: another device keeps the app usable.
    Automatic,
    /// The user picked the device: a failure is reported so the selection can be rolled back.
    UserSelection,
    /// Rebuilding a stream after a runtime error, started at the given time.
    Restart(Instant),
}

impl StreamStart {
    fn restarted_at(self) -> Option<Instant> {
        match self {
            StreamStart::Restart(at) => Some(at),
            StreamStart::Automatic | StreamStart::UserSelection => None,
        }
    }

    fn fallback(self) -> Fallback {
        match self {
            StreamStart::UserSelection => Fallback::Never,
            StreamStart::Automatic | StreamStart::Restart(_) => Fallback::Allowed,
        }
    }
}

pub struct AudioManager {
    backend: Arc<dyn AudioBackend>,
    output: PlaybackStream,
    speaker: Option<PlaybackStream>,
    input: Option<CaptureStream>,
    output_source_ids: SourceMap,
    speaker_source_ids: SourceMap,
    call_output_source_ids: HashSet<AudioSourceId>,
    /// Number of frontends currently showing the shared input level meter; the meter is
    /// only detached once the last one releases it.
    level_meter_users: usize,
    // Decoded once, so stream rebuilds (device switches, recovery) never touch the disk.
    ring_clips: RingClipMap,
    pending_errors: Vec<FrontendError>,
}

pub type AudioManagerHandle = Arc<RwLock<AudioManager>>;

impl AudioManager {
    pub fn new(
        backend: Arc<dyn AudioBackend>,
        app: AppHandle,
        audio_config: &AudioConfig,
    ) -> Result<Self, Error> {
        let mut ring_clips = RingClipMap::new();
        for ring_type in [RingSoundType::Ring, RingSoundType::PriorityRing] {
            if let Some(path) = audio_config.ring_sound(ring_type) {
                match load_ring_clip(path) {
                    Ok(clip) => {
                        ring_clips.insert(ring_type, clip);
                    }
                    Err(err) => {
                        log::warn!("Using the built-in chime for {ring_type:?}: {err}");
                    }
                }
            }
        }

        let mut pending_errors = Vec::new();

        let (output, output_source_ids, is_fallback) = Self::create_playback_stream(
            &*backend,
            app.clone(),
            (
                audio_config.output_device_id.as_deref(),
                audio_config.output_device_name.as_deref(),
            ),
            audio_config,
            &ring_clips,
            StreamStart::Automatic,
            PlaybackDeviceType::Output,
        )?;
        if is_fallback {
            pending_errors.push(device_fallback_error(PlaybackDeviceType::Output));
        }

        let (speaker, speaker_source_ids) = if audio_config.speaker_enabled {
            match Self::create_playback_stream(
                &*backend,
                app,
                (
                    audio_config.speaker_device_id.as_deref(),
                    audio_config.speaker_device_name.as_deref(),
                ),
                audio_config,
                &ring_clips,
                StreamStart::Automatic,
                PlaybackDeviceType::Speaker,
            ) {
                Ok((speaker, speaker_source_ids, is_fallback)) => {
                    if is_fallback {
                        pending_errors.push(device_fallback_error(PlaybackDeviceType::Speaker));
                    }
                    (Some(speaker), speaker_source_ids)
                }
                Err(err) => {
                    log::warn!(
                        "Failed to start speaker device, disabling it for this session: {err:?}"
                    );
                    pending_errors.push(speaker_disabled_error());
                    (None, HashMap::new())
                }
            }
        } else {
            (None, HashMap::new())
        };

        Ok(Self {
            backend,
            output,
            input: None,
            speaker,
            output_source_ids,
            speaker_source_ids,
            call_output_source_ids: HashSet::new(),
            level_meter_users: 0,
            ring_clips,
            pending_errors,
        })
    }

    pub fn take_pending_errors(&mut self) -> Vec<FrontendError> {
        std::mem::take(&mut self.pending_errors)
    }

    /// Runs without the speaker stream until a speaker device is selected again or the app
    /// restarts, so its sounds play on the output device. The config is left untouched.
    fn disable_speaker(&mut self) {
        self.speaker = None;
        self.speaker_source_ids = HashMap::new();
    }

    pub fn has_ring_clip(&self, ring_type: RingSoundType) -> bool {
        self.ring_clips.contains_key(&ring_type)
    }

    /// Returns the audio backend all streams are opened on.
    pub fn backend(&self) -> Arc<dyn AudioBackend> {
        self.backend.clone()
    }

    pub fn output_device_name(&self) -> String {
        self.output.device_name()
    }

    pub fn speaker_device_name(&self) -> Option<String> {
        self.speaker.as_ref().map(|s| s.device_name())
    }

    pub fn switch_playback_device(
        &mut self,
        app: AppHandle,
        audio_config: &AudioConfig,
        device_type: PlaybackDeviceType,
        start: StreamStart,
    ) -> Result<(), Error> {
        if device_type == PlaybackDeviceType::Speaker && !audio_config.speaker_enabled {
            self.speaker = None;
            self.speaker_source_ids = HashMap::new();
            return Ok(());
        }

        let (device_id, device_name) = match device_type {
            PlaybackDeviceType::Output => (
                audio_config.output_device_id.as_deref(),
                audio_config.output_device_name.as_deref(),
            ),
            PlaybackDeviceType::Speaker => (
                audio_config.speaker_device_id.as_deref(),
                audio_config.speaker_device_name.as_deref(),
            ),
        };

        let (stream, source_ids, is_fallback) = Self::create_playback_stream(
            &*self.backend,
            app.clone(),
            (device_id, device_name),
            audio_config,
            &self.ring_clips,
            start,
            device_type,
        )?;
        if is_fallback {
            app.emit::<FrontendError>("error", device_fallback_error(device_type))
                .ok();
        }

        match device_type {
            PlaybackDeviceType::Output => {
                self.output = stream;
                self.output_source_ids = source_ids;
            }
            PlaybackDeviceType::Speaker => {
                self.speaker = Some(stream);
                self.speaker_source_ids = source_ids;
            }
        }

        Ok(())
    }

    pub fn attach_input_device(
        &mut self,
        app: AppHandle,
        audio_config: &AudioConfig,
        muted: bool,
    ) -> Result<broadcast::Receiver<EncodedAudioFrame>, Error> {
        if let Some(input_device) = self.input.as_ref() {
            if !input_device.is_level_meter() {
                log::debug!("Input device already attached, subscribing to capture stream");
                // The stream may have been left unmuted by a previous call.
                input_device.set_muted(muted);
                return Ok(input_device.subscribe());
            }

            // A level meter stream never feeds the broadcast channel, so subscribing to it
            // would transmit silence; replace it with a call capture stream instead
            log::debug!("Replacing input level meter with call capture stream");
            self.input = None;
            self.level_meter_users = 0;
        };

        let ((capture, mut error_rx), is_fallback) = self.backend.open(
            DeviceType::Input,
            audio_config.host_name.as_deref(),
            audio_config.input_device_id.as_deref(),
            audio_config.input_device_name.as_deref(),
            Fallback::Allowed,
            |device| {
                let (error_tx, error_rx) = mpsc::channel(AUDIO_STREAM_ERROR_CHANNEL_SIZE);
                CaptureStream::start(
                    device,
                    audio_config.input_device_volume,
                    audio_config.input_device_volume_amp,
                    error_tx,
                    muted,
                )
                .map(|capture| (capture, error_rx))
            },
        )?;
        if is_fallback {
            app.emit::<FrontendError>("error", FrontendError::from(Error::AudioDevice(Box::from(AudioError::Other(
                anyhow::anyhow!("Selected audio input device is not available, falling back to next best option. End your call to check your audio settings.")
            )))).non_critical()).ok();
        }

        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            // The stream is discarded on the first error, so later events from
            // it are stale and must not touch whatever replaced it.
            let Some(err) = error_rx.recv().await else {
                log::debug!("Playback capture error receiver closed");
                return;
            };
            let state = app.state::<AppState>();
            let mut state = state.lock().await;

            app.state::<AudioManagerHandle>()
                .write()
                .discard_input_device();
            end_call_on_stream_failure(&app, &mut state, "capture").await;

            app.emit::<FrontendError>("error", Error::from(err).into())
                .ok();
        });

        app_clone
            .emit("audio:stop-input-level-meter", Value::Null)
            .ok();

        let rx = capture.subscribe();
        self.input = Some(capture);
        Ok(rx)
    }

    pub fn attach_input_level_meter(
        &mut self,
        app: AppHandle,
        audio_config: &AudioConfig,
        emit: Arc<dyn Fn(InputLevel) + Send + Sync>,
        start: StreamStart,
    ) -> Result<(), Error> {
        if self
            .input
            .as_ref()
            .is_some_and(|input| !input.is_level_meter() && input.receiver_count() > 0)
        {
            log::debug!("Call capture stream attached, not replacing it with a level meter");
            return Ok(());
        }

        let start_meter = |device: StreamDevice| {
            let (error_tx, error_rx) = mpsc::channel(AUDIO_STREAM_ERROR_CHANNEL_SIZE);
            let emit = emit.clone();
            CaptureStream::start_level_meter(
                device,
                Box::new(move |level| emit(level)),
                audio_config.input_device_volume,
                audio_config.input_device_volume_amp,
                error_tx,
            )
            .map(|meter| (meter, error_rx))
        };
        let ((meter, mut error_rx), is_fallback) = self.backend.open(
            DeviceType::Input,
            audio_config.host_name.as_deref(),
            audio_config.input_device_id.as_deref(),
            audio_config.input_device_name.as_deref(),
            start.fallback(),
            start_meter,
        )?;
        if is_fallback {
            app.emit::<FrontendError>("error", device_fallback_error("input"))
                .ok();
        }
        let restarted_at = start.restarted_at();

        let audio_config_clone = audio_config.clone();
        let emit_clone = emit.clone();
        tauri::async_runtime::spawn(async move {
            // Handle only the first error event: every recovery path either
            // replaces this stream (making any further events from it stale)
            // or gives up for good.
            let Some(err) = error_rx.recv().await else {
                log::debug!("Input level meter error receiver closed");
                return;
            };

            let device_changed = matches!(err, AudioError::StreamInvalidated);
            let in_restart_cooldown = restarted_at.is_some_and(|t| t.elapsed() < RESTART_COOLDOWN);

            let give_up = |app: &AppHandle| {
                app.state::<AudioManagerHandle>()
                    .write()
                    .detach_input_device();
                app.emit("audio:stop-input-level-meter", Value::Null).ok();

                app.emit::<FrontendError>("error", Error::AudioDevice(Box::from(AudioError::Other(
                    anyhow::anyhow!("Audio input level meter failed to start irrecoverably, check your audio settings and reopen the settings page.")
                ))).into()).ok();
            };

            if in_restart_cooldown {
                if !device_changed {
                    log::error!(
                        "Restarting input level meter after failure errored again within {RESTART_COOLDOWN:?}, cannot recover: {:?}",
                        err
                    );
                    give_up(&app);
                    return;
                }

                // The default device changed again right after a restart.
                // Rebuilding is the only recovery whatever the cause; a
                // genuinely broken device still fails the rebuild below and
                // hard-errors there. Rate-limit the rebuild instead of
                // giving up.
                if let Some(remaining) =
                    restarted_at.and_then(|t| RESTART_COOLDOWN.checked_sub(t.elapsed()))
                {
                    tokio::time::sleep(remaining).await;
                }
            }

            let res = app
                .state::<AudioManagerHandle>()
                .write()
                .attach_input_level_meter(
                    app.clone(),
                    &audio_config_clone,
                    emit_clone.clone(),
                    StreamStart::Restart(Instant::now()),
                );

            if let Err(err) = res {
                log::error!(
                    "Failed to switch input level meter after failure: {:?}",
                    err
                );
                give_up(&app);
                return;
            }

            // A successful recovery needs no user-facing notification: cpal
            // also reports transient backend hiccups on live streams (e.g.
            // ALSA EIO during plugin spin-up), and a restart onto a fallback
            // device already emits its own toast via the is_fallback path.
            log::info!(
                "Successfully restarted input level meter after failure, continuing capture"
            );
        });

        self.input = Some(meter);
        Ok(())
    }

    pub fn is_input_device_attached(&self) -> bool {
        self.input.is_some()
    }

    pub fn is_input_level_meter_attached(&self) -> bool {
        self.input
            .as_ref()
            .map(CaptureStream::is_level_meter)
            .unwrap_or(false)
    }

    pub fn add_level_meter_user(&mut self) {
        self.level_meter_users += 1;
    }

    /// Releases one level meter user and returns how many remain.
    pub fn remove_level_meter_user(&mut self) -> usize {
        self.level_meter_users = self.level_meter_users.saturating_sub(1);
        self.level_meter_users
    }

    pub fn detach_input_device(&mut self) {
        if self
            .input
            .take_if(|capture| capture.receiver_count() == 0)
            .is_some()
        {
            self.level_meter_users = 0;
            log::debug!("Detached input device");
        }
    }

    /// Drops a failed capture stream regardless of its subscribers, so the
    /// next attach opens a fresh device instead of resubscribing to a dead one.
    pub fn discard_input_device(&mut self) {
        if self
            .input
            .take_if(|capture| !capture.is_level_meter())
            .is_some()
        {
            self.level_meter_users = 0;
            log::debug!("Discarded failed input device");
        }
    }

    pub fn start(&self, source_type: SourceType) {
        if let Some(speaker) = &self.speaker
            && let Some(source_id) = self.speaker_source_ids.get(&source_type)
        {
            speaker.start_audio_source(*source_id);
        } else if let Some(source_id) = self.output_source_ids.get(&source_type) {
            self.output.start_audio_source(*source_id);
        }
    }

    pub fn restart(&self, source_type: SourceType) {
        if let Some(speaker) = &self.speaker
            && let Some(source_id) = self.speaker_source_ids.get(&source_type)
        {
            speaker.restart_audio_source(*source_id);
        } else if let Some(source_id) = self.output_source_ids.get(&source_type) {
            self.output.restart_audio_source(*source_id);
        }
    }

    pub fn stop(&self, source_type: SourceType) {
        if let Some(speaker) = &self.speaker
            && let Some(source_id) = self.speaker_source_ids.get(&source_type)
        {
            speaker.stop_audio_source(*source_id);
        } else if let Some(source_id) = self.output_source_ids.get(&source_type) {
            self.output.stop_audio_source(*source_id);
        }
    }

    pub fn set_output_volume(&self, source_type: SourceType, volume: f32) {
        if let Some(source_id) = self.output_source_ids.get(&source_type) {
            self.output.set_volume(*source_id, volume);

            match source_type {
                SourceType::RingbackOneshot => {
                    self.output.restart_audio_source(*source_id);
                }
                SourceType::RingOneshot | SourceType::Click if self.speaker.is_none() => {
                    self.output.restart_audio_source(*source_id);
                }
                _ => {}
            }
        }

        if let Some(speaker) = &self.speaker
            && let Some(source_id) = self.speaker_source_ids.get(&source_type)
        {
            speaker.set_volume(*source_id, volume);

            match source_type {
                SourceType::RingOneshot | SourceType::Click => {
                    speaker.restart_audio_source(*source_id);
                }
                _ => {}
            }
        } else if !self.output_source_ids.contains_key(&source_type) {
            log::trace!(
                "Tried to set output volume {volume} for missing audio source {source_type:?}, skipping"
            );
        }
    }

    pub fn set_call_output_volumes(&self, volume: f32) {
        for source_id in &self.call_output_source_ids {
            self.output.set_volume(*source_id, volume);
        }
    }

    pub fn set_input_volume(&self, volume: f32) {
        if let Some(input) = &self.input {
            input.set_volume(volume);
        }
    }

    pub fn set_input_muted(&self, muted: bool) {
        if let Some(input) = &self.input {
            input.set_muted(muted);
        }
    }

    pub fn attach_call_output(
        &mut self,
        webrtc_rx: mpsc::Receiver<EncodedAudioFrame>,
        volume: f32,
        amp: f32,
    ) -> Result<AudioSourceId, Error> {
        let source_id = self.output.add_audio_source(Box::new(OpusSource::new(
            webrtc_rx,
            self.output.resampler()?,
            self.output.channels(),
            volume,
            amp,
        )?));
        log::info!("Attached call with source ID {source_id}");

        self.call_output_source_ids.insert(source_id);

        Ok(source_id)
    }

    /// Replaces the ring sources on every playback stream with `clip`, or with the built-in chime
    /// when `clip` is `None`, the ring itself repeating after `loop_pause` when that is set. Fails
    /// without touching the streams if the clip cannot be prepared.
    pub fn set_ring_sound(
        &mut self,
        ring_type: RingSoundType,
        clip: Option<WavClip>,
        loop_pause: Option<Duration>,
        volume: f32,
    ) -> Result<(), Error> {
        self.replace_ring_sources(
            clip.as_ref(),
            &[
                (SourceType::from(ring_type), loop_pause),
                (ring_type.oneshot_source_type(), None),
            ],
            volume,
        )?;

        match clip {
            Some(clip) => self.ring_clips.insert(ring_type, clip),
            None => self.ring_clips.remove(&ring_type),
        };

        Ok(())
    }

    /// Rebuilds the ring source with the current custom clip, so a changed loop setting takes
    /// effect. The built-in chime never loops, so there is nothing to rebuild without a clip.
    pub fn set_ring_sound_loop(
        &mut self,
        ring_type: RingSoundType,
        loop_pause: Option<Duration>,
        volume: f32,
    ) -> Result<(), Error> {
        let Some(clip) = self.ring_clips.get(&ring_type).cloned() else {
            return Ok(());
        };
        self.replace_ring_sources(
            Some(&clip),
            &[(SourceType::from(ring_type), loop_pause)],
            volume,
        )
    }

    fn replace_ring_sources(
        &mut self,
        clip: Option<&WavClip>,
        sources: &[(SourceType, Option<Duration>)],
        volume: f32,
    ) -> Result<(), Error> {
        let mut replacements = Vec::with_capacity(sources.len());
        for &(source_type, loop_pause) in sources {
            let output_source = source_type.into_ring_source(
                clip,
                loop_pause,
                self.output.sample_rate(),
                self.output.channels() as usize,
                volume,
            )?;
            let speaker_source = self
                .speaker
                .as_ref()
                .map(|speaker| {
                    source_type.into_ring_source(
                        clip,
                        loop_pause,
                        speaker.sample_rate(),
                        speaker.channels() as usize,
                        volume,
                    )
                })
                .transpose()?;
            replacements.push((source_type, output_source, speaker_source));
        }

        for (source_type, output_source, speaker_source) in replacements {
            // Remove before add, so the mixer map never grows inside the data callback.
            if let Some(previous) = self.output_source_ids.remove(&source_type) {
                self.output.remove_audio_source(previous);
            }
            self.output_source_ids
                .insert(source_type, self.output.add_audio_source(output_source));

            if let (Some(speaker), Some(source)) = (&self.speaker, speaker_source) {
                if let Some(previous) = self.speaker_source_ids.remove(&source_type) {
                    speaker.remove_audio_source(previous);
                }
                self.speaker_source_ids
                    .insert(source_type, speaker.add_audio_source(source));
            }
        }

        Ok(())
    }

    pub fn detach_call_output(&mut self, source_id: AudioSourceId) {
        self.output.remove_audio_source(source_id);
        self.call_output_source_ids.remove(&source_id);
        log::info!("Detached call output with source ID {source_id}");
    }

    pub fn detach_all_call_outputs(&mut self) {
        for source_id in self.call_output_source_ids.drain() {
            self.output.remove_audio_source(source_id);
            log::info!("Detached call output with source ID {source_id}");
        }
    }

    fn create_playback_stream(
        backend: &dyn AudioBackend,
        app: AppHandle,
        device: (Option<&str>, Option<&str>),
        audio_config: &AudioConfig,
        ring_clips: &RingClipMap,
        start: StreamStart,
        device_type: PlaybackDeviceType,
    ) -> Result<(PlaybackStream, SourceMap, bool), Error> {
        let (device_id, device_name) = device;
        // Each attempt gets its own channel, so an error from a device that failed to start
        // cannot reach the recovery task of the stream that replaced it.
        let start_stream = |device: StreamDevice| {
            let (error_tx, error_rx) = mpsc::channel(AUDIO_STREAM_ERROR_CHANNEL_SIZE);
            PlaybackStream::start(device, error_tx).map(|stream| (stream, error_rx))
        };
        // The speaker is optional: a failure disables it rather than moving its sounds onto
        // another device.
        let fallback = match device_type {
            PlaybackDeviceType::Output => start.fallback(),
            PlaybackDeviceType::Speaker => Fallback::Never,
        };
        let ((output, mut error_rx), is_fallback) = backend.open(
            DeviceType::Output,
            audio_config.host_name.as_deref(),
            device_id,
            device_name,
            fallback,
            start_stream,
        )?;

        let sample_rate = output.sample_rate() as f32;
        let channels = output.channels() as usize;
        let restarted_at = start.restarted_at();

        tauri::async_runtime::spawn(async move {
            // Handle only the first error event: every recovery path either
            // replaces this stream (making any further events from it stale,
            // e.g. queued duplicates from Windows default-role changes) or
            // gives up for good.
            if let Some(err) = error_rx.recv().await {
                handle_playback_stream_error(err, restarted_at, device_type, app.clone()).await;
            }
            log::debug!("Playback stream error receiver closed");
        });

        let mut source_ids = HashMap::new();

        let insert_waveform_source =
            |source_ids: &mut SourceMap, source_type: SourceType, volume: f32| {
                source_ids.insert(
                    source_type,
                    output.add_audio_source(Box::new(SourceType::into_waveform_source(
                        source_type,
                        sample_rate,
                        channels,
                        volume,
                    ))),
                );
            };

        for ring_type in [RingSoundType::Ring, RingSoundType::PriorityRing] {
            for (source_type, loop_pause) in [
                (
                    SourceType::from(ring_type),
                    audio_config.ring_sound_loop_pause(ring_type),
                ),
                (ring_type.oneshot_source_type(), None),
            ] {
                let source = match source_type.into_ring_source(
                    ring_clips.get(&ring_type),
                    loop_pause,
                    sample_rate as u32,
                    channels,
                    audio_config.chime_volume,
                ) {
                    Ok(source) => source,
                    Err(err) => {
                        log::warn!(
                            "Falling back to the built-in chime for {source_type:?}: {err:?}"
                        );
                        Box::new(source_type.into_waveform_source(
                            sample_rate,
                            channels,
                            audio_config.chime_volume,
                        ))
                    }
                };
                source_ids.insert(source_type, output.add_audio_source(source));
            }
        }
        insert_waveform_source(
            &mut source_ids,
            SourceType::Click,
            audio_config.click_volume,
        );

        if device_type == PlaybackDeviceType::Output {
            insert_waveform_source(
                &mut source_ids,
                SourceType::Ringback,
                audio_config.output_device_volume,
            );
            insert_waveform_source(
                &mut source_ids,
                SourceType::RingbackOneshot,
                audio_config.output_device_volume,
            );
            insert_waveform_source(
                &mut source_ids,
                SourceType::CallStart,
                audio_config.output_device_volume,
            );
            insert_waveform_source(
                &mut source_ids,
                SourceType::CallEnd,
                audio_config.output_device_volume,
            );

            insert_waveform_source(
                &mut source_ids,
                SourceType::ParticipantJoined,
                audio_config.output_device_volume,
            );
            insert_waveform_source(
                &mut source_ids,
                SourceType::ParticipantLeft,
                audio_config.output_device_volume,
            );
        }

        Ok((output, source_ids, is_fallback))
    }

    pub fn add_audio_source(
        &self,
        source_fn: impl FnOnce(u32, u16) -> Result<Box<dyn AudioSource>, Error>,
        device_type: PlaybackDeviceType,
    ) -> Result<(AudioSourceId, PlaybackDeviceType), Error> {
        let actual_type = if device_type == PlaybackDeviceType::Speaker && self.speaker.is_some() {
            PlaybackDeviceType::Speaker
        } else {
            PlaybackDeviceType::Output
        };
        let stream = self.get_stream_for_playback(device_type);
        Ok((
            stream.add_audio_source(source_fn(stream.sample_rate(), stream.channels())?),
            actual_type,
        ))
    }

    pub fn start_audio_source(&self, source_id: AudioSourceId, device_type: PlaybackDeviceType) {
        self.get_stream_for_playback(device_type)
            .start_audio_source(source_id);
    }

    pub fn stop_audio_source(&self, source_id: AudioSourceId, device_type: PlaybackDeviceType) {
        self.get_stream_for_playback(device_type)
            .stop_audio_source(source_id);
    }

    pub fn remove_audio_source(&self, source_id: AudioSourceId, device_type: PlaybackDeviceType) {
        self.get_stream_for_playback(device_type)
            .remove_audio_source(source_id);
    }

    pub fn skip_in_audio_source(
        &self,
        source_id: AudioSourceId,
        duration: Duration,
        device_type: PlaybackDeviceType,
    ) {
        self.get_stream_for_playback(device_type)
            .skip_in_audio_source(source_id, duration);
    }

    pub fn rewind_in_audio_source(
        &self,
        source_id: AudioSourceId,
        duration: Duration,
        device_type: PlaybackDeviceType,
    ) {
        self.get_stream_for_playback(device_type)
            .rewind_in_audio_source(source_id, duration);
    }

    fn get_stream_for_playback(&self, device_type: PlaybackDeviceType) -> &PlaybackStream {
        match (device_type, self.speaker.as_ref()) {
            (PlaybackDeviceType::Output, _) | (PlaybackDeviceType::Speaker, None) => &self.output,
            (PlaybackDeviceType::Speaker, Some(speaker)) => speaker,
        }
    }
}

async fn end_call_on_stream_failure(app: &AppHandle, state: &mut AppStateInner, cause: &str) {
    if let Some(call_id) = state.current_call_id() {
        log::debug!("Ending active call {call_id} due to {cause} stream error");

        state.cleanup_current_call(call_id).await;
        state
            .try_send_call_error_with_client_id(call_id, CallErrorReason::AudioFailure, None)
            .await;

        app.emit("signaling:force-call-end", &call_id).ok();
    }
}

async fn handle_playback_stream_error(
    err: AudioError,
    restarted_at: Option<Instant>,
    device_type: PlaybackDeviceType,
    app: AppHandle,
) {
    if app.try_state::<AppState>().is_none() {
        log::warn!(
            "Dropping {device_type} stream error, app startup has not finished yet: {err:?}"
        );
        return;
    }

    let device_changed = matches!(err, AudioError::StreamInvalidated);
    let in_restart_cooldown = restarted_at.is_some_and(|t| t.elapsed() < RESTART_COOLDOWN);

    let give_up = |app: &AppHandle| {
        if device_type == PlaybackDeviceType::Speaker {
            app.state::<AudioManagerHandle>().write().disable_speaker();
            app.emit::<FrontendError>("error", speaker_disabled_error())
                .ok();
            return;
        }
        app.emit::<FrontendError>("error", Error::AudioDevice(Box::from(AudioError::Other(
            anyhow::anyhow!("Audio {device_type} device failed to start irrecoverably, check your audio settings and restart the application.")
        ))).into()).ok();
    };

    if in_restart_cooldown {
        if !device_changed {
            log::error!(
                "Restarting {device_type} device after failure errored again within {RESTART_COOLDOWN:?}, cannot recover: {:?}",
                err
            );
            give_up(&app);
            return;
        }

        // The default device changed again right after a restart. The event
        // does not tell us why (user switching quickly, a flapping device,
        // Windows role-change bursts) - rebuilding is the only recovery either
        // way, and a genuinely broken device still fails the rebuild below and
        // hard-errors there. Rate-limit the rebuild instead of giving up.
        if let Some(remaining) =
            restarted_at.and_then(|t| RESTART_COOLDOWN.checked_sub(t.elapsed()))
        {
            tokio::time::sleep(remaining).await;
        }
    }

    let state = app.state::<AppState>();
    let mut state = state.lock().await;

    // Calls attach their audio to the output stream only, so no speaker
    // failure can affect call audio and none must end the call.
    if device_type == PlaybackDeviceType::Output {
        end_call_on_stream_failure(&app, &mut state, "playback").await;
    }

    let res = {
        let audio_manager = app.state::<AudioManagerHandle>();
        let mut audio_manager = audio_manager.write();

        audio_manager.switch_playback_device(
            app.clone(),
            &state.config.audio,
            device_type,
            StreamStart::Restart(Instant::now()),
        )
    };

    if let Err(err) = res {
        log::error!(
            "Failed to switch {device_type} device after failure: {:?}",
            err
        );

        give_up(&app);
        return;
    }

    // A successful recovery needs no user-facing notification: cpal also
    // reports transient backend hiccups on live streams (e.g. ALSA EIO during
    // plugin spin-up), and a restart onto a fallback device already emits its
    // own toast via the is_fallback path.
    log::info!("Successfully restarted {device_type} device after failure, continuing playback");
}

fn device_fallback_error(device_type: impl std::fmt::Display) -> FrontendError {
    FrontendError::from(Error::AudioDevice(Box::from(AudioError::Other(anyhow::anyhow!(
        "Selected audio {device_type} device is not available, falling back to next best option. Check your audio settings."
    )))))
    .non_critical()
}

fn speaker_disabled_error() -> FrontendError {
    FrontendError::from(Error::AudioDevice(Box::from(AudioError::Other(anyhow::anyhow!(
        "Selected audio speaker device could not be started, its sounds play on the output device instead. Check your audio settings."
    )))))
    .non_critical()
}
