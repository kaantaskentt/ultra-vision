import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Power } from 'lucide-react'
import type { DeckId } from '../hooks/useDjMixer'
import type { DjEffect } from '../lib/djEffects'
import { effectiveDeckBpm } from '../lib/performanceWaveform'
import type { Mixer } from './Console'
import { clock, dialAngle } from './controls'
import { paintRoll, waveWindow } from './duoWave'
import { phraseStatus } from './trackDisplay'
import { Spectrum } from './TrackSections'

type Channel = { id: DeckId; mixer: Mixer }
const letters = ['A', 'B', 'C', 'D']
export type Cues = (number | undefined)[]
type Pads = Channel & { cues: Cues; update: (next: Cues) => void; play: (id: DeckId) => void }

export function HotPads({ id, mixer, cues, update, play }: Pads) {
  const deck = mixer.decks[id]
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return letters.map((letter, index) => {
    const time = cues[index]
    const name = 'Deck ' + id.toUpperCase() + ' hot cue ' + letter
    const set = (value?: number) => {
      const next = cues.slice()
      next[index] = value
      update(next)
    }
    return <button key={letter} data-saved={time != null} aria-label={name}
      disabled={!deck.duration || deck.loopPending || ['scheduled', 'fading'].includes(mixer.airMix.phase)}
      title={time == null ? 'Save current position' : 'Play from ' + clock(time) + ' · Hold, Shift-click or press Delete to clear'}
      onKeyDown={event => {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          set()
        }
      }}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        held.current = false
        if (event.button !== 0 || time == null) return
        event.currentTarget.setPointerCapture(event.pointerId)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => { held.current = true; set() }, 600)
      }}
      onPointerUp={() => window.clearTimeout(timer.current)}
      onLostPointerCapture={() => window.clearTimeout(timer.current)}
      onClick={event => {
        if (event.detail && held.current) return
        if (event.shiftKey) set()
        else if (time == null) set(mixer.getPlaybackTime(id))
        else {
          mixer.seek(id, time)
          if (!deck.playing) play(id)
        }
      }}>
      {letter}{time != null && <small>{clock(time)}</small>}
    </button>
  })
}

export function DuoScreen({ id, mixer, cues }: Channel & { cues: Cues }) {
  const deck = mixer.decks[id]
  const { name, bpm, duration, currentTime, overview, structure, playing, tempo } = deck
  const status = phraseStatus(deck)
  const canvas = useRef<HTMLCanvasElement>(null)
  const cursor = useRef<HTMLElement>(null)
  const getTime = mixer.getPlaybackTime
  const offset = deck.authoredBarOffsetSeconds ?? (deck.beatGridConfidence >= .65 ? deck.beats[0]?.timeSeconds : undefined)
  const parked = playing ? 0 : currentTime
  const drag = useRef<{ x: number; time: number; scale: number } | null>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    let frame = 0
    const tick = () => {
      const seconds = playing ? getTime(id) : parked
      paintRoll(ctx, { structure, overview, duration, bpm }, seconds, offset)
      if (cursor.current) cursor.current.style.left = Math.min(100, seconds * 100 / (duration || 1)) + '%'
      if (playing) frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [playing, parked, id, getTime, structure, overview, duration, bpm, offset])
  const shift = Math.max(0, duration - currentTime) / (1 + tempo / 100)
  const title = 'Deck ' + id.toUpperCase()
  return <section className={'cs-track duo-screen cs-' + id} aria-label={title + ' display'}>
    <header>
      <b>{id}</b><i aria-hidden="true" />
      <div><span title={name}>{name || 'Empty deck'}</span>
        <small>{clock(duration)} &nbsp; {tempo > 0 ? '+' : ''}{tempo.toFixed(1)}%</small>
      </div>
      <strong>{effectiveDeckBpm(deck)?.toFixed(1) ?? '–'} <small>BPM</small></strong>
    </header>
    <div className="duo-phase">
      <div>{structure?.sections.map(section => <i key={section.start} style={{left: section.start / structure.duration * 100 + '%'}} />)}</div>
      {status && <b title="Estimated from the track" data-drop={status.approaching}>
        {status.approaching ? 'Drop in ' + status.countdown : status.current.kind}
      </b>}
    </div>
    <canvas className="duo-roll" width="960" height="228" ref={canvas} aria-hidden="true" title="Drag to scrub"
      onPointerDown={event => {
        if (event.button !== 0 || !duration || deck.loopPending) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, time: getTime(id), scale: waveWindow(0, bpm).span / event.currentTarget.getBoundingClientRect().width }
      }}
      onPointerMove={event => {
        const start = drag.current
        if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        mixer.seek(id, start.time + (start.x - event.clientX) * start.scale)
      }}
      onLostPointerCapture={() => { drag.current = null }} />
    <div className="duo-time"><time>−{clock(Math.ceil(shift))}</time>
      {deck.beatLoop ? 'Loop' : clock(currentTime)}
    </div>
    <div className="duo-overview">
      {structure && <Spectrum map={structure} />}
      {duration > 0 && cues.map((cue, index) => cue != null &&
        <b key={index} data-slot={index} style={{ left: Math.min(97, cue / duration * 100) + '%' }}>{letters[index]}</b>)}
      <i ref={cursor} />
      <input type="range" aria-label={'Seek ' + title} min={0} step={.1} max={duration || 1} value={currentTime}
        aria-valuetext={clock(currentTime) + ' of ' + clock(duration)} disabled={!duration || deck.loopPending}
        onChange={event => mixer.seek(id, event.target.valueAsNumber)} />
    </div>
  </section>
}

