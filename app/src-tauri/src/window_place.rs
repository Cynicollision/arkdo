//! The main window's size and place, kept in `window.json` in the app's config folder so it reopens as it was (APP-1.4).
//! They're saved shortly after they change, and as the window closes or the app quits. While the window is maximized,
//! the size and place it goes back to are kept. One in full screen comes back as it was before.
//!
//! Positions are in the space the system puts its screens side by side in: points on the Mac, and physical pixels on
//! Windows, where a window's size in them depends on its screen's scale. Sizes are in logical pixels, of the whole
//! window with its title bar.

use crate::{MAIN_WINDOW, storage};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, LogicalSize, Manager, Monitor, Position, Runtime, WebviewWindow};

/// The version of the file this Arkdo writes.
const VERSION: u64 = 1;

/// How long the window has to stay put before its place is saved, so a drag or a zoom is saved once, at its end.
const SETTLED: Duration = Duration::from_millis(500);

/// How much of the top of the window has to be on a screen for it to be dragged by: this much of its width, and half of
/// this height.
const GRIP: (f64, f64) = (120.0, 28.0);

/// How far a window can be over its screen's size and still count as fitting: Windows counts the invisible borders of a
/// window that fills the screen's height.
const SLACK: f64 = 16.0;

/// No window is this big, or this far away: a file that says so is wrong.
const LIMIT: f64 = 100_000.0;

/// Where the window is, or goes back to when it's maximized.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Place {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    maximized: bool,
}

/// The part of a screen windows can use, in the screens' shared space, and how many of its units a logical pixel is.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Screen {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    scale: f64,
}

impl Place {
    /// How much of the window is on `screen`: the overlap's width and height, in logical pixels.
    fn overlap(&self, screen: &Screen) -> (f64, f64) {
        self.part_on(screen, self.height)
    }

    /// The same, for the top `height` of the window.
    fn part_on(&self, screen: &Screen, height: f64) -> (f64, f64) {
        let along = |start: f64, length: f64, screen_start: f64, screen_length: f64| {
            let end = (start + length * screen.scale).min(screen_start + screen_length);
            ((end - start.max(screen_start)) / screen.scale).max(0.0)
        };
        (
            along(self.x, self.width, screen.x, screen.width),
            along(self.y, height, screen.y, screen.height),
        )
    }

    fn area_on(&self, screen: &Screen) -> f64 {
        let (width, height) = self.overlap(screen);
        width * height
    }

    /// The screen that has most of the window or, if none has any, the nearest.
    fn screen<'a>(&self, screens: &'a [Screen]) -> Option<&'a Screen> {
        let distance = |screen: &Screen| {
            let apart = |start: f64, length: f64, screen_start: f64, screen_length: f64| {
                (screen_start - start - length * screen.scale)
                    .max(start - screen_start - screen_length)
                    .max(0.0)
            };
            apart(self.x, self.width, screen.x, screen.width).hypot(apart(self.y, self.height, screen.y, screen.height))
        };
        screens.iter().min_by(|a, b| {
            self.area_on(b)
                .total_cmp(&self.area_on(a))
                .then(distance(a).total_cmp(&distance(b)))
        })
    }

    /// The place on the screens there are now: as it is if the window can be dragged from there and isn't too big for
    /// its screen, and otherwise moved wholly onto the nearest one, and made smaller if it has to be. One across
    /// several screens isn't too big.
    fn fitted(self, screens: &[Screen]) -> Place {
        let Some(screen) = self.screen(screens) else {
            return self;
        };
        let grip = GRIP.0.min(self.width);
        let reachable = screens.iter().any(|screen| {
            let (width, height) = self.part_on(screen, GRIP.1);
            width >= grip && height >= GRIP.1 / 2.0
        });
        let (width, height) = (screen.width / screen.scale, screen.height / screen.scale);
        let fits = self.width <= width + SLACK && self.height <= height + SLACK;
        let shown: f64 = screens.iter().map(|screen| self.area_on(screen)).sum();
        if reachable && (fits || shown >= self.width * self.height * 0.95) {
            return self;
        }
        self.moved_into(screen)
    }

    /// Wholly on `screen`, as near to where it was as that allows.
    fn moved_into(self, screen: &Screen) -> Place {
        let width = self.width.min(screen.width / screen.scale);
        let height = self.height.min(screen.height / screen.scale);
        Place {
            x: self.x.min(screen.x + screen.width - width * screen.scale).max(screen.x),
            y: self
                .y
                .min(screen.y + screen.height - height * screen.scale)
                .max(screen.y),
            width,
            height,
            ..self
        }
    }

    /// What to keep now the window is at `self`, when `kept` was kept before. A maximized window keeps the place it goes
    /// back to, on the screen it's maximized on.
    fn after(self, kept: Option<Place>, screens: &[Screen]) -> Place {
        let Some(kept) = kept.filter(|_| self.maximized) else {
            return self;
        };
        let back = Place {
            maximized: true,
            ..kept
        };
        match self.screen(screens) {
            Some(screen) if back.screen(screens) != Some(screen) => back.moved_into(screen),
            _ => back.fitted(screens),
        }
    }

    fn is_sane(&self) -> bool {
        let within = |value: f64, least: f64| value >= least && value <= LIMIT;
        within(self.x, -LIMIT) && within(self.y, -LIMIT) && within(self.width, 1.0) && within(self.height, 1.0)
    }
}

