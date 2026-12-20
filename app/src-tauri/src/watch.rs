//! Watching an open document for changes (FILE-6.1, FILE-6.3), and whether the open folder itself is there (FILE-6.5).
//!
//! Each document gets a watcher on its own folder, not recursive, whose events are filtered to the document's name.
//! Watching the folder rather than the file catches the ways editors save: writing in place, writing another file
//! and renaming it over this one, or deleting this one and writing it again. Events are debounced, so a save that
//! takes several steps arrives as one change, and each change reports only whether the file is there now: a delete
//! followed by a create is a change, and a delete on its own is a delete.
//!
//! The folder above the document's is watched too, for a folder on its path being created, deleted, moved or
//! renamed, so moving or deleting the document's folder marks the document gone (FILE-6.3). Each such change sets
//! the watching up again on the folders there now, since a folder deleted ends its watching on Windows, and so a
//! folder that comes back brings the document's changes with it. Which folders are watched differs by system:
//!
//! - On Windows, the document's folder and the one above it. Each has a lock beside its watching, which tells of a
//!   folder further up being moved or renamed, and lets it (FILE-6.7, `folder_lock.rs`).
//! - On the Mac, only the document's folder: FSEvents reports that folder moving or going wherever above it the
//!   change is (`kFSEventStreamCreateFlagWatchRoot`), and a watch on a folder high up would hand every change on the
//!   disk to each document's watcher.
//!
//! On every system, while the document's folder isn't there, the nearest folder above it that is gets watched until
//! it comes back.
//! - Elsewhere, every folder up to the root.
//!
//! A watcher that missed changes, or failed, sets its watching up again and reports whether the document is there.
//! With no folder on the way left to watch, as when the document's drive goes away, it checks every [`POLL_EVERY`]
//! for one to come back.
//! Where the system can't watch the document's folder, the document is checked every [`POLL_EVERY`] instead
//! (FILE-6.6).

use crate::folder::POLL_EVERY;
#[cfg(windows)]
use crate::folder_lock::FolderLock;
use notify::event::ModifyKind;
use notify::{EventKind, RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{Config, DebounceEventResult, Debouncer, NoCache, new_debouncer_opt};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError, Weak, mpsc};
use std::time::{Duration, SystemTime};

/// How long a burst of events is gathered before it's reported.
const DEBOUNCE: Duration = Duration::from_millis(100);

/// A document, or the open folder itself, being watched. Dropping it stops the watching.
pub struct FileWatcher {
    _watching: Box<dyn Send>,
}

/// Starts watching the document at `path` (absolute), calling `on_change` with whether the file exists after each
/// change to it.
pub fn watch_file(path: &Path, on_change: impl Fn(bool) + Send + Sync + 'static) -> Result<FileWatcher, notify::Error> {
    watch_name(path, is_file, on_change)
}

/// Starts watching for the open folder at `path` (absolute) being deleted, moved or put back, from the folders above
/// it, calling `on_change` with whether it's there after each change to it (FILE-6.5). A folder's own watcher can't
/// see that on every system: on Windows, a folder being watched can't even be deleted until its watching stops.
pub fn watch_folder_itself(
    path: &Path,
    on_change: impl Fn(bool) + Send + Sync + 'static,
) -> Result<FileWatcher, notify::Error> {
    watch_name(path, is_folder, on_change)
}

/// Watches the folders above `path` for changes to it and to the folders on its way, calling `on_change` with
/// `is_there(path)`, or checks it every [`POLL_EVERY`] where the system can't watch the folder it's in.
fn watch_name(
    path: &Path,
    is_there: fn(&Path) -> bool,
    on_change: impl Fn(bool) + Send + Sync + 'static,
) -> Result<FileWatcher, notify::Error> {
    let target = Target::new(path)?;
    let on_change: Arc<dyn Fn(bool) + Send + Sync> = Arc::new(on_change);
    let watching: Box<dyn Send> = match watch_chain(target.clone(), is_there, on_change.clone()) {
        Ok(chain) => Box::new(chain),
        Err(_) => Box::new(poll_name(target.path, is_there, on_change)),
    };
    Ok(FileWatcher { _watching: watching })
}

