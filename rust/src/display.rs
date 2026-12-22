//! The screens Windows has.

use windows::Win32::Foundation::{LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetThreadDpiAwarenessContext};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowExW, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    MONITORINFOF_PRIMARY,
};
use windows::core::{BOOL, PCWSTR, w};

pub type Size = (u32, u32);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Monitor {
    /// Windows' own name, such as \\.\DISPLAY1. It can change when a driver restarts.
    pub device: String,
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
    pub main: bool,
}

impl Monitor {
    pub fn size(&self) -> Size {
        (self.width, self.height)
    }

    /// Whether any of this area is on the screen.
    fn touches(&self, area: RECT) -> bool {
        let (right, bottom) = (self.left + self.width as i32, self.top + self.height as i32);
        area.left < right && area.right > self.left && area.top < bottom && area.bottom > self.top
    }
}

/// Windows ties the way coordinates are counted to the thread. Call it first on every
/// thread that works with screens, or they are counted in scaled pixels.
pub fn use_real_pixels() {
    unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
}

/// The screens Windows has now, the main one first.
pub fn monitors() -> Vec<Monitor> {
    unsafe extern "system" fn add(handle: HMONITOR, _: HDC, _: *mut RECT, found: LPARAM) -> BOOL {
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        // SAFETY: `found` is the list below, which outlives the call. The larger structure is allowed here.
        unsafe {
            if GetMonitorInfoW(handle, (&raw mut info).cast::<MONITORINFO>()).as_bool() {
                let area = info.monitorInfo.rcMonitor;
                (*(found.0 as *mut Vec<Monitor>)).push(Monitor {
                    device: text(&info.szDevice),
                    left: area.left,
                    top: area.top,
                    width: (area.right - area.left) as u32,
                    height: (area.bottom - area.top) as u32,
                    main: info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY != 0,
                });
            }
        }
        true.into()
    }
    let mut found: Vec<Monitor> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(None, None, Some(add), LPARAM(&raw mut found as isize));
    }
    found.sort_by_key(|each| (!each.main, each.left, each.top));
    found
}

/// Whether the window of this program is on a screen. A folder can have the same name.
pub fn shows_our_window(monitor: &Monitor) -> bool {
    let mut last = None;
    unsafe {
        while let Ok(window) = FindWindowExW(None, last, PCWSTR::null(), w!("HubMods")) {
            last = Some(window);
            let (mut owner, mut area) = (0, RECT::default());
            GetWindowThreadProcessId(window, Some(&mut owner));
            if owner == GetCurrentProcessId()
                && IsWindowVisible(window).as_bool()
                && !IsIconic(window).as_bool()
                && GetWindowRect(window, &mut area).is_ok()
            {
                return monitor.touches(area);
            }
        }
    }
    false
}

/// The window in front, and where it is, counted from the corner of a screen.
pub fn front_window(monitor: &Monitor) -> Option<(isize, [i32; 4])> {
    unsafe {
        let window = GetForegroundWindow();
        let mut area = RECT::default();
        // Without the invisible rim that windows have for the mouse.
        let place = (&raw mut area).cast();
        DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, place, size_of::<RECT>() as u32).ok()?;
        let (left, top) = (monitor.left, monitor.top);
        let place = [area.left - left, area.top - top, area.right - left, area.bottom - top];
        monitor.touches(area).then_some((window.0 as isize, place))
    }
}

/// Text from one of Windows' fixed fields.
pub(crate) fn text(field: &[u16]) -> String {
    let end = field.iter().position(|&each| each == 0).unwrap_or(field.len());
    String::from_utf16_lossy(&field[..end])
}

/// The wanted screen, or the main one if it is gone or none was chosen.
pub fn choose<'a>(found: &'a [Monitor], device: &str) -> Option<&'a Monitor> {
    found.iter().find(|each| each.device == device).or(found.first())
}

/// `size` made small enough for `room`, never larger, in even numbers.
pub fn fit(size: Size, room: Size) -> Size {
    let (width, height) = (f64::from(size.0), f64::from(size.1));
    let scale = (f64::from(room.0) / width).min(f64::from(room.1) / height).min(1.0);
    let even = |side: f64| ((side * scale / 2.0).round() as u32 * 2).max(2);
    (even(width), even(height))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(device: &str, main: bool) -> Monitor {
        Monitor { device: device.into(), left: 0, top: 0, width: 800, height: 600, main }
    }

    #[test]
    fn chooses_the_wanted_screen_or_the_main_one() {
        let found = [monitor("A", true), monitor("B", false)];
        let chosen = |name| choose(&found, name).map(|each| each.device.as_str());
        assert_eq!([chosen("B"), chosen(""), chosen("gone")], [Some("B"), Some("A"), Some("A")]);
        assert_eq!(choose(&[], "A"), None);
    }

    #[test]
    fn knows_what_is_on_a_screen() {
        let screen = Monitor { left: -800, top: 100, ..monitor("A", false) };
        let area = |left, top, right, bottom| screen.touches(RECT { left, top, right, bottom });
        assert!(area(-10, 600, 500, 900) && area(-900, 0, 100, 800));
        assert!(!area(0, 100, 500, 600) && !area(-800, 700, 0, 900));
        assert!(!shows_our_window(&screen)); // tests have none
    }

    #[test]
    fn fits_a_screen_into_a_display() {
        assert_eq!(fit((2560, 1440), (1024, 600)), (1024, 576));
        assert_eq!(fit((1080, 1920), (1024, 600)), (338, 600));
        assert_eq!(fit((800, 600), (1920, 1080)), (800, 600)); // never enlarged
    }
}
