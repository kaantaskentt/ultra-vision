import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Camera, CameraOff, CircleHelp, Circle, Square, Library, RotateCcw, ScanFace, X } from 'lucide-react'
import type { useVisionRuntime } from '../hooks/useVisionRuntime'
import Console, { type Mixer } from './Console'
import { HardwareLayer } from './HardwareLayer'
import room from './casa.webp'
import { isPointingHand } from '../lib/vision'
import { PointEffects } from './PointEffects'
import { MixTools } from './MixTools'
import { Takes } from './Takes'
import { useTakes, type Replay } from './useTakes'
import { clock, filterLabel } from './controls'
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
  const count = vision.analysis.hands.filter(hand => hand.count >= 3).length
  const holding = ready && mixer.gestureEngaged
  const pointers = ready ? vision.analysis.hands.filter(isPointingHand) : []
  const pointing = pointers.length === 1 && deck.loaded
  const swapped = mixer.performanceHandsSwapped
  const level = (swapped ? 'R' : 'L') + ' ↕ ' + deck.volume + '%'
  const tone = (swapped ? 'L' : 'R') + ' ↻ ' + filterLabel(deck.filter)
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
          <strong>{vision.status === 'loading' ? 'Starting camera…' : 'Your camera'}</strong>
          {vision.status !== 'loading' && <b><Camera aria-hidden="true" />{vision.status === 'error' ? 'Retry camera' : 'Start camera'}</b>}
        </button>
      )}
      {live && ready && deck.loaded && <PointEffects key={mixer.activeDeck} pointer={pointing ? pointers[0] : null} aspect={aspect} mixer={mixer} />}
      {live && ready && mixer.volumeHeld && <div className="cs-level" aria-hidden="true"><div style={{ height: deck.volume + '%' }} /></div>}
      {live && <div className="cs-coach" data-active={holding || (!ready && count > 0)}>
        <span><i />Deck {mixer.activeDeck.toUpperCase()} · {pointing ? 'Hold for FX' : holding ? 'Engaged' : ready ? 'Open palm' : count ? count === 1 ? 'One palm found' : 'Both palms found' : 'Raise one or both palms'}</span>
        <small data-held={holding}>
          {holding ? [mixer.volumeHeld && level, mixer.filterHeld && tone].filter(Boolean).join(' · ') :
            pointing ? mixer.effects[mixer.activeDeck].selected ?? 'FX off' : ready ? 'Point for FX' : (swapped ? 'R' : 'L') + ' ↕ Volume · ' + (swapped ? 'L' : 'R') + ' ↻ Filter'}
        </small>
      </div>}
    </div>
  )
}

