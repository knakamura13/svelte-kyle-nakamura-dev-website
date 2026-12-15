"""Draws the devices' control panels as two images each, with PIL (system Python, not Blender's):
<id>_panel_base.png  the glass with its printing, as it looks switched off (base colour)
<id>_panel_glow.png  what lights while it runs, on black (emissive map)
Layouts follow the owner's manuals' control drawings and the makers' top-view photos (see the model's notes in
levoit.py). Panel coordinates run -1 to 1, y up = toward the device's back, x right = the viewer's right at its front.

python3 -I panels.py <out_dir> [id ...]
"""
import math
import sys

from PIL import Image, ImageDraw, ImageFont

WHITE = (240, 242, 245)
BLUE = (40, 140, 255)
PRINT = (58, 60, 64)  # icons printed on dark glass, seen with the display off
GLASS = (8, 9, 10)


class Panel:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.glow = Image.new("RGB", (w, h), (0, 0, 0))
        self.d = ImageDraw.Draw(self.glow)
        self.stroke = max(2, round(min(w, h) / 90))

    def P(self, x, y):
        return (self.w / 2 + x * self.w / 2, self.h / 2 - y * self.h / 2)

    def r(self, r):
        return r * self.w / 2

    def circle(self, x, y, r, ink=WHITE, start=0, end=360, width=None, fill=False):
        cx, cy = self.P(x, y)
        rr = self.r(r)
        box = [cx - rr, cy - rr, cx + rr, cy + rr]
        if fill:
            self.d.ellipse(box, fill=ink)
        else:
            # PIL measures arcs clockwise from 3 o'clock in image space; these are counter-clockwise from 3 o'clock, y up.
            self.d.arc(box, -end, -start, fill=ink, width=width or self.stroke)

    def line(self, x0, y0, x1, y1, ink=WHITE, width=None):
        self.d.line([self.P(x0, y0), self.P(x1, y1)], fill=ink, width=width or self.stroke)

    def text(self, x, y, s, size, ink=WHITE):
        font = ImageFont.load_default(size=max(6, round(size * self.w / 2)))
        box = self.d.textbbox((0, 0), s, font=font)
        cx, cy = self.P(x, y)
        self.d.text((cx - (box[2] - box[0]) / 2 - box[0], cy - (box[3] - box[1]) / 2 - box[1]), s, font=font, fill=ink)

    # Icons, centred at (x, y), about s across.
    def fan(self, x, y, s, ink=WHITE):
        for k in range(4):
            a = math.radians(20 + 90 * k)
            px, py = x + 0.28 * s * math.cos(a), y + 0.28 * s * math.sin(a)
            cx, cy = self.P(px, py)
            rr = self.r(0.26 * s)
            self.d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=ink, width=self.stroke)
        self.circle(x, y, 0.05 * s, ink, fill=True)

    def moon(self, x, y, s, ink=WHITE):
        self.circle(x, y, 0.42 * s, ink, start=70, end=330)
        self.circle(x + 0.22 * s, y + 0.12 * s, 0.32 * s, ink, start=110, end=290)
        self.text(x + 0.3 * s, y + 0.3 * s, "*", 0.4 * s, ink)

    def timer(self, x, y, s, ink=WHITE):
        self.circle(x, y - 0.05 * s, 0.4 * s, ink)
        self.line(x, y - 0.05 * s, x, y + 0.18 * s, ink)
        self.line(x, y - 0.05 * s, x + 0.15 * s, y - 0.15 * s, ink)
        self.line(x - 0.12 * s, y + 0.48 * s, x + 0.12 * s, y + 0.48 * s, ink)

    def power(self, x, y, s, ink=WHITE):
        self.circle(x, y, 0.42 * s, ink, start=-240, end=60)
        self.line(x, y + 0.02 * s, x, y + 0.5 * s, ink)

    def lock(self, x, y, s, ink=WHITE):
        cx, cy = self.P(x, y - 0.12 * s)
        rr = self.r(0.32 * s)
        self.d.rounded_rectangle([cx - rr, cy - rr * 0.8, cx + rr, cy + rr * 0.8], radius=rr * 0.2, outline=ink, width=self.stroke)
        self.circle(x, y + 0.14 * s, 0.22 * s, ink, start=0, end=180)
        self.line(x - 0.22 * s, y + 0.14 * s, x - 0.22 * s, y + 0.02 * s, ink)
        self.line(x + 0.22 * s, y + 0.14 * s, x + 0.22 * s, y + 0.02 * s, ink)

    def filter(self, x, y, s, ink=WHITE):
        cx, cy = self.P(x, y)
        rx, ry = self.r(0.3 * s), self.r(0.42 * s)
        self.d.rounded_rectangle([cx - rx, cy - ry, cx + rx, cy + ry], radius=rx * 0.35, outline=ink, width=self.stroke)
        for dx in (-0.12, 0, 0.12):
            self.line(x + dx * s, y + 0.25 * s, x + dx * s, y - 0.25 * s, ink)

    def display_off(self, x, y, s, ink=WHITE):
        self.circle(x, y, 0.16 * s, ink)
        for k in range(8):
            a = math.radians(45 * k)
            self.line(x + 0.27 * s * math.cos(a), y + 0.27 * s * math.sin(a), x + 0.4 * s * math.cos(a), y + 0.4 * s * math.sin(a), ink)
        self.line(x - 0.42 * s, y - 0.42 * s, x + 0.42 * s, y + 0.42 * s, ink)

    def auto(self, x, y, s, ink=WHITE):
        self.circle(x, y, 0.42 * s, ink)
        self.text(x, y, "A", 0.5 * s, ink)

    def wifi(self, x, y, s, ink=WHITE):
        for k, r in enumerate((0.15, 0.3, 0.45)):
            self.circle(x, y - 0.3 * s, r * s, ink, start=50, end=130)
        self.circle(x, y - 0.3 * s, 0.04 * s, ink, fill=True)

    def save(self, out, name, glass=GLASS, mask=None):
        """The glow image as drawn; the base is the glass with the same marks printed dark."""
        self.glow.save(f"{out}/{name}_panel_glow.png")
        base = Image.new("RGB", (self.w, self.h), glass)
        base.paste(PRINT, mask=self.glow.convert("L"))
        base.save(f"{out}/{name}_panel_base.png")


