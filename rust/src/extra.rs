//! The extra monitor: one that exists only in Windows, so that the desktop can grow onto the Hub.
//!
//! It comes from the Virtual Display Driver (see THIRD_PARTY_NOTICES.md), whose files are part
//! of this program. `install` and `remove` need administrator rights, so HubMods starts itself
//! once more for them (`ask_windows`). Turning the monitor on and off does not: Windows then
//! attaches it to the desktop or detaches it, like a real one. One that another program
//! installed is left alone.

use std::collections::BTreeSet;
use std::ffi::c_void;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::thread::sleep;
use std::time::{Duration, Instant};

use log::warn;
use windows::Win32::Devices::DeviceAndDriverInstallation::*;
use windows::Win32::Devices::Properties::{DEVPKEY_Device_DriverInfPath, DEVPROPTYPE};
use windows::Win32::Foundation::{CloseHandle, HWND, POINTL};
use windows::Win32::Graphics::Gdi::{
    CDS_NORESET, CDS_UPDATEREGISTRY, ChangeDisplaySettingsExW, DEVMODEW, DISP_CHANGE_SUCCESSFUL,
    DISPLAY_DEVICE_ATTACHED_TO_DESKTOP, DISPLAY_DEVICEW, DM_DISPLAYFREQUENCY, DM_PELSHEIGHT, DM_PELSWIDTH, DM_POSITION,
    EnumDisplayDevicesW,
};
use windows::Win32::System::Threading::{GetExitCodeProcess, INFINITE, WaitForSingleObject};
use windows::Win32::UI::Shell::{SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, SW_HIDE};
use windows::core::{BOOL, Error, GUID, HSTRING, PCWSTR, w};
use windows_registry::LOCAL_MACHINE;

use crate::display::{Size, text};
use crate::stream::Extra;

const HARDWARE: PCWSTR = w!("Root\\MttVDD");
const DISPLAY: GUID = GUID::from_u128(0x4D36E968_E325_11CE_BFC1_08002BE10318);
/// Where the driver looks for the folder with its settings.
const KEY: &str = r"SOFTWARE\MikeTheTech\VirtualDisplayDriver";
/// Says that HubMods installed it, and which publishers Windows trusts since.
const OURS: &str = r"SOFTWARE\HubMods\Screen";
const TRUST: &str = r"SOFTWARE\Microsoft\SystemCertificates\TrustedPublisher\Certificates";
/// Nest Hub, Nest Hub Max, others.
const SIZES: [Size; 4] = [(1024, 600), (1280, 800), (1280, 720), (1920, 1080)];
const RATE: u32 = 60;
/// So long a new monitor may take to join the desktop.
const APPEARS: Duration = Duration::from_secs(10);
const NO_WINDOW: u32 = 0x0800_0000;

/// What HubMods starts itself with.
pub const ADD: &str = "--add-screen";
pub const REMOVE: &str = "--remove-screen";
// How that ends, or with the number of a Windows error.
const FINE: u32 = 0;
const RESTART: u32 = 3010;
const UNKNOWN: u32 = 1;
const ALREADY_THERE: u32 = 183;
const REFUSED: u32 = 1223;

const FILES: [(&str, &[u8]); 3] = [
    ("MttVDD.cat", include_bytes!("../../driver/MttVDD.cat")),
    ("MttVDD.dll", include_bytes!("../../driver/MttVDD.dll")),
    ("MttVDD.inf", include_bytes!("../../driver/MttVDD.inf")),
];

/// Something about the monitor did not work, in words for the user.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScreenError {
    pub text: String,
    pub code: u32,
}

fn failed(what: &str, error: &Error) -> ScreenError {
    let whole = error.code().0.cast_unsigned();
    // Windows wraps its older numbers.
    let code = if whole >> 16 == 0x8007 { whole & 0xFFFF } else { whole };
    ScreenError {
        text: format!("{what}: {} ({code:#x})", error.message()),
        code: if code == 0 { UNKNOWN } else { code },
    }
}

fn other(text: String) -> ScreenError {
    ScreenError { text, code: UNKNOWN }
}

fn folder() -> PathBuf {
    let data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    PathBuf::from(data).join("HubMods").join("screen")
}

// ---- the devices of Windows

/// A list of devices, freed at the end.
struct Devices(HDEVINFO);

