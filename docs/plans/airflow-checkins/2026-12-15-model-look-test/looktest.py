"""Look test for issue #96: the Levoit Core 300 and a nightstand with its lamp, at today's look and three tiers (A, B, C),
rendered in a corner built from the airflow scene's own floor and wall maps, sky and tone mapping. Each tier's models are
also exported as GLB so their size and triangle count can be compared.

blender --background --factory-startup --python looktest.py -- <repo> <out_dir> <tier|all> [quick]
"""
import bmesh
import bpy
import json
import math
import os
import sys

import numpy as np
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1 :]
REPO, OUT, WHICH = ARGS[0], ARGS[1], ARGS[2]
QUICK = "quick" in ARGS
TEX = os.path.join(OUT, "tex")
os.makedirs(TEX, exist_ok=True)
STATIC = os.path.join(REPO, "static", "airflow")
IN = 0.0254
RNG = np.random.default_rng(96)

# ---------------------------------------------------------------- helpers


def lin(hex_):
    """sRGB hex to linear RGBA."""
    out = []
    for k in (16, 8, 0):
        c = ((hex_ >> k) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def save_image(name, arr, fmt="PNG", non_color=False):
    """arr: float32 HxWx3 or HxWx4 in 0..1, row 0 at the TOP. Saved to TEX and loaded back."""
    h, w = arr.shape[:2]
    if not non_color:
        # Colour maps are worked in linear light; the file stores sRGB.
        rgb = np.clip(arr[..., :3], 0, 1)
        rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)
        arr = np.concatenate([rgb, arr[..., 3:]], axis=2).astype(np.float32)
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.new(name, w, h, alpha=arr.shape[2] == 4)
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).astype(np.float32).ravel())
    ext = "jpg" if fmt == "JPEG" else "png"
    path = os.path.join(TEX, f"{name}.{ext}")
    img.filepath_raw = path
    img.file_format = fmt
    if fmt == "JPEG":
        bpy.context.scene.render.image_settings.quality = 88
    img.save()
    bpy.data.images.remove(img)
    loaded = bpy.data.images.load(path, check_existing=True)
    if non_color:
        loaded.colorspace_settings.name = "Non-Color"
    return loaded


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


def material(name, color=0xffffff, rough=0.5, metal=0.0, base=None, normal=None, normal_strength=1.0, rough_img=None,
             emit=None, emit_strength=1.0, alpha=None, uv_scale=None):
    """A Principled material built only from nodes the glTF exporter understands."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = lin(color) if isinstance(color, int) else color
    m.use_backface_culling = False
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal

    def tex(img, closest=False):
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        if uv_scale:
            mapping = nt.nodes.new("ShaderNodeMapping")
            mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, 1)
            uv = nt.nodes.new("ShaderNodeUVMap")
            nt.links.new(uv.outputs["UV"], mapping.inputs["Vector"])
            nt.links.new(mapping.outputs["Vector"], node.inputs["Vector"])
        return node

    if base is not None:
        t = tex(base)
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha == "mask":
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
    if rough_img is not None:
        t = tex(rough_img)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    if emit is not None:
        if isinstance(emit, int):
            bsdf.inputs["Emission Color"].default_value = lin(emit)
        else:
            t = tex(emit)
            nt.links.new(t.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m


def obj_from_bm(name, bm, mats, smooth=True, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if parent:
        ob.parent = parent
    return ob


def revolve(name, prof, seg, mats, sharp=(), mat_of=None, v_ranges=None, parent=None, angle=(0.0, 2 * math.pi)):
    """A surface of revolution about z. prof: [(r, z)] bottom to top. Segment i of the profile uses material
    mat_of(i) (default 0). UV: u around (0..1), v along the profile, mapped into v_ranges[i] = (v0, v1) per segment if
    given, else by length. `sharp` lists profile point indices whose ring is a hard edge."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    full = abs(angle[1] - angle[0] - 2 * math.pi) < 1e-6
    cols = seg if full else seg + 1
    rings = []
    for (r, z) in prof:
        if r < 1e-7:
            rings.append([bm.verts.new((0, 0, z))] * cols)
        else:
            rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (angle[0] + (angle[1] - angle[0]) * i / seg for i in range(cols))])
    lengths = [0.0]
    for k in range(1, len(prof)):
        lengths.append(lengths[-1] + math.dist(prof[k], prof[k - 1]))
    total = lengths[-1] or 1
    for k in range(len(prof) - 1):
        vk, vk1 = v_ranges[k] if v_ranges and k in v_ranges else (lengths[k] / total, lengths[k + 1] / total)
        for i in range(seg):
            j = (i + 1) % cols if full else i + 1
            u0, u1 = i / seg, (i + 1) / seg
            corners = [(rings[k][i], (u0, vk)), (rings[k][j], (u1, vk)), (rings[k + 1][j], (u1, vk1)), (rings[k + 1][i], (u0, vk1))]
            seen, verts, uvs = set(), [], []
            for v, t in corners:
                if v in seen:
                    continue
                seen.add(v)
                pole = (v is rings[k][0] and prof[k][0] < 1e-7) or (v is rings[k + 1][0] and prof[k + 1][0] < 1e-7)
                verts.append(v)
                uvs.append(((u0 + u1) / 2, t[1]) if pole else t)
            if len(verts) < 3:
                continue
            f = bm.faces.new(verts)
            f.material_index = mat_of(k) if mat_of else 0
            for loop, t in zip(f.loops, uvs):
                loop[uv].uv = t
    bm.normal_update()
    sharp_set = set(sharp)
    for k in sharp_set:
        ring = set(rings[k])
        for e in bm.edges:
            if e.verts[0] in ring and e.verts[1] in ring:
                e.smooth = False
    ob = obj_from_bm(name, bm, mats, parent=parent)
    return ob


