[![Casa by Ultra Vision. A DJ studio you play with your hands.](docs/casa/cover.webp)](https://ultra-vision.vercel.app/)

<p align="center">
  <strong><a href="https://ultra-vision.vercel.app/studio?layout=duo&amp;enter=1">Open the decks ↗</a></strong>
  &nbsp; · &nbsp; <a href="https://ultra-vision.vercel.app/studio?lab=1">Vision Lab</a>
  &nbsp; · &nbsp; <a href="#run-locally">Run locally</a>
  &nbsp; · &nbsp; <a href="docs/CASA_PLAYTEST.md">Five-minute playtest</a>
</p>

**Casa** is a two-deck DJ studio that runs in your browser at [ultra-vision.vercel.app](https://ultra-vision.vercel.app/). Mix the two default tracks or load your own. Turn a knob with a finger, drag the crossfader with a mouse or open the camera and sweep a filter with your wrist.

<a href="https://ultra-vision.vercel.app/studio?layout=duo&amp;enter=1">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="public/casa/terrace.webp">
    <img alt="Casa on the Terrace. Two decks blend at 120 BPM while the waveforms scroll, the meters rise and the crowd dances." src="docs/casa/terrace.webp" width="100%">
  </picture>
</a>

*The Terrace during a live blend. The crowd follows the music you can hear. Fade both decks out and the dancers settle.*

## Your first transition

The public studio cues both tracks automatically. Each deck streams independently while its waveform loads. Music starts when you press Play.

1. **Play demo** starts Ewan McVicar’s *Tell Me Something Good* on deck A. Switch to **Terrace** to bring in the crowd.
2. Deck B holds Patrick Topping’s *Be Sharp Say Nowt*. Both tracks run at 126 BPM. Tap **Sync** on B to align the beats when both decks play. Tap **Blend** for an automatic transition. Grab the crossfader at any point to take over.
3. For a manual mix, start B with its **Bass** cut. Move the fader to the middle, cut A’s bass, restore B’s and finish the slide to B. Listen for the kicks lining up. Beat grids and drop markers are estimates.

**Found a moment you like?** Tap an empty **A–D** pad to save a hot cue. Tap again to play from it. Hold or Shift-click to clear.

## Play with your hands

| [Studio](https://ultra-vision.vercel.app/studio?layout=duo&enter=1) | [Vision Lab](https://ultra-vision.vercel.app/studio?lab=1) |
| --- | --- |
| ![The mixer with an open palm tracked in the camera preview](docs/casa/hand.webp) | ![The lab counts five raised fingers beside a robotic hand](docs/casa/lab.webp) |
| Control the selected deck. Drag the desktop preview by its grip or press Home on the grip to dock it. | Turn your wrist to rotate the 3D hand. Check finger counts, faces and frame changes. |

*Both screenshots use a synthetic hand from the browser tests.*

Select a deck, choose **Start camera** and hold an open palm steady until the bar turns green. Controls pick up from their current values.

| Gesture | What you hear |
| --- | --- |
| Raise or lower your left palm | The channel gets louder or quieter. |
| Turn your right wrist | The filter sweeps through the track. |
| Point anywhere in the preview, then pinch when **Reverb** turns green | The left palm now controls reverb depth. Raise it for more, lower it for less. Your right wrist still controls the filter. |
| Relax your hands | The level holds and the filter returns to neutral. |

Point and pinch again or tap **Reverb** to return to volume. You can swap hands in **Mix tools**.

## Record a set

**Record** captures up to three minutes of the master mix. Choose audio only, a rendered video of the decks or a recording of the selected tab, depending on browser support. Casa video includes the camera only if you opt in. A tab recording includes everything visible in that tab.

Stop to preview, download or share. The tab holds up to three takes in memory. **Download anything you want to keep before reloading or leaving.**

### What stays on your device

Camera frames, music files and recordings are processed in your browser. No account or microphone is required. The app downloads MediaPipe models on demand from Google Storage and verifies their size and SHA-256. Sharing a take is a separate action.

## Run locally

Use Node.js 20.19+ on the 20.x line or 22.12+.

```sh
git clone https://github.com/kaantaskentt/ultra-vision.git
cd ultra-vision
npm ci
npm run dev
```

Open the localhost link printed by Vite. Camera access requires localhost or HTTPS. Try `/studio?layout=duo` for the dual displays, `/studio` for the original console or `/classic` for the earlier workspace.

### Check a change

```sh
npm run check
npm audit
npx playwright install chromium
npm run test:browser
```

The browser suite uses synthetic camera input. Keep personal music and camera captures outside the repository. Local builds use the [original demo loops](public/demo/README.md), *Neon Pulse* and *Midnight Circuit*. The public site loads its two full-length tracks and waveform data separately when you enter the decks. Those recordings are outside this repository and its MIT license.

## Inside Ultra Vision

| Area | Start here |
| --- | --- |
| Rooms, controls and recording | [Casa Studio](src/studio/) |
| Web Audio and gesture pickup | [Mixer](src/hooks/useDjMixer.ts) |
| Camera and MediaPipe | [Vision runtime](src/hooks/useVisionRuntime.ts) |
| Reading a track | [Tempo and beats](src/lib/trackAnalysis.ts) · [Sections and drops](src/lib/trackStructure.ts) |

[Contributing](CONTRIBUTING.md) · [Testing](docs/TESTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
