"""Builds the device models of issue #96 into static/airflow/models/devices/<id>.glb, and renders a preview of each
(three-quarter front, three-quarter back, top) into the given folder to check them against the makers' photos.

/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/airflow-devices/build.py -- <preview_dir> [id ...] [nopreview]
"""
import json
import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import kit  # noqa: E402
import levoit  # noqa: E402
import airking  # noqa: E402
import coway  # noqa: E402
from mathutils import Vector  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :]
PREVIEW = ARGS[0]
MODELS = {**levoit.MODELS, **coway.MODELS, **airking.MODELS}
WANT = [a for a in ARGS[1:] if a != "nopreview"] or list(MODELS)
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(REPO, "static", "airflow", "models", "devices")
kit.HERE = HERE
kit.TEX = os.path.join(PREVIEW, "tex")
os.makedirs(kit.TEX, exist_ok=True)
os.makedirs(OUT, exist_ok=True)


def studio():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.view_settings.view_transform = "AgX"
    sc.eevee.taa_render_samples = 64
    for attr, val in (("use_raytracing", True), ("use_shadows", True)):
        if hasattr(sc.eevee, attr):
            setattr(sc.eevee, attr, val)
    world = bpy.data.worlds.new("sky")
    sc.world = world
    world.use_nodes = True
    env = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
    env.image = kit.load_image(os.path.join(REPO, "static", "airflow", "sky", "kloppenheim_06_puresky_1k.hdr"))
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Strength"].default_value = 0.6
    world.node_tree.links.new(env.outputs["Color"], bg.inputs["Color"])
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.0
    sun.angle = math.radians(3)
    s = bpy.data.objects.new("sun", sun)
    sc.collection.objects.link(s)
    s.rotation_euler = (math.radians(50), 0, math.radians(150))
    floor = bpy.data.meshes.new("floor")
    floor.from_pydata([(-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0)], [], [(0, 1, 2, 3)])
    f = bpy.data.objects.new("floor", floor)
    f.data.materials.append(kit.material("floor", 0xB9A58C, 0.7))
    sc.collection.objects.link(f)


def camera(name, loc, target, lens):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def preview(root, name):
    objs = [o for o in kit.descendants(root) if o.type == "MESH"]
    lo = Vector((min(min((o.matrix_world @ Vector(c))[i] for c in o.bound_box) for o in objs) for i in range(3)))
    hi = Vector((max(max((o.matrix_world @ Vector(c))[i] for c in o.bound_box) for o in objs) for i in range(3)))
    mid = (lo + hi) / 2
    size = (hi - lo).length
    d = size * 2.1
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = 900
    # The front is +y in Blender.
    for view, direction in (("front", (0.55, 1.0, 0.45)), ("back", (-0.7, -1.0, 0.35)), ("top", (0.0, 0.35, 1.0))):
        dv = Vector(direction).normalized()
        sc.camera = camera(view, mid + dv * d, mid, 50)
        sc.render.filepath = os.path.join(PREVIEW, f"{name}_{view}.png")
        bpy.ops.render.render(write_still=True)


stats = {}
for name in WANT:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    root = MODELS[name]()
    stats[name] = kit.export(root, os.path.join(OUT, f"{name}.glb"))
    print("BUILT", name, stats[name])
    if "nopreview" not in ARGS:
        studio()
        preview(root, name)
with open(os.path.join(PREVIEW, "stats.json"), "w") as f:
    json.dump(stats, f, indent=1)
