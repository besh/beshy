"""Beshy local server. Runs on Blender's bundled Python (stdlib only).

Serves the UI, keeps the asset library on disk, drives headless Blender, and
hands revision jobs to whichever AI CLI the user picked (Claude Code / Codex).
Only listens on 127.0.0.1.
"""
import base64, glob, hashlib, json, os, re, shutil, subprocess, sys, threading, time, traceback, uuid
import urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
TOOLS = os.path.join(ROOT, "tools")
BTOOL = os.path.join(TOOLS, "beshy_blender.py")
WORK = os.environ.get("BESHY_WORKSPACE") or os.path.join(ROOT, "workspace")
ASSETS = os.path.join(WORK, "assets")
SETTINGS_PATH = os.path.join(WORK, "settings.json")
PORT = int(os.environ.get("BESHY_PORT", "47810"))
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
MODEL_EXT = (".blend", ".glb", ".gltf", ".fbx", ".obj", ".stl", ".ply")
TASKS = {"revise": "Revise a model from review notes", "sketch": "Build a model from a sketch"}

os.makedirs(ASSETS, exist_ok=True)
LOCK = threading.RLock()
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


def save_settings(s):
    with LOCK:
        write_json(SETTINGS_PATH, s)


# ------------------------------------------------------------------ detection
def find_blender(configured=""):
    cands = []
    if configured:
        cands.append(configured)
    w = shutil.which("blender")
    if w:
        cands.append(w)
    for base in (os.environ.get("ProgramFiles", r"C:\Program Files"), os.environ.get("ProgramFiles(x86)", "")):
        if base:
            cands += sorted(glob.glob(os.path.join(base, "Blender Foundation", "Blender*", "blender.exe")), reverse=True)
    cands += sorted(glob.glob(os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
                                           "Steam", "steamapps", "common", "Blender", "blender.exe")))
    for c in cands:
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
    {"id": "claude-opus-5-5", "label": "Claude Opus 5.5"},
    {"id": "claude-sonnet-5-5", "label": "Claude Sonnet 5.5 (faster)"},
    {"id": "claude-haiku-5-5", "label": "Claude Haiku 5.5 (fastest)"},
]
CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"]
CODEX_EFFORT_OK = ["minimal", "low", "medium", "high", "xhigh", "max"]


def detect_claude():
    exe = which_any(["claude", "claude.exe", "claude.cmd"], ["~/.local/bin/claude.exe", "%APPDATA%/npm/claude.cmd"])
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
                    ["%LOCALAPPDATA%/Programs/OpenAI/Codex/bin/codex.exe", "%APPDATA%/npm/codex.cmd"])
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
        raise RuntimeError(p["via"] + " is not installed on this PC.")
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
def blender_path():
    s = load_settings()
    b = find_blender(s.get("blender", ""))
    if not b:
        raise RuntimeError("Blender was not found. Set its path in Settings.")
    return b


def blender_run(blend, cmd, args, timeout=600):
    """Run a beshy_blender.py command. Returns stdout. Raises on failure."""
    argfile = os.path.join(WORK, "args_%s.json" % uuid.uuid4().hex[:8])
    write_json(argfile, args)
    c = [blender_path(), "-b"]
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
    return a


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


def new_asset(name, folder="", source=""):
    base = slug(name)
    aid = base
    i = 2
    while os.path.exists(os.path.join(ASSETS, aid)):
        aid = "%s-%d" % (base, i)
        i += 1
    os.makedirs(os.path.join(ASSETS, aid, "versions"))
    os.makedirs(os.path.join(ASSETS, aid, "refs"))
    write_json(os.path.join(ASSETS, aid, "asset.json"),
               {"id": aid, "name": name, "folder": folder, "source": source, "created": time.time()})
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
                 "stats": os.path.join(d, "stats.json"), "size": 512})
    meta = dict(meta)
    meta["stats"] = read_json(os.path.join(d, "stats.json"), {})
    meta["status"] = "ready"
    meta["created"] = time.time()
    write_json(os.path.join(d, "meta.json"), meta)
    return meta


