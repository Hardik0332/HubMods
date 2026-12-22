"""Windows' side of the second screen: lists screens, grabs pictures, passes on touches.

All of it has to run on one thread (`thread`), because Windows ties the drawing
objects, and the way coordinates are counted, to the thread that uses them.
"""

from __future__ import annotations

import ctypes
import logging
from concurrent.futures import ThreadPoolExecutor
from ctypes import wintypes as w
from dataclasses import dataclass

from PIL import Image

log = logging.getLogger("hubmods.display")

_user32 = ctypes.WinDLL("user32", use_last_error=True)
_gdi32 = ctypes.WinDLL("gdi32")


def _declare(library, name: str, result, *arguments):
    function = getattr(library, name)
    function.restype, function.argtypes = result, arguments
    return function


# ---- the screens


class _MonitorInfo(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("all", w.RECT), ("work", w.RECT), ("flags", w.DWORD), ("device", w.WCHAR * 32)]


class _DisplayDevice(ctypes.Structure):
    _fields_ = [
        ("size", w.DWORD), ("name", w.WCHAR * 32), ("text", w.WCHAR * 128), ("flags", w.DWORD),
        ("id", w.WCHAR * 128), ("key", w.WCHAR * 128),
    ]  # fmt: skip


_EachMonitor = ctypes.WINFUNCTYPE(w.BOOL, w.HMONITOR, w.HDC, ctypes.POINTER(w.RECT), w.LPARAM)
_enum_monitors = _declare(_user32, "EnumDisplayMonitors", w.BOOL, w.HDC, ctypes.c_void_p, _EachMonitor, w.LPARAM)
_monitor_info = _declare(_user32, "GetMonitorInfoW", w.BOOL, w.HMONITOR, ctypes.POINTER(_MonitorInfo))
_enum_devices = _declare(
    _user32, "EnumDisplayDevicesW", w.BOOL, w.LPCWSTR, w.DWORD, ctypes.POINTER(_DisplayDevice), w.DWORD
)
_set_awareness = _declare(_user32, "SetThreadDpiAwarenessContext", ctypes.c_void_p, ctypes.c_void_p)
_PER_MONITOR = -4
_PRIMARY = 1


def _use_real_pixels() -> None:
    _set_awareness(_PER_MONITOR)


thread = ThreadPoolExecutor(1, "display", _use_real_pixels)


@dataclass(frozen=True)
class Monitor:
    device: str  # Windows' own name, such as \\\\.\\DISPLAY1
    name: str
    left: int
    top: int
    width: int
    height: int
    main: bool


def monitors() -> list[Monitor]:
    """The screens Windows has now, the main one first."""
    found = []

    def add(handle, _dc, _rect, _data) -> bool:
        info = _MonitorInfo(size=ctypes.sizeof(_MonitorInfo))
        if _monitor_info(handle, ctypes.byref(info)):
            device = _DisplayDevice(size=ctypes.sizeof(_DisplayDevice))
            named = _enum_devices(info.device, 0, ctypes.byref(device), 0)
            box = info.all
            found.append(Monitor(
                info.device, device.text if named else "Screen", box.left, box.top,
                box.right - box.left, box.bottom - box.top, bool(info.flags & _PRIMARY),
            ))  # fmt: skip
        return True

    _enum_monitors(None, None, _EachMonitor(add), 0)
    return sorted(found, key=lambda each: (not each.main, each.left, each.top))


def choose(found: list[Monitor], device: str) -> Monitor | None:
    """The wanted screen, or the main one if it is gone or none was chosen."""
    return next((each for each in found if each.device == device), found[0] if found else None)


def fit(size: tuple[int, int], room: tuple[int, int]) -> tuple[int, int]:
    """`size` made small enough for `room`, never larger, in even numbers."""
    scale = min(1, room[0] / size[0], room[1] / size[1])
    return max(2, round(size[0] * scale / 2) * 2), max(2, round(size[1] * scale / 2) * 2)


# ---- pictures


