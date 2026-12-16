"""Helpers for the device models (issue #96): materials the glTF exporter understands, lofted bodies, texture
generators and the export. Run inside Blender (bpy, bmesh, numpy). Blender's axes: x to the device's right, y toward its
FRONT, z up, metres, origin at the middle of its footprint on the floor. The glTF exporter turns Blender's +y into glTF's
-z, so the front comes out facing -z, which is the way the airflow scene's devices face (`devices/openings.ts`)."""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector

TEX = None  # set by build.py: where generated textures are written


def lin(hex_):
    """sRGB hex to linear RGBA."""
    out = []
    for k in (16, 8, 0):
        c = ((hex_ >> k) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def srgb(arr):
    return np.where(arr <= 0.0031308, arr * 12.92, 1.055 * np.clip(arr, 0, None) ** (1 / 2.4) - 0.055)


def save_image(name, arr, non_color=False):
    """arr: float HxWx3 or HxWx4 in 0..1, row 0 at the TOP, colour in linear light (stored as sRGB unless non_color)."""
    arr = np.asarray(arr, np.float32)
    h, w = arr.shape[:2]
    if not non_color:
        arr = np.concatenate([srgb(np.clip(arr[..., :3], 0, 1)), arr[..., 3:]], axis=2).astype(np.float32)
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).astype(np.float32).ravel())
    path = os.path.join(TEX, f"{name}.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return load_image(path, non_color)


def load_image(path, non_color=False):
    img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def normal_from_height(hgt, strength):
    """Tangent-space OpenGL normal map from a height field (row 0 at the top)."""
    gy, gx = np.gradient(hgt.astype(np.float32))
    nx, ny, nz = -gx * strength, gy * strength, np.ones_like(hgt)
    n = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / n * 0.5 + 0.5, ny / n * 0.5 + 0.5, nz / n * 0.5 + 0.5], axis=2).astype(np.float32)


def material(name, color=0xFFFFFF, rough=0.5, metal=0.0, base=None, normal=None, normal_strength=1.0, emit=None,
             emit_strength=1.0, mask=False, clearcoat=0.0):
    """A Principled material built only from nodes the glTF exporter writes: base colour (or map, with an alpha mask),
    normal map, emission (colour or map, with KHR_materials_emissive_strength) and clearcoat."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = lin(color)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if clearcoat:
        bsdf.inputs["Coat Weight"].default_value = clearcoat
        bsdf.inputs["Coat Roughness"].default_value = 0.05
    m.use_backface_culling = False

    def tex(img):
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        return node

    if base is not None:
        t = tex(base)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if mask:
            rnd = nt.nodes.new("ShaderNodeMath")
            rnd.operation = "ROUND"
            nt.links.new(t.outputs["Alpha"], rnd.inputs[0])
            nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
    if normal is not None:
        t = tex(normal)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if emit is not None:
        if isinstance(emit, int):
            bsdf.inputs["Emission Color"].default_value = lin(emit)
        else:
            nt.links.new(tex(emit).outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m


def group(name, parent=None, at=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location = at
    bpy.context.scene.collection.objects.link(e)
    if parent:
        e.parent = parent
    return e


def obj_from_bm(name, bm, mats, smooth=True, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = smooth
    if parent:
        ob.parent = parent
    return ob


def plan_point(hw, hd, corner, seg, t):
    """A point on a rounded rectangle in plan (half width hw along x, half depth hd along y, corner radius) and its outward
    normal: `seg` 0 to 8 runs counter-clockwise seen from above from the back's middle (-y), straights at even numbers and
    corners at odd, `t` 0 to 1 along it. A corner as big as both halves makes a circle."""
    corner = max(0.0, min(corner, hw, hd))
    fx, fy = hw - corner, hd - corner
    if seg % 2 == 1:
        cx, cy, a0 = ((fx, -fy, -90), (fx, fy, 0), (-fx, fy, 90), (-fx, -fy, 180))[seg // 2]
        a = math.radians(a0) + math.pi / 2 * t
        return (cx + corner * math.cos(a), cy + corner * math.sin(a)), (math.cos(a), math.sin(a))
    p0, p1, n = (((0, -hd), (fx, -hd), (0, -1)), ((hw, -fy), (hw, fy), (1, 0)), ((fx, hd), (-fx, hd), (0, 1)),
                 ((-hw, fy), (-hw, -fy), (-1, 0)), ((-fx, -hd), (0, -hd), (0, -1)))[seg // 2]
    return (p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t), n


def outline(hw, hd, corner, spacing=0.004):
    """Where the points of a lofted ring go round the plan: [(seg, t, arc length)] and the perimeter (see plan_point)."""
    corner = min(corner, hw, hd)
    fx, fy = hw - corner, hd - corner
    lengths = [fx, corner * math.pi / 2, 2 * fy, corner * math.pi / 2, 2 * fx, corner * math.pi / 2, 2 * fy, corner * math.pi / 2, fx]
    out, s = [], 0.0
    for seg, length in enumerate(lengths):
        if length < 1e-9:
            continue
        k = max(2 if seg % 2 else 1, math.ceil(length / spacing))
        for i in range(k):
            out.append((seg, i / k, s + length * i / k))
        s += length
    return out, s


def loft(name, hw, hd, corner, prof, mats, mat_of=None, v_of=None, u_repeat=None, sharp=(), parent=None, spacing=0.004, cap_bottom=False):
    """A body swept round a rounded-rectangle plan: prof is [(inset, z)] from bottom to top, each ring the plan inset by
    `inset`. Segment k of the profile takes material mat_of(k). UV: u is arc length round the plan (in units of
    `u_repeat[k]` repeats of the whole round if given, else metres), v is v_of(k, z) if given, else z in metres."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rings = []
    ref, perimeter = outline(hw, hd, corner, spacing)
    for inset, z in prof:
        if inset >= min(hw, hd) - 1e-7:
            rings.append([bm.verts.new((0, 0, z))] * len(ref))
            continue
        # Every ring has the reference's points, at the same place along each straight and corner.
        rings.append([bm.verts.new((*plan_point(hw - inset, hd - inset, corner - inset, seg, t)[0], z)) for seg, t, _ in ref])
    n = len(ref)
    for k in range(len(prof) - 1):
        for i in range(n):
            j = (i + 1) % n
            a, b, c, d = rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]
            verts = [a, b, c, d]
            if a is b:
                verts = [a, c, d]
            elif c is d:
                verts = [a, b, c]
            f = bm.faces.new(verts)
            f.material_index = mat_of(k) if mat_of else 0
            s0 = ref[i][2]
            s1 = ref[j][2] if j else perimeter
            scale = (u_repeat[k] / perimeter) if u_repeat and k in u_repeat else 1.0
            for loop in f.loops:
                v = loop.vert
                col = 0 if v in (a, d) else 1
                row = k if v in (a, b) else k + 1
                u = (s0 if col == 0 else s1) * scale
                z = prof[row][1]
                loop[uv].uv = (u, v_of(k, z) if v_of else z)
    if cap_bottom:
        f = bm.faces.new(list(reversed(rings[0])))
        f.material_index = mat_of(0) if mat_of else 0
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for k in sharp:
        ring = set(rings[k])
        for e in bm.edges:
            if e.verts[0] in ring and e.verts[1] in ring:
                e.smooth = False
    ob = obj_from_bm(name, bm, mats, parent=parent)
    return ob


