//! Arkdo's Rust core: everything that touches the file system or the operating system.
//!
//! The front end calls it only through the commands registered in [`run`], and hears from it through the events
//! named in [`events`]. No command writes, moves or deletes the user's files (APP-5.4).

mod document;
mod menu;
mod paths;
mod watch;

use serde::Serialize;

/// The app's name and version, as this core was built with them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppInfo {
    pub name: &'static str,
    pub version: &'static str,
}

/// The app's name and version.
pub fn app_info() -> AppInfo {
    AppInfo {
        name: "Arkdo",
        version: env!("CARGO_PKG_VERSION"),
    }
}

/// The events the core sends the front end.
pub mod events {
    /// A watched document changed on disk. Its payload is [`crate::commands::DocumentChanged`].
    pub const DOCUMENT_CHANGED: &str = "document-changed";
    /// A menu item was chosen. Its payload is the item's id, from [`crate::menu`].
    pub const MENU: &str = "menu";
}

mod commands {
    use super::AppInfo;
    use crate::document::{self, Document, ReadError};
    use crate::paths::{self, InspectedPath};
    use crate::watch::{FileWatcher, watch_file};
    use serde::Serialize;
    use std::collections::HashMap;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use tauri::{AppHandle, Emitter, State};
    use tauri_plugin_dialog::DialogExt;

    /// The paths the app was started with (FILE-1.3).
    pub struct StartupPaths(pub Vec<PathBuf>);

    /// The watchers of the documents open in the window, by the path the front end gave.
    #[derive(Default)]
    pub struct Watchers(pub Mutex<HashMap<String, FileWatcher>>);

    #[derive(Debug, Clone, Serialize)]
    pub struct DocumentChanged {
        pub path: String,
        pub exists: bool,
    }

    #[tauri::command]
    pub fn app_info() -> AppInfo {
        super::app_info()
    }

    #[tauri::command]
    pub fn startup_paths(startup: State<'_, StartupPaths>) -> Vec<PathBuf> {
        startup.0.clone()
    }

    #[tauri::command]
    pub async fn inspect_paths(paths: Vec<PathBuf>) -> Vec<InspectedPath> {
        tauri::async_runtime::spawn_blocking(move || paths::inspect(&paths))
            .await
            .unwrap_or_default()
    }

    /// Reads off the main thread, so a slow disk never holds up the window (APP-4.1).
    #[tauri::command]
    pub async fn read_document(path: PathBuf, reload: bool) -> Result<Document, ReadError> {
        tauri::async_runtime::spawn_blocking(move || document::read_document(&path, reload))
            .await
            .unwrap_or_else(|error| {
                Err(ReadError::Unreadable {
                    message: error.to_string(),
                })
            })
    }

    #[tauri::command]
    pub fn watch_document(app: AppHandle, watchers: State<'_, Watchers>, path: String) -> Result<(), String> {
        let mut watchers = watchers.0.lock().expect("the watchers' lock isn't poisoned");
        if watchers.contains_key(&path) {
            return Ok(());
        }
        let key = path.clone();
        let watcher = watch_file(&PathBuf::from(&path), move |exists| {
            let _ = app.emit(
                super::events::DOCUMENT_CHANGED,
                DocumentChanged {
                    path: key.clone(),
                    exists,
                },
            );
        })
        .map_err(|error| error.to_string())?;
        watchers.insert(path, watcher);
        Ok(())
    }

    #[tauri::command]
    pub fn unwatch_document(watchers: State<'_, Watchers>, path: String) {
        watchers
            .0
            .lock()
            .expect("the watchers' lock isn't poisoned")
            .remove(&path);
    }

    /// The system's file dialog, filtered to Markdown, for **Open File…** (FILE-2.1). Nothing chosen is an empty list.
    #[tauri::command]
    pub async fn pick_documents(app: AppHandle) -> Vec<PathBuf> {
        app.dialog()
            .file()
            .add_filter("Markdown", &["md", "markdown"])
            .blocking_pick_files()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|path| path.into_path().ok())
            .collect()
    }
}

/// Starts the app.
pub fn run() {
    let current_dir = std::env::current_dir().unwrap_or_default();
    let startup = paths::command_line_paths(std::env::args_os(), &current_dir);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::StartupPaths(startup))
        .manage(commands::Watchers::default())
        .setup(|app| {
            menu::install(app.handle())?;
            Ok(())
        })
        .on_menu_event(menu::handle)
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::startup_paths,
            commands::inspect_paths,
            commands::read_document,
            commands::watch_document,
            commands::unwatch_document,
            commands::pick_documents,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Arkdo");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_names_the_app() {
        assert_eq!(app_info().name, "Arkdo");
    }

    #[test]
    fn version_matches_the_front_end() {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).expect("app/package.json isn't JSON");
        assert_eq!(Some(app_info().version), package["version"].as_str());
    }
}
