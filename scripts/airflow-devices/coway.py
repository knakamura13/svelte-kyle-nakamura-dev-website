"""The two Coway purifiers (issue #96, look tier C: product-real): the Airmega Mighty AP-1512HH and the Airmega 400 (AP-2015F).
Their parts named `purifier-inlet-<n>` and `purifier-outlet-<n>` stand where the catalog's openings are
(src/lib/experiments/airflow/devices/catalog.ts, checked by tests/solver/deviceLooks.spec.ts), and `purifier-lamp` is the
air-quality light that shows while the purifier runs. The sources for each part are in each builder's notes and in
docs/research/airflow/device-products.md ("Coway"); "estimate" marks a size read off a drawing or a photo."""
import math

import bmesh
import numpy as np
from mathutils import Vector

import kit
from families import decal, pill, square_top_with_hole
from kit import group, holes, lathe, lin, loft, material, normal_from_height, obj_from_bm, save_image, tube
from levoit import wordmark

IN = 0.0254


def box(bm, x0, x1, y0, y1, z0, z1):
    v = [bm.verts.new((x, y, z)) for z in (z0, z1) for (x, y) in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([v[i] for i in f])


def top_with_slot(name, hw, hd, corner, z, slot, mats, parent, spacing=0.003):
    """A rounded-rectangle top face at height z with a rectangular hole `slot` = (x0, x1, y0, y1): each point of the outline,
    and a point at each of the hole's corners' bearings, bridged to the hole's edge on the same bearing from its middle."""
    x0, x1, y0, y1 = slot
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    ref, _ = kit.outline(hw, hd, corner, spacing)
    outer = [kit.plan_point(hw, hd, corner, seg, t)[0] for seg, t, _ in ref]
    bearing = lambda p: math.atan2(p[1] - cy, p[0] - cx) % (2 * math.pi)
    pts = [(bearing(p), p) for p in outer]
    # Add a point of the outline on the bearing of each of the hole's corners, between the outline points on either side.
    for q in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
        b = bearing(q)
        pts.sort()
        for i in range(len(pts)):
            (b0, p0), (b1, p1) = pts[i - 1], pts[i]
            lo, hi = b0, b1 if b1 > b0 else b1 + 2 * math.pi
            bb = b if b >= lo else b + 2 * math.pi
            if lo <= bb <= hi:
                f = (bb - lo) / max(hi - lo, 1e-9)
                pts.append((b, (p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f)))
                break
    pts.sort()

    def edge(b):
        dx, dy = math.cos(b), math.sin(b)
        tx = (x1 - cx) / abs(dx) if abs(dx) > 1e-9 else math.inf
        ty = (y1 - cy) / abs(dy) if abs(dy) > 1e-9 else math.inf
        t = min(tx, ty)
        return (cx + dx * t, cy + dy * t)

    bm = bmesh.new()
    out = [bm.verts.new((p[0], p[1], z)) for _, p in pts]
    inn = [bm.verts.new((*edge(b), z)) for b, _ in pts]
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new([out[i], out[j], inn[j], inn[i]])
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    return obj_from_bm(name, bm, mats, smooth=False, parent=parent)


def flat_ring(name, r_out, r_in, at, mats, parent, seg=96, facing="y"):
    """A flat ring (a disc when r_in is 0) at `at`, facing +y (the front), -y, +z (up) and so on."""
    sign = -1 if facing.startswith("-") else 1
    ax = facing[-1]
    prof = [(r_in, 0.0), (r_out, 0.0)] if r_in > 0 else [(0.0, 0.0), (r_out, 0.0)]
    ob = lathe(name, prof, mats, parent=parent, seg=seg, axis=ax, at=at)
    if sign < 0:
        ob.data.flip_normals()
    return ob


def mighty():
    """Coway Airmega Mighty AP-1512HH, the white model. "16.8 x 18.3 x 9.6 in (W x H x D)" (manual printed p. 1; 427 x 465 x
    244 mm). Manual p. 8 draws the parts: a soft slab whose front cover carries a broad silver ring round a domed disc in the body's
    colour, "coway AIRMEGA" at the disc's lower left; on the top a dark control strip along the front edge (the logo, five round
    buttons for power, speed, light, timer and filter reset, and the round "Air quality indicator" lamp at the right end, blue
    while the air is clean: manual p. 10) and behind it the louvred air outlet; the handle in the top of the back; the air
    quality sensor on the left side (the side the drawing shows); the cord out of the bottom of the back. No page says where air
    goes in. The drawing shows a dark slot about 25 mm wide down the front end of the side, from about 0.05 to 0.38 m, and a gap
    under the cover above the recessed base; the filters stand behind the cover, so the air is taken to enter there, through a
    slot on each side. Sizes beyond the body's are estimates off the drawing and the maker's photos: the ring 13.1 in across
    round a 9.2 in disc, the corners 1.2 in, the base recess 0.9 in tall, the outlet about 0.78 of the width."""
    W, D, H = 16.8 * IN, 9.6 * IN, 18.3 * IN
    hw, hd = W / 2, D / 2
    C, F = 0.03, 0.022
    root = group("coway-ap-1512hh")
    white = material("mighty_white", 0xF2F2F0, 0.4)
    base = material("mighty_base", 0x6B6E72, 0.55)
    silver = material("mighty_silver", 0xC6C9CC, 0.22, metal=0.75)
    strip = material("mighty_strip", 0x2A2C30, 0.15, clearcoat=1.0)
    dark = material("mighty_gap", 0x1C1D20, 0.8)
    slat = material("mighty_louvres", 0xD8DBDD, 0.42)

    # The body: the recessed base, then the white shell, its top edge rounded over by F.
    plinth = 0.023
    prof = [(hd, 0.0), (0.012, 0.0), (0.012, plinth - 0.002), (0.0, plinth + 0.004)]
    prof += [(0.0, H - F)] + [(F * (1 - math.cos(a)), H - F + F * math.sin(a)) for a in np.linspace(0, math.pi / 2, 7)[1:]]
    loft("mighty_body", hw, hd, C, prof, [white, base], mat_of=lambda k: 1 if k <= 1 else 0, parent=root, sharp=(1,), spacing=0.004)

    # The outlet: louvres across a well in the top, behind the control strip.
    sx0, sx1, sy0, sy1 = -0.165, 0.165, -0.075, 0.015
    top_with_slot("mighty_top", hw - F, hd - F, C - F, H, (sx0, sx1, sy0, sy1), [white], root)
    bm = bmesh.new()
    depth, t = 0.012, 0.0008
    box(bm, sx0, sx1, sy0, sy1, H - depth - 0.001, H - depth)
    for a, b, c, d in ((sx0, sx0 + t, sy0, sy1), (sx1 - t, sx1, sy0, sy1), (sx0, sx1, sy0, sy0 + t), (sx0, sx1, sy1 - t, sy1)):
        box(bm, a, b, c, d, H - depth, H - 0.0005)
    for k in range(7):
        yc = sy0 + (sy1 - sy0) * (k + 0.5) / 7
        box(bm, sx0, sx1, yc - 0.0009, yc + 0.0009, H - depth + 0.001, H - 0.0012)
    for k in range(1, 10):
        xc = sx0 + (sx1 - sx0) * k / 10
        box(bm, xc - 0.0007, xc + 0.0007, sy0, sy1, H - depth + 0.001, H - 0.0025)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm("purifier-outlet-0", bm, [slat], smooth=False, parent=root)

    # The control strip along the front edge of the top: dark gloss, the logo at the left, five buttons and the lamp at the right.
    s_y0, s_y1 = 0.026, hd - F - 0.004
    s_x = hw - F - 0.012
    bm = bmesh.new()
    box(bm, -s_x, s_x, s_y0, s_y1, H - 0.0004, H + 0.0004)
    obj_from_bm("mighty_controls", bm, [strip], smooth=False, parent=root)
    sm = (s_y0 + s_y1) / 2
    lw = 0.05
    wordmark("mighty_strip_logo", "coway", lw, lw * 0.3, 0xE8E8E8, root, lambda u, v: (s_x - 0.035 - (u + 0.5) * lw, sm - v * lw * 0.3, H + 0.0007))
    button = material("mighty_buttons", 0xB9BCBF, 0.3, metal=0.4)
    for k in range(5):
        x = 0.02 - k * 0.036
        flat_ring(f"mighty_button_{k}", 0.0075, 0.0, (x, sm, H + 0.0006), [button], root, seg=32, facing="z")
    lamp = material("mighty_lamp", 0x1F2329, 0.2, emit=0x2F7BFF, emit_strength=4.0)
    flat_ring("purifier-lamp", 0.0085, 0.0, (-s_x + 0.03, sm, H + 0.0007), [lamp], root, seg=40, facing="z")

    # The front cover: the silver ring and the domed disc in it, "coway AIRMEGA" on the disc's lower left.
    zc = 0.26
    lathe("mighty_ring", [(0.1665, hd - 0.002), (0.1665, hd + 0.0006), (0.1655, hd + 0.0012), (0.118, hd + 0.0012), (0.117, hd)], [silver], parent=root, seg=128, at=(0, 0, zc))
    lathe("mighty_disc", [(0.117, hd), (0.1, hd + 0.0012), (0.06, hd + 0.0022), (0.0, hd + 0.0026)], [white], parent=root, seg=96, at=(0, 0, zc))
    for text, w, dz in (("coway", 0.03, -0.035), ("AIRMEGA", 0.036, -0.046)):
        wordmark(f"mighty_disc_{text}", text, w, w * 0.22, 0x8C8F93, root,
                 lambda u, v, w=w, dz=dz: (0.072 - (u + 0.5) * w, hd + 0.0027, zc + dz + v * w * 0.22))

    # The inlets: a dark slot down the front end of each side, beside the front cover (the right side's is inlet 0, the left's
    # inlet 1), and the gap under the cover (inlet 2).
    sy, sw, z0, z1 = 0.0795, 0.025, 0.05, 0.38
    for n, side in ((0, 1), (1, -1)):
        x = side * (hw + 0.0003)
        q = [(x, sy - sw / 2, z0), (x, sy + sw / 2, z0), (x, sy + sw / 2, z1), (x, sy - sw / 2, z1)]
        kit.plate(f"purifier-inlet-{n}", [(p, (0, 0)) for p in (q if side > 0 else list(reversed(q)))], [dark], parent=root)
    gw = hw - C - 0.01
    q = [(gw, hd + 0.0003, plinth + 0.001), (-gw, hd + 0.0003, plinth + 0.001), (-gw, hd + 0.0003, plinth + 0.011), (gw, hd + 0.0003, plinth + 0.011)]
    kit.plate("purifier-inlet-2", [(p, (0, 0)) for p in q], [dark], parent=root)

    # The sensor's grey cover on the left side, behind the slot near the top; the handle in the top of the back.
    grey = material("mighty_sensor", 0xC9CCCE, 0.35)
    x = -(hw + 0.0004)
    q = [(x, 0.058, 0.3), (x, 0.02, 0.3), (x, 0.02, 0.37), (x, 0.058, 0.37)]
    kit.plate("mighty_sensor_cover", [(p, (0, 0)) for p in q], [grey], parent=root)
    decal("mighty_handle", pill(220, 50, 0x34363A), 0x34363A, lambda u, v: (-u * 0.11, -hd - 0.0004, H - 0.045 + v * 0.025), root, cols=1, rows=1)

    # The cord, out of the bottom of the back.
    cord = material("mighty_cord", 0xEDEDEB, 0.5)
    at = Vector((0.12, -hd + 0.01, 0.012))
    pts = [at, at + Vector((0, -0.02, 0)), at + Vector((0, -0.03, -0.0085)), at + Vector((0.01, -0.08, -0.0085)), at + Vector((0.03, -0.2, -0.0085))]
    tube("mighty_cord", [tuple(p) for p in pts], 0.0035, [cord], parent=root)
    return root


def airmega400():
    """Coway Airmega 400 (AP-2015F), the white model. "22.8 x 14.8 x 14.8 in" (manual p. 26; 579 x 376 x 376 mm). The maker's
    product photos (https://cowaymega.com/products/airmega-400, and its "Airmega 400 & 400S" fact sheet) show a square tower on four dark flared legs: the face
    with the "coway AIRMEGA" mark at its top left and the round blue air-quality ring at its top centre is a perforated cover,
    staggered round holes from just under the ring nearly to the bottom and across nearly its whole width. The manual names two
    such covers, one over each filter set (pp. 9 and 14), so the face opposite is the other; the two faces between them are solid,
    with the handles (the 400S manual's parts page). The round louvred air outlet fills most of the top (manual p. 9). Measured
    off the photo at the printed height (estimates): legs 0.105 m tall, holes from 0.125 to 0.455 m and 0.34 m wide, about 8 mm
    across at 18 mm pitch, the ring 68 mm across at 0.49 m. The outlet's 12 in and the corners' radius are estimates."""
    W, D, H = 14.8 * IN, 14.8 * IN, 22.8 * IN
    hw, hd = W / 2, D / 2
    C = 0.015
    legs = 0.105
    T = 0.018  # the top plate
    root = group("coway-airmega-400")
    white = material("a400_white", 0xF3F3F1, 0.4)
    graphite = material("a400_graphite", 0x3A3C40, 0.35)
    grille = material("a400_louvres", 0x2E3033, 0.4)

    # The body, 3 mm inside the top plate's edge, from the legs to the plate; the plate with its dark rim and top.
    loft("a400_body", hw - 0.003, hd - 0.003, C - 0.003, [(hd, legs), (0.004, legs), (0.0, legs + 0.004), (0.0, H - T)], [white], parent=root, sharp=(0,), spacing=0.004)
    loft("a400_top_rim", hw, hd, C, [(0.006, H - T), (0.0, H - T + 0.003), (0.0, H - 0.003), (0.003, H)], [graphite], parent=root, spacing=0.004)
    R = 6 * IN
    square_top_with_hole("a400_top", hw - 0.003, hd - 0.003, C - 0.003, R + 0.002, H, [graphite], root)

    # The outlet: a round well under the top, straight louvres across it in a rim.
    bm = bmesh.new()
    depth = 0.012
    seg = 96
    ring_lo = [bm.verts.new(((R + 0.002) * math.cos(2 * math.pi * k / seg), (R + 0.002) * math.sin(2 * math.pi * k / seg), H - depth)) for k in range(seg)]
    ring_hi = [bm.verts.new(((R + 0.002) * math.cos(2 * math.pi * k / seg), (R + 0.002) * math.sin(2 * math.pi * k / seg), H - 0.0005)) for k in range(seg)]
    floor_c = bm.verts.new((0, 0, H - depth - 0.001))
    for k in range(seg):
        j = (k + 1) % seg
        bm.faces.new([ring_lo[k], ring_lo[j], ring_hi[j], ring_hi[k]])
        bm.faces.new([floor_c, ring_lo[j], ring_lo[k]])
    pitch, t = 0.0125, 0.0016
    n = int(2 * R / pitch)
    for k in range(n):
        y = -R + pitch * (k + 0.5)
        half = math.sqrt(max(0.0, (R + 0.002) ** 2 - y * y))
        box(bm, -half, half, y - t / 2, y + t / 2, H - depth + 0.001, H - 0.0012)
    for x in (-0.06, 0.0, 0.06):
        half = math.sqrt(max(0.0, (R + 0.002) ** 2 - x * x))
        box(bm, x - 0.001, x + 0.001, -half, half, H - depth + 0.001, H - 0.003)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm("purifier-outlet-0", bm, [grille], smooth=False, parent=root)

    # The covers' holes: inlet 0 the front (the face with the ring), inlet 1 the back.
    fw, fz0, fz1 = 0.34, 0.125, 0.455
    ppm = 6.0
    px_, py_, dia = 0.018, 0.009, 0.008  # across, up a row (rows staggered by half a pitch), hole diameter
    tw, th = round(px_ * 1000 * ppm), round(2 * py_ * 1000 * ppm)
    cut = holes(tw, th, tw, th / 2, dia / 2 * 1000 * ppm)
    body = np.array(lin(0xF3F3F1)[:3], np.float32)
    inside = np.array(lin(0x2C2E31)[:3], np.float32)
    colour = body[None, None, :] * (1 - cut[..., None]) + inside[None, None, :] * cut[..., None]
    field = material("a400_field", 0xFFFFFF, 0.42, base=save_image("a400_field", colour),
                     normal=save_image("a400_field_normal", normal_from_height(-cut * 2.5, 1.0), non_color=True))
    nu, nv = fw / px_, (fz1 - fz0) / (2 * py_)
    for n, side in ((0, 1), (1, -1)):
        y = side * (hd - 0.003 + 0.0004)
        q = [((side * fw / 2, y, fz0), (0, 0)), ((-side * fw / 2, y, fz0), (nu, 0)), ((-side * fw / 2, y, fz1), (nu, nv)), ((side * fw / 2, y, fz1), (0, nv))]
        kit.plate(f"purifier-inlet-{n}", q, [field], parent=root)

    # The front's air-quality ring and the mark at its top left.
    yf = hd - 0.003 + 0.0005
    lamp = material("a400_lamp", 0xD9DDE2, 0.3, emit=0x2F86FF, emit_strength=4.0)
    flat_ring("purifier-lamp", 0.034, 0.0285, (0, yf, 0.49), [lamp], root, seg=96)
    for text, w, z in (("coway", 0.03, 0.532), ("AIRMEGA", 0.036, 0.522)):
        wordmark(f"a400_{text}", text, w, w * 0.22, 0x8C8F93, root, lambda u, v, w=w, z=z: (hw - 0.03 - (u + 0.5) * w, yf + 0.0002, z + v * w * 0.22))

    # The handles: a recess in the top of each solid side.
    for side in (1, -1):
        x = side * (hw - 0.003 + 0.0004)
        decal(f"a400_handle_{'right' if side > 0 else 'left'}", pill(240, 60, 0x3A3C40), 0x3A3C40,
              lambda u, v, x=x, side=side: (x, side * u * 0.12, H - 0.075 + v * 0.03), root, cols=1, rows=1)

    # The legs: four dark legs splayed out to the corners, the front pair joined by a bar under the body.
    bm = bmesh.new()
    for sx in (-1, 1):
        for sy in (-1, 1):
            top = Vector((sx * (hw - 0.026), sy * (hd - 0.026), legs))
            foot = Vector((sx * (hw - 0.012), sy * (hd - 0.012), 0.0))
            for a, b in ((top, foot),):
                d = 0.012
                v = []
                for c, s in ((a, 1.0), (b, 0.8)):
                    for ox, oy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        v.append(bm.verts.new((c.x + ox * d * s, c.y + oy * d * s, c.z)))
                for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
                    bm.faces.new([v[i] for i in f])
    box(bm, -(hw - 0.05), hw - 0.05, hd - 0.05, hd - 0.03, legs - 0.03, legs - 0.012)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm("a400_legs", bm, [graphite], smooth=False, parent=root)
    # The cord, out of the back low on the body, down beside a back leg.
    cord = material("a400_cord", 0xEDEDEB, 0.5)
    at = Vector((0.1, -hd + 0.003, legs + 0.03))
    pts = [at, at + Vector((0, -0.015, 0)), at + Vector((0, -0.03, -0.03)), at + Vector((0, -0.035, -legs - 0.03 + 0.0035)), at + Vector((0.01, -0.09, -legs - 0.03 + 0.0035)),
           at + Vector((0.03, -0.2, -legs - 0.03 + 0.0035))]
    tube("a400_cord", [tuple(p) for p in pts], 0.0035, [cord], parent=root)
    return root


MODELS = {"coway-ap-1512hh": mighty, "coway-airmega-400": airmega400}
