//! The icon next to the clock.
//!
//! It has an invisible window, which another start of HubMods finds to say that the user wants
//! to see it.

use std::cell::RefCell;

use hubmods::settings::Mode;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Shell::{
    NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_TIP, NIIF_NONE, NIM_ADD, NIM_DELETE, NIM_MODIFY, NOTIFYICONDATAW,
    Shell_NotifyIconW,
};
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{Error, HSTRING, PCWSTR, w};

const CLASS: PCWSTR = w!("HubMods-tray");
/// Something happened to the icon.
const ICON: u32 = WM_APP + 1;
/// Another start of HubMods wants to see the window.
const SHOW: u32 = WM_APP + 2;
/// The installer wants HubMods to end.
const END: u32 = WM_APP + 3;
const PROGRAM_ICON: PCWSTR = PCWSTR(1 as _);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Wish {
    Open,
    /// Show something on the Hub, or stop showing it.
    Show,
    Mode(Mode),
    Quit,
}

/// What Windows does with the PC.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Power {
    /// It is about to sleep, or to shut down. Windows waits for a moment.
    Leaves,
    /// It woke up, perhaps only by itself.
    Wakes,
    /// And somebody is there.
    UserIsBack,
}

type Hear = Box<dyn Fn(Wish)>;

struct Shared {
    hear: Hear,
    /// What is chosen and whether the Hub is to show it, for the marks in the menu.
    shows: Box<dyn Fn() -> (Mode, bool)>,
    power: Box<dyn Fn(Power)>,
    /// What Windows says when its bar starts anew, after a crash of Explorer.
    bar_is_back: u32,
}

thread_local! {
    static SHARED: RefCell<Option<Shared>> = const { RefCell::new(None) };
}

pub struct Tray(HWND);

impl Tray {
    /// Belongs to the thread that made it, which has to handle Windows' messages.
    pub fn new(
        hear: impl Fn(Wish) + 'static,
        shows: impl Fn() -> (Mode, bool) + 'static,
        power: impl Fn(Power) + 'static,
    ) -> Result<Self, Error> {
        unsafe {
            let program = GetModuleHandleW(None)?.into();
            let bar_is_back = RegisterWindowMessageW(w!("TaskbarCreated"));
            SHARED.set(Some(Shared {
                hear: Box::new(hear),
                shows: Box::new(shows),
                power: Box::new(power),
                bar_is_back,
            }));
            let class =
                WNDCLASSW { lpfnWndProc: Some(handle), hInstance: program, lpszClassName: CLASS, ..Default::default() };
            RegisterClassW(&class);
            // A window like any other, though never shown: those for messages only hear nothing
            // about the bar.
            let window = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                CLASS,
                w!(""),
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                Some(program),
                None,
            )?;
            let tray = Self(window);
            add(window);
            Ok(tray)
        }
    }

    /// Says something in a bubble.
    pub fn say(&self, title: &str, text: &str) {
        let mut about = icon(self.0);
        about.uFlags = NIF_INFO;
        about.dwInfoFlags = NIIF_NONE;
        put(&mut about.szInfoTitle, title);
        put(&mut about.szInfo, text);
        let _ = unsafe { Shell_NotifyIconW(NIM_MODIFY, &about) };
    }
}

impl Drop for Tray {
    fn drop(&mut self) {
        unsafe {
            let _ = Shell_NotifyIconW(NIM_DELETE, &icon(self.0));
            let _ = DestroyWindow(self.0);
        }
        SHARED.set(None);
    }
}

/// Asks a HubMods that is running already to show its window, or to quit.
pub fn tell_the_other(quit: bool) {
    unsafe {
        if let Ok(window) = FindWindowW(CLASS, None) {
            // Only the program the user just started may bring a window to the front.
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let _ = PostMessageW(Some(window), if quit { END } else { SHOW }, WPARAM(0), LPARAM(0));
        }
    }
}

fn icon(window: HWND) -> NOTIFYICONDATAW {
    NOTIFYICONDATAW { cbSize: size_of::<NOTIFYICONDATAW>() as u32, hWnd: window, uID: 1, ..Default::default() }
}

fn put(field: &mut [u16], text: &str) {
    let room = field.len() - 1;
    for (place, letter) in field[..room].iter_mut().zip(text.encode_utf16()) {
        *place = letter;
    }
}

