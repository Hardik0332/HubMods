"""Makes Stream Deck profiles with keys for apps, through Stream Deck's own connector.

Stream Deck shows the profile when a window of its app is in front.
"""

from __future__ import annotations

import logging
import os
import tempfile
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from . import key_icons
from .app_keys import APPS, EXPLORER, App
from .elgato import Connector, ConnectorError

log = logging.getLogger("hubmods.profiles")

HOTKEY = "com.elgato.streamdeck.system.hotkey"
MEDIA = "com.elgato.streamdeck.system.multimedia"
SWITCH = "com.elgato.streamdeck.profile.rotate"
PAGE_BACK = "com.elgato.streamdeck.page.previous"
PAGE_ON = "com.elgato.streamdeck.page.next"
MODIFIERS = {"Ctrl", "Shift", "Alt", "Win"}
TITLE = {
    "visible": True, "color": "#ffffff", "alignment": "bottom", "font_family": "", "font_size": 10,
    "bold": False, "italic": False, "underline": False, "outline": 2,
}  # fmt: skip
TRIES = 3
TABLE_COLUMNS = 8

Spot = tuple[int, int]  # column and row


class ProfileError(Exception):
    """With a message for the user."""


@dataclass(frozen=True)
class Key:
    label: str
    symbol: str
    colour: str  # "" on a dial, which shows only the symbol
    action: str
    settings: dict

    def picture(self):
        return key_icons.draw(self.symbol, self.colour) if self.colour else key_icons.draw_dial(self.symbol)


@dataclass
class Page:
    keys: dict[Spot, Key] = field(default_factory=dict)
    dials: list[Key] = field(default_factory=list)


@dataclass(frozen=True)
class Shape:
    """What a deck has."""

    columns: int
    rows: int
    dials: int = 0

    @property
    def spots(self) -> list[Spot]:
        return [(column, row) for row in range(self.rows) for column in range(self.columns)]


def shortcut(text: str) -> dict:
    *modifiers, key = text.split("+")
    if not set(modifiers) <= MODIFIERS:
        raise ValueError(f"unknown shortcut {text}")
    return {"modifiers": modifiers, "key": key}


def _lines(table: str) -> list[list[str]]:
    return [line.split(" | ") for line in filter(None, map(str.strip, table.splitlines()))]


def read(table: str) -> list[Key]:
    return [
        Key(label, symbol, colour, HOTKEY, {"press": shortcut(press)})
        for label, symbol, press, colour in _lines(table)
    ]


def read_dials(table: str) -> list[Key]:
    return [
        Key(label, symbol, "", HOTKEY, {
            "rotate_left": shortcut(left), "rotate_right": shortcut(right), "press": shortcut(press),
        })
        for label, symbol, left, right, press in _lines(table)
    ]  # fmt: skip


VOLUME = Key("Volume", "E767", "", MEDIA, {})  # on a dial this action is the volume
MEDIA_KEYS = [
    Key(label, symbol, "grey", MEDIA, {"actionIdx": index})
    for label, symbol, index in (
        ("Prev", "E892", 0), ("Play", "E768", 1), ("Next", "E893", 2),
        ("Mute", "E74F", 4), ("Vol -", "E993", 6), ("Vol +", "E767", 5),
    )
]  # fmt: skip


def _to_default(default: str) -> Key:
    return Key("Default", "E80F", "grey", SWITCH, {"DeviceUUID": "", "ProfileUUID": default, "PageIndex": 0})


def dials_for(table: str, shape: Shape) -> list[Key]:
    """The volume is always the fourth, so that it is easy to find."""
    if not shape.dials:
        return []
    own = read_dials(table)
    return [*own[:3], VOLUME, *own[3:]][: shape.dials]


