"""Serves the page on the Hub and carries images and touches over a WebSocket."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import struct
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from aiohttp import WSMsgType, web

from .models import Model
from .screens import Screens
from .stream import ScreenStream, Viewer

log = logging.getLogger("hubmods.web")

WEB_ROOT = Path(__file__).resolve().parent.parent / "web"
THIS_PC = "127.0.0.1"
COOKIE = "hubmods"
SCREEN = web.RequestKey("screen", str)  # the id of the allowed browser that asks
YEARS_10 = 10 * 365 * 24 * 3600
STRIP_PARTS = 60


@dataclass(eq=False)
class _Page:
    remote: str
    screen: str | None = None  # the id of an allowed browser
    viewer: Viewer | None = None  # its part in showing a Windows screen
    queue: asyncio.Queue = field(default_factory=asyncio.Queue)
    held: set[int] = field(default_factory=set)
    held_dials: set[int] = field(default_factory=set)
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
        self.on_dial: Callable[[int, bool], None] = lambda dial, down: None
        self.on_turn: Callable[[int, int], None] = lambda dial, steps: None
        self.on_strip: Callable[[str, tuple, tuple | None], None] = lambda kind, start, end: None
        self.hub_host = ""
        self.screens = Screens([], lambda known: None)
        self.stream: ScreenStream | None = None
        self.on_mode: Callable[[str], None] = lambda mode: None
        self.mode, self.button = "deck", False
        self.images: dict[int, bytes] = {}
        self.strip: dict[tuple[int, int, int, int], bytes] = {}  # parts of the touch strip, oldest first
        self.points: dict[int, str] = {}  # colours of the touch points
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
        app.router.add_post("/join", self._join)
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

    @property
    def screens_here(self) -> set[str]:
        """The allowed browsers that show the deck now."""
        return {page.screen for page in self._pages.values() if page.screen}

    async def forget_screen(self, id: str) -> None:
        self.screens.forget(id)
        for socket in [socket for socket, page in self._pages.items() if page.screen == id]:
            await socket.close()

    # ---- from the settings

    def set_grid(self, model: Model, grid: tuple[int, int]) -> None:
        for page in self._pages.values():
            for key in page.held:
                self.on_key(key, False)
            for dial in page.held_dials:
                self.on_dial(dial, False)
            page.held.clear()
            page.held_dials.clear()
        if model is not self.model:
            self.images.clear()
            self.strip.clear()
            self.points.clear()
        self.model, self.grid = model, grid
        for message in [self._layout(), self._points_message(), *self._visible_images(), *self._strip_images()]:
            self._send(message)

    def set_mode(self, mode: str, button: bool) -> None:
        """`mode` is deck or display. `button` puts one on the deck to switch over."""
        if mode == "display":
            for page in self._pages.values():
                for key in page.held:
                    self.on_key(key, False)
                for dial in page.held_dials:
                    self.on_dial(dial, False)
                page.held.clear()
                page.held_dials.clear()
        self.mode, self.button = mode, button
        self._send(self._mode_message())

    def _mode_message(self) -> dict:
        # The screen always has a way back to the deck.
        return {"t": "mode", "mode": self.mode, "button": self.button or self.mode == "display"}

    def set_look(self, look: dict) -> None:
        self.look = look
        self._send({"t": "look", **look})

    # ---- from the dock

    def image(self, key: int, jpeg: bytes) -> None:
        self.images[key] = jpeg
        if self._visible(key):
            self._send(self._image_message(key, jpeg))

    def strip_image(self, place: tuple[int, int, int, int], jpeg: bytes) -> None:
        x, y, width, height = place
        for old in list(self.strip):  # drop what the new part covers
            if x <= old[0] and y <= old[1] and old[0] + old[2] <= x + width and old[1] + old[3] <= y + height:
                del self.strip[old]
        self.strip[place] = jpeg
        if len(self.strip) > STRIP_PARTS:  # animations can use ever different places
            del self.strip[next(iter(self.strip))]
        self._send(self._strip_message(place, jpeg))

    def set_point(self, point: int, colour: bytes) -> None:
        self.points[point] = "#" + colour.hex()
        self._send(self._points_message())

    def clear(self, key: int | None) -> None:
        if key is None:
            self.strip.clear()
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

    def _can_press(self, key: int) -> bool:
        return self._visible(key) or self.model.keys <= key < self.model.inputs

    def _layout(self) -> dict:
        columns, rows = self.grid
        stride = self.model.columns
        keys = [row * stride + column for row in range(rows) for column in range(columns)]
        return {
            "t": "layout", "cols": columns, "rows": rows, "keys": keys, "rotate": self.model.image_rotation,
            "dials": self.model.dials, "strip": self.model.strip, "points": self.model.points,
        }  # fmt: skip

    def _visible_images(self) -> list[bytes]:
        return [self._image_message(key, jpeg) for key, jpeg in self.images.items() if self._visible(key)]

    def _points_message(self) -> dict:
        return {"t": "points", "colours": [self.points.get(point, "#000000") for point in range(self.model.points)]}

    def _strip_images(self) -> list[bytes]:
        return [self._strip_message(place, jpeg) for place, jpeg in self.strip.items()]

    @staticmethod
    def _strip_message(place: tuple[int, int, int, int], jpeg: bytes) -> bytes:
        return struct.pack("<BB4H", 2, 0, *place) + jpeg

    @staticmethod
    def _image_message(key: int, jpeg: bytes) -> bytes:
        return bytes([1, key]) + jpeg

    def _send(self, message: bytes | dict) -> None:
        for page in self._pages.values():
            page.queue.put_nowait(message)

    @web.middleware
    async def _guard(self, request: web.Request, handler):
        request[SCREEN] = self.screens.find(request.cookies.get(COOKIE, ""))
        if request.remote in (THIS_PC, self.hub_host) or request[SCREEN] or request.path == "/join":
            response = await handler(request)
        elif request.path == "/":
            # Any browser at home may ask to become a screen, and sees nothing else.
            response = web.FileResponse(WEB_ROOT / "join.html")
        else:
            log.warning("refused a request from %s", request.remote)
            raise web.HTTPForbidden()
        if not response.prepared:
            response.headers["Cache-Control"] = "no-store"
        return response

    @staticmethod
    def _check_origin(request: web.Request) -> None:
        # A page of another site, open in a browser that may use the deck, could
        # also connect here. Browsers always name the site a page came from.
        origin = request.headers.get("Origin")
        if origin is not None and origin != f"http://{request.host}":
            log.warning("refused a connection from the page %s", origin)
            raise web.HTTPForbidden()

    async def _join(self, request: web.Request) -> web.Response:
        """A new screen asks to be allowed, and then again and again for the answer."""
        self._check_origin(request)
        ticket = (await request.content.read(200)).decode("ascii", "replace")
        if not ticket:
            asked = self.screens.ask(request.headers.get("User-Agent", ""))
            if asked is None:
                return web.json_response({"state": "busy"})
            return web.json_response({"state": "waiting", "ticket": asked[0], "code": asked[1]})
        secret = self.screens.answer(ticket)
        if secret is None:
            return web.json_response({"state": "waiting"})
        response = web.json_response({"state": "allowed" if secret else "refused"})
        if secret:
            response.set_cookie(COOKIE, secret, max_age=YEARS_10, httponly=True, samesite="Strict")
        return response

    async def _socket(self, request: web.Request) -> web.WebSocketResponse:
        self._check_origin(request)
        socket = web.WebSocketResponse(heartbeat=10, max_msg_size=4096)
        await socket.prepare(request)
        log.info("page connected from %s", request.remote)
        page = _Page(request.remote, request[SCREEN])
        page.viewer = Viewer(page.queue.put_nowait, preview="view" in request.query)
        for message in (
            {"t": "build", "id": self._build},
            {"t": "look", **self.look},
            self._layout(),
            self._points_message(),
            {"t": "brightness", "v": self.brightness},
            {"t": "status", "app": self.app_connected},
            {"t": "clock", "text": self.clock},
            self._mode_message(),
            *self._visible_images(),
            *self._strip_images(),
        ):
            page.queue.put_nowait(message)
        self._pages[socket] = page
        if self.stream:
            self.stream.join(page.viewer)
        sender = asyncio.create_task(self._pump(socket, page.queue))
        opened = time.monotonic()
        try:
            async for message in socket:
                if message.type == WSMsgType.TEXT:
                    self._receive(page, message.data)
        finally:
            sender.cancel()
            del self._pages[socket]
            if self.stream:
                self.stream.leave(page.viewer)
            for key in page.held:
                self._release(key)
            for dial in page.held_dials:
                self.on_dial(dial, False)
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
            case "drawn" | "room" | "finger" as kind if self.stream:
                self._screen_message(page, kind, message)
            case "mode" if message.get("to") == "deck" or (message.get("to") == "display" and self.button):
                self.on_mode(message["to"])
            case "key" | "dial" | "turn" | "strip" if self.mode == "display":
                pass  # the deck is not to be seen
            case "key":
                key, down = message.get("k"), message.get("down")
                if type(key) is not int or type(down) is not bool or not self._can_press(key):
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
            case "dial" | "turn" | "strip" as kind:
                asleep = self.clock is not None
                self.on_touch()
                if not asleep:
                    self._dials_and_strip(page, kind, message)
            case "wake":
                self.on_touch()
            case "beat":
                hidden = message.get("visible") == "hidden"
                if hidden != (page.hidden_since is not None):
                    log.info("page on %s is %s", page.remote, "hidden" if hidden else "visible")
                    page.hidden_since = time.monotonic() if hidden else None
            case "note":
                log.info("page on %s: %s", page.remote, str(message.get("text"))[:300])

    def _screen_message(self, page: _Page, kind: str, message: dict) -> None:
        def number(name: str, high: float) -> float | None:
            value = message.get(name)
            return value if type(value) in (int, float) and 0 <= value <= high else None

        if kind == "drawn":
            self.stream.drawn(page.viewer)
        elif kind == "room":
            if (width := number("w", 10000)) and (height := number("h", 10000)):
                page.viewer.room = (int(width), int(height))
        elif self.mode == "display" and not page.viewer.preview:
            finger, x, y = message.get("n"), number("x", 1), number("y", 1)
            if type(finger) is int and message.get("k") in ("down", "move", "up") and None not in (x, y):
                self.stream.finger(page.viewer, finger, message["k"], x, y)

    def _dials_and_strip(self, page: _Page, kind: str, message: dict) -> None:
        def number(name: str, low: int, high: int) -> int | None:
            value = message.get(name)
            return value if type(value) is int and low <= value <= high else None

        if kind == "strip":
            how, at = message.get("how"), [number(name, 0, 10000) for name in ("x", "y", "x2", "y2")]
            if how == "swipe" and None not in at:
                self.on_strip(how, tuple(at[:2]), tuple(at[2:]))
            elif how in ("tap", "hold") and None not in at[:2]:
                self.on_strip(how, tuple(at[:2]), None)
            return
        dial = number("d", 0, self.model.dials - 1)
        if dial is None:
            return
        if kind == "turn":
            if steps := number("by", -100, 100):
                self.on_turn(dial, steps)
        elif message.get("down") is True:
            page.held_dials.add(dial)
            self.on_dial(dial, True)
        elif message.get("down") is False and dial in page.held_dials:
            page.held_dials.discard(dial)
            self.on_dial(dial, False)

    def _release(self, key: int) -> None:
        if not any(key in page.held for page in self._pages.values()):
            self.on_key(key, False)
