"""Beshy local server. Runs on Blender's bundled Python (stdlib only).

Serves the UI, keeps the asset library on disk, drives headless Blender, and
hands revision jobs to whichever AI CLI the user picked (Claude Code / Codex).
Only listens on 127.0.0.1. Paired phones use the separate, restricted server in beshy_phone.py.
"""
import base64, glob, hashlib, json, os, re, shutil, subprocess, sys, threading, time, traceback, uuid
import urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import beshy_os, beshy_phone, beshy_sets, beshy_usage, beshy_update
from beshy_os import NOWIN, kill_tree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
TOOLS = os.path.join(ROOT, "tools")
BTOOL = os.path.join(TOOLS, "beshy_blender.py")
WORK = os.environ.get("BESHY_WORKSPACE") or os.path.join(ROOT, "workspace")
ASSETS = os.path.join(WORK, "assets")
SETTINGS_PATH = os.path.join(WORK, "settings.json")
PORT = int(os.environ.get("BESHY_PORT", "47810"))
try:
    VERSION = open(os.path.join(ROOT, "VERSION")).read().strip()
except Exception:
    VERSION = "dev"
MODEL_EXT = (".blend", ".glb", ".gltf", ".fbx", ".obj", ".stl", ".ply")
TASKS = {"revise": "Revise a model from review notes", "sketch": "Build a model from a sketch",
         "retopo": "Retopology", "uv": "UV unwrap", "texture": "Texture", "rig": "Rig and animate", "parts": "Split into named parts",
         "vary": "Make variations", "critique": "Suggest review notes", "setcheck": "Look at a whole set"}
KIND_TITLES = {"revise": "Revising", "retopo": "Retopologising", "uv": "Unwrapping", "texture": "Texturing", "rig": "Rigging", "parts": "Segmenting", "sketch": "Building", "critique": "Reviewing",
               "vary": "Making", "setcheck": "Looking at"}
NOT_ON_ONE = ("sketch", "vary", "setcheck")     # tasks that are not run on an existing asset
LIVE = ("queued", "preparing", "agent", "exporting")

os.makedirs(ASSETS, exist_ok=True)
LOCK = threading.RLock()
MAX_JOBS = 4      # agents working at once
MAX_QUEUE = 24    # running plus waiting
LAST_PING = time.time()


def log(*a):
    try:
        with open(os.path.join(WORK, "server.log"), "a", encoding="utf8") as f:
            f.write(time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a) + "\n")
    except Exception:
        pass


def read_json(p, default=None):
    try:
        with open(p, "r", encoding="utf8") as f:
            return json.load(f)
    except Exception:
        return default


def write_json(p, data):
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf8") as f:
        json.dump(data, f, indent=1)
    os.replace(tmp, p)


def clean_env():
    env = dict(os.environ)
    for k in list(env):
        if k.startswith(("CLAUDECODE", "CLAUDE_CODE_", "CLAUDE_AGENT_SDK", "CODEX_")) and k != "CODEX_HOME":
            env.pop(k, None)
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def run(cmd, timeout=60, cwd=None, input_text=None):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf8", errors="replace",
                           timeout=timeout, cwd=cwd, creationflags=NOWIN, env=clean_env(), input=input_text,
                           stdin=None if input_text is not None else subprocess.DEVNULL)
        return p.returncode, (p.stdout or ""), (p.stderr or "")
    except subprocess.TimeoutExpired:
        return -1, "", "timed out"
    except Exception as e:
        return -2, "", str(e)


# ------------------------------------------------------------------ settings
DEFAULT_SETTINGS = {
    "onboarded": False,
    "blender": "",
    "defaultProvider": "",
    "providers": {},   # id -> {model, effort}  (that subscription's own defaults)
    "tasks": {k: {"provider": "", "model": "", "effort": ""} for k in TASKS},
    "lastBrowse": "",
    "lastExport": "",
    "updateCheck": True,
    "triangleBudget": 0,
    "backgroundMode": False,
    "gpuBaking": False,
}


def load_settings():
    s = json.loads(json.dumps(DEFAULT_SETTINGS))
    got = read_json(SETTINGS_PATH, {}) or {}
    for k, v in got.items():
        if k == "tasks":
            for t, tv in (v or {}).items():
                if t in s["tasks"]:
                    s["tasks"][t].update(tv or {})
        else:
            s[k] = v
    return s


def triangle_budget(value):
    if value is None or value == "":
        return 0
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,3}(,[0-9]{3}){1,2}", value):
        value = value.replace(",", "")
    if not re.fullmatch(r"[0-9]{1,9}", str(value)):
        raise RuntimeError("Enter a whole number of triangles (up to 9 digits), or leave it blank.")
    return int(value)


