//! The core's commands, called as the window calls them, through Tauri's mock runtime: each call goes through the
//! same command layer, state and locks as in the app. Every call has a time limit, so a command that never answers
//! (a lock taken twice, say) fails its test rather than hanging it.

use crate::{manage_stores, with_commands};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;
use tauri::test::{INVOKE_KEY, MockRuntime, mock_builder, mock_context, noop_assets};
use tauri::{Listener, WebviewWindow, WebviewWindowBuilder};

/// Long enough for any command on a slow CI machine, short enough to fail a test that would hang.
const LIMIT: Duration = Duration::from_secs(20);

/// A core with its window, its config folder, and a folder of files to open.
struct Core {
    _app: tauri::App<MockRuntime>,
    window: WebviewWindow<MockRuntime>,
    scans: mpsc::Receiver<Value>,
    changes: mpsc::Receiver<Value>,
    documents: mpsc::Receiver<Value>,
    dir: tempfile::TempDir,
}

impl Core {
    fn new(startup: Vec<PathBuf>) -> Core {
        let dir = tempfile::tempdir().expect("dir");
        let app = with_commands(mock_builder(), startup)
            .build(mock_context(noop_assets()))
            .expect("the app builds");
        manage_stores(app.handle(), &dir.path().join("config"));
        let (sender, scans) = mpsc::channel();
        app.listen_any(crate::events::FOLDER_SCAN, move |event| {
            let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
        });
        let (sender, changes) = mpsc::channel();
        app.listen_any(crate::events::FOLDER_CHANGED, move |event| {
            let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
        });
        let (sender, documents) = mpsc::channel();
        app.listen_any(crate::events::DOCUMENT_CHANGED, move |event| {
            let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
        });
        let window = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .expect("the window opens");
        Core {
            _app: app,
            window,
            scans,
            changes,
            documents,
            dir,
        }
    }

    /// Whether the core reports a change to `document` within `wait`, once it's written.
    fn told_of_a_save(&self, document: &Path, wait: Duration) -> bool {
        while self.documents.try_recv().is_ok() {}
        fs::write(document, "# Saved").expect("write");
        self.documents.recv_timeout(wait).is_ok()
    }

    /// Whether the open folder's walk has been told to stop, if a folder is open.
    fn stopping(&self) -> Option<bool> {
        use tauri::Manager;
        self._app.state::<crate::commands::OpenFolder>().stopping()
    }

    /// The numbers of the openings that reported a change in their folder within `wait`, once a document is
    /// written into `folder`.
    fn openings_told_of_a_change(&self, folder: &Path, wait: Duration) -> Vec<u64> {
        while self.changes.try_recv().is_ok() {}
        fs::write(folder.join("new.md"), "# New").expect("write");
        let mut told = Vec::new();
        while let Ok(change) = self.changes.recv_timeout(wait) {
            told.push(change["id"].as_u64().expect("a number"));
        }
        told.sort_unstable();
        told.dedup();
        told
    }

    /// A folder in the test's own folder, with these files in it, by their paths inside it.
    fn folder(&self, name: &str, files: &[&str]) -> PathBuf {
        let folder = self.dir.path().join(name);
        fs::create_dir_all(&folder).expect("folder");
        for file in files {
            let path = folder.join(file);
            fs::create_dir_all(path.parent().expect("a parent")).expect("folder");
            fs::write(path, "# Text").expect("write");
        }
        folder
    }

    fn call<T: DeserializeOwned>(&self, command: &str, args: Value) -> Result<T, Value> {
        call(&self.window, command, args)
    }

    fn ok<T: DeserializeOwned>(&self, command: &str, args: Value) -> T {
        ok(&self.window, command, args)
    }

    /// Opens a folder as the window does, numbered `id`, and waits for its walk to end. Gives how many documents it
    /// found.
    fn open_folder(&self, path: &Path, id: u64) -> u64 {
        let polling: bool = self.ok("open_folder", json!({ "path": path, "id": id }));
        assert!(
            !polling,
            "a folder on a local disk is watched, not checked every 2 seconds"
        );
        loop {
            let scan = self
                .scans
                .recv_timeout(LIMIT)
                .unwrap_or_else(|_| panic!("the walk of {} didn't end within {LIMIT:?}", path.display()));
            if scan["id"] == id && !scan["end"].is_null() {
                assert_eq!(scan["end"], "complete");
                return scan["documents"].as_u64().expect("a count");
            }
        }
    }

    fn recent_folders(&self) -> Vec<PathBuf> {
        let recents: Value = self.ok("get_recents", json!({}));
        recents["folders"]
            .as_array()
            .expect("a list")
            .iter()
            .map(|recent| PathBuf::from(recent["path"].as_str().expect("a path")))
            .collect()
    }
}

/// Calls a command in `window`, as the window would, and gives its answer or its error. Fails if it doesn't answer in
/// time.
fn call<T: DeserializeOwned>(window: &WebviewWindow<MockRuntime>, command: &str, args: Value) -> Result<T, Value> {
    let window = window.clone();
    let request = tauri::webview::InvokeRequest {
        cmd: command.into(),
        callback: tauri::ipc::CallbackFn(0),
        error: tauri::ipc::CallbackFn(1),
        url: if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        }
        .parse()
        .expect("a URL"),
        body: tauri::ipc::InvokeBody::Json(args),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    };
    let (sender, answer) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(tauri::test::get_ipc_response(&window, request).map(|body| body.deserialize::<Value>()));
    });
    match answer.recv_timeout(LIMIT) {
        Ok(Ok(Ok(value))) => Ok(serde_json::from_value(value).expect("the answer has the type asked for")),
        Ok(Ok(Err(error))) => panic!("{command}'s answer isn't JSON: {error}"),
        Ok(Err(error)) => Err(error),
        Err(_) => panic!("{command} didn't answer within {LIMIT:?}: it's stuck"),
    }
}

fn ok<T: DeserializeOwned>(window: &WebviewWindow<MockRuntime>, command: &str, args: Value) -> T {
    call(window, command, args).unwrap_or_else(|error| panic!("{command} failed: {error}"))
}

fn session(folder: &Path, tabs: &[PathBuf]) -> Value {
    json!({
        "folder": folder,
        "tabs": tabs.iter().map(|path| json!({ "path": path, "pinned": false })).collect::<Vec<_>>(),
        "active": 0,
        "expanded": [],
    })
}

#[test]
fn file_4_2_opening_one_folder_after_another_opens_each_and_the_core_keeps_answering() {
    let core = Core::new(Vec::new());
    let first = core.folder("first", &["README.md", "docs/guide.md"]);
    let second = core.folder("second", &["index.md"]);
    let third = core.folder("third", &["a.md", "b.md", "c/d.md"]);
    assert_eq!(core.open_folder(&first, 1), 2);
    assert_eq!(core.open_folder(&second, 2), 1);
    assert_eq!(core.open_folder(&third, 3), 3);
    // Back to the first, which is already among the recent folders, and then the second again.
    assert_eq!(core.open_folder(&first, 4), 2);
    assert_eq!(core.open_folder(&second, 5), 1);
    assert_eq!(core.recent_folders(), [second.clone(), first.clone(), third.clone()]);
    // Everything that takes the session's lock still answers.
    let _: Value = core.ok("get_session", json!({}));
    let _: Option<Value> = core.ok("folder_session", json!({ "path": first }));
    core.ok::<()>(
        "save_session",
        json!({ "window": session(&second, &[]), "folder": session(&second, &[]) }),
    );
    core.ok::<()>("close_folder", json!({ "id": 6 }));
}

