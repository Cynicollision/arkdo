//! The window's session and the recent folders, stored as `session.json` in the app's config folder (HOME). Like the
//! settings, the file carries a version number and keeps fields this version doesn't know, and one that can't be read
//! is set aside, so the app starts as if there were no last session (HOME-3.6). It's never written over: one that
//! can't be set aside yet is set aside before the first write, which waits until it can be.
//!
//! The front end sends the session as it changes (APP-4.5). The last one that wasn't empty is kept as the last session
//! (HOME-3.2), and each recent folder keeps its own (HOME-3.4). The recent files are kept beside the recent folders
//! (HOME-2).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// The version of the session file this Arkdo writes.
pub const VERSION: u64 = 1;

/// Where a session file that couldn't be read is moved to, beside it, or `session.unreadable-2.json` and on if
/// that's taken (`storage::set_aside`).
pub const SET_ASIDE: &str = "session.unreadable.json";

/// How many recent folders are kept, each with its session, and how many recent files (HOME-2.2, HOME-3.4).
pub const RECENT_FOLDERS: usize = 10;
pub const RECENT_FILES: usize = 10;

/// The field that keeps where the links among the opened paths led ([`Store::links`]).
const LINKS: &str = "links";

/// The recent folders' list, or the recent files'.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecentList {
    Folders,
    Files,
}

impl RecentList {
    fn key(self) -> &'static str {
        match self {
            RecentList::Folders => "recentFolders",
            RecentList::Files => "recentFiles",
        }
    }

    fn limit(self) -> usize {
        match self {
            RecentList::Folders => RECENT_FOLDERS,
            RecentList::Files => RECENT_FILES,
        }
    }
}

/// The most a reader's place may take, written out. One is about 300 bytes, its text at most 200 characters.
pub const PLACE_LIMIT: usize = 4096;

/// A tab as the session keeps it: its document, whether it's pinned, and the reader's place in it, which only the
/// front end reads. A place larger than [`PLACE_LIMIT`] is dropped, so the file stays small however it was sent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTab {
    pub path: PathBuf,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default, deserialize_with = "small_place", skip_serializing_if = "Option::is_none")]
    pub place: Option<Value>,
}

fn small_place<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Option<Value>, D::Error> {
    let place = Option::<Value>::deserialize(deserializer)?;
    Ok(place.filter(|place| serde_json::to_vec(place).is_ok_and(|written| written.len() <= PLACE_LIMIT)))
}

/// What a window has open (HOME-3.1), or a folder's own session (HOME-3.4), whose tabs are the ones inside it: the
/// folder, the tabs in order, the active tab by its place in them, and the tree's expanded folders by their keys.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    #[serde(default)]
    pub folder: Option<PathBuf>,
    #[serde(default)]
    pub tabs: Vec<SavedTab>,
    #[serde(default)]
    pub active: Option<usize>,
    #[serde(default)]
    pub expanded: Vec<String>,
}

impl Session {
    /// No folder and no tab: what's never kept as the last session (HOME-3.2).
    pub fn is_empty(&self) -> bool {
        self.folder.is_none() && self.tabs.is_empty()
    }
}

/// The last session that wasn't empty, and whether the window has been emptied since (HOME-3.2).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastSession {
    pub session: Option<Session>,
    pub ended_empty: bool,
}

/// The session file, as read, with everything in it.
#[derive(Debug)]
pub struct Store {
    path: PathBuf,
    stored: Map<String, Value>,
    /// What went wrong reading the file, said once.
    note: Option<String>,
    /// The last write failed, so what's held here isn't on disk yet, and the next save writes it even if unchanged.
    unwritten: bool,
    /// The file there couldn't be read or set aside, so it's set aside before anything is written over it.
    unread: bool,
}

