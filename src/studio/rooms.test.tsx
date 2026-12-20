/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { InstancedMesh, Scene } from 'three'
import type { Mixer } from './Console'
import Terrace from './Terrace'
import VisionLab from './VisionLab'
import { buildRobot } from './robot'
import type { Pose } from './kinematics'

const { render, dispose, runtime } = vi.hoisted(() => ({
  render: vi.fn(),
  dispose: vi.fn(),
  runtime: vi.fn(),
}))
vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    setSize() {}
    render = render
    dispose = dispose
  },
}))
vi.mock('../hooks/useVisionRuntime', () => ({ useVisionRuntime: runtime }))

let root: Root, dom: HTMLDivElement, pending: FrameRequestCallback | undefined
const motion = { matches: false }
const tick = (now: number) =>
  act(() => {
    pending?.(now)
  })
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    pending = fn
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    pending = undefined
  })
  motion.matches = false
  vi.stubGlobal('matchMedia', () => motion)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(),
    fillRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
  dom = document.createElement('div')
  root = createRoot(dom)
})
afterEach(() => {
  act(() => root.unmount())
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  pending = undefined
})

it('moves the 3D fingers on a fresh pose, eases back on loss, releases on exit', () => {
  const pose: { current: Pose | null } = { current: null }
  const clean = buildRobot(document.createElement('canvas'), pose)
  tick(1)
  tick(50)
  const scene: Scene = render.mock.calls[0][0]
  const palm = scene.children.at(-1)!.children.at(-1)!
  const finger = palm.children.at(-1)!
  const start = finger.rotation.x
  pose.current = { side: -1, turn: 0.2, tilt: 0.1, pitch: 0, bend: [0, 0, 0, 0, 1], spread: [0, 0, 0, 0, 0.1], at: 100 }
  tick(100)
  const bent = finger.rotation.x
  expect(bent).toBeGreaterThan(start)
  expect(palm.scale.x).toBe(-1)
  motion.matches = true
  tick(650)
  expect(finger.rotation.x).toBeLessThan(bent)
  clean()
  expect(pending).toBeUndefined()
  expect(dispose).toHaveBeenCalledOnce()
})

it('animates the crowd geometry on the live clock and suspends redraws at rest', () => {
  const deck = { volume: 82, audioLevel: 68, bpm: 120, tempo: 0, playing: true, beats: [] }
  const getPlaybackTime = vi.fn(() => 0.05)
  const mixer = {
    getPlaybackTime,
    readDanceBands: () => ({ level: .2, bass: .1, air: .02 }),
    crossfader: -100,
    decks: { a: deck, b: { ...deck, playing: false } },
  } as unknown as Mixer
  act(() => root.render(<Terrace mixer={mixer} />))
  act(() => {
    dom.querySelector('img')!.dispatchEvent(new Event('load'))
  })
  tick(5)
  tick(50)
  expect(dom.firstElementChild?.getAttribute('data-ready')).toBe('true')
  const scene: Scene = render.mock.calls[0][0]
  const mesh = scene.children.find((m) => m.type === 'Mesh') as InstancedMesh
  expect(mesh.count).toBeGreaterThan(100)
  const before = mesh.instanceMatrix.array.slice(0, 16)
  getPlaybackTime.mockReturnValue(0.15)
  tick(150)
  expect(mesh.instanceMatrix.array.slice(0, 16)).not.toEqual(before)
  expect(getPlaybackTime).toHaveBeenCalledWith('a')
  deck.playing = false
  for (let t = 250; t <= 1250; t += 100) tick(t)
  render.mockClear()
  tick(1350)
  expect(render).not.toHaveBeenCalled()
  motion.matches = true
  deck.playing = true
  tick(1450)
  expect(render).not.toHaveBeenCalled()
  motion.matches = false
  tick(1550)
  expect(render).toHaveBeenCalledOnce()
  act(() => root.render(null))
  expect(dispose).toHaveBeenCalledOnce()
  expect(pending).toBeUndefined()
})

it('shows the lab without a GPU and only starts the camera on request', () => {
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
  const exit = vi.fn(),
    start = vi.fn(),
    stop = vi.fn()
  const analysis = {
    hands: [{}],
    fingerCount: 4,
    faceCount: 1,
    faceLabel: 'Face tracking',
    smileScore: 45,
    eyeOpenScore: 88,
    motionChangedPercent: 7,
    fps: 14,
    motionHistory: [3, 7],
  }
  const vision = { status: 'idle', analysis, start, stop, message: '' }
  runtime.mockReturnValue(vision)
  const refresh = () => act(() => root.render(<VisionLab transport={null} exit={exit} />))
  const press = (name: string) =>
    act(() => {
      Array.from(dom.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === name)!
        .click()
    })
  refresh()
  expect(start).not.toHaveBeenCalled()
  expect(dom.textContent).toContain('Track your fingers')
  press('Start camera')
  expect(start).toHaveBeenCalledOnce()
  vision.status = 'loading'
  refresh()
  press('Cancel')
  expect(stop).toHaveBeenCalledOnce()
  vision.status = 'error'
  vision.message = 'Camera permission denied'
  refresh()
  expect(dom.textContent).toContain(vision.message)
  press('Retry camera')
  vision.status = 'running'
  refresh()
  expect(dom.textContent).toContain('4 fingers')
  press('Face')
  expect(dom.textContent).toContain('Smile 45%')
  press('Motion')
  expect(dom.textContent).toContain('7% changed')
  press('Rooms')
  expect(exit).toHaveBeenCalledOnce()
  expect(stop).toHaveBeenCalledTimes(2)
})

it('takes the short path across the wrap point in both directions for roll and twist', () => {
  const pose = { current: { side: 1, turn: 0, pitch: 0, tilt: 0, bend: Array(5).fill(0), spread: Array(5).fill(0), at: 0 } }
  const clean = buildRobot(document.createElement('canvas'), pose)
  const step = () => tick(pose.current.at += 40)
  step()
  const scene: Scene = render.mock.calls[0][0]
  const palm = scene.children.at(-1)!.children.at(-1)!
  for (const key of ['turn', 'tilt'] as const) {
    for (const sign of [-1, 1]) {
      pose.current[key] = sign * (Math.PI - .04)
      for (let i = 0; i < 16; i++) step()
      const before = palm.quaternion.clone()
      pose.current[key] *= -1
      step()
      expect(palm.quaternion.angleTo(before)).toBeLessThan(.08)
      for (let i = 0; i < 16; i++) step()
      expect(palm.quaternion.angleTo(before)).toBeCloseTo(.08, 3)
      pose.current[key] = 0
      for (let i = 0; i < 16; i++) step()
    }
  }
  clean()
})
