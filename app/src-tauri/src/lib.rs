//! Arkdo's Rust core: everything that touches the file system or the operating system.
//!
//! The front end calls it only through the commands registered in [`run`], and hears from it through the events
//! named in [`events`]. No command writes, moves or deletes the user's files (APP-5.4).

mod diagrams;
mod document;
mod folder;
#[cfg(windows)]
mod folder_lock;
mod front_matter;
#[cfg(target_os = "macos")]
mod full_screen;
mod links;
mod menu;
mod paths;
mod search;
mod session;
mod settings;
mod shares;
mod small_window;
#[cfg(target_os = "macos")]
mod smooth_scroll;
mod storage;
#[cfg(target_os = "macos")]
mod swipe;
mod text_size;
mod watch;
mod window_place;

#[cfg(test)]
mod command_tests;

use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::webview::NewWindowResponse;
use tauri::{Manager, WebviewWindowBuilder};

/// The main window's label. Every event but the diagrams window's own, and the settings' changes, which the Preferences
/// window hears too, goes to it alone (`emit_to`), so the diagrams window hears nothing of the user's files (DIAG-1.8).
pub const MAIN_WINDOW: &str = "main";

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
    /// The open folder's walk found documents, or ended. Its payload is [`crate::commands::FolderScan`].
    pub const FOLDER_SCAN: &str = "folder-scan";
    /// Something changed in the open folder, or the folder itself went or came back. Its payload is
    /// [`crate::commands::FolderChanged`].
    pub const FOLDER_CHANGED: &str = "folder-changed";
    /// A search of documents found some, or ended. Its payload is [`crate::commands::SearchFound`].
    pub const SEARCH: &str = "search";
    /// Paths opened from outside the window, or from **Open Recent**, or the window coming back from being closed on the
    /// Mac. Its payload is [`crate::commands::OpenPaths`].
    pub const OPEN_PATHS: &str = "open-paths";
    /// The window is closing, or the app quitting: the front end saves the session, then calls `finish_closing`
    /// (APP-4.5). It has no payload.
    pub const CLOSING: &str = "closing";
    /// The window closed and the app stays running, on the Mac (APP-8.4): the front end saves the session. It has no
    /// payload.
    pub const WINDOW_CLOSED: &str = "window-closed";
    /// The trackpad was swiped sideways, on the Mac (APP-3.3). Its payload is a `Swipe`, from `swipe.rs`.
    #[cfg(target_os = "macos")]
    pub const SWIPE: &str = "swipe";
    /// The recent folders or files changed (HOME-2). It has no payload: the front end asks for them again.
    pub const RECENTS_CHANGED: &str = "recents-changed";
    /// Settings were changed in another window (PREF-1.2). Its payload is the [`crate::settings::SettingsChange`].
    pub const SETTINGS_CHANGED: &str = "settings-changed";
    /// To the diagrams window: a diagram to draw (DIAG-1.8). Its payload is [`crate::diagrams::Draw`].
    pub const DRAW_DIAGRAM: &str = "draw-diagram";
    /// To the diagrams window: say whether it's ready, since the main window asked for it while it was open. It has
    /// no payload.
    pub const SAY_DIAGRAMS_READY: &str = "say-diagrams-ready";
    /// To the main window: the diagrams window is ready to draw. It has no payload.
    pub const DIAGRAMS_READY: &str = "diagrams-ready";
    /// To the main window: a diagram is drawn. Its payload is [`crate::diagrams::Drawn`].
    pub const DIAGRAM_DRAWN: &str = "diagram-drawn";
}

