#!/bin/sh
# Builds dist/Beshy.app and dist/Beshy.dmg. Run on a Mac with the Xcode command line tools.
set -e
cd "$(dirname "$0")/.."
version=$(tr -d '[:space:]' < VERSION)
app=dist/Beshy.app
rm -rf "$app" dist/dmg dist/Beshy.dmg dist/Beshy.iconset
res=$app/Contents/Resources
mkdir -p "$app/Contents/MacOS" "$res/beshy/server" "$res/beshy/tools"

clang -O2 -Wall -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -o "$app/Contents/MacOS/Beshy" installer/launcher.c
cp start.sh VERSION LICENSE README.md AGENTS.md "$res/beshy/"
cp server/*.py "$res/beshy/server/"
cp tools/beshy_blender.py "$res/beshy/tools/"
cp -R web "$res/beshy/web"
chmod +x "$res/beshy/start.sh"

mkdir -p dist/Beshy.iconset
for s in 16 32 128 256 512; do
  sips -z $s $s tools/icon/mac-1024.png --out dist/Beshy.iconset/icon_${s}x$s.png >/dev/null
  sips -z $((s * 2)) $((s * 2)) tools/icon/mac-1024.png --out dist/Beshy.iconset/icon_${s}x$s@2x.png >/dev/null
done
iconutil -c icns -o "$res/Beshy.icns" dist/Beshy.iconset
rm -rf dist/Beshy.iconset

cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>io.github.besh.beshy</string>
  <key>CFBundleName</key><string>Beshy</string>
  <key>CFBundleDisplayName</key><string>Beshy</string>
  <key>CFBundleExecutable</key><string>Beshy</string>
  <key>CFBundleIconFile</key><string>Beshy</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSDesktopFolderUsageDescription</key><string>To import models from, and export them to, your Desktop.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>To import models from, and export them to, your Documents.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>To import models from, and export them to, your Downloads.</string>
  <key>NSRemovableVolumesUsageDescription</key><string>To import models from, and export them to, this disk.</string>
</dict></plist>
P
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"        # ad hoc: enough to run, not notarized
codesign --verify --strict "$app"

mkdir dist/dmg
cp -R "$app" dist/dmg/
ln -s /Applications dist/dmg/Applications
hdiutil create -quiet -volname Beshy -srcfolder dist/dmg -ov -format UDZO dist/Beshy.dmg
rm -rf dist/dmg
ls -la dist
