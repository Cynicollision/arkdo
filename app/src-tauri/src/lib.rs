//! Arkdo's Rust core: everything that touches the file system or the operating system.
//!
//! The front end calls it only through the commands registered in [`run`], and hears from it through the events
//! named in [`events`]. No command writes, moves or deletes the user's files (APP-5.4).

mod document;
mod links;
mod menu;
mod paths;
mod settings;
mod watch;

use serde::Serialize;
use std::sync::Mutex;
use tauri::webview::NewWindowResponse;
use tauri::{Manager, WebviewWindowBuilder};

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
    use crate::links::{self, ImageAccess};
    use crate::paths::{self, InspectedPath};
    use crate::settings::{self, Settings, SettingsChange};
    use crate::watch::{FileWatcher, watch_file};
    use serde::Serialize;
    use std::collections::HashMap;
    use std::collections::hash_map::Entry;
    use std::path::PathBuf;
    use std::sync::{Mutex, MutexGuard};
    use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
    use tauri_plugin_dialog::DialogExt;

    /// The paths the app was started with (FILE-1.3).
    pub struct StartupPaths(pub Vec<PathBuf>);

    /// The watchers of the documents open in the window, by the path the front end gave.
    #[derive(Default)]
    pub struct Watchers(pub Mutex<HashMap<String, FileWatcher>>);

    /// The settings file, read once at startup (PREF).
    pub struct SettingsStore(pub Mutex<settings::Store>);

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

    /// Starts watching a document. Setting a watcher up, and stopping one, can wait on the file system (a network
    /// share, say), so both happen off the main thread and outside the watchers' lock (APP-4.1).
    #[tauri::command]
    pub async fn watch_document(app: AppHandle, path: String) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            if lock(&app).contains_key(&path) {
                return Ok(());
            }
            let emitter = app.clone();
            let key = path.clone();
            let watcher = watch_file(&PathBuf::from(&path), move |exists| {
                let _ = emitter.emit(
                    super::events::DOCUMENT_CHANGED,
                    DocumentChanged {
                        path: key.clone(),
                        exists,
                    },
                );
            })
            .map_err(|error| error.to_string())?;
            // If another call watched it meanwhile, this watcher isn't needed. It's dropped once the lock is free.
            let unneeded = match lock(&app).entry(path) {
                Entry::Vacant(slot) => {
                    slot.insert(watcher);
                    None
                }
                Entry::Occupied(_) => Some(watcher),
            };
            drop(unneeded);
            Ok(())
        })
        .await
        .map_err(|error| error.to_string())?
    }

    #[tauri::command]
    pub async fn unwatch_document(app: AppHandle, path: String) {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let removed = lock(&app).remove(&path);
            drop(removed);
        })
        .await;
    }

    fn lock(app: &AppHandle) -> MutexGuard<'_, HashMap<String, FileWatcher>> {
        app.state::<Watchers>()
            .inner()
            .0
            .lock()
            .expect("the watchers' lock isn't poisoned")
    }

    /// The settings, and a note if the file couldn't be read, said the first time they're asked for (PREF-3.1).
    #[derive(Debug, Clone, Serialize)]
    pub struct LoadedSettings {
        pub settings: Settings,
        pub note: Option<String>,
    }

    #[tauri::command]
    pub fn get_settings(store: State<'_, SettingsStore>) -> LoadedSettings {
        let mut store = store.0.lock().expect("the settings' lock isn't poisoned");
        LoadedSettings {
            settings: store.settings(),
            note: store.take_note(),
        }
    }

    /// Changes some settings and stores them, off the main thread (APP-4.1). The menu bar and the window's theme
    /// follow them, even if they couldn't be stored.
    #[tauri::command]
    pub async fn update_settings(app: AppHandle, change: SettingsChange) -> Result<Settings, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let store = app.state::<SettingsStore>();
            let mut store = store.0.lock().expect("the settings' lock isn't poisoned");
            let updated = store.update(change).map_err(|error| error.to_string());
            let settings = store.settings();
            drop(store);
            crate::menu::sync(&app, &settings);
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_theme(super::window_theme(settings.theme));
            }
            updated
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// What the menu bar's greyed-out items depend on: a document open, several tabs, a closed tab (FILE-7.1, TAB-4).
    #[tauri::command]
    pub fn set_menu_state(app: AppHandle, state: crate::menu::MenuState) {
        crate::menu::set_state(&app, state);
    }

    /// Opens one of the core's context menus at the pointer (APP-1.5). The item chosen comes as a menu event.
    #[tauri::command]
    pub fn show_context_menu(window: tauri::Window, menu: crate::menu::ContextMenu) -> Result<(), String> {
        crate::menu::popup(&window, menu).map_err(|error| error.to_string())
    }

    /// Opens a web or mail link in the system's default browser or mail app (VIEW-3.3). Any other kind of address
    /// does nothing, so a document's link can never start a program.
    #[tauri::command]
    pub fn open_link(url: String) -> Result<(), String> {
        let url = links::web_link(&url).ok_or("Only web and mail links open outside Arkdo")?;
        tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|error| error.to_string())
    }

    /// Shows a file or folder in the system's file manager, selected, rather than opening it (VIEW-3.4, FILE-7).
    #[tauri::command]
    pub async fn reveal_path(path: PathBuf) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || tauri_plugin_opener::reveal_item_in_dir(&path))
            .await
            .map_err(|error| error.to_string())?
            .map_err(|error| error.to_string())
    }

    /// Lets the asset protocol serve a document's images on disk, each file on its own and only image files
    /// (VIEW-3.6), and says what each one is. Files already let through stay so while the app runs.
    #[tauri::command]
    pub async fn allow_images(app: AppHandle, paths: Vec<PathBuf>) -> Vec<ImageAccess> {
        tauri::async_runtime::spawn_blocking(move || {
            let scope = app.asset_protocol_scope();
            paths
                .iter()
                .map(|path| match links::image_file(path) {
                    Ok(real) if scope.allow_file(&real).is_ok() => ImageAccess::Allowed,
                    Ok(_) => ImageAccess::Missing,
                    Err(access) => access,
                })
                .collect()
        })
        .await
        .unwrap_or_default()
    }

    /// The system's file dialog, filtered to Markdown, for **Open File…** (FILE-2.1). Nothing chosen is an empty list.
    /// It belongs to the window, so the window waits while it's open, and it waits on a thread of its own rather than
    /// one of the async runtime's.
    #[tauri::command]
    pub async fn pick_documents(window: WebviewWindow) -> Vec<PathBuf> {
        let dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("Markdown", &["md", "markdown"]);
        tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_files())
            .await
            .ok()
            .flatten()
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
            let store = settings::Store::load(app.path().app_config_dir()?.join("settings.json"));
            let settings = store.settings();
            app.manage(commands::SettingsStore(Mutex::new(store)));
            menu::install(app.handle(), &settings)?;
            open_main_window(app, &settings)?;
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
            commands::get_settings,
            commands::update_settings,
            commands::open_link,
            commands::reveal_path,
            commands::allow_images,
            commands::set_menu_state,
            commands::show_context_menu,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Arkdo");
}

/// Opens the main window from its configuration, which doesn't create it itself (`create: false`), so it can be
/// guarded: the window only ever shows the app's own pages, and a document can't open another window (APP-5.5).
/// The document view handles every link itself, so this only catches what gets past it. It opens in the theme set,
/// so it never flashes the other one (APP-1.3).
fn open_main_window(app: &tauri::App, settings: &settings::Settings) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .expect("tauri.conf.json configures the main window");
    let dev_server = app.config().build.dev_url.clone().filter(|_| tauri::is_dev());
    WebviewWindowBuilder::from_config(app.handle(), &config)?
        .theme(window_theme(settings.theme))
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref()))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    Ok(())
}

/// The window's own theme, for its title bar and menus, and the webview's light or dark: the system's unless set
/// (APP-1.3).
fn window_theme(theme: settings::Theme) -> Option<tauri::Theme> {
    match theme {
        settings::Theme::System => None,
        settings::Theme::Light => Some(tauri::Theme::Light),
        settings::Theme::Dark => Some(tauri::Theme::Dark),
    }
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