impl Store {
    /// Reads the session file at `path`. Nothing there is no session. A file that can't be read, or isn't a session
    /// object, is moved to [`SET_ASIDE`], and there's no last session, with a note. One that can't be moved yet (it's
    /// locked, say) is moved before the first write.
    pub fn load(path: PathBuf) -> Store {
        let unreadable = match fs::read(&path) {
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(error) => Some(format!(" ({error})")),
            Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
                Ok(Value::Object(stored)) => {
                    return Store {
                        path,
                        stored,
                        note: None,
                        unwritten: false,
                        unread: false,
                    };
                }
                _ => Some(String::new()),
            },
        };
        let mut store = Store {
            path,
            stored: Map::new(),
            note: None,
            unwritten: false,
            unread: unreadable.is_some(),
        };
        if let Some(why) = unreadable {
            store.note = Some(match store.set_aside() {
                Ok(Some(name)) => format!("Your last session couldn't be read{why}, so it was set aside as {name}."),
                _ => format!("Your last session couldn't be read{why}. It will be set aside before it's next saved."),
            });
        }
        store
    }

    /// Moves a file that couldn't be read aside, if it hasn't been yet and is still there, and says its new name.
    fn set_aside(&mut self) -> std::io::Result<Option<String>> {
        if !self.unread {
            return Ok(None);
        }
        let moved = match crate::storage::set_aside(&self.path, SET_ASIDE) {
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(error) => return Err(error),
            Ok(name) => Some(name),
        };
        self.unread = false;
        Ok(moved)
    }

    /// The note about a file that couldn't be read, the first time it's asked for.
    pub fn take_note(&mut self) -> Option<String> {
        self.note.take()
    }

    /// The last session, or none if what's stored isn't one.
    pub fn last(&self) -> LastSession {
        LastSession {
            session: self.stored.get("last").and_then(read_session),
            ended_empty: self.stored.get("endedEmpty").and_then(Value::as_bool).unwrap_or(false),
        }
    }

    /// Keeps the window's session, and the open folder's own if `folder` is one of the recent folders. An empty window
    /// keeps the last session, noting only that it ended empty (HOME-3.2). The file is written only if this changed it.
    pub fn save(&mut self, window: Session, folder: Option<Session>) -> std::io::Result<()> {
        let before = self.stored.clone();
        if window.is_empty() {
            self.stored.insert("endedEmpty".into(), true.into());
        } else {
            self.stored.insert("last".into(), serde_json::to_value(window)?);
            self.stored.insert("endedEmpty".into(), false.into());
        }
        if let Some(folder) = folder
            && let Some(path) = folder.folder.clone()
        {
            let mut recents = self.recents(RecentList::Folders);
            if let Some(entry) = recents.iter_mut().find(|entry| same_entry(entry, &path)) {
                if let Value::Object(entry) = entry {
                    entry.insert("session".into(), serde_json::to_value(folder)?);
                }
                self.stored.insert("recentFolders".into(), Value::Array(recents));
            }
        }
        if self.stored == before && !self.unwritten {
            return Ok(());
        }
        self.write()
    }

    /// Puts a folder just opened at the top of the recent folders, keeping its session, and drops the oldest past
    /// [`RECENT_FOLDERS`] (HOME-2.1, HOME-2.2).
    pub fn note_folder(&mut self, path: &Path) -> std::io::Result<bool> {
        self.note(RecentList::Folders, &[path])
    }

    /// Puts documents just opened at the top of the recent files, the last of them first, and drops the oldest past
    /// [`RECENT_FILES`] (HOME-2.1, HOME-2.2).
    pub fn note_files(&mut self, paths: &[&Path]) -> std::io::Result<bool> {
        self.note(RecentList::Files, paths)
    }

    /// Puts paths at the top of a list of recents, each before the one before it, keeping what an entry already has.
    /// Says whether the list changed; it's written only if it did.
    fn note(&mut self, list: RecentList, paths: &[&Path]) -> std::io::Result<bool> {
        let before = self.recents(list);
        let mut recents = before.clone();
        for &path in paths {
            let entry = match recents.iter().position(|entry| same_entry(entry, path)) {
                Some(index) => recents.remove(index),
                None => {
                    let mut entry = Map::new();
                    entry.insert("path".into(), serde_json::to_value(path)?);
                    Value::Object(entry)
                }
            };
            recents.insert(0, entry);
        }
        recents.truncate(list.limit());
        let changed = recents != before;
        if !changed && !self.unwritten {
            return Ok(false);
        }
        self.stored.insert(list.key().into(), Value::Array(recents));
        self.write().map(|()| changed)
    }

    /// The paths in a list of recents, the most recent first.
    pub fn recent_paths(&self, list: RecentList) -> Vec<PathBuf> {
        self.recents(list)
            .iter()
            .filter_map(entry_path)
            .map(PathBuf::from)
            .collect()
    }

    /// **Remove from List** (HOME-1.3): a recent folder goes with its own session.
    pub fn remove_recent(&mut self, list: RecentList, path: &Path) -> std::io::Result<()> {
        let mut recents = self.recents(list);
        let before = recents.len();
        recents.retain(|entry| !same_entry(entry, path));
        if recents.len() == before && !self.unwritten {
            return Ok(());
        }
        self.stored.insert(list.key().into(), Value::Array(recents));
        self.write()
    }

    /// **Clear Recently Opened** (HOME-2.3): both lists, and the recent folders' own sessions with them. The last
    /// session stays.
    pub fn clear_recents(&mut self) -> std::io::Result<()> {
        let had = self.stored.remove("recentFolders").is_some() | self.stored.remove("recentFiles").is_some();
        if !had && !self.unwritten {
            return Ok(());
        }
        self.write()
    }

    /// A recent folder's own session (HOME-3.4), if it has one.
    pub fn folder_session(&self, path: &Path) -> Option<Session> {
        self.recents(RecentList::Folders)
            .iter()
            .find(|entry| same_entry(entry, path))
            .and_then(|entry| entry.get("session"))
            .and_then(read_session)
    }

    /// Every path the file holds: the recents, and the folders and tabs of the last session and the recent folders'
    /// own, all of them opened by the user at some point (`shares`).
    pub fn paths(&self) -> Vec<PathBuf> {
        let mut paths = self.recent_paths(RecentList::Folders);
        paths.extend(self.recent_paths(RecentList::Files));
        let recents = self.recents(RecentList::Folders);
        let sessions = recents
            .iter()
            .filter_map(|entry| entry.get("session").and_then(read_session))
            .chain(self.last().session);
        for session in sessions {
            paths.extend(session.folder);
            paths.extend(session.tabs.into_iter().map(|tab| tab.path));
        }
        paths
    }

    /// The computers that paths the file holds led to by a link when they were opened (`shares`). One is left out once
    /// neither its path nor anything in it is held: a tab opened from a folder's tree is reached by the folder's link.
    pub fn links(&self) -> Vec<(PathBuf, String)> {
        let paths = self.paths();
        let Some(Value::Object(links)) = self.stored.get(LINKS) else {
            return Vec::new();
        };
        links
            .iter()
            .filter_map(|(path, computer)| Some((PathBuf::from(path), computer.as_str()?.to_string())))
            .filter(|(link, _)| paths.iter().any(|path| crate::folder::is_within(path, link)))
            .collect()
    }

    /// Keeps the links whose paths the file holds, in place of those it had. It's written only if that changed it.
    pub fn keep_links(&mut self, links: &HashMap<PathBuf, String>) -> std::io::Result<()> {
        if links.is_empty() && !self.stored.contains_key(LINKS) {
            return Ok(());
        }
        let paths = self.paths();
        let kept: Map<String, Value> = links
            .iter()
            .filter(|(link, _)| paths.iter().any(|path| crate::folder::is_within(path, link)))
            .filter_map(|(link, computer)| Some((link.to_str()?.to_string(), computer.as_str().into())))
            .collect();
        let before = self.stored.get(LINKS).cloned();
        if kept.is_empty() {
            self.stored.remove(LINKS);
        } else {
            self.stored.insert(LINKS.into(), Value::Object(kept));
        }
        if self.stored.get(LINKS) == before.as_ref() {
            return Ok(());
        }
        self.write()
    }

    /// A list of recents as stored, leaving out any entry without a path.
    fn recents(&self, list: RecentList) -> Vec<Value> {
        match self.stored.get(list.key()) {
            Some(Value::Array(entries)) => entries
                .iter()
                .filter(|entry| entry_path(entry).is_some())
                .cloned()
                .collect(),
            _ => Vec::new(),
        }
    }

    fn write(&mut self) -> std::io::Result<()> {
        // A newer Arkdo's version number stays, since its other fields are still there.
        let version = self
            .stored
            .get("version")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            .max(VERSION);
        self.stored.insert("version".into(), version.into());
        let written = self
            .set_aside()
            .and_then(|_| crate::storage::write(&self.path, &self.stored));
        self.unwritten = written.is_err();
        written
    }
}

