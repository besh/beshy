"""End-to-end check of a Beshy folder, on Windows or macOS, without spending anyone's AI subscription.

    <Blender's python> tests/smoke.py [folder that holds server/ and web/] [folder for pictures]

It starts a private copy on other ports with an empty library in a temporary folder, and puts a stand-in `claude` first on the
PATH that edits the model through Blender the way the real one does. The start-at-sign-in switch is only tested with SMOKE_STARTUP=1,
because it changes a setting of the signed-in user."""
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), ".."))
PICS = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else ""
WIN, MAC = os.name == "nt", sys.platform == "darwin"
TMP = os.path.realpath(tempfile.mkdtemp(prefix="beshy smoke "))      # with a space, on purpose
WORK, BIN = os.path.join(TMP, "library"), os.path.join(TMP, "bin")
PORT, PHONE = 47831, 47841
URL = "http://127.0.0.1:%d" % PORT
failed = []

FAKE = r'''
import json, os, re, subprocess, sys, time
a = sys.argv[1:]
if "--version" in a: print("9.9.9 (stand-in)"); sys.exit()
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "signed-out")
if a[:2] == ["auth", "login"]: os.remove(out); print("signed in"); sys.exit()
if a[:2] == ["auth", "status"]: print(json.dumps({"loggedIn": not os.path.exists(out), "authMethod": "claude.ai", "subscriptionType": "test"})); sys.exit()
say = lambda **k: print(json.dumps(k), flush=True)
brief = open("BRIEF.md", encoding="utf8").read()
say(type="system", subtype="init", session_id="s1")
if "set check brief" in brief:
    json.dump({"verdict": "Fine.", "issues": [{"model": 1, "level": "bad", "text": "Too shiny.", "fix": "Make it matte."}, {"model": 99, "text": "Not there."}]}, open("report.json", "w"))
    say(type="result", result="Done", is_error=False)
    sys.exit()
blender = re.search(r'installed at "(.+?)"', brief).group(1)
if "GO SLOW" in brief:
    open("slow.py", "w").write("import time, os\nopen('slow.pid', 'w').write(str(os.getpid()))\ntime.sleep(600)\n")
    # like the real CLI, which gives every shell command a session of its own
    subprocess.Popen([blender, "-b", "--python", "slow.py"], stdout=subprocess.DEVNULL, start_new_session=True).wait()
    sys.exit()
open("edit.py", "w").write("import bpy\nif not bpy.data.meshes: bpy.ops.mesh.primitive_cube_add()\nfor o in bpy.data.objects: o.scale *= 1.5\nbpy.ops.wm.save_mainfile()\n")
if "Dense sphere" in brief:
    open("edit.py", "w").write("import bpy\nbpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=64)\nbpy.ops.wm.save_mainfile()\n")
say(type="assistant", message={"content": [{"type": "tool_use", "name": "Bash", "input": {"command": '"%s" -b model.blend --python edit.py' % blender}}]})
r = subprocess.run([blender, "-b", "model.blend", "--python", "edit.py"], capture_output=True, text=True)
open("SUMMARY.md", "w").write("Made it larger.")
say(type="result", result="Done", is_error=False, total_cost_usd=1.25, modelUsage={"m": {"inputTokens": 10, "cacheCreationInputTokens": 90, "cacheReadInputTokens": 800, "outputTokens": 100}})
'''


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok and not detail else "   " + str(detail)[:600]), flush=True)
    if not ok:
        failed.append(name)
    return ok


