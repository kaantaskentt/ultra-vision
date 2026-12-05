import { expect, it, vi } from 'vitest'
import { createDeckLoop, fourBeatRange, loopPosition } from './deckLoop'

function audioFixture() {
  const makeBuffer = (count: number, length: number, sampleRate: number) => {
    const channels = Array.from({ length: count }, () => new Float32Array(length).fill(1))
    return {
      sampleRate,
      length,
      duration: length / sampleRate,
      numberOfChannels: count,
      getChannelData: (index: number) => channels[index],
    } as AudioBuffer
  }
  const start = vi.fn()
  const stop = vi.fn()
  const disconnect = vi.fn()
  const context = {
    currentTime: 10,
    createBuffer: vi.fn(makeBuffer),
    createBufferSource: vi.fn(() => ({ start, stop, disconnect, connect: vi.fn() })),
  }
  return { context, start, stop, disconnect, buffer: makeBuffer(2, 5000, 1000) }
}

it('snaps to beat i and uses the boundary at i + 4', () => {
  expect(fourBeatRange(3.42, 10, 120, 0.25)).toEqual({ start: 3.25, end: 5.25 })
  expect(fourBeatRange(0, 10, 120, 0.25)).toEqual({ start: 0.25, end: 2.25 })
})

it('moves back to the last complete four beats near the end of a track', () => {
  expect(fourBeatRange(9.99, 10, 120, 0)).toEqual({ start: 8, end: 10 })
  expect(fourBeatRange(0, 1.9, 120, 0)).toBeNull()
  expect(fourBeatRange(0, 10, Number.NaN, 0)).toBeNull()
})

it('treats the loop end as exclusive', () => {
  const range = { start: 2, end: 4 }
  expect(loopPosition(range, 3.5)).toBe(3.5)
  expect(loopPosition(range, 4)).toBe(2)
  expect(loopPosition(range, 1)).toBe(2)
})

it('copies only the loop region and resumes the saved audio-clock phase', () => {
  const { context, start, stop, buffer } = audioFixture()
  const loop = createDeckLoop(context as unknown as BaseAudioContext, {} as AudioNode, buffer, {
    start: 1,
    end: 3,
  }, 1.5)
  const segment = context.createBuffer.mock.results[0].value
  expect(segment.length).toBe(2000)
  expect(segment.getChannelData(1)[0]).toBe(0)
  expect(segment.getChannelData(1)[5]).toBe(1)
  expect(segment.getChannelData(1)[1999]).toBe(0)
  loop.play()
  loop.play()
  expect(start).toHaveBeenCalledExactlyOnceWith(10, 0.5)
  context.currentTime = 11.75
  expect(loop.position()).toBe(1.25)
  loop.pause()
  context.currentTime = 15
  expect(loop.position()).toBe(1.25)
  expect(stop).toHaveBeenCalledOnce()
  loop.play()
  expect(start).toHaveBeenLastCalledWith(15, 0.25)
})

it('disconnects a source that fails to start and allows retry', () => {
  const { context, start, disconnect, buffer } = audioFixture()
  const loop = createDeckLoop(context as unknown as BaseAudioContext, {} as AudioNode, buffer, {
    start: 1,
    end: 3,
  }, 1)
  start.mockImplementationOnce(() => { throw new Error('Audio unavailable') })
  expect(() => loop.play()).toThrow('Audio unavailable')
  expect(disconnect).toHaveBeenCalledOnce()
  expect(loop.position()).toBe(1)
  expect(() => loop.play()).not.toThrow()
  expect(start).toHaveBeenCalledTimes(2)
})
