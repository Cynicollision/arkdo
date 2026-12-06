//! Paths the app is asked to open: from the command line (FILE-1.3), the file dialog (FILE-2.1) or a drop (FILE-3.1).

use crate::document::is_markdown;
use serde::Serialize;
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

/// What a path given to the app turned out to be.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PathKind {
    /// A file ending in `.md` or `.markdown`.
    Document,
    /// A folder.
    Folder,
    /// A file of another kind (FILE-1.5).
    Other,
    /// Nothing is there.
    Missing,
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

/// A path with `.` and `..` folded away by its text alone, as the shell reads them, so links aren't followed. `..`
/// above the root stays at the root.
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

/// Says what each path is, so the front end can open documents and refuse the rest by FILE-1.5's rule.
pub fn inspect(paths: &[PathBuf]) -> Vec<InspectedPath> {
    paths
        .iter()
        .map(|path| {
            let kind = match path.metadata() {
                Err(_) => PathKind::Missing,
                Ok(meta) if meta.is_dir() => PathKind::Folder,
                Ok(_) if is_markdown(path) => PathKind::Document,
                Ok(_) => PathKind::Other,
            };
            InspectedPath {
                path: path.clone(),
                kind,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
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
}
