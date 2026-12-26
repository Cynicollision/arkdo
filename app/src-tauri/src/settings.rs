//! The app's settings, stored as `settings.json` in its config folder (PREF). The file carries a version number,
//! and fields this version doesn't know are kept as they are, so a newer Arkdo's settings survive an older one
//! (PREF-3.2). A file that can't be read never stops the app: it's set aside and the defaults are used (PREF-3.1).
//! It's never written over: one that can't be set aside at startup is set aside before the first write, which fails
//! until it can be, as the session's is (HOME-3.6).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;

/// The version of the settings this Arkdo writes.
pub const VERSION: u64 = 1;

/// Where a settings file that couldn't be read is moved to, beside it, or `settings.unreadable-2.json` and on if
/// that's taken (`storage::set_aside`).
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

/// The document column's width: the whole document area, or a share of it (VIEW-2.2, PREF-2.2).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Width {
    #[serde(rename = "full")]
    Full,
    #[serde(rename = "50")]
    Share50,
    #[serde(rename = "60")]
    Share60,
    #[serde(rename = "70")]
    Share70,
    #[default]
    #[serde(rename = "80")]
    Share80,
    #[serde(rename = "90")]
    Share90,
}

impl Width {
    pub const ALL: [Width; 6] = [
        Width::Full,
        Width::Share50,
        Width::Share60,
        Width::Share70,
        Width::Share80,
        Width::Share90,
    ];
}

/// Light or dark: as the system is, or set (APP-1.3, PREF-2.3).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

impl Theme {
    pub const ALL: [Theme; 3] = [Theme::System, Theme::Light, Theme::Dark];
}

/// The document's font, for its body text and headings (VIEW-2.1, PREF-2.4).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Font {
    #[default]
    Sans,
    Serif,
}

/// The document's zoom, in percent: 50 to 300 in steps of 10 (VIEW-6.3).
pub const ZOOM_MIN: u16 = 50;
pub const ZOOM_MAX: u16 = 300;
pub const ZOOM_DEFAULT: u16 = 100;

/// Whether a zoom is one of the steps VIEW-6.3 allows.
pub fn is_zoom(zoom: u16) -> bool {
    (ZOOM_MIN..=ZOOM_MAX).contains(&zoom) && zoom.is_multiple_of(10)
}

/// The sidebar's width, in logical pixels, as its edge is dragged (TREE-2.6).
pub const SIDEBAR_MIN: u16 = 160;
pub const SIDEBAR_MAX: u16 = 600;
pub const SIDEBAR_DEFAULT: u16 = 260;

/// A sidebar width within [`SIDEBAR_MIN`] and [`SIDEBAR_MAX`].
fn sidebar_width(width: u16) -> u16 {
    width.clamp(SIDEBAR_MIN, SIDEBAR_MAX)
}

/// The outline's width, in logical pixels, as its edge is dragged (VIEW-8.5).
pub const OUTLINE_MIN: u16 = 160;
pub const OUTLINE_MAX: u16 = 600;
pub const OUTLINE_DEFAULT: u16 = 240;

/// An outline width within [`OUTLINE_MIN`] and [`OUTLINE_MAX`].
fn outline_width(width: u16) -> u16 {
    width.clamp(OUTLINE_MIN, OUTLINE_MAX)
}