def import_asset(path, name, folder):
    if not os.path.isfile(path) or not path.lower().endswith(MODEL_EXT):
        raise RuntimeError("Not a supported model file: " + path)
    aid = new_asset(name or os.path.splitext(os.path.basename(path))[0], folder, path)
    try:
        d = version_dir(aid, "V01")
        os.makedirs(d)
        blender_run(None, "import", {"src": path, "out": os.path.join(d, "model.blend")})
        finish_version(aid, "V01", {"kind": "import", "title": "Imported", "summary": "Imported from " + path})
    except Exception:
        shutil.rmtree(asset_dir(aid), ignore_errors=True)
        raise
    return load_asset(aid)


def save_data_url(data_url, path):
    m = re.match(r"data:image/(png|jpeg|jpg|webp);base64,(.*)", data_url or "", re.S)
    if not m:
        raise RuntimeError("bad image data")
    with open(path, "wb") as f:
        f.write(base64.b64decode(m.group(2)))
    return m.group(1)


def add_ref(aid, data_url, name=""):
    rd = os.path.join(asset_dir(aid), "refs")
    os.makedirs(rd, exist_ok=True)
    m = re.match(r"data:image/(\w+);", data_url or "")
    ext = {"jpeg": "jpg"}.get(m.group(1), m.group(1)) if m else "png"
    fn = "ref_%s.%s" % (time.strftime("%m%d%H%M%S") + uuid.uuid4().hex[:3], ext)
    save_data_url(data_url, os.path.join(rd, fn))
    return fn


# ------------------------------------------------------------------ jobs
JOBS = {}


class Job:
    def __init__(self, kind, aid, vid, title):
        self.id = uuid.uuid4().hex[:10]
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
        JOBS[self.id] = self

    def say(self, kind, text):
        text = (text or "").strip()
        if not text:
            return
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
                    "log": self.log[since:], "logLen": len(self.log)}


def kill_tree(proc):
    try:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NOWIN)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def short(s, n=220):
    s = " ".join(str(s).split())
    return s if len(s) <= n else s[:n] + " ..."


def parse_claude_line(job, line, state):
    try:
        ev = json.loads(line)
    except Exception:
        return
    t = ev.get("type")
    if t == "assistant":
        for c in (ev.get("message") or {}).get("content", []) or []:
            if c.get("type") == "text":
                job.say("ai", c.get("text"))
            elif c.get("type") == "tool_use":
                inp = c.get("input") or {}
                what = inp.get("command") or inp.get("file_path") or inp.get("pattern") or inp.get("description") or ""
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
    item = ev.get("item") or {}
    it = item.get("type") or item.get("item_type") or ""
    if t in ("item.completed", "item.started"):
        if it in ("agent_message", "assistant_message") and t == "item.completed":
            job.say("ai", item.get("text"))
            state["result"] = item.get("text") or state.get("result", "")
        elif it == "command_execution" and t == "item.started":
            c = str(item.get("command") or "")
            c = re.sub(r'^"?[^"]*?(powershell|pwsh|cmd|bash)(\.exe)?"?\s+(-NoProfile\s+)?(-Command|/c|-lc|-c)\s+', "", c, flags=re.I)
            job.say("tool", "Run  " + short(c.replace("\\\\", "\\").strip("'\"")))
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


def run_agent(job, cwd, provider, model, effort):
    state = {}
    if provider["id"] == "claude":
        cmd = [provider["path"], "-p", AGENT_PROMPT, "--model", model, "--effort", effort,
               "--output-format", "stream-json", "--verbose", "--permission-mode", "bypassPermissions",
               "--strict-mcp-config", "--setting-sources", "user"]
        parse, stdin_text = parse_claude_line, None
    else:
        cmd = [provider["path"], "exec", "--json", "--skip-git-repo-check", "--ephemeral",
               "--dangerously-bypass-approvals-and-sandbox", "-C", cwd, "-m", model,
               "-c", 'model_reasoning_effort="%s"' % effort, "-"]
        parse, stdin_text = parse_codex_line, AGENT_PROMPT
    log("agent", job.id, " ".join(cmd[:1] + cmd[1:2]), model, effort)
    proc = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            stdin=subprocess.PIPE if stdin_text else subprocess.DEVNULL,
                            text=True, encoding="utf8", errors="replace", creationflags=NOWIN, env=clean_env())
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
    with open(os.path.join(cwd, "agent_stream.jsonl"), "w", encoding="utf8") as raw:
        for line in proc.stdout:
            raw.write(line)
            if line.strip():
                parse(job, line, state)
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