/// The path being watched, and the folders that are watched for it.
#[derive(Clone)]
struct Target {
    path: PathBuf,
    /// The path as the system names it, where that differs, since some systems report changes there: on the Mac,
    /// FSEvents reports `/private/var/…` for a document opened as `/var/…`.
    real: Option<PathBuf>,
    /// The folders watched, nearest first: the one the path is in, then those above it that the system needs.
    folders: Vec<PathBuf>,
}

impl Target {
    fn new(path: &Path) -> Result<Target, notify::Error> {
        let folder = path
            .parent()
            .ok_or_else(|| notify::Error::generic("a document's path has a folder"))?;
        let name = path
            .file_name()
            .ok_or_else(|| notify::Error::generic("a document's path has a file name"))?;
        let folders: Vec<PathBuf> = if cfg!(target_os = "macos") {
            vec![folder.to_path_buf()]
        } else if cfg!(windows) {
            folder.ancestors().take(2).map(Path::to_path_buf).collect()
        } else {
            folder.ancestors().map(Path::to_path_buf).collect()
        };
        Ok(Target {
            path: path.to_path_buf(),
            real: folder
                .canonicalize()
                .ok()
                .map(|real| real.join(name))
                .filter(|real| real != path),
            folders,
        })
    }

    /// Where a path the system reported is, from the watched path's point of view.
    fn place(&self, changed: &Path) -> Place {
        [Some(&self.path), self.real.as_ref()]
            .into_iter()
            .flatten()
            .map(|path| place(changed, path))
            .max()
            .unwrap_or(Place::Elsewhere)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Place {
    Elsewhere,
    /// A folder on the way to the watched path.
    Above,
    /// The watched path.
    Itself,
}

/// Where `changed` is from `path`'s point of view, comparing names as the system does ([`same_name`]).
fn place(changed: &Path, path: &Path) -> Place {
    let mut on_the_way = path.components();
    for component in changed.components() {
        match on_the_way.next() {
            Some(next) if same_name(component.as_os_str(), next.as_os_str()) => {}
            _ => return Place::Elsewhere,
        }
    }
    if on_the_way.next().is_none() {
        Place::Itself
    } else {
        Place::Above
    }
}

/// Whether a change to a folder above can take it away or bring it: a create, a delete, a move or rename, or one the
/// system can't say more about. Its contents changing, which Windows reports as the folder's own change, can't.
fn can_move(kind: &EventKind) -> bool {
    matches!(
        kind,
        EventKind::Create(_)
            | EventKind::Remove(_)
            | EventKind::Modify(ModifyKind::Name(_))
            | EventKind::Any
            | EventKind::Other
    )
}

/// The watcher of a path and the folders above it, and which of them it's watching now.
struct Chain {
    debouncer: Option<Debouncer<RecommendedWatcher, NoCache>>,
    target: Target,
    watched: Vec<PathBuf>,
    /// A lock on each folder watched, where the system has them, so the folders above can still be renamed.
    #[cfg(windows)]
    locks: Vec<FolderLock>,
    /// Whether nothing is watched just now, so that a folder can be renamed.
    #[cfg(windows)]
    resting: bool,
    /// Itself, for the check that waits for a folder to watch.
    me: Weak<Mutex<Chain>>,
    is_there: fn(&Path) -> bool,
    on_change: Arc<dyn Fn(bool) + Send + Sync>,
    /// While no folder on the way can be watched, as when the document's drive went away, a check every
    /// [`POLL_EVERY`] for one to come back.
    waiting: Option<Poller>,
}

impl Chain {
    /// Watches the folders on the way to the path that are there now, from scratch, since a folder deleted and made
    /// again has lost its watching. While the path's own folder isn't there, the nearest folder above it that is gets
    /// watched too, so the folder coming back is seen wherever the system stopped watching. With none to watch, it
    /// checks every [`POLL_EVERY`] for one, and watches again once there is. Says whether it's watching any.
    fn rearm(&mut self) -> bool {
        if self.debouncer.is_none() {
            return false;
        }
        self.stop_watching();
        #[cfg(windows)]
        {
            self.resting = false;
        }
        let folders = self.target.folders.clone();
        let mut wanted: Vec<&Path> = folders.iter().map(PathBuf::as_path).collect();
        if let Some(own) = folders.first()
            && !own.is_dir()
            && let Some(nearest) = own.ancestors().find(|folder| folder.is_dir())
            && !wanted.contains(&nearest)
        {
            wanted.push(nearest);
        }
        for folder in wanted {
            if folder.is_dir() {
                let _ = self.watch(folder);
            }
        }
        if !self.watched.is_empty() {
            self.waiting = None;
        } else if self.waiting.is_none() {
            self.waiting = Some(self.wait_for_a_folder());
        }
        !self.watched.is_empty()
    }

    /// Watches one folder, not what's inside its folders.
    fn watch(&mut self, folder: &Path) -> Result<(), notify::Error> {
        let Some(debouncer) = self.debouncer.as_mut() else {
            return Err(notify::Error::generic("the chain has its watcher"));
        };
        // The lock comes first, so a rename never finds the folder watched without one.
        #[cfg(windows)]
        let lock = {
            let (resting, rested) = (self.me.clone(), self.me.clone());
            FolderLock::new(folder, move || Chain::rest(&resting), move || Chain::rested(&rested))
        };
        debouncer.watch(folder, RecursiveMode::NonRecursive)?;
        #[cfg(windows)]
        self.locks.extend(lock);
        self.watched.push(folder.to_path_buf());
        Ok(())
    }

    /// Stops watching every folder, and lets go of their handles.
    fn stop_watching(&mut self) {
        if let Some(debouncer) = self.debouncer.as_mut() {
            for folder in self.watched.drain(..) {
                let _ = debouncer.unwatch(&folder);
            }
        }
        #[cfg(windows)]
        self.locks.clear();
    }

    /// Stops watching, for a rename that waits for it.
    #[cfg(windows)]
    fn rest(me: &Weak<Mutex<Chain>>) {
        if let Some(chain) = me.upgrade() {
            let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
            chain.stop_watching();
            chain.resting = true;
        }
    }

    /// Watches again after a rename, and reports whether the path is there. Every folder's lock breaks on the same
    /// rename, so only the first to come here does it.
    #[cfg(windows)]
    fn rested(me: &Weak<Mutex<Chain>>) {
        let Some(chain) = me.upgrade() else { return };
        let (path, is_there, on_change) = {
            let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
            if !chain.resting {
                return;
            }
            chain.rearm();
            (chain.target.path.clone(), chain.is_there, chain.on_change.clone())
        };
        on_change(is_there(&path));
    }

    /// Checks every [`POLL_EVERY`] for a folder on the way to be there again, then watches again and reports whether
    /// the path is there.
    fn wait_for_a_folder(&self) -> Poller {
        let me = self.me.clone();
        let (is_there, on_change) = (self.is_there, self.on_change.clone());
        poll(POLL_EVERY, move |_| {
            let Some(chain) = me.upgrade() else { return };
            let path = {
                let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
                // Watching again drops this check, which is let finish.
                if !chain.target.folders.iter().any(|folder| folder.is_dir()) || !chain.rearm() {
                    return;
                }
                chain.target.path.clone()
            };
            on_change(is_there(&path));
        })
    }
}

/// The chain's watcher, which stops when this is dropped.
struct ChainWatcher {
    _chain: Arc<Mutex<Chain>>,
}

fn watch_chain(
    target: Target,
    is_there: fn(&Path) -> bool,
    on_change: Arc<dyn Fn(bool) + Send + Sync>,
) -> Result<ChainWatcher, notify::Error> {
    let chain = Arc::new_cyclic(|me| {
        Mutex::new(Chain {
            debouncer: None,
            target: target.clone(),
            watched: Vec::new(),
            #[cfg(windows)]
            locks: Vec::new(),
            #[cfg(windows)]
            resting: false,
            me: me.clone(),
            is_there,
            on_change: on_change.clone(),
            waiting: None,
        })
    });
    let weak: Weak<Mutex<Chain>> = Arc::downgrade(&chain);
    let handler_target = target.clone();
    let debouncer = new_debouncer_opt::<_, RecommendedWatcher, NoCache>(
        Config::default().with_timeout(DEBOUNCE),
        move |result: DebounceEventResult| {
            let Some(rearm) = what_changed(&handler_target, &result) else {
                return;
            };
            if rearm && let Some(chain) = weak.upgrade() {
                chain.lock().unwrap_or_else(PoisonError::into_inner).rearm();
            }
            on_change(is_there(&handler_target.path));
        },
        NoCache::new(),
    )?;
    // The document's own folder must be watched. The folders above are watched where they can be.
    let (own, above) = target
        .folders
        .split_first()
        .ok_or_else(|| notify::Error::generic("a document's path has a folder"))?;
    {
        let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
        chain.debouncer = Some(debouncer);
        chain.watch(own)?;
        for folder in above {
            let _ = chain.watch(folder);
        }
    }
    Ok(ChainWatcher { _chain: chain })
}

/// Whether a batch of events changed the watched path, and if so whether the watching must be set up again: when a
/// folder on its way changed, the watcher missed changes, or it failed. Nothing if the batch didn't touch it.
fn what_changed(target: &Target, result: &DebounceEventResult) -> Option<bool> {
    let Ok(events) = result else {
        return Some(true);
    };
    let mut touched = false;
    let mut rearm = false;
    // Some systems report reading a file as access, which isn't a change, and every reload would cause another.
    for event in events
        .iter()
        .filter(|event| !matches!(event.kind, EventKind::Access(_)))
    {
        if event.need_rescan() {
            touched = true;
            rearm = true;
        }
        for changed in &event.paths {
            match target.place(changed) {
                Place::Itself => touched = true,
                Place::Above if can_move(&event.kind) => {
                    touched = true;
                    rearm = true;
                }
                _ => {}
            }
        }
    }
    touched.then_some(rearm)
}

/// Something checked every so often on a thread of its own, until it's dropped.
pub struct Poller {
    stop: Arc<AtomicBool>,
    _wake: mpsc::Sender<()>,
}

impl Drop for Poller {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// Calls `check` every `every`, with a flag that's set once the poller is dropped, so a long check can stop early
/// and a check that ends after it reports nothing.
pub fn poll(every: Duration, mut check: impl FnMut(&AtomicBool) + Send + 'static) -> Poller {
    let stop = Arc::new(AtomicBool::new(false));
    let (wake, sleep) = mpsc::channel::<()>();
    let stopped = stop.clone();
    std::thread::spawn(move || {
        // Dropping the poller drops the sender, which ends the wait at once.
        while let Err(mpsc::RecvTimeoutError::Timeout) = sleep.recv_timeout(every) {
            if stopped.load(Ordering::Relaxed) {
                break;
            }
            check(&stopped);
        }
    });
    Poller { stop, _wake: wake }
}

/// Checks the path every [`POLL_EVERY`], calling `on_change` when it's come, gone, or its size or time changed.
fn poll_name(path: PathBuf, is_there: fn(&Path) -> bool, on_change: Arc<dyn Fn(bool) + Send + Sync>) -> Poller {
    let look = |path: &Path| -> Option<(u64, Option<SystemTime>)> {
        let meta = path.metadata().ok()?;
        Some((meta.len(), meta.modified().ok()))
    };
    let mut last = look(&path);
    poll(POLL_EVERY, move |stop| {
        let now = look(&path);
        if now != last && !stop.load(Ordering::Relaxed) {
            last = now;
            on_change(is_there(&path));
        }
    })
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
pub fn is_folder(path: &Path) -> bool {
    match path.metadata() {
        Ok(meta) => meta.is_dir(),
        Err(error) => error.kind() != std::io::ErrorKind::NotFound,
    }
}

/// File names are compared without case on Windows and the Mac, whose file systems ignore it by default. The Mac's
/// also finds an accented letter whether it's written as one character or as a letter and its accent.
pub fn same_name(a: &OsStr, b: &OsStr) -> bool {
    if a == b {
        return true;
    }
    if cfg!(any(target_os = "windows", target_os = "macos")) {
        name_key(a) == name_key(b)
    } else {
        false
    }
}

/// A name as [`same_name`] compares it.
fn name_key(name: &OsStr) -> String {
    let name = name.to_string_lossy();
    #[cfg(target_os = "macos")]
    if !name.is_ascii() {
        // The watchers' threads have no pool of their own for what the system makes.
        return objc2::rc::autoreleasepool(|_| {
            objc2_foundation::NSString::from_str(&name)
                .precomposedStringWithCanonicalMapping()
                .to_string()
                .to_lowercase()
        });
    }
    name.to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{Receiver, channel};
    use std::thread;
    use std::time::Instant;

    const WAIT: Duration = Duration::from_secs(5);

    #[test]
    fn file_1_4_names_are_compared_as_the_system_compares_them() {
        let same = |a: &str, b: &str| same_name(OsStr::new(a), OsStr::new(b));
        let ignores_case = cfg!(any(target_os = "windows", target_os = "macos"));
        assert_eq!(same("Caf\u{e9}.md", "CAF\u{c9}.MD"), ignores_case);
        // An é of one character, and an e with an accent after it.
        assert_eq!(same("Caf\u{e9}.md", "cafe\u{301}.md"), cfg!(target_os = "macos"));
        assert!(!same("caf\u{e9}.md", "cafe.md"));
    }

    /// A document opened by a name whose accents are written another way than the disk's is still followed.
    #[cfg(target_os = "macos")]
    #[test]
    fn file_6_1_a_document_is_watched_however_its_accents_are_written() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(dir.path().join("cafe\u{301}.md"), "a").expect("write");
        let (_watcher, receiver) = watched(&dir.path().join("caf\u{e9}.md"));
        fs::write(dir.path().join("cafe\u{301}.md"), "b").expect("write");
        assert_eq!(receiver.recv_timeout(WAIT), Ok(true));
    }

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

    /// A document `a.md` in `docs/inner`, in a temporary folder, watched.
    fn nested() -> (tempfile::TempDir, PathBuf, FileWatcher, Receiver<bool>) {
        let dir = tempfile::tempdir().expect("dir");
        let inner = dir.path().join("docs").join("inner");
        fs::create_dir_all(&inner).expect("create");
        let path = inner.join("a.md");
        fs::write(&path, "one").expect("write");
        let (watcher, changes) = watched(&path);
        (dir, path, watcher, changes)
    }

    #[test]
    fn file_6_3_reports_its_folder_renamed_and_put_back_and_then_its_saves() {
        let (dir, path, _watcher, changes) = nested();
        let inner = dir.path().join("docs").join("inner");
        let moved = dir.path().join("docs").join("moved");
        fs::rename(&inner, &moved).expect("rename");
        assert!(!settled(&changes));
        fs::rename(&moved, &inner).expect("rename back");
        assert!(settled(&changes));
        fs::write(&path, "two").expect("write");
        assert!(settled(&changes));
    }

    #[test]
    fn file_6_3_reports_its_folder_deleted_and_made_again_and_then_its_saves() {
        let (dir, path, _watcher, changes) = nested();
        let inner = dir.path().join("docs").join("inner");
        fs::remove_dir_all(&inner).expect("delete");
        assert!(!settled(&changes));
        fs::create_dir(&inner).expect("create");
        fs::write(&path, "back").expect("write");
        assert!(settled(&changes));
        fs::write(&path, "again").expect("write");
        assert!(settled(&changes));
    }

    #[test]
    fn file_6_3_reports_a_folder_further_up_moved() {
        let (dir, _path, _watcher, changes) = nested();
        fs::rename(dir.path().join("docs"), dir.path().join("elsewhere")).expect("rename");
        assert!(!settled(&changes));
    }

    #[test]
    fn ignores_changes_beside_the_folders_above() {
        let (dir, _path, _watcher, changes) = nested();
        fs::write(dir.path().join("docs").join("b.md"), "other").expect("write");
        fs::create_dir(dir.path().join("docs").join("new")).expect("create");
        fs::write(dir.path().join("docs").join("inner").join("c.md"), "other").expect("write");
        assert!(changes.recv_timeout(Duration::from_millis(800)).is_err());
    }

    #[test]
    fn file_6_6_checks_a_document_it_cannot_watch() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (sender, changes) = channel();
        let _poller = poll_name(
            path.clone(),
            is_file,
            Arc::new(move |exists| {
                let _ = sender.send(exists);
            }),
        );
        fs::write(&path, "two, longer").expect("write");
        assert!(changes.recv_timeout(POLL_EVERY * 3).expect("a change"));
        fs::remove_file(&path).expect("delete");
        assert!(!changes.recv_timeout(POLL_EVERY * 3).expect("a change"));
    }

    /// Only on Windows can no folder above be there: a drive that went away takes its root with it.
    #[cfg(windows)]
    #[test]
    fn file_6_3_with_no_folder_left_to_watch_it_waits_for_one_to_come_back() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("a.md");
        fs::write(&path, "one").expect("write");
        let (sender, changes) = channel();
        let watcher = watch_chain(
            Target::new(&path).expect("a target"),
            is_file,
            Arc::new(move |exists| {
                let _ = sender.send(exists);
            }),
        )
        .expect("watch");
        let missing = ('D'..='Z')
            .rev()
            .map(|letter| PathBuf::from(format!("{letter}:\\")))
            .find(|root| !root.exists())
            .expect("a drive letter not in use");
        let real = watcher._chain.lock().expect("the chain").target.clone();
        {
            // As if the document's drive went away.
            let mut chain = watcher._chain.lock().expect("the chain");
            chain.target.path = missing.join("docs").join("a.md");
            chain.target.folders = vec![missing.join("docs"), missing.clone()];
            assert!(!chain.rearm(), "nothing to watch");
            assert!(chain.waiting.is_some());
        }
        // And came back.
        watcher._chain.lock().expect("the chain").target = real;
        fs::write(&path, "back").expect("write");
        assert!(changes.recv_timeout(POLL_EVERY * 3).expect("the document reported"));
        let chain = watcher._chain.lock().expect("the chain");
        assert!(chain.waiting.is_none());
        assert!(!chain.watched.is_empty());
    }

    #[test]
    fn a_watcher_that_missed_changes_or_failed_sets_up_again_and_reports() {
        use notify::event::Flag;
        use notify_debouncer_full::DebouncedEvent;
        let target = Target::new(Path::new("/docs/a.md")).expect("a target");
        let missed = DebouncedEvent::new(
            notify::Event::new(EventKind::Other).set_flag(Flag::Rescan),
            Instant::now(),
        );
        assert_eq!(what_changed(&target, &Ok(vec![missed])), Some(true));
        assert_eq!(
            what_changed(&target, &Err(vec![notify::Error::generic("the drive went away")])),
            Some(true)
        );
        let beside = DebouncedEvent::new(
            notify::Event::new(EventKind::Create(notify::event::CreateKind::Any)).add_path("/docs/b.md".into()),
            Instant::now(),
        );
        assert_eq!(what_changed(&target, &Ok(vec![beside])), None);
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
