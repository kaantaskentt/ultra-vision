import type { BundledDemoTrack } from './bundledDemo'
import type { Structure } from './trackStructure'

// Public Casa only. Each analysis file was made from the exact MP3 below.
// Keep these separate from the original loops distributed with the source.
export const HOSTED_SET = [
  {
    name: 'tell-me-something-good',
    title: 'Tell Me Something Good · Ewan McVicar',
    bpm: 126,
    firstBarSeconds: 0.002,
    audio: 'be22649ca9d458698d1a45caf45abe6f945ba3dc71cd85266fdc3023abafbe28',
    map: 'cf7252892e052f537f4fbf05ee1103f05eeca356f3f70bc12c8068cf8e109d0a',
  },
  {
    name: 'be-sharp-say-nowt',
    title: 'Be Sharp Say Nowt · Patrick Topping',
    bpm: 126,
    firstBarSeconds: 0.24,
    audio: 'a84275c487d0bb55a8e11f592347dd64c15581be75d7226ef02434a1c9248d25',
    map: '7aea2eccdb402dc80ddaf8debb0606e6d73d397cb0421b7e3d611888da8fc6b2',
  },
] as const

export async function loadHostedSet(fetcher: typeof fetch, signal?: AbortSignal) {
  async function read(path: string, sha256: string) {
    const response = await fetcher('/sets/' + path, { credentials: 'omit', mode: 'same-origin', signal })
    if (!response.ok) throw new Error('Set unavailable: ' + response.status)
    const data = await response.arrayBuffer()
    const hash = await crypto.subtle.digest('SHA-256', data)
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
    if (hex !== sha256) throw new Error('Unexpected set file: ' + path)
    return data
  }

  async function load(track: typeof HOSTED_SET[number]): Promise<BundledDemoTrack> {
    const filename = track.name + '.mp3'
    const [audio, map] = await Promise.all([
      read(filename, track.audio),
      read(track.name + '.json', track.map),
    ])
    signal?.throwIfAborted()
    // Precomputed RMS windows avoid decoding two full stereo tracks on phones.
    const { overview, structure } = JSON.parse(new TextDecoder().decode(map)) as {
      overview: number[]
      structure: Omit<Structure, 'detail'> & { detail: string }
    }
    const detail = Uint8Array.from(atob(structure.detail), c => c.charCodeAt(0))
    return {
      title: track.title, bpm: track.bpm, beatsPerBar: 4, firstBarSeconds: track.firstBarSeconds,
      file: new File([audio], filename, { type: 'audio/mpeg', lastModified: 0 }),
      overview, structure: { ...structure, detail },
    }
  }

  return Promise.all([load(HOSTED_SET[0]), load(HOSTED_SET[1])])
}
