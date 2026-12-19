"""Beshy's Blender-side worker.

Run:  blender -b [file.blend] --python beshy_blender.py -- <command> [key=value ...] [@args.json]

Commands
  import   src=<model file or ''> out=<model.blend>      convert any model to a .blend ('' = empty scene)
  export   glb=<out.glb> thumb=<out.png> [size=512]      thumbnail + GLB for the Beshy viewport
  views    out=<dir> [size=900] [clay=1] [cams=<json>]    standard check renders (+ artist shot cameras)
  render   out=<png> cam=<json file> [w=..] [h=..]       one render from a given camera
  inspect  [out=<json>]                                   object / modifier / material summary

Nothing here saves the opened .blend except `import`.
Coordinates are Blender world space (Z up, metres).
"""
import bpy, sys, os, json, math
from mathutils import Vector


def parse_args():
    argv = sys.argv
    rest = argv[argv.index("--") + 1:] if "--" in argv else []
    if not rest:
        raise SystemExit("beshy_blender: no command given")
    cmd, a = rest[0], {}
    for tok in rest[1:]:
        if tok.startswith("@"):
            with open(tok[1:], "r", encoding="utf8") as f:
                a.update(json.load(f))
        elif "=" in tok:
            k, v = tok.split("=", 1)
            a[k] = v
        else:
            a[tok] = "1"
    return cmd, a


def truthy(v):
    return str(v).lower() in ("1", "true", "yes", "on")


# ---------------------------------------------------------------- scene helpers
def mesh_objects():
    out = []
    for o in bpy.context.scene.objects:
        if o.type in {"MESH", "CURVE", "SURFACE", "META", "FONT"} and not o.hide_render and o.visible_get():
            out.append(o)
    return out


def scene_bounds():
    lo = Vector((1e18, 1e18, 1e18))
    hi = Vector((-1e18, -1e18, -1e18))
    dg = bpy.context.evaluated_depsgraph_get()
    found = False
    for o in mesh_objects():
        eo = o.evaluated_get(dg)
        for c in eo.bound_box:
            w = eo.matrix_world @ Vector(c)
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
            found = True
    if not found:
        return Vector((-1, -1, 0)), Vector((1, 1, 2))
    return lo, hi


VIEW_DIRS = {  # direction from the model centre towards the camera
    "three_quarter": (0.6, -1.0, 0.35),
    "front": (0, -1, 0),
    "back": (0, 1, 0),
    "right": (1, 0, 0),
    "left": (-1, 0, 0),
    "top": (0, -0.001, 1),
}


def make_camera(name="BeshyCam"):
    cam = bpy.data.cameras.new(name)
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    cam.sensor_fit = "VERTICAL"
    cam.clip_start = 0.005
    cam.clip_end = 10000
    return ob


def aim(ob, loc, target):
    loc, target = Vector(loc), Vector(target)
    d = target - loc
    if d.length < 1e-9:
        d = Vector((0, 1, 0))
    ob.location = loc
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def frame_camera(ob, direction, fov_deg=30.0, aspect=1.0):
    lo, hi = scene_bounds()
    c = (lo + hi) / 2
    r = max((hi - lo).length / 2, 1e-4)
    ob.data.angle_y = math.radians(fov_deg)
    half = math.radians(fov_deg) / 2
    if aspect < 1:
        half = math.atan(math.tan(half) * aspect)
    dist = r / math.sin(half) * 1.04
    d = Vector(direction).normalized()
    aim(ob, c + d * dist, c)
    ob.data.clip_start = max(dist / 2000, 0.001)
    ob.data.clip_end = dist * 20 + r * 20