def arrange(table: str, dials: str, shape: Shape, default: str | None) -> list[Page]:
    """The pages of an app's profile on a deck of this shape."""
    keys, home = read(table), [_to_default(default)] if default else []
    if shape.columns >= TABLE_COLUMNS:
        # Everything on one page, the shared keys in the last row.
        page = Page({divmod(i, TABLE_COLUMNS)[::-1]: key for i, key in enumerate(keys)})
        page.keys |= {(2 + i, shape.rows - 1): key for i, key in enumerate(MEDIA_KEYS)}
        page.keys |= {(0, shape.rows - 1): key for key in home}
        pages = [page]
    elif shape.columns * shape.rows > 10:
        # Pages turn with keys, so three places at the end are the same on each.
        turn = [Key("Page -", "E76B", "grey", PAGE_BACK, {}), Key("Page +", "E76C", "grey", PAGE_ON, {})]
        fixed = dict(zip(reversed(shape.spots), reversed(home + turn)))
        free = [spot for spot in shape.spots if spot not in fixed]
        pages = [Page(dict(zip(free, part)) | fixed) for part in _parts(keys, len(free))]
    else:
        # The deck turns pages by itself, with its touch points or its strip.
        parts = [*_parts(keys, len(shape.spots)), home + MEDIA_KEYS]
        pages = [Page(dict(zip(shape.spots, part))) for part in parts]
    for page in pages:
        page.dials = dials_for(dials, shape)
    return pages


def _parts(keys: list[Key], size: int) -> list[list[Key]]:
    return [keys[i : i + size] for i in range(0, len(keys), size)]


