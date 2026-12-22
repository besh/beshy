"""Working on more than one model at a time: variations of a model, and checking that a set of models matches.

Variations are ordinary assets that carry a `vary` record in asset.json. Until the artist keeps one it stays out of the library
lists (hidden()), and it lives on the variations page of the model it came from.

The set check reads each model's viewport copy (model.glb) directly, so it is quick and needs neither Blender nor an AI.
"""
import json, math, os, re, shutil, struct, time

core = None                 # the beshy_server module, set by init()
MAX_VARY = 6


def init(module):
    global core
    core = module


def hidden(a):
    """A variation nobody has kept yet."""
    v = a.get("vary")
    return bool(v and not v.get("kept"))


# ------------------------------------------------------------------ variations
KEEP = {"size": "Overall size: the finished bounding box stays within 3% of the original's on every axis.",
        "colours": "Colours: the same palette, used for the same kinds of parts. No new hues.",
        "silhouette": "Silhouette: the outline from the front and the side matches the original.",
        "layout": "Layout: the same functional parts, in the same places."}
HOW_FAR = {
    1: ("the same object with new details",
        "Keep the original's design. What changes is what an artist would vary between two copies in the same game: small parts, "
        "trims, panel lines, fittings, wear, markings, material accents. Side by side they read as the same product in another version."),
    2: ("a clear redesign of the same object",
        "It is still the same kind of object with the same purpose and roughly the same main parts, but the forms are redesigned. "
        "Someone who sees both must notice the difference at thumbnail size, from shape and not only from colour."),
    3: ("a new design from the same family",
        "Design a new object that does the same job. Its silhouette, construction and arrangement of parts are your own. What it "
        "shares with the original is the art style: how proportions are exaggerated, edge softness, density of detail, materials and finish.")}
# Each variation gets its own thing to push, so separate agents do not all arrive at the same idea.
ANGLES = ["Proportions. Change where the mass sits: what is big, what is small, how tall or squat it stands.",
          "Shape language. If the original is boxy, go rounder; if it is round, go more angular. Carry it through every part.",
          "Construction. Change how it is put together and how its main parts connect, open or are held.",
          "One hero feature. Pick a single part, make it the thing people remember, and calm everything else down.",
          "Simplify. Say the same with fewer, larger, cleaner forms.",
          "Heavy duty. Build it for rougher use: guards, thicker sections, bigger fixings, reinforced corners."]


def new_variations(aid, b):
    """Creates the variation assets and starts one job for each."""
    base = str(b.get("base") or "")
    a = core.load_asset(aid)
    if base not in [v["id"] for v in a["versions"]]:
        raise RuntimeError("That version no longer exists.")
    mix = b.get("from") or []
    if mix:
        picks = []
        for x in mix[:5]:
            s = core.load_asset(str(x.get("asset") or "")) if re.fullmatch(r"[a-z0-9\-]+", str(x.get("asset") or "")) else None
            if not s or str(x.get("version")) not in [v["id"] for v in s["versions"]]:
                raise RuntimeError("One of the models to combine is no longer there.")
            picks.append({"asset": s["id"], "version": str(x["version"]), "label": str(x.get("label") or s["name"])[:80]})
        if not str(b.get("prompt") or "").strip():
            raise RuntimeError("Say what to take from each one.")
        n = 1
    else:
        n = max(1, min(MAX_VARY, int(b.get("count") or 3)))
    far = max(1, min(3, int(b.get("far") or 2)))
    core.resolve_task("vary", b.get("ai"))
    with core.LOCK:
        room = core.MAX_QUEUE - sum(1 for j in core.JOBS.values() if j.status in core.LIVE)
        if n > room:
            raise RuntimeError("There is room for %d more AI jobs right now. Make fewer variations or wait for some to finish." % room)
        used = [x["vary"].get("n") or 0 for x in core.list_assets() if (x.get("vary") or {}).get("asset") == aid]
        start = max(used, default=0) + 1
        out = []
        for i in range(n):
            num = start + i
            name = "%s variation %d" % (a["name"], num)
            nid = core.new_asset(name, a.get("folder") or "", "variation", a.get("project") or "")
            rec = {"asset": aid, "version": base, "n": num, "far": far, "rough": bool(b.get("rough")), "kept": False}
            if mix:
                rec["mix"] = [p["label"] for p in picks]
            p = os.path.join(core.asset_dir(nid), "asset.json")
            core.write_json(p, dict(core.read_json(p), vary=rec))
            payload = {"src": {"asset": aid, "version": base}, "vary": rec, "i": i + 1, "of": n, "ai": b.get("ai"),
                       "keep": [k for k in (b.get("keep") or []) if k in KEEP], "keepNote": str(b.get("keepNote") or "")[:2000],
                       "prompt": str(b.get("prompt") or "")[:4000]}
            if mix:
                payload["mix"] = picks
            try:
                job = core.start_job("vary", nid, payload, "Making " + name)
            except Exception:
                shutil.rmtree(core.asset_dir(nid), ignore_errors=True)
                raise
            out.append({"job": job.public(), "asset": nid})
    return {"made": out}