mod commands {
    use super::AppInfo;
    use crate::diagrams;
    use crate::document::{self, Document, ReadError};
    use crate::folder::{self, Changes, FolderWatcher, Found, Report, ScanEnd};
    use crate::links::{self, ImageAccess};
    use crate::paths::{self, InspectedPath};
    use crate::search::{self, Matcher, SearchEnd};
    use crate::session::{self, LastSession, RecentList, Session};
    use crate::settings::{self, Settings, SettingsChange};
    use crate::shares::{self, Following, Shares};
    use crate::small_window::{self, SmallWindow};
    use crate::watch::{FileWatcher, watch_file};
    use serde::Serialize;
    use std::collections::hash_map::Entry;
    use std::collections::{HashMap, HashSet, VecDeque};
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex, MutexGuard};
    use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewWindow};
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

    /// The paths the app was started with (FILE-1.3), until the window takes them.
    pub struct StartupPaths(pub Mutex<Option<Vec<PathBuf>>>);

    /// The session file, read once at startup (HOME-3).
    pub struct SessionStore(pub Mutex<session::Store>);

    /// How far closing the window has come.
    #[derive(Default)]
    pub struct Closing(pub Mutex<ClosingState>);

    #[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
    pub enum ClosingState {
        #[default]
        Open,
        /// The front end was asked to save the session first. `quit` when the app is quitting (**Exit**), rather than
        /// only the window closing.
        Asked { quit: bool },
        /// It has closed, or is about to.
        Finished,
    }

    /// Whether the window is closed while the app stays running, on the Mac (APP-8.4).
    #[derive(Default)]
    pub struct WindowClosed(pub Mutex<ClosedState>);

    #[derive(Default)]
    pub struct ClosedState {
        pub closed: bool,
        /// Closed in full screen, it's hidden only once it has left.
        pub leaving_full_screen: bool,
    }

    /// Paths to open in the window, and whether it was closed until now (APP-8.4), when a document opens alone
    /// (HOME-3.3). Without paths, the window came back by itself.
    #[derive(Debug, Clone, PartialEq, Eq, Serialize)]
    pub struct OpenPaths {
        pub paths: Vec<PathBuf>,
        pub closed: bool,
    }

    /// Closes the window, as its close button does (APP-3.4).
    #[tauri::command]
    pub fn close_window<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
        window.close().map_err(|error| error.to_string())
    }

    /// The front end has saved the session as the window closes: the app quits, or the window closes.
    #[tauri::command]
    pub fn finish_closing<R: Runtime>(app: AppHandle<R>) {
        super::finish_closing(&app);
    }

    /// The watchers of the documents open in the window, by the path the front end gave.
    #[derive(Default)]
    pub struct Watchers(pub Mutex<HashMap<String, FileWatcher>>);

    /// The settings file, read once at startup (PREF).
    pub struct SettingsStore(pub Mutex<settings::Store>);

    /// The open folder's walk and watchers, while one is open (FILE-4.1).
    #[derive(Default)]
    pub struct OpenFolder(pub Mutex<Folders>);

    /// The front end numbers each opening and closing of a folder, in the order it asks, and the core keeps only
    /// the newest. Commands can arrive out of that order (two **Rescan**s at once, **Close Folder** while an opening
    /// is still being set up), so one numbered below the newest the core has seen is ignored.
    #[derive(Default)]
    pub struct Folders {
        /// Counts the window's reloads. A reloaded window numbers its openings from the start again, so an opening
        /// from before the reload, still being set up, is told apart by this rather than by its number.
        generation: u64,
        /// The newest number an opening or closing has carried.
        newest: u64,
        /// The opening last asked to stop, which can still be waiting on the disk, before it's `open`.
        stopped: Option<u64>,
        open: Option<Opened>,
    }

    #[cfg(test)]
    impl OpenFolder {
        /// Whether the open folder's walk has been told to stop, if a folder is open.
        pub fn stopping(&self) -> Option<bool> {
            let folders = self.0.lock().expect("the folder's lock isn't poisoned");
            folders.open.as_ref().map(|opened| opened.stop.load(Ordering::Relaxed))
        }
    }

    /// The folder the front end last asked to open, by the number it gave the opening, and its walk and watchers
    /// once they're set up. Setting them up can wait on the disk, outside the lock, so an opening that's no longer
    /// the newest by then (another folder asked for, or this one closed) drops its own rather than replace newer ones.
    pub struct Opened {
        id: u64,
        /// Set to stop the walk (FILE-5.2).
        stop: Arc<AtomicBool>,
        /// Set when the folder is closed or replaced, to stop the watcher walking a folder moved in.
        closed: Arc<AtomicBool>,
        _watchers: Option<(FolderWatcher, FileWatcher)>,
    }

    impl Opened {
        fn close(self) {
            self.stop.store(true, Ordering::Relaxed);
            self.closed.store(true, Ordering::Relaxed);
            drop(self);
        }
    }

    /// What the open folder's walk found: documents, and how many so far; or, as its last word, how it ended.
    #[derive(Debug, Clone, Serialize)]
    pub struct FolderScan {
        pub id: u64,
        pub found: Vec<Found>,
        pub documents: usize,
        pub end: Option<ScanEnd>,
    }

    /// What changed in the open folder (FILE-6.2), whether the folder itself is there (FILE-6.5), or, with `rescan`,
    /// that its watcher missed changes, so it's walked again.
    #[derive(Debug, Clone, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub struct FolderChanged {
        pub id: u64,
        #[serde(flatten)]
        pub changes: Changes,
        pub exists: Option<bool>,
        pub rescan: bool,
    }

    #[derive(Debug, Clone, Serialize)]
    pub struct DocumentChanged {
        pub path: String,
        pub exists: bool,
    }

    #[tauri::command]
    pub fn app_info() -> AppInfo {
        super::app_info()
    }

    /// How the window is starting: with the paths the app was started with, the first time; or, every time after,
    /// with none, since the window was reloaded (APP-4.4) and the session already holds what they opened.
    #[derive(Debug, Clone, Serialize)]
    pub struct Startup {
        pub paths: Vec<PathBuf>,
        pub reload: bool,
    }

    /// A window that asks again has been reloaded (APP-4.4). Its documents and folder are opened again from scratch,
    /// numbered from the start, so the core forgets the watchers and the folder the window had before.
    #[tauri::command]
    pub async fn startup<R: Runtime>(app: AppHandle<R>) -> Startup {
        let paths = app
            .state::<StartupPaths>()
            .0
            .lock()
            .expect("the startup paths' lock isn't poisoned")
            .take();
        match paths {
            Some(paths) => Startup { paths, reload: false },
            None => {
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    let open = {
                        let mut folders = folder_lock(&app);
                        folders.generation += 1;
                        folders.newest = 0;
                        folders.stopped = None;
                        folders.open.take()
                    };
                    if let Some(opened) = open {
                        opened.close();
                    }
                    let watchers = std::mem::take(&mut *lock(&app));
                    drop(watchers);
                    stop_searches(&app);
                    // The page before the reload may have left drawings unanswered, numbered as the new page will
                    // number its own, so it draws in a new window.
                    diagrams::close(&app);
                })
                .await;
                Startup {
                    paths: Vec::new(),
                    reload: true,
                }
            }
        }
    }

    /// Says what each path is. One on a computer the user opened nothing from is missing, unreached (APP-5.2).
    #[tauri::command]
    pub async fn inspect_paths<R: Runtime>(app: AppHandle<R>, paths: Vec<PathBuf>) -> Vec<InspectedPath> {
        tauri::async_runtime::spawn_blocking(move || {
            let shares = app.state::<Shares>();
            let mut following = shares.following();
            paths
                .into_iter()
                .map(|path| {
                    if following.allows(&path) {
                        paths::inspect(std::slice::from_ref(&path)).remove(0)
                    } else {
                        InspectedPath {
                            path,
                            kind: paths::PathKind::Missing,
                        }
                    }
                })
                .collect()
        })
        .await
        .unwrap_or_default()
    }

    /// Fails for a path that is on a computer the user opened nothing from, or that a link leads there, so it isn't
    /// reached (APP-5.2). It looks at the disk, so never on the main thread.
    fn reachable<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), String> {
        if app.state::<Shares>().following().allows(path) {
            Ok(())
        } else {
            Err(shares::REFUSED.into())
        }
    }

    /// Whether a path may be reached now, for a watcher, whose path can come to lead elsewhere (APP-5.2).
    fn may_reach<R: Runtime>(app: &AppHandle<R>) -> impl Fn(&Path) -> bool + Send + Sync + 'static {
        let app = app.clone();
        move |path| reachable(&app, path).is_ok()
    }

    /// Fails if any of the paths is one [`reachable`] refuses, so it isn't stored in the session file, whose paths are
    /// trusted as opened by the user at the next start (APP-5.2). What the file already holds isn't looked at again,
    /// so a disk that's slow to answer rarely holds up a save, which the window's closing waits for only briefly.
    fn storable<'a, R: Runtime>(app: &AppHandle<R>, paths: impl IntoIterator<Item = &'a Path>) -> Result<(), String> {
        let held: HashSet<PathBuf> = session_lock(app).paths().into_iter().collect();
        let shares = app.state::<Shares>();
        let mut following = shares.following();
        if paths
            .into_iter()
            .all(|path| held.contains(path) || following.allows(path))
        {
            Ok(())
        } else {
            Err(shares::REFUSED.into())
        }
    }

    /// Reads off the main thread, so a slow disk never holds up the window (APP-4.1).
    #[tauri::command]
    pub async fn read_document<R: Runtime>(
        app: AppHandle<R>,
        path: PathBuf,
        reload: bool,
    ) -> Result<Document, ReadError> {
        tauri::async_runtime::spawn_blocking(move || {
            reachable(&app, &path).map_err(|message| ReadError::Unreadable { message })?;
            document::read_document(&path, reload)
        })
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
    pub async fn watch_document<R: Runtime>(app: AppHandle<R>, path: String) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            reachable(&app, Path::new(&path))?;
            if lock(&app).contains_key(&path) {
                return Ok(());
            }
            let emitter = app.clone();
            let key = path.clone();
            let watcher = watch_file(&PathBuf::from(&path), may_reach(&app), move |exists| {
                let _ = emitter.emit_to(
                    crate::MAIN_WINDOW,
                    super::events::DOCUMENT_CHANGED,
                    DocumentChanged {
                        path: key.clone(),
                        exists,
                    },
                );
            });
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
    pub async fn unwatch_document<R: Runtime>(app: AppHandle<R>, path: String) {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let removed = lock(&app).remove(&path);
            drop(removed);
        })
        .await;
    }

    fn lock<R: Runtime>(app: &AppHandle<R>) -> MutexGuard<'_, HashMap<String, FileWatcher>> {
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

    /// Off the main thread, since the settings' lock is held while they're written (APP-4.1).
    #[tauri::command]
    pub async fn get_settings<R: Runtime>(app: AppHandle<R>) -> Result<LoadedSettings, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let store = app.state::<SettingsStore>();
            let mut store = store.0.lock().expect("the settings' lock isn't poisoned");
            LoadedSettings {
                settings: store.settings(),
                note: store.take_note(),
            }
        })
        .await
        .map_err(|error| error.to_string())
    }

    /// Changes some settings and stores them, off the main thread (APP-4.1), for the window that made the change.
    #[tauri::command]
    pub async fn update_settings<R: Runtime>(
        window: WebviewWindow<R>,
        change: SettingsChange,
    ) -> Result<Settings, String> {
        tauri::async_runtime::spawn_blocking(move || change_settings(window.app_handle(), change, Some(window.label())))
            .await
            .map_err(|error| error.to_string())?
    }

    /// Changes some settings and stores them. The menu bar, the windows' theme, the wheel's scrolling and the windows other than `from` follow
    /// them, even if they couldn't be stored, since they hold until the app quits. The windows hear only what changed,
    /// so a change of their own still on its way isn't undone.
    pub(crate) fn change_settings<R: Runtime>(
        app: &AppHandle<R>,
        change: SettingsChange,
        from: Option<&str>,
    ) -> Result<Settings, String> {
        let (updated, settings) = {
            let store = app.state::<SettingsStore>();
            let mut store = store.0.lock().expect("the settings' lock isn't poisoned");
            let updated = match store.update(change.clone()) {
                // Nothing was changed, so nobody hears of it.
                Err(error @ settings::UpdateError::NotAZoom(_)) => return Err(error.to_string()),
                updated => updated.map_err(|error| error.to_string()),
            };
            (updated, store.settings())
        };
        crate::menu::sync(app, &settings);
        #[cfg(target_os = "macos")]
        crate::smooth_scroll::set(settings.smooth_scrolling);
        if let Some(window) = app.get_webview_window(small_window::ABOUT.label) {
            let _ = window.set_theme(super::window_theme(settings.theme));
        }
        for label in [crate::MAIN_WINDOW, small_window::PREFERENCES.label] {
            if let Some(window) = app.get_webview_window(label) {
                let _ = window.set_theme(super::window_theme(settings.theme));
                if from != Some(label) {
                    let _ = app.emit_to(label, crate::events::SETTINGS_CHANGED, &change);
                }
            }
        }
        updated
    }

    /// **Restore Defaults…** (PREF-1.3): asks in the system's own dialog, then sets every setting in Preferences back,
    /// which both windows hear of as a change. Says so if they couldn't be stored.
    #[tauri::command]
    pub async fn restore_defaults<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
        let question = window
            .dialog()
            .message("Set every setting back to its default?")
            .title("Arkdo")
            .kind(MessageDialogKind::Warning)
            .parent(&window)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Restore Defaults".into(),
                "Cancel".into(),
            ));
        tauri::async_runtime::spawn_blocking(move || {
            if !question.blocking_show() {
                return Ok(());
            }
            change_settings(window.app_handle(), SettingsChange::defaults(), None).map(|_| ())
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// Opens the Preferences window, or brings it to the front (PREF-1.1), for its shortcut in the main window.
    #[tauri::command]
    pub async fn open_preferences<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || show_small_window(&app, &small_window::PREFERENCES))
            .await
            .map_err(|error| error.to_string())?
    }

    /// Opens a small window, or brings it to the front, off the main thread: the settings' lock is held while they're written.
    pub fn show_small_window<R: Runtime>(app: &AppHandle<R>, small: &'static SmallWindow) -> Result<(), String> {
        let theme = {
            let store = app.state::<SettingsStore>();
            let store = store.0.lock().expect("the settings' lock isn't poisoned");
            store.settings().theme
        };
        small_window::open(app, small, super::window_theme(theme)).map_err(|error| error.to_string())
    }

    /// The last session, and a note if the session file couldn't be read, said the first time it's asked for
    /// (HOME-3.6).
    #[derive(Debug, Clone, Serialize)]
    pub struct LoadedSession {
        #[serde(flatten)]
        pub last: LastSession,
        pub note: Option<String>,
    }

    /// Off the main thread, since the session's lock is held while it's written (APP-4.1).
    #[tauri::command]
    pub async fn get_session<R: Runtime>(app: AppHandle<R>) -> Result<LoadedSession, String> {
        tauri::async_runtime::spawn_blocking(move || {
            let mut store = session_lock(&app);
            LoadedSession {
                last: store.last(),
                note: store.take_note(),
            }
        })
        .await
        .map_err(|error| error.to_string())
    }

    /// Keeps the window's session, and the open folder's own (HOME-3.1, HOME-3.4), off the main thread (APP-4.1).
    #[tauri::command]
    pub async fn save_session<R: Runtime>(
        app: AppHandle<R>,
        window: Session,
        folder: Option<Session>,
    ) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            let paths = [&window]
                .into_iter()
                .chain(folder.as_ref())
                .flat_map(|session| session.folder.iter().chain(session.tabs.iter().map(|tab| &tab.path)));
            storable(&app, paths.map(PathBuf::as_path))?;
            let saved = session_lock(&app).save(window, folder);
            saved.and_then(|()| keep_links(&app)).map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// A recent folder's own session, to bring back as it opens (HOME-3.4, FILE-4.2).
    #[tauri::command]
    pub async fn folder_session<R: Runtime>(app: AppHandle<R>, path: PathBuf) -> Result<Option<Session>, String> {
        tauri::async_runtime::spawn_blocking(move || session_lock(&app).folder_session(&path))
            .await
            .map_err(|error| error.to_string())
    }

    /// A recent folder or file, and whether it's still there (HOME-1.3). `unavailable` when the drive or share it's on
    /// can't be reached now, so whether it's there can't be told, and `exists` is false.
    #[derive(Debug, Clone, Serialize)]
    pub struct Recent {
        pub path: PathBuf,
        pub exists: bool,
        pub unavailable: bool,
    }

    /// The recent folders and files, the most recent first (HOME-2).
    #[derive(Debug, Clone, Serialize)]
    pub struct Recents {
        pub folders: Vec<Recent>,
        pub files: Vec<Recent>,
    }

    /// The recents, each looked at on disk off the main thread, since one may be on a share that's slow to answer.
    #[tauri::command]
    pub async fn get_recents<R: Runtime>(app: AppHandle<R>) -> Recents {
        tauri::async_runtime::spawn_blocking(move || {
            let (folders, files) = {
                let store = session_lock(&app);
                (
                    store.recent_paths(RecentList::Folders),
                    store.recent_paths(RecentList::Files),
                )
            };
            // The session file's paths are allowed at startup, so this only holds back what couldn't be stored now.
            let shares = app.state::<Shares>();
            let mut following = shares.following();
            let mut looked_at = |paths: Vec<PathBuf>, is: fn(&std::fs::Metadata) -> bool| {
                paths
                    .into_iter()
                    .map(|path| look_at_recent(path, &mut following, is))
                    .collect()
            };
            Recents {
                folders: looked_at(folders, std::fs::Metadata::is_dir),
                files: looked_at(files, std::fs::Metadata::is_file),
            }
        })
        .await
        .unwrap_or(Recents {
            folders: Vec::new(),
            files: Vec::new(),
        })
    }

    /// Whether a recent is there as the kind `is` accepts, gone, or out of reach for now (HOME-1.3).
    pub(crate) fn look_at_recent(
        path: PathBuf,
        following: &mut Following,
        is: fn(&std::fs::Metadata) -> bool,
    ) -> Recent {
        let (exists, unavailable) = if !following.allows(&path) {
            (false, false)
        } else {
            match path.metadata() {
                Ok(meta) => (is(&meta), false),
                Err(error) => (false, !crate::paths::is_missing(&path, &error)),
            }
        };
        Recent {
            path,
            exists,
            unavailable,
        }
    }

    /// Documents opened from outside the app, **Open File…** or a drop go to the top of the recent files (HOME-2.1).
    #[tauri::command]
    pub async fn note_recent_files<R: Runtime>(app: AppHandle<R>, paths: Vec<PathBuf>) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            let refs: Vec<&Path> = paths.iter().map(PathBuf::as_path).collect();
            storable(&app, refs.iter().copied())?;
            // The list changes in memory even when it can't be written, so Open Recent is made again unless nothing
            // changed: its items are found by their place in the list.
            let noted = session_lock(&app).note_files(&refs);
            keep_new_links(&app);
            if !matches!(noted, Ok(false)) {
                recents_changed(&app);
            }
            noted.map(|_| ()).map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// **Remove from List** (HOME-1.3).
    #[tauri::command]
    pub async fn remove_recent<R: Runtime>(app: AppHandle<R>, list: RecentList, path: PathBuf) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            let removed = session_lock(&app)
                .remove_recent(list, &path)
                .map_err(|error| error.to_string());
            let _ = keep_links(&app);
            recents_changed(&app);
            removed
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// **Clear Recently Opened** (HOME-2.3).
    pub fn clear_recents<R: Runtime>(app: &AppHandle<R>) {
        let _ = session_lock(app).clear_recents();
        let _ = keep_links(app);
        recents_changed(app);
    }

    /// Has the session file keep where the links among what it holds led when they were opened, for the next start
    /// (APP-5.2). Called after each change to what it holds. One that can't be written is again with the next change.
    fn keep_links<R: Runtime>(app: &AppHandle<R>) -> std::io::Result<()> {
        let links = app.state::<Shares>().links();
        session_lock(app).keep_links(&links)
    }

    /// [`keep_links`] for something just opened, whose links may still be being read. It waits for them on a thread of its
    /// own, so a slow disk holds up neither the opening nor a save, which the window's closing waits for only briefly.
    fn keep_new_links<R: Runtime>(app: &AppHandle<R>) {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            app.state::<Shares>().wait_for_links();
            let _ = keep_links(&app);
        });
    }

    /// The recents changed: **Open Recent** lists them again, and the front end hears of it. One change at a time
    /// remakes the menu, each from the list as it is then, so two at once never mix their items or leave the older
    /// list showing.
    pub fn recents_changed<R: Runtime>(app: &AppHandle<R>) {
        static REMAKING: Mutex<()> = Mutex::new(());
        let _remaking = REMAKING.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let (folders, files) = {
            let store = session_lock(app);
            (
                store.recent_paths(RecentList::Folders),
                store.recent_paths(RecentList::Files),
            )
        };
        crate::menu::set_recents(app, &folders, &files);
        let _ = app.emit_to(crate::MAIN_WINDOW, super::events::RECENTS_CHANGED, ());
    }

    /// The path of the recent **Open Recent** lists `index`th in `list`, if it's still there.
    pub fn recent_path<R: Runtime>(app: &AppHandle<R>, list: RecentList, index: usize) -> Option<PathBuf> {
        session_lock(app).recent_paths(list).into_iter().nth(index)
    }

    fn session_lock<R: Runtime>(app: &AppHandle<R>) -> MutexGuard<'_, session::Store> {
        app.state::<SessionStore>()
            .inner()
            .0
            .lock()
            .expect("the session's lock isn't poisoned")
    }

    /// What the menu bar's greyed-out items depend on: a document open, several tabs, a closed tab (FILE-7.1, TAB-4).
    #[tauri::command]
    pub fn set_menu_state<R: Runtime>(app: AppHandle<R>, state: crate::menu::MenuState) {
        crate::menu::set_state(&app, state);
    }

    /// Opens one of the core's context menus (APP-1.5), at `at`, in the screen's pixels from the window's top left, where
    /// the front end's event for it was: the pointer, or what has the keyboard when it was opened from there
    /// (APP-3.2). The item chosen comes as a menu event.
    #[tauri::command]
    pub fn show_context_menu<R: Runtime>(
        window: tauri::Window<R>,
        menu: crate::menu::ContextMenu,
        at: Option<(f64, f64)>,
    ) -> Result<(), String> {
        crate::menu::popup(&window, menu, at).map_err(|error| error.to_string())
    }

    /// Opens a web or mail link in the system's default browser or mail app (VIEW-3.3). Any other kind of address
    /// does nothing, so a document's link can never start a program. The system may take a while to start the app,
    /// so it's asked off the main thread (APP-4.1).
    #[tauri::command]
    pub async fn open_link(url: String) -> Result<(), String> {
        let url = links::web_link(&url).ok_or("Only web and mail links open outside Arkdo")?;
        tauri::async_runtime::spawn_blocking(move || tauri_plugin_opener::open_url(url.as_str(), None::<&str>))
            .await
            .map_err(|error| error.to_string())?
            .map_err(|error| error.to_string())
    }

    /// Opens the project's page on GitHub in the browser (APP-6.1). It takes no address, so About, whose capability
    /// grants it, can open nothing else.
    #[tauri::command]
    pub async fn open_repository() -> Result<(), String> {
        open_link(links::REPOSITORY.into()).await
    }

    /// Opens the project's credits on GitHub in the browser (APP-6.2), with no address asked for, as
    /// [`open_repository`].
    #[tauri::command]
    pub async fn open_credits() -> Result<(), String> {
        open_link(links::CREDITS.into()).await
    }

    /// Shows a file or folder in the system's file manager, selected, rather than opening it (VIEW-3.4, FILE-7).
    #[tauri::command]
    pub async fn reveal_path<R: Runtime>(app: AppHandle<R>, path: PathBuf) -> Result<(), String> {
        tauri::async_runtime::spawn_blocking(move || {
            reachable(&app, &path)?;
            tauri_plugin_opener::reveal_item_in_dir(&path).map_err(|error| error.to_string())
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// Lets the asset protocol serve a document's images on disk, each file on its own and only image files
    /// (VIEW-3.6), and says what each one is. Files already let through stay so while the app runs.
    #[tauri::command]
    pub async fn allow_images<R: Runtime>(app: AppHandle<R>, paths: Vec<PathBuf>) -> Vec<ImageAccess> {
        tauri::async_runtime::spawn_blocking(move || {
            let scope = app.asset_protocol_scope();
            let shares = app.state::<Shares>();
            let mut following = shares.following();
            paths
                .iter()
                .map(|path| match following.allows(path).then(|| links::image_file(path)) {
                    // Checked before it's looked at, since looking at it would reach the other computer (APP-5.2).
                    None => ImageAccess::Missing,
                    Some(Ok(real)) if scope.allow_file(&real).is_ok() => ImageAccess::Allowed,
                    Some(Ok(_)) => ImageAccess::Missing,
                    Some(Err(access)) => access,
                })
                .collect()
        })
        .await
        .unwrap_or_default()
    }

    /// Opens a folder: starts watching it, then walks it in the background, sending what it finds as
    /// [`super::events::FOLDER_SCAN`] events (FILE-5.1). The folder open before, if any, is closed. Opening the
    /// same folder again walks it from scratch, as **Rescan** does (TREE-2.7). The front end numbers each opening
    /// with `id`, which every event about it carries, so an older opening's events are told apart. Says whether the
    /// system can't watch the folder, so it's checked every 2 seconds instead (FILE-6.6).
    #[tauri::command]
    pub async fn open_folder<R: Runtime>(app: AppHandle<R>, path: PathBuf, id: u64) -> Result<bool, String> {
        tauri::async_runtime::spawn_blocking(move || {
            reachable(&app, &path)?;
            let generation = {
                let mut folders = folder_lock(&app);
                if id < folders.newest {
                    // A newer opening or closing came first.
                    return Ok(false);
                }
                folders.newest = id;
                folders.generation
            };
            // A folder that isn't there, or can't be read, says so rather than looking empty.
            std::fs::read_dir(&path).map_err(|error| error.to_string())?;
            let stop = Arc::new(AtomicBool::default());
            let closed = Arc::new(AtomicBool::new(false));
            let replaced = {
                let mut folders = folder_lock(&app);
                if folders.generation != generation || folders.newest != id {
                    return Ok(false);
                }
                // Stopped while the folder was answering (FILE-5.2): its walk ends as it starts.
                stop.store(folders.stopped == Some(id), Ordering::Relaxed);
                folders.open.replace(Opened {
                    id,
                    stop: stop.clone(),
                    closed: closed.clone(),
                    _watchers: None,
                })
            };
            if let Some(replaced) = replaced {
                replaced.close();
            }
            // Stopping the folder before can wait on the disk, and a newer opening or closing may have come meanwhile.
            if closed.load(Ordering::Relaxed) {
                return Ok(false);
            }
            // Every way of opening a folder comes here, so here, once it's the newest, it becomes the most recent
            // (HOME-2.1). A session file that can't be written doesn't stop the folder opening.
            // The lock is let go before the recents are listed again, which takes it too.
            // The list changes in memory even when it can't be written, so Open Recent is made again unless nothing
            // changed.
            let noted = session_lock(&app).note_folder(&path);
            keep_new_links(&app);
            if !matches!(noted, Ok(false)) {
                recents_changed(&app);
            }
            let known = Arc::new(folder::Known::default());
            let emitter = app.clone();
            let watcher = folder::watch_folder(&path, may_reach(&app), closed.clone(), known.clone(), move |report| {
                let (changes, rescan) = match report {
                    Report::Changed(changes) => (changes, false),
                    Report::Missed => (Changes::default(), true),
                };
                let _ = emitter.emit_to(
                    crate::MAIN_WINDOW,
                    super::events::FOLDER_CHANGED,
                    FolderChanged {
                        id,
                        changes,
                        exists: None,
                        rescan,
                    },
                );
            });
            let emitter = app.clone();
            let itself = crate::watch::watch_folder_itself(&path, may_reach(&app), move |exists| {
                let _ = emitter.emit_to(
                    crate::MAIN_WINDOW,
                    super::events::FOLDER_CHANGED,
                    FolderChanged {
                        id,
                        changes: Changes::default(),
                        exists: Some(exists),
                        rescan: false,
                    },
                );
            });
            let polling = watcher.polling;
            let mut watchers = Some((watcher, itself));
            {
                let mut folders = folder_lock(&app);
                let current = folders.generation == generation;
                if let Some(opened) = folders.open.as_mut().filter(|opened| current && opened.id == id) {
                    opened._watchers = watchers.take();
                }
            }
            if watchers.is_some() {
                // Another folder was asked for, or this one closed, while the watchers were set up.
                closed.store(true, Ordering::Relaxed);
                drop(watchers);
                return Ok(polling);
            }
            let emitter = app.clone();
            std::thread::spawn(move || walk(&emitter, id, &path, &stop, &known));
            Ok(polling)
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// Walks the folder, sending what it finds and then how it ended. The watcher is told what it found, so it can
    /// tell when one of them goes without the system saying so.
    fn walk<R: Runtime>(app: &AppHandle<R>, id: u64, path: &Path, stop: &AtomicBool, known: &folder::Known) {
        let (end, documents) = folder::scan(path, stop, folder::FOLDER_LIMIT, |found, documents| {
            known.add(&found);
            let _ = app.emit_to(
                crate::MAIN_WINDOW,
                super::events::FOLDER_SCAN,
                FolderScan {
                    id,
                    found,
                    documents,
                    end: None,
                },
            );
        });
        known.walked(end);
        let _ = app.emit_to(
            crate::MAIN_WINDOW,
            super::events::FOLDER_SCAN,
            FolderScan {
                id,
                found: Vec::new(),
                documents,
                end: Some(end),
            },
        );
    }

    /// **Stop**: the walk of the opening numbered `id` ends, keeping what it found (FILE-5.2). The folder is still
    /// watched. An opening still waiting for the folder to answer is stopped once it has. A newer opening's walk goes on.
    #[tauri::command]
    pub fn stop_folder_scan(folder: State<'_, OpenFolder>, id: u64) {
        let mut folders = folder.0.lock().expect("the folder's lock isn't poisoned");
        folders.stopped = folders.stopped.max(Some(id));
        if let Some(opened) = folders.open.as_ref().filter(|opened| opened.id == id) {
            opened.stop.store(true, Ordering::Relaxed);
        }
    }

    /// Closes the open folder, as the closing numbered `id`: its walk stops and its watching ends (FILE-2.3). An
    /// opening numbered below it that's still being set up doesn't open after this.
    #[tauri::command]
    pub async fn close_folder<R: Runtime>(app: AppHandle<R>, id: u64) {
        let _ = tauri::async_runtime::spawn_blocking(move || close(&app, id)).await;
    }

    /// Stops the open folder's walk and watching, outside the lock, since stopping a watcher can wait on the disk.
    fn close<R: Runtime>(app: &AppHandle<R>, id: u64) {
        let closed = {
            let mut folders = folder_lock(app);
            if id < folders.newest {
                return;
            }
            folders.newest = id;
            folders.open.take()
        };
        if let Some(opened) = closed {
            opened.close();
        }
    }

    fn folder_lock<R: Runtime>(app: &AppHandle<R>) -> MutexGuard<'_, Folders> {
        app.state::<OpenFolder>()
            .inner()
            .0
            .lock()
            .expect("the folder's lock isn't poisoned")
    }

    /// The searches running.
    #[derive(Default)]
    pub struct Searches(pub Mutex<Running>);

    /// How many ended searches are remembered. Far fewer can end while a stop is on its way.
    const ENDED_KEPT: usize = 100;

    #[derive(Default)]
    pub struct Running {
        /// What stops each one, by the number the front end gave it. One stopped before it started is here too, since
        /// commands can run out of order.
        pub stops: HashMap<u64, Arc<AtomicBool>>,
        /// The last ones that ended, oldest first, which a stop on its way as they did may still ask for.
        over: VecDeque<u64>,
    }

    /// What a search found: documents with matches in them, and how many it has searched so far; or, as its last word,
    /// how it ended.
    #[derive(Debug, Clone, Serialize)]
    pub struct SearchFound {
        pub id: u64,
        pub found: Vec<search::Found>,
        pub searched: usize,
        pub end: Option<SearchEnd>,
    }

    /// Searches the documents at `paths` (SRCH-2), off the main thread (APP-4.1), sending what it finds as
    /// [`super::events::SEARCH`] events numbered `id`, the last one saying how it ended. With `changed`, they've just
    /// changed on disk, so one caught mid-save is read again. It answers once it's done. Like `read_document`, it
    /// reads only documents, and none on a computer the user opened nothing from (APP-5.2).
    #[tauri::command]
    pub async fn search_documents<R: Runtime>(
        app: AppHandle<R>,
        id: u64,
        paths: Vec<String>,
        query: search::Query,
        changed: bool,
    ) -> Result<(), String> {
        let stop = search_lock(&app).stops.entry(id).or_default().clone();
        let handle = app.clone();
        let searched = tauri::async_runtime::spawn_blocking(move || {
            let matcher = Matcher::new(&query)?;
            let shares = handle.state::<Shares>();
            let mut following = shares.following();
            let paths: Vec<String> = paths
                .into_iter()
                .filter(|path| following.allows(Path::new(path)))
                .collect();
            let send = |found, searched, end| {
                let found = SearchFound {
                    id,
                    found,
                    searched,
                    end,
                };
                let _ = handle.emit_to(crate::MAIN_WINDOW, super::events::SEARCH, found);
            };
            let end = search::search(
                &paths,
                &matcher,
                changed,
                &stop,
                search::MATCH_LIMIT,
                |found, searched| send(found, searched, None),
            );
            send(Vec::new(), paths.len(), Some(end));
            Ok(())
        })
        .await;
        {
            let mut searches = search_lock(&app);
            searches.stops.remove(&id);
            searches.over.push_back(id);
            if searches.over.len() > ENDED_KEPT {
                searches.over.pop_front();
            }
        }
        searched.map_err(|error| error.to_string())?
    }

    /// **Stop** (SRCH-2.6), or another search taking this one's place. It does nothing to one that's over.
    #[tauri::command]
    pub fn stop_search<R: Runtime>(app: AppHandle<R>, id: u64) {
        let mut searches = search_lock(&app);
        if !searches.over.contains(&id) {
            searches.stops.entry(id).or_default().store(true, Ordering::Relaxed);
        }
    }

    /// Stops every search, as the window is reloaded.
    fn stop_searches<R: Runtime>(app: &AppHandle<R>) {
        for stop in search_lock(app).stops.values() {
            stop.store(true, Ordering::Relaxed);
        }
    }

    fn search_lock<R: Runtime>(app: &AppHandle<R>) -> MutexGuard<'_, Running> {
        app.state::<Searches>()
            .inner()
            .0
            .lock()
            .expect("the searches' lock isn't poisoned")
    }

    /// The system's folder dialog, for **Open Folder…** (FILE-2.2). Nothing chosen is nothing, and so is a folder
    /// whose path isn't valid Unicode, which the window can't be sent.
    #[tauri::command]
    pub async fn pick_folder<R: Runtime>(window: WebviewWindow<R>) -> Option<PathBuf> {
        let dialog = window.dialog().file().set_parent(&window);
        tauri::async_runtime::spawn_blocking(move || {
            let picked = dialog.blocking_pick_folder();
            // Windows' dialog can make the folder picked in the working one.
            crate::leave_working_folder();
            picked
        })
        .await
        .ok()
        .flatten()
        .and_then(|path| path.into_path().ok())
        .filter(|path| path.to_str().is_some())
        .inspect(|path| window.state::<Shares>().note([path.as_path()]))
    }

    /// Asks what opening a folder needs asked first, in the system's own dialogs: whether to replace the folder open
    /// (FILE-3.3), and whether to open one that may hold a very large number of files (FILE-5.3). Says whether to go
    /// ahead.
    #[tauri::command]
    pub async fn confirm_open_folder<R: Runtime>(
        window: WebviewWindow<R>,
        path: PathBuf,
        current: Option<PathBuf>,
    ) -> bool {
        let home = window.path().home_dir().ok();
        let ask = |message: String, ok: &str| {
            window
                .dialog()
                .message(message)
                .title("Arkdo")
                .kind(MessageDialogKind::Warning)
                .parent(&window)
                .buttons(MessageDialogButtons::OkCancelCustom(ok.into(), "Cancel".into()))
        };
        let mut questions = Vec::new();
        if let Some(current) = current {
            questions.push(ask(
                format!("Open \"{}\" instead of \"{}\"?", name(&path), name(&current)),
                "Open Folder",
            ));
        }
        if folder::is_large(&path, home.as_deref()) {
            questions.push(ask(
                "This folder may contain a very large number of files.".into(),
                "Open Anyway",
            ));
        }
        tauri::async_runtime::spawn_blocking(move || questions.into_iter().all(|question| question.blocking_show()))
            .await
            .unwrap_or(false)
    }

    /// A folder's name as the questions show it: its last part, or the whole path for a drive's root.
    fn name(path: &Path) -> String {
        path.file_name().map_or_else(
            || path.display().to_string(),
            |name| name.to_string_lossy().into_owned(),
        )
    }

    /// The system's file dialog, filtered to Markdown, for **Open File…** (FILE-2.1). Nothing chosen is an empty list,
    /// and a file whose path isn't valid Unicode, which the window can't be sent, is left out. It belongs to the window, so the window waits while it's open, and it waits on a thread of its own rather than
    /// one of the async runtime's.
    #[tauri::command]
    pub async fn pick_documents<R: Runtime>(window: WebviewWindow<R>) -> Vec<PathBuf> {
        let dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("Markdown", &["md", "markdown"]);
        tauri::async_runtime::spawn_blocking(move || {
            let picked = dialog.blocking_pick_files();
            // Windows' dialog can make the folder picked in the working one.
            crate::leave_working_folder();
            picked
        })
        .await
        .ok()
        .flatten()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|path| path.into_path().ok())
        .filter(|path| path.to_str().is_some())
        .inspect(|path| window.state::<Shares>().note([path.as_path()]))
        .collect()
    }

    /// Whether the window calling a command is the one it's for. Each window's capability grants only its own
    /// commands; this checks again, so a diagrams window can never ask for drawings, nor the main window answer.
    fn only_from<R: Runtime>(window: &WebviewWindow<R>, label: &str) -> Result<(), String> {
        if window.label() == label {
            Ok(())
        } else {
            Err(format!("only the {label} window may call this"))
        }
    }

    /// Whether the window calling is the diagrams window open: one closing, whose drawing ran out of time, is refused.
    fn only_from_diagrams<R: Runtime>(window: &WebviewWindow<R>) -> Result<(), String> {
        if diagrams::open_label(window.app_handle()).as_deref() == Some(window.label()) {
            Ok(())
        } else {
            Err("only the open diagrams window may call this".into())
        }
    }

    /// The main window opens the diagrams window, if it isn't open, the first time it has a diagram to draw, and
    /// again after closing it (DIAG-1.8). The diagrams window says when it's ready ([`diagrams_ready`]). It's
    /// asynchronous, since a window made in a synchronous command deadlocks on Windows.
    #[tauri::command]
    pub async fn open_diagrams<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
        only_from(&window, crate::MAIN_WINDOW)?;
        diagrams::open(window.app_handle()).map_err(|error| error.to_string())
    }

    /// The main window asks the diagrams window to draw a diagram, answered with [`diagram_drawn`].
    #[tauri::command]
    pub fn draw_diagram<R: Runtime>(
        window: WebviewWindow<R>,
        id: u64,
        source: String,
        theme: diagrams::Theme,
    ) -> Result<(), String> {
        only_from(&window, crate::MAIN_WINDOW)?;
        let label = diagrams::open_label(window.app_handle()).ok_or("the diagrams window isn't open")?;
        window
            .emit_to(
                label.as_str(),
                crate::events::DRAW_DIAGRAM,
                diagrams::Draw { id, source, theme },
            )
            .map_err(|error| error.to_string())
    }

    /// The main window closes the diagrams window, ending a drawing that took too long or a page that didn't load.
    #[tauri::command]
    pub async fn close_diagrams<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
        only_from(&window, crate::MAIN_WINDOW)?;
        diagrams::close(window.app_handle());
        Ok(())
    }

    /// The diagrams window is ready to draw.
    #[tauri::command]
    pub fn diagrams_ready<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
        only_from_diagrams(&window)?;
        window
            .emit_to(crate::MAIN_WINDOW, crate::events::DIAGRAMS_READY, ())
            .map_err(|error| error.to_string())
    }

    /// The diagrams window answers a drawing the main window asked for.
    #[tauri::command]
    pub fn diagram_drawn<R: Runtime>(
        window: WebviewWindow<R>,
        id: u64,
        drawing: diagrams::Drawing,
    ) -> Result<(), String> {
        only_from_diagrams(&window)?;
        window
            .emit_to(
                crate::MAIN_WINDOW,
                crate::events::DIAGRAM_DRAWN,
                diagrams::Drawn { id, drawing },
            )
            .map_err(|error| error.to_string())
    }
}

