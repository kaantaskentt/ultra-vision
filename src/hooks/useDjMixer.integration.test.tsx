/** @vitest-environment jsdom */

import { act, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bipolarFilterFrequencies,
  bipolarFilterResonance,
  channelGainFromPercent,
  DJ_NEUTRAL_VALUES,
  MAX_TRACK_ANALYSIS_BYTES,
  useDjMixer,
} from './useDjMixer'
import {
  FILTER_GESTURE_RELEASE_MS,
  GESTURE_CLUTCH_FIST_RELEASE_MS,
  GESTURE_CLUTCH_LOST_RELEASE_MS,
} from '../lib/gestureController'
import type { HandSummary } from '../lib/vision'

type Mixer = ReturnType<typeof useDjMixer>

type FakeAudioParam = {
  value: number
  cancelScheduledValues: ReturnType<typeof vi.fn>
  setValueCurveAtTime: ReturnType<typeof vi.fn>
  setTargetAtTime: ReturnType<typeof vi.fn>
  setValueAtTime: ReturnType<typeof vi.fn>
}

type FakeFilter = {
  gain: FakeAudioParam
  type: BiquadFilterType
  Q: FakeAudioParam
  frequency: FakeAudioParam
  connect: ReturnType<typeof vi.fn>
}

type FakeGain = {
  disconnect: ReturnType<typeof vi.fn>
  gain: FakeAudioParam
  connect: ReturnType<typeof vi.fn>
}

type FakeAnalyser = {
  fftSize: number
  smoothingTimeConstant: number
  frequencyBinCount: number
  getFloatTimeDomainData: ReturnType<typeof vi.fn>
  connect: ReturnType<typeof vi.fn>
}