impl Drop for Devices {
    fn drop(&mut self) {
        let _ = unsafe { SetupDiDestroyDeviceInfoList(self.0) };
    }
}

fn blank() -> SP_DEVINFO_DATA {
    SP_DEVINFO_DATA { cbSize: size_of::<SP_DEVINFO_DATA>() as u32, ..Default::default() }
}

fn bytes_of(text: &mut [u16]) -> &mut [u8] {
    // SAFETY: two bytes for each letter, in the same memory and for as long.
    unsafe { std::slice::from_raw_parts_mut(text.as_mut_ptr().cast(), text.len() * 2) }
}

impl Devices {
    fn all() -> Result<Self, Error> {
        let list =
            unsafe { SetupDiGetClassDevsW(Some(&DISPLAY), PCWSTR::null(), None, SETUP_DI_GET_CLASS_DEVS_FLAGS(0))? };
        Ok(Self(list))
    }

    /// The virtual monitors in it, each with the name of its installed driver file.
    fn virtual_ones(&self) -> Vec<(SP_DEVINFO_DATA, String)> {
        let mut found = Vec::new();
        for number in 0.. {
            let mut device = blank();
            if unsafe { SetupDiEnumDeviceInfo(self.0, number, &mut device) }.is_err() {
                break;
            }
            let mut id = [0_u16; 256];
            let read = unsafe {
                SetupDiGetDeviceRegistryPropertyW(
                    self.0,
                    &device,
                    SPDRP_HARDWAREID,
                    None,
                    Some(bytes_of(&mut id)),
                    None,
                )
            };
            if read.is_ok() && is_virtual(&text(&id)) {
                let (mut file, mut kind) = ([0_u16; 260], DEVPROPTYPE::default());
                let place = Some(bytes_of(&mut file));
                let _ = unsafe {
                    SetupDiGetDevicePropertyW(self.0, &device, &DEVPKEY_Device_DriverInfPath, &mut kind, place, None, 0)
                };
                found.push((device, text(&file)));
            }
        }
        found
    }
}

fn is_virtual(id: &str) -> bool {
    id.eq_ignore_ascii_case(&unsafe { HARDWARE.to_string() }.unwrap_or_default())
}

pub fn installed() -> bool {
    Devices::all().is_ok_and(|devices| !devices.virtual_ones().is_empty())
}

/// Whether HubMods installed the monitor.
pub fn ours() -> bool {
    LOCAL_MACHINE.open(OURS).is_ok()
}

/// "ready", "none", or "other" for one that another program installed.
pub fn state() -> &'static str {
    match (installed(), ours()) {
        (false, _) => "none",
        (true, true) => "ready",
        (true, false) => "other",
    }
}

// ---- installing

/// The publishers whose drivers Windows installs without asking.
fn trusted() -> BTreeSet<String> {
    LOCAL_MACHINE.open(TRUST).and_then(|key| Ok(key.keys()?.collect())).unwrap_or_default()
}

fn remember_trust(before: &BTreeSet<String>) {
    let new: Vec<String> = trusted().difference(before).cloned().collect();
    let new: Vec<&str> = new.iter().map(String::as_str).collect();
    if let Err(error) = LOCAL_MACHINE.create(OURS).and_then(|key| key.set_multi_string("Trusted", &new)) {
        warn!("cannot note whom Windows trusts now: {error}");
    }
}

fn quietly(program: &str, words: &[&str]) -> Result<(), String> {
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let path = PathBuf::from(windows).join("System32").join(program);
    let output =
        Command::new(path).args(words).creation_flags(NO_WINDOW).output().map_err(|error| error.to_string())?;
    if output.status.success() { Ok(()) } else { Err(format!("{program} ended with {}", output.status)) }
}

/// Unpacks the driver and its settings. Only administrators may change them, because a service
/// of Windows reads them.
fn unpack() -> Result<PathBuf, String> {
    let folder = folder();
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let (everyone, local_service) = ("*S-1-5-32-545:(OI)(CI)RX", "*S-1-5-19:(OI)(CI)RX");
    let (system, administrators) = ("*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F");
    let mut words = vec![folder.to_str().ok_or("a folder without a name")?, "/inheritance:r"];
    for right in [everyone, local_service, system, administrators] {
        words.extend(["/grant:r", right]);
    }
    quietly("icacls.exe", &words)?;
    let settings = settings_text();
    let settings = [("vdd_settings.xml", settings.as_bytes())];
    for (name, bytes) in FILES.into_iter().chain(settings) {
        fs::write(folder.join(name), bytes).map_err(|error| error.to_string())?;
    }
    Ok(folder)
}

