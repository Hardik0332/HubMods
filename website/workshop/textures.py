"""Makes all textures: textures.py <downloads> <out>. Each one is a tile that can be repeated.

Roughness is in the green part of the *_rough pictures, as glTF wants it."""
import glob
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SOURCE, OUT = sys.argv[1], sys.argv[2]


def noise(size, low, high, seed):
    """Random waves between two lengths (in pixels). It repeats at the edges. Mean 0, spread 1."""
    f = np.hypot(np.fft.fftfreq(size)[:, None], np.fft.fftfreq(size)[None])
    white = np.fft.fft2(np.random.default_rng(seed).normal(size=(size, size)))
    band = np.exp(-(f * low) ** 2) * (1 - np.exp(-(f * high) ** 2))
    made = np.fft.ifft2(white * band).real
    return (made - made.mean()) / made.std()


def save(name, pixels):
    Image.fromarray(np.uint8(np.clip(pixels, 0, 1) * 255)).save(f"{OUT}/{name}.png")


def normals(name, height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(dx)], -1)
    save(name, n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5)


def rough(name, value):
    save(name, np.stack([np.ones_like(value), value, np.ones_like(value)], -1))


def scan(asset, kind, size):
    found = glob.glob(f"{SOURCE}/{asset}/textures/*_{kind}_*") or glob.glob(f"{SOURCE}/{asset}/textures/*_rough_*")
    file = found[0]  # some have their roughness on its own
    return np.asarray(Image.open(file).convert("RGB").resize((size, size), Image.LANCZOS), float) / 255


def recolour(picture, target, contrast, colourful=0.5):
    """Keeps the structure of a scan, but gives it another mean colour."""
    grey = picture.mean(-1, keepdims=True)
    tint = picture - grey
    return np.array(target) * (1 + (grey / grey.mean() - 1) * contrast) + (tint - tint.mean((0, 1))) * colourful


def wood():
    """Walnut, 1 m wide. The scan is evenly lit and a little pale: oil makes the dark lines darker."""
    size = 2048
    colour = scan("black_walnut_veneer_02", "diff", size)
    grey = colour.mean(-1)
    lines = grey / grey.mean() - 1  # the growth lines and pores
    broad = noise(size, 120, 900, 5) * 0.035 + noise(size, 30, 160, 6) * 0.012  # no board is the same all over
    tint = colour / colour.mean((0, 1)) / (1 + lines[..., None])  # how the lines differ in colour, not in light
    save("walnut_colour", np.array([0.530, 0.400, 0.300]) * np.clip(1 + lines * 1.65, 0.12, 2)[..., None] * tint * (1 + broad[..., None]))
    save("walnut_normal", scan("black_walnut_veneer_02", "nor_gl", 1024))
    grain = np.asarray(Image.fromarray(np.uint8(np.clip(lines * 200 + 128, 0, 255))).resize((1024, 1024), Image.LANCZOS), float) / 200 - 0.64
    rough("walnut_rough", np.clip(0.40 - grain * 0.75 + noise(1024, 40, 300, 3) * 0.035 + np.abs(noise(1024, 3, 14, 4)) * 0.012, 0, 1))


def cloth():
    save("linen_colour", recolour(scan("rough_linen", "diff", 1024), [0.262, 0.268, 0.275], 1.25, 0.1))
    save("linen_normal", scan("rough_linen", "nor_gl", 1024))
    save("leather_normal", scan("leather_white", "nor_gl", 512))
    grain = scan("leather_white", "arm", 512)[..., 1]
    rough("leather_rough", 0.52 + (grain - grain.mean()) * 1.2)


def room():
    # The clouds of the real wall, and the fine skin that a paint roller leaves. 1024 pixels are 2.6 m.
    clouds = recolour(scan("beige_wall_001", "diff", 1024), [0.82, 0.81, 0.79], 0.55, 0.3)
    f = np.hypot(np.fft.fftfreq(1024)[:, None], np.fft.fftfreq(1024)[None])
    soft = np.stack([np.fft.ifft2(np.fft.fft2(clouds[..., c]) * np.exp(-(f * 14) ** 2)).real for c in range(3)], -1)
    skin = noise(1024, 1.2, 5, 41)
    save("wall_colour", soft + skin[..., None] * 0.006)
    # Fine plaster, smoothed by hand: broad strokes of the trowel, and small pits that it left.
    broad = noise(1024, 26, 150, 42)
    strokes = np.asarray(Image.fromarray(np.uint8(np.clip(noise(1024, 4, 26, 43) * 40 + 128, 0, 255))).resize((3072, 1024)).crop((0, 0, 1024, 1024)), float) / 40
    pits = -np.clip(noise(1024, 1.6, 7, 44) - 1.7, 0, 3)
    normals("wall_normal", skin * 0.5 + broad * 7 + strokes * 1.1 + pits * 4, 0.05)
    save("floor_colour", recolour(scan("concrete_floor_worn_001", "diff", 1024), [0.56, 0.55, 0.53], 0.8, 0.4))


