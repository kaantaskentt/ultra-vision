import { expect, it } from 'vitest'
import { mapSeatedPointerToStage } from './seatedPointer'

it('reaches every stage edge from a compact chest-height pointing area', () => {
  expect(mapSeatedPointerToStage(0.22, 0.3)).toEqual({ x: 0, y: 0, visible: true })
  expect(mapSeatedPointerToStage(0.78, 0.78)).toEqual({ x: 1, y: 1, visible: true })
  const middle = mapSeatedPointerToStage(0.5, 0.54)
  expect(middle.x).toBeCloseTo(0.5)
  expect(middle.y).toBeCloseTo(0.5)
})

it('clamps intentional edge motion but hides invalid tracking', () => {
  expect(mapSeatedPointerToStage(0.05, 0.95)).toEqual({ x: 0, y: 1, visible: true })
  expect(mapSeatedPointerToStage(NaN, 0.5).visible).toBe(false)
  expect(mapSeatedPointerToStage(0.5, 1.2).visible).toBe(false)
})
