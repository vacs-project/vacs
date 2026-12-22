use crate::app::state::AppState;
use crate::app::state::frontend::{FrontendErrorEmitter, FrontendStateHandle};
use crate::app::window::{WindowProvider, window_title};
use crate::app::{
    AppFolder, ClientConfig, ClockMode, CplMode, FrontendCallConfig, FrontendClientPageSettings,
    FrontendMiniModeConfig, MiniModeConfig, PersistedClientConfig, UpdateInfo, get_update,
    open_app_folder, open_fatal_error_dialog,
};
use crate::audio::manager::AudioManagerHandle;
use crate::audio::source_type::SourceType;
use crate::build::VersionInfo;
use crate::config::{AppConfig, CLIENT_SETTINGS_FILE_NAME, Persistable};
use crate::error::{Error, FrontendError};
use crate::platform::Capabilities;
use anyhow::Context;
use notify_debouncer_full::notify::{EventKind, RecursiveMode};
use notify_debouncer_full::{DebounceEventResult, new_debouncer};
use serde::Deserialize;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalSize, State, WebviewWindow};
use vacs_signaling::protocol::profile::ProfileId;
use vacs_vatsim::coverage::profile::Profile;

/// Returns the errors raised during startup.
#[tauri::command]
pub async fn app_frontend_ready(
    app: AppHandle,
    app_state: State<'_, AppState>,
    window: WebviewWindow,
) -> Result<Vec<FrontendError>, Error> {
    log::info!("Frontend ready");
    let capabilities = Capabilities::default();

    #[cfg(target_os = "linux")]
    window.eval("document.body.classList.add('linux')").ok();

    // A reloaded frontend always starts in the main window.
    if let Err(err) = set_mini_mode_enabled(&app, &app_state, &window, false).await {
        log::warn!("Failed to leave mini mode: {err}");
    }

    let state = app_state.lock().await;
    if let Err(err) = state.config.client.restore_window_state(&app) {
        log::warn!("Failed to restore saved window state: {err}");
    }

    if state.config.client.always_on_top {
        if capabilities.always_on_top {
            if let Err(err) = apply_always_on_top(&window, true, false, &capabilities) {
                log::warn!("Failed to set main window to be always on top: {err}");
            } else {
                log::debug!("Set main window to be always on top");
            }
        } else {
            log::warn!(
                "Your platform ({}) does not support always on top windows, setting is ignored.",
                capabilities.platform
            );
        }
    }

    if state.config.client.fullscreen {
        if let Err(err) = window.set_fullscreen(true) {
            log::warn!("Failed to set main window to be fullscreen: {err}");
        } else {
            log::debug!("Set main window to be fullscreen");
        }
    }

    if (state.config.client.zoom_level - 1.0f64).abs() > f64::EPSILON {
        if let Err(err) = window.set_zoom(state.config.client.zoom_level) {
            log::warn!("Failed to restore window zoom level: {err}");
        } else {
            log::debug!(
                "Restored window zoom level to {}",
                state.config.client.zoom_level
            );
        }
    }

    if let Err(err) = window.show() {
        log::error!("Failed to show window: {err}");

        open_fatal_error_dialog(
            &app,
            "Failed to show main window. Check your logs for further details.",
        );

        app.exit(1);
    };

    let frontend_state = app.state::<FrontendStateHandle>();
    frontend_state.set_ready();

    Ok(frontend_state.take_pending_errors())
}

// Async keeps the body off the webview's event loop, and the blocking pool keeps the directory
// creation and the fork off the shared tokio workers. open_app_folder itself stays sync for the
// fatal-error dialog, whose startup call sites have no runtime to hand off to; the app is about
// to exit there anyway.
#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_open_folder(app: AppHandle, folder: AppFolder) -> Result<(), Error> {
    tokio::task::spawn_blocking(move || open_app_folder(&app, folder))
        .await
        .context("Folder opener task panicked")??;
    Ok(())
}

