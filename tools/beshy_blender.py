"""Beshy's Blender-side worker.

Run:  blender -b [file.blend] --python beshy_blender.py -- <command> [key=value ...] [@args.json]

Commands
  import   src=<model file or ''> out=<model.blend>      convert any model to a .blend ('' = empty scene)
  export   glb=<out.glb> thumb=<out.png> [size=512]      thumbnail + GLB for the Beshy viewport
  views    out=<dir> [size=900] [clay=1] [cams=<json>]    standard check renders (+ artist shot cameras)
  render   out=<png> cam=<json file> [w=..] [h=..]       one render from a given camera
  inspect  [out=<json>]                                   object / modifier / material summary

  gpu                                                      select a Cycles device before a bake script

Only import, explicit edits and budgeted generation save model changes.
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


def cmd_gpu(a):
    """Configure this Blender process only. Never write the artist's preferences."""
    scene = bpy.context.scene
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        available = {item[0] for item in prefs.get_device_types(bpy.context)}
        for backend in dict.fromkeys([prefs.compute_device_type, "OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"]):
            if backend == "NONE" or backend not in available:
                continue
            try:
                devices = prefs.get_devices_for_type(backend)
                names = [d.name for d in devices if d.type == backend]
                if names:
                    prefs.compute_device_type = backend
                    for device in devices:
                        device.use = device.type == backend
                    scene.cycles.device = "GPU"
                    print("BESHY_OK gpu", backend, ", ".join(names))
                    return
            except Exception as e:
                print("beshy:", backend, e)
        scene.cycles.device = "CPU"
    except Exception as e:
        print("beshy: Cycles GPU unavailable:", e)
    print("BESHY_OK gpu CPU fallback")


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


def triangle_counts():
    dg = bpy.context.evaluated_depsgraph_get()
    counts = {}
    for o in mesh_objects():
        obj = o.evaluated_get(dg)
        mesh = obj.data if obj.type == "MESH" else obj.to_mesh()
        try:
            if mesh is not None:
                counts[o] = len(mesh.loop_triangles)
        finally:
            if obj.type != "MESH":
                obj.to_mesh_clear()
    return counts


def fit_budget(counts, budget):
    """Only on a new generated model, before making its thumbnail or viewport copy."""
    total = sum(counts.values())
    if not budget or total <= budget:
        return counts
    # Avoid breaking deformation or erasing small separate parts to meet a low target.
    candidates = [(o, n) for o, n in counts.items() if n > 12 and o.type == "MESH"
                  and not o.data.shape_keys and not o.find_armature() and not o.library]
    room = sum(n - 12 for o, n in candidates)
    if not room:
        return counts
    fraction = max(0, 1 - (total - budget) / room)
    mods = []
    for o, n in candidates:
        mod = o.modifiers.new("Beshy triangle budget", "DECIMATE")
        mod.ratio = int(12 + (n - 12) * fraction) / n
        mods.append((o, mod))
    reduced = triangle_counts()
    if sum(reduced.values()) >= total or any(not reduced.get(o) for o, mod in mods):
        for o, mod in mods:
            o.modifiers.remove(mod)
        return counts
    bpy.ops.wm.save_mainfile()
    return reduced


def cmd_export(a):
    size = int(a.get("size", 512))
    counts = triangle_counts()
    final = fit_budget(counts, int(a.get("budget") or 0))
    stats = {"objects": len(counts), "triangles": sum(final.values())}
    if final != counts:
        stats["beforeBudget"] = sum(counts.values())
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
    """Full-quality export for use outside Beshy (game engines, other tools). Optional LOD files beside it."""
    fmt, out = a["format"], os.path.abspath(a["out"])
    global ENGINE
    ENGINE = str(a.get("engine") or "")
    export_one(fmt, out)
    base, ext = os.path.splitext(out)
    for i, pct in enumerate(a.get("lods") or [], 1):
        for o in bpy.context.scene.objects:
            if o.type != "MESH":
                continue
            if o.data.shape_keys:      # Decimate cannot run over shape keys: bake the current mix in (this copy is never saved)
                dg = bpy.context.evaluated_depsgraph_get()
                o.data = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
            m = o.modifiers.get("BeshyLOD") or o.modifiers.new("BeshyLOD", "DECIMATE")
            m.ratio = max(0.01, min(1.0, float(pct) / 100.0))
        export_one(fmt, "%s_LOD%d%s" % (base, i, ext))
    print("BESHY_OK export_as", out)


ENGINE = ""