/// The driver's settings: one monitor, with the sizes of the displays we know.
fn settings_text() -> String {
    let sizes: String = SIZES
        .iter()
        .map(|(width, height)| {
            format!(
                "<resolution><width>{width}</width><height>{height}</height><refresh_rate>{RATE}</refresh_rate></resolution>"
            )
        })
        .collect();
    format!(
        "<?xml version='1.0' encoding='utf-8'?>\n<vdd_settings><monitors><count>1</count></monitors>\
         <gpu><friendlyname>default</friendlyname></gpu><global><g_refresh_rate>{RATE}</g_refresh_rate></global>\
         <resolutions>{sizes}</resolutions>\
         <logging><SendLogsThroughPipe>false</SendLogsThroughPipe><logging>false</logging>\
         <debuglogging>false</debuglogging></logging></vdd_settings>\n"
    )
}

/// Our own window, if it is open.
fn window() -> Option<HWND> {
    unsafe { FindWindowW(None, w!("HubMods")) }.ok()
}

/// Adds the monitor. True if Windows wants a restart.
fn install() -> Result<bool, ScreenError> {
    if installed() {
        let text = "A virtual monitor of this kind is already installed".into();
        return Err(ScreenError { text, code: ALREADY_THERE });
    }
    let folder = unpack().map_err(other)?;
    let before = trusted();
    let note = |key: &str| LOCAL_MACHINE.create(key).map_err(|error| failed("Windows did not save a setting", &error));
    note(OURS)?;
    let path = folder.to_string_lossy();
    note(KEY)?.set_string("VDDPATH", &*path).map_err(|error| failed("Windows did not save a setting", &error))?;
    let added = add_device(&folder.join("MttVDD.inf"));
    remember_trust(&before);
    let restart = added.inspect_err(|_| _ = remove())?;
    // Windows adds a new monitor to the desktop by itself. It should wait until a display shows it.
    let until = Instant::now() + APPEARS;
    while Instant::now() < until {
        if let Some((_, true)) = find() {
            let _ = turn_off();
            break;
        }
        sleep(Duration::from_millis(200));
    }
    Ok(restart)
}

fn add_device(driver: &std::path::Path) -> Result<bool, ScreenError> {
    let mut restart = BOOL(0);
    let mut device = blank();
    // A list of texts, so it ends with two zeros.
    let mut id: Vec<u16> = unsafe { HARDWARE.as_wide() }.iter().copied().chain([0, 0]).collect();
    unsafe {
        let list = SetupDiCreateDeviceInfoList(Some(&DISPLAY), None);
        let devices = Devices(list.map_err(|error| failed("Windows did not add the device", &error))?);
        SetupDiCreateDeviceInfoW(devices.0, w!("Display"), &DISPLAY, None, None, DICD_GENERATE_ID, Some(&mut device))
            .and_then(|()| {
                SetupDiSetDeviceRegistryPropertyW(devices.0, &mut device, SPDRP_HARDWAREID, Some(bytes_of(&mut id)))
            })
            .and_then(|()| SetupDiCallClassInstaller(DIF_REGISTERDEVICE, devices.0, Some(&device)))
            .map_err(|error| failed("Windows did not add the device", &error))?;
        // Windows may ask whether to trust the publisher. In front of our window, or it stays hidden.
        let file = HSTRING::from(driver.as_os_str());
        UpdateDriverForPlugAndPlayDevicesW(window(), HARDWARE, &file, INSTALLFLAG_FORCE, Some(&mut restart))
            .map_err(|error| failed("Windows did not install the driver", &error))?;
    }
    Ok(restart.as_bool())
}

