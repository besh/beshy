# Beshy for agents

Beshy is a local 3D model review tool (Blender under the hood). This file is for AI agents working in
other projects (T3 threads, terminals) that need to pick models up from Beshy or hand models to it.

## Where things are

`<workspace>` is `Documents\Beshy` for an installed copy (`~/Beshy` on a Mac), or `workspace\` beside the code when run from
source. `GET /api/ping` returns the exact path in `workspace`.

    <workspace>\assets\<asset-id>\asset.json                 name, folder, source, saved views
    <workspace>\assets\<asset-id>\versions\V01\model.blend   the model (source of truth for that version)
                                                    \model.glb     viewport copy (not full quality)
                                                    \meta.json     kind, base version, summary, stats, model used
                                                    \review.json   the artist's notes on that version
    <workspace>\handoff\<asset>_<version>_<time>\BRIEF.md   a review handed to an outside agent

The highest-numbered version is the newest. Never edit files under `versions/`; hand results back as a new version.

## Local API (only while Beshy is open)

`http://127.0.0.1:47810`. Every POST needs the headers `X-Beshy: 1` and `Content-Type: application/json`.

| Call | What it does |
|---|---|
| `GET /api/assets` | Every asset with its versions (id, kind, summary, stats). |
| `POST /api/assets/import` `{"path", "name", "folder"}` | Add a model file as a new asset (V01) for the artist to review. |
| `POST /api/projects` `{"name", "root", "exts"}` | Create a project and import every model file under `root` (`exts: [".blend"]` limits the types). `POST /api/projects/<id>/sync` `{}` re-scans it. Progress is in `scan` of `GET /api/assets`. |
| `POST /api/assets/<id>/versions/add` `{"path", "base", "by", "summary"}` | Register a model file as the next version of an asset. Use this to return work. |
| `POST /api/assets/<id>/versions/<V>/export` `{"format", "dir", "name", "overwrite", "lods"}` | Write `fbx`, `glb`, `obj`, `stl`, `blend` or a turntable `mp4` into a folder. `lods: [50, 25, 12]` adds `_LOD1..3` files. |
| `POST /api/assets/<id>/versions/<V>/check` `{}` | Mesh health report (stray geometry, flipped faces, duplicates, missing UVs). |
| `GET /api/setcheck?project=<id>&folder=<name>&budget=<triangles>` | Compares the newest version of every model in a project (all are optional). `models[]` holds `facts` (size, triangles, materials, colours, UVs, ground offset) and `issues` (`key`, `level`, `text`, `fix`). No AI, no Blender. Run it after adding models. |
| `POST /api/assets/sketch` `{"name", "prompt", "height", "folder", "project", "like"}` | Have Beshy's own AI build a new model. `height` is in cm, `like` is up to three `{"asset", "version"}` to match the style of. Uses the artist's subscription, so ask first. |

Assets with a `vary` record whose `kept` is false are variations the artist is still choosing from. Leave them alone.

Model files can be `.blend`, `.glb`, `.gltf`, `.fbx`, `.obj`, `.stl` or `.ply`. Use forward slashes in JSON paths.

## Approved models ("ready to go")

When the artist approves a model in Beshy it becomes ready to pick up. This is the list to check before bringing art into a project.

| Call | What it does |
|---|---|
| `GET /api/ready` | Approved assets not picked up yet: `id`, `name`, `project`, `folder`, `source` (the file it was imported from), `version`, `blend`, `glb`, `summary`, plus the `export` and `markDelivered` calls for it. `?project=<id>` limits it to one project; `?all=1` also lists ones already picked up. |
| `POST /api/assets/<id>/delivered` `{"version", "by", "path"}` | Report that you brought that approved version into your project. `path` is where you put it. Beshy then shows it as picked up and drops it from `/api/ready`. |

If Beshy is closed, `<workspace>\ready.json` holds the same list as of the last change (entries with `"delivered": null` are waiting).
Only take the approved `version`; a newer, unapproved version may exist. If you overwrite the asset's `source` file with the approved model,
pass that same path as `path` so a later project Sync does not re-import it as a new version.

## The two usual flows

**Pick a model up for the game.** `GET /api/assets`, find the asset, take its newest version and call `export`
into the project's art folder. If Beshy is not running, copy that version's `model.blend` instead.

**Send a model for review and get notes back.** `import` it (or `versions/add` if the asset already exists) and
tell the artist it is in Beshy. They mark it up and press "Hand this to my own agent", which writes a `handoff` folder
and gives them a prompt to paste to you. Its `BRIEF.md` holds their notes, the marked-up screenshots and how to
register your result.