def setup_studio(clay=False, bg=(0.022, 0.023, 0.027)):
    sc = bpy.context.scene
    r = sc.render
    if clay:
        r.engine = "BLENDER_WORKBENCH"
        sh = sc.display.shading
        sh.light = "STUDIO"
        sh.color_type = "SINGLE"
        sh.single_color = (0.72, 0.70, 0.67)
        sh.show_cavity = True
        sh.cavity_type = "BOTH"
        sh.show_shadows = False
        sh.show_object_outline = True
        try:
            sc.display.render_aa = "8"
        except Exception:
            pass
    else:
        for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
            try:
                r.engine = eng
                break
            except Exception:
                continue
        try:
            sc.eevee.taa_render_samples = 24
        except Exception:
            pass
    # A world that lights softly but shows a flat dark backdrop to the camera.
    w = bpy.data.worlds.new("BeshyWorld")
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    mix = nt.nodes.new("ShaderNodeMixShader")
    lp = nt.nodes.new("ShaderNodeLightPath")
    amb = nt.nodes.new("ShaderNodeBackground")
    back = nt.nodes.new("ShaderNodeBackground")
    amb.inputs[0].default_value = (0.55, 0.57, 0.62, 1)
    amb.inputs[1].default_value = 0.9
    back.inputs[0].default_value = (*bg, 1)
    back.inputs[1].default_value = 1.0
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(amb.outputs[0], mix.inputs[1])
    nt.links.new(back.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs[0])
    sc.world = w
    has_light = any(o.type == "LIGHT" and not o.hide_render for o in sc.objects)
    if not has_light and not clay:
        for name, energy, rot in (("BeshyKey", 3.2, (50, 0, 35)), ("BeshyFill", 1.0, (65, 0, -120))):
            ld = bpy.data.lights.new(name, "SUN")
            ld.energy = energy
            ld.angle = math.radians(12)
            lo = bpy.data.objects.new(name, ld)
            lo.rotation_euler = tuple(math.radians(a) for a in rot)
            sc.collection.objects.link(lo)
    try:
        sc.view_settings.view_transform = "Standard"
        sc.view_settings.look = "None"
    except Exception:
        pass
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    r.use_file_extension = True
    r.resolution_percentage = 100


def render_to(path, cam, w, h):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.resolution_x = int(w)
    sc.render.resolution_y = int(h)
    sc.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


def apply_cam_spec(ob, spec):
    """spec: {location:[x,y,z], target:[x,y,z], fov: vertical degrees} in Blender coords."""
    ob.data.angle_y = math.radians(float(spec.get("fov", 35)))
    aim(ob, spec["location"], spec["target"])
    dist = (Vector(spec["location"]) - Vector(spec["target"])).length
    ob.data.clip_start = max(dist / 2000, 0.001)
    ob.data.clip_end = dist * 50 + 100


# ---------------------------------------------------------------- commands
def cmd_import(a):
    src = a.get("src", "")
    out = os.path.abspath(a["out"])
    ext = os.path.splitext(src)[1].lower()
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=src)
        try:
            bpy.ops.file.make_paths_absolute()
        except Exception:
            pass
        try:
            bpy.ops.file.pack_all()
        except Exception as e:
            print("beshy: pack_all skipped:", e)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=src)
        elif ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=src)
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=src)
        elif ext == ".stl":
            bpy.ops.wm.stl_import(filepath=src)
        elif ext == ".ply":
            bpy.ops.wm.ply_import(filepath=src)
        elif src:
            raise SystemExit("beshy: unsupported model type " + ext)
        if src:
            try:
                bpy.ops.file.pack_all()
            except Exception:
                pass
    bpy.ops.wm.save_as_mainfile(filepath=out, check_existing=False)
    print("BESHY_OK import", out)


def representative_color(mat):
    """glTF can't carry procedural node colours. Give such materials a flat
    stand-in colour (average of the colours feeding Base Color) for the viewport."""
    if not mat or not mat.use_nodes:
        return
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return
    inp = bsdf.inputs.get("Base Color")
    if not inp or not inp.is_linked:
        return
    cols, seen, stack, has_image = [], set(), [inp.links[0].from_node], False
    while stack and len(seen) < 60:
        n = stack.pop()
        if n.name in seen:
            continue
        seen.add(n.name)
        if n.type == "TEX_IMAGE" and n.image:
            has_image = True
            break
        if n.type == "RGB":
            cols.append(tuple(n.outputs[0].default_value)[:3])
        elif n.type == "VALTORGB":
            for e in n.color_ramp.elements:
                cols.append(tuple(e.color)[:3])
        for i in n.inputs:
            if i.is_linked:
                stack.append(i.links[0].from_node)
            elif i.type == "RGBA" and n.type in ("MIX", "MIX_RGB", "HUE_SAT", "BRIGHTCONTRAST", "GAMMA", "RGBTOBW"):
                cols.append(tuple(i.default_value)[:3])
    if has_image or not cols:
        return
    avg = [sum(c[i] for c in cols) / len(cols) for i in range(3)]
    for l in list(inp.links):
        mat.node_tree.links.remove(l)
    inp.default_value = (avg[0], avg[1], avg[2], 1)
    for nm in ("Roughness", "Metallic"):
        s = bsdf.inputs.get(nm)
        if s and s.is_linked:
            for l in list(s.links):
                mat.node_tree.links.remove(l)


