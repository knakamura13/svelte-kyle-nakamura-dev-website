"""The Air King fans (issue #96, look tier C: product-real): the 9723 box fan, the 9119 and 9126 pedestal fans and the 9155
window fan. Sizes are the spec sheets' (https://www.airkinglimited.com/wp-content/uploads/2020/09/<model>Spec1.pdf, read
2026-12-16); the parts, colours and anything the sheets do not print come from the owner's manuals' exploded drawings and the
maker's product photos, and are estimates where the notes say so (docs/research/airflow/device-products.md, "Air King").

Every fan's rotor is a part named `fan-blades` whose origin is its centre: the airflow scene turns it while the fan runs, and
tests/solver/deviceLooks.spec.ts holds its tips to the catalog's diameter and its centre to where the solver blows. A box or
window fan is one piece standing on the floor, its rotor at the body's middle. A pedestal fan is three: `fan-base` (the base,
the outer tube and the height nut), `fan-pole` (the inner tube, its origin at its top) and `fan-head` (its origin the point the
head turns about, on the rotor's axis behind it; its `pole` custom property is how far below that the inner tube ends), with
`fan-yoke`, the neck under the motor, inside the head."""
import math

import bmesh
from mathutils import Matrix, Vector

import kit
from fanparts import knob, ring, rotor, round_grille, wire
from kit import group, lathe, loft, material, obj_from_bm, tube
from levoit import wordmark

IN = 0.0254
WHITE = 0xF1F1EC
GREY_STEEL = 0xC3C7CA
BADGE = 0x1B1C1E


def upright(ob, at=(0.0, 0.0, 0.0)):
    """Turns a body lofted round a vertical axis (kit.loft: plan in x and y, profile up z) to lie along the fan's axis: the
    plan's y becomes up, the profile's z runs from the back toward the front, and the whole is moved by `at`."""
    ob.data.transform(Matrix.Translation(Vector(at)) @ Matrix.Rotation(math.radians(-90), 4, "X"))
    return ob


def square_grille(name, half, y, rings, spokes, rib, mats, parent, z0, hub, corner_rings=2, depth=0.006):
    """A moulded flat grille filling a square `half` m each way from (0, z0), in the plane y: `rings` round ribs out to just
    inside the square, `spokes` straight ribs from `hub` to the square's edge, and `corner_rings` more rings clipped to the
    square to fill its corners. Ribs are `rib` m wide and `depth` m deep."""
    bm = bmesh.new()
    flat = depth / rib
    r_max = half * 0.96
    for i in range(1, rings + 1):
        ring(bm, hub + (r_max - hub) * i / rings, y, rib, 0, seg=72, tube=4, z0=z0)
    for i in range(1, corner_rings + 1):
        r = r_max + (half * math.sqrt(2) - r_max) * i / (corner_rings + 1)
        pts = []
        for k in range(181):
            a = 2 * math.pi * k / 180
            p = (r * math.cos(a), y, z0 + r * math.sin(a))
            inside = abs(p[0]) < half and abs(p[2] - z0) < half
            if inside:
                pts.append(p)
            elif len(pts) > 1:
                wire(bm, pts, rib, 0, tube=4, flat=flat)
                pts = []
            else:
                pts = []
        if len(pts) > 1:
            wire(bm, pts, rib, 0, tube=4, flat=flat)
    for k in range(spokes):
        a = 2 * math.pi * (k + 0.5) / spokes
        c, s = math.cos(a), math.sin(a)
        reach = half / max(abs(c), abs(s))
        wire(bm, [(hub * c, y, z0 + hub * s), (reach * c, y, z0 + reach * s)], rib, 0, tube=4, flat=flat)
    bm.normal_update()
    return obj_from_bm(name, bm, mats, parent=parent)


