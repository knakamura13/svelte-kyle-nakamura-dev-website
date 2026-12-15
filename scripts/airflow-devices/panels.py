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

    def dots(self, x, y, r, n, ink=BLUE, size=0.012, start=0, end=360):
        """A ring (or arc) of n dots about (x, y): an air-quality ring or a row of speed lights."""
        for k in range(n):
            a = math.radians(start + (end - start) * (k + 0.5) / n)
            self.circle(x + r * math.cos(a), y + r * math.sin(a) * self.w / self.h, size, ink, fill=True)

    def digits(self, x, y, text, size, ink=WHITE):
        self.text(x, y, text, size, ink)

    def paw(self, x, y, s, ink=WHITE):
        self.circle(x, y - 0.1 * s, 0.2 * s, ink, fill=True)
        for dx, dy in ((-0.25, 0.15), (-0.09, 0.3), (0.09, 0.3), (0.25, 0.15)):
            self.circle(x + dx * s, y + dy * s, 0.08 * s, ink, fill=True)

    def arrow(self, x, y, s, left, ink=WHITE):
        d = -1 if left else 1
        self.line(x - d * 0.15 * s, y + 0.25 * s, x + d * 0.15 * s, y, ink)
        self.line(x + d * 0.15 * s, y, x - d * 0.15 * s, y - 0.25 * s, ink)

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


def core_mini(out):
    """Levoit Core Mini (manual p. 4, A to C): a small black disc. Back: the filter light over speed lights I II III;
    front: one large power button."""
    p = Panel(512, 512)
    p.filter(0.0, 0.55, 0.22)
    for x, t in ((-0.3, "I"), (0.0, "II"), (0.3, "III")):
        p.text(x, 0.22, t, 0.12, BLUE)
    p.power(0.0, -0.35, 0.5)
    p.save(out, "levoit-core-mini")


def core300s(out):
    """Levoit Core 300S (manual p. 5, A to L): speed lights at the back; fan (left) and auto (right); the air-quality
    ring of dots round the power button, Wi-Fi above it; sleep (left) and display off (right) beside the ring; the
    filter light under it; timer (left) and lock (right); a red 88H timer display at the front."""
    p = Panel(1024, 1024)
    for x, t in ((-0.2, "I"), (0.0, "II"), (0.2, "III")):
        p.text(x, 0.72, t, 0.07, BLUE)
    p.fan(-0.42, 0.42, 0.2)
    p.auto(0.42, 0.42, 0.2)
    p.dots(0.0, 0.05, 0.25, 28, BLUE, 0.014)
    p.power(0.0, 0.05, 0.22)
    p.wifi(0.0, 0.2, 0.12)
    p.moon(-0.55, 0.05, 0.2)
    p.display_off(0.55, 0.05, 0.2)
    p.filter(0.0, -0.3, 0.12)
    p.timer(-0.42, -0.35, 0.2)
    p.lock(0.42, -0.35, 0.2)
    p.digits(0.0, -0.62, "88H", 0.13, (255, 60, 50))
    p.save(out, "levoit-core-300s")


def round_display(p, y, label_row, size=0.16):
    """A three-digit PM2.5 display in a dotted air-quality ring, with its labels."""
    p.dots(0.0, y, 0.34, 36, BLUE, 0.012)
    p.digits(0.0, y + 0.02, "888", size)
    p.text(0.0, y - 0.15, label_row, 0.05)


def core400s(out):
    """Levoit Core 400S (manual p. 4, A to N): four speed lights at the back; a row of buttons (fan, auto, sleep,
    display off, filter, lock, timer) round the dotted ring of the 888 PM2.5 display, Wi-Fi above it; power at the front."""
    p = Panel(1024, 1024)
    for k in range(4):
        p.circle(-0.15 + 0.1 * k, 0.78, 0.02, BLUE, fill=True)
    round_display(p, 0.05, "PM2.5 ug/m3")
    p.wifi(0.0, 0.36, 0.1)
    for (x, y), icon in zip(((-0.55, 0.45), (-0.68, 0.12), (-0.68, -0.22), (-0.5, -0.52), (0.5, -0.52), (0.68, -0.22), (0.68, 0.12)),
                            (p.fan, p.auto, p.moon, p.display_off, p.filter, p.lock, p.timer)):
        icon(x, y, 0.17)
    p.power(0.0, -0.66, 0.2)
    p.save(out, "levoit-core-400s")


