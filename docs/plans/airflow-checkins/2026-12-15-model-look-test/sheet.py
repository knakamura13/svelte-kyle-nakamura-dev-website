"""Tiles renders into a labelled sheet. Usage: python3 -I sheet.py <out.jpg> <cols> <cell_w> <label=path> ..."""
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols, cw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
items = [a.split("=", 1) for a in sys.argv[4:]]
ims = [Image.open(p).convert("RGB") for _, p in items]
ch = int(ims[0].height * cw / ims[0].width)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (cols * cw, rows * ch), (20, 20, 20))
font = ImageFont.load_default(size=max(14, cw // 28))
d = ImageDraw.Draw(sheet)
for n, ((label, _), im) in enumerate(zip(items, ims)):
    x, y = (n % cols) * cw, (n // cols) * ch
    sheet.paste(im.resize((cw, ch), Image.LANCZOS), (x, y))
    box = d.textbbox((0, 0), label, font=font)
    d.rectangle([x, y, x + box[2] + 16, y + box[3] + 12], fill=(20, 20, 20))
    d.text((x + 8, y + 4), label, font=font, fill=(240, 240, 240))
sheet.save(out, quality=88)
print(sheet.size)