def blender_threads(settings):
    # Limit the thread count Blender requests for its worker pool.
    return min(4, max(1, (os.cpu_count() or 2) // 2)) if settings.get("backgroundMode") else 0


def save_settings(s):
    with LOCK:
        write_json(SETTINGS_PATH, s)


# ------------------------------------------------------------------ detection
def find_blender(configured=""):
    for c in [beshy_os.as_blender(configured) if configured else ""] + beshy_os.blender_candidates():
        if c and os.path.isfile(c):
            return c
    return ""



_blender_info = {}


def blender_info(path):
    if not path or not os.path.isfile(path):
        return {"path": path, "ok": False, "version": ""}
    if path in _blender_info:
        return _blender_info[path]
    rc, out, err = run([path, "--version"], timeout=40)
    m = re.search(r"Blender\s+([\d.]+[^\r\n]*)", out)
    info = {"path": path, "ok": bool(m), "version": m.group(1).strip() if m else ""}
    _blender_info[path] = info
    return info


def which_any(names, extra=()):
    for n in names:
        w = shutil.which(n)
        if w:
            return w
    for e in extra:
        for g in glob.glob(os.path.expandvars(os.path.expanduser(e))):
            if os.path.isfile(g):
                return g
    return ""


CLAUDE_MODELS = [
    {"id": "claude-fable-5-2", "label": "Claude Fable 5.2 (most capable)"},
    {"id": "claude-opus-5-6", "label": "Claude Opus 5.6"},
    {"id": "claude-opus-5-5", "label": "Claude Opus 5.5"},
    {"id": "claude-sonnet-5-5", "label": "Claude Sonnet 5.5 (faster)"},
    {"id": "claude-haiku-5-5", "label": "Claude Haiku 5.5 (fastest)"},
]
CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"]
CODEX_EFFORT_OK = ["minimal", "low", "medium", "high", "xhigh", "max"]


def detect_claude():
    exe = which_any(["claude", "claude.exe", "claude.cmd"], beshy_os.CLAUDE_AT)
    d = {"id": "claude", "name": "Claude", "via": "Claude Code", "installed": bool(exe), "path": exe, "version": "",
         "loggedIn": False, "account": "", "models": CLAUDE_MODELS, "efforts": CLAUDE_EFFORTS,
         "effortsByModel": {}, "defaultModel": "claude-fable-5-2", "defaultEffort": "high",
         "installHint": "Install Claude Code, then run  claude  once and sign in with your Claude subscription.",
         "loginHint": "Open a terminal and run:  claude auth login"}
    if not exe:
        return d
    rc, out, err = run([exe, "--version"], timeout=30)
    d["version"] = (out or err).strip().splitlines()[0] if (out or err).strip() else ""
    rc, out, err = run([exe, "auth", "status"], timeout=30)
    try:
        j = json.loads(out)
        d["loggedIn"] = bool(j.get("loggedIn"))
        how = j.get("authMethod") or ""
        sub = j.get("subscriptionType") or ""
        d["account"] = ("Claude subscription" if how == "claude.ai" else how) + (" (" + sub + ")" if sub else "")
    except Exception:
        d["loggedIn"] = os.path.exists(os.path.expanduser("~/.claude/.credentials.json"))
    return d


def detect_codex():
    exe = which_any(["codex", "codex.exe", "codex.cmd"],
                    beshy_os.CODEX_AT)
    d = {"id": "codex", "name": "OpenAI", "via": "Codex", "installed": bool(exe), "path": exe, "version": "",
         "loggedIn": False, "account": "", "models": [], "efforts": ["low", "medium", "high"],
         "effortsByModel": {}, "defaultModel": "", "defaultEffort": "high",
         "installHint": "Install the Codex app or CLI from OpenAI, then sign in with your ChatGPT account.",
         "loginHint": "Open a terminal and run:  codex login"}
    if not exe:
        return d
    rc, out, err = run([exe, "--version"], timeout=30)
    d["version"] = (out or err).strip().splitlines()[0] if (out or err).strip() else ""
    rc, out, err = run([exe, "login", "status"], timeout=30)
    txt = (out + " " + err).strip()
    d["loggedIn"] = "logged in" in txt.lower() and "not logged in" not in txt.lower()
    d["account"] = "ChatGPT subscription" if "chatgpt" in txt.lower() else ("API key" if d["loggedIn"] else "")
    home = os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex")
    cache = read_json(os.path.join(home, "models_cache.json"), {}) or {}
    models = []
    for m in sorted(cache.get("models", []), key=lambda m: m.get("priority", 99)):
        if m.get("visibility") not in (None, "list"):
            continue
        slug = m.get("slug")
        if not slug:
            continue
        models.append({"id": slug, "label": m.get("display_name") or slug})
        effs = [e.get("effort") for e in m.get("supported_reasoning_levels", []) if e.get("effort") in CODEX_EFFORT_OK]
        if effs:
            d["effortsByModel"][slug] = effs
    d["models"] = models
    if models:
        d["defaultModel"] = models[0]["id"]
        d["efforts"] = d["effortsByModel"].get(models[0]["id"], d["efforts"])
    return d


_detected = {"at": 0, "providers": []}


def detect_all(force=False):
    with LOCK:
        if not force and _detected["providers"] and time.time() - _detected["at"] < 600:
            return _detected["providers"]
    beshy_os.add_shell_path()
    res = [None, None]

    def go(i, fn):
        try:
            res[i] = fn()
        except Exception as e:
            log("detect failed", e)

    ts = [threading.Thread(target=go, args=(0, detect_claude)), threading.Thread(target=go, args=(1, detect_codex))]
    [t.start() for t in ts]
    [t.join() for t in ts]
    provs = [p for p in res if p]
    with LOCK:
        _detected["providers"] = provs
        _detected["at"] = time.time()
    return provs


def provider_by_id(pid):
    return next((p for p in detect_all() if p["id"] == pid), None)


def resolve_task(task, override=None):
    """Which provider / model / effort a task runs with."""
    s = load_settings()
    o = override or {}
    t = s["tasks"].get(task, {})
    pid = o.get("provider") or t.get("provider") or s.get("defaultProvider")
    p = provider_by_id(pid) if pid else None
    if not p:
        raise RuntimeError("No AI subscription is selected. Open Settings and pick one.")
    if not p["installed"]:
        raise RuntimeError(p["via"] + " is not installed on this computer.")
    if not p["loggedIn"]:
        raise RuntimeError(p["via"] + " is not signed in. " + p["loginHint"])
    own = s["providers"].get(pid, {})
    same = (t.get("provider") or s.get("defaultProvider")) == pid
    model = o.get("model") or (t.get("model") if same else "") or own.get("model") or p["defaultModel"]
    effort = o.get("effort") or (t.get("effort") if same else "") or own.get("effort") or p["defaultEffort"]
    allowed = p["effortsByModel"].get(model) or p["efforts"]
    if effort not in allowed:
        effort = "high" if "high" in allowed else allowed[-1]
    return p, model, effort


# ------------------------------------------------------------------ blender
def blender_path(settings=None):
    s = settings or load_settings()
    b = find_blender(s.get("blender", ""))
    if not b:
        raise RuntimeError("Blender was not found. Set its path in Settings.")
    return b


def blender_run(blend, cmd, args, timeout=600):
    """Run a beshy_blender.py command. Returns stdout. Raises on failure."""
    argfile = os.path.join(WORK, "args_%s.json" % uuid.uuid4().hex[:8])
    write_json(argfile, args)
    settings = load_settings()
    c = [blender_path(settings), "-b"]
    threads = blender_threads(settings)
    if threads:
        c += ["-t", str(threads)]
    if blend:
        c.append(blend)
    c += ["--python-exit-code", "3", "--python", BTOOL, "--", cmd, "@" + argfile]
    try:
        rc, out, err = run(c, timeout=timeout)
    finally:
        try:
            os.remove(argfile)
        except Exception:
            pass
    if "BESHY_OK" not in out and "BESHY_INSPECT_END" not in out:
        tail = "\n".join((out + "\n" + err).strip().splitlines()[-12:])
        raise RuntimeError("Blender %s failed:\n%s" % (cmd, tail))
    return out


# ------------------------------------------------------------------ library
def slug(name):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", name).strip("-").lower()[:32] or "asset"
    return s


def asset_dir(aid):
    if not re.fullmatch(r"[a-z0-9\-]+", aid or ""):
        raise RuntimeError("bad asset id")
    return os.path.join(ASSETS, aid)


def version_dir(aid, vid):
    if not re.fullmatch(r"V\d+", vid or ""):
        raise RuntimeError("bad version id")
    return os.path.join(asset_dir(aid), "versions", vid)


def count_tokens(d):
    """Never lets a counting problem spoil a finished job."""
    try:
        beshy_usage.count(d)
    except Exception:
        log("could not count tokens", traceback.format_exc())


def list_versions(aid):
    vroot = os.path.join(asset_dir(aid), "versions")
    out = []
    if os.path.isdir(vroot):
        for v in sorted(os.listdir(vroot), key=lambda x: int(x[1:]) if re.fullmatch(r"V\d+", x) else 0):
            meta = read_json(os.path.join(vroot, v, "meta.json"))
            if not meta or meta.get("status") != "ready":
                continue
            d = os.path.join(vroot, v)
            meta["id"] = v
            meta["usage"] = beshy_usage.of(d)
            meta["t"] = int(os.path.getmtime(os.path.join(d, "model.glb"))) if os.path.exists(os.path.join(d, "model.glb")) else 0
            out.append(meta)
    return out


def load_asset(aid):
    a = read_json(os.path.join(asset_dir(aid), "asset.json"))
    if not a:
        return None
    a["versions"] = list_versions(aid)
    rd = os.path.join(asset_dir(aid), "refs")
    a["refs"] = sorted(os.listdir(rd)) if os.path.isdir(rd) else []
    a["status"], a["statusText"] = asset_status(a)
    a["usage"] = beshy_usage.of_asset(asset_dir(aid))
    return a


def asset_status(a):
    """Where an asset is in the review loop, worked out from its jobs, notes and versions.
    working: an AI job is running or queued.   handed: a brief went to an outside agent, no result yet.
    review: the newest version has not been looked at.   notes: notes are written but not sent.
    approved: the artist signed off the newest version."""
    aid, vs = a["id"], a["versions"]
    jobs = [j for j in list(globals().get("JOBS", {}).values())
            if j.aid == aid and j.status in ("queued", "preparing", "agent", "exporting")]
    if jobs:
        return "working", "%s is %s" % (jobs[0].title or "An AI job", "waiting in the queue" if jobs[0].status == "queued" else "running")
    if not vs:
        return "working", "Being built"
    new = vs[-1]["id"]
    # Approval is the artist's explicit call, so it outranks everything but a running job.
    if a.get("approved") == new:
        dl = a.get("delivered") or {}
        if dl.get("version") == new:
            return "delivered", "%s picked up by %s, %s" % (new, dl.get("by") or "an agent", time.strftime("%b %d, %H:%M", time.localtime(dl.get("time", 0))))
        return "approved", "%s approved, waiting to be picked up" % new
    h = a.get("handoff") or {}
    if h.get("base") == new:
        return "handed", "Handed to an outside agent %s; no new version yet" % time.strftime("%b %d, %H:%M", time.localtime(h.get("time", 0)))
    if a.get("seen") != new and (len(vs) > 1 or a.get("source") == "sketch"):
        return "review", "%s is new and has not been looked at" % new
    try:
        rv = read_json(os.path.join(version_dir(aid, new), "review.json"), {}) or {}
    except Exception:
        rv = {}
    n = len([x for x in rv.get("notes") or [] if not x.get("resolved")])
    if n or (rv.get("instruction") or "").strip():
        return "notes", ("%d note%s on %s not sent yet" % (n, "" if n == 1 else "s", new)) if n else "An instruction on %s is not sent yet" % new
    return "", ""


def ready_list(project="", include_delivered=False):
    """Approved assets, for agents that bring finished models into a project."""
    names = {p["id"]: p["name"] for p in load_projects()}
    out = []
    for a in list_assets():
        if beshy_sets.hidden(a) or a["status"] not in ("approved", "delivered") or (project and a.get("project") != project):
            continue
        if a["status"] == "delivered" and not include_delivered:
            continue
        v = a["versions"][-1]
        d = version_dir(a["id"], v["id"])
        out.append({"id": a["id"], "name": a["name"], "project": a.get("project") or "", "projectName": names.get(a.get("project") or "", ""),
                    "folder": a.get("folder") or "", "source": a.get("source") or "", "version": v["id"],
                    "approvedAt": a.get("approvedAt") or 0, "summary": v.get("summary") or "", "stats": v.get("stats") or {},
                    "blend": os.path.join(d, "model.blend"), "glb": os.path.join(d, "model.glb"),
                    "export": "POST /api/assets/%s/versions/%s/export" % (a["id"], v["id"]),
                    "markDelivered": "POST /api/assets/%s/delivered" % a["id"],
                    "delivered": a.get("delivered") if a["status"] == "delivered" else None})
    return out


def write_ready_manifest():
    """ready.json in the workspace: the same list, readable when Beshy is closed."""
    try:
        write_json(os.path.join(WORK, "ready.json"),
                   {"written": time.time(), "note": "Approved Beshy models. 'delivered' is null until an agent picks the model up. See AGENTS.md.",
                    "ready": ready_list("", True)})
    except Exception as e:
        log("ready manifest:", e)


def list_assets():
    out = []
    for aid in sorted(os.listdir(ASSETS)):
        try:
            a = load_asset(aid)
            if a:
                out.append(a)
        except Exception:
            pass
    out.sort(key=lambda a: (a.get("folder", "").lower(), a.get("name", "").lower()))
    return out


def new_asset(name, folder="", source="", project=""):
    base = slug(name)
    aid = base
    i = 2
    while os.path.exists(os.path.join(ASSETS, aid)):
        aid = "%s-%d" % (base, i)
        i += 1
    os.makedirs(os.path.join(ASSETS, aid, "versions"))
    os.makedirs(os.path.join(ASSETS, aid, "refs"))
    write_json(os.path.join(ASSETS, aid, "asset.json"),
               {"id": aid, "name": name, "folder": folder, "source": source, "created": time.time(),
                "project": project or "",
                "sourceMtime": os.path.getmtime(source) if source and os.path.isfile(source) else 0})
    return aid


def next_version_id(aid):
    vroot = os.path.join(asset_dir(aid), "versions")
    nums = [int(v[1:]) for v in os.listdir(vroot) if re.fullmatch(r"V\d+", v)] if os.path.isdir(vroot) else []
    return "V%02d" % ((max(nums) + 1) if nums else 1)


def finish_version(aid, vid, meta):
    """Export GLB + thumbnail for a version's model.blend and mark it ready."""
    d = version_dir(aid, vid)
    blender_run(os.path.join(d, "model.blend"), "export",
                {"glb": os.path.join(d, "model.glb"), "thumb": os.path.join(d, "thumb.png"),
                 "stats": os.path.join(d, "stats.json"), "size": 512, "budget": meta.get("triangleBudget", 0)})
    meta = dict(meta)
    meta["stats"] = read_json(os.path.join(d, "stats.json"), {})
    stats = meta["stats"]
    if meta.get("triangleBudget"):
        note = "Triangle budget: {:,}. Final count: {:,}.".format(meta["triangleBudget"], stats["triangles"])
        if "beforeBudget" in stats:
            note += " Beshy reduced the original {:,} triangles with removable Decimate modifiers.".format(stats["beforeBudget"])
        if stats["triangles"] > meta["triangleBudget"]:
            note += " Still over budget. Use Retopology for finer control."
        meta["summary"] = ((meta.get("summary") or "") + "\n\n" + note).strip()
    meta["status"] = "ready"
    meta["created"] = time.time()
    write_json(os.path.join(d, "meta.json"), meta)
    threading.Thread(target=write_ready_manifest, daemon=True).start()
    return meta


def import_asset(path, name, folder, project=""):
    if not os.path.isfile(path) or not path.lower().endswith(MODEL_EXT):
        raise RuntimeError("Not a supported model file: " + path)
    aid = new_asset(name or os.path.splitext(os.path.basename(path))[0], folder, path, project)
    try:
        d = version_dir(aid, "V01")
        os.makedirs(d)
        blender_run(None, "import", {"src": path, "out": os.path.join(d, "model.blend")})
        finish_version(aid, "V01", {"kind": "import", "title": "Imported", "summary": "Imported from " + path})
    except Exception:
        shutil.rmtree(asset_dir(aid), ignore_errors=True)
        raise
    return load_asset(aid)


def add_version_file(aid, src, meta):
    """Converts a model file into the next version of an asset."""
    with LOCK:
        nv = next_version_id(aid)
        nd = version_dir(aid, nv)
        os.makedirs(nd)
    try:
        blender_run(None, "import", {"src": src, "out": os.path.join(nd, "model.blend")})
        finish_version(aid, nv, meta)
    except Exception:
        shutil.rmtree(nd, ignore_errors=True)
        raise
    return nv


def save_data_url(data_url, path):
    m = re.match(r"data:image/(png|jpeg|jpg|webp);base64,(.*)", data_url or "", re.S)
    if not m:
        raise RuntimeError("bad image data")
    with open(path, "wb") as f:
        f.write(base64.b64decode(m.group(2)))
    return m.group(1)


def add_ref(aid, data_url, sketch=False):
    rd = os.path.join(asset_dir(aid), "refs")
    os.makedirs(rd, exist_ok=True)
    m = re.match(r"data:image/(\w+);", data_url or "")
    ext = {"jpeg": "jpg"}.get(m.group(1), m.group(1)) if m else "png"
    fn = "%s_%s.%s" % ("sketch_" + sketch if isinstance(sketch, str) else "sketch" if sketch else "ref", time.strftime("%m%d%H%M%S") + uuid.uuid4().hex[:3], ext)
    save_data_url(data_url, os.path.join(rd, fn))
    return fn


# ------------------------------------------------------------------ jobs
JOBS = {}


class Job:
    def __init__(self, kind, aid, vid, title, jid=None):
        self.id = jid or uuid.uuid4().hex[:10]
        self.session = ""           # the agent CLI's own session id, so an interrupted job can be resumed
        self.provider_id = ""
        self.before = ""            # hash of model.blend before the agent touched it
        self.kind, self.aid, self.vid, self.title = kind, aid, vid, title
        self.status = "queued"      # queued preparing agent exporting done error cancelled
        self.phase = "Starting"
        self.log = []
        self.error = ""
        self.started = time.time()
        self.ended = 0
        self.proc = None
        self.cancel = False
        self.provider = self.model = self.effort = ""
        self.dir = ""
        self.result = None
        self.payload = None
        JOBS[self.id] = self

    def save(self):
        """Writes job.json beside the work, so a job survives Beshy stopping (see recover_jobs)."""
        try:
            if self.dir and os.path.isdir(self.dir):
                write_json(os.path.join(self.dir, "job.json"),
                           {"id": self.id, "kind": self.kind, "asset": self.aid, "version": self.vid, "title": self.title,
                            "status": self.status, "provider": self.provider_id, "model": self.model, "effort": self.effort,
                            "session": self.session, "before": self.before, "started": self.started})
        except Exception as e:
            log("job save:", self.id, e)

    def preview(self):
        """Newest check render the agent has made, so the UI can show work in progress."""
        try:
            cd = os.path.join(self.dir, "checks")
            files = [e for e in os.scandir(cd) if e.name.lower().endswith(".png") and e.stat().st_size > 2000]
            best = max(files, key=lambda e: e.stat().st_mtime, default=None)
            if best:
                # A batch of views lands together; show the artist's own angle or the three-quarter view, not whichever was written last.
                same = sorted((e for e in files if best.stat().st_mtime - e.stat().st_mtime < 8
                               and (e.name.startswith("shot_") or e.name == "three_quarter.png")), key=lambda e: e.name)
                best = same[0] if same else best
            if not best or time.time() - best.stat().st_mtime < 0.7:
                return ""
            rel = os.path.relpath(best.path, ASSETS).replace(os.sep, "/")
            return "/files/%s?t=%d" % (urllib.parse.quote(rel), best.stat().st_mtime)
        except Exception:
            return ""

    def say(self, kind, text):
        text = (text or "").strip()
        if not text:
            return
        if kind == "tool" and getattr(self, "dir", ""):
            # Show paths relative to the version folder instead of the full path on this computer.
            nd = os.path.normpath(self.dir)
            for d in (nd.replace("\\", "\\\\"), nd, nd.replace("\\", "/")):
                text = re.sub(re.escape(d) + r"[\\/]+", "", text, flags=re.I)
                text = re.sub(re.escape(d), ".", text, flags=re.I)
        if len(text) > 1500:
            text = text[:1500] + " ..."
        with LOCK:
            self.log.append({"t": round(time.time() - self.started, 1), "k": kind, "m": text})
            if len(self.log) > 600:
                self.log = self.log[-500:]

    def public(self, since=0):
        with LOCK:
            return {"id": self.id, "kind": self.kind, "asset": self.aid, "version": self.vid, "title": self.title,
                    "status": self.status, "phase": self.phase, "error": self.error,
                    "elapsed": round((self.ended or time.time()) - self.started),
                    "provider": self.provider, "model": self.model, "effort": self.effort,
                    "preview": self.preview() if self.status == "agent" else "", "result": self.result,
                    "log": self.log[since:], "logLen": len(self.log)}


def short(s, n=220):
    s = " ".join(str(s).split())
    return s if len(s) <= n else s[:n] + " ..."


def pretty_cmd(job, c):
    """Make an agent's shell command readable in the job log."""
    c = " ".join(str(c).split())
    for d in (job.dir, job.dir.replace("\\", "/"), job.dir.replace("\\", "\\\\")):
        if d:
            c = c.replace('"%s"' % d, ".").replace(d, ".")
    c = re.sub(r'"?[A-Za-z]:[^"]*?blender\.exe"?', "blender", c, flags=re.I)
    c = re.sub(r'"/[^"]*/MacOS/Blender"|/\S*/MacOS/Blender\b', "blender", c)
    c = re.sub(r'"?[A-Za-z]:[^" ]*?beshy_blender\.py"?|"/[^"]*/beshy_blender\.py"|/\S*/beshy_blender\.py', "beshy_blender.py", c, flags=re.I)
    c = re.sub(r"^cd \.\s*(&&|;)\s*", "", c)
    c = re.sub(r"\s*2>&1\s*\|\s*(tail|head)[^|;&]*", "", c)
    m = re.match(r"cat > (\S+) <<", c)
    if m:
        return "Write script " + m.group(1)
    return short(c, 170)


def parse_claude_line(job, line, state):
    try:
        ev = json.loads(line)
    except Exception:
        return
    t = ev.get("type")
    if ev.get("session_id") and not state.get("session"):
        state["session"] = ev["session_id"]
    if t == "assistant":
        for c in (ev.get("message") or {}).get("content", []) or []:
            if c.get("type") == "text":
                job.say("ai", c.get("text"))
            elif c.get("type") == "tool_use":
                inp = c.get("input") or {}
                if inp.get("command"):
                    job.say("tool", pretty_cmd(job, inp["command"]))
                else:
                    what = inp.get("file_path") or inp.get("pattern") or inp.get("description") or ""
                    if job.dir and str(what).lower().startswith(job.dir.lower()):
                        what = str(what)[len(job.dir):].lstrip("\\/")
                    job.say("tool", "%s  %s" % (c.get("name"), short(what)))
    elif t == "result":
        state["result"] = ev.get("result") or ""
        if ev.get("is_error"):
            state["error"] = ev.get("result") or "The agent reported an error."


def parse_codex_line(job, line, state):
    try:
        ev = json.loads(line)
    except Exception:
        return
    t = ev.get("type") or ""
    if t == "thread.started" and ev.get("thread_id"):
        state["session"] = ev["thread_id"]
    item = ev.get("item") or {}
    it = item.get("type") or item.get("item_type") or ""
    if t in ("item.completed", "item.started"):
        if it in ("agent_message", "assistant_message") and t == "item.completed":
            job.say("ai", item.get("text"))
            state["result"] = item.get("text") or state.get("result", "")
        elif it == "command_execution" and t == "item.started":
            c = str(item.get("command") or "")
            c = re.sub(r'^"?[^"]*?(powershell|pwsh|cmd|bash)(\.exe)?"?\s+(-NoProfile\s+)?(-Command|/c|-lc|-c)\s+', "", c, flags=re.I)
            job.say("tool", pretty_cmd(job, c.replace("\\\\", "\\").strip("'\"")))
        elif it in ("file_change", "patch_apply") and t == "item.completed":
            ch = item.get("changes") or []
            job.say("tool", "Edit  " + short(", ".join(str(c.get("path", "")) for c in ch if isinstance(c, dict))))
        elif it == "error":
            state["error"] = item.get("message") or "Codex error"
    elif t == "error":
        state["error"] = ev.get("message") or "Codex error"
    elif t == "turn.failed":
        state["error"] = (ev.get("error") or {}).get("message") or "Codex turn failed"


AGENT_PROMPT = ("You are the modelling agent inside Beshy, a Blender-powered 3D review tool. "
                "Read BRIEF.md in the current folder and carry it out completely, then stop. "
                "Do not ask questions; nobody can answer. Work only inside the current folder.")


RESUME_PROMPT = ("Beshy was restarted while you were working, so your last command may have been cut off. You are in the same "
                 "folder with the same BRIEF.md. First check what state things are in: the last script you ran may not have "
                 "finished, and if model.blend will not open, model.blend1 is the previous save. Then carry on from where you "
                 "stopped and finish the brief completely, including SUMMARY.md. Do not start over unless the files are unusable.")
RESTART_PROMPT = (AGENT_PROMPT + " An earlier run in this folder was interrupted part-way. Its scripts, check renders and a "
                  "possibly half-edited model.blend are still here (model.blend1 is the save before the last one). Look at what "
                  "it left, keep whatever is sound, and finish the brief completely.")


def run_agent(job, cwd, provider, model, effort, resume=False):
    state = {}
    cont = resume and bool(job.session)       # continue the agent's own saved session, with its full context
    first = RESUME_PROMPT if cont else (RESTART_PROMPT if resume else AGENT_PROMPT)
    if provider["id"] == "claude":
        cmd = [provider["path"], "-p", first] + (["--resume", job.session] if cont else []) + [
               "--model", model, "--effort", effort,
               "--output-format", "stream-json", "--verbose", "--permission-mode", "bypassPermissions",
               "--strict-mcp-config", "--setting-sources", "user"]
        parse, stdin_text = parse_claude_line, None
    else:
        # Sessions are kept on disk (no --ephemeral) so an interrupted job can be resumed.
        cmd = [provider["path"], "exec"] + (["resume", job.session] if cont else []) + [
               "--json", "--skip-git-repo-check",
               "--dangerously-bypass-approvals-and-sandbox"] + ([] if cont else ["-C", cwd]) + ["-m", model,
               "-c", 'model_reasoning_effort="%s"' % effort, "-"]
        parse, stdin_text = parse_codex_line, first
    log("agent", job.id, " ".join(cmd[:1] + cmd[1:2]), model, effort)
    proc = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            stdin=subprocess.PIPE if stdin_text else subprocess.DEVNULL,
                            text=True, encoding="utf8", errors="replace", env=clean_env(), **beshy_os.AGENT_POPEN)
    job.proc = proc
    if stdin_text:
        try:
            proc.stdin.write(stdin_text)
            proc.stdin.close()
        except Exception:
            pass
    errbuf = []

    def read_err():
        for line in proc.stderr:
            errbuf.append(line)
            if len(errbuf) > 200:
                del errbuf[:100]

    threading.Thread(target=read_err, daemon=True).start()
    deadline = time.time() + 60 * 60

    def watchdog():
        while proc.poll() is None:
            if job.cancel or time.time() > deadline:
                kill_tree(proc)
                return
            time.sleep(0.5)

    threading.Thread(target=watchdog, daemon=True).start()
    with open(os.path.join(cwd, "agent_stream.jsonl"), "a" if resume else "w", encoding="utf8") as raw:
        for line in proc.stdout:
            raw.write(line)
            raw.flush()
            if line.strip():
                parse(job, line, state)
                if state.get("session") and state["session"] != job.session:
                    job.session = state["session"]
                    job.save()
    proc.wait()
    job.proc = None
    if job.cancel:
        raise RuntimeError("Cancelled")
    if time.time() > deadline:
        raise RuntimeError("The agent ran for over an hour and was stopped.")
    if state.get("error"):
        raise RuntimeError(short(state["error"], 600))
    if proc.returncode != 0:
        raise RuntimeError("%s exited with code %s. %s" % (provider["via"], proc.returncode, short("".join(errbuf[-8:]), 600)))
    return state.get("result", "")


def sha(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fmt3(v):
    return "(%.3f, %.3f, %.3f)" % tuple(v)


def tool_lines(blender, ver, cams=None, texture=False):
    settings = load_settings()
    threads = blender_threads(settings)
    q, t = '"%s"' % blender, '"%s"' % BTOOL
    launch = q + " -b" + (" -t %d" % threads if threads else "") + " model.blend"
    shots = ", plus shot_N from the artist's exact cameras" if cams else ""
    cameras = " cams=input/cameras.json" if cams else ""
    edit = f"`{launch} --python edit_01.py`"
    if texture and settings.get("gpuBaking"):
        edit = (f"`{launch} --python {t} --python edit_01.py -- gpu`\n"
                "  Use this form for each bake script. The first script selects a Cycles GPU if available. "
                "Keep that device setting. If GPU baking fails, retry with scene.cycles.device = 'CPU' using " + edit)
    return f"""## Tools
Blender {ver} is installed at {q}. Always run it headless from this folder.

- Edit the model: write a Python (bpy) script, e.g. `edit_01.py`, then run
  {edit}
  Your script must end with `bpy.ops.wm.save_mainfile()` so the change lands in model.blend.
- Inspect the scene (objects, sizes, modifiers, materials, world bounds):
  `{launch} --python {t} -- inspect`
- Render check images into ./checks (three_quarter, front, right, back, left, top{shots}):
  `{launch} --python {t} -- views out=checks{cameras}`
  Add `clay=1` for an untextured clay render that shows form and silhouette clearly.
  Add `views=front,right` to render only some views. These renders never modify model.blend.
- Open the PNGs you render and actually look at them. Judge them against the brief like an art lead would,
  fix what is off, and render again. Expect to go round this loop several times.
"""


WELD_CHECK = """- Before saving, prove it is welded. Run this in Blender on the main mesh and fix the model until it prints `shells 1 open_or_bad_edges 0`:
  ```python
  import bpy, bmesh
  o = bpy.context.view_layer.objects.active; bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
  seen = set(); shells = 0
  for v in bm.verts:
      if v.index in seen: continue
      shells += 1; stack = [v]; seen.add(v.index)
      while stack:
          for e in stack.pop().link_edges:
              for w in e.verts:
                  if w.index not in seen: seen.add(w.index); stack.append(w)
  print("shells", shells, "open_or_bad_edges", sum(1 for e in bm.edges if not e.is_manifold))
  ```
  If a union fails or leaves holes, fix the two pieces (make each closed, overlap them properly) and union again; do not give up
  and leave them separate. Put the two numbers in the summary."""


def common_rules():
    return """## Rules
- Blender units are metres, Z is up, and the model's front faces -Y.
- Keep object names, the hierarchy, origins, armatures/vertex groups and UVs intact unless a note requires otherwise.
- Keep the model welded. Geometry you add or reshape must be fused into the mesh it belongs to (shared vertices, one skin), never
  left as a separate shell pushed into the surface or floating near it. If a mesh was one closed, welded surface when you got it,
  it must still be one when you finish. This does not apply where this brief itself asks you to split the model into parts.
- The Beshy viewport shows glTF: Principled BSDF base colour, metallic, roughness and image textures.
  Procedural shader nodes only show in Blender renders, so make sure each material's look still reads from its
  Principled BSDF base colour.
- Never leave raw un-bevelled primitives; bevel hard edges and shade smooth so the model reads as finished.
- Do not touch files outside this folder. Do not launch the Blender UI.
- Blender prints a lot to the console; pipe it through `tail` (or similar) so you only read the end.

## When you are done
Write SUMMARY.md here: one or two plain sentences per note saying what you changed, then anything you could
not do or chose not to do and why. Keep it short; the artist reads it next to the new version. Write it as plain
text for a non-programmer: no markdown symbols, no code, no material or node names unless they help.
"""


def task_section(kind, payload, stats):
    """The stage-specific part of the brief (Retopology / UV / Texture tabs)."""
    r = payload.get("recipe") or {}
    tris = int((stats or {}).get("triangles") or 0)
    if kind == "retopo":
        try:
            target = int(float(r.get("target") or 0))
        except ValueError:
            target = 0
        try:
            pct = float(r.get("pct") or 0)
        except ValueError:
            pct = 0
        if pct > 0 and tris:
            target = max(int(tris * pct / 100), 1)
        if not target:
            budget = load_settings()["triangleBudget"]
            target = min(tris or budget, budget) if budget else max(tris // 2, 1)
        L = ["## Task: retopology",
             "The model currently has about %s triangles. Bring it to about **%s triangles** (within 10%%)." % (format(tris, ","), format(target, ","))]
        if r.get("goal") == "quads":
            L += ["Rebuild it as clean, mostly-quad topology with sensible edge flow (loops around eyes, mouth, joints and anywhere "
                  "that deforms), not just a decimated triangle soup. QuadriFlow (`bpy.ops.object.quadriflow_remesh`) or a voxel remesh "
                  "followed by Shrinkwrap onto the original is a reasonable start; clean up the result by script."]
        else:
            L += ["Reduce the count while keeping the shape: lower or apply Subdivision / Bevel levels first where modifiers are the "
                  "cause, then Decimate (collapse, planar or un-subdivide as suits each part), limited dissolve on flat areas, "
                  "and merge by distance."]
        L += ["- The silhouette and proportions must survive. Render clay views before and after from the same cameras and compare; "
              "differences should be hard to spot at normal viewing size.",
              "- Spend triangles where the silhouette curves and where the mesh bends; strip them from flat and hidden areas.",
              "- Keep objects separate as they are, with their names, origins and material assignments. No holes, flipped normals "
              "or shading artefacts; recalculate normals and re-check smooth shading.",
              "- If the mesh is rigged or has shape keys, keep them working (transfer weights from the original with a Data Transfer "
              "modifier if you rebuild a mesh)."]
        L.append("- Keep the existing UVs and textures usable (use UV-preserving options, or transfer UVs from the original)."
                 if r.get("keepUV", True) else "- UVs may be discarded; finish with a fresh `smart_project` unwrap on anything you rebuilt.")
        L.append("- In SUMMARY.md give the triangle count before and after for each object.")
        return L
    if kind == "uv":
        method = {"smart": "Use Smart UV Project (angle-based islands). Tune the angle limit so islands are sensible, not confetti.",
                  "seams": "Mark seams by script along natural breaks (hard edges, hidden sides, material borders, where a real object "
                           "would have a seam) and unwrap with `bpy.ops.uv.unwrap` so islands are large and low-distortion.",
                  }.get(r.get("method"), "Choose per part: seam-based unwrap for organic or prominent parts, Smart UV Project for hard-surface "
                                         "or minor parts.")
        layout = ("Pack every object into ONE shared 0-1 UV square (a single atlas for the whole asset); join nothing, just select all "
                  "meshes in multi-object edit mode before packing." if r.get("layout", "atlas") == "atlas"
                  else "Give each object its own 0-1 UV square.")
        return ["## Task: UV unwrap", "Create clean UVs for every mesh in the model (replace the active UV map; name it `UVMap`).",
                "- " + method, "- " + layout,
                "- Scale islands to a uniform texel density (`bpy.ops.uv.average_islands_scale`), then pack with a margin of about "
                "%s px at 2048 (`bpy.ops.uv.pack_islands`, margin = px / 2048)." % (r.get("margin") or 8),
                "- No overlapping islands (mirrored overlaps only if the note asks), nothing outside 0-1, no badly stretched islands. "
                "Apply modifiers that change topology first if their result is what gets exported.",
                "- Do not change the mesh shape, object names or materials. If existing image textures depend on the old UVs, say so in "
                "the summary rather than silently breaking them.",
                "- To check your work, temporarily give the meshes a checker material (an Image Texture node with a generated "
                "`UV_GRID` image), render the views, and look for stretching or uneven square sizes. Remove the checker and restore "
                "the original materials before you finish.",
                "- In SUMMARY.md say how many islands each object ended up with."]
    if kind == "revise" and r.get("pass") == "refine":
        return ["## Task: refine",
                "This model is an earlier, simpler pass. Take it to the next level of detail everywhere, not only where there are notes:",
                "- Keep the overall silhouette, proportions, scale and part layout. The artist approved those.",
                "- Add the secondary forms a finished version of this object would have (panel breaks, seams, rims, straps, fasteners, "
                "vents, stitching lines, layered thickness where sheets meet), then small tertiary details where the eye lands.",
                "- Replace placeholder primitives with properly shaped parts; give thin shells real thickness; bevel hard edges so they "
                "catch light; fix any intersecting or floating pieces.",
                "- Bring materials up too: distinct materials per real-world material with sensible roughness and metallic values.",
                "- Stay within roughly 3x the current triangle count unless a note says otherwise.",
                "- In SUMMARY.md list what you added, part by part."]
    if kind == "revise" and r.get("pass") == "finish":
        return beshy_sets.finish_lines()
    if kind == "revise" and r.get("pass") == "polish":
        return ["## Task: polish",
                "Finish quality only. Do not change shapes, proportions or the part layout:",
                "- Bevel or smooth edges that read as razor sharp, fix shading artefacts (bad smoothing, missing sharp edges, flipped normals), "
                "close visible gaps and remove intersections that show.",
                "- Tidy materials: consistent base colours, believable roughness and metallic values, no default grey left behind.",
                "- Clean up the scene: sensible object names, applied scale, no stray or hidden leftover geometry.",
                "- Before and after renders from the same cameras should show the same object, just better finished."]
    if kind == "parts":
        return ["## Task: split into named parts",
                "Divide the model into separate mesh objects, one per real-world part, each with a clear name an artist would use "
                "(for a character: Head, Hair, Helmet, Torso, Arm_L, Arm_R, Hand_L, Hand_R, Belt, Leg_L, Leg_R, Boot_L, Boot_R; for a prop: "
                "Body, Lid, Handle, Wheel_FL and so on).",
                "- Decide the parts from the geometry: loose islands, material borders, position, size and left / right symmetry. Group small "
                "pieces (buttons, buckles, eyes, straps) with the part they sit on rather than leaving hundreds of tiny objects. Aim for "
                "roughly 6 to 25 parts.",
                "- Use _L and _R for mirrored parts (the model's own left and right; it faces -Y).",
                "- Do not move, reshape, re-material or re-UV anything. The combined model must look exactly the same as before; compare renders.",
                "- Keep modifiers, vertex groups, shape keys and any armature working on every part. Keep each part's origin where the "
                "original object's origin was.",
                "- To check your work, render the views with each part given a temporary distinct flat colour, look for pieces assigned "
                "to the wrong part, then restore the real materials.",
                "- In SUMMARY.md list every part with its triangle count."]
    if kind == "rig":
        clips = [str(c) for c in (r.get("clips") or []) if str(c).strip()]
        typ = {"humanoid": "It is a humanoid biped: root, pelvis, 2-3 spine bones, neck, head, clavicle / upper arm / forearm / hand per side "
                           "(fingers only if the mesh has separate fingers), thigh / calf / foot / toe per side.",
               "quadruped": "It is a quadruped: root, pelvis, spine chain, neck, head, tail if present, and four legs with correct joint directions.",
               "prop": "It is a mechanical object or prop: one bone per part that should move (lids, wheels, levers, antennas), parented in a "
                       "sensible hierarchy under a root, each mesh part weighted 100% to its bone.",
               }.get(r.get("type"), "Decide what kind of thing it is (humanoid, quadruped, prop with moving parts) from the mesh and build the "
                                    "skeleton that suits it.")
        naming = {"unreal": "Name bones like the Unreal mannequin: root, pelvis, spine_01, spine_02, spine_03, neck_01, head, clavicle_l, "
                            "upperarm_l, lowerarm_l, hand_l, thigh_l, calf_l, foot_l, ball_l (and _r).",
                  "unity": "Name bones the Mixamo / Unity humanoid way: Hips, Spine, Spine1, Spine2, Neck, Head, LeftShoulder, LeftArm, "
                           "LeftForeArm, LeftHand, LeftUpLeg, LeftLeg, LeftFoot, LeftToeBase (and Right...).",
                  }.get(r.get("naming"), "Use plain Blender names with .L / .R suffixes (spine, upperarm.L, forearm.L, thigh.L, shin.L, foot.L).")
        L = ["## Task: rig and animate"]
        if r.get("keepRig"):
            L += ["The model already has a skeleton. Keep its armature, bone names and skin weights exactly as they are; only add the "
                  "animations listed below (and fix a weight only where an animation shows the mesh tearing)."]
        else:
            L += ["Give the model a skeleton and skin it so it can be posed and animated in a game engine.",
                  "- " + typ, "- " + naming,
                  "- Fit the bones to this mesh: measure joint positions from the geometry (per-part bounds, where limbs narrow, material "
                  "borders) rather than guessing. One armature object named `Armature`, root bone at the origin on the ground, bones' "
                  "roll consistent so limbs bend the right way.",
                  "- Skin with an Armature modifier on every mesh. Try automatic weights first (`parent_set(type='ARMATURE_AUTO')`); if heat "
                  "weighting fails, assign weights by script from bone distance. Rigid parts (helmet, eyes, buckles, accessories) get 100% "
                  "of one bone. Limit to 4 influences per vertex and normalise.",
                  "- Test it: pose the extremes (arms up and forward, elbow and knee bent 90 degrees, head turned, spine bent), render, and "
                  "fix weights wherever the mesh tears, collapses or drags a neighbouring part. Then return to the rest pose."]
        L += ["- The mesh shape, materials, UVs and object names must not change, and the rest pose must look identical to before "
              "(compare renders)."]
        if clips:
            L += ["- Animations to make, each as its own Action with exactly this name: %s. 30 fps, in place (the root does not travel), "
                  "looping cleanly where the motion is cyclic (first and last frame match), with weight shift, overlap and easing so they "
                  "read as alive rather than robotic. Typical lengths: Idle 2-3 s, Walk and Run one full cycle, Jump and Wave 1-2 s."
                  % ", ".join("`%s`" % c for c in clips),
                  "- So that every clip exports: push each Action onto its own NLA track on the armature (track name = action name), and "
                  "leave the armature with no active action, in its rest pose at frame 1.",
                  "- Render a few frames of each clip to check silhouettes and that feet and hands do not pass through the body."]
        else:
            L += ["- No animation clips were requested; deliver the skinned rig in its rest pose."]
        L += ["- In SUMMARY.md list the bones (count and hierarchy in one line), how the weights were made, and each clip with its length."]
        return L
    if kind == "texture":
        res = int(r.get("res") or 2048)
        maps = r.get("maps") or {}
        want = [n for k, n in (("base", "base colour"), ("rough", "roughness"), ("metal", "metallic"), ("normal", "normal")) if maps.get(k, True)]
        L = ["## Task: texture"]
        if r.get("action") == "paint":
            L += ["Author the surface look described in the notes and instruction: build it as procedural shader nodes on each material "
                  "(colour variation, edge wear from Geometry > Pointiness, cavity dirt, roughness breakup, bump for micro detail), "
                  "check it in lit renders against the reference, and then bake it to image textures as described below."]
        else:
            L += ["Bake each material's current look into image textures so the model looks the same outside Blender "
                  "(the Beshy viewport, glTF, game engines). Do not redesign the look."]
        L += ["- Maps to produce, at %d x %d: %s." % (res, res, ", ".join(want) or "base colour"),
              "- Baking needs non-overlapping UVs inside 0-1. If a mesh has none (or they overlap), make them first with "
              "Smart UV Project plus pack.",
              "- Bake with Cycles (`scene.render.engine = 'CYCLES'`, 8-16 samples, GPU if available). Base colour: bake type DIFFUSE "
              "with only the colour pass (no direct or indirect light). Roughness: ROUGHNESS. Normal: NORMAL (tangent space). "
              "Metallic: temporarily plug the metallic value into an Emission shader and bake EMIT. Add a bake margin of 8+ px.",
              "- One texture set per object (or per material if an object's materials would not fit one set sensibly). "
              "Name images `<Object>_BaseColor`, `_Roughness`, `_Metallic`, `_Normal`; set non-colour maps to Non-Color.",
              "- Rewire each material so its Principled BSDF reads the baked images through Image Texture nodes (normal through a "
              "Normal Map node). Leave the old procedural nodes in the tree, disconnected, so the source look is not lost.",
              "- Pack every image into model.blend (`image.pack()`), then save. Nothing may reference files on disk.",
              "- Verify: render lit views before and after. The baked model must match the original look closely; fix seams, black "
              "patches or lost detail before finishing."]
        return L
    return []


def variant_lines(payload):
    """When the artist asks for several takes, each agent gets a different stance."""
    v = payload.get("variant") or {}
    try:
        i, n = int(v.get("i", 1)), int(v.get("n", 1))
    except (TypeError, ValueError):
        return []
    if n < 2:
        return []
    stance = ["Take 1 is the faithful one: the most literal, conservative reading of the request, changing as little as possible.",
              "Take 2 is the confident one: a clear step further than the literal reading, where you use your own design "
              "judgement to make the result look better.",
              "Take 3 is the bold one: the most expressive reading that still satisfies every note and every Preserve item.",
              "Take 4 is the alternative one: solve the same request with a visibly different construction or shape language."]
    return ["", "## Take %d of %d" % (i, n),
            "The artist asked for %d alternative takes on this same brief, made independently by separate agents, and will "
            "keep the one they like best. You are making take %d. %s Say in SUMMARY.md what makes your take distinct."
            % (n, i, stance[min(i, len(stance)) - 1])]


def write_revise_brief(d, asset, base_vid, payload, blender, ver, kind="revise"):
    inp = os.path.join(d, "input")
    os.makedirs(inp, exist_ok=True)
    shots = payload.get("shots") or []
    cams = []
    for i, sh in enumerate(shots, 1):
        save_data_url(sh["annotated"], os.path.join(inp, "shot_%d_annotated.png" % i))
        save_data_url(sh["clean"], os.path.join(inp, "shot_%d_clean.png" % i))
        c = sh.get("camera") or {}
        if c.get("location"):
            cams.append({"name": "shot_%d" % i, "location": c["location"], "target": c["target"],
                         "fov": c.get("fov", 35), "aspect": c.get("aspect", 1.5)})
    if cams:
        write_json(os.path.join(inp, "cameras.json"), cams)
    refs = []
    rd = os.path.join(asset_dir(asset["id"]), "refs")
    for fn in asset.get("refs", []):
        shutil.copy2(os.path.join(rd, fn), os.path.join(inp, fn))
        refs.append(fn)
    base_meta = next((v for v in asset.get("versions", []) if v["id"] == base_vid), {})
    intro = ("An artist reviewed the 3D model **%s** (version %s) and marked it up. Revise the model so every note is "
             "addressed, without disturbing anything else." % (asset["name"], base_vid))
    if kind != "revise":
        intro = ("Carry out the %s task described below on the 3D model **%s** (version %s). The artist may also have marked "
                 "up the model; treat their notes as extra requirements for this task. Change nothing the task does not need."
                 % (TASKS[kind].lower(), asset["name"], base_vid))
    L = ["# Beshy %s brief" % ("revision" if kind == "revise" else TASKS[kind].lower()), "", intro, "",
         "## Files in this folder",
         "- `model.blend` - the model. Edit it in place and save back to this exact file.",
         ]
    for i in range(1, len(shots) + 1):
        L.append("- `input/shot_%d_annotated.png` - the artist's viewport with their red numbered markup drawn on it." % i)
        L.append("- `input/shot_%d_clean.png` - the same camera without markup." % i)
    for fn in refs:
        L.append("- `input/%s` - %s" % (fn, "a sketch the artist drew of what they want. Match its shapes and proportions; handwritten words and "
                                        "arrows on it are instructions, not geometry." if fn.startswith("sketch_") else
                                        "reference / concept art. This is the target look."))
    if str(payload.get("around") or "").strip():
        L.append("- The artist had other things in view to judge size and fit: %s. They show in the annotated pictures only, are not in model.blend, and must not be added to it."
                 % str(payload["around"])[:600])
    L += ["", "Look at every image above before you change anything.", ""]
    sect = task_section(kind, payload, base_meta.get("stats"))
    if sect:
        L += sect + [""]
    L.append("## The artist's notes")
    notes = payload.get("notes") or []
    if not notes:
        L.append("(No marks were drawn; follow the %s.)" % ("overall instruction" if kind == "revise" and not sect else "task above"))
    for n in notes:
        bits = []
        a = n.get("anchor") or {}
        if a.get("object"):
            bits.append("on object `%s`" % a["object"])
        if a.get("point"):
            bits.append("near world position %s" % fmt3(a["point"]))
        f = n.get("faces")
        if f:
            bits.append("the artist painted %d faces on %s (highlighted orange in the shot), spanning world box %s to %s"
                        % (f.get("count", 0), ", ".join("`%s`" % o for o in f.get("objects", [])) or "the model",
                           fmt3(f["min"]), fmt3(f["max"])))
        where = "; ".join(bits)
        L.append("%d. **%s** [%s mark, shot %s]%s" % (n.get("n", 0), (n.get("text") or "(no text; infer the problem from the mark)").strip(),
                                                    n.get("kind", "mark"), n.get("shot", "-"), (" - " + where) if where else ""))
    if (payload.get("instruction") or "").strip():
        L += ["", "## Overall instruction", payload["instruction"].strip()]
    pres = [p for p in (payload.get("preserve") or []) if p.strip()]
    if pres:
        L += ["", "## Preserve (must not change)"] + ["- " + p.strip() for p in pres]
    L += variant_lines(payload)
    L += ["", tool_lines(blender, ver, cams, texture=kind == "texture"),
          common_rules(),
          "Start by inspecting the scene and rendering the current state so you know what you are changing."]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L + project_style_lines(asset, inp)))


FAST_BUILD = """- Work in this order. Fusing is by far the slowest step, and re-fusing the whole model after every tweak is what makes builds take
  half an hour:
  1. Write the build script so each major part (body, grip, trigger guard...) is made by its own function and saved to its own small
     .blend under `parts/`. When something needs fixing, rebuild only that part and reuse the saved others.
  2. Judge shape, proportions, colours and detail with the parts just sitting in place, NOT fused. They look the same in a render.
     Do all your reshaping here, and only go on when you are happy with every view and close-up.
  3. Put small details (screws, grooves, vents, knurling) into the part they sit on, not into the finished model. Repeated raised
     or cut patterns are better modelled straight into that part's surface than fused on one by one.
  4. Fuse the parts once, at the end. Do it in ONE step, not in a loop: put everything to add in a collection and use a single Boolean
     modifier with `operand_type='COLLECTION'`, `solver='EXACT'`, `operation='UNION'`, `material_mode='INDEX'`; a second one with
     'DIFFERENCE' does all the cuts. The same works for the details within a part.
- Fusing goes wrong for a few known reasons, so prevent them: give every piece clean closed geometry with outward normals and no
  self-intersections (check after bevelling; a bevel wider than half the thinnest edge folds over itself), let pieces overlap by at
  least 0.5 mm instead of touching, and never leave two faces in the same plane.
- If the weld check fails, find the one piece that causes it (check each part on its own first), fix that piece and fuse again. Do not
  put retries with random offsets around every operation. If a tiny cosmetic detail keeps breaking the weld after two tries, simplify
  or drop it and say so in the summary.
- Render only what you need to see: two or three views while shaping, the full set once near the end."""


def build_rules():
    return [
          "- Deliver ONE mesh object named after the asset: a single continuous, welded, watertight surface. You may model the parts "
          "separately while you work, but before you finish fuse them into one (Boolean modifier, UNION, EXACT solver, applied), "
          "so parts become one skin where they meet. No interpenetrating shells, no floating pieces, no faces hidden inside.",
          "- Bevel and round each part before fusing it; after the last union merge by distance, recalculate normals outward and shade "
          "smooth with sharp edges kept (auto smooth or weighted normals).",
          FAST_BUILD,
          "- Colours come from material slots on that one mesh: assign each region's faces to its material (a Boolean keeps the materials "
          "of the pieces it joins).",
          "- Only keep something as its own object if it cannot be part of the skin (see-through glass, a part the artist says must move "
          "or come off, or anything the description asks to keep separate). Parent it to the main mesh and say so in the summary.",
          WELD_CHECK,
          "- Put the model on the ground: lowest point at Z = 0, centred on X/Y, front facing -Y.",
          "- Get the big forms and silhouette right first (compare a clay render against the sketch), then add secondary forms, then small details.",
          "- Give every region a named material with a believable base colour, roughness and metallic value.",
          "- Run `bpy.ops.uv.smart_project()` on the mesh once its shape is final."]


def like_models(payload):
    """The existing models a new one should look like it belongs with: [(asset, version id)], at most 3."""
    out = []
    for x in (payload.get("like") or [])[:3]:
        aid, vid = str(x.get("asset") or ""), str(x.get("version") or "")
        a = load_asset(aid) if re.fullmatch(r"[a-z0-9\-]+", aid) else None
        if not a or vid not in [v["id"] for v in a["versions"]]:
            raise RuntimeError("The model to match the style of is no longer in the library. Pick another.")
        out.append((a, vid))
    return out


def style_model_lines(d, payload):
    """Copies the style models into the job folder with pictures of them, and says how to use them."""
    L = []
    for i, (a, vid) in enumerate(like_models(payload), 1):
        sd = os.path.join(d, "input", "style_model_%d" % i)
        os.makedirs(sd, exist_ok=True)
        blend = os.path.join(sd, "model.blend")
        shutil.copy2(os.path.join(version_dir(a["id"], vid), "model.blend"), blend)
        for clay in (0, 1):
            blender_run(blend, "views", {"out": sd, "views": "three_quarter,right,front", "size": 1000, "clay": clay})
        st = next(v for v in a["versions"] if v["id"] == vid).get("stats") or {}
        facts = []
        if st.get("triangles"):
            facts.append("%d triangles" % st["triangles"])
        if st.get("size"):
            facts.append("%s m" % " x ".join("%.3g" % n for n in st["size"]))
        L.append("- `input/style_model_%d/model.blend` - **%s**%s. Pictures of it, lit and in clay (`*_clay.png`), are in the same folder."
                 % (i, a["name"], " (" + ", ".join(facts) + ")" if facts else ""))
    if not L:
        return []
    return ["", "## Match the style of " + ("this model" if len(L) == 1 else "these models")] + L + ["",
            "The new model is a DIFFERENT object that has to look like the same artist made it for the same set. Before you build, look at "
            "every picture, then open the style model in headless Blender and measure what makes its look. Write the numbers down for "
            "yourself and use them:",
            "- how far proportions are exaggerated compared with the real thing (which parts are fattened, shortened or enlarged, and by how much);",
            "- bevel widths and corner roundness relative to the size of the part, and how thick thin things are allowed to be;",
            "- how dense the small detail is, what kind it is (screws, grooves, vents, wear) and where flat areas are left calm;",
            "- its materials: base colours, roughness, metallic, and any procedural or painted texture. Reuse its materials where the new "
            "object has the same kind of surface (append them from that file), and add new ones in the same family where it does not;",
            "- scale, which way it faces, where its origin sits, object naming, and roughly its triangle count. Follow the same conventions, "
            "also where they differ from the general rules further down.", "",
            "What NOT to take: its design. Do not start from its mesh, edit it into the new object or copy its silhouette and parts. The "
            "new object must be recognisable at a glance as what it is, by its own real-world shape and signature features. If you know "
            "the real thing, list the features that identify it first and make sure each one reads.", "",
            "Check at the end: render the new model from the same views and put them beside the style model's pictures. They should look like "
            "a set, and nobody should mistake one for the other. Never save over the style model."]


def budget_lines(payload):
    budget = payload.get("triangleBudget")
    if not budget:
        return []
    return ["", "## Triangle budget",
            "Keep the entire model at or below **{:,} triangles** after modifiers. Plan the geometry for this limit from the start. "
            "Spend triangles on the silhouette, simplify bevels and curves, and use materials for small details. "
            "Check the total with the inspect command before finishing. Simplify and check again if over budget. "
            "Report the final count in the summary.".format(budget)]


def write_sketch_brief(d, asset, payload, blender, ver):
    inp = os.path.join(d, "input")
    os.makedirs(inp, exist_ok=True)
    has_sketch = bool(payload.get("sketch"))
    if has_sketch:
        save_data_url(payload["sketch"], os.path.join(inp, "sketch.png"))
    refs = []
    rd = os.path.join(asset_dir(asset["id"]), "refs")
    for fn in asset.get("refs", []):
        if fn.startswith("sketch_"):
            continue        # the same drawings as sketch.png and the views
        shutil.copy2(os.path.join(rd, fn), os.path.join(inp, fn))
        refs.append(fn)
    L = ["# Beshy sketch-to-model brief", "",
         "Build a new 3D model called **%s** in Blender from what the artist gave you: a description, and any sketch, view drawings "
         "or concept art listed below." % asset["name"], "",
         "## Files in this folder",
         "- `model.blend` - an empty scene. Build the model in it and save back to this exact file."]
    if has_sketch:
        L.append("- `input/sketch.png` - the artist's sketch. Handwritten words and arrows on it are instructions, "
                 "not geometry. Match its silhouette and proportions.")
    views = []
    for k, label in (("front", "FRONT"), ("side", "SIDE (seen from the object's right)"), ("back", "BACK"), ("top", "TOP")):
        data = (payload.get("views") or {}).get(k)
        if data:
            save_data_url(data, os.path.join(inp, "view_%s.png" % k))
            views.append(k)
            L.append("- `input/view_%s.png` - the artist's flat drawing of the %s view of the same object." % (k, label))
    if views:
        L += ["", "## Matching the drawn views",
              "The view drawings are orthographic outlines of one object. Red arrows and handwritten words on them are instructions, not geometry. Build so that each matches: after blocking the model in, render "
              "the same views with the Beshy tool (%s) and compare outline, proportions and where parts sit against each drawing. "
              "Where two drawings disagree, trust the front view for widths and heights and the side view for depths, and say so in the summary."
              % ", ".join(views)]
    for fn in refs:
        if has_sketch or views:
            L.append("- `input/%s` - reference / concept art for style and detail." % fn)
        else:
            L.append("- `input/%s` - concept art. There is no sketch, so this is the design to build: match its shapes, proportions, "
                     "colours and details. If several images disagree, follow the first and say so in the summary." % fn)
    L += ["", "## What to build", (payload.get("prompt") or "").strip() or "The object shown in the sketch."]
    if payload.get("height"):
        L.append("\nOverall height: about %s cm (model it at real scale; 1 Blender unit = 1 m)." % payload["height"])
    L += style_model_lines(d, payload)
    style = []
    if (payload.get("style") or "").strip():
        style.append(payload["style"].strip())
    try:
        bevel = int(payload.get("bevel", -1))
    except (TypeError, ValueError):
        bevel = -1
    if bevel >= 0:
        style.append("Corner radius: %s (the artist set %d on a 0-100 scale, where 0 is razor sharp and 100 is pillow soft)."
                     % (("crisp, small bevels" if bevel < 25 else "clearly rounded edges" if bevel < 60 else "very soft, chunky rounded edges"), bevel))
    try:
        detail = int(payload.get("detail", -1))
    except (TypeError, ValueError):
        detail = -1
    if detail >= 0:
        style.append("Level of detail: %s (the artist set %d on a 0-100 scale, where 0 is a bare blockout and 100 is every small detail modelled)."
                     % (("a simple blockout of the main forms only" if detail < 25 else "main and secondary forms, few small details"
                         if detail < 60 else "fully detailed, including small parts, panel lines and fasteners"), detail))
    pal = [c for c in (payload.get("palette") or []) if re.fullmatch(r"#[0-9a-fA-F]{6}", str(c))]
    if pal:
        style.append("Colour palette, most used first (sRGB hex; convert to linear for Blender base colours): " + ", ".join(pal) +
                     ". Build the materials from these colours.")
    if style:
        L += ["", "## Style"] + ["- " + x for x in style]
    L += variant_lines(payload)
    L += budget_lines(payload)
    L += ["", "## How to build it"] + build_rules() + [
          "- Remove any leftover default objects, cameras and lights.", "",
          tool_lines(blender, ver),
          common_rules().replace("one or two plain sentences per note saying what you changed",
                                 "a few plain sentences on what you built and how it is put together")]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L + project_style_lines(asset, inp)))


