/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import type { PerspectiveCamera, Scene } from 'three'
import type { Mixer } from './Console'
import { buildHardware } from './hardware'

const { render, dispose } = vi.hoisted(() => ({ render: vi.fn(), dispose: vi.fn() }))
vi.mock('three', async importOriginal => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    render = render
    dispose = dispose
    setPixelRatio() {}
    setSize() {}
  },
}))

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function setup() {
  const gradient = { addColorStop: vi.fn() }
  const ctx = {
    translate: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), stroke: vi.fn(), fill: vi.fn(),
    fillRect: vi.fn(), rotate: vi.fn(), fillText: vi.fn(), createConicGradient: () => gradient,
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('DOMMatrix', class {
    m22 = Math.SQRT1_2
    m23 = Math.SQRT1_2
    m33 = Math.SQRT1_2
    m34 = -Math.SQRT1_2 / 1620
  })
  const motion = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', () => motion)
  let pending: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { pending = callback; return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => { pending = undefined })
  function tick(now: number) {
    const callback = pending
    pending = undefined
    callback?.(now)
  }
  document.body.innerHTML = `<div class="cs-table"><div class="cs-unit">
    <div class="cs-deck cs-a"><button class="cs-jog"></button><div class="cs-fx"><div class="cs-dial"></div></div></div>
    <div class="cs-deck cs-b"><button class="cs-jog"></button><div class="cs-fx"><div class="cs-dial"></div></div></div>
    ${['a','b'].map(id => `<div class="cs-channel cs-${id}">
      <div class="cs-knob"><div class="cs-dial"></div></div>
      <div class="cs-knob"><div class="cs-dial"></div></div>
    </div>`).join('')}
    <label class="cs-fader"><input></label>
  </div></div><canvas></canvas>`
  const canvas = document.querySelector('canvas')!
  Object.defineProperties(canvas, { clientWidth: { value: 1280 }, clientHeight: { value: 1080 } })
  Object.defineProperty(document.querySelector('input'), 'offsetWidth', { value: 230 })
  const context = { isContextLost: vi.fn(() => false) }
  const hardware = buildHardware(canvas, context as unknown as WebGL2RenderingContext)
  const idle = { playing: false, tempo: 0, bpm: null, filter: 50, volume: 82 }
  const fx = { selected: null, rate: 50, amount: 35, error: null, pending: false }
  const mixer = { effects: { a: fx, b: fx }, getPlaybackTime: (id: string) => id === 'a' ? 0.5 : 0, crossfader: 0, decks: { a: { ...idle, playing: true, bpm: 120 }, b: idle } } as Mixer
  return { hardware, mixer, tick, context, motion, canvas, ctx }
}

it('projects a matched camera and moves only the playing rotor, selected dial and fader', () => {
  const { hardware, mixer, tick, motion, ctx } = setup()
  hardware.update(mixer, true)
  tick(50)
  const [scene, camera] = render.mock.calls[0] as [Scene, PerspectiveCamera]
  expect(camera.position.z).toBeCloseTo(1620)
  expect(scene.getObjectByName('a-rotor')!.rotation.z).toBeCloseTo(-Math.PI / 2)
  expect(scene.getObjectByName('b-rotor')!.rotation.z).toBeCloseTo(0)
  const next = { ...mixer, crossfader: 70, decks: { ...mixer.decks, a: { ...mixer.decks.a, filter: 100 } } }
  hardware.update(next, false)
  tick(100)
  const angle = () => scene.getObjectByName('a-filter')!.rotation.z
  expect(angle()).toBeLessThan(0)
  expect(angle()).toBeGreaterThan(-Math.PI * 0.75)
  expect(scene.getObjectByName('b-filter')!.rotation.z).toBeCloseTo(0)
  expect(scene.getObjectByName('crossfader')!.position.x).toBe(70)
  motion.matches = true
  tick(150)
  expect(angle()).toBeCloseTo(-Math.PI * 0.75)
  expect(ctx.fillText).toHaveBeenCalledTimes(4)
  hardware.dispose()
  tick(200)
  expect(render).toHaveBeenCalledTimes(3)
  expect(dispose).toHaveBeenCalledOnce()
})

