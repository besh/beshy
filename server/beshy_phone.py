"""Beshy on a phone: a second, separate web server that only paired phones can use.

The main server on 47810 can browse the disk, change settings and start programs, so it stays on 127.0.0.1 and is never
exposed. This one serves a small app from web/m and a short list of calls: look at models, compare, approve, send notes,
add or remove concept art, start a new model, stop or retry a job. Everything except pairing needs the token a phone gets when it is paired.

Reach: `tailscale serve` forwards https://<this pc>.<tailnet>.ts.net to it (private to the user's own tailnet, never Funnel).
Home Wi-Fi is a separate switch, off by default, and is plain http."""
import base64, gzip, hashlib, hmac, json, os, re, secrets, socket, subprocess, threading, time, traceback
import http.client, ipaddress, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import beshy_os

core = None                 # the beshy_server module, set by init()
PORT = 0
PATH = ""                   # phones.json
LOCK = threading.RLock()
CFG = {"enabled": False, "wifi": False, "awake": False, "devices": [], "vapid": None}
PAIR = {}                   # the one pairing offer that is open: secret, code, expires, wrong, paired
EVENTS = {}                 # device id -> notifications its service worker has not collected yet
SERVER = {"httpd": None, "wifi": None, "error": ""}
LIVE = ("queued", "preparing", "agent", "exporting")
MAX_BODY = 40 * 1024 * 1024
PUSH_HOSTS = ("fcm.googleapis.com", ".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com")


# ------------------------------------------------------------------ configuration
def init(module):
    global core, PORT, PATH
    core = module
    PORT = int(os.environ.get("BESHY_PHONE_PORT") or core.PORT + 10)
    PATH = os.path.join(core.WORK, "phones.json")
    CFG.update(core.read_json(PATH, {}) or {})
    if CFG["enabled"]:
        apply()


def save():
    core.write_json(PATH, CFG)


def pc_name():
    return beshy_os.computer_name()


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))     # picks the outgoing address; UDP connect sends nothing
        return s.getsockname()[0]
    except OSError:
        return ""
    finally:
        s.close()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = not beshy_os.WIN      # on Windows "reuse" would let another program share the port

    def handle_error(self, request, client_address):
        pass                            # phones drop connections all the time


def apply():
    """Starts, stops or rebinds the phone server to match the settings."""
    with LOCK:
        want = CFG["enabled"]
        h = SERVER["httpd"]
        if h and (not want or SERVER["wifi"] != CFG["wifi"]):
            h.shutdown()
            h.server_close()
            SERVER["httpd"] = None
        SERVER["error"] = ""
        if want and not SERVER["httpd"]:
            try:
                h = Server(("0.0.0.0" if CFG["wifi"] else "127.0.0.1", PORT), P)
            except OSError as e:
                SERVER["error"] = "Port %d is not available: %s" % (PORT, e)
                core.log("phone server:", SERVER["error"])
                return
            SERVER.update(httpd=h, wifi=CFG["wifi"])
            threading.Thread(target=h.serve_forever, daemon=True).start()
            core.log("phone server on", PORT, "wifi" if CFG["wifi"] else "local")
        keep_awake()


def keep_awake():
    """Holds off sleep for as long as the option is on. The screen may still turn off."""
    if CFG["enabled"] and CFG["awake"] and not SERVER.get("awake"):
        SERVER["awake"] = True

        def hold():
            try:
                beshy_os.hold_awake(lambda: CFG["enabled"] and CFG["awake"])
            finally:
                SERVER["awake"] = False
        threading.Thread(target=hold, daemon=True).start()


def startup(on=None):
    """Reads, or sets, whether Beshy starts quietly when the user signs in."""
    return beshy_os.startup(core.ROOT, on)


# ------------------------------------------------------------------ Tailscale
def ts_exe():
    return beshy_os.tailscale()


