# Beshy

Draw on a 3D model, say what is wrong, and let an AI agent revise it in Blender.
Beshy runs on your PC, uses Blender under the hood, and uses the AI subscriptions
you are already signed in to (Claude via Claude Code, OpenAI via Codex). No API keys.

## Start

Double-click **Beshy** on the desktop (or `Beshy.vbs` in this folder).
Run `install-shortcut.ps1` once to (re)create the desktop and Start menu shortcuts.

Needs: Windows, Blender 4.2+ (tested on 4.5), Edge or Chrome, and at least one of
Claude Code or Codex installed and signed in.

## How it works

- **Import** a `.blend`, `.glb`, `.gltf`, `.fbx`, `.obj`, `.stl` or `.ply`. Beshy copies it into
  its library as version V01; your original file is never modified.
- **Review**: orbit the model, switch Lit / Clay / Wire / Unlit, then draw on it with the
  tools on the left edge of the viewport (pen, circle, arrow, box, text, face paint).
  Each mark becomes a numbered note. Notes remember the camera they were drawn from.
- **Generate revision** sends the marked-up screenshots, notes, reference art and the
  `.blend` to the AI agent. It edits the model in headless Blender, renders its own
  check views, and the result appears as the next version.
- **Versions** keep every step. Compare overlays any two versions from the same camera.
- **Sketch**: draw or load a sketch, describe it, and get a first version built from nothing.
- **Open in Blender** opens the selected version's `.blend` for hand edits.

## Settings

The gear (top right) shows what was detected on this PC. Choose the default subscription,
each subscription's default model and effort, and optional per-task overrides
(revising from notes vs. building from a sketch). **Scan again** picks up a subscription
you install or sign in to later.

## Layout

    server/beshy_server.py   local web server + job runner (stdlib only, runs on Blender's Python)
    tools/beshy_blender.py   Blender worker: import, export, render, inspect
    web/                     the UI (three.js viewport)
    workspace/               your library, settings and logs (not in git)
      assets/<asset>/versions/V01/model.blend, model.glb, thumb.png, BRIEF.md, SUMMARY.md ...

The server listens on 127.0.0.1:47810 only and quits a couple of minutes after the window
closes (it waits for running jobs). Agents run with full access, working in the
version folder they are editing.
