//! Writing the app's own files (the settings, the session, the window's place) and setting aside one that can't be read (PREF-3.1,
//! HOME-3.6). Nothing here touches the user's files (APP-5.4).

use serde_json::{Map, Value};
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::Path;

/// How many files set aside beside one another are tried before giving up: `settings.unreadable.json`, then
/// `settings.unreadable-2.json` and on.
const SET_ASIDE_TRIES: u32 = 1000;

/// Writes one of the app's own files to a file beside it first, flushed to the disk, then puts it in its place, so
/// a crash or a power cut leaves either the old file or the new one, never half of one or an empty one.
pub fn write(path: &Path, stored: &Map<String, Value>) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let partial = path.with_extension("json.partial");
    let mut file = File::create(&partial)?;
    file.write_all(serde_json::to_string_pretty(stored)?.as_bytes())?;
    // Without this the rename can reach the disk before the data does.
    file.sync_all()?;
    drop(file);
    fs::rename(&partial, path)?;
    // The rename itself is only on the disk once its folder is. Windows can't open a folder this way, so there a power
    // cut just after can bring the old file back, whole.
    #[cfg(unix)]
    if let Some(folder) = path.parent() {
        File::open(folder)?.sync_all()?;
    }
    Ok(())
}

/// Moves a file that couldn't be read beside it, under `name` (`settings.unreadable.json`) or, if a file already has
/// that name, the first of `settings.unreadable-2.json`, `-3` and on that's free, so one set aside earlier is kept.
/// Says the name it was given.
pub fn set_aside(path: &Path, name: &str) -> std::io::Result<String> {
    let stem = name.strip_suffix(".json").unwrap_or(name);
    for number in 1..=SET_ASIDE_TRIES {
        let candidate = if number == 1 {
            name.to_owned()
        } else {
            format!("{stem}-{number}.json")
        };
        let target = path.with_file_name(&candidate);
        // A rename puts a file over one already there, so a name that's taken is passed over first.
        if fs::symlink_metadata(&target).is_ok() {
            continue;
        }
        fs::rename(path, &target)?;
        return Ok(candidate);
    }
    Err(std::io::Error::new(
        ErrorKind::AlreadyExists,
        format!("{SET_ASIDE_TRIES} files are already set aside"),
    ))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    #[cfg(unix)]
    use std::path::PathBuf;

    /// A file the app can neither read nor move until this is dropped: held open with no sharing on Windows, and on
    /// the Mac without read permission, in a folder whose entries can't change.
    pub struct Locked {
        #[cfg(windows)]
        _file: File,
        #[cfg(unix)]
        path: PathBuf,
    }

    impl Locked {
        pub fn new(path: &Path) -> Locked {
            #[cfg(windows)]
            {
                use std::os::windows::fs::OpenOptionsExt;
                let file = fs::OpenOptions::new()
                    .read(true)
                    .share_mode(0)
                    .open(path)
                    .expect("locked");
                Locked { _file: file }
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(path, fs::Permissions::from_mode(0o000)).expect("unreadable");
                let folder = path.parent().expect("a folder");
                fs::set_permissions(folder, fs::Permissions::from_mode(0o555)).expect("unchangeable");
                Locked { path: path.into() }
            }
        }
    }

    #[cfg(unix)]
    impl Drop for Locked {
        fn drop(&mut self) {
            use std::os::unix::fs::PermissionsExt;
            if let Some(folder) = self.path.parent() {
                let _ = fs::set_permissions(folder, fs::Permissions::from_mode(0o755));
            }
            let _ = fs::set_permissions(&self.path, fs::Permissions::from_mode(0o644));
        }
    }

    #[test]
    fn pref_3_1_home_3_6_a_file_set_aside_keeps_one_set_aside_before() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("settings.json");
        let names: Vec<String> = ["first", "second", "third"]
            .iter()
            .map(|text| {
                fs::write(&path, text).expect("write");
                set_aside(&path, "settings.unreadable.json").expect("set aside")
            })
            .collect();
        assert_eq!(
            names,
            [
                "settings.unreadable.json",
                "settings.unreadable-2.json",
                "settings.unreadable-3.json"
            ]
        );
        for (name, text) in names.iter().zip(["first", "second", "third"]) {
            assert_eq!(fs::read_to_string(dir.path().join(name)).expect("kept"), text);
        }
        assert!(!path.exists());
    }

    #[test]
    fn pref_3_1_a_file_written_leaves_nothing_beside_it() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("nested").join("settings.json");
        let mut stored = Map::new();
        stored.insert("version".into(), 1.into());
        write(&path, &stored).expect("written");
        write(&path, &stored).expect("written over");
        assert_eq!(fs::read_to_string(&path).expect("read"), "{\n  \"version\": 1\n}");
        assert!(!path.with_extension("json.partial").exists());
    }
}
