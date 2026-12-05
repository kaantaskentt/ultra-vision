/** @vitest-environment jsdom */

import { act, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cameraErrorMessage, HAND_MODEL, useVisionRuntime } from './useVisionRuntime'

const mediaPipe = vi.hoisted(() => ({
  drawingContexts: [] as CanvasRenderingContext2D[],
  connectorContexts: [] as CanvasRenderingContext2D[],
  landmarkContexts: [] as CanvasRenderingContext2D[],
  closeHandLandmarker: vi.fn(),
  createHandLandmarker: vi.fn(),
  detectHand: vi.fn(),
  resolveFileset: vi.fn(),
}))

function hexBuffer(hex: string) {
  return Uint8Array.from(hex.match(/.{2}/g) ?? [], (byte) => Number.parseInt(byte, 16)).buffer
}

vi.mock('@mediapipe/tasks-vision', () => {
  class DrawingUtils {
    private readonly context: CanvasRenderingContext2D

    constructor(context: CanvasRenderingContext2D) {
      this.context = context
      mediaPipe.drawingContexts.push(context)
    }

    drawConnectors() {
      mediaPipe.connectorContexts.push(this.context)
    }

    drawLandmarks() {
      mediaPipe.landmarkContexts.push(this.context)
    }
  }

  return {
    DrawingUtils,
    FilesetResolver: {
      forVisionTasks: mediaPipe.resolveFileset,
    },
    HandLandmarker: {
      HAND_CONNECTIONS: [],
      createFromOptions: mediaPipe.createHandLandmarker,
    },
    FaceLandmarker: {
      FACE_LANDMARKS_TESSELATION: [],
      createFromOptions: vi.fn(() => Promise.reject(new Error('Face tracking is disabled.'))),
    },
  }
})

type Runtime = ReturnType<typeof useVisionRuntime>

function Harness({
  onUpdate,
  onGestureFrame,
}: {
  onUpdate: (runtime: Runtime) => void
  onGestureFrame: Parameters<typeof useVisionRuntime>[0]['onGestureFrame']
}) {
  const runtime = useVisionRuntime({
    enableFace: false,
    targetColor: 'purple',
    onGestureFrame,
  })
  useLayoutEffect(() => {
    onUpdate(runtime)
  })
  return null
}

function createVideo(currentTime = 12.5) {
  return {
    srcObject: null,
    currentTime,
    readyState: HTMLMediaElement.HAVE_ENOUGH_DATA,
    videoWidth: 640,
    videoHeight: 360,
    pause: vi.fn(),
    play: vi.fn(() => Promise.resolve()),
  } as unknown as HTMLVideoElement
}

function createCanvas() {
  const context = {
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
  } as unknown as HTMLCanvasElement
  return { canvas, context }
}

function createStream() {
  let readyState: MediaStreamTrackState = 'live'
  const track = Object.assign(new EventTarget(), {
    kind: 'video',
    stop: vi.fn(() => {
      readyState = 'ended'
    }),
  }) as unknown as MediaStreamTrack & { stop: ReturnType<typeof vi.fn> }
  Object.defineProperty(track, 'readyState', {
    configurable: true,
    get: () => readyState,
  })
  return {
    stream: {
      getTracks: () => [track],
      getVideoTracks: () => [track],
      getAudioTracks: () => [],
    } as unknown as MediaStream,
    track,
    end: () => {
      readyState = 'ended'
      track.dispatchEvent(new Event('ended'))
    },
  }
}

function createDeferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })
  return { promise, resolve, reject }
}

