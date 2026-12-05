import { describe, expect, it } from 'vitest'
import {
  AIR_TARGET_DWELL_MS,
  airTargetAtBounds,
  createAirDwellState,
  transitionAirDwell,
} from './airTarget'

describe('air performance targets', () => {
  it('lets either pointing hand select an effect exactly once per dwell', () => {
    const bounds = { 'fx-echo': { left: .2, right: .4, top: .2, bottom: .4 } } as const
    for (const slot of ['left', 'right'] as const) {
      const target = airTargetAtBounds(.3, .3, bounds, slot)
      expect(target).toBe('fx-echo')
      const started = transitionAirDwell(createAirDwellState(), { enabled: true, target, now: 0 })
      const fired = transitionAirDwell(started.state, { enabled: true, target, now: AIR_TARGET_DWELL_MS })
      expect(fired.activate).toBe('fx-echo')
      expect(transitionAirDwell(fired.state, { enabled: true, target, now: AIR_TARGET_DWELL_MS * 2 }).activate).toBeNull()
    }
  })
  const mobileBounds = {
    'cue-a': { left: 0.02, top: 0.16, right: 0.22, bottom: 0.44 },
    'play-a': { left: 0.02, top: 0.46, right: 0.22, bottom: 0.74 },
    'cue-b': { left: 0.78, top: 0.16, right: 0.98, bottom: 0.44 },
    'play-b': { left: 0.78, top: 0.46, right: 0.98, bottom: 0.74 },
    volume: { left: 0.19, top: 0.79, right: 0.494, bottom: 0.97 },
    filter: { left: 0.506, top: 0.79, right: 0.81, bottom: 0.97 },
  } as const

  it('uses measured mobile rectangles where the fixed desktop zones diverge', () => {
    expect(airTargetAtBounds(0.36, 0.86, mobileBounds, 'left')).toBe('volume')
    expect(airTargetAtBounds(0.64, 0.86, mobileBounds, 'right')).toBe('filter')
  })

  it('includes the outer portions of measured mobile control buttons', () => {
    expect(airTargetAtBounds(0.2, 0.86, mobileBounds, 'left')).toBe('volume')
    expect(airTargetAtBounds(0.8, 0.86, mobileBounds, 'right')).toBe('filter')
    expect(airTargetAtBounds(0.19, 0.79, mobileBounds, 'left')).toBe('volume')
    expect(airTargetAtBounds(0.81, 0.97, mobileBounds, 'right')).toBe('filter')
  })

  it('preserves control ownership when measured bounds are queried by the other hand', () => {
    expect(airTargetAtBounds(0.36, 0.86, mobileBounds, 'right')).toBeNull()
    expect(airTargetAtBounds(0.64, 0.86, mobileBounds, 'left')).toBeNull()
    expect(airTargetAtBounds(0.1, 0.3, mobileBounds, 'right')).toBeNull()
    expect(airTargetAtBounds(0.9, 0.3, mobileBounds, 'left')).toBeNull()
  })

  it('requires a steady dwell, fires once, and rearms only after leaving', () => {
    const first = transitionAirDwell(createAirDwellState(), {
      enabled: true,
      target: 'play-a',
      now: 100,
    })
    const waiting = transitionAirDwell(first.state, {
      enabled: true,
      target: 'play-a',
      now: 100 + AIR_TARGET_DWELL_MS - 1,
    })
    const fired = transitionAirDwell(waiting.state, {
      enabled: true,
      target: 'play-a',
      now: 100 + AIR_TARGET_DWELL_MS,
    })
    const held = transitionAirDwell(fired.state, {
      enabled: true,
      target: 'play-a',
      now: 100 + AIR_TARGET_DWELL_MS * 2,
    })
    const released = transitionAirDwell(held.state, {
      enabled: true,
      target: null,
      now: 100 + AIR_TARGET_DWELL_MS * 2 + 1,
    })

    expect(waiting.activate).toBeNull()
    expect(fired.activate).toBe('play-a')
    expect(held.activate).toBeNull()
    expect(released.state).toEqual(createAirDwellState())
  })

  it('cancels immediately when the performer stops pointing', () => {
    const aiming = transitionAirDwell(createAirDwellState(), {
      enabled: true,
      target: 'filter',
      now: 10,
    })
    const cancelled = transitionAirDwell(aiming.state, {
      enabled: false,
      target: 'filter',
      now: 400,
    })

    expect(cancelled.state).toEqual(createAirDwellState())
    expect(cancelled.activate).toBeNull()
  })

  it('restarts dwell when the fingertip moves too far inside one large target', () => {
    const aiming = transitionAirDwell(createAirDwellState(), {
      enabled: true,
      target: 'play-a',
      now: 10,
      x: 0.1,
      y: 0.55,
    })
    const moved = transitionAirDwell(aiming.state, {
      enabled: true,
      target: 'play-a',
      now: 500,
      x: 0.18,
      y: 0.7,
    })
    const tooSoon = transitionAirDwell(moved.state, {
      enabled: true,
      target: 'play-a',
      now: 500 + AIR_TARGET_DWELL_MS - 1,
      x: 0.18,
      y: 0.7,
    })

    expect(moved.state.progress).toBe(0)
    expect(moved.state.startedAt).toBe(500)
    expect(tooSoon.activate).toBeNull()
  })
})
