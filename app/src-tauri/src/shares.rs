//! Which other computers the core may reach (APP-5.2). A path to another computer on the network (`\\server\share`
//! on Windows, `/net/server` on the Mac) is only touched when the user opened something from that computer: from the
//! command line, the core's dialogs, a drop, or what the session file holds (the recents and the sessions, which
//! were opened the same ways). The window's own check (`localPath` in `addresses.ts`) keeps a document's links to
//! the document's own computer; this keeps the core from reaching another one whatever the window sends.
//!
//! A link on this computer can lead to another one (a symbolic link in a repository or an archive, to
//! `\\server\share\a.png`), and looking at it goes there. So before a path is touched, its links are read one by one,
//! which reaches nothing, and each has to lead somewhere allowed too ([`Following`]).
//!
//! A drive letter mapped to a share looks like any other drive, and is let through: it's already connected.

use std::collections::HashSet;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::{Mutex, MutexGuard};

/// Where a path is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Place {
    /// On this computer.
    Local,
    /// On another computer, by its name in lowercase.
    Computer(String),
    /// A device or other path no document is at (`\\.\pipe\…`, `\\?\Volume{…}`), never reached.
    Device,
}

/// Where a path is, read from its text alone, so nothing is reached to find out. On the Mac `..` is folded away
/// first, so `/tmp/../net/server` is on `server`. On Windows `..` can't climb out of a path's `\\server\share` or
/// drive, so it's read as it is.
pub fn place(path: &Path) -> Place {
    if cfg!(windows) {
        place_of(&path.to_string_lossy(), true)
    } else {
        place_of(&normalize(path).to_string_lossy(), false)
    }
}

/// [`place`] for a path's text, read as Windows reads it or as the Mac does, so both are tested on either.
fn place_of(text: &str, windows: bool) -> Place {
    if windows {
        place_on_windows(text)
    } else {
        place_on_the_mac(text)
    }
}

/// Windows takes only `\\?\` exactly, all backslashes, as a path it doesn't read further, and `\??\` as one it hands
/// to the system as it is. Any other way of writing either (`//?/C:/../UNC/server`) is read with its `..` folded away
/// from the `?`, which can lead anywhere, so it's a device. A drive's own volume (`\\?\C:`) is a device too.
fn place_on_windows(text: &str) -> Place {
    let separator = |c: char| c == '\\' || c == '/';
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        let mut parts = rest.split('\\');
        return match parts.next() {
            Some(drive) if is_drive(drive) && rest[drive.len()..].starts_with('\\') => Place::Local,
            Some(unc) if unc.eq_ignore_ascii_case("UNC") => computer(parts.next()),
            _ => Place::Device,
        };
    }
    let Some(rest) = text.strip_prefix(separator) else {
        return Place::Local;
    };
    if rest.split(separator).next() == Some("??") {
        return Place::Device;
    }
    let Some(rest) = rest.strip_prefix(separator) else {
        return Place::Local;
    };
    match rest.split(separator).next().unwrap_or_default() {
        "?" | "." => Place::Device,
        server => computer(Some(server)),
    }
}

/// The Mac's names are matched in any case, as its file system matches them. `/System/Volumes/Data` holds what's shown
/// at `/`, so its `net` is taken as that one.
fn place_on_the_mac(text: &str) -> Place {
    let mut parts = text.strip_prefix('/').unwrap_or(text).split('/');
    let is = |part: Option<&str>, name: &str| part.is_some_and(|part| part.eq_ignore_ascii_case(name));
    let mut data = parts.clone();
    if ["System", "Volumes", "Data"].iter().all(|name| is(data.next(), name)) {
        parts = data;
    }
    let first = parts.next();
    if is(first, "net") {
        return computer(parts.next());
    }
    if is(first, "Network") && is(parts.next(), "Servers") {
        return computer(parts.next());
    }
    Place::Local
}

fn is_drive(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// A computer by its name, or [`Place::Device`] for none: a path that names no computer reaches nothing useful.
fn computer(name: Option<&str>) -> Place {
    match name {
        Some(name) if !name.is_empty() && name != "." && name != ".." => Place::Computer(name.to_lowercase()),
        _ => Place::Device,
    }
}

/// A path with `.` and `..` folded away by its text, `..` above the root staying there.
fn normalize(path: &Path) -> PathBuf {
    let mut normal = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(normal.components().next_back(), Some(Component::Normal(_))) {
                    normal.pop();
                }
            }
            other => normal.push(other),
        }
    }
    normal
}

/// How many links are followed on one path. Every system gives up on a path with more, so what's past them isn't reached.
const MOST_LINKS: usize = 64;

