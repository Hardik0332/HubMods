"""Opens the page on the Hub and keeps it there.

The Hub closes the page when the program that opened it disconnects, so the
connection has to be held, and closing it gives the screen back to the Hub.
"""

from __future__ import annotations

import time

import pychromecast
import zeroconf
from pychromecast.controllers.dashcast import DashCastController
from pychromecast.discovery import CastBrowser, SimpleCastListener

DASHCAST = "84912283"
IDLE_APPS = (None, "", "E8C28D3C")  # nothing, or the Hub's own clock and photos


class Plan:
    """Decides when to open or close the page. Knows nothing about networks."""

    SETTLE = 8  # seconds the Hub must be idle before the page comes back
    MIN_REOPEN = 45  # each opening chimes, so not more often than this
    START = 40  # seconds the page gets to report in after opening
    HIDDEN = 30  # seconds the Hub may cover the page

    def __init__(self) -> None:
        self._opened_at: float | None = None
        self._page_seen = 0.0
        self._idle_since: float | None = None
        self._hurry = True  # the first opening does not wait

    def next(self, now: float, wanted: bool, app: str | None, page: bool, hidden_for: float) -> str | None:
        """What to do: "open", "close" or None.

        `app` is what the Hub shows, `page` whether our page is connected.
        """
        if page:
            self._page_seen = now
        if not wanted:
            self._hurry = True  # open at once when it is wanted again
            return "close" if app == DASHCAST and page else None
        if app in IDLE_APPS:
            if self._idle_since is None:
                self._idle_since = now
            settled = now - self._idle_since >= self.SETTLE
            rested = self._opened_at is None or now - self._opened_at >= self.MIN_REOPEN
            if self._hurry or (settled and rested):
                return self._open(now)
            return None
        self._idle_since = None
        if app != DASHCAST:
            return None  # the user started something else
        if self._opened_at is None:
            # Probably our page from before HubMods restarted. It connects
            # again by itself, and is closed below if it does not.
            self._opened_at = now
        if now - max(self._page_seen, self._opened_at) > self.START or hidden_for > self.HIDDEN:
            # Opening it again does not bring it back: close it first.
            self._page_seen = now
            self._hurry = True
            return "close"
        return None

    def _open(self, now: float) -> str:
        self._opened_at, self._idle_since, self._hurry = now, None, False
        return "open"


class Hub:
    """A connection to one Hub. Its methods block."""

    def __init__(self, host: str) -> None:
        self.host = host
        self._device = pychromecast.get_chromecast_from_host((host, 8009, None, None, None))
        self._dashcast = DashCastController()
        self._device.register_handler(self._dashcast)

    def connect(self) -> None:
        self._device.wait(timeout=10)

    @property
    def connected(self) -> bool:
        return self._device.socket_client.is_connected and self._device.status is not None

    @property
    def app(self) -> str | None:
        return self._device.status.app_id if self._device.status else None

    @property
    def app_name(self) -> str:
        return (self._device.status.display_name if self._device.status else "") or ""

    def open(self, url: str) -> None:
        # force: the page replaces the DashCast page instead of sitting in a frame
        self._dashcast.load_url(url, force=True)

    def close(self) -> None:
        self._device.quit_app()

    def disconnect(self) -> None:
        self._device.disconnect(timeout=5)


def search(seconds: float = 5) -> list[dict]:
    """Finds devices that can show a page, smart displays first. Blocks."""
    network = zeroconf.Zeroconf()
    browser = CastBrowser(SimpleCastListener(), network)
    try:
        browser.start_discovery()
        time.sleep(seconds)
        found = list(browser.devices.values())
    finally:
        browser.stop_discovery()
        network.close()
    hubs = [
        {"host": each.host, "name": each.friendly_name or each.host, "model": each.model_name or ""}
        for each in found
        if each.cast_type == "cast" and ":" not in each.host
    ]
    return sorted(hubs, key=lambda hub: ("hub" not in hub["model"].lower(), hub["name"]))
