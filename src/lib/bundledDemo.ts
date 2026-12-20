import type { Structure } from './trackStructure'
import {
  MIDNIGHT_CIRCUIT_OVERVIEW,
  NEON_PULSE_OVERVIEW,
} from './bundledDemoWaveforms'

export type BundledDemoAsset = {
  beatsPerBar: 4
  bpm: number
  fileName: string
  firstBarSeconds: number
  path: `/demo/${string}.mp3`
  overview: readonly number[]
  title: string
}

export type BundledDemoTrack = {
  authoredDropSeconds?: number
  structure?: Structure
  beatsPerBar: 4
  bpm: number
  file: File
  firstBarSeconds: number
  overview: readonly number[]
  title: string
}

export type BundledDemoLoadOptions = {
  studio?: boolean
  fetcher?: typeof fetch
  signal?: AbortSignal
}

export const BUNDLED_DEMO_ASSETS: readonly BundledDemoAsset[] = Object.freeze([
  Object.freeze({
    beatsPerBar: 4,
    bpm: 120,
    fileName: 'neon-pulse.mp3',
    firstBarSeconds: 0,
    overview: NEON_PULSE_OVERVIEW,
    path: '/demo/neon-pulse.mp3',
    title: 'Neon Pulse',
  }),
  Object.freeze({
    beatsPerBar: 4,
    bpm: 126,
    fileName: 'midnight-circuit.mp3',
    firstBarSeconds: 0,
    overview: MIDNIGHT_CIRCUIT_OVERVIEW,
    path: '/demo/midnight-circuit.mp3',
    title: 'Midnight Circuit',
  }),
])

function throwIfAborted(signal?: AbortSignal) {
  if (!signal?.aborted) return
  if (signal.reason !== undefined) throw signal.reason
  throw new DOMException('Bundled demo loading was cancelled.', 'AbortError')
}

async function loadBundledDemoAsset(
  asset: BundledDemoAsset,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<BundledDemoTrack> {
  throwIfAborted(signal)
  const response = await fetcher(asset.path, {
    credentials: 'same-origin',
    signal,
  })
  throwIfAborted(signal)

  if (!response.ok) {
    const status = response.statusText
      ? `${response.status} ${response.statusText}`
      : String(response.status)
    throw new Error(`Could not load bundled demo "${asset.title}" (HTTP ${status}).`)
  }

  const blob = await response.blob()
  throwIfAborted(signal)
  if (blob.size === 0) {
    throw new Error(`Bundled demo "${asset.title}" is empty.`)
  }

  return {
    // Both generated loops return to full drums after seven bars (demoAudio.ts).
    authoredDropSeconds: asset.firstBarSeconds + 7 * asset.beatsPerBar * 60 / asset.bpm,
    beatsPerBar: asset.beatsPerBar,
    bpm: asset.bpm,
    file: new File([blob], asset.fileName, {
      lastModified: 0,
      type: blob.type || 'audio/mpeg',
    }),
    firstBarSeconds: asset.firstBarSeconds,
    overview: asset.overview,
    title: asset.title,
  }
}

export async function loadBundledDemoTracks(
  options: BundledDemoLoadOptions = {},
): Promise<[BundledDemoTrack, BundledDemoTrack]> {
  throwIfAborted(options.signal)
  const fetcher = options.fetcher ?? fetch
  if (globalThis.location?.origin === 'https://ultra-vision.vercel.app') {
    const { loadHostedSet } = await import('./hostedSet')
    throwIfAborted(options.signal)
    return loadHostedSet(fetcher, options.signal)
  }
  if (import.meta.env.DEV && options.studio) {
    const readDeck = async (id: string): Promise<BundledDemoTrack | null> => {
      const response = await fetcher('/__casa_local/' + id, {
        headers: { 'X-Casa-Set': '1' }, signal: options.signal, mode: 'same-origin', cache: 'no-store',
      })
      if (response.status === 204) return null
      const blob = await response.blob()
      if (!response.ok || !blob.size || blob.type !== 'audio/mpeg') throw Error('Local studio track unavailable')
      const title = decodeURIComponent(response.headers.get('X-Casa-Title') ?? '')
      return {
        title, file: new File([blob], title + '.mp3', { type: blob.type }),
        bpm: Number(response.headers.get('X-Casa-BPM')), beatsPerBar: 4,
        firstBarSeconds: Number(response.headers.get('X-Casa-Offset')), overview: [],
      }
    }
    const [a, b] = await Promise.all([readDeck('a'), readDeck('b')])
    if (a && b) return [a, b]
    if (a || b) throw Error('Incomplete local set')
  }
  const [deckA, deckB] = await Promise.all(
    BUNDLED_DEMO_ASSETS.map((asset) =>
      loadBundledDemoAsset(asset, fetcher, options.signal),
    ),
  )
  return [deckA, deckB]
}
