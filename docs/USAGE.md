# Phasecut usage

A local single-source video editor for macOS Monterey 12.6.5 or later on Intel and Apple silicon. It uses the Mac's WebKit, GPU and media codecs. The app and standalone HTML run without an account, network connection, server or plug-ins. No video leaves the computer.

## Getting started

Unzip the Mac download, move Phasecut to Applications and open it. The cross-built application has an ad hoc signature and no Apple notarization. If macOS blocks it, the portable version is an alternative. Open `Phasecut.html` in a current Safari or Chrome window.

1. Press Space to play the 12-second demo. Glitch is already applied. For your own video, click **Import** or drop a file into the editor. An H.264 MP4 with AAC audio is a good starting point. Other formats, including MOV, depend on the installed codecs. Imports begin with Clean selected.
2. Click the filmstrip to place the playhead. Drag the mint handles to trim. Press **S** to split. Click inside a section to edit its effects. Duplicate with **⌘D** or remove a section with Delete. The magnet snaps to seconds and cuts.
3. Choose a preset, enable an effect, or adjust a slider. Type into a value to set it precisely. **B** switches the monitor between original and processed video. **Reset all** clears the selected section's effects.
4. Click **Export** and choose a file name, format, resolution and quality. The monitor speaker only mutes preview playback. The waveform button beside the timeline also mutes the saved movie. Keep Phasecut in the foreground during export.
5. Export before closing. The timeline and undo history live in memory. Importing a different video replaces the whole timeline. The project name menu also has the shortcut list and a way to reload the demo.

## Crop and aspect ratio

Choose **Crop** above the timeline. Pick an aspect ratio such as 9:16, 4:5, 1:1 or 16:9. Drag the frame to recompose or drag its corners to resize. Choose **Free** to enter independent width and height values. Click **Apply crop**. The framing applies to the whole project and both export paths. Undo with ⌘Z or open Crop and choose Reset, then Apply crop.

## Compressed P-frame datamoshing

Open **P-frame mosh** above the timeline after importing a clip. This processes the entire original source with the project crop, before any timeline cuts, live smears, CRT or pixelation. Start refers to the source playhead. The source is never overwritten.

1. Set **Start** and **Duration** in frames. The time readout shows the affected interval. The first frame is reserved for a complete image. With **Keep recovery frames** on, the effect clears at the next recovery keyframe. **Repeat event** runs the same event several laps; with recovery frames kept, each lap starts on a clean frame.
2. With **Glide (Bloom)**, set **Motion frame** and **Repeats**. Automatic selection searches for the strongest motion within the search radius. Disable it to use exactly the chosen P-frame. The decoder decodes that compressed packet repeatedly, so the picture glides.
3. With **Jump melt**, move **Jump source** to borrow motion from another moment. Adjust **Jump length**. The donor skips recovery keyframes. Shorten the length or move the source earlier if the range extends beyond the video.
4. Choose **Bloom → Jump** or **Jump → Bloom** to combine them. The latter can continue the donor sequence after the bloom. **Break** holds the last decoded picture and feeds nothing to the decoder; when playback resumes, the following P-frames reference frames that were never decoded, so the picture breaks. **Glide → Break** glides for the Repeats count, then holds the rest of the event. **Keyframe repeat** decodes a clean recovery frame over and over. Use **+ Event** to add more regions. Click a colored range to edit it. Leave a recovery frame between regions.
5. Turn **Keep recovery frames** off to let the distortion run past every event on one continuous decode chain. **Clean every** inserts a complete recovery frame at that cadence outside the events. Break events never recover.
6. The monitor scrubs the source while adjusting settings. **Render mosh** rebuilds the actual MP4. Choose a small draft size for a quick test. For full quality, reselect the desired size and render again. **Save MP4** writes that render. **Use in editor** opens it as a new source for timeline edits and additional effects. Save current work first.

Processing runs offline. The P-frame renderer accepts short sources with up to 7,200 frames, up to 1,920 pixels on the output long edge and up to 256 MiB of compressed intermediate video. Codec support depends on both WebKit and the bundled decoder. H.264 MP4 with AAC is a good default. Compatible AAC is copied. Other supported soundtracks are converted to AAC. Fractional and variable frame rates use the editor's rounded constant frame grid. The P-frame renderer uses more CPU than the live effects and can take longer than playback. Source files and output can use significant memory on older Macs.

## Live effects

- **Datamosh** combines displaced blocks and scanline tears with temporal feedback. During playback a WebGL2 pass estimates a movement vector per block by matching luma samples in successive frames. The next pass moves pixels from a feedback buffer using those vectors, selectively corrupts them and mixes in new pixels. Try increasing Feedback before a hard cut. Seeking resets the buffer, so play through the cut to see the full effect. This is a pixel effect and leaves encoded source frames intact.
- **CRT Texture** combines adjustable scanlines, horizontal RGB separation and animated grain.
- **Pixelation** quantizes sampling to an adjustable square grid. The pixel controls use a 1280-pixel reference width. The 2D software fallback uses simpler feedback and a coarser motion estimate for Flow.