#[test]
fn file_4_1_an_opening_older_than_the_newest_does_nothing_when_it_arrives() {
    let core = Core::new(Vec::new());
    let newer = core.folder("newer", &["a.md"]);
    let older = core.folder("older", &["b.md"]);
    core.open_folder(&newer, 2);
    // The opening numbered 1 arrives last, as when two Rescans run at once.
    assert!(!core.ok::<bool>("open_folder", json!({ "path": older, "id": 1 })));
    assert_eq!(core.recent_folders(), std::slice::from_ref(&newer));
    assert_eq!(core.openings_told_of_a_change(&newer, Duration::from_secs(2)), [2]);
    assert!(
        core.openings_told_of_a_change(&older, Duration::from_secs(1))
            .is_empty()
    );
    // Stop for an older opening leaves the newer one's walk alone; its own stops it.
    core.ok::<()>("stop_folder_scan", json!({ "id": 1 }));
    assert_eq!(core.stopping(), Some(false));
    core.ok::<()>("stop_folder_scan", json!({ "id": 2 }));
    assert_eq!(core.stopping(), Some(true));
}

#[test]
fn file_2_3_closing_a_folder_stops_its_events_and_an_older_opening_doesnt_open_after_it() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    core.open_folder(&folder, 1);
    core.ok::<()>("close_folder", json!({ "id": 2 }));
    assert!(
        core.openings_told_of_a_change(&folder, Duration::from_secs(1))
            .is_empty()
    );
    // An opening numbered before the closing, still on its way, opens nothing.
    assert!(!core.ok::<bool>("open_folder", json!({ "path": folder, "id": 1 })));
    assert!(
        core.openings_told_of_a_change(&folder, Duration::from_secs(1))
            .is_empty()
    );
}

#[test]
fn app_4_4_a_reloaded_window_starts_its_folder_openings_again() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    let _: Value = core.ok("startup", json!({}));
    core.open_folder(&folder, 5);
    let document = folder.join("a.md");
    core.ok::<()>("watch_document", json!({ "path": document }));
    assert!(core.told_of_a_save(&document, Duration::from_secs(5)));
    let reload: Value = core.ok("startup", json!({}));
    assert_eq!(reload["reload"], true);
    // The window's watchers are gone with it.
    assert!(!core.told_of_a_save(&document, Duration::from_secs(1)));
    // The folder the window had is closed, and its numbering starts again.
    assert!(
        core.openings_told_of_a_change(&folder, Duration::from_secs(1))
            .is_empty()
    );
    assert_eq!(core.open_folder(&folder, 1), 2);
}

#[test]
fn home_3_4_a_folders_own_session_is_kept_and_given_back_when_it_opens_again() {
    let core = Core::new(Vec::new());
    let first = core.folder("first", &["README.md"]);
    let second = core.folder("second", &["index.md"]);
    core.open_folder(&first, 1);
    let own = session(&first, &[first.join("README.md")]);
    core.ok::<()>("save_session", json!({ "window": own, "folder": own }));
    core.open_folder(&second, 2);
    let given: Value = core.ok("folder_session", json!({ "path": first }));
    assert_eq!(given["tabs"][0]["path"], json!(first.join("README.md")));
    let last: Value = core.ok("get_session", json!({}));
    assert_eq!(last["session"]["folder"], json!(first));
}

#[test]
fn home_2_1_home_1_3_recent_files_are_noted_looked_at_and_removed() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md", "b.md"]);
    let (a, b, gone) = (folder.join("a.md"), folder.join("b.md"), folder.join("gone.md"));
    core.ok::<()>("note_recent_files", json!({ "paths": [a, gone, b] }));
    let recents: Value = core.ok("get_recents", json!({}));
    assert_eq!(
        recents["files"],
        json!([
            { "path": b, "exists": true, "unavailable": false },
            { "path": gone, "exists": false, "unavailable": false },
            { "path": a, "exists": true, "unavailable": false },
        ])
    );
    core.ok::<()>("remove_recent", json!({ "list": "files", "path": gone }));
    let recents: Value = core.ok("get_recents", json!({}));
    assert_eq!(recents["files"].as_array().map(Vec::len), Some(2));
}

#[test]
fn app_4_1_saving_while_folders_open_never_holds_the_core_up() {
    let core = Core::new(Vec::new());
    let folders: Vec<PathBuf> = (0..4)
        .map(|index| core.folder(&format!("f{index}"), &["a.md", "deep/b.md"]))
        .collect();
    // The window saves every second while folders open, so the two go on at once here.
    let window = core.window.clone();
    let others = folders.clone();
    let saving = std::thread::spawn(move || {
        for folder in others.iter().cycle().take(40) {
            let saved = json!({ "window": session(folder, &[]), "folder": session(folder, &[]) });
            ok::<()>(&window, "save_session", saved);
            let _: Option<Value> = ok(&window, "folder_session", json!({ "path": folder }));
            let _: Value = ok(&window, "get_recents", json!({}));
        }
    });
    for (index, folder) in folders.iter().enumerate() {
        core.open_folder(folder, index as u64 + 1);
    }
    saving.join().expect("saving never got stuck");
}

#[test]
fn file_1_3_app_4_4_the_startup_paths_are_given_once_and_a_reload_gets_none() {
    let path = PathBuf::from("notes.md");
    let core = Core::new(vec![path.clone()]);
    let first: Value = core.ok("startup", json!({}));
    assert_eq!(first, json!({ "paths": [path], "reload": false }));
    let again: Value = core.ok("startup", json!({}));
    assert_eq!(again, json!({ "paths": [], "reload": true }));
}

#[test]
fn file_1_1_files_opened_before_the_window_asks_join_the_startup_paths_and_later_ones_are_sent() {
    let [first, early, late] = ["first.md", "early.md", "late.md"].map(PathBuf::from);
    let core = Core::new(vec![first.clone()]);
    let (sender, sent) = mpsc::channel();
    core._app.listen_any(crate::events::OPEN_PATHS, move |event| {
        let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
    });
    crate::open_paths(core._app.handle(), vec![early.clone()]);
    let startup: Value = core.ok("startup", json!({}));
    assert_eq!(startup, json!({ "paths": [first, early], "reload": false }));
    crate::open_paths(core._app.handle(), vec![late.clone()]);
    assert_eq!(
        sent.recv_timeout(LIMIT).expect("sent"),
        json!({ "paths": [late], "closed": false })
    );
    assert!(sent.try_recv().is_err(), "the early ones are given once");
}

#[test]
fn file_2_2_a_folder_that_isnt_there_says_so() {
    let core = Core::new(Vec::new());
    let missing = core.dir.path().join("missing");
    assert!(
        core.call::<bool>("open_folder", json!({ "path": missing, "id": 1 }))
            .is_err()
    );
    assert!(core.recent_folders().is_empty());
}

