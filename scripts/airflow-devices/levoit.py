"""The Levoit purifiers (issue #96, look tier C: product-real). One function per model builds it under a root empty and
returns it. Sizes come from the owner's manuals and the makers' photos, as each function's notes say; the openings match
`src/lib/experiments/airflow/devices/catalog.ts` exactly, because the parts named `purifier-inlet-<n>` and
`purifier-outlet-<n>` are where the solver draws and blows (tests/solver/deviceLooks.spec.ts checks them)."""
import math

import bmesh
import numpy as np
from mathutils import Vector

import kit
from kit import arc, disc, group, holes, lin, load_image, loft, material, normal_from_height, obj_from_bm, save_image, tube

IN = 0.0254


def wordmark(name, text, width_m, height_m, ink, parent, place):
    """A printed word: a thin curved or flat decal with the text alpha-masked. `place(u, v)` maps the decal's (-0.5..0.5)
    coordinates to a point on the body; the decal stands 0.3 mm proud of it."""
    import subprocess
    path = f"{kit.TEX}/{name}.png"
    subprocess.run(["python3", "-I", "-c", WORDMARK, path, text, str(width_m / height_m), f"{ink:06x}"], check=True)
    img = load_image(path)
    mat = material(name, 0xFFFFFF, 0.4, base=img, mask=True)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    cols, rows = 16, 2
    grid = [[bm.verts.new(place(i / cols - 0.5, j / rows - 0.5)) for i in range(cols + 1)] for j in range(rows + 1)]
    for j in range(rows):
        for i in range(cols):
            f = bm.faces.new([grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]])
            for loop, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uv].uv = (a / cols, b / rows)
    bm.normal_update()
    return obj_from_bm(name, bm, [mat], parent=parent)


# Run with system Python: draws a word in a sans face, in the given colour, on a transparent image.
WORDMARK = r"""
import sys
from PIL import Image, ImageDraw, ImageFont
path, text, aspect, ink = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
rgb = tuple(int(ink[i:i + 2], 16) for i in (0, 2, 4))
h = 128
w = int(h * aspect)
img = Image.new("RGBA", (w, h), (*rgb, 0))
d = ImageDraw.Draw(img)
size = h
while True:
    font = ImageFont.load_default(size=size)
    box = d.textbbox((0, 0), text, font=font)
    if box[2] - box[0] <= w * 0.96 and box[3] - box[1] <= h * 0.9:
        break
    size -= 2
d.text(((w - (box[2] - box[0])) / 2 - box[0], (h - (box[3] - box[1])) / 2 - box[1]), text, font=font, fill=(*rgb, 255))
img.save(path)
"""


