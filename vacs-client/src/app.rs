use crate::app::state::AppState;
use crate::app::window::WindowProvider;
use crate::config::AppConfig;
use crate::config::BackendEndpoint;
use crate::error::Error;
use crate::keybinds::JoystickDevice;
use crate::keybinds::{KeybindsConfig, TransmitConfig};
use crate::platform::Platform;
use crate::playback::PlaybackConfig;
use crate::radio::RadioConfig;
use crate::remote::RemoteConfig;
use anyhow::Context;
use rfd::{MessageButtons, MessageDialogResult};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Size};
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;
use vacs_macros::Frontend;
use vacs_signaling::protocol::http::version::ReleaseChannel;
use vacs_signaling::protocol::profile::ProfileId;
use vacs_signaling::protocol::profile::client_page::{
    ClientGroupMode, ClientPageConfig, FrequencyDisplayMode,
};
use vacs_signaling::protocol::vatsim::ClientId;

pub(crate) mod commands;
pub(crate) mod state;
pub(crate) mod window;

#[cfg(not(feature = "e2e"))]
pub fn handle_deep_link(app: AppHandle, url: String) {
    use tauri::Emitter;

    let url = url.to_string();
    tauri::async_runtime::spawn(async move {
        if app.try_state::<AppState>().is_none() {
            log::warn!("Ignoring deep link, app startup has not finished yet");
            return;
        }

        if let Err(err) = crate::auth::handle_auth_callback(&app, &url).await {
            use crate::app::state::frontend::FrontendErrorEmitter;

            app.emit("auth:error", serde_json::Value::Null).ok();
            app.emit_frontend_error(err.into());
        }
    });
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    new_version: Option<String>,
    required: bool,
}

pub async fn get_update(app: &AppHandle) -> Result<Option<Update>, Error> {
    let state = app.state::<AppState>();
    let state = state.lock().await;
    let channel = &state.config.client.release_channel;
    let updater_url = state
        .config
        .backend
        .endpoint_url(&BackendEndpoint::VersionUpdateCheck)
        .replace("{{channel}}", channel.as_str());

    log::info!("Checking for update at {updater_url}...");

    Ok(app
        .updater_builder()
        .endpoints(vec![
            Url::parse(&updater_url).context("Failed to parse update url")?,
        ])
        .context("Failed to set update url")?
        .build()
        .context("Failed to build updater")?
        .check()
        .await
        .context("Failed to check for updates")?)
}

pub fn open_fatal_error_dialog(app: &AppHandle, msg: &str) {
    let open_logs = "Open logs folder";
    let result = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title("vacs - Fatal error")
        .set_description(msg)
        .set_buttons(MessageButtons::OkCancelCustom(
            open_logs.to_string(),
            "Close".to_string(),
        ))
        .show_blocking();

    match result {
        MessageDialogResult::Custom(text) if text == open_logs => {
            if let Err(err) = open_app_folder(app, AppFolder::Logs) {
                log::error!("Failed to open logs folder: {err}");

                rfd::MessageDialog::new()
                    .set_level(rfd::MessageLevel::Error)
                    .set_title("vacs - Fatal error")
                    .set_description("Failed to open logs folder.")
                    .show_blocking();
            }
        }
        _ => {}
    };
}

#[derive(Debug, Clone, Copy, Deserialize)]
pub enum AppFolder {
    Config,
    Logs,
}

pub fn open_app_folder(app: &AppHandle, folder: AppFolder) -> Result<(), Error> {
    let folder_path = match folder {
        AppFolder::Config => app
            .path()
            .app_config_dir()
            .context("Failed to get config folder")?,
        AppFolder::Logs => app
            .path()
            .app_log_dir()
            .context("Failed to get logs folder")?,
    };

    // The config directory only appears once settings are first persisted, so on a fresh install
    // there is nothing to open and the opener reports a missing path.
    std::fs::create_dir_all(&folder_path).context("Failed to create folder")?;

    crate::external::open_path(&folder_path).context("Failed to open folder")?;

    Ok(())
}