fn add(window: HWND) {
    let mut about = icon(window);
    about.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    about.uCallbackMessage = ICON;
    put(&mut about.szTip, "HubMods");
    unsafe {
        let size = GetSystemMetrics(SM_CXSMICON);
        let program = GetModuleHandleW(None).map(Into::into).ok();
        let picture = LoadImageW(program, PROGRAM_ICON, IMAGE_ICON, size, size, LR_DEFAULTCOLOR);
        about.hIcon =
            picture.map_or_else(|_| LoadIconW(None, IDI_APPLICATION).unwrap_or_default(), |icon| HICON(icon.0));
        let _ = Shell_NotifyIconW(NIM_ADD, &about);
    }
}

fn hear(wish: Wish) {
    SHARED.with_borrow(|shared| {
        if let Some(shared) = shared {
            (shared.hear)(wish);
        }
    });
}

fn menu(window: HWND) -> Option<Wish> {
    let (mode, shows) = SHARED.with_borrow(|shared| shared.as_ref().map(|shared| (shared.shows)()))?;
    unsafe {
        let menu = CreatePopupMenu().ok()?;
        let tick = if shows { MF_CHECKED } else { MF_UNCHECKED };
        let _ = AppendMenuW(menu, MF_STRING, 1, w!("Open HubMods"));
        let _ = AppendMenuW(menu, MF_SEPARATOR, 0, None);
        for (number, (each, name)) in
            (4..).zip(Mode::ALL.into_iter().zip([w!("Deck"), w!("Display"), w!("Panel"), w!("DashHub")]))
        {
            let _ = AppendMenuW(menu, MF_STRING, number, name);
            if each == mode {
                let _ = CheckMenuRadioItem(menu, number as u32, number as u32, number as u32, MF_BYCOMMAND.0);
            }
        }
        let _ = AppendMenuW(menu, MF_STRING | tick, 2, w!("Show it on my screen"));
        let _ = AppendMenuW(menu, MF_SEPARATOR, 0, None);
        let _ = AppendMenuW(menu, MF_STRING, 3, w!("Quit"));
        let _ = SetMenuDefaultItem(menu, 1, 0);
        let mut at = POINT::default();
        let _ = GetCursorPos(&mut at);
        let _ = SetForegroundWindow(window); // or the menu stays open after a click elsewhere
        let chosen =
            TrackPopupMenu(menu, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON, at.x, at.y, None, window, None);
        let _ = DestroyMenu(menu);
        match chosen.0 {
            1 => Some(Wish::Open),
            2 => Some(Wish::Show),
            3 => Some(Wish::Quit),
            number => Mode::ALL.get((number as usize).wrapping_sub(4)).copied().map(Wish::Mode),
        }
    }
}

fn tell(power: Power) {
    SHARED.with_borrow(|shared| {
        if let Some(shared) = shared {
            (shared.power)(power);
        }
    });
}

extern "system" fn handle(window: HWND, message: u32, word: WPARAM, long: LPARAM) -> LRESULT {
    match message {
        ICON => match long.0 as u32 {
            WM_LBUTTONUP | NIN_BALLOONUSERCLICK => hear(Wish::Open),
            WM_RBUTTONUP | WM_CONTEXTMENU => {
                if let Some(wish) = menu(window) {
                    hear(wish);
                }
            }
            _ => {}
        },
        SHOW => hear(Wish::Open),
        END => hear(Wish::Quit),
        WM_POWERBROADCAST => {
            match word.0 as u32 {
                PBT_APMSUSPEND => tell(Power::Leaves),
                PBT_APMRESUMEAUTOMATIC => tell(Power::Wakes),
                PBT_APMRESUMESUSPEND => tell(Power::UserIsBack),
                _ => {}
            }
            return LRESULT(1);
        }
        WM_ENDSESSION if word.0 != 0 => tell(Power::Leaves),
        _ if SHARED.with_borrow(|shared| shared.as_ref().is_some_and(|shared| shared.bar_is_back == message)) => {
            add(window);
        }
        _ => return unsafe { DefWindowProcW(window, message, word, long) },
    }
    LRESULT(0)
}

/// A click on the bubble.
const NIN_BALLOONUSERCLICK: u32 = WM_USER + 5;

/// Asks a question with Yes and No.
pub fn asks(question: &str) -> bool {
    let answer = unsafe { MessageBoxW(None, &HSTRING::from(question), w!("HubMods"), MB_YESNO | MB_ICONQUESTION) };
    answer == IDYES
}