#[test]
fn file_5_2_stop_holds_for_an_opening_still_waiting_for_its_folder() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    let end = |id: u64| loop {
        let scan = core.scans.recv_timeout(LIMIT).expect("the walk ends");
        if scan["id"] == id && !scan["end"].is_null() {
            return scan["end"].clone();
        }
    };
    // The core hasn't noted the opening yet, as while a slow share answers.
    core.ok::<()>("stop_folder_scan", json!({ "id": 1 }));
    core.ok::<bool>("open_folder", json!({ "path": folder, "id": 1 }));
    assert_eq!(end(1), "stopped");
    // It's still watched, and Rescan walks it.
    assert_eq!(core.openings_told_of_a_change(&folder, Duration::from_secs(2)), [1]);
    core.ok::<bool>("open_folder", json!({ "path": folder, "id": 2 }));
    assert_eq!(end(2), "complete");
}

#[test]
fn app_4_4_an_opening_from_before_a_reload_doesnt_open_after_it() {
    use tauri::Manager;
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    let _: Value = core.ok("startup", json!({}));
    // The opening notes the folder among the recents once it's the newest, so holding those holds it there.
    let sessions = core._app.state::<crate::commands::SessionStore>();
    let held = sessions.0.lock().expect("the session's lock");
    let (window, path) = (core.window.clone(), folder.clone());
    let opening = std::thread::spawn(move || ok::<bool>(&window, "open_folder", json!({ "path": path, "id": 1 })));
    let started = std::time::Instant::now();
    while core.stopping().is_none() {
        assert!(started.elapsed() < LIMIT, "the opening is noted");
        std::thread::sleep(Duration::from_millis(10));
    }
    let _: Value = core.ok("startup", json!({}));
    drop(held);
    opening.join().expect("the opening answers");
    assert_eq!(core.stopping(), None, "no folder is open");
    assert!(core.scans.try_recv().is_err(), "nothing is walked");
    assert!(
        core.openings_told_of_a_change(&folder, Duration::from_secs(1))
            .is_empty()
    );
    // The window's own first opening, numbered the same, opens.
    assert_eq!(core.open_folder(&folder, 1), 2);
}

#[test]
fn file_6_5_file_6_2_the_open_folder_deleted_and_made_again_is_watched_again() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    core.open_folder(&folder, 1);
    std::thread::sleep(Duration::from_secs(1));
    let told = |what: &str, is: &dyn Fn(&Value) -> bool| {
        let started = std::time::Instant::now();
        while started.elapsed() < LIMIT {
            if core.changes.recv_timeout(LIMIT).is_ok_and(|report| is(&report)) {
                return;
            }
        }
        panic!("not told that {what}");
    };
    fs::remove_dir_all(&folder).expect("delete");
    told("it went", &|report| report["exists"] == false);
    fs::create_dir(&folder).expect("create");
    told("it came back", &|report| report["exists"] == true);
    // The window walks it again then, but the core's own watching comes back without that too.
    std::thread::sleep(crate::folder::POLL_EVERY + Duration::from_secs(1));
    assert_eq!(core.openings_told_of_a_change(&folder, Duration::from_secs(2)), [1]);
}

#[test]
fn file_6_1_a_document_opened_through_a_link_reports_its_saves_until_it_leads_to_another_computer() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["CLAUDE.md"]);
    let (document, link) = (folder.join("CLAUDE.md"), folder.join("AGENTS.md"));
    let lead = |to: &Path| {
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(to, &link).expect("link");
        #[cfg(unix)]
        std::os::unix::fs::symlink(to, &link).expect("link");
    };
    lead(Path::new("CLAUDE.md"));
    core.ok::<()>("watch_document", json!({ "path": link }));
    assert!(core.told_of_a_save(&document, LIMIT));
    while core.documents.recv_timeout(Duration::from_millis(500)).is_ok() {}
    fs::remove_file(&link).expect("delete");
    lead(&on_another_computer("a.md"));
    let mut last = core.documents.recv_timeout(LIMIT).expect("the new link reported");
    while let Ok(next) = core.documents.recv_timeout(Duration::from_millis(500)) {
        last = next;
    }
    // It isn't looked at, so it counts as there, and reading it says why it isn't shown (APP-5.2).
    assert_eq!(last, json!({ "path": link, "exists": true }));
    let read = core.call::<Value>("read_document", json!({ "path": link, "reload": true }));
    assert!(read.expect_err("refused").to_string().contains(crate::shares::REFUSED));
}

#[test]
fn file_6_1_file_6_3_a_watched_document_reports_its_saves_and_its_deletion_until_unwatched() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    let document = folder.join("a.md");
    core.ok::<()>("watch_document", json!({ "path": document }));
    // Watching it twice keeps one watcher, whose reports carry the path the window gave.
    core.ok::<()>("watch_document", json!({ "path": document }));
    assert!(core.told_of_a_save(&document, LIMIT));
    while core.documents.recv_timeout(Duration::from_millis(500)).is_ok() {}
    fs::remove_file(&document).expect("delete");
    let mut last = core.documents.recv_timeout(LIMIT).expect("the deletion reported");
    while let Ok(next) = core.documents.recv_timeout(Duration::from_millis(500)) {
        last = next;
    }
    assert_eq!(last, json!({ "path": document, "exists": false }));
    core.ok::<()>("unwatch_document", json!({ "path": document }));
    assert!(!core.told_of_a_save(&document, Duration::from_secs(1)));
}

/// Renames a folder as a program does. Says why it couldn't.
fn rename(from: &Path, to: &Path) -> Result<(), String> {
    fs::rename(from, to).map_err(|error| error.to_string())
}

/// Renames a folder as File Explorer does, through the shell. Says why it couldn't.
#[cfg(windows)]
fn rename_in_the_shell(from: &Path, to: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        FO_RENAME, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW, SHFileOperationW,
    };
    // Each is a list of paths, ended by an empty one.
    let list = |path: &Path| -> Vec<u16> { path.as_os_str().encode_wide().chain([0, 0]).collect() };
    let (old, new) = (list(from), list(to));
    let mut operation = SHFILEOPSTRUCTW {
        wFunc: FO_RENAME,
        pFrom: old.as_ptr(),
        pTo: new.as_ptr(),
        fFlags: (FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16,
        ..Default::default()
    };
    // SAFETY: the operation and the lists it points at live until the call returns.
    let result = unsafe { SHFileOperationW(&mut operation) };
    if result != 0 || operation.fAnyOperationsAborted != 0 {
        return Err(format!("the shell's error {result}"));
    }
    Ok(())
}

