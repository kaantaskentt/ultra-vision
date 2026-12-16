// Short RMS windows retain quiet breaks and bass changes on peak-limited masters.
type Energy = { low: number; mid: number; high: number }
export type SectionKind = 'Intro' | 'Groove' | 'Break' | 'Build' | 'Drop' | 'Outro'
export type Section = { start: number; kind: SectionKind }
export type Structure = { bands: Energy[]; detail?: Uint8Array; sections: Section[]; duration: number }

function reference(frames: Energy[], key: keyof Energy) {
  const levels = frames.map(frame => frame[key]).sort((a, b) => a - b)
  return Math.max(.0001, levels[Math.floor(levels.length * .95)] ?? 0)
}

function bandEnergy(samples: Float32Array, sampleRate: number) {
  const frames: Energy[] = []
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !samples.length) return frames
  const bass = 1 - Math.exp(-2 * Math.PI * 150 / sampleRate)
  const treble = 1 - Math.exp(-2 * Math.PI * 2500 / sampleRate)
  const size = Math.max(1, Math.round(sampleRate * .04))
  let first = 0, sub = 0, body = 0
  for (let i = 0; i < samples.length; i += size) {
    let low = 0, mid = 0, high = 0
    const end = Math.min(samples.length, i + size)
    for (let j = i; j < end; j++) {
      const x = Number.isFinite(samples[j]) ? samples[j] : 0
      first += bass * (x - first)
      sub += bass * (first - sub)
      body += treble * (x - body)
      low += sub ** 2
      mid += (body - first) ** 2
      high += (x - body) ** 2
    }
    frames.push({ low: Math.sqrt(low / size), mid: Math.sqrt(mid / size), high: Math.sqrt(high / size) })
  }
  const lo = reference(frames, 'low'), mi = reference(frames, 'mid'), hi = reference(frames, 'high')
  for (const frame of frames) {
    frame.low = Math.min(1, frame.low / lo)
    frame.mid = Math.min(1, frame.mid / mi)
    frame.high = Math.min(1, frame.high / hi)
  }
  return frames
}

function mean(frames: Energy[], from: number, to: number): Energy {
  let low = 0, mid = 0, high = 0
  const start = Math.max(0, Math.round(from))
  const end = Math.min(frames.length, Math.round(to))
  for (let i = start; i < end; i++) {
    low += frames[i].low
    mid += frames[i].mid
    high += frames[i].high
  }
  const n = Math.max(1, end - start)
  return { low: low / n, mid: mid / n, high: high / n }
}

// Estimate changes on beats, not fixed 8/16-bar boundaries. The beat grid
// can have an unknown downbeat, and a drum fill alone isn't a new phrase.
function phrases(frames: Energy[], duration: number, bpm: number, offset: number, knownDownbeat: boolean) {
  const beat = 60 / bpm
  const at = (i: number) => offset + i * beat
  const window = (a: number, b: number) => mean(frames, at(a) / duration * frames.length, at(b) / duration * frames.length)
  const count = Math.floor((duration - offset) / beat)
  if (count < 64) return [] // Short loops lack context for a breakdown and return.
  const candidates: { i: number; score: number; up: boolean }[] = []
  for (let i = 8; i <= count - 8; i++) {
    const before = window(i - 8, i), after = window(i, i + 8)
    const diff = after.low - before.low
    const sign = Math.sign(diff)
    if (Math.abs(diff) < .145 || Math.max(before.low, after.low) < .34) continue
    const near = (window(i, i + 4).low - window(i - 4, i).low) * sign
    const far = (window(i + 4, i + 12).low - window(i - 12, i - 4).low) * sign
    const sustained = (window(i, i + 16).low - window(i - 16, i).low) * sign
    if (near < .11 || far < .10 || sustained < .13) continue
    const score = Math.abs(diff) + .45 * near + .35 * far + .14 * Math.abs(after.mid - before.mid)
    // A kick may be held back a beat after the phrase actually changes.
    const bias = knownDownbeat && i % 4 === 0 ? .10 : 0
    candidates.push({ i, score: score + bias, up: diff > 0 })
  }
  const changes: typeof candidates = []
  for (const c of candidates.sort((a, b) => b.score - a.score)) {
    if (changes.every(prev => Math.abs(prev.i - c.i) >= 8)) changes.push(c)
  }
  if (!changes.length) return []
  changes.sort((a, b) => a.i - b.i)
  const sections: Section[] = [{ kind: changes[0].i <= 48 ? 'Intro' : 'Groove', start: 0 }]
  const add = (i: number, kind: SectionKind) => {
    if (sections.at(-1)?.kind !== kind) sections.push({ start: at(i), kind })
  }
  let previous = 0
  for (const { i, up } of changes) {
    const before = window(i - 12, i), after = window(i, i + 12)
    const final = i === changes.at(-1)!.i
    if (final && i >= count * .80 && (after.low < .2 || after.mid < .9 * window(i - 32, i - 8).mid)) {
      add(i, 'Outro')
    } else if (!up) {
      add(i, after.low < .31 || after.low < before.low * .55 ? 'Break' : 'Groove')
    } else if (i <= 32 && previous === 0) {
      add(i, 'Groove')
    } else {
      const span = i - previous
      const rising = window(i - 16, i - 4)
      const earlier = window(i - 32, i - 16)
      const lift = rising.mid + rising.high - earlier.mid - earlier.high
      const drop = after.low > .35 && after.low - before.low > .14 &&
        (before.mid + before.high > .22) && (after.mid + after.high > .55)
      if (drop && span >= 32 && (lift > .12 || before.low < .18 && rising.high > .45)) {
        const build = span >= 48 && window(i - 32, i - 16).high > window(i - 48, i - 32).high + .075
        add(i - (build ? 32 : 16), 'Build')
      }
      add(i, drop ? 'Drop' : 'Groove')
    }
    previous = i
  }
  return sections
}

export function analyzeStructure(samples: Float32Array, sampleRate: number, bpm: number | null, offset: number | null, knownDownbeat = false): Structure | null {
  const frames = bandEnergy(samples, sampleRate)
  if (!frames.length) return null
  const duration = samples.length / sampleRate
  const sections = bpm && bpm >= 40 && bpm <= 240 && offset !== null && offset >= 0
    ? phrases(frames, duration, bpm, offset, knownDownbeat) : []
  const count = Math.min(320, frames.length)
  const bands = Array.from({ length: count }, (_, i) => mean(frames, i * frames.length / count, (i + 1) * frames.length / count))
  // Keep the original RMS windows for scrolling deck displays at 75 bytes/sec.
  const detail = new Uint8Array(frames.length * 3)
  frames.forEach(({ low, mid, high }, i) => {
    detail[3 * i] = Math.round(low * 255)
    detail[3 * i + 1] = Math.round(mid * 255)
    detail[3 * i + 2] = Math.round(high * 255)
  })
  return { duration, sections, bands, detail }
}
