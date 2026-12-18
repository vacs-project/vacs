mod app;
mod audio;
mod auth;
mod build;
mod config;
mod error;
pub mod external;
mod keybinds;
pub mod platform;
mod playback;
mod radio;
mod remote;
mod secrets;
mod signaling;
mod utils;

use crate::app::PersistedClientConfig;
use crate::app::open_fatal_error_dialog;
use crate::app::state::audio::AppStateAudioExt;
use crate::app::state::frontend::FrontendState;
use crate::app::state::frontend::FrontendStateHandle;
use crate::app::state::http::HttpState;
use crate::app::state::keybinds::AppStateKeybindsExt;
use crate::app::state::playback::AppStatePlaybackExt;
use crate::app::state::radio::AppStateRadioExt;
use crate::app::state::{AppState, AppStateInner};
use crate::app::window::WindowProvider;
use crate::audio::manager::AudioManagerHandle;
use crate::build::VersionInfo;
use crate::config::{CLIENT_SETTINGS_FILE_NAME, Persistable};
use crate::error::{StartupError, StartupErrorExt};
use crate::keybinds::engine::KeybindEngineHandle;
use crate::keybinds::joystick::{JoystickService, JoystickServiceHandle};
use crate::platform::Capabilities;
use crate::playback::recorder::PlaybackRecorderHandle;
use crate::radio::RadioHandle;
use crate::remote::{RemoteServer, RemoteServerHandle};
use tauri::{App, Manager, RunEvent, WindowEvent};
use tokio::sync::Mutex as TokioMutex;

