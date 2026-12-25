"""Puts looks next to each other: sheet.py <out> <width> <columns> <names...>"""
import sys
from PIL import Image
out, wide, columns, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
images = [Image.open(f"out/looks/{n}.png").convert("RGB") for n in names]
images = [i.resize((wide, wide * i.height // i.width), Image.LANCZOS) for i in images]
high = max(i.height for i in images)
sheet = Image.new("RGB", (columns * (wide + 6), -(-len(images) // columns) * (high + 6)), "white")
for n, i in enumerate(images):
    sheet.paste(i, ((n % columns) * (wide + 6), (n // columns) * (high + 6)))
sheet.save(f"out/{out}.png")
