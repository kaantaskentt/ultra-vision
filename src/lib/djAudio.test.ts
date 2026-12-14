import { expect, it, vi } from 'vitest'
import { channelGainFromPercent, equalPowerCrossfade, holdAudioParam, scheduleEqualPowerFade, signalPeakPercent } from './djAudio'

it('uses exact crossfader end stops and a continuous channel fade into silence', () => {
  expect(equalPowerCrossfade(100)).toEqual({ a: 0, b: 1 })
  expect(channelGainFromPercent(0)).toBe(0)
  expect(channelGainFromPercent(0.001)).toBeLessThan(1e-6)
  for (let position = 1; position <= 100; position += 1) {
    expect(channelGainFromPercent(position)).toBeGreaterThan(channelGainFromPercent(position - 1))
  }
})

it('maps signed sample peaks to the meter’s 60 dB display range', () => {
  expect(signalPeakPercent(new Float32Array(8))).toBe(0)
  expect(signalPeakPercent(Float32Array.of(-1, 0.4))).toBe(100)
  expect(signalPeakPercent(Float32Array.of(0.1, -0.01))).toBeCloseTo(200 / 3)
})

it('holds the current automated gain when an active fade is cancelled', () => {
  const param = { cancelAndHoldAtTime: vi.fn(), cancelScheduledValues: vi.fn() }
  holdAudioParam(param as unknown as AudioParam, 8)
  expect(param.cancelAndHoldAtTime).toHaveBeenCalledWith(8)
  expect(param.cancelScheduledValues).not.toHaveBeenCalled()
})

it('preserves gain on engines without native hold support', () => {
  const param = {
    value: 0.42,
    cancelScheduledValues: vi.fn(() => { param.value = 1 }),
    setValueAtTime: vi.fn(),
  }
  holdAudioParam(param as unknown as AudioParam, 8)
  expect(param.cancelScheduledValues).toHaveBeenCalledWith(0)
  expect(param.setValueAtTime).toHaveBeenCalledWith(0.42, 8)
})

it('schedules a constant-power transition completely before the next UI frame', () => {
  const param = () => ({ cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() })
  const a = param(); const b = param()
  scheduleEqualPowerFade(a as unknown as AudioParam, b as unknown as AudioParam, 'a', 7, 4)
  expect(a.cancelScheduledValues).toHaveBeenCalledWith(7)
  const [curveA, start, duration] = a.setValueCurveAtTime.mock.calls[0]
  const [curveB] = b.setValueCurveAtTime.mock.calls[0]
  expect(start).toBe(7); expect(duration).toBe(4)
  expect(curveA[0]).toBe(1); expect(curveB[0]).toBe(0)
  expect(curveA.at(-1)).toBeCloseTo(0); expect(curveB.at(-1)).toBe(1)
  for (let index = 0; index < curveA.length; index += 1) {
    expect(curveA[index] ** 2 + curveB[index] ** 2).toBeCloseTo(1, 6)
  }
})

it('supports the return transition without inverting the source', () => {
  const a = { cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }
  const b = { cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }
  scheduleEqualPowerFade(a as unknown as AudioParam, b as unknown as AudioParam, 'b', 10, 3)
  expect(a.setValueCurveAtTime.mock.calls[0][0][0]).toBeCloseTo(0)
  expect(b.setValueCurveAtTime.mock.calls[0][0][0]).toBe(1)
})

it('continues a manual blend without dropping the audible second channel', () => {
  const a = { cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }
  const b = { cancelScheduledValues: vi.fn(), setValueCurveAtTime: vi.fn() }
  scheduleEqualPowerFade(a as unknown as AudioParam, b as unknown as AudioParam, 'b', 10, 3, 25)
  const start = equalPowerCrossfade(25)
  expect(a.setValueCurveAtTime.mock.calls[0][0][0]).toBeCloseTo(start.a)
  expect(b.setValueCurveAtTime.mock.calls[0][0][0]).toBeCloseTo(start.b)
  expect(a.setValueCurveAtTime.mock.calls[0][0].at(-1)).toEqual(1)
})
