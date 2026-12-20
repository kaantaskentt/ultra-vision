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

// WebKit can keep reporting Infinity for a seekable MP3 stream.
export function mediaDuration(audio: HTMLAudioElement, measured = 0) {
  return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : measured
}

type Grid = {
  duration?: number
  bpm: number | null
  authoredBarOffsetSeconds: number | null
  beats: readonly { timeSeconds: number }[]
}

// Media clocks may advance a little while a browser decodes the seek. Measure
// that residual once. A short, bounded rate trim avoids a second audible seek.
export function settleBeatStart(source: HTMLAudioElement, target: HTMLAudioElement, lead: Grid, follow: Grid,
  onChecked?: (needsAlignment: boolean) => void,
) {
  const rate = target.playbackRate
  let applied: number | null = null
  let timer: ReturnType<typeof setTimeout>
  const clock = (audio: HTMLAudioElement, grid: Grid) => ({
    time: audio.currentTime, bpm: grid.bpm ?? 0,
    offset: grid.authoredBarOffsetSeconds ?? grid.beats[0]?.timeSeconds ?? 0,
  })
  function restoreRate() {
    if (applied !== null && target.playbackRate === applied) target.playbackRate = rate
    applied = null
  }
  function stop() {
    clearTimeout(timer)
    restoreRate()
    for (const audio of [source, target]) {
      audio.removeEventListener('seeking', stop)
      audio.removeEventListener('pause', stop)
      audio.removeEventListener('seeked', watchJog)
    }
  }
  const readings: number[] = []
  function verify() {
    restoreRate()
    if (!onChecked) return stop()
    // Recheck once after the decoder has settled. Never chase a late
    // restart with repeated seeks or a rate change on the leading deck.
    const residuals: number[] = []
    function check() {
      if (source.paused || target.paused || source.seeking || target.seeking || target.playbackRate !== rate) return stop()
      const position = alignedBeatTime(clock(source, lead), clock(target, follow), mediaDuration(target, follow.duration))
      if (position === null) return stop()
      residuals.push((position - target.currentTime) / rate)
      if (residuals.length < 3) {
        timer = setTimeout(check, 80)
        return
      }
      stop()
      onChecked?.(residuals.every(offset => Math.abs(offset) > .040))
    }
    timer = setTimeout(check, 850)
  }
  function sample() {
    if (source.paused || target.paused || target.playbackRate !== rate) return stop()
    if (source.seeking || target.seeking) return verify()
    const position = alignedBeatTime(clock(source, lead), clock(target, follow), mediaDuration(target, follow.duration))
    if (position === null) return stop()
    readings.push(position - target.currentTime)
    if (readings.length < 3) {
      timer = setTimeout(sample, 75)
      return
    }
    const [min, drift, max] = readings.sort((a, b) => a - b)
    if (max - min > .025 || Math.abs(drift) < .010 || Math.abs(drift) > .065) return verify()
    const delta = Math.sign(drift) * .02
    const next = rate + delta
    if (next < .8 || next > 1.2) return verify()
    target.playbackRate = next
    applied = target.playbackRate
    timer = setTimeout(verify, Math.min(2000, Math.abs(drift / delta) * 1000))
  }
  // The initial seek is ours. Any subsequent jog takes precedence.
  for (const audio of [source, target]) audio.addEventListener('pause', stop)
  source.addEventListener('seeking', stop)
  function watchJog() { target.addEventListener('seeking', stop) }
  if (target.seeking) target.addEventListener('seeked', watchJog, { once: true })
  else watchJog()
  timer = setTimeout(sample, 220)
  return stop
}