def write_critique_brief(d, asset, base_vid, blender, ver):
    inp = os.path.join(d, "input")
    os.makedirs(inp, exist_ok=True)
    refs = []
    rd = os.path.join(asset_dir(asset["id"]), "refs")
    for fn in asset.get("refs", []):
        shutil.copy2(os.path.join(rd, fn), os.path.join(inp, fn))
        refs.append(fn)
    L = ["# Beshy critique brief", "",
         "You are an experienced art lead reviewing the 3D model **%s** (version %s) before it goes into a game. "
         "Find what most needs fixing and write it up as review notes. Do NOT modify `model.blend`." % (asset["name"], base_vid), "",
         "## Files in this folder", "- `model.blend` - the model to review (read only)."]
    for fn in refs:
        L.append("- `input/%s` - reference / concept art. This is the target look; judge the model against it." % fn)
    L += ["", "## How to review",
          "1. Inspect the scene, then render lit views and clay views (see Tools) and look at every image.",
          "2. Judge, in this order: silhouette and proportions%s; primary and secondary forms; places where parts intersect, "
          "float or leave gaps; shading artefacts, pinching and missing bevels; how the materials read; anything that would "
          "look wrong in a game at normal viewing distance." % (" against the reference" if refs else ""),
          "3. Render closer shots of anything suspicious before you call it a problem (pass your own cameras with `cams=`: a JSON "
          "list of {name, location, target, fov, aspect}).",
          "", "## What to write",
          "Write `notes.json`: a JSON array of at most 8 notes, most important first. Each note is",
          '`{"text": "...", "object": "ExactObjectName", "point": [x, y, z]}`',
          "- `text`: one or two sentences a modeller can act on. Say what is wrong and what it should be instead. No vague praise or "
          "generic advice.",
          "- `object`: the exact name of the Blender object it is on.",
          "- `point`: a world-space position ON the surface where the problem is (Z up). Get it from real geometry: take the world "
          "position of a vertex of that object nearest the spot you mean. Do not guess coordinates.",
          "Only report real problems you can see in your renders. Fewer good notes beat eight weak ones; an empty array is fine if "
          "the model is ready.", "",
          tool_lines(blender, ver),
          "## Rules", "- Blender units are metres, Z is up, and the model's front faces -Y.",
          "- Never save model.blend. Do not touch files outside this folder. Do not launch the Blender UI.",
          "- Blender prints a lot to the console; pipe it through `tail` so you only read the end.", "",
          "## When you are done", "Also write SUMMARY.md: two or three plain sentences with your overall verdict. No markdown symbols."]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L + project_style_lines(asset, inp)))


