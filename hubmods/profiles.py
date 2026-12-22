"""Makes Stream Deck profiles with keys for apps, through Stream Deck's own connector.

Stream Deck shows the profile when a window of its app is in front.
"""

from __future__ import annotations

import logging
import os
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from . import key_icons
from .app_keys import APPS, EXPLORER, App
from .elgato import Connector, ConnectorError

log = logging.getLogger("hubmods.profiles")

COLUMNS, ROWS = 8, 4
HOTKEY = "com.elgato.streamdeck.system.hotkey"
MEDIA = "com.elgato.streamdeck.system.multimedia"
SWITCH = "com.elgato.streamdeck.profile.rotate"
MODIFIERS = {"Ctrl", "Shift", "Alt", "Win"}
TITLE = {
    "visible": True, "color": "#ffffff", "alignment": "bottom", "font_family": "", "font_size": 10,
    "bold": False, "italic": False, "underline": False, "outline": 2,
}  # fmt: skip
TRIES = 3


class ProfileError(Exception):
    """With a message for the user."""


@dataclass(frozen=True)
class Key:
    label: str
    symbol: str
    colour: str
    action: str
    settings: dict

    def picture(self):
        return key_icons.draw(self.symbol, self.colour)


def shortcut(text: str) -> dict:
    *modifiers, key = text.split("+")
    if not set(modifiers) <= MODIFIERS:
        raise ValueError(f"unknown shortcut {text}")
    return {"press": {"modifiers": modifiers, "key": key}}


def read(table: str) -> list[Key]:
    keys = []
    for line in filter(None, map(str.strip, table.splitlines())):
        label, symbol, press, colour = line.split(" | ")
        keys.append(Key(label, symbol, colour, HOTKEY, shortcut(press)))
    return keys


def _last_row(default: str | None) -> dict[tuple[int, int], Key]:
    """Media keys, and a key back to the default profile if there is one."""
    media = [("Prev", "E892", 0), ("Play", "E768", 1), ("Next", "E893", 2),
             ("Mute", "E74F", 4), ("Vol -", "E993", 6), ("Vol +", "E767", 5)]  # fmt: skip
    row = {
        (2 + i, ROWS - 1): Key(label, symbol, "grey", MEDIA, {"actionIdx": index})
        for i, (label, symbol, index) in enumerate(media)
    }
    if default:
        to_default = {"DeviceUUID": "", "ProfileUUID": default, "PageIndex": 0}
        row[0, ROWS - 1] = Key("Default", "E80F", "grey", SWITCH, to_default)
    return row


def layout(table: str, default: str | None) -> dict[tuple[int, int], Key]:
    """The keys by column and row."""
    return {divmod(i, COLUMNS)[::-1]: key for i, key in enumerate(read(table))} | _last_row(default)