/// Starts the app.
pub fn run() {
    let current_dir = std::env::current_dir().unwrap_or_default();
    let startup = paths::command_line_paths(std::env::args_os(), &current_dir);
    with_commands(tauri::Builder::default(), startup)
        // First, so a second Arkdo hands its paths over before it sets anything else up (FILE-1.2).
        .plugin(tauri_plugin_single_instance::init(forward_paths))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Not before: the single-instance plugin, set up by now, sends this folder to the Arkdo already running.
            leave_working_folder();
            let config_dir = app.path().app_config_dir()?;
            let settings = manage_stores(app.handle(), &config_dir);
            window_place::manage(app.handle(), config_dir.join("window.json"));
            menu::install(app.handle(), &settings)?;
            commands::recents_changed(app.handle());
            open_main_window(app, &settings)?;
            #[cfg(target_os = "macos")]
            {
                smooth_scroll::set(settings.smooth_scrolling);
                smooth_scroll::ease(app.handle());
            }
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                use tauri::Emitter;
                let handle = app.handle().clone();
                full_screen::on_left(&window, move || left_full_screen(&handle))?;
                let handle = app.handle().clone();
                swipe::on_swipe(&window, move |swipe| {
                    let _ = handle.emit_to(MAIN_WINDOW, events::SWIPE, swipe);
                })?;
            }
            Ok(())
        })
        .on_menu_event(menu::handle)
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. }
                if window.label() == MAIN_WINDOW && close_requested(window.app_handle()) =>
            {
                api.prevent_close();
            }
            tauri::WindowEvent::Moved(_)
            | tauri::WindowEvent::Resized(_)
            | tauri::WindowEvent::ScaleFactorChanged { .. }
                if window.label() == MAIN_WINDOW =>
            {
                window_place::changed(window.app_handle());
            }
            // The diagrams window is hidden, so it would keep the app running once the main window has closed, and
            // so would Preferences and About, which go with it.
            tauri::WindowEvent::Destroyed if window.label() == MAIN_WINDOW => {
                diagrams::close_all(window.app_handle());
                for small in small_window::ALL {
                    small_window::close(window.app_handle(), small);
                }
            }
            tauri::WindowEvent::Focused(focused) => {
                if let Some(small) = small_window::labelled(window.label()) {
                    menu::set_small_window_focused(window.app_handle(), small, *focused);
                }
            }
            tauri::WindowEvent::Destroyed => {
                if let Some(small) = small_window::labelled(window.label()) {
                    menu::set_small_window_focused(window.app_handle(), small, false);
                }
            }
            // What's dragged in is the user's to open, so its computer may be reached (APP-5.2): from the moment it
            // enters, since the drop overlay looks at it to say what a drop would do (FILE-3.5).
            tauri::WindowEvent::DragDrop(
                tauri::DragDropEvent::Enter { paths, .. } | tauri::DragDropEvent::Drop { paths, .. },
            ) => {
                window
                    .state::<shares::Shares>()
                    .note(paths.iter().map(PathBuf::as_path));
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("failed to run Arkdo")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            match _event {
                // Clicking Arkdo in the Dock, or opening it again in Finder, brings a closed or minimized window back.
                // One closed in full screen is still visible while it leaves.
                tauri::RunEvent::Reopen {
                    has_visible_windows, ..
                } if !has_visible_windows || window_closed(_app).closed => show_main_window(_app),
                // Documents opened from Finder, whether they started Arkdo or it was running (FILE-1.1).
                tauri::RunEvent::Opened { urls } => open_paths(_app, paths::file_url_paths(&urls)),
                _ => {}
            }
        });
}