/// Takes away all that `install` added. True if Windows wants a restart.
fn remove() -> Result<bool, ScreenError> {
    if !ours() {
        return Ok(false);
    }
    let (mut restart, mut drivers) = (false, BTreeSet::new());
    let devices = Devices::all().map_err(|error| failed("Windows did not list its monitors", &error))?;
    for (device, driver) in devices.virtual_ones() {
        let mut again = BOOL(0);
        unsafe { DiUninstallDevice(HWND::default(), devices.0, &device, 0, Some(&mut again)) }
            .map_err(|error| failed("Windows did not remove the monitor", &error))?;
        restart |= again.as_bool();
        drivers.insert(driver);
    }
    drop(devices);
    for driver in drivers.iter().filter(|each| each.to_lowercase().starts_with("oem")) {
        unsafe { SetupUninstallOEMInfW(&HSTRING::from(driver.as_str()), SUOI_FORCEDELETE, None) }
            .ok()
            .map_err(|error| failed("Windows did not remove the driver", &error))?;
    }
    let publishers = LOCAL_MACHINE.open(OURS).and_then(|key| key.get_multi_string("Trusted")).unwrap_or_default();
    for publisher in publishers {
        if quietly("certutil.exe", &["-delstore", "TrustedPublisher", &publisher]).is_err() {
            warn!("Windows still trusts the publisher {publisher}");
        }
    }
    for path in [KEY, OURS] {
        let _ = LOCAL_MACHINE.remove_tree(path);
        let (parent, _) = path.rsplit_once('\\').expect("both have one");
        let empty = LOCAL_MACHINE.open(parent).is_ok_and(|key| {
            key.keys().is_ok_and(|mut all| all.next().is_none())
                && key.values().is_ok_and(|mut all| all.next().is_none())
        });
        if empty {
            let _ = LOCAL_MACHINE.remove_tree(parent);
        }
    }
    let _ = fs::remove_dir_all(folder());
    if let Some(parent) = folder().parent() {
        let _ = fs::remove_dir(parent); // unless something else is in it
    }
    Ok(restart)
}

// ---- asking for administrator rights

/// Starts this program with administrator rights to do `what` (ADD or REMOVE), and waits.
/// True if Windows wants a restart.
pub fn ask_windows(what: &str) -> Result<bool, ScreenError> {
    let program = std::env::current_exe().map_err(|error| other(error.to_string()))?;
    let (program, words) = (HSTRING::from(program.as_os_str()), HSTRING::from(what));
    let mut started = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
        hwnd: window().unwrap_or_default(),
        lpVerb: w!("runas"),
        lpFile: PCWSTR(program.as_ptr()),
        lpParameters: PCWSTR(words.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };
    let mut code = UNKNOWN;
    unsafe {
        ShellExecuteExW(&mut started).map_err(|error| {
            let error = failed("Windows could not start the change", &error);
            if error.code == REFUSED {
                let text = "Windows did not get your permission, so nothing was changed.".into();
                return ScreenError { text, code: REFUSED };
            }
            error
        })?;
        WaitForSingleObject(started.hProcess, INFINITE);
        let _ = GetExitCodeProcess(started.hProcess, &mut code);
        let _ = CloseHandle(started.hProcess);
    }
    match code {
        FINE => Ok(false),
        RESTART => Ok(true),
        ALREADY_THERE => Err(ScreenError {
            text: "Another program has already installed a virtual monitor of this kind.".into(),
            code,
        }),
        _ => Err(failed("Windows did not do it", &Error::from_hresult(windows::core::HRESULT::from_win32(code)))),
    }
}

/// What the program started by `ask_windows` does. Returns how it ended.
pub fn as_administrator(what: &str) -> u32 {
    let done = if what == ADD { install() } else { remove() };
    match done {
        Ok(false) => FINE,
        Ok(true) => RESTART,
        Err(error) => error.code,
    }
}

// ---- on and off

/// Windows' name of the monitor (\\.\DISPLAY9) and whether the desktop uses it.
/// The number changes when the driver restarts, so nothing may remember the name.
pub fn find() -> Option<(String, bool)> {
    for number in 0.. {
        let mut device = DISPLAY_DEVICEW { cb: size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() };
        if !unsafe { EnumDisplayDevicesW(PCWSTR::null(), number, &mut device, 0) }.as_bool() {
            break;
        }
        if is_virtual(&text(&device.DeviceID)) {
            let attached = device.StateFlags.contains(DISPLAY_DEVICE_ATTACHED_TO_DESKTOP);
            return Some((text(&device.DeviceName), attached));
        }
    }
    None
}

