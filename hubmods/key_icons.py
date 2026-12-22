"""Draws key pictures with the symbols of Windows' own icon font."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SIZE = 288
FONTS = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "Fonts"
SYMBOLS = ("SegoeIcons.ttf", "segmdl2.ttf")  # Windows 11, Windows 10: the same codes
COLOURS = {  # top left, bottom right
    "blue": ("#2f6fd6", "#1b3f8f"),
    "green": ("#2fa866", "#14603a"),
    "red": ("#d6483f", "#84231d"),
    "orange": ("#e08a2e", "#8f4d10"),
    "purple": ("#8a55d0", "#4b2a80"),
    "teal": ("#25a0a6", "#0f5a60"),
    "grey": ("#5c6470", "#2f343c"),
}


def symbol_font() -> Path:
    return next((FONTS / name for name in SYMBOLS if (FONTS / name).exists()), FONTS / "segoeui.ttf")


def _rgb(text: str) -> tuple[int, int, int]:
    return tuple(int(text[i : i + 2], 16) for i in (1, 3, 5))


@lru_cache
def _tile(colour: str) -> Image.Image:
    first, last = map(_rgb, COLOURS[colour])
    small = Image.new("RGB", (32, 32))
    small.putdata([
        tuple(round(a + (b - a) * (x + y) / 62) for a, b in zip(first, last)) for y in range(32) for x in range(32)
    ])  # fmt: skip
    return small.resize((SIZE, SIZE), Image.Resampling.BICUBIC)


def draw_dial(symbol: str) -> Image.Image:
    """The symbol alone, for the touch strip above a dial."""
    image = Image.new("RGBA", (144, 144))
    font = ImageFont.truetype(str(symbol_font()), 112)
    ImageDraw.Draw(image).text((72, 72), chr(int(symbol, 16)), font=font, fill="white", anchor="mm")
    return image


def draw(symbol: str, colour: str) -> Image.Image:
    """`symbol` is a hexadecimal character code, or text between quotes."""
    if symbol.startswith('"'):
        text, file, size = symbol.strip('"'), FONTS / "seguisb.ttf", 118
        if len(text) > 2:
            size = 96
    else:
        text, file, size = chr(int(symbol, 16)), symbol_font(), 116
    font = ImageFont.truetype(str(file), size)
    image = _tile(colour).copy()
    # A little above the middle, because Stream Deck writes the label below.
    ImageDraw.Draw(image).text((SIZE / 2, SIZE * 0.40), text, font=font, fill="white", anchor="mm")
    return image
