//! Swiping sideways on the trackpad for Back and Forward, on the Mac (APP-3.3), as Safari does. A page hears of the
//! scrolling a swipe makes but not of when the fingers lift, nor of the system's own setting for swiping, so this
//! follows the gesture in the system's events and the front end decides what it means there.

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSEventPhase, NSEventType, NSWindow};
use serde::Serialize;
use std::cell::Cell;
use std::ptr::NonNull;
use tauri::{Runtime, WebviewWindow};

/// How far the fingers move sideways before it's a swipe, in points.
const FAR_ENOUGH: f64 = 60.0;
/// How many times further sideways than up or down a swipe goes, so scrolling at a slant isn't one.
const SIDEWAYS: f64 = 2.0;

/// A swipe that has ended.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Swipe {
    /// -1 for Back, the fingers having moved right, and 1 for Forward.
    by: i8,
    /// How long it took, in milliseconds, so the front end can tell what was scrolled by it.
    duration: f64,
}

/// Two fingers on the trackpad, from when they start to move until they lift.
#[derive(Debug, Clone, Copy, Default)]
struct Gesture {
    started: Option<f64>,
    /// How far they've gone right, less how far left.
    x: f64,
    /// How far they've gone up and down in all, so scrolling down and back up at a slant isn't a swipe.
    y: f64,
}

impl Gesture {
    /// Follows one scrolling event, at `time` in seconds. The scrolling that goes on once the fingers have lifted has
    /// no phase of its own, and neither has a mouse wheel's, so neither counts.
    fn follow(&mut self, phase: NSEventPhase, x: f64, y: f64, time: f64) -> Option<Swipe> {
        if phase.contains(NSEventPhase::Began) {
            *self = Self {
                started: Some(time),
                x: 0.0,
                y: 0.0,
            };
        }
        let started = self.started?;
        self.x += x;
        self.y += y.abs();
        if phase.contains(NSEventPhase::Cancelled) {
            *self = Self::default();
        } else if phase.contains(NSEventPhase::Ended) {
            let Self { x, y, .. } = std::mem::take(self);
            if x.abs() >= FAR_ENOUGH && x.abs() >= SIDEWAYS * y {
                return Some(Swipe {
                    by: if x > 0.0 { -1 } else { 1 },
                    duration: (time - started) * 1000.0,
                });
            }
        }
        None
    }
}

/// Whether a key is held that gives scrolling another meaning: ⇧ turns it sideways, and ⌘ and ⌃ zoom.
pub fn modified(flags: NSEventModifierFlags) -> bool {
    flags.intersects(
        NSEventModifierFlags::Shift
            | NSEventModifierFlags::Control
            | NSEventModifierFlags::Option
            | NSEventModifierFlags::Command,
    )
}

/// Calls `swiped` on the main thread after each swipe in `window`, for as long as the app runs: of two fingers where
/// System Settings lets them swipe between pages, and of three where it has those. One over a dialog isn't the
/// window's.
pub fn on_swipe<R: Runtime>(window: &WebviewWindow<R>, swiped: impl Fn(Swipe) + 'static) -> tauri::Result<()> {
    let window: *mut NSWindow = window.ns_window()?.cast();
    // SAFETY: Tauri gives its window's NSWindow, which is alive here, on the main thread, where windows are made.
    let Some(window) = (unsafe { Retained::retain(window) }) else {
        return Ok(());
    };
    let gesture = Cell::new(Gesture::default());
    let block = RcBlock::new(move |event: NonNull<NSEvent>| {
        // SAFETY: the system passes an event that's alive for the call.
        let seen = unsafe { event.as_ref() };
        let here = MainThreadMarker::new()
            .and_then(|main| seen.window(main))
            .is_some_and(|over| over == window);
        let swipe = if !here || modified(seen.modifierFlags()) {
            gesture.set(Gesture::default());
            None
        } else if seen.r#type() == NSEventType::Swipe {
            let x = seen.deltaX();
            (x != 0.0).then_some(Swipe {
                by: if x > 0.0 { -1 } else { 1 },
                duration: 0.0,
            })
        } else {
            let mut following = gesture.get();
            let swipe = following.follow(
                seen.phase(),
                seen.scrollingDeltaX(),
                seen.scrollingDeltaY(),
                seen.timestamp(),
            );
            gesture.set(following);
            swipe.filter(|_| NSEvent::isSwipeTrackingFromScrollEventsEnabled())
        };
        if let Some(swipe) = swipe {
            swiped(swipe);
        }
        // The event goes on to the window, which scrolls as it would have.
        event.as_ptr()
    });
    // SAFETY: the block returns the event it was given, and the system calls it on the main thread alone, where it was
    // made, so what it holds needn't be `Send`.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::ScrollWheel | NSEventMask::Swipe, &block)
    };
    // The system keeps the monitor until it's removed, which it never is.
    drop(monitor);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two fingers moving by each of `moves` in turn, a tenth of a second apart, then lifting.
    fn swipe(moves: &[(f64, f64)], end: NSEventPhase) -> Option<Swipe> {
        let mut gesture = Gesture::default();
        let mut time = 5.0;
        assert_eq!(gesture.follow(NSEventPhase::Began, 0.0, 0.0, time), None);
        for &(x, y) in moves {
            time += 0.1;
            assert_eq!(gesture.follow(NSEventPhase::Changed, x, y, time), None);
        }
        let swipe = gesture.follow(end, 0.0, 0.0, time);
        // The scrolling that goes on afterwards is no part of it.
        assert_eq!(gesture.follow(NSEventPhase::empty(), 500.0, 0.0, time + 0.1), None);
        assert_eq!(gesture.follow(NSEventPhase::Ended, 0.0, 0.0, time + 0.2), None);
        swipe
    }

    #[test]
    fn app_3_3_fingers_moving_right_are_back_and_left_are_forward() {
        let back = swipe(&[(40.0, 2.0), (40.0, -5.0)], NSEventPhase::Ended).expect("a swipe");
        assert_eq!(back.by, -1);
        assert!((back.duration - 200.0).abs() < 0.001);
        let forward = swipe(&[(-40.0, 0.0), (-40.0, 0.0)], NSEventPhase::Ended).expect("a swipe");
        assert_eq!(forward.by, 1);
    }

    #[test]
    fn app_3_3_a_key_that_gives_scrolling_another_meaning_makes_it_no_swipe() {
        assert!(modified(NSEventModifierFlags::Shift));
        assert!(modified(NSEventModifierFlags::Command | NSEventModifierFlags::CapsLock));
        assert!(!modified(NSEventModifierFlags::CapsLock));
        assert!(!modified(NSEventModifierFlags::empty()));
    }

    #[test]
    fn app_3_3_a_short_slanted_returned_or_cancelled_move_is_no_swipe() {
        assert_eq!(swipe(&[(30.0, 0.0)], NSEventPhase::Ended), None);
        assert_eq!(swipe(&[(80.0, 60.0)], NSEventPhase::Ended), None);
        assert_eq!(swipe(&[(80.0, 0.0), (-70.0, 0.0)], NSEventPhase::Ended), None);
        // Down and back up, drifting sideways.
        assert_eq!(swipe(&[(35.0, 300.0), (35.0, -300.0)], NSEventPhase::Ended), None);
        assert_eq!(swipe(&[(80.0, 0.0)], NSEventPhase::Cancelled), None);
    }
}