class _BitmapInfo(ctypes.Structure):
    _fields_ = [
        ("size", w.DWORD), ("width", w.LONG), ("height", w.LONG), ("planes", w.WORD), ("bits", w.WORD),
        ("compression", w.DWORD), ("bytes", w.DWORD), ("x", w.LONG), ("y", w.LONG), ("used", w.DWORD),
        ("important", w.DWORD),
    ]  # fmt: skip


class _CursorInfo(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("flags", w.DWORD), ("cursor", w.HANDLE), ("at", w.POINT)]


class _IconInfo(ctypes.Structure):
    _fields_ = [("icon", w.BOOL), ("x", w.DWORD), ("y", w.DWORD), ("mask", w.HBITMAP), ("colour", w.HBITMAP)]


_int = ctypes.c_int
_get_dc = _declare(_user32, "GetDC", w.HDC, w.HWND)
_release_dc = _declare(_user32, "ReleaseDC", _int, w.HWND, w.HDC)
_memory_dc = _declare(_gdi32, "CreateCompatibleDC", w.HDC, w.HDC)
_delete_dc = _declare(_gdi32, "DeleteDC", w.BOOL, w.HDC)
_select = _declare(_gdi32, "SelectObject", w.HGDIOBJ, w.HDC, w.HGDIOBJ)
_delete = _declare(_gdi32, "DeleteObject", w.BOOL, w.HGDIOBJ)
_make_bitmap = _declare(
    _gdi32, "CreateDIBSection", w.HBITMAP, w.HDC, ctypes.POINTER(_BitmapInfo), w.UINT,
    ctypes.POINTER(ctypes.c_void_p), w.HANDLE, w.DWORD,
)  # fmt: skip
_stretch_mode = _declare(_gdi32, "SetStretchBltMode", _int, w.HDC, _int)
_stretch = _declare(_gdi32, "StretchBlt", w.BOOL, w.HDC, *[_int] * 4, w.HDC, *[_int] * 4, w.DWORD)
_flush = _declare(_gdi32, "GdiFlush", w.BOOL)
_cursor_info = _declare(_user32, "GetCursorInfo", w.BOOL, ctypes.POINTER(_CursorInfo))
_icon_info = _declare(_user32, "GetIconInfo", w.BOOL, w.HANDLE, ctypes.POINTER(_IconInfo))
_draw_icon = _declare(
    _user32, "DrawIconEx", w.BOOL, w.HDC, _int, _int, w.HANDLE, _int, _int, w.UINT, w.HBRUSH, w.UINT
)
_COPY, _SMOOTH, _PLAIN, _NORMAL, _SHOWING = 0x00CC0020, 4, 3, 3, 1
CURSOR_SIZE = 32


class Grabber:
    """Takes pictures of one screen in one size."""

    def __init__(self, monitor: Monitor, size: tuple[int, int]) -> None:
        self.monitor, self.size = monitor, size
        self._screen = _get_dc(None)
        self._memory = _memory_dc(self._screen)
        self._bits = ctypes.c_void_p()
        about = _BitmapInfo(ctypes.sizeof(_BitmapInfo), size[0], -size[1], 1, 32)
        self._bitmap = _make_bitmap(self._memory, ctypes.byref(about), 0, ctypes.byref(self._bits), None, 0)
        self._before = _select(self._memory, self._bitmap)
        _stretch_mode(self._memory, _PLAIN if size == (monitor.width, monitor.height) else _SMOOTH)

    def grab(self) -> Image.Image | None:
        """None while Windows shows its lock screen or asks for permission."""
        monitor, (width, height) = self.monitor, self.size
        if not _stretch(
            self._memory, 0, 0, width, height,
            self._screen, monitor.left, monitor.top, monitor.width, monitor.height, _COPY,
        ):  # fmt: skip
            return None
        self._draw_cursor()
        _flush()
        raw = ctypes.string_at(self._bits, width * height * 4)
        return Image.frombuffer("RGB", self.size, raw, "raw", "BGRX", 0, 1)

    def _draw_cursor(self) -> None:
        cursor = _CursorInfo(size=ctypes.sizeof(_CursorInfo))
        if not _cursor_info(ctypes.byref(cursor)) or cursor.flags != _SHOWING:
            return
        icon = _IconInfo()
        if not _icon_info(cursor.cursor, ctypes.byref(icon)):
            return
        _delete(icon.mask)
        if icon.colour:
            _delete(icon.colour)
        # In its real size, or it would be too small to see on a small screen.
        scale = self.size[0] / self.monitor.width
        x = round((cursor.at.x - self.monitor.left) * scale) - icon.x
        y = round((cursor.at.y - self.monitor.top) * scale) - icon.y
        _draw_icon(self._memory, x, y, cursor.cursor, 0, 0, 0, None, _NORMAL)

    def close(self) -> None:
        _select(self._memory, self._before)
        _delete(self._bitmap)
        _delete_dc(self._memory)
        _release_dc(None, self._screen)