fn read_session(value: &Value) -> Option<Session> {
    Session::deserialize(value).ok().filter(|session| !session.is_empty())
}

fn entry_path(entry: &Value) -> Option<&str> {
    entry.get("path").and_then(Value::as_str)
}

fn same_entry(entry: &Value, path: &Path) -> bool {
    entry_path(entry).is_some_and(|stored| same_folder(Path::new(stored), path))
}

/// Whether two paths name the same folder, a trailing separator aside, and in any case on Windows and the Mac, as
/// their file systems compare names (FILE-1.4, `folder::same_path`).
pub fn same_folder(a: &Path, b: &Path) -> bool {
    crate::folder::same_path(a, b)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn file(dir: &tempfile::TempDir) -> PathBuf {
        dir.path().join("session.json")
    }

    #[test]
    fn file_1_4_a_recent_folder_is_the_same_whatever_its_case_on_windows_and_the_mac() {
        let (folder, other_case) = if cfg!(windows) {
            (Path::new(r"C:\Notes\Docs"), Path::new(r"c:\notes\docs\"))
        } else {
            (Path::new("/Users/me/Notes"), Path::new("/Users/me/notes/"))
        };
        assert!(same_folder(folder, &folder.join("")));
        assert_eq!(same_folder(folder, other_case), cfg!(any(windows, target_os = "macos")));
        assert!(!same_folder(folder, &folder.join("more")));
    }

    fn tab(path: &str) -> SavedTab {
        SavedTab {
            path: path.into(),
            pinned: false,
            place: None,
        }
    }

    fn session(folder: Option<&str>, tabs: &[&str]) -> Session {
        Session {
            folder: folder.map(PathBuf::from),
            tabs: tabs.iter().map(|path| tab(path)).collect(),
            active: Some(0),
            expanded: Vec::new(),
        }
    }

    #[test]
    fn home_3_1_a_session_is_stored_and_read_back() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert_eq!(store.last(), LastSession::default());
        assert!(!file(&dir).exists(), "nothing is written until a session is saved");
        let mut saved = session(Some("/docs"), &["/docs/a.md", "/elsewhere/b.md"]);
        saved.tabs[1].pinned = true;
        saved.tabs[0].place = Some(json!({ "line": 12, "tag": "p", "text": "Hello", "offset": -4, "height": 40 }));
        saved.active = Some(1);
        saved.expanded = vec!["guide".into(), "guide/deep".into()];
        store.save(saved.clone(), None).expect("written");
        let last = Store::load(file(&dir)).last();
        assert_eq!(last.session, Some(saved));
        assert!(!last.ended_empty);
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["version"], VERSION);
    }

    #[test]
    fn home_3_1_a_place_too_large_is_dropped() {
        let large = json!({ "line": 1, "tag": "PRE", "text": "x".repeat(PLACE_LIMIT), "offset": 0, "height": 10 });
        let small = json!({ "line": 1, "tag": "P", "text": "Hello", "offset": 0, "height": 10 });
        let tabs: Vec<SavedTab> = serde_json::from_value(json!([
            { "path": "/a.md", "place": large },
            { "path": "/b.md", "place": small },
        ]))
        .expect("tabs");
        assert_eq!(tabs[0].place, None);
        assert_eq!(tabs[1].place, Some(small));
    }

    #[test]
    fn home_3_2_an_empty_window_keeps_the_last_session_and_notes_it_ended_empty() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        let saved = session(None, &["/a.md"]);
        store.save(saved.clone(), None).expect("written");
        store.save(Session::default(), None).expect("written");
        let last = Store::load(file(&dir)).last();
        assert_eq!(last.session, Some(saved));
        assert!(last.ended_empty);
        store.save(session(None, &["/b.md"]), None).expect("written");
        assert!(!Store::load(file(&dir)).last().ended_empty);
    }

    #[test]
    fn home_3_4_a_recent_folder_keeps_its_own_session() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        let own = session(Some("/docs"), &["/docs/a.md"]);
        store
            .save(session(Some("/docs"), &["/docs/a.md"]), Some(own.clone()))
            .expect("written");
        assert_eq!(
            store.folder_session(Path::new("/docs")),
            None,
            "only a recent folder keeps one"
        );
        store.note_folder(Path::new("/docs")).expect("written");
        store
            .save(session(Some("/docs"), &["/docs/a.md"]), Some(own.clone()))
            .expect("written");
        assert_eq!(
            Store::load(file(&dir)).folder_session(Path::new("/docs/")),
            Some(own.clone())
        );
        store.note_folder(Path::new("/other")).expect("written");
        assert_eq!(
            Store::load(file(&dir)).folder_session(Path::new("/docs")),
            Some(own),
            "moving down the list keeps it"
        );
    }

    #[test]
    fn app_5_2_where_links_led_is_kept_while_their_paths_are() {
        let dir = tempfile::tempdir().expect("dir");
        let (held, gone) = (PathBuf::from("/docs/mine"), PathBuf::from("/docs/gone"));
        let links = HashMap::from([(held.clone(), "server".to_string()), (gone, "other".to_string())]);
        let mut store = Store::load(file(&dir));
        store.keep_links(&HashMap::new()).expect("nothing to keep");
        assert!(!file(&dir).exists(), "nothing changed, so nothing is written");
        store.note_folder(&held).expect("noted");
        store.keep_links(&links).expect("kept");
        assert_eq!(Store::load(file(&dir)).links(), [(held.clone(), "server".to_string())]);
        // A document opened from it is still reached through it.
        let (document, beside) = (held.join("guide/a.md"), PathBuf::from("/docs/mine too/a.md"));
        store.note_files(&[&document, &beside]).expect("noted");
        store.remove_recent(RecentList::Folders, &held).expect("removed");
        store.keep_links(&links).expect("kept");
        assert_eq!(Store::load(file(&dir)).links().len(), 1);
        // Forgotten with the last of them, in the file too.
        store.remove_recent(RecentList::Files, &document).expect("removed");
        assert!(store.links().is_empty());
        store.keep_links(&links).expect("kept");
        assert!(!fs::read_to_string(file(&dir)).expect("read").contains("server"));
    }

    #[test]
    fn app_5_2_every_path_held_is_listed() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        store.note_folder(Path::new("/docs")).expect("written");
        store.note_files(&[Path::new("/a.md")]).expect("written");
        let own = session(Some("/docs"), &["/docs/b.md"]);
        store
            .save(session(None, &["/elsewhere/c.md"]), Some(own))
            .expect("written");
        let mut paths = Store::load(file(&dir)).paths();
        paths.sort();
        let expected: Vec<PathBuf> = ["/a.md", "/docs", "/docs", "/docs/b.md", "/elsewhere/c.md"]
            .iter()
            .map(PathBuf::from)
            .collect();
        assert_eq!(paths, expected);
    }

    #[test]
    fn home_2_2_ten_recent_folders_are_kept_newest_first() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        for index in 0..12 {
            store
                .note_folder(&PathBuf::from(format!("/f{index}")))
                .expect("written");
        }
        store.note_folder(Path::new("/f5")).expect("written");
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        let paths: Vec<&str> = written["recentFolders"]
            .as_array()
            .expect("a list")
            .iter()
            .filter_map(entry_path)
            .collect();
        assert_eq!(
            paths,
            ["/f5", "/f11", "/f10", "/f9", "/f8", "/f7", "/f6", "/f4", "/f3", "/f2"]
        );
    }

    #[test]
    fn app_4_5_a_session_that_couldnt_be_written_is_written_at_the_next_save() {
        let dir = tempfile::tempdir().expect("dir");
        // A file where the session's folder should be stops it being written.
        let blocked = dir.path().join("config");
        fs::write(&blocked, "").expect("write");
        let path = blocked.join("session.json");
        let mut store = Store::load(path.clone());
        let saved = session(None, &["/a.md"]);
        assert!(store.save(saved.clone(), None).is_err());
        assert!(store.note_folder(Path::new("/docs")).is_err());
        fs::remove_file(&blocked).expect("unblocked");
        store.note_folder(Path::new("/docs")).expect("written though unchanged");
        assert_eq!(Store::load(path.clone()).last().session, Some(saved.clone()));
        fs::remove_dir_all(&blocked).expect("removed");
        fs::write(&blocked, "").expect("blocked again");
        let changed = session(None, &["/b.md"]);
        assert!(store.save(changed.clone(), None).is_err());
        fs::remove_file(&blocked).expect("unblocked");
        store.save(changed.clone(), None).expect("written though unchanged");
        assert_eq!(Store::load(path).last().session, Some(changed));
    }

    #[test]
    fn home_2_1_home_2_2_ten_recent_files_are_kept_the_last_opened_first() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        let paths: Vec<PathBuf> = (0..12).map(|index| PathBuf::from(format!("/d{index}.md"))).collect();
        let refs: Vec<&Path> = paths.iter().map(PathBuf::as_path).collect();
        assert!(store.note_files(&refs).expect("written"));
        assert!(store.note_files(&[Path::new("/d5.md")]).expect("written"));
        assert!(!store.note_files(&[Path::new("/d5.md")]).expect("unchanged"));
        let listed = Store::load(file(&dir)).recent_paths(RecentList::Files);
        let names: Vec<_> = listed.iter().map(|path| path.to_string_lossy().into_owned()).collect();
        assert_eq!(names[..4], ["/d5.md", "/d11.md", "/d10.md", "/d9.md"]);
        assert_eq!(names.len(), RECENT_FILES);
    }

    #[test]
    fn home_1_3_home_2_3_a_recent_is_removed_and_the_lists_cleared_keeping_the_last_session() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        store.note_folder(Path::new("/docs")).expect("written");
        store.note_folder(Path::new("/other")).expect("written");
        store.note_files(&[Path::new("/a.md")]).expect("written");
        let last = session(Some("/docs"), &["/docs/a.md"]);
        store.save(last.clone(), Some(last.clone())).expect("written");
        store
            .remove_recent(RecentList::Folders, Path::new("/docs"))
            .expect("written");
        assert_eq!(store.recent_paths(RecentList::Folders), [PathBuf::from("/other")]);
        assert_eq!(
            store.folder_session(Path::new("/docs")),
            None,
            "its session goes with it"
        );
        store.clear_recents().expect("written");
        let store = Store::load(file(&dir));
        assert!(store.recent_paths(RecentList::Folders).is_empty());
        assert!(store.recent_paths(RecentList::Files).is_empty());
        assert_eq!(store.last().session, Some(last));
    }

    #[test]
    fn home_3_6_a_file_that_isnt_a_session_is_set_aside() {
        for text in ["{ not JSON", "[1]", ""] {
            let dir = tempfile::tempdir().expect("dir");
            fs::write(file(&dir), text).expect("write");
            let mut store = Store::load(file(&dir));
            assert_eq!(store.last(), LastSession::default(), "{text:?}");
            assert!(store.take_note().expect("a note").contains(SET_ASIDE));
            assert_eq!(store.take_note(), None);
            assert_eq!(fs::read_to_string(dir.path().join(SET_ASIDE)).expect("set aside"), text);
        }
    }

    #[test]
    fn home_3_6_a_file_that_cant_be_read_is_set_aside_before_anything_is_written() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(file(&dir), "kept").expect("write");
        let locked = crate::storage::tests::Locked::new(&file(&dir));
        let mut store = Store::load(file(&dir));
        assert!(store.take_note().expect("a note").contains("will be set aside"));
        assert!(store.save(session(None, &["/a.md"]), None).is_err());
        assert!(store.note_folder(Path::new("/docs")).is_err());
        drop(locked);
        assert_eq!(fs::read_to_string(file(&dir)).expect("still there"), "kept");
        store
            .save(session(None, &["/a.md"]), None)
            .expect("set aside, then written");
        assert_eq!(
            fs::read_to_string(dir.path().join(SET_ASIDE)).expect("set aside"),
            "kept"
        );
        assert_eq!(Store::load(file(&dir)).last().session, Some(session(None, &["/a.md"])));
    }

    #[test]
    fn home_3_6_a_file_set_aside_earlier_is_kept() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(dir.path().join(SET_ASIDE), "earlier").expect("write");
        fs::write(file(&dir), "{ not JSON").expect("write");
        let mut store = Store::load(file(&dir));
        assert!(store.take_note().expect("a note").contains("session.unreadable-2.json"));
        assert_eq!(fs::read_to_string(dir.path().join(SET_ASIDE)).expect("kept"), "earlier");
        assert_eq!(
            fs::read_to_string(dir.path().join("session.unreadable-2.json")).expect("set aside"),
            "{ not JSON"
        );
    }

    #[test]
    fn home_3_6_a_last_session_it_doesnt_understand_is_none() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(file(&dir), r#"{ "version": 1, "last": { "tabs": "many" } }"#).expect("write");
        assert_eq!(Store::load(file(&dir)).last().session, None);
    }

    #[test]
    fn home_3_1_a_newer_versions_fields_are_kept() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(
            file(&dir),
            r#"{ "version": 4, "later": [1], "recentFolders": [{ "path": "/docs", "colour": "red" }] }"#,
        )
        .expect("write");
        let mut store = Store::load(file(&dir));
        store.note_folder(Path::new("/other")).expect("written");
        store.save(session(None, &["/a.md"]), None).expect("written");
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["version"], 4);
        assert_eq!(written["later"][0], 1);
        assert_eq!(written["recentFolders"][1]["colour"], "red");
    }
}