/// Moves from the folder Arkdo was started in, which can be a document's own, to the one its program is in. Windows
/// lets nobody rename a program's working folder, or one above it, while the program runs (FILE-6.7), and the
/// webview's processes take theirs from Arkdo's. Elsewhere nothing needs it.
fn leave_working_folder() {
    if cfg!(windows)
        && let Ok(program) = std::env::current_exe()
        && let Some(folder) = program.parent()
    {
        let _ = std::env::set_current_dir(folder);
    }
}

/// The core's state and commands, on any runtime, so the commands can be tested as the window calls them.
fn with_commands<R: tauri::Runtime>(builder: tauri::Builder<R>, startup: Vec<std::path::PathBuf>) -> tauri::Builder<R> {
    let shares = shares::Shares::default();
    shares.note(startup.iter().map(PathBuf::as_path));
    builder
        .manage(shares)
        .manage(commands::StartupPaths(Mutex::new(Some(startup))))
        .manage(commands::Watchers::default())
        .manage(commands::OpenFolder::default())
        .manage(commands::Searches::default())
        .manage(commands::Closing::default())
        .manage(commands::WindowClosed::default())
        .manage(diagrams::Diagrams::default())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::startup,
            commands::inspect_paths,
            commands::read_document,
            commands::watch_document,
            commands::unwatch_document,
            commands::pick_documents,
            commands::get_settings,
            commands::update_settings,
            commands::restore_defaults,
            commands::open_preferences,
            commands::get_session,
            commands::save_session,
            commands::folder_session,
            commands::close_window,
            commands::finish_closing,
            commands::get_recents,
            commands::note_recent_files,
            commands::remove_recent,
            commands::open_link,
            commands::open_repository,
            commands::open_credits,
            commands::reveal_path,
            commands::allow_images,
            commands::set_menu_state,
            commands::show_context_menu,
            commands::open_folder,
            commands::stop_folder_scan,
            commands::close_folder,
            commands::pick_folder,
            commands::confirm_open_folder,
            commands::search_documents,
            commands::stop_search,
            commands::open_diagrams,
            commands::draw_diagram,
            commands::close_diagrams,
            commands::diagrams_ready,
            commands::diagram_drawn,
        ])
}

