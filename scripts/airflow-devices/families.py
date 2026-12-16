"""Two parametric builders for the Levoit purifiers that are not Kyle's own (his Core 300 and Vital 200S are built one
by one in levoit.py): `drum` for the upright round (or rounded-square) towers with a perforated lower shell and a vane
ring on top, and `slab` for the wide flat ones with a perforated front cover and louvres on top. Each model's numbers,
and where they come from, are in levoit.py beside its call."""
import math
import subprocess

import bmesh
import numpy as np
from mathutils import Vector

import kit
from kit import group, holes, lin, load_image, loft, material, normal_from_height, obj_from_bm, outline, plan_point, save_image, side_band, top_face, tube


def panel_material(name, rough=0.08, strength=1.6, mask=False):
    subprocess.run(["python3", "-I", f"{kit.HERE}/panels.py", kit.TEX, name], check=True)
    base = load_image(f"{kit.TEX}/{name}_panel_base.png")
    glow = load_image(f"{kit.TEX}/{name}_panel_glow.png")
    return material(f"{name}_panel", 0xFFFFFF, rough, base=base, emit=glow, emit_strength=strength, mask=mask, clearcoat=1.0)


def decal(name, image, colour, place, parent, cols=12, rows=2, rough=0.4):
    """A thin printed or moulded patch: `image` an RGBA array (row 0 at the top) whose alpha cuts it out, `place(u, v)`
    mapping its (-0.5..0.5) coordinates onto the body."""
    mat = material(name, 0xFFFFFF, rough, base=save_image(name, image), mask=True)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    grid = [[bm.verts.new(place(i / cols - 0.5, j / rows - 0.5)) for i in range(cols + 1)] for j in range(rows + 1)]
    for j in range(rows):
        for i in range(cols):
            f = bm.faces.new([grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]])
            for loop, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uv].uv = (a / cols, b / rows)
    bm.normal_update()
    return obj_from_bm(name, bm, [mat], parent=parent)


def pill(w_px, h_px, colour):
    """A rounded-end bar, as an RGBA image: a grip recess seen from outside."""
    yy, xx = np.mgrid[0:h_px, 0:w_px].astype(np.float32) + 0.5
    r = h_px / 2
    cx = np.clip(xx, r, w_px - r)
    inside = np.clip(r - np.hypot(xx - cx, yy - r) + 0.5, 0, 1)
    rgb = np.broadcast_to(np.array(lin(colour)[:3], np.float32), (h_px, w_px, 3))
    return np.concatenate([rgb, inside[..., None]], axis=2)


def round_on(R, angle_deg, z, width, height, proud=0.0004):
    """A decal's placer on a round body: centred at `angle_deg` (0 the front, clockwise seen from above, so 90 is the
    device's right), text running left to right as seen from outside."""
    a0 = math.radians(90 - angle_deg)

    def place(u, v):
        a = a0 + u * width / R
        r = R + proud
        return (r * math.cos(a), r * math.sin(a), z + v * height)

    return place