def ts_run(args, wait=12):
    """Runs the Tailscale CLI. `serve` waits for ever when the tailnet has not allowed HTTPS yet and prints a link, so
    the output is collected as it comes and the process is stopped after `wait` seconds."""
    p = subprocess.Popen([ts_exe()] + args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                         text=True, encoding="utf8", errors="replace", creationflags=beshy_os.NOWIN, env=beshy_os.tailscale_env())
    out = []
    t = threading.Thread(target=lambda: out.extend(iter(p.stdout.readline, "")), daemon=True)
    t.start()
    try:
        code = p.wait(wait)
    except subprocess.TimeoutExpired:
        p.kill()
        code = None
    t.join(2)
    return code, "".join(out)


def ts_json(args):
    code, out = ts_run(args)
    try:
        return json.loads(out[out.index("{"):]) if code == 0 else {}
    except ValueError:
        return {}


def ts_ours(serve):
    """The https port our address is served on, 0 when it is not."""
    for hp, web in (serve.get("Web") or {}).items():
        for path, h in (web.get("Handlers") or {}).items():
            if path == "/" and (h.get("Proxy") or "").rstrip("/") in ("http://127.0.0.1:%d" % PORT, "http://localhost:%d" % PORT):
                return int(hp.rsplit(":", 1)[1])
    return 0


def ts_status():
    if not ts_exe():
        return {"state": "missing"}
    st = ts_json(["status", "--json"])
    if st.get("BackendState") != "Running":
        return {"state": "signedout"}
    dns = ((st.get("Self") or {}).get("DNSName") or "").rstrip(".")
    port = ts_ours(ts_json(["serve", "status", "--json"]))
    return {"state": "on" if port else "off", "dns": dns,
            "url": ("https://%s%s/" % (dns, "" if port == 443 else ":%d" % port)) if port and dns else ""}


def ts_connect(on):
    st = ts_status()
    if st["state"] in ("missing", "signedout"):
        return st
    serve = ts_json(["serve", "status", "--json"])
    ours = ts_ours(serve)
    if not on:
        if ours:
            ts_run(["serve", "--https=%d" % ours, "off"])
        return ts_status()
    if not ours:
        used = set((serve.get("TCP") or {}).keys())     # never replaces something the user already serves
        port = next((p for p in (443, 8443, 10000) if str(p) not in used), 0)
        if not port:
            raise RuntimeError("Tailscale is already serving something on ports 443, 8443 and 10000 of this computer.")
        code, out = ts_run(["serve", "--bg", "--https=%d" % port, "http://127.0.0.1:%d" % PORT])
        if code != 0:
            m = re.search(r"https://login\.tailscale\.com/\S+", out)
            if m:
                return dict(st, enable=m.group(0))
            raise RuntimeError("Tailscale said: " + (core.short(out, 300) or "no answer"))
    return ts_status()


# ------------------------------------------------------------------ what the computer's own window uses
def status(with_ts=True):
    now = time.time()
    ip = lan_ip()
    with LOCK:
        pair = None
        if PAIR and PAIR["expires"] > now and not PAIR["paired"]:
            pair = {"code": PAIR["code"], "secret": PAIR["secret"], "left": round(PAIR["expires"] - now)}
        r = {"enabled": CFG["enabled"], "wifi": CFG["wifi"], "awake": CFG["awake"], "startup": startup(), "error": SERVER["error"],
             "pc": pc_name(), "wifiUrl": "http://%s:%d/" % (ip, PORT) if CFG["enabled"] and CFG["wifi"] and ip else "",
             "devices": [{"id": d["id"], "name": d["name"], "created": d["created"], "seen": d.get("seen", 0), "push": bool(d.get("push"))}
                         for d in CFG["devices"]], "pair": pair, "paired": PAIR.get("paired", "")}
    if with_ts:
        r["tailscale"] = ts_status()
    return r


