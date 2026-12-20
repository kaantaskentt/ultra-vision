import { useCallback, useEffect, useRef, useState } from 'react'
import {
  channelGainFromPercent,
  createDeckFilter,
  danceBands,
  equalPowerCrossfade,
  holdAudioParam,
  scheduleEqualPowerFade,
  signalPeakPercent,
} from '../lib/djAudio'
export { bipolarFilterFrequencies, bipolarFilterResonance, channelGainFromPercent } from '../lib/djAudio'
import { alignedBeatTime, mediaDuration, settleBeatStart } from '../lib/beatAlignment'
import type { BeatLoopRange, createDeckLoop } from '../lib/deckLoop'
import { HOSTED_SET, isPublicCasa, readHostedAudio, readHostedMap, streamUrl, type HostedTrack } from '../lib/hostedSet'
import { snapRate } from '../lib/fxDial'
import type { DjEffect, createDeckEffects } from '../lib/djEffects'
import type { AirMixMode, AirMixSourceKind } from '../lib/airMixTransition'
import {
  assignHandsToStableSlots,
  createHandAssignmentState,
  type HandAssignmentState,
} from '../lib/handAssignment'
import {
  createFilterGestureState,
  createGestureClutchState,
  GESTURE_CLUTCH_FIST_RELEASE_MS,
  GESTURE_CLUTCH_LOST_RELEASE_MS,
  GESTURE_SENSITIVITY,
  VOLUME_GESTURE_SENSITIVITY,
  followGesture,
  studioVolume,
  transitionGestureClutch,
  transitionFilterGesture,
  type FilterGestureState,
  type FilterGestureTransition,
  type GestureClutchState,
  type GestureSensitivity,
} from '../lib/gestureController'
import { buildBeatGrid, normalizeBpm, type BeatGridMarker } from '../lib/beatGrid'
import type { TrackAnalysis } from '../lib/trackAnalysis'
import { clamp, isPointingHand, type GestureFrame, type HandSummary } from '../lib/vision'

export type DeckId = 'a' | 'b'
export type DjControl = 'crossfader' | 'volume' | 'filter'
export type PerformanceControl = 'volume' | 'filter'
export type PerformanceControls = Record<PerformanceControl, boolean>
export type AirMixPhase = 'idle' | 'scheduled' | 'fading' | 'complete' | 'error'
export type AirMixDirection = 'a-to-b' | 'b-to-a'
export type AirMixState = {
  copy: string
  direction: AirMixDirection | null
  mode: AirMixMode | null
  phase: AirMixPhase
  progress: number
  scheduledAt: number | null
  startDelayMs: number
}
export type GestureSessionReleaseReason =
  | 'camera-stopped'
  | 'camera-error'
  | 'left-dj-room'

export type MasterCaptureHandle = {
  stream: MediaStream
  release: () => void
}

export const DJ_NEUTRAL_VALUES = {
  crossfader: 0,
  volume: 82,
  filter: 50,
  tempo: 0,
} as const

export const DJ_WAVEFORM_SAMPLES = 44

export type DeckState = {
  authoredDropSeconds?: number
  authoredBarOffsetSeconds: number | null
  authoredBeatsPerBar: number | null
  name: string
  loaded: boolean
  playing: boolean
  duration: number
  currentTime: number
  cuePoint: number | null
  beatLoop: BeatLoopRange | null
  loopPending: boolean
  loopMessage: string | null
  volume: number
  bassDb: number
  filter: number
  tempo: number
  bpm: number | null
  bpmStatus: string
  audioLevel: number
  waveform: number[]
  overview: number[]
  structure: TrackAnalysis['structure']
  beats: BeatGridMarker[]
  bars: number[]
  beatGridConfidence: number
  analysisStatus: string
  error: string | null
  sourceKind: AirMixSourceKind
}

type DeckNodes = {
  input: GainNode
  mediaGain: GainNode
  bass: BiquadFilterNode | null
  filter: ReturnType<typeof createDeckFilter>
  analysers: AnalyserNode[]
  volume: GainNode
  crossfade: GainNode
  samples: Float32Array<ArrayBuffer>
}

type BpmSyncSnapshot = {
  masterId: DeckId
  targetId: DeckId
  originalTempos: Record<DeckId, number>
  originalStatuses: Record<DeckId, string>
}

type LoadFileOptions = {
  authoredDropSeconds?: number
  authoredBarOffsetSeconds?: number
  authoredBeatsPerBar?: number
  knownBpm?: number
  title?: string
  loop?: boolean
  demoGeneration?: AbortController
  preload?: 'auto' | 'metadata'
  overview?: readonly number[]
  sourceKind?: Exclude<AirMixSourceKind, 'none'>
}

type ActiveAirMixRun = {
  animationFrame: number | null
  fadeDurationMs: number
  generation: number
  sourceId: DeckId
  originalPosition: number
  fading?: boolean
  startedTarget: boolean
  targetId: DeckId
  targetOriginalCurrentTime: number
  targetOriginalTempo: number
  timeout: ReturnType<typeof setTimeout> | null
}

type PositionGesture = {
  control: 'crossfader' | 'volume'
  deck: DeckId | 'master'
  baselineInput: number
  baselineValue: number
  samples: number
  startedAt: number
  engaged: boolean
}

type VolumePickup = { baselineInput: number; baselineValue: number; heldInput?: number }
type GestureReading = { value: number; at: number }

function isMixingHand(hand: HandSummary | null, held: boolean) {
  return hand && hand.count >= (held ? 2 : GESTURE_ENGAGE_FINGERS) && !isPointingHand(hand)
}

const DECK_IDS: DeckId[] = ['a', 'b']
const MAX_LOOP_TRACK_SECONDS = 240
const HAND_AUDIO_RAMP_SECONDS = 0.024

function deckLoopUnavailable(deck: DeckState, synced: boolean) {
  if (!deck.loaded || !deck.duration) return 'Load a track to loop.'
  if (deck.duration > MAX_LOOP_TRACK_SECONDS &&
    (deck.sourceKind !== 'demo' || deck.duration > 2 * MAX_LOOP_TRACK_SECONDS || typeof OfflineAudioContext === 'undefined')) {
    return 'Choose a track up to four minutes to loop.'
  }
  if (synced || deck.tempo !== 0) return 'Use the original tempo to loop.'
  if (!deck.bpm) return 'Set the track BPM to loop.'
  if (deck.sourceKind !== 'demo' && deck.beatGridConfidence < 0.65 && deck.cuePoint === null) {
    return 'Set a cue on a beat to loop this track.'
  }
  return null
}
let airMixEnginePromise: Promise<typeof import('../lib/airMixTransition')> | null = null

function loadAirMixEngine() {
  airMixEnginePromise ??= import('../lib/airMixTransition')
  return airMixEnginePromise
}

function sourceOnlyCrossfader(deck: DeckId) {
  return deck === 'a' ? -100 : 100
}
const MAX_AUDIO_BYTES = 100 * 1024 * 1024
export const MAX_TRACK_ANALYSIS_BYTES = 32 * 1024 * 1024
const ACCEPTED_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/vnd.wave',
  'audio/flac',
  'audio/x-flac',
  'audio/ogg',
])
const AUDIO_EXTENSION = /\.(mp3|wav|flac|ogg)$/i
// A cold browser can spend over nine seconds opening both local audio
// decoders. Keep a finite retry path, but let canplay resolve immediately.
const DEMO_MEDIA_READY_TIMEOUT_MS = 18_000
const POSITION_GESTURE_DEAD_ZONE = 0.025
const GESTURE_CALIBRATION_MS = 420
const POSITION_CALIBRATION_TOLERANCE = 0.04
export const GESTURE_ENGAGE_FINGERS = 3
const GESTURE_SESSION_RELEASE_MESSAGES: Record<GestureSessionReleaseReason, string> = {
  'camera-stopped': 'Camera stopped · Air Controls released',
  'camera-error': 'Camera unavailable · Air Controls released',
  'left-dj-room': 'Air Controls released · open your palm to grab again',
}

const INITIAL_AIR_MIX_STATE: AirMixState = {
  copy: 'Ready for one smooth transition',
  direction: null,
  mode: null,
  phase: 'idle',
  progress: 0,
  scheduledAt: null,
  startDelayMs: 0,
}

export function validateAudioFile(file: File) {
  const hasSupportedType = ACCEPTED_AUDIO_TYPES.has(file.type)
  const hasSupportedExtension = AUDIO_EXTENSION.test(file.name)
  if ((!file.type && !hasSupportedExtension) || (file.type && !hasSupportedType)) {
    throw new Error('Choose an MP3, WAV, FLAC, or OGG audio file.')
  }
  if (file.size > MAX_AUDIO_BYTES) throw new Error('Choose an audio file smaller than 100 MB.')
  if (file.size === 0) throw new Error('This audio file is empty. Choose another track.')
}

export function phraseTimeForIndex(index: number, duration: number) {
  const boundedIndex = Math.max(1, Math.min(4, index))
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return ((boundedIndex - 1) / 4) * duration
}

export function matchedTempoPercent(sourceBpm: number, targetBpm: number) {
  // BPM display rounding must not introduce drift into the audio clock.
  const source = sourceBpm
  const target = targetBpm
  if (!Number.isFinite(source) || !Number.isFinite(target) || source <= 0 || target <= 0) return null
  const ratio = [target / source, target / 2 / source, (target * 2) / source]
    .filter((candidate) => candidate >= 0.8 && candidate <= 1.2)
    .sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0]
  if (!ratio) return null
  return (ratio - 1) * 100
}

export function bpmFromTapTimes(times: number[]) {
  if (times.length < 2) return null
  const intervals = times
    .slice(1)
    .map((time, index) => time - times[index])
    .filter((interval) => interval >= 250 && interval <= 2_000)
  if (!intervals.length) return null
  const average = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length
  return normalizeBpm(60_000 / average)
}

export function chooseSyncMaster(
  aPlaying: boolean,
  bPlaying: boolean,
  crossfader: number = DJ_NEUTRAL_VALUES.crossfader,
): DeckId {
  if (bPlaying && !aPlaying) return 'b'
  if (aPlaying && bPlaying && crossfader > DJ_NEUTRAL_VALUES.crossfader) return 'b'
  return 'a'
}

export function smoothControlValue(current: number, target: number, strength = 0.32) {
  const amount = clamp(strength, 0, 1)
  return current + (target - current) * amount
}

export function smoothBoundedControlValue(
  current: number,
  target: number,
  min: number,
  max: number,
  strength = 0.32,
) {
  return clamp(smoothControlValue(current, target, strength), min, max)
}

export function isGestureFrameEngaged(frame: GestureFrame, alreadyHeld = false) {
  return frame.detected && frame.openFingers >= (alreadyHeld ? 2 : GESTURE_ENGAGE_FINGERS)
}

export function relativeGestureValue(
  baselineValue: number,
  baselineInput: number,
  currentInput: number,
  sensitivity: number,
) {
  const delta = currentInput - baselineInput
  const adjusted = Math.sign(delta) * Math.max(0, Math.abs(delta) - POSITION_GESTURE_DEAD_ZONE)
  return baselineValue + adjusted * sensitivity
}

export function appendWaveformSample(
  history: number[],
  level: number,
  sampleCount = DJ_WAVEFORM_SAMPLES,
) {
  if (sampleCount <= 0) return []
  return [
    ...history.slice(Math.max(0, history.length - sampleCount + 1)),
    Math.round(clamp(level, 0, 100)),
  ].slice(-sampleCount)
}

async function analyzeAudioFile(file: File, knownBpm?: number, firstBarSeconds?: number): Promise<TrackAnalysis | null> {
  const Context = window.AudioContext
  if (
    !Context ||
    typeof Context.prototype.decodeAudioData !== 'function' ||
    file.size > MAX_TRACK_ANALYSIS_BYTES
  ) return null

  const context = new Context()
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer())
    const channels: Float32Array[] = []
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      channels.push(buffer.getChannelData(channel).slice())
    }
    if (typeof Worker === 'undefined') {
      const mixed = new Float32Array(buffer.length)
      for (const data of channels) {
        for (let index = 0; index < buffer.length; index += 1) {
          mixed[index] += data[index] / channels.length
        }
      }
      const { analyzeTrackPcm } = await import('../lib/trackAnalysis')
      return analyzeTrackPcm(mixed, buffer.sampleRate, { knownBpm, firstBarSeconds })
    }

    const worker = new Worker(
      new URL('../workers/trackAnalysisWorker.ts', import.meta.url),
      { type: 'module' },
    )
    return await new Promise<TrackAnalysis>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        worker.terminate()
        reject(new Error('Track analysis timed out.'))
      }, 20_000)
      worker.onmessage = (event: MessageEvent<{ analysis?: TrackAnalysis; error?: string }>) => {
        window.clearTimeout(timeout)
        worker.terminate()
        if (event.data.analysis) resolve(event.data.analysis)
        else reject(new Error(event.data.error ?? 'Track analysis failed.'))
      }
      worker.onerror = () => {
        window.clearTimeout(timeout)
        worker.terminate()
        reject(new Error('Track analysis worker failed.'))
      }
      worker.postMessage(
        { channels, sampleRate: buffer.sampleRate, knownBpm, firstBarSeconds },
        channels.map((channel) => channel.buffer),
      )
    })
  } finally {
    if (context.state !== 'closed') await context.close()
  }
}

function initialDeckState(): DeckState {
  return {
    authoredBarOffsetSeconds: null,
    authoredBeatsPerBar: null,
    name: 'No track loaded',
    loaded: false,
    playing: false,
    duration: 0,
    currentTime: 0,
    cuePoint: null,
    beatLoop: null,
    loopPending: false,
    loopMessage: null,
    volume: DJ_NEUTRAL_VALUES.volume,
    bassDb: 0,
    filter: DJ_NEUTRAL_VALUES.filter,
    tempo: DJ_NEUTRAL_VALUES.tempo,
    bpm: null,
    bpmStatus: 'Load a track',
    audioLevel: 0,
    waveform: Array.from({ length: DJ_WAVEFORM_SAMPLES }, () => 0),
    overview: [],
    structure: null,
    beats: [],
    bars: [],
    beatGridConfidence: 0,
    analysisStatus: 'Load a track',
    error: null,
    sourceKind: 'none',
  }
}

function deckLabel(id: DeckId) {
  return id === 'a' ? 'Deck A' : 'Deck B'
}

