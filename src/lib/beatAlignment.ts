type BeatClock = { time: number; bpm: number; offset: number }

/** Closest target position sharing the source beat phase; this is a one-shot seek. */
export function alignedBeatTime(source: BeatClock, target: BeatClock, duration: number) {
  if (![source.time, source.bpm, source.offset, target.time, target.bpm, target.offset, duration].every(Number.isFinite)
    || source.bpm <= 0 || target.bpm <= 0 || duration <= 0) return null
  const sourceBeats = (source.time - source.offset) * source.bpm / 60
  const phase = ((sourceBeats % 1) + 1) % 1
  const period = 60 / target.bpm
  const targetBeats = (target.time - target.offset) / period
  const first = Math.ceil(-target.offset / period - phase)
  const last = Math.ceil((duration - target.offset) / period - phase) - 1
  if (first > last) return null
  const nearest = Math.max(first, Math.min(last, Math.round(targetBeats - phase)))
  const position = target.offset + (nearest + phase) * period
  if (position < 0 || position >= duration) return null
  return position
}