def core600s(out):
    """Levoit Core 600S (manual p. 4, A to O): fan button and four speed lights at the back; sleep (left), auto
    (right); the dotted ring round the 888 PM2.5 display with filter, Wi-Fi and lock lights above it; filter reset and
    display off; timer and lock; power at the front."""
    p = Panel(1024, 1024)
    p.fan(0.0, 0.75, 0.15)
    for k in range(4):
        p.circle(-0.33 + 0.1 * k + (0.36 if k > 1 else 0), 0.75, 0.02, BLUE, fill=True)
    p.moon(-0.62, 0.35, 0.17)
    p.auto(0.62, 0.35, 0.17)
    round_display(p, 0.02, "PM2.5 ug/m3", 0.15)
    for x in (-0.1, 0.0, 0.1):
        p.circle(x, 0.28, 0.015, WHITE, fill=True)
    p.filter(-0.68, -0.1, 0.16)
    p.display_off(0.68, -0.1, 0.16)
    p.timer(-0.5, -0.5, 0.17)
    p.lock(0.5, -0.5, 0.17)
    p.power(0.0, -0.66, 0.2)
    p.save(out, "levoit-core-600s")


def eleva(out, name, labels):
    """Levoit Eleva 300X and 500X (manual p. 6, a to m): Wi-Fi, power and the external sensor at the back; the
    three-digit display with arrows either side and a label row under it; a column of fan-speed lights from TURBO to
    AUTO; sleep and filter at the left, lock and display off at the right; the fan button at the front. A blue ring
    lights round the disc's edge."""
    p = Panel(1024, 1024)
    p.dots(0.0, 0.0, 0.94, 120, BLUE, 0.008)
    p.wifi(-0.28, 0.7, 0.13)
    p.power(0.0, 0.66, 0.17)
    p.circle(0.28, 0.66, 0.04)
    p.digits(0.0, 0.25, "020", 0.3)
    p.arrow(-0.48, 0.25, 0.25, True)
    p.arrow(0.48, 0.25, 0.25, False)
    p.text(0.0, 0.02, labels, 0.055)
    p.text(0.0, -0.18, "TURBO", 0.045)
    for k in range(4):
        p.circle(0.0, -0.27 - 0.07 * k, 0.017, BLUE, fill=True)
    p.text(0.0, -0.6, "AUTO", 0.045)
    p.moon(-0.5, -0.3, 0.15)
    p.filter(-0.5, -0.55, 0.12)
    p.lock(0.5, -0.3, 0.14)
    p.display_off(0.5, -0.55, 0.14)
    p.fan(0.0, -0.78, 0.13)
    p.save(out, name)


def strip(out, name, hw, hd, black, louvres, row, icons, extra=None):
    """A slab's whole top inside its fillet, as for the Vital 200S: white rim, black glass inside `black` (half sizes),
    the louvres (x0, z0, x1, z1, measured from the middle toward the back) cut out, and the icons at depth `row`."""
    w, h = 1024, round(1024 * hd / hw)
    p = Panel(w, h)
    X = lambda m: m / hw  # noqa: E731
    Y = lambda m: m / hd  # noqa: E731
    for kind, x, s in icons:
        getattr(p, kind)(X(x), Y(row), X(s))
    if extra:
        extra(p, X, Y)
    p.glow.save(f"{out}/{name}_panel_glow.png")
    from PIL import ImageDraw as D
    base = Image.new("RGBA", (w, h), (243, 243, 241, 255))
    d = D.Draw(base)
    px = lambda x, y: (w / 2 + x / hw * w / 2, h / 2 - y / hd * h / 2)  # noqa: E731
    d.rounded_rectangle([px(-black[0], black[1]), px(black[0], -black[1])], radius=0.02 / hw * w / 2, fill=(*GLASS, 255))
    base.paste(Image.new("RGBA", (w, h), (*PRINT, 255)), mask=p.glow.convert("L"))
    x0, z0, x1, z1 = louvres
    d.rounded_rectangle([px(x0, z1), px(x1, z0)], radius=0.01 / hw * w / 2, fill=(0, 0, 0, 0))
    base.save(f"{out}/{name}_panel_base.png")


