import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Hand, Columns2, ArrowLeft, ArrowRight, ArrowUpRight, Sun, Sunset, Camera, CameraOff, CircleHelp, Circle, Square, Library, RotateCcw, ScanFace, X } from 'lucide-react'
import type { useVisionRuntime } from '../hooks/useVisionRuntime'
import Console, { type Mixer } from './Console'
import { CameraSize } from './CameraSize'
import { HardwareLayer } from './HardwareLayer'
import room from './casa.webp'
import { PointEffects } from './PointEffects'
import { MixTools } from './MixTools'
import { RecordMenu } from './RecordMenu'
import { captureMix, type RecordingMode } from './recording'
import { Takes } from './Takes'
import { useTakes, type Replay } from './useTakes'
import { StudioGuide } from './StudioGuide'
import { cameraScale, defaultCameraSize, clock, filterLabel, mixReadiness, soloPosition } from './controls'
import './studio.css'
import './rooms.css'
import './duo.css'
import { CameraMove } from './CameraMove'
const VisionLab = lazy(() => import('./VisionLab'))
const Terrace = lazy(() => import('./Terrace'))

type Vision = ReturnType<typeof useVisionRuntime>

function RecordTime() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const timer = window.setInterval(() => setSeconds((performance.now() - start) / 1000), 250)
    return () => clearInterval(timer)
  }, [])
  return <time>{clock(seconds)}</time>
}

function Mirror({ vision, mixer, mixing, ready, duo }: { duo: boolean; vision: Vision; mixer: Mixer; mixing: boolean; ready: boolean }) {
  const [cameraSize, setCameraSize] = useState(defaultCameraSize)
  const monitor = useRef<HTMLDivElement>(null)
  const [aspect, setAspect] = useState(16 / 9)
  const live = vision.status === 'running'
  useLayoutEffect(() => {
    if (!live && monitor.current) delete monitor.current.dataset.floating
  }, [live])
  const deck = mixer.decks[mixer.activeDeck]
  const loading = vision.status === 'loading'
  const count = vision.analysis.hands.filter(hand => hand.count >= 3).length
  const holding = ready && mixer.gestureEngaged
  const swapped = mixer.performanceHandsSwapped
  const fx = mixer.effects[mixer.activeDeck]
  const room = fx.selected === 'reverb'
  const level = (swapped ? 'R' : 'L') + ' ↕ ' + (room ? 'Rev ' + fx.amount : deck.volume) + '%'
  const tone = (swapped ? 'L' : 'R') + ' ↻ ' + (mixer.filterLocked ? 'Relax fingers' : filterLabel(deck.filter))
  return (
    <div ref={monitor} className="cs-mirror" style={duo ? { '--cam-scale': cameraScale(cameraSize) } as React.CSSProperties : undefined}
      data-live={live} data-status={vision.status} inert={!mixing}>
      <video ref={vision.setVideoElement} onResize={event => {
        const { videoWidth, videoHeight } = event.currentTarget
        if (videoWidth && videoHeight) setAspect(videoWidth / videoHeight)
      }} playsInline muted aria-label="Mirrored local webcam" />
      <canvas ref={vision.setCanvasElement} aria-hidden="true" />
      {mixing && !live && (
        <button className="cs-camera" disabled={vision.status === 'loading'}
          aria-label={vision.status === 'error' ? 'Retry camera' : 'Start camera'}
          onClick={() => void vision.start()}>
          {duo ? <Hand aria-hidden="true" /> : <ScanFace aria-hidden="true" />}
          <strong>{loading ? (vision.message.includes('permission') ? 'Allow camera access' : 'Loading hand tracking…')
            : vision.status === 'error' ? 'Camera unavailable' : 'Hand controls'}</strong>
          {vision.status !== 'loading' && <b><Camera aria-hidden="true" />{vision.status === 'error' ? 'Retry camera' : 'Start camera'}</b>}
        </button>
      )}
      {live && <CameraMove />}
      {duo && live && <CameraSize size={cameraSize} change={setCameraSize} />}
      {live && ready && deck.loaded && <PointEffects key={mixer.activeDeck} aspect={aspect} mixer={mixer} />}
      {live && ready && mixer.volumeHeld && <div className="cs-level" aria-hidden="true"><div style={{ height: (room ? fx.amount : deck.volume) + '%' }} /></div>}
      {live && <div className="cs-coach" data-active={holding || (!ready && count > 0)}>
        {!ready && count > 0 && <div className="cs-pickup" aria-hidden="true" />}
        {room && ready && deck.loaded
          ? <span className="cs-palm-guide"><i />{mixer.levelLocked ? 'Relax palm to resume' : (swapped ? 'Right' : 'Left') + ' palm · ↑ More ↓ Less'}</span>
          : <span><i />Deck {mixer.activeDeck.toUpperCase()} · {holding ? 'Engaged' : ready ? mixer.filterLocked ? 'Relax filter hand' : deck.loaded ? 'Point one finger' : 'Load a track' : count ? 'Hold steady…' : 'Raise one or both palms'}</span>}
        {(!ready || holding) && <small data-held={holding}>
          {holding ? [mixer.volumeHeld && level, (mixer.filterHeld || mixer.filterLocked) && tone].filter(Boolean).join(' · ') :
            (swapped ? 'R' : 'L') + ' ↕ Volume · ' + (swapped ? 'L' : 'R') + ' ↻ Filter'}
        </small>}
      </div>}
    </div>
  )
}