def desktop_post(p, b):
    if p == "/api/phone/set":
        with LOCK:
            for k in ("enabled", "wifi", "awake"):
                if k in b:
                    CFG[k] = bool(b[k])
            if not CFG["enabled"]:
                PAIR.clear()
            save()
        if "startup" in b:
            startup(bool(b["startup"]))
        apply()
        if b.get("enabled") is False and ts_exe():
            ts_connect(False)
        return status()
    if p == "/api/phone/tailscale":
        r = ts_connect(b.get("on", True))
        s = status()
        if r.get("enable"):
            s["tailscale"]["enable"] = r["enable"]
        return s
    if p == "/api/phone/tailscale/open":
        if not beshy_os.tailscale_open():
            raise RuntimeError("Tailscale is not installed on this computer.")
        return status()
    if p == "/api/phone/pair":
        if not CFG["enabled"]:
            raise RuntimeError("Turn phone access on first.")
        with LOCK:
            PAIR.clear()
            PAIR.update(secret=secrets.token_urlsafe(24), code="%06d" % secrets.randbelow(1000000), expires=time.time() + 300, wrong=0, paired="")
        return status(False)
    if p == "/api/phone/pair/stop":
        with LOCK:
            PAIR.clear()
        return {"ok": True}
    if p == "/api/phone/remove":
        with LOCK:
            CFG["devices"] = [d for d in CFG["devices"] if d["id"] != b.get("id")]
            EVENTS.pop(b.get("id"), None)
            save()
        return status(False)
    raise RuntimeError("unknown endpoint")


# ------------------------------------------------------------------ pairing and tokens
def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def offer(secret="", code=""):
    """True when this secret (from the QR code) or six-digit number matches the open offer. Five wrong tries close it."""
    with LOCK:
        if not PAIR or PAIR["expires"] < time.time() or PAIR["paired"]:
            return False
        ok = hmac.compare_digest(secret.encode(), PAIR["secret"].encode()) if secret else \
            hmac.compare_digest(code.encode(), PAIR["code"].encode())
        if not ok:
            PAIR["wrong"] += 1
            if PAIR["wrong"] >= 5:
                PAIR.clear()
        return ok


def pair(b):
    with LOCK:
        if not offer(str(b.get("secret") or ""), re.sub(r"[^0-9]", "", str(b.get("code") or ""))):
            raise PermissionError("That number is not right, or it has expired. Get a new one on your computer.")
        token = secrets.token_urlsafe(32)
        name = re.sub(r"[^\w .'\-]", "", str(b.get("name") or ""))[:40].strip() or "Phone"
        d = {"id": secrets.token_hex(6), "name": name, "hash": digest(token), "created": time.time(), "seen": time.time()}
        CFG["devices"].append(d)
        save()
        PAIR["paired"] = d["id"]
    core.log("phone paired:", name)
    return d, "%s.%s" % (d["id"], token)


COOKIE = re.compile(r"(?:^|;\s*)beshy=(([0-9a-f]{12})\.([\w\-]+))")


def device_for(cookie):
    m = COOKIE.search(cookie or "")
    if not m:
        return None
    h = digest(m.group(3))
    with LOCK:
        for d in CFG["devices"]:
            if d["id"] == m.group(2) and hmac.compare_digest(d["hash"], h):
                if time.time() - d.get("seen", 0) > 60:
                    d["seen"] = time.time()
                    save()
                return d
    return None


# ------------------------------------------------------------------ what a phone sees
_FEED = {"t": 0, "body": None}


def job_view(j):
    r = j.public(10 ** 9)
    return {k: r[k] for k in ("id", "kind", "asset", "version", "title", "status", "phase", "error", "elapsed", "provider", "model")}


def glb_size(aid, vid):
    try:
        return os.path.getsize(os.path.join(core.version_dir(aid, vid), "model.glb"))
    except OSError:
        return 0


def plain(summary):
    """Import messages name a file on this computer, which means nothing on a phone."""
    s = summary or ""
    return "" if re.match(r"Imported from |The source file changed on disk", s) else s


