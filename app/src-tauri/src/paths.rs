//! Paths the app is asked to open: from Finder (FILE-1.1), the command line (FILE-1.3), the file dialog (FILE-2.1) or a drop (FILE-3.1).

use crate::document::is_markdown;
use serde::Serialize;
use std::ffi::OsString;
use std::io;
use std::path::{Component, Path, PathBuf};

/// What a path given to the app turned out to be.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PathKind {
    /// A file ending in `.md` or `.markdown`.
    Document,
    /// A folder.
    Folder,
    /// A file of another kind (FILE-1.5), or something that isn't a file, such as a named pipe, whatever its name.
    Other,
    /// Nothing is there.
    Missing,
    /// It can't be looked at now, so whether it's there can't be told: the drive, share or volume it's on can't be
    /// reached, as when a share is offline or a drive unplugged, or its folder can't be read for want of permission.
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InspectedPath {
    pub path: PathBuf,
    pub kind: PathKind,
}

/// The paths on the command line after the program's own, made absolute against `current_dir`, with `.` and `..`
/// taken out, so `arkdo .` opens the folder by its name. Arguments starting with `-` are options for the app or its
/// tooling, not paths. A path that isn't valid Unicode is left out, since the window can't be sent it, and it would
/// stop the others being sent too.
pub fn command_line_paths(args: impl IntoIterator<Item = OsString>, current_dir: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.to_string_lossy().starts_with('-'))
        .map(|arg| normalize(&current_dir.join(arg)))
        .filter(|path| path.to_str().is_some())
        .collect()
}

/// The paths of the files Finder asks the app to open, which it names by `file:` URLs. Any other URL is left out, and a
/// path that isn't valid Unicode, as on the command line.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn file_url_paths(urls: &[tauri::Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .filter(|path| path.to_str().is_some())
        .collect()
}

