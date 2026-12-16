/** @vitest-environment jsdom */

import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const mediaPipe = vi.hoisted(() => ({
  createFace: vi.fn(),
  createHand: vi.fn(),
  resolveFileset: vi.fn(),
}))
const bundledDemo = vi.hoisted(() => ({
  loadBundledDemoTracks: vi.fn(),
}))

const HAND_MODEL_BYTES = 7_819_105
const FACE_MODEL_BYTES = 3_758_596
const HAND_MODEL_SHA256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
const FACE_MODEL_SHA256 = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'

function hexBuffer(hex: string) {
  return Uint8Array.from(hex.match(/.{2}/g) ?? [], (byte) => Number.parseInt(byte, 16)).buffer
}

vi.mock('@mediapipe/tasks-vision', () => ({
  DrawingUtils: class {
    drawConnectors() {}
    drawLandmarks() {}
  },
  FilesetResolver: { forVisionTasks: mediaPipe.resolveFileset },
  HandLandmarker: { HAND_CONNECTIONS: [], createFromOptions: mediaPipe.createHand },
  FaceLandmarker: { FACE_LANDMARKS_TESSELATION: [], createFromOptions: mediaPipe.createFace },
}))

vi.mock('./lib/bundledDemo', () => ({
  loadBundledDemoTracks: bundledDemo.loadBundledDemoTracks,
}))

