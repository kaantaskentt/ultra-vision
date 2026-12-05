export type BeatGridMarker = Readonly<{
  timeSeconds: number
  beatInBar: number
  bar: number
  isEstimatedBarStart: boolean
}>

export type BeatGrid = Readonly<{
  beats: BeatGridMarker[]
  bars: number[]
}>

export function normalizeBpm(value: number) {
  if (!Number.isFinite(value) || value <= 0) return null
  let normalized = value
  while (normalized < 70) normalized *= 2
  while (normalized > 180) normalized /= 2
  return Math.round(normalized * 10) / 10
}

/** Groups beats into estimated bars; it does not claim true musical downbeat detection. */
export function buildBeatGrid(
  durationSeconds: number,
  bpm: number | null,
  beatOffsetSeconds: number | null,
  beatsPerBar = 4,
): BeatGrid {
  const normalizedBpm = bpm === null ? null : normalizeBpm(bpm)
  const meter = Number.isFinite(beatsPerBar) ? Math.floor(beatsPerBar) : 0
  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    !normalizedBpm ||
    beatOffsetSeconds === null ||
    !Number.isFinite(beatOffsetSeconds) ||
    meter <= 0
  ) {
    return { beats: [], bars: [] }
  }

  const period = 60 / normalizedBpm
  const offset = ((beatOffsetSeconds % period) + period) % period
  const beats: BeatGridMarker[] = []
  const bars: number[] = []
  const epsilon = 1e-7

  for (let index = 0, time = offset; time <= durationSeconds + epsilon; index += 1, time = offset + index * period) {
    const beatInBar = (index % meter) + 1
    const roundedTime = Math.round(time * 100_000) / 100_000
    const marker: BeatGridMarker = {
      timeSeconds: roundedTime,
      beatInBar,
      bar: Math.floor(index / meter) + 1,
      isEstimatedBarStart: beatInBar === 1,
    }
    beats.push(marker)
    if (marker.isEstimatedBarStart) bars.push(roundedTime)
  }

  return { beats, bars }
}