trait BlockingMessageDialog {
    fn show_blocking(self) -> MessageDialogResult;
}

impl BlockingMessageDialog for rfd::MessageDialog {
    #[cfg(not(target_os = "macos"))]
    fn show_blocking(self) -> MessageDialogResult {
        use std::sync::mpsc::sync_channel;

        let (tx, rx) = sync_channel(0);

        std::thread::spawn(move || {
            let result = self.show();
            tx.send(result).unwrap();
        });

        rx.recv().unwrap()
    }

    #[cfg(target_os = "macos")]
    fn show_blocking(self) -> MessageDialogResult {
        self.show()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(schemars::JsonSchema), schemars(default))]
pub struct ClientConfig {
    /// Whether the window stays above other windows.
    pub always_on_top: bool,
    /// Whether the window starts in full screen.
    pub fullscreen: bool,
    /// Window position in physical pixels. Written by vacs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, schemars(with = "Option<schema::WindowPosition>"))]
    pub position: Option<PhysicalPosition<i32>>,
    /// Window size in physical pixels. Written by vacs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, schemars(with = "Option<schema::WindowSize>"))]
    pub size: Option<PhysicalSize<u32>>,
    /// Whether `size` measures the content area rather than the GTK window including its
    /// client-side decorations. On Wayland, a size without this flag is discarded on restore.
    #[serde(default)]
    pub size_is_content: bool,
    /// Release channel checked for updates.
    #[serde(default = "default_release_channel")]
    #[cfg_attr(test, schemars(default = "ReleaseChannel::default"))]
    pub release_channel: ReleaseChannel,
    /// Whether the client reconnects on its own after losing the server connection.
    pub signaling_auto_reconnect: bool,
    /// Call microphone mode and its bindings.
    pub transmit_config: TransmitConfig,
    /// Radio client integration.
    pub radio: RadioConfig,
    /// Seconds after which an unanswered outgoing call is ended. `0` disables the timer.
    pub auto_hangup_seconds: u64,
    /// List of peer IDs (CIDs) that should be ignored by the client.
    ///
    /// Any incoming calls initiated by a CID in this list will be silently ignored
    /// by the client. This does **not** completely block communications with ignored
    /// parties as the (local) user can still actively initiate calls to them.
    #[serde(default, skip_serializing_if = "HashSet::is_empty")]
    pub ignored: HashSet<ClientId>,
    /// Bindings for call and playback actions.
    #[serde(default)]
    pub keybinds: KeybindsConfig,
    /// Call behavior and sounds.
    #[serde(default)]
    pub call: CallConfig,
    /// Name of the client page config selected on the Mission page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected_client_page_config: Option<String>,
    /// Path to an additional client page config file, read after all other files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_client_page_config: Option<String>,
    /// Debounce delay before a changed test profile is reloaded, in milliseconds. `0`
    /// disables reloading on change.
    pub test_profile_watcher_delay_ms: u64,
    /// Remote control server.
    #[serde(default)]
    pub remote: RemoteConfig,
    /// Radio transmission recording and playback.
    #[serde(default)]
    pub playback: PlaybackConfig,
    /// Zoom factor of the interface.
    #[serde(default = "default_zoom_level")]
    pub zoom_level: f64,
    /// How the clock shows seconds.
    #[serde(default)]
    pub clock_mode: ClockMode,
    /// Behavior of the CPL button.
    #[serde(default)]
    pub cpl_mode: CplMode,
    /// Joystick devices excluded from binding capture. Existing bindings on
    /// these devices keep working; they just can no longer win a capture.
    #[serde(default)]
    pub ignored_joysticks: HashSet<JoystickDevice>,
    /// Width of the profile pane in split view, in pixels, per profile. Set by dragging the divider.
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub split_profile_widths: HashMap<ProfileId, u16>,
    /// Whether the clickable arrow tabs show on the edges of scrollable areas that have hidden content.
    #[serde(default = "default_true")]
    pub scroll_cue_arrows_enabled: bool,
    /// Appearance of the mini mode window.
    #[serde(default)]
    pub mini_mode: MiniModeConfig,
}

