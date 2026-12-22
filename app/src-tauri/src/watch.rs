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
//! - Elsewhere, every folder up to the root.
//!
//! On every system, while the document's folder isn't there, the nearest folder above it that is gets watched until
//! it comes back.
//!
//! A document that's a symbolic link is saved where it leads, so the folder of each file it leads to is watched the
//! same way, and the watching is set up again when a link is made to lead elsewhere. A link can come to lead to
//! another computer, so before anything it leads to is looked at, `may_reach` is asked (APP-5.2). One that may not be
//! reached counts as there, so the read that follows says why it can't be shown.
//!
//! A watcher that missed changes, or failed, sets its watching up again and reports whether the document is there.
//! With no folder on the way left to watch, as when the document's drive goes away, it checks every [`POLL_EVERY`]
//! for one to come back.
//! Where the system can't watch the document's folder, the document is checked every [`POLL_EVERY`] instead
//! (FILE-6.6), and so is a drive or share that's the open folder, which has no folder above it to watch.

use crate::folder::POLL_EVERY;
#[cfg(windows)]
use crate::folder_lock::FolderLock;
use crate::paths::{is_gone, is_missing, normalize, volume_root};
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
/// change to it. `may_reach` says whether a path, its links followed, may be looked at (APP-5.2).
pub fn watch_file(
    path: &Path,
    may_reach: impl Fn(&Path) -> bool + Send + Sync + 'static,
    on_change: impl Fn(bool) + Send + Sync + 'static,
) -> FileWatcher {
    watch_name(Subject {
        path: path.to_path_buf(),
        is_there: is_file,
        may_reach: Arc::new(may_reach),
        on_change: Arc::new(on_change),
    })
}

/// Starts watching for the open folder at `path` (absolute) being deleted, moved or put back, from the folders above
/// it, calling `on_change` with whether it's there after each change to it (FILE-6.5). A folder's own watcher can't
/// see that on every system: on Windows, a folder being watched can't even be deleted until its watching stops.
pub fn watch_folder_itself(
    path: &Path,
    may_reach: impl Fn(&Path) -> bool + Send + Sync + 'static,
    on_change: impl Fn(bool) + Send + Sync + 'static,
) -> FileWatcher {
    watch_name(Subject {
        path: path.to_path_buf(),
        is_there: is_folder,
        may_reach: Arc::new(may_reach),
        on_change: Arc::new(on_change),
    })
}

/// Watches the folders above the subject's path for changes to it and to the folders on its way, or checks it every
/// [`POLL_EVERY`] where the system can't watch the folder it's in, or it's in none.
fn watch_name(subject: Subject) -> FileWatcher {
    let watching: Box<dyn Send> = match watch_chain(subject.clone()) {
        Ok(chain) => Box::new(chain),
        Err(_) => Box::new(poll_name(subject)),
    };
    FileWatcher { _watching: watching }
}

/// What's watched, and who's told of its changes.
#[derive(Clone)]
struct Subject {
    path: PathBuf,
    is_there: fn(&Path) -> bool,
    may_reach: Arc<dyn Fn(&Path) -> bool + Send + Sync>,
    on_change: Arc<dyn Fn(bool) + Send + Sync>,
}

impl Subject {
    /// Whether it's there. One that may not be reached counts as there, unreached.
    fn is_there(&self) -> bool {
        !(self.may_reach)(&self.path) || (self.is_there)(&self.path)
    }

    fn report(&self) {
        (self.on_change)(self.is_there());
    }

    /// Whether a folder is there to watch.
    fn has_folder(&self, folder: &Path) -> bool {
        (self.may_reach)(folder) && folder.is_dir()
    }
}

/// How many links are followed from one path, as many as any system follows.
const MOST_LINKS: usize = 64;

/// Where the watched path is: its own spot, and, if it's a link, that of each path it leads to.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Target {
    spots: Vec<Spot>,
}

/// One path, and the folders that are watched for it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Spot {
    path: PathBuf,
    /// The path as the system names it, where that differs, since some systems report changes there: on the Mac,
    /// FSEvents reports `/private/var/…` for a document opened as `/var/…`.
    real: Option<PathBuf>,
    /// The folders watched, nearest first: the one the path is in, then those above it that the system needs.
    folders: Vec<PathBuf>,
}