/// A path with `.` and `..` folded away by its text alone, as the shell reads them, so links aren't followed. `..`
/// above the root stays at the root.
pub fn normalize(path: &Path) -> PathBuf {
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

/// Says what each path is, so the front end can open documents and refuse the rest by FILE-1.5's rule.
pub fn inspect(paths: &[PathBuf]) -> Vec<InspectedPath> {
    paths
        .iter()
        .map(|path| {
            let kind = match path.metadata() {
                Err(error) if is_missing(path, &error) => PathKind::Missing,
                Err(_) => PathKind::Unavailable,
                Ok(meta) if meta.is_dir() => PathKind::Folder,
                Ok(meta) if meta.is_file() && is_markdown(path) => PathKind::Document,
                Ok(_) => PathKind::Other,
            };
            InspectedPath {
                path: path.clone(),
                kind,
            }
        })
        .collect()
}

/// Whether `error`, from looking at a path, says that nothing is at it. Where a file has taken the place of a folder on
/// the way, the Mac says that it isn't a folder.
pub fn is_gone(error: &io::Error) -> bool {
    matches!(error.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory)
}

/// Whether `error`, from looking at `path`, means nothing is there: the file isn't found and the drive, share or
/// volume it's on is there. Otherwise it's out of reach for now, which some systems also report as not found.
pub fn is_missing(path: &Path, error: &io::Error) -> bool {
    is_gone(error) && volume_root(path).is_none_or(|root| root.is_dir())
}

/// The root of the drive or share a path is on (`C:\`, `\\server\share\`), or of its volume on the Mac
/// (`/Volumes/name`, or else `/`). Nothing for a relative path.
pub fn volume_root(path: &Path) -> Option<PathBuf> {
    if cfg!(windows) {
        let root: PathBuf = path
            .components()
            .take_while(|part| matches!(part, Component::Prefix(_) | Component::RootDir))
            .collect();
        (!root.as_os_str().is_empty()).then_some(root)
    } else {
        let mut parts = path.components();
        match (parts.next(), parts.next(), parts.next()) {
            (Some(Component::RootDir), Some(Component::Normal(volumes)), Some(Component::Normal(name)))
                if crate::watch::same_name(volumes, "Volumes".as_ref()) =>
            {
                Some(Path::new("/Volumes").join(name))
            }
            (Some(Component::RootDir), ..) => Some(PathBuf::from("/")),
            _ => None,
        }
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn file_1_3_makes_command_line_paths_absolute_and_skips_options() {
        let dir = tempfile::tempdir().expect("dir");
        let absolute = dir.path().join("b.md");
        let args = ["arkdo", "a.md", "--flag", absolute.to_str().expect("utf-8")].map(OsString::from);
        assert_eq!(
            command_line_paths(args, dir.path()),
            vec![dir.path().join("a.md"), absolute]
        );
    }

    #[test]
    fn file_1_3_takes_dots_out_of_command_line_paths() {
        let dir = tempfile::tempdir().expect("dir");
        let current = dir.path().join("repo");
        let args = ["arkdo", ".", "../other/./a.md", "docs/.."].map(OsString::from);
        assert_eq!(
            command_line_paths(args, &current),
            vec![current.clone(), dir.path().join("other").join("a.md"), current]
        );
        let root = dir.path().ancestors().last().expect("a root").to_path_buf();
        assert_eq!(normalize(&root.join("..")), root);
    }

    #[cfg(windows)]
    #[test]
    fn file_1_3_leaves_out_command_line_paths_that_arent_valid_unicode() {
        use std::os::windows::ffi::OsStringExt;
        let dir = tempfile::tempdir().expect("dir");
        let odd = OsString::from_wide(&[0xD800, u16::from(b'a')]);
        let args = [OsString::from("arkdo"), odd, OsString::from("a.md")];
        assert_eq!(command_line_paths(args, dir.path()), vec![dir.path().join("a.md")]);
    }

    #[test]
    fn file_1_1_takes_paths_from_file_urls_and_no_others() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("My notes #1 é.md");
        let urls = [
            tauri::Url::from_file_path(&path).expect("a file URL"),
            "https://example.com/a.md".parse().expect("a URL"),
        ];
        assert_eq!(file_url_paths(&urls), vec![path]);
    }

    #[test]
    fn file_1_5_says_what_each_path_is() {
        let dir = tempfile::tempdir().expect("dir");
        let document = dir.path().join("a.MD");
        let other = dir.path().join("a.txt");
        fs::write(&document, "").expect("write");
        fs::write(&other, "").expect("write");
        let kinds: Vec<PathKind> = inspect(&[document, other, dir.path().to_path_buf(), dir.path().join("gone.md")])
            .into_iter()
            .map(|inspected| inspected.kind)
            .collect();
        assert_eq!(
            kinds,
            [PathKind::Document, PathKind::Other, PathKind::Folder, PathKind::Missing]
        );
    }

    #[test]
    fn file_6_3_a_path_through_what_is_now_a_file_is_missing() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(dir.path().join("docs"), "a file").expect("write");
        assert_eq!(
            inspect(&[dir.path().join("docs").join("a.md")])[0].kind,
            PathKind::Missing
        );
    }

    #[cfg(unix)]
    #[test]
    fn app_4_1_a_named_pipe_isnt_a_document_whatever_its_name() {
        let dir = tempfile::tempdir().expect("dir");
        assert_eq!(inspect(&[named_pipe(dir.path())])[0].kind, PathKind::Other);
    }

    /// A named pipe called `pipe.md` in `folder`, which nothing ever writes to.
    #[cfg(unix)]
    pub fn named_pipe(folder: &Path) -> PathBuf {
        let pipe = folder.join("pipe.md");
        let made = std::process::Command::new("mkfifo")
            .arg(&pipe)
            .status()
            .expect("mkfifo runs");
        assert!(made.success());
        pipe
    }

    /// A path on a drive or volume that isn't there: a drive letter not in use, or a volume not mounted.
    pub fn unreachable_path() -> PathBuf {
        if cfg!(windows) {
            let free = ('D'..='Z')
                .rev()
                .find(|letter| !Path::new(&format!("{letter}:\\")).exists())
                .expect("a drive letter not in use");
            PathBuf::from(format!(r"{free}:\notes\a.md"))
        } else {
            PathBuf::from("/Volumes/arkdo-test-not-mounted/notes/a.md")
        }
    }

    #[test]
    fn home_3_2_a_path_whose_drive_isnt_there_is_unavailable_not_missing() {
        let path = unreachable_path();
        let parent = path.parent().expect("a folder").to_path_buf();
        let kinds: Vec<PathKind> = inspect(&[path, parent])
            .into_iter()
            .map(|inspected| inspected.kind)
            .collect();
        assert_eq!(kinds, [PathKind::Unavailable, PathKind::Unavailable]);
    }

    #[test]
    fn home_3_2_tells_the_root_of_a_drive_share_or_volume() {
        if cfg!(windows) {
            assert_eq!(volume_root(Path::new(r"C:\a\b.md")), Some(PathBuf::from(r"C:\")));
            assert_eq!(
                volume_root(Path::new(r"\\server\share\a.md")),
                Some(PathBuf::from(r"\\server\share\"))
            );
        } else {
            assert_eq!(
                volume_root(Path::new("/Volumes/USB/a.md")),
                Some(PathBuf::from("/Volumes/USB"))
            );
            assert_eq!(volume_root(Path::new("/Users/a/b.md")), Some(PathBuf::from("/")));
        }
        assert_eq!(volume_root(Path::new("a.md")), None);
    }
}
