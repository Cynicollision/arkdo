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
        let window = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .expect("the window opens");
        Core {
            _app: app,
            window,
            scans,
            dir,
        }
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
    core.ok::<()>("close_folder", json!({}));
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
            { "path": b, "exists": true },
            { "path": gone, "exists": false },
            { "path": a, "exists": true },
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
fn file_2_2_a_folder_that_isnt_there_says_so() {
    let core = Core::new(Vec::new());
    let missing = core.dir.path().join("missing");
    assert!(
        core.call::<bool>("open_folder", json!({ "path": missing, "id": 1 }))
            .is_err()
    );
    assert!(core.recent_folders().is_empty());
}