## Stacking smear styles

Select a timeline section and open **Datamosh**. Click **Stack all** to enable every style. This preserves the existing order and settings and appends any missing styles at progressively lower intensities. Undo with **⌘Z**.

- Click **Add layer**, then choose a style to append it. Each section can have up to six layers, including repeats. Repeating a style leaves too few slots for **Stack all**.
- Layers run from top to bottom. Each receives the image from the previous layer and maintains its own feedback. Use the arrows to change the order, the eye to bypass one layer and the trash icon to remove it. Use the Datamosh switch to bypass the full stack.
- Select a row to edit its controls or replace its style. The four main presets replace the entire effect setup on the selected section. Splitting copies the stack so you can adjust the two sections independently.
- Pixelation and CRT run once after the smear stack. More layers require more processing. If playback skips frames, try fewer layers or a smaller export resolution.

## Smear styles

Choose a style under **Datamosh** to change the selected layer. Use **Smear length** to control the distance and **Feedback** to keep older frames visible for longer. When editing an angle, 0° points right and 90° points down. Press Space to judge motion and feedback.

| Style | What to try |
| --- | --- |
| Classic | Keep the original block breaks, horizontal tears and RGB splits. |
| Flow | Follow moving blocks with trails. Try 160 px and 74% feedback across a hard cut. |
| Streak | Stretch strips of the image along an angle. Try 90 px at 180° for leftward streaks. |
| Melt | Let bands slide at different speeds. Start at 90° for drips or 270° for an upward pull. |
| Bloom | Send repeated images outward from the center or switch to Inward for a collapsing trail. |
| Echo | Layer three offset copies on top of the fading previous frame. Increase the length to separate them. |

## Limits

- Best suited to short clips. Preview resolution is capped at 1440 pixels on the long edge. Export supports up to the original dimensions or 3840 pixels on the long edge, whichever is smaller. The encoder can impose lower limits. Export is real-time and variable frame rate. Under load or across seeks the result may drop frames or differ slightly in duration. A lower resolution reduces the load. Encoded data is buffered in memory before saving.
- MP4 and MOV frame stepping uses the rounded average rate when available. Other inputs use a 30 fps grid. The waveform is omitted for files over 160 MB or eight minutes and when separate audio decoding is unavailable.
- Available encoders are detected at runtime. Safari generally produces H.264 MP4. Some browsers produce MP4 with other codecs or offer WebM. Use Safari or the Mac app for the best QuickTime compatibility.

## Build and test

The repository includes the rebuilt offline engine in `dist/packet-engine.js` and `dist/packet-engine.wasm`, the portable `dist/Phasecut.html` and the ad hoc signed universal `dist/Phasecut.app`. After changing `codec/`, rebuild the engine with `bash codec/build.sh` as described in [the codec build instructions](../codec/README.md). Both build paths read the deployment target from `LSMinimumSystemVersion` in `mac/Info.plist`. The bundle test checks that the executable targets macOS 12.6.5 on both architectures and that the editor's instance variables leave room for the inherited Objective-C class pointer. The included 12-second demo is H.264 Main Profile with AAC audio.

- On macOS with Xcode Command Line Tools and Python 3, run `bash mac/build.command` in the repository. This compiles against the macOS SDK for both Intel and Apple silicon, signs locally and checks the bundle.
- `python3 pack.py` builds the portable offline editor in `dist/Phasecut.html` using only the Python standard library. During development, serve the repository root locally and open `/web/` to load the individual files and the engine in `dist/`.
- A Linux build is possible using Zig 0.13.0. Run `python3 pack.py`, `python3 mac/cross.py /path/to/zig`, then `rcodesign sign dist/Phasecut.app` with apple-codesign 0.29.0. `mac/Cross.h` and the link interfaces in the cross-build script are only used by this path. `python3 tests/bundle.py` checks the two architectures, code page and resource hashes of this ad hoc build. This does not verify Apple trust or test launch on macOS.
- With Playwright, Chromium, FFmpeg and ffprobe installed, run `CHROMIUM=/path/to/chromium node tests/editor.cjs` after packing. Set `SOFTWARE=1` to exercise the canvas fallback. The tests use a generated short input and write their outputs to `dist/`.
- With Playwright WebKit installed, run `node tests/webkit.cjs` after building the Mac bundle to exercise its local HTML, demo, import, playback and editing. This test does not cover the native window or recording.

Run `node tests/packets.cjs` with the same browser environment to verify the crop and P-frame render path.

The demo is an original montage of generated stills with a synthesized score. Inter and Lucide licenses are provided in `web/LICENSE-font` and `web/LICENSE-icons` and included in the standalone file.
