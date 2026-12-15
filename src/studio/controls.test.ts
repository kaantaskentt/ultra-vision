import { describe, expect, it } from 'vitest'
import { dialAxis, jogSeconds, clock, dialAngle, dragDial, filterLabel, scopePath, mixReadiness, soloPosition, beatPosition } from './controls'

describe('Casa controller', () => {
  it('matches the physical dial to the bipolar filter', () => {
    expect([0, 50, 100].map(dialAngle)).toEqual([-135, 0, 135])
    expect([20, 50, 80].map(filterLabel)).toEqual(['LP 60%', 'Neutral', 'HP 60%'])
  })

  it('takes up without jumping and supports both drag axes and fine adjustment', () => {
    expect(dragDial(82, 0, 0, false)).toBe(82)
    expect(dragDial(50, -40, 2, false)).toBe(20)
    expect(dragDial(50, 40, 2, true)).toBe(58)
    expect(dragDial(50, 2, -40, false)).toBe(80)
    expect(dragDial(0, -200, 0, false)).toBe(0)
    expect(dragDial(82, 0, -200, false)).toBe(100)
  })

  it('rejects tiny drifts and scales a platter width to four source beats', () => {
    expect(dialAxis(2, -2)).toBeNull()
    expect(dialAxis(-8, 5)).toBe('x')
    expect(dialAxis(3, 7)).toBe('y')
    expect(jogSeconds(100, 100, 120)).toBe(2)
    expect(jogSeconds(-50, 100, null)).toBe(-1)
    expect(jogSeconds(100, 100, 60)).toBe(4)
    expect(clock(129.5)).toBe('2:09')
  })

  it('leaves the screen empty without peaks and bounds dense waveforms', () => {
    expect(scopePath([])).toBe('')
    const dense = Array.from({ length: 640 }, (_, i) => i === 3 ? 1 : 0)
    const path = scopePath(dense)
    expect(path.match(/M/g)).toHaveLength(160)
    expect(path).toContain('M0.0 12v12.0v-24.0')
  })
})

it('protects silent takes without blocking quiet music or changing deliberate blends', () => {
  const off = { playing: false, volume: 82 }
  const on = { playing: true, volume: 82 }
  const muted = { playing: true, volume: 0 }
  expect(mixReadiness(off, off, 0)).toBe('paused')
  expect(mixReadiness(muted, off, 0)).toBe('volume')
  expect(mixReadiness(on, off, 100)).toBe('fade-a')
  expect(mixReadiness(muted, on, -100)).toBe('fade-b')
  expect(mixReadiness(on, on, -100)).toBe('ready')
  expect(mixReadiness(off, on, -42)).toBe('ready')
  expect(soloPosition('b', -100)).toBe(100)
  expect(soloPosition('a', 100)).toBe(-100)
  expect(soloPosition('b', -42)).toBe(-42)
})

it('counts beats from the audio clock with an offset and no guessed grid', () => {
  expect(beatPosition(.1, 120, .2)).toBeNull()
  expect(beatPosition(.2, 120, .2)).toEqual({ bar: 1, step: 1 })
  expect(beatPosition(2.19, 120, .2)).toEqual({ bar: 1, step: 4 })
  expect(beatPosition(2.2, 120, .2)).toEqual({ bar: 2, step: 1 })
  expect(beatPosition(40, null, 0)).toBeNull()
  expect(beatPosition(40, 120, undefined)).toBeNull()
})