def arc(cx, cz, rad, a0, a1, n):
    """Points (r, z) on an arc in a profile, degrees."""
    return [(cx + rad * math.cos(math.radians(a0 + (a1 - a0) * t / n)), cz + rad * math.sin(math.radians(a0 + (a1 - a0) * t / n))) for t in range(n + 1)]


def disc(name, radius, z, mats, seg=64, parent=None, uv_flip=True, dome=0.0, rings=1):
    """A flat (or slightly domed) disc facing up, its UV planar so the image's top is the device's back (-y) and its
    left the device's right (+x): read upright by someone at the front looking down."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    centre = bm.verts.new((0, 0, z + dome))
    prev = None
    for k in range(1, rings + 1):
        rr = radius * k / rings
        zz = z + dome * (1 - (k / rings) ** 2)
        ring = [bm.verts.new((rr * math.cos(2 * math.pi * i / seg), rr * math.sin(2 * math.pi * i / seg), zz)) for i in range(seg)]
        for i in range(seg):
            j = (i + 1) % seg
            f = bm.faces.new([centre, ring[i], ring[j]] if prev is None else [prev[i], ring[i], ring[j], prev[j]])
            for loop in f.loops:
                co = loop.vert.co
                loop[uv].uv = (0.5 - co.x / (2 * radius), 0.5 - co.y / (2 * radius)) if uv_flip else (0.5 + co.x / (2 * radius), 0.5 + co.y / (2 * radius))
        prev = ring
    bm.normal_update()
    return obj_from_bm(name, bm, mats, parent=parent)


def lathe(name, prof, mats, parent=None, seg=48, axis="y", mat_of=None, at=(0.0, 0.0, 0.0)):
    """A round body turned about `axis` through `at`: prof is [(radius, distance along the axis)], in order."""
    bm = bmesh.new()
    ax = {"y": Vector((0, 1, 0)), "z": Vector((0, 0, 1))}[axis]
    u = Vector((1, 0, 0))
    v = ax.cross(u)
    base = Vector(at)
    rings = []
    for r, d in prof:
        if r < 1e-7:
            rings.append([bm.verts.new(base + ax * d)] * seg)
        else:
            rings.append([bm.verts.new(base + ax * d + r * (math.cos(2 * math.pi * k / seg) * u + math.sin(2 * math.pi * k / seg) * v)) for k in range(seg)])
    for i in range(len(prof) - 1):
        for k in range(seg):
            j = (k + 1) % seg
            q = [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]]
            if q[0] is q[1]:
                q = [q[0], q[2], q[3]]
            elif q[2] is q[3]:
                q = [q[0], q[1], q[2]]
            bm.faces.new(q).material_index = mat_of(i) if mat_of else 0
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mats, parent=parent)


def plate(name, corners_uv, mats, parent=None):
    """A flat quad: [(x, y, z), (u, v)] x 4, counter-clockwise seen from where it faces."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    vs = [bm.verts.new(p) for p, _ in corners_uv]
    f = bm.faces.new(vs)
    for loop, (_, t) in zip(f.loops, corners_uv):
        loop[uv].uv = t
    bm.normal_update()
    return obj_from_bm(name, bm, mats, smooth=False, parent=parent)