pub fn run() {
    #[cfg(not(feature = "e2e"))]
    let (log_max_file_size, log_rotation) =
        (1_000_000, tauri_plugin_log::RotationStrategy::KeepSome(5));
    // All e2e instances share one log file, and rotating it at plugin init
    // races between parallel boots: the loser gets ENOENT and panics.
    #[cfg(feature = "e2e")]
    let (log_max_file_size, log_rotation) =
        (u128::MAX, tauri_plugin_log::RotationStrategy::KeepAll);

    let mut builder = tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .max_file_size(log_max_file_size)
                .rotation_strategy(log_rotation)
                .timezone_strategy(tauri_plugin_log::TimezoneStrategy::UseLocal)
                .level(log::LevelFilter::Warn)
                .level_for("vacs_client_lib", log::LevelFilter::Trace)
                .level_for("vacs_audio", log::LevelFilter::Trace)
                .level_for("vacs_signaling", log::LevelFilter::Trace)
                .level_for("vacs_vatsim", log::LevelFilter::Trace)
                .level_for("vacs_webrtc", log::LevelFilter::Trace)
                .level_for("trackaudio", log::LevelFilter::Trace)
                .build(),
        )
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::default().build())
        .plugin(tauri_plugin_prevent_default::debug())
        .setup(|app| {
            log::info!("{:?}", VersionInfo::gather());

            if rustls::crypto::aws_lc_rs::default_provider().install_default().is_err()  {
                log::error!("Failed to install rustls crypto provider");
                open_fatal_error_dialog(app.handle(), "Failed to install rustls crypto provider");
                return Err(anyhow::anyhow!("Failed to install rustls crypto provider").into());
            }

            #[cfg(all(target_os = "macos", not(feature = "e2e")))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;

                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    if let Some(url) = event.urls().first() {
                        app::handle_deep_link(handle.clone(), url.to_string());
                    }
                });
            }

            async fn setup(app: &mut App) -> Result<(), StartupError> {
                app.manage::<FrontendStateHandle>(FrontendState::new(app.handle().clone()));

                #[cfg(not(any(target_os = "macos", feature = "e2e")))]
                {
                    use anyhow::Context;
                    use tauri_plugin_deep_link::DeepLinkExt;

                    app.deep_link()
                        .register_all()
                        .context("Failed to register deep link")
                        .map_startup_err(StartupError::Other)?;
                }

                let capabilities = Capabilities::default();

                let state = AppStateInner::new(app.handle())?;

                let transmit_config = state.config.client.transmit_config.clone();
                let call_control_config = state.config.client.keybinds.clone();
                let keybind_engine = state.keybind_engine_handle();
                let remote_config = state.config.client.remote.clone();
                let radio = state.radio_handle();
                let radio_config = state.config.client.radio.clone();
                let radio_integration_enabled = state.config.client.radio.integration.is_some();

                app.manage::<HttpState>(HttpState::new(app.handle())?);
                app.manage::<AudioManagerHandle>(state.audio_manager_handle());
                app.manage::<PlaybackRecorderHandle>(
                    state.playback_recorder_handle(),
                );
                app.manage::<AppState>(TokioMutex::new(state));

                *radio.write() = radio_config
                    .radio(app.handle().clone())
                    .await
                    .map_startup_err(StartupError::Radio)?;

                app.manage::<RadioHandle>(radio);

                // Managed before the engine is configured: KeybindEngine::start
                // subscribes to the joystick service when a button binding exists.
                app.manage::<JoystickServiceHandle>(JoystickService::new());
                app.manage::<keybinds::commands::JoystickCaptureState>(Default::default());

                if capabilities.keybind_listener
                    || capabilities.keybind_emitter
                    || capabilities.joystick
                {
                    keybind_engine
                        .write()
                        .await
                        .set_config(&transmit_config, &call_control_config, radio_integration_enabled)
                        .await
                        .map_startup_err(StartupError::Keybinds)?;
                } else {
                    log::warn!("Your platform ({}) does not support keybind listener and emitter, skipping registration", capabilities.platform);
                }

                app.manage::<KeybindEngineHandle>(keybind_engine);

                let mut remote_handle = RemoteServer::new(app.handle().clone());
                if remote_config.enabled {
                    remote_handle.start(remote_config.listen_addr, remote_config.serve_frontend);
                } else {
                    log::info!("Remote control server is disabled");
                }
                app.manage::<RemoteServerHandle>(TokioMutex::new(remote_handle));

                Ok(())
            }

            if let Err(err) = tauri::async_runtime::block_on(setup(app)) {
                log::error!("Startup failed. Err: {err:?}");

                open_fatal_error_dialog(app.handle(), &err.to_string());

                return Err(anyhow::anyhow!("{err}").into());
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app::commands::app_check_for_update,
            app::commands::app_frontend_ready,
            app::commands::app_get_call_config,
            app::commands::app_get_client_page_settings,
            app::commands::app_get_clock_mode,
            app::commands::app_get_cpl_mode,
            app::commands::app_get_mini_mode_config,
            app::commands::app_get_scroll_cue_arrows_enabled,
            app::commands::app_get_version,
            app::commands::app_load_extra_client_page_config,
            app::commands::app_load_test_profile,
            app::commands::app_open_folder,
            app::commands::app_open_url,
            app::commands::app_platform_capabilities,
            #[cfg(feature = "e2e")]
            app::commands::app_process_id,
            app::commands::app_quit,
            app::commands::app_reset_window_size,
            app::commands::app_get_always_on_top,
            app::commands::app_set_always_on_top,
            app::commands::app_set_call_config,
            app::commands::app_set_clock_mode,
            app::commands::app_set_cpl_mode,
            app::commands::app_set_fullscreen,
            app::commands::app_set_mini_mode_config,
            app::commands::app_set_mini_mode_enabled,
            app::commands::app_set_scroll_cue_arrows_enabled,
            app::commands::app_set_selected_client_page_config,
            app::commands::app_set_split_profile_width,
            app::commands::app_change_zoom_level,
            app::commands::app_unload_test_profile,
            app::commands::app_update,
            audio::commands::audio_get_devices,
            audio::commands::audio_get_hosts,
            audio::commands::audio_get_ring_sounds,
            audio::commands::audio_get_volumes,
            audio::commands::audio_pick_ring_sound,
            audio::commands::audio_play_ui_click,
            audio::commands::audio_set_device,
            audio::commands::audio_set_host,
            audio::commands::audio_set_radio_prio,
            audio::commands::audio_set_ring_sound,
            audio::commands::audio_set_ring_sound_loop,
            audio::commands::audio_set_volume,
            audio::commands::audio_start_input_level_meter,
            audio::commands::audio_stop_input_level_meter,
            auth::commands::auth_check_session,
            auth::commands::auth_logout,
            auth::commands::auth_open_oauth_url,
            #[cfg(feature = "e2e")]
            auth::commands::auth_login_test,
            keybinds::commands::keybinds_cancel_joystick_capture,
            keybinds::commands::keybinds_capture_joystick_button,
            keybinds::commands::keybinds_get_external_binding,
            keybinds::commands::keybinds_get_keybinds_config,
            keybinds::commands::keybinds_list_joystick_devices,
            keybinds::commands::keybinds_set_ignored_joysticks,
            keybinds::commands::keybinds_get_transmit_config,
            keybinds::commands::keybinds_is_portal_shortcut_bound,
            keybinds::commands::keybinds_open_system_shortcuts_settings,
            keybinds::commands::keybinds_set_binding,
            keybinds::commands::keybinds_set_transmit_config,
            playback::commands::playback_clear,
            playback::commands::playback_continue,
            playback::commands::playback_delete,
            playback::commands::playback_export,
            playback::commands::playback_pause,
            playback::commands::playback_get_enabled,
            playback::commands::playback_list,
            playback::commands::playback_say_again,
            playback::commands::playback_seek,
            playback::commands::playback_set_enabled,
            playback::commands::playback_start,
            playback::commands::playback_stop,
            radio::commands::radio_add_station,
            radio::commands::radio_fast_couple,
            radio::commands::radio_get_config,
            radio::commands::radio_reconnect,
            radio::commands::radio_set_config,
            radio::commands::radio_set_station_state,
            radio::commands::radio_get_stations,
            radio::commands::radio_get_state,
            signaling::commands::signaling_accept_call,
            signaling::commands::signaling_add_ignored_client,
            signaling::commands::signaling_connect,
            signaling::commands::signaling_disconnect,
            signaling::commands::signaling_drop_target,
            signaling::commands::signaling_end_call,
            signaling::commands::signaling_get_ignored_clients,
            signaling::commands::signaling_remove_ignored_client,
            signaling::commands::signaling_invite_to_call,
            signaling::commands::signaling_terminate,
            remote::commands::remote_broadcast_store_sync,
            remote::commands::remote_get_config,
            remote::commands::remote_is_enabled,
            remote::commands::remote_set_config,
        ]);

    // The single-instance plugin forwards deep-link URLs to the running
    // instance; during E2E tests multiple instances must run concurrently.
    #[cfg(not(feature = "e2e"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _| {
            if let Some(url) = argv.get(1) {
                app::handle_deep_link(app.clone(), url.to_string());
            } else {
                log::warn!("Second instance started without a deep link url, ignoring");
            }
        }));
    }

    // WebDriver automation for E2E tests. Compiled only with the `e2e`
    // feature and permitted only by the capability inlined in
    // tauri.e2e.conf.json; the embedded server binds the port given via
    // TAURI_WEBDRIVER_PORT.
    #[cfg(feature = "e2e")]
    {
        builder = builder
            .plugin(tauri_plugin_wdio::init())
            .plugin(tauri_plugin_wdio_webdriver::init());
    }

    builder
        .build(tauri::generate_context!())
        .expect("Failed to build tauri application")
        .run(move |app_handle, event| {
            if let RunEvent::WindowEvent {event: WindowEvent::CloseRequested {..}, ..} = event {
                let app_handle = app_handle.clone();
                tauri::async_runtime::block_on(async move {
                    if let Err(err) = app_handle.state::<HttpState>().persist() {
                        log::error!("Failed to persist http state: {err:#}");
                    }

                    let (mut client_config, mini_mode) = {
                        let state = app_handle.state::<AppState>();
                        let state = state.lock().await;
                        (state.config.client.clone(), state.mini_mode)
                    };
                    let minimized = app_handle
                        .window()
                        .is_ok_and(|window| window.is_minimized().unwrap_or(false));
                    let window_state = if mini_mode && minimized {
                        None
                    } else if mini_mode {
                        Some(WindowProvider::position(&app_handle).map(|position| {
                            client_config.mini_mode.position = Some(position);
                        }))
                    } else if !client_config.fullscreen {
                        Some(client_config.update_window_state(&app_handle))
                    } else {
                        None
                    };
                    if let Some(window_state) = window_state {
                        match window_state {
                            Ok(()) => {
                                let config_dir = app_handle
                                    .path()
                                    .app_config_dir()
                                    .expect("Cannot get config directory");
                                let persisted_config: PersistedClientConfig = client_config.into();
                                persisted_config.persist(&config_dir, CLIENT_SETTINGS_FILE_NAME)
                                    .expect("Failed to persist client config");
                            }
                            Err(err) => log::warn!("Failed to update window state, window position and size will not be persisted: {err}")
                        }
                    }

                    app_handle.state::<KeybindEngineHandle>().write().await.shutdown();
                    app_handle.state::<JoystickServiceHandle>().shutdown().await;
                    app_handle.state::<RadioHandle>().write().take();

                    app_handle
                        .state::<TokioMutex<RemoteServer>>()
                        .lock()
                        .await
                        .stop();

                    app_handle.state::<AppState>().lock().await.shutdown().await;
                });
            }
        });
}
