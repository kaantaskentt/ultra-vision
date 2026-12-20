import type { HandSummary } from '../lib/vision'
import { clamp } from '../lib/vision'

type Point = { x: number; y: number; z: number }
export type Pose = { turn: number; tilt: number; pitch: number; side: number; bend: number[]; spread: number[]; at: number }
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
  // Mirrored camera to Three.js: +X right, +Y up, +Z toward the viewer.
  const v = (a: number, b: number) => [
    (points[a].x - points[b].x) * aspect,
    points[a].y - points[b].y,
    (points[a].z - points[b].z) * aspect,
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
  // Undo screen rotation and forward bend before measuring twist about the
  // wrist. The signed knuckle span distinguishes a palm from its back.
  const turn = Math.atan2(-axis[0], axis[1])
  const pitch = Math.atan2(axis[2], Math.hypot(axis[0], axis[1]))
  const c = Math.cos(turn), s = Math.sin(turn)
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const unroll = ([x, y, z]: number[]) => {
    const up = y * c - x * s
    return [x * c + y * s, up * cp + z * sp, z * cp - up * sp]
  }
  const [across, , depth] = unroll(width)
  if (Math.hypot(across, depth) < Math.hypot(...width) * 0.1) return null
  const tilt = Math.atan2(-depth * side, across * side)
  const ct = Math.cos(tilt), st = Math.sin(tilt)
  const bend: number[] = [],
    spread: number[] = []
  for (const i of [1, 5, 9, 13, 17]) {
    const [x, y, z] = unroll(v(i, i + 1))
    spread.push(clamp(Math.atan2((z * st - x * ct) * side, y), -0.45, 0.45))
    bend.push(
      clamp(
        (radians(i, i + 1, i + 2) + radians(i + 1, i + 2, i + 3) + radians(0, i, i + 1) * 0.68 - 0.2) / 2.9,
        0,
        1,
      ),
    )
  }
  return {
    turn,
    pitch,
    tilt,
    side,
    bend,
    spread,
    at,
  }
}

type LabFrame = {
  landmarks: Point[][]
  worldLandmarks?: Point[][]
  handedness: { categoryName: string }[][]
}
export type LabPose = Pose & { wrist: Point }

export function trackLabHand(frame: LabFrame, aspect: number, at: number, previous: LabPose | null): LabPose | null {
  if (!Number.isFinite(aspect) || aspect <= 0) return null
  // The detector can swap labels edge-on. Follow the wrist through that turn
  // even if the middle knuckle moves rapidly or the detection order changes.
  let index = 0
  let distance = Infinity
  if (previous && at - previous.at < 350) {
    frame.landmarks.forEach(([wrist], i) => {
      if (!wrist) return
      const d = Math.hypot((wrist.x - previous.wrist.x) * aspect, wrist.y - previous.wrist.y)
      if (d < distance) {
        distance = d
        index = i
      }
    })
  }
  const points = frame.landmarks[index]
  if (!points?.[0] || !points[9]) return null
  let label = frame.handedness[index]?.[0]?.categoryName ?? 'Left'
  if (previous && distance < 0.18) label = previous.side < 0 ? 'Right' : 'Left'
  const world = frame.worldLandmarks?.[index]
  // Metric landmarks preserve knuckle depth when the palm turns sideways.
  const pose = (world && measureHand(world, { label }, 1, at)) ?? measureHand(points, { label }, aspect, at)
  if (!pose) return null
  const wrist = points[0]
  const dx = (points[9].x - wrist.x) * aspect, dy = wrist.y - points[9].y
  if (!Number.isFinite(dx + dy)) return null
  // Use the actual preview direction unless the hand points into the lens.
  if (Math.hypot(dx, dy) > 0.01) pose.turn = Math.atan2(dx, dy)
  return { ...pose, wrist }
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