class AppProfiles:
    def __init__(self, connector: Connector, deck_serial: Callable[[], str], apps: tuple[App, ...] = APPS) -> None:
        self._connector = connector
        self._deck_serial = deck_serial
        self._apps = apps

    async def offer(self) -> list[dict]:
        """The apps on this PC: {name, state}, where state is new, moved (needs a new link) or done."""
        _, _, profiles = await self._deck()
        found = []
        for app in self._apps:
            if program := app.program():
                state, _ = self._state(app, program, profiles)
                found.append({"name": app.name, "state": state})
        return found

    async def add(self, name: str) -> None:
        """Makes the profile of one app, or links it again if the app has moved. Leaves others alone."""
        device, shape, profiles = await self._deck()
        app = next((each for each in self._apps if each.name == name), None)
        program = app.program() if app else ""
        if not program:
            raise ProfileError(f"{name} was not found on this PC.")
        state, profile = self._state(app, program, profiles)
        try:
            if state == "moved":
                await self._call("profile_set_app", profile_id=profile["id"], app_path=program)
            elif state == "new":
                await self._make(app, program, device, shape, profiles)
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

    async def _deck(self) -> tuple[str, Shape, list[dict]]:
        """(id of our deck in Stream Deck, what it has, its profiles)"""
        if not self._connector.program.exists():
            raise ProfileError("This needs a newer Stream Deck app. Update it, then try again.")
        try:
            devices = (await self._call("device_list"))["devices"]
            device = next((each for each in devices if self._deck_serial() in each["id"]), None)
            if device is None:
                raise ProfileError("Stream Deck does not know this deck yet. Connect it first.")
            grid, dials = device["button_layout"], device.get("encoder_layout") or {}
            shape = Shape(grid["columns"], grid["rows"], dials.get("columns", 0))
            return device["id"], shape, (await self._call("profile_list", device_id=device["id"]))["profiles"]
        except ConnectorError as error:
            log.warning("no answer about the profiles: %s", error)
            raise ProfileError("Stream Deck does not answer. Check that it is running, then try again.") from error

    async def _make(self, app: App, program: str, device: str, shape: Shape, profiles: list[dict]) -> None:
        default = await self._default(device, profiles)
        # Explorer is in front whenever the desktop is. So its profile is a copy
        # of the default one, with Explorer's keys where there is room.
        copied = app.table is EXPLORER and default is not None
        if copied:
            profile = (await self._call("profile_duplicate", profile_id=default, name=app.name))["id"]
        else:
            profile = (await self._call("profile_create", device_id=device, name=app.name))["id"]
        try:
            first = await self._first_page(profile)
            if copied:
                pages = await self._pages_of_a_copy(app, shape, profile, first)
            else:
                pages = arrange(app.table, app.dials, shape, default)
            layers = await self._add_pages(profile, first, len(pages))
            with tempfile.TemporaryDirectory() as folder:
                for layer, page in zip(layers, pages):
                    await self._fill(profile, layer, page, Path(folder))
            await self._show(profile, first)
            # Last, so that the app does not show a half-made profile.
            await self._call("profile_set_app", profile_id=profile, app_path=program)
        except BaseException:
            await self._call("profile_delete", profile_id=profile)
            raise
        finally:
            if default:
                await self._show(default, await self._first_page(default))

    async def _default(self, device: str, profiles: list[dict]) -> str | None:
        """The profile for all other apps. Marks one if there is none, as on every new deck.

        Without it the keys of an app would stay after leaving the app.
        """
        marked = next((each["id"] for each in profiles if each["app_path"] == "*"), None)
        unlinked = [each["id"] for each in profiles if not each["app_path"]]
        if marked or not unlinked:
            return marked
        showing = (await self._call("layer_get_visible", device_id=device))["id"]
        chosen = unlinked[0]
        for profile in unlinked:
            layers = (await self._call("layer_list", profile_id=profile))["layers"]
            if showing in [layer["id"] for layer in layers]:
                chosen = profile
        await self._call("profile_set_app", profile_id=chosen, app_path="*")
        return chosen

    async def _pages_of_a_copy(self, app: App, shape: Shape, profile: str, first: str) -> list[Page]:
        """What to add to the copied first page, and further pages if it has too little room."""
        await self._show(profile, first)
        used = {(each["col"], each["row"]) for each in await self._placed(first) if each.get("controller") != "Encoder"}
        free = [spot for spot in shape.spots if spot not in used]
        keys = read(app.table)
        if len(free) >= len(keys):
            return [Page(dict(zip(free, keys)))]
        more = arrange(app.table, app.dials, shape, None)
        if 10 < len(shape.spots) < 32 and free:
            # This deck needs a key to get to the new page.
            return [Page({free[-1]: Key("Explorer", "E838", "orange", PAGE_ON, {})}), *more]
        return [Page(), *more]

    async def _add_pages(self, profile: str, first: str, count: int) -> list[str]:
        """Adds pages after the first, up to `count`. Returns all that are to be filled."""
        await self._show(profile, first)
        own = {each["id"] for each in await self._placed(first)}
        layers = [first]
        for index in range(1, count):
            layers.append((await self._call("layer_create", profile_id=profile, index=index))["id"])
        # With further pages, Stream Deck puts keys of its own for turning them
        # on some decks. Ours have fixed places, so take those away.
        for layer in layers if count > 1 else []:
            await self._show(profile, layer)
            for action in await self._placed(layer):
                if action["id"] not in own:
                    await self._call("action_delete", action_id=action["id"])
        return layers

    async def _fill(self, profile: str, layer: str, page: Page, folder: Path) -> None:
        await self._show(profile, layer)
        for spot, key in page.keys.items():
            await self._place(profile, layer, spot, "Keypad", key, folder)
        for number, dial in enumerate(page.dials):
            await self._place(profile, layer, (number, 0), "Encoder", dial, folder)

    async def _first_page(self, profile: str) -> str:
        layers = (await self._call("layer_list", profile_id=profile))["layers"]
        return next(each["id"] for each in layers if each["page_index"] == 0)

    async def _show(self, profile: str, layer: str) -> None:
        await self._call("profile_switch", profile_id=profile, layer_id=layer)

    async def _placed(self, layer: str) -> list[dict]:
        return (await self._call("layer_list_actions", layer_id=layer))["actions"]

    async def _place(self, profile: str, layer: str, spot: Spot, controller: str, key: Key, folder: Path) -> None:
        file = folder / f"{key.symbol.encode().hex()}-{key.colour}.png"
        if not file.exists():
            key.picture().save(file)
        for attempt in range(TRIES):
            try:
                dial = controller == "Encoder"
                placed = await self._call(
                    "action_place", layer_id=layer, col=spot[0], row=spot[1], controller=controller,
                    action_type=key.action, settings={} if dial else key.settings, title=key.label, style=TITLE,
                )  # fmt: skip
                if dial and key.settings:  # Stream Deck takes the turns only after placing
                    await self._call("action_set_settings", id=placed["id"], settings=key.settings)
                await self._call("action_set_icon", action_id=placed["id"], icon=str(file))
                return
            except ConnectorError:
                if attempt == TRIES - 1:
                    raise
                # Opening another app switches the profile, and keys can only be
                # placed on the one that is showing.
                await self._show(profile, layer)
                for action in await self._placed(layer):
                    if (action["col"], action["row"], action.get("controller", "Keypad")) == (*spot, controller):
                        await self._call("action_delete", action_id=action["id"])