# ---- touches


class _PointerInfo(ctypes.Structure):
    _fields_ = [
        ("type", w.UINT), ("id", w.UINT), ("frame", w.UINT), ("flags", w.UINT), ("source", w.HANDLE),
        ("window", w.HWND), ("at", w.POINT), ("at_mm", w.POINT), ("raw", w.POINT), ("raw_mm", w.POINT),
        ("time", w.DWORD), ("history", w.UINT), ("data", ctypes.c_int32), ("keys", w.DWORD),
        ("counter", ctypes.c_uint64), ("button", ctypes.c_int32),
    ]  # fmt: skip


class _TouchInfo(ctypes.Structure):
    _fields_ = [
        ("pointer", _PointerInfo), ("flags", w.UINT), ("mask", w.UINT), ("contact", w.RECT),
        ("contact_raw", w.RECT), ("orientation", w.UINT), ("pressure", w.UINT),
    ]  # fmt: skip


_start_touch = _declare(_user32, "InitializeTouchInjection", w.BOOL, w.UINT, w.DWORD)
_inject = _declare(_user32, "InjectTouchInput", w.BOOL, w.UINT, ctypes.POINTER(_TouchInfo))
_TOUCH, _MASK = 2, 1 | 2 | 4  # a finger; it says where, how it is turned and how hard
_DOWN, _MOVE, _UP = 0x10000 | 2 | 4, 0x20000 | 2 | 4, 0x40000
FINGERS = 10


class Touch:
    """Passes fingers on to Windows, as if the screen had a touch panel."""

    def __init__(self) -> None:
        self._down: dict[int, tuple[int, int]] = {}  # where each finger is
        self._ready = bool(_start_touch(FINGERS, 1))
        if not self._ready:
            log.warning("Windows does not take touches: error %d", ctypes.get_last_error())

    @property
    def held(self) -> bool:
        return bool(self._down)

    def finger(self, number: int, kind: str, at: tuple[int, int]) -> None:
        """`kind` is down, move or up. `at` is counted in pixels of the whole desktop."""
        if not self._ready or not 0 <= number < FINGERS or (kind == "down") == (number in self._down):
            return
        flags = {each: _MOVE for each in self._down}
        flags[number] = {"down": _DOWN, "move": _MOVE, "up": _UP}[kind]
        if kind == "up":
            at = self._down[number]  # a finger is lifted where it was
        self._down[number] = at
        self._tell(flags)
        if kind == "up":
            del self._down[number]

    def hold(self) -> None:
        """Windows forgets fingers that it hears nothing about for a moment."""
        if self._down:
            self._tell({each: _MOVE for each in self._down})

    def lift_all(self) -> None:
        if self._down:
            self._tell({each: _UP for each in self._down})
            self._down.clear()

    def _tell(self, flags: dict[int, int]) -> None:
        touches = (_TouchInfo * len(flags))()
        for touch, (number, flag) in zip(touches, flags.items()):
            x, y = self._down[number]
            touch.pointer.type, touch.pointer.id, touch.pointer.flags = _TOUCH, number, flag
            touch.pointer.at = w.POINT(x, y)
            touch.mask, touch.orientation, touch.pressure = _MASK, 90, 32000
            touch.contact = w.RECT(x - 2, y - 2, x + 2, y + 2)
        if not _inject(len(touches), touches):
            log.warning("Windows refused a touch: error %d", ctypes.get_last_error())
            self._down.clear()
