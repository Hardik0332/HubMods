"""Draws the keys of all apps on one picture, to look at after changing app_keys.py.

    python tools/key_sheet.py sheet.png
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image, ImageDraw, ImageFont  # noqa: E402

from hubmods.app_keys import APPS, EXPLORER  # noqa: E402
from hubmods.key_icons import FONTS  # noqa: E402
from hubmods.profiles import Shape, arrange, read  # noqa: E402

SIZE, ACROSS, COLUMNS, ROWS = 84, 3, 8, 4

font = ImageFont.truetype(str(FONTS / "seguisb.ttf"), 14)
width, height = COLUMNS * SIZE + 30, ROWS * SIZE + 40
picture = Image.new("RGB", (ACROSS * width, -(-len(APPS) // ACROSS) * height), "#101010")
pen = ImageDraw.Draw(picture)
for index, app in enumerate(APPS):
    left, top = index % ACROSS * width + 10, index // ACROSS * height + 8
    pen.text((left, top), app.name, font=font, fill="white")
    keys = {divmod(i, COLUMNS)[::-1]: key for i, key in enumerate(read(app.table))}
    for (column, row), key in (keys if app.table is EXPLORER else arrange(app.table, app.dials, Shape(COLUMNS, ROWS), "default")[0].keys).items():
        x, y = left + column * SIZE, top + 24 + row * SIZE
        picture.paste(key.picture().resize((SIZE - 6, SIZE - 6), Image.Resampling.LANCZOS), (x, y))
        pen.text((x + (SIZE - 6) / 2, y + SIZE - 12), key.label, font=font, fill="white", anchor="ms")
picture.save(sys.argv[1])
