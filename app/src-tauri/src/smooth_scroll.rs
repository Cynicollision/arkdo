//! Smooth scrolling with a mouse wheel, on the Mac (APP-3.6). WebKit moves a page at once by all that a wheel's notch
//! scrolls, and has no working switch to ease it, so this takes each notch from the system's events and sends the
//! window the same distance in small steps, as a trackpad's scrolling comes. What's under the pointer then scrolls as
//! it would have, whether the document, the tree or an expanded diagram.

use crate::swipe::modified;
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::{MainThreadMarker, Message};
use objc2_app_kit::{NSEvent, NSEventMask, NSWindow, NSWorkspace};
use objc2_core_graphics::{CGEvent, CGEventField};
use objc2_foundation::{NSRunLoop, NSRunLoopCommonModes, NSTimer};
use std::cell::RefCell;
use std::ptr::{NonNull, null_mut};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Runtime};

/// How far WebKit scrolls for a line, in points. A wheel's notch is given in lines.
const LINE: f64 = 40.0;
/// How long a glide takes to cover about two thirds of what's left, in seconds. Nearly all of it is done in 0.2 s.
const PACE: f64 = 0.06;
/// How often a step is sent, in seconds: as often as the fastest of the Mac's screens is drawn.
const EVERY: f64 = 1.0 / 120.0;
/// What's left once a glide has arrived, in points: at most this. A step of a whole point with exactly this left would
/// only go as far past.
const ARRIVED: f64 = 0.5;

/// Whether the setting is on (PREF-2.7). Kept here so a notch never waits for the settings' lock, which is held
/// while they're written.
static ON: AtomicBool = AtomicBool::new(true);

/// Turns smooth scrolling on or off, from the next notch.
pub fn set(on: bool) {
    ON.store(on, Ordering::Relaxed);
}

/// What's left to scroll, in points, across and down.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Glide {
    x: f64,
    y: f64,
}

impl Glide {
    /// Adds a notch. One the other way ends what was left, so turning the wheel back answers at once.
    fn add(&mut self, x: f64, y: f64) {
        self.x = added(self.x, x);
        self.y = added(self.y, y);
    }

    /// The whole points to scroll after `elapsed` seconds more, which are taken from what's left. `None` once it has
    /// arrived.
    fn step(&mut self, elapsed: f64) -> Option<(i32, i32)> {
        if self.x.abs() <= ARRIVED && self.y.abs() <= ARRIVED {
            return None;
        }
        let share = 1.0 - (-elapsed / PACE).exp();
        Some((taken(&mut self.x, share), taken(&mut self.y, share)))
    }
}

fn added(left: f64, notch: f64) -> f64 {
    if left * notch < 0.0 { notch } else { left + notch }
}

/// Takes a share of what's left, in whole points: at least one, so the end of a glide doesn't creep.
fn taken(left: &mut f64, share: f64) -> i32 {
    if left.abs() <= ARRIVED {
        return 0;
    }
    let step = left.signum() * (left.abs() * share).round().max(1.0);
    *left -= step;
    // Whole points well within range: a notch is at most some thousands.
    #[allow(clippy::cast_possible_truncation)]
    let step = step as i32;
    step
}

/// The glide going on, and the notch it came from, whose window and place its steps are sent to.
struct Gliding {
    glide: Glide,
    notch: Retained<NSEvent>,
    window: Retained<NSWindow>,
    last: Instant,
    timer: Retained<NSTimer>,
}

impl Drop for Gliding {
    fn drop(&mut self) {
        self.timer.invalidate();
    }
}

/// Eases the mouse wheel's notches in the app's windows, for as long as the app runs. Called on the main thread.
pub fn ease<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    let gliding: Rc<RefCell<Option<Gliding>>> = Rc::default();
    let block = RcBlock::new(move |event: NonNull<NSEvent>| {
        // SAFETY: the system passes an event that's alive for the call.
        let seen = unsafe { event.as_ref() };
        match window_to_ease(&app, seen) {
            Some(window) => {
                notch(&gliding, seen, window);
                null_mut()
            }
            // Other scrolling ends the glide, and goes on to the window as it came.
            None => {
                gliding.take();
                event.as_ptr()
            }
        }
    });
    // SAFETY: the block returns the event it was given or none, and the system calls it on the main thread alone,
    // where it was made, so what it holds needn't be `Send`.
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::ScrollWheel, &block) };
    // The system keeps the monitor until it's removed, which it never is.
    drop(monitor);
}