/// With `docs` open as a folder, its document open, or both, renames the folder two levels above `docs` and puts it
/// back, twice, since the first changes end what let the rename through. Each time, what's open is reported gone and
/// then back, and a save after it shows.
fn a_folder_above_can_be_renamed(
    document_open: bool,
    folder_open: bool,
    rename: fn(&Path, &Path) -> Result<(), String>,
) {
    /// Waits for a report that what's open is there, or isn't.
    fn told(reports: &mpsc::Receiver<Value>, exists: bool) {
        while let Ok(report) = reports.recv_timeout(LIMIT) {
            if report["exists"] == exists {
                return;
            }
        }
        panic!("not told that it {}", if exists { "came back" } else { "went" });
    }
    // With a limit, since a rename whose folders are never let go waits for ever.
    let rename = |from: &Path, to: &Path| {
        let (old, new) = (from.to_path_buf(), to.to_path_buf());
        let (sender, renamed) = mpsc::channel();
        std::thread::spawn(move || sender.send(rename(&old, &new)));
        match renamed.recv_timeout(LIMIT) {
            Ok(Ok(())) => {}
            Ok(Err(error)) => panic!("{} can't be renamed: {error}", from.display()),
            Err(_) => panic!("{} is still waiting to be renamed after {LIMIT:?}", from.display()),
        }
    };
    let core = Core::new(Vec::new());
    let docs = core.folder("above/middle/docs", &["a.md"]);
    let document = docs.join("a.md");
    let (above, moved) = (core.dir.path().join("above"), core.dir.path().join("moved"));
    if document_open {
        core.ok::<()>("watch_document", json!({ "path": document }));
    }
    if folder_open {
        core.open_folder(&docs, 1);
    }
    for _ in 0..2 {
        rename(&above, &moved);
        if document_open {
            told(&core.documents, false);
        }
        if folder_open {
            told(&core.changes, false);
        }
        rename(&moved, &above);
        if document_open {
            told(&core.documents, true);
            while core.documents.recv_timeout(Duration::from_millis(500)).is_ok() {}
            assert!(core.told_of_a_save(&document, LIMIT), "the document's save shows");
        }
        if folder_open {
            // Windows' watcher stopped for the rename, and asks for a new walk once it's watching again. The Mac's never
            // stops.
            let (mut back, mut watching) = (false, !cfg!(windows));
            while !back || !watching {
                let report = core.changes.recv_timeout(LIMIT).expect("told that it came back");
                back |= report["exists"] == true;
                watching |= report["rescan"] == true;
            }
            while core.changes.recv_timeout(Duration::from_millis(500)).is_ok() {}
            let new = docs.join("new.md");
            fs::write(&new, "# New").expect("write");
            loop {
                let report = core.changes.recv_timeout(LIMIT).expect("the new document shows");
                let added = report["added"].as_array().expect("a list");
                if added.iter().any(|found| found["path"] == json!(new)) {
                    break;
                }
            }
            fs::remove_file(docs.join("new.md")).expect("delete");
        }
    }
}

#[test]
fn file_6_7_a_folder_above_an_open_document_can_be_renamed() {
    a_folder_above_can_be_renamed(true, false, rename);
}

#[test]
fn file_6_7_a_folder_above_the_open_folder_can_be_renamed() {
    a_folder_above_can_be_renamed(false, true, rename);
}

#[test]
fn file_6_7_a_folder_above_an_open_document_in_the_open_folder_can_be_renamed() {
    a_folder_above_can_be_renamed(true, true, rename);
}

#[cfg(windows)]
#[test]
fn file_6_7_a_folder_above_an_open_document_can_be_renamed_in_the_shell() {
    a_folder_above_can_be_renamed(true, false, rename_in_the_shell);
}

#[cfg(windows)]
#[test]
fn file_6_7_a_folder_above_the_open_folder_can_be_renamed_in_the_shell() {
    a_folder_above_can_be_renamed(false, true, rename_in_the_shell);
}

#[cfg(windows)]
#[test]
fn file_6_7_a_folder_above_an_open_document_in_the_open_folder_can_be_renamed_in_the_shell() {
    a_folder_above_can_be_renamed(true, true, rename_in_the_shell);
}

/// The folder a program was started in is the whole program's, and so is that of the programs it starts, as other
/// tests do. So this test runs itself again, alone, in a program started in the folder to be renamed.
#[cfg(windows)]
#[test]
fn file_6_7_the_folder_arkdo_was_started_in_can_be_renamed() {
    const STARTED_IN: &str = "ARKDO_TEST_STARTED_IN";
    if let Some(dir) = std::env::var_os(STARTED_IN).map(PathBuf::from) {
        let (above, moved) = (dir.join("above"), dir.join("moved"));
        assert!(rename(&above, &moved).is_err(), "Windows holds the working folder");
        crate::leave_working_folder();
        rename(&above, &moved).expect("renamed");
        return;
    }
    let dir = tempfile::tempdir().expect("dir");
    let docs = dir.path().join("above").join("docs");
    fs::create_dir_all(&docs).expect("folder");
    let run = std::process::Command::new(std::env::current_exe().expect("the tests' program"))
        .args([
            "--exact",
            "command_tests::file_6_7_the_folder_arkdo_was_started_in_can_be_renamed",
        ])
        .env(STARTED_IN, dir.path())
        .current_dir(&docs)
        .output()
        .expect("the test runs again");
    assert!(run.status.success(), "{}", String::from_utf8_lossy(&run.stdout));
    assert!(dir.path().join("moved").exists(), "it was renamed");
}

#[test]
fn view_3_6_images_are_let_through_the_asset_protocol_one_image_file_at_a_time() {
    use tauri::Manager;
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.png", "b.png", "secret.txt"]);
    let (image, other, missing) = (folder.join("a.png"), folder.join("secret.txt"), folder.join("gone.png"));
    let answers: Value = core.ok("allow_images", json!({ "paths": [image, other, missing, folder] }));
    assert_eq!(answers, json!(["allowed", "notImage", "missing", "notImage"]));
    let scope = core._app.asset_protocol_scope();
    assert!(scope.is_allowed(image.canonicalize().expect("real path")));
    assert!(!scope.is_allowed(other.canonicalize().expect("real path")));
    let sibling = folder.join("b.png").canonicalize().expect("real path");
    assert!(!scope.is_allowed(sibling), "only the files asked for");
}

/// The Mac makes menus only on the main thread, which a test doesn't run on, and has no access keys.
#[cfg(not(target_os = "macos"))]
#[test]
fn app_3_2_each_menus_access_keys_are_its_own() {
    use crate::menu::ContextMenu;
    let core = Core::new(Vec::new());
    let app = core._app.handle();
    crate::menu::install(app, &crate::settings::Settings::default()).expect("the menus");
    let tab = |pinned| ContextMenu::Tab {
        pinned,
        others: true,
        right: true,
        unpinned: true,
        move_left: true,
        move_right: true,
        relative: true,
    };
    let menus = [
        ContextMenu::Document {
            selection: true,
            link: true,
            diagram: true,
        },
        ContextMenu::Path { relative: true },
        tab(false),
        tab(true),
        ContextMenu::TreeRow { document: true },
        ContextMenu::FolderMenu { x: 0.0, y: 0.0 },
        ContextMenu::Recent { exists: true },
        ContextMenu::AppMenu { x: 0.0, y: 0.0 },
    ];
    // Short of letters, the ☰ button's menu has these without (APP-3.5).
    let without = ["Show Sidebar", "Collapse All", "Show Outline"];
    for menu in menus {
        for labels in crate::menu::context_menu_labels(app, menu.clone()) {
            let mut keys = std::collections::HashMap::new();
            for label in labels.iter().filter(|label| !without.contains(&label.as_str())) {
                let (_, after) = label
                    .split_once('&')
                    .unwrap_or_else(|| panic!("{label} has no access key"));
                let key = after.chars().next().map(|key| key.to_ascii_lowercase());
                if let Some(other) = keys.insert(key, label) {
                    panic!("{other} and {label} have the same access key in {menu:?}");
                }
            }
        }
    }
}