def arc(cx, cz, rad, a0, a1, n):
    return [(cx + rad * math.cos(math.radians(a0 + (a1 - a0) * t / n)), cz + rad * math.sin(math.radians(a0 + (a1 - a0) * t / n))) for t in range(n + 1)]


def box(name, size, at, mats, bevel=0.0, segs=2, parent=None, uv_tile=None):
    """An axis-aligned box: size (x, y, z), `at` its centre. UVs by box projection in metres / uv_tile."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(at)
    box_uv(bm, uv_tile or 1.0)
    ob = obj_from_bm(name, bm, mats, parent=parent)
    if bevel > 0:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = "ANGLE"
        mod.harden_normals = True
        ob.modifiers.new("wn", "WEIGHTED_NORMAL").keep_sharp = True
    return ob


def box_uv(bm, tile):
    uv = bm.loops.layers.uv.verify()
    off = RNG.uniform(0, 1, 2)
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            c = loop.vert.co
            if ax == 0:
                u, v = c.y, c.z
            elif ax == 1:
                u, v = c.x, c.z
            else:
                u, v = c.x, c.y
            loop[uv].uv = (u / tile + off[0], v / tile + off[1])


def frustum(name, r0, r1, z0, z1, seg, mats, parent=None, cap=True):
    prof = ([(0, z0)] if cap else []) + [(r0, z0), (r1, z1)] + ([(0, z1)] if cap else [])
    return revolve(name, prof, seg, mats, sharp=(1, 2) if cap else (), parent=parent)


def group(name, at=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location = at
    bpy.context.scene.collection.objects.link(e)
    return e


# ---------------------------------------------------------------- textures


def perforation(width, height, hole_r_px, cols, rows, fade_rows, mask=False):
    """The Core 300's inlet: staggered round holes, fading out over the top rows. Row 0 of the image is the TOP of the band."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    pitch_x = width / cols
    pitch_y = height / rows
    row = np.floor(yy / pitch_y)
    shift = (row % 2) * 0.5 * pitch_x
    cx = (np.floor((xx - shift) / pitch_x) + 0.5) * pitch_x + shift
    cy = (row + 0.5) * pitch_y
    dist = np.hypot(xx - cx, yy - cy)
    # Holes shrink to nothing over the top `fade_rows` rows (row 0 is the top).
    scale = np.clip((row + 0.5) / fade_rows, 0, 1)
    r = hole_r_px * scale
    hole = np.clip(r - dist + 0.5, 0, 1)  # 1 inside, antialiased edge
    return hole


def gen_perforation(tier):
    if tier == "B":
        w, h, r = 2048, 512, 3.7
    else:
        w, h, r = 4096, 1024, 7.4
    hole = perforation(w, h, r, 172, 40, 9)
    white = np.array(lin(0xEEEFEC)[:3], np.float32)
    dark = np.array(lin(0x1E2022)[:3], np.float32)
    col = white[None, None, :] * (1 - hole[..., None]) + dark[None, None, :] * hole[..., None]
    if tier == "B":
        base = save_image("perf_B_color", col, "JPEG")
    else:
        rgba = np.concatenate([col, (1 - hole[..., None]).astype(np.float32)], axis=2)
        base = save_image("perf_C_color", rgba, "PNG")
    nrm = save_image(f"perf_{tier}_normal", normal_from_height(-hole * 3.0, 1.0), "PNG", non_color=True)
    return base, nrm


