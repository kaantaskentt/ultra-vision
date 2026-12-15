import { describe, expect, it } from 'vitest'
import type { HandSummary } from '../lib/vision'
import { trackReverb, type ReverbPose } from './reverbGesture'

function sample(gap = 1, y = 0.45, index = true, reach = 1.35): HandSummary {
  return {
    id: 'h', label: 'Right', count: +index,
    raised: { thumb: false, index, middle: false, ring: false, pinky: false },
    x: 0.3, y: 0.6, pointerX: 0.3, pointerY: y, wristAngle: 0, pinch: { gap, y, reach },
  }
}
const point = sample()
const pinch = sample(0.15, 0.6, false)
function step(prev: ReverbPose | null, t: number, left: HandSummary | null, right: HandSummary | null = null) {
  return trackReverb(prev, { left, right }, t, 35)
}
const ready = step(null, 0, point)
const held = step(ready, 140, pinch)

describe('studio reverb pickup', () => {
  it('requires a distinct point before a pinch, with either hand, and never fires on dwell', () => {
    expect(step(null, 0, pinch)).toBeNull()
    expect(step(ready, 30, pinch)).toBeNull()
    expect(step(ready, 150, point, point)).toBeNull()
    expect(step(ready, 150, null, pinch)).toBeNull()
    expect(step(ready, 150, sample(0.1, 0.5, false, 0.72))).toBeNull()
    expect(step(ready, 150, sample(1, -0.1))).toBeNull()
    let pose = step(null, 0, null, point)
    for (let t = 100; t < 2000; t += 100) pose = step(pose, t, null, point)
    expect(pose?.grab).toBeNull()
    expect(step(pose, 2000, null, pinch)?.slot).toBe('right')
  })
  it('allows bending into the pinch and anchors the amount after contact', () => {
    const bent = step(ready, 100, sample(.32, .5, false))
    expect(step(bent, 150, pinch)).toEqual(held && { ...held, at: 150 })
    expect(held?.grab).toEqual({ y: .6, amount: 35 })
    expect(step(held, 200, sample(.31, .59, false))?.amount).toBe(35)
    expect(step(held, 200, sample(.25, .45))?.amount).toBe(74)
    expect(step(held, 200, sample(.2, .1))?.amount).toBe(100)
    expect(step(held, 200, sample(.2, .8))?.amount).toBe(0)
  })
  it('keeps a visible target ready across a slow frame only for the same steady hand', () => {
    const aimed = step(ready, 120, point)
    expect(step(aimed, 760, pinch)?.grab).toEqual({ y: .6, amount: 35 })
    expect(step(aimed, 760, { ...pinch, x: .6 })).toBeNull()
    expect(step(aimed, 900, pinch)).toBeNull()
    expect(step(step(aimed, 160, null), 210, pinch)).toBeNull()
    expect(step(ready, 600, pinch)).toBeNull()
  })
  it('releases on separation, tracking loss, ambiguous or stale input and never resumes a lost pinch', () => {
    expect(step(held, 200, sample(.5, .6, false))).toBeNull()
    expect(step(held, 200, point)?.grab).toBeNull()
    expect(step(held, 200, null)).toBeNull()
    expect(step(held, 200, pinch, point)).toBeNull()
    expect(step(held, 500, pinch)).toBeNull()
    expect(step(ready, 260, pinch)?.grab).toEqual({ y: .6, amount: 35 })
    expect(step(step(ready, 220, sample(.31, .5, false)), 340, pinch)).toBeNull()
    expect(step(held, 200, sample(NaN))).toBeNull()
  })
})
