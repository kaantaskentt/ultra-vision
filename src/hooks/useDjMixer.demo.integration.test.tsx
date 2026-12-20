/** @vitest-environment jsdom */

import { act, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDjMixer } from './useDjMixer'

const bundledDemo = vi.hoisted(() => ({
  loadBundledDemoTracks: vi.fn(),
}))

vi.mock('../lib/bundledDemo', () => ({
  loadBundledDemoTracks: bundledDemo.loadBundledDemoTracks,
}))

type Mixer = ReturnType<typeof useDjMixer>

function Harness({ onUpdate, studio = false }: { onUpdate: (mixer: Mixer) => void; studio?: boolean }) {
  const mixer = useDjMixer(studio)
  useLayoutEffect(() => {
    onUpdate(mixer)
  })
  return null
}

function demoTracks() {
  return [
    {
      bpm: 120,
      file: new File(['deck-a'], 'neon-pulse.wav', { type: 'audio/wav' }),
      title: 'Neon Pulse',
    },
    {
      bpm: 126,
      file: new File(['deck-b'], 'midnight-circuit.wav', { type: 'audio/wav' }),
      title: 'Midnight Circuit',
    },
  ] as const
}

function createAudioElement(readyState = 4) {
  return Object.assign(new EventTarget(), {
    currentTime: 0,
    duration: 180,
    load: vi.fn(),
    loop: false,
    pause: vi.fn(),
    paused: true,
    playbackRate: 1,
    play: vi.fn(() => Promise.resolve()),
    preservesPitch: true,
    readyState,
    src: '',
  }) as unknown as HTMLAudioElement
}

