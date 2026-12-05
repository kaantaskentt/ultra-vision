export type BeatLoopRange = { start: number; end: number }

/** Choose the beat at or before the playhead, shifting back at the track end. */
export function fourBeatRange(
  position: number,
  duration: number,
  bpm: number,
  offset: number,
): BeatLoopRange | null {
  if (![position, duration, bpm, offset].every(Number.isFinite) || bpm <= 0) return null
  const beat = 60 / bpm
  const epsilon = 1e-6
  const first = Math.ceil(-offset / beat - epsilon)
  const last = Math.floor((duration - offset) / beat - 4 + epsilon)
  if (first > last) return null
  const index = Math.min(last, Math.max(first, Math.floor((position - offset) / beat + epsilon)))
  const start = Math.max(0, offset + index * beat)
  return { start, end: Math.min(duration, start + 4 * beat) }
}

export function loopPosition(range: BeatLoopRange, position: number) {
  return position >= range.start && position < range.end ? position : range.start
}

export function createDeckLoop(
  context: BaseAudioContext,
  destination: AudioNode,
  decoded: AudioBuffer,
  requestedRange: BeatLoopRange,
  position: number,
) {
  const rate = decoded.sampleRate
  const start = Math.round(requestedRange.start * rate)
  const end = Math.min(decoded.length, Math.round(requestedRange.end * rate))
  if (end <= start) throw new Error('There is no room for four beats here.')
  const range = { start: start / rate, end: end / rate }
  const segment = context.createBuffer(decoded.numberOfChannels, end - start, rate)
  const edge = Math.min(Math.round(rate * 0.002), Math.floor(segment.length / 2))
  for (let channel = 0; channel < segment.numberOfChannels; channel += 1) {
    const samples = segment.getChannelData(channel)
    samples.set(decoded.getChannelData(channel).subarray(start, end))
    for (let index = 0; index < edge; index += 1) {
      // De-click the seam without adding or removing a sample from the loop.
      const scale = index / edge
      samples[index] *= scale
      samples[samples.length - index - 1] *= scale
    }
  }

  let pausedAt = loopPosition(range, position) - range.start
  let startedAt = 0
  let node: AudioBufferSourceNode | null = null
  const elapsed = () => (pausedAt + (node ? context.currentTime - startedAt : 0)) % segment.duration

  return {
    range,
    position: () => range.start + elapsed(),
    play() {
      if (node) return
      const source = context.createBufferSource()
      source.buffer = segment
      source.loop = true
      source.loopEnd = segment.duration
      source.connect(destination)
      startedAt = context.currentTime
      try {
        source.start(startedAt, pausedAt)
      } catch (error) {
        source.disconnect()
        throw error
      }
      node = source
    },
    pause() {
      if (!node) return
      pausedAt = elapsed()
      node.stop()
      node.disconnect()
      node = null
    },
  }
}