def tool_lines(blender):
    q = '"%s"' % blender
    t = '"%s"' % BTOOL
    return """## Tools
Blender {ver} is installed at {q}. Always run it headless from this folder.

- Edit the model: write a Python (bpy) script, e.g. `edit_01.py`, then run
  `{q} -b model.blend --python edit_01.py`
  Your script must end with `bpy.ops.wm.save_mainfile()` so the change lands in model.blend.
- Inspect the scene (objects, sizes, modifiers, materials, world bounds):
  `{q} -b model.blend --python {t} -- inspect`
- Render check images into ./checks (three_quarter, front, right, back, left, top{shots}):
  `{q} -b model.blend --python {t} -- views out=checks{cams}`
  Add `clay=1` for an untextured clay render that shows form and silhouette clearly.
  Add `views=front,right` to render only some views. These renders never modify model.blend.
- Open the PNGs you render and actually look at them. Judge them against the brief like an art lead would,
  fix what is off, and render again. Expect to go round this loop several times.
"""


def common_rules():
    return """## Rules
- Blender units are metres, Z is up, and the model's front faces -Y.
- Keep object names, the hierarchy, origins, armatures/vertex groups and UVs intact unless a note requires otherwise.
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


def write_revise_brief(d, asset, base_vid, payload, blender, ver):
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
    L = ["# Beshy revision brief", "",
         "An artist reviewed the 3D model **%s** (version %s) and marked it up. Revise the model so every note is "
         "addressed, without disturbing anything else." % (asset["name"], base_vid), "",
         "## Files in this folder",
         "- `model.blend` - the model. Edit it in place and save back to this exact file.",
         ]
    for i in range(1, len(shots) + 1):
        L.append("- `input/shot_%d_annotated.png` - the artist's viewport with their red numbered markup drawn on it." % i)
        L.append("- `input/shot_%d_clean.png` - the same camera without markup." % i)
    for fn in refs:
        L.append("- `input/%s` - reference / concept art. This is the target look." % fn)
    L += ["", "Look at every image above before you change anything.", "", "## The artist's notes"]
    notes = payload.get("notes") or []
    if not notes:
        L.append("(No marks were drawn; follow the overall instruction.)")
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
    L += ["", tool_lines(blender).format(ver=ver, q='"%s"' % blender, t='"%s"' % BTOOL,
                                         shots=", plus shot_N from the artist's exact cameras" if cams else "",
                                         cams=" cams=input/cameras.json" if cams else ""),
          common_rules(),
          "Start by inspecting the scene and rendering the current state so you know what you are changing."]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L))


def write_sketch_brief(d, asset, payload, blender, ver):
    inp = os.path.join(d, "input")
    os.makedirs(inp, exist_ok=True)
    has_sketch = bool(payload.get("sketch"))
    if has_sketch:
        save_data_url(payload["sketch"], os.path.join(inp, "sketch.png"))
    refs = []
    rd = os.path.join(asset_dir(asset["id"]), "refs")
    for fn in asset.get("refs", []):
        shutil.copy2(os.path.join(rd, fn), os.path.join(inp, fn))
        refs.append(fn)
    L = ["# Beshy sketch-to-model brief", "",
         "Build a new 3D model called **%s** in Blender from the artist's sketch and description." % asset["name"], "",
         "## Files in this folder",
         "- `model.blend` - an empty scene. Build the model in it and save back to this exact file."]
    if has_sketch:
        L.append("- `input/sketch.png` - the artist's sketch. Handwritten words and arrows on it are instructions, "
                 "not geometry. Match its silhouette and proportions.")
    for fn in refs:
        L.append("- `input/%s` - reference / concept art for style and detail." % fn)
    L += ["", "## What to build", (payload.get("prompt") or "").strip() or "The object shown in the sketch."]
    if payload.get("height"):
        L.append("\nOverall height: about %s cm (model it at real scale; 1 Blender unit = 1 m)." % payload["height"])
    if (payload.get("style") or "").strip():
        L += ["", "## Style", payload["style"].strip()]
    L += ["", "## How to build it",
          "- Decompose the asset into separate, sensibly named meshes parented to one root Empty named after the asset.",
          "- Put the model on the ground: lowest point at Z = 0, centred on X/Y, front facing -Y.",
          "- Get the big forms and silhouette right first (compare a clay render against the sketch), then add secondary forms, then small details.",
          "- Give every part a named material with a believable base colour, roughness and metallic value.",
          "- Run `bpy.ops.uv.smart_project()` on each mesh once its shape is final.",
          "- Remove any leftover default objects, cameras and lights.", "",
          tool_lines(blender).format(ver=ver, q='"%s"' % blender, t='"%s"' % BTOOL, shots="", cams=""),
          common_rules().replace("one or two plain sentences per note saying what you changed",
                                 "a few plain sentences on what you built and how it is put together")]
    with open(os.path.join(d, "BRIEF.md"), "w", encoding="utf8") as f:
        f.write("\n".join(L))


def job_thread(job, payload):
    d = version_dir(job.aid, job.vid)
    ok = False
    try:
        job.status, job.phase = "preparing", "Preparing files"
        asset = load_asset(job.aid)
        blender = blender_path()
        ver = blender_info(blender)["version"]
        provider, model, effort = resolve_task(job.kind, payload.get("ai"))
        job.provider, job.model, job.effort = provider["name"], model, effort
        os.makedirs(d, exist_ok=True)
        blend = os.path.join(d, "model.blend")
        if job.kind == "revise":
            base = payload["base"]
            shutil.copy2(os.path.join(version_dir(job.aid, base), "model.blend"), blend)
            write_revise_brief(d, asset, base, payload, blender, ver)
        else:
            blender_run(None, "import", {"src": "", "out": blend})
            write_sketch_brief(d, asset, payload, blender, ver)
        before = sha(blend)
        job.status = "agent"
        job.phase = "%s is working in Blender" % provider["name"]
        job.say("sys", "%s - %s, %s effort" % (provider["via"], model, effort))
        result = run_agent(job, d, provider, model, effort)
        if sha(blend) == before:
            raise RuntimeError("The agent finished without changing the model. " + short(result, 400))
        job.status, job.phase = "exporting", "Rendering the new version"
        summary = ""
        sp = os.path.join(d, "SUMMARY.md")
        if os.path.exists(sp):
            with open(sp, "r", encoding="utf8", errors="replace") as f:
                summary = f.read().strip()
        meta = {"kind": job.kind, "base": payload.get("base", ""), "provider": provider["id"], "model": model,
                "effort": effort, "summary": summary or result,
                "title": (payload.get("instruction") or payload.get("prompt") or "").strip()[:80],
                "notes": [{"n": n.get("n"), "text": n.get("text", "")} for n in payload.get("notes", [])],
                "instruction": payload.get("instruction", ""), "seconds": round(time.time() - job.started)}
        finish_version(job.aid, job.vid, meta)
        ok = True
        job.status, job.phase = "done", "Done"
        job.say("sys", "Version %s is ready." % job.vid)
    except Exception as e:
        job.error = str(e) if str(e) else repr(e)
        job.status = "cancelled" if job.cancel else "error"
        job.phase = "Cancelled" if job.cancel else "Failed"
        job.say("err", job.error)
        log("job failed", job.id, traceback.format_exc())
    finally:
        job.ended = time.time()
        if not ok and os.path.isdir(d):
            # keep the evidence, but out of the version list
            try:
                fail = os.path.join(asset_dir(job.aid), "failed")
                os.makedirs(fail, exist_ok=True)
                shutil.move(d, os.path.join(fail, "%s_%s" % (job.vid, job.id)))
            except Exception:
                pass
            if job.kind == "sketch" and not list_versions(job.aid):
                job.say("sys", "Nothing was built, so the new asset was removed.")
                shutil.rmtree(asset_dir(job.aid), ignore_errors=True)


def start_job(kind, aid, payload, title):
    with LOCK:
        for j in JOBS.values():
            if j.aid == aid and j.status in ("queued", "preparing", "agent", "exporting"):
                raise RuntimeError("This asset already has a revision in progress.")
        resolve_task(kind, payload.get("ai"))  # fail fast with a readable message
        vid = next_version_id(aid)
        os.makedirs(version_dir(aid, vid), exist_ok=True)
        job = Job(kind, aid, vid, title)
    threading.Thread(target=job_thread, args=(job, payload), daemon=True).start()
    return job


# ------------------------------------------------------------------ http
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
        ".glb": "model/gltf-binary", ".json": "application/json", ".ico": "image/x-icon", ".md": "text/plain; charset=utf-8"}


def browse(path):
    if not path:
        import string
        drives = [d + ":\\" for d in string.ascii_uppercase if os.path.exists(d + ":\\")]
        home = os.path.expanduser("~")
        return {"path": "", "parent": None,
                "dirs": [{"name": d, "path": d} for d in drives] + [{"name": "Home", "path": home}], "files": []}
    path = os.path.abspath(path)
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


def public_state(force=False):
    s = load_settings()
    b = find_blender(s.get("blender", ""))
    provs = detect_all(force)
    return {"settings": s, "blender": blender_info(b), "providers": provs, "tasks": TASKS,
            "workspace": WORK, "jobs": [j.public(10 ** 9) for j in JOBS.values()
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
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, obj, code=200):
        self.send_bytes(code, json.dumps(obj).encode("utf8"))

    def send_file(self, path):
        if not os.path.isfile(path):
            return self.send_json({"error": "not found"}, 404)
        with open(path, "rb") as f:
            body = f.read()
        self.send_bytes(200, body, MIME.get(os.path.splitext(path)[1].lower(), "application/octet-stream"))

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
                return self.send_json({"ok": True, "app": "beshy"})
            if p == "/api/state":
                return self.send_json(public_state())
            if p == "/api/assets":
                return self.send_json({"assets": list_assets()})
            if p == "/api/browse":
                return self.send_json(browse(q.get("path", "")))
            m = re.fullmatch(r"/api/jobs/(\w+)", p)
            if m:
                j = JOBS.get(m.group(1))
                return self.send_json(j.public(int(q.get("since", 0))) if j else {"error": "no such job"}, 200 if j else 404)
            m = re.fullmatch(r"/api/assets/([a-z0-9\-]+)/versions/(V\d+)/review", p)
            if m:
                return self.send_json(read_json(os.path.join(version_dir(m.group(1), m.group(2)), "review.json"), {}) or {})
            if p.startswith("/files/"):
                rel = p[len("/files/"):]
                full = os.path.abspath(os.path.join(ASSETS, rel))
                if not full.startswith(os.path.abspath(ASSETS) + os.sep):
                    return self.send_json({"error": "forbidden"}, 403)
                return self.send_file(full)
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
        try:
            if not self.guard(True):
                return self.send_json({"error": "forbidden"}, 403)
            p = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
            b = self.body()
            return self.send_json(self.route_post(p, b))
        except Exception as e:
            log("POST error", self.path, traceback.format_exc())
            try:
                self.send_json({"error": str(e)}, 400)
            except Exception:
                pass

    def route_post(self, p, b):
        if p == "/api/detect":
            _blender_info.clear()
            return public_state(force=True)
        if p == "/api/settings":
            s = load_settings()
            for k in ("onboarded", "blender", "defaultProvider", "providers", "lastBrowse"):
                if k in b:
                    s[k] = b[k]
            for t, tv in (b.get("tasks") or {}).items():
                if t in s["tasks"]:
                    s["tasks"][t] = {"provider": tv.get("provider", ""), "model": tv.get("model", ""), "effort": tv.get("effort", "")}
            if s.get("blender") and not os.path.isfile(s["blender"]):
                raise RuntimeError("That Blender path does not exist.")
            save_settings(s)
            return public_state()
        if p == "/api/clientlog":
            log("client:", short(b.get("msg", ""), 800))
            return {"ok": True}
        if p == "/api/assets/import":
            s = load_settings()
            s["lastBrowse"] = os.path.dirname(b["path"])
            save_settings(s)
            return {"asset": import_asset(b["path"], b.get("name", ""), b.get("folder", ""))}
        if p == "/api/assets/sketch":
            name = (b.get("name") or "").strip() or "New model"
            aid = new_asset(name, b.get("folder", ""), "sketch")
            try:
                if b.get("sketch"):
                    add_ref(aid, b["sketch"])
                for r in b.get("refs") or []:
                    add_ref(aid, r)
                job = start_job("sketch", aid, b, "Building " + name)
            except Exception:
                shutil.rmtree(asset_dir(aid), ignore_errors=True)
                raise
            return {"job": job.public(), "asset": aid}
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
            for k in ("name", "folder"):
                if k in b:
                    a[k] = str(b[k]).strip()
            write_json(os.path.join(ad, "asset.json"), a)
            return {"asset": load_asset(aid)}
        if rest == "/delete":
            shutil.rmtree(ad, ignore_errors=True)
            return {"ok": True}
        if rest == "/refs":
            add_ref(aid, b["image"])
            return {"asset": load_asset(aid)}
        if rest == "/refs/delete":
            fn = os.path.basename(b["name"])
            try:
                os.remove(os.path.join(ad, "refs", fn))
            except OSError:
                pass
            return {"asset": load_asset(aid)}
        if rest == "/revise":
            job = start_job("revise", aid, b, "Revising " + (load_asset(aid) or {}).get("name", aid))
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
                subprocess.Popen([blender_path(), os.path.join(vd, "model.blend")], env=clean_env(),
                                 creationflags=getattr(subprocess, "DETACHED_PROCESS", 0))
                return {"ok": True}
            if act == "reveal":
                subprocess.Popen(["explorer", "/select,", os.path.join(vd, "model.blend")])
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


def find_browser():
    for c in (r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe", r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
              r"%ProgramFiles%\Google\Chrome\Application\chrome.exe", r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"):
        p = os.path.expandvars(c)
        if os.path.isfile(p):
            return p
    return ""


def open_window():
    url = "http://127.0.0.1:%d/" % PORT
    b = find_browser()
    if b:
        subprocess.Popen([b, "--app=" + url, "--window-size=1680,1000"], creationflags=NOWIN)
    else:
        import webbrowser
        webbrowser.open(url)


def already_running():
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/ping" % PORT, timeout=1.5) as r:
            return json.loads(r.read().decode()).get("app") == "beshy"
    except Exception:
        return False


def idle_watch(httpd):
    """Quit a while after the window is closed, unless a job is still running."""
    while True:
        time.sleep(15)
        busy = any(j.status in ("queued", "preparing", "agent", "exporting") for j in JOBS.values())
        if not busy and time.time() - LAST_PING > 120:
            log("idle, exiting")
            httpd.shutdown()
            return


def main():
    headless = "--no-window" in sys.argv
    if already_running():
        if not headless:
            open_window()
        return
    ThreadingHTTPServer.daemon_threads = True
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    log("Beshy server on", PORT, "workspace", WORK)
    threading.Thread(target=detect_all, daemon=True).start()
    if "--stay" not in sys.argv:
        threading.Thread(target=idle_watch, args=(httpd,), daemon=True).start()
    if not headless:
        open_window()
    httpd.serve_forever()


if __name__ == "__main__":
    main()
