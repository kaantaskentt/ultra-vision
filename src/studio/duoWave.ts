import type { DeckState } from '../hooks/useDjMixer'

export function waveWindow(time: number, bpm: number | null, offset?: number) {
  const beat = bpm && bpm > 0 ? 60 / bpm : null
  const span = beat ? beat * 16 : 8
  const start = time - span * .25
  const grid = []
  if (beat && offset != null) {
    const first = Math.max(0, Math.ceil((start - offset) / beat))
    for (let i = first; i <= first + 16; i++) {
      const seconds = offset + i * beat
      if (seconds > start + span) break
      grid.push({ seconds, x: (seconds - start) / span, bar: i % 4 ? null : 1 + i / 4 })
    }
  }
  return { start, span, grid }
}

type AudioData = Pick<DeckState, 'structure' | 'overview' | 'duration' | 'bpm'>

export function paintRoll(ctx: CanvasRenderingContext2D, audio: AudioData, time: number, offset?: number) {
  const { structure, overview, duration, bpm } = audio
  const { width: w, height: h } = ctx.canvas
  const { start, span, grid } = waveWindow(time, bpm, offset)
  const center = h * .47
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#384152'
  ctx.fillRect(0, center, w, 1)
  ctx.font = 'bold 23px Arial'
  ctx.textAlign = 'center'
  for (const { seconds, x, bar } of grid) {
    if (seconds > duration) break
    ctx.fillStyle = bar ? '#ff633e' : '#8a91a1'
    ctx.fillRect(x * w, 5, bar ? 3 : 2, bar ? 20 : 12)
    ctx.fillRect(x * w, h - 35, 2, 9)
    if (bar) {
      ctx.fillStyle = '#d9dfeb'
      ctx.fillText(String(bar), x * w, h - 3)
      ctx.fillStyle = '#ffffff24'
      ctx.fillRect(x * w, 25, 2, h - 60)
    }
  }
  const detail = structure?.detail
  const n = detail ? detail.length / 3 : overview.length
  if (n && duration) {
    const step = (structure?.duration ?? duration) / n
    const left = Math.max(0, Math.floor(start / step) - 1)
    const right = Math.min(n, Math.ceil((start + span) / step) + 1)
    // Draw the full wave, then recolor the played part under a clip.
    const layers = [new Path2D(), new Path2D(), new Path2D()]
    for (let i = left; i < right; i++) {
      const x = ((i + .5) * step - start) * w / span
      const low = detail ? detail[i * 3] / 255 : overview[i]
      const mid = detail ? detail[i * 3 + 1] / 255 : 0
      const high = detail ? detail[i * 3 + 2] / 255 : 0
      const heights = [low * .68 + mid * .22 + high * .1, mid * .36 + high * .12, high * .16]
      layers.forEach((path, k) => {
        if (i === left) path.moveTo(x, 0)
        path.lineTo(x, heights[k] * h * .38)
      })
    }
    layers.forEach(p => p.lineTo(((right - .5) * step - start) * w / span, 0))
    const draw = (colors: string[]) => {
      layers.forEach((path, i) => {
        if (!detail && i > 0) return
        ctx.fillStyle = colors[i]
        ctx.fill(path)
      })
    }
    ctx.save()
    ctx.translate(0, center)
    for (let side = 0; side < 2; side++) {
      draw(['#137bff', '#ffa42c', '#fff5cf'])
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, w / 4, h)
      ctx.clip()
      draw(['#e69529', '#ffd596', '#fffef4'])
      ctx.restore()
      ctx.scale(1, -1)
    }
    ctx.restore()
  }
  ctx.fillStyle = '#fffcf5'
  ctx.fillRect(w / 4 - 2, 0, 4, h - 16)
  ctx.beginPath()
  ctx.moveTo(w / 4, h - 27)
  ctx.lineTo(w / 4 - 11, h - 7)
  ctx.lineTo(w / 4 + 11, h - 7)
  ctx.fillStyle = '#ff9e32'
  ctx.fill()
}
