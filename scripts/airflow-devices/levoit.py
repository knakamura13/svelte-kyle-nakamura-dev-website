"""The Levoit purifiers (issue #96, look tier C: product-real). One function per model builds it under a root empty and
returns it. Sizes come from the owner's manuals and the makers' photos, as each function's notes say; the openings match
`src/lib/experiments/airflow/devices/catalog.ts` exactly, because the parts named `purifier-inlet-<n>` and
`purifier-outlet-<n>` are where the solver draws and blows (tests/solver/deviceLooks.spec.ts checks them)."""
import math

import bmesh
import numpy as np
from mathutils import Vector

import kit
from kit import arc, disc, side_band, top_face, outline, group, holes, lin, load_image, loft, material, normal_from_height, obj_from_bm, save_image, tube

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


def vital200s():
    """Levoit Vital 200S (LAP-V201S). Kyle owns one.

    Body: an upright slab 39.6 cm wide, 21.7 cm deep and 50.2 cm tall ("15.6 x 8.5 x 19.8 in", manual p. 2), its
    upright edges rounded to about 3.5 cm and its top edge to about 1.2 cm (the maker's top view; the cover drawing),
    on a shallow plinth step (the exploded drawing, p. 5).
    Inlet: the perforated front cover over the filters (p. 5, cover O, pre-filter P, main filter Q). The manual labels
    no inlet: it is the only perforated face. Holes about 5 mm, 12 mm apart in a row, rows 6.4 mm apart and staggered,
    over a field 26.4 cm wide from 5 cm to 39.5 cm above the floor (the cover drawing's vector dots and the maker's
    front photo, read against the printed size).
    Outlet: the louvred grille on the top, the only grille there: 12 slats running left to right across five ribs, 36 cm
    wide, over the back of the top from 9.2 cm behind the middle to 2.7 cm in front of it (the maker's top view, read
    at 27 px per cm). Its slats are taken as level; about half of it is open.
    The top inside a thin white rim is glossy black: the louvres at the back, a row of touch icons at the front round
    the power button's air-quality ring. Glossy black trim runs up each front corner, rounded off 7 cm below the top,
    and along the foot of the front. The wordmark is high on the front's left; the 24 V adapter plugs in low on the
    back near the right corner seen from behind (p. 5, callout T)."""
    W, D, H = 0.396, 0.217, 0.502
    hw, hd, C = W / 2, D / 2, 0.035
    F = 0.012  # top fillet
    root = group("levoit-vital-200s")
    white = material("vital_white", 0xF3F3F1, 0.38)
    black = material("vital_black", 0x101113, 0.12, clearcoat=1.0)

    prof = [(hd, 0.0), (0.004, 0.0), (0.004, 0.008), (0.0, 0.0105), (0.0, H - F)]
    prof += [(F * (1 - math.cos(a)), H - F + F * math.sin(a)) for a in np.linspace(0, math.pi / 2, 7)[1:]]
    loft("vital_body", hw, hd, C, prof, [white, black], mat_of=lambda k: 1 if k <= 1 else 0, parent=root, sharp=(1, 2, 3), spacing=0.004)

    # The top: white rim, black glass, the icons lit while it runs, the louvres cut out.
    import subprocess
    subprocess.run(["python3", "-I", f"{kit.HERE}/panels.py", kit.TEX, "levoit-vital-200s"], check=True)
    base = load_image(f"{kit.TEX}/levoit-vital-200s_panel_base.png")
    glow = load_image(f"{kit.TEX}/levoit-vital-200s_panel_glow.png")
    top = material("vital_top", 0xFFFFFF, 0.1, base=base, emit=glow, emit_strength=1.6, mask=True, clearcoat=1.0)
    top_face("purifier-lamp", hw - F, hd - F, C - F, H, [top], parent=root, spacing=0.003)

    # The louvres: a well under the cut-out, 12 level slats across it and five ribs along it. Blender's y is the front,
    # so the grille runs from y -0.092 (the back) to +0.027.
    x0, x1, y0, y1, depth = -0.18, 0.18, -0.092, 0.027, 0.012
    bm = bmesh.new()

    def slab(a, b, z0, z1):
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for (x, y) in ((a[0], a[1]), (b[0], a[1]), (b[0], b[1]), (a[0], b[1]))]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([v[i] for i in f])

    t = 0.0008
    slab((x0, y0), (x1, y1), H - depth - 0.001, H - depth)  # the floor
    slab((x0, y0), (x0 + t, y1), H - depth, H - 0.0005)
    slab((x1 - t, y0), (x1, y1), H - depth, H - 0.0005)
    slab((x0, y0), (x1, y0 + t), H - depth, H - 0.0005)
    slab((x0, y1 - t), (x1, y1), H - depth, H - 0.0005)
    for k in range(12):
        yc = y0 + (y1 - y0) * (k + 0.5) / 12
        slab((x0, yc - 0.00075), (x1, yc + 0.00075), H - depth + 0.001, H - 0.0015)
    for xc in (-0.123, -0.062, 0.0, 0.06, 0.121):
        slab((xc - 0.001, y0), (xc + 0.001, y1), H - depth + 0.001, H - 0.0018)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm("purifier-outlet-0", bm, [material("vital_louvres", 0x2C2E31, 0.35)], smooth=False, parent=root)

    # The front cover's hole field: a 2 x 2 tile of staggered holes repeated 11 across and 27 up, at 5.33 px per mm.
    ppm = 128 / 24
    hole = holes(128, 68, 64, 34, 2.5 * ppm)
    rim = np.clip(holes(128, 68, 64, 34, 2.5 * ppm + 2) - hole, 0, 1)
    body = np.array(lin(0xF3F3F1)[:3], np.float32)
    inside = np.array(lin(0x2B2D30)[:3], np.float32)
    colour = body[None, None, :] * (1 - hole[..., None]) * (1 - 0.3 * rim[..., None]) + inside[None, None, :] * hole[..., None]
    field = material("vital_field", 0xFFFFFF, 0.42, base=save_image("vital_field", colour),
                     normal=save_image("vital_field_normal", normal_from_height(-hole * 2.5, 1.0), non_color=True))
    fw, fz0, fz1 = 0.264, 0.05, 0.395
    yf = hd + 0.0004
    kit.plate("purifier-inlet-0", [((fw / 2, yf, fz0), (0, 0)), ((-fw / 2, yf, fz0), (11, 0)), ((-fw / 2, yf, fz1), (11, 27)), ((fw / 2, yf, fz1), (0, 27))],
              [field], parent=root)

    # Black trim: up each front corner, its top rounded off 7 cm below the top, and along the foot of the front.
    ref, perimeter = outline(hw, hd, C, 0.001)
    starts = {}
    for seg, tt, s_ in ref:
        starts.setdefault(seg, s_)
    corner_len = C * math.pi / 2
    for name, seg in (("vital_trim_right", 3), ("vital_trim_left", 5)):
        side_band(name, hw, hd, C, starts[seg], starts[seg] + corner_len, 0.0105, H - 0.07, [black], parent=root, round_top=corner_len / 2)
    side_band("vital_trim_foot", hw, hd, C, starts[4], starts[5], 0.0105, 0.036, [black], parent=root)

    # The wordmark, 4.5 cm wide, high on the front's left (seen from the front: Blender's +x).
    wordmark("vital_logo", "levoit", 0.045, 0.012, 0x8E9194, root, lambda u, v: (0.07 - u * 0.045, yf + 0.0001, 0.44 + v * 0.012))

    # The adapter's plug, low on the back near the right corner seen from behind, and its cable down to the floor.
    cable = material("vital_cable", 0x1A1B1C, 0.5)
    at = Vector((0.14, -hd, 0.035))
    out = Vector((0, -1, 0))
    tube("vital_cord_plug", [tuple(at - out * 0.002), tuple(at + out * 0.012)], 0.0045, [cable], parent=root)
    drop = 0.035 - 0.0022
    pts = [at + out * d for d in (0.0, 0.016, 0.024)]
    pts += [at + out * (0.03 + 0.01 * k) - Vector((0, 0, drop * (1 - math.cos(k * math.pi / 8)))) for k in range(1, 5)]
    pts += [pts[-1] + out * 0.02, pts[-1] + out * 0.06]
    tube("vital_cord", [tuple(p) for p in pts], 0.0022, [cable], parent=root)
    return root