/// Reads the settings and the session from `config_dir` and keeps them for the commands. Returns the settings.
fn manage_stores<R: tauri::Runtime>(app: &tauri::AppHandle<R>, config_dir: &std::path::Path) -> settings::Settings {
    let store = settings::Store::load(config_dir.join("settings.json"));
    let settings = store.settings();
    app.manage(commands::SettingsStore(Mutex::new(store)));
    let session = session::Store::load(config_dir.join("session.json"));
    // What the session holds was opened by the user, so its computers may be reached, and those its links led to then
    // (APP-5.2).
    app.state::<shares::Shares>()
        .note_held(session.paths().iter().map(PathBuf::as_path), session.links());
    app.manage(commands::SessionStore(Mutex::new(session)));
    settings
}

/// Whether the app stays running once its window closes, as Mac apps do (APP-8.4).
const STAYS_RUNNING: bool = cfg!(target_os = "macos");

/// The window was asked to close. Says whether it's kept: on the Mac it's only hidden, and the app stays running, and
/// elsewhere it's kept until the session is saved.
fn close_requested<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> bool {
    if STAYS_RUNNING {
        hide_main_window(app);
        true
    } else {
        ask_to_close(app, false)
    }
}

/// Closes the window with the app still running (APP-8.4). It's hidden rather than destroyed, so it comes back as it
/// was: its size and place, its history and its closed tabs. Its page keeps running, and saves the session now. Runs
/// on the main thread, as everything that closes or shows the window does, so the menus always match it.
fn hide_main_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use tauri::Emitter;
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    // Tauri says a window is out of full screen as soon as it starts to leave, so one still leaving is remembered.
    let full_screen = window.is_fullscreen().unwrap_or(false);
    let wait = {
        let mut state = window_closed(app);
        state.closed = true;
        state.leaving_full_screen |= full_screen;
        state.leaving_full_screen
    };
    let _ = app.emit_to(MAIN_WINDOW, events::WINDOW_CLOSED, ());
    menu::set_window_open(app, false);
    if full_screen {
        let _ = window.set_fullscreen(false);
    }
    // Hidden in full screen, a window would leave its empty space on show, so it's hidden once it has left
    // (`left_full_screen`).
    if !wait {
        window_place::save(app);
        let _ = window.hide();
    }
}

