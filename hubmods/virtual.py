"""The virtual screen: a monitor that exists only in Windows, so that the desktop can grow onto the Hub.

It comes from the Virtual Display Driver (in `driver`, see THIRD_PARTY_NOTICES.md).
`install` and `remove` need administrator rights, so the app starts itself once more for
them (`ask_windows`). Turning the screen on and off does not: Windows then attaches it to
the desktop or detaches it, like a real monitor. One that another program installed is
left alone.
"""

from __future__ import annotations

import ctypes
import logging
import os
import shutil
import subprocess
import sys
import time
import winreg
from ctypes import wintypes as w
from pathlib import Path

from .display import _declare, _DisplayDevice, _enum_devices, _user32

log = logging.getLogger("hubmods.virtual")

ROOT = Path(__file__).resolve().parent.parent
DRIVER = ROOT / "driver"
HARDWARE = "Root\\MttVDD"
FOLDER = Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "HubMods" / "screen"
KEY = r"SOFTWARE\MikeTheTech\VirtualDisplayDriver"  # where the driver looks for its folder
OURS = r"SOFTWARE\HubMods\Screen"  # says that HubMods installed it, and which publishers Windows trusts since
TRUST = r"SOFTWARE\Microsoft\SystemCertificates\TrustedPublisher\Certificates"
SIZES = ((1024, 600), (1280, 800), (1280, 720), (1920, 1080))  # Nest Hub, Nest Hub Max, others
RATE = 60
APPEARS = 10  # seconds a new screen may take to join the desktop

EXTRA = "virtual"  # stands for this screen in the settings, because Windows' name for it changes
ADD, REMOVE = "--add-screen", "--remove-screen"  # what the app starts itself with
FINE, RESTART, UNKNOWN = 0, 3010, 1  # how that ends, or with the number of a Windows error
ALREADY_THERE, REFUSED = 183, 1223


class ScreenError(Exception):
    """Something about the virtual screen did not work, in words for the user."""

    def __init__(self, text: str, code: int = UNKNOWN) -> None:
        super().__init__(text)
        self.code = code


# ---- installing


class _Guid(ctypes.Structure):
    _fields_ = [("a", w.DWORD), ("b", w.WORD), ("c", w.WORD), ("d", ctypes.c_ubyte * 8)]


class _DeviceInfo(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("kind", _Guid), ("instance", w.DWORD), ("reserved", ctypes.c_void_p)]


class _PropertyKey(ctypes.Structure):
    _fields_ = [("group", _Guid), ("number", w.DWORD)]