describe('camera error recovery messages', () => {
  it.each([
    [
      'NotAllowedError',
      'Camera permission was blocked. Allow access in your browser, then try again.',
    ],
    ['NotFoundError', 'No camera was found on this device.'],
    ['NotReadableError', 'Another app is currently using the camera.'],
    [
      'AbortError',
      'Camera startup was interrupted. Check the connection, then try again.',
    ],
    [
      'OverconstrainedError',
      'This camera cannot provide the requested video settings. Try another camera or refresh.',
    ],
    [
      'SecurityError',
      "Browser security settings blocked the camera. Check this site's permission, then try again.",
    ],
    ['NotSupportedError', 'Camera access is not supported in this browser.'],
    ['TimeoutError', 'The camera connected, but its video did not start. Retry the camera or continue without it.'],
  ])('maps %s to an actionable recovery message', (name, message) => {
    expect(cameraErrorMessage(new DOMException('Camera failed.', name), true)).toBe(message)
  })

  it('prioritizes the secure-context requirement and preserves model-load guidance', () => {
    expect(cameraErrorMessage(new DOMException('Blocked.', 'SecurityError'), false)).toBe(
      'Camera access needs HTTPS or localhost.',
    )
    expect(cameraErrorMessage(new Error('WASM network fetch failed'), true)).toBe(
      'The local vision runtime could not load. Check your connection and retry.',
    )
  })

  it('uses a safe generic recovery for an unknown failure', () => {
    expect(cameraErrorMessage({ name: 'UnknownError' }, true)).toBe(
      'The camera could not start. Refresh the page and try again.',
    )
  })
})

