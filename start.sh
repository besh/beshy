#!/bin/sh
# Starts the Beshy server on Blender's bundled Python and opens the app window (macOS).
#   start.sh               open Beshy
#   start.sh --background  start it without a window
root=$(cd "$(dirname "$0")" && pwd)
bg=
[ "$1" = --background ] && bg=1

say() {   # message, button that opens a page, page
  if [ -n "$2" ]; then
    r=$(/usr/bin/osascript -e 'on run a' -e 'button returned of (display dialog (item 1 of a) with title "Beshy" buttons {"Close", item 2 of a} default button 2)' -e 'end run' "$1" "$2" 2>/dev/null)
    [ "$r" = "$2" ] && /usr/bin/open "$3"
  else
    /usr/bin/osascript -e 'on run a' -e 'display dialog (item 1 of a) with title "Beshy" buttons {"OK"} default button 1' -e 'end run' "$1" >/dev/null 2>&1
  fi
}

# An app opened straight from the disk image or the Downloads folder runs from a temporary read-only place.
case "$root" in
  /Volumes/*Beshy.app/*|*/AppTranslocation/*)
    say "Drag Beshy into your Applications folder first, then open it from there."
    exit 1 ;;
esac

# The app keeps its library in ~/Beshy; a copy run from its folder keeps it beside the code.
case "$root" in
  *.app/Contents/Resources/*) : "${BESHY_WORKSPACE:=$HOME/Beshy}"; export BESHY_WORKSPACE ;;
esac
work=${BESHY_WORKSPACE:-$root/workspace}
mkdir -p "$work" || exit 1
export PYTHONDONTWRITEBYTECODE=1    # never write into the signed app

python_in() {   # Blender.app -> its Python
  for p in "$1"/Contents/Resources/*/python/bin/python3*; do
    case "$p" in *-config) continue ;; esac
    [ -x "$p" ] && { echo "$p"; return; }
  done
}

py=
chosen=$(sed -n 's/^ *"blender": *"\(.*\.app\)\/Contents\/MacOS\/.*/\1/p' "$work/settings.json" 2>/dev/null | head -1)
[ -n "$chosen" ] && py=$(python_in "$chosen")
if [ -z "$py" ]; then
  for app in /Applications/Blender.app "$HOME/Applications/Blender.app" /Applications/Blender*.app /Applications/Blender*/Blender*.app "$HOME"/Applications/Blender*.app \
             "$HOME/Library/Application Support/Steam/steamapps/common/Blender/Blender.app"; do
    [ -d "$app" ] && py=$(python_in "$app")
    [ -n "$py" ] && break
  done
fi
if [ -z "$py" ]; then
  say "Beshy does its 3D work in Blender, and Blender was not found. It is free: get version 4.2 or newer, drag it into Applications, open it once, then open Beshy again." "Get Blender" "https://www.blender.org/download/"
  exit 1
fi

set -- "$root/server/beshy_server.py"
[ -n "$bg" ] && set -- "$@" --no-window
cd "$root" || exit 1
nohup "$py" "$@" </dev/null >"$work/start.log" 2>&1 &
pid=$!
sleep 2
# Still running, or finished cleanly because another Beshy was already open: fine.
if ! kill -0 $pid 2>/dev/null; then
  wait $pid || say "Beshy could not start. If you have not opened Blender yet, open it once and try again. Details are in $work/start.log"
fi
exit 0