def vanes(name, r_in, r_out, z_lo, z_hi, n, sweep_deg, thick, mats, parent, steps=10):
    """A ring of thin upright blades between two radii, each swept `sweep_deg` round as it goes out (0: straight radial
    slats)."""
    bm = bmesh.new()
    for k in range(n):
        a0 = 2 * math.pi * k / n
        lo, hi = [], []
        for s in range(steps + 1):
            f = s / steps
            r = r_in + 0.0008 + (r_out - r_in - 0.0016) * f
            a = a0 + math.radians(sweep_deg) * f
            c = Vector((r * math.cos(a), r * math.sin(a), 0))
            tangent = Vector((-math.sin(a), math.cos(a), 0))
            for side in (-1, 1):
                p = c + tangent * (side * thick / 2)
                lo.append(bm.verts.new((p.x, p.y, z_lo)))
                hi.append(bm.verts.new((p.x, p.y, z_hi)))
        for s in range(steps):
            a_, b_ = 2 * s, 2 * (s + 1)
            for i0, i1 in ((a_, b_), (a_ + 1, b_ + 1)):
                bm.faces.new([lo[i0], lo[i1], hi[i1], hi[i0]])
            bm.faces.new([hi[a_], hi[b_], hi[b_ + 1], hi[a_ + 1]])
        bm.faces.new([lo[0], lo[1], hi[1], hi[0]])
        bm.faces.new([lo[-2], lo[-1], hi[-1], hi[-2]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mats, smooth=False, parent=parent)


def annulus(name, r_in, r_out, z, mats, parent, seg=96, tile=None):
    """A flat ring facing up, its UV planar in units of `tile` metres (or 0..1 over its outer diameter)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    inner = [bm.verts.new((r_in * math.cos(2 * math.pi * i / seg), r_in * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)]
    outer = [bm.verts.new((r_out * math.cos(2 * math.pi * i / seg), r_out * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)]
    for i in range(seg):
        j = (i + 1) % seg
        f = bm.faces.new([inner[i], outer[i], outer[j], inner[j]])
        for loop in f.loops:
            co = loop.vert.co
            loop[uv].uv = (co.x / tile[0], co.y / tile[1]) if tile else (0.5 + co.x / (2 * r_out), 0.5 + co.y / (2 * r_out))
    bm.normal_update()
    return obj_from_bm(name, bm, mats, smooth=False, parent=parent)


def square_top_with_hole(name, hw, hd, corner, r, z, mats, parent, spacing=0.003):
    """A rounded-rectangle top face with a round hole in its middle: each point of the outline bridged to the point of
    the circle at the same angle."""
    bm = bmesh.new()
    ref, _ = outline(hw, hd, corner, spacing)
    outer, inner = [], []
    for seg, t, _ in ref:
        (x, y), _n = plan_point(hw, hd, corner, seg, t)
        a = math.atan2(y, x)
        outer.append(bm.verts.new((x, y, z)))
        inner.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
    n = len(outer)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([inner[i], outer[i], outer[j], inner[j]])
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    return obj_from_bm(name, bm, mats, smooth=False, parent=parent)


def honeycomb(cell_px, wall_px, colour):
    """A seamless tile of hexagonal cells, two cells wide and two rows tall: the walls opaque, the cells cut out (alpha
    0), as the Eleva's outlet mesh. A pixel is on a wall where its two nearest cell centres are nearly as near."""
    row = cell_px * math.sqrt(3) / 2
    w, h = 2 * cell_px, round(2 * row)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32) + 0.5
    near = []
    for oy in range(-1, 4):
        for ox in range(-1, 4):
            cx, cy = ox * cell_px + (oy % 2) * cell_px / 2, oy * row
            near.append(np.hypot(xx - cx, yy - cy))
    near = np.sort(np.stack(near), axis=0)
    wall = np.clip(wall_px - (near[1] - near[0]) + 0.5, 0, 1)
    rgb = np.broadcast_to(np.array(lin(colour)[:3], np.float32), wall.shape + (3,))
    return np.concatenate([rgb, wall[..., None]], axis=2), (w, h)


