/** @vitest-environment jsdom */
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EffectsStrip, HotPads } from './Duo'
import { cameraScale, defaultCameraSize } from './controls'
import { CameraSize } from './CameraSize'
import type { Mixer } from './Console'

let root: Root, host: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

function setup() {
  const deck = { loaded: true, duration: 90, playing: false, loopPending: false }
  const effect = { selected: null, amount: 35, pending: false }
  return {
    activeDeck: 'a', decks: { a: deck }, effects: { a: effect }, airMix: { phase: 'idle' },
    getPlaybackTime: vi.fn(() => 8.25), seek: vi.fn(), toggleEffect: vi.fn(),
  } as unknown as Mixer
}

it('stages FX silently, changes an active effect, and ignores input while the graph loads', () => {
  const mixer = setup()
  const show = () => act(() => root.render(<EffectsStrip mixer={mixer} />))
  show()
  const [prev, next, power] = host.querySelectorAll('button')
  act(() => prev.click())
  expect(host.querySelector('.duo-select b')?.textContent).toBe('delay')
  expect(mixer.toggleEffect).not.toHaveBeenCalled()
  act(() => power.click())
  expect(mixer.toggleEffect).toHaveBeenCalledWith('a', 'delay')
  mixer.effects.a.selected = 'delay'
  show()
  act(() => next.click())
  expect(mixer.toggleEffect).toHaveBeenLastCalledWith('a', 'reverb')
  mixer.effects.a.pending = true
  show()
  act(() => power.click())
  expect(mixer.toggleEffect).toHaveBeenCalledTimes(2)
})

it('saves source time, jumps without pausing, clears one slot and blocks cues during a fade', () => {
  const mixer = setup()
  const play = vi.fn(), update = vi.fn()
  const show = (cues: number[]) => act(() => root.render(
    <HotPads id="a" mixer={mixer} play={play} update={update} cues={cues} />
  ))
  show([2])
  const pad = host.querySelectorAll('button')[1]
  act(() => pad.click())
  expect(update).toHaveBeenCalledWith([2, 8.25])
  expect(play).not.toHaveBeenCalled()
  show([2, 8.25])
  act(() => pad.click())
  expect(mixer.seek).toHaveBeenCalledWith('a', 8.25)
  expect(play).toHaveBeenCalledWith('a')
  mixer.decks.a.playing = true
  show([2, 8.25])
  act(() => pad.click())
  expect(play).toHaveBeenCalledTimes(1)
  act(() => { pad.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true })) })
  expect(update).toHaveBeenLastCalledWith([2, undefined])
  mixer.airMix.phase = 'fading'
  show([2])
  expect(pad.disabled).toBe(true)
})


it('limits camera size, restores the last custom width and resets with Escape', () => {
  function Monitor() {
    const [size, setSize] = useState(defaultCameraSize)
    return <><CameraSize size={size} change={setSize} /><output>{size}</output></>
  }
  act(() => root.render(<Monitor />))
  const button = host.querySelector('button')!
  const size = () => Number(host.querySelector('output')!.textContent)
  const press = (key: string) => act(() => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
  press('Home')
  press('ArrowLeft')
  expect(size()).toBe(0)
  expect(cameraScale(-10)).toBe(cameraScale(0))
  press('ArrowUp')
  act(() => button.click())
  expect(size()).toBe(100)
  expect(cameraScale(size())).toBe(1)
  press('ArrowRight')
  act(() => button.click())
  expect(size()).toBe(10)
  press('Escape')
  expect(size()).toBe(defaultCameraSize)
})