/// Where a path leads that it may not, if anywhere: its links are read one by one, and each path they make is told by
/// its text before anything at it is looked at. `may` says whether a computer may be reached. `plain` is the folders
/// and files known not to be links, so many paths in one folder look at it once.
fn led_astray(path: &Path, may: &dyn Fn(&str) -> bool, plain: &mut HashSet<PathBuf>) -> Option<Place> {
    let astray = |path: &Path, linked: bool| match place(path) {
        Place::Local => None,
        Place::Computer(name) if may(&name) => None,
        // A volume without a letter, which a folder can stand for, is this computer's.
        Place::Device if linked && is_volume(path) => None,
        place => Some(place),
    };
    let mut path = path.to_path_buf();
    for followed in 0..MOST_LINKS {
        // The system would start from the working folder, or a drive's (`C:a.md`), which isn't read here.
        if !path.is_absolute() {
            return Some(Place::Device);
        }
        if let Some(place) = astray(&path, followed > 0) {
            return Some(place);
        }
        // Windows folds `..` away by the text, and the Mac goes up from wherever the links before it led.
        if cfg!(windows) {
            path = normalize(&path);
        }
        let next = {
            let mut real = PathBuf::new();
            let mut rest = path.components();
            loop {
                let component = rest.next()?;
                match component {
                    Component::CurDir => continue,
                    Component::ParentDir => {
                        real.pop();
                        continue;
                    }
                    other => real.push(other),
                }
                if !matches!(component, Component::Normal(_)) || plain.contains(&real) {
                    continue;
                }
                // `..` can lead there on the Mac, where only the whole path was told, its `..` folded by the text.
                if let place @ Some(Place::Computer(_)) = astray(&real, true) {
                    return place;
                }
                match real.symlink_metadata() {
                    Ok(meta) if meta.file_type().is_symlink() => {
                        // One the system can't say where it leads isn't followed.
                        let Ok(target) = std::fs::read_link(&real) else {
                            return Some(Place::Device);
                        };
                        // Joined to where the link is, Windows' `\??\` would no longer be told.
                        if cfg!(windows)
                            && let Some(place) = astray(&target, true)
                        {
                            return Some(place);
                        }
                        real.pop();
                        break real.join(target).join(rest.as_path());
                    }
                    Ok(_) => {
                        plain.insert(real.clone());
                    }
                    // What's in a folder that can't be looked at may still be reached through it.
                    Err(error) if error.kind() == ErrorKind::PermissionDenied => {}
                    // Nothing is there, or it can't be reached now, so nothing past it can be either.
                    Err(_) => return None,
                }
            }
        };
        path = next;
    }
    None
}

/// Whether a path is on a volume by its own name (`\\?\Volume{…}\`), as Windows gives where a mounted folder leads.
fn is_volume(path: &Path) -> bool {
    matches!(
        path.components().next(),
        Some(Component::Prefix(prefix)) if matches!(
            prefix.kind(),
            Prefix::Verbatim(name) if name.to_string_lossy().starts_with("Volume{") && name.to_string_lossy().ends_with('}')
        )
    )
}

/// The other computers the user opened something from.
#[derive(Debug, Default)]
pub struct Shares {
    computers: Mutex<HashSet<String>>,
    /// What the user opened on this computer, until its links are read, which waits for a link to lead to another:
    /// a folder they opened can be a link to a share, whose computer may then be reached.
    opened: Mutex<HashSet<PathBuf>>,
    /// Held while those links are read, so another path that needs them waits.
    reading: Mutex<()>,
}

impl Shares {
    /// Remembers the computers of paths the user opened. It looks at nothing, so it's quick on the main thread.
    pub fn note<'a>(&self, paths: impl IntoIterator<Item = &'a Path>) {
        for path in paths {
            match place(path) {
                Place::Computer(name) => {
                    lock(&self.computers).insert(name);
                }
                Place::Local => {
                    lock(&self.opened).insert(path.to_path_buf());
                }
                Place::Device => {}
            }
        }
    }

    /// Whether `path` is on this computer by its text, or on one the user opened something from.
    #[cfg(test)]
    pub fn allows(&self, path: &Path) -> bool {
        match place(path) {
            Place::Local => true,
            Place::Computer(name) => self.knows(&name),
            Place::Device => false,
        }
    }

    /// Tells which paths the core may touch, their links followed. It looks at the disk, so never on the main thread.
    pub fn following(&self) -> Following<'_> {
        Following {
            shares: self,
            plain: HashSet::new(),
        }
    }

    fn knows(&self, computer: &str) -> bool {
        lock(&self.computers).contains(computer)
    }

    /// Remembers the computers that what the user opened on this one leads to.
    fn follow_opened(&self) {
        let _reading = lock(&self.reading);
        let opened = std::mem::take(&mut *lock(&self.opened));
        for path in opened {
            if let Some(Place::Computer(name)) = led_astray(&path, &|name| self.knows(name), &mut HashSet::new()) {
                lock(&self.computers).insert(name);
            }
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().expect("the shares' lock isn't poisoned")
}

/// Tells which paths the core may touch, one after another ([`Shares::following`]).
pub struct Following<'a> {
    shares: &'a Shares,
    plain: HashSet<PathBuf>,
}