def feed(since=""):
    with LOCK:
        if time.time() - _FEED["t"] > 2 or not _FEED["body"]:
            assets = []
            for a in core.list_assets():
                if core.beshy_sets.hidden(a):
                    continue
                assets.append({"id": a["id"], "name": a["name"], "folder": a.get("folder") or "", "project": a.get("project") or "",
                               "status": a["status"], "statusText": a["statusText"], "approved": a.get("approved") or "",
                               "refs": [f for f in a.get("refs") or [] if REF.fullmatch(f)],
                               "versions": [{"id": v["id"], "t": v.get("t", 0), "title": v.get("title") or "", "summary": plain(v.get("summary")),
                                             "created": v.get("created") or 0, "bytes": glb_size(a["id"], v["id"])} for v in a["versions"]]})
            body = {"assets": assets, "projects": [{"id": p["id"], "name": p["name"]} for p in core.load_projects()]}
            body["v"] = hashlib.sha1(json.dumps(body, sort_keys=True).encode()).hexdigest()[:12]
            _FEED.update(t=time.time(), body=body)
        body = _FEED["body"]
    recent = time.time() - 86400
    jobs = [job_view(j) for j in list(core.JOBS.values()) if j.kind != "setcheck" and (j.status in LIVE or (j.status == "error" and (j.ended or 0) > recent))]
    r = {"v": body["v"], "jobs": jobs, "pc": pc_name()}
    return r if since == body["v"] else dict(body, **r)


def ai_options():
    """The subscriptions that are ready, and the model and effort a revision would use by default."""
    out = {"providers": [], "current": None, "build": None}
    for p in core.public_state()["providers"]:
        if p.get("installed") and p.get("loggedIn"):
            out["providers"].append({"id": p["id"], "name": p["name"], "models": [{"id": m["id"], "label": m["label"]} for m in p["models"]],
                                     "efforts": p["efforts"], "effortsByModel": p.get("effortsByModel") or {}})
    try:
        for key, task in (("current", "revise"), ("build", "sketch")):
            p, model, effort = core.resolve_task(task)
            out[key] = {"provider": p["id"], "model": model, "effort": effort}
    except RuntimeError as e:
        out["error"] = str(e)
    return out


def num3(v):
    if not isinstance(v, list) or len(v) != 3:
        raise RuntimeError("bad coordinates")
    return [float(x) for x in v]


REF = re.compile(r"[\w\-]+(?:\.[\w\-]+)*\.(?:png|jpg|jpeg|webp)")
MAX_REFS = 12


def picture(data):
    """A picture from the phone, checked to really be one: the type it claims has to match how the file starts."""
    m = re.match(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]{16,})$", str(data or ""))
    raw = base64.b64decode(m.group(2)[:16]) if m else b""
    if not raw.startswith({"png": b"\x89PNG", "jpeg": b"\xff\xd8\xff", "webp": b"RIFF"}[m.group(1)] if m else b"-"):
        raise RuntimeError("That picture could not be read. Use a PNG, JPEG or WebP.")
    return str(data)


def clean_ai(ai):
    if not ai:
        return None
    p = next((x for x in ai_options()["providers"] if x["id"] == ai.get("provider")), None)
    if not p or ai.get("model") not in [m["id"] for m in p["models"]]:
        raise RuntimeError("That model is not available on your computer any more. Pick another.")
    return {"provider": p["id"], "model": ai["model"], "effort": str(ai.get("effort") or "")[:20]}