impl Spot {
    fn new(path: &Path, may_reach: &dyn Fn(&Path) -> bool) -> Result<Spot, notify::Error> {
        let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(notify::Error::generic("a path at the top of a drive has no folder"));
        };
        let folders: Vec<PathBuf> = if cfg!(target_os = "macos") {
            vec![folder.to_path_buf()]
        } else if cfg!(windows) {
            folder.ancestors().take(2).map(Path::to_path_buf).collect()
        } else {
            folder.ancestors().map(Path::to_path_buf).collect()
        };
        Ok(Spot {
            path: path.to_path_buf(),
            real: may_reach(folder)
                .then(|| folder.canonicalize().ok())
                .flatten()
                .map(|real| real.join(name))
                .filter(|real| real != path),
            folders,
        })
    }
}

impl Target {
    fn new(path: &Path, may_reach: &dyn Fn(&Path) -> bool) -> Result<Target, notify::Error> {
        let mut spots = vec![Spot::new(path, may_reach)?];
        // Asked for the whole path, so it answers for everywhere its links lead.
        if may_reach(path) {
            let mut at = path.to_path_buf();
            while spots.len() < MOST_LINKS
                && let Ok(target) = std::fs::read_link(&at)
            {
                at = led_to(&at, &target);
                if spots.iter().any(|spot| spot.path == at) {
                    break;
                }
                spots.push(Spot::new(&at, may_reach)?);
            }
        }
        Ok(Target { spots })
    }

    /// Where a path the system reported is, from the watched path's point of view.
    fn place(&self, changed: &Path) -> Place {
        self.spots
            .iter()
            .flat_map(|spot| [Some(&spot.path), spot.real.as_ref()])
            .flatten()
            .map(|path| place(changed, path))
            .max()
            .unwrap_or(Place::Elsewhere)
    }
}

