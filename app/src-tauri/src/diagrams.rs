//! The hidden window diagrams are drawn in (DIAG-1.8). Mermaid lays a diagram out by measuring it in a page, which a
//! worker can't do, so it runs in `diagram.html` in a webview of its own: a process of its own, so a heavy diagram
//! never freezes the main window, and one that hangs is ended by closing the window.
//!
//! The core only opens and closes the window and passes messages: the main window asks for each drawing, the
//! diagrams window answers, and each message goes through a command that checks which window sent it. The diagrams
//! window may call only its own two commands and listen, so it can't send the main window any other event.

use crate::links;
use serde::{Deserialize, Serialize};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

/// The diagrams window's label, which its capability (`capabilities/diagrams.json`) names.
pub const LABEL: &str = "diagrams";

/// The main window's label.
pub const MAIN: &str = "main";

/// A diagram's theme: Mermaid's `default` in light, `dark` in dark (DIAG-1.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Light,
    Dark,
}

/// A diagram to draw, as the diagrams window is sent it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Draw {
    pub id: u64,
    pub source: String,
    pub theme: Theme,
}

/// A diagram as Mermaid drew it: its SVG, which the main window cleans (DIAG-1.7), or why it couldn't (DIAG-2.1).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Drawing {
    Svg { svg: String },
    Error { message: String },
}

/// A drawing, as the main window is sent it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Drawn {
    pub id: u64,
    pub drawing: Drawing,
}

/// Opens the diagrams window, hidden and out of the taskbar. It may show only `diagram.html`, and open no window
/// (APP-5.5). One already open, which a main window before a reload opened, is asked to say again that it's ready.
pub fn open<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if app.get_webview_window(LABEL).is_some() {
        return app.emit_to(LABEL, crate::events::SAY_DIAGRAMS_READY, ());
    }
    let dev_server = app.config().build.dev_url.clone().filter(|_| tauri::is_dev());
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("diagram.html".into()))
        .title("Arkdo diagrams")
        // The size Mermaid measures in: wide enough that a diagram's labels aren't wrapped by the page.
        .inner_size(1280.0, 800.0)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref(), &links::DIAGRAM_PAGES))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    Ok(())
}

/// Closes the diagrams window, if it's open, ending whatever it was drawing.
pub fn close<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}
