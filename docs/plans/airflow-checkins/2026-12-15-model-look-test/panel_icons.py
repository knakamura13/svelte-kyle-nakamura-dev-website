"""Draws the Levoit Core 300's control panel face (manual p. 5 layout) as two images:
panel_base_<size>.png  black glass with light-grey icons, for the base colour
panel_glow_<size>.png  the icons alone on black, for the emissive map
Usage: python3 -I panel_icons.py <out_dir> <size>"""
import math
import sys

from PIL import Image, ImageDraw, ImageFont

out, size = sys.argv[1], int(sys.argv[2])
S = size
glow = Image.new("RGB", (S, S), (0, 0, 0))
d = ImageDraw.Draw(glow)
w = max(2, S // 110)  # stroke width
ink = (255, 255, 255)


def P(x, y):
    """Panel coordinates (-1..1, y up) to pixels."""
    return (S / 2 + x * S / 2, S / 2 - y * S / 2)


def circle(x, y, r, width=w, start=0, end=360):
    cx, cy = P(x, y)
    rr = r * S / 2
    d.arc([cx - rr, cy - rr, cx + rr, cy + rr], start, end, fill=ink, width=width)


def line(x0, y0, x1, y1, width=w):
    d.line([P(x0, y0), P(x1, y1)], fill=ink, width=width)


def text(x, y, s, px):
    font = ImageFont.load_default(size=px)
    box = d.textbbox((0, 0), s, font=font)
    cx, cy = P(x, y)
    d.text((cx - (box[2] - box[0]) / 2, cy - (box[3] - box[1]) / 2 - box[1]), s, font=font, fill=ink)


ic = 0.075  # icon radius
# Top: fan speed indicators, "I  II  III"
text(-0.2, 0.62, "I", int(S * 0.06))
text(0.0, 0.66, "II", int(S * 0.06))
text(0.2, 0.62, "III", int(S * 0.06))
# Left column: fan, sleep moon, timer
for k in range(4):  # fan: four petals
    a = math.radians(45 + 90 * k)
    cx, cy = -0.52 + 0.045 * math.cos(a), 0.3 + 0.045 * math.sin(a)
    px, py = P(cx, cy)
    rr = 0.045 * S / 2
    d.ellipse([px - rr, py - rr * 0.6, px + rr, py + rr * 0.6], outline=ink, width=w)
circle(-0.52, 0.0, ic, start=60, end=300)  # moon
circle(-0.46, 0.03, ic * 0.8, start=110, end=250)
circle(-0.52, -0.3, ic, start=-60, end=250)  # timer
line(-0.52, -0.3, -0.52, -0.25)
line(-0.52, -0.3, -0.48, -0.32)
# Centre: power
circle(0.0, 0.0, 0.1, start=-50, end=230)
line(0.0, 0.03, 0.0, 0.12)
# Right column: lock, filter, display off
cx, cy = P(0.52, 0.27)
rr = 0.06 * S / 2
d.rectangle([cx - rr, cy - rr * 0.2, cx + rr, cy + rr * 1.0], outline=ink, width=w)
circle(0.52, 0.33, 0.04, start=180, end=360)
cx, cy = P(0.52, 0.0)
d.rounded_rectangle([cx - rr * 0.8, cy - rr, cx + rr * 0.8, cy + rr], radius=rr * 0.3, outline=ink, width=w)
line(0.49, 0.03, 0.49, -0.03)
line(0.55, 0.03, 0.55, -0.03)
circle(0.52, -0.3, 0.035)
for k in range(8):
    a = math.radians(45 * k)
    line(0.52 + 0.055 * math.cos(a), -0.3 + 0.055 * math.sin(a), 0.52 + 0.08 * math.cos(a), -0.3 + 0.08 * math.sin(a))
line(0.45, -0.37, 0.59, -0.23)
# Bottom: timer indicators
for x, y, s in ((-0.3, -0.6, "2H"), (-0.1, -0.66, "4H"), (0.1, -0.66, "6H"), (0.3, -0.6, "8H")):
    text(x, y, s, int(S * 0.05))

glow.save(f"{out}/panel_glow_{S}.png")
base = Image.new("RGB", (S, S), (6, 6, 7))
base.paste((150, 152, 155), mask=glow.convert("L"))
base.save(f"{out}/panel_base_{S}.png")
print("ok", S)