_DISPLAY = _Guid(0x4D36E968, 0xE325, 0x11CE, (0xBF, 0xC1, 0x08, 0x00, 0x2B, 0xE1, 0x03, 0x18))
_INF_NAME = _PropertyKey(_Guid(0xA8B865DD, 0x2E3D, 0x4094, (0xAD, 0x97, 0xE5, 0x93, 0xA7, 0x0C, 0x75, 0xD6)), 5)
_setup = ctypes.WinDLL("setupapi", use_last_error=True)
_newdev = ctypes.WinDLL("newdev", use_last_error=True)
_info = ctypes.POINTER(_DeviceInfo)
_guid = ctypes.POINTER(_Guid)
_new_list = _declare(_setup, "SetupDiCreateDeviceInfoList", w.HANDLE, _guid, w.HWND)
_free_list = _declare(_setup, "SetupDiDestroyDeviceInfoList", w.BOOL, w.HANDLE)
_new_device = _declare(
    _setup, "SetupDiCreateDeviceInfoW", w.BOOL, w.HANDLE, w.LPCWSTR, _guid, w.LPCWSTR, w.HWND, w.DWORD, _info
)
_set_property = _declare(
    _setup, "SetupDiSetDeviceRegistryPropertyW", w.BOOL, w.HANDLE, _info, w.DWORD, ctypes.c_void_p, w.DWORD
)
_get_property = _declare(
    _setup, "SetupDiGetDeviceRegistryPropertyW", w.BOOL, w.HANDLE, _info, w.DWORD, ctypes.POINTER(w.DWORD),
    ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD),
)  # fmt: skip
_get_new_property = _declare(
    _setup, "SetupDiGetDevicePropertyW", w.BOOL, w.HANDLE, _info, ctypes.POINTER(_PropertyKey),
    ctypes.POINTER(w.DWORD), ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD), w.DWORD,
)  # fmt: skip
_call = _declare(_setup, "SetupDiCallClassInstaller", w.BOOL, w.DWORD, w.HANDLE, _info)
_devices = _declare(_setup, "SetupDiGetClassDevsW", w.HANDLE, _guid, w.LPCWSTR, w.HWND, w.DWORD)
_each_device = _declare(_setup, "SetupDiEnumDeviceInfo", w.BOOL, w.HANDLE, w.DWORD, _info)
_forget_driver = _declare(_setup, "SetupUninstallOEMInfW", w.BOOL, w.LPCWSTR, w.DWORD, ctypes.c_void_p)
_use_driver = _declare(
    _newdev, "UpdateDriverForPlugAndPlayDevicesW", w.BOOL, w.HWND, w.LPCWSTR, w.LPCWSTR, w.DWORD,
    ctypes.POINTER(w.BOOL),
)  # fmt: skip
_remove_device = _declare(
    _newdev, "DiUninstallDevice", w.BOOL, w.HWND, w.HANDLE, _info, w.DWORD, ctypes.POINTER(w.BOOL)
)
_HARDWARE_ID = 1
_GENERATE_NAME = 1
_REGISTER = 0x19
_FORCE = 1
_NOTHING = w.HANDLE(-1).value


def _failed(what: str) -> ScreenError:
    code = ctypes.get_last_error() & 0xFFFFFFFF
    return ScreenError(f"{what}: {_reason(code)}", code or UNKNOWN)


def _reason(code: int) -> str:
    return f"{ctypes.FormatError(code).strip()} ({code:#x})" if code else "no reason given"


def _ours(devices) -> list[tuple[_DeviceInfo, str]]:
    """The virtual screens in a list of devices, each with the name of its installed driver file."""
    found, number = [], 0
    while True:
        info = _DeviceInfo(size=ctypes.sizeof(_DeviceInfo))
        if not _each_device(devices, number, ctypes.byref(info)):
            return found
        number += 1
        text = ctypes.create_unicode_buffer(512)
        if not _get_property(devices, ctypes.byref(info), _HARDWARE_ID, None, text, ctypes.sizeof(text), None):
            continue
        if text.value.lower() == HARDWARE.lower():
            inf, kind = ctypes.create_unicode_buffer(260), w.DWORD()
            _get_new_property(
                devices, ctypes.byref(info), ctypes.byref(_INF_NAME), ctypes.byref(kind), inf, ctypes.sizeof(inf),
                None, 0,
            )  # fmt: skip
            found.append((info, inf.value))


def installed() -> bool:
    devices = _devices(ctypes.byref(_DISPLAY), None, None, 0)
    if devices == _NOTHING:
        return False
    try:
        return bool(_ours(devices))
    finally:
        _free_list(devices)


def ours() -> bool:
    """Whether HubMods installed the virtual screen."""
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, OURS):
            return True
    except OSError:
        return False


def state() -> str:
    """"ready", "none", or "other" for one that another program installed."""
    return "none" if not installed() else "ready" if ours() else "other"


def _trusted() -> set[str]:
    """The publishers whose drivers Windows installs without asking."""
    found = set()
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, TRUST) as key:
            while True:
                found.add(winreg.EnumKey(key, len(found)))
    except OSError:  # no more, or no list at all
        return found


def _write_settings() -> None:
    """Only administrators may change them, because a service of Windows reads them."""
    shutil.rmtree(FOLDER, ignore_errors=True)
    FOLDER.mkdir(parents=True)
    everyone, local_service, system, administrators = "S-1-5-32-545", "S-1-5-19", "S-1-5-18", "S-1-5-32-544"
    rights = [f"*{who}:(OI)(CI)RX" for who in (everyone, local_service)]
    rights += [f"*{who}:(OI)(CI)F" for who in (system, administrators)]
    grants = [part for each in rights for part in ("/grant:r", each)]
    _quietly("icacls.exe", str(FOLDER), "/inheritance:r", *grants)
    (FOLDER / "vdd_settings.xml").write_text(settings_text(), "utf-8")


