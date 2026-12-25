"""An overview of all textures: out/find/tex.png"""
import glob
import os
from PIL import Image, ImageDraw
files = sorted(glob.glob("out/tex/*.png"))
sheet = Image.new("RGB", (7 * 290, -(-len(files) // 7) * 308), "white")
pen = ImageDraw.Draw(sheet)
for n, file in enumerate(files):
    picture = Image.open(file).convert("RGB")
    side = min(*picture.size, 100000 if any(w in file for w in ("board", "wall", "oak", "floor", "glass", "used")) else 256)
    sheet.paste(picture.crop((0, 0, side, side)).resize((284, 284), Image.LANCZOS), (n % 7 * 290, n // 7 * 308))
    pen.text((n % 7 * 290 + 2, n // 7 * 308 + 287), f"{os.path.basename(file)} {picture.size[0]}", fill="black")
sheet.save("out/find/tex.png")
