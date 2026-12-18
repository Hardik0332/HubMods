"""The Stream Deck models HubMods can present itself as."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Model:
    id: str
    name: str
    product_id: int
    columns: int
    rows: int
    key_size: int  # pixels, square
    panel: tuple[int, int]  # pixels of the whole screen behind the keys
    caps_tail: bytes  # bytes after the panel size, meaning unknown; empty = never recorded
    image_rotation: int  # degrees the page has to turn incoming images

    @property
    def keys(self) -> int:
        return self.columns * self.rows


MODELS = {
    model.id: model
    for model in (
        # Sizes from the deck-emulator project.
        Model("xl", "Stream Deck XL", 0x006C, 8, 4, 96, (1024, 600), b"", 180),
        # Values from a recording of a real dock with an MK.2 (Haukcode.StreamDeck project).
        Model("mk2", "Stream Deck MK.2", 0x0080, 5, 3, 72, (480, 272), bytes([4, 5, 1, 4, 4]), 180),
    )
}
