import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Camera, CameraOff, CircleHelp, Circle, Square, Library, RotateCcw, ScanFace, X } from 'lucide-react'
import type { useVisionRuntime } from '../hooks/useVisionRuntime'
import Console, { type Mixer } from './Console'
import { HardwareLayer } from './HardwareLayer'
import room from './casa.webp'
import { PointEffects } from './PointEffects'
import { MixTools } from './MixTools'
import { RecordMenu } from './RecordMenu'
import { captureMix, type RecordingMode } from './recording'
import { Takes } from './Takes'
import { useTakes, type Replay } from './useTakes'
import { StudioGuide } from './StudioGuide'
import { clock, filterLabel, mixReadiness, soloPosition } from './controls'
import './studio.css'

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

function Mirror({ vision, mixer, mixing, ready }: { vision: Vision; mixer: Mixer; mixing: boolean; ready: boolean }) {
  const [aspect, setAspect] = useState(16 / 9)
  const live = vision.status === 'running'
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
    <div className="cs-mirror" data-live={live} inert={!mixing}>
      <video ref={vision.setVideoElement} onResize={event => {
        const { videoWidth, videoHeight } = event.currentTarget
        if (videoWidth && videoHeight) setAspect(videoWidth / videoHeight)
      }} playsInline muted aria-label="Mirrored local webcam" />
      <canvas ref={vision.setCanvasElement} aria-hidden="true" />
      {mixing && !live && (
        <button className="cs-camera" disabled={vision.status === 'loading'}
          aria-label={vision.status === 'error' ? 'Retry camera' : 'Start camera'}
          onClick={() => void vision.start()}>
          <ScanFace aria-hidden="true" />
          <strong>{loading ? (vision.message.includes('permission') ? 'Allow camera access' : 'Loading hand tracking…')
            : vision.status === 'error' ? 'Camera unavailable' : 'Hand controls'}</strong>
          {vision.status !== 'loading' && <b><Camera aria-hidden="true" />{vision.status === 'error' ? 'Retry camera' : 'Start camera'}</b>}
        </button>
      )}
      {live && ready && deck.loaded && <PointEffects key={mixer.activeDeck} aspect={aspect} mixer={mixer} />}
      {live && ready && mixer.volumeHeld && <div className="cs-level" aria-hidden="true"><div style={{ height: (room ? fx.amount : deck.volume) + '%' }} /></div>}
      {live && <div className="cs-coach" data-active={holding || (!ready && count > 0)}>
        {!ready && count > 0 && <div className="cs-pickup" aria-hidden="true" />}
        <span><i />Deck {mixer.activeDeck.toUpperCase()} · {holding ? 'Engaged' : ready ? mixer.filterLocked ? 'Relax filter hand' : deck.loaded ? room ? (swapped ? 'Right' : 'Left') + ' palm ↕ Reverb' : 'Point one finger' : 'Load a track' : count ? 'Hold steady…' : 'Raise one or both palms'}</span>
        {(!ready || holding) && <small data-held={holding}>
          {holding ? [mixer.volumeHeld && level, (mixer.filterHeld || mixer.filterLocked) && tone].filter(Boolean).join(' · ') :
            (swapped ? 'R' : 'L') + ' ↕ Volume · ' + (swapped ? 'L' : 'R') + ' ↻ Filter'}
        </small>}
      </div>}
    </div>
  )
}