def gen_wood(size, tier):
    """Plain-sawn oak-ish grain along u: long stretched noise bands with fine pores. Colour around the scene's nightstand paint."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    def noise(fx, fy, octaves, seed):
        rng = np.random.default_rng(seed)
        out = np.zeros_like(xx)
        amp = 1.0
        for o in range(octaves):
            n = int(fy * 2 ** o) + 2
            m = int(fx * 2 ** o) + 2
            grid = rng.standard_normal((n + 1, m + 1)).astype(np.float32)
            grid[:, -1] = grid[:, 0]
            grid[-1, :] = grid[0, :]
            gy = yy * n
            gx = xx * m
            y0 = np.floor(gy).astype(int) % n
            x0 = np.floor(gx).astype(int) % m
            ty = gy - np.floor(gy)
            tx = gx - np.floor(gx)
            ty = ty * ty * (3 - 2 * ty)
            tx = tx * tx * (3 - 2 * tx)
            a = grid[y0, x0] * (1 - tx) + grid[y0, (x0 + 1) % (m + 1)] * tx
            b = grid[(y0 + 1) % (n + 1), x0] * (1 - tx) + grid[(y0 + 1) % (n + 1), (x0 + 1) % (m + 1)] * tx
            out += amp * (a * (1 - ty) + b * ty)
            amp *= 0.5
        return out
    # Straight grain along u: about 38 growth lines a tile that drift gently, fine streaks stretched along the grain, and pores.
    drift = noise(1, 2, 3, 1) * 0.3 + noise(3, 4, 1, 6) * 0.04
    lines = np.sin(2 * np.pi * (yy * 38 + drift))
    lines = np.sign(lines) * np.abs(lines) ** 0.6
    streak = noise(4, 160, 2, 3)
    pores = np.clip(noise(240, 700, 1, 4), 0, 1)
    g = np.clip(0.5 + 0.09 * lines + 0.16 * streak + 0.1 * noise(1, 3, 2, 5), 0, 1)
    light = np.array(lin(0xC9A178)[:3], np.float32)
    darkc = np.array(lin(0x9C7148)[:3], np.float32)
    col = darkc[None, None] * (1 - g[..., None]) + light[None, None] * g[..., None]
    col *= (1 - 0.1 * pores)[..., None]
    base = save_image(f"wood_{tier}_color", col.astype(np.float32), "JPEG")
    hgt = 0.6 * g + 0.4 * np.clip(pores, 0, 1)
    nrm = save_image(f"wood_{tier}_normal", normal_from_height(hgt, 1.2 if tier == "C" else 0.7), "PNG", non_color=True)
    rough = np.stack([np.zeros_like(g), 0.5 + 0.18 * (1 - g), np.zeros_like(g)], axis=2).astype(np.float32)
    rimg = save_image(f"wood_{tier}_rough", rough, "JPEG", non_color=True)
    return base, nrm, rimg


def gen_weave(size, tier):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    threads = 96 if tier == "B" else 160
    u = xx / size * threads * 2 * np.pi
    v = yy / size * threads * 2 * np.pi
    over = (np.floor(xx / size * threads) + np.floor(yy / size * threads)) % 2
    hgt = np.where(over > 0, np.abs(np.sin(u / 2)), np.abs(np.sin(v / 2)))
    jitter = RNG.normal(0, 0.04, (size, size)).astype(np.float32)
    linen = np.array(lin(0xEDE3CF)[:3], np.float32)
    col = linen[None, None] * (0.9 + 0.1 * hgt[..., None] + jitter[..., None])
    base = save_image(f"weave_{tier}_color", np.clip(col, 0, 1).astype(np.float32), "JPEG")
    nrm = save_image(f"weave_{tier}_normal", normal_from_height(hgt, 1.5), "PNG", non_color=True)
    return base, nrm


def gen_pleats():
    w, h = 1024, 256
    xx = np.mgrid[0:h, 0:w][1].astype(np.float32)
    tri = np.abs(((xx / w) * 120) % 1 - 0.5) * 2
    nrm = save_image("pleats_normal", normal_from_height(tri * 6, 1.0), "PNG", non_color=True)
    return nrm


# ---------------------------------------------------------------- the Core 300

R = 8.7 * IN / 2  # 0.1105
H = 14.2 * IN  # 0.3607
BAND = (0.02, 0.02 + 6 * IN)  # the catalog's inlet band
GRILLE_OUT = 0.099  # 7.8 in ring
DISC = 0.0457  # 3.6 in disc


def standin_purifier(at):
    """Today's stand-in, as scene/deviceMeshes.ts builds it."""
    g = group("purifier_today", at)
    body = material("standin_body", 0x4A5651, 0.86)
    face = material("standin_face", 0xAEB6AE, 0.86)
    w = 2 * R
    corner = min(0.05, w / 4)
    box("standin_body", (w, w, H), (0, 0, H / 2), [body], bevel=corner, segs=4, parent=g)
    # The intake sleeve: flat over its height, its upright edges rounded round the body's corners, 3 mm proud.
    band = BAND[1] - BAND[0]
    r = corner + 0.003
    x = w / 2 + 0.003
    outline = []
    for cx, cy, a0 in ((x - r, x - r, 0), (r - x, x - r, 90), (r - x, r - x, 180), (x - r, r - x, 270)):
        outline += [(cx + r * math.cos(math.radians(a0 + 90 * t / 4)), cy + r * math.sin(math.radians(a0 + 90 * t / 4))) for t in range(5)]
    bm = bmesh.new()
    lo = [bm.verts.new((px, py, BAND[0])) for px, py in outline]
    hi = [bm.verts.new((px, py, BAND[1])) for px, py in outline]
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([lo[i], lo[j], hi[j], hi[i]])
    bm.faces.new(hi)
    bm.faces.new(list(reversed(lo)))
    bm.normal_update()
    obj_from_bm("standin_inlet", bm, [face], parent=g)
    frustum("standin_outlet", 0.088, 0.088, H, H + 0.012, 24, [face], parent=g)
    frustum("standin_lamp", 0.025, 0.025, H + 0.012, H + 0.014, 20, [material("standin_lamp", 0x0D1418, 0.86, emit=0x2A7BFF, emit_strength=2)], parent=g)
    return g