impl Following<'_> {
    /// Whether the core may touch `path`: it's on this computer, or on one the user opened something from, and so is
    /// everywhere its links lead.
    pub fn allows(&mut self, path: &Path) -> bool {
        let shares = self.shares;
        let mut led = || led_astray(path, &|name| shares.knows(name), &mut self.plain);
        match led() {
            None => true,
            Some(Place::Computer(name)) => {
                shares.follow_opened();
                shares.knows(&name) && led().is_none()
            }
            Some(_) => false,
        }
    }
}

/// What a command answers for a path on a computer the user didn't open anything from.
pub const REFUSED: &str = "Arkdo only opens files on another computer that you opened something from first";

#[cfg(test)]
mod tests {
    use super::*;

    fn on(name: &str) -> Place {
        Place::Computer(name.into())
    }

    #[test]
    fn app_5_2_tells_another_computers_paths_on_windows() {
        for (text, expected) in [
            (r"C:\docs\a.md", Place::Local),
            (r"docs\a.md", Place::Local),
            (r"\docs\a.md", Place::Local),
            (r"\\Server\share\a.md", on("server")),
            ("//server/share/a.png", on("server")),
            (r"\/server\share", on("server")),
            (r"\\?\C:\docs\a.md", Place::Local),
            (r"\\?\UNC\Server\share\a.md", on("server")),
            (r"\\?\unc\server\share", on("server")),
            (r"\\.\pipe\name", Place::Device),
            (r"\\?\Volume{1234}\a.md", Place::Device),
            (r"\\.\C:\a.md", Place::Device),
            (r"\\", Place::Device),
            (r"\\?\UNC\", Place::Device),
            (r"\\?\C:", Place::Device),
            (r"//?/C:/../UNC/server/share/a.png", Place::Device),
            (r"\\?/C:/../pipe/name", Place::Device),
            (r"\/?\C:\a.md", Place::Device),
            (r"//?/C:/a.md", Place::Device),
            (r"\??\UNC\server\share\a.md", Place::Device),
            (r"/??/C:/a.md", Place::Device),
            (r"\\?\c:/a.md", Place::Device),
        ] {
            assert_eq!(place_of(text, true), expected, "{text}");
        }
    }

    #[test]
    fn app_5_2_tells_another_computers_paths_on_the_mac() {
        for (text, expected) in [
            ("/Users/me/a.md", Place::Local),
            ("/Volumes/share/a.md", Place::Local),
            ("/net/Server/share/a.md", on("server")),
            ("/Network/Servers/server/a.md", on("server")),
            ("/Network/Library", Place::Local),
            ("/net", Place::Device),
            ("/net/", Place::Device),
            ("//server/share", Place::Local),
            ("/NET/Server/share/a.png", on("server")),
            ("/network/servers/server/a.png", on("server")),
            ("/NETWORK/Servers/server", on("server")),
            ("/System/Volumes/Data/net/server/share/a.md", on("server")),
            ("/System/Volumes/Data/Users/me/a.md", Place::Local),
        ] {
            assert_eq!(place_of(text, false), expected, "{text}");
        }
    }

    #[test]
    fn app_5_2_folds_dots_before_telling() {
        if cfg!(windows) {
            assert_eq!(place(Path::new(r"\\server\share\..\..\a.md")), on("server"));
        } else {
            assert_eq!(place(Path::new("/tmp/../net/server/a.md")), on("server"));
        }
    }

    #[test]
    fn app_5_2_allows_only_computers_something_was_opened_from() {
        let shares = Shares::default();
        let (opened, same, other, local) = if cfg!(windows) {
            (
                r"\\Server\docs\a.md",
                r"\\server\other\b.png",
                r"\\elsewhere\docs\a.md",
                r"C:\a.md",
            )
        } else {
            (
                "/net/Server/docs/a.md",
                "/net/server/other/b.png",
                "/net/elsewhere/docs/a.md",
                "/tmp/a.md",
            )
        };
        assert!(shares.allows(Path::new(local)));
        assert!(!shares.allows(Path::new(opened)));
        shares.note([Path::new(opened), Path::new(local)]);
        assert!(shares.allows(Path::new(opened)));
        assert!(shares.allows(Path::new(same)), "another share on the same computer");
        assert!(!shares.allows(Path::new(other)));
        if cfg!(windows) {
            assert!(!shares.allows(Path::new(r"\\.\pipe\x")));
        }
    }

    /// A link at `link` to `target`, a folder's if `folder` says so, which Windows tells apart.
    fn link(target: impl AsRef<Path>, link: &Path, folder: bool) {
        #[cfg(windows)]
        if folder {
            std::os::windows::fs::symlink_dir(target, link).expect("link");
        } else {
            std::os::windows::fs::symlink_file(target, link).expect("link");
        }
        #[cfg(unix)]
        {
            let _ = folder;
            std::os::unix::fs::symlink(target, link).expect("link");
        }
    }

    /// A path on another computer. `.invalid` is never a real name, and no test looks at one that's allowed.
    fn far(computer: &str, name: &str) -> PathBuf {
        if cfg!(windows) {
            PathBuf::from(format!(r"\\{computer}.invalid\share\{name}"))
        } else {
            PathBuf::from(format!("/net/{computer}.invalid/share/{name}"))
        }
    }

    #[test]
    fn app_5_2_a_link_to_another_computer_is_not_followed() {
        let dir = tempfile::tempdir().expect("dir");
        let docs = dir.path().join("docs");
        std::fs::create_dir(&docs).expect("folder");
        std::fs::write(docs.join("a.png"), "").expect("file");
        link(far("elsewhere", "a.png"), &docs.join("file.png"), false);
        link(far("elsewhere", "images"), &docs.join("images"), true);
        // One leads there by another, by its own folder's name, and by way of `..`.
        link("file.png", &docs.join("second.png"), false);
        link(Path::new("..").join("docs").join("images"), &docs.join("around"), true);
        link(docs.join("a.png"), &docs.join("near.png"), false);
        // A folder of the user's named as the Mac's `/net` is.
        std::fs::create_dir(docs.join("net")).expect("folder");
        link(Path::new("net").join("b.png"), &docs.join("net.png"), false);
        link(&docs, &dir.path().join("same"), true);
        let shares = Shares::default();
        let mut following = shares.following();
        for name in ["file.png", "images/b.png", "second.png", "around/b.png"] {
            assert!(!following.allows(&docs.join(name)), "{name}");
            assert!(!following.allows(&dir.path().join("same").join(name)), "same/{name}");
        }
        for name in [
            "a.png",
            "near.png",
            "net.png",
            "missing.png",
            "missing/b.png",
            "../docs/a.png",
        ] {
            assert!(following.allows(&docs.join(name)), "{name}");
        }
    }

    #[test]
    fn app_5_2_a_path_from_the_working_folder_is_refused() {
        let dir = tempfile::tempdir().expect("dir");
        let image = dir.path().join("a.png");
        link(far("elsewhere", "a.png"), &image, false);
        // Up past the root from the working folder, whatever that is, and down to the link.
        let names = image.components().filter(|part| matches!(part, Component::Normal(_)));
        let around: PathBuf = std::iter::repeat_n(Component::ParentDir, 64).chain(names).collect();
        let shares = Shares::default();
        assert!(!shares.following().allows(&around));
        assert!(!shares.following().allows(Path::new("a.png")));
        if cfg!(windows) {
            assert!(!shares.following().allows(Path::new(r"C:..\a.png")));
        }
    }

    #[test]
    fn app_5_2_links_that_go_round_end() {
        let dir = tempfile::tempdir().expect("dir");
        link("b.md", &dir.path().join("a.md"), false);
        link("a.md", &dir.path().join("b.md"), false);
        // The system says it can't be read.
        assert!(Shares::default().following().allows(&dir.path().join("a.md")));
    }

    #[test]
    fn app_5_2_a_computer_that_what_the_user_opened_links_to_may_be_reached() {
        let dir = tempfile::tempdir().expect("dir");
        let mine = dir.path().join("mine");
        link(far("server", "docs"), &mine, true);
        link(far("elsewhere", "a.png"), &dir.path().join("a.png"), false);
        let shares = Shares::default();
        shares.note([mine.join("a.md").as_path()]);
        // Where it leads isn't looked at until a link leads to another computer.
        assert!(!shares.allows(&far("server", "b.png")));
        assert!(
            !shares.following().allows(&dir.path().join("a.png")),
            "nothing opened leads there"
        );
        assert!(shares.allows(&far("server", "b.png")));
    }

    #[cfg(windows)]
    #[test]
    fn app_5_2_a_folder_standing_for_a_volume_is_on_this_computer() {
        assert!(is_volume(Path::new(r"\\?\Volume{0b1c-22}\docs\a.md")));
        assert!(!is_volume(Path::new(r"\\?\GLOBALROOT\Device\Mup\server\share")));
        assert!(!is_volume(Path::new(r"C:\Volume{1}\a.md")));
    }
}
