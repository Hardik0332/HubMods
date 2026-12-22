//! Passes fingers on to Windows, as if the screen had a touch panel.

use std::collections::BTreeMap;

use windows::Win32::Foundation::{POINT, RECT};
use windows::Win32::UI::Input::Pointer::{
    InitializeTouchInjection, InjectTouchInput, POINTER_FLAG_DOWN, POINTER_FLAG_INCONTACT, POINTER_FLAG_INRANGE,
    POINTER_FLAG_UP, POINTER_FLAG_UPDATE, POINTER_FLAGS, POINTER_TOUCH_INFO, TOUCH_FEEDBACK_DEFAULT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    PT_TOUCH, TOUCH_MASK_CONTACTAREA, TOUCH_MASK_ORIENTATION, TOUCH_MASK_PRESSURE,
};
use windows::core::Error;

pub const FINGERS: u32 = 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Down,
    Move,
    Up,
}

pub struct Touch {
    /// Where each finger is, counted in pixels of the whole desktop.
    down: BTreeMap<u32, (i32, i32)>,
}

impl Touch {
    pub fn new() -> Result<Self, Error> {
        unsafe { InitializeTouchInjection(FINGERS, TOUCH_FEEDBACK_DEFAULT)? };
        Ok(Self { down: BTreeMap::new() })
    }

    pub fn holds_any(&self) -> bool {
        !self.down.is_empty()
    }

    pub fn finger(&mut self, number: u32, kind: Kind, at: (i32, i32)) -> Result<(), Error> {
        if number >= FINGERS || (kind == Kind::Down) == self.down.contains_key(&number) {
            return Ok(());
        }
        if kind != Kind::Up {
            self.down.insert(number, at); // a finger is lifted where it was
        }
        let told = self.tell(|each| if each == number { kind } else { Kind::Move });
        if kind == Kind::Up {
            self.down.remove(&number);
        }
        told
    }

    /// Windows forgets fingers that it hears nothing about for a moment.
    pub fn hold(&mut self) -> Result<(), Error> {
        self.tell(|_| Kind::Move)
    }

    pub fn lift_all(&mut self) -> Result<(), Error> {
        let told = self.tell(|_| Kind::Up);
        self.down.clear();
        told
    }

    fn tell(&mut self, kind: impl Fn(u32) -> Kind) -> Result<(), Error> {
        if self.down.is_empty() {
            return Ok(());
        }
        let touches: Vec<_> = self.down.iter().map(|(&number, &at)| touch(number, kind(number), at)).collect();
        let told = unsafe { InjectTouchInput(&touches) };
        if told.is_err() {
            self.down.clear(); // Windows has let go of them
        }
        told
    }
}

fn touch(number: u32, kind: Kind, (x, y): (i32, i32)) -> POINTER_TOUCH_INFO {
    let near = POINTER_FLAG_INRANGE | POINTER_FLAG_INCONTACT;
    let flags: POINTER_FLAGS = match kind {
        Kind::Down => POINTER_FLAG_DOWN | near,
        Kind::Move => POINTER_FLAG_UPDATE | near,
        Kind::Up => POINTER_FLAG_UP,
    };
    let mut touch = POINTER_TOUCH_INFO::default();
    touch.pointerInfo.pointerType = PT_TOUCH;
    touch.pointerInfo.pointerId = number;
    touch.pointerInfo.pointerFlags = flags;
    touch.pointerInfo.ptPixelLocation = POINT { x, y };
    touch.touchMask = TOUCH_MASK_CONTACTAREA | TOUCH_MASK_ORIENTATION | TOUCH_MASK_PRESSURE;
    touch.rcContact = RECT { left: x - 2, top: y - 2, right: x + 2, bottom: y + 2 };
    touch.orientation = 90;
    touch.pressure = 32000;
    touch
}
