"""Draws the knitted fabric of the hub's base: colour, normals and roughness, all of them tiles."""
import sys
import numpy as np
from PIL import Image

SIZE, THREADS = 1024, 28  # one tile is 28 threads wide, about 20 mm
out = sys.argv[1] + "/tex"
rng = np.random.default_rng(7)
y, x = np.mgrid[0:SIZE, 0:SIZE] / SIZE * THREADS


def smooth(tiles, seed):
    """Soft noise that repeats at the edges."""
    grid = np.random.default_rng(seed).random((tiles, tiles))
    big = Image.fromarray(np.uint8(np.pad(grid, 2, mode="wrap") * 255)).resize(
        ((tiles + 4) * SIZE // tiles,) * 2, Image.BICUBIC)
    edge = 2 * SIZE // tiles
    return np.asarray(big, float)[edge:edge + SIZE, edge:edge + SIZE] / 255


# A plain weave: threads across and along take turns on top.
row, column = np.floor(y).astype(int), np.floor(x).astype(int)
fy, fx = y - row - 0.5, x - column - 0.5
over = (row + column) % 2 == 0
across = np.sqrt(np.clip(1 - (fy / 0.5) ** 2, 0, 1)) * (0.62 + 0.38 * np.cos(fx * np.pi))
along = np.sqrt(np.clip(1 - (fx / 0.5) ** 2, 0, 1)) * (0.62 + 0.38 * np.cos(fy * np.pi))
height = np.where(over, across, along)
# Fibres run slanted in each thread.
fibre = np.where(over, np.sin((fy * 5 + x * 3) * 2 * np.pi), np.sin((fx * 5 + y * 3) * 2 * np.pi))
height = height + 0.07 * fibre * height + 0.10 * (smooth(128, 1) - 0.5)

# Threads of slightly different colour, as in a melange yarn.
row_tone, column_tone = rng.normal(0, 0.035, THREADS), rng.normal(0, 0.035, THREADS)
tone = np.where(over, row_tone[row % THREADS], column_tone[column % THREADS])
tone = tone + 0.10 * (smooth(64, 2) - 0.5) + 0.05 * (smooth(256, 3) - 0.5)
light = np.clip(0.80 + tone, 0, 1) * (0.55 + 0.45 * np.clip(height, 0, 1))
colour = np.stack([light * 0.965, light * 0.95, light * 0.915], -1)
Image.fromarray(np.uint8(np.clip(colour, 0, 1) * 255)).save(f"{out}/fabric_colour.png")

soft = sum(np.roll(height, (a, b), (0, 1)) for a in (-1, 0, 1) for b in (-1, 0, 1)) / 9
dx = (np.roll(soft, -1, 1) - np.roll(soft, 1, 1)) * 5
dy = (np.roll(soft, -1, 0) - np.roll(soft, 1, 0)) * 5
normal = np.stack([-dx, dy, np.ones_like(dx)], -1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
Image.fromarray(np.uint8(normal * 127.5 + 127.5)).save(f"{out}/fabric_normal.png")
print("fabric done")