describe('DJ mixer bundled demo lifecycle', () => {
  let container: HTMLDivElement
  let current: Mixer
  let mounted: boolean
  let root: Root

  beforeEach(async () => {
    bundledDemo.loadBundledDemoTracks.mockReset()
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        queueMicrotask(() => callback(performance.now()))
        return 1
      }),
    )
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((file: File) => `blob:${file.name}`),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    })
    ;(
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true

    container = document.createElement('div')
    root = createRoot(container)
    mounted = true
    await act(async () => {
      root.render(<Harness onUpdate={(mixer) => (current = mixer)} />)
    })
  })

  afterEach(async () => {
    if (mounted) await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('reports generation failure and clears the in-flight guard for retry', async () => {
    bundledDemo.loadBundledDemoTracks
      .mockRejectedValueOnce(new Error('Synthesis failed'))
      .mockRejectedValueOnce(new Error('Retry failed'))

    let firstResult = true
    await act(async () => {
      firstResult = await current.loadDemoMix()
    })
    expect(firstResult).toBe(false)
    expect(current.demoLoading).toBe(false)
    expect(current.gestureStatus).toBe('The demo set could not be loaded · try again')

    let retryResult = true
    await act(async () => {
      retryResult = await current.loadDemoMix()
    })
    expect(retryResult).toBe(false)
    expect(bundledDemo.loadBundledDemoTracks).toHaveBeenCalledTimes(2)
  })

  it('keeps generated-track loading failure distinct from synthesis failure', async () => {
    bundledDemo.loadBundledDemoTracks.mockResolvedValueOnce(demoTracks())

    let result = true
    await act(async () => {
      result = await current.loadDemoMix()
    })

    expect(result).toBe(false)
    expect(current.demoLoading).toBe(false)
    expect(current.gestureStatus).toBe('The demo set could not load · try again')
  })

  it('loads the same named looping demo tracks after cooperative generation', async () => {
    const audioA = createAudioElement()
    const audioB = createAudioElement()
    current.setAudioElement('a', audioA)
    current.setAudioElement('b', audioB)
    bundledDemo.loadBundledDemoTracks.mockResolvedValueOnce(demoTracks())

    expect(bundledDemo.loadBundledDemoTracks).not.toHaveBeenCalled()
    let result = false
    await act(async () => {
      result = await current.loadDemoMix()
    })

    expect(result).toBe(true)
    expect(current.demoLoading).toBe(false)
    expect(current.decks.a).toMatchObject({
      bpm: 120,
      loaded: true,
      name: 'Neon Pulse',
    })
    expect(current.decks.b).toMatchObject({
      bpm: 126,
      loaded: true,
      name: 'Midnight Circuit',
    })
    expect(audioA.loop).toBe(true)
    expect(audioB.loop).toBe(true)
    expect(current.gestureStatus).toBe(
      'Demo set loaded · press Start performance',
    )
  })

  it('cues public streams before either map or canplay and keeps manual replacements', async () => {
    vi.stubGlobal('location', { origin: 'https://ultra-vision.vercel.app' })
    let finish!: (response: Response) => void
    const map = new Promise<Response>(resolve => { finish = resolve })
    const fetcher = vi.fn<typeof fetch>(() => map)
    vi.stubGlobal('fetch', fetcher)
    const a = createAudioElement(0), b = createAudioElement(0)
    current.setAudioElement('a', a)
    current.setAudioElement('b', b)
    await act(async () => root.render(<Harness studio onUpdate={mixer => (current = mixer)} />))
    await act(async () => { expect(await current.loadDemoMix()).toBe(true) })
    expect(current.demoLoading).toBe(false)
    expect(a.src).toBe('https://ultra-vision-set.vercel.app/tell-me-something-good.mp3')
    expect(b.src).toBe('https://ultra-vision-set.vercel.app/be-sharp-say-nowt.mp3')
    expect(a.crossOrigin).toBe('anonymous')
    expect(b.crossOrigin).toBe('anonymous')
    expect(a.play).not.toHaveBeenCalled()
    expect(b.play).not.toHaveBeenCalled()
    expect(current.decks.a).toMatchObject({ loaded: true, bpm: 126, duration: 362.9341, authoredBarOffsetSeconds: .002 })
    expect(current.decks.b).toMatchObject({ loaded: true, bpm: 126, duration: 444.0105, authoredBarOffsetSeconds: .24 })
    Object.defineProperty(a, 'duration', { value: Infinity })
    act(() => {
      a.dispatchEvent(new Event('durationchange'))
      current.seek('a', 18)
    })
    expect(a.currentTime).toBe(18)
    expect(current.decks.a.duration).toBeCloseTo(362.9341)
    expect(fetcher.mock.calls.map(args => args[0])).toEqual([
      '/sets/tell-me-something-good.json', '/sets/be-sharp-say-nowt.json',
    ])
    await act(async () => {
      await current.loadFile('a', new File(['own'], 'own.wav', { type: 'audio/wav' }), {
        knownBpm: 120, overview: [.3],
      })
    })
    const replacement = current.decks.a
    await act(async () => { finish(new Response(null, { status: 503 })) })
    expect(current.decks.a).toBe(replacement)
    expect(current.decks.a).toMatchObject({ name: 'own', overview: [.3], bpm: 120 })
    expect(current.decks.b).toMatchObject({ loaded: true, analysisStatus: 'Waveform unavailable · tempo grid ready' })
    act(() => { b.dispatchEvent(new Event('error')) })
    expect(current.decks.b.loaded).toBe(false)
    await act(async () => { expect(await current.retryHostedDeck?.('b')).toBe(true) })
    expect(current.decks.b).toMatchObject({ loaded: true, error: null })
    expect(a.src).toBe('blob:own.wav')
    expect(a.load).toHaveBeenCalledTimes(2)
  })

  it('waits for both bundled tracks to become playable before enabling performance', async () => {
    const audioA = createAudioElement(0)
    const audioB = createAudioElement(0)
    current.setAudioElement('a', audioA)
    current.setAudioElement('b', audioB)
    bundledDemo.loadBundledDemoTracks.mockResolvedValueOnce(demoTracks())

    let pending!: Promise<boolean>
    await act(async () => {
      pending = current.loadDemoMix()
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })
    expect(current.demoLoading).toBe(true)
    expect(current.decks.a.analysisStatus).toBe('Waiting for waveform analysis…')
    expect(current.decks.b.analysisStatus).toBe('Waiting for waveform analysis…')

    let result = false
    await act(async () => {
      audioA.dispatchEvent(new Event('canplay'))
      audioB.dispatchEvent(new Event('canplay'))
      result = await pending
    })

    expect(result).toBe(true)
    expect(current.demoLoading).toBe(false)
    expect(current.gestureStatus).toBe('Demo set loaded · press Start performance')
  })

  it.each([true, false])('allows a slow first decode and bounds a stalled one (ready %s)', async ready => {
    vi.useFakeTimers()
    try {
      const audio = createAudioElement(0)
      current.setAudioElement('a', audio)
      current.setAudioElement('b', createAudioElement())
      bundledDemo.loadBundledDemoTracks.mockResolvedValueOnce(demoTracks())
      let pending!: Promise<boolean>
      await act(async () => {
        pending = current.loadDemoMix()
        for (let index = 0; index < 8; index += 1) await Promise.resolve()
        await vi.advanceTimersByTimeAsync(10_000)
      })
      expect(current.demoLoading).toBe(true)
      await act(async () => {
        if (ready) audio.dispatchEvent(new Event('canplay'))
        else await vi.advanceTimersByTimeAsync(9_000)
        expect(await pending).toBe(ready)
      })
      expect(current.demoLoading).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps media preparation failure recoverable', async () => {
    const audioA = createAudioElement(0)
    const audioB = createAudioElement(0)
    current.setAudioElement('a', audioA)
    current.setAudioElement('b', audioB)
    bundledDemo.loadBundledDemoTracks.mockResolvedValueOnce(demoTracks())

    let pending!: Promise<boolean>
    await act(async () => {
      pending = current.loadDemoMix()
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })

    let result = true
    await act(async () => {
      audioA.dispatchEvent(new Event('error'))
      result = await pending
    })

    expect(result).toBe(false)
    expect(current.demoLoading).toBe(false)
    expect(current.gestureStatus).toBe('The demo set could not be loaded · try again')
  })

  it('rejects a duplicate request and aborts cooperative work on unmount', async () => {
    let generationSignal: AbortSignal | undefined
    bundledDemo.loadBundledDemoTracks.mockImplementationOnce(
      ({ signal }: { signal?: AbortSignal }) =>
        new Promise((_, reject) => {
          generationSignal = signal
          if (signal?.aborted) {
            reject(signal.reason)
            return
          }
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    )

    let pendingResult!: Promise<boolean>
    let duplicateResult!: boolean
    await act(async () => {
      pendingResult = current.loadDemoMix()
      duplicateResult = await current.loadDemoMix()
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
    })

    expect(duplicateResult).toBe(false)
    expect(bundledDemo.loadBundledDemoTracks).toHaveBeenCalledOnce()
    expect(generationSignal?.aborted).toBe(false)

    let result = true
    await act(async () => {
      root.unmount()
      mounted = false
      result = await pendingResult
    })

    expect(result).toBe(false)
    expect(generationSignal?.aborted).toBe(true)
  })

  it('lets a newer manual track choice supersede pending demo generation', async () => {
    const audioA = createAudioElement()
    current.setAudioElement('a', audioA)
    let generationSignal: AbortSignal | undefined
    bundledDemo.loadBundledDemoTracks.mockImplementationOnce(
      ({ signal }: { signal?: AbortSignal }) =>
        new Promise((_, reject) => {
          generationSignal = signal
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    )

    let pendingDemo!: Promise<boolean>
    await act(async () => {
      pendingDemo = current.loadDemoMix()
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })
    expect(generationSignal?.aborted).toBe(false)

    let manualResult = false
    let demoResult = true
    await act(async () => {
      manualResult = await current.loadFile(
        'a',
        new File(['mine'], 'my-track.wav', { type: 'audio/wav' }),
        { knownBpm: 128, title: 'My Track' },
      )
      demoResult = await pendingDemo
    })

    expect(manualResult).toBe(true)
    expect(demoResult).toBe(false)
    expect(generationSignal?.aborted).toBe(true)
    expect(current.demoLoading).toBe(false)
    expect(current.decks.a).toMatchObject({
      bpm: 128,
      loaded: true,
      name: 'My Track',
    })
    expect(audioA.src).toBe('blob:my-track.wav')
  })
})