def tube(name, points, radius, mats, seg=10, parent=None):
    """A round tube along a polyline of points (x, y, z), capped: a power cord."""
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(points):
        p = Vector(p)
        t = (Vector(points[min(i + 1, len(points) - 1)]) - Vector(points[max(i - 1, 0)])).normalized()
        a = t.orthogonal().normalized()
        b = t.cross(a)
        rings.append([bm.verts.new(p + radius * (math.cos(2 * math.pi * k / seg) * a + math.sin(2 * math.pi * k / seg) * b)) for k in range(seg)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new([r0[k], r0[j], r1[j], r1[k]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mats, parent=parent)


def holes(width, height, pitch_x, pitch_y, radius, stagger=True, fade=None):
    """A field of round holes, 1 inside a hole and 0 outside, antialiased, row 0 at the top. Sizes in pixels. `fade`
    maps a row's centre (pixels from the top) to the share of the full radius its holes have."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32) + 0.5
    row = np.floor(yy / pitch_y)
    shift = (row % 2) * 0.5 * pitch_x if stagger else 0
    cx = (np.floor((xx - shift) / pitch_x) + 0.5) * pitch_x + shift
    cy = (row + 0.5) * pitch_y
    r = radius * (fade(cy) if fade else 1.0)
    return np.clip(r - np.hypot(xx - cx, yy - cy) + 0.5, 0, 1)


def descendants(root):
    out, stack = [], [root]
    while stack:
        o = stack.pop()
        out.append(o)
        stack.extend(o.children)
    return out


def tris(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    n = 0
    for o in objs:
        if o.type != "MESH":
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        n += len(me.loop_triangles)
        ev.to_mesh_clear()
    return n


def export(root, path):
    """The model as a GLB: WebP textures, meshopt-compressed geometry. Returns (bytes, triangles)."""
    bpy.ops.object.select_all(action="DESELECT")
    objs = descendants(root)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_tangents=False,
        export_image_format="WEBP",
        export_image_quality=88,
        export_meshopt_compression_enable=True,
        export_yup=True,
        export_extras=True,
    )
    return os.path.getsize(path), tris(objs)


def top_face(name, hw, hd, corner, z, mats, parent=None, spacing=0.004):
    """A flat rounded rectangle facing up at height z, its UV planar over it so the image's top is the device's back (-y)
    and its left the device's right (+x), as `disc` maps a round one."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    ref, _ = outline(hw, hd, corner, spacing)
    centre = bm.verts.new((0, 0, z))
    ring = [bm.verts.new((*plan_point(hw, hd, corner, seg, t)[0], z)) for seg, t, _ in ref]
    for i in range(len(ring)):
        f = bm.faces.new([centre, ring[i], ring[(i + 1) % len(ring)]])
        for loop in f.loops:
            co = loop.vert.co
            loop[uv].uv = (0.5 - co.x / (2 * hw), 0.5 - co.y / (2 * hd))
    bm.normal_update()
    return obj_from_bm(name, bm, mats, smooth=False, parent=parent)


def side_band(name, hw, hd, corner, s0, s1, z0, z1, mats, proud=0.0004, parent=None, spacing=0.003, round_top=0.0):
    """A strip of the body's side from arc length s0 to s1 round the plan (as `outline` measures it, from the back's
    middle counter-clockwise seen from above) and from z0 to z1, standing `proud` out of it: trim, or a printed band.
    With `round_top`, its top end is rounded over that height. UV: u along it, v up it, in metres."""
    ref, perimeter = outline(hw, hd, corner, spacing / 4)
    pts = [r for r in ref if s0 <= r[2] <= s1]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rows = 1 if not round_top else 8
    cols = []
    for seg, t, s in pts[:: max(1, len(pts) // max(1, math.ceil((s1 - s0) / spacing)))] + [pts[-1]]:
        (x, y), (nx, ny) = plan_point(hw, hd, corner, seg, t)
        f = (s - s0) / max(s1 - s0, 1e-9)
        top = z1
        if round_top:
            # The top end is a half circle across the strip's width.
            w = s1 - s0
            top = z1 - round_top + math.sqrt(max(0.0, 1 - (2 * f - 1) ** 2)) * round_top if w > 0 else z1
        col = [bm.verts.new((x + nx * proud, y + ny * proud, z0 + (top - z0) * r / rows)) for r in range(rows + 1)]
        cols.append((col, s))
    for (c0, sa), (c1, sb) in zip(cols, cols[1:]):
        if sa == sb:
            continue
        for r in range(rows):
            f = bm.faces.new([c0[r], c1[r], c1[r + 1], c0[r + 1]])
            for loop in f.loops:
                co = loop.vert.co
                loop[uv].uv = ((sa if loop.vert in c0 else sb), co.z)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, mats, parent=parent)