def _quietly(program: str, *arguments: str) -> None:
    system = Path(os.environ["SystemRoot"]) / "System32"
    subprocess.run([system / program, *arguments], check=True, capture_output=True, creationflags=0x08000000)


def settings_text() -> str:
    """The driver's settings: one screen, with the sizes of the displays we know."""
    sizes = "".join(
        f"<resolution><width>{x}</width><height>{y}</height><refresh_rate>{RATE}</refresh_rate></resolution>"
        for x, y in SIZES
    )
    return (
        "<?xml version='1.0' encoding='utf-8'?>\n<vdd_settings><monitors><count>1</count></monitors>"
        f"<gpu><friendlyname>default</friendlyname></gpu><global><g_refresh_rate>{RATE}</g_refresh_rate></global>"
        f"<resolutions>{sizes}</resolutions>"
        "<logging><SendLogsThroughPipe>false</SendLogsThroughPipe><logging>false</logging>"
        "<debuglogging>false</debuglogging></logging></vdd_settings>\n"
    )


def install(driver: Path = DRIVER) -> bool:
    """Adds the virtual screen with the driver files in `driver`. True if Windows wants a restart."""
    if installed():
        raise ScreenError("A virtual screen of this kind is already installed", ALREADY_THERE)
    _write_settings()
    before = _trusted()
    with winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, OURS, 0, winreg.KEY_WRITE):
        pass
    with winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, KEY, 0, winreg.KEY_WRITE) as key:
        winreg.SetValueEx(key, "VDDPATH", 0, winreg.REG_SZ, str(FOLDER))
    restart = w.BOOL()
    devices = _new_list(ctypes.byref(_DISPLAY), None)
    try:
        info = _DeviceInfo(size=ctypes.sizeof(_DeviceInfo))
        ids = ctypes.create_unicode_buffer(HARDWARE + "\0")  # a list, so it ends with two zeros
        if not (
            _new_device(devices, "Display", ctypes.byref(_DISPLAY), None, None, _GENERATE_NAME, ctypes.byref(info))
            and _set_property(devices, ctypes.byref(info), _HARDWARE_ID, ids, ctypes.sizeof(ids))
            and _call(_REGISTER, devices, ctypes.byref(info))
        ):
            raise _failed("Windows did not add the device")
        # Windows may ask whether to trust the publisher. In front of our window, or it stays hidden.
        window = _find_window(None, "HubMods")
        if not _use_driver(window, HARDWARE, str(driver / "MttVDD.inf"), _FORCE, ctypes.byref(restart)):
            raise _failed("Windows did not install the driver")
        _remember_trust(before)
    except ScreenError:
        _remember_trust(before)
        remove()
        raise
    finally:
        _free_list(devices)
    # Windows adds a new screen to the desktop by itself. It should wait until a display shows it.
    until = time.monotonic() + APPEARS
    while time.monotonic() < until:
        screen = find()
        if screen and screen[1]:
            turn_off()
            break
        time.sleep(0.2)
    return bool(restart)


def _remember_trust(before: set[str]) -> None:
    with winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, OURS, 0, winreg.KEY_WRITE) as key:
        winreg.SetValueEx(key, "Trusted", 0, winreg.REG_MULTI_SZ, sorted(_trusted() - before))