def badge(name, radius, at, normal, parent, text="Air King", mats=None):
    """A round white cap with the maker's name across it in black, facing along `normal` (+y the front, -y the back)."""
    cap = mats[0]
    bm = bmesh.new()
    seg = 40
    n = Vector(normal)
    u = Vector((1, 0, 0))
    v = n.cross(u)
    c = Vector(at)
    rim = [bm.verts.new(c + radius * (math.cos(2 * math.pi * k / seg) * u + math.sin(2 * math.pi * k / seg) * v)) for k in range(seg)]
    top = [bm.verts.new(c + n * 0.008 + 0.92 * radius * (math.cos(2 * math.pi * k / seg) * u + math.sin(2 * math.pi * k / seg) * v)) for k in range(seg)]
    for k in range(seg):
        j = (k + 1) % seg
        bm.faces.new([rim[k], rim[j], top[j], top[k]])
    bm.faces.new(top if n.y > 0 else list(reversed(top)))
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = obj_from_bm(name, bm, [cap], parent=parent)
    face = c + n * 0.0084
    sign = 1 if n.y > 0 else -1
    w, h = radius * 1.35, radius * 0.34
    wordmark(f"{name}_word", text, w, h, BADGE, parent, lambda a, b: tuple(face + Vector((sign * -a * w, 0, b * h))))
    return ob