def core300(tier, at):
    g = group(f"purifier_{tier}", at)
    seg = {"A": 48, "B": 72, "C": 112}[tier]
    plastic = material(f"core300_plastic_{tier}", 0xEEEFEC, {"A": 0.45, "B": 0.4, "C": 0.36}[tier])
    well = material(f"core300_well_{tier}", 0x2A2C2E, 0.6)
    if tier == "A":
        band_mat = material("core300_band_A", 0xD9DBD8, 0.5)
        grille_mat = material("core300_grille_A", 0xB9BCB8, 0.5)
        panel = material("core300_panel_A", 0x101214, 0.25)
    else:
        base, nrm = gen_perforation(tier)
        band_mat = material(f"core300_band_{tier}", 0xFFFFFF, 0.42, base=base, normal=nrm, normal_strength=1.0, alpha="mask" if tier == "C" else None)
        size = 512 if tier == "B" else 1024
        pb = load_image(os.path.join(OUT, "..", "tex", f"panel_base_{size}.png"))
        pg = load_image(os.path.join(OUT, "..", "tex", f"panel_glow_{size}.png"))
        panel = material(f"core300_panel_{tier}", 0xFFFFFF, 0.12, base=pb, emit=pg, emit_strength=1.2)
        grille_mat = plastic

    # Body: base fillet, inlet band, housing, top fillet and rim, the well's lip.
    groove = 0.0008 if tier != "A" else 0.0
    prof = [(0, 0.004)] + arc(R - 0.010, 0.014, 0.010, 270, 360, 5)  # bottom fillet up to (R, 0.014)
    prof += [(R, BAND[0])]
    i_band0 = len(prof) - 1
    if groove:
        prof += [(R - groove, BAND[0] + 0.0004), (R - groove, BAND[0] + 0.0016), (R, BAND[0] + 0.002)]
    prof += [(R, BAND[1] - (0.002 if groove else 0))]
    i_band1 = len(prof) - 1
    if groove:
        prof += [(R - groove, BAND[1] - 0.0016), (R - groove, BAND[1] - 0.0004), (R, BAND[1])]
        prof += [(R, 0.240 - 0.001), (R - groove, 0.2396), (R - groove, 0.2404), (R, 0.241)]
    prof += arc(R - 0.014, H - 0.014, 0.014, 0, 90, 7)  # top fillet to (R - 0.014, H)
    prof += [(GRILLE_OUT + 0.0025, H), (GRILLE_OUT, H - 0.003), (GRILLE_OUT, H - 0.012), (DISC + 0.002, H - 0.012), (DISC + 0.002, H - 0.004)]
    i_well0 = len(prof) - 4

    band_k = i_band0 + 3 if groove else i_band0

    def mat_of(k):
        return 1 if k == band_k else 2 if k >= i_well0 else 0

    v_ranges = {band_k: (0.0, 1.0)}
    # Every corner of a groove, and the well's lip, is a hard edge; only the fillets are smooth.
    sharp = set()
    for i, (r, z) in enumerate(prof):
        if groove and abs(r - (R - groove)) < 1e-9:
            sharp.update((i - 1, i, i + 1))
    sharp.update(range(len(prof) - 5, len(prof)))
    sharp.update((i_band0, i_band1))
    body = revolve(f"core300_body_{tier}", prof, seg, [plastic, band_mat, well], mat_of=mat_of, v_ranges=v_ranges, parent=g, sharp=sorted(sharp))
    if tier == "C":
        # The filter behind the perforations: a pleated grey cylinder, seen through the holes.
        pleat = material("core300_filter_C", 0x3A3D40, 0.85, normal=gen_pleats(), normal_strength=1.0)
        revolve("core300_filter_C", [(R - 0.006, BAND[0]), (R - 0.006, BAND[1])], seg, [pleat], parent=g)
        # The band's shell is cut out, so it needs a back: the same holes seen from inside are the filter's job.
    # Grille: spiral vanes in the well (A: a flat ring).
    if tier == "A":
        revolve("core300_grille_A", [(GRILLE_OUT - 0.001, H - 0.004), (DISC + 0.002, H - 0.004)], seg, [grille_mat], parent=g)
    else:
        n = 36 if tier == "B" else 54
        t = 0.0016 if tier == "B" else 0.0013
        bm = bmesh.new()
        steps = 8 if tier == "B" else 12
        for v in range(n):
            a0 = 2 * math.pi * v / n
            pts = []
            for s in range(steps + 1):
                f = s / steps
                r = DISC + 0.003 + (GRILLE_OUT - DISC - 0.004) * f
                a = a0 + math.radians(55) * f
                pts.append((r, a))
            ring_lo, ring_hi = [], []
            for (r, a) in pts:
                c = Vector((r * math.cos(a), r * math.sin(a), 0))
                tangent = Vector((-math.sin(a), math.cos(a), 0))
                for side in (-1, 1):
                    p = c + tangent * (side * t / 2)
                    ring_lo.append(bm.verts.new((p.x, p.y, H - 0.012)))
                    ring_hi.append(bm.verts.new((p.x, p.y, H - 0.0015)))
            m = steps + 1
            for s in range(m - 1):
                a_, b_ = 2 * s, 2 * (s + 1)
                for (i0, i1) in ((a_, b_), (a_ + 1, b_ + 1)):
                    bm.faces.new([ring_lo[i0], ring_lo[i1], ring_hi[i1], ring_hi[i0]])
                bm.faces.new([ring_hi[a_], ring_hi[b_], ring_hi[b_ + 1], ring_hi[a_ + 1]])
            bm.faces.new([ring_lo[0], ring_lo[1], ring_hi[1], ring_hi[0]])
            bm.faces.new([ring_lo[-2], ring_lo[-1], ring_hi[-1], ring_hi[-2]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        box_uv(bm, 1.0)
        vanes = obj_from_bm(f"core300_vanes_{tier}", bm, [grille_mat], smooth=False, parent=g)
        if tier == "C":
            bv = vanes.modifiers.new("bevel", "BEVEL")
            bv.width = 0.0004
            bv.segments = 1
    # Control disc: flat (A, B) or slightly domed glass (C), with the panel face planar-mapped.
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rings = 6 if tier == "C" else 1
    nseg = 64
    top = H - 0.0015 if tier != "A" else H - 0.002
    centre = bm.verts.new((0, 0, top + (0.0015 if tier == "C" else 0)))
    prev = None
    for k in range(1, rings + 1):
        rr = DISC * k / rings
        z = top + (0.0015 * (1 - (k / rings) ** 2) if tier == "C" else 0)
        ring = [bm.verts.new((rr * math.cos(2 * math.pi * i / nseg), rr * math.sin(2 * math.pi * i / nseg), z)) for i in range(nseg)]
        for i in range(nseg):
            j = (i + 1) % nseg
            f = bm.faces.new([centre, ring[i], ring[j]] if prev is None else [prev[i], ring[i], ring[j], prev[j]])
            for loop in f.loops:
                co = loop.vert.co
                # Rotated so the panel's top (fan speeds) points away from the front (-y).
                loop[uv].uv = (0.5 + co.x / (2 * DISC), 0.5 + co.y / (2 * DISC))
        prev = ring
    # Rim of the disc down to the well floor.
    low = [bm.verts.new((v.co.x, v.co.y, H - 0.012)) for v in prev]
    for i in range(nseg):
        j = (i + 1) % nseg
        bm.faces.new([prev[i], low[i], low[j], prev[j]])
    bm.normal_update()
    obj_from_bm(f"core300_panel_{tier}", bm, [panel], parent=g)
    if tier == "C":
        # Rubber feet and the cord's strain relief at the back.
        rubber = material("core300_rubber_C", 0x1C1D1E, 0.8)
        for k in range(3):
            a = 2 * math.pi * k / 3 + math.pi / 2
            frustum(f"core300_foot_{k}", 0.009, 0.008, 0.0, 0.004, 16, [rubber], parent=g).location = (0.075 * math.cos(a), 0.075 * math.sin(a), 0)
        cord = material("core300_cord_C", 0xE6E6E2, 0.5)
        relief = frustum("core300_relief_C", 0.006, 0.004, 0, 0.018, 16, [cord], parent=g)
        relief.rotation_euler = (math.radians(-90), 0, 0)
        relief.location = (0, R - 0.002, 0.03)
    return g


# ---------------------------------------------------------------- the nightstand

NS = (0.45, 0.37, 0.6)  # the plans' nightstand box: w, d, h


def kenney_today(at):
    """Today's nightstand: Kenney cabinetBedDrawerTable fitted to the box, repainted, with lampRoundTable 0.36 m tall on top."""
    g = group("nightstand_today", at)
    for name, height_target, z0 in (("cabinetBedDrawerTable", None, 0.0), ("lampRoundTable", 0.36, None)):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(STATIC, "models", "furniture", f"{name}.glb"))
        new = [o for o in bpy.data.objects if o not in before]
        root = bpy.data.objects.new(f"kenney_{name}", None)
        bpy.context.scene.collection.objects.link(root)
        for o in new:
            if o.parent is None:
                o.parent = root
        bpy.context.view_layer.update()
        pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        size = hi - lo
        if height_target is None:
            s = min(NS[0] / size.x, NS[2] / size.z, NS[1] / size.y)
            root.scale = (s, s, s)
            # Against the back of the box (+y is the wall side), centred across, on the floor.
            root.location = (-(lo.x + size.x / 2) * s, NS[1] / 2 - hi.y * s, -lo.z * s)
            cab_top = size.z * s
        else:
            s = height_target / size.z
            root.scale = (s, s, s)
            root.location = (-(lo.x + size.x / 2) * s, -(lo.y + size.y / 2) * s, cab_top - lo.z * s)
        root.parent = g
        for o in new:
            if o.type != "MESH":
                continue
            for slot in o.material_slots:
                m = slot.material
                if not m or not m.node_tree:
                    continue
                bsdf = m.node_tree.nodes.get("Principled BSDF")
                if not bsdf:
                    continue
                if name == "cabinetBedDrawerTable" and m.name.startswith("wood"):
                    bsdf.inputs["Base Color"].default_value = lin(0xB3885D)
                    bsdf.inputs["Roughness"].default_value = 0.58
                if m.name.startswith("metal"):
                    bsdf.inputs["Base Color"].default_value = lin(0xB39B78)
                    bsdf.inputs["Roughness"].default_value = 0.4
                    bsdf.inputs["Metallic"].default_value = 0.6
    return g


def nightstand(tier, at):
    g = group(f"nightstand_{tier}", at)
    w, d, h = NS
    if tier == "A":
        wood = material("ns_wood_A", 0xB3885D, 0.58)
        front = material("ns_front_A", 0xC29770, 0.55)
        brass = material("ns_brass_A", 0xB39B78, 0.4, 0.6)
        box("ns_body_A", (w, d, h), (0, 0, h / 2), [wood], bevel=0.004, parent=g)
        for k, (z0, z1) in enumerate(((0.40, 0.575), (0.03, 0.385))):
            box(f"ns_drawer_A{k}", (w - 0.04, 0.012, z1 - z0), (0, -d / 2 - 0.004, (z0 + z1) / 2), [front], bevel=0.003, parent=g)
            frustum(f"ns_knob_A{k}", 0.012, 0.012, 0, 0.018, 16, [brass], parent=g).matrix_basis = Matrix.Translation((0, -d / 2 - 0.01, (z0 + z1) / 2)) @ Matrix.Rotation(math.radians(90), 4, "X")
        lamp(tier, g, h)
        return g
    size = 1024 if tier == "B" else 2048
    wb, wn, wr = gen_wood(size, tier)
    wood = material(f"ns_wood_{tier}", 0xFFFFFF, 0.55, base=wb, normal=wn, normal_strength=0.6 if tier == "B" else 1.0, rough_img=wr)
    inside = material(f"ns_inside_{tier}", 0x5A4330, 0.8)
    brass = material(f"ns_brass_{tier}", 0xC9A86A, 0.32 if tier == "C" else 0.38, 1.0)
    leg_h = 0.11
    top_t = 0.022
    t = 0.018
    bev = 0.0015 if tier == "C" else 0.0
    body_z0, body_z1 = leg_h, h - top_t
    # Carcass: sides, bottom, back, a divider, and the top with a small overhang.
    box(f"ns_side_L_{tier}", (t, d, body_z1 - body_z0), (-w / 2 + t / 2, 0, (body_z0 + body_z1) / 2), [wood], bevel=bev, parent=g, uv_tile=0.6)
    box(f"ns_side_R_{tier}", (t, d, body_z1 - body_z0), (w / 2 - t / 2, 0, (body_z0 + body_z1) / 2), [wood], bevel=bev, parent=g, uv_tile=0.6)
    box(f"ns_bottom_{tier}", (w - 2 * t, d, t), (0, 0, body_z0 + t / 2), [wood], bevel=bev, parent=g, uv_tile=0.6)
    box(f"ns_back_{tier}", (w - 2 * t, 0.008, body_z1 - body_z0), (0, d / 2 - 0.004, (body_z0 + body_z1) / 2), [inside], parent=g)
    box(f"ns_inner_{tier}", (w - 2 * t, d - 0.02, body_z1 - body_z0 - 2 * t), (0, 0.01, (body_z0 + body_z1) / 2), [inside], parent=g)
    box(f"ns_top_{tier}", (w + 0.016, d + 0.012, top_t), (0, -0.006, h - top_t / 2), [wood], bevel=0.003 if tier == "C" else 0.0015, segs=3, parent=g, uv_tile=0.6)
    # Two drawers with 3 mm gaps.
    gap = 0.003
    inner_w = w - 2 * t
    z_lo, z_hi = body_z0 + t, body_z1
    split = z_lo + (z_hi - z_lo) * 0.5
    for k, (z0, z1) in enumerate(((split + gap / 2, z_hi - gap), (z_lo + gap, split - gap / 2))):
        fz = (z0 + z1) / 2
        box(f"ns_drawer_{tier}{k}", (inner_w - 2 * gap, 0.018, z1 - z0), (0, -d / 2 + 0.009, fz), [wood], bevel=0.003 if tier == "C" else 0.0015, segs=2, parent=g, uv_tile=0.6)
        # A bar pull on two posts.
        for side in (-1, 1):
            p = frustum(f"ns_post_{tier}{k}{side}", 0.004, 0.004, 0, 0.022, 12, [brass], parent=g)
            p.matrix_basis = Matrix.Translation((side * 0.05, -d / 2, fz)) @ Matrix.Rotation(math.radians(90), 4, "X")
        bar = frustum(f"ns_bar_{tier}{k}", 0.0045, 0.0045, -0.065, 0.065, 16, [brass], parent=g)
        bar.matrix_basis = Matrix.Translation((0, -d / 2 - 0.022, fz)) @ Matrix.Rotation(math.radians(90), 4, "Y")
    # Tapered, slightly splayed legs.
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg = frustum(f"ns_leg_{tier}{sx}{sy}", 0.011, 0.017, 0, leg_h, 12 if tier == "B" else 20, [wood], parent=g)
            leg.matrix_basis = Matrix.Translation((sx * (w / 2 - 0.04), sy * (d / 2 - 0.04), 0)) @ Matrix.Rotation(math.radians(6 * sy), 4, "X") @ Matrix.Rotation(math.radians(-6 * sx), 4, "Y")
            if tier == "C":
                cap = frustum(f"ns_cap_{tier}{sx}{sy}", 0.0115, 0.0125, 0, 0.012, 20, [brass], parent=g)
                cap.matrix_basis = leg.matrix_basis.copy()
    lamp(tier, g, h)
    return g


def lamp(tier, g, top):
    """A table lamp 0.38 m tall on the nightstand's top, centred."""
    if tier == "A":
        cream = material("lamp_shade_A", 0xEDE3CF, 0.8)
        base = material("lamp_base_A", 0x8FA38A, 0.5)
        frustum("lamp_base_A", 0.055, 0.045, top, top + 0.16, 24, [base], parent=g)
        frustum("lamp_stem_A", 0.007, 0.007, top + 0.16, top + 0.22, 12, [material("lamp_brass_A", 0xB39B78, 0.4, 0.6)], parent=g)
        frustum("lamp_shade_A", 0.11, 0.08, top + 0.2, top + 0.38, 32, [cream], parent=g)
        return
    seg = 40 if tier == "B" else 64
    glaze = material(f"lamp_glaze_{tier}", 0x8FA38A, 0.22)
    brass = material(f"lamp_brass_{tier}", 0xC9A86A, 0.3, 1.0)
    wb, wn = gen_weave(512 if tier == "B" else 1024, tier)
    shade = material(f"lamp_shade_{tier}", 0xFFFFFF, 0.9, base=wb, normal=wn, normal_strength=0.8, uv_scale=4.0)
    # An ovoid ceramic base.
    prof = [(0, top), (0.035, top), (0.042, top + 0.006)] + [(0.058 * math.sin(math.pi * (0.15 + 0.75 * k / 12)), top + 0.006 + 0.15 * k / 12) for k in range(13)] + [(0.014, top + 0.165), (0, top + 0.165)]
    revolve(f"lamp_base_{tier}", prof, seg, [glaze], sharp=(1,), parent=g)
    frustum(f"lamp_neck_{tier}", 0.012, 0.009, top + 0.165, top + 0.185, 20, [brass], parent=g)
    frustum(f"lamp_stem_{tier}", 0.004, 0.004, top + 0.185, top + 0.235, 12, [brass], parent=g)
    # The shade: an open drum, double-sided as an inner and an outer wall.
    revolve(f"lamp_shade_{tier}", [(0.115, top + 0.2), (0.085, top + 0.38)], seg, [shade], parent=g)
    revolve(f"lamp_shade_in_{tier}", [(0.084, top + 0.379), (0.114, top + 0.201)], seg, [shade], parent=g)
    if tier == "C":
        frustum("lamp_bulb_C", 0.022, 0.018, top + 0.235, top + 0.285, 24, [material("lamp_bulb_C", 0xFFF4E0, 0.2)], parent=g)
        revolve("lamp_rim_lo_C", [(0.1155, top + 0.198), (0.1155, top + 0.204)], seg, [brass], parent=g)
        revolve("lamp_rim_hi_C", [(0.0855, top + 0.377), (0.0855, top + 0.383)], seg, [brass], parent=g)


# ---------------------------------------------------------------- the corner and the renders


def corner_room():
    """Floor and back wall from the scene's CC0 maps at the scene's repeat sizes (laminate 2.2 m, wall 2.5 m)."""
    tex = os.path.join(STATIC, "textures")
    lam = [load_image(os.path.join(tex, f"laminate_floor_02_{k}_1k.jpg"), k != "diff") for k in ("diff", "nor_gl", "arm")]
    wal = [load_image(os.path.join(tex, f"beige_wall_001_{k}_1k.jpg"), k != "diff") for k in ("diff", "nor_gl", "arm")]
    floor = material("floor", 0xFFFFFF, 0.6, base=lam[0], normal=lam[1], rough_img=lam[2])
    # The scene tints the plaster to the room's paint (bedroom 0xdfe6d6) without darkening it: colour x paint / mean.
    px = np.empty(len(wal[0].pixels), np.float32)
    wal[0].pixels.foreach_get(px)
    px = px.reshape(-1, 4)[:, :3]
    mean = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4).mean(axis=0)
    paint = np.array(lin(0xDFE6D6)[:3])
    wall = material("wall", 0xFFFFFF, 0.9, base=wal[0], normal=wal[1], rough_img=wal[2])
    nt = wall.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    img_node = next(n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image == wal[0])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(img_node.outputs["Color"], mul.inputs["A"])
    mul.inputs["B"].default_value = (*(paint / mean), 1.0)
    nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
    def plane(name, corners, tile, mat):
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new(c) for c in corners])
        bm.normal_update()
        box_uv(bm, tile)
        return obj_from_bm(name, bm, [mat], smooth=False)

    plane("floor", [(-1.6, -2.2, 0), (1.6, -2.2, 0), (1.6, 0.3, 0), (-1.6, 0.3, 0)], 2.2, floor)
    plane("wall", [(-1.6, 0.3, 0), (1.6, 0.3, 0), (1.6, 0.3, 2.4), (-1.6, 0.3, 2.4)], 2.5, wall)
    # A skirting board along the wall.
    box("skirting", (3.2, 0.012, 0.08), (0, 0.294, 0.04), [material("skirting", 0xF2EEE6, 0.45)], bevel=0.002)