def call(path, body=None, base=URL, timeout=600):
    r = urllib.request.Request(base + path, None if body is None else json.dumps(body).encode(), {"X-Beshy": "1", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as f:
            data = f.read()
            return json.loads(data) if "json" in (f.headers.get("Content-Type") or "") else data
    except urllib.error.HTTPError as e:
        return {"error": e.read().decode("utf8", "replace"), "http": e.code}


def until(fn, seconds):
    end = time.time() + seconds
    while time.time() < end:
        try:
            v = fn()
            if v:
                return v
        except (OSError, ValueError):
            pass
        time.sleep(0.5)
    return None


def alive(pid):
    if WIN:
        return str(pid) in subprocess.run(["tasklist", "/FI", "PID eq %d" % pid], capture_output=True, text=True).stdout
    return subprocess.run(["ps", "-p", str(pid), "-o", "stat="], capture_output=True, text=True).stdout.strip()[:1] not in ("", "Z")


def job(aid, instruction):
    r = call("/api/assets/%s/revise" % aid, {"kind": "revise", "base": "V01", "notes": [], "preserve": [], "instruction": instruction,
                                             "ai": {"provider": "claude", "model": "claude-haiku-5-5", "effort": "low"}})
    if not check("job starts", "job" in r, r):
        raise SystemExit(1)
    return r["job"]["id"], r["job"]["version"]


def finished(jid):
    """Waits for a job and returns it."""
    return until(lambda: next((x for x in [call("/api/jobs/%s?since=0" % jid)] if x.get("status") in ("done", "error", "cancelled")), None), 240) or {}


def sets(aid):
    """Variations, a list of models and the set check."""
    ai = {"provider": "claude", "model": "claude-haiku-5-5", "effort": "low"}
    asset = lambda i: next((x for x in call("/api/assets")["assets"] if x["id"] == i), None)
    r = call("/api/assets/%s/vary" % aid, {"base": "V01", "count": 2, "far": 2, "keep": ["size"], "keepNote": "the grip", "prompt": "Heavier.", "rough": True, "ai": ai})
    made = r.get("made") or []
    if not check("variations start", len(made) == 2, r):
        return
    ends = [finished(x["job"]["id"]) for x in made]
    one, two = [asset(x["asset"]) for x in made]
    check("variations land as models of their own", [j.get("status") for j in ends] == ["done", "done"] and one["vary"]["n"] == 1 and two["vary"]["n"] == 2 and not one["vary"]["kept"], [j.get("error") for j in ends])
    brief = open(os.path.join(WORK, "assets", two["id"], "versions", "V01", "BRIEF.md"), encoding="utf8").read()
    check("the variation brief says what must stay", all(x in brief for x in ("within 3%", "the grip", "ROUGH pass", "Heavier.", "input/original/model.blend")) and "Keep the model welded" not in brief)
    r = call("/api/assets/%s/vary" % aid, {"base": "V01", "from": [{"asset": one["id"], "version": "V01", "label": "Variation 1"}, {"asset": two["id"], "version": "V01", "label": "Variation 2"}], "prompt": "top of 1, base of 2", "rough": True, "ai": ai})
    mixed = (r.get("made") or [{}])[0]
    check("two variations combine", finished((mixed.get("job") or {}).get("id")).get("status") == "done" and asset(mixed["asset"])["vary"]["n"] == 3, r.get("error"))
    r = call("/api/assets/%s/revise" % one["id"], {"kind": "revise", "base": "V01", "notes": [], "preserve": [], "instruction": "", "recipe": {"pass": "finish"}, "ai": ai})
    check("a rough one is finished", finished(r["job"]["id"]).get("status") == "done" and "finish this rough model" in open(os.path.join(WORK, "assets", one["id"], "versions", "V02", "BRIEF.md"), encoding="utf8").read())
    n = len(asset(aid)["versions"])
    r = call("/api/assets/%s/versions/V02/promote" % one["id"], {"to": aid})
    check("a variation becomes the original's next version", len(asset(aid)["versions"]) == n + 1, r.get("error"))
    call("/api/assets/%s/update" % one["id"], {"keep": True, "name": "Kept one"})

    settings = {"triangleBudget": 1000, "backgroundMode": True, "gpuBaking": True}
    saved = call("/api/settings", dict(settings, triangleBudget="1,000"))["settings"]
    check("performance and triangle defaults save", all(saved[k] == v for k, v in settings.items()))
    check("a fractional budget is refused", "error" in call("/api/settings", {"triangleBudget": 1.5}))
    handoff = call("/api/assets/%s/handoff" % aid, {"base": "V01", "kind": "texture"})
    with open(os.path.join(handoff["dir"], "BRIEF.md"), encoding="utf8") as f:
        brief = f.read()
        check("texture jobs use the GPU helper and offer a CPU fallback", "--python edit_01.py -- gpu" in brief and "device = 'CPU'" in brief)
    r = call("/api/assets/sketch", {"name": "First", "prompt": "Dense sphere.", "ai": ai})
    r2 = call("/api/assets/sketch", {"name": "Second", "prompt": "A barrel.", "triangleBudget": 2000, "follow": r.get("asset"), "ai": ai})
    done = [finished(x["job"]["id"]).get("status") for x in (r, r2)]
    b2 = open(os.path.join(WORK, "assets", r2["asset"], "versions", "V01", "BRIEF.md"), encoding="utf8").read() if done == ["done", "done"] else ""
    check("the second of a list matches the first", "Match the style of this model" in b2 and "**First**" in b2, done)

    v = asset(r["asset"])["versions"][0]
    check("the generated mesh is reduced to the saved budget", v["stats"].get("beforeBudget", 0) > 1000
          and 950 <= v["stats"]["triangles"] <= 1000 and "Decimate" in v["summary"], v["stats"])
    check("list override and background threads reach the brief", "**2,000 triangles**" in b2 and " -t " in b2)
    check("an under-budget model is untouched", "beforeBudget" not in asset(r2["asset"])["versions"][0]["stats"])
    call("/api/settings", {"triangleBudget": 0, "backgroundMode": False, "gpuBaking": False})

    c = call("/api/setcheck?budget=10")
    names = [m["name"] for m in c.get("models", [])]
    check("the set check reads every model", sorted(names) == ["First", "Kept one", "Second", "Thing"] and all(m["facts"]["tris"] >= 12 and m["facts"]["size"][2] > 0 for m in c["models"]), c.get("error") or names)
    check("a triangle budget is applied", all(any(i["key"] == "tris" for i in m["issues"]) for m in c["models"]))
    r = call("/api/setcheck/look", {"project": "", "folder": None, "ai": ai})
    j = finished((r.get("job") or {}).get("id"))
    look = call("/api/setcheck").get("ai") or {}
    check("the AI's look is kept", j.get("status") == "done" and [i["text"] for i in look.get("issues", [])] == ["Too shiny."], j.get("error") or look)
    call("/api/assets/%s/delete" % one["id"], {})
    for x in (r2["asset"], asset(mixed["asset"])["id"]):
        call("/api/assets/%s/delete" % x, {})
    check("deleting works while nothing runs", asset(one["id"]) is None and asset(mixed["asset"]) is None)


def main():
    os.makedirs(BIN)
    fake = os.path.join(BIN, "fake.py")
    with open(fake, "w") as f:
        f.write(FAKE)
    exe = os.path.join(BIN, "claude.cmd" if WIN else "claude")
    with open(exe, "w") as f:
        f.write('@"%s" "%s" %%*\n' % (sys.executable, fake) if WIN else '#!/bin/sh\nexec "%s" "%s" "$@"\n' % (sys.executable, fake))
    os.chmod(exe, 0o755)
    signed_out = os.path.join(BIN, "signed-out")
    open(signed_out, "w").close()
    env = dict(os.environ, BESHY_WORKSPACE=WORK, BESHY_PORT=str(PORT), BESHY_PHONE_PORT=str(PHONE), PATH=BIN + os.pathsep + os.environ["PATH"], BESHY_UPDATE_URL="http://127.0.0.1:9/", PYTHONDONTWRITEBYTECODE="1")
    out = open(os.path.join(TMP, "out.txt"), "w")
    srv = subprocess.Popen([sys.executable, os.path.join(ROOT, "server", "beshy_server.py"), "--no-window", "--stay"], env=env, stdout=out, stderr=out, stdin=subprocess.DEVNULL)
    try:
        if not check("server starts", until(lambda: call("/api/ping", timeout=3).get("ok"), 40), open(out.name).read()):
            return
        st = call("/api/state")
        check("Blender found", st["blender"]["ok"], st["blender"])
        cl = next((p for p in st["providers"] if p["id"] == "claude"), {})
        check("Claude found, not signed in", cl.get("loggedIn") is False and cl.get("path", "").startswith(BIN), cl.get("path"))
        s1 = call("/api/settings", {"onboarded": True, "defaultProvider": ""})
        check("set up without a subscription", s1.get("settings", {}).get("onboarded") is True, s1.get("error", ""))
        if MAC or os.environ.get("CI"):     # opens a terminal window
            r = call("/api/provider/login", {"id": "claude"})
            check("sign in opens a terminal that runs the sign-in", r.get("ok") and until(lambda: not os.path.exists(signed_out), 60), r)
        else:
            os.remove(signed_out)
        st = call("/api/detect", {"quick": True})
        check("the sign-in is noticed", next(p for p in st["providers"] if p["id"] == "claude")["loggedIn"] is True)
        blender = st["blender"]["path"]
        if MAC:
            app = blender.split("/Contents/")[0]
            s2 = call("/api/settings", {"blender": app})
            check("Blender.app is accepted as the Blender path", s2.get("blender", {}).get("ok"), s2.get("error"))
        b = call("/api/browse?path=")
        check("file browser first page", len(b.get("dirs", [])) > 1 and all(os.path.isdir(d["path"]) for d in b["dirs"] if d["name"] == "Home"), [d["name"] for d in b.get("dirs", [])])

        src = os.path.join(TMP, "thing.glb")
        subprocess.run([blender, "-b", "--factory-startup", "--python-expr",
                        "import bpy; bpy.ops.object.modifier_add(type='BEVEL'); bpy.ops.export_scene.gltf(filepath=%r, export_apply=True)" % src], capture_output=True)
        if not check("Blender runs without a window", os.path.exists(src)):
            return
        t = time.time()
        a = call("/api/assets/import", {"path": src, "name": "Thing", "folder": "Test"})
        if not check("import", "error" not in a, a if "error" in a else "%.0f s" % (time.time() - t)):
            return
        aid = (a.get("asset") or a)["id"]
        vd = os.path.join(WORK, "assets", aid, "versions")
        thumb = os.path.join(vd, "V01", "thumb.png")
        check("picture and viewport copy", all(os.path.getsize(os.path.join(vd, "V01", n)) > 1500 for n in ("thumb.png", "model.glb")))
        if PICS:
            os.makedirs(PICS, exist_ok=True)
            shutil.copy(thumb, os.path.join(PICS, "thumb.png"))

        jid, vid = job(aid, "Make it larger.")
        j = until(lambda: next((x for x in [call("/api/jobs/%s?since=0" % jid)] if (x.get("job") or x).get("status") in ("done", "error")), None), 240) or {}
        j = j.get("job") or j
        check("a revision runs and lands as " + vid, j.get("status") == "done" and os.path.exists(os.path.join(vd, vid, "thumb.png")), "" if j.get("status") == "done" else j)
        a = next(x for x in call("/api/assets")["assets"] if x["id"] == aid)
        want = {"runs": 1, "input": 100, "cached": 800, "output": 100, "total": 1000, "cost": 1.25, "priced": 1}
        check("tokens and cost are counted", a["versions"][-1]["usage"] == want and a["usage"] == want, a["usage"])
        tools = [x["m"] for x in j.get("log", []) if x["k"] == "tool"]
        check("job log hides long paths", tools == ["blender -b model.blend --python edit.py"], tools)

        jid, vid = job(aid, "GO SLOW")
        pidf = os.path.join(vd, vid, "slow.pid")
        pid = int(until(lambda: os.path.exists(pidf) and open(pidf).read(), 60) or 0)
        check("the agent's Blender is running", pid and alive(pid), pid)
        call("/api/jobs/%s/cancel" % jid, {})
        check("stopping a job stops its Blender too", pid and until(lambda: not alive(pid), 15))

        sets(aid)

        for fmt in ("fbx", "glb", "obj", "stl", "blend", "mp4"):
            r = call("/api/assets/%s/versions/V01/export" % aid, {"format": fmt, "dir": TMP, "name": "out", "lods": []})
            check("export " + fmt, os.path.exists(r.get("path", "")), r.get("error", ""))

        p = call("/api/phone/set", {"enabled": True, "awake": True, **({"startup": True} if os.environ.get("SMOKE_STARTUP") else {})})
        check("phone access", p.get("enabled") and not p.get("error") and b"Beshy" in urllib.request.urlopen("http://127.0.0.1:%d/" % PHONE, timeout=5).read(), p.get("error"))
        check("computer name", p.get("pc") and p["pc"] != "your computer", "")
        if MAC:
            check("keeps the Mac awake", until(lambda: "caffeinate" in subprocess.run(["pmset", "-g", "assertions"], capture_output=True, text=True).stdout, 8))
        if os.environ.get("SMOKE_STARTUP"):
            check("start at sign-in, on and off", p.get("startup") is True and call("/api/phone/set", {"startup": False}).get("startup") is False)
        # What a paired phone or tablet can do: pictures on a model, and a new model from drawings.
        base = "http://127.0.0.1:%d" % PHONE
        dot = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        check("an unpaired phone is refused", call("/api/new", {"prompt": "x"}, base).get("http") == 401 and call("/api/assets/%s/refs" % aid, {"image": dot}, base).get("http") == 401)
        code = call("/api/phone/pair", {})["pair"]["code"]
        with urllib.request.urlopen(urllib.request.Request(base + "/api/pair", json.dumps({"code": code, "name": "Test"}).encode(), {"X-Beshy": "1"}), timeout=10) as f:
            cookie = f.headers["Set-Cookie"].split(";")[0]

        def phone(path, body=None):
            r = urllib.request.Request(base + path, None if body is None else json.dumps(body).encode(), {"X-Beshy": "1", "Cookie": cookie})
            try:
                with urllib.request.urlopen(r, timeout=60) as f:
                    return json.loads(f.read()) if "json" in f.headers["Content-Type"] else {"size": f.headers["Content-Length"]}
            except urllib.error.HTTPError as e:
                return {"error": e.read().decode("utf8", "replace"), "http": e.code}
        refs = phone("/api/assets/%s/refs" % aid, {"image": dot, "sketch": True}).get("refs") or [""]
        feed = next(x for x in phone("/api/feed")["assets"] if x["id"] == aid)
        check("a phone adds a sketch", refs[0].startswith("sketch_") and feed["refs"] == refs and "size" in phone("/files/%s/refs/%s" % (aid, refs[0])), refs)
        check("only real pictures are accepted", "http" in phone("/api/assets/%s/refs" % aid, {"image": "data:image/png;base64," + "QUJD" * 9}))
        check("a phone removes it", phone("/api/assets/%s/refs/delete" % aid, {"name": refs[0]}).get("refs") == [])
        check("an empty new model is refused", "http" in phone("/api/new", {"name": "Empty"}))
        r = phone("/api/new", {"name": "Drawn", "prompt": "GO SLOW", "sketch": dot, "views": {"side": dot}, "refs": [dot], "ai": {"provider": "claude", "model": "claude-haiku-5-5", "effort": "low"}})
        inp = os.path.join(WORK, "assets", r.get("asset", "none"), "versions", "V01", "input")
        got = until(lambda: {"sketch.png", "view_side.png"} <= set(os.listdir(inp)) and sorted(os.listdir(inp)), 60) or []
        check("a phone starts a new model from drawings", len([x for x in got if x.startswith("ref_")]) == 1, r if "error" in r else got)
        until(lambda: os.path.exists(os.path.join(inp, "..", "slow.pid")), 60)
        phone("/api/jobs/%s/cancel" % r.get("job"), {})
        check("a stopped new model leaves nothing behind", until(lambda: not os.path.isdir(os.path.join(WORK, "assets", r.get("asset", "none"))), 30))
        p = call("/api/phone/set", {"awake": False, "wifi": True})
        check("rebinds for Wi-Fi", not p.get("error") and p.get("wifi"), p.get("error"))
        sys.path.insert(0, os.path.join(ROOT, "server"))
        import beshy_os
        import http.client
        c = http.client.HTTPSConnection("web.push.apple.com", 443, timeout=20, context=beshy_os.tls_context())
        c.request("GET", "/")
        check("secure connection to the push service", c.getresponse().status > 0)
        if PICS:
            keep = os.environ.get("SMOKE_HOLD")
            if keep:
                subprocess.run(keep, shell=True, env=dict(os.environ, BESHY_URL=URL, PICS=PICS))
        r = call("/api/quit", {})
        check("quits when asked", r.get("ok") and until(lambda: srv.poll() is not None, 15), r)
    finally:
        if srv.poll() is None:
            srv.kill()
        out.close()
        log = os.path.join(WORK, "server.log")
        if failed and os.path.exists(log):
            print("\n--- server.log\n" + open(log, encoding="utf8").read()[-4000:])
        shutil.rmtree(TMP, ignore_errors=True)


main()
print("\n%s" % ("FAILED: " + ", ".join(failed) if failed else "All passed."))
sys.exit(1 if failed else 0)
