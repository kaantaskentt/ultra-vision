/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import type { Mixer } from './Console'
import { captureMix } from './recording'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup(surface = 'browser') {
  const video = { stop: vi.fn(), getSettings: () => ({ displaySurface: surface }), readyState: 'live' }
  const stream = { getTracks: () => [video], getVideoTracks: () => [video] }
  const getDisplayMedia = vi.fn().mockResolvedValue(stream)
  vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } })
  vi.stubGlobal('MediaStream', class {
    tracks: unknown[]
    constructor(tracks: unknown[]) { this.tracks = tracks }
    getTracks() { return this.tracks }
  })
  const audio = { kind: 'audio' }
  const master = { stream: { getAudioTracks: () => [audio] }, release: vi.fn() }
  const createMasterCapture = vi.fn().mockResolvedValue(master)
  const deck = { name: 'Demo', currentTime: 2, duration: 10, overview: [.4], volume: 78, filter: 50, bpm: 125, audioLevel: 30 }
  const current = () => ({
    createMasterCapture, decks: { a: deck, b: deck }, effects: { a: { selected: 'reverb', amount: 45 }, b: {} },
    activeDeck: 'a', crossfader: 0,
  } as unknown as Mixer)
  const root = document.createElement('div')
  return { current, root, getDisplayMedia, createMasterCapture, master, audio, video, stream }
}

it('combines only the requested video and master mix and releases both', async () => {
  const { current, root, getDisplayMedia, audio, video, master } = setup()
  const capture = await captureMix('tab', root, current, false)
  expect(getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: { displaySurface: 'browser' } }))
  expect(capture.stream.getTracks()).toEqual([video, audio])
  capture.release()
  expect(master.release).toHaveBeenCalledOnce()
  expect(video.stop).toHaveBeenCalledOnce()
})

it('keeps audio-only independent of screen permissions', async () => {
  const { current, root, getDisplayMedia, master } = setup()
  expect(await captureMix('audio', root, current, false)).toBe(master)
  expect(getDisplayMedia).not.toHaveBeenCalled()
})

it('releases a rejected screen and handles cancellation before opening audio', async () => {
  const { current, root, getDisplayMedia, createMasterCapture, video } = setup('monitor')
  await expect(captureMix('tab', root, current, false)).rejects.toThrow('Select the Casa')
  expect(video.stop).toHaveBeenCalledOnce()
  getDisplayMedia.mockRejectedValueOnce(new DOMException('Cancelled', 'NotAllowedError'))
  await expect(captureMix('tab', root, current, false)).rejects.toThrow('cancelled')
  expect(createMasterCapture).not.toHaveBeenCalled()
})

it('stops sharing if the master fails or the tab has already closed', async () => {
  const { current, root, createMasterCapture, video } = setup()
  createMasterCapture.mockRejectedValueOnce(Error('No master'))
  await expect(captureMix('tab', root, current, false)).rejects.toThrow('No master')
  video.readyState = 'ended'
  await expect(captureMix('tab', root, current, false)).rejects.toThrow('No video')
  expect(video.stop).toHaveBeenCalledTimes(2)
  expect(createMasterCapture).toHaveBeenCalledOnce()
})

it.each([false, true])('renders the studio, respecting camera opt-in %s and releasing the frame loop', async include => {
  const { current, root, stream, video, master, getDisplayMedia } = setup()
  const webcam = document.createElement('video')
  Object.defineProperties(webcam, { videoWidth: { value: 640 }, videoHeight: { value: 480 },
    srcObject: { value: {} }, readyState: { value: 3 } })
  const hardware = document.createElement('canvas')
  const control = document.createElement('div')
  vi.spyOn(root, 'querySelector').mockImplementation(selector => {
    if (selector === '.cs-mirror video') return webcam
    if (selector === '.cs-hardware') return hardware
    return control
  })
  const ctx = {
    beginPath: vi.fn(), fill: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(), roundRect: vi.fn(),
    fillText: vi.fn(), setTransform: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), createLinearGradient: () => ({ addColorStop: vi.fn() }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function(this: HTMLCanvasElement) {
    Object.defineProperty(this, 'captureStream', { value: () => stream })
    return ctx as unknown as CanvasRenderingContext2D
  })
  const request = vi.fn().mockReturnValue(42)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', request)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const capture = await captureMix('studio', root, current, include)
  expect(getDisplayMedia).not.toHaveBeenCalled()
  expect(ctx.drawImage.mock.calls.some(([src]) => src === webcam)).toBe(include)
  expect(ctx.fillText.mock.calls.some(([label]) => label === 'REVERB 45%')).toBe(true)
  window.dispatchEvent(new Event('resize'))
  hardware.dataset.ready = 'true'
  hardware.dispatchEvent(new Event('casa-frame'))
  request.mock.calls[0][0](performance.now() + 100)
  expect(ctx.drawImage).toHaveBeenCalledWith(hardware, 0, 0)
  capture.release()
  expect(cancel).toHaveBeenCalledWith(42)
  expect(hardware.dataset.capture).toBeUndefined()
  expect(master.release).toHaveBeenCalledOnce()
  expect(video.stop).toHaveBeenCalledOnce()
})