/// The window has left full screen: it's hidden if it was closed, unless it was brought back meanwhile.
#[cfg(target_os = "macos")]
fn left_full_screen<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    let closed = {
        let mut state = window_closed(app);
        state.leaving_full_screen = false;
        state.closed
    };
    if closed && let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.hide();
    }
}

/// [`show_main_window_with`] nothing to open, for the Mac's Dock.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn show_main_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    show_main_window_with(app, Vec::new(), |_| {});
}

/// Brings the window to the front, back from being closed (APP-8.4) or minimized, on the main thread, to open `paths` in
/// it. The front end hears of them, and of the window having been closed, before it shows, so it can hide what it had. `then` runs once it shows, so what it sends always comes after.
pub(crate) fn show_main_window_with<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    paths: Vec<PathBuf>,
    then: impl FnOnce(&tauri::AppHandle<R>) + Send + 'static,
) {
    use tauri::Emitter;
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(window) = handle.get_webview_window(MAIN_WINDOW) else {
            return;
        };
        let (closed, leaving_full_screen) = {
            let mut state = window_closed(&handle);
            (std::mem::take(&mut state.closed), state.leaving_full_screen)
        };
        if closed || !paths.is_empty() {
            let _ = handle.emit_to(MAIN_WINDOW, events::OPEN_PATHS, commands::OpenPaths { paths, closed });
        }
        // One still leaving full screen goes back to its place by itself.
        if closed && !leaving_full_screen {
            window_place::bring_on_screen(&window);
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        menu::set_window_open(&handle, true);
        then(&handle);
    });
}

