import { expect, it } from 'vitest'
import { buildMusicBrief } from './musicBrief'

it('makes a bounded original DJ brief with an intro and outro', () => {
  const brief = buildMusicBrief('Deep house', 124, 'Warm bass and bright shakers.')
  expect(brief).toContain('124 BPM')
  expect(brief).toContain('Warm bass and bright shakers.')
  expect(brief).toContain('8-bar drum intro and outro')
})
it('handles invalid tempo and limits oversized direction input', () => {
  expect(buildMusicBrief('', NaN, '')).toContain('120 BPM')
  expect(buildMusicBrief('Disco', 900, 'x'.repeat(5000)).length).toBeLessThan(1500)
  expect(buildMusicBrief('Disco', 900, '')).toContain('180 BPM')
})
