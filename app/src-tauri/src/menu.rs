//! The window's menu bar and context menus, the system's own (APP-3.5, APP-1.5). An item appears once the task that
//! builds its feature does (APP-3.1). Choosing one sends its id to the front end as a [`crate::events::MENU`] event,
//! except **Exit**, which the core handles itself.
//!
//! The menu bar shows the settings it changes: **Width** and **Theme** check the one chosen, and the zoom's items are
//! greyed out where they can't go further. The core keeps them in step itself, in [`sync`], whenever the settings
//! change, and the front end says whether a document is open ([`set_document_open`]).

use crate::settings::{Settings, Theme, Width, ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN};
use serde::Deserialize;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime, Window};

/// The ids of the menu items the front end handles, the context menus' included.
pub const OPEN_FILE: &str = "open-file";
pub const REVEAL: &str = "reveal";
pub const ZOOM_IN: &str = "zoom-in";
pub const ZOOM_OUT: &str = "zoom-out";
pub const ACTUAL_SIZE: &str = "actual-size";
pub const COPY: &str = "copy";
pub const SELECT_ALL: &str = "select-all";
pub const COPY_LINK: &str = "copy-link";
pub const COPY_PATH: &str = "copy-path";
pub const REVEAL_PATH: &str = "reveal-path";
pub const COPY_SOURCE: &str = "copy-source";
const EXIT: &str = "exit";

/// FILE-7.1's name for the system's file manager.
#[cfg(target_os = "macos")]
const REVEAL_LABEL: &str = "Reveal in &Finder";
#[cfg(not(target_os = "macos"))]
const REVEAL_LABEL: &str = "Reveal in File &Explorer";

/// The id of **Width**'s item for a width: `width-full`, `width-80`.
pub fn width_id(width: Width) -> String {
    let value = serde_json::to_value(width).expect("a width is a string");
    format!("width-{}", value.as_str().unwrap_or_default())
}

/// The id of **Theme**'s item for a theme: `theme-system`.
pub fn theme_id(theme: Theme) -> String {
    let value = serde_json::to_value(theme).expect("a theme is a string");
    format!("theme-{}", value.as_str().unwrap_or_default())
}

fn width_label(width: Width) -> &'static str {
    match width {
        Width::Full => "&Full",
        Width::Share50 => "Document at &50%",
        Width::Share60 => "Document at &60%",
        Width::Share70 => "Document at &70%",
        Width::Share80 => "Document at &80%",
        Width::Share90 => "Document at &90%",
    }
}

fn theme_label(theme: Theme) -> &'static str {
    match theme {
        Theme::System => "&System",
        Theme::Light => "&Light",
        Theme::Dark => "&Dark",
    }
}

/// The menu bar's items that change as the app does.
pub struct Menus<R: Runtime> {
    reveal: MenuItem<R>,
    zoom_in: MenuItem<R>,
    zoom_out: MenuItem<R>,
    actual_size: MenuItem<R>,
    widths: Vec<(Width, CheckMenuItem<R>)>,
    themes: Vec<(Theme, CheckMenuItem<R>)>,
}

