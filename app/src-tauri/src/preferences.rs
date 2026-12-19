//! The Preferences window, **Settings** on the Mac (PREF-1): a small window of its own over the settings the core
//! stores. Its capability (`capabilities/preferences.json`) lets it read and change them, hear what another window
//! changed, and close itself, and nothing else.

use crate::links;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

/// The window's label, as its capability names it.
pub const LABEL: &str = "preferences";

/// The window's title, as each system names its settings (APP-3.4).
#[cfg(target_os = "macos")]
const TITLE: &str = "Settings";
#[cfg(not(target_os = "macos"))]
const TITLE: &str = "Preferences";

/// The window's size, in logical pixels, which fits its page. It isn't resizable.
const SIZE: (f64, f64) = (520.0, 432.0);

/// Opens the window in the theme set, or brings it to the front if it's open (PREF-1.1). It may show only
/// `preferences.html`, and open no window (APP-5.5). Never called on the main thread, where making a window deadlocks
/// on Windows.
pub fn open<R: Runtime>(app: &AppHandle<R>, theme: Option<tauri::Theme>) -> tauri::Result<()> {
    if focus(app) {
        return Ok(());
    }
    let dev_server = app.config().build.dev_url.clone().filter(|_| tauri::is_dev());
    let built = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("preferences.html".into()))
        .title(TITLE)
        .inner_size(SIZE.0, SIZE.1)
        .center()
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .theme(theme)
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref(), &links::PREFERENCES_PAGES))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build();
    match built {
        // Asked for twice at once, the other one made it.
        Err(_) if focus(app) => Ok(()),
        built => built.map(|_| ()),
    }
}

/// Brings the window to the front, if it's open.
fn focus<R: Runtime>(app: &AppHandle<R>) -> bool {
    let Some(window) = app.get_webview_window(LABEL) else {
        return false;
    };
    let _ = window.set_focus();
    true
}

/// Whether the window is the one in front, so the Mac's **Close Tab** and **Close Window** are for it.
pub fn focused<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window(LABEL)
        .is_some_and(|window| window.is_focused().unwrap_or(false))
}

/// Closes the window, if it's open.
pub fn close<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}
