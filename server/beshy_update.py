"""Updates: asks GitHub whether a newer release of Beshy exists, and installs it when the user says so.

The question is one plain request for the public release page; it carries nothing about the user. Installing needs the file's
SHA-256 as published by GitHub to match. The last step runs in beshy_updater.py, a copy outside the app, because the app
itself is being replaced."""
import hashlib, json, os, re, shutil, subprocess, sys, threading, time, urllib.request

import beshy_os

REPO = "besh/beshy"
LATEST = os.environ.get("BESHY_UPDATE_URL") or "https://api.github.com/repos/%s/releases/latest" % REPO     # the variable is for tests
PAGE = "https://github.com/%s/releases/latest" % REPO
FILE = "Beshy-Setup.exe" if beshy_os.WIN else "Beshy.dmg"
EVERY = 24 * 3600
core = None
KIND = "manual"
DIR = ""
LOCK = threading.Lock()
# state: "" (nothing to do), available, downloading, waiting (for AI jobs), installing
S = {"state": "", "latest": "", "notes": "", "size": 0, "done": 0, "error": "", "checked": 0, "updated": "", "failed": "", "file": ""}
FOUND = {}          # the release that can be installed: version, url, sha
_cancel = threading.Event()


def init(module):
    global core, KIND, DIR
    core = module
    DIR = os.path.join(core.WORK, "update")
    KIND = kind(core.ROOT)
    r = core.read_json(os.path.join(DIR, "result.json"))
    if r:
        S["updated" if r.get("ok") else "failed"] = str(r.get("version") if r.get("ok") else r.get("error"))
        S["file"] = r.get("file") or ""
        os.remove(os.path.join(DIR, "result.json"))
    threading.Thread(target=_watch, daemon=True).start()


def kind(root):
    if beshy_os.MAC and re.search(r"\.app/Contents/Resources/", root + "/"):
        return "app"
    if beshy_os.WIN and os.path.isfile(os.path.join(root, "installed")):
        return "app"
    return "git" if os.path.exists(os.path.join(root, ".git")) else "manual"


def number(v):
    m = re.fullmatch(r"v?(\d+)\.(\d+)(?:\.(\d+))?", str(v or "").strip())
    return tuple(int(x or 0) for x in m.groups()) if m else ()


def _watch():
    time.sleep(3)
    while True:
        if core.load_settings().get("updateCheck", True) and time.time() - S["checked"] > EVERY:
            try:
                check()
            except Exception as e:
                core.log("update check failed:", e)
                S["checked"] = time.time() - EVERY + 3600      # offline: once more in an hour
        time.sleep(300)


def _open(url, timeout=30):
    r = urllib.request.Request(url, headers={"User-Agent": "Beshy", "Accept": "application/octet-stream" if "/releases/download/" in url else "application/vnd.github+json"})
    return urllib.request.urlopen(r, timeout=timeout, context=beshy_os.tls_context() if url.startswith("https:") else None)


def check():
    with _open(LATEST) as f:
        rel = json.loads(f.read(4 * 1024 * 1024).decode("utf8"))
    S["checked"] = time.time()
    v, now = number(rel.get("tag_name")), number(core.VERSION)
    a = next((x for x in rel.get("assets") or [] if x.get("name") == FILE and x.get("state", "uploaded") == "uploaded"), {})
    url, sha = str(a.get("browser_download_url") or ""), str(a.get("digest") or "")
    mine = url.startswith("https://github.com/%s/releases/download/" % REPO) or bool(os.environ.get("BESHY_UPDATE_URL"))
    # The Mac file arrives a few minutes after the Windows one, so a release only counts once this computer's file is there.
    ready = bool(v and now and v > now) and (KIND != "app" or (mine and re.fullmatch(r"sha256:[0-9a-f]{64}", sha)))
    with LOCK:
        if S["state"] in ("", "available"):
            FOUND.clear()
            if ready:
                FOUND.update(version="%d.%d.%d" % v, url=url, sha=sha[7:], size=int(a.get("size") or 0))
            S.update(state="available" if ready else "", latest=FOUND.get("version", ""), notes=str(rel.get("body") or "")[:6000] if ready else "",
                     size=FOUND.get("size", 0))
    return status()


def status():
    return dict(S, kind=KIND, version=core.VERSION, page=PAGE, jobs=sum(j.status in ("queued", "preparing", "agent", "exporting") for j in list(core.JOBS.values())))


def brief():
    """The part every window asks for with its regular ping."""
    return {k: S[k] for k in ("state", "latest", "updated", "failed")}


