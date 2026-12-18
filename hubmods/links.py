"""Keeps profiles linked to apps whose folder name changes with every update.

Discord, for example, runs from Discord\\app-1.0.9274\\Discord.exe. The Elgato
app switches profiles only on an exact match, so an update breaks the link. The
Discord\\Discord.exe it offers in its own list never matches at all.
"""

from __future__ import annotations

import asyncio
import ctypes
import logging
import re
from collections.abc import Callable
from ctypes import wintypes

from .elgato import Connector, ConnectorError

log = logging.getLogger("hubmods.links")

POLL_SECONDS = 0.5
VERSIONED = re.compile(r"(?P<root>.+)\\app-[\d.]+\\(?P<exe>[^\\]+\.exe)", re.IGNORECASE)

_user32 = ctypes.WinDLL("user32")
_kernel32 = ctypes.WinDLL("kernel32")
_user32.GetForegroundWindow.restype = wintypes.HWND
_user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
_kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
_kernel32.OpenProcess.restype = wintypes.HANDLE
_kernel32.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD),
]  # fmt: skip
_kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
_QUERY_LIMITED_INFORMATION = 0x1000


def front_program() -> str:
    """Path of the program whose window is in front, or "" if Windows won't say."""
    process_id = wintypes.DWORD()
    _user32.GetWindowThreadProcessId(_user32.GetForegroundWindow(), ctypes.byref(process_id))
    process = _kernel32.OpenProcess(_QUERY_LIMITED_INFORMATION, False, process_id.value)
    if not process:
        return ""
    try:
        path = ctypes.create_unicode_buffer(32768)
        size = wintypes.DWORD(len(path))
        found = _kernel32.QueryFullProcessImageNameW(process, 0, path, ctypes.byref(size))
        return path.value if found else ""
    finally:
        _kernel32.CloseHandle(process)


def is_outdated(linked: str, running: str) -> bool:
    """Whether `linked` means the app that is `running`, but at another path."""
    now = VERSIONED.fullmatch(running)
    if not now or linked.casefold() == running.casefold():
        return False
    then = VERSIONED.fullmatch(linked)
    starter = f"{now['root']}\\{now['exe']}"
    meant = f"{then['root']}\\{then['exe']}" if then else linked
    return meant.casefold() == starter.casefold()


async def repair(connector: Connector, deck_serial: str, running: str) -> None:
    devices = (await connector.call("device_list"))["devices"]
    device = next((each["id"] for each in devices if deck_serial in each["id"]), None)
    if device is None:
        return
    for profile in (await connector.call("profile_list", device_id=device))["profiles"]:
        if not is_outdated(profile["app_path"], running):
            continue
        await connector.call("profile_set_app", profile_id=profile["id"], app_path=running)
        log.info("profile %s now follows %s", profile["name"], running)
        # The Elgato app looks at links only when another window comes to the
        # front, so show the profile for the window that is there already.
        layers = (await connector.call("layer_list", profile_id=profile["id"]))["layers"]
        await connector.call("profile_switch", profile_id=profile["id"], layer_id=layers[0]["id"])


async def watch(
    connector: Connector, deck_serial: Callable[[], str], front: Callable[[], str] = front_program
) -> None:
    """Checks the links each time a window of a versioned app comes to the front."""
    if not connector.program.exists():
        log.warning("cannot keep app links up to date: %s is missing", connector.program)
        return
    previous = ""
    while True:
        running = front()
        if running != previous and VERSIONED.fullmatch(running):
            try:
                await repair(connector, deck_serial(), running)
            except ConnectorError as error:
                log.warning("could not check the app links: %s", error)
        previous = running
        await asyncio.sleep(POLL_SECONDS)
