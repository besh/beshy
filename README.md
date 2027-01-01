# Beshy

**Website:** https://besh.github.io/beshy/

Draw on a 3D model, say what is wrong, and let an AI agent revise it in Blender.
Beshy runs on your computer, uses Blender under the hood, and uses the AI subscriptions
you are already signed in to (Claude via Claude Code, OpenAI via Codex). No API keys.

![Sketch a model](docs/sketch.png)
![The agent building it in Blender](docs/building.png)
![Mark what you want changed](docs/revise.png)
![The revised version](docs/revised.png)
![Variations of a model, side by side](docs/variations.png)
![Set check: which models do not match the rest](docs/set-check.png)
![Retopology tab](docs/retopology.png)
![UV tab](docs/uv.png)

## Install

**Windows.** Download **[Beshy-Setup.exe](https://github.com/besh/beshy/releases/latest/download/Beshy-Setup.exe)** and run it.
It installs for your user only (no admin needed), adds Start menu and desktop shortcuts, and offers to
install Blender if it is missing. Your library is kept in `Documents\Beshy`, so updating or removing
Beshy never touches your models. The installer is not code-signed, so Windows SmartScreen may ask you
to confirm: choose **More info**, then **Run anyway**.

**Mac.** Download **[Beshy.dmg](https://github.com/besh/beshy/releases/latest/download/Beshy.dmg)**, open it and drag Beshy into Applications. Blender has to be in
Applications too. The app is not notarized by Apple, so the first time macOS refuses to open it: go to **System Settings >
Privacy & Security**, scroll down and press **Open Anyway**. Your library is kept in `~/Beshy`.

To run from source instead, clone this repo and double-click `Beshy.vbs` (Windows) or run `sh start.sh` (Mac). The library is
then `workspace` beside the code. `install-shortcut.ps1` makes Windows shortcuts, `installer\build.ps1` rebuilds the Windows
installer with Inno Setup 6, and `installer/build-mac.sh` builds the Mac app and disk image.

Needs: Windows 10/11 or macOS 11+, Blender 4.2+, Edge or Chrome (a Mac can also use Safari), and at least one of
Claude Code or Codex installed and signed in, for the AI features. Viewing, comparing and marking up models works without one.

### Updates

Once a day Beshy asks GitHub whether a newer release exists (Settings, Updates turns this off). When there is one, a button
appears at the top: it shows what changed, and one click downloads it, checks its SHA-256, waits for running AI jobs, installs it
and brings Beshy back. If the new version does not start, the old one is put back. Your library is never touched. A copy run from
this repository pulls the newest `main` instead, and refuses when you have changes of your own. Versions before 0.10.0 can't do
this yet, so install 0.10.0 by hand once. On a Mac, the first update may ask for permission under Privacy & Security, App Management.

## Triangle budgets and performance

In **Settings**, set **Triangle budget per model** to a number such as `1000`. Leave it blank for no limit.
**New** lets you override it for one model or a whole list. Enter `0` there to skip the limit for that build.
The default also applies to variations and sets the starting target in **Retopology**.

Beshy asks the AI to build within the budget, then checks the geometry after modifiers. If a new build or
variation is over budget, Beshy adds removable Decimate modifiers to eligible meshes. The version summary
reports the result. Rigged meshes, shape keys and very small parts can keep a model above budget.
Check the silhouette and UVs after large reductions. Remove the modifiers in Blender to recover the original detail.
Imports and existing versions stay unchanged.

**Work in the background** runs one AI job at a time and requests at most four Blender worker threads.
Jobs already running can finish. **Prefer GPU for texture baking** gives the texture agent a Cycles GPU
setup command with CPU fallback. The viewport uses WebGL and previews use Eevee or Workbench.
Model construction and mesh reduction still use the CPU.

## How it works

- **Import** a `.blend`, `.glb`, `.gltf`, `.fbx`, `.obj`, `.stl` or `.ply`. Beshy copies it into
  its library as version V01; your original file is never modified.
- **Review**: orbit the model, switch Lit / Clay / Wire / Unlit / Matcap / Normals, then draw on it with the
  tools on the left edge of the viewport (pen, circle, arrow, box, text, face paint, 3D pin).
  Each mark becomes a numbered note. Notes remember the camera they were drawn from.
  Ctrl+Z / Ctrl+Y undo and redo.
- **Suggest notes** has the AI look at the model first and propose pinned notes you can keep,
  edit or delete.
- **Generate revision** sends the marked-up screenshots, notes, reference art and the
  `.blend` to the AI agent. It edits the model in headless Blender, renders its own
  check views (shown live in the job card), and the result appears as the next version.
- Under the send button, pick the **subscription, model and effort for this send** without touching
  your defaults, and ask for **2 or 3 takes**: separate agents work the same brief in parallel and
  each lands as its own version. Up to four AI jobs run at once, across any assets.
- A failed or cancelled job has **Retry**; any AI-made version can be **run again** from its menu
  to get another result from the same brief.
- Rigged models show an **Animation** picker in the viewport to play their clips.
- Press **?** for the keyboard shortcuts.
- **Kind of pass** (Review tab): fix only what you marked, **Refine** an early version to the next level
  of detail, or **Polish** edges, shading and materials without changing shapes.
- **Sketch views**: besides the free sketch you can draw flat Front, Side, Back and Top views; the AI
  builds to match each one.
- **Prepare for a game engine** (Retopology tab): **Make game-ready** stands the model on the ground at
  the origin, applies transforms, tidies names and drops empty material slots. **Parts** splits a model
  into separate objects by material instantly, or into named real-world parts with AI. FBX export has
  Unreal and Unity presets.
- **Rig** tab: ask for a skeleton (humanoid, four-legged or prop; plain, Unreal or Unity bone names)
  and animation clips (Idle, Walk, Run, Jump, Wave). Bones are drawn over the model and clips play in the viewport.
- **Mesh health** (in the Retopology tab) checks for stray geometry, flipped faces, duplicate vertices,
  unapplied scale and missing UVs without any AI, and can fix what is safe to fix as a new version.
- **Run on several assets** sends the current tab's task to many assets; four agents work at a time, the rest queue.
- **Hand this to my own agent** writes the brief, marked-up screenshots and model to `workspace/handoff/`
  and copies a prompt for an agent elsewhere (a T3 thread, a terminal). That agent registers its result
  back as the next version. `AGENTS.md` documents the local API for agents.
- **Retopology** tab: wireframe view and triangle counts; ask for a triangle target, clean
  quads or a game-ready pass, optionally keeping UVs and textures working.
- **UV** tab: checker view and the UV layout; ask for an unwrap or repack.
- **Texture** tab: lists the image maps; bake the current look into textures or ask for a
  new paint job.
- **Versions** keep every step. Compare any two by dragging a handle between them,
  from any angle, or as an overlay.
  Click a version's menu to export it, open it, reload it after hand edits, or delete it.
- **Projects** (the picker above the asset list) group assets. Point a new project at a folder and Beshy
  imports every model file under it, keeping the sub-folders; **Sync** later brings in new files and adds
  a version for any file that changed on disk.
- **Project art direction** (picker, *Project settings and art direction...*): a written style guide and up to
  eight style images that are added to every AI brief for assets in that project, so all its models stay in one style.
- **Token use**: every version shows the tokens its AI run used, with a total for the asset and what your past runs with the chosen
  model usually take. Claude runs also show the cost at API list prices; a subscription is not billed that amount.
- **Status markers** on each asset show where it is in the loop: AI working, handed to an outside agent,
  new version to review, notes written but not sent, or approved (the tick on the row). The chips above
  the search filter the list to one status.
- **Shots** save camera positions so every version can be judged from the same angle.
- **Reference**: drop or paste concept art. The AI sees it, and you can overlay it on the viewport.
- **New** (was Sketch): start a model from a description, concept art, a sketch, or any mix; set corner roundness, detail and palette,
  and get a first version built from nothing, as one welded, watertight mesh with a material slot per colour.
- **Match the style of** (New page, or **New from this** while viewing a model): search for and pick up to three of your models and the
  new one is built as a different object from the same set, taking its proportions, edges, materials and detail level from them.
- **Variations** (top bar) makes up to six takes on a model, from *same thing, new details* to *same family, new design*. Lock what must stay
  (size, colours, silhouette, part layout, or anything you type). They come back side by side as quick roughs: **Finish** the good ones,
  **Keep** them as their own models, make one the original's next version, or combine them in words ("the body from 2 with the handle from 4").
- **In context** (the person button above the viewport) shows the model next to a 1.75 m person, in a room, and beside your other models.
  Small things are put on a table. None of it becomes part of the model, but your marked-up pictures show it, so "too big next to the crate" makes sense to the AI.
- **A list of models** (New page): paste a list such as `Crate, 60 cm: wooden, with iron corners`, one per line, set the style once and queue them all.
  Beshy can build the first one first and match the rest to it.
- **Set check** (the shield next to the project picker) compares the models of a project: triangle counts, wrong units, colours nothing else uses, missing UVs,
  too many materials, models that float or sit off their origin. Each finding has a fix button. This part uses no AI and takes seconds. **Ask the AI to look** adds one
  run that judges real-world size, style, level of detail and finish.
- **Export** writes FBX, GLB, OBJ, STL, a `.blend` or a turntable MP4 to any folder, optionally with LOD files at 50%, 25% and 12%.
- **Turntable** (R, or the spin button) orbits the model in the viewport.
- **Open in Blender** opens the selected version's `.blend` for hand edits. Beshy reloads the
  version when you come back to its window.
- Drag a model file onto the window to import it.

## On your phone or tablet

![Beshy on a phone: review, compare, mark up](docs/phone.png)

![Beshy on a tablet: drawing the front view of a new model](docs/tablet.png)

Set it up the first time Beshy starts, or any time with the phone button (top right), to review, compare, approve and send notes from a phone. The computer does the work,
so it has to be on. You can also draw: start a new model from sketches (front, side, back and top views), concept art or a description, add photos and sketches
to an existing model, and draw on top of a picture. A tablet held sideways gets a bigger layout with more controls, and a pencil works with pressure:
the pencil draws while fingers zoom the paper or turn the model. Nothing outside the computer can reach Beshy until you turn **Phone access** on.

1. **Tailscale** (recommended): install [Tailscale](https://tailscale.com/download) on the computer and the phone, sign in to
   both with the same account, then press **Connect**. The phone gets a private https address that works anywhere.
   **Home Wi-Fi** works without it, but only at home, unencrypted and without notifications.
2. Press **Pair a phone** and scan the code with the phone's camera. On an iPhone, add the page to the Home Screen first
   and pair from there by typing the number; notifications only work that way.

A phone is a separate, much smaller door: it can look at models, approve, send notes, add or remove concept art, start new models, and stop or retry jobs.
It cannot browse the computer, change settings, import, export or delete models. Still, notes start an AI agent that has full access to the computer, so
pair only phones you trust, and remove a lost one from the same dialog. Tailscale carries the traffic; Beshy never turns on
Funnel, which would make the address public. Notifications pass through Apple, Google or Microsoft as an empty
"something happened"; the phone then asks your computer what it was.

## Settings

The gear (top right) shows what was detected on this computer. Choose the default subscription,
each subscription's default model and effort, and optional per-task overrides
(revise, sketch, variations, retopology, UV, texture, suggest notes, set check). **Scan again** picks up a subscription
you install or sign in to later.

## Layout

    server/beshy_server.py   local web server + job runner (stdlib only, runs on Blender's Python)
    server/beshy_sets.py     variations and the set check
    server/beshy_phone.py    the separate, restricted server that paired phones use (off by default)
    server/beshy_os.py       everything that differs between Windows and macOS
    tools/beshy_blender.py   Blender worker: import, export, render, inspect
    web/                     the UI (three.js viewport); web/m is the phone app
    tests/smoke.py           end-to-end check with a stand-in AI, for both systems
    workspace/               your library, settings and logs (not in git)
      assets/<asset>/versions/V01/model.blend, model.glb, thumb.png, BRIEF.md, SUMMARY.md ...

The server listens on 127.0.0.1:47810 only and quits a couple of minutes after the window
closes (it waits for running jobs). With phone access on it keeps running, and phones connect to
a second server on port 47820.

**Agents run with permission prompts off** (Claude: `bypassPermissions`; Codex: approvals and
sandbox bypassed) so they can drive Blender unattended. They are started in the version folder
they are editing, but nothing stops them reaching the rest of the disk.
