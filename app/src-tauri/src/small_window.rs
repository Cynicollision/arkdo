//! The app's small windows: Preferences, **Settings** on the Mac (PREF-1), and **About Arkdo** (APP-6.1). Each shows one
//! page of its own over what its capability (`capabilities/preferences.json`, `capabilities/about.json`) lets it call,
//! and nothing else.

use crate::{links, text_size};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// One of the small windows.
pub struct SmallWindow {
    /// Its label, as its capability names it.
    pub label: &'static str,
    title: &'static str,
    /// The one page it may show, as its path on the app's origin.
    pub page: &'static str,
    /// The size of its page, in logical pixels. The window isn't resizable.
    size: (f64, f64),
}

/// The Preferences window's title, as each system names its settings (APP-3.4).
#[cfg(target_os = "macos")]
const PREFERENCES_TITLE: &str = "Settings";
#[cfg(not(target_os = "macos"))]
const PREFERENCES_TITLE: &str = "Preferences";

/// The size of the Preferences window's page, with a little to spare at the bottom, so rounding at a screen's scale
/// never gives it a scroll bar. The Mac's has a row more, **Smooth scrolling with a mouse wheel** (PREF-2.7).
#[cfg(target_os = "macos")]
const PREFERENCES_SIZE: (f64, f64) = (520.0, 487.0);
#[cfg(not(target_os = "macos"))]
const PREFERENCES_SIZE: (f64, f64) = (520.0, 440.0);

/// The size of About's page, the same on each system, with a little to spare as well.
const ABOUT_SIZE: (f64, f64) = (380.0, 300.0);

pub const PREFERENCES: SmallWindow = SmallWindow {
    label: "preferences",
    title: PREFERENCES_TITLE,
    page: "/preferences.html",
    size: PREFERENCES_SIZE,
};

pub const ABOUT: SmallWindow = SmallWindow {
    label: "about",
    title: "About Arkdo",
    page: "/about.html",
    size: ABOUT_SIZE,
};

pub const ALL: [&SmallWindow; 2] = [&PREFERENCES, &ABOUT];

/// The small window with this label, if it's one of them.
pub fn labelled(label: &str) -> Option<&'static SmallWindow> {
    ALL.into_iter().find(|small| small.label == label)
}

/// Opens a small window in the theme set, or brings it to the front if it's open (PREF-1.1). It may show only its own
/// page, and open no window (APP-5.5). Never called on the main thread, where making a window deadlocks on Windows.
pub fn open<R: Runtime>(
    app: &AppHandle<R>,
    small: &'static SmallWindow,
    theme: Option<tauri::Theme>,
) -> tauri::Result<()> {
    if focus(app, small) {
        return Ok(());
    }
    let dev_server = app.config().build.dev_url.clone().filter(|_| tauri::is_dev());
    let page = WebviewUrl::App(small.page.trim_start_matches('/').into());
    let size = text_size::sized(app, small.size);
    let built = WebviewWindowBuilder::new(app, small.label, page)
        .title(small.title)
        .inner_size(size.0, size.1)
        .center()
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .theme(theme)
        // Shown once it's its size (`show`).
        .visible(false)
        // Nor does it reload, print or find as a browser does (APP-1.5).
        .browser_accelerator_keys(false)
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref(), &[small.page]))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build();
    match built {
        // Asked for twice at once, the other one made it.
        Err(_) if focus(app, small) => Ok(()),
        built => show(&built?, small),
    }
}

/// Shows the new window, sized so its page has all of its size. The Mac can count the title bar in a window's size and
/// lay the page out below it, so what the title bar covers is added.
fn show<R: Runtime>(window: &WebviewWindow<R>, small: &'static SmallWindow) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let sized = window.clone();
        window.run_on_main_thread(move || {
            let covered = covered_by_title_bar(|| sized.ns_window());
            if covered > 0.0 {
                let _ = sized.set_size(tauri::LogicalSize::new(small.size.0, small.size.1 + covered));
                let _ = sized.center();
            }
            let _ = sized.show();
            let _ = sized.set_focus();
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = small;
        window.show()?;
        window.set_focus()
    }
}

/// How much of a window's content the title bar covers, in points: none in full screen. `ns_window` gives its
/// NSWindow. Called on the main thread.
#[cfg(target_os = "macos")]
pub fn covered_by_title_bar(ns_window: impl FnOnce() -> tauri::Result<*mut std::ffi::c_void>) -> f64 {
    use objc2_app_kit::NSWindow;
    // The tests' windows have no NSWindow behind them.
    if cfg!(test) {
        return 0.0;
    }
    let Ok(window) = ns_window() else {
        return 0.0;
    };
    // SAFETY: Tauri gives its window's NSWindow, which is alive here, on the main thread.
    let Some(window) = (unsafe { window.cast::<NSWindow>().as_ref() }) else {
        return 0.0;
    };
    let content = window.contentRectForFrameRect(window.frame());
    content.size.height - window.contentLayoutRect().size.height
}

/// Brings a small window to the front, if it's open.
fn focus<R: Runtime>(app: &AppHandle<R>, small: &SmallWindow) -> bool {
    let Some(window) = app.get_webview_window(small.label) else {
        return false;
    };
    let _ = window.set_focus();
    true
}

/// The small window in front, if one is, so the Mac's **Close Tab** and **Close Window** are for it.
pub fn focused<R: Runtime>(app: &AppHandle<R>) -> Option<&'static SmallWindow> {
    ALL.into_iter().find(|small| {
        app.get_webview_window(small.label)
            .is_some_and(|window| window.is_focused().unwrap_or(false))
    })
}

/// Closes a small window, if it's open.
pub fn close<R: Runtime>(app: &AppHandle<R>, small: &SmallWindow) {
    if let Some(window) = app.get_webview_window(small.label) {
        let _ = window.destroy();
    }
}
