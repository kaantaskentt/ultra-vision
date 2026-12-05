import { describe, expect, it } from 'vitest'
import { alignedBeatTime } from './beatAlignment'
import { matchedTempoPercent } from '../hooks/useDjMixer'

describe('beat clock alignment', () => {
  it('aligns a half-beat source phase to the nearest target beat without jumping to the intro', () => {
    expect(alignedBeatTime({ time: 10.25, bpm: 120, offset: 0 }, { time: 41, bpm: 120, offset: 0 }, 180)).toBe(41.25)
  })
  it('respects different authored offsets and tempos', () => {
    const time = alignedBeatTime({ time: 10.35, bpm: 120, offset: .1 }, { time: 21, bpm: 126, offset: .2 }, 180)!
    const phase = ((time - .2) * 126 / 60) % 1
    expect(phase).toBeCloseTo(.5, 10)
    expect(Math.abs(time - 21)).toBeLessThan(60 / 126 / 2)
  })
  it('refuses invalid clocks and alignment outside a track', () => {
    expect(alignedBeatTime({ time: NaN, bpm: 120, offset: 0 }, { time: 1, bpm: 120, offset: 0 }, 180)).toBeNull()
    expect(alignedBeatTime({ time: .25, bpm: 0, offset: 0 }, { time: 1, bpm: 120, offset: 0 }, 180)).toBeNull()
    expect(alignedBeatTime({ time: .4, bpm: 120, offset: 0 }, { time: 0, bpm: 120, offset: 0 }, .2)).toBeNull()
  })
  it('uses the nearest valid beat at the intro and outro instead of rejecting an out-of-bounds candidate', () => {
    expect(alignedBeatTime({ time: .4, bpm: 120, offset: 0 }, { time: 0, bpm: 120, offset: 0 }, 20)).toBeCloseTo(.4)
    expect(alignedBeatTime({ time: 0, bpm: 120, offset: 0 }, { time: 1.99, bpm: 120, offset: 0 }, 2)).toBeCloseTo(1.5)
  })
  it('keeps tempo rounding from accumulating drift during a ten-minute mix', () => {
    const tempo = matchedTempoPercent(126, 120)!
    const beatsAfterTenMinutes = (126 * (1 + tempo / 100)) * 10
    expect(beatsAfterTenMinutes).toBeCloseTo(1200, 10)
  })
})
