# Phasecut

Phasecut is a local video editor for short clips. It applies live datamosh, CRT and pixel effects, and it can rewrite MPEG-4 P-frames offline. It was written by James Kahl.

![Phasecut editor with the Glitch datamosh preset](docs/editor.png)

[![CI](https://github.com/fatcatholicgirl/phasecut/actions/workflows/ci.yml/badge.svg)](https://github.com/fatcatholicgirl/phasecut/actions/workflows/ci.yml)

The Mac app and the portable HTML file run without an account, server or network connection. Video stays on the computer.

## Download

Release builds are on the [GitHub Releases](https://github.com/fatcatholicgirl/phasecut/releases) page: the universal Mac app zip, the portable HTML editor, and the GPL corresponding source. The same files are also committed under `dist/` in this repository.

## Features

- Single-source timeline: import, trim, split, duplicate and delete
- Live effects: six datamosh smear styles, up to six stacked layers, CRT texture and pixelation
- Crop and aspect-ratio tools, including 9:16, 1:1 and free sizes
- Offline P-frame mosh: Glide, Jump melt, Break, keyframe repeat, event repeats and recovery-frame controls
- Real-time export to MP4 or WebM, depending on the browser or WebKit encoder
- macOS app using the system WebKit view, plus a single-file portable editor

The usage manual is in [docs/USAGE.md](docs/USAGE.md).

## Try it

The repository already contains the built editor:

- Mac app: [`dist/Phasecut.app`](dist/Phasecut.app). Copy it to Applications and open it. The build is ad hoc signed and not notarized. The first time, right-click the app and choose Open, or use System Settings > Privacy & Security > Open Anyway. If macOS still blocks it, use the portable file.
- Portable editor: [`dist/Phasecut.html`](dist/Phasecut.html). Open it in a current Safari or Chrome window.

Requirements: macOS 12.6.5 or later, on Intel or Apple silicon. The portable HTML also opens in current desktop browsers; codec support depends on the browser.

## Build

The committed `dist/` engine is enough to pack the editor. On macOS with Xcode Command Line Tools and Python 3:

```
git clone https://github.com/fatcatholicgirl/phasecut.git
cd phasecut
bash mac/build.command
```

That packs `dist/Phasecut.html`, builds a universal `dist/Phasecut.app` for Intel and Apple silicon, and signs it locally.

To rebuild the P-frame engine after changing `codec/`, install Emscripten 3.1.69 and run `bash codec/build.sh`, then pack again. Details are in [codec/README.md](codec/README.md).

A Linux cross-build is possible with Zig 0.13.0 and apple-codesign 0.29.0:

```
python3 pack.py
python3 mac/cross.py /path/to/zig
rcodesign sign dist/Phasecut.app
python3 tests/bundle.py
```

## Stack

- JavaScript for the editor, timeline and P-frame planner
- GLSL and WebGL 2 for live effects, with a Canvas 2D fallback
- Objective-C and WebKit for the macOS host
- C and WebAssembly for the offline MPEG-4 / H.264 worker
- Python for packing and the Linux Mac cross-build

## Project structure

```
web/           editor UI, renderer, crop and P-frame tools
mac/           Objective-C host, Info.plist and build scripts
codec/         C worker, FFmpeg/x264 build scripts and notices
dist/          committed engine, portable HTML and Mac app
tests/         bundle, editor, packet, preview and WebKit checks
docs/          screenshot and usage manual
```

`dist/Phasecut.html` is the portable editor. `dist/Phasecut.app/Contents/Resources/Phasecut.html` is the same file copied into the Mac bundle, which has to carry its own resources.

## Tests

```
npm ci
export CHROMIUM="$(command -v google-chrome || command -v google-chrome-stable || command -v chromium)"
python3 tests/bundle.py
SOFTWARE=1 node tests/editor.cjs
node tests/packets.cjs
node tests/unsaved.cjs
node tests/preview.cjs
```

Use a Chrome or Chromium build that can decode H.264. Playwright's bundled Chromium cannot play the demo.

`tests/webkit.cjs` exercises the HTML inside the Mac bundle when Playwright WebKit is available. It does not cover the native window.

## Author

James Kahl  
[github.com/fatcatholicgirl](https://github.com/fatcatholicgirl)

## License

Phasecut is licensed under the GNU General Public License, version 2 or later. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

The P-frame worker includes FFmpeg 7.1.3 and x264. Inter is under the SIL Open Font License. Lucide icons are under the ISC license, with some Feather-derived icons under MIT. Full third-party texts are in `codec/COPYING`, `codec/emscripten-notices.txt`, `web/LICENSE-font` and `web/LICENSE-icons`.
