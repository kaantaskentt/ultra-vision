import { expect, it } from 'vitest'
import { waveWindow } from './duoWave'

it('places the source beat under the fixed playhead with a bar of history', () => {
  const roll = waveWindow(8.25, 120, .25)
  expect(roll.span).toBe(8)
  expect(roll.grid[4]).toEqual({ x: .25, seconds: 8.25, bar: 5 })
  expect(roll.grid[5].bar).toBeNull()
  expect(waveWindow(.25, 120, .25).grid[0]).toEqual({ x: .25, seconds: .25, bar: 1 })
})

it('keeps scrubbing usable without pretending to know the downbeat', () => {
  expect(waveWindow(2, null)).toEqual({ start: 0, span: 8, grid: [] })
  expect(waveWindow(2, 128).grid).toEqual([])
  expect(waveWindow(2, 0, 0).grid).toEqual([])
})