def core300():
    """Levoit Core 300-P (the Core 300). Kyle owns one.

    Body: an upright cylinder 22 cm across and 36 cm tall ("8.7 x 8.7 x 14.2 in", manual p. 2). Two shells: a smooth
    upper housing over a perforated lower shell, with a pale grey ring at the step between them, 0.45 of the way up
    (manual cover drawing p. 1; the maker's front photo).
    Inlet: the perforated lower shell all the way round ("L. Air Inlet", manual p. 5). Holes about 5 mm, 7.9 mm apart
    round the body and 6.8 mm apart up it, staggered, from 2 cm to 14.5 cm above the base, shrinking to specks over
    the last 2 cm at each end (measured off the cover drawing's vector dots against the printed size).
    Outlet: a ring of curved vanes in a shallow well on the top, 20 cm across, round the control disc ("J. Air
    Outlet", p. 5; 0.92 of the body's diameter in the cover drawing and the maker's top view). Control disc 11 cm
    across (the top view). Vane count and sweep are judged from the top view: about 64 vanes, swept about 40 degrees.
    Front: the side with the "levoit" wordmark, which sits about 24 cm up; the cord leaves the back near the floor
    (p. 5's Front and Back drawings). The panel reads upright from the front: speed indicators at the back edge,
    timer indicators at the front (cover drawing, top view)."""
    R = 8.7 * IN / 2
    H = 14.2 * IN
    SEAM = (0.160, 0.168)  # the grey ring between the shells
    BAND = (0.02, 0.145)  # the holes (catalog inlet)
    LOWER = 0.0012  # the lower shell sits this far inside the upper housing
    RING_OUT, RING_IN = 0.100, 0.055  # the vane ring (catalog outlet)
    WELL = 0.010  # how deep the vane well is
    root = group("levoit-core-300p")

    white = material("core300_white", 0xF1F1EF, 0.42)
    grey_ring = material("core300_seam", 0xC4C6C8, 0.32)
    dark = material("core300_well", 0x1B1D1F, 0.85)

    # The perforated shell: a tile of 8 columns of holes round 1/11 of the body (88 columns in all), mapped at the same
    # pixels per millimetre both ways so the holes are round. The image covers the shell from its foot to the seam.
    z0, z1 = 0.008, SEAM[0]
    px_mm = 512 / (2 * math.pi * R * 1000 / 11)
    height_px = round((z1 - z0) * 1000 * px_mm)

    def fade(cy):
        z = z1 - cy / (px_mm * 1000)
        return np.clip(np.minimum((z - BAND[0]) / 0.02, (BAND[1] - z) / 0.02), 0, 1)

    hole = holes(512, height_px, 64, 6.8 * px_mm, 2.5 * px_mm, fade=fade)
    rim = np.clip(holes(512, height_px, 64, 6.8 * px_mm, 2.5 * px_mm + 2.5, fade=fade) - hole, 0, 1)
    shell = np.array(lin(0xF1F1EF)[:3], np.float32)
    colour = shell[None, None, :] * (1 - 0.35 * rim[..., None])
    rgba = np.concatenate([colour, (1 - hole[..., None])], axis=2)
    perf = material("core300_perforated", 0xFFFFFF, 0.45, base=save_image("core300_perforated", rgba), mask=True)

    # The upper housing, seam ring, top rim and the well under the vanes, as one turned body; the lower shell apart.
    prof_upper = [(LOWER, z1), (0.0, SEAM[0] + 0.0008), (0.0, SEAM[1] - 0.0008), (LOWER, SEAM[1]), (0.0, SEAM[1] + 0.0006),
                  (0.0, H - 0.0225), (0.0006, H - 0.022), (0.0006, H - 0.0215), (0.0, H - 0.021)]
    prof_upper += [(R - r, z) for r, z in arc(R - 0.008, H - 0.008, 0.008, 0, 90, 6)][1:]
    prof_upper += [(R - RING_OUT - 0.0005, H), (R - RING_OUT, H - 0.0015), (R - RING_OUT, H - WELL), (R - RING_IN, H - WELL)]
    mats = [white, grey_ring, dark]

    def mat_upper(k):
        if k <= 3:
            return 1
        if k >= len(prof_upper) - 3:
            return 2
        return 0

    loft("core300_housing", R, R, R, prof_upper, mats, mat_of=mat_upper, parent=root, sharp=(3, 4, len(prof_upper) - 3, len(prof_upper) - 2),
         spacing=0.003)

    # The lower shell: its foot rounds under to the base; its perforated wall is the inlet.
    loft("core300_foot", R, R, R, [(R, 0.0)] + [(LOWER + 0.006 - 0.006 * math.sin(a), 0.006 - 0.006 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 5)] + [(LOWER, z0)],
         [white], parent=root, spacing=0.003)
    # The holes' band is its own part, the inlet, between plain stretches of the same shell above and below it.
    for name, lo, hi in (("core300_shell_low", z0, BAND[0]), ("purifier-inlet-0", BAND[0], BAND[1]), ("core300_shell_high", BAND[1], z1)):
        loft(name, R, R, R, [(LOWER, lo), (LOWER, hi)], [perf], parent=root, u_repeat={0: 11}, v_of=lambda k, z: (z - z0) / (z1 - z0), spacing=0.003)
    # The filter seen through the holes: pleated pale grey, as the Core 300's own filter is behind its shell.
    xx = np.mgrid[0:256, 0:1024][1].astype(np.float32)
    pleats = np.abs(((xx / 1024) * 24) % 1 - 0.5) * 2
    filt = material("core300_filter", 0x8E9192, 0.9, normal=save_image("core300_pleats", normal_from_height(pleats * 5, 1.0), non_color=True))
    loft("core300_filter", R, R, R, [(0.007, z0), (0.007, z1)], [filt], parent=root, u_repeat={0: 7}, v_of=lambda k, z: (z - z0) / (z1 - z0), spacing=0.004)

    # The vanes: thin curved blades in the well, from the control disc out to the rim, swept 40 degrees.
    vane = material("core300_vanes", 0xC9CBCC, 0.45)
    bm = bmesh.new()
    n, steps, t = 64, 10, 0.0012
    for k in range(n):
        a0 = 2 * math.pi * k / n
        lo, hi = [], []
        for s in range(steps + 1):
            f = s / steps
            r = RING_IN + 0.0008 + (RING_OUT - RING_IN - 0.0016) * f
            a = a0 + math.radians(40) * f
            c = Vector((r * math.cos(a), r * math.sin(a), 0))
            tangent = Vector((-math.sin(a), math.cos(a), 0))
            for side in (-1, 1):
                p = c + tangent * (side * t / 2)
                lo.append(bm.verts.new((p.x, p.y, H - WELL)))
                hi.append(bm.verts.new((p.x, p.y, H - 0.002)))
        for s in range(steps):
            a_, b_ = 2 * s, 2 * (s + 1)
            for i0, i1 in ((a_, b_), (a_ + 1, b_ + 1)):
                bm.faces.new([lo[i0], lo[i1], hi[i1], hi[i0]])
            bm.faces.new([hi[a_], hi[b_], hi[b_ + 1], hi[a_ + 1]])
        bm.faces.new([lo[0], lo[1], hi[1], hi[0]])
        bm.faces.new([lo[-2], lo[-1], hi[-1], hi[-2]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm("purifier-outlet-0", bm, [vane], smooth=False, parent=root)

    # The control disc: black glass, a hair domed, its icons lit while it runs.
    import subprocess
    subprocess.run(["python3", "-I", f"{kit.HERE}/panels.py", kit.TEX, "levoit-core-300p"], check=True)
    base = load_image(f"{kit.TEX}/levoit-core-300p_panel_base.png")
    glow = load_image(f"{kit.TEX}/levoit-core-300p_panel_glow.png")
    panel = material("core300_panel", 0xFFFFFF, 0.08, base=base, emit=glow, emit_strength=1.6, clearcoat=1.0)
    lamp = disc("purifier-lamp", RING_IN, H - 0.0012, [panel], seg=72, parent=root, dome=0.0008, rings=4)
    # Its edge, down to the floor of the well.
    loft("core300_panel_edge", RING_IN, RING_IN, RING_IN, [(0.0, H - WELL), (0.0, H - 0.0012)], [dark], parent=root, spacing=0.004)

    # The wordmark on the front, 4 cm wide, about 24 cm up, printed pale grey on the white housing.
    def on_front(u, v):
        a = math.pi / 2 + u * 0.04 / R
        return (R * math.cos(a) + 0.0003 * math.cos(a), R * math.sin(a) + 0.0003 * math.sin(a), 0.245 + v * 0.011)

    wordmark("core300_logo", "levoit", 0.04, 0.011, 0x9C9FA2, root, on_front)

    # The cord: out of a grommet low on the back, about 40 degrees round from the middle of the back, down to the floor.
    cord = material("core300_cord", 0xECECE8, 0.5)
    a = math.radians(-90 + 40)
    out = Vector((math.cos(a), math.sin(a), 0))
    at = out * R + Vector((0, 0, 0.03))
    tube("core300_grommet", [tuple(at - out * 0.003), tuple(at + out * 0.004), tuple(at + out * 0.010)], 0.0055, [cord], parent=root)
    drop = 0.03 - 0.0028
    pts = [at + out * d for d in (0.0, 0.012, 0.022)]
    pts += [at + out * (0.03 + 0.01 * k) - Vector((0, 0, drop * (1 - math.cos(k * math.pi / 8)))) for k in range(1, 5)]
    pts += [pts[-1] + out * 0.02, pts[-1] + out * 0.06]
    tube("core300_cord", [tuple(p) for p in pts], 0.0028, [cord], parent=root)
    return root


MODELS = {"levoit-core-300p": core300}