/// The window's place, and the file it's kept in.
pub struct Store {
    path: PathBuf,
    place: Option<Place>,
    /// Counts the window's changes, so the last of several close together is the one that's saved.
    changes: u64,
}

/// The managed store.
pub struct WindowPlace(Mutex<Store>);

impl Store {
    /// A file that's missing or can't be read gives no place, and the window opens as if for the first time. It isn't
    /// set aside as the settings are, since all it loses is where the window was.
    fn load(path: PathBuf) -> Store {
        let place = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Place>(&bytes).ok())
            .filter(Place::is_sane);
        Store {
            path,
            place,
            changes: 0,
        }
    }

    /// Keeps `place`, and writes it if it changed.
    fn keep(&mut self, place: Place) -> std::io::Result<()> {
        if self.place == Some(place) {
            return Ok(());
        }
        let Value::Object(mut stored) = serde_json::to_value(place)? else {
            return Ok(());
        };
        stored.insert("version".into(), VERSION.into());
        storage::write(&self.path, &stored)?;
        self.place = Some(place);
        Ok(())
    }

    /// Where to put the new window, which opened at `opened`: where it was last, on a screen that's there. Opened for
    /// the first time, it stays, and that's noted, so one maximized before it's ever moved has a place to go back to.
    fn opening(&mut self, opened: Option<Place>, screens: &[Screen]) -> Option<Place> {
        if self.place.is_none() {
            self.place = opened;
            return None;
        }
        self.place.map(|place| place.fitted(screens))
    }

    /// Notes a change of the window's place. Says whether it's the first since the last was saved, whose saving waits
    /// for the rest.
    fn note_change(&mut self) -> bool {
        self.changes += 1;
        self.changes == 1
    }

    /// Whether nothing has changed since `seen` changes, so the place can be saved, and changes are counted anew.
    fn settled(&mut self, seen: &mut u64) -> bool {
        if self.changes == *seen {
            self.changes = 0;
            return true;
        }
        *seen = self.changes;
        false
    }

    /// Keeps where the window is now.
    fn save(&mut self, now: Place, screens: &[Screen]) -> std::io::Result<()> {
        self.keep(now.after(self.place, screens))
    }
}

/// Reads the window's place from `path` and keeps it for the app.
pub fn manage<R: Runtime>(app: &AppHandle<R>, path: PathBuf) {
    app.manage(WindowPlace(Mutex::new(Store::load(path))));
}

/// Puts the new window, not yet shown, where it was when it was last open, on a screen that's there.
pub fn restore<R: Runtime>(window: &WebviewWindow<R>) {
    let Some(state) = window.try_state::<WindowPlace>() else {
        return;
    };
    // Asked before the lock is taken, as in [`save`].
    let (opened, screens) = (current(window), screens(window));
    let place = lock(&state).opening(opened, &screens);
    if let Some(place) = place {
        put_back(window, place);
    }
}

/// Moves the window onto a screen that's there if its own went while it was closed (APP-8.4).
pub fn bring_on_screen<R: Runtime>(window: &WebviewWindow<R>) {
    let (Some(state), Some(now)) = (window.try_state::<WindowPlace>(), current(window)) else {
        return;
    };
    let screens = screens(window);
    if now.fitted(&screens) != now {
        let kept = lock(&state).place;
        put_back(window, now.after(kept, &screens).fitted(&screens));
    }
}

/// Puts the window in `place`, and maximizes it from there if it was.
fn put_back<R: Runtime>(window: &WebviewWindow<R>, place: Place) {
    let _ = put(window, &place);
    if place.maximized {
        let _ = window.maximize();
    }
}