def cmd_export(a):
    size = int(a.get("size", 512))
    stats = {"objects": 0, "triangles": 0}
    dg = bpy.context.evaluated_depsgraph_get()
    for o in mesh_objects():
        stats["objects"] += 1
        if o.type == "MESH":
            try:
                me = o.evaluated_get(dg).data
                stats["triangles"] += sum(len(p.vertices) - 2 for p in me.polygons)
            except Exception:
                pass
    lo, hi = scene_bounds()
    stats["size"] = [round(v, 4) for v in (hi - lo)]
    if a.get("thumb"):
        setup_studio(clay=False)
        cam = make_camera()
        frame_camera(cam, VIEW_DIRS["three_quarter"], 30, 1.0)
        render_to(a["thumb"], cam, size, size)
        bpy.data.objects.remove(cam)
        for o in [o for o in bpy.context.scene.objects if o.name.startswith("Beshy")]:
            bpy.data.objects.remove(o)
    if a.get("glb"):
        for m in bpy.data.materials:
            try:
                representative_color(m)
            except Exception as e:
                print("beshy: material", m.name, e)
        kw = dict(filepath=os.path.abspath(a["glb"]), export_format="GLB", export_apply=True,
                  use_visible=True, export_cameras=False, export_lights=False,
                  export_animations=any(o.type == "ARMATURE" for o in bpy.context.scene.objects) and bool(bpy.data.actions),
                  export_rest_position_armature=False, export_yup=True)
        try:
            bpy.ops.export_scene.gltf(**kw)
        except TypeError:
            bpy.ops.export_scene.gltf(filepath=kw["filepath"], export_format="GLB", export_apply=True)
    if a.get("stats"):
        with open(a["stats"], "w", encoding="utf8") as f:
            json.dump(stats, f)
    print("BESHY_OK export", json.dumps(stats))


def cmd_export_as(a):
    """Full-quality export for use outside Beshy (game engines, other tools)."""
    fmt, out = a["format"], os.path.abspath(a["out"])
    if fmt == "glb":
        kw = dict(filepath=out, export_format="GLB", export_apply=True, use_visible=True, export_yup=True)
        try:
            bpy.ops.export_scene.gltf(**kw)
        except TypeError:
            bpy.ops.export_scene.gltf(filepath=out, export_format="GLB")
    elif fmt == "fbx":
        bpy.ops.export_scene.fbx(filepath=out, use_selection=False, use_visible=True, apply_scale_options="FBX_SCALE_ALL",
                                 object_types={"MESH", "ARMATURE", "EMPTY"}, use_mesh_modifiers=True,
                                 mesh_smooth_type="FACE", add_leaf_bones=False, bake_anim=False,
                                 path_mode="COPY", embed_textures=True)
    elif fmt == "obj":
        bpy.ops.wm.obj_export(filepath=out, apply_modifiers=True, export_materials=True, path_mode="COPY")
    elif fmt == "stl":
        bpy.ops.wm.stl_export(filepath=out, apply_modifiers=True)
    else:
        raise SystemExit("beshy: unknown export format " + fmt)
    print("BESHY_OK export_as", out)


def cmd_views(a):
    out = os.path.abspath(a.get("out", "checks"))
    os.makedirs(out, exist_ok=True)
    size = int(a.get("size", 900))
    clay = truthy(a.get("clay", 0))
    setup_studio(clay=clay)
    cam = make_camera()
    suffix = "_clay" if clay else ""
    names = [n.strip() for n in a.get("views", "three_quarter,front,right,back,left,top").split(",") if n.strip()]
    done = []
    for n in names:
        if n not in VIEW_DIRS:
            continue
        frame_camera(cam, VIEW_DIRS[n], 30, 1.0)
        p = os.path.join(out, n + suffix + ".png")
        render_to(p, cam, size, size)
        done.append(p)
    if a.get("cams") and os.path.exists(a["cams"]):
        with open(a["cams"], "r", encoding="utf8") as f:
            cams = json.load(f)
        for spec in cams:
            apply_cam_spec(cam, spec)
            asp = float(spec.get("aspect", 1.5))
            p = os.path.join(out, spec.get("name", "shot") + suffix + ".png")
            render_to(p, cam, size * asp if asp >= 1 else size, size if asp >= 1 else size / asp)
            done.append(p)
    print("BESHY_OK views\n" + "\n".join(done))


def cmd_render(a):
    with open(a["cam"], "r", encoding="utf8") as f:
        spec = json.load(f)
    setup_studio(clay=truthy(a.get("clay", 0)))
    cam = make_camera()
    apply_cam_spec(cam, spec)
    render_to(a["out"], cam, int(float(a.get("w", 1280))), int(float(a.get("h", 800))))
    print("BESHY_OK render", a["out"])


