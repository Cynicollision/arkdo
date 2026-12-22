//! Windows' text size (APP-9.3). Its webview follows it by itself, by making the whole page larger, so a page has less
//! room in the same window. The sizes the app gives its windows grow with it.

use tauri::{AppHandle, Runtime};

/// A window's size, in logical pixels, made larger by the text size set, up to what fits the screen.
pub fn sized<R: Runtime>(app: &AppHandle<R>, size: (f64, f64)) -> (f64, f64) {
    let scale = text_scale();
    if scale <= 1.0 {
        return size;
    }
    let largest = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| monitor.work_area().size.to_logical::<f64>(monitor.scale_factor()))
        .map(|area| (area.width, area.height));
    sized_for(size, scale, largest)
}

/// A size with Windows' text `scale`, which its webview makes the whole page larger by, and no larger than
/// fits a screen's `largest`, its title bar aside. A page that doesn't fit scrolls (APP-9.3).
fn sized_for(size: (f64, f64), scale: f64, largest: Option<(f64, f64)>) -> (f64, f64) {
    const TITLE_BAR: f64 = 40.0;
    let (width, height) = largest.unwrap_or((f64::INFINITY, f64::INFINITY));
    ((size.0 * scale).min(width), (size.1 * scale).min(height - TITLE_BAR))
}

/// How much larger than usual Windows is set to show text, from 1 to 2.25: **Settings → Accessibility → Text size**.
#[cfg(windows)]
fn text_scale() -> f64 {
    use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW};
    use windows_sys::w;
    let mut percent = 0_u32;
    let mut size = size_of::<u32>() as u32;
    // SAFETY: the names are NUL-terminated, and `percent` has the room `size` says.
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Accessibility"),
            w!("TextScaleFactor"),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            (&raw mut percent).cast(),
            &raw mut size,
        )
    };
    // There's no value until it's first set.
    if read == 0 {
        f64::from(percent.clamp(100, 225)) / 100.0
    } else {
        1.0
    }
}

/// The Mac has no such setting for other apps.
#[cfg(not(windows))]
fn text_scale() -> f64 {
    1.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_9_3_a_window_grows_with_windows_text_size_up_to_the_screen() {
        let screen = Some((1280.0, 680.0));
        assert_eq!(sized_for((520.0, 440.0), 1.0, screen), (520.0, 440.0));
        assert_eq!(sized_for((520.0, 440.0), 1.5, None), (780.0, 660.0));
        assert_eq!(sized_for((520.0, 440.0), 1.5, screen), (780.0, 640.0));
        assert_eq!(sized_for((380.0, 300.0), 1.5, screen), (570.0, 450.0));
    }

    #[test]
    fn app_9_3_the_text_size_set_is_in_windows_range() {
        assert!((1.0..=2.25).contains(&text_scale()));
    }
}