/// The window was moved or resized: its place is saved once it has settled.
pub fn changed<R: Runtime>(app: &AppHandle<R>) {
    let Some(state) = app.try_state::<WindowPlace>() else {
        return;
    };
    if !lock(&state).note_change() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<WindowPlace>();
        let mut seen = 0;
        loop {
            std::thread::sleep(SETTLED);
            if lock(&state).settled(&mut seen) {
                break;
            }
        }
        // On the main thread, as closing saves it, so this never writes an older place over that one's.
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || save(&handle));
    });
}

/// Saves the window's place now, as it closes or the app quits. One that can't be written is tried again at the next
/// change. One closed in full screen isn't saved until it has left, since Tauri says it has as soon as it starts to.
pub fn save<R: Runtime>(app: &AppHandle<R>) {
    let (Some(state), Some(window)) = (app.try_state::<WindowPlace>(), app.get_webview_window(MAIN_WINDOW)) else {
        return;
    };
    if crate::window_closed(app).leaving_full_screen {
        return;
    }
    // Asked before the lock is taken: off the main thread, these wait for it, which may be waiting for the lock.
    let Some(place) = current(&window) else {
        return;
    };
    let screens = screens(&window);
    let _ = lock(&state).save(place, &screens);
}

fn lock(state: &WindowPlace) -> std::sync::MutexGuard<'_, Store> {
    state.0.lock().expect("the window's place's lock isn't poisoned")
}

/// Where the window is now, or nothing when it's minimized or in full screen, which aren't places to come back to.
fn current<R: Runtime>(window: &WebviewWindow<R>) -> Option<Place> {
    if window.is_minimized().ok()? || window.is_fullscreen().ok()? {
        return None;
    }
    let scale = window.scale_factor().ok()?;
    let position = window.outer_position().ok()?;
    let size = window.outer_size().ok()?.to_logical::<f64>(scale);
    let per_unit = if cfg!(target_os = "macos") { scale } else { 1.0 };
    let place = Place {
        x: f64::from(position.x) / per_unit,
        y: f64::from(position.y) / per_unit,
        width: size.width,
        height: size.height,
        maximized: window.is_maximized().ok()?,
    };
    place.is_sane().then_some(place)
}

/// Gives the window `place`'s position and size.
fn put<R: Runtime>(window: &WebviewWindow<R>, place: &Place) -> tauri::Result<()> {
    let position: Position = if cfg!(target_os = "macos") {
        tauri::LogicalPosition::new(place.x, place.y).into()
    } else {
        tauri::PhysicalPosition::new(place.x.round() as i32, place.y.round() as i32).into()
    };
    // Moved first, so it has its screen's scale when it's sized.
    window.set_position(position)?;
    window.set_size(LogicalSize::new(place.width, place.height))?;
    // The size set is the content's, and what the title bar and borders add depends on the system and the scale, so
    // it's measured and taken off.
    let outer = window.outer_size()?.to_logical::<f64>(window.scale_factor()?);
    let (width, height) = (
        (outer.width - place.width).max(0.0),
        (outer.height - place.height).max(0.0),
    );
    if width > 0.0 || height > 0.0 {
        window.set_size(LogicalSize::new(
            (place.width - width).max(1.0),
            (place.height - height).max(1.0),
        ))?;
    }
    // The Mac sizes a window from its bottom corner.
    window.set_position(position)
}

/// The screens there are now.
fn screens<R: Runtime>(window: &WebviewWindow<R>) -> Vec<Screen> {
    window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(screen)
        .collect()
}