def read_critique(d):
    notes = read_json(os.path.join(d, "notes.json"), None)
    if not isinstance(notes, list):
        raise RuntimeError("The agent did not produce any notes.")
    out = []
    for n in notes[:8]:
        if not isinstance(n, dict) or not str(n.get("text") or "").strip():
            continue
        p = n.get("point")
        try:
            p = [float(p[0]), float(p[1]), float(p[2])]
        except Exception:
            p = None
        out.append({"text": str(n["text"]).strip(), "object": str(n.get("object") or ""), "point": p})
    return out


def vary_title(summary):
    """Variations start their summary with a short name for the idea."""
    first = (summary.strip().splitlines() or [""])[0].strip(" #*.")
    return first if len(first) <= 60 else ""


def wait_for_leader(job, payload):
    """A model from a list can wait for the first one of that list, and then match its style."""
    lead = str(payload["follow"])
    while not job.cancel:
        a = load_asset(lead) if re.fullmatch(r"[a-z0-9\-]+", lead) and os.path.isdir(asset_dir(lead)) else None
        if not a:
            job.say("sys", "The first model of the list was not built, so this one goes ahead without it.")
            return
        if a["versions"]:
            payload["like"] = [{"asset": lead, "version": a["versions"][-1]["id"]}]
            return
        job.phase = "Waiting for %s, to match its style" % a["name"]
        time.sleep(1.5)
    raise RuntimeError("Cancelled while waiting.")


