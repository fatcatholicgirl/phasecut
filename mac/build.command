#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
python3 pack.py
app=dist/Phasecut.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp mac/Info.plist "$app/Contents/"
cp mac/Phasecut.icns dist/Phasecut.html "$app/Contents/Resources/"
minimum=$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' mac/Info.plist)
xcrun clang -arch x86_64 -arch arm64 -fobjc-arc -O2 -mmacosx-version-min="$minimum" \
  -Werror=unguarded-availability-new \
  -framework Cocoa -framework WebKit mac/Phasecut.m -o "$app/Contents/MacOS/Phasecut"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "Built $app"
