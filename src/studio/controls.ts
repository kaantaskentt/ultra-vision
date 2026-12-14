import { clamp } from '../lib/vision'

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