#[test]
fn home_2_3_open_recents_items_open_their_paths() {
    let core = Core::new(Vec::new());
    // The Mac makes menus only on the main thread, which a test doesn't run on, so there only the paths are checked.
    #[cfg(not(target_os = "macos"))]
    crate::menu::install(core._app.handle(), &crate::settings::Settings::default()).expect("the menus");
    let folder = core.folder("R&D", &["a.md", "b.md"]);
    core.open_folder(&folder, 1);
    let files = [folder.join("a.md"), folder.join("b.md")];
    core.ok::<()>("note_recent_files", json!({ "paths": files }));
    #[cfg(not(target_os = "macos"))]
    {
        let items = crate::menu::recent_items(core._app.handle());
        let label = |path: &Path| crate::menu::literal_label(&path.display().to_string());
        assert_eq!(
            items,
            [
                ("recent-folder-0".to_owned(), label(&folder)),
                ("recent-file-0".to_owned(), label(&files[1])),
                ("recent-file-1".to_owned(), label(&files[0])),
                ("clear-recent".to_owned(), "&Clear Recently Opened".to_owned()),
            ]
        );
    }
    use crate::session::RecentList;
    let handle = core._app.handle();
    assert_eq!(
        crate::commands::recent_path(handle, RecentList::Folders, 0),
        Some(folder)
    );
    assert_eq!(
        crate::commands::recent_path(handle, RecentList::Files, 0),
        Some(files[1].clone())
    );
    assert_eq!(
        crate::commands::recent_path(handle, RecentList::Files, 1),
        Some(files[0].clone())
    );
    assert_eq!(crate::commands::recent_path(handle, RecentList::Files, 2), None);
}

/// A path on another computer, which no test can reach: `.invalid` is never a real name.
fn on_another_computer(name: &str) -> PathBuf {
    if cfg!(windows) {
        PathBuf::from(format!(r"\\arkdo-test.invalid\share\{name}"))
    } else {
        PathBuf::from(format!("/net/arkdo-test.invalid/share/{name}"))
    }
}

#[test]
fn app_5_2_a_path_on_a_computer_nothing_was_opened_from_is_refused_unreached() {
    let core = Core::new(Vec::new());
    let (document, image, folder) = (
        on_another_computer("a.md"),
        on_another_computer("a.png"),
        on_another_computer("docs"),
    );
    let inspected: Value = core.ok("inspect_paths", json!({ "paths": [document] }));
    assert_eq!(inspected, json!([{ "path": document, "kind": "missing" }]));
    assert!(
        core.call::<Value>("read_document", json!({ "path": document, "reload": false }))
            .is_err()
    );
    assert!(core.call::<()>("watch_document", json!({ "path": document })).is_err());
    assert!(
        core.call::<bool>("open_folder", json!({ "path": folder, "id": 1 }))
            .is_err()
    );
    assert!(core.call::<()>("reveal_path", json!({ "path": document })).is_err());
    let images: Value = core.ok("allow_images", json!({ "paths": [image] }));
    assert_eq!(images, json!(["missing"]));
    // What's stored is trusted at the next start, so it can't be stored either.
    assert!(
        core.call::<()>("note_recent_files", json!({ "paths": [document] }))
            .is_err()
    );
    let local = core.folder("docs", &["a.md"]);
    let saved = json!({ "window": session(&local, &[local.join("a.md"), document.clone()]), "folder": null });
    assert!(core.call::<()>("save_session", saved).is_err());
    let saved = json!({ "window": session(&local, &[]), "folder": session(&folder, &[]) });
    assert!(core.call::<()>("save_session", saved).is_err());
    let recents: Value = core.ok("get_recents", json!({}));
    assert_eq!(recents["files"], json!([]));
    assert!(core.recent_folders().is_empty());
}

#[test]
fn app_5_2_a_link_to_a_computer_nothing_was_opened_from_is_refused_unreached() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["b.md"]);
    let (document, image, linked) = (folder.join("a.md"), folder.join("a.png"), folder.join("more"));
    #[cfg(windows)]
    {
        use std::os::windows::fs::{symlink_dir, symlink_file};
        symlink_file(on_another_computer("a.md"), &document).expect("link");
        symlink_file(on_another_computer("a.png"), &image).expect("link");
        symlink_dir(on_another_computer("docs"), &linked).expect("link");
    }
    #[cfg(unix)]
    for (name, link) in [("a.md", &document), ("a.png", &image), ("docs", &linked)] {
        std::os::unix::fs::symlink(on_another_computer(name), link).expect("link");
    }
    let inspected: Value = core.ok("inspect_paths", json!({ "paths": [document, folder.join("b.md")] }));
    assert_eq!(inspected[0]["kind"], "missing");
    assert_eq!(inspected[1]["kind"], "document");
    let refused = |answer: Value| answer.to_string().contains(crate::shares::REFUSED);
    let read = core.call::<Value>("read_document", json!({ "path": document, "reload": false }));
    assert!(refused(read.expect_err("refused")));
    let watched = core.call::<()>("watch_document", json!({ "path": document }));
    assert!(refused(watched.expect_err("refused")));
    let opened = core.call::<bool>("open_folder", json!({ "path": linked, "id": 1 }));
    assert!(refused(opened.expect_err("refused")));
    let revealed = core.call::<()>("reveal_path", json!({ "path": linked.join("a.txt") }));
    assert!(refused(revealed.expect_err("refused")));
    let images: Value = core.ok("allow_images", json!({ "paths": [image, linked.join("a.png")] }));
    assert_eq!(images, json!(["missing", "missing"]));
    // What's stored is trusted at the next start, so it can't be stored either.
    let noted = core.call::<()>("note_recent_files", json!({ "paths": [document] }));
    assert!(refused(noted.expect_err("refused")));
    let saved = json!({ "window": session(&folder, &[folder.join("b.md"), document.clone()]), "folder": null });
    assert!(refused(core.call::<()>("save_session", saved).expect_err("refused")));
    let saved = json!({ "window": session(&folder, &[]), "folder": session(&linked, &[]) });
    assert!(refused(core.call::<()>("save_session", saved).expect_err("refused")));
    let recents: Value = core.ok("get_recents", json!({}));
    assert_eq!(recents["files"], json!([]));
    assert!(core.recent_folders().is_empty());
}

#[test]
fn app_5_2_what_the_session_file_holds_is_stored_again_without_following_it() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md"]);
    let document = folder.join("a.md");
    let saved = json!({ "window": session(&folder, std::slice::from_ref(&document)), "folder": null });
    core.ok::<()>("save_session", saved.clone());
    fs::remove_file(&document).expect("remove");
    #[cfg(windows)]
    std::os::windows::fs::symlink_file(on_another_computer("a.md"), &document).expect("link");
    #[cfg(unix)]
    std::os::unix::fs::symlink(on_another_computer("a.md"), &document).expect("link");
    core.ok::<()>("save_session", saved);
}

