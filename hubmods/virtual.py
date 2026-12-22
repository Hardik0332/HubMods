"""The virtual screen: a monitor that exists only in Windows, so that the desktop can grow onto the Hub.

It comes from the Virtual Display Driver, which is not part of HubMods yet. `install` and
`remove` need administrator rights, once. Turning the screen on and off does not:
Windows then attaches it to the desktop or detaches it, like a real monitor.
"""

from __future__ import annotations

import ctypes
import os
import shutil
import winreg
from ctypes import wintypes as w
from pathlib import Path

from .display import _declare, _DisplayDevice, _enum_devices, _user32

HARDWARE = "Root\\MttVDD"
FOLDER = Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "HubMods" / "screen"
KEY = r"SOFTWARE\MikeTheTech\VirtualDisplayDriver"  # where the driver looks for its folder
SIZES = ((1024, 600), (1280, 800), (1280, 720), (1920, 1080))  # Nest Hub, Nest Hub Max, others
RATE = 60


class ScreenError(Exception):
    """Something about the virtual screen did not work, in words for the user."""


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
    code = ctypes.get_last_error()
    text = ctypes.FormatError(code & 0xFFFFFFFF).strip() if code else "no reason given"
    return ScreenError(f"{what}: {text} ({code & 0xFFFFFFFF:#x})")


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


def install(driver: Path) -> bool:
    """Adds the virtual screen with the driver files in `driver`. True if Windows wants a restart."""
    if installed():
        raise ScreenError("A virtual screen of this kind is already installed")
    FOLDER.mkdir(parents=True, exist_ok=True)
    (FOLDER / "vdd_settings.xml").write_text(settings_text(), "utf-8")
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
        if not _use_driver(None, HARDWARE, str(driver / "MttVDD.inf"), _FORCE, ctypes.byref(restart)):
            problem = _failed("Windows did not install the driver")
            remove()
            raise problem
    finally:
        _free_list(devices)
    return bool(restart)


def remove() -> bool:
    """Takes away the screen, its driver and its settings. True if Windows wants a restart."""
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
    try:
        winreg.DeleteKey(winreg.HKEY_LOCAL_MACHINE, KEY)
        winreg.DeleteKey(winreg.HKEY_LOCAL_MACHINE, KEY.rpartition("\\")[0])
    except OSError:
        pass  # not there, or something else is in it
    shutil.rmtree(FOLDER, ignore_errors=True)
    try:
        FOLDER.parent.rmdir()
    except OSError:
        pass  # something else is in it
    return restart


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
