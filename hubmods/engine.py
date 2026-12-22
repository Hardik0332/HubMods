"""Everything that runs behind the window: dock, relay, page, Hub and app links."""

from __future__ import annotations

import asyncio
import logging
import socket
import time

from pychromecast.error import PyChromecastError

from . import links
from .dock import Dock
from .elgato import Connector
from .keeper import DASHCAST, IDLE_APPS, Hub, Plan
from .relay import DECK_PORT, Relay
from .settings import WEB_PORT, Settings
from .web import HubPage

log = logging.getLogger("hubmods.engine")

POLL_SECONDS = 2
SLOW_SECONDS = 25  # opening the page normally takes a few seconds


def address_towards(host: str) -> str:
    """This PC's address on the network `host` is on. Sends nothing."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect((host, 9))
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
        self.dock = Dock(
            settings.model,
            deck_serial=self._deck_serial(),
            dock_serial=settings.serial("dock"),
            announced_deck_port=DECK_PORT,
            on_image=self.page.image,
            on_clear=self.page.clear,
            on_brightness=self.page.set_brightness,
            on_app=self._app_changed,
        )
        self.relay = Relay(self.dock, settings["distro"])
        self._hub_changed = asyncio.Event()

    async def run(self) -> None:
        """Runs until cancelled. Raises OSError if the page's port is taken."""
        await self.page.start("0.0.0.0", WEB_PORT)
        self.ready = True
        connector = Connector()
        try:
            async with asyncio.TaskGroup() as parts:
                parts.create_task(self.relay.run())
                parts.create_task(self._keep_on_hub())
                parts.create_task(links.watch(connector, lambda: self.dock.deck_serial))
        finally:
            await connector.close()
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
        if changes.keys() & {"hub", "show"}:
            self.page.hub_host = self.settings["hub"]["host"]
            self._hub_changed.set()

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
            "moved_from": self._moved_from(),
        }

    def _app_changed(self, connected: bool) -> None:
        self.page.set_app(connected)
        address = self.relay.address
        if connected and address and address != self.settings["paired"]:
            log.info("the Stream Deck app reached the deck at %s", address)
            self.settings.update({"paired": address})

    def _moved_from(self) -> str:
        """The address the Stream Deck app still looks at, if WSL's address changed since.

        The app keeps trying only the address it was given, so it must be given the new one.
        """
        paired, now = self.settings["paired"], self.relay.address
        if paired and now and paired != now and not self.dock.app_connected:
            return paired
        return ""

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

    def _look(self) -> dict:
        return {name: self.settings[name] for name in ("gap", "radius", "background")}

    def _deck_serial(self) -> str:
        return self.settings.serial(f"deck-{self.settings.model.id}")

    # ---- the Hub

    async def _keep_on_hub(self) -> None:
        hub: Hub | None = None
        plan = Plan()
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
                        hub, plan = Hub(host), Plan()
                        try:
                            await asyncio.to_thread(hub.connect)
                        except PyChromecastError:
                            pass  # it keeps trying by itself
                    try:
                        await self._step(hub, plan)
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