fn change(device: &str, mode: &DEVMODEW) -> Result<(), String> {
    let none: Option<*const c_void> = None;
    let mut result = unsafe {
        ChangeDisplaySettingsExW(&HSTRING::from(device), Some(mode), None, CDS_UPDATEREGISTRY | CDS_NORESET, none)
    };
    if result == DISP_CHANGE_SUCCESSFUL {
        result = unsafe { ChangeDisplaySettingsExW(PCWSTR::null(), None, None, Default::default(), none) };
    }
    if result == DISP_CHANGE_SUCCESSFUL {
        Ok(())
    } else {
        Err(format!("Windows did not change the extra monitor ({})", result.0))
    }
}

fn mode(fields: windows::Win32::Graphics::Gdi::DEVMODE_FIELD_FLAGS) -> DEVMODEW {
    DEVMODEW { dmSize: size_of::<DEVMODEW>() as u16, dmFields: fields, ..Default::default() }
}

/// Adds the monitor to the desktop with its corner at `at`.
pub fn turn_on(size: Size, (x, y): (i32, i32)) -> Result<(), String> {
    let (device, _) = find().ok_or("The extra monitor is not installed")?;
    let mut mode = mode(DM_POSITION | DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY);
    mode.Anonymous1.Anonymous2.dmPosition = POINTL { x, y };
    (mode.dmPelsWidth, mode.dmPelsHeight, mode.dmDisplayFrequency) = (size.0, size.1, RATE);
    change(&device, &mode)
}

/// Takes the monitor off the desktop. Windows moves its windows to the others.
pub fn turn_off() -> Result<(), String> {
    match find() {
        Some((device, true)) => change(&device, &mode(DM_POSITION | DM_PELSWIDTH | DM_PELSHEIGHT)),
        _ => Ok(()),
    }
}

/// The largest size of ours that fits a display with this many pixels.
pub fn size_for(room: Size) -> Size {
    let fitting = SIZES.into_iter().filter(|size| size.0 <= room.0 && size.1 <= room.1);
    fitting.max_by_key(|size| size.0 * size.1).unwrap_or(SIZES[0])
}

/// For the picture stream.
pub struct Monitor;

impl Extra for Monitor {
    fn ours(&mut self) -> bool {
        ours()
    }
    fn find(&mut self) -> Option<(String, bool)> {
        find()
    }
    fn size_for(&self, room: Size) -> Size {
        size_for(room)
    }
    fn turn_on(&mut self, size: Size, at: (i32, i32)) -> Result<(), String> {
        turn_on(size, at)
    }
    fn turn_off(&mut self) -> Result<(), String> {
        turn_off()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::fingerprint;

    #[test]
    fn size_for_a_display() {
        for (room, size) in [
            ((1024, 600), (1024, 600)),
            ((1280, 800), (1280, 800)),
            ((1920, 1200), (1920, 1080)),
            ((800, 480), (1024, 600)),
        ] {
            assert_eq!(size_for(room), size);
        }
    }

    #[test]
    fn settings() {
        let text = settings_text();
        assert!(text.contains("<count>1</count>"));
        // The first size is what Windows starts with.
        assert!(text.contains("<resolutions><resolution><width>1024</width><height>600</height>"));
        assert_eq!(text.matches("<resolution>").count(), SIZES.len());
    }

    /// Windows refuses the files if one byte differs.
    #[test]
    fn the_driver_is_the_released_one() {
        let starts = FILES.map(|(name, bytes)| (name, fingerprint(bytes)[..8].to_string()));
        let known = [("MttVDD.cat", "ee3501e3"), ("MttVDD.dll", "b0e39e6e"), ("MttVDD.inf", "2cb2bbf7")];
        assert_eq!(starts, known.map(|(name, start)| (name, start.to_string())));
    }

    #[test]
    fn numbers_of_errors() {
        let code = |number: u32| failed("x", &Error::from_hresult(windows::core::HRESULT::from_win32(number))).code;
        assert_eq!([code(REFUSED), code(5), code(0xE000_0247)], [REFUSED, 5, 0xE000_0247]);
    }

    #[test]
    fn looking_changes_nothing() {
        assert!(["none", "ready", "other"].contains(&state()));
        assert_eq!(installed(), find().is_some());
    }
}
