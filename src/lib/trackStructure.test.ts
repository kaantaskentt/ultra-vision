import { describe, expect, it } from 'vitest'
import { analyzeTrackPcm } from './trackAnalysis'
import { analyzeStructure } from './trackStructure'

// Synthesised 120 BPM dance arrangement, including a one-bar drum fill.
const sr = 12000
function fixture(gain = 1) {
  const pcm = new Float32Array(96 * sr)
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sr
    const bass = t >= 16 && t < 32 || t >= 64 && !(t >= 80 && t < 82)
    const tone = (hz: number) => Math.sin(2 * Math.PI * hz * t)
    const kick = Math.exp(-6 * (t % .5))
    const hats = t >= 48 && t < 64 ? .08 : .025
    pcm[i] = gain * ((bass ? .7 : .02) * kick * tone(65) + .09 * tone(650) + hats * tone(4500))
  }
  return pcm
}

describe('track structure', () => {
  it('derives boundaries from the audio and ignores a one-bar fill', () => {
    const { structure } = analyzeTrackPcm(fixture(), sr, { knownBpm: 120, firstBarSeconds: 0 })
    expect(structure?.sections).toEqual([
      { start: 0, kind: 'Intro' }, { start: 16, kind: 'Groove' }, { start: 32, kind: 'Break' },
      { start: 48, kind: 'Build' }, { start: 64, kind: 'Drop' },
    ])
    expect(structure?.bands).toHaveLength(320)
    expect(structure?.detail).toHaveLength(96 * 25 * 3)
    expect(structure!.detail![16 * 75]).toBeGreaterThan(structure!.detail![40 * 75])
    expect(structure!.bands[70].low).toBeGreaterThan(structure!.bands[130].low)
    expect(analyzeStructure(fixture(.12), sr, 120, 0, true)?.sections).toEqual(structure?.sections)
  })

  it('shows bands without inventing labels for missing tempo, steady audio or silence', () => {
    const pcm = fixture()
    expect(analyzeStructure(pcm, sr, null, 0)?.sections).toEqual([])
    expect(analyzeStructure(pcm, sr, 120, null)?.sections).toEqual([])
    pcm.fill(.4)
    expect(analyzeStructure(pcm, sr, 120, 0)?.sections).toEqual([])
    pcm.fill(0)
    pcm[5] = NaN
    const silent = analyzeStructure(pcm, sr, 120, 0)
    expect(silent?.sections).toEqual([])
    expect(silent?.bands[0]).toEqual({ low: 0, mid: 0, high: 0 })
    expect(analyzeStructure(pcm, 0, 120, 0)).toBeNull()
    expect(analyzeStructure(new Float32Array(), sr, 120, 0)).toBeNull()
  })
})
