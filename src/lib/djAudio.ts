import { clamp } from './vision'

export function equalPowerCrossfade(value: number) {
  const position = clamp((value + 100) / 200)
  if (position === 0) return { a: 1, b: 0 }
  if (position === 1) return { a: 0, b: 1 }
  return {
    a: Math.cos(position * Math.PI * 0.5),
    b: Math.sin(position * Math.PI * 0.5),
  }
}

export function signalPeakPercent(samples: Float32Array) {
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  // A 60 dB display range makes quiet signals visible without implying gain.
  return clamp(1 + Math.log10(peak) / 3) * 100
}

// One analyser window (~43 ms at 48 kHz). Two low-pass stages isolate
// kicks from vocal peaks. The high-pass residual follows hats and claps.
export function danceBands(samples: Float32Array, rate: number) {
  const low = 1 - Math.exp(-2 * Math.PI * 145 / rate)
  const high = 1 - Math.exp(-2 * Math.PI * 2600 / rate)
  let first = 0, sub = 0, body = 0, bass = 0, air = 0, total = 0
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]
    first += low * (x - first)
    sub += low * (first - sub)
    body += high * (x - body)
    bass += sub * sub
    air += (x - body) ** 2
    total += x * x
  }
  const n = samples.length || 1
  return { level: Math.sqrt(total / n), bass: Math.sqrt(bass / n), air: Math.sqrt(air / n) }
}

/** Preserve the audible value when replacing an in-flight gain curve. */
export function holdAudioParam(param: AudioParam, time: number) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(time)
  } else {
    const currentValue = param.value
    // Remove the whole active curve, including engines that only cancel events
    // whose start time is at/after the cancellation time.
    param.cancelScheduledValues(0)
    param.setValueAtTime(currentValue, time)
  }
}

/** Schedule the entire fade on Web Audio's clock, independent of UI frames. */
export function scheduleEqualPowerFade(
  a: AudioParam,
  b: AudioParam,
  source: 'a' | 'b',
  startTime: number,
  duration: number,
  initialPosition = source === 'a' ? -100 : 100,
) {
  const curves = { a: new Float32Array(129), b: new Float32Array(129) }
  for (let i = 0; i < curves.a.length; i += 1) {
    const t = i / (curves.a.length - 1)
    const eased = t * t * (3 - 2 * t)
    const destination = source === 'a' ? 100 : -100
    const position = initialPosition + (destination - initialPosition) * eased
    const gains = equalPowerCrossfade(position)
    curves.a[i] = gains.a
    curves.b[i] = gains.b
  }
  for (const id of ['a', 'b'] as const) {
    const param = id === 'a' ? a : b
    param.cancelScheduledValues(startTime)
    param.setValueCurveAtTime(curves[id], startTime, Math.max(0.01, duration))
  }
}

const FILTER_LOW_MIN_HZ = 220
const FILTER_LOW_OPEN_HZ = 20_000
const FILTER_HIGH_OPEN_HZ = 20
const FILTER_HIGH_MAX_HZ = 16_000
const FILTER_CURVE_EXPONENT = 0.68
const FILTER_Q_MIN = 0.82
const FILTER_Q_MAX = 2.1

export function bipolarFilterFrequencies(amount: number) {
  const value = clamp(amount, 0, 100)
  if (value < 50) {
    const sweep = Math.pow((50 - value) / 50, FILTER_CURVE_EXPONENT)
    return {
      highpass: FILTER_HIGH_OPEN_HZ,
      lowpass: FILTER_LOW_OPEN_HZ * Math.pow(FILTER_LOW_MIN_HZ / FILTER_LOW_OPEN_HZ, sweep),
    }
  }
  if (value > 50) {
    const sweep = Math.pow((value - 50) / 50, FILTER_CURVE_EXPONENT)
    return {
      highpass:
        FILTER_HIGH_OPEN_HZ * Math.pow(FILTER_HIGH_MAX_HZ / FILTER_HIGH_OPEN_HZ, sweep),
      lowpass: FILTER_LOW_OPEN_HZ,
    }
  }
  return { highpass: FILTER_HIGH_OPEN_HZ, lowpass: FILTER_LOW_OPEN_HZ }
}

export function bipolarFilterResonance(amount: number) {
  const distanceFromNeutral = Math.abs(clamp(amount, 0, 100) - 50) / 50
  return FILTER_Q_MIN + (FILTER_Q_MAX - FILTER_Q_MIN) * Math.pow(distanceFromNeutral, 0.72)
}

export function channelGainFromPercent(amount: number) {
  const normalized = clamp(amount, 0, 100) / 100
  if (normalized === 0) return 0
  const decibels = -48 * Math.pow(1 - normalized, 2)
  // Fade the floor to actual silence without a discontinuity at the bottom.
  return Math.pow(10, decibels / 20) * Math.min(1, normalized / 0.12)
}

/** Blend out the filtered path around center for an exact dry signal at 50. */
export function createDeckFilter(context: BaseAudioContext, input: AudioNode, initial: number) {
  const highpass = context.createBiquadFilter()
  const lowpass = context.createBiquadFilter()
  const dry = context.createGain()
  const wet = context.createGain()
  const output = context.createGain()
  highpass.type = 'highpass'
  lowpass.type = 'lowpass'
  input.connect(dry)
  dry.connect(output)
  input.connect(highpass)
  highpass.connect(lowpass)
  lowpass.connect(wet)
  wet.connect(output)

  function set(amount: number, timeConstant = 0) {
    const frequencies = bipolarFilterFrequencies(amount)
    const resonance = bipolarFilterResonance(amount)
    const mix = clamp(Math.abs(amount - 50) / 10)
    const write = (param: AudioParam, value: number) => {
      if (timeConstant) param.setTargetAtTime(value, context.currentTime, timeConstant)
      else param.value = value
    }
    write(highpass.frequency, frequencies.highpass)
    write(lowpass.frequency, frequencies.lowpass)
    write(highpass.Q, resonance)
    write(lowpass.Q, resonance)
    write(wet.gain, mix)
    write(dry.gain, 1 - mix)
  }

  set(initial)
  return { output, set }
}