def lighting():
    world = bpy.data.worlds.new("sky")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = load_image(os.path.join(STATIC, "sky", "kloppenheim_06_puresky_1k.hdr"))
    bg = nt.nodes["Background"]
    bg.inputs["Strength"].default_value = 0.55
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.2
    sun.color = lin(0xFFF0DC)[:3]
    sun.angle = math.radians(2.0)
    s = bpy.data.objects.new("sun", sun)
    bpy.context.scene.collection.objects.link(s)
    s.rotation_euler = (math.radians(52), 0, math.radians(-38))
    fill = bpy.data.lights.new("fill", "AREA")
    fill.energy = 60
    fill.size = 2.0
    fill.color = lin(0xDDE6FF)[:3]
    f = bpy.data.objects.new("fill", fill)
    bpy.context.scene.collection.objects.link(f)
    f.location = (0.4, -2.2, 1.6)
    f.rotation_euler = (math.radians(65), 0, math.radians(10))


def camera(name, loc, target, lens):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    direction = Vector(target) - Vector(loc)
    ob.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return ob


def render(path, cam, res):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "None"
    except TypeError as e:
        print("VIEW", e)
    sc.eevee.taa_render_samples = 16 if QUICK else 96
    for attr, val in (("use_raytracing", True), ("use_shadows", True), ("fast_gi_method", "GLOBAL_ILLUMINATION")):
        if hasattr(sc.eevee, attr):
            try:
                setattr(sc.eevee, attr, val)
            except Exception as e:  # noqa: BLE001
                print("EEVEE", attr, e)
    sc.render.image_settings.file_format = "PNG"
    sc.render.film_transparent = False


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