type FakeCompressor = {
  threshold: FakeAudioParam
  knee: FakeAudioParam
  ratio: FakeAudioParam
  attack: FakeAudioParam
  release: FakeAudioParam
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

type FakeMediaDestination = {
  stream: MediaStream
  track: MediaStreamTrack & { stop: ReturnType<typeof vi.fn> }
}

function createAudioParam(value = 0): FakeAudioParam {
  return { value, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []

  currentTime = 4
  state: AudioContextState = 'running'
  destination = {} as AudioDestinationNode
  filters: FakeFilter[] = []
  gains: FakeGain[] = []
  analysers: FakeAnalyser[] = []
  compressors: FakeCompressor[] = []
  mediaDestinations: FakeMediaDestination[] = []

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  createDynamicsCompressor() {
    const compressor: FakeCompressor = {
      threshold: createAudioParam(),
      knee: createAudioParam(),
      ratio: createAudioParam(),
      attack: createAudioParam(),
      release: createAudioParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }
    this.compressors.push(compressor)
    return compressor as unknown as DynamicsCompressorNode
  }

  createMediaStreamDestination() {
    const track = {
      kind: 'audio',
      readyState: 'live',
      stop: vi.fn(),
    } as unknown as MediaStreamTrack & { stop: ReturnType<typeof vi.fn> }
    const stream = {
      getTracks: () => [track],
      getAudioTracks: () => [track],
      getVideoTracks: () => [],
    } as unknown as MediaStream
    const destination = { stream, track }
    this.mediaDestinations.push(destination)
    return destination as unknown as MediaStreamAudioDestinationNode
  }

  createMediaElementSource() {
    return { connect: vi.fn() } as unknown as MediaElementAudioSourceNode
  }

  createBiquadFilter() {
    const filter: FakeFilter = {
      type: 'lowpass',
      gain: createAudioParam(),
      Q: createAudioParam(),
      frequency: createAudioParam(),
      connect: vi.fn(),
    }
    this.filters.push(filter)
    return filter as unknown as BiquadFilterNode
  }

  createChannelSplitter() {
    return { connect: vi.fn() } as unknown as ChannelSplitterNode
  }

  createAnalyser() {
    const analyser: FakeAnalyser = {
      fftSize: 0,
      smoothingTimeConstant: 0,
      frequencyBinCount: 32,
      getFloatTimeDomainData: vi.fn(),
      connect: vi.fn(),
    }
    this.analysers.push(analyser)
    return analyser as unknown as AnalyserNode
  }

  createGain() {
    const gain: FakeGain = {
      disconnect: vi.fn(),
      gain: createAudioParam(),
      connect: vi.fn(),
    }
    this.gains.push(gain)
    return gain as unknown as GainNode
  }

  resume = vi.fn(() => Promise.resolve())
  close = vi.fn(() => {
    this.state = 'closed'
    return Promise.resolve()
  })
}

function createAudioElement() {
  return {
    preservesPitch: true,
    paused: true,
    duration: 180,
    currentTime: 0,
    playbackRate: 1,
    muted: false,
    src: '',
    pause: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
    load: vi.fn(),
  } as unknown as HTMLAudioElement
}

function Harness({ onUpdate, studio }: { onUpdate: (mixer: Mixer) => void; studio?: boolean }) {
  const mixer = useDjMixer(studio)
  useLayoutEffect(() => {
    onUpdate(mixer)
  })
  return null
}

function createEventAudioElement() {
  const audio = new EventTarget() as EventTarget & HTMLAudioElement
  let paused = true
  Object.assign(audio, {
    preservesPitch: true,
    duration: 180,
    currentTime: 0,
    playbackRate: 1,
    muted: false,
    src: '',
    loop: false,
    load: vi.fn(),
  })
  Object.defineProperty(audio, 'paused', {
    configurable: true,
    get: () => paused,
  })
  audio.play = vi.fn(async () => {
    if (!paused) return
    paused = false
    audio.dispatchEvent(new Event('play'))
  })
  audio.pause = vi.fn(() => {
    if (paused) return
    paused = true
    audio.dispatchEvent(new Event('pause'))
  })
  return audio
}

function MeterHarness({
  audioA,
  audioB,
  onUpdate,
}: {
  audioA: HTMLAudioElement
  audioB: HTMLAudioElement
  onUpdate: (mixer: Mixer) => void
}) {
  const mixer = useDjMixer()
  const { setAudioElement } = mixer
  useLayoutEffect(() => {
    setAudioElement('a', audioA)
    setAudioElement('b', audioB)
    return () => {
      setAudioElement('a', null)
      setAudioElement('b', null)
    }
  }, [audioA, audioB, setAudioElement])
  useLayoutEffect(() => {
    onUpdate(mixer)
  })
  return null
}

function openHand(
  wristAngle: number,
  options: { fingers?: number; x?: number; y?: number } = {},
) {
  return {
    detected: true,
    x: options.x ?? 0.5,
    y: options.y ?? 0.5,
    wristAngle,
    openFingers: options.fingers ?? 5,
  }
}

function closedHand(wristAngle = 0) {
  return { ...openHand(wristAngle), openFingers: 0 }
}

const noHand = {
  detected: false,
  x: 0.5,
  y: 0.5,
  wristAngle: 0,
  openFingers: 0,
}

function trackedHand(
  physicalHand: 'Left' | 'Right',
  options: { y?: number; wristAngle?: number; fingers?: number } = {},
): HandSummary {
  const fingers = options.fingers ?? 5
  // Inference receives raw, unmirrored video, so MediaPipe's selfie-oriented
  // handedness label is opposite the physical hand used by the test scenario.
  const rawLabel = physicalHand === 'Left' ? 'Right' : 'Left'
  return {
    id: `${physicalHand}-0`,
    label: rawLabel,
    count: fingers,
    raised: {
      thumb: fingers >= 5,
      index: fingers >= 1,
      middle: fingers >= 2,
      ring: fingers >= 3,
      pinky: fingers >= 4,
    },
    x: physicalHand === 'Left' ? 0.3 : 0.7,
    y: options.y ?? 0.5,
    pointerX: physicalHand === 'Left' ? 0.3 : 0.7,
    pointerY: options.y ?? 0.5,
    wristAngle: options.wristAngle ?? 0,
  }
}

describe('DJ mixer filter gesture integration', () => {
  let root: Root
  let container: HTMLDivElement
  let current: Mixer
  let mounted: boolean

  beforeEach(async () => {
    vi.useFakeTimers()
    FakeAudioContext.instances = []
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      value: FakeAudioContext,
    })
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:test-track'),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    })
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    ;(
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true

    container = document.createElement('div')
    root = createRoot(container)
    mounted = true
    await act(async () => {
      root.render(<Harness onUpdate={(mixer) => (current = mixer)} />)
    })
    await act(async () => {
      vi.advanceTimersByTime(1_000)
      current.setAudioElement('a', createAudioElement())
      await current.loadFile(
        'a',
        new File(['demo'], 'demo.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })
    await act(async () => {
      current.setDeckFilter('a', 82)
    })
    await act(async () => {
      await current.togglePlayback('a')
    })
    await act(async () => {
      current.selectControl('filter', 'a')
      current.setPerformanceGestureInputEnabled(true)
    })
  })

  afterEach(async () => {
    if (mounted) await act(async () => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('grabs a non-neutral filter without jumping, survives finger-count flicker, and resets after a deliberate fist release', async () => {
    await act(async () => current.handleGestureFrame(openHand(0)))
    expect(current.decks.a.filter).toBe(82)
    expect(current.gestureStatus).toContain('grabbed at 82%')
    expect(current.gesturePhase).toBe('armed')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand((3 * Math.PI) / 180))
    })
    expect(current.decks.a.filter).toBe(82)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand((-25 * Math.PI) / 180, { fingers: 2 }))
    })
    expect(current.decks.a.filter).toBe(74)
    expect(current.gestureStatus).toContain('close fist to return to 50%')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(closedHand((-25 * Math.PI) / 180))
    })
    expect(current.decks.a.filter).toBe(74)
    expect(current.gestureStatus).toBe('Keep your fist closed to release')

    const context = FakeAudioContext.instances[0]
    const moved = bipolarFilterFrequencies(74)
    const movedQ = bipolarFilterResonance(74)
    expect(context.filters[0].frequency.setTargetAtTime).toHaveBeenLastCalledWith(
      moved.highpass,
      4,
      0.045,
    )
    expect(context.filters[1].frequency.setTargetAtTime).toHaveBeenLastCalledWith(
      moved.lowpass,
      4,
      0.045,
    )
    expect(context.filters[0].Q.setTargetAtTime).toHaveBeenLastCalledWith(movedQ, 4, 0.045)

    await act(async () => {
      vi.advanceTimersByTime(GESTURE_CLUTCH_FIST_RELEASE_MS)
      current.handleGestureFrame(closedHand((-25 * Math.PI) / 180))
    })
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
    expect(current.gestureStatus).toBe('Deck A filter returned to neutral')
    expect(vi.getTimerCount()).toBe(0)

    expect(context.filters).toHaveLength(2)
    expect(context.filters[0].frequency.setTargetAtTime).toHaveBeenLastCalledWith(20, 4, 0.12)
    expect(context.filters[1].frequency.setTargetAtTime).toHaveBeenLastCalledWith(
      20_000,
      4,
      0.12,
    )

    await act(async () => {
      vi.advanceTimersByTime(1)
      current.handleGestureFrame(openHand((-25 * Math.PI) / 180))
    })
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
    expect(current.gestureStatus).toContain('grabbed at 50%')
    expect(current.gesturePhase).toBe('armed')
  })

  it('lets both hands control the selected deck at the same time', async () => {
    await act(async () => {
      current.setAudioElement('b', createAudioElement())
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })
    await act(async () => {
      current.setDeckVolume('a', 82)
      current.setDeckFilter('a', 50)
      current.setDeckFilter('b', 50)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.5 }),
        trackedHand('Right', { wristAngle: 0 }),
      ])
    })
    expect(current.decks.a.volume).toBe(82)
    expect(current.decks.a.filter).toBe(50)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.3 }),
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.volume).toBeGreaterThan(82)
    expect(current.decks.a.filter).not.toBe(50)
    expect(current.decks.b.volume).toBe(82)
    expect(current.decks.b.filter).toBe(50)
    expect(current.gestureStatus).toContain('Left volume')
    expect(current.gestureStatus).toContain('Right filter')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([trackedHand('Left', { y: 0.3 })])
    })
    const heldVolume = current.decks.a.volume
    expect(current.decks.a.filter).not.toBe(50)

    await act(async () => {
      vi.advanceTimersByTime(FILTER_GESTURE_RELEASE_MS)
    })
    expect(current.decks.a.filter).toBe(50)
    expect(current.decks.a.volume).toBe(heldVolume)
  })

  it('ignores sideways movement, finger movement and rotation for volume; only wrist height changes it', async () => {
    await act(async () => { current.setDeckVolume('a', 50); current.setDeckFilter('a', 50) })
    for (let frame = 0; frame < 8; frame++) {
      await act(async () => {
        vi.advanceTimersByTime(80)
        current.handleHandsFrame([
          { ...trackedHand('Left'), x: .2 + frame * .04, y: .5 - frame * .025, controlY: .6, wristAngle: frame * .1 },
          { ...trackedHand('Right'), x: .8 - frame * .04, y: .5, wristAngle: 0 },
        ])
      })
      expect(current.decks.a.volume).toBe(50)
      expect(current.decks.a.filter).toBe(50)
      expect(current.trackedHands.left?.label).toBe('Right')
      expect(current.trackedHands.right?.label).toBe('Left')
      expect(current.performanceControls).toEqual({ volume: true, filter: true })
    }
    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        { ...trackedHand('Left'), x: .52, y: .3, controlY: .4 },
        { ...trackedHand('Right'), x: .48, y: .5, wristAngle: 0 },
      ])
    })
    // A deliberate wrist move is audible in the first sample but still eases in.
    expect(current.decks.a.volume).toBeGreaterThan(65)
    expect(current.decks.a.volume).toBeLessThan(73)
    expect(current.decks.a.filter).toBe(50)
  })

  it('returns to the pickup value and preserves control through a two-finger sample', async () => {
    const frame = (height: number, angle: number, fingers = 5) => current.handleHandsFrame([
      trackedHand('Left', { y: height, fingers }),
      trackedHand('Right', { wristAngle: angle, fingers }),
    ])
    await act(async () => {
      current.setDeckVolume('a', 60)
      current.setDeckFilter('a', 50)
      frame(0.5, 0)
      vi.advanceTimersByTime(60)
      frame(0.35, 0.45, 2)
    })
    expect(current.decks.a.volume).toBeGreaterThan(60)
    expect(current.decks.a.filter).toBeGreaterThan(50)
    await act(async () => {
      for (let index = 0; index < 12; index += 1) {
        vi.advanceTimersByTime(40)
        frame(0.5, 0)
      }
    })
    expect(current.decks.a.volume).toBe(60)
    expect(current.decks.a.filter).toBe(50)
  })

  it('re-anchors on sensitivity changes and lets a manual move own just its axis', async () => {
    const frame = (height: number, angle: number, fingers = 5) => current.handleHandsFrame([
      trackedHand('Left', { y: height, fingers }),
      trackedHand('Right', { wristAngle: angle }),
    ])
    await act(async () => {
      current.setDeckVolume('a', 55)
      frame(0.5, 0)
      vi.advanceTimersByTime(80)
      frame(0.35, 0.45)
    })
    const { volume, filter } = current.decks.a
    await act(async () => {
      current.setGestureSensitivity('responsive')
      vi.advanceTimersByTime(80)
      frame(0.35, 0.45)
    })
    expect(current.decks.a).toMatchObject({ volume, filter })
    await act(async () => {
      current.claimManualControl('volume', 'a')
      current.setDeckVolume('a', 25)
      vi.advanceTimersByTime(80)
      frame(0.2, 0.85)
    })
    expect(current.decks.a.volume).toBe(25)
    expect(current.decks.a.filter).toBeGreaterThan(filter)
    await act(async () => {
      vi.advanceTimersByTime(40)
      frame(0.2, 0.85, 0)
      vi.advanceTimersByTime(40)
      frame(0.2, 0.85)
    })
    expect(current.decks.a.volume).toBe(25)
  })

  it('preserves a manual override through occlusion until the hand releases', async () => {
    const frame = (height: number, fingers = 5) => [trackedHand('Left', { y: height, fingers })]
    await act(async () => {
      current.handleHandsFrame(frame(0.5))
      current.claimManualControl('volume', 'a')
      current.setDeckVolume('a', 48)
      vi.advanceTimersByTime(40)
      current.handleHandsFrame([])
      vi.advanceTimersByTime(40)
      current.handleHandsFrame(frame(0.4))
      vi.advanceTimersByTime(40)
      current.handleHandsFrame(frame(0.3))
    })
    expect(current.decks.a.volume).toBe(48)
    await act(async () => {
      vi.advanceTimersByTime(40)
      current.handleHandsFrame(frame(0.3, 0))
      vi.advanceTimersByTime(40)
      current.handleHandsFrame(frame(0.3))
      vi.advanceTimersByTime(70)
      current.handleHandsFrame(frame(0.2))
    })
    expect(current.decks.a.volume).toBeGreaterThan(48)
  })

  it('swaps detector ownership without changing the left-volume and right-filter product labels', async () => {
    await act(async () => {
      current.setDeckVolume('a', DJ_NEUTRAL_VALUES.volume)
      current.setDeckFilter('a', DJ_NEUTRAL_VALUES.filter)
      current.swapPerformanceHands()
    })
    expect(current.performanceHandsSwapped).toBe(true)

    await act(async () => {
      current.handleHandsFrame([
        trackedHand('Left', { wristAngle: 0 }),
        trackedHand('Right', { y: 0.5 }),
      ])
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Left', { wristAngle: (-25 * Math.PI) / 180 }),
        trackedHand('Right', { y: 0.3 }),
      ])
    })

    expect(current.decks.a.volume).toBeGreaterThan(DJ_NEUTRAL_VALUES.volume)
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)
    expect(current.gestureStatus).toContain('Left volume')
    expect(current.gestureStatus).toContain('Right filter')
  })

  it('offers Tap BPM instead of claiming analysis for tracks above the waveform limit', async () => {
    const largeTrack = new File(['large'], 'large.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(largeTrack, 'size', {
      configurable: true,
      value: MAX_TRACK_ANALYSIS_BYTES + 1,
    })

    await act(async () => {
      current.setAudioElement('b', createAudioElement())
      await current.loadFile('b', largeTrack)
    })

    expect(current.decks.b.bpm).toBeNull()
    expect(current.decks.b.bpmStatus).toBe('Tap BPM to set tempo')
    expect(current.decks.b.analysisStatus).toBe(
      'Large track ready · beat overview skipped',
    )
  })

  it('preserves tapped tempo through late decoding and keeps the retimed grid unverified', async () => {
    const sampleRate = 44_100
    const samples = new Float32Array(sampleRate * 10)
    for (let beat = 0; beat < 20; beat += 1) {
      const start = Math.floor(beat * sampleRate * 0.5)
      for (let index = 0; index < 1_024; index += 1) samples[start + index] = 1 - index / 1_024
    }
    const buffer = {
      sampleRate, length: samples.length, duration: 10, numberOfChannels: 1,
      getChannelData: () => samples,
    } as unknown as AudioBuffer
    let resolveDecode!: (buffer: AudioBuffer) => void
    const decode = vi.fn().mockResolvedValue(buffer).mockImplementationOnce(() => new Promise<AudioBuffer>((resolve) => { resolveDecode = resolve }))
    Object.defineProperty(FakeAudioContext.prototype, 'decodeAudioData', { configurable: true, value: decode })
    try {
      const file = new File(['encoded'], 'local.wav', { type: 'audio/wav' })
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) })
      let loading!: Promise<boolean>
      await act(async () => {
        current.setAudioElement('b', createAudioElement())
        loading = current.loadFile('b', file)
        for (let index = 0; index < 10; index += 1) await Promise.resolve()
      })
      expect(decode).toHaveBeenCalledOnce()
      await act(async () => {
        current.tapTempo('b')
        vi.advanceTimersByTime(400)
        current.tapTempo('b')
        vi.advanceTimersByTime(400)
        current.tapTempo('b')
      })
      expect(current.decks.b.bpm).toBe(150)
      // The worker-less path imports the analysis module asynchronously.
      vi.useRealTimers()
      await act(async () => {
        resolveDecode(buffer)
        expect(await loading).toBe(true)
      })
      await vi.waitFor(async () => {
        await act(async () => {})
        expect(current.decks.b.overview.length).toBeGreaterThan(0)
      })
      expect(decode).toHaveBeenCalledOnce()
      expect(current.decks.b.bpm).toBe(150)
      expect(current.decks.b.bpmStatus).toBe('150 BPM tapped')
      expect(current.decks.b.beatGridConfidence).toBe(0)
      expect(current.decks.b.beats[1].timeSeconds - current.decks.b.beats[0].timeSeconds).toBeCloseTo(0.4)
      vi.useFakeTimers()
      await act(async () => {
        vi.advanceTimersByTime(5_000)
        current.tapTempo('b')
      })
      expect(current.decks.b.bpm).toBe(150)
      expect(current.decks.b.bpmStatus).toBe('Keep tapping on the beat')
    } finally {
      Reflect.deleteProperty(FakeAudioContext.prototype, 'decodeAudioData')
    }
  })

  it('skips an obsolete queued import and retains metadata when analysis fails', async () => {
    const decode = vi.fn().mockRejectedValue(new DOMException('Invalid audio', 'EncodingError'))
    Object.defineProperty(FakeAudioContext.prototype, 'decodeAudioData', { configurable: true, value: decode })
    try {
      const makeFile = (name: string) => {
        const file = new File(['encoded'], name, { type: 'audio/wav' })
        Object.defineProperty(file, 'arrayBuffer', { value: vi.fn(async () => new ArrayBuffer(8)) })
        return file
      }
      const replaced = makeFile('obsolete.wav')
      const currentFile = makeFile('current.wav')
      await act(async () => {
        current.setAudioElement('b', createAudioElement())
        await Promise.all([current.loadFile('b', replaced), current.loadFile('b', currentFile)])
      })
      expect(replaced.arrayBuffer).not.toHaveBeenCalled()
      expect(currentFile.arrayBuffer).toHaveBeenCalledOnce()
      expect(decode).toHaveBeenCalledOnce()
      expect(current.decks.b).toMatchObject({
        loaded: true,
        name: 'current',
        bpm: null,
        bpmStatus: 'Tap BPM to set tempo',
        beatGridConfidence: 0,
      })
    } finally {
      Reflect.deleteProperty(FakeAudioContext.prototype, 'decodeAudioData')
    }
  })

  it('ignores dual-hand frames on Tracks and enables them only for Perform', async () => {
    await act(async () => {
      current.setPerformanceGestureInputEnabled(false)
      current.setDeckFilter('a', DJ_NEUTRAL_VALUES.filter)
      current.setAudioElement('b', createAudioElement())
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })

    await act(async () => {
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.5 }),
        trackedHand('Right', { wristAngle: 0 }),
      ])
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.2 }),
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.volume).toBe(DJ_NEUTRAL_VALUES.volume)
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      current.setPerformanceGestureInputEnabled(true)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.2 }),
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0 }),
        trackedHand('Right', { wristAngle: (-50 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.volume).not.toBe(DJ_NEUTRAL_VALUES.volume)
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)
  })

  it('disarms and blocks dual-hand input when leaving Perform', async () => {
    await act(async () => {
      current.setAudioElement('b', createAudioElement())
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })
    await act(async () => {
      current.handleHandsFrame([trackedHand('Right', { wristAngle: 0 })])
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      current.setPerformanceGestureInputEnabled(false)
    })
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
    expect(current.gesturePhase).toBe('locked')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-50 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
  })

  it('toggles volume and filter independently for the selected deck', async () => {
    await act(async () => {
      current.setAudioElement('b', createAudioElement())
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })
    await act(async () => {
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.5 }),
        trackedHand('Right', { wristAngle: 0 }),
      ])
    })

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0.3 }),
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })

    expect(current.decks.a.volume).toBeGreaterThan(82)
    expect(current.decks.a.filter).not.toBe(50)
    expect(current.decks.b.volume).toBe(82)
    expect(current.decks.b.filter).toBe(50)

    const heldVolume = current.decks.a.volume
    await act(async () => {
      current.togglePerformanceControl('volume')
      current.togglePerformanceControl('filter')
    })
    expect(current.performanceControls).toEqual({ volume: false, filter: false })
    expect(current.decks.a.filter).toBe(50)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Left', { y: 0 }),
        trackedHand('Right', { wristAngle: (-50 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.volume).toBe(heldVolume)
    expect(current.decks.a.filter).toBe(50)
  })

  it('returns an engaged Deck A hand filter to neutral when Deck B loads', async () => {
    await act(async () => {
      current.setAudioElement('b', createAudioElement())
      current.handleHandsFrame([trackedHand('Right', { wristAngle: 0 })])
    })
    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-50 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)
  })

  it('returns an engaged Deck B hand filter to neutral when Deck A is replaced', async () => {
    await act(async () => {
      current.setAudioElement('b', createAudioElement())
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
    })
    await act(async () => {
      current.selectPerformanceDeck('b')
    })
    await act(async () => {
      current.handleHandsFrame([trackedHand('Right', { wristAngle: 0 })])
    })
    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.b.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      await current.loadFile(
        'a',
        new File(['replacement'], 'replacement.wav', { type: 'audio/wav' }),
        { knownBpm: 126 },
      )
    })
    expect(current.decks.b.filter).toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-25 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.b.filter).toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleHandsFrame([
        trackedHand('Right', { wristAngle: (-50 * Math.PI) / 180 }),
      ])
    })
    expect(current.decks.b.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)
  })

  it('unlocks performance audio from one click and primes the optional second deck', async () => {
    const audioA = createAudioElement()
    const audioB = createAudioElement()
    await act(async () => {
      current.setAudioElement('a', audioA)
      current.setAudioElement('b', audioB)
      await current.loadFile(
        'b',
        new File(['demo-b'], 'demo-b.wav', { type: 'audio/wav' }),
        { knownBpm: 120 },
      )
      vi.mocked(audioA.play).mockClear()
      vi.mocked(audioA.pause).mockClear()
      vi.mocked(audioB.play).mockClear()
      vi.mocked(audioB.pause).mockClear()
    })

    let started = false
    await act(async () => {
      started = await current.startPerformance()
    })

    expect(started).toBe(true)
    expect(audioA.play).toHaveBeenCalledOnce()
    expect(audioB.play).toHaveBeenCalledOnce()
    expect(audioB.pause).toHaveBeenCalledOnce()
    expect(audioB.currentTime).toBe(0)
    expect(audioB.muted).toBe(false)
    expect(current.performanceAudioReady).toBe(true)

    await act(async () => {
      await current.loadFile(
        'b',
        new File(['replacement-b'], 'replacement-b.wav', { type: 'audio/wav' }),
        { knownBpm: 124 },
      )
    })
    expect(current.performanceAudioReady).toBe(false)
  })

  it('recovers from brief tracking loss and cancels a pending neutral reset when the hand returns', async () => {
    await act(async () => current.handleGestureFrame(openHand(0.4)))
    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0.1))
    })
    const movedValue = current.decks.a.filter

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(noHand)
    })
    expect(current.decks.a.filter).toBe(movedValue)
    expect(current.gestureStatus).toContain('Tracking paused')

    await act(async () => {
      vi.advanceTimersByTime(GESTURE_CLUTCH_LOST_RELEASE_MS - 1)
      current.handleGestureFrame(openHand(0.1))
    })
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)
    expect(current.gesturePhase).toBe('armed')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(noHand)
      vi.advanceTimersByTime(GESTURE_CLUTCH_LOST_RELEASE_MS)
      current.handleGestureFrame(noHand)
    })
    expect(current.gestureStatus).toContain('returning to 50%')

    expect(vi.getTimerCount()).toBe(1)
    const valueBeforeRegrab = current.decks.a.filter
    await act(async () => {
      vi.advanceTimersByTime(FILTER_GESTURE_RELEASE_MS - 1)
      current.handleGestureFrame(openHand(-0.7))
    })
    expect(vi.getTimerCount()).toBe(0)
    expect(current.decks.a.filter).toBe(valueBeforeRegrab)
    expect(current.gestureStatus).toContain(`grabbed at ${valueBeforeRegrab}%`)
  })

  it('immediately releases a stale session when gesture input disappears', async () => {
    await act(async () => {
      current.setCrossfader(34)
      current.setDeckVolume('a', 64)
      current.handleGestureFrame(openHand(0.4))
    })
    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0.1))
    })
    expect(current.decks.a.filter).not.toBe(DJ_NEUTRAL_VALUES.filter)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(noHand)
      vi.advanceTimersByTime(GESTURE_CLUTCH_LOST_RELEASE_MS)
      current.handleGestureFrame(noHand)
    })
    expect(vi.getTimerCount()).toBe(1)

    await act(async () => {
      current.releaseGestureSession('camera-stopped')
    })

    expect(vi.getTimerCount()).toBe(0)
    expect(current.gesturePhase).toBe('locked')
    expect(current.gestureEngaged).toBe(false)
    expect(current.gestureStatus).toBe('Camera stopped · Air Controls released')
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
    expect(current.decks.a.volume).toBe(64)
    expect(current.crossfader).toBe(34)

    await act(async () => current.handleGestureFrame(openHand(-0.7)))
    expect(current.gestureStatus).toContain('grabbed at 50%')
    expect(current.gesturePhase).toBe('armed')
  })

  it('keeps a manual crossfader reset centered until a fresh hand clutch', async () => {
    await act(async () => current.selectControl('crossfader'))
    await act(async () => current.handleGestureFrame(openHand(0, { x: 0.5 })))
    await act(async () => {
      vi.advanceTimersByTime(421)
      current.handleGestureFrame(openHand(0, { x: 0.5 }))
    })
    expect(current.gesturePhase).toBe('armed')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0, { x: 0.8 }))
    })
    expect(current.crossfader).toBeGreaterThan(0)

    await act(async () => current.resetControl('crossfader'))
    expect(current.crossfader).toBe(DJ_NEUTRAL_VALUES.crossfader)
    expect(current.gesturePhase).toBe('locked')
    expect(current.gestureReleaseRequired).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0, { x: 0.1 }))
    })
    expect(current.crossfader).toBe(DJ_NEUTRAL_VALUES.crossfader)
    expect(current.gestureStatus).toBe('Close your fist once, then open your palm to grab')

    await act(async () => {
      current.handleGestureFrame(closedHand())
      vi.advanceTimersByTime(GESTURE_CLUTCH_FIST_RELEASE_MS)
      current.handleGestureFrame(closedHand())
    })
    expect(current.gestureStatus).toBe('Released · open your palm to grab the selected control')
    expect(current.gestureReleaseRequired).toBe(false)

    await act(async () => current.handleGestureFrame(openHand(0, { x: 0.1 })))
    expect(current.crossfader).toBe(DJ_NEUTRAL_VALUES.crossfader)
    expect(current.gesturePhase).toBe('calibrating')

    await act(async () => {
      vi.advanceTimersByTime(421)
      current.handleGestureFrame(openHand(0, { x: 0.1 }))
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0, { x: 0.4 }))
    })
    expect(current.crossfader).toBeGreaterThan(0)
  })

  it('announces the required fist release immediately when switching an armed control', async () => {
    await act(async () => current.selectControl('volume', 'a'))
    await act(async () => current.handleGestureFrame(openHand(0, { y: 0.5 })))
    expect(current.gesturePhase).toBe('armed')

    await act(async () => current.selectControl('filter', 'a'))
    expect(current.gesturePhase).toBe('locked')
    expect(current.gestureReleaseRequired).toBe(true)
    expect(current.gestureStatus).toBe(
      'Close your fist once, then open your palm to grab the new control',
    )

    await act(async () => current.handleGestureFrame(noHand))
    expect(current.gestureReleaseRequired).toBe(true)
    expect(current.gestureStatus).toBe(
      'Keep your hand out of view to release the previous control',
    )

    await act(async () => {
      vi.advanceTimersByTime(GESTURE_CLUTCH_LOST_RELEASE_MS - 1)
      current.handleGestureFrame(openHand(0.5))
    })
    expect(current.gestureReleaseRequired).toBe(true)
    expect(current.gestureStatus).toBe('Close your fist once, then open your palm to grab')

    await act(async () => current.handleGestureFrame(closedHand()))
    expect(current.gestureReleaseRequired).toBe(true)
    expect(current.gestureStatus).toBe(
      'Keep your fist closed to release the previous control',
    )

    await act(async () => {
      vi.advanceTimersByTime(GESTURE_CLUTCH_FIST_RELEASE_MS - 1)
      current.handleGestureFrame(openHand(0.5))
    })
    expect(current.gestureReleaseRequired).toBe(true)

    await act(async () => {
      current.handleGestureFrame(closedHand())
      vi.advanceTimersByTime(GESTURE_CLUTCH_FIST_RELEASE_MS)
      current.handleGestureFrame(closedHand())
    })
    expect(current.gestureReleaseRequired).toBe(false)
    expect(current.gestureStatus).toBe('Released · open your palm to grab the selected control')

    await act(async () => current.handleGestureFrame(openHand(0.5)))
    expect(current.gesturePhase).toBe('armed')
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
  })

  it('lets a manual deck move take ownership from an armed gesture', async () => {
    await act(async () => current.selectControl('volume', 'a'))
    await act(async () => current.handleGestureFrame(openHand(0, { y: 0.5 })))
    expect(current.gesturePhase).toBe('armed')

    await act(async () => {
      current.claimManualControl('volume', 'a')
      current.setDeckVolume('a', 66)
    })
    expect(current.decks.a.volume).toBe(66)
    expect(current.gesturePhase).toBe('locked')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0, { y: 0.1 }))
    })
    expect(current.decks.a.volume).toBe(66)
    expect(current.gestureStatus).toBe('Close your fist once, then open your palm to grab')
  })

  it('grabs volume without jumping, responds to hand height, then locks its value on release', async () => {
    await act(async () => current.selectControl('volume', 'a'))
    await act(async () => current.handleGestureFrame(openHand(0, { y: 0.5 })))
    expect(current.decks.a.volume).toBe(82)
    expect(current.gestureStatus).toContain('grabbed at 82%')

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(openHand(0, { fingers: 2, y: 0.35 }))
    })
    expect(current.decks.a.volume).toBe(90)

    await act(async () => {
      vi.advanceTimersByTime(80)
      current.handleGestureFrame(closedHand())
      vi.advanceTimersByTime(GESTURE_CLUTCH_FIST_RELEASE_MS)
      current.handleGestureFrame(closedHand())
    })
    expect(current.decks.a.volume).toBe(90)
    expect(current.gestureStatus).toBe('Deck A level locked at 90%')

    const context = FakeAudioContext.instances[0]
    expect(context.gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(
      channelGainFromPercent(90),
      4,
      0.045,
    )
  })

  it('restores the exact neutral gain and filter curve when a loaded track is replaced', async () => {
    const context = FakeAudioContext.instances[0]
    await act(async () => {
      current.setDeckVolume('a', 25)
      current.setDeckFilter('a', 100)
    })

    await act(async () => {
      await current.loadFile(
        'a',
        new File(['replacement'], 'replacement.wav', { type: 'audio/wav' }),
        { knownBpm: 126 },
      )
    })

    const neutralFrequencies = bipolarFilterFrequencies(DJ_NEUTRAL_VALUES.filter)
    const neutralResonance = bipolarFilterResonance(DJ_NEUTRAL_VALUES.filter)
    expect(current.decks.a.volume).toBe(DJ_NEUTRAL_VALUES.volume)
    expect(current.decks.a.filter).toBe(DJ_NEUTRAL_VALUES.filter)
    expect(context.gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(
      channelGainFromPercent(DJ_NEUTRAL_VALUES.volume),
      4,
      0.035,
    )
    expect(context.filters[0].frequency.setTargetAtTime).toHaveBeenLastCalledWith(
      neutralFrequencies.highpass,
      4,
      0.035,
    )
    expect(context.filters[1].frequency.setTargetAtTime).toHaveBeenLastCalledWith(
      neutralFrequencies.lowpass,
      4,
      0.035,
    )
    expect(context.filters[0].Q.setTargetAtTime).toHaveBeenLastCalledWith(
      neutralResonance,
      4,
      0.035,
    )
    expect(context.filters[1].Q.setTargetAtTime).toHaveBeenLastCalledWith(
      neutralResonance,
      4,
      0.035,
    )
  })

  it('picks up the filter again after manual takeover on B and a return to A', async () => {
    await act(async () => {
      root.render(<Harness key="studio" studio onUpdate={value => { current = value }} />)
    })
    const frame = (angle: number) => {
      vi.advanceTimersByTime(70)
      current.handleHandsFrame([trackedHand('Left'), trackedHand('Right', { wristAngle: angle })])
    }
    await act(async () => {
      for (const id of ['a', 'b'] as const) {
        current.setAudioElement(id, createAudioElement())
        await current.loadFile(id, new File(['demo'], id + '.wav', { type: 'audio/wav' }), { knownBpm: 120 })
      }
      current.setPerformanceGestureInputEnabled(true)
      frame(0)
      frame(.45)
    })
    expect(current.decks.a.filter).toBeGreaterThan(50)
    await act(async () => {
      current.selectPerformanceDeck('b')
      frame(.45)
      current.claimManualControl('filter', 'b')
      current.setDeckFilter('b', 65)
      frame(0)
    })
    expect(current.filterLocked).toBe(true)
    expect(current.decks.b.filter).toBe(65)
    await act(async () => {
      current.selectPerformanceDeck('a')
      frame(.4)
    })
    expect(current.filterLocked).toBe(false)
    expect(current.decks.a.filter).toBe(50)
    await act(async () => frame(-.1))
    expect(current.decks.a.filter).toBeLessThan(50)
    expect(current.decks.b.filter).toBe(65)
    await act(async () => {
      current.handleHandsFrame([])
      vi.advanceTimersByTime(300)
    })
    expect(current.decks.a.filter).toBe(50)
  })

  it('applies independent Casa bass cuts before the filter and clears them on replacement', async () => {
    await act(async () => {
      root.render(<Harness key="studio" studio onUpdate={value => { current = value }} />)
    })
    const track = new File(['demo'], 'beat.wav', { type: 'audio/wav' })
    await act(async () => {
      current.setAudioElement('a', createAudioElement())
      await current.loadFile('a', track, { knownBpm: 120 })
      current.setDeckBass('a', -50)
      await current.togglePlayback('a')
    })
    const shelf = FakeAudioContext.instances.at(-1)!.filters.find(f => f.type === 'lowshelf')!
    expect(shelf.frequency.value).toBe(180)
    expect(shelf.gain.value).toBe(-24)
    expect(current.decks.b.bassDb).toBe(0)
    await act(async () => {
      current.setDeckBass('a', -9)
      current.setDeckFilter('a', 80)
    })
    expect(current.decks.a.bassDb).toBe(-9)
    expect(shelf.gain.setTargetAtTime).toHaveBeenLastCalledWith(-9, expect.any(Number), .018)
    await act(async () => { await current.loadFile('a', track, { knownBpm: 128 }) })
    expect(current.decks.a.bassDb).toBe(0)
    expect(shelf.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, expect.any(Number), .018)
  })

  it('leaves three dB of headroom in both Casa output paths', async () => {
    await act(async () => {
      root.render(<Harness key="studio" studio onUpdate={value => { current = value }} />)
    })
    await act(async () => {
      current.setAudioElement('a', createAudioElement())
      await current.loadFile('a', new File(['demo'], 'test.wav', { type: 'audio/wav' }), { knownBpm: 120 })
    })
    const capture = await current.createMasterCapture()
    const context = FakeAudioContext.instances.at(-1)!
    const [trim, monitor] = context.gains
    expect(context.compressors[0].connect).toHaveBeenCalledWith(trim)
    expect(trim.gain.value).toBeCloseTo(.708, 3)
    expect(trim.connect).toHaveBeenCalledWith(monitor)
    expect(monitor.connect).toHaveBeenCalledWith(context.destination)
    expect(trim.connect).toHaveBeenCalledWith(context.mediaDestinations[0])
    capture.release()
    expect(trim.disconnect).toHaveBeenCalledWith(context.mediaDestinations[0])
  })

  it('creates an isolated post-master capture tap without disturbing speaker output', async () => {
    const context = FakeAudioContext.instances[0]
    const compressor = context.compressors[0]
    context.state = 'suspended'

    let capture: Awaited<ReturnType<Mixer['createMasterCapture']>>
    await act(async () => {
      capture = await current.createMasterCapture()
    })

    const destination = context.mediaDestinations[0]
    expect(context.resume).toHaveBeenCalledOnce()
    expect(compressor.connect).toHaveBeenNthCalledWith(1, context.destination)
    expect(compressor.connect).toHaveBeenNthCalledWith(2, destination)
    expect(capture!.stream).toBe(destination.stream)

    capture!.release()
    capture!.release()

    expect(compressor.disconnect).toHaveBeenCalledOnce()
    expect(compressor.disconnect).toHaveBeenCalledWith(destination)
    expect(destination.track.stop).toHaveBeenCalledOnce()
    expect(context.close).not.toHaveBeenCalled()
  })

  it('stops a capture destination when the post-master connection fails', async () => {
    const context = FakeAudioContext.instances[0]
    const compressor = context.compressors[0]
    compressor.connect.mockImplementationOnce(() => {
      throw new Error('Audio graph rejected')
    })

    await expect(current.createMasterCapture()).rejects.toThrow(
      'The browser could not connect the replay audio tap.',
    )

    const destination = context.mediaDestinations[0]
    expect(destination.track.stop).toHaveBeenCalledOnce()
    expect(compressor.disconnect).not.toHaveBeenCalled()
    expect(context.close).not.toHaveBeenCalled()
  })

  it('releases an active capture tap when the mixer unmounts', async () => {
    const context = FakeAudioContext.instances[0]
    const compressor = context.compressors[0]
    await current.createMasterCapture()
    const destination = context.mediaDestinations[0]

    await act(async () => root.unmount())
    mounted = false

    expect(compressor.disconnect).toHaveBeenCalledOnce()
    expect(compressor.disconnect).toHaveBeenCalledWith(destination)
    expect(destination.track.stop).toHaveBeenCalledOnce()
    expect(context.close).toHaveBeenCalledOnce()
  })

  it('does not create a capture destination after unmount wins a deferred resume race', async () => {
    const context = FakeAudioContext.instances[0]
    context.state = 'suspended'
    let resolveResume: (() => void) | undefined
    context.resume.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveResume = resolve
        }),
    )

    const pendingCapture = current.createMasterCapture()
    await act(async () => Promise.resolve())
    await act(async () => root.unmount())
    mounted = false
    resolveResume?.()

    await expect(pendingCapture).rejects.toThrow('The master mix is no longer available.')
    expect(context.mediaDestinations).toHaveLength(0)
    expect(context.close).toHaveBeenCalledOnce()
  })
})