def remove() -> bool:
    """Takes away all that `install` added. True if Windows wants a restart."""
    if not ours():
        return False
    restart, drivers = False, set()
    devices = _devices(ctypes.byref(_DISPLAY), None, None, 0)
    try:
        for info, inf in _ours(devices):
            again = w.BOOL()
            if not _remove_device(None, devices, ctypes.byref(info), 0, ctypes.byref(again)):
                raise _failed("Windows did not remove the screen")
            restart |= bool(again)
            drivers.add(inf)
    finally:
        _free_list(devices)
    for inf in drivers:
        if inf.lower().startswith("oem") and not _forget_driver(inf, _FORCE, None):
            raise _failed("Windows did not remove the driver")
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, OURS) as key:
        try:
            publishers = winreg.QueryValueEx(key, "Trusted")[0] or []
        except FileNotFoundError:
            publishers = []
    for publisher in publishers:
        try:
            _quietly("certutil.exe", "-delstore", "TrustedPublisher", publisher)
        except subprocess.CalledProcessError:
            log.warning("Windows still trusts the publisher %s", publisher)
    for path in (KEY, OURS):
        try:
            winreg.DeleteKey(winreg.HKEY_LOCAL_MACHINE, path)
            winreg.DeleteKey(winreg.HKEY_LOCAL_MACHINE, path.rpartition("\\")[0])
        except OSError:
            pass  # not there, or something else is in it
    shutil.rmtree(FOLDER, ignore_errors=True)
    try:
        FOLDER.parent.rmdir()
    except OSError:
        pass  # something else is in it
    return restart


# ---- asking for administrator rights


class _Execute(ctypes.Structure):
    _fields_ = [
        ("size", w.DWORD), ("mask", w.ULONG), ("window", w.HWND), ("verb", w.LPCWSTR), ("file", w.LPCWSTR),
        ("arguments", w.LPCWSTR), ("folder", w.LPCWSTR), ("show", ctypes.c_int), ("instance", w.HINSTANCE),
        ("ids", ctypes.c_void_p), ("kind", w.LPCWSTR), ("key", w.HKEY), ("hot", w.DWORD), ("icon", w.HANDLE),
        ("process", w.HANDLE),
    ]  # fmt: skip


_kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
_execute = _declare(
    ctypes.WinDLL("shell32", use_last_error=True), "ShellExecuteExW", w.BOOL, ctypes.POINTER(_Execute)
)
_wait = _declare(_kernel32, "WaitForSingleObject", w.DWORD, w.HANDLE, w.DWORD)
_exit_code = _declare(_kernel32, "GetExitCodeProcess", w.BOOL, w.HANDLE, ctypes.POINTER(w.DWORD))
_close = _declare(_kernel32, "CloseHandle", w.BOOL, w.HANDLE)
_find_window = _declare(_user32, "FindWindowW", w.HWND, w.LPCWSTR, w.LPCWSTR)
_KEEP_PROCESS, _NO_WINDOW = 0x40 | 0x100, 0  # and wait until it has started


def ask_windows(what: str) -> bool:
    """Starts this program with administrator rights to do `what` (ADD or REMOVE), and waits.

    True if Windows wants a restart. Raises ScreenError if it did not work.
    """
    if getattr(sys, "frozen", False):
        program, arguments = sys.executable, what
    else:
        program, arguments = str(Path(sys.executable).with_name("pythonw.exe")), f'"{ROOT / "HubMods.pyw"}" {what}'
    started = _Execute(
        size=ctypes.sizeof(_Execute), mask=_KEEP_PROCESS, window=_find_window(None, "HubMods"), verb="runas",
        file=program, arguments=arguments, show=_NO_WINDOW,
    )  # fmt: skip
    if not _execute(ctypes.byref(started)):
        code = ctypes.get_last_error()
        if code == REFUSED:
            raise ScreenError("Windows did not get your permission, so nothing was changed.", code)
        raise ScreenError(f"Windows could not start the change: {_reason(code)}", code)
    code = w.DWORD()
    try:
        _wait(started.process, 0xFFFFFFFF)
        _exit_code(started.process, ctypes.byref(code))
    finally:
        _close(started.process)
    if code.value == ALREADY_THERE:
        raise ScreenError("Another program has already installed a virtual monitor of this kind.", code.value)
    if code.value not in (FINE, RESTART):
        raise ScreenError(f"Windows did not do it: {_reason(code.value)}", code.value)
    return code.value == RESTART