#[test]
fn app_5_2_a_folder_that_links_to_another_computer_is_known_at_the_next_start_only_if_it_was_one_when_opened() {
    use tauri::Manager;
    let link = |path: &Path| {
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(on_another_computer("docs"), path).expect("link");
        #[cfg(unix)]
        std::os::unix::fs::symlink(on_another_computer("docs"), path).expect("link");
    };
    // What the session keeps of a folder opened as a link, and of one that became a link later.
    for linked_when_opened in [true, false] {
        let core = Core::new(Vec::new());
        let folder = core.dir.path().join("mine");
        if linked_when_opened {
            link(&folder);
        } else {
            core.folder("mine", &[]);
        }
        let shares = core._app.state::<crate::shares::Shares>();
        shares.note([folder.as_path()]);
        assert!(
            !shares.following().allows(&elsewhere(&core)),
            "waits for the links to be read"
        );
        let saved = json!({ "window": session(&folder, &[]), "folder": null });
        core.ok::<()>("save_session", saved);
        if !linked_when_opened {
            fs::remove_dir(&folder).expect("remove");
            link(&folder);
        }
        let app = with_commands(mock_builder(), Vec::new())
            .build(mock_context(noop_assets()))
            .expect("the app builds");
        manage_stores(app.handle(), &core.dir.path().join("config"));
        let next = app.state::<crate::shares::Shares>();
        assert_eq!(next.allows(&on_another_computer("a.png")), linked_when_opened);
    }
}

