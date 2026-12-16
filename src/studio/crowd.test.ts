import { expect, it } from 'vitest'
import { danceBands } from '../lib/djAudio'
import { armMove, createDropDetector, createGroove, danceMove } from './crowd'

const tone = (hz: number) => danceBands(Float32Array.from(
  { length: 2048 }, (_, i) => .3 * Math.sin(2 * Math.PI * hz * i / 48000),
), 48000)
const bass = tone(65)
const hats = tone(7000)
const silence = tone(0)
const deck = { bpm: 120, tempo: 0, beatLoop: null, structure: null }
const mapped = { ...deck, structure: { sections: [{ kind: 'Drop' as const, start: 4 }] } }
const dt = .05

it('distinguishes a bass hit from a bright accent at the same volume', () => {
  expect(bass.level).toBeCloseTo(hats.level, 1)
  expect(bass.bass).toBeGreaterThan(hats.bass * 20)
  expect(hats.air).toBeGreaterThan(bass.air * 20)
  expect(silence).toEqual({ level: 0, bass: 0, air: 0 })
})

it('prepares on the track map but waits for the actual kick and fires only once', () => {
  const detect = createDropDetector()
  const hits = []
  for (let i = 0; i < 130; i++) {
    const result = detect(i < 88 ? hats : bass, mapped, i * dt, dt)
    if (i === 74) expect(result.build).toBeCloseTo(.85)
    if (result.hit) hits.push(i)
  }
  expect(hits).toEqual([88])
})

it('hears a bass return without a map, ignoring ordinary kicks, silence, seeks and loops', () => {
  for (const mode of ['break', 'silence', 'steady', 'seek', 'loop']) {
    const detect = createDropDetector()
    const track = mode === 'loop' ? { ...mapped, beatLoop: { start: 3, end: 5 } } : deck
    const hits = []
    for (let i = 0; i < 120; i++) {
      const signal = i >= 80 || mode === 'steady' && i % 10 === 0 ? bass : mode === 'silence' ? silence : hats
      if (detect(signal, track, i * dt + (mode === 'seek' && i >= 80 ? 8 : 0), dt).hit) hits.push(i)
    }
    expect(hits, mode).toEqual(mode === 'break' ? [80] : [])
  }
})

it('waits for the authored demo drop instead of cheering for the build drums', () => {
  const detect = createDropDetector()
  const hits = []
  for (let i = 0; i < 320; i++) {
    const signal = i < 250 ? hats : bass
    if (detect(signal, { ...deck, authoredDropSeconds: 14 }, i * dt, dt).hit) hits.push(i)
  }
  expect(hits).toEqual([280])
})

it('respects the audible mix, releases at pause, and cannot trigger on a hidden deck', () => {
  const groove = createGroove()
  const faint = { level: .025, bass: .022, air: 0 }
  for (let i = 0; i <= 90; i++) {
    const frame = groove(hats, i < 80 ? hats : faint, deck, mapped, i * dt, i * dt, dt, 2)
    expect(frame.dropAge).toBe(Infinity)
  }
  const hit = createGroove()
  for (let i = 0; i < 80; i++) hit(null, hats, deck, mapped, 0, i * dt, dt, 2)
  expect(hit(null, bass, deck, mapped, 0, 4, dt, 2).dropAge).toBe(0)
  for (let i = 0; i < 25; i++) hit(null, null, deck, mapped, 0, 0, dt, 2)
  expect(hit(null, null, deck, mapped, 0, 0, dt, 2)).toEqual({
    power: 0, build: 0, kick: 0, snap: 0, dropAge: Infinity,
  })
})

it('gives every dancer a kick response and staggers the drop across the crowd', () => {
  const music = { power: .85, kick: 0, snap: 0, build: 0, dropAge: Infinity }
  const lifts = new Set<number>()
  let raised = 0
  for (let i = 0; i < 18; i++) {
    const base = danceMove(i, 1, music)
    expect(danceMove(i, 1, { ...music, kick: 1 }).lift).toBeLessThan(base.lift)
    const drop = { ...music, dropAge: .51 }
    const move = danceMove(i, 1, drop)
    lifts.add(Math.round(move.lift - base.lift))
    for (const side of [-1, 1]) {
      const arm = armMove(i, side, move, drop)
      if (Math.abs(arm.out) > 1.8) raised++
      if (i === 7) expect(Math.abs(arm.out)).toBeGreaterThan(2)
    }
  }
  expect(lifts.size).toBeGreaterThan(5)
  expect(raised).toBeGreaterThan(9)
  expect(raised).toBeLessThan(30)
})

