import { afterEach, expect, it, vi } from 'vitest'
import { loadBundledDemoTracks } from './bundledDemo'
import { HOSTED_SET } from './hostedSet'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function publicSite() {
  vi.stubGlobal('location', { origin: 'https://ultra-vision.vercel.app' })
}

it('loads the public pair in deck order with independent beat offsets and waveform data', async () => {
  publicSite()
  const hashes = new Map<string, string>()
  const fetcher = vi.fn<typeof fetch>(async url => {
    const track = HOSTED_SET.find(t => String(url).startsWith('/sets/' + t.name + '.'))!
    const mp3 = String(url).endsWith('.mp3')
    const data = mp3 ? track.name : JSON.stringify({
      overview: [track.firstBarSeconds], structure: { detail: 'AQID', duration: 400, sections: [], bands: [] },
    })
    hashes.set(data, mp3 ? track.audio : track.map)
    return new Response(data)
  })
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_, bytes) => {
    const hash = hashes.get(new TextDecoder().decode(bytes))!
    return Uint8Array.from(hash.match(/../g)!, b => parseInt(b, 16)).buffer
  })
  const [a, b] = await loadBundledDemoTracks({ studio: true, fetcher })
  expect(a).toMatchObject({ title: 'Tell Me Something Good · Ewan McVicar', firstBarSeconds: .002, bpm: 126 })
  expect(b).toMatchObject({ title: 'Be Sharp Say Nowt · Patrick Topping', firstBarSeconds: .24, bpm: 126 })
  expect(await a.file.text()).toBe('tell-me-something-good')
  expect(await b.file.text()).toBe('be-sharp-say-nowt')
  expect(a.structure?.detail).toEqual(new Uint8Array([1, 2, 3]))
  expect(b.overview).toEqual([.24])
  expect(fetcher.mock.calls.every(([, init]) => init?.credentials === 'omit')).toBe(true)
})

it('rejects failed or replaced media instead of silently mixing in a stock track', async () => {
  publicSite()
  await expect(loadBundledDemoTracks({ fetcher: async () => new Response(null, { status: 403 }) }))
    .rejects.toThrow('Set unavailable: 403')
  await expect(loadBundledDemoTracks({ fetcher: async () => new Response('wrong file') }))
    .rejects.toThrow('Unexpected set file')
})

it('keeps local builds and other deployments on the distributable loops', async () => {
  vi.stubGlobal('location', { origin: 'https://another-site.vercel.app' })
  const tracks = await loadBundledDemoTracks({ fetcher: async () => new Response('loop') })
  expect(tracks.map(track => track.title)).toEqual(['Neon Pulse', 'Midnight Circuit'])
})
