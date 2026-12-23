"""Everything that differs between Windows and macOS, so the rest of Beshy does not have to care.

Nothing here knows about assets, jobs or the web server."""
import glob, os, plistlib, re, shlex, shutil, signal, socket, subprocess, sys, tempfile, threading, time

MAC = sys.platform == "darwin"
WIN = os.name == "nt"
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)
HOME = os.path.expanduser("~")

# For Popen of an AI agent: on macOS it leads its own group, so stopping it does not depend on Beshy's own process group.
AGENT_POPEN = {"creationflags": NOWIN} if WIN else {"start_new_session": True}
DETACHED = {"creationflags": getattr(subprocess, "DETACHED_PROCESS", 0)} if WIN else {"start_new_session": True}


def quiet(cmd, timeout=10):
    """Output of a small system command, "" when it fails."""
    try:
        return subprocess.run(cmd, capture_output=True, text=True, encoding="utf8", errors="replace", timeout=timeout,
                              stdin=subprocess.DEVNULL, creationflags=NOWIN).stdout.strip()
    except Exception:
        return ""


# ------------------------------------------------------------------ PATH
def _add_path(dirs):
    have = [p for p in os.environ.get("PATH", "").split(os.pathsep) if p]
    os.environ["PATH"] = os.pathsep.join(have + [d for d in dirs if d and d not in have and os.path.isdir(d)])


def add_usual_paths():
    """A Mac app started from Finder gets a bare PATH, without the places Claude Code, Codex and Node are installed to."""
    if WIN:
        return
    node = sorted(glob.glob(HOME + "/.nvm/versions/node/*/bin"), key=lambda p: [int(x) for x in re.findall(r"\d+", p.split("/node/")[1])], reverse=True)
    _add_path([HOME + "/.local/bin", HOME + "/.claude/local", "/opt/homebrew/bin", "/usr/local/bin", HOME + "/.npm-global/bin",
               HOME + "/.bun/bin", HOME + "/.volta/bin"] + node[:1] + ["/usr/bin", "/bin", "/usr/sbin", "/sbin"])


_asked_shell = []
SIGN_IN_AT = ("CLAUDE_CONFIG_DIR", "CODEX_HOME")


def add_shell_path():
    """Asks the user's own shell, once, for its PATH, for tools installed somewhere unusual, and for where they keep their sign-in."""
    if WIN or _asked_shell:
        return
    _asked_shell.append(1)
    try:
        p = subprocess.run([os.environ.get("SHELL") or "/bin/zsh", "-ilc", 'printf "\\n@@%s@@%s@@%s@@\\n" "$PATH" "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"'], capture_output=True, text=True,
                           errors="replace", timeout=8, stdin=subprocess.DEVNULL, start_new_session=True)
        m = re.search(r"@@(.+?)@@(.*?)@@(.*?)@@", p.stdout)
        if m:
            _add_path(m.group(1).split(":"))
            for k, v in zip(SIGN_IN_AT, m.groups()[1:]):
                if v:
                    os.environ.setdefault(k, v)
    except Exception:
        pass


# ------------------------------------------------------------------ finding programs
def as_blender(path):
    """The Blender program for what the user pasted. On a Mac that is usually Blender.app, a folder."""
    path = os.path.expanduser((path or "").strip().strip('"'))
    if MAC and path.rstrip("/").endswith(".app"):
        return os.path.join(path.rstrip("/"), "Contents", "MacOS", "Blender")
    return path


def blender_candidates():
    if MAC:
        apps = []
        for base in ("/Applications", HOME + "/Applications"):
            for pat in ("Blender*.app", "Blender*/Blender*.app"):
                apps += sorted(glob.glob(os.path.join(base, pat)), reverse=True)
        # The plain "Blender.app" is the one the user normally opens: before "Blender 5.app" and other extra copies.
        apps.sort(key=lambda p: os.path.basename(p) != "Blender.app")
        apps.append(HOME + "/Library/Application Support/Steam/steamapps/common/Blender/Blender.app")
        return [os.path.join(a, "Contents", "MacOS", "Blender") for a in apps] + [shutil.which("blender") or ""]
    out = [shutil.which("blender") or ""]
    x86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    for base in (os.environ.get("ProgramFiles", r"C:\Program Files"), x86):
        out += sorted(glob.glob(os.path.join(base, "Blender Foundation", "Blender*", "blender.exe")), reverse=True)
    return out + [os.path.join(x86, "Steam", "steamapps", "common", "Blender", "blender.exe")]


