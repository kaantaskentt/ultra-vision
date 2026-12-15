<p align="center">
  <img src="./public/ultra-vision-icon.png" alt="Ultra Vision" width="88" />
</p>

<h1 align="center">Ultra Vision</h1>

<p align="center">
  <strong>Turn your webcam into a private DJ controller.</strong><br />
  Mix two tracks with your hand while camera frames and music stay in the browser.
</p>

<p align="center">
  <a href="https://github.com/kaantaskentt/ultra-vision/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/kaantaskentt/ultra-vision/ci.yml?branch=main&label=CI&style=flat-square"></a>
  <a href="./LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-8255ff?style=flat-square"></a>
  <img alt="No backend required" src="https://img.shields.io/badge/backend-none-69d4ea?style=flat-square">
</p>

<p align="center">
  <a href="https://ultra-vision.vercel.app"><strong>Try Ultra Vision live</strong></a>
  ·
  <a href="#run-it-locally">Run locally</a>
  ·
  <a href="./CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://ultra-vision.vercel.app">
    <img src="./public/ultra-vision-social.png" alt="Ultra Vision two-deck gesture-controlled DJ mixer" />
  </a>
</p>

No account, API key, database, backend, or personal audio files are required for the first mix. Ultra Vision combines two bundled original demo tracks, a two-deck Web Audio mixer, and deliberate hand control in one browser tab.

## Try the Classic DJ Room