export default function CasaStudio({ mixer, vision, replay }: { mixer: Mixer; vision: Vision; replay: Replay }) {
  const library = useTakes(replay)
  const recording = replay.status === 'recording'
  const [tools, setTools] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [follow, setFollow] = useState(true)
  const [preparing, setPreparing] = useState(false)
  const blocked = tools || helpOpen || Boolean(library.selected)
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
  const help = useRef<HTMLDialogElement>(null)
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
  const active = mixer.decks[mixer.activeDeck]
  const playing = mixer.decks.a.playing || mixer.decks.b.playing
  const swapped = mixer.performanceHandsSwapped
  function pauseAll() {
    if (blending) mixer.claimManualControl('crossfader')
    for (const id of ['a', 'b'] as const) {
      if (mixer.decks[id].playing) void mixer.togglePlayback(id)
    }
  }
  return (
    <main className="casa" ref={booth} data-phase={phase} id="main-content">
      <title>Casa · Fixed demo · Ultra Vision</title>
      <div className="cs-room" style={{ translate: drift + 'px 0' }}>
        <img src={room} alt="" fetchPriority="high" />
        <i style={{ opacity: (mixer.decks.a.audioLevel + mixer.decks.b.audioLevel) / 210 }} />
      </div>
      <Mirror ready={ready && !blocked} vision={vision} mixer={mixer} mixing={mixing} />
      <div className="cs-rig" inert={!mixing}>
        <div className="cs-table">
          <div className="cs-leg" /><div className="cs-leg" />
          <Console mixer={mixer} />
        </div>
        <HardwareLayer mixer={mixer} phase={phase} />
      </div>
      <nav aria-label="Studio" className="cs-nav">
        <a href="/" aria-label="DJ Room"><ArrowLeft /><span>DJ Room</span></a>
        {mixing && <>
          <button className="cs-record" aria-label={recording ? 'Stop recording' : 'Record mix'} data-recording={recording}
            title={library.takes.length === 3 ? 'Open takes to free a slot' : 'Record master audio · up to 3 minutes'}
            disabled={replay.busy || (!recording && (!playing || library.takes.length >= 3))}
            onClick={() => recording ? replay.stop() : void replay.start()}>
            {recording ? <><Square fill="currentColor" /><RecordTime /></> : <><Circle fill="currentColor" /><span>Record</span></>}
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
          <button aria-label="Studio help" title="Studio help" onClick={() => { setHelpOpen(true); help.current?.showModal() }}><CircleHelp /></button>
        </>}
      </nav>
      {phase === 'door' && (
        <div className="cs-welcome">
          <h1>Casa</h1>
          <button onClick={() => {
            setPhase('moving')
            if (!mixer.decks.a.loaded && !mixer.decks.b.loaded && !mixer.demoLoading) void loadDemo()
          }}>Enter studio <ArrowRight /></button>
        </div>
      )}
      {phase === 'moving' && <button className="cs-skip" onClick={() => setPhase('mixing')}>Skip entrance</button>}
      {mixing && (
        <div className="cs-guide">
          {replay.error && <p role="alert">{replay.error.message}</p>}
          {blend === 'error' && <p role="alert">{mixer.airMix.copy} <button onClick={() => mixer.cancelAirMix()}>Dismiss</button></p>}
          {vision.status === 'error' && <p role="alert">{vision.message}</p>}
          {error && <p role="alert">{error} Try loading another track.</p>}
          {demoFailed ? <button onClick={() => void loadDemo()}>Demo unavailable · Retry</button>
            : mixer.demoLoading ? <output>Loading demo tracks…</output>
            : <>
              <button disabled={!active.loaded && !playing} onClick={() => {
                if (playing) {
                  pauseAll()
                } else if (mixer.activeDeck === 'a' && !mixer.performanceAudioReady && a.sourceKind === 'demo'
                  && b.sourceKind === 'demo' && !a.currentTime && !b.currentTime && mixer.crossfader === 0 && !looping) {
                  void mixer.startPerformance()
                } else void mixer.togglePlayback(mixer.activeDeck)
              }}>{playing ? 'Pause all' : 'Play ' + (active.sourceKind === 'demo' ? 'demo' : 'track')}</button>
              <button className="cs-blend" disabled={preparing || !playing || looping || !a.loaded || !b.loaded}
                aria-label={blending ? 'Cancel blend' : 'Blend to ' + destination}
                onClick={() => void startBlend()}>
                {preparing ? 'Preparing…' : blending ? blend === 'scheduled' ? 'Cancel · Next bar' :
                  'Cancel · ' + Math.round(mixer.airMix.progress * 100) + '%' : looping ? 'Loop on' : 'Blend → ' + destination}
              </button>
              <button className="cs-secondary" disabled={blending || preparing} onClick={() => setTools(true)}>Mix tools</button>
              <span className="cs-tips">{blending ? 'Grab the fader to take over' :
                blend === 'complete' && !handled.current && follow && gestureEngaged ? 'Close hands to switch decks' :
                playing && ((mixer.crossfader === -100 && b.playing) || (mixer.crossfader === 100 && a.playing))
                  ? 'Move the fader to hear ' + (mixer.crossfader === -100 ? 'B' : 'A') :
                live ? (swapped ? 'Right' : 'Left') + ' ↑↓ volume · ' + (swapped ? 'Left' : 'Right') + ' ↻ filter' :
                playing ? 'Drag a dial or slide a platter' : 'Play a track to start mixing'}</span>
            </>}
        </div>
      )}
      {tools && <MixTools mixer={mixer} close={() => setTools(false)} follow={follow} onFollow={setFollow} />}
      <Takes library={library} solo={mixer.setPreviewSolo} />
      <dialog onClose={() => setHelpOpen(false)} ref={help} className="cs-help" aria-labelledby="cs-help-title">
        <button aria-label="Close help" onClick={() => help.current?.close()}><X /></button>
        <h2 id="cs-help-title">Playing in Casa</h2>
        <p>Press Play demo or load your own audio. Tap a platter to choose the deck your hands control. Press the triangle on either deck to play it.</p>
        <p>Choose Start camera on the screen between the speakers to see yourself. Hold one or both open palms steady until the green confirmation. Your camera and audio stay in this tab. Open your {swapped ? 'left' : 'right'} palm toward the camera, then turn your wrist left or right like a dial. Close it to ease the filter back to neutral.</p>
        <p>Raise or lower your open {swapped ? 'right' : 'left'} hand for volume. Close it to hold. If the controls feel reversed, use Swap hands in Mix tools.</p>
        <p>For FX, point one index finger at the camera. Hold your fingertip over Delay, Reverb or Off for about 0.7 seconds. This controls the highlighted deck. Mix tools has all five effects and a depth slider.</p>
        <p>Drag any knob or use arrow keys. Double-click or press Enter on a knob to reset. Tap a waveform to seek, slide a platter to jog or tap a pad to toggle its effect.</p>
        <p>Blend starts the incoming track. Grab the fader to finish by hand. Cancel restores your starting mix. Release your hands to follow the new deck.</p>
        <p>Use Mix tools for cues, four-beat loops and tempo. Record saves up to three minutes of master audio per take in this tab.</p>
      </dialog>
    </main>
  )
}