/// The settings as the front end sees them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub web_images: WebImages,
    pub width: Width,
    pub theme: Theme,
    pub font: Font,
    /// Remembered as it's used, not a setting in Preferences (VIEW-6.3).
    pub zoom: u16,
    /// Whether the sidebar shows while a folder is open, remembered as it's used (TREE-2.6).
    pub sidebar: bool,
    /// The sidebar's width, remembered as it's dragged (TREE-2.6).
    pub sidebar_width: u16,
    /// Whether the outline shows beside a document, remembered as it's used (VIEW-8.5).
    pub outline: bool,
    /// The outline's width, remembered as it's dragged (VIEW-8.5).
    pub outline_width: u16,
    /// **Reopen last session at startup** (PREF-2.1, HOME-3.2).
    pub reopen_session: bool,
    /// **Smooth scrolling with a mouse wheel**, on the Mac (PREF-2.7, APP-3.6).
    pub smooth_scrolling: bool,
    /// **Check for updates automatically** (PREF-2.6, APP-7.4).
    pub check_for_updates: bool,
    /// When Arkdo last asked for the newest version by itself, in milliseconds since 1970, so it asks at most once a
    /// day. Not a setting in Preferences, and nor is the next.
    pub updates_checked_at: Option<u64>,
    /// The newer version whose notice was dismissed, which isn't mentioned again by itself.
    pub update_dismissed: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            web_images: WebImages::default(),
            width: Width::default(),
            theme: Theme::default(),
            font: Font::default(),
            zoom: ZOOM_DEFAULT,
            sidebar: true,
            sidebar_width: SIDEBAR_DEFAULT,
            outline: false,
            outline_width: OUTLINE_DEFAULT,
            reopen_session: true,
            smooth_scrolling: true,
            check_for_updates: true,
            updates_checked_at: None,
            update_dismissed: None,
        }
    }
}

/// A change to some of the settings. What it leaves out stays as it was, and isn't in what the windows are sent.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsChange {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web_images: Option<WebImages>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<Width>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme: Option<Theme>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<Font>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sidebar: Option<bool>,
    /// Kept within [`SIDEBAR_MIN`] and [`SIDEBAR_MAX`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sidebar_width: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outline: Option<bool>,
    /// Kept within [`OUTLINE_MIN`] and [`OUTLINE_MAX`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outline_width: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reopen_session: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smooth_scrolling: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub check_for_updates: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updates_checked_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update_dismissed: Option<String>,
}

impl SettingsChange {
    /// **Restore Defaults** (PREF-1.3): every setting in Preferences back to its default. The zoom, the sidebar,
    /// the outline and what's known of newer versions aren't settings there, so they stay.
    pub fn defaults() -> SettingsChange {
        let defaults = Settings::default();
        SettingsChange {
            web_images: Some(defaults.web_images),
            width: Some(defaults.width),
            theme: Some(defaults.theme),
            font: Some(defaults.font),
            reopen_session: Some(defaults.reopen_session),
            smooth_scrolling: Some(defaults.smooth_scrolling),
            check_for_updates: Some(defaults.check_for_updates),
            ..SettingsChange::default()
        }
    }
}

/// Why a change wasn't made.
#[derive(Debug)]
pub enum UpdateError {
    /// A zoom that isn't one of VIEW-6.3's steps.
    NotAZoom(u16),
    Io(std::io::Error),
}

impl std::fmt::Display for UpdateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            UpdateError::NotAZoom(zoom) => write!(f, "{zoom}% isn't a zoom Arkdo has"),
            UpdateError::Io(error) => error.fmt(f),
        }
    }
}

impl From<std::io::Error> for UpdateError {
    fn from(error: std::io::Error) -> Self {
        UpdateError::Io(error)
    }
}

impl From<serde_json::Error> for UpdateError {
    fn from(error: serde_json::Error) -> Self {
        UpdateError::Io(error.into())
    }
}

/// The settings file, as read, with everything in it.
#[derive(Debug)]
pub struct Store {
    path: PathBuf,
    stored: Map<String, Value>,
    /// What went wrong reading the file, said once (PREF-3.1).
    note: Option<String>,
    /// The file there couldn't be read or set aside, so it's set aside before anything is written over it.
    unread: bool,
}