def export_one(fmt, out):
    has_anim = any(o.type == "ARMATURE" for o in bpy.context.scene.objects) and bool(bpy.data.actions)
    if fmt == "glb":
        kw = dict(filepath=out, export_format="GLB", export_apply=True, use_visible=True, export_yup=True)
        try:
            bpy.ops.export_scene.gltf(**kw)
        except TypeError:
            bpy.ops.export_scene.gltf(filepath=out, export_format="GLB")
    elif fmt == "fbx":
        extra = {}
        if ENGINE == "unity":      # Unity wants unit scale baked and its own axes, or every import comes in rotated and x100
            extra = dict(apply_scale_options="FBX_SCALE_UNITS", bake_space_transform=True, axis_forward="-Z", axis_up="Y")
        elif ENGINE == "unreal":
            extra = dict(apply_scale_options="FBX_SCALE_ALL", use_tspace=True, axis_forward="-Y", axis_up="Z")
        else:
            extra = dict(apply_scale_options="FBX_SCALE_ALL")
        bpy.ops.export_scene.fbx(filepath=out, use_selection=False, use_visible=True, **extra,
                                 object_types={"MESH", "ARMATURE", "EMPTY"}, use_mesh_modifiers=True,
                                 mesh_smooth_type="FACE", add_leaf_bones=False, bake_anim=has_anim,
                                 path_mode="COPY", embed_textures=True)
    elif fmt == "obj":
        bpy.ops.wm.obj_export(filepath=out, apply_modifiers=True, export_materials=True, path_mode="COPY")
    elif fmt == "stl":
        bpy.ops.wm.stl_export(filepath=out, apply_modifiers=True)
    else:
        raise SystemExit("beshy: unknown export format " + fmt)