// The scheme allowlist lives in external::open_url, so every caller gets it.
#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_open_url(url: String) -> Result<(), Error> {
    crate::external::open_url_detached(url)
        .await
        .context("Failed to open URL")?;
    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_check_for_update(app: AppHandle) -> Result<UpdateInfo, Error> {
    let current_version = VersionInfo::gather().version.to_string();

    if cfg!(debug_assertions) {
        log::info!("Debug build, skipping update check");
        return Ok(UpdateInfo {
            current_version,
            new_version: None,
            required: false,
        });
    }

    let update_info = if let Some(update) = get_update(&app).await? {
        let required = update
            .raw_json
            .get("required")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        log::info!("Update available. Required: {required}");

        UpdateInfo {
            current_version,
            new_version: Some(update.version),
            required,
        }
    } else {
        log::info!("No update available");
        UpdateInfo {
            current_version,
            new_version: None,
            required: false,
        }
    };

    Ok(update_info)
}

#[tauri::command]
pub fn app_get_version() -> String {
    VersionInfo::gather().version.to_string()
}

/// The E2E harness terminates app instances with SIGKILL via this pid so no
/// graceful-close side effects (cookie or config persistence) can leak state
/// between test processes.
#[cfg(feature = "e2e")]
#[tauri::command]
pub fn app_process_id() -> u32 {
    std::process::id()
}

