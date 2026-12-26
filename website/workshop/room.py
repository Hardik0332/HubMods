"""The room that glass and metal mirror, from a photograph all around with all its light:
room.py <downloads> <file.webp>. Stored is (light / 40) ^ 1/4, so 8 bits are enough for lamps and shadows."""
import sys
import numpy as np
from PIL import Image


def read_hdr(path):
    """Radiance pictures with run lengths, as Poly Haven writes them."""
    data = open(path, "rb").read()
    end = data.index(b"\n\n") + 2
    line = data[end:data.index(b"\n", end)]
    _, high, _, wide = line.split()
    high, wide, at = int(high), int(wide), end + len(line) + 1
    made = np.zeros((high, wide, 4), np.uint8)
    for row in range(high):
        at += 4
        for part in range(4):
            x = 0
            while x < wide:
                count = data[at]
                if count > 128:
                    made[row, x:x + count - 128, part] = data[at + 1]
                    x, at = x + count - 128, at + 2
                else:
                    made[row, x:x + count, part] = np.frombuffer(data, np.uint8, count, at + 1)
                    x, at = x + count, at + 1 + count
    return made[..., :3].astype(float) * np.exp2(made[..., 3:].astype(float) - 136)


room = read_hdr(f"{sys.argv[1]}/brown_photostudio_02/brown_photostudio_02.hdr")
small = np.stack([np.asarray(Image.fromarray(room[..., c].astype(np.float32)).resize((512, 256), Image.BOX)) for c in range(3)], -1)
small /= (small * np.array([0.2126, 0.7152, 0.0722])).sum(-1).mean()  # its mean is 1
print("mean 1, brightest", small.max().round(1), "darkest", small.min().round(4))
grey = small.mean(-1, keepdims=True)
small = grey + (small - grey) * 0.8
Image.fromarray(np.uint8(np.clip((np.clip(small, 0, None) / 40) ** 0.25, 0, 1) * 255)).save(sys.argv[2], quality=86, method=6)
if len(sys.argv) > 3:
    Image.fromarray(np.uint8(np.clip(small ** 0.45 * 0.6, 0, 1) * 255)).save(sys.argv[3])
