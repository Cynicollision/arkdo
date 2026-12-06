//! The hidden window diagrams are drawn in (DIAG-1.8). Mermaid lays a diagram out by measuring it in a page, which a
//! worker can't do, so it runs in `diagram.html` in a webview of its own: a process of its own, so a heavy diagram
//! never freezes the main window, and one that hangs is ended by closing the window.
//!
//! The core only opens and closes the window and passes messages: the main window asks for each drawing, the
//! diagrams window answers, and each message goes through a command that checks which window sent it. The diagrams
//! window may call only its own two commands and listen, so it can't send the main window any other event, and the
//! core sends every other event to the main window alone.
//!
//! Each diagrams window opened gets a label of its own, `diagrams-1`, `diagrams-2` and so on, and the core keeps
//! which is open. A window still closing, which Tauri takes away only later, is never taken for the next, and what it
//! sends is refused.

use crate::links;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

/// The start of every diagrams window's label, as its capability (`capabilities/diagrams.json`) names them.
pub const PREFIX: &str = "diagrams-";

/// The diagrams windows opened so far, and the label of the one open, if any.
#[derive(Default)]
pub struct Diagrams(Mutex<Opened>);

#[derive(Default)]
struct Opened {
    count: u64,
    open: Option<String>,
}

fn opened<R: Runtime>(app: &AppHandle<R>) -> std::sync::MutexGuard<'_, Opened> {
    app.state::<Diagrams>()
        .inner()
        .0
        .lock()
        .expect("the diagrams window's lock isn't poisoned")
}

/// The label of the diagrams window open, if any.
pub fn open_label<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    opened(app).open.clone()
}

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

/// Opens a diagrams window, hidden and out of the taskbar. It may show only `diagram.html`, and open no window
/// (APP-5.5). One already open, which the main window's page before it was reloaded by the dev server opened, is
/// asked to say again that it's ready.
pub fn open<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(label) = open_label(app) {
        return app.emit_to(label.as_str(), crate::events::SAY_DIAGRAMS_READY, ());
    }
    let label = {
        let mut opened = opened(app);
        opened.count += 1;
        format!("{PREFIX}{}", opened.count)
    };
    let dev_server = app.config().build.dev_url.clone().filter(|_| tauri::is_dev());
    // The lock isn't held while the window is made, which waits on the event loop, whose handlers take it.
    WebviewWindowBuilder::new(app, &label, WebviewUrl::App("diagram.html".into()))
        .title("Arkdo diagrams")
        // The size Mermaid measures in: wide enough that a diagram's labels aren't wrapped by the page.
        .inner_size(1280.0, 800.0)
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref(), &links::DIAGRAM_PAGES))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    opened(app).open = Some(label);
    Ok(())
}

/// Closes the diagrams window, if one is open, ending whatever it was drawing.
pub fn close<R: Runtime>(app: &AppHandle<R>) {
    let label = opened(app).open.take();
    if let Some(window) = label.and_then(|label| app.get_webview_window(&label)) {
        let _ = window.destroy();
    }
}

/// Closes every diagrams window, those still closing included, as the main window goes: hidden, they would keep the
/// app running.
pub fn close_all<R: Runtime>(app: &AppHandle<R>) {
    opened(app).open = None;
    for (label, window) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = window.destroy();
        }
    }
}