def starts_from_copy(payload):
    """Small changes edit a copy of the original; bigger ones start from an empty scene, so the old shape does not linger."""
    return not payload.get("mix") and int(payload["vary"]["far"]) < 3


def _facts(a, vid):
    st = next(v for v in a["versions"] if v["id"] == vid).get("stats") or {}
    out = []
    if st.get("size"):
        out.append("%s m (x, y, z)" % " x ".join("%.3g" % n for n in st["size"]))
    if st.get("triangles"):
        out.append("%d triangles" % st["triangles"])
    return ", ".join(out)


def _bring(d, name, aid, vid, clay=True):
    """Copies a model into input/<name>/ with pictures of it."""
    a = core.load_asset(aid)
    src = os.path.join(core.version_dir(aid, vid), "model.blend")
    if not a or not os.path.isfile(src):
        raise RuntimeError("The model this was going to be made from is no longer in the library.")
    sd = os.path.join(d, "input", name)
    os.makedirs(sd, exist_ok=True)
    blend = os.path.join(sd, "model.blend")
    shutil.copy2(src, blend)
    for c in ((0, 1) if clay else (0,)):
        core.blender_run(blend, "views", {"out": sd, "views": "three_quarter,right,front,back", "size": 1000, "clay": c})
    return a


ROUGH = """- This is a ROUGH pass. The artist is comparing several ideas and will only have the best ones finished, so speed matters more than polish.
- Get the big forms, the proportions, the colours and the one or two features that carry the idea. Leave out small details: screws,
  grooves, stitching, wear.
- Parts may simply sit inside each other. Do not fuse them, do not run a weld check, do not unwrap UVs. A Bevel modifier on the larger
  edges is enough.
- One build script, one round of check renders (two or three views), one round of fixes, then stop."""


