"""Tests real updates of an installed Beshy, on Windows or macOS: old version installed, new one offered, downloaded and swapped in.

    <Blender's python> tests/update.py [file in which to keep the copy running, for looking at the window]

It builds three versions of this folder (Windows: needs Inno Setup 6; Mac: the Xcode command line tools), serves them from a pretend
release page on this computer, and never touches a real install: on Windows the copies are called "Beshy Update Test", on a Mac they
live in a folder of their own.

On a throwaway machine, UPDATE_FROM_GITHUB=1 updates an old-numbered copy to the newest real release instead."""
import hashlib, http.server, json, os, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
WIN = os.name == "nt"
TMP = os.path.realpath(tempfile.mkdtemp(prefix="beshy update "))
WORK = os.path.join(TMP, "library")
FILE = "Beshy-Setup.exe" if WIN else "Beshy.dmg"
APP = os.path.join(TMP, "Programs", "Beshy Update Test" if WIN else "Beshy.app")
CODE = APP if WIN else os.path.join(APP, "Contents", "Resources", "beshy")
PORT, PHONE, WEB = 47851, 47861, 47852
URL = "http://127.0.0.1:%d" % PORT
REAL = os.environ.get("UPDATE_FROM_GITHUB") == "1"
OLD, NEW, BROKEN = "0.9.0" if REAL else "90.0.0", "90.0.1", "90.0.2"
if REAL and not os.environ.get("CI"):
    sys.exit("The real release would replace the Beshy installed on this computer, so this only runs on a test machine.")
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
failed, files, offer = [], {}, {}


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + ("" if detail == "" else "   " + str(detail)[:600]), flush=True)
    if not ok:
        failed.append(name)
    return ok


def run(*a, **k):
    p = subprocess.run(a, capture_output=True, text=True, errors="replace", creationflags=NOWIN, **k)
    if p.returncode:
        raise SystemExit("%s failed\n%s\n%s" % (a[0], p.stdout[-3000:], p.stderr[-3000:]))
    return p.stdout


