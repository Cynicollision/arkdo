//! Which other computers the core may reach (APP-5.2). A path to another computer on the network (`\\server\share`
//! on Windows, `/net/server` on the Mac) is only touched when the user opened something from that computer: from the
//! command line, the core's dialogs, a drop, or what the session file holds (the recents and the sessions, which
//! were opened the same ways). The window's own check (`localPath` in `addresses.ts`) keeps a document's links to
//! the document's own computer; this keeps the core from reaching another one whatever the window sends.
//!
//! A drive letter mapped to a share looks like any other drive, and is let through: it's already connected.

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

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

/// The Mac's names are matched in any case, as its file system matches them.
fn place_on_the_mac(text: &str) -> Place {
    let mut parts = text.strip_prefix('/').unwrap_or(text).split('/');
    let is = |part: Option<&str>, name: &str| part.is_some_and(|part| part.eq_ignore_ascii_case(name));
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
#[cfg_attr(windows, allow(dead_code))]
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

/// The other computers the user opened something from.
#[derive(Debug, Default)]
pub struct Shares(Mutex<HashSet<String>>);

impl Shares {
    /// Remembers the computers of paths the user opened.
    pub fn note<'a>(&self, paths: impl IntoIterator<Item = &'a Path>) {
        let mut computers = self.0.lock().expect("the shares' lock isn't poisoned");
        for path in paths {
            if let Place::Computer(name) = place(path) {
                computers.insert(name);
            }
        }
    }

    /// Whether the core may touch `path`: it's on this computer, or on one the user opened something from.
    pub fn allows(&self, path: &Path) -> bool {
        match place(path) {
            Place::Local => true,
            Place::Computer(name) => self.0.lock().expect("the shares' lock isn't poisoned").contains(&name),
            Place::Device => false,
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
}
