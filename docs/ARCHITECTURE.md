# Architecture

Ultra Vision is a client-only React application. It has no accounts, database, application API, or analytics backend.

## Runtime flow

```mermaid
flowchart LR
  Camera[Webcam] --> Runtime[Vision runtime]
  Runtime --> Hand[Hand landmarks]
  Runtime --> Face[Optional face and pixel analysis]
  Hand --> Gesture[Gesture controller]
  Gesture --> Mixer[Web Audio mixer]
  Demo[Bundled original demo tracks] --> Mixer
  Files[Local audio files] --> Mixer
  Mixer --> Transition[Air Mix transition state machine]
  Transition --> Mixer
  Mixer --> Master[Master compressor]
  Master --> Output[Device output]
  Master -. On-demand local tap .-> Replay[Bounded audio-only replay]
```

## Vision runtime

`useVisionRuntime` owns cancellable startup, camera permission, the MediaPipe fileset, hand/face models, frame scheduling, canvas drawing, and recovery. It loads the pinned runtime and startup-required models before opening the camera. It selects CPU inference on known software WebGL renderers or after GPU initialization fails. DJ Room enables hand tracking only. Vision enables face and pixel analysis lazily; switching an already-running DJ camera into Vision can therefore load the optional face model afterward.

The runtime emits a small `GestureFrame` rather than exposing MediaPipe objects to the mixer. The legacy single-hand path uses primary-hand continuity. The mixer owns one shared two-hand assignment for sound, cursor ownership, and the visible hand labels. The current Tasks Vision model reads raw camera frames and returns physical hand labels. Only the displayed X coordinates are mirrored. In Casa, **Swap hands** exchanges the control assignments. The two-hand performance path evaluates both assignments against recent velocity, using handedness for acquisition and as a small continuity tie-breaker. Ambiguous overlaps produce no live sample; old values remain held and reacquisition picks up without a jump. A new label cannot transfer a fresh hand into an empty slot. Volume reads wrist height instead of the middle knuckle; filter reads relative wrist angle. Sideways translation is not an audio-control input.

## DJ mixer

`useDjMixer` owns two hidden media elements and their Web Audio graph:

```text
media source or four-beat buffer → bipolar filter with dry bypass → optional deck FX blend → channel gain → crossfade gain → master compressor → output
                                                                                           └─→ stereo peak meter
```

React state mirrors user-facing deck status. Refs own high-frequency or imperative audio state. The dual-hand controls keep fractional readings and smooth against elapsed time. Small changes settle more slowly than deliberate moves, and returning to the pickup pose restores its starting value. Wrist angles account for the video aspect ratio. Preset changes re-anchor held controls, and a manual override releases only its own gesture axis.

At Filter 50 the dry route is unity and the wet route is silent. Away from center the blend introduces the filtered path, with Web Audio smoothing the cutoff, resonance, and mix. The stereo peak meters read each deck after its volume and crossfader without altering the signal entering the master.

Imported tracks decode once in the serialized analysis queue. The worker chooses an onset-based tempo neighborhood, then refines tempo by whole-track beat-phase consistency. The result retains evidence-based confidence. The bundled set uses authored tempo metadata. Beat and bar markers on user tracks are estimates.

A deck owns one cue and one optional four-beat region. A loop uses a short, decoded segment played by a native Web Audio buffer source. Its timing is independent of React and media events. It enters the same filter, effects, fader, and recording path as the media element. The original media resumes when leaving the loop, and the loop remains audible if the resume fails. BPM Sync and Air Mix wait until loops are off. The loop engine and performance waveforms load on demand.

DJ Room renders the complete camera frame with `object-fit: contain`; the video and landmark canvas share the same geometry. Pointing uses a separate compact seated control area, so controls in the letterbox margins remain reachable. Open-hand position control keeps relative pickup and does not use the accelerated pointer map. App-level crate state preserves local `File` objects across screen changes without storing them remotely or in persistent browser storage.

BPM Sync preserves full playback-rate precision. `beatAlignment` supplies an explicit nearest-phase seek using authored demo offsets or reliable estimated beat markers. The action requires both decks playing and leaves the master untouched. This is a one-shot correction and cannot promise continuous or sample-accurate synchronization of HTML media elements.