# The other eight, from their owner's manuals' drawings and the maker's photos (the research notes in
# docs/research/airflow/device-products.md give each figure's source). Sizes in metres; holes are (diameter, pitch round the
# body, pitch up it); rings are (inner radius, outer radius, well depth); logos are (height, width).
from families import drum, slab  # noqa: E402

CORE_MINI = dict(id="levoit-core-mini", R=0.082, H=0.264, body=0xF3F3F1, step=0.115, band=(0.02, 0.105), holes=(0.004, 0.007, 0.006),
                 fade=0.015, ring=(0.0325, 0.0725, 0.008), grille=("vanes", 48, 40, 0x2B2C2E), rim=0xB7B9BB, logo=(0.17, 0.03))
CORE_300S = dict(id="levoit-core-300s", R=0.11, H=0.36, body=0xF1F1EF, step=0.16, band=(0.02, 0.145), holes=(0.005, 0.008, 0.007),
                 ring=(0.055, 0.1, 0.010), grille=("vanes", 64, 40, 0xC9CBCC), logo=(0.255, 0.04), cord_angle=40)
CORE_400S = dict(id="levoit-core-400s", R=0.137, H=0.52, body=0xF2F2F0, step=0.22, band=(0.05, 0.205), holes=(0.006, 0.0095, 0.0085),
                 base_ring=(0.045, 0x6B6D70), ring=(0.06, 0.125, 0.012), grille=("vanes", 72, 40, 0x1D1E20), top_fillet=0.012,
                 logo=(0.38, 0.045), grips=[(90, 0.43, 0.06, 0.035), (270, 0.43, 0.06, 0.035)])
