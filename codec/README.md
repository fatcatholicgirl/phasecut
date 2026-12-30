# Phasecut packet processor

This offline, single-use Web Worker uses a scalar WebAssembly build of FFmpeg 7.1.3 and x264 (31e19f9). It targets older WebKit versions without SIMD or SharedArrayBuffer. The worker and its C interface are distributed under GPL version 2 or later, without warranty. See COPYING for the license, emscripten-notices.txt for toolchain notices and the source archives for upstream credits.

The Git repository and a normal source checkout do **not** include the upstream FFmpeg or x264 archives. They are fetched on demand:

- FFmpeg 7.1.3: https://ffmpeg.org/releases/ffmpeg-7.1.3.tar.xz  
  SHA-256 `f0bf043299db9e3caacb435a712fc541fbb07df613c4b893e8b77e67baf3adbe`
- x264 0.164.3108+git31e19f9: https://deb.debian.org/debian/pool/main/x/x264/x264_0.164.3108+git31e19f9.orig.tar.gz  
  SHA-256 `41606cb8e788a7f8c4514290646d4ba5c7bc68d9e1ccd1a73f446a90546913eb`

`bash codec/fetch-sources.sh` downloads those archives into `dist/codec-build/` and checks the hashes. The precompiled engine is committed as `dist/packet-engine.js` and `dist/packet-engine.wasm`. To rebuild from a Git checkout, install Emscripten 3.1.69, GNU Make, Bash, tar, curl, pkg-config and shasum, then run `bash codec/build.sh`. That script fetches the pinned sources if needed and builds both libraries. To relink local C changes after a library build, run `BASE="$PWD/dist/codec-build" bash codec/link.sh`, then `python3 pack.py`. None of these build tools are required to run the app.

A GitHub Release of the Mac app or portable HTML should point at the matching source tag and at `codec/fetch-sources.sh`, or attach the two verified archives next to the binaries. The archives are the corresponding upstream source for the GPL worker.

The editor sends a source, crop, resolution, frame rate and list of event settings to the worker. The worker creates an MPEG-4 Part 2 stream with no B-frames and explicit recovery keyframes. It ranks motion by downscaled consecutive RGB differences. It indexes the original compressed packets, copies references to those packets according to the edit map, retimes them and sends them to one decoder. The output video frames pass directly into libx264 with no intermediate file. A map entry of -1 (Break) feeds nothing and repeats the last decoded picture; a repeated recovery packet (Keyframe repeat) resets the decoder. The muxer copies AAC packets or converts supported alternative audio to 48 kHz AAC. Video and audio remain on the original time base after conversion to the editor's constant frame rate. The worker verifies packet types, timestamp order and both frame counts. Closing or canceling terminates the entire worker and releases its memory.

Run `node tests/packets.cjs` with Playwright, FFmpeg, ffprobe and CHROMIUM or WEBKIT set to a compatible executable. The WebKit path tests the HTML embedded in the assembled application. The test synthesizes a source and checks crop geometry, undo, donor maps, cancellation, MP4 export, source audio hashes, visual recovery at an I-frame and reimport.