def write_vary_brief(d, asset, payload, blender, ver):
    inp = os.path.join(d, "input")
    os.makedirs(inp, exist_ok=True)
    v, src, mix = payload["vary"], payload["src"], payload.get("mix") or []
    rough = bool(v.get("rough"))
    copy = starts_from_copy(payload)
    L = ["# Beshy variation brief", ""]
    if mix:
        L += ["Build one new 3D model, **%s**, that combines parts of the models below the way the artist asks." % asset["name"], "",
              "## What the artist wants", payload["prompt"].strip(), "", "## Files in this folder",
              "- `model.blend` - an empty scene. Build the combined model in it and save back to this exact file."]
        for i, p in enumerate(mix, 1):
            a = _bring(d, "pick_%d" % i, p["asset"], p["version"], clay=False)
            L.append("- `input/pick_%d/model.blend` - **%s** (%s). Pictures of it are in the same folder." % (i, p["label"], _facts(a, p["version"])))
        L += ["", "## How to combine them",
              "- Look at every picture first, then open each file and find the objects or faces that make up the parts the artist named.",
              "- Bring those parts in from the files (append them, then cut away what is not wanted) instead of modelling them again from memory. "
              "They must be recognisable as the ones the artist picked.",
              "- Make them belong together: adjust scale, connections and proportions where parts meet, and settle on one set of materials and "
              "one level of detail. It has to look designed as one object.",
              "- For anything the artist did not mention, follow whichever model the main body comes from."]
    else:
        base = _bring(d, "original", src["asset"], src["version"])
        title, text = HOW_FAR[int(v["far"])]
        L += ["The artist has a 3D model, **%s**, and wants to see variations of it. Make one: %s." % (base["name"], title), "",
              "## Files in this folder",
              "- `model.blend` - " + ("a copy of the original. Change it into the variation and save back to this exact file. Rebuild parts freely where that is quicker."
                                      if copy else "an empty scene. Build the variation in it and save back to this exact file."),
              "- `input/original/model.blend` - the original (%s). Pictures of it, lit and in clay (`*_clay.png`), are in the same folder. Never save over it."
              % _facts(base, src["version"])]
        rd = os.path.join(core.asset_dir(base["id"]), "refs")
        for fn in base.get("refs", []):
            shutil.copy2(os.path.join(rd, fn), os.path.join(inp, fn))
            L.append("- `input/%s` - art the original was made from. Background only; do not simply build this again." % fn)
        L += ["", "## How far to go", text]
        if payload.get("prompt", "").strip():
            L += ["", "## What the artist asked for in all variations", payload["prompt"].strip()]
        n = int(payload.get("of") or 1)
        mine = ANGLES[(int(v["n"]) - 1) % len(ANGLES)]
        L += ["", "## Your angle"]
        if n > 1:
            L.append("Other agents are making %d more variations of the same original at this moment, and the artist will see them all side by "
                     "side. So that they come out different, each has its own angle. Yours:" % (n - 1))
        L += ["**%s**" % mine, "It comes after the artist's own words above. Where they point elsewhere, follow the artist and use the angle for what is left open."]
        L += ["- Take the style from the original: measure its bevel widths, thickness of thin parts, density of detail, and reuse its materials "
              "where the surface is the same."]
    locks = [KEEP[k] for k in payload.get("keep") or []] + [x.strip(" -") for x in (payload.get("keepNote") or "").splitlines() if x.strip(" -")]
    if locks:
        L += ["", "## Must not change", "These are fixed, however far the rest goes. Compare against the original at the end."] + ["- " + x for x in locks]
    elif not mix:
        L += ["", "Nothing is locked, but keep it a sensible size for what it is: the same real-world scale as the original."]
    L += ["", "## How to build it"]
    rules = core.common_rules()
    if rough:
        L.append(ROUGH)
        rules = re.sub(r"- Keep the model welded\..*?split the model into parts\.\n", "", rules, flags=re.S)
    elif copy:
        L.append("- Finish it to the same quality as the original: no gaps, no stray pieces, bevelled edges, clean shading.")
    else:
        L += core.build_rules()
    L += ["- Same conventions as the original: ground at Z = 0 if it stands there, same facing direction, same naming style.",
          "- No leftover cameras, lights or default objects.", "",
          core.tool_lines(blender).format(ver=ver, q='"%s"' % blender, t='"%s"' % core.BTOOL, shots="", cams=""),
          rules.replace("one or two plain sentences per note saying what you changed",
                        "first line: a name for this variation in two to five words. Then two or three plain sentences on what makes it different")]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L + core.project_style_lines(asset, inp)))


def finish_lines():
    """The task section for turning a rough variation into a finished model."""
    return ["## Task: finish this rough model",
            "This is a rough pass the artist picked out of several. Make the finished model from it:",
            "- Keep its design: silhouette, proportions, scale, colours and layout are approved. Do not redesign it.",
            "- Shape every placeholder part properly, and add the secondary forms and small details a finished version would have (seams, rims, "
            "fasteners, grips, vents, layered thickness), most where the eye lands.",
            "- Give each real-world material its own material with believable roughness and metallic values.",
            "", "How to build it:"] + core.build_rules() + ["- In SUMMARY.md say in two or three sentences what you added."]


