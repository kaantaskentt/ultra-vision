import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, Plus } from 'lucide-react'
import { DJ_NEUTRAL_VALUES, type DeckId, type DeckState, type PerformanceControl, type useDjMixer } from '../hooks/useDjMixer'
import { effectiveDeckBpm } from '../lib/performanceWaveform'
import { beatPosition, clock, dialAxis, jogSeconds, dialAngle, dragDial, filterLabel, scopePath } from './controls'

export type Mixer = ReturnType<typeof useDjMixer>
type ChannelProps = { id: DeckId; mixer: Mixer }
const channels = ['a', 'b'] as const
const effects = ['echo', 'delay', 'reverb', 'flanger'] as const

function Knob({ id, mixer, control }: ChannelProps & { control: PerformanceControl }) {
  const drag = useRef<{ x: number; y: number; value: number; axis: ReturnType<typeof dialAxis> } | null>(null)
  const [dragging, setDragging] = useState(false)
  const value = mixer.decks[id][control]
  const filter = control === 'filter'
  const label = filter ? filterLabel(value) : value + '%'
  function change(next: number) {
    mixer.claimManualControl(control, id)
    if (filter) mixer.setDeckFilter(id, next)
    else mixer.setDeckVolume(id, next)
  }
  return (
    <div className="cs-knob" data-dragging={dragging} data-grabbed={mixer.activeDeck === id && (filter ? mixer.filterHeld : mixer.volumeHeld && mixer.effects[id].selected !== 'reverb')}>
      <span>{control}</span>
      <div className="cs-dial"
        title="Drag up/down or sideways · Shift for fine control · Double-click to reset"
        onPointerDown={event => {
          if (event.button !== 0) return
          event.currentTarget.querySelector('input')?.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          setDragging(true)
          drag.current = { x: event.clientX, y: event.clientY, value, axis: null }
          mixer.claimManualControl(control, id)
        }}
        onPointerMove={event => {
          const start = drag.current
          if (start && event.currentTarget.hasPointerCapture(event.pointerId)) {
            const dx = event.clientX - start.x
            const dy = event.clientY - start.y
            start.axis ??= dialAxis(dx, dy)
            if (!start.axis) return
            if (filter) {
              const next = dragDial(start.value, start.axis === 'x' ? dx : 0, start.axis === 'y' ? dy : 0, event.shiftKey)
              if (next === 0 || next === 100) {
                start.value = next
                start.x = event.clientX
                start.y = event.clientY
              }
              change(next)
            } else {
              // Integrate pointer deltas to avoid sticking at the stops or jumping on Shift.
              const movement = start.axis === 'x' ? dx : -dy
              start.value = Math.max(0, Math.min(100, start.value + movement * (event.shiftKey ? 0.15 : 0.5)))
              start.x = event.clientX
              start.y = event.clientY
              change(Math.round(start.value))
            }
          }
        }}
        onLostPointerCapture={() => { drag.current = null; setDragging(false) }}
        onDoubleClick={() => change(DJ_NEUTRAL_VALUES[control])}
      >
        <input type="range" min={0} max={100} value={value}
          aria-label={'Deck ' + id.toUpperCase() + ' ' + control} aria-valuetext={label}
          onChange={event => change(event.target.valueAsNumber)}
          onKeyDown={event => {
            if (event.key === 'Enter') change(DJ_NEUTRAL_VALUES[control])
          }} />
        <i style={{ transform: 'rotate(' + dialAngle(value) + 'deg)' }} />
      </div>
      <b>{label}</b>
    </div>
  )
}