/// Builds the menu bar, showing `settings`, and gives it to the app. `&` marks each item's access key on Windows.
pub fn install<R: Runtime>(app: &AppHandle<R>, settings: &Settings) -> tauri::Result<()> {
    let reveal = MenuItem::with_id(app, REVEAL, REVEAL_LABEL, false, None::<&str>)?;
    let file = Submenu::with_items(
        app,
        "&File",
        true,
        &[
            &MenuItem::with_id(app, OPEN_FILE, "&Open File…", true, Some("CmdOrCtrl+O"))?,
            &PredefinedMenuItem::separator(app)?,
            &reveal,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, EXIT, "E&xit", true, None::<&str>)?,
        ],
    )?;

    let zoom_in = MenuItem::with_id(app, ZOOM_IN, "Zoom &In", true, Some("CmdOrCtrl+="))?;
    let zoom_out = MenuItem::with_id(app, ZOOM_OUT, "Zoom &Out", true, Some("CmdOrCtrl+-"))?;
    let actual_size = MenuItem::with_id(app, ACTUAL_SIZE, "&Actual Size", true, Some("CmdOrCtrl+0"))?;
    let widths = Width::ALL
        .iter()
        .map(|&width| {
            CheckMenuItem::with_id(app, width_id(width), width_label(width), true, false, None::<&str>)
                .map(|item| (width, item))
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let themes = Theme::ALL
        .iter()
        .map(|&theme| {
            CheckMenuItem::with_id(app, theme_id(theme), theme_label(theme), true, false, None::<&str>)
                .map(|item| (theme, item))
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let width = Submenu::with_items(app, "&Width", true, &items(&widths))?;
    let theme = Submenu::with_items(app, "&Theme", true, &items(&themes))?;
    let view = Submenu::with_items(
        app,
        "&View",
        true,
        &[
            &zoom_in,
            &zoom_out,
            &actual_size,
            &PredefinedMenuItem::separator(app)?,
            &width,
            &theme,
        ],
    )?;

    app.set_menu(Menu::with_items(app, &[&file, &view])?)?;
    app.manage(Menus {
        reveal,
        zoom_in,
        zoom_out,
        actual_size,
        widths,
        themes,
    });
    sync(app, settings);
    Ok(())
}

fn items<T, R: Runtime>(checks: &[(T, CheckMenuItem<R>)]) -> Vec<&dyn IsMenuItem<R>> {
    checks.iter().map(|(_, item)| item as &dyn IsMenuItem<R>).collect()
}

/// Shows `settings` in the menu bar: the width and theme checked, and the zoom's items greyed out where they can't
/// go further.
pub fn sync<R: Runtime>(app: &AppHandle<R>, settings: &Settings) {
    let Some(menus) = app.try_state::<Menus<R>>() else {
        return;
    };
    for (width, item) in &menus.widths {
        let _ = item.set_checked(*width == settings.width);
    }
    for (theme, item) in &menus.themes {
        let _ = item.set_checked(*theme == settings.theme);
    }
    let _ = menus.zoom_in.set_enabled(settings.zoom < ZOOM_MAX);
    let _ = menus.zoom_out.set_enabled(settings.zoom > ZOOM_MIN);
    let _ = menus.actual_size.set_enabled(settings.zoom != ZOOM_DEFAULT);
}

/// Greys out what needs a document when none is open: **Reveal in File Explorer** (FILE-7.1).
pub fn set_document_open<R: Runtime>(app: &AppHandle<R>, open: bool) {
    let Some(menus) = app.try_state::<Menus<R>>() else {
        return;
    };
    let _ = menus.reveal.set_enabled(open);
}

/// The context menus the front end can ask for. Their items are the core's, so a document can't put its own in them.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ContextMenu {
    /// Right-clicking the document (VIEW-6.4): **Copy** when there's a selection, **Select All**, **Copy Link** on
    /// a link, and **Copy Source** on a diagram (DIAG-4.3).
    #[serde(rename_all = "camelCase")]
    Document { selection: bool, link: bool, diagram: bool },
    /// Right-clicking the status bar's path (APP-2.3).
    Path,
}

/// Opens a context menu at the pointer. The item chosen comes back as a menu event, as the menu bar's do.
pub fn popup<R: Runtime>(window: &Window<R>, menu: ContextMenu) -> tauri::Result<()> {
    let app = window.app_handle();
    let menu = match menu {
        ContextMenu::Document {
            selection,
            link,
            diagram,
        } => {
            let copy = MenuItem::with_id(app, COPY, "&Copy", selection, None::<&str>)?;
            let select_all = MenuItem::with_id(app, SELECT_ALL, "Select &All", true, None::<&str>)?;
            let separator = PredefinedMenuItem::separator(app)?;
            let copy_link = MenuItem::with_id(app, COPY_LINK, "Copy &Link", true, None::<&str>)?;
            let copy_source = MenuItem::with_id(app, COPY_SOURCE, "Copy &Source", true, None::<&str>)?;
            let mut items: Vec<&dyn IsMenuItem<R>> = vec![&copy, &select_all];
            if link || diagram {
                items.push(&separator);
            }
            if link {
                items.push(&copy_link);
            }
            if diagram {
                items.push(&copy_source);
            }
            Menu::with_items(app, &items)?
        }
        ContextMenu::Path => Menu::with_items(
            app,
            &[
                &MenuItem::with_id(app, COPY_PATH, "&Copy Path", true, None::<&str>)?,
                &MenuItem::with_id(app, REVEAL_PATH, REVEAL_LABEL, true, None::<&str>)?,
            ],
        )?,
    };
    window.popup_menu(&menu)
}

pub fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        EXIT => app.exit(0),
        id => {
            // A check item checks itself when it's chosen. It's put back to the setting, which the front end
            // changes in turn.
            if (id.starts_with("width-") || id.starts_with("theme-"))
                && let Some(store) = app.try_state::<crate::commands::SettingsStore>()
            {
                let settings = store.0.lock().expect("the settings' lock isn't poisoned").settings();
                sync(app, &settings);
            }
            let _ = app.emit(crate::events::MENU, id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_3_1_width_and_theme_items_are_named_by_their_setting() {
        assert_eq!(width_id(Width::Full), "width-full");
        assert_eq!(width_id(Width::Share80), "width-80");
        assert_eq!(theme_id(Theme::System), "theme-system");
        assert_eq!(theme_id(Theme::Dark), "theme-dark");
    }
}
