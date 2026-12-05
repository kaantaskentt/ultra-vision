import { useEffect, useMemo, useRef } from 'react'
import type { DeckId, DeckState } from '../hooks/useDjMixer'
import { effectiveDeckBpm, withDemoTempoGrid } from '../lib/performanceWaveform'

type PerformanceWaveformProps = {
  deckId: DeckId
  deck: DeckState
  onSeek: (time: number) => void
  onSetCue: () => void
  onToggleLoop: () => void
  getPlaybackTime?: () => number
}

const COLORS: Record<DeckId, { primary: string; soft: string }> = {
  a: { primary: '#62ddff', soft: 'rgba(98, 221, 255, 0.24)' },
  b: { primary: '#a978ff', soft: 'rgba(169, 120, 255, 0.24)' },
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`
}

function drawWaveform(
  canvas: HTMLCanvasElement,
  deckId: DeckId,
  deck: DeckState,
) {
  const rect = canvas.getBoundingClientRect()
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.max(1, Math.floor(rect.width * ratio))
  const height = Math.max(1, Math.floor(rect.height * ratio))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }

  const context = canvas.getContext('2d')
  if (!context) return
  context.clearRect(0, 0, width, height)
  if (
    typeof context.save !== 'function' ||
    typeof context.scale !== 'function' ||
    typeof context.beginPath !== 'function' ||
    typeof context.moveTo !== 'function' ||
    typeof context.lineTo !== 'function' ||
    typeof context.stroke !== 'function' ||
    typeof context.fillRect !== 'function' ||
    typeof context.restore !== 'function'
  ) return
  context.save()
  context.scale(ratio, ratio)

  const cssWidth = width / ratio
  const cssHeight = height / ratio
  const centerY = cssHeight / 2
  const colors = COLORS[deckId]
  const overview = deck.overview.length ? deck.overview : deck.waveform.map((value) => value / 100)

  if (deck.beatLoop && deck.duration > 0) {
    const { start, end } = deck.beatLoop
    context.fillStyle = '#68bddd35'
    context.fillRect(start / deck.duration * cssWidth, 0, (end - start) / deck.duration * cssWidth, cssHeight)
  }
  context.strokeStyle = 'rgba(158, 179, 207, 0.12)'
  context.lineWidth = 1
  for (let line = 1; line < 4; line += 1) {
    const y = (cssHeight * line) / 4
    context.beginPath()
    context.moveTo(0, y)
    context.lineTo(cssWidth, y)
    context.stroke()
  }

  if (deck.duration > 0 && deck.beats.length) {
    for (const beat of deck.beats) {
      const x = (beat.timeSeconds / deck.duration) * cssWidth
      context.strokeStyle = beat.isEstimatedBarStart
        ? 'rgba(228, 238, 255, 0.34)'
        : 'rgba(228, 238, 255, 0.12)'
      context.lineWidth = beat.isEstimatedBarStart ? 1.2 : 0.7
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, cssHeight)
      context.stroke()
    }
  }

  const progress = deck.duration > 0 ? Math.min(1, deck.currentTime / deck.duration) : 0
  const barWidth = Math.max(1, cssWidth / Math.max(overview.length, 1))
  overview.forEach((amplitude, index) => {
    const x = (index / Math.max(overview.length, 1)) * cssWidth
    const heightValue = Math.max(2, amplitude * (centerY - 7))
    context.fillStyle = index / Math.max(overview.length - 1, 1) <= progress
      ? colors.primary
      : colors.soft
    context.fillRect(x, centerY - heightValue, Math.max(1, barWidth * 0.72), heightValue * 2)
  })

  if (deck.cuePoint !== null && deck.duration > 0) {
    context.fillStyle = '#ffe5a4'
    context.fillRect(deck.cuePoint / deck.duration * cssWidth, 0, 2, cssHeight)
  }
  const playheadX = progress * cssWidth
  context.strokeStyle = '#f7fbff'
  context.shadowColor = colors.primary
  context.shadowBlur = 9
  context.lineWidth = 1.5
  context.beginPath()
  context.moveTo(playheadX, 0)
  context.lineTo(playheadX, cssHeight)
  context.stroke()
  context.restore()
}

export function PerformanceWaveform({ deckId, deck, onSeek, onSetCue, onToggleLoop, getPlaybackTime }: PerformanceWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const { beats, bars, sourceKind, bpm, duration, authoredBarOffsetSeconds } = deck
  const grid = useMemo(() => withDemoTempoGrid({ beats, bars, sourceKind, bpm, duration, authoredBarOffsetSeconds }), [beats, bars, sourceKind, bpm, duration, authoredBarOffsetSeconds])
  const displayDeck = { ...deck, beats: grid.beats, bars: grid.bars }
  const drawingRef = useRef({ deck: displayDeck, getPlaybackTime })
  drawingRef.current = { deck: displayDeck, getPlaybackTime }
  const displayBpm = effectiveDeckBpm(deck)
  const label = `Deck ${deckId.toUpperCase()}`

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let frame: number | null = null
    let lastDraw = -Infinity
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const draw = () => {
      const current = drawingRef.current
      drawWaveform(canvas, deckId, {
        ...current.deck,
        currentTime: current.getPlaybackTime?.() ?? current.deck.currentTime,
      })
    }
    const tick = (now: number) => {
      if (document.hidden) { frame = null; return }
      if (now - lastDraw >= (reducedMotion ? 100 : 1000 / 30)) {
        lastDraw = now
        draw()
      }
      frame = requestAnimationFrame(tick)
    }
    const visibilityChanged = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      if (!document.hidden && drawingRef.current.deck.playing) frame = requestAnimationFrame(tick)
    }
    draw()
    if (deck.playing) frame = requestAnimationFrame(tick)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw)
    observer?.observe(canvas)
    document.addEventListener('visibilitychange', visibilityChanged)
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      observer?.disconnect()
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [deckId, deck.playing, deck.overview, grid.beats, deck.duration])

  useEffect(() => {
    if (!deck.playing && canvasRef.current) drawWaveform(canvasRef.current, deckId, drawingRef.current.deck)
  }, [deck.cuePoint, deck.beatLoop, deck.currentTime, deck.playing, deckId])

  return (
    <section className={`uv-waveform uv-waveform-${deckId}`} aria-label={`${label} waveform`}>
      <div className="uv-waveform-meta">
        <span className="uv-deck-id">{deckId.toUpperCase()}</span>
        <div>
          <strong>{deck.loaded ? deck.name : `Deck ${deckId.toUpperCase()} is empty`}</strong>
          <span>
            {displayBpm
              ? `${displayBpm.toFixed(1)} BPM${Math.abs(deck.tempo) >= 0.05 ? ' · MATCHED' : ''}`
              : deck.bpmStatus}
          </span>
        </div>
        <div className="uv-waveform-signal">
          <meter aria-label={`${label} post-fader signal`} min={0} max={100} value={deck.audioLevel} />
          <time>{formatTime(deck.currentTime)} / {formatTime(deck.duration)}</time>
        </div>
        <div className="uv-deck-edit">
          <button type="button" onClick={onSetCue} disabled={!deck.loaded || !deck.duration}
            aria-label={`Set cue for ${label}`}
            title={deck.cuePoint === null ? 'Set cue at the playhead' : `Replace cue at ${formatTime(deck.cuePoint)}`}>
            Set cue
          </button>
          <button type="button" onClick={onToggleLoop} disabled={!deck.loaded || !deck.duration || deck.loopPending}
            aria-label={`4-beat loop for ${label}`} aria-pressed={Boolean(deck.beatLoop)}>
            {deck.loopPending ? 'Working…' : '4 beats'}
          </button>
        </div>
      </div>
      <div className="uv-waveform-canvas">
        <canvas ref={canvasRef} aria-hidden="true" />
        <input
          className="uv-waveform-seek"
          type="range"
          min={0}
          max={deck.duration || 1}
          step={0.05}
          value={Math.min(deck.currentTime, deck.duration || 1)}
          disabled={!deck.loaded || deck.duration <= 0}
          onChange={(event) => onSeek(Number(event.target.value))}
          aria-label={`Seek ${label}`}
          aria-valuetext={`${formatTime(deck.currentTime)} of ${formatTime(deck.duration)}`}
        />
      </div>
      {deck.loopMessage && <output className="uv-loop-message">{deck.loopMessage}</output>}
      <div className="uv-waveform-grid-note">
        {displayDeck.beats.length
          ? deck.sourceKind === 'demo'
            ? `Authored demo tempo grid · ${displayDeck.bars.length} bars`
            : `Estimated beat grid · ${displayDeck.bars.length} bars`
          : deck.loaded
            ? 'Analyzing track shape and beat grid…'
            : 'Load a track to reveal its waveform'}
      </div>
    </section>
  )
}