def plastic():
    # Moulded plastic has a fine, soft leather-like grain: 512 pixels are 30 mm.
    bumps = noise(512, 5, 16, 11)
    normals("grain_normal", np.tanh(bumps * 0.9), 0.16)
    # Blasted and anodised metal: finer and sharper. 512 pixels are 24 mm.
    normals("metal_normal", noise(512, 2.2, 7, 12), 0.10)
    # Thick paint on steel: soft waves like the skin of an orange. 512 pixels are 60 mm.
    normals("paint_normal", noise(512, 9, 40, 13), 0.10)


def leaves():
    """One leaf: 512 pixels are the length of a leaf (see leaf() in models/backdrop.js). Veins, spots of
    paler green, and a normal map that lets the green between the veins stand up a little."""
    size = 512
    y, x = np.mgrid[0:size, 0:size] / size
    x, y = (x - 0.5) * 1.1, (1 - y) * 1.2 - 0.09  # as the leaf is built: its stem at 0, its tip at 1.08
    veins, broad = np.zeros((size, size)), np.zeros((size, size))
    away = np.abs(x)
    veins = np.maximum(veins, np.exp(-(x / (0.012 * (1.25 - np.clip(y, 0, 1)))) ** 2))
    for k, start in enumerate([-0.02, 0.10, 0.23, 0.37, 0.52, 0.67, 0.81]):
        bend = start + away * (0.62 - k * 0.02) + away ** 2 * 0.55
        far = (y - bend) * 0.84
        thin = 0.0085 * (1 - away * 1.5).clip(0.25, 1)
        veins = np.maximum(veins, np.exp(-(far / thin) ** 2) * (1 - away * 1.1).clip(0, 1))
        broad = np.maximum(broad, np.exp(-(far / 0.036) ** 2) * (1 - away * 1.6).clip(0, 1))
    net = np.abs(noise(size, 5, 26, 71))
    net = np.exp(-(net / 0.16) ** 2)  # the fine net between the veins
    cloud = noise(size, 34, 190, 72)
    mix = np.clip(0.5 + cloud * 0.16 + away * 0.35 - broad * 0.30, 0, 1)[..., None]
    green = np.array([0.355, 0.470, 0.165]) * (1 - mix) + np.array([0.165, 0.315, 0.095]) * mix
    pale = np.clip(noise(size, 20, 130, 73) * 1.2 - 1.75, 0, 0.8)[..., None]  # the spots of a pothos
    green = green * (1 - pale * 0.75) + np.array([0.70, 0.73, 0.42]) * pale * 0.75
    green = green * (1 + net[..., None] * 0.06) + veins[..., None] * (np.array([0.62, 0.68, 0.36]) - green) * 0.62
    edge = np.clip((away - 0.36) * 5, 0, 1)[..., None] * 0.10
    save("leaf_colour", green * (1 - edge) + np.array([0.55, 0.50, 0.20]) * edge)
    rise = -veins * 5 - broad * 5 + net * -0.55 + noise(size, 10, 40, 74) * 0.7
    normals("leaf_normal", rise, 0.10)


def use():
    """Marks of use: 1024 pixels are 250 mm. Cloudy differences, wiping marks and thin scratches."""
    size = 1024
    clouds = noise(size, 40, 260, 21) * 0.5 + noise(size, 12, 60, 22) * 0.22
    big = Image.new("L", (size * 3, size * 3), 0)
    pen, rng = ImageDraw.Draw(big), np.random.default_rng(23)
    for _ in range(170):
        x, y, a, long = *rng.integers(0, size, 2), rng.normal(0.5, 0.5), rng.uniform(20, 190)
        bow = rng.normal(0, 0.15)
        line = [(x + long * t * np.cos(a + bow * t), y + long * t * np.sin(a + bow * t)) for t in np.linspace(0, 1, 9)]
        for sx in range(3):
            for sy in range(3):
                pen.line([(px + sx * size, py + sy * size) for px, py in line], fill=int(rng.uniform(40, 150)))
    scratches = np.asarray(big, float)[size:2 * size, size:2 * size] / 255
    rough("used_rough", np.clip(0.70 + clouds * 0.075 - scratches * 0.10, 0, 1))

    # Fingers on glass: 1024 pixels are 180 mm. Nearly nothing, only seen where light is mirrored.
    y, x = np.mgrid[0:size, 0:size].astype(float)
    marks = np.zeros((size, size))
    for _ in range(11):
        cx, cy, turn = *rng.uniform(90, size - 90, 2), rng.uniform(0, np.pi)
        u, v = (x - cx) * np.cos(turn) + (y - cy) * np.sin(turn), -(x - cx) * np.sin(turn) + (y - cy) * np.cos(turn)
        ring = np.hypot(u / 0.8, (v + 14) / 1.15) + 4 * np.sin(u / 17 + cx) + 3 * np.sin(v / 13 + cy)
        ridges = 0.5 + 0.5 * np.sin(ring * 2 * np.pi / 5.2)
        fade = np.clip(1 - (u / 40) ** 2 - (v / 54) ** 2, 0, 1) ** 0.7
        marks = np.maximum(marks, ridges * fade * rng.uniform(0.35, 1))
    wipes = np.clip(noise(size, 14, 120, 25) * 0.4 + noise(size, 90, 400, 26) * 0.6, 0, 2) * 0.25
    rough("glass_rough", np.clip(0.10 + marks * 0.30 + wipes * 0.22, 0, 1))