Imported tracks expose Tap BPM in the library. A manual tap sequence takes precedence over pending automatic BPM results. Once a new tempo is available, visual markers are rebuilt with it, but phase confidence is cleared: manual tempo correction alone does not verify a beat offset or authorize automatic alignment. Full-waveform analysis may still finish and populate the overview without overwriting that manual tempo.

## Deck effects

`djEffects` loads on the first FX selection. Each deck has one selected effect and a depth amount, initially 35%. Phaser uses four modulated all-pass stages; flanger uses a 6 ms delay with 3 ms modulation; echo repeats quarter notes through filtered feedback; delay repeats eighth notes with cleaner feedback. Timing follows effective deck BPM, falling back to 120 when unknown. Wet gain is capped at 0.5 and feedback at 0.38. Changes ramp over 18 ms time constants, and retired branches disconnect after 180 ms. Oscillators stop on retirement/unmount. The blend is before channel/crossfade gain, so muted or parked decks cannot leak echo tails into the master recording. Effects are selected with a click or deliberate index-finger dwell; double activations from both hands in the same UI sample are deduplicated.

## Air Mix and local replay

`airMixTransition` plans one source-to-target transition without pretending every uploaded file has a trustworthy beat grid. When both sources are the bundled demos, their authored BPM and bar-offset metadata schedule Demo Air Mix on the next authored bar. Local or mixed-source decks use an immediate 9.6-second Assisted Fade. Demo transitions span four bars, bounded to 6.4–12.8 seconds. Assisted Fade applies a bounded estimated tempo match only when both local beat analyses clear the confidence threshold; it does not claim downbeat, phase, or phrase alignment.

`useDjMixer` owns the transition lifetime. It starts the target deck, schedules complete equal-power gain curves on the audio clock, pauses the source after completion, and restores the source side and target tempo if the transition is cancelled or cannot start. A paused demo entry is aligned to the source's authored bar phase before playing. React/animation frames only reflect fade progress; they do not drive its gain. Transport, seeking, accepted track replacement, reset, or a new sync action cancels the active transition so stale scheduled work cannot override newer user intent. File validation happens before cancellation, so a rejected import leaves the transition intact.

Replacing a source requires another trusted playback preparation before automatic transitions. In the mixing screen, Enable transitions calls `startPerformance(true)`: it primes paused media muted, restores their cue positions, and leaves live media, the crossfader, and selected deck untouched. A failed preparation exposes retry without pausing the live source. Initial setup still starts the lead deck and parks the second deck at the beginning.

`createMasterCapture` creates an isolated, releasable `MediaStreamAudioDestinationNode` after the master dynamics stage. Releasing that tap disconnects only the recorder branch, so it cannot mute the speaker path or stop either deck.

`localReplay` owns the shipped audio-only recorder state machine, codec negotiation, duration and memory ceilings, final-chunk ordering, object URL cleanup, and stale-session protection. `useLocalReplay` connects it to the post-master capture handle and the DJ Room's Record control. A finished artifact can be previewed, downloaded, or discarded in the same tab. The recorder requests no camera, microphone, network, or screen capture; the separate canvas-plus-audio engine remains an unshipped foundation for possible future video export.

## Trust boundaries

- Camera and media remain in the tab.
- The app owns replay state across DJ Room and Vision. The recording stays in bounded browser memory until it is discarded or the tab closes. The download link and the Web Share API receive the encoded audio file. Ultra Vision has no upload or persistence endpoint.
- Lock-pinned MediaPipe WASM is served from the application origin. Hand and face model bundles remain external because their object URLs do not publish clear model-specific redistribution terms; Ultra Vision accepts them only after HTTP success, exact byte length, and SHA-256 verification, then passes the verified bytes through `modelAssetBuffer` before requesting camera permission.
- The model host is permitted only by `connect-src`, never `script-src`, and model requests contain no camera frames.
- Object URLs are revoked when tracks are replaced or the mixer unmounts.
- Future hosted models or persistence require a new threat model and informed-consent design.