def job_thread(job, payload, resume=False):
    d = job.dir
    ok = False
    try:
        if payload.get("follow"):
            wait_for_leader(job, payload)
        job.phase = "Waiting for a free slot"
        while True:
            with LOCK:
                slots = 1 if load_settings().get("backgroundMode") else MAX_JOBS
                if sum(1 for j in JOBS.values() if j.status in ("preparing", "agent", "exporting")) < slots:
                    job.status = "preparing"
                    break
            if job.cancel:
                raise RuntimeError("Cancelled while waiting.")
            time.sleep(1)
        job.started = time.time()
        job.phase = "Preparing files"
        asset = load_asset(job.aid) if job.aid else None
        blender = blender_path()
        ver = blender_info(blender)["version"]
        provider, model, effort = resolve_task(job.kind, payload.get("ai"))
        job.provider, job.model, job.effort, job.provider_id = provider["name"], model, effort, provider["id"]
        os.makedirs(d, exist_ok=True)
        blend = os.path.join(d, "model.blend")
        resume = resume and (os.path.isfile(blend) or job.kind == "setcheck") and os.path.isfile(os.path.join(d, "BRIEF.md"))
        if resume:
            job.say("sys", "Beshy stopped while this job was running. Picking it back up%s."
                    % (" in the same AI session" if job.session else " from the files it left"))
        elif job.kind == "sketch":
            blender_run(None, "import", {"src": "", "out": blend})
            write_sketch_brief(d, asset, payload, blender, ver)
        elif job.kind == "vary":
            src = payload["src"]
            if beshy_sets.starts_from_copy(payload):
                shutil.copy2(os.path.join(version_dir(src["asset"], src["version"]), "model.blend"), blend)
            else:
                blender_run(None, "import", {"src": "", "out": blend})
            beshy_sets.write_vary_brief(d, asset, payload, blender, ver)
        elif job.kind == "setcheck":
            beshy_sets.write_look_brief(d, payload)
        elif job.kind == "critique":
            shutil.copy2(os.path.join(version_dir(job.aid, payload["base"]), "model.blend"), blend)
            write_critique_brief(d, asset, payload["base"], blender, ver)
        else:
            base = payload["base"]
            shutil.copy2(os.path.join(version_dir(job.aid, base), "model.blend"), blend)
            write_revise_brief(d, asset, base, payload, blender, ver, job.kind)
            # kept so the same brief can be run again later as another take
            write_json(os.path.join(d, "request.json"), {k: v for k, v in payload.items() if k not in ("ai", "variant")})
        before = job.before if resume or job.kind == "setcheck" else sha(blend)
        job.before = before
        job.status = "agent"
        job.phase = "%s is %s" % (provider["name"], "looking at the models" if job.kind == "setcheck" else "working in Blender")
        job.say("sys", "%s - %s, %s effort" % (provider["via"], model, effort))
        job.save()
        t0 = time.time()
        try:
            result = run_agent(job, d, provider, model, effort, resume)
        except RuntimeError:
            if not (resume and job.session and not job.cancel and time.time() - t0 < 90):
                raise
            # The saved session would not reopen; carry on from the files instead.
            job.say("sys", "The AI session could not be reopened, so a new one is continuing from the files.")
            job.session = ""
            result = run_agent(job, d, provider, model, effort, True)
        count_tokens(d)
        if job.kind == "setcheck":
            job.result = dict(beshy_sets.read_look(d, payload), project=payload.get("project") or "", folder=payload.get("folder"))
            ok = True
            job.status, job.phase = "done", "Done"
            job.say("sys", "%d thing%s found." % (len(job.result["issues"]), "" if len(job.result["issues"]) == 1 else "s"))
            return
        if job.kind == "critique":
            job.result = {"notes": read_critique(d), "base": payload["base"]}
            sp = os.path.join(d, "SUMMARY.md")
            if os.path.exists(sp):
                with open(sp, "r", encoding="utf8", errors="replace") as f:
                    job.result["summary"] = f.read().strip()
            try:
                os.remove(blend)
            except OSError:
                pass
            ok = True
            job.status, job.phase = "done", "Done"
            job.say("sys", "%d note%s suggested." % (len(job.result["notes"]), "" if len(job.result["notes"]) == 1 else "s"))
            return
        if sha(blend) == before:
            raise RuntimeError("The agent finished without changing the model. " + short(result, 400))
        job.status, job.phase = "exporting", "Rendering the new version"
        summary = ""
        sp = os.path.join(d, "SUMMARY.md")
        if os.path.exists(sp):
            with open(sp, "r", encoding="utf8", errors="replace") as f:
                summary = f.read().strip()
        if job.kind == "vary":
            payload = dict(payload, instruction=vary_title(summary) or payload.get("prompt") or "")
        meta = {"kind": job.kind, "base": payload.get("base", ""), "provider": provider["id"], "model": model,
                "effort": effort, "summary": summary or result,
                "title": " - ".join(x for x in (TASKS[job.kind] if job.kind in ("retopo", "uv", "texture") else "",
                                                (payload.get("instruction") or payload.get("prompt") or "").strip().split("\n")[0][:80]) if x),
                "rerun": os.path.exists(os.path.join(d, "request.json")),
                "recipe": payload.get("recipe") or {}, "variant": payload.get("variant") or None,
                "notes": [{"n": n.get("n"), "text": n.get("text", "")} for n in payload.get("notes", [])],
                "instruction": payload.get("instruction", ""), "seconds": round(time.time() - job.started)}
        if job.kind in ("sketch", "vary") and payload.get("triangleBudget"):
            meta["triangleBudget"] = payload["triangleBudget"]
        finish_version(job.aid, job.vid, meta)
        ok = True
        job.status, job.phase = "done", "Done"
        job.say("sys", "Version %s is ready." % job.vid)
    except Exception as e:
        if not job.cancel:
            # When Beshy itself is being killed or the computer is shutting down, the agent often dies a moment before this
            # process does. Hold off, so that job.json is still there for recover_jobs instead of being cleaned up as a failure.
            time.sleep(6)
        job.error = str(e) if str(e) else repr(e)
        job.status = "cancelled" if job.cancel else "error"
        job.phase = "Cancelled" if job.cancel else "Failed"
        job.say("err", job.error)
        log("job failed", job.id, traceback.format_exc())
    finally:
        job.ended = time.time()
        count_tokens(d)     # stopped and failed runs used tokens too
        try:
            beshy_phone.job_ended(job)
        except Exception:
            log("phone notify failed", traceback.format_exc())
        for fn in ("job.json", "job_payload.json"):     # finished either way: nothing left to recover
            try:
                os.remove(os.path.join(d, fn))
            except OSError:
                pass
        if job.kind == "setcheck":
            shutil.rmtree(d, ignore_errors=True)
        elif not ok and os.path.isdir(d) and job.kind != "critique":
            # keep the evidence, but out of the version list
            try:
                fail = os.path.join(asset_dir(job.aid), "failed")
                os.makedirs(fail, exist_ok=True)
                shutil.move(d, os.path.join(fail, "%s_%s" % (job.vid, job.id)))
            except Exception:
                pass
            if job.kind in ("sketch", "vary") and not list_versions(job.aid):
                job.say("sys", "Nothing was built, so the new asset was removed.")
                shutil.rmtree(asset_dir(job.aid), ignore_errors=True)


