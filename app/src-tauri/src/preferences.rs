//! The Preferences window, **Settings** on the Mac (PREF-1): a small window of its own over the settings the core
//! stores. Its capability (`capabilities/preferences.json`) lets it read and change them, hear what another window
//! changed, and close itself, and nothing else.

use crate::links;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// The window's label, as its capability names it.
pub const LABEL: &str = "preferences";

/// The window's title, as each system names its settings (APP-3.4).
#[cfg(target_os = "macos")]
const TITLE: &str = "Settings";
#[cfg(not(target_os = "macos"))]
const TITLE: &str = "Preferences";

/// The size of the window's page, in logical pixels, with a little to spare at the bottom, so rounding at a screen's
/// scale never gives it a scroll bar. The window isn't resizable. The Mac's has a row more, **Smooth scrolling with a
/// mouse wheel** (PREF-2.7).
#[cfg(target_os = "macos")]
const SIZE: (f64, f64) = (520.0, 487.0);
#[cfg(not(target_os = "macos"))]
const SIZE: (f64, f64) = (520.0, 440.0);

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
        // Shown once it's its size (`show`).
        .visible(false)
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref(), &links::PREFERENCES_PAGES))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build();
    match built {
        // Asked for twice at once, the other one made it.
        Err(_) if focus(app) => Ok(()),
        built => show(&built?),
    }
}

/// Shows the new window, sized so its page has all of [`SIZE`]. The Mac can count the title bar in a window's size and
/// lay the page out below it, so what the title bar covers is added.
fn show<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let sized = window.clone();
        window.run_on_main_thread(move || {
            let covered = covered_by_title_bar(&sized);
            if covered > 0.0 {
                let _ = sized.set_size(tauri::LogicalSize::new(SIZE.0, SIZE.1 + covered));
                let _ = sized.center();
            }
            let _ = sized.show();
            let _ = sized.set_focus();
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        window.show()?;
        window.set_focus()
    }
}

/// How much of the window's content the title bar covers, in points. Called on the main thread.
#[cfg(target_os = "macos")]
fn covered_by_title_bar<R: Runtime>(window: &WebviewWindow<R>) -> f64 {
    use objc2_app_kit::NSWindow;
    // The tests' windows have no NSWindow behind them.
    if cfg!(test) {
        return 0.0;
    }
    let Ok(window) = window.ns_window() else {
        return 0.0;
    };
    // SAFETY: Tauri gives its window's NSWindow, which is alive here, on the main thread.
    let Some(window) = (unsafe { window.cast::<NSWindow>().as_ref() }) else {
        return 0.0;
    };
    let content = window.contentRectForFrameRect(window.frame());
    content.size.height - window.contentLayoutRect().size.height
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