def core300(out):
    """Levoit Core 300 (manual p. 5 callouts A to I, p. 6; the maker's top view): a round black glass disc. Back edge:
    speed indicators I II III. Then fan speed (left) and display lock (right); sleep (left), power (centre), check
    filter (right); timer (left) and display off (right). Front edge: timer indicators 2H 4H 6H 8H. Icons white,
    indicators blue."""
    p = Panel(1024, 1024)
    for x, y, s in ((-0.2, 0.66, "I"), (0.0, 0.7, "II"), (0.2, 0.66, "III")):
        p.text(x, y, s, 0.07, BLUE)
        p.line(x - 0.035, y - 0.08, x + 0.035, y - 0.08, BLUE)
    p.fan(-0.42, 0.3, 0.27)
    p.lock(0.42, 0.3, 0.27)
    p.moon(-0.55, 0.0, 0.27)
    p.power(0.0, 0.0, 0.3)
    p.filter(0.55, 0.0, 0.27)
    p.timer(-0.42, -0.3, 0.27)
    p.display_off(0.42, -0.3, 0.27)
    for x, y, s in ((-0.3, -0.58, "2H"), (-0.1, -0.66, "4H"), (0.1, -0.66, "6H"), (0.3, -0.58, "8H")):
        p.text(x, y, s, 0.06, BLUE)
    p.save(out, "levoit-core-300p")


def vital200s(out):
    """Levoit Vital 200S (manual p. 5 callouts A to N, p. 6; the maker's top view). The whole top face inside the
    fillet, 37.2 x 19.3 cm: a white rim about 2 mm wide, then glossy black. The louvred outlet at the back is cut out
    (alpha 0; the slats are geometry). At the front, one row of touch icons, left to right from the front: auto, sleep,
    fan speed, power inside the air-quality ring, timer, display lock, display off, with small indicators above them.
    Coordinates here are x/0.186 and (distance toward the back)/0.0965."""
    HW, HD = 0.186, 0.0965
    w, h = 1024, round(1024 * HD / HW)
    p = Panel(w, h)
    X = lambda m: m / HW  # noqa: E731
    Y = lambda m: m / HD  # noqa: E731
    row = -0.064
    s = X(0.013)
    p.auto(X(-0.119), Y(row), s)
    p.moon(X(-0.087), Y(row), s)
    p.fan(X(-0.053), Y(row), s)
    p.power(X(0.0), Y(row - 0.002), s)
    p.wifi(X(0.0), Y(row + 0.016), X(0.008))
    p.timer(X(0.052), Y(row), s)
    p.lock(X(0.086), Y(row), s)
    p.display_off(X(0.119), Y(row), s)
    # The air-quality ring round the power button: lit blue while it runs (blue is "good").
    for k in range(32):
        a = 2 * math.pi * k / 32
        p.circle(X(0.027 * math.cos(a)), Y(row - 0.002 + 0.027 * math.sin(a)), X(0.0012), BLUE, fill=True)
    for x in (-0.059, -0.053, -0.047):
        p.circle(X(x), Y(row + 0.014), X(0.0011), BLUE, fill=True)
    for x in (0.044, 0.052, 0.060):
        p.circle(X(x), Y(row + 0.014), X(0.0011), BLUE, fill=True)
    for x in (-0.087, 0.086, 0.119):
        p.circle(X(x), Y(row + 0.014), X(0.0011), WHITE, fill=True)
    p.glow.save(f"{out}/levoit-vital-200s_panel_glow.png")
    # The base: white rim, black glass with the marks printed dark, and the louvres cut out.
    from PIL import ImageDraw as D
    base = Image.new("RGBA", (w, h), (243, 243, 241, 255))
    d = D.Draw(base)
    px = lambda x, y: (w / 2 + x / HW * w / 2, h / 2 - y / HD * h / 2)  # noqa: E731
    a, b = px(-0.184, 0.0945), px(0.184, -0.0945)
    d.rounded_rectangle([a, b], radius=0.021 / HW * w / 2, fill=(*GLASS, 255))
    mark = Image.new("RGBA", (w, h), (*PRINT, 255))
    base.paste(mark, mask=p.glow.convert("L"))
    a, b = px(-0.18, 0.092), px(0.18, -0.027)
    d.rounded_rectangle([a, b], radius=0.012 / HW * w / 2, fill=(0, 0, 0, 0))
    base.save(f"{out}/levoit-vital-200s_panel_base.png")


MODELS = {"levoit-core-300p": core300, "levoit-vital-200s": vital200s}

if __name__ == "__main__":
    out = sys.argv[1]
    for name in sys.argv[2:] or MODELS:
        MODELS[name](out)
        print("panel", name)