function waitForMediaReady(
  audio: HTMLAudioElement,
  signal?: AbortSignal,
  timeoutMs = DEMO_MEDIA_READY_TIMEOUT_MS,
) {
  if (!Number.isFinite(audio.readyState) || audio.readyState >= 3) {
    return Promise.resolve()
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false
    const finish = (error?: Error | DOMException) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      audio.removeEventListener('canplay', handleReady)
      audio.removeEventListener('error', handleError)
      signal?.removeEventListener('abort', handleAbort)
      if (error) reject(error)
      else resolve()
    }
    const handleReady = () => finish()
    const handleError = () => finish(new Error('The bundled demo audio could not be prepared.'))
    const handleAbort = () => finish(
      signal?.reason instanceof Error
        ? signal.reason
        : new DOMException('Bundled demo loading was cancelled.', 'AbortError'),
    )
    const timeout = setTimeout(
      () => finish(new Error('The bundled demo audio took too long to prepare.')),
      timeoutMs,
    )

    audio.addEventListener('canplay', handleReady, { once: true })
    audio.addEventListener('error', handleError, { once: true })
    signal?.addEventListener('abort', handleAbort, { once: true })
    if (signal?.aborted) handleAbort()
  })
}

export function useDjMixer(studio = false) {
  const [decks, setDecks] = useState<Record<DeckId, DeckState>>({
    a: initialDeckState(),
    b: initialDeckState(),
  })
  const [effects, setEffects] = useState<Record<DeckId, { selected: DjEffect | null; amount: number; rate: number; pending: boolean; error: string | null }>>({
    a: { selected: null, amount: 35, rate: 50, pending: false, error: null },
    b: { selected: null, amount: 35, rate: 50, pending: false, error: null },
  })
  const effectsStateRef = useRef(effects)
  const effectsRef = useRef<Partial<Record<DeckId, ReturnType<typeof createDeckEffects>>>>({})
  const [crossfader, setCrossfaderState] = useState(0)
  const [activeDeck, setActiveDeck] = useState<DeckId>('a')
  const [selectedControl, setSelectedControl] = useState<DjControl>('crossfader')
  const [performanceControls, setPerformanceControls] = useState<PerformanceControls>({
    volume: true,
    filter: true,
  })
  const [performanceHandsSwapped, setPerformanceHandsSwapped] = useState(false)
  const [gestureSensitivity, setGestureSensitivityState] = useState<GestureSensitivity>('balanced')
  const [performanceAudioReady, setPerformanceAudioReady] = useState(false)
  const [airMix, setAirMix] = useState<AirMixState>(INITIAL_AIR_MIX_STATE)
  const [gestureStatus, setGestureStatus] = useState('Waiting for a hand')
  const [gesturePhase, setGesturePhase] = useState<'locked' | 'calibrating' | 'armed'>(
    'locked',
  )
  const [gestureReleaseRequired, setGestureReleaseRequired] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const [bpmSync, setBpmSync] = useState<BpmSyncSnapshot | null>(null)
  const [lateDeck, setLateDeck] = useState<DeckId | null>(null)
  const cancelBeatCheck = useRef<(() => void) | null>(null)
  const [bpmSyncMessage, setBpmSyncMessage] = useState(
    'The playing deck leads. Click again to restore both original tempos.',
  )
  const decksRef = useRef(decks)
  const activeDeckRef = useRef(activeDeck)
  const crossfaderRef = useRef(crossfader)
  const bpmSyncRef = useRef<BpmSyncSnapshot | null>(null)
  const audioElementsRef = useRef<Record<DeckId, HTMLAudioElement | null>>({ a: null, b: null })
  const objectUrlsRef = useRef<Record<DeckId, string | null>>({ a: null, b: null })
  const sourcesRef = useRef<Partial<Record<DeckId, File | HostedTrack>>>({})
  const deckLoopsRef = useRef<Partial<Record<DeckId, ReturnType<typeof createDeckLoop>>>>({})
  const loopRequestRef = useRef({ a: 0, b: 0 })
  const audioContextRef = useRef<AudioContext | null>(null)
  const monitorRef = useRef<GainNode | null>(null)
  const setPreviewSolo = useCallback((solo: boolean) => {
    const monitor = monitorRef.current
    if (monitor) monitor.gain.setTargetAtTime(solo ? 0 : 1, monitor.context.currentTime, 0.012)
  }, [])
  const masterNodeRef = useRef<DynamicsCompressorNode | null>(null)
  const studioOutputRef = useRef<GainNode | null>(null)
  const masterCaptureReleasesRef = useRef(new Set<() => void>())
  const captureGenerationRef = useRef(0)
  const nodesRef = useRef<Partial<Record<DeckId, DeckNodes>>>({})
  const meterAnimationRef = useRef<number | null>(null)
  const bpmRequestRef = useRef<Record<DeckId, number>>({ a: 0, b: 0 })
  const demoGenerationRef = useRef<AbortController | null>(null)
  const trackAnalysisTailRef = useRef(Promise.resolve())
  const tapTimesRef = useRef<Record<DeckId, number[]>>({ a: [], b: [] })
  const lastGestureUpdateAtRef = useRef(0)
  const gestureEngagedRef = useRef(false)
  const performanceGestureInputEnabledRef = useRef(false)
  const gestureRequiresReleaseRef = useRef(false)
  const gestureReleasePendingRef = useRef<{
    reason: 'fist' | 'lost'
    releaseAt: number
  } | null>(null)
  const smoothedGestureRef = useRef<{
    control: DjControl
    deck: DeckId | 'master'
    value: number
  } | null>(null)
  const filterGestureRef = useRef<FilterGestureState>(createFilterGestureState())
  const gestureClutchRef = useRef<GestureClutchState>(createGestureClutchState())
  const positionGestureRef = useRef<PositionGesture | null>(null)
  const filterReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const performanceControlsRef = useRef<PerformanceControls>({
    volume: true,
    filter: true,
  })
  const performanceHandsSwappedRef = useRef(false)
  const gestureSensitivityRef = useRef<GestureSensitivity>('balanced')
  const manualHandLocksRef = useRef<Record<PerformanceControl, number | null>>({ volume: null, filter: null })
  const handPositionGesturesRef = useRef<Record<DeckId, VolumePickup | null>>({
    a: null,
    b: null,
  })
  const handFilterGesturesRef = useRef<Record<DeckId, FilterGestureState>>({
    a: createFilterGestureState(),
    b: createFilterGestureState(),
  })
  const handFilterReleaseTimersRef = useRef<
    Record<DeckId, ReturnType<typeof setTimeout> | null>
  >({ a: null, b: null })
  const handReadingsRef = useRef<Record<DeckId, Record<PerformanceControl, GestureReading | null>>>({
    a: { volume: null, filter: null },
    b: { volume: null, filter: null },
  })
  const handAssignmentRef = useRef<HandAssignmentState>(createHandAssignmentState())
  const studioPointRef = useRef<((hands: typeof trackedHandsRef.current, now: number) => 'left' | 'right' | null) | null>(null)
  const trackedHandsRef = useRef<{ left: HandSummary | null; right: HandSummary | null }>({ left: null, right: null })
  const performanceAudioReadyRef = useRef(false)
  const airMixGenerationRef = useRef(0)
  const airMixRunRef = useRef<ActiveAirMixRun | null>(null)
  const cancelAirMixRef = useRef<(silent?: boolean) => void>(() => undefined)

  useEffect(() => {
    activeDeckRef.current = activeDeck
  }, [activeDeck])

  useEffect(() => {
    crossfaderRef.current = crossfader
  }, [crossfader])

  useEffect(() => {
    performanceControlsRef.current = performanceControls
  }, [performanceControls])

  useEffect(() => {
    performanceHandsSwappedRef.current = performanceHandsSwapped
  }, [performanceHandsSwapped])

  useEffect(() => {
    performanceAudioReadyRef.current = performanceAudioReady
  }, [performanceAudioReady])

  const patchDeck = useCallback((id: DeckId, patch: Partial<DeckState>) => {
    const current = decksRef.current
    const next = { ...current, [id]: { ...current[id], ...patch } }
    decksRef.current = next
    setDecks(next)
  }, [])

  const setDeckBass = useCallback((id: DeckId, db: number) => {
    if (!studio || !Number.isFinite(db)) return
    const bassDb = Math.round(clamp(db, -24, 0))
    const bass = nodesRef.current[id]?.bass
    if (bass) bass.gain.setTargetAtTime(bassDb, audioContextRef.current!.currentTime, 0.018)
    patchDeck(id, { bassDb })
  }, [patchDeck, studio])

  const setDeckFilter = useCallback(
    (id: DeckId, value: number, timeConstant = 0.045) => {
      const filter = Math.round(clamp(value, 0, 100))
      if (filter === decksRef.current[id].filter) return
      nodesRef.current[id]?.filter.set(filter, timeConstant)
      patchDeck(id, { filter })
    },
    [patchDeck],
  )

  const queueTrackAnalysis = useCallback(
    (
      id: DeckId,
      file: File,
      requestId: number,
      knownBpm?: number | null,
      preserveAuthoredGrid = false,
    ) => {
      if (file.size > MAX_TRACK_ANALYSIS_BYTES) {
        patchDeck(id, { analysisStatus: 'Large track ready · beat overview skipped' })
        return
      }

      const firstBar = preserveAuthoredGrid ? decksRef.current[id].authoredBarOffsetSeconds ?? undefined : undefined
      patchDeck(id, { analysisStatus: 'Analyzing waveform and estimated beat grid…' })
      const task = trackAnalysisTailRef.current.then(() =>
        bpmRequestRef.current[id] === requestId
          ? analyzeAudioFile(file, knownBpm ?? undefined, firstBar)
          : null,
      )
      trackAnalysisTailRef.current = task.then(
        () => undefined,
        () => undefined,
      )

      void task.then((analysis) => {
        if (bpmRequestRef.current[id] !== requestId || !decksRef.current[id].loaded) return
        const tapped = tapTimesRef.current[id].length > 0
        const manualGrid = tapped ? buildBeatGrid(
          analysis?.durationSeconds ?? decksRef.current[id].duration,
          decksRef.current[id].bpm,
          analysis?.beatOffsetSeconds ?? 0,
        ) : null
        const bpmPatch = tapped || knownBpm ? {} : {
          bpm: analysis?.bpm ?? null,
          bpmStatus: analysis?.bpm ? `${analysis.bpm} BPM estimated` : 'Tap BPM to set tempo',
        }
        patchDeck(id, {
          ...bpmPatch,
          overview: analysis?.overview ?? decksRef.current[id].overview,
          structure: analysis?.structure ?? null,
          beats: preserveAuthoredGrid ? [] : manualGrid?.beats ?? analysis?.beats ?? [],
          bars: preserveAuthoredGrid ? [] : manualGrid?.bars ?? analysis?.bars ?? [],
          beatGridConfidence: preserveAuthoredGrid ? 1 : tapped ? 0 : analysis?.beatGridConfidence ?? 0,
          analysisStatus: preserveAuthoredGrid
            ? analysis
              ? 'Bundled demo waveform ready · authored tempo grid'
              : 'Bundled demo ready · waveform analysis unavailable'
            : analysis
              ? analysis.beats.length
                ? 'Waveform ready · beat and bar lines are estimated'
                : 'Waveform ready · no reliable beat grid found'
              : 'Track ready · waveform analysis unavailable',
        })
      }).catch(() => {
        if (bpmRequestRef.current[id] === requestId) {
          patchDeck(id, {
            ...(!knownBpm && !tapTimesRef.current[id].length ? { bpmStatus: 'Tap BPM to set tempo' } : {}),
            analysisStatus: preserveAuthoredGrid
              ? 'Bundled demo ready · waveform analysis unavailable'
              : 'Track ready · waveform analysis unavailable',
          })
        }
      })
    },
    [patchDeck],
  )

  const setAudioElement = useCallback((id: DeckId, element: HTMLAudioElement | null) => {
    if (element) element.preservesPitch = true
    audioElementsRef.current[id] = element
  }, [])

  const cancelDemoMix = useCallback(() => {
    const generation = demoGenerationRef.current
    if (!generation) return
    generation.abort()
    if (demoGenerationRef.current === generation) {
      demoGenerationRef.current = null
      setDemoLoading(false)
    }
  }, [])

  const cancelFilterRelease = useCallback(() => {
    if (filterReleaseTimerRef.current !== null) {
      clearTimeout(filterReleaseTimerRef.current)
      filterReleaseTimerRef.current = null
    }
  }, [])

  const cancelHandFilterRelease = useCallback((id: DeckId) => {
    const timer = handFilterReleaseTimersRef.current[id]
    if (timer !== null) clearTimeout(timer)
    handFilterReleaseTimersRef.current[id] = null
  }, [])

  const resetHandGestureSession = useCallback(
    (id: DeckId) => {
      cancelHandFilterRelease(id)
      handPositionGesturesRef.current[id] = null
      handFilterGesturesRef.current[id] = createFilterGestureState()
      handReadingsRef.current[id] = { volume: null, filter: null }
    },
    [cancelHandFilterRelease],
  )

  const disarmGesture = useCallback(
    (message?: string) => {
      const wasEngaged = gestureClutchRef.current.phase !== 'locked'
      const engagedFilterDecks = new Set<DeckId>()
      if (filterGestureRef.current.phase !== 'idle') {
        engagedFilterDecks.add(filterGestureRef.current.deck)
      }
      for (const id of DECK_IDS) {
        if (handFilterGesturesRef.current[id].phase !== 'idle') {
          engagedFilterDecks.add(id)
        }
      }
      cancelFilterRelease()
      gestureEngagedRef.current = false
      if (wasEngaged) {
        gestureRequiresReleaseRef.current = true
        gestureReleasePendingRef.current = null
      }
      const requiresRelease = gestureRequiresReleaseRef.current
      gestureClutchRef.current = createGestureClutchState()
      positionGestureRef.current = null
      filterGestureRef.current = createFilterGestureState()
      smoothedGestureRef.current = null
      for (const id of DECK_IDS) resetHandGestureSession(id)
      for (const id of engagedFilterDecks) {
        setDeckFilter(id, DJ_NEUTRAL_VALUES.filter, 0.12)
      }
      setGesturePhase('locked')
      setGestureReleaseRequired(requiresRelease)
      if (message) setGestureStatus(message)
      return requiresRelease
    },
    [cancelFilterRelease, resetHandGestureSession, setDeckFilter],
  )

  const setPerformanceGestureInputEnabled = useCallback(
    (enabled: boolean) => {
      if (performanceGestureInputEnabledRef.current === enabled) return
      performanceGestureInputEnabledRef.current = enabled
      handAssignmentRef.current = createHandAssignmentState()
      trackedHandsRef.current = { left: null, right: null }
      manualHandLocksRef.current = { volume: null, filter: null }
      if (!enabled) disarmGesture()
    },
    [disarmGesture],
  )

  const updateCrossfadeNodes = useCallback((value: number) => {
    const context = audioContextRef.current
    if (!context) return
    const gains = equalPowerCrossfade(value)
    for (const id of DECK_IDS) {
      const param = nodesRef.current[id]?.crossfade.gain
      if (!param) continue
      holdAudioParam(param, context.currentTime)
      param.setTargetAtTime(gains[id], context.currentTime, 0.065)
    }
  }, [])

  const stopMeter = useCallback(() => {
    if (meterAnimationRef.current === null) return
    cancelAnimationFrame(meterAnimationRef.current)
    meterAnimationRef.current = null
  }, [])

  const shouldRunMeter = useCallback(
    () =>
      !document.hidden &&
      DECK_IDS.some((id) => decksRef.current[id].playing),
    [],
  )

  const startMeter = useCallback(() => {
    if (meterAnimationRef.current !== null || !shouldRunMeter()) return
    let lastUpdate = 0
    const update = (now: number) => {
      meterAnimationRef.current = null
      if (!shouldRunMeter()) return
      if (now - lastUpdate > 80) {
        for (const id of DECK_IDS) {
          const nodes = nodesRef.current[id]
          if (!nodes) continue
          const current = decksRef.current[id]
          let peak = 0
          if (current.playing) {
            for (const analyser of nodes.analysers) {
              analyser.getFloatTimeDomainData(nodes.samples)
              peak = Math.max(peak, signalPeakPercent(nodes.samples))
            }
          }
          const audioLevel = current.playing
            ? Math.round(Math.max(peak, current.audioLevel - (now - lastUpdate) * 0.05))
            : 0
          const waveform = appendWaveformSample(current.waveform, audioLevel)
          const waveformChanged = waveform.some(
            (value, index) => value !== current.waveform[index],
          )
          const loopTime = deckLoopsRef.current[id]?.position()
          if (current.audioLevel !== audioLevel || waveformChanged || loopTime !== undefined) {
            patchDeck(id, { audioLevel, waveform, currentTime: loopTime ?? current.currentTime })
          }
        }
        lastUpdate = now
      }
      meterAnimationRef.current = requestAnimationFrame(update)
    }
    meterAnimationRef.current = requestAnimationFrame(update)
  }, [patchDeck, shouldRunMeter])

  const clearMeterLevels = useCallback(() => {
    for (const id of DECK_IDS) {
      if (decksRef.current[id].audioLevel !== 0) patchDeck(id, { audioLevel: 0 })
    }
  }, [patchDeck])

  useEffect(() => {
    if (decks.a.playing || decks.b.playing) startMeter()
    else {
      stopMeter()
      clearMeterLevels()
    }
  }, [clearMeterLevels, decks.a.playing, decks.b.playing, startMeter, stopMeter])

  useEffect(() => {
    const syncMeterVisibility = () => {
      if (document.hidden) stopMeter()
      else startMeter()
    }
    document.addEventListener('visibilitychange', syncMeterVisibility)
    return () => document.removeEventListener('visibilitychange', syncMeterVisibility)
  }, [startMeter, stopMeter])

  const ensureDeckGraph = useCallback(
    async (id: DeckId) => {
      const audio = audioElementsRef.current[id]
      if (!audio) throw new Error(`${deckLabel(id)} is not ready.`)
      let context = audioContextRef.current
      if (!context) {
        context = new AudioContext()
        audioContextRef.current = context
      }
      let master = masterNodeRef.current
      if (!master) {
        master = context.createDynamicsCompressor()
        master.threshold.value = -6
        master.knee.value = 8
        master.ratio.value = 10
        master.attack.value = 0.003
        master.release.value = 0.18
        // Leave 3 dB after compression for summed transients and codec overshoot.
        // Both capture and speakers use this trim. Solo only mutes the speakers.
        if (studio) {
          const output = context.createGain()
          output.gain.value = 10 ** (-3 / 20)
          studioOutputRef.current = output
          master.connect(output)
          const monitor = context.createGain()
          output.connect(monitor)
          monitor.connect(context.destination)
          monitorRef.current = monitor
        } else master.connect(context.destination)
        masterNodeRef.current = master
      }
      if (!nodesRef.current[id]) {
        const source = context.createMediaElementSource(audio)
        const volume = context.createGain()
        const crossfade = context.createGain()
        const input = context.createGain()
        const mediaGain = context.createGain()
        source.connect(mediaGain)
        mediaGain.connect(input)
        // Both the media element and loop player feed input. The shelf precedes
        // both filter paths and the FX send, including the dry center position.
        const bass = studio ? context.createBiquadFilter() : null
        if (bass) {
          bass.type = 'lowshelf'
          bass.frequency.value = 180
          bass.gain.value = decksRef.current[id].bassDb
          input.connect(bass)
        }
        const filter = createDeckFilter(context, bass ?? input, decksRef.current[id].filter)
        const splitter = context.createChannelSplitter(2)
        const samples = new Float32Array(2_048)
        const analysers = [0, 1].map((channel) => {
          const analyser = context.createAnalyser()
          analyser.fftSize = samples.length
          splitter.connect(analyser, channel)
          return analyser
        })
        volume.gain.value = channelGainFromPercent(decksRef.current[id].volume)
        crossfade.gain.value = equalPowerCrossfade(crossfaderRef.current)[id]
        filter.output.connect(volume)
        volume.connect(crossfade)
        crossfade.connect(master)
        crossfade.connect(splitter)
        nodesRef.current[id] = {
          input,
          mediaGain,
          bass,
          filter,
          analysers,
          volume,
          crossfade,
          samples,
        }
      }
      if (context.state === 'suspended') await context.resume()
    },
    [studio],
  )

  const patchEffect = useCallback((id: DeckId, patch: Partial<typeof effects.a>) => {
    const next = { ...effectsStateRef.current, [id]: { ...effectsStateRef.current[id], ...patch } }
    if (studio && (effectsStateRef.current[id].selected === 'reverb') !== (next[id].selected === 'reverb')) {
      // Changing what the level hand owns always requires fresh relative pickup.
      handPositionGesturesRef.current[id] = null
      handReadingsRef.current[id].volume = null
    }
    effectsStateRef.current = next
    setEffects(next)
  }, [studio])

  const updateEffect = useCallback((id: DeckId, patch: Partial<typeof effects.a>) => {
    const deck = decksRef.current[id]
    const fx = { ...effectsStateRef.current[id], ...patch }
    effectsRef.current[id]?.set(fx.selected, fx.amount, deck.bpm ? deck.bpm * (1 + deck.tempo / 100) : null, fx.rate)
    patchEffect(id, patch)
  }, [patchEffect])

  const setEffectAmount = useCallback((id: DeckId, amount: number) => {
    updateEffect(id, { amount: Math.round(clamp(amount, 0, 100)) })
  }, [updateEffect])

  const setEffectRate = useCallback((id: DeckId, value: number) => {
    const fx = effectsStateRef.current[id]
    if (!fx.selected || fx.selected === 'reverb' || fx.pending) return
    const rate = snapRate(fx.selected, value)
    if (rate === fx.rate) return
    try {
      updateEffect(id, { rate, error: null })
    } catch {
      patchEffect(id, { error: 'Could not change FX timing. Turn the knob to retry.' })
    }
  }, [patchEffect, updateEffect])

  const resetEffect = useCallback((id: DeckId) => {
    if (effectsStateRef.current[id].pending) return
    effectsRef.current[id]?.set(null, 35, null)
    patchEffect(id, { selected: null, amount: 35, rate: 50, error: null })
  }, [patchEffect])

  const toggleEffect = useCallback(async (id: DeckId, effect: DjEffect) => {
    if (!decksRef.current[id].loaded || effectsStateRef.current[id].pending) return
    const generation = captureGenerationRef.current
    patchEffect(id, { pending: true, error: null })
    try {
      // Resume audio immediately from the trusted click, before loading the DSP.
      const [, { createDeckEffects }] = await Promise.all([ensureDeckGraph(id), import('../lib/djEffects')])
      if (generation !== captureGenerationRef.current) return
      const context = audioContextRef.current!
      const nodes = nodesRef.current[id]!
      effectsRef.current[id] ??= createDeckEffects(context, nodes.filter.output, nodes.volume)
      const selected = effectsStateRef.current[id].selected === effect ? null : effect
      updateEffect(id, { selected, pending: false, rate: snapRate(effect, effectsStateRef.current[id].rate) })
    } catch {
      if (generation === captureGenerationRef.current) patchEffect(id, { pending: false, error: 'Effect could not start. Click again to retry.' })
    }
  }, [ensureDeckGraph, patchEffect, updateEffect])

  useEffect(() => {
    for (const id of DECK_IDS) {
      const deck = decksRef.current[id]
      const effect = effectsStateRef.current[id]
      effectsRef.current[id]?.set(effect.selected, effect.amount, deck.bpm ? deck.bpm * (1 + deck.tempo / 100) : null, effect.rate)
    }
  }, [decks.a.bpm, decks.a.tempo, decks.b.bpm, decks.b.tempo])

  const createMasterCapture = useCallback(async (): Promise<MasterCaptureHandle> => {
    const captureGeneration = captureGenerationRef.current
    const loadedDeckIds = DECK_IDS.filter((id) => decksRef.current[id].loaded)
    if (!loadedDeckIds.length) throw new Error('Load a track before recording a replay.')

    await Promise.all(loadedDeckIds.map(ensureDeckGraph))
    if (captureGeneration !== captureGenerationRef.current) {
      throw new Error('The master mix is no longer available.')
    }
    const context = audioContextRef.current
    const master = studioOutputRef.current ?? masterNodeRef.current
    if (!context || !master) throw new Error('The master mix is not ready yet.')
    if (typeof context.createMediaStreamDestination !== 'function') {
      throw new Error('This browser cannot record the master mix.')
    }

    const destination = context.createMediaStreamDestination()
    try {
      master.connect(destination)
    } catch {
      for (const track of destination.stream.getTracks()) track.stop()
      throw new Error('The browser could not connect the replay audio tap.')
    }
    let released = false
    const release = () => {
      if (released) return
      released = true
      masterCaptureReleasesRef.current.delete(release)
      try {
        master.disconnect(destination)
      } catch {
        // The audio context may already be closing during app teardown.
      }
      for (const track of destination.stream.getTracks()) track.stop()
    }
    masterCaptureReleasesRef.current.add(release)
    return { stream: destination.stream, release }
  }, [ensureDeckGraph])

  // Call synchronously from the demo click, before fetching/decoding audio.
  const unlockAudio = useCallback(async () => {
    try {
      await Promise.all(DECK_IDS.map(ensureDeckGraph))
      return true
    } catch {
      setGestureStatus('Sound could not start. Press Start performance to retry.')
      return false
    }
  }, [ensureDeckGraph])

  // Pulled only while the Terrace is visible. Reuse the existing post-fader
  // stereo analysers and scratch buffer without scheduling React updates.
  const readDanceBands = useCallback((id: DeckId) => {
    const nodes = nodesRef.current[id]
    const context = audioContextRef.current
    if (!nodes || !context || !decksRef.current[id].playing) return null
    let level = 0, bass = 0, air = 0
    for (const analyser of nodes.analysers) {
      analyser.getFloatTimeDomainData(nodes.samples)
      const channel = danceBands(nodes.samples, context.sampleRate)
      level = Math.max(level, channel.level)
      bass = Math.max(bass, channel.bass)
      air = Math.max(air, channel.air)
    }
    return { level, bass, air }
  }, [])

  const getPlaybackTime = useCallback((id: DeckId) => (
    deckLoopsRef.current[id]?.position()
      ?? audioElementsRef.current[id]?.currentTime
      ?? decksRef.current[id].currentTime
  ), [])

  const clearDeckLoop = useCallback((id: DeckId) => {
    loopRequestRef.current[id] += 1
    const loop = deckLoopsRef.current[id]
    const deck = decksRef.current[id]
    loop?.pause()
    delete deckLoopsRef.current[id]
    const media = nodesRef.current[id]?.mediaGain
    if (media) media.gain.value = 1
    if (loop || deck.loopPending || deck.loopMessage) {
      patchDeck(id, { beatLoop: null, loopPending: false, loopMessage: null })
    }
  }, [patchDeck])

  const leaveDeckLoop = useCallback(async (id: DeckId, position: number) => {
    const loop = deckLoopsRef.current[id]
    const audio = audioElementsRef.current[id]
    if (!loop || !audio) return
    const request = ++loopRequestRef.current[id]
    patchDeck(id, { loopPending: true, loopMessage: null })
    try {
      audio.currentTime = position
      if (decksRef.current[id].playing) await audio.play()
      if (request !== loopRequestRef.current[id]) return
      clearDeckLoop(id)
      patchDeck(id, { currentTime: audio.currentTime, playing: !audio.paused })
    } catch {
      if (request !== loopRequestRef.current[id]) return
      audio.pause()
      patchDeck(id, { loopPending: false, loopMessage: 'Could not resume the track. Try leaving the loop again.' })
    }
  }, [clearDeckLoop, patchDeck])

  const toggleBeatLoop = useCallback(async (id: DeckId) => {
    const deck = decksRef.current[id]
    if (deck.loopPending) return
    const active = deckLoopsRef.current[id]
    if (active) return leaveDeckLoop(id, active.position())
    const unavailable = deckLoopUnavailable(deck, Boolean(bpmSyncRef.current))
    const audio = audioElementsRef.current[id]
    const source = sourcesRef.current[id]
    if (unavailable || !audio || !source || ('size' in source && source.size > MAX_TRACK_ANALYSIS_BYTES)) {
      patchDeck(id, { loopMessage: unavailable ?? 'Choose a track under 32 MiB to loop.' })
      return
    }
    cancelAirMixRef.current()
    const request = ++loopRequestRef.current[id]
    patchDeck(id, { loopPending: true, loopMessage: null })
    try {
      await ensureDeckGraph(id)
      if (request !== loopRequestRef.current[id]) return
      const context = audioContextRef.current!
      const engine = await import('../lib/deckLoop')
      if (request !== loopRequestRef.current[id]) return
      // Keep long demo loops within the decoded sample budget of four minutes
      // at 48 kHz. Normal playback still uses the original stereo file.
      const decoder = deck.duration > MAX_LOOP_TRACK_SECONDS
        ? new OfflineAudioContext(2, 1, 24_000)
        : context
      const bytes = 'audio' in source ? await readHostedAudio(source) : await source.arrayBuffer()
      if (request !== loopRequestRef.current[id]) return
      const decoded = await decoder.decodeAudioData(bytes)
      if (request !== loopRequestRef.current[id]) return
      const current = decksRef.current[id]
      const offset = current.authoredBarOffsetSeconds
        ?? (current.beatGridConfidence >= 0.65 ? current.beats[0]?.timeSeconds : null)
        ?? current.cuePoint
        ?? 0
      const range = engine.fourBeatRange(audio.currentTime, decoded.duration, current.bpm ?? 0, offset)
      if (!range) throw new Error('This track has no complete four-beat loop.')
      const nodes = nodesRef.current[id]!
      const loop = engine.createDeckLoop(context, nodes.input, decoded, range, audio.currentTime)
      const playing = !audio.paused
      if (playing) loop.play()
      deckLoopsRef.current[id] = loop
      nodes.mediaGain.gain.value = 0
      audio.pause()
      patchDeck(id, { beatLoop: loop.range, currentTime: loop.position(), playing, loopPending: false })
    } catch (error) {
      if (request !== loopRequestRef.current[id]) return
      patchDeck(id, {
        loopPending: false,
        loopMessage: error instanceof Error && error.message.startsWith('This track has no')
          ? error.message
          : 'Could not prepare the loop. Try again or choose another track.',
      })
    }
  }, [ensureDeckGraph, leaveDeckLoop, patchDeck])

  const resetDeckAudioParameters = useCallback((id: DeckId) => {
    const audio = audioElementsRef.current[id]
    if (audio) {
      audio.playbackRate = 1
      audio.preservesPitch = true
    }
    const context = audioContextRef.current
    const nodes = nodesRef.current[id]
    if (!context || !nodes) return
    nodes.volume.gain.setTargetAtTime(
      channelGainFromPercent(DJ_NEUTRAL_VALUES.volume),
      context.currentTime,
      0.035,
    )
    nodes.bass?.gain.setTargetAtTime(0, context.currentTime, 0.018)
    nodes.filter.set(DJ_NEUTRAL_VALUES.filter, 0.035)
  }, [])

  const loadSource = useCallback(
    async (id: DeckId, source: File | HostedTrack, options: LoadFileOptions) => {
      try {
        const streaming = 'audio' in source
        if (!streaming) validateAudioFile(source)
        const audio = audioElementsRef.current[id]
        if (!audio) throw new Error(`${deckLabel(id)} is not ready.`)
        cancelAirMixRef.current()
        clearDeckLoop(id)
        if (
          demoGenerationRef.current &&
          options.demoGeneration !== demoGenerationRef.current
        ) {
          cancelDemoMix()
        }
        // Every accepted source needs a fresh trusted Start click before air
        // transport can rely on browser audio permission again.
        setPerformanceAudioReady(false)
        performanceAudioReadyRef.current = false
        const requestId = bpmRequestRef.current[id] + 1
        bpmRequestRef.current[id] = requestId
        disarmGesture(`${deckLabel(id)} changed · gesture pickup reset`)
        const syncSnapshot = bpmSyncRef.current
        if (syncSnapshot) {
          bpmSyncRef.current = null
          setBpmSync(null)
          for (const deckId of DECK_IDS) {
            const deckAudio = audioElementsRef.current[deckId]
            const originalTempo = syncSnapshot.originalTempos[deckId]
            if (deckAudio) {
              deckAudio.playbackRate = 1 + originalTempo / 100
              deckAudio.preservesPitch = true
            }
            patchDeck(deckId, {
              tempo: originalTempo,
              bpmStatus: syncSnapshot.originalStatuses[deckId],
              error: null,
            })
          }
          setBpmSyncMessage('New track loaded · BPM Sync reset')
        }
        if (objectUrlsRef.current[id]) URL.revokeObjectURL(objectUrlsRef.current[id] ?? '')
        const nextUrl = streaming ? streamUrl(source) : URL.createObjectURL(source)
        objectUrlsRef.current[id] = streaming ? null : nextUrl
        sourcesRef.current[id] = source
        audio.pause()
        audio.loop = options.loop ?? false
        audio.preload = options.preload ?? 'metadata'
        audio.crossOrigin = streaming ? 'anonymous' : null
        audio.src = nextUrl
        resetDeckAudioParameters(id)
        audio.load()
        tapTimesRef.current[id] = []
        const knownBpm = options.knownBpm ? normalizeBpm(options.knownBpm) : null
        patchDeck(id, {
          ...initialDeckState(),
          duration: streaming ? source.duration : 0,
          name: options.title ?? source.name.replace(/\.[^.]+$/, ''),
          loaded: true,
          authoredDropSeconds: options.authoredDropSeconds,
          authoredBarOffsetSeconds:
            options.sourceKind === 'demo' || options.demoGeneration
              ? options.authoredBarOffsetSeconds ?? null
              : null,
          authoredBeatsPerBar:
            options.sourceKind === 'demo' || options.demoGeneration
              ? options.authoredBeatsPerBar ?? null
              : null,
          sourceKind: options.sourceKind ?? (options.demoGeneration ? 'demo' : 'local'),
          overview: options.overview ? [...options.overview] : [],
          bpm: knownBpm,
          bpmStatus: knownBpm ? `${knownBpm} BPM demo` : 'Waiting for BPM analysis…',
          analysisStatus: 'Waiting for waveform analysis…',
        })
        if (streaming) {
          // Native media can start with a byte range. Never gate either deck on
          // a full download, the other deck, or a pending waveform request.
          void readHostedMap(source).then(
            map => {
              if (bpmRequestRef.current[id] !== requestId) return
              patchDeck(id, { ...map, beatGridConfidence: 1, analysisStatus: 'Waveform and tempo grid ready' })
            },
            () => {
              if (bpmRequestRef.current[id] !== requestId) return
              patchDeck(id, { analysisStatus: 'Waveform unavailable · tempo grid ready' })
            },
          )
          return true
        }
        if (knownBpm) {
          if (options.demoGeneration) {
            if (options.overview?.length) {
              patchDeck(id, { analysisStatus: 'Bundled demo waveform ready · authored tempo grid' })
            }
            return true
          }
          queueTrackAnalysis(id, source, requestId, knownBpm)
          return true
        }
        if (source.size > MAX_TRACK_ANALYSIS_BYTES) patchDeck(id, { bpmStatus: 'Tap BPM to set tempo' })
        queueTrackAnalysis(id, source, requestId)
        return true
      } catch (error) {
        patchDeck(id, {
          error: error instanceof Error ? error.message : 'The track could not be loaded.',
        })
        return false
      }
    },
    [
      cancelDemoMix,
      clearDeckLoop,
      disarmGesture,
      patchDeck,
      queueTrackAnalysis,
      resetDeckAudioParameters,
    ],
  )

  const loadFile = useCallback(
    async (id: DeckId, file?: File, options: LoadFileOptions = {}) =>
      file ? loadSource(id, file, options) : false,
    [loadSource],
  )

  const loadHostedDeck = useCallback((id: DeckId) => {
    const track = HOSTED_SET[id === 'a' ? 0 : 1]
    return loadSource(id, track, {
      title: track.title, knownBpm: track.bpm, authoredBarOffsetSeconds: track.firstBarSeconds,
      authoredBeatsPerBar: 4, loop: true, preload: 'auto', sourceKind: 'demo',
    })
  }, [loadSource])

  const togglePlayback = useCallback(
    async (id: DeckId) => {
      cancelAirMixRef.current()
      const audio = audioElementsRef.current[id]
      if (!audio || !decksRef.current[id].loaded) return
      try {
        const loop = deckLoopsRef.current[id]
        if (loop) {
          const request = ++loopRequestRef.current[id]
          audio.pause()
          const playing = !decksRef.current[id].playing
          if (playing) {
            await ensureDeckGraph(id)
            if (loopRequestRef.current[id] !== request) return
            loop.play()
          } else loop.pause()
          patchDeck(id, { playing, currentTime: loop.position(), loopPending: false, loopMessage: null })
          return
        }
        if (decksRef.current[id].loopPending) clearDeckLoop(id)
        if (!audio.paused) {
          audio.pause()
          return
        }
        const graphReady = ensureDeckGraph(id)
        const playbackStarted = audio.play()
        await Promise.all([graphReady, playbackStarted])
      } catch (error) {
        patchDeck(id, {
          error: error instanceof Error ? error.message : 'Playback could not start.',
        })
      }
    },
    [clearDeckLoop, ensureDeckGraph, patchDeck],
  )

  const toggleBoth = useCallback(async () => {
    cancelAirMixRef.current()
    const readyIds = DECK_IDS.filter((id) => decksRef.current[id].loaded)
    if (readyIds.length !== 2) {
      setGestureStatus('Load both decks to start them together')
      return
    }
    const shouldPause = readyIds.some((id) => decksRef.current[id].playing)
    if (readyIds.some((id) => decksRef.current[id].beatLoop || decksRef.current[id].loopPending)) {
      await Promise.all(readyIds
        .filter((id) => decksRef.current[id].playing === shouldPause)
        .map(togglePlayback))
      return
    }
    if (shouldPause) {
      for (const id of readyIds) audioElementsRef.current[id]?.pause()
      return
    }
    try {
      const graphPromises = readyIds.map(ensureDeckGraph)
      const playbackPromises = readyIds.map((id) => {
          const audio = audioElementsRef.current[id]
          if (!audio) throw new Error(`${deckLabel(id)} is not ready.`)
          return audio.play()
        })
      const results = await Promise.allSettled([...graphPromises, ...playbackPromises])
      if (results.some((result) => result.status === 'rejected')) {
        throw new Error('One deck could not start.')
      }
    } catch {
      for (const id of readyIds) {
        audioElementsRef.current[id]?.pause()
        patchDeck(id, { playing: false })
      }
      setGestureStatus('The browser blocked one deck. Press play on each deck once.')
    }
  }, [ensureDeckGraph, patchDeck, togglePlayback])

  const startPerformance = useCallback(async (preserveMix = false) => {
    cancelAirMixRef.current()
    const readyIds = DECK_IDS.filter((id) => decksRef.current[id].loaded)
    if (!readyIds.length) {
      setGestureStatus('Load at least one track before starting the performance')
      return false
    }

    const leadId: DeckId = readyIds.includes('a') ? 'a' : readyIds[0]
    // A slow background stream must not hold the lead deck or pause it on
    // failure. Blend can prime it later from its own trusted click.
    const deferPrime = !preserveMix && readyIds.some(id => {
      const source = sourcesRef.current[id]
      return id !== leadId && source && 'audio' in source && (audioElementsRef.current[id]?.readyState ?? 0) < 3
    })
    const primedIds = deferPrime ? [] : readyIds.filter((id) => !deckLoopsRef.current[id]
      && (preserveMix ? audioElementsRef.current[id]?.paused : id !== leadId))
    const leadAudio = audioElementsRef.current[leadId]
    if (!leadAudio) {
      patchDeck(leadId, { error: `${deckLabel(leadId)} is not ready.` })
      return false
    }

    try {
      const airMixReady = loadAirMixEngine()
      const leadGraphReady = ensureDeckGraph(leadId)
      const playbackPromises: Promise<unknown>[] = []

      if (!preserveMix && leadAudio.paused && !deckLoopsRef.current[leadId]) playbackPromises.push(leadAudio.play())
      for (const id of primedIds) {
        const audio = audioElementsRef.current[id]
        if (!audio) throw new Error(`${deckLabel(id)} is not ready.`)
        const wasMuted = audio.muted
        const parkedTime = audio.currentTime
        audio.muted = true
        const prime = audio.play().then(() => {
          audio.pause()
          audio.currentTime = preserveMix ? parkedTime : 0
          audio.muted = wasMuted
        }, (error) => {
          audio.muted = wasMuted
          throw error
        })
        playbackPromises.push(prime)
      }

      await Promise.all([airMixReady, leadGraphReady, ...playbackPromises])
      if (!preserveMix) {
        const leadCrossfader = sourceOnlyCrossfader(leadId)
        crossfaderRef.current = leadCrossfader
        setCrossfaderState(leadCrossfader)
        updateCrossfadeNodes(leadCrossfader)
        activeDeckRef.current = leadId
        setActiveDeck(leadId)
      }
      for (const id of readyIds) {
        if (!deferPrime || id === leadId) patchDeck(id, { error: null })
      }
      setPerformanceAudioReady(!deferPrime)
      performanceAudioReadyRef.current = !deferPrime
      setGestureStatus(
        preserveMix ? 'Transitions enabled · your mix is unchanged' : primedIds.length
          ? `${deckLabel(leadId)} playing · ${deckLabel(primedIds[0])} ready for air control`
          : `${deckLabel(leadId)} playing · hand controls ready`,
      )
      if (primedIds.length) {
        requestAnimationFrame(() => {
          for (const id of primedIds) {
            void ensureDeckGraph(id).catch((error) => {
              patchDeck(id, {
                error: error instanceof Error
                  ? error.message
                  : `${deckLabel(id)} controls could not be prepared.`,
              })
            })
          }
        })
      }
      return true
    } catch (error) {
      for (const id of readyIds) {
        if (preserveMix && !primedIds.includes(id)) continue
        const audio = audioElementsRef.current[id]
        if (audio) {
          audio.pause()
          if (!preserveMix) audio.muted = false
        }
        patchDeck(id, { playing: false })
      }
      setPerformanceAudioReady(false)
      performanceAudioReadyRef.current = false
      const message = error instanceof Error
        ? error.message
        : 'The browser could not enable performance audio.'
      patchDeck(preserveMix ? primedIds[0] ?? leadId : leadId, { error: message })
      setGestureStatus(preserveMix ? 'Press Enable transitions to retry' : 'Sound is still locked · press Start performance again')
      return false
    }
  }, [ensureDeckGraph, patchDeck, updateCrossfadeNodes])

  const seek = useCallback(
    (id: DeckId, time: number) => {
      cancelAirMixRef.current()
      const audio = audioElementsRef.current[id]
      if (!audio || !decksRef.current[id].loaded) return
      const duration = mediaDuration(audio, decksRef.current[id].duration)
      if (!duration) return
      const position = clamp(time, 0, duration)
      if (deckLoopsRef.current[id]) {
        void leaveDeckLoop(id, position)
        return
      }
      if (decksRef.current[id].loopPending) clearDeckLoop(id)
      audio.currentTime = position
      patchDeck(id, { currentTime: audio.currentTime })
    },
    [clearDeckLoop, leaveDeckLoop, patchDeck],
  )

  const setCuePoint = useCallback((id: DeckId) => {
    const deck = decksRef.current[id]
    if (!deck.loaded || !deck.duration) return
    const cuePoint = clamp(getPlaybackTime(id), 0, Math.max(0, deck.duration - 0.001))
    patchDeck(id, { cuePoint, loopMessage: null })
  }, [getPlaybackTime, patchDeck])

  const cueDeck = useCallback(
    (id: DeckId) => {
      cancelAirMixRef.current()
      const audio = audioElementsRef.current[id]
      if (!audio || !decksRef.current[id].loaded) return
      audio.pause()
      clearDeckLoop(id)
      try {
        const cue = decksRef.current[id].cuePoint
        audio.currentTime = cue ?? 0
        patchDeck(id, { currentTime: audio.currentTime, playing: false, error: null })
        setGestureStatus(`${deckLabel(id)} returned to ${cue === null ? 'the start' : 'cue'}`)
      } catch (error) {
        patchDeck(id, {
          playing: false,
          error: error instanceof Error ? error.message : 'The cue point could not be restored.',
        })
      }
    },
    [clearDeckLoop, patchDeck],
  )

  const jumpToPhrase = useCallback(
    (id: DeckId, index: number) => {
      const deck = decksRef.current[id]
      seek(id, phraseTimeForIndex(index, deck.duration))
    },
    [seek],
  )

  const setDeckVolume = useCallback(
    (id: DeckId, value: number, timeConstant = 0.045) => {
      const volume = Math.round(clamp(value, 0, 100))
      if (volume === decksRef.current[id].volume) return
      const context = audioContextRef.current
      if (context && nodesRef.current[id]) {
        nodesRef.current[id].volume.gain.setTargetAtTime(
          channelGainFromPercent(volume),
          context.currentTime,
          timeConstant,
        )
      }
      patchDeck(id, { volume })
    },
    [patchDeck],
  )

  const scheduleFilterRelease = useCallback(
    (releaseAt: number) => {
      cancelFilterRelease()
      const finishRelease = () => {
        const now = performance.now()
        const transition = transitionFilterGesture(filterGestureRef.current, {
          type: 'release-timeout',
          now,
        })
        filterGestureRef.current = transition.state
        if (
          transition.command === 'none' &&
          transition.state.phase === 'release-grace'
        ) {
          filterReleaseTimerRef.current = setTimeout(
            finishRelease,
            Math.max(0, transition.state.releaseAt - now),
          )
          return
        }
        filterReleaseTimerRef.current = null
        if (transition.command !== 'reset-neutral' || !transition.deck) return
        setDeckFilter(transition.deck, DJ_NEUTRAL_VALUES.filter, 0.12)
        smoothedGestureRef.current = null
        setGestureStatus(`${deckLabel(transition.deck)} filter returned to neutral`)
      }

      filterReleaseTimerRef.current = setTimeout(
        finishRelease,
        Math.max(0, releaseAt - performance.now()),
      )
    },
    [cancelFilterRelease, setDeckFilter],
  )

  const scheduleHandFilterRelease = useCallback(
    (id: DeckId, releaseAt: number) => {
      cancelHandFilterRelease(id)
      const finishRelease = () => {
        const now = performance.now()
        const transition = transitionFilterGesture(handFilterGesturesRef.current[id], {
          type: 'release-timeout',
          now,
        })
        handFilterGesturesRef.current[id] = transition.state
        if (
          transition.command === 'none' &&
          transition.state.phase === 'release-grace'
        ) {
          handFilterReleaseTimersRef.current[id] = setTimeout(
            finishRelease,
            Math.max(0, transition.state.releaseAt - now),
          )
          return
        }
        handFilterReleaseTimersRef.current[id] = null
        if (transition.command !== 'reset-neutral') return
        setDeckFilter(id, DJ_NEUTRAL_VALUES.filter, 0.12)
        setGestureStatus(`${deckLabel(id)} filter returned to neutral`)
      }

      handFilterReleaseTimersRef.current[id] = setTimeout(
        finishRelease,
        Math.max(0, releaseAt - performance.now()),
      )
    },
    [cancelHandFilterRelease, setDeckFilter],
  )

  const releaseGestureSession = useCallback(
    (reason: GestureSessionReleaseReason) => {
      const filterDeck =
        filterGestureRef.current.phase === 'idle' ? null : filterGestureRef.current.deck
      const handFilterDecks = DECK_IDS.filter(
        (id) => handFilterGesturesRef.current[id].phase !== 'idle',
      )

      cancelFilterRelease()
      gestureEngagedRef.current = false
      gestureRequiresReleaseRef.current = false
      gestureReleasePendingRef.current = null
      setGestureReleaseRequired(false)
      gestureClutchRef.current = createGestureClutchState()
      positionGestureRef.current = null
      filterGestureRef.current = createFilterGestureState()
      smoothedGestureRef.current = null
      lastGestureUpdateAtRef.current = 0
      handAssignmentRef.current = createHandAssignmentState()
      trackedHandsRef.current = { left: null, right: null }
      manualHandLocksRef.current = { volume: null, filter: null }
      for (const id of DECK_IDS) resetHandGestureSession(id)
      setGesturePhase('locked')
      if (filterDeck) {
        setDeckFilter(filterDeck, DJ_NEUTRAL_VALUES.filter, 0.12)
      }
      for (const id of handFilterDecks) {
        if (id !== filterDeck) setDeckFilter(id, DJ_NEUTRAL_VALUES.filter, 0.12)
      }
      setGestureStatus(GESTURE_SESSION_RELEASE_MESSAGES[reason])
    },
    [cancelFilterRelease, resetHandGestureSession, setDeckFilter],
  )

  const applyDeckTempo = useCallback(
    (id: DeckId, value: number) => {
      // Keep full precision in playbackRate; round only when displaying tempo.
      const tempo = clamp(value, -20, 20)
      const audio = audioElementsRef.current[id]
      if (audio) {
        audio.playbackRate = 1 + tempo / 100
        audio.preservesPitch = true
      }
      patchDeck(id, { tempo })
    },
    [patchDeck],
  )

  const releaseBpmSync = useCallback(
    (message = 'Original BPMs restored', restoreTempo = true) => {
      const snapshot = bpmSyncRef.current
      if (!snapshot) return false
      bpmSyncRef.current = null
      setBpmSync(null)
      for (const id of DECK_IDS) {
        if (restoreTempo) applyDeckTempo(id, snapshot.originalTempos[id])
        patchDeck(id, {
          bpmStatus: snapshot.originalStatuses[id],
          error: null,
        })
      }
      setBpmSyncMessage(message)
      return true
    },
    [applyDeckTempo, patchDeck],
  )

  const restoreTempo = useCallback((id: DeckId) => {
    if (airMixRunRef.current || bpmSyncRef.current || deckLoopsRef.current[id]) return
    applyDeckTempo(id, 0)
    patchDeck(id, { loopMessage: null })
    setBpmSyncMessage(deckLabel(id) + ' is back at its original tempo.')
  }, [applyDeckTempo, patchDeck])

  const setCrossfader = useCallback(
    (value: number) => {
      const next = Math.round(clamp(value, -100, 100))
      crossfaderRef.current = next
      setCrossfaderState(next)
      updateCrossfadeNodes(next)
    },
    [updateCrossfadeNodes],
  )

  const cancelAirMix = useCallback(
    (silent = false) => {
      airMixGenerationRef.current += 1
      const run = airMixRunRef.current
      airMixRunRef.current = null
      if (run) {
        if (run.timeout !== null) clearTimeout(run.timeout)
        if (run.animationFrame !== null) cancelAnimationFrame(run.animationFrame)
        setCrossfader(run.originalPosition)
        applyDeckTempo(run.targetId, run.targetOriginalTempo)
        const targetAudio = audioElementsRef.current[run.targetId]
        if (run.startedTarget && targetAudio) {
          targetAudio.pause()
          try {
            targetAudio.currentTime = run.targetOriginalCurrentTime
            patchDeck(run.targetId, {
              currentTime: run.targetOriginalCurrentTime,
              playing: false,
            })
          } catch {
            patchDeck(run.targetId, { playing: false })
          }
        }
      }
      if (!silent) {
        setAirMix(INITIAL_AIR_MIX_STATE)
        if (run) setGestureStatus('Air Mix cancelled · source deck restored')
      }
    },
    [applyDeckTempo, patchDeck, setCrossfader],
  )
  cancelAirMixRef.current = cancelAirMix

  const startAirMix = useCallback(async () => {
    if (DECK_IDS.some((id) => decksRef.current[id].beatLoop || decksRef.current[id].loopPending)) return false
    cancelAirMix(true)
    if (!performanceAudioReadyRef.current) {
      const copy = 'Press Start performance once before using Air Mix.'
      setAirMix({
        copy,
        direction: null,
        mode: null,
        phase: 'error',
        progress: 0,
        scheduledAt: null,
        startDelayMs: 0,
      })
      setGestureStatus(copy)
      return false
    }

    const loadGeneration = airMixGenerationRef.current
    const { authoredBarRescheduleDelayMs, planAirMix } = await loadAirMixEngine()
    if (airMixGenerationRef.current !== loadGeneration) return false

    // Air Mix owns the target tempo for the lifetime of this transition.
    releaseBpmSync('Air Mix takes over the matched tempos', false)
    const liveCurrentTime = (id: DeckId) => {
      const currentTime = audioElementsRef.current[id]?.currentTime
      return typeof currentTime === 'number' && Number.isFinite(currentTime)
        ? currentTime
        : decksRef.current[id].currentTime
    }
    const result = planAirMix({
      crossfader: crossfaderRef.current,
      decks: {
        a: {
          authoredBarOffsetSeconds: decksRef.current.a.authoredBarOffsetSeconds,
          authoredBeatsPerBar: decksRef.current.a.authoredBeatsPerBar,
          beatGridConfidence: decksRef.current.a.beatGridConfidence,
          bpm: decksRef.current.a.bpm,
          currentTime: liveCurrentTime('a'),
          filter: decksRef.current.a.filter,
          loaded: decksRef.current.a.loaded,
          playing: decksRef.current.a.playing,
          sourceKind: decksRef.current.a.sourceKind,
          tempo: decksRef.current.a.tempo,
          volume: decksRef.current.a.volume,
        },
        b: {
          authoredBarOffsetSeconds: decksRef.current.b.authoredBarOffsetSeconds,
          authoredBeatsPerBar: decksRef.current.b.authoredBeatsPerBar,
          beatGridConfidence: decksRef.current.b.beatGridConfidence,
          bpm: decksRef.current.b.bpm,
          currentTime: liveCurrentTime('b'),
          filter: decksRef.current.b.filter,
          loaded: decksRef.current.b.loaded,
          playing: decksRef.current.b.playing,
          sourceKind: decksRef.current.b.sourceKind,
          tempo: decksRef.current.b.tempo,
          volume: decksRef.current.b.volume,
        },
      },
    })
    if (!result.ok) {
      setAirMix({
        copy: result.reason,
        direction: null,
        mode: null,
        phase: 'error',
        progress: 0,
        scheduledAt: null,
        startDelayMs: 0,
      })
      setGestureStatus(result.reason)
      return false
    }

    const { plan } = result
    const direction: AirMixDirection = plan.sourceId === 'a' ? 'a-to-b' : 'b-to-a'
    const generation = airMixGenerationRef.current + 1
    airMixGenerationRef.current = generation
    const targetAudio = audioElementsRef.current[plan.targetId]
    if (!targetAudio) {
      const copy = `${deckLabel(plan.targetId)} is not ready.`
      setAirMix({
        copy,
        direction,
        mode: plan.mode,
        phase: 'error',
        progress: 0,
        scheduledAt: null,
        startDelayMs: 0,
      })
      return false
    }

    const sourcePosition = studio && !targetAudio.paused
      ? crossfaderRef.current
      : sourceOnlyCrossfader(plan.sourceId)
    const run: ActiveAirMixRun = {
      originalPosition: studio ? crossfaderRef.current : sourcePosition,
      animationFrame: null,
      fadeDurationMs: plan.fadeDurationMs,
      generation,
      sourceId: plan.sourceId,
      startedTarget: false,
      targetId: plan.targetId,
      targetOriginalCurrentTime: Number.isFinite(targetAudio.currentTime)
        ? targetAudio.currentTime
        : decksRef.current[plan.targetId].currentTime,
      targetOriginalTempo: decksRef.current[plan.targetId].tempo,
      timeout: null,
    }
    airMixRunRef.current = run

    const failRun = (error: unknown) => {
      if (airMixGenerationRef.current !== generation) return false
      const copy = error instanceof Error
        ? error.message
        : 'Air Mix could not start the other deck.'
      cancelAirMix(true)
      setAirMix({
        copy,
        direction,
        mode: plan.mode,
        phase: 'error',
        progress: 0,
        scheduledAt: null,
        startDelayMs: 0,
      })
      setGestureStatus(`${copy} · your source deck is unchanged`)
      return false
    }

    try {
      await ensureDeckGraph(plan.targetId)
      if (airMixGenerationRef.current !== generation) return false
      setCrossfader(sourcePosition)
      if (plan.targetTempoPercent !== null) {
        applyDeckTempo(plan.targetId, plan.targetTempoPercent)
      }
    } catch (error) {
      return failRun(error)
    }

    const beginFade = async () => {
      if (airMixGenerationRef.current !== generation || airMixRunRef.current !== run) {
        return false
      }
      try {
        if (targetAudio.paused) {
          // Mark the target before awaiting play() so cancellation during the
          // pending browser promise can still restore its exact entry point.
          run.startedTarget = true
          if (plan.mode === 'demo-air-mix') {
            const source = decksRef.current[plan.sourceId]
            const target = decksRef.current[plan.targetId]
            const sourceAudio = audioElementsRef.current[plan.sourceId]
            const entry = sourceAudio && source.bpm && target.bpm
              ? alignedBeatTime(
                { time: sourceAudio.currentTime, bpm: source.bpm / (source.authoredBeatsPerBar ?? 4), offset: source.authoredBarOffsetSeconds ?? 0 },
                { time: targetAudio.currentTime, bpm: target.bpm / (target.authoredBeatsPerBar ?? 4), offset: target.authoredBarOffsetSeconds ?? 0 },
                mediaDuration(targetAudio, target.duration),
              ) : null
            if (entry !== null) targetAudio.currentTime = entry
          }
          await targetAudio.play()
          if (airMixGenerationRef.current !== generation || airMixRunRef.current !== run) {
            targetAudio.pause()
            try {
              targetAudio.currentTime = run.targetOriginalCurrentTime
            } catch {
              // The normal cancellation path already reported recovery.
            }
            return false
          }
        }
      } catch (error) {
        return failRun(error)
      }

      const context = audioContextRef.current
      const gainA = nodesRef.current.a?.crossfade.gain
      const gainB = nodesRef.current.b?.crossfade.gain
      if (!context || !gainA || !gainB) return failRun(new Error('The mixer audio graph is unavailable.'))
      const audioStartedAt = context.currentTime
      try {
        scheduleEqualPowerFade(gainA, gainB, plan.sourceId, audioStartedAt, run.fadeDurationMs / 1000, sourcePosition)
      } catch (error) {
        return failRun(error)
      }
      run.fading = true
      let lastPublishedProgress = -1
      let lastPublishedAt = -Infinity
      setAirMix({
        copy: `${plan.copy} · transition in progress`,
        direction,
        mode: plan.mode,
        phase: 'fading',
        progress: 0,
        scheduledAt: null,
        startDelayMs: 0,
      })
      setGestureStatus(`Air Mix moving to ${deckLabel(plan.targetId)}`)

      const tick = (now: number) => {
        if (airMixGenerationRef.current !== generation || airMixRunRef.current !== run) return
        const progress = clamp((context.currentTime - audioStartedAt) * 1000 / run.fadeDurationMs, 0, 1)
        const eased = progress * progress * (3 - 2 * progress)
        const targetPosition = sourceOnlyCrossfader(plan.targetId)
        const nextCrossfader = Math.round(sourcePosition + (targetPosition - sourcePosition) * eased)
        crossfaderRef.current = nextCrossfader
        if (
          progress === 1 ||
          (progress - lastPublishedProgress >= 0.02 && now - lastPublishedAt >= 80)
        ) {
          lastPublishedProgress = progress
          lastPublishedAt = now
          setCrossfaderState(nextCrossfader)
          setAirMix((current) => ({ ...current, progress }))
        }
        if (progress < 1) {
          run.animationFrame = requestAnimationFrame(tick)
          return
        }

        run.animationFrame = null
        airMixRunRef.current = null
        audioElementsRef.current[plan.sourceId]?.pause()
        patchDeck(plan.sourceId, { playing: false })
        setAirMix({
          copy: `Air Mix complete · ${deckLabel(plan.targetId)} is live`,
          direction,
          mode: plan.mode,
          phase: 'complete',
          progress: 1,
          scheduledAt: null,
          startDelayMs: 0,
        })
        if (studio) setBpmSyncMessage(plan.targetTempoPercent === null
          ? 'Blend complete · tracks kept their current tempos.'
          : 'Blend complete · the incoming deck keeps the matched tempo.')
        setGestureStatus(`Air Mix complete · ${deckLabel(plan.targetId)} is live`)
      }
      run.animationFrame = requestAnimationFrame(tick)
      return true
    }

    if (plan.startDelayMs > 0) {
      const scheduleFade = (delayMs: number, wasRescheduled = false): void => {
        const scheduledAt = performance.now() + delayMs
        const copy = wasRescheduled
          ? 'Demo Air Mix · browser timing adjusted, aiming for the following authored bar'
          : plan.copy
        setAirMix({
          copy,
          direction,
          mode: plan.mode,
          phase: 'scheduled',
          progress: 0,
          scheduledAt,
          startDelayMs: delayMs,
        })
        setGestureStatus(`${copy} · keep the source deck playing`)
        run.timeout = setTimeout(() => {
          run.timeout = null
          if (airMixGenerationRef.current !== generation || airMixRunRef.current !== run) return

          if (plan.mode === 'demo-air-mix') {
            const source = decksRef.current[plan.sourceId]
            const sourceCurrentTime = liveCurrentTime(plan.sourceId)
            const retryDelayMs = source.bpm && source.authoredBarOffsetSeconds !== null
              && source.authoredBeatsPerBar !== null
              ? authoredBarRescheduleDelayMs(
                  scheduledAt,
                  performance.now(),
                  sourceCurrentTime,
                  source.bpm,
                  source.authoredBarOffsetSeconds,
                  source.authoredBeatsPerBar,
                  1 + source.tempo / 100,
                )
              : null
            if (retryDelayMs !== null) {
              scheduleFade(retryDelayMs, true)
              return
            }
          }
          void beginFade()
        }, delayMs)
      }
      scheduleFade(plan.startDelayMs)
      return true
    }

    return beginFade()
  }, [
    applyDeckTempo,
    cancelAirMix,
    ensureDeckGraph,
    patchDeck,
    releaseBpmSync,
    setCrossfader,
    studio,
  ])

  const claimManualControl = useCallback(
    (control: DjControl, deck: DeckId = activeDeck) => {
      const run = airMixRunRef.current
      if (studio && run?.fading && control === 'crossfader') {
        // Take the mix at its current position. Keep both playheads and tempos.
        airMixGenerationRef.current += 1
        if (run.animationFrame !== null) cancelAnimationFrame(run.animationFrame)
        airMixRunRef.current = null
        setCrossfader(crossfaderRef.current)
        setAirMix(INITIAL_AIR_MIX_STATE)
        setBpmSyncMessage('Manual blend · both decks keep their current tempos.')
      } else if (!studio || control === 'crossfader') {
        cancelAirMixRef.current()
      }
      const label = control === 'volume' ? 'level' : control
      const message = control === 'crossfader'
          ? 'Crossfader under manual control'
          : `${deckLabel(deck)} ${label} under manual control`
      if (!performanceGestureInputEnabledRef.current || gestureClutchRef.current.phase !== 'locked') {
        disarmGesture(message)
        return
      }
      const hands = trackedHandsRef.current
      const swapped = performanceHandsSwappedRef.current
      if (studio && deck !== activeDeckRef.current) return
      if (control === 'volume') {
        manualHandLocksRef.current.volume = isMixingHand(swapped ? hands.right : hands.left, true) ? performance.now() : null
        handPositionGesturesRef.current[deck] = null
        handReadingsRef.current[deck].volume = null
      } else if (control === 'filter') {
        manualHandLocksRef.current.filter = isMixingHand(swapped ? hands.left : hands.right, true) ? performance.now() : null
        cancelHandFilterRelease(deck)
        handFilterGesturesRef.current[deck] = createFilterGestureState()
        handReadingsRef.current[deck].filter = null
      }
      setGestureStatus(message)
    },
    [activeDeck, cancelHandFilterRelease, disarmGesture, setCrossfader, studio],
  )

  const syncDeck = useCallback((follower?: DeckId) => {
    if (DECK_IDS.some((id) => decksRef.current[id].beatLoop || decksRef.current[id].loopPending)) return
    cancelAirMixRef.current()
    if (bpmSyncRef.current) {
      releaseBpmSync()
      setGestureStatus('BPM Sync off · original tempos restored')
      return
    }

    const current = decksRef.current
    if (!current.a.bpm || !current.b.bpm) {
      const error = 'Both decks need a detected or tapped BPM before sync.'
      patchDeck('a', { error })
      patchDeck('b', { error })
      setBpmSyncMessage('Set both BPMs first')
      return
    }

    const masterId = follower ? (follower === 'b' ? 'a' : 'b') : chooseSyncMaster(
      current.a.playing,
      current.b.playing,
      crossfaderRef.current,
    )
    const targetId: DeckId = masterId === 'a' ? 'b' : 'a'
    const master = current[masterId]
    const target = current[targetId]
    const masterBpm = master.bpm
    const targetBpm = target.bpm
    if (!masterBpm || !targetBpm) return
    const targetEffectiveBpm = masterBpm * (1 + master.tempo / 100)
    const targetTempo = matchedTempoPercent(targetBpm, targetEffectiveBpm)
    if (targetTempo === null) {
      const error = 'The BPM difference exceeds the ±20% tempo range.'
      patchDeck('a', { error })
      patchDeck('b', { error })
      setBpmSyncMessage('These tracks are outside the safe sync range')
      return
    }

    const snapshot: BpmSyncSnapshot = {
      masterId,
      targetId,
      originalTempos: {
        a: current.a.tempo,
        b: current.b.tempo,
      },
      originalStatuses: {
        a: current.a.bpmStatus,
        b: current.b.bpmStatus,
      },
    }
    bpmSyncRef.current = snapshot
    setBpmSync(snapshot)
    applyDeckTempo(targetId, targetTempo)
    patchDeck(masterId, { error: null })
    patchDeck(targetId, {
      error: null,
      bpmStatus: `Tempo matched to ${targetEffectiveBpm.toFixed(1)} BPM`,
    })
    const message = `${deckLabel(targetId)} follows ${deckLabel(masterId)} at ${targetEffectiveBpm.toFixed(1)} BPM`
    setBpmSyncMessage(message)
    setGestureStatus(`${message} · click BPM Sync again to restore`)
  }, [applyDeckTempo, patchDeck, releaseBpmSync])

  const toggleBpmSync = useCallback(() => syncDeck(), [syncDeck])

  const alignBeats = useCallback(() => {
    cancelBeatCheck.current?.()
    setLateDeck(null)
    const snapshot = bpmSyncRef.current
    if (!snapshot) { setBpmSyncMessage('Match BPM first, then align the beats.'); return false }
    const source = decksRef.current[snapshot.masterId]
    const target = decksRef.current[snapshot.targetId]
    const sourceAudio = audioElementsRef.current[snapshot.masterId]
    const targetAudio = audioElementsRef.current[snapshot.targetId]
    if (sourceAudio?.paused || targetAudio?.paused) {
      setBpmSyncMessage('Start both decks, then align their beats. Keep the incoming deck quiet with the crossfader.')
      return false
    }
    const reliable = (deck: DeckState) => deck.authoredBarOffsetSeconds !== null ||
      (deck.beatGridConfidence >= 0.65 && deck.beats.length > 0)
    if (!sourceAudio || !targetAudio || !source.bpm || !target.bpm || !reliable(source) || !reliable(target)) {
      setBpmSyncMessage('Tempo only · No reliable beat grid. Align by ear.')
      return false
    }
    const time = alignedBeatTime(
      { time: sourceAudio.currentTime, bpm: source.bpm, offset: source.authoredBarOffsetSeconds ?? source.beats[0]?.timeSeconds ?? 0 },
      { time: targetAudio.currentTime, bpm: target.bpm, offset: target.authoredBarOffsetSeconds ?? target.beats[0]?.timeSeconds ?? 0 },
      mediaDuration(targetAudio, target.duration),
    )
    if (time === null) { setBpmSyncMessage('No matching beat inside this track. Move away from its edge and retry.'); return false }
    try {
      if (Math.abs(time - targetAudio.currentTime) > 0.008) {
        targetAudio.currentTime = time
        patchDeck(snapshot.targetId, { currentTime: time })
      }
      if (studio) {
        setBpmSyncMessage(deckLabel(snapshot.targetId) + ' tempo matched · Listen for the beat')
        cancelBeatCheck.current = settleBeatStart(sourceAudio, targetAudio, source, target, needsAlignment => {
          if (snapshot !== bpmSyncRef.current) return
          setLateDeck(needsAlignment ? snapshot.targetId : null)
          setBpmSyncMessage(deckLabel(snapshot.targetId) + (needsAlignment ? ' off beat · Tap Align to retry' : ' aligned · Tempo matched'))
        })
      } else {
        setBpmSyncMessage(`${deckLabel(snapshot.targetId)} beat aligned once · listen and nudge if needed`)
      }
      return true
    } catch {
      setBpmSyncMessage('This track cannot seek yet. Wait for it to load and retry.')
      return false
    }
  }, [patchDeck, studio])

  // Run once per transport start or new sync pair. A manual jog remains
  // authoritative afterwards, and the lead deck never moves.
  useEffect(() => {
    if (!studio || !bpmSync || bpmSyncRef.current !== bpmSync) return
    if (!decks.a.playing || !decks.b.playing) {
      setBpmSyncMessage(deckLabel(bpmSync.targetId) + ' tempo matched · Play both to align')
      return
    }
    alignBeats()
    return () => cancelBeatCheck.current?.()
  }, [studio, bpmSync, decks.a.playing, decks.b.playing, alignBeats])

  const resetControl = useCallback(
    (control: DjControl = selectedControl, deck: DeckId = activeDeck) => {
      claimManualControl(control, deck)
      if (control === 'crossfader') {
        setCrossfader(DJ_NEUTRAL_VALUES.crossfader)
        setGestureStatus('Crossfader centered')
        return
      }
      if (control === 'volume') {
        setDeckVolume(deck, DJ_NEUTRAL_VALUES.volume)
      } else {
        setDeckFilter(deck, DJ_NEUTRAL_VALUES.filter)
      }
      const label = control === 'volume' ? 'channel' : control
      setGestureStatus(`${deckLabel(deck)} ${label} reset`)
    },
    [
      activeDeck,
      selectedControl,
      claimManualControl,
      setCrossfader,
      setDeckFilter,
      setDeckVolume,
    ],
  )

  const resetMix = useCallback(() => {
    cancelAirMixRef.current()
    disarmGesture()
    const syncSnapshot = bpmSyncRef.current
    bpmSyncRef.current = null
    setBpmSync(null)
    setCrossfader(DJ_NEUTRAL_VALUES.crossfader)
    for (const id of DECK_IDS) {
      setDeckVolume(id, DJ_NEUTRAL_VALUES.volume)
      setDeckBass(id, 0)
      setDeckFilter(id, DJ_NEUTRAL_VALUES.filter)
      applyDeckTempo(id, DJ_NEUTRAL_VALUES.tempo)
      patchDeck(id, {
        error: null,
        ...(syncSnapshot ? { bpmStatus: syncSnapshot.originalStatuses[id] } : {}),
      })
    }
    setBpmSyncMessage('Mix reset · both decks are back at their own BPMs')
    setGestureStatus('Mix reset to neutral')
  }, [
    applyDeckTempo,
    disarmGesture,
    patchDeck,
    setCrossfader,
    setDeckBass,
    setDeckFilter,
    setDeckVolume,
  ])

  const loadDemoMix = useCallback(async () => {
    if (demoGenerationRef.current) return false
    if (studio && isPublicCasa()) {
      const attached = await Promise.all(DECK_IDS.map(loadHostedDeck))
      return attached.every(Boolean)
    }
    const generation = new AbortController()
    demoGenerationRef.current = generation
    setDemoLoading(true)
    setGestureStatus('Loading the demo set…')
    try {
      await Promise.race([
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
        new Promise<void>((resolve) => setTimeout(resolve, 100)),
      ])
      if (generation.signal.aborted) return false
      const { loadBundledDemoTracks } = await import('../lib/bundledDemo')
      if (generation.signal.aborted) return false
      const [deckA, deckB] = await loadBundledDemoTracks({
        studio,
        signal: generation.signal,
      })
      if (generation.signal.aborted) return false
      const loaded = await Promise.all([
        loadFile('a', deckA.file, {
          authoredBarOffsetSeconds: deckA.firstBarSeconds,
          authoredDropSeconds: deckA.authoredDropSeconds,
          authoredBeatsPerBar: deckA.beatsPerBar,
          knownBpm: deckA.bpm,
          title: deckA.title,
          loop: true,
          preload: 'auto',
          overview: deckA.overview,
          demoGeneration: generation,
          sourceKind: 'demo',
        }),
        loadFile('b', deckB.file, {
          authoredBarOffsetSeconds: deckB.firstBarSeconds,
          authoredDropSeconds: deckB.authoredDropSeconds,
          authoredBeatsPerBar: deckB.beatsPerBar,
          knownBpm: deckB.bpm,
          title: deckB.title,
          loop: true,
          preload: 'auto',
          overview: deckB.overview,
          demoGeneration: generation,
          sourceKind: 'demo',
        }),
      ])
      if (generation.signal.aborted) return false
      if (!loaded.every(Boolean)) {
        setGestureStatus('The demo set could not load · try again')
        return false
      }
      const demoAudio = DECK_IDS.map((id) => audioElementsRef.current[id])
      if (demoAudio.some((audio) => !audio)) {
        setGestureStatus('The demo set could not load · try again')
        return false
      }
      setGestureStatus('Preparing smooth playback…')
      await Promise.all(
        demoAudio.map((audio) => waitForMediaReady(audio!, generation.signal)),
      )
      if (generation.signal.aborted) return false
      resetMix()
      // Prioritize playback on both decks over decoding PCM for the maps.
      for (const id of DECK_IDS) {
        const track = id === 'a' ? deckA : deckB
        if (track.structure) {
          patchDeck(id, {
            structure: track.structure, beatGridConfidence: 1,
            analysisStatus: 'Waveform and tempo grid ready',
          })
        } else if (studio || !track.overview?.length) {
          queueTrackAnalysis(id, track.file, bpmRequestRef.current[id], track.bpm, true)
        }
      }
      setGestureStatus('Demo set loaded · press Start performance')
      return true
    } catch {
      if (generation.signal.aborted) return false
      setGestureStatus('The demo set could not be loaded · try again')
      return false
    } finally {
      if (demoGenerationRef.current === generation) {
        demoGenerationRef.current = null
        setDemoLoading(false)
      }
    }
  }, [loadFile, loadHostedDeck, patchDeck, queueTrackAnalysis, resetMix, studio])

  const tapTempo = useCallback(
    (id: DeckId) => {
      if (decksRef.current[id].beatLoop || decksRef.current[id].loopPending) {
        patchDeck(id, { bpmStatus: 'Exit the loop to tap a new BPM.' })
        return
      }
      cancelAirMixRef.current()
      releaseBpmSync('Tap BPM released BPM Sync')
      const now = performance.now()
      const recent = tapTimesRef.current[id].filter((time) => now - time < 2_500)
      recent.push(now)
      tapTimesRef.current[id] = recent.slice(-8)
      const bpm = bpmFromTapTimes(tapTimesRef.current[id])
      patchDeck(id, {
        bpm: bpm ?? decksRef.current[id].bpm,
        bpmStatus: bpm ? `${bpm} BPM tapped` : 'Keep tapping on the beat',
        ...(bpm ? {
          ...buildBeatGrid(decksRef.current[id].duration, bpm, decksRef.current[id].beats[0]?.timeSeconds ?? 0),
          // The authored phase belongs to the original clock, not the tapped BPM.
          authoredBarOffsetSeconds: null,
          authoredBeatsPerBar: null,
        } : {}),
        beatGridConfidence: 0,
      })
    },
    [patchDeck, releaseBpmSync],
  )

  const selectControl = useCallback(
    (control: DjControl, deck: DeckId = activeDeck) => {
      const requiresRelease = disarmGesture()
      if (
        selectedControl === 'filter' &&
        (control !== 'filter' || deck !== activeDeck)
      ) {
        setDeckFilter(activeDeck, DJ_NEUTRAL_VALUES.filter)
      }
      setSelectedControl(control)
      setActiveDeck(deck)
      setGestureStatus(
        requiresRelease
          ? 'Close your fist once, then open your palm to grab the new control'
          : control === 'crossfader'
          ? 'Open your hand, hold steady, then move left or right'
          : control === 'filter'
            ? `Open your palm to grab ${deckLabel(deck)} filter · rotate · fist releases`
            : `Open your palm to grab ${deckLabel(deck)} level · move up or down · fist locks`,
      )
    },
    [activeDeck, disarmGesture, selectedControl, setDeckFilter],
  )

  const selectPerformanceDeck = useCallback(
    (deck: DeckId) => {
      if (!decksRef.current[deck].loaded) {
        setGestureStatus(`Load ${deckLabel(deck)} before selecting it`)
        return
      }
      const previousDeck = activeDeckRef.current
      if (previousDeck === deck) return
      // The previous deck's manual takeover must never lock the next wrist.
      // Both new controls still pick up relative to the next open-palm sample.
      if (studio) manualHandLocksRef.current = { volume: null, filter: null }
      const wasFiltering = handFilterGesturesRef.current[previousDeck].phase !== 'idle'
      for (const id of DECK_IDS) resetHandGestureSession(id)
      if (wasFiltering) {
        setDeckFilter(previousDeck, DJ_NEUTRAL_VALUES.filter, 0.12)
      }
      activeDeckRef.current = deck
      setActiveDeck(deck)
      setGestureStatus(
        `${deckLabel(deck)} selected · left hand volume · right hand filter`,
      )
    },
    [resetHandGestureSession, setDeckFilter, studio],
  )

  const togglePerformanceControl = useCallback(
    (control: PerformanceControl) => {
      const deck = activeDeckRef.current
      if (!decksRef.current[deck].loaded) {
        setGestureStatus(`Load ${deckLabel(deck)} before enabling hand control`)
        return
      }
      const enabled = !performanceControlsRef.current[control]
      handReadingsRef.current[deck][control] = null
      if (control === 'volume') {
        handPositionGesturesRef.current[deck] = null
      } else {
        const wasFiltering = handFilterGesturesRef.current[deck].phase !== 'idle'
        cancelHandFilterRelease(deck)
        handFilterGesturesRef.current[deck] = createFilterGestureState()
        if (wasFiltering) setDeckFilter(deck, DJ_NEUTRAL_VALUES.filter, 0.12)
      }
      const next = { ...performanceControlsRef.current, [control]: enabled }
      performanceControlsRef.current = next
      setPerformanceControls(next)
      const hand = control === 'volume' ? 'Left hand' : 'Right hand'
      setGestureStatus(
        enabled
          ? `${hand} ${control} enabled for ${deckLabel(deck)}`
          : `${hand} ${control} off · ${deckLabel(deck)} value locked`,
      )
    },
    [cancelHandFilterRelease, setDeckFilter],
  )

  const swapPerformanceHands = useCallback(() => {
    const deck = activeDeckRef.current
    const wasFiltering = handFilterGesturesRef.current[deck].phase !== 'idle'
    for (const id of DECK_IDS) resetHandGestureSession(id)
    if (wasFiltering) setDeckFilter(deck, DJ_NEUTRAL_VALUES.filter, 0.12)
    manualHandLocksRef.current = { volume: null, filter: null }
    const next = !performanceHandsSwappedRef.current
    performanceHandsSwappedRef.current = next
    setPerformanceHandsSwapped(next)
    setGestureStatus(
      next
        ? 'Hand detection swapped · left still controls volume · right still controls filter'
        : 'Standard hand detection restored · left volume · right filter',
    )
  }, [resetHandGestureSession, setDeckFilter])

  const setGestureSensitivity = useCallback((sensitivity: GestureSensitivity) => {
    if (sensitivity === gestureSensitivityRef.current) return
    gestureSensitivityRef.current = sensitivity
    setGestureSensitivityState(sensitivity)
    for (const id of DECK_IDS) {
      // Re-anchor active gestures at the audible setting. An already released
      // filter keeps its pending return to neutral.
      handPositionGesturesRef.current[id] = null
      handReadingsRef.current[id] = { volume: null, filter: null }
    }
  }, [])

  const handleHandsFrame = useCallback(
    (hands: HandSummary[], now = performance.now()) => {
      if (!performanceGestureInputEnabledRef.current) return
      const assignment = assignHandsToStableSlots(handAssignmentRef.current, hands, now)
      handAssignmentRef.current = assignment.state
      trackedHandsRef.current = { left: assignment.left, right: assignment.right }
      const deck = activeDeckRef.current
      const swapped = performanceHandsSwappedRef.current
      const reserved = studio ? studioPointRef.current?.(trackedHandsRef.current, now) : null
      const left = reserved === 'left' ? null : assignment.left
      const right = reserved === 'right' ? null : assignment.right
      const volumeHand = swapped ? right : left
      const filterHand = swapped ? left : right
      const enabled = performanceControlsRef.current
      const manual = manualHandLocksRef.current
      const readings = handReadingsRef.current[deck]
      const sensitivity = GESTURE_SENSITIVITY[gestureSensitivityRef.current]

      if (!decksRef.current[deck].loaded) {
        resetHandGestureSession(deck)
        setGesturePhase('locked')
        setGestureStatus(`${deckLabel(deck)} is empty`)
        return
      }

      function updateManualLock(control: PerformanceControl, hand: HandSummary | null) {
        const lastSeen = manual[control]
        if (lastSeen === null) return
        if (now - lastSeen >= GESTURE_CLUTCH_LOST_RELEASE_MS || (hand && !isMixingHand(hand, !studio))) {
          manual[control] = null
        } else if (hand) {
          manual[control] = now
        }
      }
      updateManualLock('volume', volumeHand)
      updateManualLock('filter', filterHand)
      const pickup = handPositionGesturesRef.current[deck]
      const filterState = handFilterGesturesRef.current[deck]
      // Casa releases as soon as the palm relaxes to two extended fingers.
      // The original room retains its more permissive hold threshold.
      const fx = effectsStateRef.current[deck]
      const controlsRoom = studio && fx.selected === 'reverb'
      const volumeOpen = !(controlsRoom && reserved) && enabled.volume && manual.volume === null && isMixingHand(volumeHand, !studio && !!pickup)
      const filterOpen = enabled.filter && manual.filter === null && isMixingHand(filterHand, !studio && filterState.phase === 'armed')

      if (!volumeOpen || !volumeHand) {
        handPositionGesturesRef.current[deck] = null
        readings.volume = null
      } else {
        const input = 1 - (volumeHand.controlY ?? volumeHand.y)
        const current = controlsRoom ? fx.amount : decksRef.current[deck].volume
        const elapsed = now - (readings.volume?.at ?? now)
        if (!pickup || !readings.volume || elapsed > GESTURE_CLUTCH_LOST_RELEASE_MS) {
          handPositionGesturesRef.current[deck] = { baselineInput: input, baselineValue: current }
          readings.volume = { value: current, at: now }
        } else if (elapsed >= 30) {
          const motion = studio ? studioVolume(pickup, input, sensitivity) : null
          if (motion) handPositionGesturesRef.current[deck] = motion.next
          const target = motion?.target ?? clamp(relativeGestureValue(
            pickup.baselineValue, pickup.baselineInput, input, VOLUME_GESTURE_SENSITIVITY * sensitivity,
          ), 0, 100)
          const value = followGesture(readings.volume.value, target, elapsed)
          readings.volume = { value, at: now }
          if (controlsRoom) {
            if (!fx.pending && Math.round(value) !== fx.amount) setEffectAmount(deck, value)
          } else setDeckVolume(deck, value, HAND_AUDIO_RAMP_SECONDS)
        }
      }

      if (!filterOpen || !filterHand) {
        const transition = transitionFilterGesture(filterState, { type: 'lost', now })
        handFilterGesturesRef.current[deck] = transition.state
        readings.filter = null
        if (transition.command === 'schedule-neutral' && transition.state.phase === 'release-grace') {
          scheduleHandFilterRelease(deck, transition.state.releaseAt)
        }
      } else {
        const elapsed = now - (readings.filter?.at ?? now)
        if (filterState.phase !== 'armed' || !readings.filter || elapsed >= 30) {
          const current = decksRef.current[deck].filter
          const transition = transitionFilterGesture(
            filterState.phase === 'armed' && (!readings.filter || elapsed > GESTURE_CLUTCH_LOST_RELEASE_MS)
              ? createFilterGestureState()
              : filterState,
            { type: 'sample', deck, angle: filterHand.wristAngle, currentValue: current, now, sensitivity },
          )
          handFilterGesturesRef.current[deck] = transition.state
          if (transition.command === 'cancel-neutral' || transition.command === 'reset-neutral') {
            cancelHandFilterRelease(deck)
          }
          if (transition.command === 'reset-neutral') setDeckFilter(deck, DJ_NEUTRAL_VALUES.filter, 0.12)
          const previous = readings.filter?.value ?? current
          const value = transition.target === undefined ? current : followGesture(previous, transition.target, elapsed)
          readings.filter = { value, at: now }
          if (transition.target !== undefined) setDeckFilter(deck, value, HAND_AUDIO_RAMP_SECONDS)
        }
      }

      const anyOpen = Boolean(volumeOpen || filterOpen || reserved)
      gestureEngagedRef.current = anyOpen
      setGesturePhase(anyOpen ? 'armed' : 'locked')
      if (now - lastGestureUpdateAtRef.current >= 80) {
        lastGestureUpdateAtRef.current = now
        const volume = !enabled.volume ? 'off' : manual.volume !== null ? 'release to grab' : volumeOpen ? `${decksRef.current[deck].volume}%` : 'ready'
        const filter = !enabled.filter ? 'off' : manual.filter !== null ? 'release to grab' : filterOpen ? `${decksRef.current[deck].filter}%` : 'ready'
        setGestureStatus(`Left volume ${volume} · Right filter ${filter}`)
      }
    },
    [
      cancelHandFilterRelease,
      resetHandGestureSession,
      scheduleHandFilterRelease,
      setEffectAmount,
      studio,
      setDeckFilter,
      setDeckVolume,
    ],
  )

  const handleGestureFrame = useCallback(
    (frame: GestureFrame) => {
      const now = performance.now()
      const applyFilterSample = () => {
        const transition: FilterGestureTransition = transitionFilterGesture(
          filterGestureRef.current,
          {
            type: 'sample',
            deck: activeDeck,
            angle: frame.wristAngle,
            currentValue: decksRef.current[activeDeck].filter,
            now,
          },
        )
        filterGestureRef.current = transition.state
        if (transition.command === 'cancel-neutral') cancelFilterRelease()
        if (transition.command === 'reset-neutral' && transition.deck) {
          cancelFilterRelease()
          gestureEngagedRef.current = false
          smoothedGestureRef.current = null
          setGesturePhase('locked')
          setDeckFilter(transition.deck, DJ_NEUTRAL_VALUES.filter)
          setGestureStatus(`${deckLabel(transition.deck)} filter returned to neutral`)
          return
        }

        const armed = transition.state.phase === 'armed'
        gestureEngagedRef.current = armed
        setGesturePhase(armed ? 'armed' : 'locked')

        if (transition.feedback === 'grabbed') {
          setGestureStatus(
            `${deckLabel(activeDeck)} filter grabbed at ${decksRef.current[activeDeck].filter}% · rotate · fist releases`,
          )
          return
        }
        if (transition.target === undefined) {
          setGestureStatus(`${deckLabel(activeDeck)} filter held · rotate your wrist`)
          return
        }

        const previous =
          smoothedGestureRef.current?.control === 'filter' &&
          smoothedGestureRef.current.deck === activeDeck
            ? smoothedGestureRef.current.value
            : decksRef.current[activeDeck].filter
        const value = smoothBoundedControlValue(previous, transition.target, 0, 100, 0.48)
        smoothedGestureRef.current = { control: 'filter', deck: activeDeck, value }
        setDeckFilter(activeDeck, value)
        setGestureStatus(
          `${deckLabel(activeDeck)} filter ${Math.round(value)}% · close fist to return to 50%`,
        )
      }

      if (gestureRequiresReleaseRef.current) {
        const releasedPose = !frame.detected || frame.openFingers <= 1
        if (!releasedPose) {
          gestureReleasePendingRef.current = null
          gestureEngagedRef.current = false
          setGesturePhase('locked')
          setGestureStatus('Close your fist once, then open your palm to grab')
          return
        }

        const reason = frame.detected ? 'fist' : 'lost'
        const pending = gestureReleasePendingRef.current
        if (!pending || pending.reason !== reason) {
          gestureReleasePendingRef.current = {
            reason,
            releaseAt:
              now +
              (reason === 'fist'
                ? GESTURE_CLUTCH_FIST_RELEASE_MS
                : GESTURE_CLUTCH_LOST_RELEASE_MS),
          }
          setGestureStatus(
            reason === 'fist'
              ? 'Keep your fist closed to release the previous control'
              : 'Keep your hand out of view to release the previous control',
          )
          return
        }

        if (now < pending.releaseAt) return
        gestureRequiresReleaseRef.current = false
        gestureReleasePendingRef.current = null
        setGestureReleaseRequired(false)
        gestureClutchRef.current = createGestureClutchState()
        setGestureStatus('Released · open your palm to grab the selected control')
        return
      }

      const clutchTransition = transitionGestureClutch(gestureClutchRef.current, {
        detected: frame.detected,
        openFingers: frame.openFingers,
        now,
      })
      gestureClutchRef.current = clutchTransition.state

      if (clutchTransition.feedback === 'release-pending') {
        setGestureStatus(
          clutchTransition.releaseReason === 'fist'
            ? 'Keep your fist closed to release'
            : 'Tracking paused · keep your hand in view',
        )
        return
      }

      if (clutchTransition.feedback === 'released') {
        gestureEngagedRef.current = false
        setGesturePhase('locked')
        positionGestureRef.current = null
        smoothedGestureRef.current = null
        if (selectedControl === 'filter') {
          if (clutchTransition.releaseReason === 'fist') {
            cancelFilterRelease()
            filterGestureRef.current = createFilterGestureState()
            setDeckFilter(activeDeck, DJ_NEUTRAL_VALUES.filter, 0.12)
            setGestureStatus(`${deckLabel(activeDeck)} filter returned to neutral`)
          } else {
            const transition = transitionFilterGesture(filterGestureRef.current, {
              type: 'lost',
              now,
            })
            filterGestureRef.current = transition.state
            if (
              transition.command === 'schedule-neutral' &&
              transition.state.phase === 'release-grace'
            ) {
              scheduleFilterRelease(transition.state.releaseAt)
              setGestureStatus(`${deckLabel(activeDeck)} filter released · returning to 50%`)
            }
          }
        } else {
          filterGestureRef.current = createFilterGestureState()
          setGestureStatus(
            selectedControl === 'volume'
              ? `${deckLabel(activeDeck)} level locked at ${decksRef.current[activeDeck].volume}%`
              : `Crossfader locked at ${Math.round(crossfaderRef.current)}`,
          )
        }
        return
      }

      if (clutchTransition.state.phase !== 'held') {
        gestureEngagedRef.current = false
        setGesturePhase('locked')
        if (now - lastGestureUpdateAtRef.current > 280) {
          lastGestureUpdateAtRef.current = now
          setGestureStatus(
            frame.detected
              ? 'Open your palm to grab the selected control'
              : 'Waiting for a hand',
          )
        }
        return
      }

      if (
        selectedControl === 'filter' &&
        decksRef.current[activeDeck].loaded &&
        filterGestureRef.current.phase === 'release-grace'
      ) {
        lastGestureUpdateAtRef.current = now
        applyFilterSample()
        return
      }
      if (now - lastGestureUpdateAtRef.current < 70) return
      lastGestureUpdateAtRef.current = now

      if (selectedControl === 'crossfader') {
        let gesture = positionGestureRef.current
        if (!gesture || gesture.control !== 'crossfader') {
          gesture = {
            control: 'crossfader',
            deck: 'master',
            baselineInput: frame.x,
            baselineValue: crossfaderRef.current,
            samples: 1,
            startedAt: now,
            engaged: false,
          }
          positionGestureRef.current = gesture
          setGesturePhase('calibrating')
          setGestureStatus('Hand seen · hold steady to arm the crossfader')
          return
        }
        if (!gesture.engaged) {
          if (Math.abs(frame.x - gesture.baselineInput) > POSITION_CALIBRATION_TOLERANCE) {
            gesture.baselineInput = frame.x
            gesture.samples = 1
            gesture.startedAt = now
            setGesturePhase('calibrating')
            setGestureStatus('Keep your hand still for a moment to arm the crossfader')
            return
          }
          gesture.samples += 1
          gesture.baselineInput += (frame.x - gesture.baselineInput) / gesture.samples
          if (now - gesture.startedAt < GESTURE_CALIBRATION_MS) {
            setGesturePhase('calibrating')
            setGestureStatus('Hold steady · calibrating the crossfader pickup')
            return
          }
          gesture.engaged = true
          gestureEngagedRef.current = true
          setGesturePhase('armed')
        }
        if (Math.abs(frame.x - gesture.baselineInput) <= POSITION_GESTURE_DEAD_ZONE && crossfaderRef.current === gesture.baselineValue) {
          setGestureStatus('Crossfader armed · move left or right')
          return
        }
        const target = relativeGestureValue(
          gesture.baselineValue,
          gesture.baselineInput,
          frame.x,
          200,
        )
        const previous =
          smoothedGestureRef.current?.control === 'crossfader'
            ? smoothedGestureRef.current.value
            : crossfaderRef.current
        const value = smoothBoundedControlValue(previous, target, -100, 100, 0.36)
        smoothedGestureRef.current = { control: 'crossfader', deck: 'master', value }
        setCrossfader(value)
        setGestureStatus('Crossfader follows hand position')
        return
      }
      if (!decksRef.current[activeDeck].loaded) {
        gestureEngagedRef.current = false
        setGesturePhase('locked')
        setGestureStatus(`Load ${deckLabel(activeDeck)} to control it`)
        return
      }
      if (selectedControl === 'volume') {
        const input = 1 - frame.y
        let gesture = positionGestureRef.current
        if (
          !gesture ||
          gesture.control !== 'volume' ||
          gesture.deck !== activeDeck
        ) {
          gesture = {
            control: 'volume',
            deck: activeDeck,
            baselineInput: input,
            baselineValue: decksRef.current[activeDeck].volume,
            samples: 1,
            startedAt: now,
            engaged: true,
          }
          positionGestureRef.current = gesture
          gestureEngagedRef.current = true
          setGesturePhase('armed')
          setGestureStatus(
            `${deckLabel(activeDeck)} level grabbed at ${gesture.baselineValue}% · move up or down · fist locks`,
          )
          return
        }
        if (Math.abs(input - gesture.baselineInput) <= POSITION_GESTURE_DEAD_ZONE && decksRef.current[activeDeck].volume === gesture.baselineValue) {
          setGestureStatus(`${deckLabel(activeDeck)} level armed · move up or down`)
          return
        }
        const target = relativeGestureValue(
          gesture.baselineValue,
          gesture.baselineInput,
          input,
          VOLUME_GESTURE_SENSITIVITY,
        )
        const previous =
          smoothedGestureRef.current?.control === 'volume' &&
          smoothedGestureRef.current.deck === activeDeck
            ? smoothedGestureRef.current.value
            : decksRef.current[activeDeck].volume
        const value = smoothBoundedControlValue(previous, target, 0, 100, 0.48)
        smoothedGestureRef.current = { control: 'volume', deck: activeDeck, value }
        setDeckVolume(activeDeck, value)
        setGestureStatus(
          `${deckLabel(activeDeck)} level ${Math.round(value)}% · close fist to lock`,
        )
      } else if (selectedControl === 'filter') applyFilterSample()
    },
    [
      activeDeck,
      cancelFilterRelease,
      scheduleFilterRelease,
      selectedControl,
      setCrossfader,
      setDeckFilter,
      setDeckVolume,
    ],
  )

  useEffect(() => {
    const cleanups: Array<() => void> = []
    for (const id of DECK_IDS) {
      const audio = audioElementsRef.current[id]
      if (!audio) continue
      const updateMetadata = () => {
        const source = sourcesRef.current[id]
        const fallback = source && 'audio' in source ? source.duration : 0
        patchDeck(id, { duration: mediaDuration(audio, fallback) })
      }
      const updateTime = () => {
        if (!deckLoopsRef.current[id]) patchDeck(id, { currentTime: audio.currentTime })
      }
      const markPlaying = () => {
        if (!deckLoopsRef.current[id] && !audio.paused) patchDeck(id, { playing: true, error: null })
      }
      const markPaused = () => {
        if (!deckLoopsRef.current[id] && audio.paused) patchDeck(id, { playing: false })
      }
      const markEnded = () => {
        if (!deckLoopsRef.current[id]) patchDeck(id, { playing: false, currentTime: decksRef.current[id].duration })
      }
      const markError = () => {
        clearDeckLoop(id)
        patchDeck(id, {
          loaded: false,
          playing: false,
          bpm: null,
          bpmStatus: 'Replace this track to continue',
          error: studio && isPublicCasa() && decksRef.current[id].sourceKind === 'demo'
            ? deckLabel(id) + ' could not load. Retry or choose another track.'
            : 'This browser could not decode the selected audio file.',
        })
      }
      audio.addEventListener('loadedmetadata', updateMetadata)
      audio.addEventListener('durationchange', updateMetadata)
      audio.addEventListener('timeupdate', updateTime)
      audio.addEventListener('play', markPlaying)
      audio.addEventListener('pause', markPaused)
      audio.addEventListener('ended', markEnded)
      audio.addEventListener('error', markError)
      cleanups.push(() => {
        audio.removeEventListener('loadedmetadata', updateMetadata)
        audio.removeEventListener('durationchange', updateMetadata)
        audio.removeEventListener('timeupdate', updateTime)
        audio.removeEventListener('play', markPlaying)
        audio.removeEventListener('pause', markPaused)
        audio.removeEventListener('ended', markEnded)
        audio.removeEventListener('error', markError)
      })
    }
    return () => cleanups.forEach((cleanup) => cleanup())
  }, [clearDeckLoop, patchDeck, studio])

  useEffect(() => {
    const objectUrls = objectUrlsRef.current
    const loops = deckLoopsRef.current
    const loopRequests = loopRequestRef.current
    const bpmRequests = bpmRequestRef.current
    const demoGeneration = demoGenerationRef
    const captureReleases = masterCaptureReleasesRef.current
    const captureGeneration = captureGenerationRef
    const handFilterReleaseTimers = handFilterReleaseTimersRef.current
    const audioElements = audioElementsRef.current
    const effectRacks = effectsRef.current
    return () => {
      airMixGenerationRef.current += 1
      const airMixRun = airMixRunRef.current
      airMixRunRef.current = null
      if (airMixRun?.timeout !== null && airMixRun?.timeout !== undefined) {
        clearTimeout(airMixRun.timeout)
      }
      if (
        airMixRun?.animationFrame !== null &&
        airMixRun?.animationFrame !== undefined
      ) {
        cancelAnimationFrame(airMixRun.animationFrame)
      }
      if (airMixRun?.startedTarget) {
        const targetAudio = audioElements[airMixRun.targetId]
        targetAudio?.pause()
        if (targetAudio) {
          try {
            targetAudio.currentTime = airMixRun.targetOriginalCurrentTime
          } catch {
            // The element is being detached; there is no remaining UI to update.
          }
        }
      }
      captureGeneration.current += 1
      for (const id of DECK_IDS) bpmRequests[id] += 1
      demoGeneration.current?.abort()
      demoGeneration.current = null
      stopMeter()
      if (filterReleaseTimerRef.current !== null) clearTimeout(filterReleaseTimerRef.current)
      for (const id of DECK_IDS) {
        loopRequests[id] += 1
        loops[id]?.pause()
        delete loops[id]
        const handFilterTimer = handFilterReleaseTimers[id]
        if (handFilterTimer !== null) clearTimeout(handFilterTimer)
        if (objectUrls[id]) URL.revokeObjectURL(objectUrls[id] ?? '')
      }
      for (const release of [...captureReleases]) release()
      for (const id of DECK_IDS) effectRacks[id]?.dispose()
      const context = audioContextRef.current
      if (context && context.state !== 'closed') void context.close()
      monitorRef.current = null
      studioOutputRef.current = null
      masterNodeRef.current = null
    }
  }, [stopMeter])

  return {
    decks,
    effects,
    toggleEffect,
    resetEffect,
    setEffectRate,
    setEffectAmount,
    crossfader,
    activeDeck,
    selectedControl,
    performanceControls,
    performanceHandsSwapped,
    gestureSensitivity,
    setGestureSensitivity,
    studioPointRef,
    trackedHands: trackedHandsRef.current,
    performanceAudioReady,
    airMix,
    gestureStatus,
    gesturePhase,
    gestureReleaseRequired,
    filterLocked: manualHandLocksRef.current.filter !== null,
    levelLocked: manualHandLocksRef.current.volume !== null,
    volumeHeld: Boolean(handPositionGesturesRef.current[activeDeck]),
    filterHeld: handFilterGesturesRef.current[activeDeck].phase === 'armed',
    gestureEngaged: gesturePhase === 'armed',
    demoLoading,
    lateDeck: bpmSync && decks.a.playing && decks.b.playing ? lateDeck : null,
    dismissBeatCheck: () => { setLateDeck(null); setBpmSyncMessage('Tempo matched · Align in Mix tools') },
    bpmSyncActive: Boolean(bpmSync),
    bpmSyncMessage,
    bpmSyncMaster: bpmSync?.masterId ?? null,
    bpmSyncTarget: bpmSync?.targetId ?? null,
    createMasterCapture,
    setPreviewSolo,
    unlockAudio,
    getPlaybackTime,
    readDanceBands,
    setAudioElement,
    cancelDemoMix,
    loadFile,
    loadDemoMix,
    retryHostedDeck: studio && isPublicCasa() ? loadHostedDeck : null,
    togglePlayback,
    toggleBoth,
    startPerformance,
    startAirMix,
    cancelAirMix,
    cueDeck,
    setCuePoint,
    toggleBeatLoop,
    seek,
    jumpToPhrase,
    setDeckVolume,
    setDeckBass,
    setDeckFilter,
    setCrossfader,
    claimManualControl,
    toggleBpmSync,
    syncDeck,
    restoreTempo,
    alignBeats,
    tapTempo,
    selectControl,
    selectPerformanceDeck,
    togglePerformanceControl,
    swapPerformanceHands,
    setPerformanceGestureInputEnabled,
    resetControl,
    resetMix,
    handleGestureFrame,
    handleHandsFrame,
    releaseGestureSession,
  }
}
