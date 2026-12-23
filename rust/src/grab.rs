//! Takes pictures of one screen in one size, with the mouse pointer.

use std::ffi::c_void;
use std::time::Instant;

use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, COLORONCOLOR, CreateCompatibleDC, CreateDIBSection, DIB_RGB_COLORS, DeleteDC,
    DeleteObject, GdiFlush, GetDC, HALFTONE, HBITMAP, HDC, HGDIOBJ, ReleaseDC, SRCCOPY, SelectObject,
    SetStretchBltMode, StretchBlt,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CURSOR_SHOWING, CURSORINFO, DI_NORMAL, DrawIconEx, GetCursorInfo, GetIconInfo, HCURSOR, ICONINFO,
};
use windows::core::Error;

use crate::card::{Card, Frame};
use crate::display::{Monitor, Size};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Grab {
    New,
    /// Nothing happened on the screen, so `pixels` are still right.
    Same,
    /// Windows shows its lock screen or asks for permission.
    Locked,
}

#[derive(Clone, Copy, PartialEq)]
struct Pointer {
    shape: HCURSOR,
    at: (i32, i32), // of its top left corner in the picture
}

pub struct Grabber {
    monitor: Monitor,
    size: Size,
    /// The graphics card, or none where that does not work and Windows' old way has to do.
    card: Option<Card>,
    canvas: Canvas,
    /// The picture without the pointer, so that the pointer can move without a new one.
    plain: Vec<u8>,
    pointer: Option<Pointer>,
    at: Option<Instant>,
}

impl Grabber {
    /// Has to stay on the thread that made it.
    pub fn new(monitor: Monitor, size: Size) -> Result<Self, Error> {
        let card = Card::new(&monitor, size).ok();
        Self::with(monitor, size, card)
    }

    /// Without the graphics card.
    pub fn plain(monitor: Monitor, size: Size) -> Result<Self, Error> {
        Self::with(monitor, size, None)
    }

    fn with(monitor: Monitor, size: Size, card: Option<Card>) -> Result<Self, Error> {
        let plain = vec![0; (size.0 * size.1 * 4) as usize];
        Ok(Self { canvas: Canvas::new(size)?, monitor, size, card, plain, pointer: None, at: None })
    }

    /// When the last picture came onto the screen, as far as that is known.
    pub fn at(&self) -> Option<Instant> {
        self.at
    }

    pub fn uses_card(&self) -> bool {
        self.card.is_some()
    }

    /// The picture, blue first, four bytes for each pixel. The fourth means nothing.
    pub fn pixels(&self) -> &[u8] {
        self.canvas.pixels()
    }

    pub fn grab(&mut self) -> Grab {
        let mut new = true;
        match self.card.as_mut().map(|card| card.next(&mut self.plain)) {
            Some(Ok(Frame::New)) => {}
            Some(Ok(Frame::Same)) => new = false,
            Some(Ok(Frame::Locked)) => return Grab::Locked,
            // Nothing moved since it started, so the card has no picture yet.
            Some(Ok(Frame::NotYet)) => {
                if !self.copy() {
                    return Grab::Locked;
                }
            }
            Some(Err(_)) | None => {
                self.card = None;
                if !self.copy() {
                    return Grab::Locked;
                }
            }
        }
        let pointer = self.pointer();
        if !new && pointer == self.pointer {
            return Grab::Same;
        }
        self.pointer = pointer;
        self.at = self.card.as_ref().filter(|_| new).and_then(Card::painted);
        self.canvas.pixels_mut().copy_from_slice(&self.plain);
        if let Some(Pointer { shape, at }) = pointer {
            unsafe {
                let _ = DrawIconEx(self.canvas.memory, at.0, at.1, shape.into(), 0, 0, 0, None, DI_NORMAL);
                let _ = GdiFlush();
            }
        }
        Grab::New
    }

    /// Windows' old way. Slow for a large screen, but it works everywhere.
    fn copy(&mut self) -> bool {
        let Monitor { left, top, width, height, .. } = self.monitor;
        let (columns, rows) = (self.size.0 as i32, self.size.1 as i32);
        let done = unsafe {
            let screen = GetDC(None);
            SetStretchBltMode(self.canvas.memory, if self.size == (width, height) { COLORONCOLOR } else { HALFTONE });
            let (width, height) = (width as i32, height as i32);
            let done =
                StretchBlt(self.canvas.memory, 0, 0, columns, rows, Some(screen), left, top, width, height, SRCCOPY);
            let _ = GdiFlush();
            ReleaseDC(None, screen);
            done.as_bool()
        };
        if done {
            self.plain.copy_from_slice(self.canvas.pixels());
        }
        done
    }

    /// The pointer, if it is on this screen. In its real size, or it would be too small to see.
    fn pointer(&self) -> Option<Pointer> {
        let mut info = CURSORINFO { cbSize: size_of::<CURSORINFO>() as u32, ..Default::default() };
        let mut icon = ICONINFO::default();
        unsafe {
            GetCursorInfo(&mut info).ok()?;
            if info.flags != CURSOR_SHOWING {
                return None;
            }
            GetIconInfo(info.hCursor.into(), &mut icon).ok()?;
            let _ = DeleteObject(icon.hbmMask.into());
            if !icon.hbmColor.is_invalid() {
                let _ = DeleteObject(icon.hbmColor.into());
            }
        }
        let (x, y) = (info.ptScreenPos.x - self.monitor.left, info.ptScreenPos.y - self.monitor.top);
        if x < 0 || y < 0 || x >= self.monitor.width as i32 || y >= self.monitor.height as i32 {
            return None;
        }
        let scale = f64::from(self.size.0) / f64::from(self.monitor.width);
        let place = |at: i32, tip: u32| (f64::from(at) * scale).round() as i32 - tip as i32;
        Some(Pointer { shape: info.hCursor, at: (place(x, icon.xHotspot), place(y, icon.yHotspot)) })
    }
}

/// A picture in memory that Windows can draw on.
struct Canvas {
    memory: HDC,
    bitmap: HBITMAP,
    before: HGDIOBJ,
    bits: *mut c_void,
    length: usize,
}

impl Canvas {
    fn new((width, height): Size) -> Result<Self, Error> {
        let about = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                biHeight: -(height as i32), // from top to bottom
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        unsafe {
            let memory = CreateCompatibleDC(None);
            let mut bits = std::ptr::null_mut();
            let bitmap = CreateDIBSection(Some(memory), &about, DIB_RGB_COLORS, &mut bits, None, 0)
                .inspect_err(|_| _ = DeleteDC(memory))?;
            let before = SelectObject(memory, bitmap.into());
            Ok(Self { memory, bitmap, before, bits, length: (width * height * 4) as usize })
        }
    }

    fn pixels(&self) -> &[u8] {
        // SAFETY: Windows keeps this memory until the bitmap is deleted, which only `drop` does.
        unsafe { std::slice::from_raw_parts(self.bits.cast(), self.length) }
    }

    fn pixels_mut(&mut self) -> &mut [u8] {
        // SAFETY: as above, and Windows only draws on it in calls that borrow the canvas.
        unsafe { std::slice::from_raw_parts_mut(self.bits.cast(), self.length) }
    }
}

impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe {
            SelectObject(self.memory, self.before);
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.memory);
        }
    }
}