fn window_closed<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> std::sync::MutexGuard<'_, commands::ClosedState> {
    app.state::<commands::WindowClosed>()
        .inner()
        .0
        .lock()
        .expect("the closed window's lock isn't poisoned")
}

/// How long the front end has to save the session as the window closes, before it closes anyway.
const CLOSING_WAIT: std::time::Duration = std::time::Duration::from_secs(1);

/// The window is to close, where that quits, or the app to quit (**Exit**). The first time, the front end is asked to
/// save the session first (APP-4.5) and the window stays open until it's done, or until [`CLOSING_WAIT`] has passed,
/// so a front end that's stuck can't keep it open. Says whether the window was kept open; asked again meanwhile, it
/// isn't.
pub(crate) fn ask_to_close<R: tauri::Runtime>(app: &tauri::AppHandle<R>, quit: bool) -> bool {
    use tauri::Emitter;
    let Some(closing) = app.try_state::<commands::Closing>() else {
        return false;
    };
    {
        let mut closing = closing.0.lock().expect("the closing lock isn't poisoned");
        if *closing != commands::ClosingState::Open {
            return false;
        }
        *closing = commands::ClosingState::Asked { quit };
    }
    if app.emit_to(MAIN_WINDOW, events::CLOSING, ()).is_err() {
        finish_closing(app);
        return true;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CLOSING_WAIT);
        finish_closing(&app);
    });
    true
}

/// Quits, if **Exit** asked to, or else closes the window, which on Windows quits too. Only the first call after
/// [`ask_to_close`] does: the front end's, or the one once its time is up.
fn finish_closing<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    let Some(closing) = app.try_state::<commands::Closing>() else {
        return;
    };
    let quit = {
        let mut closing = closing.0.lock().expect("the closing lock isn't poisoned");
        let commands::ClosingState::Asked { quit } = *closing else {
            return;
        };
        *closing = commands::ClosingState::Finished;
        quit
    };
    window_place::save(app);
    match app.get_webview_window("main") {
        Some(window) if !quit => {
            let _ = window.destroy();
        }
        _ => app.exit(0),
    }
}

/// Arkdo was started again while running: the paths it was given open in this window, which comes to the front
/// (FILE-1.2), even when they're already open (FILE-4.3).
fn forward_paths(app: &tauri::AppHandle, args: Vec<String>, current_dir: String) {
    let paths = paths::command_line_paths(args.into_iter().map(Into::into), std::path::Path::new(&current_dir));
    open_paths(app, paths);
}

/// Opens paths the user opened from outside the window, a second Arkdo's or Finder's (FILE-1.1), in the window, which
/// comes to the front. Finder's can come before the window is made, when they join what the app started with.
fn open_paths<R: tauri::Runtime>(app: &tauri::AppHandle<R>, paths: Vec<PathBuf>) {
    app.state::<shares::Shares>().note(paths.iter().map(PathBuf::as_path));
    // Until the window has asked what the app started with, it isn't listening yet, so these join those. The lock is
    // let go before the window shows, which takes others.
    let sent = {
        let startup = app.state::<commands::StartupPaths>();
        let mut waiting = startup.0.lock().expect("the startup paths' lock isn't poisoned");
        match waiting.as_mut() {
            Some(waiting) => {
                waiting.extend(paths);
                Vec::new()
            }
            None => paths,
        }
    };
    show_main_window_with(app, sent, |_| {});
}