type FakeAudioParam = {
  value: number
  cancelScheduledValues: ReturnType<typeof vi.fn>
  setValueCurveAtTime: ReturnType<typeof vi.fn>
  setTargetAtTime: ReturnType<typeof vi.fn>
  setValueAtTime: ReturnType<typeof vi.fn>
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = []
  static isTypeSupported(type: string) {
    return type === 'audio/webm;codecs=opus'
  }

  readonly mimeType = 'audio/webm;codecs=opus'
  state: RecordingState = 'inactive'
  ondataavailable: ((event: BlobEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onstop: ((event: Event) => void) | null = null

  constructor() {
    FakeMediaRecorder.instances.push(this)
  }

  start() {
    this.state = 'recording'
  }

  stop() {
    this.state = 'inactive'
  }

  emitData(data: Blob) {
    this.ondataavailable?.({ data } as BlobEvent)
  }

  emitStop() {
    this.onstop?.(new Event('stop'))
  }
}

function createAudioCaptureStream() {
  const track = Object.assign(new EventTarget(), {
    kind: 'audio',
    readyState: 'live' as MediaStreamTrackState,
    stop: vi.fn(),
  }) as unknown as MediaStreamTrack
  return {
    getTracks: () => [track],
    getAudioTracks: () => [track],
    getVideoTracks: () => [],
  } as unknown as MediaStream
}

function audioParam(value = 0): FakeAudioParam {
  return { value, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }
}

class FakeAudioContext {
  currentTime = 1
  state: AudioContextState = 'running'
  destination = {} as AudioDestinationNode

  createDynamicsCompressor() {
    return {
      threshold: audioParam(),
      knee: audioParam(),
      ratio: audioParam(),
      attack: audioParam(),
      release: audioParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as DynamicsCompressorNode
  }

  createMediaElementSource() {
    return { connect: vi.fn() } as unknown as MediaElementAudioSourceNode
  }

  createBiquadFilter() {
    return {
      type: 'lowpass',
      Q: audioParam(),
      frequency: audioParam(),
      gain: audioParam(),
      connect: vi.fn(),
    } as unknown as BiquadFilterNode
  }

  createChannelSplitter() {
    return { connect: vi.fn() } as unknown as ChannelSplitterNode
  }

  createAnalyser() {
    return {
      fftSize: 0,
      smoothingTimeConstant: 0,
      frequencyBinCount: 32,
      getFloatTimeDomainData: vi.fn(),
      connect: vi.fn(),
    } as unknown as AnalyserNode
  }

  createGain() {
    return { context: this, gain: audioParam(), connect: vi.fn() } as unknown as GainNode
  }

  createMediaStreamDestination() {
    return { stream: createAudioCaptureStream() } as unknown as MediaStreamAudioDestinationNode
  }

  resume = vi.fn(() => Promise.resolve())
  close = vi.fn(() => {
    this.state = 'closed'
    return Promise.resolve()
  })
}

function createTrack() {
  const listeners = new Map<string, Set<EventListener>>()
  return {
    kind: 'video',
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn((name: string, listener: EventListener) => {
      const callbacks = listeners.get(name) ?? new Set<EventListener>()
      callbacks.add(listener)
      listeners.set(name, callbacks)
    }),
    removeEventListener: vi.fn((name: string, listener: EventListener) => {
      listeners.get(name)?.delete(listener)
    }),
    dispatch(name: string) {
      for (const listener of listeners.get(name) ?? []) listener(new Event(name))
    },
  }
}

function createStream(track = createTrack()) {
  return {
    stream: {
      getTracks: () => [track],
      getVideoTracks: () => [track],
      getAudioTracks: () => [],
    } as unknown as MediaStream,
    track,
  }
}

function buttonByName(container: HTMLElement, name: string) {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === name,
  )
  if (!button) throw new Error(`Button not found: ${name}`)
  return button
}

function flowStepButton(container: HTMLElement, name: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('.uv-flow-progress button')]
    .find((candidate) => candidate.textContent?.includes(name))
  if (!button) throw new Error(`Flow step not found: ${name}`)
  return button
}

function click(element: Element) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

async function flushPromises(count = 8) {
  for (let index = 0; index < count; index += 1) await Promise.resolve()
  if (count >= 8) await vi.dynamicImportSettled()
}

describe('Ultra Vision camera-first DJ flow', () => {
  let root: Root
  let container: HTMLDivElement
  let animationQueue: FrameRequestCallback[]
  let mediaPaused: WeakMap<HTMLMediaElement, boolean>
  let getUserMedia: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true
    animationQueue = []
    bundledDemo.loadBundledDemoTracks.mockReset()
    bundledDemo.loadBundledDemoTracks.mockResolvedValue([
      {
        beatsPerBar: 4,
        bpm: 120,
        file: new File(['deck-a'], 'neon-pulse.wav', { type: 'audio/wav' }),
        firstBarSeconds: 0,
        title: 'Neon Pulse',
      },
      {
        beatsPerBar: 4,
        bpm: 126,
        file: new File(['deck-b'], 'midnight-circuit.wav', { type: 'audio/wav' }),
        firstBarSeconds: 0,
        title: 'Midnight Circuit',
      },
    ])
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      animationQueue.push(callback)
      return animationQueue.length
    }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const bytes = url.includes('/hand_landmarker/')
        ? HAND_MODEL_BYTES
        : url.includes('/face_landmarker/')
          ? FACE_MODEL_BYTES
          : null
      if (bytes === null) throw new Error(`Unexpected fetch in integration test: ${url}`)
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(bytes),
      }
    }))
    vi.stubGlobal('crypto', {
      subtle: {
        digest: vi.fn(async (_algorithm: AlgorithmIdentifier, data: BufferSource) => {
          const bytes = ArrayBuffer.isView(data) ? data.byteLength : data.byteLength
          if (bytes === HAND_MODEL_BYTES) return hexBuffer(HAND_MODEL_SHA256)
          if (bytes === FACE_MODEL_BYTES) return hexBuffer(FACE_MODEL_SHA256)
          throw new Error(`Unexpected digest length in integration test: ${bytes}`)
        }),
      },
    })
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      value: FakeAudioContext,
    })
    FakeMediaRecorder.instances = []
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    mediaPipe.resolveFileset.mockResolvedValue({})
    mediaPipe.createHand.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ landmarks: [], handedness: [] })),
      close: vi.fn(),
    })
    mediaPipe.createFace.mockResolvedValue({
      detectForVideo: vi.fn(() => ({ faceLandmarks: [], faceBlendshapes: [] })),
      close: vi.fn(),
    })
    getUserMedia = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    })
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    })
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((file: File) => `blob:${file.name}`),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    })
    mediaPaused = new WeakMap()
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      mediaPaused.set(this, false)
      this.dispatchEvent(new Event('play'))
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      mediaPaused.set(this, true)
      this.dispatchEvent(new Event('pause'))
    })
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
      configurable: true,
      get() {
        return mediaPaused.get(this) ?? true
      },
    })
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get() {
        return 4
      },
    })
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn(() => ({
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })),
      })),
    })
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    })

    container = document.createElement('div')
    document.body.append(container)
    history.replaceState(null, '', '/classic')
    root = createRoot(container)
    await act(async () => root.render(<StrictMode><App /></StrictMode>))
    await act(async () => { await vi.dynamicImportSettled() })
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('plays the isolated Casa desk, edits cues and previews separate local takes', async () => {
    // jsdom has no animation clock. Exercise instant entry here and the fade in Chromium.
    vi.stubGlobal('matchMedia', (query: string) =>
      Object.assign(new EventTarget(), { matches: query.includes('prefers-reduced-motion') }))
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')) } },
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const label = (name: string) => container.querySelector<HTMLElement>('[aria-label="' + name + '"]')!
    const press = async (name: string) => {
      await act(async () => {
        click(label(name) ?? buttonByName(container, name))
        await flushPromises()
      })
    }
    const previous = location.href
    try {
      history.replaceState(null, '', '/fixed-demo')
      await act(async () => {
        root.render(<App key="casa" />)
        await flushPromises()
      })
      await act(async () => { await vi.dynamicImportSettled() })
      await press('Enter studio')
      await act(async () => { animationQueue.shift()?.(16); await flushPromises() })
      expect(container.querySelector('.court')).toBeNull()
      expect(getUserMedia).not.toHaveBeenCalled()
      for (const audio of container.querySelectorAll('audio')) {
        Object.defineProperty(audio, 'duration', { configurable: true, value: 60 })
        await act(async () => { audio.dispatchEvent(new Event('loadedmetadata')) })
      }
      await press('Play demo')
      expect(label('Pause Deck A')).toBeTruthy()
      await press('Control Deck B')
      expect(label('Control Deck B').getAttribute('aria-pressed')).toBe('true')
      await press('Select Deck A for hand control')
      await press('Play Deck B')
      await press('Pause Deck B')
      await press('Cue Deck B')
      await press('Mix tools')
      expect(container.querySelectorAll('.uv-waveform')).toHaveLength(1)
      await press('Set cue for Deck A')
      await press('BPM sync')
      await press('Align beats')
      await press('Deck A tap BPM')
      await press('Hands')
      await press('Swap hands')
      await press('Close mix tools')
      await press('Studio help')
      await press('Close help')
      await press('Record mix')
      await press('Audio only')
      const recorder = FakeMediaRecorder.instances.at(-1)!
      recorder.emitData(new Blob(['mix one'], { type: 'audio/webm' }))
      await press('Stop recording')
      await act(async () => { recorder.emitStop(); await flushPromises() })
      expect(container.querySelector('dialog a[download]')).toBeTruthy()
      const preview = container.querySelector<HTMLAudioElement>('dialog audio')!
      await act(async () => { await preview.play(); preview.pause() })
      await press('Keep for this tab')
      await press('Saved takes')
      await press('Take 1')
      await press('Discard')
      await press('Confirm discard')
      expect(label('Saved takes')).toBeNull()
      await press('Pause all')
      await press('Replay entrance')
      expect(container.querySelector('h1')?.textContent).toBe('Casa')
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
      history.replaceState(null, '', previous)
    }
  })

  async function loadDemoSet() {
    await act(async () => click(buttonByName(container, 'Use your own tracks')))
    await act(async () => {
      click(buttonByName(container, 'Try demo tracks'))
      animationQueue.shift()?.(16)
      await flushPromises()
    })
    expect(container.querySelector('h1')?.textContent).toBe('Load your tracks')
  }

  async function enterPerformance() {
    const play = vi.mocked(HTMLMediaElement.prototype.play)
    const playCallsBefore = play.mock.calls.length
    await act(async () => {
      click(buttonByName(container, 'Start performance'))
      await flushPromises()
    })
    expect(container.querySelector('h1')?.textContent).toBe('Perform with your hands')
    expect(play.mock.calls.length).toBeGreaterThan(playCallsBefore)
    return play.mock.calls.length - playCallsBefore
  }

  it('opens a playing demo with one click and never requests the camera', async () => {
    await act(async () => {
      click(buttonByName(container, 'Try demo now'))
      animationQueue.shift()?.(16)
      await flushPromises()
    })
    expect(container.querySelector('.uv-performance-workspace')).not.toBeNull()
    expect(container.querySelector('audio')?.paused).toBe(false)
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(buttonByName(container, 'Start camera').closest('.uv-camera-entry')).not.toBeNull()
  })

  it('starts and cancels the camera directly from the demo without interrupting music', async () => {
    let resolveCamera!: (stream: MediaStream) => void
    getUserMedia.mockReturnValueOnce(new Promise<MediaStream>((resolve) => { resolveCamera = resolve }))
    await act(async () => {
      click(buttonByName(container, 'Try demo now'))
      animationQueue.shift()?.(16)
      await flushPromises()
    })
    await act(async () => {
      click(buttonByName(container, 'Start camera'))
      await flushPromises()
    })
    expect(getUserMedia).toHaveBeenCalledOnce()
    expect(buttonByName(container, 'Cancel camera').closest('.uv-camera-entry')).not.toBeNull()
    await act(async () => click(buttonByName(container, 'Cancel camera')))
    expect(buttonByName(container, 'Start camera')).toBeTruthy()
    const { stream, track } = createStream()
    await act(async () => { resolveCamera(stream); await flushPromises() })
    expect(track.stop).toHaveBeenCalledOnce()
    expect(container.querySelector('audio')?.paused).toBe(false)
    expect(container.querySelector('.uv-performance-workspace')).not.toBeNull()
  })

  it('keeps performing when an earlier camera request finishes after the demo starts', async () => {
    let resolveCamera!: (stream: MediaStream) => void
    getUserMedia.mockReturnValueOnce(new Promise<MediaStream>((resolve) => { resolveCamera = resolve }))
    await act(async () => {
      click(buttonByName(container, 'Allow camera'))
      await flushPromises()
    })
    await act(async () => {
      click(buttonByName(container, 'Try demo now'))
      animationQueue.shift()?.(16)
      await flushPromises()
    })
    expect(container.querySelector('.uv-performance-workspace')).not.toBeNull()
    await act(async () => { resolveCamera(createStream().stream); await flushPromises() })
    expect(container.querySelector('.uv-performance-workspace')).not.toBeNull()
    expect(container.querySelector('h1')?.textContent).toBe('Perform with your hands')
  })

  it('starts with a centered, privacy-clear camera step', () => {
    expect(container.querySelector('h1')?.textContent).toBe('Your browser. Your DJ booth.')
    expect(container.querySelector('.uv-flow-progress button.active')?.textContent).toContain('Camera')
    expect(buttonByName(container, 'Allow camera')).toBeTruthy()
    expect(buttonByName(container, 'Try demo now')).toBeTruthy()
    expect(container.textContent).toContain('No video leaves your browser')
    expect(container.querySelectorAll('video')).toHaveLength(1)
    expect(container.querySelector('.uv-track-loader')).toBeNull()
    expect(container.querySelector('.uv-performance-workspace')).toBeNull()
  })

  it('waits for two steady hands, then confirms before advancing with the same camera', async () => {
    const { stream } = createStream()
    getUserMedia.mockResolvedValue(stream)
    const originalVideo = container.querySelector('video')!
    const hand = (x: number) => Array.from({ length: 21 }, (_, index) => ({ x, y: 0.5 - index * .01, z: 0 }))
    const detectForVideo = vi.fn(() => ({ landmarks: [hand(.3)], handedness: [] }))
    mediaPipe.createHand.mockResolvedValue({ detectForVideo, close: vi.fn() })
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
    async function frame(time: number, hands: number) {
      clock.mockReturnValue(time)
      originalVideo.currentTime = time / 1_000
      detectForVideo.mockReturnValue({ landmarks: [hand(.3), hand(.7)].slice(0, hands), handedness: [] })
      await act(async () => animationQueue.shift()?.(time))
    }

    await act(async () => {
      click(buttonByName(container, 'Allow camera'))
      await flushPromises()
    })

    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(container.querySelector('h1')?.textContent).toBe('Raise both hands')
    expect(flowStepButton(container, 'Load Tracks').disabled).toBe(true)
    expect(container.textContent).toContain('0 of 2 hands detected')
    await frame(100, 1)
    expect(container.textContent).toContain('1 of 2 hands detected')
    await frame(200, 2)
    await frame(400, 1)
    await frame(500, 2)
    await frame(700, 2)
    expect(container.querySelector('h1')?.textContent).toBe('Raise both hands')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await frame(1_000, 2)
      expect(container.querySelector('.uv-hand-check[data-confirmed="true"]')?.textContent).toBe('Hand tracking ready')
      expect(container.querySelector('h1')?.textContent).toBe('Hands detected')
      await act(async () => { vi.advanceTimersByTime(800); await flushPromises() })
    } finally {
      vi.useRealTimers()
    }
    expect(container.querySelector('h1')?.textContent).toBe('Load your tracks')
    expect(container.querySelector('video')).toBe(originalVideo)
    expect(container.textContent).toContain('Camera ready')
    expect(container.textContent).toContain('Deck B is optional')
    expect(document.activeElement).toBe(container.querySelector('h1'))
  })

  it('uses the trusted Start performance click to unlock sound and syncs reversibly', async () => {
    await loadDemoSet()
    expect(container.textContent).toContain('Neon Pulse')
    expect(container.textContent).toContain('Midnight Circuit')
    expect(container.querySelectorAll('.uv-track-slot.loaded')).toHaveLength(2)
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()

    expect(await enterPerformance()).toBe(2)

    expect(container.querySelectorAll('.uv-waveform')).toHaveLength(2)
    expect(container.querySelectorAll('.uv-performance-target')).toHaveLength(6)
    expect(container.querySelector('[aria-label="Selected performance deck"]')).toBeTruthy()
    expect(container.querySelector('[aria-label="Deck A hand controls"]')).toBeTruthy()
    expect(container.querySelectorAll('button[aria-label="Toggle BPM Sync"]')).toHaveLength(1)
    const airMix = container.querySelector<HTMLButtonElement>('button[aria-label="Start Demo Air Mix"]')
    expect(airMix).toBeTruthy()
    expect(airMix?.disabled).toBe(false)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Record audio-only master mix"]'))
      .toBeTruthy()
    expect(container.textContent).not.toContain('Crossfader')
    expect(container.textContent).not.toContain('Full mixer')

    const sync = container.querySelector<HTMLButtonElement>('button[aria-label="Toggle BPM Sync"]')
    if (!sync) throw new Error('BPM Sync was not rendered.')
    await act(async () => click(sync))
    expect(sync.getAttribute('aria-pressed')).toBe('true')
    expect(sync.textContent).toContain('MATCHED')
    expect(sync.getAttribute('title')).toContain('Deck B follows Deck A at 120.0 BPM')
    await act(async () => click(sync))
    expect(sync.getAttribute('aria-pressed')).toBe('false')
    expect(sync.textContent).toContain('READY')
    expect(sync.getAttribute('title')).toBe('Original BPMs restored')
  })

  it('locks navigation and track replacement while performance audio is starting', async () => {
    await loadDemoSet()
    let releasePlayback!: () => void
    const playbackGate = new Promise<void>((resolve) => {
      releasePlayback = resolve
    })
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      mediaPaused.set(this, false)
      this.dispatchEvent(new Event('play'))
      return playbackGate
    })

    await act(async () => {
      click(buttonByName(container, 'Start performance'))
      await flushPromises(2)
    })

    expect(buttonByName(container, 'Enabling sound…')).toHaveProperty('disabled', true)
    expect(buttonByName(container, 'Try demo tracks')).toHaveProperty('disabled', true)
    expect(buttonByName(container, 'Replace Deck A')).toHaveProperty('disabled', true)
    expect(buttonByName(container, 'Replace Deck B')).toHaveProperty('disabled', true)
    expect(flowStepButton(container, 'Camera').disabled).toBe(true)
    expect(flowStepButton(container, 'Load Tracks').disabled).toBe(true)
    expect(flowStepButton(container, 'Perform').disabled).toBe(true)

    await act(async () => {
      releasePlayback()
      await flushPromises()
    })
    expect(container.querySelector('h1')?.textContent).toBe('Perform with your hands')
  })

  it('allows one local track to continue while keeping Deck B and BPM Sync optional', async () => {
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!fileInput) throw new Error('Deck A file input was not rendered.')
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: [new File(['single'], 'single-track.mp3', { type: 'audio/mpeg' })],
    })
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
      await flushPromises()
    })
    await act(async () => click(flowStepButton(container, 'Load Tracks')))
    expect(container.textContent).toContain('Deck B · optional')
    expect((buttonByName(container, 'Start performance') as HTMLButtonElement).disabled).toBe(false)
    expect(await enterPerformance()).toBe(1)
    const [deckA] = [...container.querySelectorAll('audio')]
    expect(deckA.paused).toBe(false)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label^="Play Deck A"]')?.disabled)
      .toBe(false)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label^="Play Deck B"]')?.disabled)
      .toBe(true)
  })

  it('keeps CUE separate from PLAY and returns only the selected deck to the start', async () => {
    await loadDemoSet()
    await enterPerformance()
    const [deckA, deckB] = [...container.querySelectorAll('audio')]
    Object.defineProperty(deckA, 'currentTime', { configurable: true, writable: true, value: 42 })
    Object.defineProperty(deckB, 'currentTime', { configurable: true, writable: true, value: 17 })

    const playA = container.querySelector<HTMLButtonElement>('button[aria-label^="Play Deck A"]')
    const cueA = container.querySelector<HTMLButtonElement>('button[aria-label^="Cue Deck A"]')
    if (!playA || !cueA) throw new Error('Deck A transport targets were not rendered.')

    expect(deckA.paused).toBe(false)
    await act(async () => click(playA))
    expect(deckA.paused).toBe(true)
    await act(async () => {
      click(playA)
      await Promise.resolve()
    })
    expect(deckA.paused).toBe(false)
    await act(async () => click(cueA))
    expect(deckA.paused).toBe(true)
    expect(deckA.currentTime).toBe(0)
    expect(deckB.currentTime).toBe(17)
    expect(container.textContent).toContain('VOLUME')
    expect(container.textContent).toContain('FILTER')
  })

  it('selects one deck and toggles its left-volume and right-filter controls independently', async () => {
    await loadDemoSet()
    await enterPerformance()

    const volume = container.querySelector<HTMLButtonElement>('[data-air-target="volume"]')
    const filter = container.querySelector<HTMLButtonElement>('[data-air-target="filter"]')
    const deckA = buttonByName(container, 'Deck A') as HTMLButtonElement
    const deckB = buttonByName(container, 'Deck B') as HTMLButtonElement
    const cueB = container.querySelector<HTMLButtonElement>('button[aria-label^="Cue Deck B"]')
    const swapHands = buttonByName(container, 'Swap hands') as HTMLButtonElement
    if (!volume || !filter || !deckA || !deckB || !cueB || !swapHands) {
      throw new Error('Selected-deck performance controls were not rendered.')
    }

    expect(deckA.getAttribute('aria-pressed')).toBe('true')
    expect(deckB.getAttribute('aria-pressed')).toBe('false')
    expect(volume.getAttribute('aria-pressed')).toBe('true')
    expect(filter.getAttribute('aria-pressed')).toBe('true')

    await act(async () => click(volume))
    expect(volume.getAttribute('aria-pressed')).toBe('false')
    expect(filter.getAttribute('aria-pressed')).toBe('true')
    await act(async () => click(volume))
    expect(volume.getAttribute('aria-pressed')).toBe('true')

    await act(async () => click(filter))
    expect(volume.getAttribute('aria-pressed')).toBe('true')
    expect(filter.getAttribute('aria-pressed')).toBe('false')
    await act(async () => click(filter))
    expect(filter.getAttribute('aria-pressed')).toBe('true')

    await act(async () => click(deckB))
    expect(deckA.getAttribute('aria-pressed')).toBe('false')
    expect(deckB.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('[aria-label="Deck B hand controls"]')).toBeTruthy()
    expect(volume.getAttribute('aria-pressed')).toBe('true')
    expect(filter.getAttribute('aria-pressed')).toBe('true')

    await act(async () => click(cueB))
    expect(deckB.getAttribute('aria-pressed')).toBe('true')
    expect(volume.getAttribute('aria-pressed')).toBe('true')
    expect(filter.getAttribute('aria-pressed')).toBe('true')

    expect(swapHands.getAttribute('aria-pressed')).toBe('false')
    await act(async () => click(swapHands))
    expect(swapHands.getAttribute('aria-pressed')).toBe('true')
    await act(async () => click(swapHands))
    expect(swapHands.getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps BPM Sync honest when only one deck is available', async () => {
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!fileInput) throw new Error('Deck A file input was not rendered.')
    const file = new File(['single'], 'single-track.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] })

    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
      await flushPromises()
    })
    await act(async () => click(flowStepButton(container, 'Load Tracks')))
    await enterPerformance()

    const sync = container.querySelector<HTMLButtonElement>('.uv-bpm-sync')
    expect(sync?.disabled).toBe(true)
    expect(sync?.getAttribute('aria-label')).toContain('Load Deck B')
    const airMix = container.querySelector<HTMLButtonElement>('button[aria-label="Start Assisted Fade"]')
    expect(airMix?.disabled).toBe(true)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label^="Play Deck B"]')?.disabled)
      .toBe(true)
  })

  it('keeps a ten-track private crate and loads any selection into either deck', async () => {
    await loadDemoSet()
    const crateInput = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')
    if (!crateInput) throw new Error('Local crate input was not rendered.')
    const files = Array.from({ length: 12 }, (_, index) => new File(
      ['audio'],
      `Kaan Track ${index + 1}.mp3`,
      { type: 'audio/mpeg', lastModified: index + 1 },
    ))
    Object.defineProperty(crateInput, 'files', { configurable: true, value: files })

    await act(async () => {
      crateInput.dispatchEvent(new Event('change', { bubbles: true }))
      await flushPromises()
    })

    expect(container.textContent).toContain('10 tracks ready')
    expect(container.textContent).toContain('Using the first 10 supported tracks.')
    expect(container.querySelectorAll('.uv-local-crate li')).toHaveLength(10)
    expect(container.querySelector('button[aria-label="Load Kaan Track 11 into Deck A"]')).toBeNull()

    await act(async () => {
      click(container.querySelector('button[aria-label="Load Kaan Track 4 into Deck A"]')!)
      await flushPromises()
    })
    expect(container.querySelector('.uv-track-slot.deck-a')?.textContent).toContain('Kaan Track 4')

    await act(async () => {
      click(container.querySelector('button[aria-label="Load Kaan Track 7 into Deck B"]')!)
      await flushPromises()
    })
    expect(container.querySelector('.uv-track-slot.deck-b')?.textContent).toContain('Kaan Track 7')

    await act(async () => {
      click(buttonByName(container, 'Vision'))
      await flushPromises()
    })
    await act(async () => {
      click(buttonByName(container, 'DJ Room'))
      await flushPromises()
    })
    await act(async () => click(buttonByName(container, 'Use your own tracks')))
    expect(container.querySelectorAll('.uv-local-crate li')).toHaveLength(10)
    await act(async () => click(container.querySelector('button[aria-label="Remove Kaan Track 4 from crate"]')!))
    expect(container.querySelectorAll('.uv-local-crate li')).toHaveLength(9)
    expect(container.querySelector('.uv-track-slot.deck-a')?.textContent).toContain('Kaan Track 4')
    const nextInput = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!
    Object.defineProperty(nextInput, 'files', { configurable: true, value: [files[0], files[10]] })
    await act(async () => nextInput.dispatchEvent(new Event('change', { bubbles: true })))
    expect(container.querySelectorAll('.uv-local-crate li')).toHaveLength(10)
    expect(container.querySelector('button[aria-label="Load Kaan Track 11 into Deck B"]')).toBeTruthy()
  })

  it('shows an honest, cancellable Demo Air Mix rail without claiming phrase lock', async () => {
    await loadDemoSet()
    await enterPerformance()
    await act(async () => flushPromises())
    const airMix = container.querySelector<HTMLButtonElement>('button[aria-label="Start Demo Air Mix"]')
    if (!airMix) throw new Error('Demo Air Mix control was not rendered.')

    await act(async () => {
      click(airMix)
      await flushPromises()
    })

    const rail = container.querySelector<HTMLElement>('.uv-air-mix-rail')
    expect(rail).toBeTruthy()
    expect(rail?.textContent).toContain('Demo Air Mix')
    expect(rail?.textContent).toContain('next authored bar')
    expect(rail?.textContent).not.toMatch(/phrase-perfect|beat-perfect/i)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Cancel Demo Air Mix"]'))
      .toBeTruthy()
    expect(rail?.querySelector('progress')).toBeTruthy()

    await act(async () => click(buttonByName(container, 'Cancel')))
    expect(container.querySelector('.uv-air-mix-rail')).toBeNull()
  })

  it('cancels Air Mix when leaving the performance screen', async () => {
    await loadDemoSet()
    await enterPerformance()
    const airMix = container.querySelector<HTMLButtonElement>('button[aria-label="Start Demo Air Mix"]')
    if (!airMix) throw new Error('Demo Air Mix control was not rendered.')

    await act(async () => {
      click(airMix)
      await flushPromises()
    })
    expect(container.querySelector('.uv-air-mix-rail')).toBeTruthy()

    await act(async () => { click(buttonByName(container, 'Vision')); await vi.dynamicImportSettled() })
    await act(async () => click(buttonByName(container, 'DJ Room')))

    expect(container.querySelector('.uv-air-mix-rail')).toBeNull()
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Cancel Demo Air Mix"]'))
      .toBeNull()
    expect(container.querySelector('h1')?.textContent).toBe('Perform with your hands')
    expect(container.querySelector<HTMLButtonElement>('button[aria-label^="Play Deck A"]')
      ?.textContent).toContain('PAUSE')
    expect(container.querySelector<HTMLButtonElement>('button[aria-label^="Play Deck B"]')
      ?.textContent).toContain('PLAY')
  })

  it('records the local audio master, then offers preview, download, and discard', async () => {
    await loadDemoSet()
    await enterPerformance()
    const record = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Record audio-only master mix"]',
    )
    if (!record) throw new Error('Local replay control was not rendered.')

    await act(async () => {
      click(record)
      await flushPromises()
    })

    expect(container.querySelector<HTMLButtonElement>(
      'button[aria-label="Stop audio-only master mix recording"]',
    )).toBeTruthy()
    expect(buttonByName(container, 'Vision')?.disabled).toBe(true)
    expect(container.textContent).toContain('0:00')
    const recorder = FakeMediaRecorder.instances.at(-1)
    if (!recorder) throw new Error('Local MediaRecorder was not created.')
    recorder.emitData(new Blob(['master mix'], { type: 'audio/webm' }))

    await act(async () => {
      click(container.querySelector<HTMLButtonElement>(
        'button[aria-label="Stop audio-only master mix recording"]',
      )!)
      recorder.emitStop()
      await flushPromises()
    })

    const dialog = container.querySelector<HTMLDialogElement>('.uv-replay-sheet')
    expect(buttonByName(container, 'Vision')?.disabled).toBe(false)
    expect(dialog?.open).toBe(true)
    expect(dialog?.textContent).toContain('Your master mix is ready')
    expect(dialog?.textContent).toContain('Audio only. Save a copy before closing this tab.')
    expect(dialog?.querySelector('audio[controls]')).toBeTruthy()
    expect(dialog?.querySelector<HTMLAnchorElement>('a[download]')?.textContent).toContain('Download')

    await act(async () => click(buttonByName(container, 'Keep for this tab')))
    expect(dialog?.open).toBe(false)
    await act(async () => click(buttonByName(container, 'Vision')))
    await act(async () => click(buttonByName(container, 'DJ Room')))
    expect(container.querySelector('.uv-replay-sheet')).toBeNull()
    await act(async () => click(buttonByName(container, 'Replay')))
    expect(container.querySelector<HTMLDialogElement>('.uv-replay-sheet')?.open).toBe(true)

    await act(async () => click(buttonByName(container, 'Discard')))
    expect(container.querySelector('.uv-replay-sheet')).toBeNull()
  })

  it('shows a recoverable camera error and retries without losing the flow', async () => {
    const { stream, track } = createStream()
    getUserMedia
      .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      .mockResolvedValueOnce(stream)

    await act(async () => {
      click(buttonByName(container, 'Allow camera'))
      await flushPromises()
    })
    expect(container.textContent).toContain('Camera permission was blocked')
    expect(buttonByName(container, 'Retry camera')).toBeTruthy()

    await act(async () => {
      click(buttonByName(container, 'Retry camera'))
      await flushPromises()
    })
    expect(container.querySelector('h1')?.textContent).toBe('Raise both hands')
    expect(getUserMedia).toHaveBeenCalledTimes(2)

    await act(async () => click(buttonByName(container, 'Continue without camera')))
    expect(container.querySelector('h1')?.textContent).toBe('Load your tracks')
    expect(container.textContent).toContain('Manual demo mode')
    expect(track.stop).toHaveBeenCalledTimes(1)
  })

  it('keeps one camera stream alive when moving between DJ Room and Vision', async () => {
    const { stream, track } = createStream()
    getUserMedia.mockResolvedValue(stream)
    await act(async () => { click(buttonByName(container, 'Vision')); await vi.dynamicImportSettled() })
    await act(async () => {
      click(buttonByName(container, 'Start camera'))
      await flushPromises()
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)

    await act(async () => click(buttonByName(container, 'DJ Room')))
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('Camera ready')

    await act(async () => { click(buttonByName(container, 'Vision')); await vi.dynamicImportSettled() })
    await act(async () => click(buttonByName(container, 'Stop camera')))
    expect(track.stop).toHaveBeenCalledTimes(1)
  })

  it('cancels pending demo generation when the performer leaves DJ Room', async () => {
    let generationSignal: AbortSignal | undefined
    bundledDemo.loadBundledDemoTracks.mockImplementationOnce(
      ({ signal }: { signal?: AbortSignal }) => new Promise((_, reject) => {
        generationSignal = signal
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      }),
    )

    await act(async () => {
      click(buttonByName(container, 'Try demo now'))
      animationQueue.shift()?.(16)
      await flushPromises()
    })
    expect(generationSignal?.aborted).toBe(false)
    await act(async () => {
      click(buttonByName(container, 'Vision'))
      await flushPromises(4)
    })
    expect(generationSignal?.aborted).toBe(true)
  })
})
