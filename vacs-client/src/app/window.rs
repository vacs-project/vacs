use crate::error::Error;
use crate::platform::{Capabilities, Platform};
use anyhow::Context;
use tauri::{App, AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, Window};

// The "vacs window behavior" KWin script reads the window state from these titles: it keeps a
// window whose title contains the marker above others, and gives the mini mode title no border.
// Changing them breaks the released script.
const MAIN_TITLE: &str = "vacs";
const MINI_MODE_TITLE: &str = "vacs - mini mode";
const ALWAYS_ON_TOP_MARKER: char = '\u{200B}';

/// Title of the main window. On Wayland it carries the always on top marker for the KWin script.
pub fn window_title(mini_mode: bool, always_on_top: bool, capabilities: &Capabilities) -> String {
    if mini_mode {
        MINI_MODE_TITLE.to_string()
    } else if always_on_top
        && capabilities.always_on_top
        && capabilities.platform == Platform::LinuxWayland
    {
        format!("{MAIN_TITLE}{ALWAYS_ON_TOP_MARKER}")
    } else {
        MAIN_TITLE.to_string()
    }
}

pub trait WindowProvider {
    fn window(&self) -> Result<WebviewWindow, Error>;
    fn scale_factor(&self) -> Result<f64, Error>;
    fn size(&self) -> Result<PhysicalSize<u32>, Error>;
    fn position(&self) -> Result<PhysicalPosition<i32>, Error>;
}

fn content_size(window: &WebviewWindow) -> Result<PhysicalSize<u32>, Error> {
    // GTK reports the window size including client-side decorations (titlebar, shadow) where the
    // compositor does not draw them, while set_size sizes the content area. The webview fills
    // exactly that content area.
    #[cfg(target_os = "linux")]
    let size = AsRef::<tauri::Webview>::as_ref(window).size();
    #[cfg(not(target_os = "linux"))]
    let size = window.inner_size();
    size.context("Failed to get window size")
        .map_err(Into::into)
}

impl WindowProvider for Window {
    fn window(&self) -> Result<WebviewWindow, Error> {
        self.get_webview_window("main")
            .context("Failed to get main window")
            .map_err(Into::into)
    }

    fn scale_factor(&self) -> Result<f64, Error> {
        self.scale_factor()
            .context("Failed to get scale factor")
            .map_err(Into::into)
    }

    fn size(&self) -> Result<PhysicalSize<u32>, Error> {
        content_size(&WindowProvider::window(self)?)
    }

    fn position(&self) -> Result<PhysicalPosition<i32>, Error> {
        self.outer_position()
            .context("Failed to get window position")
            .map_err(Into::into)
    }
}

impl WindowProvider for WebviewWindow {
    fn window(&self) -> Result<WebviewWindow, Error> {
        Ok(self.clone())
    }

    fn scale_factor(&self) -> Result<f64, Error> {
        self.scale_factor()
            .context("Failed to get scale factor")
            .map_err(Into::into)
    }

    fn size(&self) -> Result<PhysicalSize<u32>, Error> {
        content_size(self)
    }

    fn position(&self) -> Result<PhysicalPosition<i32>, Error> {
        self.outer_position()
            .context("Failed to get window position")
            .map_err(Into::into)
    }
}

impl WindowProvider for App {
    fn window(&self) -> Result<WebviewWindow, Error> {
        self.get_webview_window("main")
            .context("Failed to get main window")
            .map_err(Into::into)
    }

    fn scale_factor(&self) -> Result<f64, Error> {
        self.window()?
            .scale_factor()
            .context("Failed to get scale factor")
            .map_err(Into::into)
    }

    fn size(&self) -> Result<PhysicalSize<u32>, Error> {
        content_size(&self.window()?)
    }

    fn position(&self) -> Result<PhysicalPosition<i32>, Error> {
        self.window()?
            .outer_position()
            .context("Failed to get window position")
            .map_err(Into::into)
    }
}

impl WindowProvider for AppHandle {
    fn window(&self) -> Result<WebviewWindow, Error> {
        self.get_webview_window("main")
            .context("Failed to get main window")
            .map_err(Into::into)
    }

    fn scale_factor(&self) -> Result<f64, Error> {
        self.window()?
            .scale_factor()
            .context("Failed to get scale factor")
            .map_err(Into::into)
    }

    fn size(&self) -> Result<PhysicalSize<u32>, Error> {
        content_size(&self.window()?)
    }

    fn position(&self) -> Result<PhysicalPosition<i32>, Error> {
        self.window()?
            .outer_position()
            .context("Failed to get window position")
            .map_err(Into::into)
    }
}

impl<T: WindowProvider + ?Sized> WindowProvider for &T {
    fn window(&self) -> Result<WebviewWindow, Error> {
        <T as WindowProvider>::window(self)
    }

    fn scale_factor(&self) -> Result<f64, Error> {
        <T as WindowProvider>::scale_factor(self)
    }

    fn size(&self) -> Result<PhysicalSize<u32>, Error> {
        <T as WindowProvider>::size(self)
    }

    fn position(&self) -> Result<PhysicalPosition<i32>, Error> {
        <T as WindowProvider>::position(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn capabilities(platform: Platform, always_on_top: bool) -> Capabilities {
        Capabilities {
            always_on_top,
            keybind_listener: false,
            keybind_emitter: false,
            joystick: false,
            playback: false,
            platform,
        }
    }

    #[test]
    fn titles_match_the_kwin_script() {
        let wayland = capabilities(Platform::LinuxWayland, true);
        assert_eq!(window_title(false, false, &wayland), "vacs");
        assert_eq!(window_title(false, true, &wayland), "vacs\u{200B}");
        assert_eq!(window_title(true, false, &wayland), "vacs - mini mode");
        assert_eq!(window_title(true, true, &wayland), "vacs - mini mode");
    }

    #[test]
    fn marker_only_on_wayland_with_the_capability() {
        for platform in [Platform::Windows, Platform::MacOs, Platform::LinuxX11] {
            assert_eq!(
                window_title(false, true, &capabilities(platform, true)),
                "vacs"
            );
        }
        assert_eq!(
            window_title(false, true, &capabilities(Platform::LinuxWayland, false)),
            "vacs"
        );
    }
}