def descendants(root):
    out = []
    stack = [root]
    while stack:
        o = stack.pop()
        out.append(o)
        stack.extend(o.children)
    return out


def export(root, path):
    bpy.ops.object.select_all(action="DESELECT")
    objs = descendants(root)
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_tangents=True, export_image_format="AUTO")
    return os.path.getsize(path), tris(objs)


def build(tier):
    clear()
    setup_render()
    corner_room()
    lighting()
    if tier == "today":
        ns = kenney_today((-0.27, 0.30 - NS[1] / 2 - 0.012, 0))
        pu = standin_purifier((0.27, -0.02, 0))
    else:
        ns = nightstand(tier, (-0.27, 0.30 - NS[1] / 2 - 0.012, 0))
        pu = core300(tier, (0.27, -0.02, 0))
    wide = camera("wide", (0.75, -1.85, 1.25), (-0.02, 0.06, 0.40), 42)
    close = camera("close", (0.62, -0.55, 0.78), (0.27, -0.02, 0.27), 50)
    stats = {}
    stats["nightstand"] = export(ns, os.path.join(OUT, f"nightstand_{tier}.glb"))
    stats["purifier"] = export(pu, os.path.join(OUT, f"purifier_{tier}.glb"))
    res_w = (640, 480) if QUICK else (1200, 900)
    res_c = (480, 480) if QUICK else (900, 900)
    render(os.path.join(OUT, f"wide_{tier}.png"), wide, res_w)
    render(os.path.join(OUT, f"close_{tier}.png"), close, res_c)
    with open(os.path.join(OUT, f"stats_{tier}.json"), "w") as f:
        json.dump(stats, f)
    print("STATS", tier, stats)


for tier in (["today", "A", "B", "C"] if WHICH == "all" else [WHICH]):
    build(tier)
