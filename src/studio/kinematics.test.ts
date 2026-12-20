import { Euler, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { advanceDance, danceSource, measureHand, trackLabHand } from './kinematics'

const hand = { label: 'Right' }
const points = [
  { x: 0.5, y: 0.8, z: 0 },
  ...Array.from({ length: 20 }, (_, i) => ({
    x: 0.3 + Math.floor(i / 4) * 0.1,
    y: 0.6 - (i % 4) * 0.08,
    z: 0,
  })),
]

it('mirrors the wrist and curls only the bent finger', () => {
  const open = measureHand(points, hand, 1.3, 15)!
  expect(open.side).toBe(-1)
  expect(open.at).toBe(15)
  expect(open.bend[2]).toBeCloseTo(0)
  const bent = [...points]
  bent[8] = { ...points[8], y: 0.57 }
  const closed = measureHand(bent, { label: 'Left' }, 1.3, 20)!
  expect(closed.side).toBe(1)
  expect(closed.bend[1]).toBeGreaterThan(0.95)
  expect(closed.bend.slice(2)).toEqual(open.bend.slice(2))
  expect(
    measureHand(
      points.map((p) => ({ ...p, x: p.x + (p.y - 0.8) * 2 })),
      hand,
      1,
      0,
    )?.turn,
  ).toBeCloseTo(-Math.atan(2))
})

it('ignores missing, collapsed and non-finite camera input', () => {
  for (const sample of [points.slice(1), points.map(() => points[0]), points.map((p) => ({ ...p, z: NaN }))]) {
    expect(measureHand(sample, hand, 1, 0)).toBeNull()
  }
  expect(measureHand(points, hand, 0, 0)).toBeNull()
})

const a = {
  playing: true,
  volume: 82,
  bpm: 120,
  audioLevel: 60,
  beats: [{ timeSeconds: 0.3 }],
  authoredBarOffsetSeconds: null,
}
const b = { ...a, bpm: 128, authoredBarOffsetSeconds: 0.25 }
it('selects the audible beat grid and respects fader cuts, mute and pause', () => {
  expect(danceSource(a, b, -100)).toMatchObject({ id: 'a', bpm: 120, offset: 0.3 })
  expect(danceSource(a, b, 1)).toMatchObject({ id: 'b', bpm: 128, offset: 0.25 })
  expect(danceSource({ ...a, audioLevel: 30 }, b, -2).id).toBe('b')
  expect(danceSource(a, b, 0).power).toBeCloseTo(Math.hypot(60, 60) / 85)
  expect(danceSource({ ...a, playing: false }, b, -100).power).toBe(0)
  expect(danceSource(a, { ...b, volume: 0 }, 100).power).toBe(0)
  expect(danceSource({ ...a, beats: [] }, { ...b, playing: false }, 75).offset).toBe(0)
})

it('tracks tempo, eases across a seek and comes to rest at silence', () => {
  expect(advanceDance(0, 0.3, 120, 0.25, 0, 0.05, 1)).toBeCloseTo(0.1)
  expect(advanceDance(0, 0.305, 120, 0.25, 10, 0.05, 1)).toBeCloseTo(0.11)
  expect(advanceDance(0, 78.445, 120, 0.25, 0, 0.05, 1)).toBeLessThan(0.2)
  expect(advanceDance(7, 21, 120, 0, 0, 0.05, 0)).toBe(7)
  expect(advanceDance(7, 21, null, 0, 0, 0.05, 0.5)).toBeGreaterThan(7)
})

function rotatedHand(turn: number, tilt: number, side: number, aspect = 1, pitch = 0) {
  const rotation = new Euler(pitch, tilt, turn, 'ZXY')
  return points.map(p => {
    const v = new Vector3((.5 - p.x) * side, .8 - p.y, 0).applyEuler(rotation)
    return { x: .5 - v.x / aspect, y: .8 - v.y, z: -v.z / aspect }
  })
}

it('follows full circles and palm-to-back twists independently on either hand', () => {
  for (const side of [-1, 1]) {
    const label = side < 0 ? 'Right' : 'Left'
    for (let i = -24; i <= 24; i++) {
      const turn = i * Math.PI / 12, tilt = -2 * turn
      const sample = rotatedHand(turn, tilt, side, 16 / 9, .3)
      const pose = measureHand(sample, { label }, 16 / 9, i)!
      for (const [actual, wanted] of [[pose.turn, turn], [pose.tilt, tilt], [pose.pitch, .3]]) {
        expect(Math.cos(actual - wanted)).toBeCloseTo(1, 7)
      }
      expect(pose.spread[1]).toBeCloseTo(0)
      expect(pose.bend[2]).toBeCloseTo(0)
    }
  }
})

it('uses metric depth, follows the same wrist across label flips, and reacquires after loss', () => {
  const left = [{ categoryName: 'Left' }], right = [{ categoryName: 'Right' }]
  const first = trackLabHand({ landmarks: [points], handedness: [left] }, 1, 10, null)!
  const edge = rotatedHand(.2, Math.PI / 2, 1)
  const flat = edge.map(p => ({ ...p, z: 0 }))
  const other = points.map(p => ({ ...p, x: p.x + .35 }))
  const sample = { landmarks: [other, flat], worldLandmarks: [other, edge], handedness: [right, right] }
  expect(trackLabHand(sample, 0, 90, first)).toBeNull()
  const next = trackLabHand(sample, 1, 90, first)!
  expect(next.side).toBe(1)
  expect(next.tilt).toBeCloseTo(Math.PI / 2)
  expect(next.turn).toBeCloseTo(.2)
  expect(trackLabHand({ landmarks: [], handedness: [] }, 1, 130, next)).toBeNull()
  expect(trackLabHand(sample, 1, 700, next)?.side).toBe(-1)
  expect(trackLabHand({ landmarks: [points.map(() => points[0])], handedness: [right] }, 1, 900, next)).toBeNull()
})
