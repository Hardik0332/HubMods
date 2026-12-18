"""Runs relay/relay.py inside WSL and keeps it running."""

from __future__ import annotations

import asyncio
import logging
import subprocess
from functools import partial
from pathlib import Path

from .dock import Dock
from .tunnel import keep_tunnel

log = logging.getLogger("hubmods.relay")

SCRIPT = Path(__file__).resolve().parent.parent / "relay" / "relay.py"
DOCK_PORT, DECK_PORT, TUNNEL_PORT = 5343, 5344, 5345
RETRY_SECONDS = 10


class RelayError(Exception):
    """With a message for the user."""


def _wsl(*arguments: str) -> str:
    try:
        result = subprocess.run(
            ["wsl.exe", *arguments], capture_output=True, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW
        )
    except FileNotFoundError:
        raise RelayError("WSL is not installed. Run “wsl --install” in a terminal, then restart the PC.") from None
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
    for name in _wsl("--list", "--quiet").splitlines():
        name = name.strip()
        if not name or name.startswith("docker-desktop"):
            continue
        try:
            _wsl("-d", name, "--", "sh", "-c", "command -v python3")
            return name
        except RelayError:
            continue
    raise RelayError("No Linux system with Python was found in WSL. Run “wsl --install Ubuntu” in a terminal.")


def addresses(distro: str) -> tuple[str, str]:
    """(address of WSL, address of Windows as seen from WSL)"""
    own = _wsl("-d", distro, "--", "hostname", "-I").split()
    route = _wsl("-d", distro, "--", "ip", "route", "show", "default").split()
    if not own or len(route) < 3:
        raise RelayError("WSL has no network connection.")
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

    async def run(self) -> None:
        """Runs until cancelled."""
        while True:
            try:
                await self._once()
            except RelayError as error:
                self.problem = str(error)
                log.warning("%s", error)
            finally:
                self.address = ""
            await asyncio.sleep(RETRY_SECONDS)

    async def _once(self) -> None:
        distro = await asyncio.to_thread(find_distro, self.distro)
        own, windows = await asyncio.to_thread(addresses, distro)
        process = await asyncio.create_subprocess_exec(
            "wsl.exe", "-d", distro, "--", "python3", _wsl_path(SCRIPT),
            windows, str(DOCK_PORT), str(DECK_PORT), str(TUNNEL_PORT),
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
                    self.address, self.problem = own, ""
                    log.info("address for the Stream Deck app: %s", own)
            raise RelayError(f"The relay in WSL stopped: {last or 'no reason given'}")
        finally:
            for tunnel in tunnels:
                tunnel.cancel()
            if process.returncode is None:
                process.stdin.close()  # the relay ends by itself when its input closes