it('redraws just the requested FX rotation even when both platters are stationary', () => {
  const { hardware, mixer, tick, motion } = setup()
  motion.matches = true
  hardware.update(mixer, false)
  tick(10)
  const scene = render.mock.calls[0][0] as Scene
  const angle = (id: string) => scene.getObjectByName(id + '-fx')!.rotation.z
  const a = { ...mixer.effects.a, selected: 'reverb' as const, amount: 75 }
  hardware.update({ ...mixer, effects: { ...mixer.effects, a } }, false)
  tick(40)
  expect(angle('a')).toBeCloseTo(-Math.PI * .375)
  expect(angle('b')).toBeCloseTo(Math.PI * .75)
  const b = { ...mixer.effects.b, selected: 'echo' as const, rate: 100 }
  hardware.update({ ...mixer, effects: { a, b } }, false)
  tick(75)
  expect(angle('b')).toBeCloseTo(-Math.PI * .75)
  expect(angle('a')).toBeCloseTo(-Math.PI * .375)
  hardware.dispose()
})

it('shows a late track map on a stationary platter and follows seeks in reduced motion', () => {
  const { hardware, mixer, tick, motion, ctx } = setup()
  motion.matches = true
  hardware.update(mixer, false)
  tick(10)
  const structure = {
    duration: 120, bands: [{ low: .7, mid: .2, high: .1 }],
    sections: [{ start: 0, kind: 'Build' as const }, { start: 32, kind: 'Drop' as const }],
  }
  const a = { ...mixer.decks.a, duration: 120, currentTime: 25, structure }
  hardware.update({ ...mixer, decks: { ...mixer.decks, a } }, false)
  tick(50)
  expect(ctx.fillText.mock.calls.map(([label]) => label)).toEqual(expect.arrayContaining(['BUILD', '−1:35']))
  hardware.update({ ...mixer, decks: { ...mixer.decks, a: { ...a, currentTime: 32 } } }, false)
  tick(100)
  expect(ctx.fillText.mock.calls.map(([label]) => label)).toEqual(expect.arrayContaining(['DROP', '−1:28']))
  hardware.dispose()
})

it('pauses on context loss and redraws on recovery', () => {
  const { hardware, mixer, context, canvas, tick } = setup()
  context.isContextLost.mockReturnValue(true)
  hardware.update(mixer, false)
  tick(50)
  expect(render).not.toHaveBeenCalled()
  context.isContextLost.mockReturnValue(false)
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  tick(100)
  expect(canvas.dataset.ready).toBe('true')
  expect(render).toHaveBeenCalledOnce()
  hardware.dispose()
})

it('skips meter and clock redraws in reduced motion but still shows knob changes', () => {
  const { hardware, mixer, tick, motion } = setup()
  motion.matches = true
  hardware.update(mixer, false)
  tick(10)
  const a = { ...mixer.decks.a, audioLevel: 48, currentTime: 0.2 }
  hardware.update({ ...mixer, decks: { ...mixer.decks, a } }, false)
  tick(60)
  expect(render).toHaveBeenCalledOnce()
  hardware.update({ ...mixer, decks: { ...mixer.decks, a: { ...a, volume: 42 } } }, false)
  tick(110)
  expect(render).toHaveBeenCalledTimes(2)
  hardware.dispose()
})

it('keeps the controls in view when the CSS table has a parallel projection', () => {
  const { hardware, mixer, tick } = setup()
  vi.stubGlobal('DOMMatrix', class {
    m22 = Math.SQRT1_2
    m23 = Math.SQRT1_2
    m33 = Math.SQRT1_2
    m34 = 0
  })
  hardware.update(mixer, false)
  tick(10)
  const camera = render.mock.calls[0][1] as PerspectiveCamera
  expect(camera.fov).toBeGreaterThan(0)
  expect(camera.fov).toBeLessThan(1)
  expect(camera.near).toBeLessThan(camera.position.z - 540)
  expect(camera.far).toBeGreaterThan(camera.position.z + 540)
  hardware.dispose()
})

it('copies fewer GPU frames for recording while allowing the final frame to settle', () => {
  const { hardware, mixer, tick, canvas, motion } = setup()
  const copied = vi.fn()
  canvas.dataset.capture = 'true'
  canvas.addEventListener('casa-frame', copied)
  hardware.update(mixer, false)
  for (const ms of [0, 16, 32, 48, 64, 80, 96]) tick(ms)
  expect(render).toHaveBeenCalledTimes(7)
  expect(copied).toHaveBeenCalledTimes(3)
  motion.matches = true
  tick(110)
  expect(copied).toHaveBeenCalledTimes(4)
  hardware.dispose()
})