#[tauri::command]
pub fn app_quit(app: AppHandle, window: WebviewWindow) {
    log::info!("Quitting");
    if let Err(err) = window.close() {
        log::error!("Failed to close window: {err}");
        app.exit(1);
    }
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_update(app: AppHandle) -> Result<(), Error> {
    if cfg!(debug_assertions) {
        log::info!("Debug build, skipping update");
        return Ok(());
    }

    if let Some(update) = get_update(&app).await? {
        log::info!(
            "Downloading and installing update. Version: {}",
            update.version
        );
        let mut downloaded = 0;
        update
            .download_and_install(
                |chunk_length, content_length| {
                    downloaded += chunk_length;
                    if let Some(content_length) = content_length {
                        let progress = (downloaded / (content_length as usize)) * 100;
                        app.emit("update:progress", progress.clamp(0, 100)).ok();
                    }
                },
                || {
                    log::debug!("Download finished");
                },
            )
            .await
            .context("Failed to download and install the update")?;

        log::info!("Update installed. Restarting...");
        app.restart();
    } else {
        log::warn!("Tried to update without an update being available");
    }

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_platform_capabilities() -> Result<Capabilities, Error> {
    Ok(Capabilities::default())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_always_on_top(app_state: State<'_, AppState>) -> Result<bool, Error> {
    Ok(app_state.lock().await.config.client.always_on_top)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_always_on_top(
    window: WebviewWindow,
    app: AppHandle,
    app_state: State<'_, AppState>,
    always_on_top: bool,
) -> Result<bool, Error> {
    let capabilities = Capabilities::default();
    if !capabilities.always_on_top {
        return Err(Error::CapabilityNotAvailable("Always on top".to_string()));
    }

    let persisted_client_config: PersistedClientConfig = {
        let mut state = app_state.lock().await;
        apply_always_on_top(&window, always_on_top, state.mini_mode, &capabilities)?;
        state.config.client.always_on_top = always_on_top;
        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(persisted_client_config.client.always_on_top)
}

fn apply_always_on_top(
    window: &WebviewWindow,
    always_on_top: bool,
    mini_mode: bool,
    capabilities: &Capabilities,
) -> Result<(), Error> {
    window
        .set_always_on_top(always_on_top || mini_mode)
        .context("Failed to set always on top")?;
    window
        .set_title(&window_title(mini_mode, always_on_top, capabilities))
        .context("Failed to set window title")?;
    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_fullscreen(
    window: WebviewWindow,
    app: AppHandle,
    app_state: State<'_, AppState>,
    fullscreen: bool,
) -> Result<bool, Error> {
    let persisted_client_config: PersistedClientConfig = {
        let mut state = app_state.lock().await;

        state.config.client.fullscreen = fullscreen;

        if fullscreen {
            state
                .config
                .client
                .update_window_state(&app)
                .context("Failed to update window state")?;
            window
                .set_fullscreen(true)
                .context("Failed to enable fullscreen")?;
        } else {
            window
                .set_fullscreen(false)
                .context("Failed to disable fullscreen")?;

            // GTK adds its client-side titlebar to a requested size only once the window has
            // left fullscreen, so restoring earlier shrinks the content by the titlebar height.
            #[cfg(target_os = "linux")]
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;

            state
                .config
                .client
                .restore_window_state(&app)
                .context("Failed to restore window state")?;
        }

        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(persisted_client_config.client.fullscreen)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_reset_window_size(
    app: AppHandle,
    app_state: State<'_, AppState>,
    window: WebviewWindow,
) -> Result<(), Error> {
    log::debug!("Resetting window size");
    let persisted_client_config: PersistedClientConfig = {
        let mut state = app_state.lock().await;

        if state.config.client.fullscreen {
            state.config.client.fullscreen = false;
            window
                .set_fullscreen(false)
                .context("Failed to disable fullscreen")?;

            // Give window manager some time to update window size after disabling fullscreen to
            // avoid slight shrinking due to the way decorations apply (mainly under Wayland/KDE Plasma).
            #[cfg(target_os = "linux")]
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }

        window
            .set_size(ClientConfig::default_window_size(&window)?)
            .context("Failed to reset window size")?;

        window
            .set_zoom(1.0)
            .context("Failed to reset window zoom")?;
        state.config.client.zoom_level = 1.0f64;

        #[cfg(target_os = "linux")]
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;

        state
            .config
            .client
            .update_window_state(&app)
            .context("Failed to update window state")?;

        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ZoomLevelChange {
    Increase,
    Decrease,
    Reset,
}

pub const ZOOM_FACTOR: f64 = 0.05f64;

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_change_zoom_level(
    app: AppHandle,
    app_state: State<'_, AppState>,
    window: WebviewWindow,
    change: ZoomLevelChange,
) -> Result<(), Error> {
    let persisted_client_config: PersistedClientConfig = {
        let mut state = app_state.lock().await;

        let zoom_level = match change {
            ZoomLevelChange::Increase => state.config.client.zoom_level + ZOOM_FACTOR,
            ZoomLevelChange::Decrease => {
                (state.config.client.zoom_level - ZOOM_FACTOR).max(ZOOM_FACTOR)
            }
            ZoomLevelChange::Reset => 1.0f64,
        };
        window
            .set_zoom(zoom_level)
            .context("Failed to set window zoom")?;

        state.config.client.zoom_level = zoom_level;
        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_call_config(
    app_state: State<'_, AppState>,
) -> Result<FrontendCallConfig, Error> {
    Ok(app_state.lock().await.config.client.call.clone().into())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_call_config(
    app: AppHandle,
    app_state: State<'_, AppState>,
    audio_manager: State<'_, AudioManagerHandle>,
    call_config: FrontendCallConfig,
) -> Result<(), Error> {
    let persisted_client_config: PersistedClientConfig = {
        let mut state = app_state.lock().await;

        if call_config.enable_call_start_sound && !state.config.client.call.enable_call_start_sound
        {
            audio_manager.read().restart(SourceType::CallStart);
        } else if call_config.enable_call_end_sound
            && !state.config.client.call.enable_call_end_sound
        {
            audio_manager.read().restart(SourceType::CallEnd);
        } else if call_config.enable_participant_joined_sound
            && !state.config.client.call.enable_participant_joined_sound
        {
            audio_manager.read().restart(SourceType::ParticipantJoined);
        } else if call_config.enable_participant_left_sound
            && !state.config.client.call.enable_participant_left_sound
        {
            audio_manager.read().restart(SourceType::ParticipantLeft);
        }

        state.config.client.call = call_config.try_into()?;
        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_load_test_profile(
    app: AppHandle,
    app_state: State<'_, AppState>,
    path: Option<String>,
) -> Result<Option<PathBuf>, Error> {
    let path = match path {
        Some(path) => PathBuf::from(path),
        None => {
            match rfd::AsyncFileDialog::new()
                .set_title("Select a custom profile file")
                .add_filter("vacs Profile", &["toml", "json"])
                .pick_file()
                .await
                .map(|p| p.path().to_path_buf())
            {
                Some(path) => path,
                None => {
                    let state = app.state::<AppState>();
                    let mut state = state.lock().await;
                    if state.test_profile_watcher.take().is_some() {
                        log::debug!("Stopped watching test profile");
                    }
                    return Ok(None);
                }
            }
        }
    };

    match Profile::load(&path) {
        Ok(profile) => {
            log::debug!("Loaded test profile: {:?}", profile);
            let profile = vacs_signaling::protocol::profile::Profile::from(&profile);
            app.emit("signaling:test-profile", profile).ok();
        }
        Err(err) => {
            log::warn!("Failed to load test profile: {err}");
            app.emit_frontend_error(FrontendError::new(
                "Profile error",
                format!("Failed to load test profile: {err}"),
            ));
        }
    };

    let mut state = app_state.lock().await;
    if state.config.client.test_profile_watcher_delay_ms > 0
        && let Some(parent) = path.parent()
    {
        let path_clone = path.clone();
        let app = app.clone();

        let debouncer = new_debouncer(
            Duration::from_millis(state.config.client.test_profile_watcher_delay_ms),
            None,
            move |res: DebounceEventResult| match res {
                Ok(events) => {
                    if events.iter().any(|e| {
                        matches!(e.kind, EventKind::Create(_) | EventKind::Modify(_))
                            && e.paths.iter().any(|p| p == &path_clone)
                    }) {
                        log::debug!("Test profile changed, reloading");
                        match Profile::load(&path_clone) {
                            Ok(profile) => {
                                log::debug!("Reloaded test profile: {:?}", profile);
                                let profile =
                                    vacs_signaling::protocol::profile::Profile::from(&profile);
                                app.emit("signaling:test-profile", profile).ok();
                            }
                            Err(err) => {
                                log::warn!("Failed to reload test profile: {err}");
                                app.emit_frontend_error(FrontendError::new(
                                    "Profile error",
                                    format!("Failed to reload test profile: {err}"),
                                ));
                            }
                        }
                    }
                }
                Err(err) => log::warn!(
                    "Received error watching test profile parent directory for changes: {err:?}"
                ),
            },
        );

        match debouncer {
            Ok(mut debouncer) => {
                if let Err(err) = debouncer.watch(parent, RecursiveMode::NonRecursive) {
                    log::warn!("Failed to start watcher for test profile: {err}");
                } else {
                    log::trace!(
                        "Started watching parent directory {parent:?} for changes to test profile {path:?}"
                    );
                    state.test_profile_watcher = Some(debouncer);
                }
            }
            Err(err) => {
                log::error!("Failed to create debouncer: {err}");
            }
        }
    }

    Ok(Some(path))
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_unload_test_profile(app_state: State<'_, AppState>) -> Result<(), Error> {
    let mut state = app_state.lock().await;
    if state.test_profile_watcher.take().is_some() {
        log::debug!("Stopped watching test profile");
    }
    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_client_page_settings(
    app_state: State<'_, AppState>,
) -> Result<FrontendClientPageSettings, Error> {
    let config = {
        let state = app_state.lock().await;
        FrontendClientPageSettings::from(&state.config)
    };
    Ok(config)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_selected_client_page_config(
    app: AppHandle,
    app_state: State<'_, AppState>,
    config_name: Option<String>,
) -> Result<(), Error> {
    let config: PersistedClientConfig = {
        let mut state = app_state.lock().await;
        state.config.client.selected_client_page_config = config_name;

        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_load_extra_client_page_config(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<Option<PathBuf>, Error> {
    log::debug!("Loading extra client page config");

    let path = match rfd::AsyncFileDialog::new()
        .set_title("Select a client page configuration file")
        .add_filter("vacs client page config", &["toml"])
        .pick_file()
        .await
        .map(|p| p.path().to_path_buf())
    {
        Some(path) => path,
        None => return Ok(None),
    };

    log::debug!("Picked extra client page config file: {path:?}");

    let persisted_client_config = {
        let mut state = app_state.lock().await;
        if state
            .config
            .client
            .extra_client_page_config
            .as_ref()
            .is_some_and(|p| p == &path)
        {
            return Ok(Some(path));
        }

        state.config.client.extra_client_page_config = Some(path.to_string_lossy().to_string());
        PersistedClientConfig::from(state.config.client.clone())
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    log::debug!("Reloading configuration");
    let new_config = AppConfig::parse(&config_dir).context("Failed to reload configuration")?;

    app_state.lock().await.config = new_config.clone();

    let client_page_config = FrontendClientPageSettings::from(&new_config);
    app.emit("signaling:client-page-config", client_page_config)
        .ok();

    Ok(Some(path))
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_clock_mode(app_state: State<'_, AppState>) -> Result<ClockMode, Error> {
    Ok(app_state.lock().await.config.client.clock_mode)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_clock_mode(
    app: AppHandle,
    app_state: State<'_, AppState>,
    clock_mode: ClockMode,
) -> Result<(), Error> {
    let config: PersistedClientConfig = {
        let mut state = app_state.lock().await;
        state.config.client.clock_mode = clock_mode;

        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_cpl_mode(app_state: State<'_, AppState>) -> Result<CplMode, Error> {
    Ok(app_state.lock().await.config.client.cpl_mode)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_cpl_mode(
    app: AppHandle,
    app_state: State<'_, AppState>,
    cpl_mode: CplMode,
) -> Result<(), Error> {
    let config: PersistedClientConfig = {
        let mut state = app_state.lock().await;
        state.config.client.cpl_mode = cpl_mode;

        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_split_profile_width(
    app: AppHandle,
    app_state: State<'_, AppState>,
    profile_id: ProfileId,
    width: Option<u16>,
) -> Result<(), Error> {
    let config: PersistedClientConfig = {
        let mut state = app_state.lock().await;

        match width {
            Some(width) => state
                .config
                .client
                .split_profile_widths
                .insert(profile_id, width),
            None => state.config.client.split_profile_widths.remove(&profile_id),
        };

        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_scroll_cue_arrows_enabled(
    app_state: State<'_, AppState>,
) -> Result<bool, Error> {
    Ok(app_state
        .lock()
        .await
        .config
        .client
        .scroll_cue_arrows_enabled)
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_scroll_cue_arrows_enabled(
    app: AppHandle,
    app_state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), Error> {
    let persisted_client_config = {
        let mut state = app_state.lock().await;

        if state.config.client.scroll_cue_arrows_enabled == enabled {
            return Ok(());
        }

        state.config.client.scroll_cue_arrows_enabled = enabled;
        PersistedClientConfig::from(state.config.client.clone())
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_get_mini_mode_config(
    app_state: State<'_, AppState>,
) -> Result<FrontendMiniModeConfig, Error> {
    Ok(app_state
        .lock()
        .await
        .config
        .client
        .mini_mode
        .clone()
        .into())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_mini_mode_config(
    app: AppHandle,
    app_state: State<'_, AppState>,
    mini_mode_config: FrontendMiniModeConfig,
) -> Result<(), Error> {
    let persisted_client_config = {
        let mut state = app_state.lock().await;
        let mut mini_mode: MiniModeConfig = mini_mode_config.try_into()?;
        // The frontend doesn't know the window position, so keep the one written by vacs.
        mini_mode.position = state.config.client.mini_mode.position;

        // A remote client can change the layout while the window is in mini mode.
        let size = mini_mode.layout.window_size();
        if state.mini_mode && size != state.config.client.mini_mode.layout.window_size() {
            lock_mini_mode_window_size(&app.window()?, size)?;
        }

        state.config.client.mini_mode = mini_mode;
        PersistedClientConfig::from(state.config.client.clone())
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}

/// Waits until AppKit has taken the window out of fullscreen, for at most five seconds.
///
/// tao reports the window as windowed as soon as the exit is requested, but AppKit aborts the app
/// when the style mask drops the fullscreen flag before the exit animation has begun.
#[cfg(target_os = "macos")]
async fn wait_for_fullscreen_exit(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowStyleMask};

    for _ in 0..250 {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let queued = window.with_webview(move |webview| {
            // SAFETY: with_webview runs on the main thread while the window is alive.
            let ns_window = unsafe { &*webview.ns_window().cast::<NSWindow>() };
            let _ = tx.send(
                ns_window
                    .styleMask()
                    .contains(NSWindowStyleMask::FullScreen),
            );
        });
        if queued.is_err() || !matches!(rx.await, Ok(true)) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    log::warn!("Window did not leave fullscreen in time");
}

/// Waits until the window has left the maximized state, for at most a second.
///
/// tao queues the unmaximize but resizes immediately, so a size set before the queue has run is
/// overwritten with the size from before maximizing.
#[cfg(target_os = "macos")]
async fn wait_for_unmaximize(window: &WebviewWindow) {
    for _ in 0..100 {
        if !window.is_maximized().unwrap_or(false) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    log::warn!("Window did not leave the maximized state in time");
}

/// Waits until the window reports `size`, for at most half a second.
async fn wait_for_window_size(window: &WebviewWindow, size: PhysicalSize<u32>) {
    for _ in 0..50 {
        if WindowProvider::size(window).is_ok_and(|current| current == size) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    log::debug!("Window did not report the requested size {size:?} in time");
}

fn set_default_window_size(
    app: &AppHandle,
    window: &WebviewWindow,
) -> Result<PhysicalSize<u32>, Error> {
    let size = ClientConfig::default_window_size(app)?;
    window
        .set_size(size)
        .context("Failed to set default main window size")?;
    Ok(size)
}

/// Fixes the window to `size`. The max size is cleared first, so a min size larger than the
/// current max size is never set when switching to a larger mini mode layout.
fn lock_mini_mode_window_size(window: &WebviewWindow, size: LogicalSize<f64>) -> Result<(), Error> {
    window
        .set_max_size(None::<PhysicalSize<u32>>)
        .context("Failed to clear mini mode max size")?;
    window
        .set_min_size(Some(size))
        .context("Failed to set mini mode min size")?;
    window
        .set_max_size(Some(size))
        .context("Failed to set mini mode max size")?;
    window
        .set_size(size)
        .context("Failed to set mini mode size")?;
    Ok(())
}

#[tauri::command]
#[vacs_macros::log_err]
pub async fn app_set_mini_mode_enabled(
    app: AppHandle,
    app_state: State<'_, AppState>,
    window: WebviewWindow,
    enabled: bool,
) -> Result<(), Error> {
    set_mini_mode_enabled(&app, &app_state, &window, enabled).await
}

async fn set_mini_mode_enabled(
    app: &AppHandle,
    app_state: &AppState,
    window: &WebviewWindow,
    enabled: bool,
) -> Result<(), Error> {
    // mini_mode is committed only after the window changes, so a second call must wait for the
    // first instead of returning early on the stale state.
    static TRANSITION: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _transition = TRANSITION.lock().await;

    // Window getters wait for the main thread, which the close handler blocks on the app lock, so
    // the window is changed on a snapshot without holding the lock.
    let (mut client_config, mut maximized_before_mini_mode) = {
        let state = app_state.lock().await;
        if state.mini_mode == enabled {
            return Ok(());
        }
        (
            state.config.client.clone(),
            state.maximized_before_mini_mode,
        )
    };

    if enabled {
        maximized_before_mini_mode =
            !client_config.fullscreen && window.is_maximized().unwrap_or(false);

        if client_config.fullscreen {
            // The normal window state was saved when entering fullscreen.
            window
                .set_fullscreen(false)
                .context("Failed to disable fullscreen")?;

            // GTK adds its client-side titlebar to a requested size only once the window has
            // left fullscreen.
            #[cfg(target_os = "linux")]
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;

            #[cfg(target_os = "macos")]
            wait_for_fullscreen_exit(window).await;
        } else if maximized_before_mini_mode {
            // The normal window state is kept from before maximizing.
            window.unmaximize().context("Failed to unmaximize window")?;

            #[cfg(target_os = "linux")]
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;

            #[cfg(target_os = "macos")]
            wait_for_unmaximize(window).await;
        } else {
            client_config
                .update_window_state(app)
                .context("Failed to update main window state")?;
        }
    } else if !window.is_minimized().unwrap_or(false) {
        client_config.mini_mode.position = Some(window.position()?);
    }

    // GTK clamps a non-resizable window to at least its default size,
    // so Linux relies on the min/max size lock alone.
    #[cfg(not(target_os = "linux"))]
    window
        .set_resizable(!enabled)
        .context("Failed to set window resizable")?;

    // Windows ignores the alpha when painting the window, and only black without alpha blends as
    // fully transparent.
    let background_color = if enabled {
        tauri::window::Color(0, 0, 0, 0)
    } else {
        tauri::window::Color(181, 187, 198, 255)
    };
    window
        .set_background_color(Some(background_color))
        .context("Failed to set window background color")?;

    window
        .set_shadow(!enabled)
        .context("Failed to set window shadow")?;

    apply_always_on_top(
        window,
        client_config.always_on_top,
        enabled,
        Capabilities::get(),
    )?;

    // The mini mode layout is sized for zoom 1.
    window
        .set_zoom(if enabled {
            1.0f64
        } else {
            client_config.zoom_level
        })
        .context("Failed to set window zoom")?;

    // set_decorations applies its changes asynchronously, so it must be the last change made to
    // the window before its size and position are updated.
    window
        .set_decorations(!enabled)
        .context("Failed to set window decorations")?;

    if enabled {
        let size = client_config.mini_mode.layout.window_size();
        lock_mini_mode_window_size(window, size)?;

        // X11 window managers keep a moved window on screen at the size they know, so a main
        // window moved near an edge is pushed back. GTK resizes after this returns.
        if let Some(mini_mode_position) = client_config.mini_mode.position {
            let scale_factor = window
                .scale_factor()
                .context("Failed to get window scale factor")?;
            wait_for_window_size(window, size.to_physical(scale_factor)).await;

            ClientConfig::set_window_position(mini_mode_position, size, app)
                .context("Failed to set mini mode position")?;
        }
    } else {
        window
            .set_min_size(None::<PhysicalSize<u32>>)
            .context("Failed to clear mini mode min size")?;
        window
            .set_max_size(None::<PhysicalSize<u32>>)
            .context("Failed to clear mini mode max size")?;

        // GTK adds the shadow of its client-side decorations to a requested size only once the
        // decorations are back, so restoring earlier grows the content by the shadow.
        #[cfg(target_os = "linux")]
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;

        let restored_size = match client_config
            .restore_window_state(app)
            .context("Failed to restore main window state")?
        {
            Some(size) => size,
            // Without a saved size the window would keep the mini size, which the window manager
            // then also restores when the user un-maximizes the window.
            None => set_default_window_size(app, window)?,
        };

        // GTK applies the size after this command returns. Until then, entering mini mode again
        // would save the mini window size as the main window size.
        wait_for_window_size(window, restored_size).await;

        if client_config.fullscreen {
            window
                .set_fullscreen(true)
                .context("Failed to enable fullscreen")?;
        } else if maximized_before_mini_mode {
            window.maximize().context("Failed to maximize window")?;
        }
    }

    let persisted_client_config: PersistedClientConfig = {
        let mut state = app_state.lock().await;
        let client = &mut state.config.client;
        client.position = client_config.position;
        client.size = client_config.size;
        client.size_is_content = client_config.size_is_content;
        client.mini_mode.position = client_config.mini_mode.position;
        state.mini_mode = enabled;
        state.maximized_before_mini_mode = maximized_before_mini_mode;
        state.config.client.clone().into()
    };

    let config_dir = app
        .path()
        .app_config_dir()
        .expect("Cannot get config directory");
    persisted_client_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)?;

    Ok(())
}