def vital100s(out):
    """Levoit Vital 100S (manual p. 5, A to N; the maker's top view): seven touch buttons in a row at the front, left
    to right from the front: sleep, fan speed, auto, power in the air-quality ring (Wi-Fi above), lock, timer, pet mode."""
    def extra(p, X, Y):
        for k in range(24):
            a = 2 * math.pi * k / 24
            p.circle(X(0.015 * math.cos(a)), Y(-0.052 + 0.015 * math.sin(a)), X(0.001), BLUE, fill=True)
        p.wifi(X(0.0), Y(-0.04), X(0.006))
        for x in (-0.064, -0.059, -0.054):
            p.circle(X(x), Y(-0.04), X(0.0009), BLUE, fill=True)
        for x in (-0.082, 0.035, 0.082):
            p.circle(X(x), Y(-0.04), X(0.0009), WHITE, fill=True)
    strip(out, "levoit-vital-100s", 0.1505, 0.07, (0.1485, 0.0685), (-0.145, -0.025, 0.145, 0.066), -0.052,
          [("moon", -0.082, 0.01), ("fan", -0.059, 0.01), ("auto", -0.035, 0.01), ("power", 0.0, 0.01), ("lock", 0.035, 0.01), ("timer", 0.059, 0.01), ("paw", 0.082, 0.01)], extra)


def everestair(out):
    """Levoit EverestAir (manual p. 5, A to P): left to right from the front: sleep, auto, turbo, air info and filter,
    an arc of air-quality lights, the 888 display with three speed bars above it, the matching arc, fan speed, vent
    angle, timer, and Wi-Fi over the power button at the far right."""
    def extra(p, X, Y):
        row = -0.072
        p.digits(X(0.0), Y(row), "020", X(0.03))
        for k in range(3):
            p.line(X(-0.012 + 0.012 * k - 0.004), Y(row + 0.02), X(-0.012 + 0.012 * k + 0.004), Y(row + 0.02), BLUE)
        for side in (-1, 1):
            for k in range(7):
                a = math.radians(-60 + 20 * k)
                p.circle(X(side * (0.03 + 0.02 * math.cos(a))), Y(row + 0.02 * math.sin(a)), X(0.0011), BLUE, fill=True)
        p.wifi(X(0.19), Y(row + 0.016), X(0.007))
        p.text(X(-0.083), Y(row + 0.008), "AIR INFO", X(0.004))
        p.text(X(-0.083), Y(row - 0.008), "FILTER", X(0.004))
    strip(out, "levoit-everestair", 0.225, 0.093, (0.222, 0.09), (-0.2, -0.03, 0.2, 0.085), -0.072,
          [("moon", -0.178, 0.011), ("auto", -0.147, 0.011), ("fan", -0.115, 0.011), ("fan", 0.083, 0.011), ("filter", 0.115, 0.011), ("timer", 0.145, 0.011), ("power", 0.19, 0.011)], extra)


MODELS = {
    "levoit-core-300p": core300,
    "levoit-vital-200s": vital200s,
    "levoit-core-mini": core_mini,
    "levoit-core-300s": core300s,
    "levoit-core-400s": core400s,
    "levoit-core-600s": core600s,
    "levoit-eleva-300x": lambda out: eleva(out, "levoit-eleva-300x", "AQI  PM1.0  PM2.5  PM10"),
    "levoit-eleva-500x": lambda out: eleva(out, "levoit-eleva-500x", "AQI  PM2.5  PM10  NO2  TVOC"),
    "levoit-vital-100s": vital100s,
    "levoit-everestair": everestair,
}

if __name__ == "__main__":
    out = sys.argv[1]
    for name in sys.argv[2:] or MODELS:
        MODELS[name](out)
        print("panel", name)