def start_job(kind, aid, payload, title):
    with LOCK:
        if PAUSED:
            raise RuntimeError("Beshy is updating. Send this again in a minute.")
        live = [j for j in JOBS.values() if j.status in ("queued", "preparing", "agent", "exporting")]
        if len(live) >= MAX_QUEUE:
            raise RuntimeError("%d AI jobs are already queued. Wait for some to finish or cancel them." % MAX_QUEUE)
        if kind == "critique" and any(j.aid == aid and j.kind == "critique" for j in live):
            raise RuntimeError("The AI is already reviewing this asset.")
        resolve_task(kind, payload.get("ai"))  # fail fast with a readable message
        if kind in ("sketch", "vary"):
            # Freeze the chosen limit for queued jobs, retries and recovery.
            budget = payload.get("triangleBudget", load_settings()["triangleBudget"])
            payload = dict(payload, triangleBudget=triangle_budget(budget))
        if kind == "setcheck":
            if any(j.kind == "setcheck" for j in live):
                raise RuntimeError("The AI is already looking at a set.")
            job = Job(kind, "", "", title)
            job.dir = os.path.join(beshy_sets.look_dir(), job.id)
        elif kind == "critique":
            job = Job(kind, aid, payload["base"], title)
            job.dir = os.path.join(asset_dir(aid), "critiques", job.id)
        else:
            vid = next_version_id(aid)
            job = Job(kind, aid, vid, title)
            job.dir = version_dir(aid, vid)
        os.makedirs(job.dir, exist_ok=True)
        job.payload = payload
        write_json(os.path.join(job.dir, "job_payload.json"), payload)
        job.save()
    threading.Thread(target=job_thread, args=(job, payload), daemon=True).start()
    return job


def stop_jobs(aid):
    """Before an asset is deleted: ends its AI jobs and gives them a moment to let go of their files."""
    mine = [j for j in list(JOBS.values()) if j.aid == aid and j.status in LIVE]
    for j in mine:
        j.cancel = True
        if j.proc:
            kill_tree(j.proc)
    for _ in range(40):
        if not any(j.status in LIVE for j in mine):
            break
        time.sleep(0.25)
    if mine:
        time.sleep(0.7)     # their threads still tidy up after the status changes


def recover_jobs():
    """Called at start-up. Jobs that were queued or running when Beshy last stopped are put back:
    queued ones start normally, running ones resume in the same folder (and the same AI session when there is one)."""
    found = []
    for aid in os.listdir(ASSETS):
        for sub_ in ("versions", "critiques"):
            root = os.path.join(ASSETS, aid, sub_)
            if not os.path.isdir(root):
                continue
            for name in os.listdir(root):
                d = os.path.join(root, name)
                j = read_json(os.path.join(d, "job.json"))
                if j and j.get("status") in ("queued", "preparing", "agent", "exporting") and j.get("id") not in JOBS:
                    found.append((j.get("started") or 0, d, j))
    looks = beshy_sets.look_dir()
    for name in os.listdir(looks) if os.path.isdir(looks) else []:
        d = os.path.join(looks, name)
        j = read_json(os.path.join(d, "job.json")) if os.path.isdir(d) else None
        if j and j.get("id") not in JOBS:
            found.append((j.get("started") or 0, d, j))
    for _, d, j in sorted(found, key=lambda x: x[0]):
        try:
            payload = read_json(os.path.join(d, "job_payload.json"), {}) or {}
            if j.get("provider"):
                payload["ai"] = {"provider": j["provider"], "model": j.get("model") or "", "effort": j.get("effort") or ""}
            job = Job(j["kind"], j["asset"], j["version"], j.get("title") or "Recovered job", j["id"])
            job.dir, job.payload = d, payload
            job.session, job.before = j.get("session") or "", j.get("before") or ""
            job.provider_id, job.model, job.effort = j.get("provider") or "", j.get("model") or "", j.get("effort") or ""
            log("recovering job", job.id, job.aid, job.vid, j.get("status"), "session" if job.session else "no session")
            threading.Thread(target=job_thread, args=(job, payload, j.get("status") != "queued"), daemon=True).start()
        except Exception as e:
            log("could not recover job in", d, e)


# ------------------------------------------------------------------ http
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
        ".glb": "model/gltf-binary", ".json": "application/json", ".ico": "image/x-icon", ".md": "text/plain; charset=utf-8"}


def browse(path):
    if not path:
        return {"path": "", "parent": None, "dirs": beshy_os.browse_roots(), "files": []}
    path = os.path.abspath(os.path.expanduser(path))
    dirs, files = [], []
    try:
        for e in os.scandir(path):
            try:
                if e.name.startswith((".", "$")):
                    continue
                if e.is_dir():
                    dirs.append({"name": e.name, "path": e.path})
                elif e.name.lower().endswith(MODEL_EXT):
                    files.append({"name": e.name, "path": e.path, "size": e.stat().st_size})
            except OSError:
                pass
    except OSError as e:
        raise RuntimeError("Cannot open folder: %s" % e)
    dirs.sort(key=lambda d: d["name"].lower())
    files.sort(key=lambda d: d["name"].lower())
    parent = os.path.dirname(path)
    return {"path": path, "parent": "" if parent == path else parent, "dirs": dirs, "files": files}


# ------------------------------------------------------------------ projects
# A project groups assets and can point at a folder on disk. Syncing a project imports every model
# file under that folder (sub-folders become Beshy folders) and adds a new version when a file changed.
PROJECTS = os.path.join(WORK, "projects.json")
SCAN = {"running": False}
SKIP_DIRS = {"intermediate", "saved", "binaries", "deriveddatacache", "node_modules", "__pycache__"}


def load_projects():
    return read_json(PROJECTS, []) or []


def get_project(pid):
    for p in load_projects():
        if p.get("id") == pid:
            return p
    raise RuntimeError("no such project")


def project_style_dir(pid):
    if not re.fullmatch(r"[a-z0-9\-]+", pid or ""):
        raise RuntimeError("bad project id")
    return os.path.join(WORK, "projects", pid, "style")


def project_style_refs(pid):
    sd = project_style_dir(pid)
    return sorted(f for f in os.listdir(sd) if f.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))) if os.path.isdir(sd) else []


def project_style_lines(asset, inp):
    """The project's art direction, added to every brief for an asset in that project."""
    pid = asset.get("project") or ""
    try:
        p = get_project(pid) if pid else None
    except Exception:
        p = None
    if not p:
        return []
    text, imgs = (p.get("style") or "").strip(), project_style_refs(pid)
    if not text and not imgs:
        return []
    L = ["", "", "## Project art direction",
         "This model belongs to the project **%s**. Every asset in that project has to look like it belongs with the others, "
         "so hold to this direction in everything you make, change or judge. It applies on top of the task above. "
         "Where one of the artist's own notes contradicts it, the note wins; say so in the summary." % p["name"]]
    if text:
        L += ["", text]
    if imgs:
        L.append("")
    for fn in imgs:
        shutil.copy2(os.path.join(project_style_dir(pid), fn), os.path.join(inp, "style_" + fn))
        L.append("- `input/style_%s` - project style reference. Look at it. Match its shape language, edge softness, "
                 "level of detail, palette and material feel; do not copy its subject." % fn)
    return L


def scan_models(root, exts):
    out, work = [], os.path.normcase(os.path.abspath(WORK))
    for dp, dn, fn in os.walk(root):
        dn[:] = sorted(d for d in dn if not d.startswith((".", "$")) and d.lower() not in SKIP_DIRS
                       and os.path.normcase(os.path.abspath(os.path.join(dp, d))) != work)
        for f in sorted(fn):
            if f.lower().endswith(exts):
                out.append(os.path.join(dp, f))
    return out


def sync_project(pid):
    p = get_project(pid)
    root = p.get("root") or ""
    exts = tuple(e for e in (p.get("exts") or MODEL_EXT) if e in MODEL_EXT) or MODEL_EXT
    try:
        files = scan_models(root, exts)
        known = {os.path.normcase(os.path.abspath(a["source"])): a for a in list_assets()
                 if a.get("project") == pid and a.get("source") and a["source"] != "sketch"}
        SCAN.update(total=len(files), done=0, added=0, updated=0, current="", errors=[])
        for f in files:
            if SCAN.get("cancel"):
                break
            SCAN["current"] = os.path.basename(f)
            try:
                a = known.get(os.path.normcase(os.path.abspath(f)))
                mt = os.path.getmtime(f)
                if not a:
                    rel = os.path.relpath(os.path.dirname(f), root).replace("\\", "/")
                    import_asset(f, "", "" if rel == "." else rel, pid)
                    SCAN["added"] += 1
                elif mt > float(a.get("sourceMtime") or 0) + 1:
                    add_version_file(a["id"], f, {"kind": "import", "title": "Updated from its file",
                                                  "summary": "The source file changed on disk: " + f})
                    aj = os.path.join(asset_dir(a["id"]), "asset.json")
                    d = read_json(aj)
                    d["sourceMtime"] = mt
                    write_json(aj, d)
                    SCAN["updated"] += 1
            except Exception as e:
                log("project sync:", f, e)
                SCAN["errors"].append({"file": f, "error": short(str(e), 400)})
            SCAN["done"] += 1
    finally:
        SCAN["running"] = False
        SCAN["current"] = ""
        SCAN["finished"] = time.time()
        SCAN.pop("cancel", None)


def start_sync(pid):
    p = get_project(pid)
    if not p.get("root") or not os.path.isdir(p["root"]):
        raise RuntimeError("This project has no folder to import from.")
    with LOCK:
        if SCAN.get("running"):
            raise RuntimeError("Another project is still importing. Wait for it to finish.")
        SCAN.clear()
        SCAN.update(running=True, project=pid, total=0, done=0, added=0, updated=0, current="", errors=[])
    threading.Thread(target=sync_project, args=(pid,), daemon=True).start()


def projects_public():
    counts = {}
    for a in list_assets():
        if beshy_sets.hidden(a):
            continue
        counts[a.get("project") or ""] = counts.get(a.get("project") or "", 0) + 1
    return [dict(p, count=counts.get(p["id"], 0), styleRefs=project_style_refs(p["id"])) for p in load_projects()]