#[test]
fn app_5_2_where_an_opened_link_led_is_kept_though_its_computer_was_already_known() {
    use tauri::Manager;
    let core = Core::new(Vec::new());
    let document = core.folder("docs", &["a.md"]).join("a.md");
    // Held already, and on a computer already known, so nothing has to wait for its links to be read.
    core.ok::<()>("note_recent_files", json!({ "paths": [document] }));
    let shares = core._app.state::<crate::shares::Shares>();
    shares.note([on_another_computer("b.md").as_path()]);
    fs::remove_file(&document).expect("remove");
    #[cfg(windows)]
    std::os::windows::fs::symlink_file(on_another_computer("a.md"), &document).expect("link");
    #[cfg(unix)]
    std::os::unix::fs::symlink(on_another_computer("a.md"), &document).expect("link");
    shares.note([document.as_path()]);
    core.ok::<()>("note_recent_files", json!({ "paths": [document] }));
    let file = core.dir.path().join("config").join("session.json");
    let started = std::time::Instant::now();
    while !fs::read_to_string(&file).expect("read").contains("\"links\"") {
        assert!(started.elapsed() < LIMIT, "where the link led was never kept");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// A link in the core's folder to a computer that nothing opened leads to.
fn elsewhere(core: &Core) -> PathBuf {
    let path = core.dir.path().join("elsewhere.png");
    #[cfg(windows)]
    std::os::windows::fs::symlink_file(r"\\elsewhere.invalid\share\a.png", &path).expect("link");
    #[cfg(unix)]
    std::os::unix::fs::symlink("/net/elsewhere.invalid/share/a.png", &path).expect("link");
    path
}

#[test]
fn app_5_2_a_computer_the_app_was_started_with_or_the_session_holds_may_be_reached() {
    use tauri::Manager;
    let started = on_another_computer("a.md");
    let core = Core::new(vec![started.clone()]);
    let shares = core._app.state::<crate::shares::Shares>();
    assert!(shares.allows(&on_another_computer("b.png")));
    let held = if cfg!(windows) {
        r"\\held.invalid\share\a.md"
    } else {
        "/net/held.invalid/share/a.md"
    };
    assert!(!shares.allows(Path::new(held)));
    let config = core.dir.path().join("config2");
    fs::create_dir_all(&config).expect("folder");
    fs::write(
        config.join("session.json"),
        serde_json::to_string(&json!({ "version": 1, "recentFiles": [{ "path": held }] })).expect("JSON"),
    )
    .expect("write");
    let app = with_commands(mock_builder(), Vec::new())
        .build(mock_context(noop_assets()))
        .expect("the app builds");
    manage_stores(app.handle(), &config);
    assert!(app.state::<crate::shares::Shares>().allows(Path::new(held)));
}

/// What the core sends on `event`, as each arrives.
fn heard(app: &tauri::App<MockRuntime>, event: &str) -> mpsc::Receiver<Value> {
    let (sender, heard) = mpsc::channel();
    app.listen_any(event, move |event| {
        let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
    });
    heard
}

/// Opens the diagrams window as the main window does, and gives it.
fn open_diagrams(core: &Core) -> WebviewWindow<MockRuntime> {
    use tauri::Manager;
    let () = core.ok("open_diagrams", json!({}));
    let label = crate::diagrams::open_label(core._app.handle()).expect("a diagrams window is open");
    core._app.get_webview_window(&label).expect("the window opens")
}

#[test]
fn diag_1_8_the_core_passes_drawings_between_the_main_and_diagrams_windows() {
    let core = Core::new(Vec::new());
    let draws = heard(&core._app, crate::events::DRAW_DIAGRAM);
    let drawn = heard(&core._app, crate::events::DIAGRAM_DRAWN);
    let ready = heard(&core._app, crate::events::DIAGRAMS_READY);
    let diagrams = open_diagrams(&core);
    assert_eq!(diagrams.label(), "diagrams-1");
    let () = core.ok(
        "draw_diagram",
        json!({ "id": 7, "source": "flowchart LR
  A", "theme": "dark" }),
    );
    assert_eq!(
        draws.recv_timeout(LIMIT).expect("sent"),
        json!({ "id": 7, "source": "flowchart LR
  A", "theme": "dark" })
    );
    let () = ok(&diagrams, "diagrams_ready", json!({}));
    assert_eq!(ready.recv_timeout(LIMIT).expect("sent"), Value::Null);
    let () = ok(
        &diagrams,
        "diagram_drawn",
        json!({ "id": 7, "drawing": { "kind": "svg", "svg": "<svg/>" } }),
    );
    assert_eq!(
        drawn.recv_timeout(LIMIT).expect("sent"),
        json!({ "id": 7, "drawing": { "kind": "svg", "svg": "<svg/>" } })
    );
    let () = ok(
        &diagrams,
        "diagram_drawn",
        json!({ "id": 8, "drawing": { "kind": "error", "message": "Parse error" } }),
    );
    assert_eq!(
        drawn.recv_timeout(LIMIT).expect("sent")["drawing"]["message"],
        "Parse error"
    );
}

#[test]
fn diag_1_8_only_the_main_window_asks_for_drawings_and_only_the_open_diagrams_window_answers() {
    let core = Core::new(Vec::new());
    let draw = json!({ "id": 1, "source": "flowchart LR
  A", "theme": "light" });
    let answer = json!({ "id": 1, "drawing": { "kind": "svg", "svg": "<svg/>" } });
    assert!(
        core.call::<Value>("draw_diagram", draw.clone()).is_err(),
        "nothing to draw in until it's open"
    );
    let diagrams = open_diagrams(&core);
    for command in ["open_diagrams", "close_diagrams"] {
        assert!(call::<Value>(&diagrams, command, json!({})).is_err(), "{command}");
    }
    assert!(call::<Value>(&diagrams, "draw_diagram", draw).is_err());
    assert!(core.call::<Value>("diagrams_ready", json!({})).is_err());
    assert!(core.call::<Value>("diagram_drawn", answer.clone()).is_err());
    // A window closed for running out of time is refused, while the next one is heard.
    let () = core.ok("close_diagrams", json!({}));
    assert!(call::<Value>(&diagrams, "diagram_drawn", answer.clone()).is_err());
    let next = open_diagrams(&core);
    assert_eq!(
        next.label(),
        "diagrams-2",
        "a window still closing is never taken for the next"
    );
    let () = ok(&next, "diagram_drawn", answer);
}

#[test]
fn diag_1_8_the_main_window_opens_the_diagrams_window_and_closes_it() {
    let core = Core::new(Vec::new());
    let asked = heard(&core._app, crate::events::SAY_DIAGRAMS_READY);
    open_diagrams(&core);
    assert!(asked.try_recv().is_err(), "a new window says it's ready by itself");
    // Opening it again while it's open, as the main window's page does once the dev server reloads it, asks it to
    // say so again.
    let () = core.ok("open_diagrams", json!({}));
    assert_eq!(asked.recv_timeout(LIMIT).expect("asked"), Value::Null);
    let () = core.ok("close_diagrams", json!({}));
    assert_eq!(crate::diagrams::open_label(core._app.handle()), None);
    let () = core.ok("close_diagrams", json!({}));
}

#[test]
fn diag_1_8_a_reloaded_main_window_draws_in_a_new_diagrams_window() {
    let core = Core::new(Vec::new());
    let _: Value = core.ok("startup", json!({}));
    open_diagrams(&core);
    let reloaded: Value = core.ok("startup", json!({}));
    assert_eq!(reloaded["reload"], true);
    assert_eq!(crate::diagrams::open_label(core._app.handle()), None);
}

#[test]
fn diag_1_8_the_diagrams_window_hears_none_of_the_main_windows_events() {
    use tauri::Listener;
    let core = Core::new(Vec::new());
    let diagrams = open_diagrams(&core);
    let (sender, to_diagrams) = mpsc::channel();
    diagrams.listen(crate::events::RECENTS_CHANGED, move |_| {
        let _ = sender.send(());
    });
    let (sender, to_main) = mpsc::channel();
    core.window.listen(crate::events::RECENTS_CHANGED, move |_| {
        let _ = sender.send(());
    });
    let file = core.dir.path().join("a.md");
    fs::write(&file, "# A").expect("write");
    let () = core.ok("note_recent_files", json!({ "paths": [file] }));
    to_main.recv_timeout(LIMIT).expect("the main window hears it");
    assert!(to_diagrams.recv_timeout(Duration::from_millis(200)).is_err());
}

#[test]
fn app_8_4_a_closed_window_saves_its_session_and_comes_back_on_the_mac() {
    use tauri::Manager;
    let core = Core::new(Vec::new());
    let app = core._app.handle();
    let saves = heard(&core._app, crate::events::WINDOW_CLOSED);
    let quits = heard(&core._app, crate::events::CLOSING);
    let closed = || {
        app.state::<crate::commands::WindowClosed>()
            .0
            .lock()
            .expect("lock")
            .closed
    };
    // Each time it's closed, not only the first, and without starting to quit.
    for _ in 0..2 {
        crate::hide_main_window(app);
        assert!(closed());
        saves.recv_timeout(LIMIT).expect("the window is asked to save");
        crate::show_main_window(app);
        assert!(!closed());
    }
    assert!(quits.try_recv().is_err(), "closing the window never quits");
    assert!(
        app.get_webview_window("main").is_some(),
        "the window is hidden, not destroyed"
    );
}

#[test]
fn home_3_3_app_8_4_the_window_hears_it_was_closed_as_it_comes_back() {
    let core = Core::new(Vec::new());
    let app = core._app.handle();
    let _: Value = core.ok("startup", json!({}));
    let (sender, sent) = mpsc::channel();
    core._app.listen_any(crate::events::OPEN_PATHS, move |event| {
        let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
    });
    let path = PathBuf::from("notes.md");
    crate::hide_main_window(app);
    crate::open_paths(app, vec![path.clone()]);
    assert_eq!(
        sent.recv_timeout(LIMIT).expect("sent"),
        json!({ "paths": [path], "closed": true })
    );
    crate::hide_main_window(app);
    crate::show_main_window(app);
    assert_eq!(
        sent.recv_timeout(LIMIT).expect("sent"),
        json!({ "paths": [], "closed": true })
    );
    // Already there, it only comes to the front.
    crate::show_main_window(app);
    assert!(sent.try_recv().is_err());
    // What a menu item sends comes after the window says it was closed.
    crate::hide_main_window(app);
    crate::show_main_window_with(app, Vec::new(), |app| {
        use tauri::Emitter;
        let _ = app.emit_to("main", crate::events::OPEN_PATHS, "then");
    });
    let order: Vec<Value> = (0..2).map(|_| sent.recv_timeout(LIMIT).expect("sent")).collect();
    assert_eq!(order, [json!({ "paths": [], "closed": true }), json!("then")]);
}

/// How far closing the window has come.
fn closing(core: &Core) -> crate::commands::ClosingState {
    use tauri::Manager;
    *core._app.state::<crate::commands::Closing>().0.lock().expect("lock")
}

// Tauri's mock runtime destroys no window, so what's checked is that the core went on to. **Exit** goes the same way,
// but quits, which the mock runtime can't.
#[test]
fn app_4_5_the_window_closes_once_the_session_is_saved() {
    use crate::commands::ClosingState;
    let core = Core::new(Vec::new());
    let app = core._app.handle();
    let asked = heard(&core._app, crate::events::CLOSING);
    // The front end saying it's done without being asked closes nothing.
    core.ok::<()>("finish_closing", json!({}));
    assert_eq!(closing(&core), ClosingState::Open);
    assert!(crate::ask_to_close(app, false), "it's kept open while it saves");
    asked.recv_timeout(LIMIT).expect("the front end is asked to save");
    assert_eq!(closing(&core), ClosingState::Asked { quit: false });
    assert!(!crate::ask_to_close(app, false), "asked again, it isn't kept");
    assert!(asked.try_recv().is_err(), "nor is the front end asked again");
    core.ok::<()>("finish_closing", json!({}));
    assert_eq!(closing(&core), ClosingState::Finished);
    // Its time running out, or the front end saying so again, does nothing more.
    crate::finish_closing(app);
    assert_eq!(closing(&core), ClosingState::Finished);
}

#[test]
fn app_4_5_a_window_that_never_says_it_saved_closes_anyway() {
    let core = Core::new(Vec::new());
    let app = core._app.handle();
    let started = std::time::Instant::now();
    assert!(crate::ask_to_close(app, false));
    while closing(&core) != crate::commands::ClosingState::Finished {
        assert!(started.elapsed() < LIMIT, "the window never closed");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(started.elapsed() >= crate::CLOSING_WAIT);
}

#[test]
fn home_2_3_clearing_the_recents_empties_both_lists_and_keeps_the_last_session() {
    let core = Core::new(Vec::new());
    let folder = core.folder("notes", &["a.md"]);
    let file = folder.join("a.md");
    core.open_folder(&folder, 1);
    core.ok::<()>("note_recent_files", json!({ "paths": [file] }));
    let saved = session(&folder, std::slice::from_ref(&file));
    core.ok::<()>("save_session", json!({ "window": saved, "folder": saved }));
    let told = heard(&core._app, crate::events::RECENTS_CHANGED);
    crate::commands::clear_recents(core._app.handle());
    told.recv_timeout(LIMIT).expect("the window hears of it");
    let recents: Value = core.ok("get_recents", json!({}));
    assert_eq!(recents, json!({ "folders": [], "files": [] }));
    let own: Value = core.ok("folder_session", json!({ "path": folder }));
    assert!(own.is_null(), "the folder's own session goes with it");
    let last: Value = core.ok("get_session", json!({}));
    assert_eq!(last["session"]["folder"], json!(folder));
}

#[test]
fn app_8_4_only_the_mac_stays_running_without_a_window() {
    assert_eq!(crate::STAYS_RUNNING, cfg!(target_os = "macos"));
}

#[test]
fn srch_2_6_searches_run_beside_each_other_and_say_how_they_ended() {
    let core = Core::new(Vec::new());
    let folder = core.folder("docs", &["a.md", "b.md"]);
    fs::write(folder.join("secrets.txt"), "# Text").expect("write");
    let (sender, searches) = mpsc::channel();
    core._app.listen_any(crate::events::SEARCH, move |event| {
        let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
    });
    let query = json!({ "text": "text", "matchCase": false, "wholeWord": false });
    let paths = json!([
        folder.join("a.md"),
        folder.join("secrets.txt"),
        // Another computer's isn't reached, since the user opened nothing from it (APP-5.2).
        if cfg!(windows) {
            r"\\server\share\a.md"
        } else {
            "/net/server/a.md"
        },
    ]);
    for id in [1, 2] {
        core.ok::<()>(
            "search_documents",
            json!({ "id": id, "paths": paths, "query": query, "changed": id == 2 }),
        );
        let found = searches.recv_timeout(LIMIT).expect("what it found");
        assert_eq!(found["id"], id);
        assert_eq!(
            found["found"].as_array().map(Vec::len),
            Some(1),
            "only documents are read"
        );
        assert_eq!(
            found["found"][0]["matches"],
            json!([{ "line": 1, "before": "", "text": "Text", "after": "", "shown": true }])
        );
        let end = searches.recv_timeout(LIMIT).expect("its end");
        assert_eq!((&end["end"], &end["searched"]), (&json!("complete"), &json!(2)));
    }
    let empty = json!({ "text": "", "matchCase": false, "wholeWord": false });
    let refused = core.call::<()>(
        "search_documents",
        json!({ "id": 3, "paths": [], "query": empty, "changed": false }),
    );
    assert!(refused.is_err());
    // Stopping one that has ended does nothing, and one can be stopped before it starts.
    core.ok::<()>("stop_search", json!({ "id": 1 }));
    core.ok::<()>("stop_search", json!({ "id": 4 }));
    core.ok::<()>(
        "search_documents",
        json!({ "id": 4, "paths": paths, "query": query, "changed": false }),
    );
    let end = searches.recv_timeout(LIMIT).expect("its end");
    assert_eq!((&end["id"], &end["end"]), (&json!(4), &json!("stopped")));
    // And none leaves anything behind.
    core.ok::<()>("stop_search", json!({ "id": 4 }));
    let searches = tauri::Manager::state::<crate::commands::Searches>(&core._app);
    assert!(searches.0.lock().expect("the lock").stops.is_empty());
}

/// What a window is sent on `event`, as each arrives.
fn heard_by(window: &WebviewWindow<MockRuntime>, event: &str) -> mpsc::Receiver<Value> {
    let (sender, heard) = mpsc::channel();
    window.listen(event, move |event| {
        let _ = sender.send(serde_json::from_str::<Value>(event.payload()).expect("JSON"));
    });
    heard
}

/// Opens the Preferences window as its shortcut does, and gives it.
fn open_preferences(core: &Core) -> WebviewWindow<MockRuntime> {
    use tauri::Manager;
    let () = core.ok("open_preferences", json!({}));
    core._app
        .get_webview_window(crate::small_window::PREFERENCES.label)
        .expect("the window opens")
}

#[test]
fn pref_1_1_opening_preferences_again_keeps_the_one_window() {
    use tauri::Manager;
    let core = Core::new(Vec::new());
    open_preferences(&core);
    open_preferences(&core);
    assert_eq!(core._app.webview_windows().len(), 2, "the main window and Preferences");
}

#[test]
fn app_6_1_opening_about_again_keeps_the_one_window_and_it_reads_the_version() {
    use crate::small_window::ABOUT;
    use tauri::Manager;
    let core = Core::new(Vec::new());
    for _ in 0..2 {
        crate::commands::show_small_window(core._app.handle(), &ABOUT).expect("the window opens");
    }
    assert_eq!(core._app.webview_windows().len(), 2, "the main window and About");
    let about = core._app.get_webview_window(ABOUT.label).expect("the window opens");
    let info: Value = ok(&about, "app_info", json!({}));
    assert_eq!(info, json!({ "name": "Arkdo", "version": env!("CARGO_PKG_VERSION") }));
}

#[test]
fn pref_1_2_each_window_hears_what_the_other_changed_and_not_its_own() {
    let core = Core::new(Vec::new());
    let preferences = open_preferences(&core);
    let to_main = heard_by(&core.window, crate::events::SETTINGS_CHANGED);
    let to_preferences = heard_by(&preferences, crate::events::SETTINGS_CHANGED);
    let _: Value = ok(
        &preferences,
        "update_settings",
        json!({ "change": { "font": "serif" } }),
    );
    // Only what changed, so a change of the main window's still on its way isn't undone.
    assert_eq!(to_main.recv_timeout(LIMIT).expect("sent"), json!({ "font": "serif" }));
    let _: Value = core.ok("update_settings", json!({ "change": { "theme": "dark" } }));
    assert_eq!(
        to_preferences.recv_timeout(LIMIT).expect("sent"),
        json!({ "theme": "dark" }),
        "its own change didn't come back first"
    );
    assert!(to_main.recv_timeout(Duration::from_millis(200)).is_err());
    assert!(
        core.call::<Value>("update_settings", json!({ "change": { "zoom": 105 } }))
            .is_err()
    );
    assert!(
        to_preferences.recv_timeout(Duration::from_millis(200)).is_err(),
        "a change that's refused isn't heard of"
    );
}

#[test]
fn pref_1_3_both_windows_hear_the_defaults_restored() {
    let core = Core::new(Vec::new());
    let preferences = open_preferences(&core);
    let _: Value = core.ok("update_settings", json!({ "change": { "theme": "dark", "zoom": 130 } }));
    let to_main = heard_by(&core.window, crate::events::SETTINGS_CHANGED);
    let to_preferences = heard_by(&preferences, crate::events::SETTINGS_CHANGED);
    let defaults = crate::settings::SettingsChange::defaults();
    crate::commands::change_settings(core._app.handle(), defaults, None).expect("stored");
    let sent = json!({
        "webImages": "ask", "width": "80", "theme": "system", "font": "sans", "reopenSession": true,
        "smoothScrolling": true, "checkForUpdates": true,
    });
    assert_eq!(to_main.recv_timeout(LIMIT).expect("sent"), sent);
    assert_eq!(to_preferences.recv_timeout(LIMIT).expect("sent"), sent);
    let stored: Value = core.ok("get_settings", json!({}));
    assert_eq!(stored["settings"]["zoom"], 130, "the zoom isn't a setting");
}