/// Schema shapes of the window geometry types, which come from tauri without a schema.
#[cfg(test)]
#[expect(
    dead_code,
    reason = "only describe the serialized shape, never constructed"
)]
mod schema {
    #[derive(schemars::JsonSchema)]
    pub struct WindowPosition {
        pub x: i32,
        pub y: i32,
    }

    #[derive(schemars::JsonSchema)]
    pub struct WindowSize {
        pub width: u32,
        pub height: u32,
    }
}

fn default_zoom_level() -> f64 {
    1.0f64
}

#[cfg(feature = "rc")]
fn default_release_channel() -> ReleaseChannel {
    ReleaseChannel::Rc
}

#[cfg(not(feature = "rc"))]
fn default_release_channel() -> ReleaseChannel {
    ReleaseChannel::default()
}

impl Default for ClientConfig {
    fn default() -> Self {
        Self {
            always_on_top: false,
            fullscreen: false,
            position: None,
            size: None,
            size_is_content: false,
            release_channel: default_release_channel(),
            signaling_auto_reconnect: true,
            transmit_config: TransmitConfig::default(),
            radio: RadioConfig::default(),
            auto_hangup_seconds: 60,
            ignored: HashSet::new(),
            keybinds: KeybindsConfig::default(),
            call: CallConfig::default(),
            selected_client_page_config: None,
            extra_client_page_config: None,
            test_profile_watcher_delay_ms: 500,
            remote: RemoteConfig::default(),
            playback: PlaybackConfig::default(),
            zoom_level: 1.0f64,
            clock_mode: ClockMode::default(),
            cpl_mode: CplMode::default(),
            ignored_joysticks: Default::default(),
            split_profile_widths: Default::default(),
            scroll_cue_arrows_enabled: true,
            mini_mode: MiniModeConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[cfg_attr(test, derive(schemars::JsonSchema))]
pub enum ClockMode {
    /// Seconds, updated every second.
    #[default]
    Realtime,
    /// Seconds, updated every ten seconds.
    Relaxed,
    /// The day of the month instead of seconds.
    Day,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[cfg_attr(test, derive(schemars::JsonSchema))]
pub enum CplMode {
    /// CPL toggles couple mode, in which frequencies are coupled one by one.
    #[default]
    Original,
    /// CPL couples all transmitting frequencies at once.
    Fast,
}

/// Appearance of the mini mode window.
#[derive(Debug, Clone, Serialize, Deserialize, Frontend)]
#[serde(default)]
#[cfg_attr(test, derive(schemars::JsonSchema), schemars(default))]
pub struct MiniModeConfig {
    /// Arrangement of the connection status indicator and the call queue.
    pub layout: MiniModeLayout,
    /// Whether call queue labels that don't fit scroll through their text. When disabled, they are
    /// cut off with an ellipsis.
    pub marquee_enabled: bool,
    /// Mini mode window position in physical pixels. Written by vacs.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, schemars(with = "Option<schema::WindowPosition>"))]
    #[frontend(skip)]
    pub position: Option<PhysicalPosition<i32>>,
}

impl Default for MiniModeConfig {
    fn default() -> Self {
        Self {
            layout: MiniModeLayout::default(),
            marquee_enabled: true,
            position: None,
        }
    }
}

/// Arrangement of the mini mode window.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[expect(
    clippy::enum_variant_names,
    reason = "the variants are written to the config, where the prefix makes them self-explanatory"
)]
pub enum MiniModeLayout {
    /// The connection status indicator sits left of the call queue.
    #[default]
    IndicatorLeft,
    /// The connection status indicator sits right of the call queue.
    IndicatorRight,
    /// Only the connection status indicator, without the call queue.
    IndicatorOnly,
}

impl MiniModeLayout {
    /// Size of the mini mode window. Logical, since the mini mode is laid out in CSS pixels at
    /// zoom 1.
    pub fn window_size(self) -> LogicalSize<f64> {
        match self {
            Self::IndicatorLeft | Self::IndicatorRight => LogicalSize::new(328.0, 48.0),
            Self::IndicatorOnly => LogicalSize::new(48.0, 48.0),
        }
    }
}

impl ClientConfig {
    pub fn max_signaling_reconnect_attempts(&self) -> u8 {
        if self.signaling_auto_reconnect { 8 } else { 0 }
    }

    pub fn default_window_size<P>(provider: &P) -> Result<PhysicalSize<u32>, Error>
    where
        P: WindowProvider + ?Sized,
    {
        Ok(LogicalSize::new(
            1000.0f64,
            if cfg!(target_os = "macos") {
                781.0f64
            } else {
                753.0f64
            },
        )
        .to_physical(provider.scale_factor()?))
    }

    pub fn update_window_state<P>(&mut self, provider: &P) -> Result<(), Error>
    where
        P: WindowProvider + ?Sized,
    {
        let window = provider.window()?;
        if window.is_minimized().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
            log::debug!("Window is minimized or maximized, skipping window state update");
            return Ok(());
        }

        let size = window.size()?;
        if size.width == 0 || size.height == 0 {
            log::debug!("Window size is 0, skipping window state update");
            return Ok(());
        }

        let position = window.position()?;

        self.position = Some(position);
        self.size = Some(size);
        self.size_is_content = true;

        log::debug!(
            "Updating window position to {:?} and size to {:?}",
            self.position.unwrap(),
            self.size.unwrap()
        );
        Ok(())
    }

    fn restorable_size(&self, platform: Platform) -> Option<PhysicalSize<u32>> {
        if platform == Platform::LinuxWayland && !self.size_is_content {
            if let Some(size) = self.size {
                log::info!("Discarding window size {size:?} persisted including decorations");
            }
            return None;
        }
        self.size
    }

    /// Restores the saved position and size, and returns the size it requested, if any.
    pub fn restore_window_state<P>(&self, provider: &P) -> Result<Option<PhysicalSize<u32>>, Error>
    where
        P: WindowProvider + ?Sized,
    {
        let window = provider.window()?;

        log::debug!(
            "Restoring window position to {:?} and size to {:?}",
            self.position,
            self.size
        );

        if let Some(position) = self.position {
            let size = self.size.unwrap_or(Self::default_window_size(&window)?);
            Self::set_window_position(position, size, provider)?;
        }

        let Some(mut size) = self.restorable_size(*Platform::get()) else {
            return Ok(None);
        };
        if size.width == 0 || size.height == 0 {
            log::warn!("Window size {size:?} is 0, restoring default size");
            size = Self::default_window_size(&window)?;
        }

        window
            .set_size(size)
            .context("Failed to set main window size")?;

        Ok(Some(size))
    }

    /// Moves the window to `position`, unless a window of `size` placed there would not intersect
    /// any connected monitor.
    pub fn set_window_position<P>(
        position: PhysicalPosition<i32>,
        size: impl Into<Size>,
        provider: &P,
    ) -> Result<(), Error>
    where
        P: WindowProvider + ?Sized,
    {
        let window = provider.window()?;
        let size = size.into();

        for m in window
            .available_monitors()
            .context("Failed to get available monitors")?
        {
            let PhysicalPosition { x, y } = *m.position();
            let PhysicalSize { width, height } = *m.size();

            let left = x;
            let right = x + width as i32;
            let top = y;
            let bottom = y + height as i32;

            let size: PhysicalSize<i32> = size.to_physical(m.scale_factor());

            let intersects = [
                (position.x, position.y),
                (position.x + size.width, position.y),
                (position.x, position.y + size.height),
                (position.x + size.width, position.y + size.height),
            ]
            .into_iter()
            .any(|(x, y)| x >= left && x < right && y >= top && y < bottom);

            if intersects {
                window
                    .set_position(position)
                    .context("Failed to set window position")?;
                break;
            }
        }

        Ok(())
    }
}

/// Various settings regarding calls.
#[derive(Debug, Clone, Serialize, Deserialize, Frontend)]
#[cfg_attr(test, derive(schemars::JsonSchema))]
pub struct CallConfig {
    /// Toggles highlighting of incoming call target DA keys.
    #[serde(default = "default_true")]
    pub highlight_incoming_call_target: bool,
    /// Enables the priority call ringtone and visual highlighting. If disabled, Priority calls will still be received, but not handled differently.
    #[serde(default = "default_true")]
    pub enable_priority_calls: bool,
    /// Enables sound effect when a call is established
    #[serde(default = "default_true")]
    pub enable_call_start_sound: bool,
    /// Enables sound effect when the call is ended
    #[serde(default = "default_true")]
    pub enable_call_end_sound: bool,
    /// Enables sound effect when a participant joined a conference call
    #[serde(default = "default_true")]
    pub enable_participant_joined_sound: bool,
    /// Enables sound effect when a participant left a conference call
    #[serde(default = "default_true")]
    pub enable_participant_left_sound: bool,
    /// Enables default call source selection based on the dataset position
    #[serde(default = "default_true")]
    pub use_default_call_sources: bool,
    /// Forces call audio to always be relayed via a TURN server instead of attempting a direct
    /// peer-to-peer connection. Helps with one-way audio issues caused by VPNs (e.g. Cloudflare
    /// WARP) at the cost of slightly higher latency.
    #[serde(default)]
    pub force_relay: bool,
    /// Ends the active call when an incoming call is accepted by clicking it. An outgoing call
    /// that is still ringing keeps blocking the accept, and the accept call keybind is unaffected.
    #[serde(default = "default_true")]
    pub end_active_call_on_accept: bool,
}

fn default_true() -> bool {
    true
}

impl Default for CallConfig {
    fn default() -> Self {
        Self {
            highlight_incoming_call_target: true,
            enable_priority_calls: true,
            enable_call_start_sound: true,
            enable_call_end_sound: true,
            enable_participant_joined_sound: true,
            enable_participant_left_sound: true,
            use_default_call_sources: true,
            force_relay: false,
            end_active_call_on_accept: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[cfg_attr(test, derive(schemars::JsonSchema))]
pub struct ClientPageSettings {
    /// Named configs for different client page configurations.
    /// Users can switch between configs in the UI.
    #[serde(default)]
    pub configs: HashMap<String, ClientPageConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontendClientPageSettings {
    selected: Option<String>,
    configs: HashMap<String, FrontendClientPageConfig>,
}

impl From<&AppConfig> for FrontendClientPageSettings {
    fn from(config: &AppConfig) -> Self {
        FrontendClientPageSettings {
            selected: config.client.selected_client_page_config.clone(),
            configs: config
                .client_page
                .configs
                .iter()
                .map(|(k, v)| (k.clone(), v.clone().into()))
                .collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontendClientPageConfig {
    pub include: Vec<String>,
    pub exclude: Vec<String>,
    pub priority: Vec<String>,
    pub frequencies: FrequencyDisplayMode,
    pub grouping: ClientGroupMode,
}

impl Default for FrontendClientPageConfig {
    fn default() -> Self {
        Self::from(ClientPageConfig::default())
    }
}

impl From<ClientPageConfig> for FrontendClientPageConfig {
    fn from(client_page_config: ClientPageConfig) -> Self {
        Self {
            include: client_page_config.include,
            exclude: client_page_config.exclude,
            priority: client_page_config.priority,
            frequencies: client_page_config.frequencies,
            grouping: client_page_config.grouping,
        }
    }
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct PersistedClientConfig {
    pub client: ClientConfig,
}

impl From<ClientConfig> for PersistedClientConfig {
    fn from(client: ClientConfig) -> Self {
        Self { client }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scroll_cue_arrows_default_to_enabled_for_existing_configs() {
        let mut value = toml::Value::try_from(ClientConfig::default()).unwrap();
        value
            .as_table_mut()
            .unwrap()
            .remove("scroll_cue_arrows_enabled");

        let config: ClientConfig = value.try_into().unwrap();

        assert!(config.scroll_cue_arrows_enabled);
    }

    #[test]
    fn mini_mode_defaults_for_existing_configs() {
        let mut value = toml::Value::try_from(ClientConfig::default()).unwrap();
        value.as_table_mut().unwrap().remove("mini_mode");

        let config: ClientConfig = value.try_into().unwrap();

        assert_eq!(config.mini_mode.layout, MiniModeLayout::IndicatorLeft);
        assert!(config.mini_mode.marquee_enabled);
    }

    #[test]
    fn mini_mode_fills_in_missing_fields() {
        let mut value = toml::Value::try_from(ClientConfig::default()).unwrap();
        let mini_mode: toml::Value = toml::from_str(r#"layout = "IndicatorRight""#).unwrap();
        value
            .as_table_mut()
            .unwrap()
            .insert("mini_mode".into(), mini_mode);

        let config: ClientConfig = value.try_into().unwrap();

        assert_eq!(config.mini_mode.layout, MiniModeLayout::IndicatorRight);
        assert!(config.mini_mode.marquee_enabled);
    }

    #[test]
    fn mini_mode_layout_names_and_sizes() {
        for (layout, name, size) in [
            (
                MiniModeLayout::IndicatorLeft,
                "IndicatorLeft",
                (328.0, 48.0),
            ),
            (
                MiniModeLayout::IndicatorRight,
                "IndicatorRight",
                (328.0, 48.0),
            ),
            (MiniModeLayout::IndicatorOnly, "IndicatorOnly", (48.0, 48.0)),
        ] {
            assert_eq!(serde_json::to_value(layout).unwrap(), name);
            assert_eq!(
                layout.window_size(),
                LogicalSize::new(size.0, size.1),
                "{name}"
            );
        }
    }

    #[test]
    fn frontend_mini_mode_config_omits_the_position() {
        let config = MiniModeConfig {
            layout: MiniModeLayout::IndicatorOnly,
            marquee_enabled: false,
            position: Some(PhysicalPosition::new(10, 20)),
        };

        let frontend = serde_json::to_value(FrontendMiniModeConfig::from(config)).unwrap();
        assert_eq!(
            frontend,
            serde_json::json!({"layout": "IndicatorOnly", "marqueeEnabled": false})
        );

        let back: MiniModeConfig = serde_json::from_value::<FrontendMiniModeConfig>(frontend)
            .unwrap()
            .try_into()
            .unwrap();
        assert_eq!(back.position, None);
    }

    #[test]
    fn mini_mode_position_round_trips_through_the_persisted_config() {
        let mut client = ClientConfig::default();
        let persisted = toml::to_string(&PersistedClientConfig::from(client.clone())).unwrap();
        let value: toml::Value = toml::from_str(&persisted).unwrap();
        assert!(value["client"]["mini_mode"].get("position").is_none());

        client.mini_mode.position = Some(PhysicalPosition::new(-1920, 40));
        let persisted = toml::to_string(&PersistedClientConfig::from(client)).unwrap();
        let value: toml::Value = toml::from_str(&persisted).unwrap();
        let client: ClientConfig = value["client"].clone().try_into().unwrap();

        assert_eq!(
            client.mini_mode.position,
            Some(PhysicalPosition::new(-1920, 40))
        );
    }

    fn config_with_size(size_is_content: bool) -> ClientConfig {
        ClientConfig {
            size: Some(PhysicalSize::new(1090, 891)),
            size_is_content,
            ..Default::default()
        }
    }

    #[test]
    fn wayland_discards_a_size_persisted_including_decorations() {
        assert_eq!(
            config_with_size(false).restorable_size(Platform::LinuxWayland),
            None
        );
    }

    #[test]
    fn wayland_restores_a_content_size() {
        assert_eq!(
            config_with_size(true).restorable_size(Platform::LinuxWayland),
            Some(PhysicalSize::new(1090, 891))
        );
    }

    #[test]
    fn other_platforms_restore_a_size_without_the_content_flag() {
        for platform in [Platform::LinuxX11, Platform::Windows, Platform::MacOs] {
            assert_eq!(
                config_with_size(false).restorable_size(platform),
                Some(PhysicalSize::new(1090, 891))
            );
        }
    }
}
