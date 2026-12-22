"""Checks the installed /Applications/Beshy.app the way a person uses it. For a throwaway Mac (CI): it uses the real ~/Beshy.

    <Blender's python> tests/mac_app.py <folder for pictures>"""
import base64, json, os, plistlib, subprocess, sys, tempfile, time, urllib.request

PICS = os.path.abspath(sys.argv[1])
APP = "/Applications/Beshy.app"
ROOT = APP + "/Contents/Resources/beshy"
URL = "http://127.0.0.1:47810"
HOME = os.path.expanduser("~")
os.makedirs(PICS, exist_ok=True)
failed = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + ("   " + str(detail)[:500] if detail != "" else ""), flush=True)
    if not ok:
        failed.append(name)
    return ok


def sh(*a, **k):
    return subprocess.run(a, capture_output=True, text=True, errors="replace", **k)


def call(path, body=None, timeout=300, base=URL):
    r = urllib.request.Request(base + path, None if body is None else json.dumps(body).encode(), {"X-Beshy": "1", "Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=timeout) as f:
        return json.loads(f.read())


def up(seconds=40):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if call("/api/ping", timeout=2).get("ok"):
                return True
        except (OSError, ValueError):
            pass
        time.sleep(0.5)
    return False


def down(seconds=20):
    end = time.time() + seconds
    while time.time() < end:
        try:
            call("/api/ping", timeout=2)
        except OSError:
            return True
        time.sleep(0.5)
    return False


def server_pids():
    return sh("pgrep", "-f", "beshy_server.py").stdout.split()


# A Chrome nobody has opened yet makes macOS ask first, and nobody is there to answer on a test machine.
sh("xattr", "-dr", "com.apple.quarantine", "/Applications/Google Chrome.app")
chrome = HOME + "/Library/Application Support/Google/Chrome"
os.makedirs(chrome, exist_ok=True)
open(chrome + "/First Run", "w").close()        # no welcome dialog

# ---- open it, like a double click
r = sh("open", APP)
check("the app opens", r.returncode == 0, r.stderr)
if not check("Beshy answers", up()):
    print(open(HOME + "/Beshy/start.log").read() if os.path.exists(HOME + "/Beshy/start.log") else "no start.log")
    sys.exit(1)
ping = call("/api/ping")
check("library is ~/Beshy", ping["workspace"] == HOME + "/Beshy", ping["workspace"])
time.sleep(6)
sh("screencapture", "-x", PICS + "/app-first-run.png")
check("its window opened", "--app=" + URL in sh("ps", "-axo", "args=").stdout or bool(sh("pgrep", "-f", "127.0.0.1:47810").stdout))
check("the server outlives the launcher", len(server_pids()) == 1, server_pids())

# ---- a second click opens another window, not another server
sh("open", APP)
time.sleep(12)
check("opening it again keeps one server", len(server_pids()) == 1, server_pids())

# ---- with a model in it, in Safari (what is used when neither Chrome nor Edge is installed)
glb = os.path.join(tempfile.mkdtemp(), "monkey.glb")
blender = call("/api/state")["blender"]["path"]
sh(blender, "-b", "--factory-startup", "--python-expr",
   "import bpy; bpy.data.objects['Cube'].hide_render=True; bpy.data.objects.remove(bpy.data.objects['Cube']); bpy.ops.mesh.primitive_monkey_add(); bpy.ops.export_scene.gltf(filepath=%r)" % glb)
a = call("/api/assets/import", {"path": glb, "name": "Monkey", "folder": "Test"})
call("/api/settings", {"onboarded": True})
aid = (a.get("asset") or a)["id"]
drv = subprocess.Popen(["safaridriver", "-p", "4799"])
sid = ""
try:
    W = "http://127.0.0.1:4799"
    for _ in range(40):
        try:
            call("/status", base=W, timeout=5)
            break
        except OSError:
            time.sleep(1)
    s = call("/session", {"capabilities": {"alwaysMatch": {"browserName": "safari"}}}, base=W)["value"]
    sid = "/session/" + s["sessionId"]
    call(sid + "/window/rect", {"x": 0, "y": 30, "width": 1024, "height": 680}, base=W)
    call(sid + "/url", {"url": URL + "/"}, base=W)
    time.sleep(8)
    js = lambda x: call(sid + "/execute/sync", {"script": x, "args": []}, base=W)["value"]
    check("Safari shows the library", js("return document.querySelector('#tree').innerText.includes('Monkey')"))
    check("Safari shows the model", "tris" in js("return document.querySelector('#vpInfo').innerText"), js("return document.querySelector('#vpInfo').innerText"))
    check("Mac wording", "⌘" in js("return document.querySelector('#btnUndo').title"), js("return document.querySelector('#btnUndo').title"))
    open(PICS + "/safari.png", "wb").write(base64.b64decode(call(sid + "/screenshot", base=W)["value"]))
    print("layout", js("""const r = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return [q, b.x, b.y, b.width, b.height].join(' ') };
        return [innerWidth, innerHeight, scrollX, scrollY, document.documentElement.scrollHeight, document.visibilityState, r('#app'), r('#top'), r('#left'), r('#gl'),
        getComputedStyle(document.querySelector('#app')).opacity]"""))
    sh("osascript", "-e", 'tell application "Safari" to activate')
    time.sleep(2)
    sh("screencapture", "-x", PICS + "/safari-screen.png")
    js("document.querySelector('#btnSettings').click()")
    time.sleep(1)
    open(PICS + "/safari-settings.png", "wb").write(base64.b64decode(call(sid + "/screenshot", base=W)["value"]))
except Exception as e:
    check("Safari", False, repr(e))
finally:
    drv.kill()
sh("killall", "Safari")
sh("open", APP)
time.sleep(12)
sh("screencapture", "-x", PICS + "/app-model.png")
r = call("/api/assets/%s/versions/V01/reveal" % aid, {})
time.sleep(3)
sh("screencapture", "-x", PICS + "/finder.png")
check("show in Finder", r.get("ok"))

# ---- quit, then start the way macOS does at sign-in
check("start at sign-in switch", call("/api/phone/set", {"startup": True}).get("startup") is True)
call("/api/quit", {})
check("quits", down())
plist = HOME + "/Library/LaunchAgents/io.github.besh.beshy.plist"
print(plistlib.load(open(plist, "rb")))
r = sh("launchctl", "bootstrap", "gui/%d" % os.getuid(), plist)
check("starts at sign-in", up(), r.stderr)
time.sleep(4)
check("and keeps running", len(server_pids()) == 1, server_pids())
check("switch off again", call("/api/phone/set", {"startup": False}).get("startup") is False and not os.path.exists(plist))
sh("launchctl", "bootout", "gui/%d/io.github.besh.beshy" % os.getuid())

r = sh("codesign", "--verify", "--strict", "--deep", APP)
check("the app's signature is still intact after use", r.returncode == 0, r.stderr)
print("\n" + ("FAILED: " + ", ".join(failed) if failed else "All passed."))
sys.exit(1 if failed else 0)