describe('vision runtime camera lifecycle integration', () => {
  let root: Root
  let runtime: Runtime
  let container: HTMLDivElement
  let animationFrames: Map<number, FrameRequestCallback>
  let nextAnimationId: number
  let streams: ReturnType<typeof createStream>[]
  let onGestureFrame: Parameters<typeof useVisionRuntime>[0]['onGestureFrame']
  let modelFetch: ReturnType<typeof vi.fn>
  let getUserMedia: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.useFakeTimers()
    mediaPipe.drawingContexts.length = 0
    mediaPipe.connectorContexts.length = 0
    mediaPipe.landmarkContexts.length = 0
    mediaPipe.closeHandLandmarker.mockClear()
    mediaPipe.resolveFileset.mockReset()
    mediaPipe.resolveFileset.mockResolvedValue({})
    mediaPipe.createHandLandmarker.mockReset()
    mediaPipe.createHandLandmarker.mockImplementation(() =>
      Promise.resolve({
        close: mediaPipe.closeHandLandmarker,
        detectForVideo: mediaPipe.detectHand,
      }),
    )
    mediaPipe.detectHand.mockReset()
    const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
    mediaPipe.detectHand.mockReturnValue({
      landmarks: [landmarks],
      worldLandmarks: [landmarks],
      handedness: [[{ categoryName: 'Right' }]],
      handednesses: [[{ categoryName: 'Right' }]],
    })

    streams = [createStream(), createStream()]
    onGestureFrame = vi.fn()
    modelFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url !== HAND_MODEL.url) {
        throw new Error(`Unexpected fetch in vision runtime integration test: ${url}`)
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(HAND_MODEL.bytes),
      }
    })
    vi.stubGlobal('fetch', modelFetch)
    vi.stubGlobal('crypto', {
      subtle: {
        digest: vi.fn(async (_algorithm: AlgorithmIdentifier, data: BufferSource) => {
          const bytes = ArrayBuffer.isView(data) ? data.byteLength : data.byteLength
          if (bytes !== HAND_MODEL.bytes) {
            throw new Error(`Unexpected model digest length: ${bytes}`)
          }
          return hexBuffer(HAND_MODEL.sha256)
        }),
      },
    })
    let streamIndex = 0
    getUserMedia = vi.fn(() => Promise.resolve(streams[streamIndex++].stream))
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
      },
    })

    animationFrames = new Map()
    nextAnimationId = 1
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        const id = nextAnimationId++
        animationFrames.set(id, callback)
        return id
      }),
    )
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn((id: number) => animationFrames.delete(id)),
    )
    ;(
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true

    container = document.createElement('div')
    root = createRoot(container)
    await act(async () => {
      root.render(
        <Harness
          onUpdate={(nextRuntime) => (runtime = nextRuntime)}
          onGestureFrame={onGestureFrame}
        />,
      )
      vi.advanceTimersByTime(1_000)
    })
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('rebinds the live stream and overlay across screen remounts and camera restarts', async () => {
    const videoA = createVideo()
    const videoB = createVideo()
    const canvasA = createCanvas()
    const canvasB = createCanvas()

    await act(async () => {
      runtime.setVideoElement(videoA)
      runtime.setCanvasElement(canvasA.canvas)
      await runtime.start()
    })

    expect(runtime.status).toBe('running')
    expect(modelFetch).toHaveBeenCalledOnce()
    expect(modelFetch).toHaveBeenCalledWith(HAND_MODEL.url, {
      cache: 'force-cache',
      credentials: 'omit',
      mode: 'cors',
      referrerPolicy: 'no-referrer',
    })
    expect(mediaPipe.drawingContexts).toEqual([canvasA.context])
    expect(mediaPipe.connectorContexts).toEqual([canvasA.context])
    expect(mediaPipe.landmarkContexts).toEqual([canvasA.context])
    expect(videoA.srcObject).toBe(streams[0].stream)
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    })

    await act(async () => {
      runtime.setVideoElement(null)
      runtime.setCanvasElement(null)
      runtime.setVideoElement(videoB)
      runtime.setCanvasElement(canvasB.canvas)
      const nextFrame = animationFrames.entries().next().value as
        | [number, FrameRequestCallback]
        | undefined
      if (!nextFrame) throw new Error('The running camera should request another frame.')
      animationFrames.delete(nextFrame[0])
      nextFrame[1](performance.now())
    })

    expect(videoA.pause).toHaveBeenCalledTimes(1)
    expect(videoA.srcObject).toBeNull()
    expect(videoB.srcObject).toBe(streams[0].stream)
    expect(mediaPipe.drawingContexts).toEqual([canvasA.context, canvasB.context])
    expect(mediaPipe.connectorContexts).toEqual([canvasA.context, canvasB.context])

    await act(async () => runtime.stop())
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(videoB.srcObject).toBeNull()

    await act(async () => runtime.start())
    expect(runtime.status).toBe('running')
    expect(videoB.srcObject).toBe(streams[1].stream)
    expect(mediaPipe.drawingContexts).toEqual([
      canvasA.context,
      canvasB.context,
      canvasB.context,
    ])
    expect(mediaPipe.connectorContexts).toEqual([
      canvasA.context,
      canvasB.context,
      canvasB.context,
    ])
  })

  it('prefers native CPU inference when WebGL reports a software renderer', async () => {
    const loseContext = vi.fn()
    vi.stubGlobal('WebGL2RenderingContext', class {})
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      getExtension: (key: string) => key === 'WEBGL_debug_renderer_info'
        ? { UNMASKED_RENDERER_WEBGL: 37_446 }
        : { loseContext },
      getParameter: () => 'ANGLE (Google, SwiftShader driver)',
    } as unknown as WebGL2RenderingContext)
    try {
      await act(async () => {
        runtime.setVideoElement(createVideo())
        runtime.setCanvasElement(createCanvas().canvas)
        await runtime.start()
      })
      expect(runtime.status).toBe('running')
      expect(mediaPipe.createHandLandmarker).toHaveBeenCalledOnce()
      expect(mediaPipe.createHandLandmarker.mock.calls[0][1].baseOptions.delegate).toBe('CPU')
      expect(loseContext).toHaveBeenCalledOnce()
    } finally {
      getContext.mockRestore()
    }
  })

  it('keeps tracking when a fresh video timestamp arrives after a slow frame', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
    })
    const gestureCallsAfterStart = vi.mocked(onGestureFrame).mock.calls.length

    await act(async () => {
      vi.advanceTimersByTime(500)
      const duplicateFrame = animationFrames.entries().next().value as
        | [number, FrameRequestCallback]
        | undefined
      if (!duplicateFrame) throw new Error('The running camera should request another frame.')
      animationFrames.delete(duplicateFrame[0])
      duplicateFrame[1](performance.now())
    })
    expect(runtime.status).toBe('running')
    expect(onGestureFrame).toHaveBeenCalledTimes(gestureCallsAfterStart)

    video.currentTime += 1 / 30
    await act(async () => {
      vi.advanceTimersByTime(700)
      const freshFrame = animationFrames.entries().next().value as
        | [number, FrameRequestCallback]
        | undefined
      if (!freshFrame) throw new Error('The running camera should request another frame.')
      animationFrames.delete(freshFrame[0])
      freshFrame[1](performance.now())
    })

    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
    expect(onGestureFrame).toHaveBeenCalledTimes(gestureCallsAfterStart + 1)
    expect(onGestureFrame).toHaveBeenLastCalledWith(expect.objectContaining({ detected: true }))
  })

  it('allows a replacement view to attach before judging its camera frames', async () => {
    const video = createVideo()
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(createCanvas().canvas)
      await runtime.start()
    })
    const replacement = createVideo(0)
    Object.defineProperty(replacement, 'readyState', { configurable: true, value: 0 })
    await act(async () => {
      vi.advanceTimersByTime(900)
      runtime.setVideoElement(replacement)
      runtime.setCanvasElement(createCanvas().canvas)
      vi.advanceTimersByTime(200)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(runtime.status).toBe('running')
    Object.defineProperty(replacement, 'readyState', { value: HTMLMediaElement.HAVE_ENOUGH_DATA })
    await act(async () => {
      vi.advanceTimersByTime(100)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
  })

  it('does not count synchronous inference work as a frozen camera', async () => {
    const video = createVideo()
    const result = mediaPipe.detectHand.getMockImplementation()!()
    mediaPipe.detectHand.mockImplementationOnce(() => {
      vi.advanceTimersByTime(1_200)
      return result
    })
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(createCanvas().canvas)
      await runtime.start()
      vi.advanceTimersByTime(20)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(1_000)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(runtime.status).toBe('error')
    expect(streams[0].track.stop).toHaveBeenCalledOnce()
  })

  it('leaves an input and rendering window after slow synchronous inference', async () => {
    const video = createVideo()
    const result = mediaPipe.detectHand.getMockImplementation()!()
    mediaPipe.detectHand.mockImplementationOnce(() => {
      vi.advanceTimersByTime(120)
      return result
    })
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(createCanvas().canvas)
      await runtime.start()
    })
    await act(async () => {
      video.currentTime += 1 / 30
      vi.advanceTimersByTime(30)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(mediaPipe.detectHand).toHaveBeenCalledOnce()
    await act(async () => {
      video.currentTime += 1 / 30
      vi.advanceTimersByTime(31)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(mediaPipe.detectHand).toHaveBeenCalledTimes(2)
    expect(runtime.status).toBe('running')
  })

  it('processes a fresh frame just after the inference cap opens', async () => {
    const video = createVideo()
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(createCanvas().canvas)
      await runtime.start()
    })

    async function presentAfter(milliseconds: number) {
      await act(async () => {
        vi.advanceTimersByTime(milliseconds)
        const next = animationFrames.entries().next().value!
        animationFrames.delete(next[0])
        next[1](performance.now())
      })
    }
    video.currentTime += 1 / 30
    await presentAfter(32)
    expect(mediaPipe.detectHand).toHaveBeenCalledOnce()
    await presentAfter(2)
    expect(mediaPipe.detectHand).toHaveBeenCalledTimes(2)
  })

  it('releases stale control after a browser pause and resumes when video advances', async () => {
    const video = createVideo()
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(createCanvas().canvas)
      await runtime.start()
      vi.advanceTimersByTime(2_000)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
    expect(onGestureFrame).toHaveBeenLastCalledWith(expect.objectContaining({ detected: false }))
    expect(runtime.analysis.hands).toEqual([])

    await act(async () => {
      video.currentTime += 1 / 30
      vi.advanceTimersByTime(34)
      const frame = animationFrames.entries().next().value!
      animationFrames.delete(frame[0])
      frame[1](performance.now())
    })
    expect(runtime.status).toBe('running')
    expect(onGestureFrame).toHaveBeenLastCalledWith(expect.objectContaining({ detected: true }))
  })

  it('caps inference across the stall window, observes faster timestamps, then releases a freeze once', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
    })
    expect(mediaPipe.detectHand).toHaveBeenCalledTimes(1)

    await act(async () => {
      for (let index = 0; index < 66; index += 1) {
        video.currentTime += 1 / 60
        vi.advanceTimersByTime(17)
        const frame = animationFrames.entries().next().value as
          | [number, FrameRequestCallback]
          | undefined
        if (!frame) throw new Error('The running camera should request another frame.')
        animationFrames.delete(frame[0])
        frame[1](performance.now())
      }
    })

    expect(mediaPipe.detectHand.mock.calls.length).toBeGreaterThanOrEqual(33)
    expect(mediaPipe.detectHand.mock.calls.length).toBeLessThanOrEqual(35)
    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
    const gestureCallsBeforeFreeze = vi.mocked(onGestureFrame).mock.calls.length

    await act(async () => {
      for (let index = 0; index < 2; index += 1) {
        vi.advanceTimersByTime(550)
        const frozenFrame = animationFrames.entries().next().value!
        animationFrames.delete(frozenFrame[0])
        frozenFrame[1](performance.now())
      }
    })

    expect(runtime.status).toBe('error')
    expect(streams[0].track.stop).toHaveBeenCalledOnce()
    expect(onGestureFrame).toHaveBeenCalledTimes(gestureCallsBeforeFreeze + 1)
    expect(onGestureFrame).toHaveBeenLastCalledWith(expect.objectContaining({ detected: false }))
  })

  it('retries vision startup after the lazy fileset loader fails', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()
    mediaPipe.resolveFileset
      .mockRejectedValueOnce(new Error('WASM unavailable'))
      .mockResolvedValueOnce({})

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
    })

    expect(runtime.status).toBe('error')
    expect(runtime.message).toBe(
      'The local vision runtime could not load. Check your connection and retry.',
    )
    expect(getUserMedia).not.toHaveBeenCalled()

    await act(async () => runtime.start())

    expect(mediaPipe.resolveFileset).toHaveBeenCalledTimes(2)
    expect(getUserMedia).toHaveBeenCalledOnce()
    expect(runtime.status).toBe('running')
    expect(video.srcObject).toBe(streams[0].stream)
  })

  it('releases gesture control once and exposes a recoverable error when video frames freeze', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
    })
    expect(onGestureFrame).toHaveBeenLastCalledWith(expect.objectContaining({ detected: true }))
    const gestureCallsAfterStart = vi.mocked(onGestureFrame).mock.calls.length

    await act(async () => {
      for (let index = 0; index < 2; index += 1) {
        vi.advanceTimersByTime(500)
        const frozenFrame = animationFrames.entries().next().value!
        animationFrames.delete(frozenFrame[0])
        frozenFrame[1](performance.now())
      }
    })

    expect(runtime.status).toBe('error')
    expect(runtime.message).toBe(
      'Camera frames stopped updating. Gesture controls were released; start the camera to reconnect.',
    )
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(video.srcObject).toBeNull()
    expect(animationFrames.size).toBe(0)
    expect(onGestureFrame).toHaveBeenCalledTimes(gestureCallsAfterStart + 1)
    expect(onGestureFrame).toHaveBeenLastCalledWith({
      detected: false,
      x: 0.5,
      y: 0.5,
      wristAngle: 0,
      openFingers: 0,
    })

    await act(async () => {
      vi.advanceTimersByTime(5_000)
    })
    expect(onGestureFrame).toHaveBeenCalledTimes(gestureCallsAfterStart + 1)

    await act(async () => runtime.start())
    expect(runtime.status).toBe('running')
    expect(video.srcObject).toBe(streams[1].stream)
    expect(onGestureFrame).toHaveBeenLastCalledWith(expect.objectContaining({ detected: true }))
  })

  it('recovers onto a new camera view even when the old play request never settles', async () => {
    const pendingPlay = createDeferred()
    const videoA = createVideo()
    const videoB = createVideo()
    const canvasA = createCanvas()
    const canvasB = createCanvas()
    videoA.play = vi.fn(() => pendingPlay.promise)

    let startPromise!: Promise<void>
    await act(async () => {
      runtime.setVideoElement(videoA)
      runtime.setCanvasElement(canvasA.canvas)
      startPromise = runtime.start()
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
    })
    expect(videoA.play).toHaveBeenCalledTimes(1)

    await act(async () => {
      runtime.setVideoElement(null)
      runtime.setCanvasElement(null)
      runtime.setVideoElement(videoB)
      runtime.setCanvasElement(canvasB.canvas)
      await startPromise
    })

    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
    expect(videoA.pause).toHaveBeenCalledTimes(1)
    expect(videoA.srcObject).toBeNull()
    expect(videoB.srcObject).toBe(streams[0].stream)
    expect(videoB.play).toHaveBeenCalled()
    expect(mediaPipe.drawingContexts).toEqual([canvasB.context])
  })

  it('times out stalled playback, releases the stream, and allows a fresh retry', async () => {
    const pendingPlay = createDeferred()
    const video = createVideo()
    video.play = vi.fn(() => pendingPlay.promise)
    let startPromise!: Promise<void>
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(createCanvas().canvas)
      startPromise = runtime.start()
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
    })
    expect(runtime.message).toBe('Camera connected · waiting for video to start…')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
      await startPromise
    })
    expect(runtime.status).toBe('error')
    expect(runtime.message).toContain('video did not start')
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(video.srcObject).toBeNull()
    expect(animationFrames.size).toBe(0)

    await act(async () => {
      pendingPlay.resolve()
      await Promise.resolve()
    })
    expect(runtime.status).toBe('error')
    video.play = vi.fn(() => Promise.resolve())
    await act(async () => runtime.start())
    expect(runtime.status).toBe('running')
    expect(video.srcObject).toBe(streams[1].stream)
  })

  it('immediately cancels stalled playback without waiting for the browser play promise', async () => {
    const video = createVideo()
    video.play = vi.fn(() => new Promise<void>(() => {}))
    let startPromise!: Promise<void>
    await act(async () => {
      runtime.setVideoElement(video)
      startPromise = runtime.start()
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
    })
    expect(video.play).toHaveBeenCalledOnce()
    await act(async () => {
      runtime.stop()
      await startPromise
    })
    expect(runtime.status).toBe('idle')
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(video.srcObject).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => vi.advanceTimersByTime(15_000))
    expect(runtime.status).toBe('idle')
  })

  it('does not time out the permission prompt and releases a stream granted after cancellation', async () => {
    let resolvePermission!: (stream: MediaStream) => void
    getUserMedia.mockReturnValueOnce(new Promise<MediaStream>((resolve) => { resolvePermission = resolve }))
    let startPromise!: Promise<void>
    await act(async () => {
      runtime.setVideoElement(createVideo())
      startPromise = runtime.start()
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(runtime.status).toBe('loading')
    expect(runtime.message).toContain('requesting camera permission')
    await act(async () => {
      runtime.stop()
      resolvePermission(streams[0].stream)
      await startPromise
    })
    expect(runtime.status).toBe('idle')
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
  })

  it('stops the owned stream when playback fails on the current running view', async () => {
    const videoA = createVideo()
    const videoB = createVideo()
    const canvasA = createCanvas()
    const canvasB = createCanvas()

    await act(async () => {
      runtime.setVideoElement(videoA)
      runtime.setCanvasElement(canvasA.canvas)
      await runtime.start()
    })

    videoB.play = vi.fn(() =>
      Promise.reject(new DOMException('Playback was interrupted.', 'AbortError')),
    )
    await act(async () => {
      runtime.setVideoElement(null)
      runtime.setCanvasElement(null)
      runtime.setVideoElement(videoB)
      runtime.setCanvasElement(canvasB.canvas)
      await Promise.resolve()
    })

    expect(runtime.status).toBe('error')
    expect(runtime.message).toBe(
      'The camera view was interrupted. Start the camera to try again.',
    )
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(videoB.srcObject).toBeNull()
  })

  it('ignores an aborted StrictMode attachment after the same video element is reattached', async () => {
    const stalePlay = createDeferred()
    const videoA = createVideo()
    const videoB = createVideo()
    const canvasA = createCanvas()
    const canvasB = createCanvas()

    await act(async () => {
      runtime.setVideoElement(videoA)
      runtime.setCanvasElement(canvasA.canvas)
      await runtime.start()
    })

    videoB.play = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => stalePlay.promise)
      .mockResolvedValue(undefined)

    await act(async () => {
      runtime.setVideoElement(null)
      runtime.setCanvasElement(null)
      runtime.setVideoElement(videoB)
      runtime.setCanvasElement(canvasB.canvas)
      runtime.setVideoElement(null)
      runtime.setVideoElement(videoB)
    })
    expect(videoB.play).toHaveBeenCalledTimes(2)

    await act(async () => {
      stalePlay.reject(new DOMException('Playback was interrupted.', 'AbortError'))
      await Promise.resolve()
    })

    expect(runtime.status).toBe('running')
    expect(streams[0].track.stop).not.toHaveBeenCalled()
    expect(videoB.srcObject).toBe(streams[0].stream)
  })

  it('moves to a recoverable error when the active camera track ends, then starts a fresh stream', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
    })
    expect(runtime.status).toBe('running')

    await act(async () => {
      streams[0].end()
    })

    expect(runtime.status).toBe('error')
    expect(runtime.message).toBe(
      'The camera stopped unexpectedly. Reconnect or re-enable it, then start the camera again.',
    )
    expect(video.srcObject).toBeNull()
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(animationFrames.size).toBe(0)
    expect(onGestureFrame).toHaveBeenLastCalledWith({
      detected: false,
      x: 0.5,
      y: 0.5,
      wristAngle: 0,
      openFingers: 0,
    })

    await act(async () => runtime.start())

    expect(runtime.status).toBe('running')
    expect(video.srcObject).toBe(streams[1].stream)
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(streams[1].track.stop).not.toHaveBeenCalled()
  })

  it('rejects a stream whose camera track already ended before it could attach', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()
    streams[0].end()

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
    })

    expect(runtime.status).toBe('error')
    expect(runtime.message).toContain('camera stopped unexpectedly')
    expect(video.play).not.toHaveBeenCalled()
    expect(video.srcObject).toBeNull()
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
  })

  it('ignores a stale ended event after stop and restart', async () => {
    const video = createVideo()
    const { canvas } = createCanvas()

    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      await runtime.start()
      runtime.stop()
      await runtime.start()
    })
    expect(runtime.status).toBe('running')

    await act(async () => {
      streams[0].end()
    })

    expect(runtime.status).toBe('running')
    expect(video.srcObject).toBe(streams[1].stream)
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
    expect(streams[1].track.stop).not.toHaveBeenCalled()
  })

  it('keeps the ended-track error when a pending play request settles later', async () => {
    const pendingPlay = createDeferred()
    const video = createVideo()
    const { canvas } = createCanvas()
    video.play = vi.fn(() => pendingPlay.promise)

    let startPromise!: Promise<void>
    await act(async () => {
      runtime.setVideoElement(video)
      runtime.setCanvasElement(canvas)
      startPromise = runtime.start()
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
    })

    await act(async () => {
      streams[0].end()
    })
    expect(runtime.status).toBe('error')

    await act(async () => {
      pendingPlay.resolve()
      await startPromise
    })

    expect(runtime.status).toBe('error')
    expect(runtime.message).toContain('camera stopped unexpectedly')
    expect(video.srcObject).toBeNull()
    expect(streams[0].track.stop).toHaveBeenCalledTimes(1)
  })

  it('reports unsupported camera APIs without attempting model or device startup', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    })

    await act(async () => runtime.start())

    expect(runtime.status).toBe('error')
    expect(runtime.message).toBe('Camera access is not supported in this browser.')
  })
})
