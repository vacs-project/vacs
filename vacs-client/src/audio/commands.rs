use crate::app::state::AppState;
use crate::app::state::signaling::AppStateSignalingExt;
use crate::audio::manager::{AudioManagerHandle, StreamStart};
use crate::audio::source_type::{RingSoundError, SourceType, load_ring_clip};
use crate::audio::{
    AudioConfig, AudioDevices, AudioHosts, AudioVolumes, ClientAudioDeviceType, InputLevelMeter,
    PersistedAudioConfig, PlaybackDeviceType, RingSoundType, RingSounds, VolumeType,
};
use crate::config::{AUDIO_SETTINGS_FILE_NAME, Persistable};
use crate::error::Error;
use crate::keybinds::engine::KeybindEngineHandle;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use vacs_audio::backend::AudioBackend;
use vacs_audio::device::{AudioBackendExt, DeviceType};
use vacs_audio::error::AudioError;

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_get_hosts(
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
) -> Result<AudioHosts, Error> {
    log::debug!("Getting audio hosts");

    let backend = audio_manager.read().backend();
    let hosts = backend.all_host_names();

    let mut selected = app_state
        .lock()
        .await
        .config
        .audio
        .host_name
        .clone()
        .unwrap_or_default();
    // A persisted host may not exist on the active backend (different
    // machine, or a mock-audio build reading a real config); fall back to
    // the default instead of reporting a host absent from the list.
    if selected.is_empty() || !hosts.iter().any(|h| h.eq_ignore_ascii_case(&selected)) {
        selected = backend.default_host_name();
    }

    Ok(AudioHosts {
        selected,
        all: hosts,
    })
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_set_host(
    app: AppHandle,
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    host_name: String,
) -> Result<(), Error> {
    let mut state = app_state.lock().await;

    if state.current_call_id().is_some() {
        return Err(AudioError::Other(anyhow::anyhow!(
            "Cannot set audio host while call is active"
        ))
        .into());
    }

    log::info!("Setting audio host (name: {host_name})");

    let persisted_audio_config: PersistedAudioConfig = {
        let mut audio_config = state.config.audio.clone();
        audio_config.host_name = Some(host_name).filter(|x| !x.is_empty());
        // Device IDs are host-scoped, so clear them when switching hosts.
        audio_config.input_device_id = None;
        audio_config.output_device_id = None;
        audio_config.speaker_device_id = None;

        audio_manager.write().switch_playback_device(
            app.clone(),
            &audio_config,
            PlaybackDeviceType::Output,
            StreamStart::UserSelection,
        )?;
        audio_manager.write().switch_playback_device(
            app.clone(),
            &audio_config,
            PlaybackDeviceType::Speaker,
            StreamStart::UserSelection,
        )?;

        state.config.audio = audio_config;
        state.config.audio.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_audio_config.persist(&config_dir, AUDIO_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_get_devices(
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    device_type: ClientAudioDeviceType,
) -> Result<AudioDevices, Error> {
    log::debug!("Getting audio devices (type: {:?})", device_type);

    let state = app_state.lock().await;
    let audio_manager = audio_manager.read();
    get_audio_devices(
        audio_manager.backend().as_ref(),
        device_type,
        &state.config.audio,
        audio_manager.output_device_name(),
        audio_manager.speaker_device_name(),
    )
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_set_device(
    app: AppHandle,
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    device_type: ClientAudioDeviceType,
    device_name: Option<String>,
) -> Result<AudioDevices, Error> {
    let mut state = app_state.lock().await;
    let mut audio_manager = audio_manager.write();

    if state.current_call_id().is_some() {
        return Err(AudioError::Other(anyhow::anyhow!(
            "Cannot set audio device while call is active"
        ))
        .into());
    }

    let reattach_input_level_meter = if audio_manager.is_input_device_attached()
        && matches!(device_type, ClientAudioDeviceType::Input)
    {
        log::trace!("Detaching input level meter before switching input device");
        audio_manager.detach_input_device();
        true
    } else {
        false
    };

    log::info!(
        "Setting audio device (name: {:?}, type: {:?})",
        device_name,
        device_type
    );

    let speaker_enabled = device_type == ClientAudioDeviceType::Speaker && device_name.is_some();

    let device_name = device_name.filter(|x| !x.is_empty());
    // Resolve the stable device ID for the selected device name so we can
    // persist it alongside the display name. On next startup, the ID is tried
    // first for reliable matching; the name serves as a fallback for old configs.
    let device_id = device_name.as_deref().and_then(|name| {
        audio_manager.backend().resolve_device_id(
            device_type.into(),
            state.config.audio.host_name.as_deref(),
            name,
        )
    });

    let (persisted_audio_config, audio_devices): (PersistedAudioConfig, AudioDevices) = {
        match device_type {
            ClientAudioDeviceType::Input => {
                state.config.audio.input_device_name = device_name;
                state.config.audio.input_device_id = device_id;
            }
            ClientAudioDeviceType::Output => {
                let mut audio_config = state.config.audio.clone();
                audio_config.output_device_name = device_name;
                audio_config.output_device_id = device_id;

                audio_manager.switch_playback_device(
                    app.clone(),
                    &audio_config,
                    PlaybackDeviceType::Output,
                    StreamStart::UserSelection,
                )?;

                state.config.audio = audio_config;
            }
            ClientAudioDeviceType::Speaker => {
                let mut audio_config = state.config.audio.clone();
                audio_config.speaker_enabled = speaker_enabled;
                audio_config.speaker_device_name = device_name;
                audio_config.speaker_device_id = device_id;

                audio_manager.switch_playback_device(
                    app.clone(),
                    &audio_config,
                    PlaybackDeviceType::Speaker,
                    StreamStart::UserSelection,
                )?;

                state.config.audio = audio_config;
            }
        }

        let audio_devices = get_audio_devices(
            audio_manager.backend().as_ref(),
            device_type,
            &state.config.audio,
            audio_manager.output_device_name(),
            audio_manager.speaker_device_name(),
        )?;

        if reattach_input_level_meter {
            log::trace!("Re-attaching input level meter after switching input device");
            let app = app.clone();
            audio_manager.attach_input_level_meter(
                app.clone(),
                &state.config.audio,
                Arc::new(move |level| {
                    app.emit("audio:input-level", level).ok();
                }),
                StreamStart::UserSelection,
            )?;
        }

        (state.config.audio.clone().into(), audio_devices)
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_audio_config.persist(&config_dir, AUDIO_SETTINGS_FILE_NAME)?;

    Ok(audio_devices)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_get_volumes(app_state: State<'_, AppState>) -> Result<AudioVolumes, Error> {
    log::debug!("Getting audio volumes");

    let state = app_state.lock().await;
    let audio_config = &state.config.audio;

    Ok(AudioVolumes {
        input: audio_config.input_device_volume,
        output: audio_config.output_device_volume,
        click: audio_config.click_volume,
        chime: audio_config.chime_volume,
    })
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_set_volume(
    app: AppHandle,
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    volume_type: VolumeType,
    volume: f32,
) -> Result<(), Error> {
    log::trace!(
        "Setting audio volume (type: {:?}, volume: {:?})",
        volume_type,
        volume
    );
    let mut state = app_state.lock().await;
    let audio_manager = audio_manager.read();

    match volume_type {
        VolumeType::Input => {
            audio_manager.set_input_volume(volume);
            state.config.audio.input_device_volume = volume;
        }
        VolumeType::Output => {
            audio_manager.set_call_output_volumes(volume);
            audio_manager.set_output_volume(SourceType::Ringback, volume);
            audio_manager.set_output_volume(SourceType::RingbackOneshot, volume);
            audio_manager.set_output_volume(SourceType::CallStart, volume);
            audio_manager.set_output_volume(SourceType::CallEnd, volume);
            audio_manager.set_output_volume(SourceType::ParticipantJoined, volume);
            audio_manager.set_output_volume(SourceType::ParticipantLeft, volume);
            state.config.audio.output_device_volume = volume;
        }
        VolumeType::Click => {
            audio_manager.set_output_volume(SourceType::Click, volume);
            state.config.audio.click_volume = volume;
        }
        VolumeType::Chime => {
            audio_manager.set_output_volume(SourceType::Ring, volume);
            audio_manager.set_output_volume(SourceType::PriorityRing, volume);
            audio_manager.set_output_volume(SourceType::RingOneshot, volume);
            audio_manager.set_output_volume(SourceType::PriorityRingOneshot, volume);
            state.config.audio.chime_volume = volume;
        }
    }
    let persisted_audio_config: PersistedAudioConfig = state.config.audio.clone().into();

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_audio_config.persist(&config_dir, AUDIO_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_get_ring_sounds(
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
) -> Result<RingSounds, Error> {
    log::debug!("Getting ring sounds");

    let state = app_state.lock().await;
    let audio_manager = audio_manager.read();
    Ok(RingSounds::new(&state.config.audio, |ring_type| {
        audio_manager.has_ring_clip(ring_type)
    }))
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_pick_ring_sound() -> Result<Option<String>, Error> {
    log::debug!("Picking ring sound file");

    Ok(rfd::AsyncFileDialog::new()
        .set_title("Select a ring sound")
        .add_filter("WAV audio", &["wav"])
        .pick_file()
        .await
        .map(|file| file.path().to_string_lossy().into_owned()))
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_set_ring_sound(
    app: AppHandle,
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    ring_type: RingSoundType,
    path: Option<String>,
) -> Result<RingSounds, Error> {
    log::info!("Setting ring sound (type: {ring_type:?}, path: {path:?})");

    let path = path.filter(|p| !p.is_empty()).map(PathBuf::from);
    let clip = match path.clone() {
        Some(path) => Some(
            tokio::task::spawn_blocking(move || load_ring_clip(&path))
                .await
                .map_err(RingSoundError::Task)??,
        ),
        None => None,
    };

    let mut state = app_state.lock().await;
    {
        let mut audio_manager = audio_manager.write();
        audio_manager.set_ring_sound(
            ring_type,
            clip,
            state.config.audio.ring_sound_loop_pause(ring_type),
            state.config.audio.chime_volume,
        )?;
        audio_manager.restart(ring_type.oneshot_source_type());
    }
    state.config.audio.set_ring_sound(ring_type, path);

    let persisted_audio_config: PersistedAudioConfig = state.config.audio.clone().into();
    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_audio_config.persist(&config_dir, AUDIO_SETTINGS_FILE_NAME)?;

    let audio_manager = audio_manager.read();
    Ok(RingSounds::new(&state.config.audio, |ring_type| {
        audio_manager.has_ring_clip(ring_type)
    }))
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_set_ring_sound_loop(
    app: AppHandle,
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    ring_type: RingSoundType,
    enabled: bool,
) -> Result<RingSounds, Error> {
    log::info!("Setting ring sound loop (type: {ring_type:?}, enabled: {enabled})");

    let mut state = app_state.lock().await;
    let mut audio_config = state.config.audio.clone();
    audio_config.set_ring_sound_loop(ring_type, enabled);
    audio_manager.write().set_ring_sound_loop(
        ring_type,
        audio_config.ring_sound_loop_pause(ring_type),
        audio_config.chime_volume,
    )?;
    state.config.audio = audio_config;

    let persisted_audio_config: PersistedAudioConfig = state.config.audio.clone().into();
    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_audio_config.persist(&config_dir, AUDIO_SETTINGS_FILE_NAME)?;

    let audio_manager = audio_manager.read();
    Ok(RingSounds::new(&state.config.audio, |ring_type| {
        audio_manager.has_ring_clip(ring_type)
    }))
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_play_ui_click(
    audio_manager: State<'_, AudioManagerHandle>,
) -> Result<(), Error> {
    if let Some(audio_manager) = audio_manager.try_read_for(Duration::from_millis(500)) {
        audio_manager.start(SourceType::Click);
    } else {
        log::warn!("Play UI click state lock acquire timed out");
    }

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_start_input_level_meter(
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    app: AppHandle,
) -> Result<InputLevelMeter, Error> {
    log::trace!("Starting input level meter");

    let state = app_state.lock().await;
    let audio_config = &state.config.audio.clone();
    let mut audio_manager = audio_manager.write();

    if audio_manager.is_input_device_attached() {
        // A running meter already broadcasts its levels to every frontend, so another
        // settings page simply joins it. And as this command is called when the user
        // opens the settings page, being in a call must not show an error either.
        let user_added = audio_manager.is_input_level_meter_attached();
        if user_added {
            audio_manager.add_level_meter_user();
        }
        return Ok(InputLevelMeter { user_added });
    }

    audio_manager.attach_input_level_meter(
        app.clone(),
        audio_config,
        Arc::new(move |level| {
            app.emit("audio:input-level", level).ok();
        }),
        StreamStart::Automatic,
    )?;
    audio_manager.add_level_meter_user();

    Ok(InputLevelMeter { user_added: true })
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_stop_input_level_meter(
    audio_manager: State<'_, AudioManagerHandle>,
    app: AppHandle,
) -> Result<(), Error> {
    log::trace!("Stopping input level meter");

    if audio_manager.read().is_input_level_meter_attached() {
        let mut audio_manager = audio_manager.write();
        if audio_manager.remove_level_meter_user() == 0 {
            audio_manager.detach_input_device();
            // Other frontends may still be showing the meter UI; tell them it stopped
            app.emit("audio:stop-input-level-meter", serde_json::Value::Null)
                .ok();
        }
    }

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn audio_set_radio_prio(
    app: AppHandle,
    keybind_engine: State<'_, KeybindEngineHandle>,
    prio: bool,
) -> Result<(), Error> {
    keybind_engine.read().await.set_radio_prio(prio);
    app.emit("audio:radio-prio", prio).ok();
    Ok(())
}

fn get_audio_devices(
    backend: &dyn AudioBackend,
    device_type: ClientAudioDeviceType,
    audio_config: &AudioConfig,
    picked_output_device: String,
    picked_speaker_device: Option<String>,
) -> Result<AudioDevices, Error> {
    let host = audio_config.host_name.clone();
    let host = host.as_deref();
    let (preferred, picked) = match device_type {
        ClientAudioDeviceType::Input => {
            let preferred = audio_config.input_device_name.clone().unwrap_or_default();
            let picked = backend.picked_device_name(
                DeviceType::Input,
                host,
                audio_config.input_device_id.as_deref(),
                Some(&preferred),
            )?;
            (Some(preferred), Some(picked))
        }
        ClientAudioDeviceType::Output => {
            let preferred = audio_config.output_device_name.clone().unwrap_or_default();
            (Some(preferred), Some(picked_output_device))
        }
        ClientAudioDeviceType::Speaker => {
            if audio_config.speaker_enabled {
                let preferred = audio_config.speaker_device_name.clone().unwrap_or_default();
                (
                    Some(preferred),
                    Some(picked_speaker_device.unwrap_or_default()),
                )
            } else {
                (None, None)
            }
        }
    };

    let default = backend.default_device_name(device_type.into(), host)?;
    let devices: Vec<String> = backend.all_device_names(device_type.into(), host)?;

    Ok(AudioDevices {
        preferred,
        picked,
        default,
        all: devices,
    })
}
