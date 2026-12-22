"""Everything that runs behind the window: dock, relay, page, Hub and app links."""

from __future__ import annotations

import asyncio
import logging
import socket
import time

from pychromecast.error import PyChromecastError

from . import clock, display, keeper, links, virtual
from .dock import Dock
from .elgato import Connector
from .keeper import DASHCAST, IDLE_APPS, Hub, Lost, Plan
from .profiles import AppProfiles
from .relay import DECK_PORT, Relay
from .screens import Screens
from .settings import WEB_PORT, Settings
from .stream import ScreenStream
from .web import HubPage

log = logging.getLogger("hubmods.engine")

POLL_SECONDS = 2
ANYWHERE = "1.1.1.1"  # only to see which network leads out; nothing is sent
SLOW_SECONDS = 25  # opening the page normally takes a few seconds


def address_towards(host: str) -> str:
    """This PC's address on the network `host` is on. Sends nothing."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect((host, 9))
        except OSError:  # no network
            return "127.0.0.1"
        return probe.getsockname()[0]


class Engine:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.ready = False  # whether the page can be opened
        self.hub_state = "none"  # none, connecting, unreachable, idle, opening, showing, other
        self.hub_app = ""
        self._opening_since: float | None = None
        self.page = HubPage(settings.model, settings.grid, self._look(), self._key)
        self.page.hub_host = settings["hub"]["host"]
        self.page.on_touch = self._touched
        self.page.screens = Screens(settings["screens"], lambda known: settings.update({"screens": known}))
        self._idle = clock.Idle(time.monotonic())
        self.dock = Dock(
            settings.model,
            deck_serial=self._deck_serial(),
            dock_serial=settings.serial("dock"),
            announced_deck_port=DECK_PORT,
            on_image=self.page.image,
            on_clear=self.page.clear,
            on_brightness=self.page.set_brightness,
            on_strip=self.page.strip_image,
            on_point=self.page.set_point,
            on_app=self.page.set_app,
        )
        self.stream = self.page.stream = ScreenStream(settings["display"])
        self.stream.place = settings["place"]
        self.stream.on_place = lambda place: settings.update({"place": place})
        self.page.on_mode = self._switch
        self._show_mode()
        self.page.on_dial = self._dial
        self.page.on_turn = self.dock.turn_dial
        self.page.on_strip = self.dock.touch_strip
        self.relay = Relay(self.dock, settings["distro"])
        self._connector = Connector()
        self.app_profiles = AppProfiles(self._connector, lambda: self.dock.deck_serial)
        self._hub_changed = asyncio.Event()

    async def run(self) -> None:
        """Runs until cancelled. Raises OSError if the page's port is taken."""
        await self.page.start("0.0.0.0", WEB_PORT)
        self.ready = True
        try:
            async with asyncio.TaskGroup() as parts:
                parts.create_task(self.relay.run())
                parts.create_task(self._keep_on_hub())
                parts.create_task(self._keep_clock())
                parts.create_task(self.stream.run())
                parts.create_task(links.watch(self._connector, lambda: self.dock.deck_serial))
        finally:
            await self._connector.close()
            await self.page.stop()

    async def apply(self, changes: dict) -> None:
        """Saves the changes and puts them into effect. Raises ValueError for a wrong one."""
        before = (self.settings.model, self.settings.grid)
        self.settings.update(changes)
        if (self.settings.model, self.settings.grid) != before:
            self.page.set_grid(self.settings.model, self.settings.grid)
        if self.settings.model is not before[0]:
            await self.dock.change_model(self.settings.model, self._deck_serial())
        if changes.keys() & {"gap", "radius", "background"}:
            self.page.set_look(self._look())
        if changes.keys() & {"mode", "display"}:
            self.stream.choice = self.settings["display"]
            self._show_mode()
        if "clock" in changes:
            self._touched()  # starts the waiting time anew
        if changes.keys() & {"hub", "show"}:
            self.page.hub_host = self.settings["hub"]["host"]
            self._hub_changed.set()

    def _show_mode(self) -> None:
        mode = self.settings["mode"]
        self.page.set_mode(mode, self.settings["display"]["button"])
        self.stream.turn(mode == "display")
        if mode == "display":
            self.page.set_clock(None)

    def _switch(self, mode: str) -> None:
        """Asked for on a screen."""
        log.info("a screen switched to the %s", mode)
        self._switching = asyncio.create_task(self.apply({"mode": mode}))

    async def monitors(self) -> dict:
        def look():
            state = virtual.state()
            extra = virtual.find() if state == "ready" else None  # not one of the others in the list
            return state, [each for each in display.monitors() if not extra or each.device != extra[0]]

        state, found = await asyncio.get_running_loop().run_in_executor(display.thread, look)
        return {
            "extra": state,
            "monitors": [
                {"device": each.device, "name": each.name, "width": each.width, "height": each.height, "main": each.main}
                for each in found
            ],
        }

    async def allow_screen(self, code: str, wanted: bool) -> None:
        (self.page.screens.allow if wanted else self.page.screens.refuse)(code)

    def status(self) -> dict:
        return {
            "ready": self.ready,
            "hub": self.hub_state,
            "hub_app": self.hub_app,
            "app": self.dock.app_connected,
            "address": self.relay.address,
            "relay_problem": self.relay.problem,
            "wsl_missing": self.relay.missing,
            "hub_slow": self._hub_slow(),
            "screens": self._screens(),
        }

    def _screens(self) -> dict:
        screens, here = self.page.screens, self.page.screens_here
        return {
            "address": f"{address_towards(ANYWHERE)}:{WEB_PORT}",
            "waiting": screens.waiting,
            "known": [{"id": each["id"], "name": each["name"], "here": each["id"] in here} for each in screens.known],
        }

    def _hub_slow(self) -> bool:
        """Whether the Hub runs our page but cannot reach us: usually the firewall."""
        if self.hub_state != "opening":
            self._opening_since = None
            return False
        if self._opening_since is None:
            self._opening_since = time.monotonic()
        return time.monotonic() - self._opening_since > SLOW_SECONDS

    def _key(self, key: int, down: bool) -> None:
        log.info("key %d %s", key, "down" if down else "up")
        self.dock.set_key(key, down)

    def _dial(self, dial: int, down: bool) -> None:
        log.info("dial %d %s", dial, "down" if down else "up")
        self.dock.press_dial(dial, down)

    def _look(self) -> dict:
        return {name: self.settings[name] for name in ("gap", "radius", "background")}

    def _deck_serial(self) -> str:
        return self.settings.serial(f"deck-{self.settings.model.id}")

    # ---- the clock

    def _touched(self) -> None:
        self._idle.touch(time.monotonic())
        self.page.set_clock(None)

    async def _keep_clock(self) -> None:
        while True:
            here = time.localtime()
            wanted = self.settings["mode"] == "deck" and self._idle.wants_clock(time.monotonic(), here.tm_hour * 60 + here.tm_min, self.settings["clock"])
            self.page.set_clock(clock.time_text() if wanted else None)
            await asyncio.sleep(1)

    # ---- the Hub

    async def _keep_on_hub(self) -> None:
        hub: Hub | None = None
        plan, lost = Plan(), Lost()
        try:
            while True:
                host = self.settings["hub"]["host"]
                if hub and hub.host != host:
                    old, hub = hub, None
                    await asyncio.to_thread(old.disconnect)
                if not host:
                    self.hub_state = "none"
                else:
                    if hub is None:
                        self.hub_state = "connecting"
                        hub, plan, lost = Hub(host), Plan(), Lost()
                        try:
                            await asyncio.to_thread(hub.connect)
                        except PyChromecastError:
                            pass  # it keeps trying by itself
                    try:
                        right = await self._is_right(hub)
                        if right:
                            await self._step(hub, plan)
                        else:
                            self.hub_state = "unreachable"
                        answers = right and (hub.connected or self.page.on_hub)
                        if lost.due(time.monotonic(), answers):
                            await self._find_hub()
                    except PyChromecastError as error:
                        log.warning("the Hub did not do as asked: %r", error)
                try:
                    await asyncio.wait_for(self._hub_changed.wait(), POLL_SECONDS)
                except TimeoutError:
                    pass
                self._hub_changed.clear()
        finally:
            if hub:
                await asyncio.to_thread(hub.disconnect)

    async def _is_right(self, hub: Hub) -> bool:
        """False if another device has the Hub's address now."""
        if hub.connected and hub.id is None:
            await asyncio.to_thread(hub.identify)
            saved = self.settings["hub"]
            if hub.id and not saved["id"] and saved["host"] == hub.host:
                self.settings.update({"hub": saved | {"id": hub.id}})
            elif hub.id and hub.id != saved["id"]:
                log.warning("the device at %s is not the chosen Hub", hub.host)
        wanted = self.settings["hub"]["id"]
        return not (hub.id and wanted and hub.id != wanted)

    async def _find_hub(self) -> None:
        """Looks for the chosen Hub at another address."""
        saved = self.settings["hub"]
        if not saved["id"]:
            return
        host = await asyncio.to_thread(keeper.locate, saved["id"])
        if host and host != saved["host"] and self.settings["hub"] == saved:  # not changed meanwhile
            log.info("the Hub moved from %s to %s", saved["host"], host)
            await self.apply({"hub": saved | {"host": host}})

    async def _step(self, hub: Hub, plan: Plan) -> None:
        on_hub = self.page.on_hub
        if not hub.connected:
            # The page has a connection of its own and may be fine.
            self.hub_state = "showing" if on_hub else "unreachable"
            return
        app = hub.app
        action = plan.next(time.monotonic(), self.settings["show"], app, on_hub, self.page.hidden_for)
        if action == "open":
            url = f"http://{address_towards(hub.host)}:{WEB_PORT}/"
            log.info("opening %s on the Hub, which showed %s", url, hub.app_name or "nothing")
            await asyncio.to_thread(hub.open, url)
        elif action == "close":
            log.info("closing the page on the Hub")
            await asyncio.to_thread(hub.close)
        self.hub_app = ""
        if action == "open":
            self.hub_state = "opening"
        elif app == DASHCAST:
            self.hub_state = "showing" if on_hub else "opening"
        elif app in IDLE_APPS:
            self.hub_state = "idle"
        else:
            self.hub_state, self.hub_app = "other", hub.app_name
