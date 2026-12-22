"""Makes a Stream Deck profile with keys for each app in app_profiles.py.

    python tools/make_profiles.py --sheet sheet.png   only draws all keys
    python tools/make_profiles.py                     makes the missing profiles
    python tools/make_profiles.py VLC Chrome          only these

An app that already has a profile of that name is left alone.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import re
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image, ImageDraw, ImageFont

import icons
from app_profiles import EXPLORER, EXPLORER_PROGRAM, PROFILES
from hubmods.elgato import Connector, ConnectorError

COLUMNS, ROWS = 8, 4
HOTKEY = "com.elgato.streamdeck.system.hotkey"
MEDIA = "com.elgato.streamdeck.system.multimedia"
SWITCH = "com.elgato.streamdeck.profile.rotate"
MODIFIERS = {"Ctrl", "Shift", "Alt", "Win"}
TITLE = {
    "visible": True, "color": "#ffffff", "alignment": "bottom", "font_family": "", "font_size": 10,
    "bold": False, "italic": False, "underline": False, "outline": 2,
}  # fmt: skip


@dataclass(frozen=True)
class Key:
    label: str
    symbol: str
    colour: str
    action: str
    settings: dict

    def picture(self) -> Image.Image:
        return icons.draw(self.symbol, self.colour)


def shortcut(text: str) -> dict:
    *modifiers, key = text.split("+")
    if not set(modifiers) <= MODIFIERS:
        raise ValueError(f"unknown shortcut {text}")
    return {"press": {"modifiers": modifiers, "key": key}}


def read(table: str) -> list[Key | None]:
    keys = []
    for line in filter(None, map(str.strip, table.splitlines())):
        if line == "-":
            keys.append(None)
            continue
        label, symbol, press, colour = re.split(r" \| ", line)
        keys.append(Key(label, symbol, colour, HOTKEY, shortcut(press)))
    return keys


def last_row(default_profile: str) -> list[Key | None]:
    media = [("Prev", "E892", 0), ("Play", "E768", 1), ("Next", "E893", 2),
             ("Mute", "E74F", 4), ("Vol -", "E993", 6), ("Vol +", "E767", 5)]  # fmt: skip
    home = Key("Default", "E80F", "grey", SWITCH, {"DeviceUUID": "", "ProfileUUID": default_profile, "PageIndex": 0})
    return [home, None, *(Key(label, symbol, "grey", MEDIA, {"actionIdx": index}) for label, symbol, index in media)]


def layout(table: str, default_profile: str) -> dict[tuple[int, int], Key]:
    keys = read(table)
    if len(keys) != COLUMNS * (ROWS - 1):
        raise ValueError(f"{len(keys)} keys instead of {COLUMNS * (ROWS - 1)}")
    return {divmod(i, COLUMNS)[::-1]: key for i, key in enumerate(keys + last_row(default_profile)) if key}


def sheet(target: Path) -> None:
    """All keys on one picture, to look at before making anything."""
    size, rows = 84, []
    for name, (_, table) in PROFILES.items():
        rows.append((name, layout(table, "")))
    rows.append(("File Explorer (added)", {(i % COLUMNS, i // COLUMNS): key for i, key in enumerate(read(EXPLORER))}))
    font = ImageFont.truetype("C:/Windows/Fonts/seguisb.ttf", 14)
    across = 3
    width, height = COLUMNS * size + 30, ROWS * size + 40
    picture = Image.new("RGB", (across * width, -(-len(rows) // across) * height), "#101010")
    pen = ImageDraw.Draw(picture)
    for index, (name, keys) in enumerate(rows):
        left, top = index % across * width + 10, index // across * height + 8
        pen.text((left, top), name, font=font, fill="white")
        for (column, row), key in keys.items():
            x, y = left + column * size, top + 24 + row * size
            picture.paste(key.picture().resize((size - 6, size - 6), Image.Resampling.LANCZOS), (x, y))
            pen.text((x + (size - 6) / 2, y + size - 12), key.label, font=font, fill="white", anchor="ms")
    picture.save(target)


async def place(deck: Connector, layer: str, spot: tuple[int, int], key: Key, folder: Path) -> None:
    placed = await deck.call(
        "action_place", layer_id=layer, col=spot[0], row=spot[1], action_type=key.action,
        settings=key.settings, title=key.label, style=TITLE,
    )  # fmt: skip
    file = folder / f"{key.symbol.encode().hex()}-{key.colour}.png"
    if not file.exists():
        key.picture().save(file)
    await deck.call("action_set_icon", action_id=placed["id"], icon=str(file))


async def make(wanted: list[str]) -> None:
    deck = Connector()
    try:
        device = next(d for d in (await deck.call("device_list"))["devices"] if d["type"] == "Stream Deck XL")["id"]
        profiles = {p["name"]: p for p in (await deck.call("profile_list", device_id=device))["profiles"]}
        default = next(p for p in profiles.values() if p["app_path"] == "*")
        jobs = [(name, os.path.expandvars(program), table) for name, (program, table) in PROFILES.items()]
        jobs.append(("File Explorer", EXPLORER_PROGRAM, None))
        with tempfile.TemporaryDirectory() as folder:
            for name, program, table in jobs:
                if wanted and name not in wanted:
                    continue
                if name in profiles:
                    print(f"{name}: is there already")
                elif not Path(program).exists():
                    print(f"{name}: not installed")
                else:
                    count = await fill(deck, device, default["id"], name, program, table, Path(folder))
                    print(f"{name}: {count} keys", flush=True)
        await show(deck, default["id"])
    finally:
        await deck.close()


async def show(deck: Connector, profile: str) -> str:
    layers = (await deck.call("layer_list", profile_id=profile))["layers"]
    layer = next(each["id"] for each in layers if each["page_index"] == 0)
    await deck.call("profile_switch", profile_id=profile, layer_id=layer)
    return layer


async def fill(deck: Connector, device: str, default: str, name: str, program: str, table: str | None, folder: Path) -> int:
    if table is None:
        profile = (await deck.call("profile_duplicate", profile_id=default, name=name))["id"]
        layer = await show(deck, profile)
        used = {(a["col"], a["row"]) for a in (await deck.call("layer_list_actions", layer_id=layer))["actions"]}
        free = [(c, r) for r in range(ROWS) for c in range(COLUMNS) if (c, r) not in used]
        keys = dict(zip(free, read(EXPLORER)))
    else:
        profile = (await deck.call("profile_create", device_id=device, name=name))["id"]
        layer = await show(deck, profile)
        keys = layout(table, default)
    for spot, key in keys.items():
        for attempt in range(3):
            try:
                await place(deck, layer, spot, key, folder)
                break
            except ConnectorError:
                # Opening another app switches the profile, and keys can only
                # be placed on the one that is showing.
                if attempt == 2:
                    raise
                await show(deck, profile)
                there = (await deck.call("layer_list_actions", layer_id=layer))["actions"]
                for action in there:
                    if (action["col"], action["row"]) == spot:
                        await deck.call("action_delete", action_id=action["id"])
    # Last, so that the app does not show a half-made profile.
    await deck.call("profile_set_app", profile_id=profile, app_path=program)
    return len(keys)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sheet", type=Path)
    parser.add_argument("names", nargs="*")
    options = parser.parse_args()
    if options.sheet:
        sheet(options.sheet)
    else:
        asyncio.run(make(options.names))
