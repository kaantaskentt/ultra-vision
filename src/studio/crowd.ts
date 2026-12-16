import type { danceBands } from '../lib/djAudio'
import type { Section } from '../lib/trackStructure'
import { clamp } from '../lib/vision'

type Bands = ReturnType<typeof danceBands>
type Playback = {
  authoredDropSeconds?: number
  bpm: number | null
  tempo: number
  beatLoop: object | null
  structure: { sections: Section[] } | null
}
export type Groove = { power: number; kick: number; snap: number; build: number; dropAge: number }

// Keep the two channels' bass histories separate. A cut to a second deck
// should never look like the first deck's bass coming back after a break.
export function createDropDetector() {
  let previous = -1
  let quiet = 0
  let audible = 0
  let continuous = 0
  let peak = 0
  let lastBass = 0
  let cooldown = 0
  return (signal: Bands | null, deck: Playback, time: number, dt: number) => {
    const rate = 1 + deck.tempo / 100
    const beat = 60 / (deck.bpm || 120)
    const jump = Math.abs(time - previous - dt * rate) > .24
    previous = time
    if (jump || !signal || deck.beatLoop) {
      quiet = audible = continuous = peak = lastBass = cooldown = 0
      return { build: 0, hit: false }
    }
    const { level, bass } = signal
    const beats = dt * rate / beat
    continuous += dt
    cooldown -= beats
    // Only count a break while there is a musical bed. Silence, stopped
    // decks and a newly opened fader do not prime a drop.
    peak = Math.max(level, peak * Math.exp(-dt / 3))
    const present = level > .006
    audible = present ? Math.min(1, audible + dt) : Math.max(0, audible - dt * 1.5)
    const strong = bass > Math.max(.012, peak * .44, level * .47)
    const sections = deck.structure?.sections
    const marker = sections?.find(section => section.kind === 'Drop' &&
      section.start >= time - beat * 1.5 && section.start <= time + beat * 4)
    const distance = ((marker?.start ?? deck.authoredDropSeconds ?? Infinity) - time) / beat
    const until = distance >= -1.5 ? distance : Infinity
    const build = cooldown <= 0 ? clamp(1 - until / 4) : 0
    // A mapped drop still needs real sub energy. Without a map, require
    // a longer bass break and a sharp attack, not just one missing kick.
    const mapped = until <= .04
    const returned = quiet >= 5 && bass > Math.max(peak * .51, lastBass * 1.6)
    const hit = continuous > .18 && cooldown <= 0 && audible > .18 && strong &&
      (mapped || (!sections?.length && deck.authoredDropSeconds === undefined && returned))
    if (hit) cooldown = 8
    if (!audible || strong) quiet = 0
    else if (present) quiet += beats
    lastBass = bass
    return { build, hit }
  }
}

// Frame-local envelopes. No analyser nodes, timers or React updates are
// created by the dancers. Use the sound of both decks after EQ and fades.
export function createGroove() {
  const left = createDropDetector(), right = createDropDetector()
  const state: Groove = { power: 0, kick: 0, snap: 0, build: 0, dropAge: Infinity }
  let lowPeak = 0, highPeak = 0, previousAir = 0
  return (a: Bands | null, b: Bands | null, deckA: Playback, deckB: Playback,
    timeA: number, timeB: number, dt: number, beatRate: number) => {
    const l = left(a, deckA, timeA, dt)
    const r = right(b, deckB, timeB, dt)
    const level = Math.hypot(a?.level ?? 0, b?.level ?? 0)
    const bass = Math.hypot(a?.bass ?? 0, b?.bass ?? 0)
    const air = Math.hypot(a?.air ?? 0, b?.air ?? 0)
    const shareA = level ? (a?.level ?? 0) / level : 0
    const shareB = level ? (b?.level ?? 0) / level : 0
    const weight = clamp(Math.sqrt(level / .22))
    lowPeak = Math.max(.035, bass, lowPeak * Math.exp(-dt / 3))
    highPeak = Math.max(.015, air, highPeak * Math.exp(-dt / 1.5))
    const kick = bass / lowPeak * weight
    const snap = clamp((air - previousAir) * 2 / highPeak) * weight
    previousAir = air
    state.kick += (kick - state.kick) * (1 - Math.exp(-dt * (kick > state.kick ? 32 : 10)))
    state.snap = Math.max(snap * (1 - Math.exp(-dt * 30)), state.snap * Math.exp(-dt * 8))
    const target = level > .001 ? weight * (.67 + .33 * state.kick) : 0
    state.power += (target - state.power) * (1 - Math.exp(-dt * (target > state.power ? 12 : 6)))
    state.build += (Math.max(l.build * shareA, r.build * shareB) - state.build) * (1 - Math.exp(-dt * 9))
    state.dropAge += dt * beatRate
    if (state.dropAge > 6 && ((l.hit && shareA > .52) || (r.hit && shareB > .52))) state.dropAge = 0
    if (!target && state.power < .015) {
      state.power = state.build = state.kick = state.snap = 0
      state.dropAge = Infinity
    }
    return state
  }
}

