import { describe, expect, it } from 'vitest'
import { phraseStatus } from './trackDisplay'
import type { Structure } from '../lib/trackStructure'

const structure: Structure = {
  duration: 80, bands: [], sections: [
    { start: 0, kind: 'Intro' }, { start: 32, kind: 'Build' }, { start: 48, kind: 'Drop' },
  ],
}
const deck = { structure, currentTime: 0, bpm: 120, beatGridConfidence: 1, beatLoop: null, tempo: 0 }

describe('live drop readout', () => {
  it('uses source bars across sync, then beats for the last bar', () => {
    expect(phraseStatus(deck)?.approaching).toBe(false)
    expect(phraseStatus({ ...deck, currentTime: 16 })?.approaching).toBe(true)
    expect(phraseStatus({ ...deck, currentTime: 32, tempo: 8 })?.countdown).toBe('8 bars')
    expect(phraseStatus({ ...deck, currentTime: 46 })?.countdown).toBe('4 beats')
    expect(phraseStatus({ ...deck, currentTime: 47.9 })?.countdown).toBe('1 beat')
    expect(phraseStatus({ ...deck, currentTime: 47.999999 })).toMatchObject({ current: { kind: 'Drop' }, countdown: '' })
  })
  it('falls back to playback time on weak grids and suppresses predictions while looping', () => {
    expect(phraseStatus({ ...deck, currentTime: 37, tempo: 10, beatGridConfidence: .12 })?.countdown).toBe('0:10')
    expect(phraseStatus({ ...deck, currentTime: 32, beatLoop: { start: 32, end: 34 } })?.countdown).toBe('')
    expect(phraseStatus({ ...deck, structure: null })).toBeNull()
  })
})
