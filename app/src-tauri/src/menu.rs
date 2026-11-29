//! The window's menu bar, the system's own (APP-3.5). An item appears once the task that builds its feature does
//! (APP-3.1). Choosing one sends its id to the front end as a [`crate::events::MENU`] event, except **Exit**, which
//! the core handles itself.

use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Runtime};

/// The ids of the menu items the front end handles.
pub const OPEN_FILE: &str = "open-file";
const EXIT: &str = "exit";

/// Builds the menu bar and gives it to the app. `&` marks each item's access key on Windows.
pub fn install<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let file = Submenu::with_items(
        app,
        "&File",
        true,
        &[
            &MenuItem::with_id(app, OPEN_FILE, "&Open File…", true, Some("CmdOrCtrl+O"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, EXIT, "E&xit", true, None::<&str>)?,
        ],
    )?;
    app.set_menu(Menu::with_items(app, &[&file])?)?;
    Ok(())
}

pub fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        EXIT => app.exit(0),
        id => {
            let _ = app.emit(crate::events::MENU, id);
        }
    }
}
