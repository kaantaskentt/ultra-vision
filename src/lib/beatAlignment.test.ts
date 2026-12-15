import { describe, expect, it, vi } from 'vitest'
import { alignedBeatTime, settleBeatStart } from './beatAlignment'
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

it('trims a stable seek delay briefly and hands the clock back immediately on a jog', () => {
  vi.useFakeTimers()
  try {
    const grid = { bpm: 120, authoredBarOffsetSeconds: 0, beats: [] }
    const audio = (time: number) => Object.assign(new EventTarget(), {
      currentTime: time, duration: 180, paused: false, seeking: false, playbackRate: 1,
    }) as HTMLAudioElement
    const lead = audio(10.024)
    const target = audio(2)
    const cancel = settleBeatStart(lead, target, grid, grid)
    vi.advanceTimersByTime(400)
    expect(target.playbackRate).toBeCloseTo(1.02)
    expect(lead.playbackRate).toBe(1)
    vi.advanceTimersByTime(1300)
    expect(target.playbackRate).toBe(1)
    cancel()
    settleBeatStart(lead, target, grid, grid)
    vi.advanceTimersByTime(400)
    target.dispatchEvent(new Event('seeking'))
    expect(target.playbackRate).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    target.currentTime = 2.23
    settleBeatStart(lead, target, grid, grid)
    vi.advanceTimersByTime(400)
    expect(target.playbackRate).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

it('offers a retry for a late decoder without seeking again, and cancels the check on a manual jog', () => {
  vi.useFakeTimers()
  try {
    const grid = { bpm: 120, authoredBarOffsetSeconds: 0, beats: [] }
    const audio = (time: number) => Object.assign(new EventTarget(), {
      currentTime: time, duration: 180, paused: false, seeking: false, playbackRate: 1,
    }) as HTMLAudioElement
    const lead = audio(10)
    const target = audio(2)
    const checked = vi.fn()
    settleBeatStart(lead, target, grid, grid, checked)
    vi.advanceTimersByTime(500)
    target.currentTime = 1.9
    vi.advanceTimersByTime(1100)
    expect(checked).toHaveBeenCalledWith(true)
    expect(target.currentTime).toBe(1.9)
    expect(target.playbackRate).toBe(1)
    target.currentTime = 2
    settleBeatStart(lead, target, grid, grid, checked)
    vi.advanceTimersByTime(1500)
    expect(checked).toHaveBeenLastCalledWith(false)
    settleBeatStart(lead, target, grid, grid, checked)
    vi.advanceTimersByTime(600)
    target.dispatchEvent(new Event('seeking'))
    vi.advanceTimersByTime(1100)
    expect(checked).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
