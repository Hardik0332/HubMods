"""Serves the page on the Hub and carries images and touches over a WebSocket."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from aiohttp import WSMsgType, web

from .models import Model

log = logging.getLogger("hubmods.web")

WEB_ROOT = Path(__file__).resolve().parent.parent / "web"
THIS_PC = "127.0.0.1"


@dataclass(eq=False)
class _Page:
    remote: str
    queue: asyncio.Queue = field(default_factory=asyncio.Queue)
    held: set[int] = field(default_factory=set)
    hidden_since: float | None = None


class HubPage:
    def __init__(
        self, model: Model, grid: tuple[int, int], look: dict, on_key: Callable[[int, bool], None]
    ) -> None:
        self.model = model
        self.grid = grid
        self.look = look
        self.on_key = on_key
        self.on_touch: Callable[[], None] = lambda: None
        self.hub_host = ""
        self.images: dict[int, bytes] = {}
        self.brightness = 100
        self.app_connected = False
        self.clock: str | None = None  # the time to show instead of the deck
        self._pages: dict[web.WebSocketResponse, _Page] = {}
        self._runner: web.AppRunner | None = None
        self._build = ""

    async def start(self, host: str, port: int) -> None:
        # A page that stayed open while HubMods was updated notices the new id.
        files = b"".join(path.read_bytes() for path in sorted(WEB_ROOT.iterdir()))
        self._build = hashlib.sha256(files).hexdigest()[:12]
        app = web.Application(middlewares=[self._guard])
        app.router.add_get("/ws", self._socket)
        app.router.add_get("/", self._index)
        app.router.add_static("/", WEB_ROOT)
        self._runner = web.AppRunner(app, access_log=None, shutdown_timeout=1)
        await self._runner.setup()
        await web.TCPSite(self._runner, host, port).start()

    @staticmethod
    async def _index(request: web.Request) -> web.FileResponse:
        return web.FileResponse(WEB_ROOT / "index.html")

    async def stop(self) -> None:
        for socket in list(self._pages):
            await socket.close()
        if self._runner:
            await self._runner.cleanup()

    # ---- what the Hub itself is doing

    @property
    def on_hub(self) -> bool:
        return any(page.remote == self.hub_host for page in self._pages.values())

    @property
    def hidden_for(self) -> float:
        """Seconds the Hub has been covering the page."""
        since = [page.hidden_since for page in self._pages.values() if page.remote == self.hub_host]
        if not since or None in since:
            return 0
        return time.monotonic() - max(since)

    # ---- from the settings

    def set_grid(self, model: Model, grid: tuple[int, int]) -> None:
        for page in self._pages.values():
            for key in page.held:
                self.on_key(key, False)
            page.held.clear()
        if model is not self.model:
            self.images.clear()
        self.model, self.grid = model, grid
        for message in [self._layout(), *self._visible_images()]:
            self._send(message)

    def set_look(self, look: dict) -> None:
        self.look = look
        self._send({"t": "look", **look})

    # ---- from the dock

    def image(self, key: int, jpeg: bytes) -> None:
        self.images[key] = jpeg
        if self._visible(key):
            self._send(self._image_message(key, jpeg))

    def clear(self, key: int | None) -> None:
        for each in list(self.images) if key is None else [key]:
            self.images.pop(each, None)
        self._send({"t": "clear", "k": key})

    def set_brightness(self, value: int) -> None:
        self.brightness = value
        self._send({"t": "brightness", "v": value})

    def set_app(self, connected: bool) -> None:
        self.app_connected = connected
        self._send({"t": "status", "app": connected})

    def set_clock(self, text: str | None) -> None:
        if text != self.clock:
            self.clock = text
            self._send({"t": "clock", "text": text})

    # ---- to and from the page

    def _visible(self, key: int) -> bool:
        row, column = divmod(key, self.model.columns)
        return column < self.grid[0] and 0 <= row < self.grid[1]

    def _layout(self) -> dict:
        columns, rows = self.grid
        stride = self.model.columns
        keys = [row * stride + column for row in range(rows) for column in range(columns)]
        return {"t": "layout", "cols": columns, "rows": rows, "keys": keys, "rotate": self.model.image_rotation}

    def _visible_images(self) -> list[bytes]:
        return [self._image_message(key, jpeg) for key, jpeg in self.images.items() if self._visible(key)]

    @staticmethod
    def _image_message(key: int, jpeg: bytes) -> bytes:
        return bytes([1, key]) + jpeg

    def _send(self, message: bytes | dict) -> None:
        for page in self._pages.values():
            page.queue.put_nowait(message)

    @web.middleware
    async def _guard(self, request: web.Request, handler):
        if request.remote not in (THIS_PC, self.hub_host):
            log.warning("refused a request from %s", request.remote)
            raise web.HTTPForbidden()
        response = await handler(request)
        if not response.prepared:
            response.headers["Cache-Control"] = "no-store"
        return response

    async def _socket(self, request: web.Request) -> web.WebSocketResponse:
        # A page of another site, open in a browser on this PC, could also
        # connect here. Browsers always name the site a page came from.
        origin = request.headers.get("Origin")
        if origin is not None and origin != f"http://{request.host}":
            log.warning("refused a connection from the page %s", origin)
            raise web.HTTPForbidden()
        socket = web.WebSocketResponse(heartbeat=10, max_msg_size=4096)
        await socket.prepare(request)
        log.info("page connected from %s", request.remote)
        page = _Page(request.remote)
        for message in (
            {"t": "build", "id": self._build},
            {"t": "look", **self.look},
            self._layout(),
            {"t": "brightness", "v": self.brightness},
            {"t": "status", "app": self.app_connected},
            {"t": "clock", "text": self.clock},
            *self._visible_images(),
        ):
            page.queue.put_nowait(message)
        self._pages[socket] = page
        sender = asyncio.create_task(self._pump(socket, page.queue))
        opened = time.monotonic()
        try:
            async for message in socket:
                if message.type == WSMsgType.TEXT:
                    self._receive(page, message.data)
        finally:
            sender.cancel()
            del self._pages[socket]
            for key in page.held:
                self._release(key)
            log.info("page from %s disconnected after %.0f s", request.remote, time.monotonic() - opened)
        return socket

    async def _pump(self, socket: web.WebSocketResponse, queue: asyncio.Queue) -> None:
        try:
            while True:
                message = await queue.get()
                if isinstance(message, bytes):
                    await socket.send_bytes(message)
                else:
                    await socket.send_json(message)
        except ConnectionError:
            pass  # the reading side notices and cleans up

    def _receive(self, page: _Page, text: str) -> None:
        try:
            message = json.loads(text)
        except ValueError:
            return
        if not isinstance(message, dict):
            return
        match message.get("t"):
            case "key":
                key, down = message.get("k"), message.get("down")
                if type(key) is not int or type(down) is not bool or not self._visible(key):
                    return
                if down:
                    asleep = self.clock is not None
                    self.on_touch()
                    if asleep:  # the clock came up under the finger: only wake
                        return
                    page.held.add(key)
                    self.on_key(key, True)
                elif key in page.held:
                    page.held.discard(key)
                    self._release(key)
            case "wake":
                self.on_touch()
            case "beat":
                hidden = message.get("visible") == "hidden"
                if hidden != (page.hidden_since is not None):
                    log.info("page on %s is %s", page.remote, "hidden" if hidden else "visible")
                    page.hidden_since = time.monotonic() if hidden else None
            case "note":
                log.info("page on %s: %s", page.remote, str(message.get("text"))[:300])

    def _release(self, key: int) -> None:
        if not any(key in page.held for page in self._pages.values()):
            self.on_key(key, False)
