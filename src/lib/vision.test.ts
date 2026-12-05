import { describe, expect, it } from 'vitest'
import {
  analyzePixels,
  clamp,
  countRaisedFingers,
  createEmptyAnalysis,
  rgbToHex,
  rgbToHsv,
  selectPrimaryHand,
  summarizeHands,
  type HandSummary,
} from './vision'

function imageData(width: number, height: number, pixels: number[]) {
  return {
    width,
    height,
    data: new Uint8ClampedArray(pixels),
    colorSpace: 'srgb',
  } as ImageData
}

describe('vision utilities', () => {
  it('clamps values into the requested range', () => {
    expect(clamp(-2)).toBe(0)
    expect(clamp(0.45)).toBe(0.45)
    expect(clamp(4)).toBe(1)
    expect(clamp(4, 2, 8)).toBe(4)
  })

  it('formats RGB values safely', () => {
    expect(rgbToHex(255, 128, 0)).toBe('#ff8000')
    expect(rgbToHex(300, -10, 15.4)).toBe('#ff000f')
  })

  it('converts primary red to HSV', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual({ h: 0, s: 1, v: 1 })
  })

  it('detects target color coverage and motion between frames', () => {
    const redFrame = imageData(2, 1, [230, 42, 45, 255, 230, 42, 45, 255])
    const first = analyzePixels(redFrame, null, 'red')
    expect(first.pixelAnalysis.targetCoverage).toBe(100)
    expect(first.pixelAnalysis.bestColorName).toBe('red')
    expect(first.pixelAnalysis.motionScore).toBe(0)

    const whiteFrame = imageData(2, 1, [255, 255, 255, 255, 255, 255, 255, 255])
    const second = analyzePixels(whiteFrame, first.gray, 'red')
    expect(second.pixelAnalysis.targetCoverage).toBe(0)
    expect(second.pixelAnalysis.motionChangedPercent).toBe(100)
    expect(second.pixelAnalysis.motionScore).toBe(100)
    expect(second.pixelAnalysis.changeRegion).toBe('Change across frame')
  })

  it('reports the visible mirrored region without claiming a movement direction', () => {
    const previous = imageData(4, 2, Array.from({ length: 8 }, () => [0, 0, 0, 255]).flat())
    const changedOnRight = imageData(4, 2, [
      0, 0, 0, 255,
      0, 0, 0, 255,
      255, 255, 255, 255,
      255, 255, 255, 255,
      0, 0, 0, 255,
      0, 0, 0, 255,
      255, 255, 255, 255,
      255, 255, 255, 255,
    ])

    const baseline = analyzePixels(previous, null, 'purple')
    const result = analyzePixels(changedOnRight, baseline.gray, 'purple')

    expect(result.pixelAnalysis.changeRegion).toBe('Change concentrated left')
    expect(result.pixelAnalysis.changeRegion).not.toContain('Moving')
  })

  it('distinguishes a localized center change from a frame-wide change', () => {
    const black = Array.from({ length: 25 }, () => [0, 0, 0, 255]).flat()
    const centered = [...black]
    centered.splice(12 * 4, 4, 255, 255, 255, 255)
    const baseline = analyzePixels(imageData(5, 5, black), null, 'purple')
    const result = analyzePixels(imageData(5, 5, centered), baseline.gray, 'purple')

    expect(result.pixelAnalysis.changeRegion).toBe('Change near center')
  })

  it('creates a complete, stable idle state', () => {
    const state = createEmptyAnalysis('cyan')
    expect(state.targetHex).toBe('#2dbedc')
    expect(state.motionHistory).toHaveLength(40)
    expect(state.hands).toEqual([])
    expect(state.changeRegion).toBe('Frame stable')
  })

  it('keeps control on the nearest hand when detector ordering changes', () => {
    const hand = (label: string, x: number, y: number): HandSummary => ({
      id: `${label}-${x}`,
      label,
      x,
      y,
      pointerX: x,
      pointerY: y,
      count: 5,
      wristAngle: 0,
      raised: { thumb: true, index: true, middle: true, ring: true, pinky: true },
    })
    const previous = hand('Right', 0.2, 0.4)
    const reordered = [hand('Left', 0.22, 0.4), hand('Right', 0.25, 0.42)]

    expect(selectPrimaryHand(reordered, previous)?.label).toBe('Right')
    expect(selectPrimaryHand([], previous)).toBeNull()
    expect(selectPrimaryHand([hand('Left', 0.21, 0.4)], previous)).toBeNull()
    expect(selectPrimaryHand([hand('Right', 0.8, 0.9)], previous)).toBeNull()
  })

  it.each([1, -1])('counts a tucked thumb as four and a spread thumb as five (mirror %i)', (mirror) => {
    const point = (x: number, y: number) => ({ x: 0.5 + mirror * x, y, z: 0, visibility: 1 })
    const hand = Array.from({ length: 21 }, () => point(0, 0.85))
    for (const [finger, base] of [5, 9, 13, 17].entries()) {
      const x = 0.12 - finger * 0.08
      hand[base] = point(x, 0.55)
      hand[base + 1] = point(x, 0.40)
      hand[base + 3] = point(x, 0.22)
    }
    hand[2] = point(0.18, 0.76)
    hand[3] = point(0.14, 0.65)
    hand[4] = point(0.09, 0.53)
    expect(countRaisedFingers(hand)).toMatchObject({ count: 4, raised: { thumb: false } })
    hand[3] = point(0.25, 0.67)
    hand[4] = point(0.32, 0.58)
    expect(countRaisedFingers(hand)).toMatchObject({ count: 5, raised: { thumb: true } })
  })

  it('keeps palm motion and fingertip pointing in the same mirrored display space', () => {
    const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
    landmarks[0] = { x: 0.5, y: 0.8, z: 0 }
    landmarks[8] = { x: 0.9, y: 0.2, z: 0 }
    landmarks[9] = { x: 0.7, y: 0.45, z: 0 }
    const [hand] = summarizeHands({
      landmarks: [landmarks],
      handedness: [[{ categoryName: 'Right' }]],
    } as never)

    expect(hand.x).toBeCloseTo(0.3)
    expect(hand.pointerX).toBeCloseTo(0.1)
    expect(hand.pointerY).toBeCloseTo(0.2)
  })

  it('reports the same projected wrist angle in square and widescreen video', () => {
    const angle = (aspect: number) => {
      const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
      landmarks[9] = { x: 0.5 - 0.15 / aspect, y: 0.35, z: 0 }
      return summarizeHands({ landmarks: [landmarks], handedness: [] } as never, aspect)[0].wristAngle
    }
    expect(angle(1)).toBeCloseTo(-Math.PI / 4)
    expect(angle(16 / 9)).toBeCloseTo(angle(1))
  })
})