function ReverbControl({ mixer, ready }: { mixer: Mixer; ready: boolean }) {
  const deck = mixer.activeDeck
  const fx = mixer.effects[deck]
  const name = 'Deck ' + deck.toUpperCase()
  if (fx.selected !== 'reverb') return null
  const palm = mixer.performanceHandsSwapped ? 'Right' : 'Left'
  return <section className={'cs-room-fx cs-' + deck} aria-label={name + ' Reverb'}>
    <div><strong>{deck.toUpperCase()} · Reverb</strong><b>{fx.amount}%</b>
      <button aria-label={'Turn off Reverb on ' + name} disabled={fx.pending}
        onClick={() => mixer.resetEffect(deck)}>Off</button>
    </div>
    <input type="range" aria-label={name + ' Reverb amount'} aria-valuetext={fx.amount + '%'}
      min={0} max={100} value={fx.amount}
      onChange={event => {
        mixer.claimManualControl('volume', deck)
        mixer.setEffectAmount(deck, event.target.valueAsNumber)
      }} />
    {ready ? <>
      <span className="cs-palm-guide">{mixer.levelLocked ? 'Relax palm to resume' : palm + ' palm · ↑ More ↓ Less'}</span>
      <span className="cs-pinch-guide">Move pinch ↑ More ↓ Less</span>
    </> : <span>Slide right for more</span>}
  </section>
}

export default function CasaStudio({ mixer, vision, replay }: { mixer: Mixer; vision: Vision; replay: Replay }) {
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
      const scale = Math.min(w / 1340, h / 810)
      booth.current?.style.setProperty('--fit', String(scale))
      booth.current?.style.setProperty('--compact', String(Math.min(w / 810, h / 1690)))
      booth.current?.style.setProperty('--wide', String(Math.max(1780, w / scale * 1.24)))
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useEffect(() => {
    if (phase === 'moving') {
      const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 2300
      const timer = window.setTimeout(() => setPhase('mixing'), delay)
      return () => window.clearTimeout(timer)
    }
    if (mixing) booth.current?.querySelector<HTMLButtonElement>('.cs-camera')?.focus({ preventScroll: true })
  }, [phase, mixing])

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
      && b.sourceKind === 'demo' && !a.currentTime && !b.currentTime && mixer.crossfader === 0 && !looping) {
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
  return (
    <main className="casa" ref={booth} data-phase={phase} id="main-content">
      <title>Casa · Ultra Vision</title>
      <div className="cs-room" style={{ translate: drift + 'px 0' }}>
        <img src={room} alt="" fetchPriority="high" />
        <i style={{ opacity: (mixer.decks.a.audioLevel + mixer.decks.b.audioLevel) / 210 }} />
      </div>
      <Mirror ready={ready && !blocked} vision={vision} mixer={mixer} mixing={mixing} />
      {mixing && <ReverbControl mixer={mixer} ready={live && ready} />}
      <div className="cs-rig" inert={!mixing}>
        <div className="cs-table">
          <div className="cs-leg" /><div className="cs-leg" />
          <Console mixer={mixer} play={playDeck} onLoad={() => {
            setDemoFailed(false)
            setPausedPair(null)
            setDismissed(null)
          }} />
        </div>
        <HardwareLayer mixer={mixer} phase={phase} />
      </div>
      <nav aria-label="Studio" className="cs-nav">
        <a href="/classic" aria-label="Classic DJ Room" aria-disabled={recording || replay.busy} onClick={e => { if (recording || replay.busy) e.preventDefault() }}><ArrowLeft /><span>Classic</span></a>
        {mixing && <>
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
            vision.stop()
            pauseAll()
            setPhase('door')
          }}><RotateCcw /></button>
          <button aria-label="Studio help" title="Studio help" onClick={() => setHelpOpen(true)}><CircleHelp /></button>
        </>}
      </nav>
      {phase === 'door' && (
        <div className="cs-welcome">
          <h1>Casa</h1>
          <p>Mix by touch or with your hands on camera</p>
          <button onClick={() => {
            setPhase('moving')
            if (!mixer.decks.a.loaded && !mixer.decks.b.loaded && !mixer.demoLoading) void loadDemo()
          }}>Enter studio <ArrowRight /></button>
        </div>
      )}
      {phase === 'moving' && <button className="cs-skip" onClick={() => setPhase('mixing')}>Skip entrance</button>}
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
      {helpOpen && <StudioGuide swapped={swapped} close={() => setHelpOpen(false)} />}
    </main>
  )
}
