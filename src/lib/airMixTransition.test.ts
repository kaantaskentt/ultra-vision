import { describe, expect, it } from 'vitest'
import {
  AIR_MIX_MIN_GRID_CONFIDENCE,
  authoredBarRescheduleDelayMs,
  nextAuthoredBarDelayMs,
  planAirMix,
  safeTempoMatchPercent,
  sourceOnlyCrossfader,
  type AirMixDeckInput,
} from './airMixTransition'

function deck(overrides: Partial<AirMixDeckInput> = {}): AirMixDeckInput {
  return {
    authoredBarOffsetSeconds: null,
    authoredBeatsPerBar: null,
    beatGridConfidence: 0,
    bpm: 120,
    currentTime: 0,
    filter: 50,
    loaded: true,
    playing: false,
    sourceKind: 'local',
    tempo: 0,
    volume: 82,
    ...overrides,
  }
}

describe('Air Mix transition planner', () => {
  it('uses the playing deck as source and keeps local files in honest Assisted Fade mode', () => {
    const result = planAirMix({
      crossfader: 75,
      decks: { a: deck({ playing: true }), b: deck({ bpm: 126 }) },
    })

    expect(result).toEqual({
      ok: true,
      plan: expect.objectContaining({
        copy: 'Assisted Fade · no automatic beat-grid lock',
        mode: 'assisted-fade',
        fadeDurationMs: 9600,
        sourceId: 'a',
        startDelayMs: 0,
        targetId: 'b',
        targetTempoPercent: null,
      }),
    })
  })

  it('uses crossfader dominance only when both decks are already playing', () => {
    const result = planAirMix({
      crossfader: 1,
      decks: { a: deck({ playing: true }), b: deck({ playing: true }) },
    })
    expect(result.ok && result.plan.sourceId).toBe('b')
    expect(sourceOnlyCrossfader('a')).toBe(-100)
    expect(sourceOnlyCrossfader('b')).toBe(100)
  })

  it('tempo-matches local tracks only when both estimated grids are sufficiently reliable', () => {
    const result = planAirMix({
      crossfader: -100,
      decks: {
        a: deck({ beatGridConfidence: AIR_MIX_MIN_GRID_CONFIDENCE, playing: true }),
        b: deck({ beatGridConfidence: AIR_MIX_MIN_GRID_CONFIDENCE, bpm: 126 }),
      },
    })
    expect(result.ok && result.plan.copy).toBe('Assisted Fade · estimated tempo match')
    expect(result.ok && result.plan.targetTempoPercent).toBeCloseTo(-4.8, 1)
  })

  it('schedules the all-demo transition on the next authored four-beat boundary', () => {
    const result = planAirMix({
      crossfader: -100,
      decks: {
        a: deck({
          authoredBarOffsetSeconds: 0,
          authoredBeatsPerBar: 4,
          currentTime: 1.25,
          playing: true,
          sourceKind: 'demo',
        }),
        b: deck({
          authoredBarOffsetSeconds: 0,
          authoredBeatsPerBar: 4,
          bpm: 126,
          sourceKind: 'demo',
        }),
      },
    })
    expect(result.ok && result.plan).toEqual(expect.objectContaining({
      copy: 'Demo Air Mix · aiming for the next authored bar',
      mode: 'demo-air-mix',
      startDelayMs: 750,
      fadeDurationMs: 8000,
      targetTempoPercent: expect.closeTo((120 / 126 - 1) * 100, 8),
    }))
    expect(nextAuthoredBarDelayMs(0, 120)).toBe(2_000)
  })

  it('reschedules from the live media clock only when the browser misses the intended bar', () => {
    expect(authoredBarRescheduleDelayMs(
      1_000,
      1_080,
      2.08,
      120,
    )).toBeNull()
    expect(authoredBarRescheduleDelayMs(
      1_000,
      1_250,
      2.25,
      120,
    )).toBe(1_750)
    expect(authoredBarRescheduleDelayMs(
      1_000,
      1_250,
      1.25,
      126,
      0,
      4,
      0.952,
    )).toBe(688)
  })

  it('keeps reverse demo transitions on authored media bars after tempo matching', () => {
    const result = planAirMix({
      crossfader: 100,
      decks: {
        a: deck({
          authoredBarOffsetSeconds: 0,
          authoredBeatsPerBar: 4,
          sourceKind: 'demo',
        }),
        b: deck({
          authoredBarOffsetSeconds: 0,
          authoredBeatsPerBar: 4,
          bpm: 126,
          currentTime: 1.25,
          playing: true,
          sourceKind: 'demo',
          tempo: -4.8,
        }),
      },
    })

    expect(result.ok && result.plan).toEqual(expect.objectContaining({
      sourceId: 'b',
      startDelayMs: 688,
      targetId: 'a',
    }))
    expect(nextAuthoredBarDelayMs(1.25, 126, 0, 4, 0.952)).toBe(688)
  })

  it('never calls a mixed-source set an authored demo transition', () => {
    const result = planAirMix({
      crossfader: -100,
      decks: {
        a: deck({ playing: true, sourceKind: 'demo' }),
        b: deck({ sourceKind: 'local' }),
      },
    })
    expect(result.ok && result.plan.mode).toBe('assisted-fade')
    expect(result.ok && result.plan.copy).not.toContain('authored')
  })

  it('rejects missing decks, stopped decks, and unsafe demo tempo gaps', () => {
    expect(planAirMix({
      crossfader: 0,
      decks: { a: deck({ loaded: false }), b: deck() },
    })).toEqual({ ok: false, reason: 'Load both decks before starting Air Mix.' })
    expect(planAirMix({
      crossfader: 0,
      decks: { a: deck(), b: deck() },
    })).toEqual({ ok: false, reason: 'Start one deck before starting Air Mix.' })
    expect(planAirMix({
      crossfader: 0,
      decks: {
        a: deck({
          authoredBarOffsetSeconds: 0,
          authoredBeatsPerBar: 4,
          bpm: 80,
          playing: true,
          sourceKind: 'demo',
        }),
        b: deck({
          authoredBarOffsetSeconds: 0,
          authoredBeatsPerBar: 4,
          bpm: 120,
          sourceKind: 'demo',
        }),
      },
    })).toEqual({
      ok: false,
      reason: 'These demo tracks are outside the safe tempo range.',
    })
    expect(safeTempoMatchPercent(120, 126)).toBeCloseTo((120 / 126 - 1) * 100, 8)
  })

  it('blocks a fade when either deck would begin or end in silence', () => {
    expect(planAirMix({
      crossfader: -100,
      decks: {
        a: deck({ playing: true, volume: 0 }),
        b: deck(),
      },
    })).toEqual({
      ok: false,
      reason: 'Deck A volume is 0%. Raise it before Assisted Fade.',
    })

    expect(planAirMix({
      crossfader: -100,
      decks: {
        a: deck({ playing: true }),
        b: deck({ filter: 100 }),
      },
    })).toEqual({
      ok: false,
      reason: 'Deck B filter is near closed. Return it toward neutral before Assisted Fade.',
    })
  })
})
