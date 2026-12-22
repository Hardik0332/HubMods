"""Runs relay/relay.py inside WSL and keeps it running."""

from __future__ import annotations

import asyncio
import logging
import socket
import subprocess
from functools import partial
from pathlib import Path

from .dock import DOCK_FIRMWARE, Dock
from .tunnel import keep_tunnel

log = logging.getLogger("hubmods.relay")

SCRIPT = Path(__file__).resolve().parent.parent / "relay" / "relay.py"
DOCK_PORT, DECK_PORT, TUNNEL_PORT = 5343, 5344, 5345
RETRY_SECONDS = 10


class RelayError(Exception):
    """With a message for the user. `missing` if installing WSL with Ubuntu helps."""

    def __init__(self, message: str, missing: bool = False) -> None:
        super().__init__(message)
        self.missing = missing


def _wsl(*arguments: str) -> str:
    try:
        result = subprocess.run(
            ["wsl.exe", *arguments], capture_output=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW
        )
    except FileNotFoundError:
        raise RelayError("WSL is not installed.", missing=True) from None
    except subprocess.TimeoutExpired:
        raise RelayError("WSL does not answer. Restarting the PC usually helps.") from None
    # WSL's own messages are UTF-16, what Linux programs print is UTF-8.
    text = result.stdout.replace(b"\0", b"").decode("utf-8", "replace").strip()
    if result.returncode:
        raise RelayError(f"WSL reported a problem: {text[:200] or f'code {result.returncode}'}")
    return text


def find_distro(wanted: str) -> str:
    """The distribution to use: `wanted`, or the first one that has Python."""
    if wanted:
        return wanted
    try:
        names = _wsl("--list", "--quiet").splitlines()
    except RelayError as error:
        # Windows has a wsl.exe even where WSL is not installed or is empty.
        log.info("%s", error)
        raise RelayError("WSL is not installed, or has no Linux system.", missing=True) from None
    for name in names:
        name = name.strip()
        if not name or name.startswith("docker-desktop"):
            continue
        try:
            _wsl("-d", name, "--exec", "sh", "-c", "command -v python3")
            return name
        except RelayError:
            continue
    raise RelayError("WSL has no Linux system with Python.", missing=True)


def addresses(distro: str) -> tuple[str, str]:
    """(address of WSL, address of Windows as seen from WSL)"""
    own = _wsl("-d", distro, "--exec", "hostname", "-I").split()
    route = _wsl("-d", distro, "--exec", "ip", "route", "show", "default").split()
    if not own or len(route) < 3:
        raise RelayError("WSL has no network connection.")
    if own[0] in socket.gethostbyname_ex(socket.gethostname())[2]:
        # The Stream Deck app refuses a deck at an address of its own PC.
        raise RelayError("WSL shares the address of this PC. Set networkingMode=NAT in .wslconfig and restart WSL.")
    return own[0], route[2]


def _wsl_path(path: Path) -> str:
    drive, rest = path.as_posix().split(":", 1)
    return f"/mnt/{drive.lower()}{rest}"


class Relay:
    def __init__(self, dock: Dock, distro: str) -> None:
        self.dock = dock
        self.distro = distro
        self.address = ""  # to add in the Stream Deck app; "" while not running
        self.problem = ""
        self.missing = False  # whether installing WSL would help

    async def run(self) -> None:
        """Runs until cancelled."""
        while True:
            try:
                await self._once()
            except RelayError as error:
                self.problem, self.missing = str(error), error.missing
                log.warning("%s", error)
            finally:
                self.address = ""
            await asyncio.sleep(RETRY_SECONDS)

    async def _once(self) -> None:
        distro = await asyncio.to_thread(find_distro, self.distro)
        own, windows = await asyncio.to_thread(addresses, distro)
        process = await asyncio.create_subprocess_exec(
            "wsl.exe", "-d", distro, "--exec", "python3", _wsl_path(SCRIPT),
            windows, str(DOCK_PORT), str(DECK_PORT), str(TUNNEL_PORT),
            self.dock.dock_serial, DOCK_FIRMWARE[4:].decode("ascii"),
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )  # fmt: skip
        tunnels: list[asyncio.Task] = []
        last = ""
        try:
            async for line in process.stdout:
                last = line.decode(errors="replace").strip() or last
                log.info("%s", last)
                if last == "ready":
                    for door, name in ((b"1", "dock"), (b"2", "deck")):
                        handler = partial(self.dock.serve, name)
                        tunnels.append(asyncio.create_task(keep_tunnel(own, TUNNEL_PORT, door, handler)))
                    self.address, self.problem, self.missing = own, "", False
                    log.info("address for the Stream Deck app: %s", own)
            raise RelayError(f"The relay in WSL stopped: {last or 'no reason given'}")
        finally:
            for tunnel in tunnels:
                tunnel.cancel()
            if process.returncode is None:
                process.stdin.close()  # the relay ends by itself when its input closes