/// The window whose scrolling is eased, if this is a wheel's notch over one of the app's pages with smooth scrolling
/// on. A trackpad's scrolling is already smooth, keys give the wheel other meanings, and the system's own dialogs
/// aren't Arkdo's to change. Nothing glides under **Reduce Motion** (APP-9.3).
fn window_to_ease<R: Runtime>(app: &AppHandle<R>, event: &NSEvent) -> Option<Retained<NSWindow>> {
    if !ON.load(Ordering::Relaxed)
        || event.hasPreciseScrollingDeltas()
        || !(event.phase() | event.momentumPhase()).is_empty()
        || modified(event.modifierFlags())
        || NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
    {
        return None;
    }
    let over = event.window(MainThreadMarker::new()?)?;
    [crate::MAIN_WINDOW, crate::small_window::PREFERENCES.label]
        .into_iter()
        .filter_map(|label| app.get_webview_window(label)?.ns_window().ok())
        .any(|window| window.cast_const().cast() == Retained::as_ptr(&over))
        .then_some(over)
}

/// Adds a notch to the glide going on in its window, or starts one.
fn notch(gliding: &Rc<RefCell<Option<Gliding>>>, event: &NSEvent, window: Retained<NSWindow>) {
    let (x, y) = (event.scrollingDeltaX() * LINE, event.scrollingDeltaY() * LINE);
    {
        let mut going = gliding.borrow_mut();
        if let Some(going) = going.as_mut().filter(|going| going.window == window) {
            going.glide.add(x, y);
            going.notch = event.retain();
            return;
        }
        let ticking = Rc::downgrade(gliding);
        let tick = RcBlock::new(move |_: NonNull<NSTimer>| {
            if let Some(gliding) = ticking.upgrade() {
                send_step(&gliding);
            }
        });
        // SAFETY: the timer is added to the main thread's run loop below, so its block, which isn't `Send`, runs there.
        let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(EVERY, true, &tick) };
        // SAFETY: as above. The common modes have it go on while the system tracks a menu or a drag.
        unsafe { NSRunLoop::currentRunLoop().addTimer_forMode(&timer, NSRunLoopCommonModes) };
        let now = Instant::now();
        // Replacing a glide in another window ends it.
        *going = Some(Gliding {
            glide: Glide { x, y },
            notch: event.retain(),
            window,
            // As if the last step was a step ago, so the first one, sent at once, is a whole one.
            last: now.checked_sub(Duration::from_secs_f64(EVERY)).unwrap_or(now),
            timer,
        });
    }
    // The first step answers the wheel at once.
    send_step(gliding);
}

/// Sends the glide's next step to its window, or ends it once it has arrived or its window has gone.
fn send_step(gliding: &RefCell<Option<Gliding>>) {
    let step = {
        let mut going = gliding.borrow_mut();
        let next = going
            .as_mut()
            .filter(|going| going.window.isVisible())
            .and_then(|going| {
                let now = Instant::now();
                let (x, y) = going.glide.step(now.duration_since(going.last).as_secs_f64())?;
                going.last = now;
                Some((going.window.clone(), step_event(&going.notch, x, y)?))
            });
        if next.is_none() {
            going.take();
        }
        next
    };
    // Sent with nothing borrowed, since the window may handle other events meanwhile.
    if let Some((window, step)) = step {
        window.sendEvent(&step);
    }
}