def mesh_report(o):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    r = {"name": o.name, "verts": len(bm.verts), "faces": len(bm.faces),
         "tris": sum(len(f.verts) - 2 for f in bm.faces),
         "nonmanifold": sum(1 for e in bm.edges if len(e.link_faces) > 2),
         "open_edges": sum(1 for e in bm.edges if len(e.link_faces) == 1),
         "loose_verts": sum(1 for v in bm.verts if not v.link_edges),
         "loose_edges": sum(1 for e in bm.edges if not e.link_faces),
         "zero_faces": sum(1 for f in bm.faces if f.calc_area() < 1e-12),
         "ngons": sum(1 for f in bm.faces if len(f.verts) > 4),
         "doubles": len(bmesh.ops.find_doubles(bm, verts=bm.verts, dist=1e-5)["targetmap"]),
         "no_uv": 0 if o.data.uv_layers else 1,
         "scale": [round(v, 4) for v in o.scale],
         "shape_keys": bool(o.data.shape_keys)}
    before = [f.normal.copy() for f in bm.faces]
    if bm.faces:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    r["flipped"] = sum(1 for f, n in zip(bm.faces, before) if f.normal.dot(n) < 0)
    # Duplicates that sit where separate parts touch are not a fault: merging them would weld the parts.
    r["touching"] = 0
    if r["doubles"]:
        n0 = r["nonmanifold"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        if sum(1 for e in bm.edges if len(e.link_faces) > 2) > n0:
            r["touching"], r["doubles"] = r["doubles"], 0
    bm.free()
    r["bad_scale"] = 1 if any(abs(abs(v) - 1) > 1e-3 for v in o.scale) else 0
    r["neg_scale"] = 1 if (o.scale[0] * o.scale[1] * o.scale[2]) < 0 else 0
    return r


CHECKS = [("nonmanifold", "bad", "edges shared by more than two faces"), ("zero_faces", "bad", "zero-area faces"),
          ("flipped", "bad", "faces pointing the wrong way"), ("loose_verts", "bad", "stray vertices"),
          ("loose_edges", "bad", "stray edges"), ("neg_scale", "bad", "objects with negative scale"),
          ("doubles", "warn", "duplicate vertices that could be merged"), ("bad_scale", "warn", "objects whose scale is not applied"),
          ("ngons", "warn", "faces with more than four sides"), ("no_uv", "warn", "objects without UVs"),
          ("touching", "info", "duplicate vertices where separate parts touch (normal for layered models, left alone)"),
          ("open_edges", "info", "open border edges (fine for clothes and hair, a hole if the mesh should be solid)")]
FIXABLE = ("zero_faces", "flipped", "loose_verts", "loose_edges", "doubles", "bad_scale")


def scene_report():
    objs = [mesh_report(o) for o in bpy.context.scene.objects if o.type == "MESH"]
    issues = []
    for key, level, text in CHECKS:
        n = sum(o[key] for o in objs)
        if n:
            issues.append({"key": key, "level": level, "text": text, "count": n,
                           "objects": [o["name"] for o in objs if o[key]][:6]})
    return {"objects": objs, "issues": issues, "tris": sum(o["tris"] for o in objs),
            "fixable": any(i["key"] in FIXABLE for i in issues)}


def cmd_check(a):
    rep = scene_report()
    with open(a["out"], "w", encoding="utf8") as f:
        json.dump(rep, f)
    print("BESHY_OK check", len(rep["issues"]))


def only(o):
    for x in bpy.context.scene.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def cmd_gameready(a):
    """Deterministic export hygiene: pivot on the ground, transforms applied, tidy names, no empty material slots."""
    import re
    sc = bpy.context.scene
    done, notes = [], []
    has_rig = any(o.type == "ARMATURE" for o in sc.objects)
    ren = 0
    for coll in (sc.objects, bpy.data.materials):
        for x in list(coll):
            n = re.sub(r"[^A-Za-z0-9_]+", "_", x.name).strip("_") or "Unnamed"
            if n != x.name:
                x.name = n
                ren += 1
    if ren:
        done.append("renamed %d objects or materials to plain letters, digits and underscores" % ren)
    slots = 0
    for o in [o for o in sc.objects if o.type == "MESH"]:
        before = len(o.material_slots)
        only(o)
        try:
            bpy.ops.object.material_slot_remove_unused()
        except Exception as e:
            print("beshy: slots", o.name, e)
        slots += before - len(o.material_slots)
    if slots:
        done.append("removed %d unused material slots" % slots)
    lo, hi = scene_bounds()
    off = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    if off.length > 1e-4:
        for o in [o for o in sc.objects if o.parent is None]:
            o.matrix_world.translation = o.matrix_world.translation - off
        bpy.context.view_layer.update()
        done.append("moved the model so it stands on the ground, centred on the origin (it was off by %.3f, %.3f, %.3f m)" % tuple(off))
    if has_rig:
        notes.append("transforms were not applied because the model is rigged; applying them would break the skeleton")
    else:
        n = 0
        for o in [o for o in sc.objects if o.type == "MESH" and o.data.users == 1]:
            m = o.matrix_world
            if o.parent is None and (m.translation.length > 1e-5 or any(abs(v - 1) > 1e-4 for v in o.scale)
                                     or any(abs(v) > 1e-5 for v in o.rotation_euler)):
                only(o)
                try:
                    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
                    n += 1
                except Exception as e:
                    notes.append("could not apply transforms on %s (%s)" % (o.name, e))
        if n:
            done.append("applied location, rotation and scale on %d object%s, so every pivot is at the ground centre" % (n, "" if n == 1 else "s"))
    lo, hi = scene_bounds()
    h = hi.z - lo.z
    if h < 0.02 or h > 100:
        notes.append("the model is %.3f m tall, which looks like a unit mistake; check its real size before exporting" % h)
    rep = scene_report()
    for i in rep["issues"]:
        if i["key"] in ("no_uv", "flipped", "nonmanifold", "zero_faces", "neg_scale"):
            notes.append("%s: %s (see Mesh health)" % (i["text"], format(i["count"], ",")))
    summary = "Game-ready pass, no AI involved. " + ("\n\n" + "\n".join("- " + d[0].upper() + d[1:] for d in done) if done else "Nothing needed changing.")
    if notes:
        summary += "\n\nStill to look at:\n" + "\n".join("- " + x[0].upper() + x[1:] for x in notes)
    summary += "\n\nSize: %.2f x %.2f x %.2f m, %s triangles." % (hi.x - lo.x, hi.y - lo.y, h, format(rep["tris"], ","))
    bpy.ops.wm.save_mainfile()
    with open(a["out"], "w", encoding="utf8") as f:
        json.dump({"summary": summary}, f)
    print("BESHY_OK gameready")


def cmd_parts(a):
    """Deterministic split: one object per material."""
    sc = bpy.context.scene
    made = []
    for o in [o for o in sc.objects if o.type == "MESH" and len(o.material_slots) > 1]:
        before = set(sc.objects)
        only(o)
        try:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.separate(type="MATERIAL")
            bpy.ops.object.mode_set(mode="OBJECT")
        except Exception as e:
            print("beshy: separate", o.name, e)
            continue
        for p in [o] + [x for x in sc.objects if x not in before]:
            only(p)
            try:
                bpy.ops.object.material_slot_remove_unused()
            except Exception:
                pass
            mat = p.material_slots[0].material if p.material_slots and p.material_slots[0].material else None
            if mat:
                p.name = mat.name
                p.data.name = mat.name
            made.append((p.name, sum(len(f.vertices) - 2 for f in p.data.polygons)))
    made.sort(key=lambda x: -x[1])
    if made:
        summary = ("Split by material, no AI involved: %d parts.\n\n" % len(made)
                   + "\n".join("%s: %s triangles" % (n, format(t, ",")) for n, t in made[:40]))
    else:
        summary = "Nothing to split: no object uses more than one material."
    bpy.ops.wm.save_mainfile()
    with open(a["out"], "w", encoding="utf8") as f:
        json.dump({"summary": summary}, f)
    print("BESHY_OK parts")


def cmd_cleanup(a):
    """Deterministic mesh repair: no AI. Merges duplicates, removes strays and degenerate faces, fixes normals, applies scale."""
    import bmesh
    from mathutils import Matrix
    before = scene_report()
    skipped = []
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        me = o.data
        bm = bmesh.new()
        bm.from_mesh(me)
        loose = [v for v in bm.verts if not v.link_edges]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context="VERTS")
        le = [e for e in bm.edges if not e.link_faces]
        if le:
            bmesh.ops.delete(bm, geom=le, context="EDGES")
        if not me.shape_keys:
            bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
        # Merging duplicates is only safe if it does not weld separate parts into edges with three or more faces.
        t = bm.copy()
        n0 = sum(1 for e in t.edges if len(e.link_faces) > 2)
        dup = len(bmesh.ops.find_doubles(t, verts=t.verts, dist=1e-5)["targetmap"])
        bmesh.ops.remove_doubles(t, verts=t.verts, dist=1e-5)
        merge_ok = sum(1 for e in t.edges if len(e.link_faces) > 2) <= n0
        t.free()
        if dup and not merge_ok:
            skipped.append("left %s duplicate vertices on %s alone, because merging them would weld separate parts together"
                           % (format(dup, ","), o.name))
        bm.to_mesh(me)
        bm.free()
        me.update()
        # Operators (not bmesh) for these two, because they keep shape keys intact.
        for x in bpy.context.scene.objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        try:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            if merge_ok:
                bpy.ops.mesh.remove_doubles(threshold=1e-5)
            bpy.ops.mesh.normals_make_consistent(inside=False)
            bpy.ops.object.mode_set(mode="OBJECT")
        except Exception as e:
            skipped.append("could not edit %s (%s)" % (o.name, e))
        if any(abs(abs(v) - 1) > 1e-3 for v in o.scale):
            rigged = o.parent is not None or o.children or any(m.type == "ARMATURE" for m in o.modifiers)
            if rigged:
                skipped.append("left the scale of %s alone because it is rigged or parented" % o.name)
            elif me.users > 1:
                skipped.append("left the scale of %s alone because its mesh is shared" % o.name)
            else:
                try:
                    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
                except Exception as e:
                    skipped.append("could not apply the scale of %s (%s)" % (o.name, e))
    bpy.context.view_layer.update()
    after = scene_report()
    b = {i["key"]: i["count"] for i in before["issues"]}
    c = {i["key"]: i["count"] for i in after["issues"]}
    lines = []
    for key, _, text in CHECKS:
        if b.get(key, 0) != c.get(key, 0):
            lines.append("%s: %s before, %s after" % (text[0].upper() + text[1:].split(" (")[0], format(b.get(key, 0), ","), format(c.get(key, 0), ",")))
    summary = "Automatic mesh cleanup, no AI involved. " + ("\n\n" + "\n".join(lines) if lines else "Nothing needed fixing.")
    if skipped:
        summary += "\n\nNot done: " + "; ".join(skipped) + "."
    summary += "\n\nTriangles: %s before, %s after." % (format(before["tris"], ","), format(after["tris"], ","))
    bpy.ops.wm.save_mainfile()
    with open(a["out"], "w", encoding="utf8") as f:
        json.dump({"summary": summary, "before": before["issues"], "after": after["issues"]}, f)
    print("BESHY_OK cleanup")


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
    try:        # an even speed: Blender 5 has no action.fcurves to change afterwards
        bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    except Exception:
        pass
    pivot.rotation_euler = (0, 0, 0)
    pivot.keyframe_insert("rotation_euler", frame=1)
    pivot.rotation_euler = (0, 0, math.radians(360))
    pivot.keyframe_insert("rotation_euler", frame=frames + 1)
    try:
        for fc in getattr(pivot.animation_data.action, "fcurves", ()):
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
    if hasattr(r.image_settings, "media_type"):     # Blender 5 lists video formats only after this
        r.image_settings.media_type = "VIDEO"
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
            "triangles": sum(triangle_counts().values()),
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
    fn = {"gpu": cmd_gpu, "import": cmd_import, "export": cmd_export, "export_as": cmd_export_as, "views": cmd_views,
          "turntable": cmd_turntable, "check": cmd_check, "cleanup": cmd_cleanup, "gameready": cmd_gameready, "parts": cmd_parts, "render": cmd_render, "inspect": cmd_inspect}.get(cmd)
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