class AppProfiles:
    def __init__(self, connector: Connector, deck_serial: Callable[[], str], apps: tuple[App, ...] = APPS) -> None:
        self._connector = connector
        self._deck_serial = deck_serial
        self._apps = apps

    async def offer(self) -> list[dict]:
        """The apps on this PC: {name, state}, where state is new, moved (needs a new link) or done."""
        _, profiles = await self._deck()
        found = []
        for app in self._apps:
            if program := app.program():
                state, _ = self._state(app, program, profiles)
                found.append({"name": app.name, "state": state})
        return found

    async def add(self, name: str) -> None:
        """Makes the profile of one app, or links it again if the app has moved. Leaves others alone."""
        device, profiles = await self._deck()
        app = next((each for each in self._apps if each.name == name), None)
        program = app.program() if app else ""
        if not program:
            raise ProfileError(f"{name} was not found on this PC.")
        state, profile = self._state(app, program, profiles)
        try:
            if state == "moved":
                await self._call("profile_set_app", profile_id=profile["id"], app_path=program)
            elif state == "new":
                await self._make(app, program, device, profiles)
        except ConnectorError as error:
            log.warning("could not make keys for %s: %s", name, error)
            raise ProfileError(f"Stream Deck did not accept the keys for {name}. Try again.") from error
        log.info("%s: %s", name, {"new": "made a profile", "moved": "linked again"}.get(state, "has a profile"))

    @staticmethod
    def _state(app: App, program: str, profiles: list[dict]) -> tuple[str, dict | None]:
        for profile in profiles:
            if profile["app_path"].casefold() == program.casefold():
                return "done", profile
        for profile in profiles:
            if profile["name"] == app.name:
                # A new version of the app can be in another folder than the old one.
                linked = profile["app_path"]
                gone = linked not in ("", "*") and not os.path.exists(linked)
                return ("moved" if gone else "done"), profile
        return "new", None

    async def _call(self, tool: str, **arguments) -> dict:
        return await self._connector.call(tool, **arguments)

    async def _deck(self) -> tuple[str, list[dict]]:
        """(id of our deck in Stream Deck, its profiles)"""
        if not self._connector.program.exists():
            raise ProfileError("This needs a newer Stream Deck app. Update it, then try again.")
        try:
            devices = (await self._call("device_list"))["devices"]
            device = next((each for each in devices if self._deck_serial() in each["id"]), None)
            if device is None:
                raise ProfileError("Stream Deck does not know this deck yet. Connect it first.")
            grid = device["button_layout"]
            if (grid["columns"], grid["rows"]) != (COLUMNS, ROWS):
                raise ProfileError("App keys need the 8 × 4 layout.")
            return device["id"], (await self._call("profile_list", device_id=device["id"]))["profiles"]
        except ConnectorError as error:
            log.warning("no answer about the profiles: %s", error)
            raise ProfileError("Stream Deck does not answer. Check that it is running, then try again.") from error

    async def _make(self, app: App, program: str, device: str, profiles: list[dict]) -> None:
        default = next((each["id"] for each in profiles if each["app_path"] == "*"), None)
        # Explorer is in front whenever the desktop is. So its profile is a copy
        # of the default one, with Explorer's keys in the places that are empty.
        copied = app.table is EXPLORER and default is not None
        if copied:
            profile = (await self._call("profile_duplicate", profile_id=default, name=app.name))["id"]
        else:
            profile = (await self._call("profile_create", device_id=device, name=app.name))["id"]
        try:
            layer = await self._show(profile)
            if copied:
                used = {(each["col"], each["row"]) for each in await self._placed(layer)}
                free = [(c, r) for r in range(ROWS) for c in range(COLUMNS) if (c, r) not in used]
                keys = dict(zip(free, read(app.table)))
            else:
                keys = layout(app.table, default)
            with tempfile.TemporaryDirectory() as folder:
                for spot, key in keys.items():
                    await self._place(profile, layer, spot, key, Path(folder))
            # Last, so that the app does not show a half-made profile.
            await self._call("profile_set_app", profile_id=profile, app_path=program)
        except BaseException:
            await self._call("profile_delete", profile_id=profile)
            raise
        finally:
            if default:
                await self._show(default)

    async def _show(self, profile: str) -> str:
        layers = (await self._call("layer_list", profile_id=profile))["layers"]
        layer = next(each["id"] for each in layers if each["page_index"] == 0)
        await self._call("profile_switch", profile_id=profile, layer_id=layer)
        return layer

    async def _placed(self, layer: str) -> list[dict]:
        return (await self._call("layer_list_actions", layer_id=layer))["actions"]

    async def _place(self, profile: str, layer: str, spot: tuple[int, int], key: Key, folder: Path) -> None:
        file = folder / f"{key.symbol.encode().hex()}-{key.colour}.png"
        if not file.exists():
            key.picture().save(file)
        for attempt in range(TRIES):
            try:
                placed = await self._call(
                    "action_place", layer_id=layer, col=spot[0], row=spot[1], action_type=key.action,
                    settings=key.settings, title=key.label, style=TITLE,
                )  # fmt: skip
                await self._call("action_set_icon", action_id=placed["id"], icon=str(file))
                return
            except ConnectorError:
                if attempt == TRIES - 1:
                    raise
                # Opening another app switches the profile, and keys can only be
                # placed on the one that is showing.
                await self._show(profile)
                for action in await self._placed(layer):
                    if (action["col"], action["row"]) == spot:
                        await self._call("action_delete", action_id=action["id"])
