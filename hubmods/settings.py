"""What the user can change, saved in settings.json, and made-up serial numbers."""

from __future__ import annotations

import copy
import ipaddress
import json
import os
import re
import secrets
import string
import sys
import uuid
from pathlib import Path

from .models import MODELS

# The installed program keeps its files in the user's profile, a copy run from
# source keeps them next to the source.
DATA = (
    Path(os.environ["APPDATA"]) / "HubMods"
    if getattr(sys, "frozen", False)
    else Path(__file__).resolve().parent.parent / "data"
)

WEB_PORT = 8765

DEFAULTS = {
    "layout": "xl",  # a model id, or "custom"
    "custom": [6, 3],  # columns and rows of the custom layout
    "gap": 12,  # pixels between keys on the Hub
    "radius": 14,  # percent
    "background": "#000000",
    # The dim clock: never, night (between the two times) or always, after so many
    # minutes without a touch.
    "clock": {"when": "never", "after": 5, "from": "23:00", "to": "07:00"},
    "hub": {"host": "", "name": "", "id": ""},  # the id stays when the address changes
    "show": True,  # keep the deck on the Hub
    "mode": "deck",  # what the screens show: the deck, or a Windows screen ("display")
    # The Windows screen to show ("" = the main one, "virtual" = the extra one), whether touches go back, the quality
    # of the pictures in percent, and whether the deck has a button to switch over.
    "display": {"monitor": "", "touch": True, "quality": 70, "button": False},
    "place": None,  # where the extra monitor is on the desktop: [left, top], once Windows has placed it
    "screens": [],  # allowed browsers: {id, name, key}, where key is the fingerprint of a secret
    "setup_done": False,  # whether the first-start guide is finished
    "distro": "",  # WSL distribution for the relay; "" = find one
}


def _whole(value, low: int, high: int) -> bool:
    return type(value) is int and low <= value <= high


def _is_time(value) -> bool:
    return isinstance(value, str) and re.fullmatch(r"([01][0-9]|2[0-3]):[0-5][0-9]", value) is not None


def _check(name: str, value):
    """Returns the value to store, or raises ValueError."""
    match name:
        case "layout":
            good = value == "custom" or (isinstance(value, str) and value in MODELS)
        case "custom":
            xl = MODELS["xl"]
            good = isinstance(value, list) and len(value) == 2
            good = good and _whole(value[0], 1, xl.columns) and _whole(value[1], 1, xl.rows)
        case "gap":
            good = _whole(value, 0, 40)
        case "radius":
            good = _whole(value, 0, 50)
        case "background":
            good = isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value)
        case "clock":
            good = isinstance(value, dict) and set(value) == {"when", "after", "from", "to"}
            good = good and value["when"] in ("never", "night", "always") and _whole(value["after"], 1, 240)
            good = good and all(_is_time(value[end]) for end in ("from", "to"))
        case "hub":
            if isinstance(value, dict):
                value = {"id": ""} | value  # versions up to 0.1.2 did not save it
            good = isinstance(value, dict) and set(value) == {"host", "name", "id"}
            good = good and all(isinstance(text, str) for text in value.values())
            if good and value["host"]:
                ipaddress.IPv4Address(value["host"])  # raises ValueError itself
            if good and value["id"]:
                uuid.UUID(value["id"])  # and so does this
        case "mode":
            good = value in ("deck", "display")
        case "display":
            good = isinstance(value, dict) and set(value) == {"monitor", "touch", "quality", "button"}
            good = good and isinstance(value["monitor"], str) and _whole(value["quality"], 30, 95)
            good = good and type(value["touch"]) is bool and type(value["button"]) is bool
        case "place":
            good = value is None or isinstance(value, list) and len(value) == 2
            good = good and all(_whole(each, -100_000, 100_000) for each in value or [])
        case "screens":
            good = isinstance(value, list) and len(value) <= 100
            good = good and all(isinstance(each, dict) and set(each) == {"id", "name", "key"} for each in value)
            good = good and all(isinstance(text, str) for each in value for text in each.values())
        case "show" | "setup_done":
            good = type(value) is bool
        case "distro":
            good = isinstance(value, str)
        case _:
            good = False
    if not good:
        raise ValueError(f"{name} cannot be {value!r}")
    return copy.deepcopy(value)


class Settings:
    def __init__(self, folder: Path = DATA) -> None:
        self.path = folder / "settings.json"
        self._serials = folder / "serials.json"
        self.values = copy.deepcopy(DEFAULTS)
        for name, value in _read(self.path).items():
            try:
                self.values[name] = _check(name, value)
            except ValueError:
                pass  # edited by hand or from another version: keep the default

    def __getitem__(self, name: str):
        return self.values[name]

    def update(self, changes: dict) -> None:
        """Stores all changes, or none of them if one is wrong."""
        self.values |= {name: _check(name, value) for name, value in changes.items()}
        _write(self.path, self.values)

    @property
    def model(self):
        """The Stream Deck to emulate. A custom grid is a part of the XL's."""
        return MODELS["xl" if self["layout"] == "custom" else self["layout"]]

    @property
    def grid(self) -> tuple[int, int]:
        """Columns and rows shown on the Hub."""
        if self["layout"] == "custom":
            columns, rows = self["custom"]
            return columns, rows
        return self.model.columns, self.model.rows

    def serial(self, name: str) -> str:
        """Made up on first use. The Elgato app ties profiles to it, so it must never change."""
        serials = _read(self._serials)
        if name not in serials:
            alphabet = string.ascii_uppercase + string.digits
            serials[name] = "ND" + "".join(secrets.choice(alphabet) for _ in range(12))
            _write(self._serials, serials)
        return serials[name]


def _read(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = path.with_suffix(".tmp")
    draft.write_text(json.dumps(data, indent=2), encoding="utf-8")
    draft.replace(path)  # never leaves a half-written file
