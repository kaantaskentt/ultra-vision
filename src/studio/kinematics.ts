import type { HandSummary } from '../lib/vision'
import { clamp } from '../lib/vision'

type Point = { x: number; y: number; z: number }
export type Pose = { turn: number; tilt: number; side: number; bend: number[]; spread: number[]; at: number }
export function measureHand(
  points: Point[],
  hand: Pick<HandSummary, 'label'>,
  aspect: number,
  at: number,
): Pose | null {
  if (
    points.length !== 21 ||
    !points.every((p) => Number.isFinite(p.x + p.y + p.z)) ||
    !Number.isFinite(aspect) ||
    !(aspect > 0)
  )
    return null
  const v = (a: number, b: number) => [
    (points[b].x - points[a].x) * aspect,
    points[b].y - points[a].y,
    (points[b].z - points[a].z) * aspect,
  ]
  const radians = (a: number, b: number, c: number) => {
    const u = v(a, b),
      w = v(b, c)
    return Math.acos(
      clamp(
        (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / Math.max(0.000001, Math.hypot(...u) * Math.hypot(...w)),
        -1,
        1,
      ),
    )
  }
  const width = v(17, 5)
  const axis = v(0, 9)
  if (Math.hypot(...axis) < 0.001 || Math.hypot(...width) < 0.001) return null
  const side = hand.label.toLowerCase() === 'right' ? -1 : 1
  const turn = Math.atan2(axis[0], -axis[1])
  const bend: number[] = [],
    spread: number[] = []
  for (const i of [1, 5, 9, 13, 17]) {
    const base = v(i, i + 1)
    const angle = Math.atan2(base[0], -base[1]) - turn
    spread.push(clamp(Math.atan2(Math.sin(angle), Math.cos(angle)) * side, -0.45, 0.45))
    bend.push(
      clamp(
        (radians(i, i + 1, i + 2) + radians(i + 1, i + 2, i + 3) + radians(0, i, i + 1) * 0.68 - 0.2) / 2.9,
        0,
        1,
      ),
    )
  }
  return {
    turn: clamp(turn, -0.78, 0.78),
    tilt: clamp(Math.atan2(width[2], Math.abs(width[0])) * side, -0.9, 0.9),
    side,
    bend,
    spread,
    at,
  }
}

// One beat clock follows the audible channel. Use source time because the
// HTML media clock already includes pitch/tempo adjustments.
type Channel = {
  playing: boolean
  audioLevel: number
  bpm: number | null
  volume: number
  authoredBarOffsetSeconds: number | null
  beats: readonly { timeSeconds: number }[]
}
export function danceSource(a: Channel, b: Channel, fader: number) {
  // The mixer analysers sit *after* channel volume and equal-power fade.
  const left = a.playing && a.volume && fader < 100 ? a.audioLevel : 0
  const right = b.playing && b.volume && fader > -100 ? b.audioLevel : 0
  // Prefer the fader near an even blend. A difference of 15 meter
  // points (~9 dB) lets a much louder channel keep the beat clock.
  const useA = left && right && Math.abs(left - right) < 15 ? fader <= 0 : left >= right
  const deck = useA ? a : b
  return {
    id: useA ? ('a' as const) : ('b' as const),
    power: clamp(Math.hypot(left, right) / 85, 0, 1),
    bpm: deck.bpm,
    offset: deck.authoredBarOffsetSeconds ?? deck.beats[0]?.timeSeconds ?? 0,
  }
}

// Interpolate to the nearest downstroke when changing the audible deck.
// Never jump a pose across a loop point, seek or tempo change.
export function advanceDance(
  phase: number,
  seconds: number,
  bpm: number | null,
  offset: number,
  tempo: number,
  elapsed: number,
  energy: number,
) {
  if (energy <= 0.015) return phase
  // During analysis or for unmetered tracks, sway with the output envelope.
  if (!bpm) return phase + elapsed * (0.6 + energy)
  const next = phase + (elapsed * bpm * (1 + tempo / 100)) / 60
  const delta = ((seconds - offset) * bpm) / 60 - next
  return next + (delta - Math.round(delta)) * Math.min(1, elapsed * 4)
}
