//! The open folder (FILE-4, FILE-5, FILE-6.2): walking it for its documents, and watching it for changes.
//!
//! The walk runs off the window's thread and hands over what it finds in batches, so the tree fills in as it goes
//! (FILE-5.1). It skips `.git`, `.claude` and `node_modules` (TREE-1.3), folders it can't read and links (FILE-5.5),
//! and keeps only documents. It can be stopped (FILE-5.2), and stops by itself after visiting [`FOLDER_LIMIT`]
//! folders (FILE-5.4).
//!
//! The watcher is one recursive watcher on the folder. Each change is reported by whether its path is there now: a
//! document there is added, a folder that arrived there (created, or moved or renamed in) is walked for its
//! documents, and anything not there is removed, with whatever was under it. So a rename is one path gone and one
//! new (FILE-6.4). A watcher that missed changes, as Windows' does in a burst such as a `git checkout`, says so, and the
//! folder is walked again. One that failed, which on Windows ends the watching, is started again first. Where the system can't watch the folder, it's walked every
//! [`POLL_EVERY`] instead, and what it holds compared with what it held (FILE-6.6).

use crate::document::is_markdown;
#[cfg(windows)]
use crate::folder_lock::FolderLock;
use crate::paths::is_gone;
use crate::watch::{self, same_name};
use ignore::{WalkBuilder, WalkState};
use notify::event::ModifyKind;
use notify::{EventKind, RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{Config, DebounceEventResult, DebouncedEvent, Debouncer, NoCache, new_debouncer_opt};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::{OsStr, OsString};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError, Weak, mpsc};
use std::time::{Duration, Instant};

/// How many folders a walk visits before it stops by itself (FILE-5.4, owner, 2026-12-03).
pub const FOLDER_LIMIT: usize = 20_000;

/// How often a walk hands over what it has found.
const BATCH_EVERY: Duration = Duration::from_millis(100);

/// How long a burst of changes is gathered before it's reported.
const DEBOUNCE: Duration = Duration::from_millis(100);

/// How often a folder the system can't watch is checked for changes (FILE-6.6, owner, 2026-12-03).
pub const POLL_EVERY: Duration = Duration::from_secs(2);

/// A document found in the folder: its path, and the names from the folder down to it, its own last.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    pub path: PathBuf,
    pub parts: Vec<String>,
}

/// How a walk ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ScanEnd {
    /// It visited every folder.
    Complete,
    /// It was stopped (FILE-5.2).
    Stopped,
    /// It reached [`FOLDER_LIMIT`] (FILE-5.4).
    Limit,
}

/// The folders the tree never shows or walks into (TREE-1.3).
pub fn is_skipped(name: &OsStr) -> bool {
    [".git", ".claude", "node_modules"]
        .iter()
        .any(|skipped| same_name(name, OsStr::new(skipped)))
}

/// Walks the folder at `root` for its documents, calling `on_found` with each batch found and the count so far,
/// until it has visited every folder, `stop` is set, or it has visited `limit` folders. Returns how it ended and how
/// many documents it found.
///
/// The folders are walked on several threads at once, in no set order, and `on_found` is called on this one. Once
/// `limit` folders have been visited, no further folder is gone into, so the documents directly in the folders
/// visited are all found.
pub fn scan(root: &Path, stop: &AtomicBool, limit: usize, on_found: impl FnMut(Vec<Found>, usize)) -> (ScanEnd, usize) {
    scan_on(0, root, stop, limit, on_found)
}