def clean_new(b):
    """The payload for a new model, rebuilt from known fields only."""
    text = lambda k, n: str(b.get(k) or "").strip()[:n]
    amount = lambda k: max(-1, min(100, int(b[k]))) if str(b.get(k) or "").lstrip("-").isdigit() else -1
    views = {k: picture(v) for k, v in (b.get("views") or {}).items() if k in ("front", "side", "back", "top") and v}
    out = {"name": text("name", 80) or "New model", "folder": "", "project": text("project", 60), "height": text("height", 12), "prompt": text("prompt", 4000),
           "sketch": picture(b["sketch"]) if b.get("sketch") else None, "views": views, "refs": [picture(r) for r in (b.get("refs") or [])[:6]],
           "ai": clean_ai(b.get("ai")), "from": "phone"}
    if not (out["prompt"] or out["sketch"] or views or out["refs"]):
        raise RuntimeError("Describe what to build, draw it, or add concept art first.")
    if out["project"] and out["project"] not in [p["id"] for p in core.load_projects()]:
        out["project"] = ""
    if b.get("like"):
        out["like"] = [{"asset": str(x.get("asset") or ""), "version": str(x.get("version") or "")} for x in b["like"][:3]]
    else:
        out.update(style=text("style", 1000), bevel=amount("bevel"), detail=amount("detail"))
    return out


def clean_revision(aid, b):
    """Rebuilds the payload from known fields only, so a phone can send notes and nothing else."""
    base = str(b.get("base") or "")
    if base not in [v["id"] for v in core.list_versions(aid)]:
        raise RuntimeError("That version no longer exists.")
    shots = []
    for s in (b.get("shots") or [])[:6]:
        c = s["camera"]
        for k in ("clean", "annotated"):
            if not str(s.get(k) or "").startswith("data:image/png;base64,"):
                raise RuntimeError("bad picture")
        shots.append({"clean": s["clean"], "annotated": s["annotated"],
                      "camera": {"location": num3(c["location"]), "target": num3(c["target"]), "fov": float(c["fov"]), "aspect": float(c["aspect"])}})
    notes = []
    for n in (b.get("notes") or [])[:40]:
        a = n.get("anchor")
        notes.append({"n": int(n["n"]), "kind": "pin" if n.get("kind") == "pin" else "pen", "text": str(n.get("text") or "")[:2000],
                      "shot": max(1, min(len(shots), int(n.get("shot") or 1))),
                      "anchor": {"object": str(a.get("object") or "")[:200], "point": num3(a["point"])} if a else None})
    instruction = str(b.get("instruction") or "")[:4000]
    if not shots or not (notes or instruction.strip()):
        raise RuntimeError("Mark something or write a note first.")
    ai = clean_ai(b.get("ai"))
    return {"base": base, "kind": "revise", "recipe": {"pass": "notes"}, "shots": shots, "notes": notes, "instruction": instruction,
            "preserve": [], "ai": ai, "from": "phone"}


# ------------------------------------------------------------------ notifications
# Web Push without a body: the push service only learns that something happened. The phone's service worker then collects
# the text from this computer over the user's own connection. That needs one signature (VAPID, ES256) and no encryption.
_P = 2 ** 256 - 2 ** 224 + 2 ** 192 + 2 ** 96 - 1
_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
_G = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)


def _add(a, b):
    if a is None:
        return b
    if b is None:
        return a
    if a[0] == b[0]:
        if (a[1] + b[1]) % _P == 0:
            return None
        m = (3 * a[0] * a[0] - 3) * pow(2 * a[1], -1, _P) % _P
    else:
        m = (b[1] - a[1]) * pow(b[0] - a[0], -1, _P) % _P
    x = (m * m - a[0] - b[0]) % _P
    return x, (m * (a[0] - x) - a[1]) % _P


def _mul(k, pt=_G):
    r = None
    while k:
        if k & 1:
            r = _add(r, pt)
        pt = _add(pt, pt)
        k >>= 1
    return r


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def es256(d, msg):
    z = int.from_bytes(hashlib.sha256(msg).digest(), "big")
    while True:
        k = secrets.randbelow(_N - 1) + 1
        r = _mul(k)[0] % _N
        s = pow(k, -1, _N) * (z + r * d) % _N
        if r and s:
            return r.to_bytes(32, "big") + s.to_bytes(32, "big")


