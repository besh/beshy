"""The last step of an update. Beshy copies this file out of the app, starts it and quits; it swaps the app for the new one and
starts that. When the new one does not come up, the old one is put back and started again. Standard library only."""
import json, os, plistlib, shutil, signal, subprocess, sys, time, traceback, urllib.request

WIN, MAC = os.name == "nt", sys.platform == "darwin"
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
P = {}


def say(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def run(*cmd, timeout=600):
    say("run", *cmd)
    p = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=timeout, stdin=subprocess.DEVNULL, creationflags=NOWIN)
    if p.stdout.strip() or p.stderr.strip():
        say(p.stdout.strip()[-1500:], p.stderr.strip()[-1500:])
    if p.returncode:
        raise RuntimeError("%s failed (%d). %s" % (os.path.basename(cmd[0]), p.returncode, p.stderr.strip()[-300:]))
    return p.stdout


def wait_for_exit(pid, seconds):
    if WIN:
        import ctypes
        k = ctypes.windll.kernel32
        k.OpenProcess.restype = ctypes.c_void_p
        h = k.OpenProcess(0x00100001, False, pid)       # SYNCHRONIZE | PROCESS_TERMINATE
        if h:
            if k.WaitForSingleObject(ctypes.c_void_p(h), int(seconds * 1000)):
                say("the old Beshy did not stop by itself")
                k.TerminateProcess(ctypes.c_void_p(h), 1)
                k.WaitForSingleObject(ctypes.c_void_p(h), 5000)
            k.CloseHandle(ctypes.c_void_p(h))
        return
    for _ in range(int(seconds * 5)):
        try:
            os.kill(pid, 0)
        except OSError:
            return
        time.sleep(0.2)
    say("the old Beshy did not stop by itself")
    os.kill(pid, signal.SIGKILL)
    time.sleep(1)


def version_at(root):
    with open(os.path.join(root, "VERSION")) as f:
        return f.read().strip()


def ping():
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/api/ping" % P["port"], timeout=2) as r:
            return json.loads(r.read().decode()).get("version")
    except Exception:
        return None


def start():
    """Starts the Beshy that is in place now, without a window: the one that was open is still there and reloads itself."""
    out = open(os.path.join(P["dir"], "start.log"), "a")
    return subprocess.Popen([P["python"], os.path.join(P["root"], "server", "beshy_server.py"), "--no-window"] + P["args"], cwd=P["root"], stdin=subprocess.DEVNULL,
                            stdout=out, stderr=out, **({"creationflags": NOWIN | subprocess.CREATE_NEW_PROCESS_GROUP} if WIN else {"start_new_session": True}))


def comes_up(p, version, seconds=90):
    end = time.time() + seconds
    while time.time() < end:
        if ping() == version:
            return True
        if p.poll() is not None:
            return False
        time.sleep(0.5)
    p.kill()
    p.wait()
    return False


# Each kind of copy: put(), and back() which undoes whatever put() got done.
PARTS = ("server", "tools", "web")


class Windows:
    old = property(lambda s: os.path.join(P["dir"], "previous"))

    def put(s):
        shutil.copytree(P["root"], s.old, dirs_exist_ok=True)
        s.saved = True
        run(P["file"], "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/SP-", "/DIR=" + P["root"], "/LOG=" + os.path.join(P["dir"], "setup.log"))

    def back(s):
        if not getattr(s, "saved", False):
            return
        for n in PARTS:
            shutil.rmtree(os.path.join(P["root"], n), ignore_errors=True)
        shutil.copytree(s.old, P["root"], dirs_exist_ok=True, ignore=lambda d, names: [n for n in names if n.startswith("unins")])

    def tidy(s):
        shutil.rmtree(s.old, ignore_errors=True)


class Mac:
    def __init__(s):
        up, name = os.path.split(P["app"])
        s.new, s.old, s.moved = os.path.join(up, "." + name + ".new"), os.path.join(up, "." + name + ".old"), False

    def put(s):
        at = os.path.join(P["dir"], "disk")
        os.makedirs(at, exist_ok=True)
        run("/usr/bin/hdiutil", "attach", "-quiet", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", at, P["file"])
        try:
            src = os.path.join(at, "Beshy.app")
            run("/usr/bin/codesign", "--verify", "--strict", "--deep", src)
            with open(os.path.join(src, "Contents", "Info.plist"), "rb") as f:
                i = plistlib.load(f)
            if i.get("CFBundleIdentifier") != "io.github.besh.beshy" or i.get("CFBundleShortVersionString") != P["version"]:
                raise RuntimeError("The download is not Beshy %s." % P["version"])
            for d in (s.new, s.old):
                shutil.rmtree(d, ignore_errors=True)
            run("/usr/bin/ditto", src, s.new)
        finally:
            subprocess.run(["/usr/bin/hdiutil", "detach", "-quiet", "-force", at], capture_output=True)
        os.rename(P["app"], s.old)
        s.moved = True
        os.rename(s.new, P["app"])

    def back(s):
        if s.moved:
            shutil.rmtree(P["app"], ignore_errors=True)
            os.rename(s.old, P["app"])
        shutil.rmtree(s.new, ignore_errors=True)

    def tidy(s):
        shutil.rmtree(s.old, ignore_errors=True)


class Git:
    def put(s):
        run("git", "-C", P["root"], "merge", "--ff-only", P["to"])

    def back(s):
        run("git", "-C", P["root"], "reset", "--keep", P["from"])       # refuses rather than lose a local edit

    def tidy(s):
        pass


def main():
    with open(sys.argv[1], encoding="utf8") as f:
        P.update(json.load(f))
    was = version_at(P["root"])
    say("updating", P["root"], was, "->", P["version"])
    k = Git() if P["kind"] == "git" else Windows() if WIN else Mac()
    r = {"ok": True, "version": P["version"]}
    try:
        wait_for_exit(P["pid"], 30)
        k.put()
        now = version_at(P["root"])
        if P["kind"] == "app" and now != P["version"]:
            raise RuntimeError("Version %s is still in place after installing." % now)
        r["version"] = now
        result(r)                   # before starting: the new Beshy reads it as it comes up
        if not comes_up(start(), now):
            raise RuntimeError("Beshy %s did not start, so %s was put back." % (now, was))
        k.tidy()
        if P.get("file"):
            os.remove(P["file"])
        say("done")
    except Exception as e:
        say(traceback.format_exc())
        denied = MAC and isinstance(e, PermissionError)
        msg = ("macOS did not let Beshy replace itself. Allow it under System Settings, Privacy & Security, App Management, or drag the new version into Applications yourself."
               if denied else str(e))
        try:
            k.back()
        except Exception:
            say("could not put the old version back", traceback.format_exc())
        result({"ok": False, "error": msg, "file": P.get("file") if denied else ""})
        say("back on the old version:", comes_up(start(), version_at(P["root"])))


def result(r):
    with open(os.path.join(P["dir"], "result.json"), "w", encoding="utf8") as f:
        json.dump(r, f)


if __name__ == "__main__":
    main()
