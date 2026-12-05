import {
  ArrowLeftRight,
  Camera,
  Check,
  Circle,
  Download,
  Hand,
  ListMusic,
  Lock,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Volume2,
} from 'lucide-react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import type { DjEffect } from '../lib/djEffects'
import { CameraActions, CameraStage } from '../components/AppShell'
import { ManualMixer } from '../components/ManualMixer'
import ReplaySheet from '../components/ReplaySheet'
import type { DeckId, useDjMixer } from '../hooks/useDjMixer'
import type { useLocalReplay } from '../hooks/useLocalReplay'
import type { useVisionRuntime } from '../hooks/useVisionRuntime'
import {
  airTargetAtBounds,
  createAirDwellState,
  transitionAirDwell,
  type AirHandSlot,
  type AirDwellState,
  type AirTargetBounds,
  type AirTargetId,
} from '../lib/airTarget'
import {
  mapCameraPointToStage,
  type CameraCoverGeometry,
} from '../lib/cameraGeometry'

import {
  createLocalCrateSelection,
  MAX_LOCAL_CRATE_TRACKS,
  type LocalCrateTrack,
} from '../lib/localCrate'
import { isPointingHand } from '../lib/vision'

const TrackLibrary = lazy(() => import('../components/TrackLibrary'))
const MusicStudio = lazy(() => import('../components/MusicStudio'))
const PerformanceWaveform = lazy(() => import('../components/PerformanceWaveform')
  .then(({ PerformanceWaveform }) => ({ default: PerformanceWaveform })))

const ACCEPTED_AUDIO = 'audio/mpeg,audio/wav,audio/flac,audio/ogg,.mp3,.wav,.flac,.ogg'

type DjFlowStep = 'camera' | 'tracks' | 'perform'

const FLOW_STEPS: Array<{ id: DjFlowStep; label: string }> = [
  { id: 'camera', label: 'Camera' },
  { id: 'tracks', label: 'Load Tracks' },
  { id: 'perform', label: 'Perform' },
]

const AIR_TARGET_LABELS: Record<AirTargetId, string> = {
  'cue-a': 'Cue Deck A',
  'play-a': 'Play Deck A',
  'cue-b': 'Cue Deck B',
  'play-b': 'Play Deck B',
  volume: 'Volume',
  filter: 'Filter',
  'fx-phaser': 'Phaser',
  'fx-flanger': 'Flanger',
  'fx-echo': 'Echo',
  'fx-delay': 'Delay',
  'fx-reset': 'Reset FX',
}

const EFFECTS: DjEffect[] = ['phaser', 'flanger', 'echo', 'delay']
const AIR_HAND_SLOTS: AirHandSlot[] = ['left', 'right']
const DJ_CAMERA_OBJECT_POSITION = { x: 0.5, y: 0.42 } as const
const AIR_TARGET_IDS = Object.keys(AIR_TARGET_LABELS) as AirTargetId[]
const CAMERA_CHECK_HOLD_MS = 450
const CAMERA_CHECK_MAX_FRAME_GAP_MS = 500
const CAMERA_CHECK_CONFIRMATION_MS = 800

function airTargetBoundsMatch(
  current: AirTargetBounds | null,
  next: AirTargetBounds,
) {
  if (!current) return false
  return AIR_TARGET_IDS.every((target) => {
    const currentRect = current[target]
    const nextRect = next[target]
    if (!currentRect || !nextRect) return currentRect === nextRect
    return currentRect.left === nextRect.left &&
      currentRect.top === nextRect.top &&
      currentRect.right === nextRect.right &&
      currentRect.bottom === nextRect.bottom
  })
}

function deckLabel(id: DeckId) {
  return id === 'a' ? 'Deck A' : 'Deck B'
}

function formatReplayDuration(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000))
  const minutes = Math.floor(totalSeconds / 60)
  return `${minutes}:${(totalSeconds % 60).toString().padStart(2, '0')}`
}