def braid():
    size, n = 256, 8
    y, x = np.mgrid[0:size, 0:size] / size * n
    a, b = (x + y) % 2 - 1, (x - y) % 2 - 1
    top = ((np.floor((x + y) / 2) + np.floor((x - y) / 2)) % 2) == 0
    height = np.where(top, np.sqrt(np.clip(1 - a ** 2, 0, 1)), np.sqrt(np.clip(1 - b ** 2, 0, 1)))
    normals("braid_normal", height, 2.2)
    save("braid_colour", np.repeat((0.35 + 0.65 * height)[..., None], 3, -1))


def board():
    """The mainboard, 244 x 305 mm, 4 pixels for each: traces, contacts and print."""
    wide, high = 976, 1220
    base, shine = Image.new("RGB", (wide, high), (23, 27, 28)), Image.new("L", (wide, high), 118)
    pen, gloss, rng = ImageDraw.Draw(base), ImageDraw.Draw(shine), np.random.default_rng(31)
    for _ in range(95):  # bundles of traces that turn by 45 degrees
        x, y, lanes = rng.integers(0, wide), rng.integers(0, high), rng.integers(3, 15)
        flat, way, down = rng.random() < 0.5, rng.choice([-1, 1]), rng.choice([-1, 1])
        one, two, three = rng.integers(30, 190), rng.integers(14, 90), rng.integers(30, 240)
        for lane in range(lanes):
            s = lane * 5
            p = [(0, s), (one - s * 0.41 * down, s), (one + two - s * 0.41 * down, s + two * down), (one + two + three, s + two * down)]
            p = [(x + way * a, y + b) if flat else (x + b, y + way * a) for a, b in p]
            pen.line(p, fill=(37, 45, 45), width=2)
            gloss.line(p, fill=92, width=2)
    for _ in range(1500):
        x, y, r = rng.integers(0, wide), rng.integers(0, high), rng.choice([2, 2, 3])
        pen.ellipse((x - r, y - r, x + r, y + r), fill=(122, 104, 68))
        gloss.ellipse((x - r, y - r, x + r, y + r), fill=70)
    small, mid = (ImageFont.load_default(s) for s in (13, 22))
    white = (176, 180, 178)
    for _ in range(330):  # small parts with their two contacts and a frame of print
        x, y, flat, s = rng.integers(8, wide - 30), rng.integers(8, high - 30), rng.random() < 0.5, rng.choice([5, 7, 9])
        w, h = (s * 2, s) if flat else (s, s * 2)
        pen.rectangle((x - 3, y - 3, x + w + 3, y + h + 3), outline=(105, 109, 107))
        pen.rectangle((x, y, x + w, y + h), fill=(172, 170, 164))
        third = (w // 3, 0) if flat else (0, h // 3)
        pen.rectangle((x + third[0], y + third[1], x + w - third[0], y + h - third[1]), fill=tuple(rng.choice([[26, 24, 22], [110, 82, 58], [54, 50, 46]])))
        gloss.rectangle((x, y, x + w, y + h), fill=80)
    for i in range(130):
        pen.text((rng.integers(10, wide - 50), rng.integers(10, high - 20)), f"{rng.choice(list('RCLQUD'))}{rng.integers(10, 990)}", font=small, fill=(120, 124, 122))
    for x, y, text in [(60, 90, "DIMM_A1  DIMM_A2  DIMM_B1  DIMM_B2"), (420, 90, "CPU_FAN"), (60, 1170, "SYS_FAN1"), (330, 1170, "USB3_1"), (560, 1170, "F_PANEL"), (470, 690, "M2_1"), (470, 910, "PCIEX16_2"), (760, 1100, "AUDIO")]:
        pen.text((x, y), text, font=mid, fill=white)
    base.save(f"{OUT}/board_colour.png")
    rough("board_rough", np.asarray(shine, float) / 255)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor(8) as pool:
        for job in [pool.submit(each) for each in (wood, cloth, room, plastic, leaves, use, braid, board)]:
            job.result()
    print(len(os.listdir(OUT)), "textures")