export default function CasaStudio({ mixer, vision, replay }: { mixer: Mixer; vision: Vision; replay: Replay }) {
  const preview = new URLSearchParams(window.location.search).get('layout') === 'duo'
  const [duo, setDuo] = useState(preview)
  const library = useTakes(replay)
  const recording = replay.status === 'recording'
  const [recordMenu, setRecordMenu] = useState(false)
  const latest = useRef(mixer)
  useLayoutEffect(() => { latest.current = mixer }, [mixer])
  const [tools, setTools] = useState<'a' | 'b' | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [follow, setFollow] = useState(true)
  const [preparing, setPreparing] = useState(false)
  const blocked = recordMenu || Boolean(tools) || helpOpen || Boolean(library.selected)
  const { phase: blend, direction } = mixer.airMix
  const blending = blend === 'scheduled' || blend === 'fading'
  const { a, b } = mixer.decks
  const looping = Boolean(a.beatLoop || a.loopPending || b.beatLoop || b.loopPending)
  const destination = b.playing && (!a.playing || mixer.crossfader > 0) ? 'A' : 'B'
  const handled = useRef(false)
  const { gestureEngaged, selectPerformanceDeck } = mixer
  useEffect(() => {
    if (blend !== 'complete') {
      handled.current = false
      return
    }
    if (handled.current || (follow && gestureEngaged)) return
    handled.current = true
    if (follow) selectPerformanceDeck(direction === 'a-to-b' ? 'b' : 'a')
  }, [blend, direction, follow, gestureEngaged, selectPerformanceDeck])
  const [phase, setPhase] = useState<'door' | 'moving' | 'mixing'>('door')
  const [lab, setLab] = useState(() => new URLSearchParams(location.search).has('lab'))
  const [direct, setDirect] = useState(() => new URLSearchParams(location.search).has('enter'))
  const [terrace, setTerrace] = useState(false)
  const [leavingTerrace, setLeavingTerrace] = useState(false)
  useEffect(() => {
    if (!leavingTerrace) return
    const timer = window.setTimeout(() => setLeavingTerrace(false), 740)
    return () => window.clearTimeout(timer)
  }, [leavingTerrace])
  const [demoFailed, setDemoFailed] = useState(false)
  const [pausedPair, setPausedPair] = useState<'a' | 'b' | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const booth = useRef<HTMLDivElement>(null)
  const mixing = phase === 'mixing'
  const { setPerformanceGestureInputEnabled } = mixer
  const live = vision.status === 'running'
  const loading = vision.status === 'loading'
  const hands = vision.analysis.hands
  const drift = live && hands.length ? (hands.reduce((total, hand) => total + hand.x, 0) / hands.length - 0.5) * 22 : 0

  useLayoutEffect(() => {
    const resize = () => {
      const { innerWidth: w, innerHeight: h } = window
      const scale = Math.min(w / (duo ? 1380 : 1340), h / 810)
      booth.current?.style.setProperty('--fit', String(scale))
      booth.current?.style.setProperty('--compact', String(Math.min(w / 810, h / 1690)))
      booth.current?.style.setProperty('--wide', String(Math.max(1780, w / scale * 1.24)))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [duo])

  useEffect(() => {
    if (phase === 'moving') {
      // Keep the desk accessible if the rise is cancelled or CSS is disabled.
      const fallback = window.setTimeout(() => setPhase('mixing'), 1450)
      return () => window.clearTimeout(fallback)
    }
    if (phase === 'mixing') {
      booth.current?.querySelector<HTMLButtonElement>('.cs-camera')?.focus({ preventScroll: true })
    }
  }, [phase])

  const openPalm = hands.some(hand => hand.count >= 3)
  useEffect(() => {
    if (!live) {
      setReady(false)
      return
    }
    if (ready || !openPalm || blocked) return
    const timer = window.setTimeout(() => setReady(true), 720)
    return () => window.clearTimeout(timer)
  }, [live, openPalm, ready, blocked])

  useEffect(() => {
    setPerformanceGestureInputEnabled(mixing && live && ready && !blocked)
    return () => setPerformanceGestureInputEnabled(false)
  }, [mixing, live, ready, blocked, setPerformanceGestureInputEnabled])

  useEffect(() => {
    if (!recording && !replay.busy && !library.takes.length) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [recording, replay.busy, library.takes.length])

  async function startBlend() {
    if (blending) {
      mixer.cancelAirMix()
      return
    }
    setPreparing(true)
    try {
      if (mixer.performanceAudioReady || await mixer.startPerformance(true)) await mixer.startAirMix()
    } finally {
      setPreparing(false)
    }
  }

  async function loadDemo() {
    setDemoFailed(false)
    if (!await mixer.loadDemoMix()) setDemoFailed(true)
  }
  const error = mixer.decks.a.error || mixer.decks.b.error || mixer.effects.a.error || mixer.effects.b.error
  const failedDeck = (['a', 'b'] as const).find(id => {
    const deck = mixer.decks[id]
    return deck.sourceKind === 'demo' && !deck.loaded && deck.error
  })
  const selected = mixer.decks[mixer.activeDeck].loaded ? mixer.activeDeck : a.loaded ? 'a' : 'b'
  const active = mixer.decks[selected]
  const readiness = mixReadiness(a, b, mixer.crossfader)
  const playing = readiness !== 'paused'
  const resumeBoth = !playing && pausedPair === selected && a.loaded && b.loaded
  const playLabel = resumeBoth ? 'Resume both' : active.sourceKind === 'demo' ? 'Play demo' : 'Play track'
  const full = library.takes.length >= 3
  const problem = replay.error?.message || (blend === 'error' ? mixer.airMix.copy : null) ||
    (vision.status === 'error' ? vision.message : null) || error
  useEffect(() => {
    if (!problem) setDismissed(null)
  }, [problem])
  const swapped = mixer.performanceHandsSwapped
  function startRecording(mode: RecordingMode, includeCamera: boolean) {
    if (readiness !== 'ready' || recording || replay.busy || full) return
    setRecordMenu(false)
    const root = booth.current!
    void replay.start(() => captureMix(mode, root, () => latest.current, includeCamera))
  }
  function playDeck(id: 'a' | 'b') {
    setPausedPair(null)
    // Starting the only deck should be audible. A second deck can still be
    // started behind the fader for manual cueing without disturbing the mix.
    if (!playing) {
      mixer.selectPerformanceDeck(id)
      const next = soloPosition(id, mixer.crossfader)
      if (next !== mixer.crossfader) mixer.setCrossfader(next)
    }
    void mixer.togglePlayback(id)
  }

  function startMusic() {
    if (resumeBoth) {
      setPausedPair(null)
      void mixer.toggleBoth()
    } else if (selected === 'a' && !mixer.performanceAudioReady && a.sourceKind === 'demo'
      && b.loaded && b.sourceKind === 'demo' && !a.currentTime && !b.currentTime && mixer.crossfader === 0 && !looping) {
      void mixer.startPerformance()
    } else playDeck(selected)
  }

  function pauseAll() {
    if (playing) setPausedPair(a.playing && b.playing ? selected : null)
    if (blending) mixer.claimManualControl('crossfader')
    for (const id of ['a', 'b'] as const) {
      if (mixer.decks[id].playing) void mixer.togglePlayback(id)
    }
  }
  function goHome() {
    setDirect(false)
    vision.stop()
    setReady(false)
    setTerrace(false)
    setLeavingTerrace(false)
    setLab(false)
    requestAnimationFrame(() => booth.current?.querySelector<HTMLButtonElement>('.cs-welcome button')?.focus({preventScroll:true}))
    setPhase('door')
  }
  function enter() {
    const immediate = playing || matchMedia('(prefers-reduced-motion: reduce)').matches
    setPhase(immediate ? 'mixing' : 'moving')
    if (!a.loaded && !b.loaded && !mixer.demoLoading) void loadDemo()
  }
  const entry = useRef(enter)
  useLayoutEffect(() => { entry.current = enter })
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('enter')) return
    const roomPhoto = booth.current?.querySelector('img')
    if (!roomPhoto) return
    let cancelled = false
    let frame = 0
    const start = () => {
      if (cancelled || frame) return
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (booth.current?.dataset.phase === 'door') entry.current()
        })
      })
    }
    const timeout = window.setTimeout(start, 1200)
    void roomPhoto.decode().then(start, start)
    return () => {
      cancelled = true
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
    }
  }, [])
  const transport = playing && <button className="house-pause" onClick={pauseAll}>Pause all</button>
  return (
    <main className="casa" data-duo={duo} ref={booth} data-phase={phase} data-terrace={terrace} id="main-content">
      <title>{lab ? 'Vision Lab · Casa' : 'Casa · Ultra Vision'}</title>
      {lab ? <Suspense fallback={<button className="house-back" onClick={goHome}><ArrowLeft /> Rooms</button>}>
        <VisionLab exit={goHome} transport={transport} />
      </Suspense> : <>
      {mixing && (terrace || leavingTerrace) && <Suspense fallback={null}><Terrace mixer={mixer} /></Suspense>}
      <div className="cs-room" style={{ translate: drift + 'px 0' }}>
        <img src={room} alt="" fetchPriority="high" />
        <i style={{ opacity: (mixer.decks.a.audioLevel + mixer.decks.b.audioLevel) / 210 }} />
      </div>
      <Mirror duo={duo} ready={ready && !blocked} vision={vision} mixer={mixer} mixing={mixing} />
      <div className="cs-rig" inert={!mixing} onTransitionEnd={event => {
        if (event.target === event.currentTarget && event.propertyName === 'transform' && phase === 'moving') setPhase('mixing')
      }}>
        <div className="cs-plane cs-surface" aria-hidden="true"><div className="cs-leg" /><div className="cs-leg" /></div>
        <div className="cs-deck-lift">
          <div className="cs-plane cs-table">
            <Console duo={duo} mixer={mixer} play={playDeck} onLoad={() => {
              setDemoFailed(false)
              setPausedPair(null)
              setDismissed(null)
            }} />
          </div>
          <HardwareLayer mixer={mixer} phase={phase} />
        </div>
      </div>
      {mixing && <nav aria-label="Studio" className="cs-nav">
        <button className="house-back" aria-label="Rooms" disabled={recording || replay.busy} onClick={goHome}>
          <ArrowLeft /><span>Rooms</span>
        </button>
        <button className="scene-switch" aria-label={terrace ? 'Studio' : 'Terrace'} disabled={recording || replay.busy}
          title={terrace ? 'Return to the studio' : 'Open the terrace'} onClick={() => {
            setLeavingTerrace(terrace && !matchMedia('(prefers-reduced-motion: reduce)').matches)
            setTerrace(!terrace)
          }}>
          {terrace ? <Sun /> : <Sunset />}<span>{terrace ? 'Studio' : 'Terrace'}</span>
        </button>
        {preview && <button className="duo-switch" disabled={recording || replay.busy}
          aria-label={duo ? 'Switch to Original' : 'Switch to Duo'} onClick={() => setDuo(!duo)}>
          <Columns2 />{duo ? 'Original' : 'Duo'}
        </button>}
        {terrace && vision.status === 'idle' && <button aria-label="Start camera" onClick={()=>void vision.start()}><Camera /></button>}
          <button className="cs-record" aria-label={recording ? 'Stop recording' : 'Record mix'} data-recording={recording}
            title={library.takes.length === 3 ? 'Open takes to free a slot' : 'Record a video or audio mix · up to 3 minutes'}
            disabled={replay.busy || (!recording && !a.loaded && !b.loaded)}
            onClick={() => {
              if (recording) replay.stop()
              else if (full) library.select(library.takes[library.takes.length - 1])
              else setRecordMenu(true)
            }}>
            {replay.busy ? <output>{recording ? 'Finishing…' : 'Starting…'}</output> : recording ? <><Square fill="currentColor" /><RecordTime /></> : <><Circle fill="currentColor" /><span>Record</span></>}
          </button>
          {library.takes.length > 0 && <button aria-label="Saved takes" title="Saved takes"
            disabled={recording || replay.busy} onClick={() => library.select(library.takes[library.takes.length - 1])}>
            <Library />{library.takes.length}
          </button>}
          {(live || loading) && (
            <button className="cs-stop" aria-label={live ? 'Stop camera' : 'Cancel camera'} onClick={vision.stop}>
              <CameraOff /><span>{live ? 'Stop camera' : 'Cancel camera'}</span>
            </button>
          )}
          <button disabled={recording || replay.busy} aria-label="Replay entrance" title="Replay entrance" onClick={() => {
            pauseAll()
            goHome()
          }}><RotateCcw /></button>
          <button aria-label="Studio help" title="Studio help" onClick={() => setHelpOpen(true)}><CircleHelp /></button>
      </nav>}
      {phase === 'moving' && <button className="house-pause" onClick={() => setPhase('mixing')}>Skip entrance</button>}
      {!mixing && !direct && <div className="court" inert={phase !== 'door'}>
        {transport}
        <div className="cs-welcome">
          <h1>Casa</h1>
          <button onClick={enter}>{playing ? 'Back to decks' : 'Enter studio'} <ArrowRight /></button>
          <button className="lab-link" onClick={() => setLab(true)} onPointerEnter={() => void import('./VisionLab')}>
            Vision Lab <ArrowUpRight /></button>
        </div>
      </div>}
      {mixing && (
        <div className="cs-guide">
          {demoFailed ? <button onClick={() => void loadDemo()}>Demo unavailable · Retry</button>
            : mixer.demoLoading ? <output>Loading demo tracks…</output>
            : <>
              <button disabled={!active.loaded && !playing} onClick={playing ? pauseAll : startMusic}>
                {playing ? 'Pause all' : playLabel}
              </button>
              <button className="cs-blend" disabled={preparing || !playing || looping || !a.loaded || !b.loaded}
                aria-label={blending ? 'Cancel blend' : 'Blend to ' + destination}
                onClick={() => void startBlend()}>
                {preparing ? 'Preparing…' : blending ? blend === 'scheduled' ? 'Cancel · Next bar' :
                  'Cancel · ' + Math.round(mixer.airMix.progress * 100) + '%' : looping ? 'Loop on' : 'Blend → ' + destination}
              </button>
              <button className="cs-secondary" disabled={blending || preparing} onClick={() => setTools(selected)}>Mix tools</button>
              <span className="cs-tips">{blending ? 'Grab the fader to take over' :
                blend === 'complete' && !handled.current && follow && gestureEngaged ? 'Relax hands to switch decks' :
                playing && ((mixer.crossfader === -100 && b.playing) || (mixer.crossfader === 100 && a.playing))
                  ? 'Move the fader to hear ' + (mixer.crossfader === -100 ? 'B' : 'A') :
                live && mixer.effects[mixer.activeDeck].selected === 'reverb' ? 'Relax to hold · Point and pinch to exit' :
                duo && mixer.effects[mixer.activeDeck].selected ? 'Drag Depth to mix FX · On/off to bypass' :
                duo && !live ? 'Tap A–D to set or jump · Hold to clear' :
                !duo && mixer.effects[selected].selected === 'reverb' ? 'Drag FX ↑ for more reverb · Tap Reverb to exit' :
                !duo && mixer.effects[selected].selected ? 'Drag FX ↑ for faster repeats or sweeps · Tap the lit pad to exit' :
                mixer.bpmSyncActive ? mixer.bpmSyncMessage :
                live ? (swapped ? 'Right' : 'Left') + (mixer.effects[mixer.activeDeck].selected === 'reverb' ? ' ↑↓ reverb · ' : ' ↑↓ volume · ') + (swapped ? 'Left' : 'Right') + ' ↻ filter' :
                playing ? 'Drag a dial or slide a platter' : 'Start with ' + selected.toUpperCase() + ' · Camera optional'}</span>
            </>}
        </div>
      )}
      {mixing && !blocked && !problem && !blending && mixer.lateDeck &&
        <div className="cs-notice"><output>Beats out of step</output>
          <button className="cs-realign" onClick={mixer.alignBeats}>Align {mixer.lateDeck.toUpperCase()}</button>
          <button aria-label="Dismiss beat check" onClick={mixer.dismissBeatCheck}><X /></button>
        </div>}
      {mixing && !blocked && problem && problem !== dismissed &&
        <div className="cs-notice" role="alert">{problem}
          {mixer.retryHostedDeck && failedDeck && problem === mixer.decks[failedDeck].error &&
            <button className="cs-realign" onClick={() => void mixer.retryHostedDeck?.(failedDeck)}>
              Retry {failedDeck.toUpperCase()}
            </button>}
          <button aria-label="Dismiss message" onClick={() => {
            if (replay.error) replay.discard()
            else if (blend === 'error') mixer.cancelAirMix()
            else if (vision.status === 'error') vision.stop()
            else setDismissed(problem)
          }}><X /></button>
        </div>}
      {recordMenu && <RecordMenu live={live} readiness={readiness} playLabel={playLabel}
        error={error} close={() => setRecordMenu(false)} start={startRecording}
        recover={() => {
          if (readiness === 'paused') startMusic()
          else if (readiness === 'volume') { setRecordMenu(false); setTools(a.playing && (!b.playing || mixer.crossfader <= 0) ? 'a' : 'b') }
          else { mixer.claimManualControl('crossfader'); mixer.setCrossfader(0) }
        }} />}
      {tools && <MixTools initialDeck={tools} mixer={mixer} close={() => setTools(null)} follow={follow} onFollow={setFollow} />}
      <Takes library={library} solo={mixer.setPreviewSolo} />
      {helpOpen && <StudioGuide duo={duo} swapped={swapped} close={() => setHelpOpen(false)} />}
      </>}
    </main>
  )
}