def seen():
    S["updated"] = S["failed"] = ""
    return status()


def cancel():
    _cancel.set()
    return status()


def install():
    with LOCK:
        if S["state"] != "available":
            return status()
        if KIND == "manual":
            raise RuntimeError("This copy of Beshy can't update itself. Get the new version from the download page.")
        _cancel.clear()
        S.update(state="downloading", done=0, error="", failed="")
    threading.Thread(target=_install, args=(dict(FOUND),), daemon=True).start()
    return status()


class Cancelled(Exception):
    pass


def _install(rel):
    try:
        plan = _prepare_git() if KIND == "git" else _prepare_app(rel)
        plan.update(version=rel["version"], root=core.ROOT, pid=os.getpid(), port=core.PORT, dir=DIR, python=sys.executable,
                    args=[a for a in sys.argv[1:] if a != "--no-window"])
        S["state"] = "waiting"
        while not core.pause_for_update():
            if _cancel.wait(1):
                raise Cancelled()
        S["state"] = "installing"
        os.makedirs(DIR, exist_ok=True)
        helper, p = os.path.join(DIR, "updater.py"), os.path.join(DIR, "plan.json")
        shutil.copyfile(os.path.join(core.ROOT, "server", "beshy_updater.py"), helper)
        core.write_json(p, plan)
        core.log("updating to", rel["version"])
        with open(os.path.join(DIR, "update.log"), "w") as out:
            subprocess.Popen([sys.executable, "-I", "-B", helper, p], cwd=DIR, stdin=subprocess.DEVNULL, stdout=out, stderr=out, env=core.clean_env(),
                             **({"creationflags": beshy_os.NOWIN | subprocess.CREATE_NEW_PROCESS_GROUP} if beshy_os.WIN else {"start_new_session": True}))
        time.sleep(1.5)         # lets an open window see "installing" first
        core.HTTPD.shutdown()
    except Cancelled:
        S.update(state="available", error="")
    except Exception as e:
        core.log("update failed:", e)
        S.update(state="available", error=str(e))
        core.pause_for_update(False)


def _prepare_app(rel):
    app = os.path.dirname(os.path.dirname(os.path.dirname(core.ROOT))) if beshy_os.MAC else core.ROOT
    if not os.access(os.path.dirname(app), os.W_OK) or not os.access(app, os.W_OK):
        raise RuntimeError("This account may not change %s. Get the new version from the download page." % app)
    shutil.rmtree(DIR, ignore_errors=True)      # start.log can be in use by this very server, then it stays
    os.makedirs(DIR, exist_ok=True)
    path, h, n = os.path.join(DIR, FILE), hashlib.sha256(), 0
    with _open(rel["url"], 60) as r, open(path, "wb") as f:
        while True:
            b = r.read(256 * 1024)
            if not b:
                break
            n += len(b)
            if n > 500 * 1024 * 1024:
                raise RuntimeError("The download is far larger than expected.")
            if _cancel.is_set():
                raise Cancelled()
            h.update(b)
            f.write(b)
            S["done"] = n
    if h.hexdigest() != rel["sha"]:
        os.remove(path)
        raise RuntimeError("The download was damaged (its checksum does not match). Try again.")
    return {"kind": "app", "file": path, "app": app}


def git(*a):
    p = subprocess.run(["git", "-C", core.ROOT] + list(a), capture_output=True, text=True, encoding="utf8", errors="replace", timeout=120,
                       stdin=subprocess.DEVNULL, creationflags=beshy_os.NOWIN, env=dict(core.clean_env(), GIT_TERMINAL_PROMPT="0"))
    if p.returncode:
        raise RuntimeError("Git said: " + core.short(p.stderr or p.stdout, 300))
    return p.stdout.strip()


def _prepare_git():
    """A copy that runs from its code folder is moved to the newest commit, and never when that could lose somebody's work."""
    if git("status", "--porcelain", "--untracked-files=no"):
        raise RuntimeError("The code folder has changes that are not committed, so Beshy left it alone. Commit or undo them, then try again.")
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    if branch != "main":
        raise RuntimeError("The code folder is on the branch %s, not main, so Beshy left it alone." % branch)
    git("fetch", "--no-tags", "origin", "main")
    if git("rev-list", "--count", "FETCH_HEAD..HEAD") != "0":
        raise RuntimeError("The code folder has commits that are not on GitHub yet, so Beshy left it alone.")
    return {"kind": "git", "from": git("rev-parse", "HEAD"), "to": git("rev-parse", "FETCH_HEAD")}
