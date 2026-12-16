"""Parts every fan model is made of (issue #96): the rotor, wire and moulded grilles, knobs. Blender's axes as in kit.py:
x to the fan's right, y toward its FRONT (the way it blows), z up. A rotor's axis is y. The glTF exporter turns y into -z, and
the airflow scene turns `fan-blades` about its own glTF z, the airflow, clockwise seen from the front
(`scene/deviceMeshes.ts`): in Blender that is about -y, so a blade's edge that leads is at its larger angle from +x toward +z,
and its trailing edge stands forward of it, which throws the air out of the front."""
import math

import bmesh
from mathutils import Vector

import kit


def rotor(name, radius, count, hub, mats, parent=None, pitch=28.0, chord=0.55, sweep=0.35, root=0.45, at=(0, 0, 0)):
    """`count` blades from `hub` m out to `radius` m exactly, as an object named `name` whose origin is the rotor's centre,
    `at` in its parent's frame. Each blade is a thin twisted paddle: `pitch` degrees at its root, easing to two thirds of that at
    its tip; `chord` is its widest share of the circle's sector between blades, `root` its share at the hub; `sweep` is how far
    its tip trails, radians. Material 0 is the blades, 1 the spinner over the hub."""
    bm = bmesh.new()
    stations = 14
    across = 7
    sector = 2 * math.pi / count
    for k in range(count):
        a0 = sector * k
        grid = []
        for i in range(stations + 1):
            s = i / stations
            r = hub * 0.92 + (radius - hub * 0.92) * s
            # The paddle's outline: widest past mid-span, rounded at the tip, where it narrows to a point at exactly `radius`.
            width = root + (chord - root) * math.sin(min(1.0, s / 0.65) * math.pi / 2)
            if s > 0.78:
                width *= math.sqrt(max(0.0, 1 - ((s - 0.78) / 0.22) ** 2))
            half = 0.5 * width * sector
            centre = a0 - sweep * s * s
            twist = math.radians(pitch * (1 - s / 3))
            row = []
            for j in range(across + 1):
                t = j / across * 2 - 1  # -1 at the trailing edge, +1 at the leading one
                theta = centre + t * half
                rr = r if i < stations else radius
                # The trailing edge stands forward (+y) of the leading one by the pitch over the arc between them.
                y = -t * half * rr * math.tan(twist) * 0.5
                # A slight camber, the middle of the chord a little forward.
                y += (1 - t * t) * 0.06 * half * rr
                row.append(bm.verts.new((rr * math.cos(theta), y, rr * math.sin(theta))))
            grid.append(row)
        for i in range(stations):
            for j in range(across):
                bm.faces.new([grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]).material_index = 0
    # The spinner: a shallow dome over the hub, in front of the blades.
    seg = 40
    rings = []
    for i in range(6):
        u = i / 5
        rr = hub * math.cos(u * math.pi / 2 * 0.92)
        y = 0.25 * hub * math.sin(u * math.pi / 2) + hub * 0.08
        rings.append([bm.verts.new((rr * math.cos(2 * math.pi * k / seg), y, rr * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new([r0[k], r0[(k + 1) % seg], r1[(k + 1) % seg], r1[k]]).material_index = 1
    bm.faces.new(rings[-1]).material_index = 1
    # Its back: a short drum to the blades' roots.
    back = [bm.verts.new((hub * math.cos(2 * math.pi * k / seg), -hub * 0.35, hub * math.sin(2 * math.pi * k / seg))) for k in range(seg)]
    for k in range(seg):
        bm.faces.new([back[k], back[(k + 1) % seg], rings[0][(k + 1) % seg], rings[0][k]]).material_index = 1
    bm.normal_update()
    ob = kit.obj_from_bm(name, bm, mats, parent=parent)
    ob.location = at
    return ob


def ring(bm, radius, y, wire, mat, seg=96, tube=6, z0=0.0, x0=0.0):
    """A closed wire circle of `radius` in the plane y, round (x0, z0), its wire `wire` m thick, into `bm`."""
    loops = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        c = Vector((x0 + radius * math.cos(a), y, z0 + radius * math.sin(a)))
        out = Vector((math.cos(a), 0, math.sin(a)))
        up = Vector((0, 1, 0))
        loops.append([bm.verts.new(c + wire / 2 * (math.cos(2 * math.pi * j / tube) * out + math.sin(2 * math.pi * j / tube) * up)) for j in range(tube)])
    for k in range(seg):
        l0, l1 = loops[k], loops[(k + 1) % seg]
        for j in range(tube):
            bm.faces.new([l0[j], l0[(j + 1) % tube], l1[(j + 1) % tube], l1[j]]).material_index = mat


def wire(bm, points, thick, mat, tube=6, flat=None):
    """An open wire along `points` into `bm`, `thick` m across. `flat`, a share, makes it a flat strip that much as deep as it
    is wide (a moulded rib), its depth along y."""
    rings = []
    for i, p in enumerate(points):
        p = Vector(p)
        t = (Vector(points[min(i + 1, len(points) - 1)]) - Vector(points[max(i - 1, 0)])).normalized()
        a = t.cross(Vector((0, 1, 0)))
        if a.length < 1e-6:
            a = t.orthogonal()
        a.normalize()
        b = t.cross(a).normalized()
        sa = thick / 2
        sb = thick / 2 * (flat if flat else 1)
        rings.append([bm.verts.new(p + sa * math.cos(2 * math.pi * k / tube) * a + sb * math.sin(2 * math.pi * k / tube) * b) for k in range(tube)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(tube):
            bm.faces.new([r0[k], r0[(k + 1) % tube], r1[(k + 1) % tube], r1[k]]).material_index = mat


def dome_y(r, radius, y0, bulge):
    """How far forward a grille that bulges `bulge` m at its centre stands at `r` from its axis, its rim at y0."""
    u = min(1.0, r / radius)
    return y0 + bulge * (1 - u ** 4)


def round_grille(name, radius, y0, bulge, rings, spokes, wire_d, mats, parent=None, hub=0.0, rim=None, side=1, centre=(0.0, 0.0)):
    """A round wire grille: `rings` concentric circles out to `radius` and `spokes` radial wires from `hub` (or the middle) to
    the rim, bulging `bulge` m toward `side` (+1 the front, -1 the back) from its rim at y0, round (x, z) = `centre`. `rim` is a
    thicker outer hoop's wire. Material 0 throughout."""
    bm = bmesh.new()
    x0, z0 = centre
    for i in range(1, rings + 1):
        r = radius * i / rings
        ring(bm, r, dome_y(r, radius, y0, side * bulge), wire_d, 0, seg=max(24, int(96 * r / radius)), x0=x0, z0=z0)
    if rim:
        ring(bm, radius, y0, rim, 0, seg=96, x0=x0, z0=z0)
    r_in = hub or radius / rings
    for k in range(spokes):
        a = 2 * math.pi * (k + 0.5) / spokes
        pts = []
        for i in range(9):
            r = r_in + (radius - r_in) * i / 8
            pts.append((x0 + r * math.cos(a), dome_y(r, radius, y0, side * bulge), z0 + r * math.sin(a)))
        wire(bm, pts, wire_d, 0, tube=5)
    bm.normal_update()
    return kit.obj_from_bm(name, bm, mats, parent=parent)


def knob(name, at, radius, depth, mats, axis="z", grip=12, parent=None):
    """A ribbed rotary knob standing `depth` m out along `axis` ("x", "y" or "z", or "-x" and so on) from `at`, with a pointer
    ridge. Material 0."""
    bm = bmesh.new()
    seg = grip * 4
    ax = {"x": Vector((1, 0, 0)), "y": Vector((0, 1, 0)), "z": Vector((0, 0, 1))}[axis[-1]] * (-1 if axis.startswith("-") else 1)
    u = ax.orthogonal().normalized()
    v = ax.cross(u).normalized()
    base = Vector(at)
    loops = []
    for h, scale in ((0.0, 1.0), (depth * 0.85, 1.0), (depth, 0.82)):
        loop = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            rr = radius * scale * (1 - 0.06 * (k % 4 in (1, 2)))
            loop.append(bm.verts.new(base + ax * h + rr * (math.cos(a) * u + math.sin(a) * v)))
        loops.append(loop)
    for l0, l1 in zip(loops, loops[1:]):
        for k in range(seg):
            bm.faces.new([l0[k], l0[(k + 1) % seg], l1[(k + 1) % seg], l1[k]]).material_index = 0
    bm.faces.new(loops[-1]).material_index = 0
    # The pointer: a raised bar across the top face.
    top = base + ax * (depth + 0.0012)
    w, l = radius * 0.12, radius * 0.75
    q = [top + w * v + l * u, top - w * v + l * u, top - w * v, top + w * v]
    bm.faces.new([bm.verts.new(p) for p in q]).material_index = 0
    bm.normal_update()
    return kit.obj_from_bm(name, bm, mats, parent=parent)