def call(path, body=None, timeout=20):
    r = urllib.request.Request(URL + path, None if body is None else json.dumps(body).encode(), {"X-Beshy": "1", "Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=timeout) as f:
        return json.loads(f.read())


def until(fn, seconds):
    end = time.time() + seconds
    while time.time() < end:
        try:
            v = fn()
            if v:
                return v
        except (OSError, ValueError):
            pass
        time.sleep(0.4)
    return None


def build(version):
    src = os.path.join(TMP, "src " + version)
    shutil.copytree(ROOT, src, ignore=shutil.ignore_patterns(".git", "workspace", "dist", "docs", "__pycache__"))
    with open(os.path.join(src, "VERSION"), "w") as f:
        f.write(version + "\n")
    if version == BROKEN:
        with open(os.path.join(src, "server", "beshy_server.py"), "w") as f:
            f.write("raise SystemExit('broken on purpose')\n")
    if WIN:
        cc = next(p for p in (os.path.expandvars(d + r"\Inno Setup 6\ISCC.exe") for d in (r"%LOCALAPPDATA%\Programs", "%ProgramFiles(x86)%", "%ProgramFiles%")) if os.path.isfile(p))
        run(cc, "/Qp", "/DAppVersion=" + version, "/DName=Beshy Update Test", "/DId=BeshyUpdateTest", "/DOut=" + os.path.join(src, "dist"), os.path.join(src, "installer", "Beshy.iss"))
    else:
        run("sh", os.path.join(src, "installer", "build-mac.sh"))
    with open(os.path.join(src, "dist", FILE), "rb") as f:
        files[version] = f.read()


class Releases(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        v = self.path.split("/")[-2] if "/download/" in self.path else ""
        body = files[v] if v else json.dumps({"tag_name": "v" + offer["version"], "body": "**Test release**\n\n- One thing\n- Another thing", "assets": offer["assets"]}).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def publish(version, good=True, mine=True):
    b = files[version]
    sha = hashlib.sha256(b if good else b + b"x").hexdigest()
    offer.update(version=version, assets=[{"name": FILE if mine else "Something-else.zip", "state": "uploaded", "size": len(b), "digest": "sha256:" + sha,
                                          "browser_download_url": "http://127.0.0.1:%d/download/%s/%s" % (WEB, version, FILE)}])
    return call("/api/update/check", {})


def servers():
    if WIN:
        out = run("powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | ForEach-Object { $_.CommandLine }")
    else:
        out = run("ps", "-axo", "args=")
    return [x for x in out.splitlines() if os.path.join(CODE, "server", "beshy_server.py") in x and "ps -axo" not in x]


def log():
    for n in ("update.log", "setup.log", "start.log"):
        p = os.path.join(WORK, "update", n)
        if os.path.exists(p):
            print("--- " + n + "\n" + open(p, encoding="utf8", errors="replace").read()[-2500:])


def main():
    for v in (OLD,) if REAL else (OLD, NEW, BROKEN):
        build(v)
        print("built", v, "%.1f MB" % (len(files[v]) / 1048576), flush=True)
    os.makedirs(os.path.dirname(APP))
    os.makedirs(WORK)
    env = dict(os.environ, BESHY_WORKSPACE=WORK, BESHY_PORT=str(PORT), BESHY_PHONE_PORT=str(PHONE), **({} if REAL else {"BESHY_UPDATE_URL": "http://127.0.0.1:%d/latest" % WEB}))
    first = os.path.join(TMP, FILE)
    with open(first, "wb") as f:
        f.write(files[OLD])
    if WIN:
        run(first, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/DIR=" + APP)
    else:
        run("hdiutil", "attach", "-quiet", "-nobrowse", "-mountpoint", TMP + "/disk", first)
        run("ditto", TMP + "/disk/Beshy.app", APP)
        run("hdiutil", "detach", "-quiet", "-force", TMP + "/disk")
    web = http.server.ThreadingHTTPServer(("127.0.0.1", WEB), Releases)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    offer.update(version=OLD, assets=[])
    # Started the way its icon does, only without a window.
    subprocess.Popen(["wscript.exe", os.path.join(APP, "Beshy.vbs"), "--background"] if WIN else ["sh", os.path.join(CODE, "start.sh"), "--background"], env=env)
    if not check("the old version runs", until(lambda: call("/api/ping")["version"] == OLD, 60)):
        for n in ("server.log", "start.log"):
            if os.path.exists(os.path.join(WORK, n)):
                print("--- " + n + "\n" + open(os.path.join(WORK, n), encoding="utf8", errors="replace").read()[-2500:])
        # The same start again, this time where its messages can be seen.
        cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "Set-PSDebug -Trace 1; & '%s' -Background" % os.path.join(APP, "start.ps1")] if WIN else ["sh", "-x", os.path.join(CODE, "start.sh"), "--background"]
        try:
            p = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=40, env=env)
            print("--- start", p.returncode, p.stdout[-3000:], p.stderr[-3000:])
        except subprocess.TimeoutExpired as x:
            print("--- start did not finish", str(x.stdout)[-3000:], str(x.stderr)[-3000:])
        print("--- servers", servers())
        if WIN:
            try:
                p = subprocess.run([sys.executable, os.path.join(CODE, "server", "beshy_server.py"), "--no-window"], capture_output=True, text=True, errors="replace", timeout=25, env=env)
                print("--- server", p.returncode, p.stdout[-3000:], p.stderr[-3000:])
            except subprocess.TimeoutExpired as x:
                print("--- server ran", str(x.stdout)[-2000:], str(x.stderr)[-2000:])
        return
    call("/api/settings", {"onboarded": True})
    with open(os.path.join(WORK, "mine.txt"), "w") as f:
        f.write("keep me")

    if REAL:
        for n in range(15):
            try:
                u = call("/api/update/check", {}, 60)
                break
            except urllib.error.HTTPError as x:      # test machines share addresses, so GitHub's hourly limit may be used up
                u = {"state": x.read().decode("utf8", "replace")[:300], "kind": ""}
                print("     GitHub check failed, trying again:", u["state"], flush=True)
                time.sleep(60)
        if not check("GitHub's newest release is offered", u["state"] == "available" and u["kind"] == "app", u):
            return
        t = time.time()
        call("/api/update/install", {})
        if not check("it is downloaded, installed and running", until(lambda: call("/api/ping")["version"] == u["latest"], 300), "%s, %d s" % (u["latest"], time.time() - t)):
            print(call("/api/update"))
            log()
            return
        time.sleep(3)
        check("library and settings are untouched", open(os.path.join(WORK, "mine.txt")).read() == "keep me" and call("/api/state")["settings"]["onboarded"] is True)
        check("one Beshy is running", len(servers()) == 1, servers())
        return

    check("no offer when there is nothing newer", publish(OLD)["state"] == "")
    check("no offer until this computer's file is there", publish(NEW, mine=False)["state"] == "")
    u = publish(NEW)
    check("a newer version is offered", u["state"] == "available" and u["latest"] == NEW and u["kind"] == "app", {k: u[k] for k in ("state", "latest", "kind")})
    check("windows hear about it", call("/api/ping")["update"]["latest"] == NEW)

    publish(NEW, good=False)
    call("/api/update/install", {})
    u = until(lambda: next((x for x in [call("/api/update")] if x["error"]), None), 30) or {}
    check("a damaged download is refused", "checksum" in u.get("error", "") and call("/api/ping")["version"] == OLD, u.get("error"))
    publish(NEW)

    # A request that never finishes stands in for work in progress.
    k = socket.create_connection(("127.0.0.1", PORT))
    k.sendall(b"POST /api/settings HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nX-Beshy: 1\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n" % PORT)
    time.sleep(0.5)
    call("/api/update/install", {})
    check("waits for work in progress", until(lambda: call("/api/update")["state"] == "waiting", 30) and not time.sleep(4) and call("/api/update")["state"] == "waiting")
    call("/api/update/cancel", {})
    check("waiting can be stopped", until(lambda: call("/api/update")["state"] == "available", 10))
    if len(sys.argv) > 1:
        k.close()
        print("holding on", URL, flush=True)
        until(lambda: os.path.exists(sys.argv[1]), 1800)
    else:
        call("/api/update/install", {})
        until(lambda: call("/api/update")["state"] == "waiting", 30)
        k.close()
    t = time.time()
    up = until(lambda: call("/api/ping")["version"] == NEW, 180)
    if not check("the new version is installed and running", up, "%d s" % (time.time() - t)):
        log()
        return
    time.sleep(3)
    check("it says so once", len(sys.argv) > 1 or (call("/api/ping")["update"]["updated"] == NEW and call("/api/update/seen", {})["updated"] == ""))
    check("one Beshy is running", len(servers()) == 1, servers())
    check("library and settings are untouched", open(os.path.join(WORK, "mine.txt")).read() == "keep me" and call("/api/state")["settings"]["onboarded"] is True)
    check("nothing is left behind", not os.path.exists(os.path.join(WORK, "update", "previous")) and [n for n in os.listdir(os.path.dirname(APP)) if n.startswith(".Beshy")] == [])
    if not WIN:
        check("its signature is intact", subprocess.run(["codesign", "--verify", "--strict", "--deep", APP]).returncode == 0)
        check("macOS does not hold it in quarantine", "com.apple.quarantine" not in run("xattr", "-lr", APP))
        if os.environ.get("CI"):        # opened from its icon it uses the real port and library
            def ask(path, body=None):
                return urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:47810" + path, body, {"X-Beshy": "1", "Content-Type": "application/json"}), timeout=5).read()
            subprocess.run(["open", APP])
            check("macOS opens it", until(lambda: json.loads(ask("/api/ping"))["version"] == NEW, 60))
            ask("/api/quit", b"{}")
            until(lambda: len(servers()) == 1, 20)

    publish(BROKEN)
    call("/api/update/install", {})
    u = until(lambda: next((x for x in [call("/api/ping") and call("/api/update")] if x["failed"] or x["error"]), None), 180) or {}
    if not check("a version that does not start is rolled back", "did not start" in u.get("failed", "") and u.get("version") == NEW, u.get("failed") or u.get("error")):
        log()
    check("and the old one is whole again", len(open(os.path.join(CODE, "server", "beshy_server.py"), encoding="utf8").read()) > 50000 and len(servers()) == 1)
    check("and it can be tried again", call("/api/update/check", {})["state"] == "available")
    until(lambda: call("/api/quit", {}).get("ok"), 20)


try:
    main()
finally:
    try:
        call("/api/quit", {})
    except (OSError, ValueError):
        pass
    time.sleep(3)
    un = os.path.join(APP, "unins000.exe")
    if WIN and os.path.exists(un):
        subprocess.run([un, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"])
        time.sleep(4)
    shutil.rmtree(TMP, ignore_errors=True)
print("\n%s" % ("FAILED: " + ", ".join(failed) if failed else "All passed."))
sys.exit(1 if failed else 0)