/// The path the link at `link` leads to, given what it holds. Windows folds `..` away by the text, and the others go
/// up from wherever the links before it led.
fn led_to(link: &Path, target: &Path) -> PathBuf {
    let path = link.parent().unwrap_or(link).join(target);
    if !cfg!(windows)
        && let (Some(folder), Some(name)) = (path.parent(), path.file_name())
        && let Ok(folder) = folder.canonicalize()
    {
        return folder.join(name);
    }
    normalize(&path)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Place {
    Elsewhere,
    /// A folder on the way to the watched path, or to one it leads to.
    Above,
    /// The watched path, or one it leads to.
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
    subject: Subject,
    /// While no folder on the way to the path, or to one it leads to, can be watched, as when its drive went away, a
    /// check every [`POLL_EVERY`] for one to come back.
    waiting: Option<Poller>,
}

impl Chain {
    /// Watches the folders on the way to the path, and to where it leads, that are there now, from scratch, since a folder deleted and made
    /// again has lost its watching. While the path's own folder isn't there, the nearest folder above it that is gets
    /// watched too, so the folder coming back is seen wherever the system stopped watching. With none to watch
    /// for the path or for one it leads to, it checks every [`POLL_EVERY`] for one, and watches again once there is. Says
    /// whether each has one watched.
    fn rearm(&mut self) -> bool {
        if self.debouncer.is_none() {
            return false;
        }
        self.stop_watching();
        #[cfg(windows)]
        {
            self.resting = false;
        }
        if let Ok(target) = Target::new(&self.subject.path, &*self.subject.may_reach) {
            self.target = target;
        }
        let subject = self.subject.clone();
        let mut wanted: Vec<PathBuf> = Vec::new();
        for spot in &self.target.spots {
            wanted.extend(spot.folders.iter().cloned());
            if let Some(own) = spot.folders.first()
                && !subject.has_folder(own)
                && let Some(nearest) = own.ancestors().find(|folder| subject.has_folder(folder))
            {
                wanted.push(nearest.to_path_buf());
            }
        }
        for folder in wanted {
            if subject.has_folder(&folder) {
                let _ = self.watch(&folder);
            }
        }
        let all = !self.target.spots.iter().any(|spot| self.is_unwatched(spot));
        if all {
            self.waiting = None;
        } else if self.waiting.is_none() {
            self.waiting = Some(self.wait_for_a_folder());
        }
        all
    }

    /// Whether no folder on the way to a spot is watched, as when it's on a drive that went away. A link on this drive
    /// can lead to one, so the others may still be watched.
    fn is_unwatched(&self, spot: &Spot) -> bool {
        !self.watched.iter().any(|folder| spot.path.starts_with(folder))
    }

    /// Watches one folder, not what's inside its folders, unless it's watched already.
    fn watch(&mut self, folder: &Path) -> Result<(), notify::Error> {
        if self.watched.iter().any(|watched| watched == folder) {
            return Ok(());
        }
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
        let subject = {
            let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
            if !chain.resting {
                return;
            }
            chain.rearm();
            chain.subject.clone()
        };
        subject.report();
    }

    /// Checks every [`POLL_EVERY`] for a folder on the way to be there again, then watches again and reports whether
    /// the path is there.
    fn wait_for_a_folder(&self) -> Poller {
        let me = self.me.clone();
        poll(POLL_EVERY, move |_| {
            let Some(chain) = me.upgrade() else { return };
            let subject = {
                let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
                // Watching again drops this check, which is let finish.
                let unwatched = chain.target.spots.iter().filter(|spot| chain.is_unwatched(spot));
                let mut folders = unwatched.flat_map(|spot| &spot.folders);
                if !folders.any(|folder| chain.subject.has_folder(folder)) || !chain.rearm() {
                    return;
                }
                chain.subject.clone()
            };
            subject.report();
        })
    }
}

/// The chain's watcher, which stops when this is dropped.
struct ChainWatcher {
    _chain: Arc<Mutex<Chain>>,
}

fn watch_chain(subject: Subject) -> Result<ChainWatcher, notify::Error> {
    let target = Target::new(&subject.path, &*subject.may_reach)?;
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
            subject: subject.clone(),
            waiting: None,
        })
    });
    let weak: Weak<Mutex<Chain>> = Arc::downgrade(&chain);
    let debouncer = new_debouncer_opt::<_, RecommendedWatcher, NoCache>(
        Config::default().with_timeout(DEBOUNCE),
        move |result: DebounceEventResult| {
            let Some(chain) = weak.upgrade() else { return };
            let target = chain.lock().unwrap_or_else(PoisonError::into_inner).target.clone();
            let Some(rearm) = what_changed(&target, &result) else {
                return;
            };
            // A link may lead elsewhere now, and what it leads to is what's watched.
            let moved = || Target::new(&subject.path, &*subject.may_reach).is_ok_and(|now| now != target);
            if rearm || moved() {
                chain.lock().unwrap_or_else(PoisonError::into_inner).rearm();
            }
            subject.report();
        },
        NoCache::new(),
    )?;
    {
        let mut chain = chain.lock().unwrap_or_else(PoisonError::into_inner);
        chain.debouncer = Some(debouncer);
        // The folder of the document, and of each file it leads to, must be watched. Those above are watched where they
        // can be.
        for spot in &target.spots {
            for (above, folder) in spot.folders.iter().enumerate() {
                let watched = chain.watch(folder);
                if above == 0 {
                    watched?;
                }
            }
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

/// Checks the path every [`POLL_EVERY`], reporting when it's come, gone, or its size or time changed.
fn poll_name(subject: Subject) -> Poller {
    let look = |subject: &Subject| -> (bool, Option<(u64, Option<SystemTime>)>) {
        let there = subject.is_there();
        let meta = (subject.may_reach)(&subject.path).then(|| subject.path.metadata().ok());
        (there, meta.flatten().map(|meta| (meta.len(), meta.modified().ok())))
    };
    let mut last = look(&subject);
    poll(POLL_EVERY, move |stop| {
        let now = look(&subject);
        if now != last && !stop.load(Ordering::Relaxed) {
            last = now;
            (subject.on_change)(now.0);
        }
    })
}

/// Whether the document is there. One that can't be looked at just now (locked, say, or on a drive that went away)
/// counts as there, so the read that follows retries it and says why it can't be read (VIEW-7.5, HOME-3.2), rather
/// than calling it deleted.
fn is_file(path: &Path) -> bool {
    match path.metadata() {
        Ok(meta) => meta.is_file(),
        Err(error) => !is_missing(path, &error),
    }
}

/// Whether the folder is there. One that can't be looked at just now counts as there, unless its drive or share went
/// away, which takes it along (FILE-6.5). A drive or share itself is there only if it answers, since Windows has many
/// ways to say that one doesn't.
pub fn is_folder(path: &Path) -> bool {
    match path.metadata() {
        Ok(meta) => meta.is_dir(),
        Err(error) => path.parent().is_some() && !is_gone(&error) && volume_root(path).is_none_or(|root| root.is_dir()),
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
    use std::sync::mpsc::{Receiver, Sender, channel};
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
        let watcher = watch_file(
            path,
            |_| true,
            move |exists| {
                let _ = sender.send(exists);
            },
        );
        // Some watchers take a moment to start reporting, and FSEvents on the Mac also reports changes made just
        // before the watching began, such as writing the test's file. Those are let through and dropped first.
        thread::sleep(Duration::from_millis(200));
        while receiver.recv_timeout(Duration::from_millis(500)).is_ok() {}
        (watcher, receiver)
    }

    /// What a watcher of `path` watches, telling `sender`.
    fn subject(path: &Path, is_there: fn(&Path) -> bool, sender: Sender<bool>) -> Subject {
        Subject {
            path: path.to_path_buf(),
            is_there,
            may_reach: Arc::new(|_| true),
            on_change: Arc::new(move |exists| {
                let _ = sender.send(exists);
            }),
        }
    }

    /// Makes `link` a symbolic link to the file `target`.
    fn link_file(target: &Path, link: &Path) {
        #[cfg(windows)]
        std::os::windows::fs::symlink_file(target, link).expect("link");
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, link).expect("link");
    }

    /// Two folders, `docs` with a link `a.md` in it, and `real` with `one.md` and `two.md`.
    fn linked(target: &str) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("dir");
        fs::create_dir(dir.path().join("docs")).expect("create");
        fs::create_dir(dir.path().join("real")).expect("create");
        fs::write(dir.path().join("real/one.md"), "one").expect("write");
        fs::write(dir.path().join("real/two.md"), "two").expect("write");
        let link = dir.path().join("docs").join("a.md");
        link_file(&Path::new("..").join("real").join(target), &link);
        (dir, link)
    }

    #[test]
    fn file_6_1_a_document_opened_through_a_link_reports_saves_where_it_leads() {
        let (dir, link) = linked("one.md");
        let one = dir.path().join("real").join("one.md");
        // A link to the link, beside the file as `AGENTS.md` often is.
        let again = dir.path().join("real").join("again.md");
        link_file(&link, &again);
        for path in [&link, &again] {
            let (_watcher, changes) = watched(path);
            fs::write(&one, "saved").expect("write");
            assert!(settled(&changes));
            fs::write(dir.path().join("real/two.md"), "beside").expect("write");
            assert!(changes.recv_timeout(Duration::from_millis(800)).is_err());
            fs::remove_file(&one).expect("delete");
            assert!(!settled(&changes));
            fs::write(&one, "back").expect("write");
            assert!(settled(&changes));
        }
    }

    /// The link's folder and the file's are one, which the two can name differently, and its name changes with what's
    /// there.
    #[test]
    fn file_6_3_a_links_folder_deleted_and_made_again_is_followed() {
        let dir = tempfile::tempdir().expect("dir");
        let docs = dir.path().join("docs");
        let make = || {
            fs::create_dir(&docs).expect("create");
            fs::write(docs.join("real.md"), "text").expect("write");
            link_file(Path::new("real.md"), &docs.join("a.md"));
        };
        make();
        let (_watcher, changes) = watched(&docs.join("a.md"));
        fs::remove_dir_all(&docs).expect("delete");
        assert!(!settled(&changes));
        make();
        assert!(settled(&changes));
        fs::write(docs.join("real.md"), "saved").expect("write");
        assert!(settled(&changes));
    }

    /// Only on Windows can no folder on the way to where a link leads be there, while the link's own is.
    #[cfg(windows)]
    #[test]
    fn file_6_1_a_link_to_a_drive_that_went_away_waits_for_it() {
        let (_dir, link) = linked("one.md");
        let (sender, _changes) = channel();
        let watcher = watch_chain(subject(&link, is_file, sender)).expect("watch");
        fs::remove_file(&link).expect("delete");
        link_file(&crate::paths::tests::unreachable_path(), &link);
        let mut chain = watcher._chain.lock().expect("the chain");
        assert!(!chain.rearm(), "where it leads isn't watched");
        assert!(!chain.watched.is_empty(), "the link's own folder still is");
        assert!(chain.waiting.is_some());
    }

    #[test]
    fn file_6_1_a_link_made_to_lead_elsewhere_is_followed_there() {
        let (dir, link) = linked("one.md");
        let (_watcher, changes) = watched(&link);
        fs::remove_file(&link).expect("delete");
        link_file(&dir.path().join("real").join("two.md"), &link);
        assert!(settled(&changes));
        fs::write(dir.path().join("real/two.md"), "saved").expect("write");
        assert!(settled(&changes));
        fs::write(dir.path().join("real/one.md"), "no longer").expect("write");
        assert!(changes.recv_timeout(Duration::from_millis(800)).is_err());
    }

    /// What may not be reached is never looked at, so a file that's gone there still counts as there, and the read that
    /// follows is refused with the reason.
    #[test]
    fn app_5_2_a_link_that_may_no_longer_be_followed_isnt() {
        let (dir, link) = linked("one.md");
        let (sender, _changes) = channel();
        let real = dir.path().canonicalize().expect("real").join("real");
        let mut subject = subject(&link, is_file, sender);
        subject.may_reach = Arc::new(|_| false);
        fs::remove_dir_all(real).expect("delete");
        assert!(subject.is_there());
        let target = Target::new(&link, &*subject.may_reach).expect("a target");
        assert_eq!(target.spots.len(), 1, "only the link's own folder is watched");
        assert!(!subject.has_folder(dir.path()));
    }

    #[test]
    fn home_3_2_file_6_5_a_document_whose_drive_went_away_isnt_deleted_and_its_folder_is_gone() {
        let path = crate::paths::tests::unreachable_path();
        assert!(is_file(&path));
        assert!(!is_folder(path.parent().expect("a folder")));
        let dir = tempfile::tempdir().expect("dir");
        assert!(!is_file(&dir.path().join("gone.md")));
    }

    #[test]
    fn file_6_3_file_6_5_what_a_file_took_the_folder_of_is_gone() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(dir.path().join("docs"), "a file").expect("write");
        assert!(!is_file(&dir.path().join("docs").join("a.md")));
        assert!(!is_folder(&dir.path().join("docs").join("inner")));
    }

    /// A drive or share has no folder above it to watch.
    #[test]
    fn file_6_5_a_drive_opened_as_the_folder_is_checked() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path().ancestors().last().expect("a root");
        let (sender, _changes) = channel();
        assert!(watch_chain(subject(root, is_folder, sender)).is_err());
        assert!(is_folder(root));
        #[cfg(windows)]
        {
            let missing = crate::paths::volume_root(&crate::paths::tests::unreachable_path()).expect("a root");
            assert!(!is_folder(&missing));
        }
    }

    /// Where the system refuses to watch, what's checked is reported all the same.
    #[test]
    fn file_6_6_a_document_whose_folder_cant_be_watched_is_checked_instead() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("later").join("a.md");
        let (sender, changes) = channel();
        // No system watches a folder that isn't there.
        assert!(watch_chain(subject(&path, is_file, sender.clone())).is_err());
        let _watcher = watch_name(subject(&path, is_file, sender));
        fs::create_dir(dir.path().join("later")).expect("create");
        fs::write(&path, "one").expect("write");
        assert_eq!(changes.recv_timeout(POLL_EVERY * 3), Ok(true));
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
        let _watcher = watch_folder_itself(
            &folder,
            |_| true,
            move |exists| {
                let _ = sender.send(exists);
            },
        );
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
        let _poller = poll_name(subject(&path, is_file, sender));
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
        let watcher = watch_chain(subject(&path, is_file, sender)).expect("watch");
        let missing = ('D'..='Z')
            .rev()
            .map(|letter| PathBuf::from(format!("{letter}:\\")))
            .find(|root| !root.exists())
            .expect("a drive letter not in use");
        let real = watcher._chain.lock().expect("the chain").target.clone();
        {
            // As if the document's drive went away.
            let mut chain = watcher._chain.lock().expect("the chain");
            chain.subject.path = missing.join("docs").join("a.md");
            assert!(!chain.rearm(), "nothing to watch");
            assert!(chain.waiting.is_some());
        }
        // And came back.
        {
            let mut chain = watcher._chain.lock().expect("the chain");
            chain.subject.path = path.clone();
            chain.target = real;
        }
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
        let target = Target::new(Path::new("/docs/a.md"), &|_| true).expect("a target");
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