def as_administrator(what: str) -> int:
    """What the program started by `ask_windows` does. Returns how it ended."""
    try:
        return RESTART if (install() if what == ADD else remove()) else FINE
    except ScreenError as error:
        return error.code
    except Exception:
        return UNKNOWN


# ---- on and off


class _Mode(ctypes.Structure):
    _fields_ = [
        ("device", w.WCHAR * 32), ("version", w.WORD), ("driver", w.WORD), ("size", w.WORD), ("extra", w.WORD),
        ("fields", w.DWORD), ("x", w.LONG), ("y", w.LONG), ("turned", w.DWORD), ("fixed", w.DWORD),
        ("colour", w.SHORT), ("duplex", w.SHORT), ("resolution", w.SHORT), ("tt", w.SHORT), ("collate", w.SHORT),
        ("form", w.WCHAR * 32), ("dots", w.WORD), ("bits", w.DWORD), ("width", w.DWORD), ("height", w.DWORD),
        ("flags", w.DWORD), ("rate", w.DWORD), ("rest", w.DWORD * 8),
    ]  # fmt: skip


_get_mode = _declare(_user32, "EnumDisplaySettingsW", w.BOOL, w.LPCWSTR, w.DWORD, ctypes.POINTER(_Mode))
_set_mode = _declare(
    _user32, "ChangeDisplaySettingsExW", w.LONG, w.LPCWSTR, ctypes.POINTER(_Mode), w.HWND, w.DWORD, ctypes.c_void_p
)
_ATTACHED = 1
_NOW = w.DWORD(-1).value
_POSITION, _WIDTH, _HEIGHT, _RATE = 0x20, 0x80000, 0x100000, 0x400000
_KEEP, _LATER = 1, 0x10000000  # CDS_UPDATEREGISTRY, CDS_NORESET


def find() -> tuple[str, bool] | None:
    """Windows' name of the virtual screen (\\\\.\\DISPLAY9) and whether the desktop uses it.

    The number changes when the driver restarts, so nothing may remember the name.
    """
    number = 0
    while True:
        device = _DisplayDevice(size=ctypes.sizeof(_DisplayDevice))
        if not _enum_devices(None, number, ctypes.byref(device), 0):
            return None
        if device.id.lower() == HARDWARE.lower():
            return device.name, bool(device.flags & _ATTACHED)
        number += 1


def sizes(device: str) -> list[tuple[int, int, int]]:
    found, mode = [], _Mode(size=ctypes.sizeof(_Mode))
    while _get_mode(device, len(found), ctypes.byref(mode)):
        found.append((mode.width, mode.height, mode.rate))
    return found


def _change(device: str, mode: _Mode) -> None:
    result = _set_mode(device, ctypes.byref(mode), None, _KEEP | _LATER, None)
    result = result or _set_mode(None, None, None, 0, None)
    if result:
        raise ScreenError(f"Windows did not change the virtual screen ({result})")


def size_for(room: tuple[int, int]) -> tuple[int, int]:
    """The largest size of ours that fits a display with this many pixels."""
    fitting = [size for size in SIZES if size[0] <= room[0] and size[1] <= room[1]]
    return max(fitting, key=lambda size: size[0] * size[1], default=SIZES[0])


def turn_on(size: tuple[int, int], at: tuple[int, int]) -> str:
    """Adds the screen to the desktop with its corner at `at`, and returns its name."""
    screen = find()
    if not screen:
        raise ScreenError("The virtual screen is not installed")
    mode = _Mode(size=ctypes.sizeof(_Mode), fields=_POSITION | _WIDTH | _HEIGHT | _RATE)
    mode.x, mode.y, (mode.width, mode.height), mode.rate = *at, size, RATE
    _change(screen[0], mode)
    return screen[0]


def turn_off() -> None:
    """Takes the screen off the desktop. Windows moves its windows to the others."""
    screen = find()
    if screen and screen[1]:
        _change(screen[0], _Mode(size=ctypes.sizeof(_Mode), fields=_POSITION | _WIDTH | _HEIGHT))