def vapid():
    with LOCK:
        if not CFG.get("vapid"):
            d = secrets.randbelow(_N - 1) + 1
            x, y = _mul(d)
            CFG["vapid"] = {"d": "%064x" % d, "pub": b64(b"\x04" + x.to_bytes(32, "big") + y.to_bytes(32, "big"))}
            save()
        return CFG["vapid"]


def push_ok(endpoint):
    u = urllib.parse.urlparse(str(endpoint))
    h = u.hostname or ""
    return u.scheme == "https" and u.port in (None, 443) and any(h == x or (x[0] == "." and h.endswith(x)) for x in PUSH_HOSTS)


def push(endpoint):
    u = urllib.parse.urlparse(endpoint)
    v = vapid()
    head = b64(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    # "sub" is meant for contact details; a placeholder keeps the user's own address out of it.
    claim = b64(json.dumps({"aud": "https://" + u.hostname, "exp": int(time.time()) + 12 * 3600, "sub": "mailto:beshy@example.com"}).encode())
    jwt = head + "." + claim
    jwt += "." + b64(es256(int(v["d"], 16), jwt.encode()))
    c = http.client.HTTPSConnection(u.hostname, 443, timeout=20, context=beshy_os.tls_context())
    try:
        c.request("POST", u.path + ("?" + u.query if u.query else ""), b"",
                  {"Authorization": "vapid t=%s, k=%s" % (jwt, v["pub"]), "TTL": "86400", "Urgency": "high"})
        r = c.getresponse()
        r.read()
        return r.status
    finally:
        c.close()


def notify(title, body, url, tag, only=None):
    def send(d):
        try:
            code = push(d["push"])
            core.log("push", d["name"], code)
            if code in (404, 410):
                with LOCK:
                    d.pop("push", None)
                    save()
        except Exception as e:
            core.log("push failed", d["name"], e)
    with LOCK:
        to = [d for d in CFG["devices"] if d.get("push") and (only is None or d["id"] == only)]
        for d in to:
            EVENTS.setdefault(d["id"], []).append({"title": title, "body": body, "url": url, "tag": tag})
            del EVENTS[d["id"]][:-20]
    for d in to:
        threading.Thread(target=send, args=(d,), daemon=True).start()


def job_ended(job):
    """Called when a job stops, whatever the outcome."""
    _FEED["t"] = 0
    if not CFG["enabled"] or job.cancel or job.kind in ("critique", "setcheck"):
        return
    a = core.load_asset(job.aid) or {}
    name = a.get("name") or job.title
    if core.beshy_sets.hidden(a):
        # One message when the whole batch is in, not one per variation. They are compared on the computer.
        of = a["vary"].get("asset")
        mine = [x for x in core.list_assets() if core.beshy_sets.hidden(x) and x["vary"].get("asset") == of]
        done = [x for x in mine if x["versions"]]
        if done and not any(j.status in LIVE and j.aid in [x["id"] for x in mine] for j in list(core.JOBS.values())):
            notify("Variations of %s are ready" % ((core.load_asset(of) or {}).get("name") or "your model"), "%d to compare on your computer." % len(done), "/#/", "vary-%s" % of)
        return
    if job.status == "done":
        notify("%s %s is ready" % (name, job.vid), "Open it to review the new version.", "/#/m/" + job.aid, "job-" + job.aid)
    elif job.status == "error":
        notify("%s did not finish" % name, core.short(job.error, 140), "/#/queue", "job-" + job.aid)


# ------------------------------------------------------------------ the phone's web server
class P(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Beshy"
    sys_version = ""
    timeout = 60

    def log_message(self, *a):
        pass

    def reply(self, code, body, ctype="application/json", extra=None):
        if len(body) > 1400 and ctype.startswith(("text/", "application/json", "model/", "image/svg")) and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            z = gzip.compress(body, 1)
            if len(z) < len(body) * 0.9:
                body, extra = z, dict(extra or {}, **{"Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
        self.send_response(code)
        h = {"Content-Type": ctype, "Content-Length": str(len(body)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
             "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY"}
        h.update(extra or {})
        for k, v in h.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, obj, code=200, extra=None):
        self.reply(code, json.dumps(obj).encode("utf8"), extra=extra)

    def file(self, path, cache=""):
        if not os.path.isfile(path):
            return self.json({"error": "not found"}, 404)
        with open(path, "rb") as f:
            body = f.read()
        tag = '"%s"' % hashlib.sha1(body).hexdigest()[:16]
        head = {"Cache-Control": cache or "no-cache", "ETag": tag}
        if self.headers.get("If-None-Match", "").replace("W/", "") == tag:
            self.send_response(304)
            for k, v in head.items():
                self.send_header(k, v)
            self.end_headers()
            return
        ext = os.path.splitext(path)[1].lower()
        self.reply(200, body, "application/manifest+json" if ext == ".webmanifest" else core.MIME.get(ext, "application/octet-stream"), head)

    def near(self):
        """Only this computer (which is where Tailscale's proxy connects from) and private home addresses."""
        ip = ipaddress.ip_address(self.client_address[0])
        return ip.is_loopback or (CFG["wifi"] and ip.is_private)

    def cookie(self, value, age=34560000):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        return {"Set-Cookie": "beshy=%s; Path=/; Max-Age=%d; HttpOnly; SameSite=Strict%s" % (value, age, secure)}

    def do_HEAD(self):
        self.go(self.get)

    def do_GET(self):
        self.go(self.get)

    def do_POST(self):
        self.go(self.post)

    def go(self, fn):
        try:
            if not self.near():
                self.close_connection = True
                return self.json({"error": "forbidden"}, 403)
            u = urllib.parse.urlparse(self.path)
            fn(urllib.parse.unquote(u.path), dict(urllib.parse.parse_qsl(u.query)))
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except PermissionError as e:
            self.json({"error": str(e)}, 403)
        except Exception as e:
            core.log("phone", self.command, self.path.split("?")[0], traceback.format_exc())
            try:
                self.json({"error": str(e)}, 400)
            except Exception:
                pass

    def get(self, p, q):
        # The app itself holds nothing private, so it loads before pairing.
        if p in ("/", "/sw.js", "/manifest.webmanifest"):
            return self.file(os.path.join(core.WEB, "m", "index.html" if p == "/" else p[1:]))
        m = re.fullmatch(r"/(m|vendor)/([\w\-]+(?:\.[\w\-]+)*\.(?:js|css|png|svg))", p)
        if m or p == "/view.js":
            return self.file(os.path.join(core.WEB, *([m.group(1), m.group(2)] if m else ["view.js"])))
        d = device_for(self.headers.get("Cookie"))
        if p == "/api/me":
            r, extra = {"app": "beshy", "paired": bool(d), "version": core.VERSION}, None
            if d:
                r.update(pc=pc_name(), name=d["name"], push=bool(d.get("push")), vapid=vapid()["pub"], ai=ai_options())
                extra = self.cookie(COOKIE.search(self.headers["Cookie"]).group(1))     # keeps it from expiring while in use
            return self.json(r, extra=extra)
        if not d:
            return self.json({"error": "This phone is not paired.", "unpaired": True}, 401)
        if p == "/api/feed":
            return self.json(feed(q.get("since", "")))
        if p == "/api/events":
            with LOCK:
                return self.json({"events": EVENTS.pop(d["id"], [])})
        m = re.fullmatch(r"/files/([a-z0-9\-]+)/versions/(V\d+)/(model\.glb|thumb\.png)", p)
        if m:
            return self.file(os.path.join(core.version_dir(m.group(1), m.group(2)), m.group(3)),
                             "private, max-age=31536000, immutable" if "t" in q else "")
        m = re.fullmatch(r"/files/([a-z0-9\-]+)/refs/([^/\\]+)", p)
        if m and REF.fullmatch(m.group(2)):
            return self.file(os.path.join(core.asset_dir(m.group(1)), "refs", m.group(2)), "private, max-age=86400")
        return self.json({"error": "not found"}, 404)

    def post(self, p, q):
        d = device_for(self.headers.get("Cookie"))
        n = int(self.headers.get("Content-Length") or 0)
        origin = self.headers.get("Origin")
        if self.headers.get("X-Beshy") != "1" or (origin and urllib.parse.urlparse(origin).netloc != self.headers.get("Host")):
            self.close_connection = True
            return self.json({"error": "forbidden"}, 403)
        if n > (MAX_BODY if d else 4096) or n < 0:
            self.close_connection = True
            return self.json({"error": "That is too large to send."}, 413)
        b = json.loads(self.rfile.read(n).decode("utf8")) if n else {}
        if not isinstance(b, dict):
            raise RuntimeError("bad request")
        if p == "/api/pair/check":
            with LOCK:
                if not offer(secret=str(b.get("secret") or "-")):
                    raise PermissionError("This code has expired. Show a new one on your computer and scan it.")
                return self.json({"code": PAIR["code"], "pc": pc_name()})
        if p == "/api/pair":
            dev, token = pair(b)
            return self.json({"ok": True, "name": dev["name"]}, extra=self.cookie(token))
        if not d:
            return self.json({"error": "This phone is not paired.", "unpaired": True}, 401)
        if p == "/api/unpair":
            desktop_post("/api/phone/remove", {"id": d["id"]})
            return self.json({"ok": True}, extra=self.cookie("", 0))
        if p == "/api/push":
            with LOCK:
                if b.get("endpoint"):
                    if not push_ok(b["endpoint"]):
                        raise RuntimeError("This browser's notification service is not supported.")
                    d["push"] = b["endpoint"]
                else:
                    d.pop("push", None)
                save()
            if b.get("endpoint"):
                notify("Notifications are on", "Beshy will tell you here when a model is ready.", "/#/queue", "test", d["id"])
            return self.json({"ok": True})
        m = re.fullmatch(r"/api/jobs/(\w+)/(cancel|retry)", p)
        if m:
            _FEED["t"] = 0
            core.H.route_post(p, {})
            return self.json({"ok": True})
        if p == "/api/new":
            r = core.H.route_post("/api/assets/sketch", clean_new(b))
            _FEED["t"] = 0
            return self.json({"job": r["job"]["id"], "asset": r["asset"]})
        m = re.fullmatch(r"/api/assets/([a-z0-9\-]+)/(update|revise|refs|refs/delete)", p)
        if m:
            aid = m.group(1)
            if not os.path.isdir(core.asset_dir(aid)):
                raise RuntimeError("That model is no longer in the library.")
            _FEED["t"] = 0
            if m.group(2) == "update":
                core.H.route_post(p, {k: str(b[k]) for k in ("seen", "approved") if k in b})
                return self.json({"ok": True})
            if m.group(2) == "refs":
                if len((core.load_asset(aid) or {}).get("refs") or []) >= MAX_REFS:
                    raise RuntimeError("This model already has %d pictures. Remove one first." % MAX_REFS)
                a = core.H.route_post(p, {"image": picture(b.get("image")), "sketch": bool(b.get("sketch"))})["asset"]
                return self.json({"refs": a["refs"]})
            if m.group(2) == "refs/delete":
                if not REF.fullmatch(str(b.get("name") or "")):
                    raise RuntimeError("no such picture")
                return self.json({"refs": core.H.route_post(p, {"name": b["name"]})["asset"]["refs"]})
            job = core.H.route_post(p, clean_revision(aid, b))["job"]
            return self.json({"job": job["id"], "version": job["version"]})
        return self.json({"error": "not found"}, 404)