describe('DJ mixer meter lifecycle', () => {
  let root: Root
  let container: HTMLDivElement
  let current: Mixer
  let mounted: boolean
  let hidden: boolean
  let nextAnimationId: number
  let animationFrames: Map<number, FrameRequestCallback>
  let requestFrame: ReturnType<typeof vi.fn>
  let cancelFrame: ReturnType<typeof vi.fn>
  let originalHiddenDescriptor: PropertyDescriptor | undefined
  let audioA: HTMLAudioElement
  let audioB: HTMLAudioElement

  beforeEach(async () => {
    FakeAudioContext.instances = []
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      value: FakeAudioContext,
    })
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((file: File) => `blob:${file.name}`),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    })

    hidden = false
    originalHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden')
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    })

    nextAnimationId = 1
    animationFrames = new Map()
    requestFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = nextAnimationId++
      animationFrames.set(id, callback)
      return id
    })
    cancelFrame = vi.fn((id: number) => {
      animationFrames.delete(id)
    })
    vi.stubGlobal('requestAnimationFrame', requestFrame)
    vi.stubGlobal('cancelAnimationFrame', cancelFrame)
    ;(
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true

    audioA = createEventAudioElement()
    audioB = createEventAudioElement()
    container = document.createElement('div')
    root = createRoot(container)
    mounted = true
    await act(async () => {
      root.render(
        <MeterHarness
          audioA={audioA}
          audioB={audioB}
          onUpdate={(mixer) => (current = mixer)}
        />,
      )
    })
    await act(async () => {
      await Promise.all([
        current.loadFile('a', new File(['a'], 'a.wav', { type: 'audio/wav' }), {
          knownBpm: 120,
        }),
        current.loadFile('b', new File(['b'], 'b.wav', { type: 'audio/wav' }), {
          knownBpm: 126,
        }),
      ])
    })
  })

  afterEach(async () => {
    if (mounted) await act(async () => root.unmount())
    container.remove()
    if (originalHiddenDescriptor) {
      Object.defineProperty(document, 'hidden', originalHiddenDescriptor)
    } else {
      Reflect.deleteProperty(document, 'hidden')
    }
    vi.unstubAllGlobals()
  })

  function runNextAnimationFrame(now: number) {
    const entry = animationFrames.entries().next().value as
      | [number, FrameRequestCallback]
      | undefined
    if (!entry) throw new Error('Expected a pending meter animation frame.')
    animationFrames.delete(entry[0])
    act(() => entry[1](now))
  }

  function setDocumentHidden(nextHidden: boolean) {
    hidden = nextHidden
    act(() => document.dispatchEvent(new Event('visibilitychange')))
  }

  it('runs only while at least one deck is playing and preserves the sampling cadence', async () => {
    expect(animationFrames.size).toBe(0)

    await act(async () => current.togglePlayback('a'))
    expect(current.decks.a.playing).toBe(true)
    expect(animationFrames.size).toBe(1)

    await act(async () => current.togglePlayback('b'))
    expect(current.decks.b.playing).toBe(true)
    expect(animationFrames.size).toBe(1)

    const context = FakeAudioContext.instances[0]
    expect(context.analysers).toHaveLength(4)
    // Signal on only one channel must still register at full scale.
    for (const analyser of [context.analysers[1], context.analysers[3]]) {
      analyser.getFloatTimeDomainData.mockImplementation((samples: Float32Array) => samples.fill(-1))
    }
    for (const analyser of [context.analysers[0], context.analysers[2]]) {
      analyser.getFloatTimeDomainData.mockImplementation((samples: Float32Array) => samples.fill(0))
    }
    runNextAnimationFrame(40)
    expect(context.analysers.every((analyser) => analyser.getFloatTimeDomainData.mock.calls.length === 0)).toBe(
      true,
    )
    expect(animationFrames.size).toBe(1)

    runNextAnimationFrame(100)
    expect(context.analysers.every((analyser) => analyser.getFloatTimeDomainData.mock.calls.length === 1)).toBe(
      true,
    )
    expect(current.decks.a.audioLevel).toBe(100)
    expect(current.decks.b.audioLevel).toBe(100)
    expect(animationFrames.size).toBe(1)

    await act(async () => current.togglePlayback('a'))
    expect(current.decks.a.playing).toBe(false)
    expect(current.decks.b.playing).toBe(true)
    expect(animationFrames.size).toBe(1)

    await act(async () => current.togglePlayback('b'))
    expect(current.decks.b.playing).toBe(false)
    expect(animationFrames.size).toBe(0)
    expect(current.decks.a.audioLevel).toBe(0)
    expect(current.decks.b.audioLevel).toBe(0)

    await act(async () => current.togglePlayback('a'))
    expect(current.decks.a.playing).toBe(true)
    expect(animationFrames.size).toBe(1)
  })

  it('sleeps while hidden and resumes only when a deck is still playing', async () => {
    await act(async () => current.togglePlayback('a'))
    expect(animationFrames.size).toBe(1)

    setDocumentHidden(true)
    expect(animationFrames.size).toBe(0)
    const requestsBeforeResume = requestFrame.mock.calls.length

    setDocumentHidden(false)
    expect(requestFrame).toHaveBeenCalledTimes(requestsBeforeResume + 1)
    expect(animationFrames.size).toBe(1)

    runNextAnimationFrame(100)
    expect(FakeAudioContext.instances[0].analysers[0].getFloatTimeDomainData).toHaveBeenCalledOnce()

    setDocumentHidden(true)
    await act(async () => current.togglePlayback('a'))
    expect(current.decks.a.playing).toBe(false)
    expect(animationFrames.size).toBe(0)

    const requestsWhilePaused = requestFrame.mock.calls.length
    setDocumentHidden(false)
    expect(requestFrame).toHaveBeenCalledTimes(requestsWhilePaused)
    expect(animationFrames.size).toBe(0)
  })

  it('cancels the pending frame and visibility subscription on unmount', async () => {
    await act(async () => current.togglePlayback('a'))
    const pendingFrame = animationFrames.keys().next().value as number | undefined
    expect(pendingFrame).toBeDefined()

    const requestsBeforeUnmount = requestFrame.mock.calls.length
    await act(async () => root.unmount())
    mounted = false

    expect(cancelFrame).toHaveBeenCalledWith(pendingFrame)
    expect(animationFrames.size).toBe(0)

    setDocumentHidden(true)
    setDocumentHidden(false)
    audioA.dispatchEvent(new Event('play'))
    expect(requestFrame).toHaveBeenCalledTimes(requestsBeforeUnmount)
  })
})