def public_state(force=False):
    s = load_settings()
    b = find_blender(s.get("blender", ""))
    provs = []
    for p in detect_all(force):
        # Model ids the user added by hand, for models newer than this copy of Beshy knows about.
        p = dict(p)
        have = {m["id"] for m in p.get("models") or []}
        extra = [str(x) for x in (s.get("extraModels") or {}).get(p["id"], []) if str(x) not in have]
        p["models"] = [{"id": x, "label": x, "custom": True} for x in extra] + list(p.get("models") or [])
        provs.append(p)
    return {"version": VERSION, "settings": s, "blender": blender_info(b), "providers": provs, "tasks": TASKS,
            "workspace": WORK, "agentsDoc": os.path.join(ROOT, "AGENTS.md"), "port": PORT, "jobs": [j.public(10 ** 9) for j in JOBS.values()
                                        if j.status in ("queued", "preparing", "agent", "exporting")]}


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Beshy"

    def log_message(self, *a):
        pass

    def send_bytes(self, code, body, ctype="application/json", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        extra = dict(extra or {})
        self.send_header("Cache-Control", extra.pop("Cache-Control", "no-store"))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, obj, code=200):
        self.send_bytes(code, json.dumps(obj).encode("utf8"))

    def send_file(self, path, cache=False):
        if not os.path.isfile(path):
            return self.send_json({"error": "not found"}, 404)
        with open(path, "rb") as f:
            body = f.read()
        self.send_bytes(200, body, MIME.get(os.path.splitext(path)[1].lower(), "application/octet-stream"),
                        {"Cache-Control": "private, max-age=86400"} if cache else None)

    def guard(self, write):
        host = (self.headers.get("Host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            return False
        if write:
            # Blocks other web pages from driving this server: a cross-site page can't set this header.
            if self.headers.get("X-Beshy") != "1":
                return False
            origin = self.headers.get("Origin")
            if origin and urllib.parse.urlparse(origin).hostname not in ("127.0.0.1", "localhost"):
                return False
        return True

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 200 * 1024 * 1024:
            raise RuntimeError("request too large")
        raw = self.rfile.read(n) if n else b""
        return json.loads(raw.decode("utf8")) if raw else {}

    def do_GET(self):
        global LAST_PING
        try:
            if not self.guard(False):
                return self.send_json({"error": "forbidden"}, 403)
            u = urllib.parse.urlparse(self.path)
            q = dict(urllib.parse.parse_qsl(u.query))
            p = urllib.parse.unquote(u.path)
            if p == "/api/ping":
                LAST_PING = time.time()
                return self.send_json({"ok": True, "app": "beshy", "version": VERSION, "workspace": WORK, "update": beshy_update.brief()})
            if p == "/api/update":
                return self.send_json(beshy_update.status())
            if p == "/api/phone":
                return self.send_json(beshy_phone.status(q.get("quick") != "1"))
            if p == "/api/state":
                return self.send_json(public_state())
            if p == "/api/assets":
                return self.send_json({"assets": list_assets(), "projects": projects_public(), "scan": dict(SCAN)})
            if p == "/api/ready":
                return self.send_json({"ready": ready_list(q.get("project", ""), q.get("all") in ("1", "true")),
                                       "manifest": os.path.join(WORK, "ready.json"), "docs": os.path.join(ROOT, "AGENTS.md")})
            if p == "/api/setcheck":
                return self.send_json(beshy_sets.set_check(q.get("project", ""), q.get("folder"), int(re.sub(r"\D", "", q.get("budget", "")) or 0)))
            if p == "/api/browse":
                return self.send_json(browse(q.get("path", "")))
            m = re.fullmatch(r"/api/jobs/(\w+)", p)
            if m:
                j = JOBS.get(m.group(1))
                return self.send_json(j.public(int(q.get("since", 0))) if j else {"error": "no such job"}, 200 if j else 404)
            m = re.fullmatch(r"/api/assets/([a-z0-9\-]+)/versions/(V\d+)/review", p)
            if m:
                return self.send_json(read_json(os.path.join(version_dir(m.group(1), m.group(2)), "review.json"), {}) or {})
            m = re.fullmatch(r"/api/projects/([a-z0-9\-]+)/style/([^/\\]+)", p)
            if m:
                if m.group(2) not in project_style_refs(m.group(1)):
                    return self.send_json({"error": "not found"}, 404)
                return self.send_file(os.path.join(project_style_dir(m.group(1)), m.group(2)), cache=False)
            if p.startswith("/files/"):
                rel = p[len("/files/"):]
                full = os.path.abspath(os.path.join(ASSETS, rel))
                if not full.startswith(os.path.abspath(ASSETS) + os.sep):
                    return self.send_json({"error": "forbidden"}, 403)
                return self.send_file(full, cache="t" in q)
            rel = "index.html" if p in ("/", "") else p.lstrip("/")
            full = os.path.abspath(os.path.join(WEB, rel))
            if not full.startswith(os.path.abspath(WEB) + os.sep):
                return self.send_json({"error": "forbidden"}, 403)
            return self.send_file(full)
        except Exception as e:
            log("GET error", self.path, traceback.format_exc())
            try:
                self.send_json({"error": str(e)}, 500)
            except Exception:
                pass

    def do_POST(self):
        with LOCK:
            POSTS.append(self)
        try:
            if not self.guard(True):
                return self.send_json({"error": "forbidden"}, 403)
            p = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
            b = self.body()
            if p == "/api/quit":
                # A newer copy of Beshy was started and wants to take over. Never while work is running.
                if busy() or SCAN.get("running"):
                    return self.send_json({"ok": False})
                log("asked to quit")
                threading.Timer(0.3, self.server.shutdown).start()
                return self.send_json({"ok": True})
            m = re.fullmatch(r"/api/update/(check|install|cancel|seen)", p)
            if m:
                return self.send_json(getattr(beshy_update, m.group(1))())
            if p.startswith("/api/phone/"):
                return self.send_json(beshy_phone.desktop_post(p, b))
            return self.send_json(self.route_post(p, b))
        except Exception as e:
            log("POST error", self.path, traceback.format_exc())
            try:
                self.send_json({"error": str(e)}, 400)
            except Exception:
                pass
        finally:
            with LOCK:
                POSTS.remove(self)

    @staticmethod
    def route_post(p, b):
        if p == "/api/detect":
            if not b.get("quick"):
                _blender_info.clear()
            return public_state(force=True)
        if p == "/api/settings":
            s = load_settings()
            for k in ("onboarded", "blender", "defaultProvider", "providers", "lastBrowse", "lastExport", "updateCheck"):
                if k in b:
                    s[k] = b[k]
            if "triangleBudget" in b:
                s["triangleBudget"] = triangle_budget(b["triangleBudget"])
            for key in ("backgroundMode", "gpuBaking"):
                if key in b:
                    if not isinstance(b[key], bool):
                        raise RuntimeError("Expected a checkbox value for " + key)
                    s[key] = b[key]
            if isinstance(b.get("extraModels"), dict):
                s["extraModels"] = {k: [str(x).strip()[:80] for x in v if re.fullmatch(r"[A-Za-z0-9._:\-\[\]]+", str(x).strip())][:12]
                                    for k, v in b["extraModels"].items() if k in ("claude", "codex") and isinstance(v, list)}
            for t, tv in (b.get("tasks") or {}).items():
                if t in s["tasks"]:
                    s["tasks"][t] = {"provider": tv.get("provider", ""), "model": tv.get("model", ""), "effort": tv.get("effort", "")}
            if s.get("blender"):
                s["blender"] = beshy_os.as_blender(s["blender"])
            if s.get("blender") and not os.path.isfile(s["blender"]):
                raise RuntimeError("That Blender path does not exist.")
            save_settings(s)
            return public_state()
        if p == "/api/clientlog":
            log("client:", short(b.get("msg", ""), 800))
            return {"ok": True}
        if p == "/api/projects":
            name = str(b.get("name") or "").strip()[:60]
            root = str(b.get("root") or "").strip()
            if not name:
                raise RuntimeError("Give the project a name.")
            if root and not os.path.isdir(root):
                raise RuntimeError("That folder does not exist: " + root)
            with LOCK:
                ps = load_projects()
                pid, i = slug(name), 2
                while any(x["id"] == pid for x in ps):
                    pid = "%s-%d" % (slug(name), i)
                    i += 1
                ps.append({"id": pid, "name": name, "root": os.path.abspath(root) if root else "",
                           "exts": [e for e in (b.get("exts") or []) if e in MODEL_EXT], "created": time.time()})
                write_json(PROJECTS, ps)
            if root and b.get("sync", True):
                start_sync(pid)
            return {"project": pid, "projects": projects_public(), "scan": dict(SCAN)}
        if p == "/api/projects/cancel":
            if SCAN.get("running"):
                SCAN["cancel"] = True
            return {"ok": True}
        m = re.fullmatch(r"/api/projects/([a-z0-9\-]+)/(sync|delete|update|style/add|style/delete)", p)
        if m:
            pid = m.group(1)
            if m.group(2) == "update":
                with LOCK:
                    ps = load_projects()
                    for x in ps:
                        if x["id"] == pid:
                            if "name" in b and str(b["name"]).strip():
                                x["name"] = str(b["name"]).strip()[:60]
                            if "style" in b:
                                x["style"] = str(b["style"])[:8000]
                    write_json(PROJECTS, ps)
                get_project(pid)
                return {"projects": projects_public()}
            if m.group(2) == "style/add":
                get_project(pid)
                sd = project_style_dir(pid)
                os.makedirs(sd, exist_ok=True)
                if len(project_style_refs(pid)) >= 8:
                    raise RuntimeError("A project can hold up to 8 style images. Remove one first.")
                stem = re.sub(r"[^a-zA-Z0-9_]+", "_", os.path.splitext(str(b.get("name") or "ref"))[0])[:40] or "ref"
                tmp = os.path.join(sd, "_new")
                ext = {"jpeg": "jpg"}.get(save_data_url(b.get("data"), tmp), None)
                kind = re.match(r"data:image/(\w+);", b.get("data") or "").group(1)
                ext = {"jpeg": "jpg"}.get(kind, kind)
                fn, i = "%s.%s" % (stem, ext), 2
                while os.path.exists(os.path.join(sd, fn)):
                    fn = "%s_%d.%s" % (stem, i, ext)
                    i += 1
                os.replace(tmp, os.path.join(sd, fn))
                return {"projects": projects_public()}
            if m.group(2) == "style/delete":
                fn = os.path.basename(str(b.get("name") or ""))
                if fn in project_style_refs(pid):
                    os.remove(os.path.join(project_style_dir(pid), fn))
                return {"projects": projects_public()}
            if m.group(2) == "sync":
                start_sync(pid)
                return {"scan": dict(SCAN)}
            get_project(pid)
            if SCAN.get("running") and SCAN.get("project") == pid:
                raise RuntimeError("This project is still importing. Cancel that first.")
            n = 0
            for a in list_assets():
                if a.get("project") == pid:
                    if b.get("assets"):
                        shutil.rmtree(asset_dir(a["id"]), ignore_errors=True)
                    else:
                        d = read_json(os.path.join(asset_dir(a["id"]), "asset.json"))
                        d["project"] = ""
                        write_json(os.path.join(asset_dir(a["id"]), "asset.json"), d)
                    n += 1
            with LOCK:
                write_json(PROJECTS, [x for x in load_projects() if x["id"] != pid])
            return {"ok": True, "assets": n}
        if p == "/api/assets/import":
            s = load_settings()
            s["lastBrowse"] = os.path.dirname(b["path"])
            save_settings(s)
            return {"asset": import_asset(b["path"], b.get("name", ""), b.get("folder", ""), str(b.get("project") or ""))}
        if p == "/api/assets/upload":
            fn = os.path.basename(str(b.get("filename") or "model.glb"))
            if not fn.lower().endswith(MODEL_EXT):
                raise RuntimeError("Not a supported model file: " + fn)
            up = os.path.join(WORK, "uploads", uuid.uuid4().hex[:8])
            os.makedirs(up)
            try:
                data = str(b.get("data") or "")
                with open(os.path.join(up, fn), "wb") as f:
                    f.write(base64.b64decode(data.split(",", 1)[1] if data.startswith("data:") else data))
                a = import_asset(os.path.join(up, fn), b.get("name") or os.path.splitext(fn)[0], b.get("folder", ""), str(b.get("project") or ""))
                meta = read_json(os.path.join(asset_dir(a["id"]), "asset.json"))
                meta["source"] = "dropped file " + fn
                write_json(os.path.join(asset_dir(a["id"]), "asset.json"), meta)
            finally:
                shutil.rmtree(up, ignore_errors=True)
            return {"asset": load_asset(a["id"])}
        if p == "/api/provider/login":
            pr = provider_by_id(b.get("id"))
            if not pr or not pr["installed"]:
                raise RuntimeError("That app is not installed on this computer.")
            args = ["auth", "login"] if pr["id"] == "claude" else ["login"]
            beshy_os.sign_in(pr["path"], args, clean_env())
            return {"ok": True}
        if p == "/api/setcheck/look":
            return {"job": beshy_sets.start_look(str(b.get("project") or ""), b.get("folder"), b.get("ai")).public()}
        if p == "/api/assets/sketch":
            name = (b.get("name") or "").strip() or "New model"
            like_models(b)      # a readable error now, before an empty asset exists
            aid = new_asset(name, b.get("folder", ""), "sketch", str(b.get("project") or ""))
            try:
                if b.get("sketch"):
                    add_ref(aid, b["sketch"], True)
                for k, view in (b.get("views") or {}).items():      # kept with the model, so later revisions see them too
                    if view and re.fullmatch(r"front|side|back|top", k):
                        add_ref(aid, view, k)
                for r in b.get("refs") or []:
                    add_ref(aid, r)
                job = start_job("sketch", aid, b, "Building " + name)
            except Exception:
                shutil.rmtree(asset_dir(aid), ignore_errors=True)
                raise
            return {"job": job.public(), "asset": aid}
        m = re.fullmatch(r"/api/jobs/(\w+)/retry", p)
        if m:
            j = JOBS.get(m.group(1))
            if not j or not getattr(j, "payload", None):
                raise RuntimeError("That job is gone. Send it again from the review.")
            if j.kind == "setcheck":
                return {"job": beshy_sets.start_look(j.payload.get("project") or "", j.payload.get("folder"), b.get("ai") or j.payload.get("ai")).public()}
            if j.kind == "vary":
                raise RuntimeError("Start it again from the Variations page.")
            if j.kind == "sketch" or not os.path.isdir(asset_dir(j.aid)):
                raise RuntimeError("Build it again from the Sketch page.")
            pl = dict(j.payload)
            pl["ai"] = b.get("ai") or pl.get("ai")
            if pl.get("base") and not os.path.isdir(version_dir(j.aid, pl["base"])):
                raise RuntimeError("The version this was based on no longer exists.")
            return {"job": start_job(j.kind, j.aid, pl, j.title).public()}
        m = re.fullmatch(r"/api/jobs/(\w+)/cancel", p)
        if m:
            j = JOBS.get(m.group(1))
            if j:
                j.cancel = True
                if j.proc:
                    kill_tree(j.proc)
            return {"ok": True}
        m = re.fullmatch(r"/api/assets/([a-z0-9\-]+)(/.*)?", p)
        if not m:
            raise RuntimeError("unknown endpoint")
        aid, rest = m.group(1), m.group(2) or ""
        ad = asset_dir(aid)
        if not os.path.isdir(ad):
            raise RuntimeError("no such asset")
        if rest == "/update":
            a = read_json(os.path.join(ad, "asset.json"))
            for k in ("seen", "approved"):
                if k in b:
                    a[k] = str(b[k]) if re.fullmatch(r"V\d+", str(b[k])) else ""
                    if k == "approved":
                        a["approvedAt"] = time.time() if a[k] else 0
                        if a[k] and a.get("vary"):
                            a["vary"]["kept"] = True
            if b.get("handoff") is None and "handoff" in b:
                a.pop("handoff", None)
            for k in ("name", "folder", "project"):
                if k in b:
                    a[k] = str(b[k]).strip()
            if b.get("keep") and a.get("vary"):
                a["vary"]["kept"] = True      # from now on a model of its own
            if isinstance(b.get("shots"), list):
                a["shots"] = b["shots"][:40]
            write_json(os.path.join(ad, "asset.json"), a)
            if "approved" in b:
                write_ready_manifest()
            return {"asset": load_asset(aid)}
        if rest == "/delivered":
            # An agent reports that it brought this approved version into its project.
            a = read_json(os.path.join(ad, "asset.json"))
            vid = str(b.get("version") or a.get("approved") or "")
            if not vid or vid != a.get("approved"):
                raise RuntimeError("Version %s is not the approved one (approved: %s)." % (vid or "?", a.get("approved") or "none"))
            path = str(b.get("path") or "").strip()
            a["delivered"] = {"version": vid, "by": str(b.get("by") or "an agent")[:60], "path": path, "time": time.time()}
            src = a.get("source") or ""
            if path and src and os.path.isfile(src) and os.path.normcase(os.path.abspath(path)) == os.path.normcase(os.path.abspath(src)):
                a["sourceMtime"] = os.path.getmtime(src)   # the source file now holds this version; Sync must not re-import it
            write_json(os.path.join(ad, "asset.json"), a)
            write_ready_manifest()
            return {"asset": load_asset(aid)}
        if rest == "/vary":
            return beshy_sets.new_variations(aid, b)
        if rest == "/delete":
            for x in list_assets():     # variations nobody kept go with the model they were made from
                if beshy_sets.hidden(x) and x["vary"].get("asset") == aid:
                    stop_jobs(x["id"])
                    shutil.rmtree(asset_dir(x["id"]), ignore_errors=True)
            stop_jobs(aid)
            shutil.rmtree(ad, ignore_errors=True)
            return {"ok": True}
        if rest == "/refs":
            add_ref(aid, b["image"], bool(b.get("sketch")))
            return {"asset": load_asset(aid)}
        if rest == "/refs/delete":
            fn = os.path.basename(b["name"])
            try:
                os.remove(os.path.join(ad, "refs", fn))
            except OSError:
                pass
            return {"asset": load_asset(aid)}
        if rest == "/versions/add":
            # An outside agent (or a script) hands a finished model back as the next version.
            src = os.path.abspath(str(b.get("path") or ""))
            if not os.path.isfile(src) or not src.lower().endswith(MODEL_EXT):
                raise RuntimeError("path must be an existing model file (%s)." % ", ".join(MODEL_EXT))
            nv = add_version_file(aid, src, {"kind": "agent", "base": str(b.get("base") or ""), "source": src,
                                             "title": "Returned by " + (str(b.get("by") or "an outside agent"))[:60],
                                             "summary": str(b.get("summary") or "").strip()[:6000]})
            return {"asset": load_asset(aid), "version": nv}
        if rest == "/handoff":
            # Same brief a Beshy agent would get, written to a folder for an agent that lives somewhere else (T3, a terminal).
            kind = b.get("kind") or "revise"
            if kind not in TASKS or kind in NOT_ON_ONE + ("critique",):
                raise RuntimeError("unknown task")
            base = b.get("base") or ""
            asset = load_asset(aid)
            if not os.path.isdir(version_dir(aid, base)):
                raise RuntimeError("no such version")
            d = os.path.join(WORK, "handoff", "%s_%s_%s" % (aid, base, time.strftime("%m%d_%H%M%S")))
            os.makedirs(d)
            shutil.copy2(os.path.join(version_dir(aid, base), "model.blend"), os.path.join(d, "model.blend"))
            blender = blender_path()
            write_revise_brief(d, asset, base, b, blender, blender_info(blender)["version"], kind)
            add = "http://127.0.0.1:%d/api/assets/%s/versions/add" % (PORT, aid)
            with open(os.path.join(d, "BRIEF.md"), "a", encoding="utf8") as f:
                f.write("\n\n## Handing the result back to Beshy\n"
                        "You are not running inside Beshy, so nothing collects your result automatically.\n"
                        "- If this asset is generated by a script or pipeline in the project you are working in (source of this asset: `%s`), "
                        "prefer fixing it there so the change survives regeneration, then export the result. Otherwise edit `model.blend` in this folder.\n"
                        "- When the model is done, register it as the next version so the artist can review it (Beshy must be running):\n\n"
                        "      curl -s -X POST %s -H \"X-Beshy: 1\" -H \"Content-Type: application/json\" "
                        "-d \"{\\\"path\\\": \\\"<absolute path to the .blend/.glb/.fbx>\\\", \\\"base\\\": \\\"%s\\\", "
                        "\\\"by\\\": \\\"<who you are>\\\", \\\"summary\\\": \\\"<what you changed, plain text>\\\"}\"\n\n"
                        "  Use forward slashes in the path. The reply names the new version.\n"
                        "- `%s` describes the rest of Beshy's local API and where its files live.\n"
                        % (asset.get("source") or "unknown", add, base, os.path.join(ROOT, "AGENTS.md")))
            prompt = ("I reviewed the 3D model \"%s\" (%s) in Beshy and left notes. Read %s and look at the images in its input folder, "
                      "then make the changes and register the result as a new Beshy version the way the end of that brief describes."
                      % (asset["name"], base, os.path.join(d, "BRIEF.md")))
            aj = read_json(os.path.join(ad, "asset.json"))
            aj["handoff"] = {"base": base, "time": time.time(), "dir": d}
            write_json(os.path.join(ad, "asset.json"), aj)
            return {"dir": d, "prompt": prompt}
        if rest == "/revise":
            kind = b.get("kind") or "revise"
            if kind not in TASKS or kind in NOT_ON_ONE:
                raise RuntimeError("unknown task")
            job = start_job(kind, aid, b, KIND_TITLES[kind] + " " + (load_asset(aid) or {}).get("name", aid))
            return {"job": job.public()}
        m2 = re.fullmatch(r"/versions/(V\d+)/(\w+)", rest)
        if m2:
            vid, act = m2.group(1), m2.group(2)
            vd = version_dir(aid, vid)
            if not os.path.isdir(vd):
                raise RuntimeError("no such version")
            if act == "review":
                write_json(os.path.join(vd, "review.json"), b)
                return {"ok": True}
            if act == "open":
                subprocess.Popen([blender_path(), os.path.join(vd, "model.blend")], env=clean_env(), **beshy_os.DETACHED)
                return {"ok": True}
            if act == "check":
                blend, out = os.path.join(vd, "model.blend"), os.path.join(vd, "check.json")
                if b.get("force") or not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(blend):
                    blender_run(blend, "check", {"out": out})
                return {"report": read_json(out, {})}
            if act in ("cleanup", "gameready", "parts"):
                with LOCK:
                    nv = next_version_id(aid)
                    nd = version_dir(aid, nv)
                    os.makedirs(nd)
                try:
                    nb = os.path.join(nd, "model.blend")
                    shutil.copy2(os.path.join(vd, "model.blend"), nb)
                    rep = os.path.join(nd, act + ".json")
                    blender_run(nb, act, {"out": rep})
                    r = read_json(rep, {}) or {}
                    finish_version(aid, nv, {"kind": act, "base": vid,
                                             "title": {"cleanup": "Mesh cleanup", "gameready": "Game-ready pass",
                                                       "parts": "Split by material"}[act],
                                             "summary": r.get("summary") or "Done."})
                except Exception:
                    shutil.rmtree(nd, ignore_errors=True)
                    raise
                return {"asset": load_asset(aid), "version": nv}
            if act == "promote":
                # A variation becomes the next version of the model it was made from.
                to = str(b.get("to") or "")
                me = load_asset(aid)
                if not load_asset(to):
                    raise RuntimeError("The original is no longer in the library. Keep this one as its own model instead.")
                m0 = read_json(os.path.join(vd, "meta.json"), {}) or {}
                nv = add_version_file(to, os.path.join(vd, "model.blend"), {"kind": "vary", "title": me["name"], "summary": m0.get("summary") or ""})
                return {"asset": load_asset(to), "version": nv}
            if act == "rerun":
                pl = read_json(os.path.join(vd, "request.json"))
                meta = read_json(os.path.join(vd, "meta.json"), {}) or {}
                if not pl:
                    raise RuntimeError("This version was made before Beshy kept its brief, so it cannot be run again.")
                if not os.path.isdir(version_dir(aid, pl.get("base", ""))):
                    raise RuntimeError("The version this was based on (%s) no longer exists." % pl.get("base"))
                pl["ai"] = b.get("ai")
                kind = meta.get("kind") or pl.get("kind") or "revise"
                job = start_job(kind, aid, pl, KIND_TITLES[kind] + " " + (load_asset(aid) or {}).get("name", aid))
                return {"job": job.public()}
            if act == "refresh":
                blend, glb = os.path.join(vd, "model.blend"), os.path.join(vd, "model.glb")
                stale = os.path.getmtime(blend) > os.path.getmtime(glb) + 1 if os.path.exists(glb) else True
                if b.get("ifStale") and not stale:
                    return {"refreshed": False}
                meta = read_json(os.path.join(vd, "meta.json"), {}) or {}
                created = meta.get("created")
                meta = finish_version(aid, vid, meta)
                if created:
                    meta["created"] = created
                    write_json(os.path.join(vd, "meta.json"), meta)
                return {"refreshed": True, "asset": load_asset(aid)}
            if act == "export":
                fmt = str(b.get("format") or "glb").lower()
                if fmt not in ("glb", "fbx", "obj", "stl", "blend", "mp4"):
                    raise RuntimeError("Unknown export format.")
                folder = os.path.abspath(str(b.get("dir") or ""))
                if not os.path.isdir(folder):
                    raise RuntimeError("That folder does not exist.")
                name = re.sub(r'[<>:"/\\|?*]+', "_", str(b.get("name") or aid)).strip() or aid
                out = os.path.join(folder, name + "." + fmt)
                if os.path.exists(out) and not b.get("overwrite"):
                    return {"exists": True, "path": out}
                if fmt == "blend":
                    shutil.copy2(os.path.join(vd, "model.blend"), out)
                elif fmt == "mp4":
                    blender_run(os.path.join(vd, "model.blend"), "turntable",
                                {"out": out, "seconds": b.get("seconds", 6), "size": b.get("size", 1080),
                                 "clay": 1 if b.get("clay") else 0}, timeout=1500)
                else:
                    lods = [int(x) for x in (b.get("lods") or []) if 1 <= int(x) < 100][:4] if fmt in ("fbx", "glb", "obj") else []
                    blender_run(os.path.join(vd, "model.blend"), "export_as",
                                {"format": fmt, "out": out, "lods": lods, "engine": str(b.get("engine") or "")},
                                timeout=1200)
                    if lods:
                        s = load_settings()
                        s["lastExport"] = folder
                        save_settings(s)
                        return {"path": out, "lods": len(lods)}
                s = load_settings()
                s["lastExport"] = folder
                save_settings(s)
                return {"path": out}
            if act == "reveal":
                beshy_os.reveal(os.path.join(vd, "model.blend"))
                return {"ok": True}
            if act == "render":
                rdir = os.path.join(vd, "renders")
                os.makedirs(rdir, exist_ok=True)
                camf = os.path.join(rdir, "cam.json")
                write_json(camf, b["camera"])
                out = os.path.join(rdir, "view.png")
                blender_run(os.path.join(vd, "model.blend"), "render",
                            {"cam": camf, "out": out, "w": b.get("w", 1280), "h": b.get("h", 800),
                             "clay": 1 if b.get("clay") else 0})
                return {"url": "/files/%s/versions/%s/renders/view.png?t=%d" % (aid, vid, time.time())}
            if act == "delete":
                if len(list_versions(aid)) <= 1:
                    raise RuntimeError("An asset needs at least one version.")
                shutil.rmtree(vd, ignore_errors=True)
                return {"asset": load_asset(aid)}
        raise RuntimeError("unknown endpoint")


def already_running():
    """The version of the Beshy that already answers on this port, or ""."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/ping" % PORT, timeout=1.5) as r:
            d = json.loads(r.read().decode())
            return (d.get("version") or "?") if d.get("app") == "beshy" else ""
    except Exception:
        return ""


def take_over():
    """Asks a running copy of another version to stop, so an update takes effect. False when it is busy or too old to know how."""
    try:
        r = urllib.request.Request("http://127.0.0.1:%d/api/quit" % PORT, b"{}", {"X-Beshy": "1", "Content-Type": "application/json"})
        with urllib.request.urlopen(r, timeout=5) as f:
            if not json.loads(f.read().decode()).get("ok"):
                return False
    except Exception:
        return False
    for _ in range(40):
        time.sleep(0.25)
        if not already_running():
            return True
    return False


def busy():
    return any(j.status in ("queued", "preparing", "agent", "exporting") for j in list(JOBS.values()))


PAUSED = False      # no new jobs: the app is about to be replaced
POSTS = []          # requests being worked on, such as an export
HTTPD = None


def pause_for_update(on=True):
    """Stops new jobs from starting. False when something is still running, so nothing was paused."""
    global PAUSED
    with LOCK:
        PAUSED = bool(on) and not busy() and not SCAN.get("running") and not POSTS
        return PAUSED


def idle_watch(httpd):
    """Quit a while after the window is closed, unless a job is still running."""
    while True:
        time.sleep(15)
        if beshy_phone.CFG["enabled"]:
            continue    # phones need Beshy to stay up with its window closed
        if not busy() and not SCAN.get("running") and not beshy_update.S["state"] in ("downloading", "waiting", "installing") and time.time() - LAST_PING > 120:
            log("idle, exiting")
            httpd.shutdown()
            return


def open_window():
    beshy_os.open_window("http://127.0.0.1:%d/" % PORT)


def main():
    global HTTPD
    beshy_os.add_usual_paths()
    headless = "--no-window" in sys.argv
    running = already_running()
    if running and not (running != VERSION and take_over()):
        if not headless:
            open_window()
        return
    ThreadingHTTPServer.daemon_threads = True
    HTTPD = httpd = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    beshy_update.init(sys.modules[__name__])
    log("Beshy server on", PORT, "workspace", WORK)
    threading.Thread(target=detect_all, daemon=True).start()
    beshy_sets.init(sys.modules[__name__])
    beshy_phone.init(sys.modules[__name__])
    threading.Thread(target=beshy_usage.count_all, args=(ASSETS, log), daemon=True).start()
    recover_jobs()   # before serving, so a waiting window finds its jobs on the first reply
    if "--stay" not in sys.argv:
        threading.Thread(target=idle_watch, args=(httpd,), daemon=True).start()
    if not headless:
        threading.Thread(target=open_window, daemon=True).start()    # on a Mac this waits for the browser, which waits for us
    httpd.serve_forever()


if __name__ == "__main__":
    main()