/// A step of `x` and `y` points as the system would send a trackpad's, at the notch's window and place.
fn step_event(notch: &NSEvent, x: i32, y: i32) -> Option<Retained<NSEvent>> {
    let event = CGEvent::new_copy(Some(&*notch.CGEvent()?))?;
    let whole = |field, value| CGEvent::set_integer_value_field(Some(&event), field, value);
    whole(CGEventField::ScrollWheelEventIsContinuous, 1);
    // The distance in lines, in points and in fractions of a point, which the first sets too, so it comes first.
    whole(CGEventField::ScrollWheelEventDeltaAxis1, 0);
    whole(CGEventField::ScrollWheelEventDeltaAxis2, 0);
    let exact = |field, value| CGEvent::set_double_value_field(Some(&event), field, f64::from(value));
    exact(CGEventField::ScrollWheelEventFixedPtDeltaAxis1, y);
    exact(CGEventField::ScrollWheelEventFixedPtDeltaAxis2, x);
    whole(CGEventField::ScrollWheelEventPointDeltaAxis1, y.into());
    whole(CGEventField::ScrollWheelEventPointDeltaAxis2, x.into());
    NSEvent::eventWithCGEvent(&event)
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2_app_kit::NSEventPhase;
    use objc2_core_graphics::CGScrollEventUnit;

    /// The steps of a glide down to its end, sent as often as they are.
    fn steps(glide: &mut Glide) -> Vec<i32> {
        std::iter::from_fn(|| glide.step(EVERY)).map(|(_, y)| y).collect()
    }

    #[test]
    fn app_3_6_a_notch_is_spread_over_steps_that_slow_down_and_go_as_far() {
        let mut glide = Glide::default();
        glide.add(0.0, -120.0);
        let steps = steps(&mut glide);
        assert_eq!(steps.iter().sum::<i32>(), -120);
        assert!(steps.is_sorted(), "it slows down: {steps:?}");
        let arrived = steps
            .iter()
            .scan(0, |sum, step| {
                *sum += step;
                Some(*sum)
            })
            .take_while(|&sum| sum > -110)
            .count();
        #[allow(clippy::cast_precision_loss)]
        let seconds = arrived as f64 * EVERY;
        assert!((0.08..0.2).contains(&seconds), "nearly there after {seconds} s");
    }

    #[test]
    fn app_3_6_another_notch_adds_to_the_glide_and_one_back_ends_it() {
        let mut glide = Glide::default();
        glide.add(0.0, 40.0);
        let (_, first) = glide.step(EVERY).expect("a step");
        glide.add(0.0, 40.0);
        assert_eq!(first + steps(&mut glide).iter().sum::<i32>(), 80);
        glide.add(0.0, 400.0);
        glide.add(0.0, -40.0);
        assert_eq!(steps(&mut glide).iter().sum::<i32>(), -40);
    }

    /// A mouse's speed makes its notches fractions of a line.
    #[test]
    fn app_3_6_a_notch_of_half_points_arrives() {
        for far in [0.5, 1.5, 2.5, 7.5, -12.5, 119.5] {
            let mut glide = Glide::default();
            glide.add(0.0, far);
            let steps: Vec<i32> = std::iter::from_fn(|| glide.step(EVERY))
                .map(|(_, y)| y)
                .take(1000)
                .collect();
            assert!(steps.len() < 1000, "{far} never arrives");
            assert!(
                (f64::from(steps.iter().sum::<i32>()) - far).abs() <= ARRIVED,
                "{far}: {steps:?}"
            );
        }
    }

    #[test]
    fn app_3_6_a_wheel_scrolls_sideways_too() {
        let mut glide = Glide::default();
        glide.add(80.0, 0.0);
        let across: i32 = std::iter::from_fn(|| glide.step(EVERY)).map(|(x, _)| x).sum();
        assert_eq!(across, 80);
    }

    #[test]
    fn app_3_6_a_step_is_sent_as_a_trackpads_scrolling() {
        let notch = CGEvent::new_scroll_wheel_event2(None, CGScrollEventUnit::Line, 1, -3, 0, 0).expect("an event");
        let notch = NSEvent::eventWithCGEvent(&notch).expect("an event");
        assert!(!notch.hasPreciseScrollingDeltas());
        assert!((notch.scrollingDeltaY() + 3.0).abs() < 0.001);
        let step = step_event(&notch, 5, -17).expect("a step");
        assert!(step.hasPreciseScrollingDeltas());
        assert!((step.scrollingDeltaX() - 5.0).abs() < 0.001);
        assert!((step.scrollingDeltaY() + 17.0).abs() < 0.001);
        assert_eq!(step.phase(), NSEventPhase::empty());
    }
}