CORE_600S = dict(id="levoit-core-600s", R=0.1565, corner=0.045, H=0.6, body=0xE8E9EA, shell=0xF2F2F2, step=0.3, band=(0.05, 0.27),
                 holes=(0.006, 0.009, 0.009), field_width=0.22, ring=(0.06, 0.13, 0.012), grille=("vanes", 90, 0, 0xD9DADC),
                 vane_thick=0.0016, rim=0xCFD1D3, rim_rough=0.3, rim_metal=0.5, top_fillet=0.012, logo=(0.42, 0.045),
                 grips=[(90, 0.53, 0.09, 0.04), (270, 0.53, 0.09, 0.04)])
ELEVA_300X = dict(id="levoit-eleva-300x", R=0.119, H=0.383, body=0xF5F5F3, shell=0xF1F1EF, shell_inset=0.0065, step=0.27, seam_h=0.013,
                  seam_inset=0.005, seam_colour=0xC8CACC, housing_round=0.02, band=(0.015, 0.27), holes=(0.004, 0.008, 0.008), fade=0,
                  ring=(0.065, 0.101, 0.02), grille=("honeycomb", 0x111214), top_fillet=0.012, logo=(0.32, 0.035))
ELEVA_500X = dict(id="levoit-eleva-500x", R=0.1445, H=0.55, body=0xF5F5F3, shell=0xF1F1EF, shell_inset=0.0085, step=0.375, seam_h=0.015,
                  seam_inset=0.006, seam_colour=0xC8CACC, housing_round=0.024, band=(0.015, 0.375), holes=(0.0045, 0.009, 0.009), fade=0,
                  ring=(0.079, 0.1225, 0.02), grille=("honeycomb", 0x111214), top_fillet=0.014, logo=(0.47, 0.04))
VITAL_100S = dict(id="levoit-vital-100s", W=0.321, D=0.16, H=0.406, corner=0.03, fillet=0.01, louvre=(-0.145, 0.145, -0.025, 0.066, 0.011),
                  slats=("slats", 12), field=(0.2044, 0.04, 0.31), pattern=("slots", 0.0073, 0.0135, 0.003, 0.009), logo=(0.065, 0.345, 0.04),
                  jack_x=0.1)
EVERESTAIR = dict(id="levoit-everestair", W=0.48, D=0.216, H=0.589, corner=0.04, fillet=0.015, louvre=(-0.2, 0.2, -0.03, 0.085, 0.014),
                  slats=("blades", 5), tilt=15, louvre_colour=0x141517, field=(0.39, 0.05, 0.531), pattern=("holes", 0.0075, 0.0065, 0.004),
                  plinth=0.025, wheels=True, corner_trim=False, side_walls=0xC9CACC, logo=(0.15, 0.553, 0.04), jack_x=0.15)

MODELS = {
    "levoit-core-300p": core300,
    "levoit-vital-200s": vital200s,
    "levoit-core-mini": lambda: drum(CORE_MINI),
    "levoit-core-300s": lambda: drum(CORE_300S),
    "levoit-core-400s": lambda: drum(CORE_400S),
    "levoit-core-600s": lambda: drum(CORE_600S),
    "levoit-eleva-300x": lambda: drum(ELEVA_300X),
    "levoit-eleva-500x": lambda: drum(ELEVA_500X),
    "levoit-vital-100s": lambda: slab(VITAL_100S),
    "levoit-everestair": lambda: slab(EVERESTAIR),
}
