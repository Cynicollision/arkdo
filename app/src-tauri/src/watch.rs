//! Watching an open document for changes (FILE-6.1, FILE-6.3), and whether the open folder itself is there (FILE-6.5).
//!
//! Each document gets a watcher on its own folder, not recursive, whose events are filtered to the document's name.
//! Watching the folder rather than the file catches the ways editors save: writing in place, writing another file
//! and renaming it over this one, or deleting this one and writing it again. Events are debounced, so a save that
//! takes several steps arrives as one change, and each change reports only whether the file is there now: a delete
//! followed by a create is a change, and a delete on its own is a delete.

use notify::{EventKind, RecursiveMode};
use notify_debouncer_full::{DebounceEventResult, Debouncer, RecommendedCache, new_debouncer};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// How long a burst of events is gathered before it's reported.
const DEBOUNCE: Duration = Duration::from_millis(100);

/// A document, or the open folder itself, being watched. Dropping it stops the watching.
pub struct FileWatcher {
    _debouncer: Debouncer<notify::RecommendedWatcher, RecommendedCache>,
}

/// Starts watching the document at `path` (absolute), calling `on_change` with whether the file exists after each
/// change to it.
pub fn watch_file(path: &Path, on_change: impl Fn(bool) + Send + 'static) -> Result<FileWatcher, notify::Error> {
    watch_name(path, is_file, on_change)
}

/// Starts watching for the open folder at `path` (absolute) being deleted, moved or put back, from the folder above
/// it, calling `on_change` with whether it's there after each change to it (FILE-6.5). A folder's own watcher can't
/// see that on every system: on Windows, a folder being watched can't even be deleted until its watching stops.
pub fn watch_folder_itself(
    path: &Path,
    on_change: impl Fn(bool) + Send + 'static,
) -> Result<FileWatcher, notify::Error> {
    watch_name(path, is_folder, on_change)
}

/// Watches the folder above `path` for changes to `path`'s name, calling `on_change` with `is_there(path)`.
fn watch_name(
    path: &Path,
    is_there: fn(&Path) -> bool,
    on_change: impl Fn(bool) + Send + 'static,
) -> Result<FileWatcher, notify::Error> {
    let folder = path
        .parent()
        .ok_or_else(|| notify::Error::generic("a document's path has a folder"))?
        .to_path_buf();
    let name = path
        .file_name()
        .ok_or_else(|| notify::Error::generic("a document's path has a file name"))?
        .to_os_string();
    let target: PathBuf = path.to_path_buf();
    let mut debouncer = new_debouncer(DEBOUNCE, None, move |result: DebounceEventResult| {
        let Ok(events) = result else { return };
        // Some systems report reading a file as access, which isn't a change, and every reload would cause another.
        let touched = events
            .iter()
            .filter(|event| !matches!(event.kind, EventKind::Access(_)))
            .flat_map(|event| event.paths.iter())
            .any(|changed| changed.file_name().is_some_and(|changed| same_name(changed, &name)));
        if touched {
            on_change(is_there(&target));
        }
    })?;
    debouncer.watch(&folder, RecursiveMode::NonRecursive)?;
    Ok(FileWatcher { _debouncer: debouncer })
}

/// Whether the document is there. One that can't be looked at just now (locked, say) counts as there, so the read
/// that follows retries it and says why it can't be read (VIEW-7.5), rather than calling it deleted.
fn is_file(path: &Path) -> bool {
    match path.metadata() {
        Ok(meta) => meta.is_file(),
        Err(error) => error.kind() != std::io::ErrorKind::NotFound,
    }
}

/// Whether the folder is there, by the same rule.
fn is_folder(path: &Path) -> bool {
    match path.metadata() {
        Ok(meta) => meta.is_dir(),
        Err(error) => error.kind() != std::io::ErrorKind::NotFound,
    }
}

/// File names are compared without case on Windows and the Mac, whose file systems ignore it by default.
pub fn same_name(a: &OsStr, b: &OsStr) -> bool {
    if cfg!(any(target_os = "windows", target_os = "macos")) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{Receiver, channel};
    use std::thread;

    const WAIT: Duration = Duration::from_secs(5);

    fn watched(path: &Path) -> (FileWatcher, Receiver<bool>) {
        let (sender, receiver) = channel();
        let watcher = watch_file(path, move |exists| {
            let _ = sender.send(exists);
        })
        .expect("watch");
        // Some watchers take a moment to start reporting, and FSEvents on the Mac also reports changes made just
        // before the watching began, such as writing the test's file. Those are let through and dropped first.
        thread::sleep(Duration::from_millis(200));
        while receiver.recv_timeout(Duration::from_millis(500)).is_ok() {}
        (watcher, receiver)
    }

    /// Waits for the reports to settle and returns the last one.
    fn settled(receiver: &Receiver<bool>) -> bool {
        let mut last = receiver.recv_timeout(WAIT).expect("a change to be reported");
        while let Ok(next) = receiver.recv_timeout(Duration::from_millis(400)) {
            last = next;
        }
        last
    }

    #[test]
    fn file_6_1_reports_a_save() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (_watcher, changes) = watched(&path);
        fs::write(&path, "two").expect("write");
        assert!(settled(&changes));
    }

    #[test]
    fn file_6_1_reports_a_save_that_renames_another_file_over_it() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (_watcher, changes) = watched(&path);
        let temp = dir.path().join("a.md.tmp");
        fs::write(&temp, "two").expect("write");
        fs::rename(&temp, &path).expect("rename");
        assert!(settled(&changes));
    }

    #[test]
    fn file_6_3_reports_a_delete_and_then_the_file_coming_back() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (_watcher, changes) = watched(&path);
        fs::remove_file(&path).expect("delete");
        assert!(!settled(&changes));
        fs::write(&path, "back").expect("write");
        assert!(settled(&changes));
    }

    #[test]
    fn file_6_5_reports_the_folder_itself_deleted_and_put_back() {
        let dir = tempfile::tempdir().expect("dir");
        let folder = dir.path().join("docs");
        fs::create_dir(&folder).expect("create");
        let (sender, changes) = channel();
        let _watcher = watch_folder_itself(&folder, move |exists| {
            let _ = sender.send(exists);
        })
        .expect("watch");
        thread::sleep(Duration::from_millis(200));
        while changes.recv_timeout(Duration::from_millis(500)).is_ok() {}
        fs::remove_dir(&folder).expect("delete");
        assert!(!settled(&changes));
        fs::create_dir(&folder).expect("create");
        assert!(settled(&changes));
    }

    #[test]
    fn ignores_other_files_in_the_folder() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (_watcher, changes) = watched(&path);
        fs::write(dir.path().join("b.md"), "other").expect("write");
        assert!(changes.recv_timeout(Duration::from_millis(800)).is_err());
    }

    #[test]
    fn stops_when_dropped() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (watcher, changes) = watched(&path);
        drop(watcher);
        fs::write(&path, "two").expect("write");
        assert!(changes.recv_timeout(Duration::from_millis(800)).is_err());
    }
}
