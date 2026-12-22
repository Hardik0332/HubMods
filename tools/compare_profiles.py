"""Compares the pages, programs and pictures that the Python and the Rust version make for apps.

usage: python tools/compare_profiles.py <the built rust example "profiles">
Goes away together with the Python version.
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from PIL import Image, ImageChops, ImageStat  # noqa: E402

from hubmods.app_keys import APPS  # noqa: E402
from hubmods.profiles import Shape, arrange  # noqa: E402

program = str(Path(sys.argv[1]).resolve())
rust = [json.loads(line) for line in subprocess.run([program, "pages"], capture_output=True, check=True).stdout.splitlines()]
python = []


def show(key):
    return [key.label, key.symbol, key.colour, key.action, key.settings]


for app in APPS:
    python.append(["app", app.name, app.program() or None])
    for shape in (Shape(8, 4), Shape(5, 3), Shape(4, 2), Shape(4, 2, 4), Shape(9, 4, 6)):
        for default in (None, "p0"):
            for page in arrange(app.table, app.dials, shape, default):
                keys = [[list(spot), show(key)] for spot, key in sorted(page.keys.items(), key=lambda each: each[0])]
                python.append([keys, [show(key) for key in page.dials]])
for number, pair in enumerate(zip(python, rust, strict=True)):
    assert pair[0] == pair[1], f"{number}:\n  python {pair[0]}\n  rust   {pair[1]}"
print(f"{len(python) - len(APPS)} pages of {len(APPS)} apps and the places of the programs are the same")

with tempfile.TemporaryDirectory() as folder:
    subprocess.run([program, "icons", folder], check=True)
    apart, seen = [], set()
    for app in APPS:
        for page in arrange(app.table, app.dials, Shape(9, 4, 6), "p0"):
            for key in [*page.keys.values(), *page.dials]:
                name = f"{key.symbol.encode().hex()}-{key.colour}"
                if name in seen:
                    continue
                seen.add(name)
                black = Image.new("RGBA", key.picture().size, "black")
                pictures = [Image.alpha_composite(black, picture.convert("RGBA")).convert("RGB") for picture in (key.picture(), Image.open(Path(folder) / f"{name}.png"))]
                assert pictures[0].size == pictures[1].size
                apart.append((sum(ImageStat.Stat(ImageChops.difference(*pictures)).mean) / 3, name))
apart.sort()
print(f"{len(apart)} pictures: they differ by {apart[len(apart) // 2][0]:.2f} of 255 in the middle, at most {apart[-1][0]:.2f} ({apart[-1][1]})")
assert apart[-1][0] < 4