fn screen(monitor: &Monitor) -> Screen {
    let area = monitor.work_area();
    // The Mac's screens are side by side in points, which Tauri multiplies by each one's own scale.
    let (per_unit, scale) = if cfg!(target_os = "macos") {
        (monitor.scale_factor(), 1.0)
    } else {
        (1.0, monitor.scale_factor())
    };
    Screen {
        x: f64::from(area.position.x) / per_unit,
        y: f64::from(area.position.y) / per_unit,
        width: f64::from(area.size.width) / per_unit,
        height: f64::from(area.size.height) / per_unit,
        scale,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: Screen = screen_at(0.0, 30.0, 1500.0, 900.0, 1.0);
    /// Beside the laptop's, to its right.
    const EXTERNAL: Screen = screen_at(1500.0, 0.0, 2560.0, 1440.0, 1.0);

    const fn screen_at(x: f64, y: f64, width: f64, height: f64, scale: f64) -> Screen {
        Screen {
            x,
            y,
            width,
            height,
            scale,
        }
    }

    fn place(x: f64, y: f64, width: f64, height: f64) -> Place {
        Place {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    #[test]
    fn app_1_4_a_window_on_a_screen_stays_where_it_was() {
        let screens = [LAPTOP, EXTERNAL];
        for kept in [
            place(100.0, 100.0, 1100.0, 800.0),
            place(1600.0, 10.0, 2000.0, 1300.0),
            // Partly off the side or the bottom, but still there to drag.
            place(-900.0, 100.0, 1100.0, 800.0),
            place(100.0, 880.0, 1100.0, 800.0),
            // Across both screens, wider than the laptop's.
            place(200.0, 40.0, 2200.0, 850.0),
            // Windows' invisible borders around one that fills half the screen.
            place(-7.0, 30.0, 764.0, 907.0),
        ] {
            assert_eq!(kept.fitted(&screens), kept);
        }
        // No screens known, so nothing to go by.
        let far = place(9000.0, 0.0, 800.0, 600.0);
        assert_eq!(far.fitted(&[]), far);
    }

    #[test]
    fn app_1_4_a_window_whose_monitor_is_gone_opens_on_the_one_left() {
        assert_eq!(
            place(1600.0, 10.0, 1100.0, 800.0).fitted(&[LAPTOP]),
            place(400.0, 30.0, 1100.0, 800.0)
        );
        // Too big for the one left.
        assert_eq!(
            place(1600.0, 10.0, 2000.0, 1300.0).fitted(&[LAPTOP]),
            place(0.0, 30.0, 1500.0, 900.0)
        );
        // The gone one was where the one left is now.
        assert_eq!(
            place(50.0, 50.0, 2000.0, 1300.0).fitted(&[LAPTOP]),
            place(0.0, 30.0, 1500.0, 900.0)
        );
        // Its title bar is above the screen, or too little of it shows.
        assert_eq!(
            place(100.0, -300.0, 1100.0, 800.0).fitted(&[LAPTOP]),
            place(100.0, 30.0, 1100.0, 800.0)
        );
        assert_eq!(
            place(1450.0, 100.0, 1100.0, 800.0).fitted(&[LAPTOP]),
            place(400.0, 100.0, 1100.0, 800.0)
        );
        // Maximized, it stays so.
        let maximized = Place {
            maximized: true,
            ..place(1600.0, 10.0, 1100.0, 800.0)
        };
        assert!(maximized.fitted(&[LAPTOP]).maximized);
    }

    #[test]
    fn app_1_6_a_window_is_measured_at_its_own_screens_scale() {
        // Windows' pixels: 150% is 1280 by 800 logical ones.
        let scaled = screen_at(0.0, 0.0, 1920.0, 1200.0, 1.5);
        let kept = place(60.0, 60.0, 1200.0, 700.0);
        assert_eq!(kept.fitted(&[scaled]), kept);
        assert_eq!(
            place(5000.0, 0.0, 1400.0, 700.0).fitted(&[scaled]),
            place(0.0, 0.0, 1280.0, 700.0)
        );
        assert_eq!(
            place(5000.0, 0.0, 1000.0, 600.0).fitted(&[scaled]),
            place(420.0, 0.0, 1000.0, 600.0)
        );
    }

    #[test]
    fn app_1_4_app_1_6_screens_of_different_scales_side_by_side() {
        // Windows' pixels: a laptop at 150% (1280 by 800 logical ones), and a screen at 100% to its right.
        let laptop = screen_at(0.0, 0.0, 1920.0, 1200.0, 1.5);
        let external = screen_at(1920.0, 0.0, 2560.0, 1440.0, 1.0);
        let screens = [laptop, external];
        // As big as each screen allows, at its own scale.
        for kept in [place(0.0, 0.0, 1280.0, 800.0), place(1920.0, 0.0, 2560.0, 1440.0)] {
            assert_eq!(kept.fitted(&screens), kept);
        }
        // Over the edge between them, it's on the one with most of it.
        assert_eq!(place(1500.0, 0.0, 1000.0, 700.0).screen(&screens), Some(&external));
        assert_eq!(place(900.0, 0.0, 1000.0, 700.0).screen(&screens), Some(&laptop));
        // With the external one gone, it's sized for the laptop's scale.
        assert_eq!(
            place(2000.0, 100.0, 2000.0, 700.0).fitted(&[laptop]),
            place(0.0, 100.0, 1280.0, 700.0)
        );
        // Maximized on the laptop since, it goes back to a place there.
        let filling = Place {
            maximized: true,
            ..place(0.0, 0.0, 1280.0, 800.0)
        };
        assert_eq!(
            filling.after(Some(place(2000.0, 100.0, 1000.0, 700.0)), &screens),
            Place {
                maximized: true,
                ..place(420.0, 100.0, 1000.0, 700.0)
            }
        );
    }

    #[test]
    fn app_1_4_a_new_window_goes_where_it_was_and_a_first_one_stays_and_is_noted() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(dir.path().join("window.json"));
        let opened = place(200.0, 100.0, 1100.0, 800.0);
        assert_eq!(store.opening(Some(opened), &[LAPTOP]), None);
        // Maximized before it's ever moved, it has that place to go back to.
        let filling = Place {
            maximized: true,
            ..place(0.0, 30.0, 1500.0, 900.0)
        };
        store.save(filling, &[LAPTOP]).expect("written");
        let kept = Place {
            maximized: true,
            ..opened
        };
        let mut again = Store::load(dir.path().join("window.json"));
        let elsewhere = place(0.0, 30.0, 800.0, 600.0);
        assert_eq!(again.opening(Some(elsewhere), &[LAPTOP]), Some(kept));
        // On a screen that's gone since, it opens on the one left.
        again
            .save(place(1600.0, 40.0, 1100.0, 800.0), &[LAPTOP, EXTERNAL])
            .expect("written");
        assert_eq!(
            again.opening(Some(elsewhere), &[LAPTOP]),
            Some(place(400.0, 40.0, 1100.0, 800.0))
        );
    }

    #[test]
    fn app_1_4_changes_close_together_are_saved_once_when_the_last_has_settled() {
        let dir = tempfile::tempdir().expect("dir");
        let mut store = Store::load(dir.path().join("window.json"));
        assert!(store.note_change(), "the first waits for the rest");
        assert!(!store.note_change());
        let mut seen = 0;
        assert!(!store.settled(&mut seen));
        assert!(!store.note_change(), "still moving");
        assert!(!store.settled(&mut seen));
        assert!(store.settled(&mut seen));
        assert!(store.note_change(), "the next change waits anew");
    }

    #[test]
    fn app_1_4_a_maximized_window_keeps_the_place_it_goes_back_to() {
        let screens = [LAPTOP, EXTERNAL];
        let before = place(100.0, 100.0, 1100.0, 800.0);
        let filling = Place {
            maximized: true,
            ..place(0.0, 30.0, 1500.0, 900.0)
        };
        let kept = filling.after(Some(before), &screens);
        assert_eq!(
            kept,
            Place {
                maximized: true,
                ..before
            }
        );
        // Maximized on the other screen since, it goes back to a place there.
        let other = Place {
            maximized: true,
            ..place(1500.0, 0.0, 2560.0, 1440.0)
        };
        assert_eq!(
            other.after(Some(kept), &screens),
            Place {
                x: 1500.0,
                maximized: true,
                ..before
            }
        );
        // That place's screen has gone.
        assert_eq!(
            filling.after(Some(place(1600.0, 10.0, 1100.0, 800.0)), &[LAPTOP]),
            Place {
                maximized: true,
                ..place(400.0, 30.0, 1100.0, 800.0)
            }
        );
        // No longer maximized, it's where it is.
        assert_eq!(before.after(Some(kept), &screens), before);
        assert_eq!(filling.after(None, &screens), filling);
    }

    #[test]
    fn app_1_4_the_place_is_the_same_after_a_restart() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("config").join("window.json");
        let kept = Place {
            maximized: true,
            ..place(-1200.5, 20.0, 733.0 + 1.0 / 3.0, 600.0)
        };
        let mut store = Store::load(path.clone());
        assert_eq!(store.place, None);
        store.keep(kept).expect("written");
        assert_eq!(Store::load(path).place, Some(kept));
    }

    #[test]
    fn app_1_4_a_place_that_cannot_be_read_is_none_and_is_replaced() {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("window.json");
        for text in [
            "",
            "not json",
            "{}",
            r#"{"x":0,"y":0,"width":0,"height":600,"maximized":false}"#,
            r#"{"x":0,"y":1e300,"width":800,"height":600,"maximized":false}"#,
        ] {
            std::fs::write(&path, text).expect("write");
            let mut store = Store::load(path.clone());
            assert_eq!(store.place, None, "{text}");
            let kept = place(1.0, 2.0, 800.0, 600.0);
            store.keep(kept).expect("written");
            assert_eq!(Store::load(path.clone()).place, Some(kept));
        }
    }
}