def cmd_turntable(a):
    """A 360 degree orbit of the whole scene as an H.264 MP4."""
    sc = bpy.context.scene
    setup_studio(clay=truthy(a.get("clay", 0)))
    size = max(256, min(2160, int(float(a.get("size", 1080)))))
    size -= size % 2
    fps = 30
    frames = max(24, min(600, int(float(a.get("seconds", 6)) * fps)))
    cam = make_camera()
    frame_camera(cam, (0.0, -1.0, 0.22), 30.0, 1.0)
    lo, hi = scene_bounds()
    c = (lo + hi) / 2
    pivot = bpy.data.objects.new("BeshyPivot", None)
    pivot.location = c
    sc.collection.objects.link(pivot)
    bpy.context.view_layer.update()
    for o in [cam] + [o for o in sc.objects if o.name.startswith("Beshy") and o.type == "LIGHT"]:
        mw = o.matrix_world.copy()
        o.parent = pivot
        o.matrix_world = mw
    sc.frame_start, sc.frame_end = 1, frames
    pivot.rotation_euler = (0, 0, 0)
    pivot.keyframe_insert("rotation_euler", frame=1)
    pivot.rotation_euler = (0, 0, math.radians(360))
    pivot.keyframe_insert("rotation_euler", frame=frames + 1)
    try:
        for fc in pivot.animation_data.action.fcurves:
            for k in fc.keyframe_points:
                k.interpolation = "LINEAR"
    except Exception as e:
        print("beshy: linear keys skipped:", e)
    r = sc.render
    sc.camera = cam
    r.resolution_x = r.resolution_y = size
    r.fps = fps
    try:
        sc.eevee.taa_render_samples = 12
    except Exception:
        pass
    r.image_settings.file_format = "FFMPEG"
    r.ffmpeg.format = "MPEG4"
    r.ffmpeg.codec = "H264"
    r.ffmpeg.constant_rate_factor = "HIGH"
    r.ffmpeg.audio_codec = "NONE"
    r.use_file_extension = False
    r.filepath = os.path.abspath(a["out"])
    bpy.ops.render.render(animation=True)
    print("BESHY_OK turntable", a["out"])


def cmd_inspect(a):
    dg = bpy.context.evaluated_depsgraph_get()
    objs = []
    for o in bpy.context.scene.objects:
        d = {"name": o.name, "type": o.type, "parent": o.parent.name if o.parent else None,
             "location": [round(v, 4) for v in o.matrix_world.translation],
             "dimensions": [round(v, 4) for v in o.dimensions],
             "visible": bool(o.visible_get())}
        if o.type == "MESH":
            d["verts"] = len(o.data.vertices)
            d["polys"] = len(o.data.polygons)
            d["modifiers"] = [m.type + ":" + m.name for m in o.modifiers]
            d["materials"] = [s.material.name if s.material else None for s in o.material_slots]
            d["shape_keys"] = len(o.data.shape_keys.key_blocks) if o.data.shape_keys else 0
            d["vertex_groups"] = len(o.vertex_groups)
            try:
                eo = o.evaluated_get(dg)
                ws = [eo.matrix_world @ Vector(c) for c in eo.bound_box]
                d["world_min"] = [round(min(w[i] for w in ws), 4) for i in range(3)]
                d["world_max"] = [round(max(w[i] for w in ws), 4) for i in range(3)]
            except Exception:
                pass
        elif o.type == "ARMATURE":
            d["bones"] = len(o.data.bones)
        objs.append(d)
    lo, hi = scene_bounds()
    info = {"file": bpy.data.filepath, "blender": bpy.app.version_string,
            "unit_scale": bpy.context.scene.unit_settings.scale_length,
            "bounds_min": [round(v, 4) for v in lo], "bounds_max": [round(v, 4) for v in hi],
            "objects": objs,
            "materials": [m.name for m in bpy.data.materials if m.users]}
    txt = json.dumps(info, indent=1)
    if a.get("out"):
        with open(a["out"], "w", encoding="utf8") as f:
            f.write(txt)
    print("BESHY_INSPECT_BEGIN\n" + txt + "\nBESHY_INSPECT_END")


if __name__ == "__main__":
    cmd, a = parse_args()
    fn = {"import": cmd_import, "export": cmd_export, "export_as": cmd_export_as, "views": cmd_views,
          "turntable": cmd_turntable, "render": cmd_render, "inspect": cmd_inspect}.get(cmd)
    if not fn:
        raise SystemExit("beshy_blender: unknown command " + cmd)
    try:
        fn(a)
    except SystemExit:
        raise
    except Exception:
        import traceback
        traceback.print_exc()
        print("BESHY_FAIL", cmd)
        sys.exit(3)
