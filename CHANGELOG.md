# Changelog

All notable changes to Ultra Vision will be documented here. The project follows semantic versioning once releases are tagged.

## Unreleased

### Casa

- Enter a sunlit studio, move the same mix to the Terrace or try hand and face tracking in Vision Lab.
- Use Duo’s separate waveforms, A–D hot cues, bass cuts and effects controls. The Terrace crowd follows the audible mix.
- Move and resize the desktop camera preview. Switch between volume and reverb with a pinch while keeping the other hand on the filter.
- Preview, share or download a take as audio or video on supported browsers.
- Raise the minimum Vite version to 8.3.8.

### Added

- A zero-setup two-track set made from bundled original demo music.
- A camera → tracks → perform first-mix flow that also accepts a single uploaded track.
- A private, tab-local crate for selecting up to ten tracks and routing any of them into Deck A or Deck B without an upload.
- Explicit open-hand gesture clutch with locked, calibrating, and armed states.
- Stable primary-hand selection and hand-only processing in DJ Room.
- Independent dual-hand performance with left-hand volume and right-hand filter control on the selected deck.
- Best-effort Demo Air Mix on an authored bar boundary, plus an honest immediate Assisted Fade for uploaded music without a phrase-perfect claim.
- Live stereo deck meters and a bounded, post-master audio recorder with local preview, a device share sheet, download, and discard.
- Settable per-deck cues and four-beat loops scheduled on the Web Audio clock.
- Self-hosted, lock-pinned MediaPipe WASM plus byte-length and SHA-256 verification for model downloads.
- A production-build Chromium camera contract covering real MediaPipe startup, tab handoff, local capture, stop, and restart without personal camera imagery.
- A dedicated one-worker camera CI job with synthetic-only failure diagnostics.
- A generated open-palm production-browser contract that proves real MediaPipe
  reaches gesture pickup without moving the neutral crossfader.
- A required browser release gate for keyboard focus, WCAG A/AA checks, mobile
  reflow, camera lifecycle, and the generated-hand happy path.
- An enforced initial-JavaScript bundle budget and a setup-question issue route
  for first-time contributors.
- Contributor guidance for Codex and other coding agents.

### Fixed

- Released gesture control exactly once and exposed a recoverable restart path when camera frames stop advancing.
- Made an armed control switch immediately show the required close-and-reopen handoff instead of appearing unresponsive.
- Kept mobile camera recovery instructions visible and labeled the recovery action as Retry camera.
- Replaced the false motion-direction claim with truthful, mirrored frame-change regions.
- Kept hand tracking and the owned camera stream live when optional face analysis fails.
- Prevented mobile quick-deck waveforms and desktop first-mix labels from clipping their controls.
- Prevented a newly detected hand from jumping the crossfader, channel level, or filter.
- Invalidated the Filter wrist baseline after fist or tracking loss so reacquisition always calibrates before moving audio.
- Made Filter return to its neutral 50% position after hand release.
- Rebound the landmark renderer when the live camera canvas moves between Vision and DJ Room.
- Released detached camera views during tab switches while preserving the active local stream.
- Kept Web Audio parameters aligned with visible controls when replacing tracks.
- Restored the exact neutral channel taper, filter frequencies, and filter resonance after track replacement.
- Made failed two-deck playback roll both decks back to a stopped state.
- Made BPM Sync follow the audible side of the crossfader when both decks are playing.
- Kept demo loading inside the camera → tracks → perform setup path instead of scrolling past the active step.
- Corrected Shift-modified keyboard input so it provides fine knob adjustment.
- Limited assistive announcements to discrete readiness and gesture-state changes.
- Replaced private camera evidence and removed screenshots of retired Tempo and Phrase Jump controls.
- Added recovery when a vision frame fails during processing.
- Kept camera tracking near a 30 FPS inference budget without weakening the
  frozen-frame watchdog, including retry after a failed lazy model load.
- Cancelled in-progress bundled-demo loading when a newer local track choice or
  room change supersedes it, so stale demo audio cannot overwrite user intent.
- Restored a paused target deck's exact cue position when Air Mix is cancelled and rescheduled a late demo transition instead of starting mid-bar.
- Estimate imported tracks with one decode and refine tempo against whole-track beat-phase consistency. Manual taps take precedence.
- Keep manual fader ownership through short tracking dropouts and use a measured 24 ms audio ramp for gesture updates.
- Replaced duplicate runtime decoding of the bundled demos with deferred, PCM-derived waveform overviews from the committed audio.

### Changed

- Collapsed the detailed two-deck console into a keyboard-accessible Full mixer drawer so the camera, Air Controls, and compact performance bar remain the default first-mix workspace without resetting live mixer state.
- Started the camera as soon as hand tracking is ready, then loaded optional face analysis in the background.
- Paused deck-meter animation while music is stopped or the page is hidden, and cleared stopped levels to zero.
- Ratcheted coverage floors near the measured suite and now exercise both advertised Node.js release lines in CI.
- Pinned CI and CodeQL actions to reviewed immutable release commits.
- Renamed misleading phrase controls to track quarters until real beat-grid cues exist.
- Moved deck meters after channel and crossfader gain and added master compression.
- Rebuilt DJ Room around a compact camera-first layout, hardware-style knobs, and a master-first mobile order.
- Clarified that the live deck display is analyser signal history rather than a precomputed track waveform or beat grid.
- Deferred MediaPipe until camera use and made bundled-demo loading abortable so
  camera-off startup and newer track choices remain responsive.
- Refreshed the desktop, mobile, and camera-off Vision screenshots and compressed
  repository artwork without changing its dimensions or intended visual content.