/// Opens the main window from its configuration, which doesn't create it itself (`create: false`), so it can be
/// guarded: the window only ever shows the app's own pages, and a document can't open another window (APP-5.5).
/// The document view handles every link itself, so this only catches what gets past it. It opens in the theme set,
/// so it never flashes the other one (APP-1.3), and shows once it's back in its place (APP-1.4).
fn open_main_window<R: tauri::Runtime>(app: &tauri::App<R>, settings: &settings::Settings) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .expect("tauri.conf.json configures the main window");
    let dev_server = app.config().build.dev_url.clone().filter(|_| tauri::is_dev());
    // The least the interface fits in, which is more with larger text (APP-9.3).
    let least = (config.min_width.unwrap_or(0.0), config.min_height.unwrap_or(0.0));
    let least = text_size::sized(app.handle(), least);
    let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
        .min_inner_size(least.0, least.1)
        .theme(window_theme(settings.theme))
        .visible(false)
        // WebView2 keeps a touchpad's pinch from the page unless its own zoom is on. The page takes every pinch and
        // Ctrl + wheel for itself (APP-3.3), so the webview never zooms the window. Elsewhere this adds Tauri's zoom.
        .zoom_hotkeys_enabled(cfg!(windows))
        // F5 and Ctrl+R would reload the window, losing its history. The page still hears every key.
        .browser_accelerator_keys(false)
        .on_navigation(move |url| links::is_app_page(url, dev_server.as_ref(), &links::MAIN_PAGES))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    window_place::restore(&window);
    window.show()?;
    window.set_focus()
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
    fn home_1_3_a_recent_is_there_gone_or_out_of_reach() {
        let shares = shares::Shares::default();
        let dir = tempfile::tempdir().expect("a temporary folder");
        let file = dir.path().join("a.md");
        std::fs::write(&file, "# A").expect("the file is written");
        let look = |path: PathBuf, is: fn(&std::fs::Metadata) -> bool| {
            let recent = commands::look_at_recent(path, &mut shares.following(), is);
            (recent.exists, recent.unavailable)
        };
        assert_eq!(look(file.clone(), std::fs::Metadata::is_file), (true, false));
        assert_eq!(
            look(file, std::fs::Metadata::is_dir),
            (false, false),
            "a file isn't a recent folder"
        );
        assert_eq!(
            look(dir.path().join("gone.md"), std::fs::Metadata::is_file),
            (false, false)
        );
        let unreachable = paths::tests::unreachable_path();
        assert_eq!(look(unreachable, std::fs::Metadata::is_file), (false, true));
    }

    #[test]
    fn version_matches_the_front_end() {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).expect("app/package.json isn't JSON");
        assert_eq!(Some(app_info().version), package["version"].as_str());
    }

    /// One directive of a Content Security Policy written as one line, as its sources.
    fn directive<'a>(policy: &'a str, name: &str) -> Vec<&'a str> {
        policy
            .split(';')
            .map(str::trim)
            .find_map(|part| part.strip_prefix(name).filter(|rest| rest.starts_with(' ')))
            .map(|sources| sources.split_whitespace().collect())
            .unwrap_or_default()
    }

    /// Pins what decides what a document may load or run, so loosening any of it fails here first (APP-5.2, APP-5.3,
    /// VIEW-3.6, DIAG-1.7).
    #[test]
    fn app_5_2_app_5_3_the_security_configuration_is_pinned() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json is JSON");
        let security = &config["app"]["security"];
        // No inline or evaluated scripts, web images only over https, and nothing else from the web but the project's
        // latest release, for the check for a newer version (APP-7.4). Diagrams are drawn in a window of their own, so
        // no page of the app needs a frame (DIAG-1.8).
        let repository = links::REPOSITORY.replace("https://github.com/", "https://api.github.com/repos/");
        let latest = format!("{repository}/releases/latest");
        let mut policy = serde_json::json!({
            "default-src": "'self'",
            "script-src": "'self'",
            "style-src": "'self'",
            "style-src-elem": "'self' 'unsafe-inline'",
            "style-src-attr": "'unsafe-inline'",
            "img-src": "'self' data: asset: http://asset.localhost https:",
            "font-src": "'self'",
            "connect-src": format!("ipc: http://ipc.localhost {latest}"),
            "object-src": "'none'",
            "frame-src": "'none'",
            "base-uri": "'none'",
            "form-action": "'none'",
        });
        assert_eq!(security["csp"], policy);
        // The dev server adds its styles to the page, and reloads it over a socket.
        policy["style-src"] = "'self' 'unsafe-inline'".into();
        policy["connect-src"] = format!("'self' ipc: http://ipc.localhost ws://localhost:5173 {latest}").into();
        assert_eq!(security["devCsp"], policy);
        assert_eq!(
            security["assetProtocol"]["scope"],
            serde_json::json!([]),
            "images are let through one file at a time"
        );
        let capabilities: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/main.json")).expect("main.json is JSON");
        assert_eq!(capabilities["windows"], serde_json::json!([MAIN_WINDOW]));
        assert_eq!(
            capabilities["permissions"],
            serde_json::json!([
                "allow-app-info",
                "allow-startup",
                "allow-inspect-paths",
                "allow-read-document",
                "allow-watch-document",
                "allow-unwatch-document",
                "allow-pick-documents",
                "allow-get-settings",
                "allow-update-settings",
                "allow-open-preferences",
                "allow-get-session",
                "allow-save-session",
                "allow-folder-session",
                "allow-close-window",
                "allow-finish-closing",
                "allow-get-recents",
                "allow-note-recent-files",
                "allow-remove-recent",
                "allow-open-link",
                "allow-reveal-path",
                "allow-allow-images",
                "allow-set-menu-state",
                "allow-show-context-menu",
                "allow-open-folder",
                "allow-stop-folder-scan",
                "allow-close-folder",
                "allow-pick-folder",
                "allow-confirm-open-folder",
                "allow-search-documents",
                "allow-stop-search",
                "allow-open-diagrams",
                "allow-draw-diagram",
                "allow-close-diagrams",
                "core:event:allow-listen",
                "core:event:allow-unlisten",
                "core:window:allow-set-title"
            ]),
            "the main window calls the core's own commands, none that only another window needs, and of Tauri's hears \
             events and sets its title"
        );
        let capabilities: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/diagrams.json")).expect("diagrams.json is JSON");
        assert_eq!(capabilities["windows"], serde_json::json!(["diagrams-*"]));
        assert_eq!(
            capabilities["permissions"],
            serde_json::json!([
                "allow-diagrams-ready",
                "allow-diagram-drawn",
                "core:event:allow-listen",
                "core:event:allow-unlisten"
            ]),
            "the diagrams window only answers, so it can't send the main window any other event"
        );
        let capabilities: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/preferences.json")).expect("preferences.json is JSON");
        assert_eq!(
            capabilities["windows"],
            serde_json::json!([small_window::PREFERENCES.label])
        );
        assert_eq!(
            capabilities["permissions"],
            serde_json::json!([
                "allow-get-settings",
                "allow-update-settings",
                "allow-restore-defaults",
                "allow-close-window",
                "core:event:allow-listen",
                "core:event:allow-unlisten"
            ]),
            "the Preferences window reaches the settings alone, never the user's files"
        );
        let capabilities: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/about.json")).expect("about.json is JSON");
        assert_eq!(capabilities["windows"], serde_json::json!([small_window::ABOUT.label]));
        assert_eq!(
            capabilities["permissions"],
            serde_json::json!([
                "allow-app-info",
                "allow-open-repository",
                "allow-open-credits",
                "allow-close-window"
            ]),
            "About reads the version and opens the project's two pages, never an address it names"
        );
        let diagrams = include_str!("../../diagram.html");
        let policy = diagrams
            .split("content=\"")
            .nth(1)
            .and_then(|rest| rest.split('"').next())
            .expect("diagram.html has a policy");
        assert_eq!(
            directive(policy, "img-src"),
            ["data:"],
            "diagrams load no images from outside"
        );
        assert_eq!(directive(policy, "frame-src"), ["'none'"]);
        assert_eq!(directive(policy, "object-src"), ["'none'"]);
    }

    /// The main window opens from its configuration, guarded. Tauri's mock runtime never navigates, so the guards'
    /// rule is tested in `links::is_app_page`, and this checks the window they're put on opens.
    #[test]
    fn app_5_5_the_main_window_opens_from_its_configuration() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("tauri.conf.json is JSON");
        let windows: Vec<tauri::utils::config::WindowConfig> =
            serde_json::from_value(config["app"]["windows"].clone()).expect("window configuration");
        assert!(
            windows.iter().any(|window| window.label == "main" && !window.create),
            "the main window isn't made by Tauri, so it can be guarded"
        );
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.windows = windows;
        let app = tauri::test::mock_builder().build(context).expect("the app builds");
        open_main_window(&app, &settings::Settings::default()).expect("the window opens");
        assert!(app.get_webview_window("main").is_some());
    }
}
