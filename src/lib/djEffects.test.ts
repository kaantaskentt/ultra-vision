import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDeckEffects, effectMix, effectTiming } from './djEffects'

function graph() {
  const param = () => ({ value: 0, setTargetAtTime: vi.fn() })
  const makeNode = (kind: string) => ({ kind, type: '', gain: { ...param(), value: 1 }, frequency: param(), Q: param(), delayTime: param(), connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() })
  const nodes: ReturnType<typeof makeNode>[] = []
  function node(kind: string) {
    const value = makeNode(kind)
    nodes.push(value)
    return value
  }
  const context = {
    currentTime: 1,
    createGain: () => node('gain'),
    createDelay: vi.fn(() => node('delay')),
    createBiquadFilter: () => node('filter'),
    createOscillator: () => node('oscillator'),
  }
  const input = node('input')
  const output = node('output')
  const rack = createDeckEffects(context as unknown as AudioContext, input as unknown as AudioNode, output as unknown as AudioNode)
  return { context, nodes, input, output, rack }
}

afterEach(() => vi.useRealTimers())

describe('deck effects', () => {
  it('uses bounded wet levels and musical subdivisions even without a detected tempo', () => {
    expect(effectTiming(120)).toEqual({ echo: .5, delay: .25 })
    expect(effectTiming(150)).toEqual({ echo: .4, delay: .2 })
    expect(effectTiming(NaN)).toEqual(effectTiming(null))
    expect(effectMix(35)).toEqual({ dry: .825, wet: .175 })
    expect(effectMix(900)).toEqual({ dry: .5, wet: .5 })
    expect(effectMix(NaN)).toEqual({ dry: 1, wet: 0 })
  })

  it('ramps between real effects, disposes retired oscillators and keeps feedback below unity', () => {
    vi.useFakeTimers()
    const { rack, nodes } = graph()
    rack.set('phaser', 50, 120)
    expect(nodes.filter((n) => n.type === 'allpass')).toHaveLength(4)
    const phaser = nodes.find((n) => n.kind === 'oscillator')!
    expect(phaser.start).toHaveBeenCalledOnce()
    rack.set('flanger', 50, 120)
    expect(phaser.stop).not.toHaveBeenCalled()
    vi.advanceTimersByTime(180)
    expect(phaser.stop).toHaveBeenCalledOnce()
    const shortDelay = nodes.find((n) => n.kind === 'delay')!
    expect(shortDelay.delayTime.value).toBe(.006)
    rack.set('echo', 35, 120)
    const echo = nodes.filter((n) => n.kind === 'delay').at(-1)!
    expect(echo.delayTime.value).toBe(.5)
    rack.set('echo', 35, 150)
    expect(echo.delayTime.setTargetAtTime).toHaveBeenLastCalledWith(.4, 1, .018)
    rack.set('delay', 35, 120)
    expect(nodes.filter((n) => n.kind === 'delay').at(-1)!.delayTime.value).toBe(.25)
    rack.set(null, 35, 120)
    expect(nodes[2].gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 1, .018)
    rack.dispose()
    rack.dispose()
    expect(vi.getTimerCount()).toBe(0)
    expect(nodes.filter((n) => n.kind === 'oscillator').every((n) => n.stop.mock.calls.length === 1)).toBe(true)
    expect(nodes.filter((n) => n.kind === 'gain' && n.gain.value < 1 && n.connect.mock.calls.some(([target]) => target.kind === 'delay')).map((n) => n.gain.value)).toEqual([.25, .38, .26])
  })

  it('retains the current effect if creating a replacement fails and allows retry', () => {
    vi.useFakeTimers()
    const { rack, context, nodes } = graph()
    rack.set('phaser', 35, 120)
    const oscillator = nodes.find((n) => n.kind === 'oscillator')!
    context.createDelay.mockImplementationOnce(() => { throw new Error('Device unavailable') })
    expect(() => rack.set('echo', 35, 120)).toThrow('Device unavailable')
    expect(oscillator.stop).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    rack.set('echo', 35, 120)
    vi.advanceTimersByTime(180)
    expect(oscillator.stop).toHaveBeenCalledOnce()
    rack.dispose()
  })
})
