[![Casa by Ultra Vision. A sunlit DJ studio you play with your hands.](public/casa/cover.png)](https://casa-by-ultra-vision.vercel.app/)

# Casa · Ultra Vision

[Enter the studio](https://casa-by-ultra-vision.vercel.app/studio?layout=duo&enter=1) &nbsp; / &nbsp; [Visit the Vision Lab](https://casa-by-ultra-vision.vercel.app/studio?lab=1) &nbsp; / &nbsp; [Five-minute playtest](docs/CASA_PLAYTEST.md)

Casa is a two-deck DJ instrument for the browser. Start with the included loops, load music from your device or use your hands to ride a filter. Everything you need to play also works with the camera off.

![The two decks on the terrace, with waveform displays, a crossfader and a live FX strip](public/casa/terrace.webp)

## Your first transition

1. **Play demo** starts *Neon Pulse* at 120 BPM. Open **Terrace** to bring in the crowd.
2. Press **Sync** on B to match *Midnight Circuit* to A. Start B, listen for the kicks and check the waveforms. Beat grids and predicted drops are estimates.
3. Tap **Bass** on B to leave space for A. Bring the crossfader through the middle, swap the bass and finish on B. **Blend** can handle the fade for you.
4. Tap a pad from **A–D** to store a hot cue. Tap again to jump back. Hold or Shift-click to clear it.

## Play with your hands

Select a deck and choose **Start camera**. Hold an open palm steady until the indicator turns green. Each control picks up from its current value.

| Gesture | Default control |
| --- | --- |
| Raise or lower the left palm | Channel volume |
| Turn the right wrist | Filter |
| Point, then pinch when Reverb turns green | Switch the left palm to reverb depth. Pinch again to leave. |
| Relax or lower your hands | Hold the level and release the filter toward neutral |

On desktop, drag the grip at the top of your preview. Arrow keys move it in small steps. **Home** or the curved arrow docks it again. In Duo, drag the corner arrows to resize.

| Hand controls · synthetic test input | Recording options |
| --- | --- |
| ![Open palm mapped to the live mixer](public/casa/hands.webp) | ![Record Casa video, a tab or audio](public/casa/record.webp) |

## Keep a take

**Record** captures the master mix for up to three minutes. Casa video renders the decks and includes your camera only if you check the box. Tab recording captures everything visible in the tab you select. Audio-only and video options depend on browser support.

Preview, download or share your take. Up to three takes can stay in memory. Download them before closing or reloading the page.

## Run locally

Use Node.js 22.12+ or 20.19+ in the 20.x line. From the repository root run

```sh
npm ci
npm run dev
```

Open the printed localhost URL. The camera needs localhost or HTTPS. Use `/studio?layout=duo` for the dual displays, `/studio` for the original console and `/classic` for the earlier workspace.

```sh
npm run check
npm audit
npx playwright install chromium
npm run test:browser
```

## What stays local

Camera frames, loaded music and recordings are processed in your browser. The site downloads app assets and the requested MediaPipe model from Google Storage. Model bytes are checked against the pinned size and SHA-256. Sharing a recording is a separate user action. There is no account or microphone requirement.

The [two original demo tracks](public/demo/README.md) are included. Keep personal recordings outside the repository and use **Load** to play them.

## Inside the project

| Area | Source |
| --- | --- |
| Room, decks and recording | [Casa Studio](src/studio/) |
| Audio graph and gesture pickup | [Mixer](src/hooks/useDjMixer.ts) |
| Camera and model lifecycle | [Vision runtime](src/hooks/useVisionRuntime.ts) |
| Timing and music structure | [Track analysis](src/lib/trackAnalysis.ts) · [Sections](src/lib/trackStructure.ts) |

[Contributing](CONTRIBUTING.md) · [Tests](docs/TESTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