CLAUDE_AT = (["~/.local/bin/claude.exe", "%APPDATA%/npm/claude.cmd"] if WIN else
             ["~/.local/bin/claude", "~/.claude/local/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude"])
CODEX_AT = (["%LOCALAPPDATA%/Programs/OpenAI/Codex/bin/codex.exe", "%APPDATA%/npm/codex.cmd"] if WIN else
            ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", "/Applications/Codex.app/Contents/Resources/codex",
             "~/Applications/Codex.app/Contents/Resources/codex"])


# ------------------------------------------------------------------ processes
def _descendants(pid):
    kids = {}
    for line in quiet(["/bin/ps", "-axo", "pid=,ppid="]).splitlines():
        a = line.split()
        if len(a) == 2:
            kids.setdefault(int(a[1]), []).append(int(a[0]))
    out, todo = [], [pid]
    while todo:
        for k in kids.get(todo.pop(), []):
            out.append(k)
            todo.append(k)
    return out


def _signal(pids, sig):
    for p in pids:
        try:
            os.kill(p, sig)
        except OSError:
            pass


def kill_tree(proc):
    """Stops a program and everything it started. An agent puts its shell commands in sessions of their own, so on macOS
    the whole tree is listed first instead of relying on the process group."""
    try:
        if WIN:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=NOWIN)
            return
        pids = [proc.pid] + _descendants(proc.pid)
        _signal(pids, signal.SIGTERM)
        for _ in range(20):
            if proc.poll() is not None:
                break
            time.sleep(0.1)
        _signal(pids[1:], signal.SIGKILL)       # the first one has been waited for, or is killed below
    except Exception:
        pass
    if proc.poll() is None:
        try:
            proc.kill()
        except Exception:
            pass


# ------------------------------------------------------------------ files and windows
def browse_roots():
    """The first page of the file browser."""
    if WIN:
        import string
        return [{"name": d, "path": d} for d in (c + ":\\" for c in string.ascii_uppercase) if os.path.exists(d)] + [{"name": "Home", "path": HOME}]
    out = [{"name": "Home", "path": HOME}] + [{"name": n, "path": os.path.join(HOME, n)} for n in ("Desktop", "Documents", "Downloads")]
    try:
        out += [{"name": e.name, "path": e.path} for e in os.scandir("/Volumes") if e.is_dir()]     # disks, including the Mac's own
    except OSError:
        pass
    return out


def reveal(path):
    subprocess.Popen(["/usr/bin/open", "-R", path] if MAC else ["explorer", "/select,", path])


def sign_in(exe, args, env):
    """Runs an AI tool's own sign-in in a terminal window the user can see and type in."""
    if WIN:
        subprocess.Popen(["cmd", "/c", "start", "Beshy sign-in", "cmd", "/k", exe] + args, env=env)
        return
    # Terminal runs a .command file without asking for permission to control it. It starts a fresh shell, so the PATH goes along.
    path = os.path.join(tempfile.mkdtemp(prefix="beshy-"), "Beshy sign-in.command")
    keep = "".join("export %s=%s\n" % (k, shlex.quote(env[k])) for k in ("PATH",) + SIGN_IN_AT if env.get(k))
    with open(path, "w", encoding="utf8") as f:
        f.write("#!/bin/sh\n%scd\nclear\nif %s; then\n  printf '\\nDone. Close this window and go back to Beshy.\\n'\n"
                "else\n  printf '\\nThe sign-in did not finish. Go back to Beshy to try again.\\n'\nfi\n" % (keep, shlex.join([exe] + args)))
    os.chmod(path, 0o700)
    p = subprocess.run(["/usr/bin/open", "-a", "Terminal", path], capture_output=True, text=True, errors="replace", timeout=30)
    if p.returncode:
        raise RuntimeError("Terminal could not be opened: " + p.stderr.strip()[:200])


