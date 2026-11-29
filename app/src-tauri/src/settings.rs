//! The app's settings, stored as `settings.json` in its config folder (PREF). The file carries a version number,
//! and fields this version doesn't know are kept as they are, so a newer Arkdo's settings survive an older one
//! (PREF-3.2). A file that can't be read never stops the app: it's set aside and the defaults are used (PREF-3.1).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// The version of the settings this Arkdo writes.
pub const VERSION: u64 = 1;

/// Where a settings file that couldn't be read is moved to, beside it.
pub const SET_ASIDE: &str = "settings.unreadable.json";

/// Whether a document's images from the web load (VIEW-4.1, PREF-2.5).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WebImages {
    #[default]
    Ask,
    Always,
    Never,
}

/// The settings as the front end sees them.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub web_images: WebImages,
}

/// A change to some of the settings. What it leaves out stays as it was.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsChange {
    pub web_images: Option<WebImages>,
}

/// The settings file, as read, with everything in it.
#[derive(Debug)]
pub struct Store {
    path: PathBuf,
    stored: Map<String, Value>,
    /// What went wrong reading the file, said once (PREF-3.1).
    note: Option<String>,
}

impl Store {
    /// Reads the settings at `path`. Nothing there is the defaults. A file that isn't a settings object is moved
    /// to [`SET_ASIDE`], and one that can't be read is left alone; either way the defaults are used, with a note.
    pub fn load(path: PathBuf) -> Store {
        // Read as bytes, so a file that isn't UTF-8 counts as one that isn't settings, and is set aside.
        let (stored, note) = match fs::read(&path) {
            Err(error) if error.kind() == ErrorKind::NotFound => (Map::new(), None),
            Err(error) => (
                Map::new(),
                Some(format!(
                    "Your settings couldn't be read ({error}), so the defaults are used."
                )),
            ),
            Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
                Ok(Value::Object(stored)) => (stored, None),
                _ => (Map::new(), Some(set_aside(&path))),
            },
        };
        Store { path, stored, note }
    }

    /// The note about a file that couldn't be read, the first time it's asked for.
    pub fn take_note(&mut self) -> Option<String> {
        self.note.take()
    }

    /// The settings. A value this version doesn't understand is its default, and stays in the file untouched.
    pub fn settings(&self) -> Settings {
        Settings {
            web_images: self.read("webImages"),
        }
    }

    /// Changes some settings and writes the file.
    pub fn update(&mut self, change: SettingsChange) -> std::io::Result<Settings> {
        if let Some(web_images) = change.web_images {
            self.stored
                .insert("webImages".into(), serde_json::to_value(web_images)?);
        }
        // A newer Arkdo's version number stays, since its other fields are still there.
        let version = self
            .stored
            .get("version")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            .max(VERSION);
        self.stored.insert("version".into(), version.into());
        write(&self.path, &self.stored)?;
        Ok(self.settings())
    }

    fn read<T: for<'de> Deserialize<'de> + Default>(&self, key: &str) -> T {
        self.stored
            .get(key)
            .and_then(|value| T::deserialize(value).ok())
            .unwrap_or_default()
    }
}

fn set_aside(path: &Path) -> String {
    match fs::rename(path, path.with_file_name(SET_ASIDE)) {
        Ok(()) => {
            format!("Your settings couldn't be read, so they were set aside as {SET_ASIDE} and the defaults are used.")
        }
        Err(_) => "Your settings couldn't be read, so the defaults are used.".into(),
    }
}

/// Writes the settings to a file beside them first, then puts it in their place, so a crash mid-write never leaves
/// half a file.
fn write(path: &Path, stored: &Map<String, Value>) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let partial = path.with_extension("json.partial");
    fs::write(&partial, serde_json::to_string_pretty(stored)?)?;
    fs::rename(&partial, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(dir: &tempfile::TempDir) -> PathBuf {
        dir.path().join("settings.json")
    }

    #[test]
    fn pref_2_5_web_images_are_ask_by_default() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert_eq!(store.settings().web_images, WebImages::Ask);
        assert_eq!(store.take_note(), None);
        assert!(!file(&dir).exists(), "nothing is written until a setting changes");
    }

    #[test]
    fn pref_2_5_a_change_is_stored() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        let change = SettingsChange {
            web_images: Some(WebImages::Never),
        };
        assert_eq!(store.update(change).expect("written").web_images, WebImages::Never);
        assert_eq!(Store::load(file(&dir)).settings().web_images, WebImages::Never);
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["version"], VERSION);
        assert!(!dir.path().join("settings.json.partial").exists());
    }

    #[test]
    fn pref_3_1_a_file_that_isnt_settings_is_set_aside() {
        for text in ["{ not JSON", "[1, 2]", ""] {
            let dir = tempfile::tempdir().expect("dir");
            fs::write(file(&dir), text).expect("write");
            let mut store = Store::load(file(&dir));
            assert_eq!(store.settings(), Settings::default(), "{text:?}");
            assert!(store.take_note().expect("a note").contains(SET_ASIDE));
            assert_eq!(store.take_note(), None, "the note is said once");
            assert_eq!(fs::read_to_string(dir.path().join(SET_ASIDE)).expect("set aside"), text);
            assert!(!file(&dir).exists());
        }
    }

    #[test]
    fn pref_3_1_a_file_that_isnt_utf_8_is_set_aside() {
        let dir = tempfile::tempdir().expect("dir");
        let bytes = [0xff, 0xfe, b'{', 0, b'}', 0];
        fs::write(file(&dir), bytes).expect("write");
        let mut store = Store::load(file(&dir));
        assert!(store.take_note().expect("a note").contains(SET_ASIDE));
        assert_eq!(fs::read(dir.path().join(SET_ASIDE)).expect("set aside"), bytes);
        store
            .update(SettingsChange {
                web_images: Some(WebImages::Never),
            })
            .expect("written");
        assert_eq!(fs::read(dir.path().join(SET_ASIDE)).expect("still there"), bytes);
    }

    #[test]
    fn pref_3_1_a_value_it_doesnt_understand_is_the_default() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(file(&dir), r#"{ "version": 1, "webImages": "sometimes" }"#).expect("write");
        let mut store = Store::load(file(&dir));
        assert_eq!(store.settings().web_images, WebImages::Ask);
        assert_eq!(store.take_note(), None);
    }

    #[test]
    fn pref_3_2_a_newer_versions_settings_are_kept() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(
            file(&dir),
            r#"{ "version": 7, "webImages": "always", "theme": "dark", "later": { "a": [1] } }"#,
        )
        .expect("write");
        let mut store = Store::load(file(&dir));
        assert_eq!(store.settings().web_images, WebImages::Always);
        store
            .update(SettingsChange {
                web_images: Some(WebImages::Ask),
            })
            .expect("written");
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["version"], 7);
        assert_eq!(written["webImages"], "ask");
        assert_eq!(written["theme"], "dark");
        assert_eq!(written["later"]["a"][0], 1);
    }
}
