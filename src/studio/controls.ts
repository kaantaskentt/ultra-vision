import { clamp } from '../lib/vision'

export const defaultCameraSize = 36
export function cameraScale(size: number) {
  return .58 + .42 * clamp(size, 0, 100) / 100
}

export function dialAngle(value: number) {
  return (clamp(value, 0, 100) - 50) * 2.7
}

export function dialAxis(dx: number, dy: number) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) return null
  return Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
}

export function jogSeconds(dx: number, width: number, bpm: number | null) {
  return dx / Math.max(1, width) * 240 / (bpm || 120)
}

export function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function dragDial(start: number, dx: number, dy: number, fine: boolean) {
  const distance = Math.abs(dx) >= Math.abs(dy) ? dx : -dy
  return Math.round(clamp(start + distance * (fine ? 0.2 : 0.75), 0, 100))
}

export function filterLabel(value: number) {
  if (value === 50) return 'Neutral'
  return (value < 50 ? 'LP ' : 'HP ') + Math.abs(value - 50) * 2 + '%'
}

// Bucket the track peaks once per load. Playback only moves the cursor.
export function scopePath(samples: number[]) {
  if (!samples.length) return ''
  const stride = Math.ceil(samples.length / 160)
  let path = ''
  for (let i = 0; i < samples.length; i += stride) {
    const peak = Math.max(...samples.slice(i, i + stride))
    const amp = Math.max(0.6, Math.sqrt(clamp(peak, 0, 1)) * 12)
    path += 'M' + (i * 320 / samples.length).toFixed(1) + ' 12v' + amp.toFixed(1) + 'v-' + (amp * 2).toFixed(1)
  }
  return path
}

type Channel = { playing: boolean; volume: number }

// Check routing, not the instantaneous meter. A quiet intro is still recordable.
export function mixReadiness(a: Channel, b: Channel, fader: number) {
  if (!a.playing && !b.playing) return 'paused'
  if ((a.playing && a.volume > 0 && fader < 100) ||
      (b.playing && b.volume > 0 && fader > -100)) return 'ready'
  if (a.playing && a.volume > 0) return 'fade-a'
  if (b.playing && b.volume > 0) return 'fade-b'
  return 'volume'
}

export function soloPosition(id: 'a' | 'b', position: number) {
  if (id === 'a' && position === 100) return -100
  if (id === 'b' && position === -100) return 100
  return position
}

// Audio element time is in source seconds. Sync already changes how quickly
// that clock runs, so applying the playback rate again would drift.
export function beatPosition(seconds: number, bpm: number | null, offset: number | undefined) {
  if (!bpm || offset === undefined || seconds < offset || !Number.isFinite(seconds + bpm + offset)) return null
  const beat = Math.floor((seconds - offset) * bpm / 60 + 1e-7)
  return { bar: Math.floor(beat / 4) + 1, step: beat % 4 + 1 }
}