function FlowProgress({
  step,
  canOpenTracks,
  canPerform,
  locked,
  onStepChange,
}: {
  step: DjFlowStep
  canOpenTracks: boolean
  canPerform: boolean
  locked: boolean
  onStepChange: (step: DjFlowStep) => void
}) {
  const activeIndex = FLOW_STEPS.findIndex(({ id }) => id === step)

  return (
    <nav className="uv-flow-progress" aria-label="DJ Room setup">
      {FLOW_STEPS.map((item, index) => {
        const enabled = !locked && (
          item.id === 'camera' || (item.id === 'tracks' ? canOpenTracks : canPerform)
        )
        const complete = index < activeIndex
        return (
          <button
            key={item.id}
            type="button"
            className={item.id === step ? 'active' : complete ? 'complete' : ''}
            onClick={() => onStepChange(item.id)}
            disabled={!enabled}
            aria-current={item.id === step ? 'step' : undefined}
          >
            <b aria-hidden="true">{complete ? <Check /> : index + 1}</b>
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}

function PerformanceTarget({
  target,
  label,
  detail,
  deck,
  active,
  disabled,
  icon,
  airDwell,
  onClick,
}: {
  target: AirTargetId
  label: string
  detail: string
  deck?: DeckId
  active?: boolean
  disabled?: boolean
  icon: 'cue' | 'play' | 'pause' | 'volume' | 'filter'
  airDwell: AirDwellState
  onClick: () => void
}) {
  const progress = airDwell.target === target ? airDwell.progress : 0
  const Icon = icon === 'cue'
    ? RotateCcw
    : icon === 'play'
      ? Play
      : icon === 'pause'
        ? Pause
        : icon === 'volume'
          ? Volume2
          : SlidersHorizontal
  const style = { '--air-progress': `${Math.round(progress * 360)}deg` } as CSSProperties

  return (
    <button
      type="button"
      className={`uv-performance-target target-${target} ${active ? 'active' : ''} ${progress > 0 ? 'aiming' : ''}`}
      data-air-target={target}
      style={style}
      onClick={onClick}
      disabled={disabled}
      aria-label={`${AIR_TARGET_LABELS[target]}. ${detail}`}
      aria-pressed={active === undefined ? undefined : active}
    >
      <span className="uv-target-icon"><Icon aria-hidden="true" /></span>
      {deck && <small>{deckLabel(deck)}</small>}
      <strong>{label}</strong>
      <span>{detail}</span>
    </button>
  )
}

export function DjRoomScreen({
  vision,
  mixer,
  replay,
  localCrate,
  onLocalCrateChange,
  onNavigationLockChange,
}: {
  vision: ReturnType<typeof useVisionRuntime>
  mixer: ReturnType<typeof useDjMixer>
  replay: ReturnType<typeof useLocalReplay>
  localCrate: LocalCrateTrack[]
  onLocalCrateChange: (tracks: LocalCrateTrack[]) => void
  onNavigationLockChange?: (locked: boolean) => void
}) {
  const deckAInputRef = useRef<HTMLInputElement | null>(null)
  const deckBInputRef = useRef<HTMLInputElement | null>(null)
  const localCrateInputRef = useRef<HTMLInputElement | null>(null)
  const cameraShellRef = useRef<HTMLDivElement | null>(null)
  const flowHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const libraryDialogRef = useRef<HTMLDialogElement | null>(null)
  const recordButtonRef = useRef<HTMLButtonElement>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [libraryTab, setLibraryTab] = useState<'tracks' | 'create'>('tracks')
  const cameraCheckSamplesRef = useRef<{ first: number; last: number } | null>(null)
  const airDwellRef = useRef<Record<AirHandSlot, AirDwellState>>({
    left: createAirDwellState(),
    right: createAirDwellState(),
  })
  const [step, setStep] = useState<DjFlowStep>(() => {
    if (mixer.performanceAudioReady && (mixer.decks.a.loaded || mixer.decks.b.loaded)) {
      return 'perform'
    }
    return vision.status === 'running' ? 'tracks' : 'camera'
  })
  const [cameraBypassed, setCameraBypassed] = useState(false)
  const [cameraCheck, setCameraCheck] = useState<'waiting' | 'confirmed' | 'complete'>('waiting')
  const [performanceStarting, setPerformanceStarting] = useState(false)
  const [cameraGeometry, setCameraGeometry] = useState<CameraCoverGeometry | null>(null)
  const [airTargetBounds, setAirTargetBounds] = useState<AirTargetBounds | null>(null)
  const stableHands = mixer.trackedHands
  const [airDwells, setAirDwells] = useState<Record<AirHandSlot, AirDwellState>>({
    left: createAirDwellState(),
    right: createAirDwellState(),
  })
  const {
    cancelAirMix,
    cueDeck: cueMixerDeck,
    decks,
    selectPerformanceDeck,
    setPerformanceGestureInputEnabled,
    togglePerformanceControl,
    togglePlayback,
    toggleEffect,
    resetEffect,
  } = mixer
  const previousReplayArtifact = useRef(replay.artifact)
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null)
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0)
  const [replayPreviewOpen, setReplayPreviewOpen] = useState(false)
  const [airMixCountdownMs, setAirMixCountdownMs] = useState(0)
  const [localCrateNotice, setLocalCrateNotice] = useState('')
  const [demoError, setDemoError] = useState('')

  const anyTrackLoaded = decks.a.loaded || decks.b.loaded
  const bothTracksLoaded = decks.a.loaded && decks.b.loaded
  const replayActive = replay.status === 'recording' || replay.busy
  const interactionLocked = performanceStarting || mixer.demoLoading || replayActive
  const checkingCamera = step === 'camera' && vision.status === 'running' && cameraCheck !== 'complete'
  const cameraCheckConfirmed = cameraCheck === 'confirmed'
  const cameraCheckPending = checkingCamera || (step === 'camera' && vision.status === 'loading')
  const handsDetected = Math.min(2, vision.analysis.hands.length)
  const canOpenTracks = !cameraCheckPending && (vision.status === 'running' || cameraBypassed || anyTrackLoaded)
  const canPerform = !cameraCheckPending && anyTrackLoaded
  const loopInUse = Boolean(decks.a.beatLoop || decks.b.beatLoop || decks.a.loopPending || decks.b.loopPending)
  const canSync = Boolean(
    bothTracksLoaded && decks.a.bpm && decks.b.bpm,
  )
  const anyPointing = AIR_HAND_SLOTS.some((slot) => isPointingHand(stableHands[slot]))
  const airMixModeLabel = (mixer.airMix.mode === 'demo-air-mix' || (
    mixer.airMix.mode === null &&
    decks.a.sourceKind === 'demo' &&
    decks.b.sourceKind === 'demo'
  )) ? 'Demo Air Mix' : 'Assisted Fade'
  const airMixRunning = mixer.airMix.phase === 'scheduled' || mixer.airMix.phase === 'fading'
  const airMixVisible = mixer.airMix.phase !== 'idle'
  const airMixStatus = mixer.airMix.phase === 'scheduled'
    ? `NEXT BAR ${(airMixCountdownMs / 1_000).toFixed(1)}s`
    : mixer.airMix.phase === 'fading'
      ? `${Math.round(mixer.airMix.progress * 100)}%`
      : mixer.airMix.phase === 'complete'
        ? 'COMPLETE'
        : mixer.airMix.phase === 'error'
          ? 'RETRY'
          : bothTracksLoaded
            ? 'READY'
            : 'NEEDS 2 DECKS'
  const performanceHands = useMemo(() => (
    mixer.performanceHandsSwapped
      ? { left: stableHands.right, right: stableHands.left }
      : stableHands
  ), [mixer.performanceHandsSwapped, stableHands])
  const cameraInset = cameraGeometry && vision.status === 'running'
    ? Math.max(0, mapCameraPointToStage(0, 0, cameraGeometry).x) * 100
    : 0
  const airPointers = useMemo(() => ({
    left: performanceHands.left && cameraGeometry
      ? mapCameraPointToStage(
          performanceHands.left.pointerX ?? performanceHands.left.x,
          performanceHands.left.pointerY ?? performanceHands.left.y,
          cameraGeometry,
        )
      : null,
    right: performanceHands.right && cameraGeometry
      ? mapCameraPointToStage(
          performanceHands.right.pointerX ?? performanceHands.right.x,
          performanceHands.right.pointerY ?? performanceHands.right.y,
          cameraGeometry,
        )
      : null,
  }), [cameraGeometry, performanceHands])

  useEffect(() => {
    if (replay.status !== 'recording') {
      setRecordingStartedAt(null)
      if (replay.artifact) setRecordingElapsedMs(replay.artifact.durationMs)
      else if (!replay.busy) setRecordingElapsedMs(0)
      return
    }

    const startedAt = recordingStartedAt ?? Date.now()
    if (recordingStartedAt === null) setRecordingStartedAt(startedAt)
    const update = () => setRecordingElapsedMs(Date.now() - startedAt)
    update()
    const interval = window.setInterval(update, 250)
    return () => window.clearInterval(interval)
  }, [recordingStartedAt, replay.artifact, replay.busy, replay.status])

  useEffect(() => {
    onNavigationLockChange?.(replayActive)
    return () => onNavigationLockChange?.(false)
  }, [onNavigationLockChange, replayActive])

  useEffect(() => {
    const isNew = replay.artifact && replay.artifact !== previousReplayArtifact.current
    previousReplayArtifact.current = replay.artifact
    if (isNew) setReplayPreviewOpen(true)
    else if (!replay.artifact) setReplayPreviewOpen(false)
  }, [replay.artifact, replay.status])


  useEffect(() => {
    if (mixer.airMix.phase !== 'scheduled' || mixer.airMix.scheduledAt === null) {
      setAirMixCountdownMs(0)
      return
    }
    const update = () => setAirMixCountdownMs(
      Math.max(0, mixer.airMix.scheduledAt! - performance.now()),
    )
    update()
    const interval = window.setInterval(update, 100)
    return () => window.clearInterval(interval)
  }, [mixer.airMix.phase, mixer.airMix.scheduledAt])

  const handleCameraGeometryChange = useCallback((next: CameraCoverGeometry) => {
    setCameraGeometry((current) => (
      current &&
      current.sourceWidth === next.sourceWidth &&
      current.sourceHeight === next.sourceHeight &&
      current.stageWidth === next.stageWidth &&
      current.stageHeight === next.stageHeight &&
      current.objectPositionX === next.objectPositionX &&
      current.objectPositionY === next.objectPositionY
      && current.fit === next.fit
        ? current
        : next
    ))
  }, [])

  useEffect(() => {
    if (!checkingCamera || cameraCheckConfirmed || handsDetected < 2) {
      cameraCheckSamplesRef.current = null
      return
    }

    const now = performance.now()
    const previous = cameraCheckSamplesRef.current
    const first = previous && now - previous.last <= CAMERA_CHECK_MAX_FRAME_GAP_MS ? previous.first : now
    cameraCheckSamplesRef.current = { first, last: now }
    if (now - first >= CAMERA_CHECK_HOLD_MS) setCameraCheck('confirmed')
  }, [cameraCheckConfirmed, checkingCamera, handsDetected, vision.analysis.framesProcessed])

  useEffect(() => {
    if (!checkingCamera || !cameraCheckConfirmed) return
    const timer = window.setTimeout(() => {
      setCameraCheck('complete')
      setStep('tracks')
    }, CAMERA_CHECK_CONFIRMATION_MS)
    return () => window.clearTimeout(timer)
  }, [cameraCheckConfirmed, checkingCamera])

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    if (step === 'tracks') flowHeadingRef.current?.focus({ preventScroll: true })
  }, [step])

  useLayoutEffect(() => {
    setPerformanceGestureInputEnabled(step === 'perform' && !libraryOpen)
    return () => {
      if (step === 'perform') setPerformanceGestureInputEnabled(false)
    }
  }, [libraryOpen, setPerformanceGestureInputEnabled, step])

  useEffect(() => {
    if (step !== 'perform' && airMixRunning) cancelAirMix()
  }, [airMixRunning, cancelAirMix, step])

  useEffect(() => () => cancelAirMix(), [cancelAirMix])

  useLayoutEffect(() => {
    const shell = cameraShellRef.current
    if (step !== 'perform' || !shell) {
      setAirTargetBounds(null)
      return
    }

    const targetElements = Array.from(
      shell.querySelectorAll<HTMLElement>('[data-air-target]'),
    )
    // Cache layout-normalized rectangles here so hand-frame updates only run
    // pure hit math and never call getBoundingClientRect themselves.
    const updateBounds = () => {
      const shellRect = shell.getBoundingClientRect()
      if (!shellRect.width || !shellRect.height) return

      const next: Partial<Record<AirTargetId, {
        left: number
        top: number
        right: number
        bottom: number
      }>> = {}
      for (const element of targetElements) {
        const target = element.dataset.airTarget as AirTargetId | undefined
        if (!target || !Object.prototype.hasOwnProperty.call(AIR_TARGET_LABELS, target)) {
          continue
        }
        const rect = element.getBoundingClientRect()
        next[target] = {
          left: (rect.left - shellRect.left) / shellRect.width,
          top: (rect.top - shellRect.top) / shellRect.height,
          right: (rect.right - shellRect.left) / shellRect.width,
          bottom: (rect.bottom - shellRect.top) / shellRect.height,
        }
      }
      setAirTargetBounds((current) => (
        airTargetBoundsMatch(current, next) ? current : next
      ))
    }

    updateBounds()
    window.addEventListener('resize', updateBounds)
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateBounds)
    resizeObserver?.observe(shell)
    targetElements.forEach((element) => resizeObserver?.observe(element))

    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', updateBounds)
    }
  }, [cameraInset, step, vision.status])

  const cueDeck = useCallback((id: DeckId) => {
    if (!decks[id].loaded) return
    cueMixerDeck(id)
  }, [cueMixerDeck, decks])

  const playDeck = useCallback((id: DeckId) => {
    if (!decks[id].loaded) return
    void togglePlayback(id)
  }, [decks, togglePlayback])

  const activateAirTarget = useCallback((target: AirTargetId) => {
    if (target === 'cue-a') cueDeck('a')
    else if (target === 'play-a') playDeck('a')
    else if (target === 'cue-b') cueDeck('b')
    else if (target === 'play-b') playDeck('b')
    else if (target === 'volume') togglePerformanceControl('volume')
    else if (target === 'filter') togglePerformanceControl('filter')
    else if (target === 'fx-reset') resetEffect(mixer.activeDeck)
    else if (target.startsWith('fx-')) void toggleEffect(mixer.activeDeck, target.slice(3) as DjEffect)
  }, [
    cueDeck,
    playDeck,
    toggleEffect,
    resetEffect,
    mixer.activeDeck,
    togglePerformanceControl,
  ])

  useEffect(() => {
    const next = { ...airDwellRef.current }
    const heldTargets = new Set(Object.values(airDwellRef.current).filter((dwell) => dwell.fired).map((dwell) => dwell.target))
    const activations: AirTargetId[] = []
    const now = performance.now()

    for (const slot of AIR_HAND_SLOTS) {
      const hand = performanceHands[slot]
      const pointer = airPointers[slot]
      const pointing =
        step === 'perform' && !libraryOpen && vision.status === 'running' && isPointingHand(hand)
      const enabled = pointing && Boolean(pointer?.visible) && Boolean(airTargetBounds)
      const x = pointer?.x ?? 0
      const y = pointer?.y ?? 0
      const target = enabled && airTargetBounds
        ? airTargetAtBounds(x, y, airTargetBounds, slot)
        : null
      const transition = transitionAirDwell(airDwellRef.current[slot], {
        enabled,
        target,
        now,
        x,
        y,
      })
      next[slot] = transition.state
      if (transition.activate) activations.push(transition.activate)
    }

    airDwellRef.current = next
    setAirDwells((current) => (
      AIR_HAND_SLOTS.every((slot) => (
        current[slot].target === next[slot].target &&
        current[slot].startedAt === next[slot].startedAt &&
        current[slot].progress === next[slot].progress &&
        current[slot].fired === next[slot].fired
      ))
        ? current
        : next
    ))
    for (const target of new Set(activations)) {
      if (!heldTargets.has(target)) activateAirTarget(target)
    }
  }, [activateAirTarget, airPointers, airTargetBounds, libraryOpen, performanceHands, step, vision.status])

  const loadFile = async (id: DeckId, file?: File) => {
    if (!file || interactionLocked) return
    await mixer.loadFile(id, file)
  }

  const selectLocalCrate = (files?: FileList | null) => {
    if (!files || interactionLocked) return
    const selection = createLocalCrateSelection([...localCrate.map((track) => track.file), ...files])
    onLocalCrateChange(selection.tracks)
    const notices = [
      selection.overflow
        ? `Using the first ${MAX_LOCAL_CRATE_TRACKS} supported tracks.`
        : '',
      selection.rejected.length
        ? `${selection.rejected.length} unsupported or oversized file${selection.rejected.length === 1 ? '' : 's'} skipped.`
        : '',
    ].filter(Boolean)
    setLocalCrateNotice(notices.join(' '))
  }

  const loadDemo = async (bypassCamera = false) => {
    if (interactionLocked) return
    setDemoError('')
    if (bypassCamera) {
      setCameraBypassed(true)
    }
    const soundReady = bypassCamera ? mixer.unlockAudio() : Promise.resolve(false)
    if (bypassCamera) setPerformanceStarting(true)
    try {
      const loaded = await mixer.loadDemoMix()
      if (!loaded) { setDemoError('The demo could not load. Check your connection and try again.'); return }
      if (bypassCamera && await soundReady && await mixer.startPerformance()) setStep('perform')
      else setStep('tracks')
    } finally { setPerformanceStarting(false) }
  }

  const startCamera = () => {
    if (vision.status === 'loading' || checkingCamera) {
      setCameraCheck('waiting')
      vision.stop()
      return
    }
    if (vision.status === 'running') {
      setStep('tracks')
      return
    }
    setCameraCheck('waiting')
    void vision.start()
  }

  const continueWithoutCamera = () => {
    if (vision.status !== 'idle') vision.stop()
    setCameraCheck('waiting')
    setCameraBypassed(true)
    setStep('tracks')
  }

  const enterPerformance = async () => {
    if (!anyTrackLoaded || interactionLocked) return
    setPerformanceStarting(true)
    const started = await mixer.startPerformance(step === 'perform')
    setPerformanceStarting(false)
    if (started) setStep('perform')
  }

  const toggleReplay = async () => {
    if (replay.status === 'recording') {
      replay.stop('manual')
      return
    }
    if (replay.status === 'preview' && replay.artifact) {
      setReplayPreviewOpen(true)
      return
    }
    await replay.start()
  }

  useEffect(() => {
    const dialog = libraryDialogRef.current
    if (!dialog) return
    if (libraryOpen && !dialog.open) dialog.showModal?.()
    else if (!libraryOpen && dialog.open) dialog.close?.()
  }, [libraryOpen])

  const trackLibrary = <Suspense fallback={<output>Opening your tracks…</output>}>
    <TrackLibrary mixer={mixer} localCrate={localCrate} onLocalCrateChange={onLocalCrateChange}
      localCrateNotice={localCrateNotice} interactionLocked={interactionLocked}
      onChooseTracks={() => localCrateInputRef.current?.click()}
      onChooseDeck={(id) => (id === 'a' ? deckAInputRef : deckBInputRef).current?.click()} />
  </Suspense>

  const cameraButtonLabel = vision.status === 'loading' || checkingCamera
    ? 'Cancel camera'
    : vision.status === 'running'
      ? 'Continue to tracks'
      : vision.status === 'error'
        ? 'Retry camera'
        : 'Allow camera'

  const cameraBackdrop = vision.status === 'running' ? undefined : (
    <div className="uv-booth-idle" aria-hidden="true">
      {step === 'camera' && (
        <div className="uv-gesture-scene">
          <span className="uv-gesture-orbit orbit-outer" />
          <span className="uv-gesture-orbit orbit-inner" />
          <span className="uv-gesture-light" />
          <img className="uv-gesture-art" src="/images/gesture-hand.png" alt="" />
        </div>
      )}
      <div className="uv-turntables">
        <span className="uv-platter" data-playing={decks.a.playing}><i /></span>
        <span className="uv-platter" data-playing={decks.b.playing}><i /></span>
      </div>
    </div>
  )

  return (
    <div className={`uv-dj-flow flow-${step}`}>
      <input
        ref={deckAInputRef}
        hidden
        type="file"
        disabled={interactionLocked}
        accept={ACCEPTED_AUDIO}
        onChange={(event) => {
          void loadFile('a', event.target.files?.[0])
          event.currentTarget.value = ''
        }}
      />
      <input
        ref={deckBInputRef}
        hidden
        type="file"
        disabled={interactionLocked}
        accept={ACCEPTED_AUDIO}
        onChange={(event) => {
          void loadFile('b', event.target.files?.[0])
          event.currentTarget.value = ''
        }}
      />
      <input
        ref={localCrateInputRef}
        hidden
        type="file"
        multiple
        disabled={interactionLocked}
        accept={ACCEPTED_AUDIO}
        onChange={(event) => {
          selectLocalCrate(event.target.files)
          event.currentTarget.value = ''
        }}
      />

      <FlowProgress
        step={step}
        canOpenTracks={canOpenTracks}
        canPerform={canPerform}
        locked={interactionLocked}
        onStepChange={(nextStep) => {
          if (interactionLocked) return
          if (nextStep === 'perform') void enterPerformance()
          else setStep(nextStep)
        }}
      />

      <section className="uv-flow-camera-section" aria-labelledby="uv-flow-title">
        <header className="uv-flow-heading">
          <h1 id="uv-flow-title" ref={flowHeadingRef} tabIndex={-1}>
            {step === 'camera'
              ? checkingCamera
                ? cameraCheckConfirmed ? 'Hands detected' : 'Raise both hands'
                : 'Your browser. Your DJ booth.'
              : step === 'tracks'
                ? 'Load your tracks'
                : 'Perform with your hands'}
          </h1>
          <p>
            {step === 'camera'
              ? checkingCamera
                ? cameraCheckConfirmed ? 'You’re ready to load your tracks.' : 'Hold both hands beside your chest for a moment.'
                : 'Mix with the controls or turn on your camera to use your hands.'
              : step === 'tracks'
                ? 'Add one track or two. Deck B is optional.'
                : 'Choose a deck. Left hand up/down for volume. Right wrist rotation for filter. Sideways movement is ignored.'}
          </p>
        </header>

        <div
          ref={cameraShellRef}
          className="uv-camera-shell"
          style={{ '--camera-side-inset': `${cameraInset}%` } as CSSProperties}
          data-camera-entry={cameraCheckPending ? (cameraCheckConfirmed ? 'confirmed' : 'open') : undefined}
          aria-hidden={step === 'tracks' ? 'true' : undefined}
        >
          <CameraStage
            status={vision.status}
            message={vision.message}
            setVideoElement={vision.setVideoElement}
            setCanvasElement={vision.setCanvasElement}
            backdrop={cameraBackdrop}
            objectPosition={DJ_CAMERA_OBJECT_POSITION}
            onGeometryChange={handleCameraGeometryChange}
            fit="contain"
            idleContent={step === 'camera' ? (
              <div className="camera-empty uv-demo-welcome">
                <strong>Mix two original tracks</strong>
                <p>Start with the demo and add camera controls when you’re ready.</p>
              </div>
            ) : undefined}
            overlay={checkingCamera ? (
              <>
                {cameraGeometry && vision.analysis.hands.map((hand) => {
                  const point = mapCameraPointToStage(hand.x, hand.y, cameraGeometry)
                  return point.visible && <span
                    key={hand.id}
                    className="uv-hand-lock"
                    aria-hidden="true"
                    style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
                  />
                })}
                <output className="uv-hand-check" data-confirmed={cameraCheckConfirmed}>
                  {cameraCheckConfirmed ? <Check aria-hidden="true" /> : <Hand aria-hidden="true" />}
                  <span>{cameraCheckConfirmed ? 'Hand tracking ready' : `${handsDetected} of 2 hands detected`}</span>
                </output>
              </>
            ) : step === 'perform' && vision.status === 'running' ? (
              <div className="uv-live-readout">
                <span><Hand aria-hidden="true" /> {anyPointing ? 'Point at a control and hold' : mixer.gestureStatus}</span>
                <strong>
                  {performanceHands.left ? 'LEFT DETECTED' : 'LEFT WAITING'} · {' '}
                  {performanceHands.right ? 'RIGHT DETECTED' : 'RIGHT WAITING'}
                </strong>
              </div>
            ) : undefined}
          />

          {step === 'perform' && vision.status !== 'running' && (
            <div className="uv-camera-entry">
              <CameraActions status={vision.status} start={() => void vision.start()} stop={vision.stop} variant="secondary" />
              {vision.status === 'idle' && <span>Hands beside your chest.</span>}
            </div>
          )}

          {step === 'perform' && vision.status !== 'error' && (
            <>
              <div className="uv-target-rail rail-a">
                <PerformanceTarget
                  target="cue-a"
                  label="CUE"
                  detail={decks.a.cuePoint === null ? 'Return to start' : 'Return to saved cue'}
                  deck="a"
                  icon="cue"
                  airDwell={airDwells.left}
                  disabled={!mixer.decks.a.loaded}
                  onClick={() => cueDeck('a')}
                />
                <PerformanceTarget
                  target="play-a"
                  label={mixer.decks.a.playing ? 'PAUSE' : 'PLAY'}
                  detail={mixer.decks.a.playing ? 'Hold' : 'Start'}
                  deck="a"
                  icon={mixer.decks.a.playing ? 'pause' : 'play'}
                  airDwell={airDwells.left}
                  disabled={!mixer.decks.a.loaded}
                  onClick={() => playDeck('a')}
                />
              </div>
              <div className="uv-target-rail rail-b">
                <PerformanceTarget
                  target="cue-b"
                  label="CUE"
                  detail={decks.b.cuePoint === null ? 'Return to start' : 'Return to saved cue'}
                  deck="b"
                  icon="cue"
                  airDwell={airDwells.right}
                  disabled={!mixer.decks.b.loaded}
                  onClick={() => cueDeck('b')}
                />
                <PerformanceTarget
                  target="play-b"
                  label={mixer.decks.b.playing ? 'PAUSE' : 'PLAY'}
                  detail={mixer.decks.b.playing ? 'Hold' : 'Start'}
                  deck="b"
                  icon={mixer.decks.b.playing ? 'pause' : 'play'}
                  airDwell={airDwells.right}
                  disabled={!mixer.decks.b.loaded}
                  onClick={() => playDeck('b')}
                />
              </div>
              <div className="uv-control-targets">
                <div className="uv-deck-focus" aria-label="Selected performance deck">
                  <button
                    type="button"
                    className={mixer.activeDeck === 'a' ? 'active' : ''}
                    onClick={() => selectPerformanceDeck('a')}
                    disabled={!mixer.decks.a.loaded}
                    aria-pressed={mixer.activeDeck === 'a'}
                  >
                    Deck A
                  </button>
                  <button
                    type="button"
                    className={mixer.activeDeck === 'b' ? 'active' : ''}
                    onClick={() => selectPerformanceDeck('b')}
                    disabled={!mixer.decks.b.loaded}
                    aria-pressed={mixer.activeDeck === 'b'}
                  >
                    Deck B
                  </button>
                </div>
                <div className="uv-selected-deck-controls" aria-label={`${mixer.activeDeck === 'a' ? 'Deck A' : 'Deck B'} hand controls`}>
                  <PerformanceTarget
                    target="volume"
                    label="VOLUME"
                    detail={mixer.performanceControls.volume ? `${mixer.decks[mixer.activeDeck].volume}%` : 'Off'}
                    icon="volume"
                    airDwell={airDwells.left}
                    disabled={!mixer.decks[mixer.activeDeck].loaded}
                    active={mixer.performanceControls.volume}
                    onClick={() => togglePerformanceControl('volume')}
                  />
                  <PerformanceTarget
                    target="filter"
                    label="FILTER"
                    detail={mixer.performanceControls.filter
                      ? mixer.decks[mixer.activeDeck].filter === 50
                        ? 'Neutral'
                        : `${mixer.decks[mixer.activeDeck].filter}%`
                      : 'Off'}
                    icon="filter"
                    airDwell={airDwells.right}
                    disabled={!mixer.decks[mixer.activeDeck].loaded}
                    active={mixer.performanceControls.filter}
                    onClick={() => togglePerformanceControl('filter')}
                  />
                </div>
              </div>
              <div className={`uv-fx-bank ${vision.status === 'running' ? 'camera-live' : ''}`} aria-label={`Deck ${mixer.activeDeck.toUpperCase()} effects`}>
                <div className="uv-fx-heading"><span>FX / {mixer.activeDeck.toUpperCase()}</span><button type="button" data-air-target="fx-reset"
                  aria-label={`Reset Deck ${mixer.activeDeck.toUpperCase()} FX`}
                  disabled={!mixer.decks[mixer.activeDeck].loaded || mixer.effects[mixer.activeDeck].pending}
                  style={{ '--fx-dwell': `${Math.max(...AIR_HAND_SLOTS.map((slot) => airDwells[slot].target === 'fx-reset' ? airDwells[slot].progress : 0)) * 100}%` } as CSSProperties}
                  onClick={() => resetEffect(mixer.activeDeck)}>Reset FX</button></div>
                <div className="uv-fx-buttons">
                  {EFFECTS.map((effect) => {
                    const target = `fx-${effect}` as AirTargetId
                    const progress = Math.max(...AIR_HAND_SLOTS.map((slot) => airDwells[slot].target === target ? airDwells[slot].progress : 0))
                    return <button key={effect} type="button" data-air-target={target}
                      aria-label={`${effect[0].toUpperCase() + effect.slice(1)} effect`}
                      aria-pressed={mixer.effects[mixer.activeDeck].selected === effect}
                      disabled={!mixer.decks[mixer.activeDeck].loaded || mixer.effects[mixer.activeDeck].pending}
                      style={{ '--fx-dwell': `${progress * 100}%` } as CSSProperties}
                      onClick={() => void toggleEffect(mixer.activeDeck, effect)}>{effect}</button>
                  })}
                </div>
                <label className="uv-fx-amount">Depth <input aria-label="Effect depth" type="range" min="0" max="100"
                  value={mixer.effects[mixer.activeDeck].amount}
                  onChange={(event) => mixer.setEffectAmount(mixer.activeDeck, Number(event.target.value))} />
                  <output>{mixer.effects[mixer.activeDeck].amount}%</output></label>
                {mixer.effects[mixer.activeDeck].error && <p role="alert">{mixer.effects[mixer.activeDeck].error}</p>}
              </div>
              {AIR_HAND_SLOTS.map((slot) => {
                const hand = performanceHands[slot]
                const pointer = airPointers[slot]
                if (!isPointingHand(hand) || !pointer?.visible || vision.status !== 'running') return null
                return (
                  <span
                    key={slot}
                    className={`uv-air-cursor cursor-${slot} ${isPointingHand(hand) ? 'pointing' : ''}`}
                    style={{ left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%` }}
                    aria-hidden="true"
                  />
                )
              })}
            </>
          )}
        </div>

        {step === 'camera' && (
          <div className="uv-camera-actions">
            {!checkingCamera && <button
              type="button"
              className="button primary"
              onClick={() => void loadDemo(true)}
              disabled={interactionLocked}
            >
              <Play aria-hidden="true" />
              {mixer.demoLoading ? 'Opening demo…' : 'Try demo now'}
            </button>}
            <button
              type="button"
              className="button secondary"
              onClick={startCamera}
              disabled={interactionLocked}
            >
              <Camera aria-hidden="true" />
              {cameraButtonLabel}
            </button>
            <span><Lock aria-hidden="true" /> Processed locally · No video leaves your browser.</span>
            <button type="button" className="button text" onClick={continueWithoutCamera} disabled={interactionLocked}>
              {checkingCamera ? 'Continue without camera' : 'Use your own tracks'}
            </button>
            {demoError && <p className="inline-error" role="alert">{demoError}</p>}
          </div>
        )}
      </section>

      {step === 'tracks' && (
        <section className="uv-track-loader" aria-label="Load tracks">
          <div className="uv-camera-ready">
            <span className={vision.status === 'running' ? 'ready' : ''} />
            {vision.status === 'running' ? 'Camera ready' : 'Manual demo mode'}
          </div>
          {trackLibrary}
          <div className="uv-track-actions">
            <button type="button" className="button secondary" onClick={() => { setLibraryTab('create'); setLibraryOpen(true) }} disabled={interactionLocked}>Create with Suno</button>
            <button
              type="button"
              className="button primary"
              onClick={() => void enterPerformance()}
              disabled={!anyTrackLoaded || interactionLocked}
            >
              <Play aria-hidden="true" />
              {performanceStarting ? 'Enabling sound…' : 'Start performance'}
            </button>
            <button
              type="button"
              className="button text"
              onClick={() => void loadDemo()}
              disabled={interactionLocked}
            >
              <Play aria-hidden="true" />
              {mixer.demoLoading ? 'Building demo tracks…' : 'Try demo tracks'}
            </button>
            {!anyTrackLoaded && <small>Add Deck A to continue. Deck B is optional.</small>}
          </div>
        </section>
      )}

      {step === 'perform' && (
        <section className="uv-performance-workspace" aria-labelledby="uv-performance-title">
          <div className="uv-performance-toolbar">
            <div className="uv-performance-core-actions">
              <button
                type="button"
                className={`uv-command-pill uv-bpm-sync ${mixer.bpmSyncActive ? 'active' : ''}`}
                onClick={mixer.toggleBpmSync}
                disabled={!canSync || airMixRunning || loopInUse}
                aria-pressed={mixer.bpmSyncActive}
                aria-label={canSync ? 'Toggle BPM Sync' : 'Load Deck B and wait for both BPMs to use BPM Sync'}
                title={canSync ? mixer.bpmSyncMessage : 'Load Deck B and wait for both BPMs to use BPM Sync'}
              >
                {mixer.bpmSyncActive ? <Lock aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
                <span>BPM SYNC</span>
                <b>{mixer.bpmSyncActive ? 'MATCHED' : canSync ? 'READY' : 'NEEDS 2 DECKS'}</b>
              </button>
              <button
                type="button"
                className={`uv-command-pill uv-air-mix ${airMixRunning ? 'active' : ''} phase-${mixer.airMix.phase}`}
                onClick={() => {
                  if (airMixRunning) mixer.cancelAirMix()
                  else if (!mixer.performanceAudioReady) void enterPerformance()
                  else void mixer.startAirMix()
                }}
                disabled={!bothTracksLoaded || performanceStarting || loopInUse}
                aria-pressed={airMixRunning}
                aria-label={!mixer.performanceAudioReady && bothTracksLoaded ? 'Enable transitions' : airMixRunning ? `Cancel ${airMixModeLabel}` : `Start ${airMixModeLabel}`}
                title={loopInUse ? 'Exit the four-beat loop to start a transition' : bothTracksLoaded ? mixer.airMix.copy : 'Load both decks before starting Air Mix'}
              >
                <ArrowLeftRight aria-hidden="true" />
                <span>{!mixer.performanceAudioReady && bothTracksLoaded ? 'Enable transitions' : airMixModeLabel}</span>
                <b>{performanceStarting ? 'ENABLING' : !mixer.performanceAudioReady ? 'TAP ONCE' : airMixStatus}</b>
              </button>
            </div>
            <div className="uv-performance-status">
              <strong id="uv-performance-title">
                {mixer.activeDeck === 'a' ? 'Deck A' : 'Deck B'} selected
              </strong>
              {vision.status === 'running' && <span>
                Left · Volume {mixer.performanceControls.volume ? 'ON' : 'OFF'} · Right · Filter {mixer.performanceControls.filter ? 'ON' : 'OFF'}
              </span>}
              {vision.status === 'error' && (
                <span className="uv-performance-camera-error" role="alert">
                  {vision.message}
                </span>
              )}
              {(mixer.decks.a.error || mixer.decks.b.error) && (
                <span className="uv-performance-audio-error" role="alert">
                  {mixer.decks.a.error ?? mixer.decks.b.error}
                </span>
              )}
              {replay.error && (
                <span className="uv-performance-replay-error" role="alert">
                  {replay.error.message}
                </span>
              )}
            </div>
            <div className="uv-performance-actions">
              <button type="button" className="uv-command-pill" onClick={() => setLibraryOpen(true)} disabled={replayActive}><ListMusic aria-hidden="true" /><span>Tracks + Create</span></button>
              <button
                type="button"
                ref={recordButtonRef}
                className={`uv-record-control ${replay.status === 'recording' ? 'active' : ''}`}
                onClick={() => void toggleReplay()}
                disabled={replay.busy || (
                  replay.status !== 'recording' &&
                  replay.status !== 'preview' &&
                  !decks.a.playing &&
                  !decks.b.playing
                )}
                aria-label={replay.status === 'recording'
                  ? 'Stop audio-only master mix recording'
                  : replay.status === 'preview'
                    ? 'Open local master mix replay'
                    : 'Record audio-only master mix'}
                title={replay.label}
              >
                {replay.status === 'recording'
                  ? <Square aria-hidden="true" />
                  : replay.status === 'preview'
                    ? <Download aria-hidden="true" />
                    : <Circle aria-hidden="true" />}
                <span>
                  {replay.status === 'recording'
                    ? 'Stop'
                    : replay.busy
                      ? 'Saving…'
                      : replay.status === 'preview'
                        ? 'Replay'
                        : 'Record'}
                </span>
                {replay.status === 'recording' && <b>{formatReplayDuration(recordingElapsedMs)}</b>}
              </button>
              <details className="uv-secondary-menu">
                <summary aria-label="More performance actions">
                  <MoreHorizontal aria-hidden="true" />
                  <span className="sr-only">More performance actions</span>
                </summary>
                <div>
                  <label className="uv-gesture-sensitivity">
                    Air sensitivity
                    <select value={mixer.gestureSensitivity} onChange={(event) => {
                      const value = event.currentTarget.value
                      if (value === 'fine' || value === 'balanced' || value === 'responsive') {
                        mixer.setGestureSensitivity(value)
                      }
                    }}>
                      <option value="fine">Fine</option>
                      <option value="balanced">Balanced</option>
                      <option value="responsive">Responsive</option>
                    </select>
                  </label>
                  <button type="button" onClick={mixer.swapPerformanceHands} aria-pressed={mixer.performanceHandsSwapped}>
                    <RefreshCw aria-hidden="true" /> {mixer.performanceHandsSwapped ? 'Hands swapped' : 'Swap hands'}
                  </button>
                  {vision.status === 'running' && (
                    <button type="button" onClick={vision.stop}><Camera aria-hidden="true" /> Stop camera</button>
                  )}
                </div>
              </details>
            </div>
          </div>

          <ManualMixer mixer={mixer} />
          <div className="uv-sync-detail">
            {airMixVisible && (
              <div
                className={`uv-air-mix-rail phase-${mixer.airMix.phase}`}
                role={mixer.airMix.phase === 'error' ? 'alert' : undefined}
              >
                <span>{airMixModeLabel}</span>
                <strong aria-live="polite">{mixer.airMix.copy}</strong>
                <progress
                  className="uv-air-mix-progress"
                  aria-label={`${airMixModeLabel} progress`}
                  max={100}
                  value={Math.round(mixer.airMix.progress * 100)}
                />
                <button type="button" onClick={() => mixer.cancelAirMix()}>
                  {airMixRunning ? 'Cancel' : 'Dismiss'}
                </button>
              </div>
            )}
            {!airMixVisible && <><span>{loopInUse ? 'Exit the loop to use BPM Sync or Air Mix.' : mixer.bpmSyncActive ? mixer.bpmSyncMessage : 'BPM Sync matches tempo. Align beats by ear or use a one-shot beat alignment.'}</span>
            <button type="button" onClick={mixer.alignBeats} disabled={!mixer.bpmSyncActive || airMixRunning}>Align beats</button></>}
          </div>
          <div className="uv-waveform-stack">
            <Suspense fallback={<output>Opening waveforms…</output>}>
              <PerformanceWaveform
                deckId="a"
                deck={mixer.decks.a}
                getPlaybackTime={() => mixer.getPlaybackTime('a')}
                onSeek={(time) => mixer.seek('a', time)}
                onSetCue={() => mixer.setCuePoint('a')}
                onToggleLoop={() => void mixer.toggleBeatLoop('a')}
              />

              <PerformanceWaveform
                deckId="b"
                deck={mixer.decks.b}
                getPlaybackTime={() => mixer.getPlaybackTime('b')}
                onSeek={(time) => mixer.seek('b', time)}
                onSetCue={() => mixer.setCuePoint('b')}
                onToggleLoop={() => void mixer.toggleBeatLoop('b')}
              />
            </Suspense>
          </div>
        </section>
      )}

      <dialog ref={libraryDialogRef} className="uv-library-sheet" aria-labelledby="uv-library-title" onCancel={() => setLibraryOpen(false)}>
        <header><div><span>YOUR NEXT TRACK</span><h2 id="uv-library-title">Build your set</h2></div><button type="button" className="button secondary" onClick={() => setLibraryOpen(false)}>Back to mix</button></header>
        <nav aria-label="Track source"><button type="button" aria-pressed={libraryTab === 'tracks'} onClick={() => setLibraryTab('tracks')}>Your tracks</button><button type="button" aria-pressed={libraryTab === 'create'} onClick={() => setLibraryTab('create')}>Create with Suno</button></nav>
        {libraryOpen && (libraryTab === 'create'
          ? <Suspense fallback={<output>Opening music studio…</output>}><MusicStudio onImport={() => { setLibraryTab('tracks'); localCrateInputRef.current?.click() }} /></Suspense>
          : <>{trackLibrary}<p className="uv-studio-note">Load the quiet deck while the other plays. Replacing a playing deck stops that deck.</p></>)}
      </dialog>

      {replayPreviewOpen && replay.artifact && (
        <ReplaySheet
          artifact={replay.artifact}
          duration={formatReplayDuration(replay.artifact.durationMs)}
          onClose={() => {
            setReplayPreviewOpen(false)
            recordButtonRef.current?.focus()
          }}
          onDiscard={() => {
            replay.discard()
            recordButtonRef.current?.focus()
          }}
        />
      )}
    </div>
  )
}