def face_with_hole(name, hb, hh, C, y, Rg, side, lip, mats, parent):
    """A window fan's front or back face in the plane y: the housing's rounded rectangle (half width hb, half height hh,
    corner C, its middle at height hh) closed round a round opening of radius Rg, the opening's edge raised `lip` m outward
    (`side` +1 the front, -1 the back) and turned in to meet the grille."""
    bm = bmesh.new()
    pts = []
    ref, _perimeter = kit.outline(hb - 0.02, hh - 0.02, max(0.005, C - 0.02), 0.02)
    for segm, t, _ in ref:
        (x, z), _n = kit.plan_point(hb - 0.02, hh - 0.02, max(0.005, C - 0.02), segm, t)
        pts.append((x, z))
    edge, mid, top, inner = [], [], [], []
    for x, z in pts:
        a = math.atan2(z, x)
        c, s_ = math.cos(a), math.sin(a)
        edge.append(bm.verts.new((x, y, hh + z)))
        mid.append(bm.verts.new(((Rg + 0.035) * c, y + side * lip / 3, hh + (Rg + 0.035) * s_)))
        top.append(bm.verts.new(((Rg + 0.004) * c, y + side * lip, hh + (Rg + 0.004) * s_)))
        inner.append(bm.verts.new((Rg * c, y - side * 0.004, hh + Rg * s_)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        for ra, rb in ((edge, mid), (mid, top), (top, inner)):
            q = [ra[i], ra[j], rb[j], rb[i]]
            bm.faces.new(q if side > 0 else list(reversed(q)))
    bm.normal_update()
    return obj_from_bm(name, bm, mats, parent=parent)


def box9723():
    """Air King 9723, 20" Commercial Grade Box Fan. "21.38"L x 6.38"W x 22.5"H" (543 x 162 x 572 mm, spec sheet): a box of
    light grey painted steel with rounded corners ("rounded corners", manual p. 3), white plastic grilles front and back,
    5 white polypropylene paddle blades 20" across (manual p. 3 parts list and description). The grilles' rib count, the badge
    cap's size, the knob's and the handle's places on the top are read off the maker's photos (estimates): a white cap about
    4.75" across with a black Air King badge on the front grille, a ribbed rotary knob in a well near the top's corner on the
    viewer's right, and a moulded bar handle in a recess beside it. The cord leaves low at the back."""
    W, D, H = 21.38 * IN, 6.38 * IN, 22.5 * IN
    hw, hd, hh = W / 2, D / 2, H / 2
    C = 0.045
    root = group("air-king-9723")
    steel = material("ak9723_steel", GREY_STEEL, 0.42, metal=0.35)
    white = material("ak9723_white", WHITE, 0.45)
    blade = material("ak9723_blade", 0xF4F4F0, 0.38)
    shadow = material("ak9723_inside", 0x6E7276, 0.6, metal=0.2)

    # The steel shell: a rounded square tube along the airflow, its lips turned in front and back to hold the grilles.
    prof = [(0.016, 0.0), (0.004, 0.0), (0.0, 0.004), (0.0, D - 0.004), (0.004, D), (0.016, D)]
    upright(loft("ak9723_shell", hw, hh, C, prof, [steel], parent=root, spacing=0.006), at=(0, -hd, hh))
    # Inside it, dark, so the gaps in the grilles read as depth.
    prof_in = [(0.016, 0.004), (0.016, D - 0.004)]
    upright(loft("ak9723_shell_inside", hw, hh, C, prof_in, [shadow], parent=root, spacing=0.01), at=(0, -hd, hh))

    # The grilles: a white square frame round a field of round ribs and spokes, the same front and back.
    inner = hw - 0.022
    for side, y in (("front", hd - 0.006), ("back", -hd + 0.006)):
        upright(loft(f"ak9723_{side}_frame", hw, hh, C, [(0.004, 0.0), (0.022, 0.0)], [white], parent=root, spacing=0.006),
                at=(0, y + (0.003 if side == "front" else -0.003), hh))
        square_grille(f"ak9723_{side}_grille", inner, y, 8, 24, 0.0035, [white], root, hh, 0.062, depth=0.007)
    # The front grille's centre cap with the badge; the motor's can behind the back grille's centre.
    badge("ak9723_badge", 0.06, (0, hd - 0.009, hh), (0, 1, 0), root, mats=[white])
    lathe("ak9723_motor", [(0.0, -0.074), (0.055, -0.074), (0.062, -0.066), (0.062, -0.03), (0.03, -0.02), (0.0, -0.02)], [shadow], parent=root, at=(0, 0, hh))

    # The rotor at the body's middle.
    rotor("fan-blades", 10 * IN, 5, 0.05, [blade, white], parent=root, pitch=24, chord=0.72, root=0.55, sweep=0.18, at=(0, 0.0, hh))

    # The top: a ribbed rotary knob in a round well near the corner on the viewer's right (Blender's -x), and the bar handle.
    well_x = -hw + 0.07
    lathe("ak9723_knob_well", [(0.024, H - 0.012), (0.024, H - 0.0005), (0.028, H - 0.0005), (0.028, H)], [shadow], parent=root, axis="z", at=(well_x, 0, 0))
    knob("ak9723_knob", (well_x, 0, H - 0.012), 0.019, 0.0118, [white], axis="z", parent=root)
    # The handle: a white bar over a dark recess, flush with the top.
    bm = bmesh.new()
    for x0, x1, z0, z1, y0, y1 in ((-0.09, 0.09, H - 0.0035, H - 0.0005, -0.012, 0.012),):
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for (x, y) in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([v[i] for i in f])
    obj_from_bm("ak9723_handle", bm, [white], smooth=False, parent=root)
    bm = bmesh.new()
    q = [bm.verts.new(p) for p in ((-0.1, -0.022, H + 0.0002), (0.1, -0.022, H + 0.0002), (0.1, 0.022, H + 0.0002), (-0.1, 0.022, H + 0.0002))]
    bm.faces.new(q)
    obj_from_bm("ak9723_handle_recess", bm, [shadow], smooth=False, parent=root)

    # The cord, white, out of the back low on the viewer's left, and along the floor.
    cord = material("ak9723_cord", 0xE9E9E4, 0.5)
    at = Vector((hw - 0.06, -hd, 0.035))
    pts = [at, at + Vector((0, -0.02, 0)), at + Vector((0, -0.04, -0.02)), at + Vector((0, -0.05, -0.031)), at + Vector((0.02, -0.12, -0.031)), at + Vector((0.05, -0.25, -0.031))]
    tube("ak9723_cord", [tuple(p) for p in pts], 0.0035, [cord], parent=root)
    return root


def pedestal(p):
    """An Air King oscillating pedestal fan, from its numbers `p` (pedestal9119, pedestal9126 below). Base, outer tube, height nut,
    inner tube, the neck and its collar, a white motor barrel with the speed dial on its back and the oscillation knob on its top,
    a powder-coated wire front grille with a round badge, a plastic back grille and the rotor between them."""
    root = group(p["id"])
    white = material(f"{p['id']}_white", WHITE, 0.42)
    pole_m = material(f"{p['id']}_pole", 0xE8E9E6, 0.3, metal=0.0)
    wire_m = material(f"{p['id']}_wire", 0xDCDDDA, 0.35, metal=0.4)
    blade = material(f"{p['id']}_blade", p["blade_colour"], 0.3)
    grey = material(f"{p['id']}_grey", 0x9EA2A5, 0.5)

    R = p["base"] / 2
    # The base: a shallow domed white disc on the floor, a boss in its middle round the outer tube.
    base = group("fan-base", parent=root)
    lathe("pf_base_disc", [(0.0, 0.0), (R - 0.004, 0.0), (R, 0.004), (R - 0.006, 0.016), (R * 0.75, 0.034), (R * 0.32, 0.046), (0.05, 0.052), (0.0, 0.053)],
          [white], parent=base, axis="z", seg=72)
    lathe("pf_base_boss", [(0.045, 0.045), (0.04, 0.07), (p["outer"] + 0.004, 0.08), (0.0, 0.08)], [white], parent=base, axis="z")
    T = p["outer_top"]
    lathe("pf_outer_tube", [(p["outer"], 0.075), (p["outer"], T - 0.03), (0.0, T - 0.03)], [pole_m], parent=base, axis="z", seg=24)
    # The height nut: ribbed, round the top of the outer tube.
    nut = bmesh.new()
    seg = 48
    rings_ = []
    for z, r in ((T - 0.034, p["outer"] + 0.003), (T - 0.03, p["outer"] + 0.009), (T - 0.004, p["outer"] + 0.009), (T, p["outer"] + 0.004), (T, p["inner"] + 0.0015)):
        rings_.append([nut.verts.new(((r * (1 - 0.08 * (k % 2 and 0.0003 < z - (T - 0.03) < 0.026))) * math.cos(2 * math.pi * k / seg),
                                       (r * (1 - 0.08 * (k % 2 and 0.0003 < z - (T - 0.03) < 0.026))) * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)])
    for a, b in zip(rings_, rings_[1:]):
        for k in range(seg):
            nut.faces.new([a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]])
    nut.normal_update()
    bmesh.ops.recalc_face_normals(nut, faces=nut.faces)
    obj_from_bm("pf_height_nut", nut, [white], parent=base)

    h0 = p["show_height"]
    drop = p["drop"]
    # The inner tube, its origin at its top.
    pole = group("fan-pole", parent=root, at=(0, 0, h0 - drop))
    lathe("pf_inner_tube", [(0.0, 0.0), (p["inner"], 0.0), (p["inner"], -p["inner_length"]), (0.0, -p["inner_length"])], [pole_m], parent=pole, axis="z", seg=20)

    # The head, its origin the point it turns about: on the rotor's axis, `pivot_back` behind the blades.
    head = group("fan-head", parent=root, at=(0, 0, h0))
    head["pole"] = drop
    Rb = p["diameter"] / 2
    yb = p["pivot_back"]
    rotor("fan-blades", Rb, p["blades"], p["hub"], [blade, white], parent=head, pitch=p["pitch"], chord=p["chord"], root=p["root"], sweep=p["sweep"], at=(0, yb, 0))
    Rg = Rb + 0.018
    # The grilles: the front's wire dome with a thicker rim, the back's plastic dome, clipped together at the rim.
    round_grille("pf_front_grille", Rg, yb, p["front_bulge"], p["front_rings"], p["front_spokes"], 0.0022, [wire_m], parent=head, hub=0.045, rim=0.0075)
    round_grille("pf_back_grille", Rg, yb, p["back_bulge"], 5, 28, 0.004, [white], parent=head, side=-1, rim=0.009, hub=p["motor"] + 0.008)
    badge("pf_badge", 0.045, (0, yb + p["front_bulge"] - 0.004, 0), (0, 1, 0), head, mats=[white])
    # The motor barrel through the back grille's middle, round on the axis, its back end domed, the speed dial on it.
    m = p["motor"]
    ym = yb - 0.03
    lathe("pf_motor", [(0.0, ym), (m, ym), (m, ym - 0.10), (m * 0.92, ym - 0.13), (m * 0.6, ym - 0.15), (0.0, ym - 0.155)], [white], parent=head)
    knob("pf_speed_dial", (0, ym - 0.153, 0), 0.022, 0.016, [white], axis="-y", parent=head)
    # The oscillation knob, a short post on top of the barrel near its back.
    lathe("pf_osc_knob", [(0.0, m - 0.004), (0.009, m - 0.004), (0.009, m + 0.022), (0.012, m + 0.024), (0.012, m + 0.03), (0.0, m + 0.031)], [grey], parent=head, axis="z",
          at=(0, ym - 0.11, 0))
    # The neck under the barrel's middle, down to the collar that sits on the inner tube: it turns with the sweep, not the tilt.
    yoke = group("fan-yoke", parent=head)
    lathe("pf_neck", [(0.0, -m + 0.01), (0.024, -m + 0.01), (0.02, -m - 0.01), (0.018, -drop + 0.03), (0.0, -drop + 0.03)], [white], parent=yoke, axis="z")
    lathe("pf_collar", [(0.0, -drop + 0.035), (0.026, -drop + 0.035), (0.026, -drop - 0.012), (p["inner"] + 0.001, -drop - 0.012)], [white], parent=yoke, axis="z")
    return root


# 9119, 18" (spec sheet): base 20.25" across, telescoping 37" to 53.75" overall. Five slim blades with a grey tint, as the maker's
# photo and the sheet's drawing show (the manual's text says three paddles). Tube sizes, the nut's height, the motor and where the
# head pivots are estimates from the photos.
PEDESTAL_9119 = dict(id="air-king-9119", base=20.25 * IN, diameter=18 * IN, blades=5, blade_colour=0xC9CDD0, hub=0.04, pitch=26, chord=0.62, root=0.42, sweep=0.45,
                     outer=0.0145, inner=0.0115, outer_top=0.50, inner_length=0.52, drop=0.13, pivot_back=0.075, front_bulge=0.05, back_bulge=0.06,
                     front_rings=10, front_spokes=56, motor=0.068, show_height=(45.4 - 20.25 / 2) * IN)
# 9126, 16": base 18" across, 36" to 52". Three wide white paddles with a round white badge on the hub (manual p. 1; the photo).
PEDESTAL_9126 = dict(id="air-king-9126", base=18 * IN, diameter=16 * IN, blades=3, blade_colour=0xF2F2EE, hub=0.038, pitch=28, chord=0.78, root=0.5, sweep=0.3,
                     outer=0.0135, inner=0.0105, outer_top=0.49, inner_length=0.53, drop=0.12, pivot_back=0.07, front_bulge=0.045, back_bulge=0.055,
                     front_rings=12, front_spokes=48, motor=0.064, show_height=(44 - 18 / 2) * IN)


def window9155():
    """Air King 9155, 16" window fan. "26.5"L (to 34.5") x 8.25"W x 22"H" (673 x 210 x 559 mm, spec sheet): a white high-impact
    styrene housing whose front shroud bulges round a circular metal grille about 17" across, a close criss-cross mesh of wires
    over rings (the maker's photo); three white ABS blades 16" across (manual p. 1); one rotary switch on the motor cover in the
    grille's middle, which sets the direction and the speed (manual p. 3). The side panels slide out of the ends of the housing
    to reach 34.5" (manual p. 3); they are drawn slid in. The back is the manual's exploded view (p. 4): a dished rear grille of
    close radial wires round a plate a third of its width, and the motor mounted behind that plate."""
    W, D, H = 26.5 * IN, 8.25 * IN, 22 * IN
    hw, hd, hh = W / 2, D / 2, H / 2
    root = group("air-king-9155")
    white = material("ak9155_white", WHITE, 0.4)
    panel = material("ak9155_panel", 0xE6E6E1, 0.5)
    wire_m = material("ak9155_wire", 0xE2E3DF, 0.35, metal=0.4)
    blade = material("ak9155_blade", 0xF4F4F0, 0.35)
    shadow = material("ak9155_inside", 0x393B3E, 0.7)
    hb = hw - 0.012  # the housing, inside the side panels
    C = 0.03
    # The housing: a rounded box, its front face 4 cm behind the printed depth, which the shroud's lip, the grille's dome and the
    # switch on the motor cover stand out into.
    S = 0.04
    prof = [(0.02, 0.0), (0.004, 0.0), (0.0, 0.004), (0.0, D - S - 0.026), (0.006, D - S - 0.008), (0.02, D - S)]
    upright(loft("ak9155_housing", hb, hh, C, prof, [white], parent=root, spacing=0.006), at=(0, -hd, hh))
    Rg = 8.6 * IN
    face_with_hole("ak9155_shroud", hb, hh, C, hd - S, Rg, 1, 0.012, [white], root)
    face_with_hole("ak9155_back_plate", hb, hh, C, -hd, Rg, -1, 0.0, [white], root)
    # Dark inside the housing, behind the grille.
    upright(loft("ak9155_inside", hb, hh, C, [(0.022, 0.006), (0.022, D - S - 0.002)], [shadow], parent=root, spacing=0.012), at=(0, -hd, hh))

    # The front grille: rings, and wires spiralling both ways across them, a close diamond mesh.
    bm = bmesh.new()
    yg = hd - S + 0.002
    for i in range(1, 13):
        ring(bm, Rg * i / 12, yg + 0.008 * (1 - (i / 12) ** 2), 0.0018, 0, seg=72, tube=5, z0=hh)
    for sense in (1, -1):
        for k in range(30):
            a0 = 2 * math.pi * k / 30
            pts = []
            for i in range(13):
                r = 0.055 + (Rg - 0.055) * i / 12
                a = a0 + sense * 1.1 * (r - 0.055) / Rg
                pts.append((r * math.cos(a), yg + 0.008 * (1 - (r / Rg) ** 2) - 0.0018, hh + r * math.sin(a)))
            wire(bm, pts, 0.0016, 0, tube=4)
    bm.normal_update()
    obj_from_bm("ak9155_front_grille", bm, [wire_m], parent=root)
    # The motor cover in its middle, with the switch's dial ring round a small cap.
    lathe("ak9155_motor_cover", [(0.0, yg + 0.025), (0.035, yg + 0.024), (0.052, yg + 0.016), (0.056, yg + 0.004), (0.056, yg - 0.03)], [white], parent=root, at=(0, 0, hh))
    knob("ak9155_switch", (0, yg + 0.024, hh), 0.03, 0.012, [white], axis="y", grip=16, parent=root)
    # The back, as the manual's exploded view draws it (p. 4): a rear grille of close radial wires and a few rings, dished in toward
    # the blades from its rim to a plate a third of its width, and the motor's can mounted behind the plate, inside the housing.
    yr, dish, Rp = -hd + 0.012, 0.03, Rg / 3
    round_grille("ak9155_back_grille", Rg, yr, dish, 4, 96, 0.0016, [wire_m], parent=root, centre=(0.0, hh), rim=0.005, hub=Rp)
    yp = yr + dish
    lathe("ak9155_motor_plate", [(0.0, yp + 0.002), (Rp - 0.006, yp + 0.002), (Rp, yp - 0.002), (Rp - 0.004, yp - 0.005), (0.0, yp - 0.005)], [white], parent=root, at=(0, 0, hh))
    motor = material("ak9155_motor", 0x2E3033, 0.6, metal=0.3)
    lathe("ak9155_motor", [(0.0, yp - 0.005), (0.05, yp - 0.005), (0.05, yp - 0.02), (0.047, yp - 0.024), (0.047, -hd + 0.018), (0.04, -hd + 0.008), (0.0, -hd + 0.006)],
          [white, motor], parent=root, at=(0, 0, hh), mat_of=lambda i: 1 if i == 1 else 0)
    # The rotor, at the body's middle.
    rotor("fan-blades", 8 * IN, 3, 0.045, [blade, white], parent=root, pitch=28, chord=0.75, root=0.5, sweep=0.35, at=(0, 0.0, hh))

    # The side panels, slid in: a thin plate at each end, a little lower than the housing, with the slot for the trim screw.
    for sx in (-1, 1):
        bm = bmesh.new()
        x0, x1 = sx * hb, sx * hw
        z0, z1 = 0.02, H - 0.02
        y0, y1 = -hd + 0.03, hd - 0.03
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for (x, y) in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([v[i] for i in f])
        bm.normal_update()
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        obj_from_bm(f"ak9155_panel_{'right' if sx > 0 else 'left'}", bm, [panel], smooth=False, parent=root)
        bm = bmesh.new()
        xs = x1 + sx * 0.0003
        q = [(xs, -0.006, H - 0.09), (xs, 0.006, H - 0.09), (xs, 0.006, H - 0.04), (xs, -0.006, H - 0.04)]
        bm.faces.new([bm.verts.new(p) for p in (q if sx > 0 else list(reversed(q)))])
        obj_from_bm(f"ak9155_slot_{'right' if sx > 0 else 'left'}", bm, [shadow], smooth=False, parent=root)

    # The cord, white, out of the back on the viewer's left.
    cord = material("ak9155_cord", 0xE9E9E4, 0.5)
    at = Vector((hb - 0.05, -hd, 0.06))
    pts = [at, at + Vector((0, -0.02, 0)), at + Vector((0, -0.035, -0.03)), at + Vector((0, -0.04, -0.056)), at + Vector((0.03, -0.1, -0.056)), at + Vector((0.06, -0.22, -0.056))]
    tube("ak9155_cord", [tuple(p) for p in pts], 0.0035, [cord], parent=root)
    return root


MODELS = {
    "air-king-9723": box9723,
    "air-king-9119": lambda: pedestal(PEDESTAL_9119),
    "air-king-9126": lambda: pedestal(PEDESTAL_9126),
    "air-king-9155": window9155,
}