/// [`scan`] on `threads` threads, or as many as the system suggests for 0. A folder that arrives while the open
/// folder is watched is walked on one, since it's usually small and a build can bring many at once.
fn scan_on(
    threads: usize,
    root: &Path,
    stop: &AtomicBool,
    limit: usize,
    mut on_found: impl FnMut(Vec<Found>, usize),
) -> (ScanEnd, usize) {
    let folders = AtomicUsize::new(0);
    let limited = AtomicBool::new(false);
    let stopped = AtomicBool::new(false);
    let (sender, receiver) = mpsc::channel::<Found>();
    let walk = WalkBuilder::new(root)
        // Hidden files, `.gitignore` and the like are all shown (TREE-1.3): only `is_skipped` leaves anything out.
        .standard_filters(false)
        // A link is never followed, to a folder or a file, so a walk can't loop or leave the folder (FILE-5.5). On
        // Windows a junction counts as a link.
        .follow_links(false)
        .filter_entry(|entry| entry.depth() == 0 || !is_skipped(entry.file_name()))
        .threads(threads)
        .build_parallel();
    let mut documents = 0;
    std::thread::scope(|scope| {
        let (folders, limited, stopped) = (&folders, &limited, &stopped);
        scope.spawn(move || {
            walk.run(|| {
                let sender = sender.clone();
                Box::new(move |entry| {
                    if stop.load(Ordering::Relaxed) {
                        stopped.store(true, Ordering::Relaxed);
                        return WalkState::Quit;
                    }
                    // A folder that can't be read is skipped without a word (FILE-5.5).
                    let Ok(entry) = entry else {
                        return WalkState::Continue;
                    };
                    let Some(kind) = entry.file_type() else {
                        return WalkState::Continue;
                    };
                    if kind.is_dir() {
                        if folders.fetch_add(1, Ordering::Relaxed) >= limit {
                            limited.store(true, Ordering::Relaxed);
                            return WalkState::Skip;
                        }
                    } else if kind.is_file()
                        && is_markdown(entry.path())
                        && let Some(found) = found(root, entry.path())
                        && sender.send(found).is_err()
                    {
                        return WalkState::Quit;
                    }
                    WalkState::Continue
                })
            });
            // Every visitor's sender is gone once the walk ends, so the last one goes here and the receiving ends.
            drop(sender);
        });
        let mut batch = Vec::new();
        let mut handed = Instant::now();
        loop {
            let wait = if batch.is_empty() {
                BATCH_EVERY
            } else {
                BATCH_EVERY.saturating_sub(handed.elapsed())
            };
            match receiver.recv_timeout(wait) {
                Ok(found) => {
                    batch.push(found);
                    documents += 1;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
            if !batch.is_empty() && handed.elapsed() >= BATCH_EVERY {
                on_found(std::mem::take(&mut batch), documents);
                handed = Instant::now();
            }
        }
        if !batch.is_empty() {
            on_found(batch, documents);
        }
    });
    let end = if stopped.load(Ordering::Relaxed) {
        ScanEnd::Stopped
    } else if limited.load(Ordering::Relaxed) {
        ScanEnd::Limit
    } else {
        ScanEnd::Complete
    };
    (end, documents)
}

/// `path` as found in the folder at `root`, or nothing if its path isn't valid Unicode, which the window can't be
/// sent or name back. Such a document is left out of the tree.
fn found(root: &Path, path: &Path) -> Option<Found> {
    path.to_str()?;
    Some(Found {
        path: path.to_path_buf(),
        parts: parts(root, path)?,
    })
}

/// The names from `root` down to `path`, or nothing if it isn't inside `root`. Names are compared as the system
/// compares them (`watch::same_name`), so a folder opened in another case than the disk's still matches.
fn parts(root: &Path, path: &Path) -> Option<Vec<String>> {
    let mut inside = path.components();
    for component in root.components() {
        if !same_name(component.as_os_str(), inside.next()?.as_os_str()) {
            return None;
        }
    }
    let parts: Vec<String> = inside
        .map(|component| match component {
            Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Option<_>>()?;
    (!parts.is_empty()).then_some(parts)
}

/// The open folder as it was given, and as the system names it, since some systems report changes at the folder's
/// real path: on the Mac, FSEvents reports `/private/var/…` for a folder opened as `/var/…`, and the real path of
/// any folder opened through a link.
pub struct Root {
    given: PathBuf,
    real: Option<PathBuf>,
}

impl Root {
    pub fn new(path: &Path) -> Root {
        Root {
            given: path.to_path_buf(),
            real: path.canonicalize().ok().filter(|real| real != path),
        }
    }

    /// The names from the folder down to a path the system reported, at the folder as given or at its real path.
    fn parts(&self, path: &Path) -> Option<Vec<String>> {
        parts(&self.given, path).or_else(|| parts(self.real.as_deref()?, path))
    }

    /// Whether a path the system reported is the folder itself.
    fn is_itself(&self, path: &Path) -> bool {
        same_path(path, &self.given) || self.real.as_deref().is_some_and(|real| same_path(path, real))
    }

    /// A document found at a path the system reported, with its path under the folder as given, so it's the path
    /// the window opens and compares its tabs with.
    fn found(&self, path: &Path) -> Option<Found> {
        path.to_str()?;
        let parts = self.parts(path)?;
        Some(Found {
            path: parts.iter().fold(self.given.clone(), |path, name| path.join(name)),
            parts,
        })
    }
}

/// What changed in the folder: documents added, and paths removed, by their names from the folder down. A path
/// removed may have been a folder, whose documents go with it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Changes {
    pub added: Vec<Found>,
    pub removed: Vec<Vec<String>>,
}

impl Changes {
    pub fn is_empty(&self) -> bool {
        self.added.is_empty() && self.removed.is_empty()
    }
}

/// The documents the open folder is known to hold, by their names from the folder down: what its walk found and its
/// watcher reported. The watcher checks them against the disk wherever something changes, since a system can lose
/// half of a rename: the Mac's FSEvents sometimes reports a rename's new name and not its old one (FILE-6.4).
///
/// It also knows whether the walk reached every folder, since only then is a folder that's checked every
/// [`POLL_EVERY`] checked at all (FILE-6.6).
#[derive(Debug, Default)]
pub struct Known {
    documents: Mutex<BTreeSet<Vec<String>>>,
    complete: AtomicBool,
}

impl Known {
    /// Notes documents the walk found.
    pub fn add(&self, found: &[Found]) {
        let mut known = self.lock();
        known.extend(found.iter().map(|found| found.parts.clone()));
    }

    /// Notes how the walk ended. Only a walk that reached every folder lets the folder be checked every
    /// [`POLL_EVERY`]: one that was stopped is kept as it is (FILE-5.2), and one cut short by [`FOLDER_LIMIT`] would
    /// be walked to the limit again and again for nothing (FILE-5.4).
    pub fn walked(&self, end: ScanEnd) {
        self.complete.store(end == ScanEnd::Complete, Ordering::Relaxed);
    }

    fn is_complete(&self) -> bool {
        self.complete.load(Ordering::Relaxed)
    }

    /// Notes that the folder holds just these documents, now that a check walked all of it, and says what that
    /// changed.
    fn replace(&self, found: Vec<Found>) -> Changes {
        let mut known = self.lock();
        let now: BTreeSet<Vec<String>> = found.iter().map(|found| found.parts.clone()).collect();
        let removed = known.difference(&now).cloned().collect();
        let added = found
            .into_iter()
            .filter(|found| !known.contains(&found.parts))
            .collect();
        *known = now;
        Changes { added, removed }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, BTreeSet<Vec<String>>> {
        self.documents.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Notes what changed, and adds to it what's known to be directly in `touched`, the folders something changed in,
    /// and is no longer there: a document, or a folder with everything known under it, which a rename reported by its
    /// new name alone leaves behind. A document is there only while it's a file, and a folder while it's a folder, so
    /// one whose place something else took is gone, a link included (FILE-5.5).
    fn settle(&self, root: &Root, touched: &BTreeSet<Vec<String>>, changes: &mut Changes, listed: &mut Listed) {
        let mut known = self.lock();
        for removed in &changes.removed {
            known.retain(|parts| !parts.starts_with(removed));
        }
        // Each document or folder directly in a touched folder that something known is or is under, and whether it's a
        // folder.
        let inside: BTreeSet<(Vec<String>, bool)> = touched
            .iter()
            .flat_map(|folder| {
                known
                    .range(folder.clone()..)
                    .take_while(move |parts| parts.starts_with(folder))
                    .filter(move |parts| parts.len() > folder.len())
                    .map(move |parts| (parts[..=folder.len()].to_vec(), parts.len() > folder.len() + 1))
            })
            .collect();
        let mut gone: Vec<Vec<String>> = Vec::new();
        for (parts, folder) in inside {
            // A folder already gone takes what's under it, which comes after it in order.
            if gone.iter().any(|above| parts.starts_with(above)) {
                continue;
            }
            let path = parts.iter().fold(root.given.clone(), |path, name| path.join(name));
            let there = match here(&path, parts.len(), listed) {
                Ok(meta) if folder => meta.is_dir(),
                Ok(meta) => meta.is_file(),
                // Something there that can't be looked at just now is left as it was.
                Err(error) => !is_gone(&error),
            };
            if !there {
                gone.push(parts);
            }
        }
        for parts in gone {
            known.retain(|known| !known.starts_with(&parts));
            changes.removed.push(parts);
        }
        // Last, since a document added can be in a folder that took the place of a document gone, of the same name.
        known.extend(changes.added.iter().map(|found| found.parts.clone()));
    }
}

/// The names in each folder listed so far, for [`here`], so a burst of changes in one folder lists it once. `None`
/// for a folder that couldn't be listed.
type Listed = BTreeMap<PathBuf, Option<BTreeSet<OsString>>>;

/// What's at a path the system reported, `depth` names below the open folder, which is there only if each of those
/// names is there as written. Windows and the Mac find a name in any case, so after a rename that changes only case,
/// the old name would still look as if it were there, and so would anything under a folder's old name (TREE-1.5).
/// A name on the way that's a link leads out of the folder, so nothing is there either (FILE-5.5). The open folder's
/// own path isn't checked, so a folder opened in another case than the disk's, or through a link, still works.
fn here(path: &Path, depth: usize, listed: &mut Listed) -> std::io::Result<std::fs::Metadata> {
    let meta = path.symlink_metadata()?;
    for folder in path.ancestors().take(depth).skip(1) {
        if !folder.symlink_metadata()?.is_dir() {
            return Err(std::io::ErrorKind::NotFound.into());
        }
    }
    if cfg!(any(target_os = "windows", target_os = "macos")) {
        for inside in path.ancestors().take(depth) {
            let (Some(parent), Some(name)) = (inside.parent(), inside.file_name()) else {
                continue;
            };
            let names = listed.entry(parent.to_path_buf()).or_insert_with(|| {
                std::fs::read_dir(parent)
                    .ok()
                    .map(|entries| entries.filter_map(|entry| Some(entry.ok()?.file_name())).collect())
            });
            // A folder that can't be listed just now leaves the name as the system found it.
            if names.as_ref().is_some_and(|names| !names.contains(name)) {
                return Err(std::io::ErrorKind::NotFound.into());
            }
        }
    }
    Ok(meta)
}

/// What the changes to these paths in the folder amount to, by what's at each path now. Each path comes with whether
/// its change can bring a folder there (created, moved or renamed in), which is walked for its documents; a folder
/// whose contents merely changed isn't, since the change inside it is reported on its own. A folder inside one walked
/// in the same batch isn't walked again. `closed` stops the walks, when the folder is closed or replaced. What's
/// `known` to be directly in a folder something changed in, and is no longer there, is removed too.
pub fn changes(
    root: &Root,
    paths: impl IntoIterator<Item = (PathBuf, bool)>,
    closed: &AtomicBool,
    known: &Known,
) -> Changes {
    let mut result = Changes::default();
    let mut arrived: BTreeMap<PathBuf, bool> = BTreeMap::new();
    for (path, arrives) in paths {
        *arrived.entry(path).or_default() |= arrives;
    }
    // The folders something changed in: each path's own folder, and the path itself if it's one.
    let mut touched: BTreeSet<Vec<String>> = BTreeSet::new();
    for path in arrived.keys() {
        if let Some(mut names) = root.parts(path) {
            if path.is_dir() {
                touched.insert(names.clone());
            }
            names.pop();
            touched.insert(names);
        }
    }
    let mut walked: Vec<PathBuf> = Vec::new();
    let mut listed = Listed::new();
    for (path, arrives) in arrived {
        if closed.load(Ordering::Relaxed) {
            break;
        }
        let Some(names) = root.parts(&path) else { continue };
        if names.iter().any(|name| is_skipped(OsStr::new(name))) {
            continue;
        }
        if walked.iter().any(|folder| path.starts_with(folder)) {
            continue;
        }
        match here(&path, names.len(), &mut listed) {
            Ok(meta) if meta.is_dir() => {
                if !arrives {
                    continue;
                }
                // A folder moved or copied in: its documents are added. One with too many folders is cut short, as
                // a walk is.
                scan_on(1, &path, closed, FOLDER_LIMIT, |batch, _| {
                    result
                        .added
                        .extend(batch.into_iter().filter_map(|inside| root.found(&inside.path)));
                });
                walked.push(path);
            }
            Ok(meta) if meta.is_file() => {
                if is_markdown(&path)
                    && let Some(found) = root.found(&path)
                {
                    result.added.push(found);
                }
            }
            Ok(_) => {}
            Err(error) if is_gone(&error) => result.removed.push(names),
            // Something there that can't be looked at just now is left as it was.
            Err(_) => {}
        }
    }
    touched.retain(|folder| !folder.iter().any(|name| is_skipped(OsStr::new(name))));
    if !closed.load(Ordering::Relaxed) {
        known.settle(root, &touched, &mut result, &mut listed);
    }
    result
}

/// Whether a change can bring a folder to its path: a create, a move or rename, or one the system can't say more
/// about.
fn can_arrive(kind: &EventKind) -> bool {
    matches!(
        kind,
        EventKind::Create(_) | EventKind::Modify(ModifyKind::Name(_)) | EventKind::Any | EventKind::Other
    )
}

/// Whether a path, its links followed, may be looked at (APP-5.2).
type MayReach = Arc<dyn Fn(&Path) -> bool + Send + Sync>;

/// What the open folder's watcher reports.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Report {
    /// Something changed in the folder.
    Changed(Changes),
    /// The watcher missed changes, or failed and was started again, so what it holds is known only by walking it again.
    Missed,
}

/// The open folder being watched. Dropping it stops the watching.
pub struct FolderWatcher {
    _watching: Box<dyn Send>,
    /// Whether the system couldn't watch the folder, so it's checked every [`POLL_EVERY`] (FILE-6.6).
    pub polling: bool,
}

/// Starts watching the folder at `root`, calling `on_report` with what changed in it. Where the system can't watch
/// it, it's checked every [`POLL_EVERY`] instead (FILE-6.6). `closed` stops a walk of a folder moved in, so closing
/// the folder never waits on one. `may_reach` says whether the folder, its links followed, may be looked at (APP-5.2),
/// since another can come to be in its place.
pub fn watch_folder(
    root: &Path,
    may_reach: impl Fn(&Path) -> bool + Send + Sync + 'static,
    closed: Arc<AtomicBool>,
    known: Arc<Known>,
    on_report: impl Fn(Report) + Send + Sync + 'static,
) -> FolderWatcher {
    let may_reach: MayReach = Arc::new(may_reach);
    let on_report: Arc<dyn Fn(Report) + Send + Sync> = Arc::new(on_report);
    match watch_tree(
        root,
        may_reach.clone(),
        closed.clone(),
        known.clone(),
        on_report.clone(),
    ) {
        Ok(watching) => FolderWatcher {
            _watching: Box::new(watching),
            polling: false,
        },
        Err(_) => poll_folder(root, may_reach, closed, known, on_report),
    }
}

/// Watches the folder at `root` by walking it every [`POLL_EVERY`] (FILE-6.6), as the first walk does: skipping what
/// it skips, following no links, and stopping when the folder is closed. It waits for the first walk to reach every
/// folder ([`Known::walked`]), so it never walks beside it, nor after a **Stop**. A walk that reaches
/// [`FOLDER_LIMIT`] reports nothing, since which folders it reached differs from one walk to the next, and ends the
/// checking. A folder that can't be read just then reports nothing either, rather than looking empty.
fn poll_folder(
    root: &Path,
    may_reach: MayReach,
    closed: Arc<AtomicBool>,
    known: Arc<Known>,
    on_report: Arc<dyn Fn(Report) + Send + Sync>,
) -> FolderWatcher {
    let root = root.to_path_buf();
    let poller = watch::poll(POLL_EVERY, move |stop| {
        if !known.is_complete() || !may_reach(&root) || std::fs::read_dir(&root).is_err() {
            return;
        }
        let mut found = Vec::new();
        // On one thread, since it's done again and again, behind whatever the window is doing.
        let (end, _) = scan_on(1, &root, stop, FOLDER_LIMIT, |batch, _| found.extend(batch));
        if end == ScanEnd::Limit {
            known.walked(end);
        }
        if end != ScanEnd::Complete || closed.load(Ordering::Relaxed) || stop.load(Ordering::Relaxed) {
            return;
        }
        let changes = known.replace(found);
        if !changes.is_empty() {
            on_report(Report::Changed(changes));
        }
    });
    FolderWatcher {
        _watching: Box::new(poller),
        polling: true,
    }
}

/// Watches the folder at `root` and everything inside it.
fn watch_tree(
    root: &Path,
    may_reach: MayReach,
    closed: Arc<AtomicBool>,
    known: Arc<Known>,
    on_report: Arc<dyn Fn(Report) + Send + Sync>,
) -> Result<Arc<Mutex<Tree>>, notify::Error> {
    let tree = Arc::new_cyclic(|me| {
        Mutex::new(Tree {
            debouncer: None,
            root: root.to_path_buf(),
            may_reach: may_reach.clone(),
            #[cfg(windows)]
            lock: None,
            resting: false,
            me: me.clone(),
            closed: closed.clone(),
            on_report: on_report.clone(),
        })
    });
    let me = Arc::downgrade(&tree);
    let folder = Root::new(root);
    // No cache of file IDs is kept: it's only for pairing a rename's two names, which `changes` doesn't need since it
    // looks at each path on its own, and building it walks every file in the folder, skipped folders too, before
    // watching begins.
    let debouncer = new_debouncer_opt::<_, RecommendedWatcher, NoCache>(
        Config::default().with_timeout(DEBOUNCE),
        move |result: DebounceEventResult| {
            if may_have_ended(&folder, &result) {
                Tree::restart(&me);
            }
            if let Ok(events) = result
                && let Some(report) = report(&folder, events, &closed, &known)
                && !closed.load(Ordering::Relaxed)
            {
                on_report(report);
            }
        },
        NoCache::new(),
    )?;
    {
        let mut tree = tree.lock().unwrap_or_else(PoisonError::into_inner);
        tree.debouncer = Some(debouncer);
        tree.start()?;
    }
    Ok(tree)
}

/// The open folder's watcher, which is stopped and started again when it fails, and on Windows for a rename: there it
/// has a lock on the folder, so the folders above it can still be renamed (FILE-6.7, `folder_lock.rs`).
struct Tree {
    debouncer: Option<Debouncer<RecommendedWatcher, NoCache>>,
    root: PathBuf,
    may_reach: MayReach,
    #[cfg(windows)]
    lock: Option<FolderLock>,
    /// Whether the watching is stopped just now, until it's started again.
    resting: bool,
    /// Itself, for the lock to stop the watching and start it again.
    #[cfg_attr(not(windows), allow(dead_code))]
    me: Weak<Mutex<Tree>>,
    closed: Arc<AtomicBool>,
    on_report: Arc<dyn Fn(Report) + Send + Sync>,
}

impl Tree {
    fn start(&mut self) -> Result<(), notify::Error> {
        let Some(debouncer) = self.debouncer.as_mut() else {
            return Err(notify::Error::generic("the tree has its watcher"));
        };
        // The lock comes first, so a rename never finds the folder watched without one.
        #[cfg(windows)]
        let lock = {
            let (resting, rested) = (self.me.clone(), self.me.clone());
            FolderLock::new(
                &self.root,
                move || {
                    Tree::rest(&resting);
                },
                move || Tree::rested(&rested),
            )
        };
        debouncer.watch(&self.root, RecursiveMode::Recursive)?;
        #[cfg(windows)]
        {
            self.lock = lock.ok();
        }
        self.resting = false;
        Ok(())
    }

    /// Stops watching, for a rename that waits for it, or to start again. Says whether it did, or was stopped already.
    fn rest(me: &Weak<Mutex<Tree>>) -> bool {
        let Some(tree) = me.upgrade() else { return false };
        let mut tree = tree.lock().unwrap_or_else(PoisonError::into_inner);
        if tree.resting {
            return false;
        }
        tree.resting = true;
        let root = tree.root.clone();
        if let Some(debouncer) = tree.debouncer.as_mut() {
            let _ = debouncer.unwatch(&root);
        }
        #[cfg(windows)]
        {
            tree.lock = None;
        }
        true
    }

    /// Watches again after a rest, and says that changes were missed meanwhile. While the folder is gone, or can't be
    /// watched, it tries every [`POLL_EVERY`], until the folder is closed or opened anew. A rename and a failure can
    /// both come to wake it, so only the first does.
    fn rested(me: &Weak<Mutex<Tree>>) {
        while let Some(tree) = me.upgrade() {
            let (watching, on_report) = {
                let mut tree = tree.lock().unwrap_or_else(PoisonError::into_inner);
                if !tree.resting || tree.closed.load(Ordering::Relaxed) {
                    return;
                }
                let there = (tree.may_reach)(&tree.root) && tree.root.is_dir();
                (there && tree.start().is_ok(), tree.on_report.clone())
            };
            if watching {
                on_report(Report::Missed);
                return;
            }
            drop(tree);
            std::thread::sleep(POLL_EVERY);
        }
    }

    /// Stops watching and starts again, on a thread of its own, since that can take as long as the folder is gone.
    /// One stopped already is started again by what stopped it, which for a rename waits until that has finished.
    fn restart(me: &Weak<Mutex<Tree>>) {
        let me = me.clone();
        std::thread::spawn(move || {
            if Tree::rest(&me) {
                Tree::rested(&me);
            }
        });
    }
}

/// Whether the watching may have ended: on Windows it ends with an error, such as the folder's drive going away, and
/// when the folder itself is deleted, even if another is made in its place at once. The Mac's goes on by the folder's
/// path, whatever is there.
fn may_have_ended(folder: &Root, result: &DebounceEventResult) -> bool {
    match result {
        Err(_) => true,
        Ok(events) => {
            cfg!(windows)
                && events.iter().any(|event| {
                    matches!(event.kind, EventKind::Remove(_)) && event.paths.iter().any(|path| folder.is_itself(path))
                })
        }
    }
}

/// What a batch of events from the folder's watcher amounts to, if anything.
fn report(folder: &Root, events: Vec<DebouncedEvent>, closed: &AtomicBool, known: &Known) -> Option<Report> {
    // A burst of changes too many for the system to keep, which notify reports as a rescan with no paths.
    if events.iter().any(|event| event.need_rescan()) {
        return Some(Report::Missed);
    }
    // Some systems report reading a file as access, which isn't a change.
    let paths = events
        .into_iter()
        .filter(|event| !matches!(event.kind, EventKind::Access(_)))
        .flat_map(|event| {
            let arrives = can_arrive(&event.kind);
            event.event.paths.into_iter().map(move |path| (path, arrives))
        });
    let changed = changes(folder, paths, closed, known);
    (!changed.is_empty()).then_some(Report::Changed(changed))
}

/// Whether opening this folder asks first, as one that may hold a very large number of files: the root of a drive,
/// a share or a volume (on the Mac, `/` and `/Volumes/name`), `/Volumes` itself, which holds every volume, or the
/// user's home folder (FILE-5.3).
pub fn is_large(path: &Path, home: Option<&Path>) -> bool {
    path.parent().is_none()
        || crate::paths::volume_root(path).is_some_and(|root| same_path(path, &root))
        || (cfg!(target_os = "macos") && same_path(path, Path::new("/Volumes")))
        || home.is_some_and(|home| same_path(path, home))
}

/// Whether two paths name the same place, compared as the system compares names (`watch::same_name`).
pub fn same_path(a: &Path, b: &Path) -> bool {
    let a: Vec<_> = a.components().collect();
    let b: Vec<_> = b.components().collect();
    a.len() == b.len() && a.iter().zip(&b).all(|(a, b)| same_name(a.as_os_str(), b.as_os_str()))
}

/// Whether a path is a folder or something in it, by its names alone, compared as [`same_path`] does.
pub fn is_within(path: &Path, folder: &Path) -> bool {
    let mut path = path.components();
    folder.components().all(|name| {
        path.next()
            .is_some_and(|own| same_name(own.as_os_str(), name.as_os_str()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    use std::fs;
    use std::sync::mpsc::{Receiver, channel};
    use std::thread;

    fn write(root: &Path, relative: &str) {
        let path = root.join(relative);
        fs::create_dir_all(path.parent().expect("a parent")).expect("create");
        fs::write(path, "# x").expect("write");
    }

    /// What a walk of `root` finds, as sorted names from the folder down joined with `/`.
    fn walked(root: &Path, limit: usize) -> (ScanEnd, Vec<String>) {
        let mut all = Vec::new();
        let (end, count) = scan(root, &AtomicBool::new(false), limit, |batch, _| all.extend(batch));
        assert_eq!(count, all.len());
        let mut names: Vec<String> = all.into_iter().map(|found| found.parts.join("/")).collect();
        names.sort();
        (end, names)
    }

    #[test]
    fn tree_1_2_finds_only_documents_at_any_depth() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "README.md");
        write(dir.path(), "docs/deep/er/notes.MARKDOWN");
        write(dir.path(), "docs/image.png");
        write(dir.path(), "src/main.rs");
        assert_eq!(
            walked(dir.path(), FOLDER_LIMIT),
            (
                ScanEnd::Complete,
                vec!["README.md".to_string(), "docs/deep/er/notes.MARKDOWN".to_string()]
            )
        );
    }

    #[test]
    fn tree_1_3_skips_git_claude_and_node_modules_but_not_other_dot_folders() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), ".git/notes.md");
        write(dir.path(), ".claude/skills/a/SKILL.md");
        write(dir.path(), "app/.claude/notes.md");
        // Names are compared ignoring case where the system does (`watch::same_name`).
        if cfg!(any(target_os = "windows", target_os = "macos")) {
            write(dir.path(), "docs/.Claude/notes.md");
        }
        write(dir.path(), "node_modules/a/README.md");
        write(dir.path(), "app/node_modules/b/README.md");
        write(dir.path(), ".github/CONTRIBUTING.md");
        write(dir.path(), ".hidden.md");
        assert_eq!(
            walked(dir.path(), FOLDER_LIMIT).1,
            vec![".github/CONTRIBUTING.md".to_string(), ".hidden.md".to_string()]
        );
    }

    #[test]
    fn file_5_4_stops_after_the_limit_keeping_what_it_found() {
        let dir = tempfile::tempdir().expect("dir");
        for index in 0..10 {
            write(dir.path(), &format!("f{index}/a.md"));
        }
        let (end, found) = walked(dir.path(), 4);
        assert_eq!(end, ScanEnd::Limit);
        // The root and three of its folders were visited.
        assert_eq!(found.len(), 3);
        assert_eq!(walked(dir.path(), 11).0, ScanEnd::Complete);
    }

    #[test]
    fn file_5_2_stops_when_asked_keeping_what_it_found() {
        let dir = tempfile::tempdir().expect("dir");
        for index in 0..300 {
            write(dir.path(), &format!("f{index}/a.md"));
        }
        let stop = AtomicBool::new(false);
        let mut found = 0;
        let (end, count) = scan(dir.path(), &stop, FOLDER_LIMIT, |batch, _| {
            found += batch.len();
            stop.store(true, Ordering::Relaxed);
        });
        // Nothing found is handed over before the first batch's time, so stopping then leaves the rest unwalked,
        // unless the whole walk took less than that.
        assert_eq!(found, count);
        assert!(end == ScanEnd::Stopped || count == 300);
        let stopped = AtomicBool::new(true);
        assert_eq!(
            scan(dir.path(), &stopped, FOLDER_LIMIT, |_, _| {}),
            (ScanEnd::Stopped, 0)
        );
    }

    #[cfg(unix)]
    #[test]
    fn file_5_5_does_not_follow_links() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "real/a.md");
        std::os::unix::fs::symlink(dir.path().join("real"), dir.path().join("link")).expect("link");
        std::os::unix::fs::symlink(dir.path(), dir.path().join("real/loop")).expect("link");
        assert_eq!(walked(dir.path(), FOLDER_LIMIT).1, vec!["real/a.md".to_string()]);
    }

    #[cfg(windows)]
    #[test]
    fn file_5_5_does_not_follow_junctions() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "real/a.md");
        let junction = dir.path().join("link");
        // A junction needs no special rights to make, unlike a symbolic link.
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&junction)
            .arg(dir.path().join("real"))
            .output()
            .expect("mklink runs");
        assert!(made.status.success(), "mklink /J: {made:?}");
        assert!(junction.join("a.md").exists());
        assert_eq!(walked(dir.path(), FOLDER_LIMIT).1, vec!["real/a.md".to_string()]);
    }

    #[test]
    fn file_6_2_changes_add_documents_and_folders_and_remove_what_is_gone() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path();
        write(root, "new.md");
        write(root, "moved/in/a.md");
        write(root, "notes.txt");
        write(root, "node_modules/x.md");
        let changed = changes(
            &Root::new(root),
            [
                (root.join("new.md"), true),
                (root.join("moved"), true),
                (root.join("moved/in"), true),
                (root.join("notes.txt"), true),
                (root.join("gone.md"), false),
                (root.join("node_modules/x.md"), true),
                (root.join("new.md"), false),
            ],
            &AtomicBool::new(false),
            &Known::default(),
        );
        let added: Vec<String> = changed.added.iter().map(|found| found.parts.join("/")).collect();
        assert_eq!(added, ["moved/in/a.md", "new.md"]);
        assert_eq!(changed.removed, vec![vec!["gone.md".to_string()]]);
    }

    #[test]
    fn file_6_2_a_folder_whose_contents_changed_is_not_walked_again() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "docs/a.md");
        let changed = changes(
            &Root::new(dir.path()),
            [(dir.path().join("docs"), false)],
            &AtomicBool::new(false),
            &Known::default(),
        );
        assert!(changed.is_empty());
        let closed = AtomicBool::new(true);
        assert!(
            changes(
                &Root::new(dir.path()),
                [(dir.path().join("docs"), true)],
                &closed,
                &Known::default()
            )
            .is_empty()
        );
    }

    /// An é of one character, renamed to an e with an accent after it, which the Mac finds by either name.
    #[cfg(target_os = "macos")]
    #[test]
    fn tree_1_5_a_rename_that_changes_only_how_an_accent_is_written_keeps_only_the_new_name() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path();
        let (old, new) = ("caf\u{e9}.md", "cafe\u{301}.md");
        write(root, old);
        let known = Known::default();
        known.add(&[found(root, &root.join(old)).expect("inside")]);
        fs::rename(root.join(old), root.join(new)).expect("rename");
        let changed = changes(
            &Root::new(root),
            [(root.join(old), true), (root.join(new), true)],
            &AtomicBool::new(false),
            &known,
        );
        let added: Vec<String> = changed.added.iter().map(|found| found.parts.join("/")).collect();
        assert_eq!(added, [new]);
        assert_eq!(changed.removed, vec![vec![old.to_string()]]);
    }

    #[cfg(any(target_os = "windows", target_os = "macos"))]
    #[test]
    fn tree_1_5_a_rename_that_changes_only_case_keeps_only_the_new_name() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path();
        write(root, "readme.md");
        write(root, "Docs/a.md");
        let known = Known::default();
        known.add(&[
            found(root, &root.join("readme.md")).expect("inside"),
            found(root, &root.join("Docs/a.md")).expect("inside"),
        ]);
        fs::rename(root.join("readme.md"), root.join("README.md")).expect("rename");
        fs::rename(root.join("Docs"), root.join("docs")).expect("rename");
        let changed = changes(
            &Root::new(root),
            [
                (root.join("readme.md"), true),
                (root.join("README.md"), true),
                (root.join("Docs"), true),
                (root.join("docs"), true),
            ],
            &AtomicBool::new(false),
            &known,
        );
        let added: Vec<String> = changed.added.iter().map(|found| found.parts.join("/")).collect();
        assert_eq!(added, ["README.md", "docs/a.md"]);
        let mut removed: Vec<String> = changed.removed.iter().map(|parts| parts.join("/")).collect();
        removed.sort();
        assert_eq!(removed, ["Docs", "readme.md"]);
        // A system that reports only the new name has the old one found gone all the same.
        fs::rename(root.join("README.md"), root.join("Readme.md")).expect("rename");
        let changed = changes(
            &Root::new(root),
            [(root.join("Readme.md"), true)],
            &AtomicBool::new(false),
            &known,
        );
        assert_eq!(changed.removed, vec![vec!["README.md".to_string()]]);
        // A change under a folder's old name, reported with its rename, isn't added under that name.
        fs::rename(root.join("docs"), root.join("DOCS")).expect("rename");
        let changed = changes(
            &Root::new(root),
            [
                (root.join("docs"), true),
                (root.join("DOCS"), true),
                (root.join("docs/a.md"), false),
            ],
            &AtomicBool::new(false),
            &known,
        );
        let added: Vec<String> = changed.added.iter().map(|found| found.parts.join("/")).collect();
        assert_eq!(added, ["DOCS/a.md"]);
        let removed: Vec<String> = changed.removed.iter().map(|parts| parts.join("/")).collect();
        assert_eq!(removed, ["docs", "docs/a.md"]);
        // A folder renamed and reported by its new name alone has its old name found gone, with what's under it.
        fs::rename(root.join("DOCS"), root.join("Docs")).expect("rename");
        let changed = changes(
            &Root::new(root),
            [(root.join("Docs"), true)],
            &AtomicBool::new(false),
            &known,
        );
        let added: Vec<String> = changed.added.iter().map(|found| found.parts.join("/")).collect();
        assert_eq!(added, ["Docs/a.md"]);
        assert_eq!(changed.removed, vec![vec!["DOCS".to_string()]]);
    }

    #[test]
    fn file_6_4_a_folder_renamed_and_reported_by_its_new_name_alone_leaves_nothing_behind() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path();
        write(root, "old/deep/a.md");
        let known = Known::default();
        known.add(&[found(root, &root.join("old/deep/a.md")).expect("inside")]);
        fs::rename(root.join("old"), root.join("new")).expect("rename");
        let changed = changes(
            &Root::new(root),
            [(root.join("new"), true)],
            &AtomicBool::new(false),
            &known,
        );
        let added: Vec<String> = changed.added.iter().map(|found| found.parts.join("/")).collect();
        assert_eq!(added, ["new/deep/a.md"]);
        assert_eq!(changed.removed, vec![vec!["old".to_string()]]);
    }

    #[cfg(windows)]
    #[test]
    fn a_document_whose_name_isnt_valid_unicode_is_left_out() {
        use std::os::windows::ffi::OsStringExt;
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "a.md");
        // A lone surrogate, which NTFS allows in a name and Unicode doesn't.
        let name: Vec<u16> = [0xD800].into_iter().chain("b.md".encode_utf16()).collect();
        let odd = dir.path().join(OsString::from_wide(&name));
        fs::write(&odd, "# x").expect("write");
        assert_eq!(walked(dir.path(), FOLDER_LIMIT).1, vec!["a.md".to_string()]);
        let changed = changes(
            &Root::new(dir.path()),
            [(odd, true)],
            &AtomicBool::new(false),
            &Known::default(),
        );
        assert!(changed.is_empty());
    }

    #[test]
    fn file_5_5_a_folder_that_cant_be_read_is_skipped() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "a.md");
        write(dir.path(), "private/b.md");
        let private = dir.path().join("private");
        let shut = Shut::new(&private);
        assert!(fs::read_dir(&private).is_err(), "the folder can still be read");
        assert_eq!(
            walked(dir.path(), FOLDER_LIMIT),
            (ScanEnd::Complete, vec!["a.md".to_string()])
        );
        drop(shut);
    }

    /// A folder that can't be read until this is dropped: on Windows by denying everyone the right to list it,
    /// elsewhere by taking away every permission.
    struct Shut(PathBuf);

    impl Shut {
        fn new(path: &Path) -> Shut {
            #[cfg(windows)]
            {
                let denied = std::process::Command::new("icacls")
                    .arg(path)
                    .args(["/deny", "*S-1-1-0:(RD)"])
                    .output()
                    .expect("icacls runs");
                assert!(denied.status.success(), "icacls /deny: {denied:?}");
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(path, fs::Permissions::from_mode(0o000)).expect("take away permission");
            }
            Shut(path.to_path_buf())
        }
    }

    impl Drop for Shut {
        fn drop(&mut self) {
            #[cfg(windows)]
            let _ = std::process::Command::new("icacls")
                .arg(&self.0)
                .args(["/remove:d", "*S-1-1-0"])
                .output();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o755));
            }
        }
    }

    #[cfg(any(target_os = "windows", target_os = "macos"))]
    #[test]
    fn file_6_2_changes_match_a_folder_opened_in_another_case() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "Docs/a.md");
        let given = dir.path().join("DOCS");
        let changed = changes(
            &Root::new(&given),
            [(dir.path().join("Docs/a.md"), true)],
            &AtomicBool::new(false),
            &Known::default(),
        );
        assert_eq!(
            changed.added,
            vec![Found {
                path: given.join("a.md"),
                parts: vec!["a.md".to_string()],
            }]
        );
    }

    #[cfg(unix)]
    #[test]
    fn file_6_2_changes_reported_at_the_real_path_match_a_folder_opened_through_a_link() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "real/a.md");
        let link = dir.path().join("link");
        std::os::unix::fs::symlink(dir.path().join("real"), &link).expect("link");
        let real = dir.path().join("real").canonicalize().expect("real");
        let changed = changes(
            &Root::new(&link),
            [(real.join("a.md"), true)],
            &AtomicBool::new(false),
            &Known::default(),
        );
        assert_eq!(
            changed.added,
            vec![Found {
                path: link.join("a.md"),
                parts: vec!["a.md".to_string()],
            }]
        );
    }

    #[test]
    fn file_6_4_a_rename_whose_old_name_the_system_loses_still_removes_it() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "docs/new.md");
        write(dir.path(), "docs/kept.md");
        let root = Root::new(dir.path());
        let known = Known::default();
        let parts = |names: &[&str]| names.iter().map(|name| (*name).to_string()).collect::<Vec<_>>();
        known.lock().extend([
            parts(&["docs", "old.md"]),
            parts(&["docs", "kept.md"]),
            parts(&["other", "gone.md"]),
        ]);
        // Only the new name is reported, as the Mac's FSEvents sometimes does.
        let changed = changes(
            &root,
            [(dir.path().join("docs/new.md"), true)],
            &AtomicBool::new(false),
            &known,
        );
        assert_eq!(changed.added.len(), 1);
        // Only the folder the change was in is checked, so `other/gone.md` waits for a change there.
        assert_eq!(changed.removed, vec![parts(&["docs", "old.md"])]);
        let again = changes(
            &root,
            [(dir.path().join("docs/new.md"), true)],
            &AtomicBool::new(false),
            &known,
        );
        assert!(again.removed.is_empty(), "a document removed is forgotten");
    }

    fn watched(root: &Path, poll: bool) -> (FolderWatcher, Receiver<Changes>) {
        let (sender, receiver) = channel();
        let send = move |report| {
            if let Report::Changed(changes) = report {
                let _ = sender.send(changes);
            }
        };
        let closed = Arc::new(AtomicBool::new(false));
        let known = Arc::new(Known::default());
        let watcher = if poll {
            poll_folder(root, Arc::new(|_| true), closed, known.clone(), Arc::new(send))
        } else {
            watch_folder(root, |_| true, closed, known.clone(), send)
        };
        // As the app does, the folder is walked once it's watched, and the watcher told what was found.
        let (end, _) = scan(root, &AtomicBool::new(false), FOLDER_LIMIT, |found, _| {
            known.add(&found)
        });
        known.walked(end);
        // The Mac's FSEvents can report changes made just before watching began, late, and the debouncer may then
        // merge a test's own setup into the change it makes, so the watcher is left to settle first.
        let settle = if cfg!(target_os = "macos") { 1000 } else { 200 };
        thread::sleep(Duration::from_millis(settle));
        while receiver.recv_timeout(Duration::from_millis(500)).is_ok() {}
        (watcher, receiver)
    }

    /// Gathers the changes reported until they settle, as names joined with `/`: added, then removed.
    fn settled(receiver: &Receiver<Changes>, wait: Duration) -> (BTreeSet<String>, BTreeSet<String>) {
        let mut added = BTreeSet::new();
        let mut removed = BTreeSet::new();
        let mut next = receiver.recv_timeout(wait).ok();
        while let Some(changes) = next {
            added.extend(changes.added.iter().map(|found| found.parts.join("/")));
            removed.extend(changes.removed.iter().map(|names| names.join("/")));
            next = receiver.recv_timeout(Duration::from_millis(600)).ok();
        }
        (added, removed)
    }

    fn names(names: &[&str]) -> BTreeSet<String> {
        names.iter().map(|name| (*name).to_string()).collect()
    }

    #[test]
    fn file_6_2_reports_a_new_document_in_a_subfolder_and_its_deletion() {
        let dir = tempfile::tempdir().expect("dir");
        fs::create_dir(dir.path().join("sub")).expect("create");
        let (_watcher, changes) = watched(dir.path(), false);
        write(dir.path(), "sub/new.md");
        assert_eq!(settled(&changes, Duration::from_secs(5)).0, names(&["sub/new.md"]));
        fs::remove_file(dir.path().join("sub/new.md")).expect("delete");
        assert_eq!(settled(&changes, Duration::from_secs(5)).1, names(&["sub/new.md"]));
    }

    #[test]
    fn file_6_4_reports_a_rename_as_one_gone_and_one_new() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "old.md");
        let (_watcher, changes) = watched(dir.path(), false);
        fs::rename(dir.path().join("old.md"), dir.path().join("new.md")).expect("rename");
        let (added, removed) = settled(&changes, Duration::from_secs(5));
        assert_eq!(added, names(&["new.md"]));
        assert_eq!(removed, names(&["old.md"]));
    }

    #[test]
    fn file_6_6_checks_for_changes_where_the_folder_cannot_be_watched() {
        let dir = tempfile::tempdir().expect("dir");
        let (watcher, changes) = watched(dir.path(), true);
        assert!(watcher.polling);
        write(dir.path(), "new.md");
        assert_eq!(settled(&changes, POLL_EVERY * 3).0, names(&["new.md"]));
    }

    /// Makes `link` a link to the folder `target`: a junction on Windows, which needs no special rights to make.
    fn link_folder(target: &Path, link: &Path) {
        #[cfg(windows)]
        {
            let made = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(link)
                .arg(target)
                .output()
                .expect("mklink runs");
            assert!(made.status.success(), "mklink /J: {made:?}");
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, link).expect("link");
    }

    #[test]
    fn file_5_5_file_6_6_checking_skips_what_the_walk_skips_and_follows_no_links() {
        let outside = tempfile::tempdir().expect("dir");
        let dir = tempfile::tempdir().expect("dir");
        fs::create_dir(dir.path().join("node_modules")).expect("create");
        link_folder(outside.path(), &dir.path().join("link"));
        let (_watcher, changes) = watched(dir.path(), true);
        write(outside.path(), "behind.md");
        write(dir.path(), "node_modules/skipped.md");
        write(dir.path(), "new.md");
        assert_eq!(settled(&changes, POLL_EVERY * 3), (names(&["new.md"]), names(&[])));
        fs::remove_file(dir.path().join("new.md")).expect("delete");
        assert_eq!(settled(&changes, POLL_EVERY * 3), (names(&[]), names(&["new.md"])));
    }

    /// Checks `root` every [`POLL_EVERY`], its first walk having ended as `end`.
    fn polled(root: &Path, end: ScanEnd) -> (FolderWatcher, Receiver<Changes>) {
        let (sender, receiver) = channel();
        let known = Arc::new(Known::default());
        scan(root, &AtomicBool::new(false), FOLDER_LIMIT, |found, _| {
            known.add(&found)
        });
        known.walked(end);
        let watcher = poll_folder(
            root,
            Arc::new(|_| true),
            Arc::new(AtomicBool::new(false)),
            known,
            Arc::new(move |report| {
                if let Report::Changed(changes) = report {
                    let _ = sender.send(changes);
                }
            }),
        );
        (watcher, receiver)
    }

    #[test]
    fn file_5_2_file_6_6_a_folder_whose_walk_was_stopped_is_not_checked() {
        let dir = tempfile::tempdir().expect("dir");
        let (_watcher, changes) = polled(dir.path(), ScanEnd::Stopped);
        write(dir.path(), "new.md");
        assert!(
            changes
                .recv_timeout(POLL_EVERY * 2 + Duration::from_millis(500))
                .is_err()
        );
    }

    #[test]
    fn file_6_6_a_checked_folder_that_cannot_be_read_does_not_look_empty() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path().join("share");
        write(&root, "a.md");
        let (_watcher, changes) = polled(&root, ScanEnd::Complete);
        fs::remove_dir_all(&root).expect("delete");
        assert!(
            changes
                .recv_timeout(POLL_EVERY * 2 + Duration::from_millis(500))
                .is_err()
        );
    }

    #[test]
    fn a_watcher_that_missed_changes_says_so_and_one_that_failed_starts_again() {
        use notify::event::{Flag, RemoveKind};
        let dir = tempfile::tempdir().expect("dir");
        let root = Root::new(dir.path());
        let (closed, known) = (AtomicBool::new(false), Known::default());
        let missed = DebouncedEvent::new(
            notify::Event::new(EventKind::Other).set_flag(Flag::Rescan),
            Instant::now(),
        );
        assert!(!may_have_ended(&root, &Ok(vec![missed.clone()])));
        assert_eq!(report(&root, vec![missed], &closed, &known), Some(Report::Missed));
        assert!(may_have_ended(
            &root,
            &Err(vec![notify::Error::generic("the drive went away")])
        ));
        let deleted = |path: PathBuf| {
            Ok(vec![DebouncedEvent::new(
                notify::Event::new(EventKind::Remove(RemoveKind::Any)).add_path(path),
                Instant::now(),
            )])
        };
        assert_eq!(may_have_ended(&root, &deleted(dir.path().to_path_buf())), cfg!(windows));
        assert!(!may_have_ended(&root, &deleted(dir.path().join("a.md"))));
        let read = DebouncedEvent::new(
            notify::Event::new(EventKind::Access(notify::event::AccessKind::Any)).add_path(dir.path().join("a.md")),
            Instant::now(),
        );
        assert_eq!(report(&root, vec![read], &closed, &known), None);
    }

    #[test]
    fn file_6_2_a_watcher_that_failed_watches_again_once_the_folder_is_there() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path().join("docs");
        write(&root, "a.md");
        let (sender, reports) = channel();
        let tree = watch_tree(
            &root,
            Arc::new(|_| true),
            Arc::new(AtomicBool::new(false)),
            Arc::new(Known::default()),
            Arc::new(move |report| {
                let _ = sender.send(report);
            }),
        )
        .expect("watch");
        let wait = Duration::from_secs(10);
        let missed = || {
            while reports.recv_timeout(wait).expect("told that it's watching again") != Report::Missed {}
            assert!(!tree.lock().expect("the tree").resting);
        };
        Tree::restart(&Arc::downgrade(&tree));
        missed();
        // With the folder gone for a while, it waits for it.
        fs::remove_dir_all(&root).expect("delete");
        Tree::restart(&Arc::downgrade(&tree));
        thread::sleep(Duration::from_millis(500));
        assert!(tree.lock().expect("the tree").resting);
        write(&root, "a.md");
        missed();
        thread::sleep(Duration::from_millis(500));
        write(&root, "new.md");
        loop {
            let report = reports.recv_timeout(wait).expect("the new document reported");
            if let Report::Changed(changes) = report
                && changes.added.iter().any(|found| found.parts == ["new.md"])
            {
                break;
            }
        }
    }

    /// Something else can be made in the folder's place while it's gone, such as a link to another computer.
    #[test]
    fn app_5_2_a_folder_that_may_no_longer_be_reached_isnt_watched_again() {
        let dir = tempfile::tempdir().expect("dir");
        let may = Arc::new(AtomicBool::new(true));
        let allowed = may.clone();
        let tree = watch_tree(
            dir.path(),
            Arc::new(move |_| allowed.load(Ordering::Relaxed)),
            Arc::new(AtomicBool::new(false)),
            Arc::new(Known::default()),
            Arc::new(|_| {}),
        )
        .expect("watch");
        may.store(false, Ordering::Relaxed);
        assert!(Tree::rest(&Arc::downgrade(&tree)));
        // One that rests already isn't woken by a failure, which would cut a rename's wait short.
        assert!(!Tree::rest(&Arc::downgrade(&tree)));
        let me = Arc::downgrade(&tree);
        thread::spawn(move || Tree::rested(&me));
        thread::sleep(Duration::from_millis(300));
        assert!(tree.lock().expect("the tree").resting);
    }

    /// The tree's documents after `docs`, which had `docs/deep/a.md`, was replaced by what `put` puts there, as what's
    /// added and what's removed.
    fn replaced(put: impl FnOnce(&Path)) -> (Vec<String>, Vec<String>) {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path().join("root");
        write(&root, "docs/deep/a.md");
        let known = Known::default();
        known.add(&[found(&root, &root.join("docs/deep/a.md")).expect("inside")]);
        fs::remove_dir_all(root.join("docs")).expect("delete");
        put(&root.join("docs"));
        let changed = changes(
            &Root::new(&root),
            [(root.join("docs"), true)],
            &AtomicBool::new(false),
            &known,
        );
        assert!(known.lock().is_empty(), "nothing is known there any more");
        let again = changes(
            &Root::new(&root),
            [(root.join("docs/deep/a.md"), true)],
            &AtomicBool::new(false),
            &known,
        );
        assert!(again.added.is_empty(), "nothing is there by its old path either");
        let names = |all: Vec<Vec<String>>| all.iter().map(|parts| parts.join("/")).collect();
        (
            names(changed.added.into_iter().map(|found| found.parts).collect()),
            names(changed.removed),
        )
    }

    #[test]
    fn file_6_2_a_folder_replaced_by_a_file_takes_its_documents_away() {
        let (added, removed) = replaced(|docs| fs::write(docs, "a file").expect("write"));
        assert!(added.is_empty());
        assert_eq!(removed, ["docs"]);
    }

    #[test]
    fn file_5_5_file_6_2_a_folder_replaced_by_a_link_to_one_takes_its_documents_away() {
        let outside = tempfile::tempdir().expect("dir");
        write(outside.path(), "deep/a.md");
        let (added, removed) = replaced(|docs| link_folder(outside.path(), docs));
        assert!(added.is_empty(), "nothing behind the link is added");
        assert_eq!(removed, ["docs"]);
    }

    #[test]
    fn file_6_2_a_document_replaced_by_a_folder_of_its_name_gives_way_to_whats_in_it() {
        let dir = tempfile::tempdir().expect("dir");
        write(dir.path(), "a.md/inside.md");
        let known = Known::default();
        known.lock().insert(vec!["a.md".to_string()]);
        let changed = changes(
            &Root::new(dir.path()),
            [(dir.path().join("a.md"), true)],
            &AtomicBool::new(false),
            &known,
        );
        assert_eq!(changed.removed, vec![vec!["a.md".to_string()]]);
        assert_eq!(changed.added[0].parts, ["a.md", "inside.md"]);
        assert!(known.lock().contains(&changed.added[0].parts));
    }

    #[test]
    fn file_5_3_asks_about_a_drive_root_and_the_home_folder() {
        let dir = tempfile::tempdir().expect("dir");
        let root = dir.path().ancestors().last().expect("a root");
        assert!(is_large(root, None));
        assert!(is_large(dir.path(), Some(dir.path())));
        assert!(!is_large(&dir.path().join("docs"), Some(dir.path())));
        assert!(!is_large(dir.path(), None));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn file_5_3_asks_about_a_volumes_root_on_the_mac() {
        assert!(is_large(Path::new("/Volumes/Backup"), None));
        assert!(is_large(Path::new("/Volumes/Backup/"), None));
        assert!(is_large(Path::new("/volumes/backup"), None));
        assert!(is_large(Path::new("/Volumes"), None));
        assert!(!is_large(Path::new("/Volumes/Backup/notes"), None));
        assert!(!is_large(Path::new("/Users"), None));
    }

    #[cfg(windows)]
    #[test]
    fn file_4_3_compares_folders_without_case_on_windows() {
        assert!(same_path(Path::new(r"C:\Docs\Notes"), Path::new(r"c:\docs\notes\")));
        assert!(!same_path(Path::new(r"C:\Docs"), Path::new(r"C:\Docs\Notes")));
    }
}