def drum(p):
    """An upright round (or rounded-square) tower: a smooth upper housing over a perforated lower shell, a ring of vanes
    (or slats, or a honeycomb mesh) in a well on the top round a black control disc. See levoit.py for each model's `p`."""
    R, H = p["R"], p["H"]
    square = p.get("corner")  # a rounded-square plan's corner radius, or None for a round one
    hw = hd = R
    corner = square if square else R
    root = group(p["id"])
    body = material(f"{p['id']}_body", p["body"], p.get("rough", 0.42))
    shell_col = p.get("shell", p["body"])
    seam = material(f"{p['id']}_seam", p.get("seam_colour", 0xC4C6C8), 0.32)
    dark = material(f"{p['id']}_well", 0x1B1D1F, 0.85)
    rim = material(f"{p['id']}_rim", p.get("rim", p["body"]), p.get("rim_rough", 0.42), metal=p.get("rim_metal", 0.0))
    s_in = p.get("shell_inset", 0.0012)  # the lower shell sits this far inside the housing
    z_step = p["step"]  # where the lower shell meets the housing (the seam's foot)
    seam_h = p.get("seam_h", 0.008)
    seam_in = p.get("seam_inset", 0.0)
    hb = p.get("housing_round", 0.0)  # the housing's rounded lower edge
    tf = p.get("top_fillet", 0.008)
    r_in, r_out, well = p["ring"]

    # The housing: seam, rounded foot (if any), side, top fillet, flat top to the well, the well's wall and floor.
    z1 = z_step + seam_h
    prof = [(s_in, z_step), (seam_in, z_step + 0.0008), (seam_in, z1 - 0.0008), (max(s_in, seam_in), z1)]
    if hb:
        prof += [(hb * (1 - math.sin(a)), z1 + hb * (1 - math.cos(a))) for a in np.linspace(0, math.pi / 2, 7)]
    prof += [(0.0, H - tf)] + [(tf * (1 - math.cos(a)), H - tf + tf * math.sin(a)) for a in np.linspace(0, math.pi / 2, 6)[1:]]
    n_seam = 3
    i_top = len(prof) - 1
    if not square:
        prof += [(R - r_out - 0.0005, H), (R - r_out, H - 0.0015), (R - r_out, H - well), (R - r_in, H - well)]

    def mat_of(k):
        if k < n_seam:
            return 1
        if not square and k == i_top:
            return 3
        if not square and k > i_top:
            return 2
        return 0

    loft(f"{p['id']}_housing", hw, hd, corner, prof, [body, seam, dark, rim], mat_of=mat_of, parent=root, spacing=0.003,
         sharp=(n_seam,) if not hb else ())
    if square:
        # The top of a rounded-square tower: flat to a round well.
        square_top_with_hole(f"{p['id']}_top", hw - tf, hd - tf, corner - tf, r_out, H, [rim], root)
        loft(f"{p['id']}_well_wall", r_out, r_out, r_out, [(0.0, H - well), (0.0, H)], [dark], parent=root, spacing=0.004)
        annulus(f"{p['id']}_well_floor", r_in, r_out, H - well, [dark], root)

    # The foot, a dark base ring if it has one, and the perforated shell up to the seam.
    foot_top = p.get("foot", 0.008)
    base_ring = p.get("base_ring")  # (height, colour)
    foot_mat = material(f"{p['id']}_base", base_ring[1], 0.5) if base_ring else material(f"{p['id']}_foot", shell_col, 0.45)
    fr = min(foot_top, 0.006)
    foot_prof = [(min(hw, hd), 0.0)] + [(s_in + fr - fr * math.sin(a), fr - fr * math.cos(a)) for a in np.linspace(0, math.pi / 2, 5)]
    if base_ring:
        foot_top = base_ring[0]
    foot_prof += [(s_in, foot_top)]
    loft(f"{p['id']}_foot", hw, hd, corner, foot_prof, [foot_mat], parent=root, spacing=0.003)

    d, pu, pv = p["holes"]  # hole diameter, pitch round the body and up it, m
    band0, band1 = p["band"]
    fade = p.get("fade", 0.02)
    if not square:
        circumference = 2 * math.pi * (R - s_in)
        columns = max(4, 4 * round(circumference / pu / 4))
        pu = circumference / columns
        px_mm = 256 / (4 * pu * 1000)
        h_px = round((z_step - foot_top) * 1000 * px_mm)

        def fading(cy):
            z = z_step - cy / (px_mm * 1000)
            return np.clip(np.minimum((z - band0) / fade, (band1 - z) / fade), 0, 1) if fade else ((z >= band0) & (z <= band1)).astype(np.float32)

        hole = holes(256, h_px, 64, pv * 1000 * px_mm, d / 2 * 1000 * px_mm, fade=fading)
        edge = np.clip(holes(256, h_px, 64, pv * 1000 * px_mm, d / 2 * 1000 * px_mm + 2, fade=fading) - hole, 0, 1)
        colour = np.array(lin(shell_col)[:3], np.float32)[None, None, :] * (1 - 0.35 * edge[..., None])
        perf = material(f"{p['id']}_perforated", 0xFFFFFF, 0.45, base=save_image(f"{p['id']}_perforated", np.concatenate([colour, 1 - hole[..., None]], axis=2)), mask=True)
        v_of = lambda k, z: (z - foot_top) / (z_step - foot_top)  # noqa: E731
        for name, lo, hi in ((f"{p['id']}_shell_low", foot_top, band0), ("purifier-inlet-0", band0, band1), (f"{p['id']}_shell_high", band1, z_step)):
            if hi - lo > 1e-5:
                loft(name, hw, hd, corner, [(s_in, lo), (s_in, hi)], [perf], parent=root, u_repeat={0: columns // 4}, v_of=v_of, spacing=0.003)
        xx = np.mgrid[0:128, 0:1024][1].astype(np.float32)
        pleats = np.abs(((xx / 1024) * 24) % 1 - 0.5) * 2
        filt = material(f"{p['id']}_filter", p.get("filter", 0x8E9192), 0.9, normal=save_image(f"{p['id']}_pleats", normal_from_height(pleats * 5, 1.0), non_color=True))
        loft(f"{p['id']}_filter", hw, hd, corner, [(s_in + 0.006, foot_top), (s_in + 0.006, z_step)], [filt], parent=root, u_repeat={0: 7}, v_of=v_of, spacing=0.004)
    else:
        # A rounded-square shell: plain, with a perforated field on the flat of each side (front, right, back, left).
        loft(f"{p['id']}_shell", hw, hd, corner, [(s_in, foot_top), (s_in, z_step)], [material(f"{p['id']}_shell", shell_col, 0.45)], parent=root, spacing=0.003)
        fw = p["field_width"]
        ppm = 6.0
        tile_w, tile_h = 2 * pu, 2 * pv
        tw, th = round(tile_w * 1000 * ppm), round(tile_h * 1000 * ppm)
        hole = holes(tw, th, tw / 2, th / 2, d / 2 * 1000 * ppm)
        colour = np.array(lin(shell_col)[:3], np.float32)[None, None, :] * (1 - hole[..., None]) + np.array(lin(0x2B2D30)[:3], np.float32)[None, None, :] * hole[..., None]
        field = material(f"{p['id']}_field", 0xFFFFFF, 0.45, base=save_image(f"{p['id']}_field", colour),
                         normal=save_image(f"{p['id']}_field_normal", normal_from_height(-hole * 2.5, 1.0), non_color=True))
        nu, nv = fw / tile_w, (band1 - band0) / tile_h
        out_d = R - s_in + 0.0004
        for n, (ox, oy, ax, ay) in enumerate(((0, 1, -1, 0), (1, 0, 0, 1), (0, -1, 1, 0), (-1, 0, 0, -1))):
            # The face's outward normal (ox, oy) and the axis across it to its right seen from outside (ax, ay).
            c = Vector((ox * out_d, oy * out_d, 0))
            a = Vector((ax, ay, 0))
            corners = [(c - a * fw / 2 + Vector((0, 0, band0)), (0, 0)), (c + a * fw / 2 + Vector((0, 0, band0)), (nu, 0)),
                       (c + a * fw / 2 + Vector((0, 0, band1)), (nu, nv)), (c - a * fw / 2 + Vector((0, 0, band1)), (0, nv))]
            kit.plate(f"purifier-inlet-{n}", [(tuple(v), t) for v, t in corners], [field], parent=root)

    # The outlet: vanes, slats or a honeycomb mesh in the well.
    style = p["grille"]
    if style[0] == "honeycomb":
        image, (tw, th) = honeycomb(40, 3, style[1])
        mesh = material(f"{p['id']}_mesh", 0xFFFFFF, 0.5, base=save_image(f"{p['id']}_honeycomb", image), mask=True)
        # Cells about 6 mm across.
        outlet = annulus("purifier-outlet-0", r_in + 0.0005, r_out - 0.0005, H - 0.004, [mesh], root, tile=(0.012, 0.012 * th / tw))
        # The mesh's holes are cut by its texture, which the model's geometry does not show: its open share goes with the part, for the
        # catalog's `open` to be checked against (tests/solver/deviceLooks.spec.ts).
        outlet["open"] = round(float(1 - image[..., 3].mean()), 3)
    else:
        _, n, sweep, colour = style
        vanes("purifier-outlet-0", r_in, r_out, H - well, H - 0.002, n, sweep, p.get("vane_thick", 0.0012), [material(f"{p['id']}_vanes", colour, 0.45)], root)

    # The control disc and its edge down to the well.
    kit.disc("purifier-lamp", r_in, H - 0.0012, [panel_material(p["id"])], seg=72, parent=root, dome=0.0008, rings=4)
    loft(f"{p['id']}_panel_edge", r_in, r_in, r_in, [(0.0, H - well), (0.0, H - 0.0012)], [dark], parent=root, spacing=0.004)

    # The wordmark on the front, and any grip recesses.
    from levoit import wordmark

    z_logo, w_logo = p["logo"]
    if square:
        wordmark(f"{p['id']}_logo", "levoit", w_logo, w_logo * 0.27, p.get("logo_ink", 0x9C9FA2), root,
                 lambda u, v: (-u * w_logo, hd + 0.0004, z_logo + v * w_logo * 0.27))
    else:
        wordmark(f"{p['id']}_logo", "levoit", w_logo, w_logo * 0.27, p.get("logo_ink", 0x9C9FA2), root, round_on(R, 0, z_logo, w_logo, w_logo * 0.27, 0.0003))
    for k, (angle, z, w, h) in enumerate(p.get("grips", [])):
        image = pill(round(w * 4000), round(h * 4000), p.get("grip_colour", 0x8A8D90))
        if square:
            a = math.radians(90 - angle)
            n_ = Vector((round(math.cos(a)), round(math.sin(a)), 0))
            across = Vector((n_.y, -n_.x, 0))
            decal(f"{p['id']}_grip_{k}", image, 0, lambda u, v, n_=n_, across=across: tuple(n_ * (R + 0.0004) + across * (u * w) + Vector((0, 0, z + v * h))), root)
        else:
            decal(f"{p['id']}_grip_{k}", image, 0, round_on(R, angle, z, w, h), root)

    # The cord, out of the back near the floor.
    if p.get("cord", True):
        cord = material(f"{p['id']}_cord", p.get("cord_colour", 0xECECE8), 0.5)
        a = math.radians(-90 + p.get("cord_angle", 0))
        out = Vector((math.cos(a), math.sin(a), 0))
        reach = (R - s_in) if not square else (R - s_in) / max(abs(out.x), abs(out.y))
        at = out * reach + Vector((0, 0, p.get("cord_z", 0.03)))
        tube(f"{p['id']}_cord_grommet", [tuple(at - out * 0.003), tuple(at + out * 0.004), tuple(at + out * 0.010)], 0.0055, [cord], parent=root)
        drop = at.z - 0.0028
        pts = [at + out * d_ for d_ in (0.0, 0.012, 0.022)]
        pts += [at + out * (0.03 + 0.01 * k) - Vector((0, 0, drop * (1 - math.cos(k * math.pi / 8)))) for k in range(1, 5)]
        pts += [pts[-1] + out * 0.02, pts[-1] + out * 0.06]
        tube(f"{p['id']}_cord", [tuple(v) for v in pts], 0.0028, [cord], parent=root)
    return root


def slots(width_px, height_px, pitch_x, pitch_y, slot_w, slot_h):
    """Short upright slots with round ends in columns, each column half a row below its neighbour; 1 inside a slot."""
    yy, xx = np.mgrid[0:height_px, 0:width_px].astype(np.float32) + 0.5
    col = np.floor(xx / pitch_x)
    cx = (col + 0.5) * pitch_x
    shift = (col % 2) * 0.5 * pitch_y
    cy = (np.floor((yy - shift) / pitch_y) + 0.5) * pitch_y + shift
    r = slot_w / 2
    dy = np.clip(np.abs(yy - cy) - (slot_h / 2 - r), 0, None)
    return np.clip(r - np.hypot(xx - cx, dy) + 0.5, 0, 1)


def slab(p):
    """A wide flat purifier: a perforated (or slotted) front cover, a glossy black top with louvres at the back and a row
    of touch icons at the front. See levoit.py for each model's `p`."""
    W, D, H = p["W"], p["D"], p["H"]
    hw, hd, C, F = W / 2, D / 2, p["corner"], p["fillet"]
    root = group(p["id"])
    white = material(f"{p['id']}_white", p.get("body", 0xF3F3F1), 0.38)
    black = material(f"{p['id']}_black", p.get("trim", 0x101113), 0.12, clearcoat=1.0)
    plinth = p.get("plinth", 0.0105)
    prof = [(hd, 0.0), (0.004, 0.0), (0.004, plinth - 0.0025), (0.0, plinth), (0.0, H - F)]
    prof += [(F * (1 - math.cos(a)), H - F + F * math.sin(a)) for a in np.linspace(0, math.pi / 2, 7)[1:]]
    loft(f"{p['id']}_body", hw, hd, C, prof, [white, black], mat_of=lambda k: 1 if k <= 1 else 0, parent=root, sharp=(1, 2, 3), spacing=0.004)
    top_face("purifier-lamp", hw - F, hd - F, C - F, H, [panel_material(p["id"], 0.1, mask=True)], parent=root, spacing=0.003)

    # The louvres: a well under the cut-out with slats (level) or blades (tilted toward the front by `tilt` degrees).
    x0, x1, zb0, zb1, depth = p["louvre"]
    y0, y1 = -zb1, -zb0  # Blender's y is toward the front
    bm = bmesh.new()

    def slab_box(a, b, z0, z1):
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for (x, y) in ((a[0], a[1]), (b[0], a[1]), (b[0], b[1]), (a[0], b[1]))]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([v[i] for i in f])

    t = 0.0008
    slab_box((x0, y0), (x1, y1), H - depth - 0.001, H - depth)
    for a, b in (((x0, y0), (x0 + t, y1)), ((x1 - t, y0), (x1, y1)), ((x0, y0), (x1, y0 + t)), ((x0, y1 - t), (x1, y1))):
        slab_box(a, b, H - depth, H - 0.0005)
    kind, count = p["slats"]
    if kind == "slats":
        for k in range(count):
            yc = y0 + (y1 - y0) * (k + 0.5) / count
            slab_box((x0, yc - 0.00075), (x1, yc + 0.00075), H - depth + 0.001, H - 0.0015)
        for xc in p.get("ribs", ()):
            slab_box((xc - 0.001, y0), (xc + 0.001, y1), H - depth + 0.001, H - 0.0018)
    else:
        # Blades across the opening, standing on edge and leaning `tilt` degrees toward the front, the way the air leaves them.
        tilt = math.radians(p.get("tilt", 15))
        bw = (depth - 0.002) / math.cos(tilt)  # each blade's width along the air's path, so it stays inside the well
        for k in range(count):
            yc = y0 + (y1 - y0) * (k + 0.5) / count
            zc = H - depth / 2 - 0.0005
            half = Vector((0, bw / 2 * math.sin(tilt), bw / 2 * math.cos(tilt)))
            th = Vector((0, math.cos(tilt), -math.sin(tilt))) * 0.0006
            pts = [Vector((0, yc, zc)) + s1 * half + s2 * th for s1, s2 in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            v = [bm.verts.new((x, q.y, q.z)) for x in (x0 + t, x1 - t) for q in pts]
            for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
                bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj_from_bm("purifier-outlet-0", bm, [material(f"{p['id']}_louvres", p.get("louvre_colour", 0x2C2E31), 0.35)], smooth=False, parent=root)

    # The front cover's field: round holes (pitch across, pitch up, diameter) or upright slots, as a repeating tile.
    fw, fz0, fz1 = p["field"]
    pattern = p["pattern"]
    ppm = 6.0
    if pattern[0] == "holes":
        _, px_, py_, dia = pattern
        tw, th = round(2 * px_ * 1000 * ppm), round(2 * py_ * 1000 * ppm)
        cut = holes(tw, th, tw / 2, th / 2, dia / 2 * 1000 * ppm)
        tile = (2 * px_, 2 * py_)
    else:
        _, px_, py_, sw, sh = pattern
        tw, th = round(2 * px_ * 1000 * ppm), round(py_ * 1000 * ppm)
        cut = slots(tw, th, tw / 2, th, sw * 1000 * ppm, sh * 1000 * ppm)
        tile = (2 * px_, py_)
    body = np.array(lin(p.get("body", 0xF3F3F1))[:3], np.float32)
    inside = np.array(lin(p.get("hole_colour", 0x2B2D30))[:3], np.float32)
    colour = body[None, None, :] * (1 - cut[..., None]) + inside[None, None, :] * cut[..., None]
    field = material(f"{p['id']}_field", 0xFFFFFF, 0.42, base=save_image(f"{p['id']}_field", colour),
                     normal=save_image(f"{p['id']}_field_normal", normal_from_height(-cut * 2.5, 1.0), non_color=True))
    yf = hd + 0.0004
    nu, nv = fw / tile[0], (fz1 - fz0) / tile[1]
    kit.plate("purifier-inlet-0", [((fw / 2, yf, fz0), (0, 0)), ((-fw / 2, yf, fz0), (nu, 0)), ((-fw / 2, yf, fz1), (nu, nv)), ((fw / 2, yf, fz1), (0, nv))], [field], parent=root)

    # Trim, by arc length round the plan (seg 3 is the front-right corner, 4 the front, 5 the front-left corner).
    ref, _ = outline(hw, hd, C, 0.001)
    starts = {}
    for seg, _t, s_ in ref:
        starts.setdefault(seg, s_)
    corner_len = C * math.pi / 2
    if p.get("corner_trim", True):
        for name, seg in (("trim_right", 3), ("trim_left", 5)):
            side_band(f"{p['id']}_{name}", hw, hd, C, starts[seg], starts[seg] + corner_len, plinth, H - p.get("trim_top", 0.07), [black], parent=root, round_top=corner_len / 2)
        side_band(f"{p['id']}_trim_foot", hw, hd, C, starts[4], starts[5], plinth, plinth + 0.026, [black], parent=root)
    if p.get("side_walls"):
        # Full-height side walls in their own finish, round the front and back corners onto the sides.
        metal = material(f"{p['id']}_sides", p["side_walls"], 0.3, metal=0.6)
        for s0, s1 in ((starts[1], starts[4]), (starts[5], starts[8])):
            side_band(f"{p['id']}_side_{int(s0 * 1000)}", hw, hd, C, s0, s1, plinth, H - F, [metal], parent=root)
    from levoit import wordmark

    lx, lz, lw = p["logo"]
    wordmark(f"{p['id']}_logo", "levoit", lw, lw * 0.27, 0x8E9194, root, lambda u, v: (lx - u * lw, yf + 0.0001, lz + v * lw * 0.27))

    if p.get("wheels"):
        rubber = material(f"{p['id']}_wheels", 0x1A1B1C, 0.7)
        for sx in (-1, 1):
            for sy in (-1, 1):
                c = Vector((sx * (hw - 0.05), sy * (hd - 0.04), 0.0))
                tube(f"{p['id']}_wheel_{sx}_{sy}", [tuple(c + Vector((-0.006, 0, plinth / 2))), tuple(c + Vector((0.006, 0, plinth / 2)))], plinth / 2, [rubber], parent=root, seg=16)

    cable = material(f"{p['id']}_cord_colour", 0x1A1B1C, 0.5)
    at = Vector((p.get("jack_x", 0.12), -hd, 0.035))
    out = Vector((0, -1, 0))
    tube(f"{p['id']}_cord_plug", [tuple(at - out * 0.002), tuple(at + out * 0.012)], 0.0045, [cable], parent=root)
    drop = at.z - 0.0022
    pts = [at + out * d for d in (0.0, 0.016, 0.024)]
    pts += [at + out * (0.03 + 0.01 * k) - Vector((0, 0, drop * (1 - math.cos(k * math.pi / 8)))) for k in range(1, 5)]
    pts += [pts[-1] + out * 0.02, pts[-1] + out * 0.06]
    tube(f"{p['id']}_cord", [tuple(v) for v in pts], 0.0022, [cable], parent=root)
    return root