const tau = Math.PI * 2
// A short, staggered push off the ground. Only the arm gesture lasts for
// the whole phrase. The dancer under the sun keeps his two-handed reach.
export function danceMove(i: number, phase: number, music: Groove) {
  const { kick, snap, power, build, dropAge } = music
  const lead = i === 7
  const style = i % 4
  const delay = lead ? 0 : ((i * 7) % 13) * .022
  const age = Math.max(0, dropAge - delay)
  const cheer = clamp(age / .44) * clamp((5 + i % 3 - age) / 3)
  const jump = age < .86 ? Math.sin(Math.PI * age / .86) ** 2 : 0
  const p = (phase - (lead ? .04 : delay * .52)) * tau
  const beat = -Math.cos(p)
  const wave = Math.sin(p * .5 + i * 2.9)
  const slow = Math.sin(p * .125 + i * 1.9)
  const step = style === 1 ? .62 * wave + .38 * Math.sin(p * .25 + i) : wave
  const strength = power * (.9 + .1 * Math.cos(i * 7))
  const bounce = strength * (1 + .4 * cheer)
  const roll = Math.sin(p * .5 + i + .7) * strength
  const dip = build * power * (1 - cheer)
  const lift = (beat * (3.8 + style) * bounce - kick * (2.6 + style)
    - dip * (4 + style) + jump * power * (lead ? 17 : 7 + style * 3))
  return {
    x: step * bounce * (style === 1 ? 12 : 8),
    lift,
    lean: .07 + .055 * beat * bounce + .08 * dip + .055 * kick,
    twist: (.28 * step + (style === 2 ? .21 : .06) * slow) * bounce,
    tilt: (.09 * step + (style === 0 ? .065 : .018) * roll) * bounce,
    nod: .1 + Math.sin(p - .2) * .13 * bounce + .12 * kick + .045 * snap,
    look: .35 * slow * strength,
    phrase: p / 16, roll, wave, strength, beat, cheer, dip,
  }
}

export function armMove(i: number, side: number, move: ReturnType<typeof danceMove>, music: Groove) {
  const { wave, roll, beat, cheer, strength, dip } = move
  const lead = i === 7
  const primary = side === (i % 2 ? 1 : -1)
  const raised = lead || (i + (side > 0 ? 2 : 0)) % 5 === 0
  const reaches = (primary && i % 3 !== 2) || i % 6 === 0
  // Let one arm dip and return over a few bars rather than holding a
  // silhouette for the whole track. Keep the other hand free to pump.
  const sweep = .5 + .5 * Math.sin(i * 2.1 + move.phrase + side * 1.3)
  const base = raised ? (lead ? .93 : .68) + .1 * side * roll - .34 * sweep : 0
  const reach = clamp((base + (reaches ? .97 * cheer : .18 * cheer)) * strength * 1.43
    + (primary ? .38 : .12) * dip)
  const pump = (i % 4 === 3 ? .32 : .16) * beat * strength + .22 * music.snap
  const swing = (i % 4 === 1 ? .24 : .11) * side * roll
  return {
    forward: -.14 - strength * (.34 + .21 * wave * side) - (pump + swing) * (1 - reach),
    out: side * (.23 + 2.25 * reach + .12 * roll * side + .13 * music.kick + .12 * cheer * strength),
    bend: -.39 - strength * (1.05 + .36 * wave * side - .73 * reach) + pump,
    elbow: side * reach * .56,
    wrist: .18 * beat * strength + .23 * music.snap,
  }
}
