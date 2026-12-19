//! Hiding the closed window once it has left full screen, on the Mac (APP-8.4). Tauri says a window is out of full
//! screen as soon as it starts to leave, and one hidden before it has left comes back, so this waits for the
//! system's own word that it has.

use block2::RcBlock;
use objc2::rc::Retained;
use objc2_app_kit::{NSWindow, NSWindowDidExitFullScreenNotification};
use objc2_foundation::{NSNotification, NSNotificationCenter};
use std::ptr::NonNull;
use tauri::{Runtime, WebviewWindow};

/// Calls `left` on the main thread each time `window` has left full screen, for as long as the app runs.
pub fn on_left<R: Runtime>(window: &WebviewWindow<R>, left: impl Fn() + 'static) -> tauri::Result<()> {
    let window: *mut NSWindow = window.ns_window()?.cast();
    // SAFETY: Tauri gives its window's NSWindow, which is alive here, on the main thread, where windows are made.
    let Some(window) = (unsafe { Retained::retain(window) }) else {
        return Ok(());
    };
    let block = RcBlock::new(move |_: NonNull<NSNotification>| left());
    // SAFETY: the notification comes from this window alone, which posts it on the main thread, so the block, which
    // isn't `Send`, never runs on another.
    let observer = unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(NSWindowDidExitFullScreenNotification),
            Some(&window),
            None,
            &block,
        )
    };
    // The main window lasts as long as the app on the Mac, and the center keeps the observer.
    drop(observer);
    Ok(())
}
