"""Cuts pictures out of the photographs all around: photos.py <downloads> <out> [look]."""
import sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SOURCE, OUT = sys.argv[1], sys.argv[2]


def cut(name, yaw, pitch, wide_angle, size):
    """What a camera sees that looks this way: degrees to the right and up, and the angle across."""
    w, h = size
    big = 2  # finer first, then smaller: no jagged edges
    photo = np.asarray(Image.open(f"{SOURCE}/photos/{name}.jpg").convert("RGB"))
    high, wide = photo.shape[:2]
    f = (w * big / 2) / np.tan(np.radians(wide_angle) / 2)
    x, y = np.meshgrid(np.arange(w * big) - w * big / 2 + 0.5, h * big / 2 - 0.5 - np.arange(h * big))
    p, t = np.radians(pitch), np.radians(yaw)
    up, far = y * np.cos(p) + f * np.sin(p), f * np.cos(p) - y * np.sin(p)
    across = np.arctan2(x, far) + t
    above = np.arctan2(up, np.hypot(x, far))
    u = (across / (2 * np.pi) + 0.5) % 1 * (wide - 1)
    v = np.clip((0.5 - above / np.pi) * (high - 1), 0, high - 2)
    i, j = u.astype(int), v.astype(int)
    a, b = (u - i)[..., None], (v - j)[..., None]
    k = (i + 1) % wide
    made = (photo[j, i] * (1 - a) + photo[j, k] * a) * (1 - b) + (photo[j + 1, i] * (1 - a) + photo[j + 1, k] * a) * b
    return Image.fromarray(np.uint8(np.clip(made, 0, 255))).resize(size, Image.LANCZOS)


if len(sys.argv) > 3:
    names = ["simons_town_rocks", "lakeside_sunrise", "secluded_beach", "cape_hill", "mossy_forest"]
    sheet = Image.new("RGB", (6 * 330, 5 * 170))
    for r, name in enumerate(names):
        for c in range(6):
            sheet.paste(cut(name, c * 60, 0, 85, (326, 166)), (c * 330, r * 170))
    sheet.save(f"{OUT}/photos-look.png")
else:
    import os
    os.makedirs(f"{OUT}/photos", exist_ok=True)
    for name, photo, *how in [
        ("hero", "simons_town_rocks", 74, -1, 104, (3440, 800)),
        ("wallpaper", "mossy_forest", 26, -2, 96, (3440, 1440)),
    ]:
        cut(photo, *how).save(f"{OUT}/photos/{name}.jpg", quality=95)
    # The print in the frame on the shelf: black and white, and stretched to a square.
    cut("cape_hill", -4, 5, 58, (1024, 712)).convert("L").point(lambda v: min(255, max(0, int((v - 40) * 1.25)))).convert("RGB").resize((512, 512), Image.LANCZOS).save(f"{OUT}/tex/frame_photo.png")
    # The cover of the piece of music in the panel: bare trees in a lake, black and white.
    cut("lakeside_sunrise", 53, -5, 42, (600, 600)).convert("L").point(lambda v: min(255, max(0, int((v - 30) * 1.2)))).convert("RGB").resize((380, 380), Image.LANCZOS).save("../public/textures/cover.webp", quality=84, method=6)
    # The hub shows the same wallpaper, as Windows does.
    small = cut("mossy_forest", 26, -2, 80, (2048, 1200))
    small.save("../public/textures/wallpaper.webp", quality=82, method=6)
    small.resize((1024, 600), Image.LANCZOS).save("../public/textures/wallpaper-phone.webp", quality=80, method=6)