export function ChannelFader({ id, mixer }: Channel) {
  const deck = mixer.decks[id]
  return <input className="duo-level" type="range" aria-label={'Deck ' + id.toUpperCase() + ' channel fader'}
    min={0} max={100} value={deck.volume} aria-valuetext={deck.volume + '%'}
    onPointerDown={() => mixer.claimManualControl('volume', id)}
    onChange={event => {
      mixer.claimManualControl('volume', id)
      mixer.setDeckVolume(id, event.target.valueAsNumber)
    }} />
}

const choices: DjEffect[] = ['echo', 'delay', 'reverb', 'flanger', 'phaser']
function StripDial({ label, value, text, max, change, disabled }: {
  label: string; value: number; text: string; max: number; change: (n: number) => void; disabled: boolean
}) {
  const grab = useRef({ x: 0, y: 0, value: 0 })
  return <div className="duo-dial" title={label + ' · Drag vertically or horizontally'}
    onPointerDown={event => {
      if (disabled || event.button !== 0) return
      event.currentTarget.querySelector('input')?.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
      grab.current = { x: event.clientX, y: event.clientY, value }
    }}
    onPointerMove={event => {
      if (disabled || !event.currentTarget.hasPointerCapture(event.pointerId)) return
      const { x, y, value: first } = grab.current
      const dx = event.clientX - x, dy = y - event.clientY
      const n = Math.round(first + (Math.abs(dx) > Math.abs(dy) ? dx : dy) * max / 130)
      change(Math.max(0, Math.min(max, n)))
    }}>
    <i style={{ transform: 'rotate(' + dialAngle(100 * value / max) + 'deg)' }} />
    <input type="range" min={0} max={max} value={value} aria-label={label} aria-valuetext={text}
      disabled={disabled} onChange={event => change(event.target.valueAsNumber)} />
  </div>
}

export function EffectsStrip({ mixer }: { mixer: Mixer }) {
  const id = mixer.activeDeck
  const fx = mixer.effects[id]
  const [staged, stage] = useState<Record<DeckId, DjEffect>>({ a: 'reverb', b: 'reverb' })
  const effect = fx.selected ?? staged[id]
  const index = choices.indexOf(effect)
  const disabled = !mixer.decks[id].loaded || fx.pending
  function choose(n: number) {
    const next = choices[(n + choices.length) % choices.length]
    if (next === effect || disabled) return
    stage(prev => ({ ...prev, [id]: next }))
    if (fx.selected) void mixer.toggleEffect(id, next)
  }
  return <section aria-label="Effects strip" className={'duo-strip cs-' + id}>
    <strong>FX <span>{id}</span></strong>
    <div className="duo-select">
      <button disabled={disabled} aria-label="Previous effect" onClick={() => choose(index - 1)}><ChevronLeft /></button>
      <b>{effect}</b>
      <button disabled={disabled} aria-label="Next effect" onClick={() => choose(index + 1)}><ChevronRight /></button>
    </div>
    <StripDial label="Effect selector" max={choices.length - 1} value={index} text={effect} disabled={disabled} change={choose} />
    <div className="duo-depth">Depth <span>{fx.amount}%</span></div>
    <StripDial label="Effect depth" value={fx.amount} max={100} text={fx.amount + '%'} disabled={disabled} change={n => {
      if (effect === 'reverb') mixer.claimManualControl('volume', id)
      mixer.setEffectAmount(id, n)
    }} />
    <small>On / Off</small>
    <button className="duo-power" aria-label={'Deck ' + id.toUpperCase() + ' ' + effect} aria-pressed={!!fx.selected}
      title={fx.selected ? 'Bypass ' + effect : 'Enable ' + effect} disabled={disabled}
      onClick={() => { stage(prev => ({ ...prev, [id]: effect })); void mixer.toggleEffect(id, effect) }}>
      <Power />
    </button>
  </section>
}