impl Store {
    /// Reads the settings at `path`. Nothing there is the defaults. A file that can't be read, or isn't a settings
    /// object, is moved to [`SET_ASIDE`] and the defaults are used, with a note. One that can't be moved yet (it's
    /// locked, say) is moved before the first write.
    pub fn load(path: PathBuf) -> Store {
        // Read as bytes, so a file that isn't UTF-8 counts as one that isn't settings, and is set aside.
        let unreadable = match fs::read(&path) {
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(error) => Some(format!(" ({error})")),
            Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
                Ok(Value::Object(stored)) => {
                    return Store {
                        path,
                        stored,
                        note: None,
                        unread: false,
                    };
                }
                _ => Some(String::new()),
            },
        };
        let mut store = Store {
            path,
            stored: Map::new(),
            note: None,
            unread: unreadable.is_some(),
        };
        if let Some(why) = unreadable {
            store.note = Some(match store.set_aside() {
                Ok(Some(name)) => {
                    format!(
                        "Your settings couldn't be read{why}, so they were set aside as {name} and the defaults are used."
                    )
                }
                _ => format!(
                    "Your settings couldn't be read{why}, so the defaults are used. They'll be set aside before a setting is changed."
                ),
            });
        }
        store
    }

    /// Moves a file that couldn't be read aside, if it hasn't been yet and is still there, and says its new name.
    fn set_aside(&mut self) -> std::io::Result<Option<String>> {
        if !self.unread {
            return Ok(None);
        }
        let moved = match crate::storage::set_aside(&self.path, SET_ASIDE) {
            Err(error) if error.kind() == ErrorKind::NotFound => None,
            Err(error) => return Err(error),
            Ok(name) => Some(name),
        };
        self.unread = false;
        Ok(moved)
    }

    /// The note about a file that couldn't be read, the first time it's asked for.
    pub fn take_note(&mut self) -> Option<String> {
        self.note.take()
    }

    /// The settings. A value this version doesn't understand is its default, and stays in the file untouched.
    pub fn settings(&self) -> Settings {
        let zoom = self
            .stored
            .get("zoom")
            .and_then(Value::as_u64)
            .and_then(|zoom| u16::try_from(zoom).ok())
            .filter(|&zoom| is_zoom(zoom))
            .unwrap_or(ZOOM_DEFAULT);
        let sidebar_width = self
            .stored
            .get("sidebarWidth")
            .and_then(Value::as_u64)
            .map_or(SIDEBAR_DEFAULT, |width| {
                sidebar_width(u16::try_from(width).unwrap_or(SIDEBAR_MAX))
            });
        let outline_width = self
            .stored
            .get("outlineWidth")
            .and_then(Value::as_u64)
            .map_or(OUTLINE_DEFAULT, |width| {
                outline_width(u16::try_from(width).unwrap_or(OUTLINE_MAX))
            });
        Settings {
            web_images: self.read("webImages"),
            width: self.read("width"),
            theme: self.read("theme"),
            font: self.read("font"),
            zoom,
            sidebar: self.stored.get("sidebar").and_then(Value::as_bool).unwrap_or(true),
            sidebar_width,
            outline: self.stored.get("outline").and_then(Value::as_bool).unwrap_or(false),
            outline_width,
            reopen_session: self
                .stored
                .get("reopenSession")
                .and_then(Value::as_bool)
                .unwrap_or(true),
            smooth_scrolling: self
                .stored
                .get("smoothScrolling")
                .and_then(Value::as_bool)
                .unwrap_or(true),
            check_for_updates: self
                .stored
                .get("checkForUpdates")
                .and_then(Value::as_bool)
                .unwrap_or(true),
            updates_checked_at: self.read("updatesCheckedAt"),
            update_dismissed: self.read("updateDismissed"),
        }
    }

    /// Changes some settings and writes the file, setting aside first one that couldn't be read. The change holds
    /// even if the file can't be written, until the app quits. A zoom that isn't one of VIEW-6.3's steps changes
    /// nothing.
    pub fn update(&mut self, change: SettingsChange) -> Result<Settings, UpdateError> {
        if let Some(zoom) = change.zoom.filter(|&zoom| !is_zoom(zoom)) {
            return Err(UpdateError::NotAZoom(zoom));
        }
        if let Some(web_images) = change.web_images {
            self.stored
                .insert("webImages".into(), serde_json::to_value(web_images)?);
        }
        if let Some(width) = change.width {
            self.stored.insert("width".into(), serde_json::to_value(width)?);
        }
        if let Some(theme) = change.theme {
            self.stored.insert("theme".into(), serde_json::to_value(theme)?);
        }
        if let Some(font) = change.font {
            self.stored.insert("font".into(), serde_json::to_value(font)?);
        }
        if let Some(zoom) = change.zoom {
            self.stored.insert("zoom".into(), zoom.into());
        }
        if let Some(sidebar) = change.sidebar {
            self.stored.insert("sidebar".into(), sidebar.into());
        }
        if let Some(width) = change.sidebar_width {
            self.stored.insert("sidebarWidth".into(), sidebar_width(width).into());
        }
        if let Some(outline) = change.outline {
            self.stored.insert("outline".into(), outline.into());
        }
        if let Some(width) = change.outline_width {
            self.stored.insert("outlineWidth".into(), outline_width(width).into());
        }
        if let Some(reopen) = change.reopen_session {
            self.stored.insert("reopenSession".into(), reopen.into());
        }
        if let Some(smooth) = change.smooth_scrolling {
            self.stored.insert("smoothScrolling".into(), smooth.into());
        }
        if let Some(check) = change.check_for_updates {
            self.stored.insert("checkForUpdates".into(), check.into());
        }
        if let Some(at) = change.updates_checked_at {
            self.stored.insert("updatesCheckedAt".into(), at.into());
        }
        if let Some(version) = change.update_dismissed {
            self.stored.insert("updateDismissed".into(), version.into());
        }
        // A newer Arkdo's version number stays, since its other fields are still there.
        let version = self
            .stored
            .get("version")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            .max(VERSION);
        self.stored.insert("version".into(), version.into());
        self.set_aside()?;
        crate::storage::write(&self.path, &self.stored)?;
        Ok(self.settings())
    }

    fn read<T: for<'de> Deserialize<'de> + Default>(&self, key: &str) -> T {
        self.stored
            .get(key)
            .and_then(|value| T::deserialize(value).ok())
            .unwrap_or_default()
    }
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
            ..Default::default()
        };
        assert_eq!(store.update(change).expect("written").web_images, WebImages::Never);
        assert_eq!(Store::load(file(&dir)).settings().web_images, WebImages::Never);
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["version"], VERSION);
        assert!(!dir.path().join("settings.json.partial").exists());
    }

    #[test]
    fn tree_2_6_the_sidebar_is_shown_and_its_width_kept_within_limits() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert!(store.settings().sidebar);
        assert_eq!(store.settings().sidebar_width, SIDEBAR_DEFAULT);
        let change = SettingsChange {
            sidebar: Some(false),
            sidebar_width: Some(2000),
            ..Default::default()
        };
        let settings = store.update(change).expect("written");
        assert!(!settings.sidebar);
        assert_eq!(settings.sidebar_width, SIDEBAR_MAX);
        let settings = Store::load(file(&dir)).settings();
        assert!(!settings.sidebar);
        assert_eq!(settings.sidebar_width, SIDEBAR_MAX);
        fs::write(file(&dir), r#"{ "version": 1, "sidebar": "no", "sidebarWidth": 3 }"#).expect("write");
        let settings = Store::load(file(&dir)).settings();
        assert!(settings.sidebar, "a value it doesn't understand is the default");
        assert_eq!(settings.sidebar_width, SIDEBAR_MIN);
    }

    #[test]
    fn view_8_5_the_outline_is_hidden_at_first_and_its_width_kept_within_limits() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert!(!store.settings().outline);
        assert_eq!(store.settings().outline_width, OUTLINE_DEFAULT);
        let change = SettingsChange {
            outline: Some(true),
            outline_width: Some(2000),
            ..Default::default()
        };
        let settings = store.update(change).expect("written");
        assert!(settings.outline);
        assert_eq!(settings.outline_width, OUTLINE_MAX);
        let settings = Store::load(file(&dir)).settings();
        assert!(settings.outline);
        assert_eq!(settings.outline_width, OUTLINE_MAX);
        fs::write(file(&dir), r#"{ "version": 1, "outline": "yes", "outlineWidth": 3 }"#).expect("write");
        let settings = Store::load(file(&dir)).settings();
        assert!(!settings.outline, "a value it doesn't understand is the default");
        assert_eq!(settings.outline_width, OUTLINE_MIN);
    }

    #[test]
    fn pref_2_1_reopening_the_last_session_is_on_by_default_and_stored() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert!(store.settings().reopen_session);
        let change = SettingsChange {
            reopen_session: Some(false),
            ..Default::default()
        };
        assert!(!store.update(change).expect("written").reopen_session);
        assert!(!Store::load(file(&dir)).settings().reopen_session);
    }

    #[test]
    fn pref_2_7_smooth_scrolling_is_on_by_default_and_stored() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert!(store.settings().smooth_scrolling);
        let change = SettingsChange {
            smooth_scrolling: Some(false),
            ..Default::default()
        };
        assert!(!store.update(change).expect("written").smooth_scrolling);
        assert!(!Store::load(file(&dir)).settings().smooth_scrolling);
    }

    #[test]
    fn pref_2_6_app_7_4_checking_for_updates_is_on_by_default_and_what_it_knows_is_stored() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert!(store.settings().check_for_updates);
        assert_eq!(store.settings().updates_checked_at, None);
        assert_eq!(store.settings().update_dismissed, None);
        let change = SettingsChange {
            check_for_updates: Some(false),
            updates_checked_at: Some(1_798_000_000_000),
            update_dismissed: Some("1.2.0".into()),
            ..Default::default()
        };
        store.update(change).expect("written");
        let settings = Store::load(file(&dir)).settings();
        assert!(!settings.check_for_updates);
        assert_eq!(settings.updates_checked_at, Some(1_798_000_000_000));
        assert_eq!(settings.update_dismissed.as_deref(), Some("1.2.0"));
    }

    #[test]
    fn pref_2_4_the_font_is_sans_serif_by_default_and_stored() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        assert_eq!(store.settings().font, Font::Sans);
        let change = SettingsChange {
            font: Some(Font::Serif),
            ..Default::default()
        };
        assert_eq!(store.update(change).expect("written").font, Font::Serif);
        assert_eq!(Store::load(file(&dir)).settings().font, Font::Serif);
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["font"], "serif");
    }

    #[test]
    fn pref_1_3_the_defaults_set_back_every_setting_but_not_the_zoom_the_sidebar_or_the_outline() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        store
            .update(SettingsChange {
                web_images: Some(WebImages::Never),
                width: Some(Width::Full),
                theme: Some(Theme::Dark),
                font: Some(Font::Serif),
                zoom: Some(130),
                sidebar: Some(false),
                sidebar_width: Some(300),
                outline: Some(true),
                outline_width: Some(320),
                reopen_session: Some(false),
                smooth_scrolling: Some(false),
                check_for_updates: Some(false),
                updates_checked_at: Some(1),
                update_dismissed: Some("1.2.0".into()),
            })
            .expect("written");
        store.update(SettingsChange::defaults()).expect("written");
        assert_eq!(
            Store::load(file(&dir)).settings(),
            Settings {
                zoom: 130,
                sidebar: false,
                sidebar_width: 300,
                outline: true,
                outline_width: 320,
                updates_checked_at: Some(1),
                update_dismissed: Some("1.2.0".into()),
                ..Settings::default()
            }
        );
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
                ..Default::default()
            })
            .expect("written");
        assert_eq!(fs::read(dir.path().join(SET_ASIDE)).expect("still there"), bytes);
    }

    #[test]
    fn pref_3_1_a_file_that_cant_be_read_is_set_aside_before_anything_is_written() {
        let dir = tempfile::tempdir().expect("dir");
        let kept = r#"{ "version": 1, "theme": "dark" }"#;
        fs::write(file(&dir), kept).expect("write");
        let locked = crate::storage::tests::Locked::new(&file(&dir));
        let mut store = Store::load(file(&dir));
        assert_eq!(store.settings(), Settings::default());
        assert!(store.take_note().expect("a note").contains("set aside before"));
        let change = SettingsChange {
            zoom: Some(150),
            ..Default::default()
        };
        assert!(matches!(store.update(change), Err(UpdateError::Io(_))));
        assert_eq!(store.settings().zoom, 150, "the change holds until the app quits");
        drop(locked);
        assert_eq!(fs::read_to_string(file(&dir)).expect("not written over"), kept);
        let change = SettingsChange {
            width: Some(Width::Full),
            ..Default::default()
        };
        let settings = store.update(change).expect("set aside, then written");
        assert_eq!((settings.zoom, settings.width), (150, Width::Full));
        assert_eq!(fs::read_to_string(dir.path().join(SET_ASIDE)).expect("set aside"), kept);
        assert_eq!(Store::load(file(&dir)).settings().zoom, 150);
    }

    #[test]
    fn pref_3_1_a_file_set_aside_earlier_is_kept() {
        let dir = tempfile::tempdir().expect("dir");
        fs::write(dir.path().join(SET_ASIDE), "earlier").expect("write");
        fs::write(file(&dir), "{ not JSON").expect("write");
        let mut store = Store::load(file(&dir));
        assert!(
            store
                .take_note()
                .expect("a note")
                .contains("settings.unreadable-2.json")
        );
        assert_eq!(fs::read_to_string(dir.path().join(SET_ASIDE)).expect("kept"), "earlier");
        assert_eq!(
            fs::read_to_string(dir.path().join("settings.unreadable-2.json")).expect("set aside"),
            "{ not JSON"
        );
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
                ..Default::default()
            })
            .expect("written");
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["version"], 7);
        assert_eq!(written["webImages"], "ask");
        assert_eq!(written["theme"], "dark");
        assert_eq!(written["later"]["a"][0], 1);
    }

    #[test]
    fn view_2_2_view_6_3_app_1_3_width_zoom_and_theme_have_their_defaults() {
        let dir = tempfile::tempdir().expect("dir");
        let settings = Store::load(file(&dir)).settings();
        assert_eq!(settings.width, Width::Share80);
        assert_eq!(settings.zoom, 100);
        assert_eq!(settings.theme, Theme::System);
    }

    #[test]
    fn view_2_2_view_6_3_app_1_3_width_zoom_and_theme_are_stored() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        store
            .update(SettingsChange {
                width: Some(Width::Full),
                zoom: Some(130),
                theme: Some(Theme::Dark),
                ..Default::default()
            })
            .expect("written");
        let settings = Store::load(file(&dir)).settings();
        assert_eq!(
            (settings.width, settings.zoom, settings.theme),
            (Width::Full, 130, Theme::Dark)
        );
        let written: Value = serde_json::from_str(&fs::read_to_string(file(&dir)).expect("read")).expect("JSON");
        assert_eq!(written["width"], "full");
        assert_eq!(written["zoom"], 130);
        assert_eq!(written["theme"], "dark");
        assert_eq!(written["webImages"], Value::Null, "what wasn't changed isn't written");
    }

    #[test]
    fn view_6_3_a_zoom_that_isnt_a_step_is_refused_and_read_as_100() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(file(&dir));
        for zoom in [40, 310, 105, 0] {
            let change = SettingsChange {
                zoom: Some(zoom),
                ..Default::default()
            };
            assert!(matches!(store.update(change), Err(UpdateError::NotAZoom(_))), "{zoom}");
        }
        assert!(!file(&dir).exists());
        for zoom in ["40", "105", "\"120\"", "-10", "70000"] {
            fs::write(file(&dir), format!(r#"{{ "version": 1, "zoom": {zoom} }}"#)).expect("write");
            assert_eq!(Store::load(file(&dir)).settings().zoom, 100, "{zoom}");
        }
    }
}