# ------------------------------------------------------------------ reading a model.glb
def _glb(path):
    with open(path, "rb") as f:
        head = f.read(12)
        if head[:4] != b"glTF":
            raise ValueError("not a glb")
        js, bin_ = None, b""
        while True:
            h = f.read(8)
            if len(h) < 8:
                break
            n, t = struct.unpack("<II", h)
            data = f.read(n)
            if t == 0x4E4F534A:
                js = json.loads(data)
            elif t == 0x004E4942:
                bin_ = data
    return js, bin_


_TYPES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def _accessor(np, g, bin_, i):
    a = g["accessors"][i]
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    dt = np.dtype(_TYPES[a["componentType"]])
    if "bufferView" not in a:
        return np.zeros((a["count"], comps), dt)
    bv = g["bufferViews"][a["bufferView"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    step = bv.get("byteStride") or dt.itemsize * comps
    if step == dt.itemsize * comps:
        return np.frombuffer(bin_, dt, a["count"] * comps, off).reshape(-1, comps)
    raw = np.frombuffer(bin_, np.uint8, step * (a["count"] - 1) + dt.itemsize * comps, off)
    ix = np.arange(a["count"])[:, None] * step + np.arange(dt.itemsize * comps)[None, :]
    return raw[ix].copy().view(dt).reshape(-1, comps)


def _matrix(np, n):
    if n.get("matrix"):
        return np.array(n["matrix"], float).reshape(4, 4).T
    m = np.eye(4)
    x, y, z, w = n.get("rotation") or (0, 0, 0, 1)
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m[:3, :3] = r * np.array(n.get("scale") or (1, 1, 1))
    m[:3, 3] = n.get("translation") or (0, 0, 0)
    return m


def _hex(rgb):
    f = lambda c: 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055
    return "#" + "".join("%02x" % max(0, min(255, round(255 * f(max(0.0, c))))) for c in rgb)


def read_facts(path):
    """Size, ground, triangles, UVs and how much of the surface each flat colour covers. Y is up in a glb."""
    import numpy as np         # comes with every Blender's Python
    g, bin_ = _glb(path)
    mats = g.get("materials") or []
    lo, hi = np.full(3, np.inf), np.full(3, -np.inf)
    cover, tris, no_uv, used = {}, 0, 0, set()
    skinned = False

    def walk(i, parent):
        nonlocal lo, hi, tris, no_uv, skinned
        n = g["nodes"][i]
        m = parent @ _matrix(np, n)
        if "mesh" in n:
            world = np.eye(4) if "skin" in n else m      # a skinned mesh is placed by its bones, not by its node
            skinned = skinned or "skin" in n
            for p in g["meshes"][n["mesh"]]["primitives"]:
                if p.get("mode", 4) != 4 or "POSITION" not in p["attributes"]:
                    continue
                v = _accessor(np, g, bin_, p["attributes"]["POSITION"]).astype(float) @ world[:3, :3].T + world[:3, 3]
                ix = _accessor(np, g, bin_, p["indices"]).reshape(-1) if "indices" in p else np.arange(len(v))
                t = v[ix[:len(ix) // 3 * 3].astype(np.int64)].reshape(-1, 3, 3)
                if not len(t):
                    continue
                lo, hi = np.minimum(lo, t.min((0, 1))), np.maximum(hi, t.max((0, 1)))
                tris += len(t)
                no_uv += 0 if "TEXCOORD_0" in p["attributes"] else len(t)
                k = p.get("material", -1)
                used.add(k)
                cover[k] = cover.get(k, 0) + float(np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1).sum()) / 2
        for c in n.get("children") or []:
            walk(c, m)

    for i in (g.get("scenes") or [{}])[g.get("scene", 0)].get("nodes") or []:
        walk(i, np.eye(4))
    if not tris:
        return None
    total, colours, textured = sum(cover.values()) or 1, {}, 0.0
    for k, area in cover.items():
        pbr = (mats[k].get("pbrMetallicRoughness") or {}) if 0 <= k < len(mats) else {}
        if pbr.get("baseColorTexture"):
            textured += area / total
        else:
            h = _hex((pbr.get("baseColorFactor") or (1, 1, 1, 1))[:3])
            colours[h] = colours.get(h, 0) + area / total
    size = hi - lo
    return {"size": [round(float(size[0]), 4), round(float(size[2]), 4), round(float(size[1]), 4)],      # width, depth, height
            "ground": round(float(lo[1]), 4), "off": round(float(math.hypot((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2)), 4),
            "tris": tris, "noUV": round(no_uv / tris, 3), "materials": len(used), "textured": round(textured, 3), "skinned": skinned,
            "colours": sorted(([h, round(s, 3)] for h, s in colours.items() if s >= 0.01), key=lambda x: -x[1])[:16]}


FACTS_V = 1


def facts(aid, vid):
    d = core.version_dir(aid, vid)
    glb, cache = os.path.join(d, "model.glb"), os.path.join(d, "facts.json")
    if not os.path.isfile(glb):
        return None
    key = [FACTS_V, int(os.path.getmtime(glb)), os.path.getsize(glb)]
    c = core.read_json(cache)
    if c and c.get("key") == key:
        return c["facts"]
    try:
        f = read_facts(glb)
    except Exception as e:
        core.log("could not read", glb, repr(e))
        f = None
    core.write_json(cache, {"key": key, "facts": f})
    return f


# ------------------------------------------------------------------ set check
def oklab(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    l, m, s = [max(0.0, x) ** (1 / 3) for x in (0.4122214708 * r + 0.5363325363 * g + 0.0514459945 * b,
                                                0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
                                                0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)]
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def apart(a, b):
    """How different two colours look. Lightness counts for less: a darker shade of a colour still belongs to it."""
    return math.sqrt(0.35 * (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


def median(xs):
    s = sorted(xs)
    return (s[len(s) // 2] + s[(len(s) - 1) // 2]) / 2 if s else 0


def fmt_m(v):
    return "%.0f mm" % (v * 1000) if v < 0.1 else "%.0f cm" % (v * 100) if v < 1 else "%.2f m" % v if v < 10 else "%.0f m" % v


def set_members(project="", folder=None):
    return [a for a in core.list_assets() if a["versions"] and not hidden(a)
            and (not project or (not a.get("project") if project == "-" else a.get("project") == project))
            and (folder is None or (a.get("folder") or "") == folder)]


def set_check(project="", folder=None, budget=0):
    """Compares every model's newest version with the rest of the set. Each issue says what is off and how to put it right."""
    rows = []
    for a in set_members(project, folder):
        v = a["versions"][-1]
        f = facts(a["id"], v["id"])
        rows.append({"id": a["id"], "name": a["name"], "version": v["id"], "t": v.get("t", 0), "facts": f, "issues": []})
    ok = [r for r in rows if r["facts"]]
    n, general = len(ok), []
    for r in rows:
        if not r["facts"]:
            r["issues"].append({"key": "read", "level": "bad", "text": "No readable surface in this model.", "fix": None})

    def report(key, found, everyone):
        """found: [(row, level, text, fix)]. When half the set is off there is no norm to be off from, so say that once instead."""
        if len(found) > 2 and len(found) > n * 0.4:
            general.append({"key": key, "text": everyone % {"n": len(found), "of": n}})
        else:
            for r, level, text, fix in found:
                r["issues"].append({"key": key, "level": level, "text": text, "fix": fix})

    big = lambda r: max(r["facts"]["size"])
    if n >= 3:
        # Triangles: compared with models of about the same size, because a truck may well have more than a cup.
        mid_big = median([big(r) for r in ok])
        found = []
        for r in ok:
            t, near = r["facts"]["tris"], [o["facts"]["tris"] for o in ok if o is not r and 1 / 3 <= big(o) / max(big(r), 1e-9) <= 3]
            m = median(near if len(near) >= 3 else [o["facts"]["tris"] for o in ok if o is not r])
            if budget and t > budget:
                continue
            if t > 4 * m and t - m > 3000:
                found.append((r, "bad" if t > 10 * m else "warn", "%s triangles. Models of its size here have about %s." % (format(t, ","), format(int(m), ",")),
                              {"do": "retopo", "target": int(m * 1.5)}))
            elif t < m / 10 and m > 1500:
                found.append((r, "warn", "Only %s triangles. Models of its size here have about %s, so it may look unfinished beside them."
                              % (format(t, ","), format(int(m), ",")), {"do": "refine"}))
        report("tris", found, "Triangle counts are all over the place: %(n)d of %(of)d models are far from the middle. A budget would help.")
        # Scale: only the mistakes a computer can be sure about. The AI look judges real-world size.
        found = []
        for r in ok:
            q = big(r) / max(mid_big, 1e-9)
            for k in (100, 1000):
                if q > 30 and big(r) > 15 and 0.02 <= big(r) / k <= 15:
                    found.append((r, "bad", "%s on its longest side, %.0f times the usual here. Probably exported in the wrong units (%s if %d times smaller)."
                                  % (fmt_m(big(r)), q, fmt_m(big(r) / k), k), {"do": "note", "text": "Scale the whole model to 1/%d of its size, about %s on its longest side. Apply the scale and change nothing else." % (k, fmt_m(big(r) / k))}))
                    break
                if q < 1 / 30 and big(r) < 0.05 and 0.05 <= big(r) * k <= 15:
                    found.append((r, "bad", "Only %s on its longest side, far smaller than the rest. Probably exported in the wrong units (%s if %d times larger)."
                                  % (fmt_m(big(r)), fmt_m(big(r) * k), k), {"do": "note", "text": "Scale the whole model up %d times, to about %s on its longest side. Apply the scale and change nothing else." % (k, fmt_m(big(r) * k))}))
                    break
        for r, level, text, fix in found:
            r["issues"].append({"key": "scale", "level": level, "text": text, "fix": fix})
        # Ground and origin: the convention is whatever most of the set does.
        tol = lambda r: max(0.01, 0.03 * r["facts"]["size"][2])
        stands = [r for r in ok if abs(r["facts"]["ground"]) <= tol(r)]
        if len(stands) >= n * 0.6:
            for r in ok:
                g = r["facts"]["ground"]
                if r not in stands:
                    r["issues"].append({"key": "ground", "level": "warn", "fix": {"do": "gameready"},
                                        "text": "%s %s the ground. The others stand on it." % (("Floats", fmt_m(g) + " above") if g > 0 else ("Sinks", fmt_m(-g) + " into"))})
        wide = lambda r: max(0.05, 0.35 * max(r["facts"]["size"][:2]))
        centred = [r for r in ok if r["facts"]["off"] <= wide(r)]
        if len(centred) >= n * 0.6:
            for r in ok:
                if r not in centred:
                    r["issues"].append({"key": "origin", "level": "warn", "fix": {"do": "gameready"},
                                        "text": "Sits %s away from its origin, so it will land in the wrong place in an engine." % fmt_m(r["facts"]["off"])})
        # Flat colours or image textures: flag the few that do it the other way.
        tex, flat = [r for r in ok if r["facts"]["textured"] >= 0.5], [r for r in ok if r["facts"]["textured"] < 0.05]
        if tex and len(tex) <= n * 0.25:
            for r in tex:
                r["issues"].append({"key": "finish", "level": "warn", "text": "Uses image textures. Most of this set is flat colours.", "fix": None})
        elif flat and len(flat) <= n * 0.25:
            for r in flat:
                r["issues"].append({"key": "finish", "level": "warn", "text": "Flat colours only. Most of this set has image textures.", "fix": {"do": "texture"}})
        nouv = [r for r in ok if r["facts"]["noUV"] > 0.02]
        report("uv", [(r, "warn", "Has no UVs. The others do.", {"do": "uv"}) for r in nouv], "%(n)d of %(of)d models have no UVs.")
        mm = median([r["facts"]["materials"] for r in ok])
        report("materials", [(r, "warn", "%d materials. The usual here is %d. Each one is an extra draw call." % (r["facts"]["materials"], round(mm)),
                              {"do": "note", "text": "Merge materials that look nearly the same, down to about %d in total. The model must look the same as before." % max(4, round(mm * 1.5))})
                             for r in ok if r["facts"]["materials"] >= 10 and r["facts"]["materials"] > 3 * mm], "%(n)d of %(of)d models have far more materials than the rest.")
    if budget:
        for r in ok:
            if r["facts"]["tris"] > budget:
                r["issues"].append({"key": "tris", "level": "bad" if r["facts"]["tris"] > 2 * budget else "warn", "fix": {"do": "retopo", "target": int(budget)},
                                    "text": "%s triangles, over your budget of %s." % (format(r["facts"]["tris"], ","), format(int(budget), ","))})
    # Colours: the set's palette is every colour that more than one model uses.
    groups = []
    for r in ok:
        for h, share in r["facts"]["colours"]:
            if share < 0.02:
                continue
            lab = oklab(h)
            best = min(groups, key=lambda g: apart(g["lab"], lab), default=None)
            if best is None or apart(best["lab"], lab) > 0.055:
                best = {"lab": lab, "hex": h, "top": 0, "share": 0.0, "models": {}}
                groups.append(best)
            best["models"][r["id"]] = best["models"].get(r["id"], 0) + share
            best["share"] += share
            if share > best["top"]:
                best["hex"], best["top"] = h, share
    shared = [g for g in groups if len(g["models"]) > 1]
    coloured = [r for r in ok if r["facts"]["textured"] < 0.5]
    if len(coloured) >= 4 and shared:
        found = []
        for r in coloured:
            odd = []
            for h, share in r["facts"]["colours"]:
                lab = oklab(h)
                others = [oklab(h2) for o in coloured if o is not r for h2, s2 in o["facts"]["colours"] if s2 >= 0.02]
                if share >= 0.08 and math.hypot(lab[1], lab[2]) > 0.05 and min(apart(lab, x) for x in others) > 0.09:
                    near = min(shared, key=lambda g: apart(g["lab"], lab))
                    odd.append((h, share, near["hex"]))
            if odd:
                found.append((r, "warn", "%s on %d%% of it, and on nothing else in the set." % (" and ".join(h for h, _, _ in odd), round(100 * sum(s for _, s, _ in odd))),
                              {"do": "note", "text": "Bring the colours in line with the rest of the set: " + ", ".join("change %s to a colour close to %s" % (h, x) for h, _, x in odd)
                               + ". Change nothing else."}))
                found[-1][0]["odd"] = [h for h, _, _ in odd]
        report("colour", found, "There is no shared palette: %(n)d of %(of)d models have a main colour that nothing else uses.")
    level = {"bad": 0, "warn": 1}
    for r in rows:
        r["issues"].sort(key=lambda i: level[i["level"]])
    rows.sort(key=lambda r: (-sum(3 if i["level"] == "bad" else 1 for i in r["issues"]), r["name"].lower()))
    pal = sorted(shared, key=lambda g: (-len(g["models"]), -g["share"]))[:14]
    return {"models": rows, "general": general, "palette": [{"hex": g["hex"], "models": len(g["models"])} for g in pal],
            "median": {"tris": int(median([r["facts"]["tris"] for r in ok])), "size": median([big(r) for r in ok])},
            "ai": core.read_json(look_file(project, folder))}


# ------------------------------------------------------------------ the AI's look at a set
MAX_LOOK = 40


def look_dir():
    return os.path.join(core.WORK, "setchecks")


def look_file(project, folder):
    import hashlib
    return os.path.join(look_dir(), "last_%s.json" % hashlib.sha1(("%s|%s" % (project, folder)).encode()).hexdigest()[:12])


def start_look(project, folder, ai):
    ms = set_members(project, folder)
    if len(ms) < 2:
        raise RuntimeError("An AI look needs at least two models.")
    if len(ms) > MAX_LOOK:
        raise RuntimeError("That is %d models; the AI can look at %d at a time. Pick a folder." % (len(ms), MAX_LOOK))
    return core.start_job("setcheck", "", {"project": project, "folder": folder, "ai": ai}, "Looking at the set")


def write_look_brief(d, payload):
    ms = set_members(payload.get("project") or "", payload.get("folder"))[:MAX_LOOK]
    inp = os.path.join(d, "input")
    os.makedirs(inp, exist_ok=True)
    L = ["# Beshy set check brief", "",
         "You are an art director. These 3D models are meant to live side by side in one game. Find what does not belong together.", "",
         "## The models", "Every picture shows one model framed to fill the image, so judge size from the numbers, not from the picture.", "",
         "| # | Name | Width x depth x height | Triangles | Picture |", "|---|---|---|---|---|"]
    ids = []
    for i, a in enumerate(ms, 1):
        v = a["versions"][-1]
        shutil.copy2(os.path.join(core.version_dir(a["id"], v["id"]), "thumb.png"), os.path.join(inp, "%02d.png" % i))
        f = facts(a["id"], v["id"]) or {"size": (v.get("stats") or {}).get("size") or [0, 0, 0], "tris": (v.get("stats") or {}).get("triangles") or 0}
        L.append("| %d | %s | %s | %s | `input/%02d.png` |" % (i, a["name"].replace("|", "/"), " x ".join(fmt_m(x) for x in f["size"]), format(f["tris"], ","), i))
        ids.append([a["id"], v["id"]])
    core.write_json(os.path.join(d, "models.json"), ids)
    pid = payload.get("project") or ""
    known = {r["id"]: [i["text"] for i in r["issues"]] for r in set_check(pid, payload.get("folder"))["models"] if r["issues"]}
    if known:
        L += ["", "## Already measured", "The artist has these findings. Do not report them again; look for what measuring can't see."]
        L += ["- %d: %s" % (i, " ".join(known[a["id"]])) for i, a in enumerate(ms, 1) if a["id"] in known]
    L += ["", "## How to judge", "Look at every picture. Then check, in this order:",
          "1. Real-world size. Is each model the size that thing would be, and right next to the others? Stylised proportions are fine; a lantern as tall as a door is not.",
          "2. Style: edge softness, exaggeration of proportions, density of detail. Which ones look made by somebody else?",
          "3. Colour and materials: palette, saturation, brightness, finish.",
          "4. State of finish: rough or placeholder models next to finished ones.",
          "Most of the set defines the style. Judge the odd ones against it, not against your own taste. Report real mismatches only; an empty list is a good answer.",
          "", "## What to write", "Write `report.json` in this folder:",
          '`{"verdict": "two or three plain sentences about how well the set holds together", "issues": [{"model": 3, "level": "bad", "text": "...", "fix": "..."}]}`',
          "- `model`: the number from the table. At most two issues per model, most serious first over the whole list.",
          "- `level`: `bad` for something every player would notice, `warn` for the rest.",
          "- `text`: one sentence saying what does not match and with what.",
          "- `fix`: one instruction a 3D artist can carry out on that model alone, with numbers or colours where they help.", "",
          "You only need to read the pictures and write that file. Do not open Blender and do not touch anything outside this folder."]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L + (core.project_style_lines({"project": pid}, inp) if pid not in ("", "-") else [])))


def read_look(d, payload):
    r = core.read_json(os.path.join(d, "report.json"), None)
    ids = core.read_json(os.path.join(d, "models.json"), [])
    if not isinstance(r, dict) or not isinstance(r.get("issues"), list):
        raise RuntimeError("The AI did not produce a report.")
    out = []
    for x in r["issues"][:60]:
        try:
            aid, vid = ids[int(x["model"]) - 1]
        except Exception:
            continue
        if int(x["model"]) > 0 and str(x.get("text") or "").strip():
            out.append({"id": aid, "version": vid, "level": "bad" if x.get("level") == "bad" else "warn", "text": str(x["text"]).strip()[:600],
                        "fix": str(x.get("fix") or "").strip()[:1000]})
    res = {"time": time.time(), "verdict": str(r.get("verdict") or "").strip()[:1500], "count": len(ids), "issues": out}
    core.write_json(look_file(payload.get("project") or "", payload.get("folder")), res)
    return res