def _browser():
    if MAC:
        for name in ("Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"):
            for base in ("/Applications", HOME + "/Applications"):
                p = os.path.join(base, name + ".app")
                if os.path.isdir(p):
                    return p
        return ""
    for c in (r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe", r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
              r"%ProgramFiles%\Google\Chrome\Application\chrome.exe", r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"):
        p = os.path.expandvars(c)
        if os.path.isfile(p):
            return p
    return ""


def open_window(url):
    """Beshy's window: a browser window without tabs when Chrome or Edge is there, else a tab in the default browser."""
    b, args = _browser(), ["--app=" + url, "--window-size=1680,1000"]
    if b and MAC:
        # -n hands the arguments to a browser that is already open, too.
        p = subprocess.Popen(["/usr/bin/open", "-na", b, "--args"] + args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            if p.wait(5) == 0:
                return
        except subprocess.TimeoutExpired:
            return      # macOS is asking the user about a browser that was never opened before
    elif b:
        subprocess.Popen([b] + args, creationflags=NOWIN)
        return
    if MAC:
        subprocess.Popen(["/usr/bin/open", url])
        return
    import webbrowser
    webbrowser.open(url)


# ------------------------------------------------------------------ this computer
_name = []


def computer_name():
    if not _name:
        _name.append(os.environ.get("COMPUTERNAME") or (quiet(["/usr/sbin/scutil", "--get", "ComputerName"]) if MAC else "")
                     or socket.gethostname() or "your computer")
    return _name[0]


def hold_awake(wanted):
    """Blocks, holding off sleep while wanted() is true. The screen may still turn off."""
    if MAC:
        p = subprocess.Popen(["/usr/bin/caffeinate", "-i", "-w", str(os.getpid())])
        try:
            while wanted():
                time.sleep(5)
        finally:
            p.terminate()
            p.wait()
    elif WIN:
        import ctypes
        while wanted():
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)     # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
            time.sleep(20)
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)


RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
AGENT_LABEL = "io.github.besh.beshy"


def startup(root, on=None):
    """Reads, or sets, whether Beshy starts quietly when the user signs in."""
    if MAC:
        path = os.path.join(HOME, "Library", "LaunchAgents", AGENT_LABEL + ".plist")
        want = {"Label": AGENT_LABEL, "ProgramArguments": ["/bin/sh", os.path.join(root, "start.sh"), "--background"],
                "RunAtLoad": True, "AbandonProcessGroup": True}      # start.sh ends once the server is up; leave the server running
        try:
            if on is True:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "wb") as f:
                    plistlib.dump(want, f)
            elif on is False and os.path.exists(path):
                os.remove(path)
            with open(path, "rb") as f:
                return plistlib.load(f) == want
        except (OSError, ValueError):
            return False
    if not WIN:
        return False
    import winreg
    cmd = 'wscript.exe "%s" --background' % os.path.join(root, "Beshy.vbs")
    try:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            if on is True:
                winreg.SetValueEx(k, "Beshy", 0, winreg.REG_SZ, cmd)
            elif on is False:
                try:
                    winreg.DeleteValue(k, "Beshy")
                except OSError:
                    pass
            try:
                return winreg.QueryValueEx(k, "Beshy")[0] == cmd
            except OSError:
                return False
    except OSError:
        return False


def tls_context():
    """The system's certificates plus the ones Blender ships with. Windows only fetches a root the first time one of its own
    programs needs it, so Apple's push service can be unknown to it, and Blender's Python on macOS does not know the system's."""
    import ssl
    c = ssl.create_default_context()
    try:
        import certifi
        c.load_verify_locations(certifi.where())
    except Exception:
        pass
    if MAC and os.path.isfile("/etc/ssl/cert.pem"):
        c.load_verify_locations("/etc/ssl/cert.pem")
    return c


# ------------------------------------------------------------------ Tailscale
def tailscale():
    """The Tailscale command line program, "" when it is not installed."""
    if WIN:
        c = [os.path.expandvars(r"%ProgramFiles%\Tailscale\tailscale.exe")]
    else:       # the app itself is also the command line program
        c = ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", shutil.which("tailscale") or ""]
    return next((p for p in c if p and os.path.isfile(p)), "")


def tailscale_env():
    return dict(os.environ, TAILSCALE_BE_CLI="1") if MAC else None


def tailscale_open():
    """Opens Tailscale's own window or menu, for signing in. False when there is none."""
    if MAC:
        return os.path.isdir("/Applications/Tailscale.app") and subprocess.run(["/usr/bin/open", "-a", "Tailscale"], capture_output=True).returncode == 0
    gui = os.path.join(os.path.dirname(tailscale()), "tailscale-ipn.exe") if tailscale() else ""
    if not os.path.isfile(gui):
        return False
    subprocess.Popen([gui], close_fds=True, **DETACHED)
    return True