1. [Run this branch locally](#run-it-locally) and open **Classic** at `/classic`. The [hosted release](https://ultra-vision.vercel.app) may trail these local changes.
2. Press **Try demo now**. The two original tracks load and Deck A starts playing. No camera permission or signup is required.
3. For hand control, choose **Allow camera** during setup. Hold both hands beside your chest until the check turns green and the track loader opens. You can continue without the camera. If you’re already mixing, choose **Start camera** on the stage, where you can cancel or retry without stopping your music. The entire camera image stays visible without cropping.
4. Open **Tracks + Create** to add up to ten local tracks, or choose **Use your own tracks** at startup and press **Start performance**. Deck B is optional. The crate survives switching between DJ Room and Vision, and adding files preserves existing tracks.
5. Choose Deck A or Deck B. Your physical left hand controls that deck's Volume while your physical right hand controls its Filter. Click either control again to turn it off, and use **Swap hands** if your camera reports handedness backwards.
6. With two decks loaded, choose **Demo Air Mix** for the bundled set or **Assisted Fade** for uploaded music. After replacing a track, press **Enable transitions** once; the playing deck, crossfader, and parked cue stay unchanged. Use **Record** to capture, preview, and download the audio-only master mix locally.

Close your hand to lock volume; Filter instead returns to its neutral midpoint after release. A newly detected hand grabs the current value without moving it, then responds only to intentional movement. Pointing and continuous open-palm control are kept separate so aiming at a button cannot accidentally change the sound.

## Casa studio

Run `npm run dev` and open `/` (also available at `/fixed-demo` and `/studio`) at the printed local address. Choose **Enter studio** for the short walk-in, then **Play demo** or **Load** on either deck. Sound and camera are opt-in. The **Classic** link leaves Casa and takes you to `/classic` for the original DJ Room and Vision.

For a local playtest with only the bundled demos, run `npm run build` and then `npm run preview -- --host 127.0.0.1`. Open the printed URL on the same computer and try the [five-minute playtest](docs/CASA_PLAYTEST.md). The **?** button has illustrated instructions for mixing, hand controls and recording.

- **First mix** — press **Play demo**, then **Blend**. The display shows the bar and a four-beat pulse when a reliable grid is available.
- **Manual mix** — start the second deck while the first plays. Move the fader to hear it, or tap **Center** if the fader is parked at the opposite end. **Pause all** followed by **Resume both** restarts both playheads from the pause point. Starting one deck from silence moves the fader only if it would completely mute that deck.
- **First take** — press **Record**. If the decks are paused or the mix is muted by the controls, follow the prompt to restore playback. Record a transition, stop, play the preview and download it. The Casa output leaves 3 dB of headroom after compression for both monitoring and recording.

Casa combines a generated room backdrop and oak texture with a perspective CSS chassis, Three.js jog wheels, knobs and crossfader, live Web Audio meters, seekable waveforms, effect pads and manual controls. The room has a fixed viewpoint after entry. Native controls remain available if WebGL 2 is unavailable. Select **Start camera** on the monitor between the speakers to see your mirrored video there. Only hand landmarks drive the controls. The existing MediaPipe hand model downloads on first use. Tap a platter to select a deck, open your right palm and rotate your wrist for the filter, or move your left palm vertically for volume. Relax your fingers or move out of view to release. **Swap hands** reverses the mapping. Drag dials or use arrow keys, and double-click or press Enter to reset one. Reduced motion skips the entrance and platter rotation.

Slide a platter sideways to seek four beats per platter width. **Blend** moves to the other deck. The bundled demos use their authored bar timing. Local tracks use a timed fade with tempo matching when the grid is reliable. Move the crossfader during a fade to keep both tracks playing or cancel to restore the starting mix. Release your palms after a blend to transfer hand control. The round **Sync** button makes that deck follow the other deck’s BPM. Once both tracks are playing, Casa uses reliable beat grids to align the follower to the nearest beat, including when playback resumes. It briefly trims the follower speed to compensate for small browser seek delays. If three timing checks still put the beats more than 40 ms apart, tap **Align A** or **Align B** to retry. The lead playhead stays untouched. A manual jog takes priority. With an uncertain grid, only the tempo changes. Press the lit button again to restore tempo, or use **Mix tools → Deck A or B → Tempo & beat alignment** to align again.

Tap **Bass** to reduce the low end on that deck and tap again to restore it. The **Bass** slider in Mix tools sets a low shelf at 180 Hz from −24 to 0 dB. This is independent of the wrist filter. Each deck page also has cues, loops and FX depth. **Hands** changes response, hand mapping and automatic deck selection after a blend. Loops require original speed, files up to 32 MiB and tracks up to four minutes.

For a shorter sweep, the Casa volume control responds gently near pickup and faster over distance. At Balanced, lowering your wrist by about 36% of the camera height moves the default 82% to silence. Relax your fingers to hold and reposition, then reopen your palm. The green level strip confirms that the volume hand is engaged. You can also drag the volume knob, hold Shift for fine adjustments, or use the full slider in **Mix tools**.

After camera pickup, the **Reverb** target is always visible on the right of the monitor for a loaded deck. Tap it to toggle, or point one index finger anywhere in the picture. When the target turns green and the pinch prompt appears, pinch thumb and index together to engage **Reverb** on the highlighted deck. Slide the pinch vertically or release and move your open volume hand up for more and down for less. The Reverb panel shows the current percentage and offers a slider and **Off** button. Volume stays fixed while the other wrist filters. Relax to hold the depth. Point and pinch again or tap **Reverb** to resume volume control. **Reset FX** also restores the default 35%. The desk pads toggle effects directly. **Mix tools** offers all five effects, including Phaser, and a depth slider. Delay repeats on the eighth note. Reverb uses a locally generated stereo impulse.

For a private local demo pair, set both `CASA_LOCAL_A` and `CASA_LOCAL_B` in ignored `.env.development.local` to JSON objects with an absolute MP3 `path`, `title`, numeric `bpm` and first bar `offset` in seconds. Restart Vite and use the loopback URL. Only the local development server reads these files, on Enter studio. Leave both unset for the bundled pair. Do not commit the configuration or tracks.

**Record** offers **Casa video** (a clean rendering of the live deck with optional camera), **Record this tab** (choose the Casa tab to include everything visible, including your live camera), and **Audio only** when supported. All modes use the master mix without microphone audio. Stop to preview, download, share on supported devices, or keep up to three takes in memory. Preview playback mutes the live decks at the speakers. Recording stops after three minutes, at the size limit or when the tab is hidden. Download before leaving Casa, reloading or closing the tab.

## What it can do

- **Instant demo set** — one click loads and plays two bundled, original, sample-free tracks. Vision and music-creation tools load only when opened.
- **Private Local Crate** — select up to ten MP3, WAV, FLAC, or OGG files once per tab and move any of them into Deck A or Deck B without uploading them.
- **Focused two-deck instrument** — use independent CUE and PLAY controls, select one deck, then run its VOLUME and FILTER together or toggle either control off.
- **Decoded beat workspace** — see full-track cyan/violet waveform bars, playheads, and explicitly estimated beat and bar markers directly below the camera.
- **Seated laptop controls** — full camera framing, compact transport controls, and a pointing cursor that follows your index fingertip. Both waveforms remain below the camera, with keyboard-accessible seeking and manual mixer sliders.
- **Clear two-hand ownership** — physical left controls Volume and physical right controls Filter on the selected deck. Relative pickup prevents first-frame jumps. Choose Fine, Balanced, or Responsive under More performance actions. Swap Hands corrects reversed detection.
- **Mix feedback you can use** — each deck shows a stereo peak meter after its volume and crossfader. Filter at 50 passes the original signal, and channel volume tapers smoothly down to mute.
- **BPM tools** — imports up to 32 MiB use one full-track analysis with a beat-phase consistency check. **Tap BPM** in Tracks + Create takes precedence over late analysis and leaves phase for you to confirm by ear. Reversible **BPM Sync** matches playback rates, and **Align beats** performs a separate one-shot correction when both grids are reliable.
- **Cue points and four-beat loops** — seek to a spot and press **Set cue** on its deck. **CUE** pauses and returns to that spot, or to the beginning until you set one. **4 beats** repeats a four-beat phrase on Web Audio’s clock at the original tempo. For an imported track with a weak grid, set a cue on a beat and check or tap its BPM. The loop supports tracks up to four minutes and 32 MiB. Seek or use CUE to leave the loop, or toggle **4 beats** off to resume the track at the playhead.
- **Two honest transition modes** — the bundled demo set uses authored bar timing as a best-effort browser cue for a four-bar Air Mix (bounded to 6.4–12.8 seconds), and retries the following bar if the browser runs late. Uploaded tracks use a 9.6-second Assisted Fade and apply a conservative estimated tempo match only when both local beat analyses are reliable. Both modes refuse to start from a silent Volume or near-closed Filter.
- **Record and share your mix** — record the post-master audio, preview it in the booth, and share the audio file through your device’s share sheet or download a copy. Your recording stays available across DJ Room and Vision until you discard it or close the tab.
- **Create with Suno** — write and copy a DJ-oriented music brief, open your own Suno account, then import the downloaded track. This is an external create-and-import workflow; a direct Suno generation API is not connected. Downloads and use rights depend on Suno's current terms and your account.
- **Vision workspace** — inspect hand landmarks, raised fingers, face signals, frame-change regions, and color coverage.
- **Pixel Studio** — study color similarity and luminance from an upload or captured frame with transparent, deterministic calculations.
- **Local media** — camera frames, captured images, and uploaded tracks are not sent to an application backend.

Classic BPM Sync matches tempo. **Align beats** is an explicit one-shot seek. Casa also aligns reliable grids on sync and transport starts. Neither mode continuously locks phase. Uploaded beat grids are estimates and still need listening and correction. Demo Air Mix uses authored bar metadata and aligns a paused incoming demo to the outgoing bar phase on entry. The fade itself is scheduled on Web Audio's clock, independently of graphics frames, but starting media elements is not sample-accurate. Assisted Fade does not claim phrase-perfect mixing for user uploads.

## Two instruments, one private tab

| Vision | DJ Room |
| --- | --- |
| ![Ultra Vision camera-off Vision workspace](./docs/design/ultra-vision-analysis.jpg) | ![Ultra Vision seated DJ performance with camera off](./docs/design/seated-dj-performance-1280.png) |
| Start the camera to inspect live landmarks, motion, face signals, and pixel studies. | Start the demo in one click. Stay seated, enable the camera when ready, and use small hand movements. |

The interface reflows from desktop down to phone-sized viewports. Real camera and audio behavior still depends on the browser and device; the maintained test matrix lives in [docs/TESTING.md](./docs/TESTING.md).

## Run it locally

Use Node.js 20.19+ or 22.12+ and a recent desktop Chromium, Firefox, or Safari browser.

```bash
git clone https://github.com/kaantaskentt/ultra-vision.git
cd ultra-vision
npm ci
npm run dev
```

Open the local Vite URL. Camera access requires `localhost` or HTTPS.

## How gesture mixing feels

1. Load Deck A and optionally Deck B, then press **Start performance** to unlock browser audio.
2. Select Deck A or Deck B. Your left hand owns Volume and your right hand owns Filter on that same selected deck. You can switch either control off or swap detected hands.
3. Open your palm to grab the current value without a jump. Move your left wrist vertically for volume or rotate your right wrist for filter. Return to the pickup pose to restore the starting value. Balanced is the default. Fine gives you more room for small adjustments, and Responsive needs less movement.
4. Close your hand to lock volume. Filter eases back to its 50% neutral point. Moving a manual slider gives that control to the slider until you release and reopen the corresponding hand. A brief tracking dropout keeps the manual lock.
5. Point with only your index finger (thumb optional) and hold over CUE, PLAY, or an FX button for 650 ms. Either hand can select an effect; move away before selecting again. Phaser, flanger, quarter-note echo, and eighth-note delay work on the selected deck. Select an active effect again to bypass it. Reset FX bypasses the effect and returns Depth to 35%. The cursor follows your index fingertip in the camera preview. Keep your elbows bent. Close, reposition, and reopen your hand to pick up a continuous control again.

Clicking and keyboard activation remain available for every performance target.

## Runtime architecture

```mermaid
flowchart LR
  Camera["Webcam"] --> Vision["MediaPipe Tasks Vision"]
  Vision --> Signals["Hand and face signals"]
  Camera --> Pixels["Canvas pixel sampling"]
  Pixels --> Signals
  Demo["Bundled original demo set"] --> Decks["Two Web Audio deck graphs"]
  Files["Private Local Crate · up to 10 files"] --> Decks
  Signals --> Gestures["Calibrated gesture controller"]
  Gestures --> Decks
  Decks --> Transition["Demo Air Mix or Assisted Fade"]
  Transition --> Decks
  Decks --> Limiter["Master compressor"]
  Limiter --> Output["Browser audio output"]
  Limiter -. On-demand local tap .-> Replay["Audio-only preview and download"]
```

The current runtime uses React 19, TypeScript, Vite, MediaPipe Tasks Vision, Canvas sampling, Web Audio, and Lucide icons. Read the deeper [architecture guide](./docs/ARCHITECTURE.md).

## Honest model and product scope

MediaPipe is the shipped vision runtime. NVIDIA Eagle / LocateAnything is **not** part of the current browser application; it remains a researched option for future open-vocabulary grounding. Its integration and model-license risks are documented in [docs/EAGLE_NEXT.md](./docs/EAGLE_NEXT.md).

The Classic recorder captures the post-master mix into bounded browser memory without requesting camera or microphone access. Share mix opens the device share sheet where file sharing is supported. Download mix provides the same audio file on other browsers.

## Quality and privacy

Run the same complete local gate expected before a pull request:

```bash
npm run check
```

That command runs the test suite with coverage floors, lint, a production build with an enforced initial-JavaScript budget, and a full dependency audit at the high-severity threshold. MediaPipe is loaded only when camera tracking is requested, so a camera-off first mix does not pay its parsing cost. CI and CodeQL run on every pull request.

Camera-runtime changes also have a hardware-free production-browser contract:

```bash
npx playwright install chromium
npm run test:browser
```

It starts one production build and runs Chromium contracts for the real MediaStream and MediaPipe lifecycle, a generated open-palm pickup, mobile reflow, keyboard focus, and WCAG A/AA checks across the camera-off DJ Room, loaded demo, Vision workspace, and 390px loaded state. It does not record a contributor or claim broad physical-camera accuracy.

- Camera and uploaded media are processed in the active browser tab.
- File types and sizes are checked before object URLs are created.
- Audio replay stays in bounded browser memory until it is discarded or the tab closes. Download saves a copy. Share mix passes the audio file to the share destination you choose.
- Lock-pinned MediaPipe WASM is served from Ultra Vision's own origin. Hand and face model bundles are fetched from their exact Google-hosted upstream URLs, accepted only after byte-length and SHA-256 verification, and then passed to MediaPipe as in-memory bytes. Camera frames are never sent with those requests.
- Vision uses CPU inference on known software WebGL renderers and falls back to CPU when GPU initialization fails.
- There are no accounts, application secrets, analytics, databases, or application APIs.

See [SECURITY.md](./SECURITY.md) for responsible disclosure and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for dependency and model notices.

## Built in public with Codex

Ultra Vision was strengthened through a human-directed Codex workflow: product feedback became explicit invariants, implementation was separated from independent review, and camera/audio behavior was backed by deterministic tests before public claims changed.

Read [Building Ultra Vision with Codex](./docs/BUILDING_WITH_CODEX.md) for the decisions, failed assumptions, agent workflow, commit evidence, and remaining limitations.

## Project status

Ultra Vision is an active experimental project. Vision, two-deck mixing, dual-hand control, bounded local audio replay, and the real-browser camera lifecycle are functional. Phrase-aware mixing for uploaded tracks, hosted sharing, a broader measured hand-gesture fixture corpus, and measured long-session performance remain future work.

Read the [roadmap](./ROADMAP.md), [testing strategy](./docs/TESTING.md), [30-minute acceptance session](./docs/30_MINUTE_TEST_SESSION.md), its [print-ready PDF](./output/pdf/Ultra-Vision-30-Minute-Test-Guide.pdf), and the [contributor guide](./CONTRIBUTING.md). Focused issues and pull requests are welcome.

## License

The application code is available under the [MIT License](./LICENSE). Third-party models and libraries retain their own licenses. Review the LocateAnything model license before any future integration or commercial use.