type Transport = { play: (id: DeckId) => void; onLoad: () => void }
function Deck({ id, mixer, play, onLoad }: ChannelProps & Transport) {
  const file = useRef<HTMLInputElement>(null)
  const deck = mixer.decks[id]
  const fx = mixer.effects[id]
  const bpm = effectiveDeckBpm(deck)
  const jog = useRef<{ x: number; time: number; width: number } | null>(null)
  const canJog = !deck.beatLoop && !deck.loopPending && !['scheduled', 'fading'].includes(mixer.airMix.phase)
  const name = 'Deck ' + id.toUpperCase()
  const other = mixer.decks[id === 'a' ? 'b' : 'a']
  const leader = mixer.bpmSyncMaster === id
  const synced = mixer.bpmSyncTarget === id
  const cut = deck.bassDb < 0
  return (
    <section aria-label={name} className={'cs-deck cs-' + id}>
      <div className="cs-deck-head">
        <button aria-label={'Control ' + name} aria-pressed={mixer.activeDeck === id}
          disabled={!deck.loaded} onClick={() => mixer.selectPerformanceDeck(id)}>{name}</button>
        <button aria-label={'Load audio on ' + name} disabled={mixer.demoLoading} onClick={() => file.current?.click()}>
          <Plus size={18} /> Load
        </button>
        <input hidden ref={file} type="file" accept="audio/*" aria-label={name + ' file'}
          onChange={async event => {
            const track = event.target.files?.[0]
            event.target.value = ''
            if (track && await mixer.loadFile(id, track)) {
              onLoad()
              mixer.selectPerformanceDeck(id)
            }
          }} />
      </div>
      <button className="cs-sync" aria-label={'Beat sync ' + name}
        data-leader={leader} aria-pressed={synced}
        title={leader ? 'Leading tempo' : synced ? 'Restore original tempos' : 'Match ' + name + ' to the other deck and align beats when both play'}
        disabled={leader || !canJog || !!other.beatLoop || other.loopPending || !bpm || !other.bpm}
        onClick={() => mixer.syncDeck(id)}>{leader ? 'Lead' : 'Sync'}</button>
      <button className="cs-bass" disabled={!deck.loaded} aria-pressed={cut}
        aria-label={(cut ? 'Restore bass on ' : 'Cut bass on ') + name}
        title={cut ? 'Restore bass · 0 dB' : 'Cut bass · −24 dB below 180 Hz'}
        onClick={() => mixer.setDeckBass(id, cut ? 0 : -24)}>
        Bass{cut && <small>{deck.bassDb} dB</small>}
      </button>
      <button className="cs-jog" title="Tap to select · Slide sideways to seek · Arrow keys move one beat"
        onPointerDown={event => {
          if (event.button !== 0 || !canJog) return
          event.currentTarget.setPointerCapture(event.pointerId)
          jog.current = { x: event.clientX, time: mixer.getPlaybackTime(id), width: event.currentTarget.getBoundingClientRect().width }
        }}
        onPointerMove={event => {
          const start = jog.current
          if (!start || !canJog || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          const dx = event.clientX - start.x
          if (Math.abs(dx) >= 4) mixer.seek(id, start.time + jogSeconds(dx, start.width, deck.bpm))
        }}
        onLostPointerCapture={() => { jog.current = null }}
        onKeyDown={event => {
          if (canJog && ['ArrowRight', 'ArrowLeft'].includes(event.key)) {
            event.preventDefault()
            mixer.seek(id, mixer.getPlaybackTime(id) + (event.key === 'ArrowRight' ? 60 : -60) / (deck.bpm || 120))
          }
        }} aria-label={'Select ' + name + ' for hand control'}
        disabled={!deck.loaded} onClick={() => mixer.selectPerformanceDeck(id)} aria-pressed={mixer.activeDeck === id}>
        <span className="cs-vinyl">
          <i className="cs-rotation" style={{ animationDuration: 240 / (bpm || 120) + 's', animationPlayState: deck.playing ? 'running' : 'paused' }} />
          <span><strong>{bpm ? Math.round(bpm) : '–'}</strong>BPM</span>
        </span>
      </button>
      <div className="cs-transport">
        <button disabled={!deck.loaded} aria-label={'Cue ' + name} onClick={() => mixer.cueDeck(id)}>Cue</button>
        {fx.selected && <button className="cs-reset-pad" aria-label={'Reset ' + name + ' FX'} disabled={fx.pending}
          onClick={() => mixer.resetEffect(id)}>Reset FX</button>}
        <button disabled={!deck.loaded} aria-label={(deck.playing ? 'Pause ' : 'Play ') + name}
          aria-pressed={deck.playing} onClick={() => play(id)}>
          {deck.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
      </div>
      <div className="cs-pads">
        {effects.map(effect => (
          <button key={effect} aria-label={name + ' ' + effect} disabled={!deck.loaded || fx.pending}
            aria-pressed={fx.selected === effect} onClick={() => {
              if (effect === 'reverb' && fx.selected !== effect) mixer.selectPerformanceDeck(id)
              void mixer.toggleEffect(id, effect)
            }}>{effect === 'reverb' && fx.selected === effect ? 'Rev ' + fx.amount + '%' : effect}</button>
        ))}
      </div>
    </section>
  )
}

function BeatCount({ deck, id, time }: { deck: DeckState; id: DeckId; time: Mixer['getPlaybackTime'] }) {
  const meter = useRef<HTMLElement>(null)
  const offset = deck.authoredBarOffsetSeconds ?? (deck.beatGridConfidence >= .65 ? deck.beats[0]?.timeSeconds : undefined)
  const bpm = deck.bpm
  useEffect(() => {
    const el = meter.current
    if (!el) return
    let frame = 0
    const tick = () => {
      const position = beatPosition(time(id), bpm, offset)
      const step = String(position?.step ?? 0)
      if (el.dataset.step !== step) el.dataset.step = step
      const bar = position ? String(position.bar) : '–'
      if (el.firstElementChild!.textContent !== bar) el.firstElementChild!.textContent = bar
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [id, time, bpm, offset, deck.playing])
  if (!deck.playing || offset === undefined || !bpm) return null
  return <b ref={meter} className="cs-beat" aria-hidden="true" title="Bar and beat · estimates for imported tracks">
    <em /><i /><i /><i /><i />
  </b>
}

function Scope({ deck, id, seek, time }: { deck: DeckState; id: DeckId; seek: Mixer['seek']; time: Mixer['getPlaybackTime'] }) {
  const path = useMemo(() => scopePath(deck.overview), [deck.overview])
  const progress = deck.duration ? deck.currentTime / deck.duration : 0
  return (
    <label className={'cs-track cs-' + id}>
      <time>{clock(deck.currentTime)}</time>
      <BeatCount deck={deck} id={id} time={time} />
      <span>{id.toUpperCase()} &nbsp; {deck.loaded ? deck.name : 'Empty'}</span>
      <svg viewBox="0 0 320 24" preserveAspectRatio="none" aria-hidden="true">
        <path stroke="currentColor" strokeWidth="1.65" d={path} fill="none" />
        <rect x={0} width={progress * 318} height={24} fill="#000" opacity=".45" />
        {deck.cuePoint !== null && deck.duration > 0 && <path d={'M' + deck.cuePoint / deck.duration * 318 + ' 0l4 6h-8z'} fill="#81ff93" />}
        <rect x={progress * 318} width={3} height={24} fill="white" />
      </svg>
      <input type="range" aria-label={'Seek Deck ' + id.toUpperCase()} min={0}
        max={deck.duration || 1} step={0.1} value={deck.currentTime} disabled={!deck.duration}
        onChange={event => seek(id, event.target.valueAsNumber)} />
    </label>
  )
}

export default function Console({ mixer, play, onLoad }: { mixer: Mixer } & Transport) {
  const parked = mixer.crossfader === -100 && mixer.decks.b.playing ? 'B'
    : mixer.crossfader === 100 && mixer.decks.a.playing ? 'A' : null
  const canCenter = parked && !['scheduled', 'fading'].includes(mixer.airMix.phase)
  return (
    <div className="cs-unit">
      <div className="cs-front" aria-hidden="true"><span />Ultra Vision<span /></div>
      <div className="cs-bolts" aria-hidden="true" />
      {channels.map(id => <Deck key={id} id={id} mixer={mixer} play={play} onLoad={onLoad} />)}
      <div className="cs-channel-strip">
        {channels.map(id => (
          <div className={'cs-channel cs-' + id} key={id} data-selected={mixer.activeDeck === id}>
            <Knob id={id} mixer={mixer} control="filter" />
            <Knob id={id} mixer={mixer} control="volume" />
          </div>
        ))}
        <div className="cs-meters" aria-hidden="true">
          {channels.map(id => <span key={id}><i style={{ height: mixer.decks[id].audioLevel + '%' }} /></span>)}
        </div>
        <div className="cs-fader">
          <input type="range" aria-label="Crossfader" min={-100} max={100} value={mixer.crossfader}
            onPointerDown={() => mixer.claimManualControl('crossfader')}
            onDoubleClick={() => { mixer.claimManualControl('crossfader'); mixer.setCrossfader(0) }}
            onChange={event => {
              mixer.claimManualControl('crossfader')
              mixer.setCrossfader(event.target.valueAsNumber)
            }} />
          <span>A</span>
          {canCenter ? <button type="button" className="cs-center" aria-label="Center crossfader"
            onClick={() => { mixer.claimManualControl('crossfader'); mixer.setCrossfader(0) }}>
            Hear {parked} · Center
          </button> : 'Crossfader'}
          <span>B</span>
        </div>
      </div>
      <div className="cs-display">
        {channels.map(id => <Scope key={id} deck={mixer.decks[id]} id={id} seek={mixer.seek} time={mixer.getPlaybackTime} />)}
      </div>
    </div>
  )
}
