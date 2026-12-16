import { useLayoutEffect, useRef } from 'react'
import type { DeckState } from '../hooks/useDjMixer'
import type { Structure } from '../lib/trackStructure'
import { clock } from './controls'
import { drawBands, phraseStatus, sectionColor } from './trackDisplay'

export function Spectrum({ map }: { map: Structure }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 960, 96)
    drawBands(ctx, map, 0, 0, 960, 96, true)
  }, [map])
  return <canvas ref={ref} className="cs-spectrum" width={960} height={96} aria-hidden="true" />
}

export function PhraseMap({ deck, seek }: { deck: DeckState; seek: (seconds: number) => void }) {
  const map = deck.structure
  const status = phraseStatus(deck)
  if (!map || !status) return deck.loaded && <div className="cs-map-note">
    {map ? 'No clear section changes detected.' : deck.analysisStatus}
  </div>
  const { current, countdown } = status
  return <details className="cs-map">
    <summary>Track map · <strong style={{ color: sectionColor[current.kind] }}>{current.kind}</strong>
      {countdown && <b>{current.kind === 'Drop' ? 'Next in ' : 'Drop in '}{countdown}</b>}
    </summary>
    <div className="cs-map-wave">
      <Spectrum map={map} />
      <i style={{ left: Math.min(100, deck.currentTime / map.duration * 100) + '%' }} />
    </div>
    <div className="cs-map-key"><span>Bass</span><span>Mids</span><span>Highs</span><span>Drop</span></div>
    <p>Estimated sections · Tap to jump{deck.beatLoop ? ' and exit the loop' : ''}.</p>
    <div className="cs-map-list">
      {map.sections.map(({ start, kind }) => <button key={start}
        aria-current={start === current.start ? 'time' : undefined}
        aria-label={'Jump to ' + kind + ' at ' + clock(Math.round(start))}
        disabled={!deck.duration || deck.loopPending}
        onClick={() => seek(start)}>
        <i style={{ background: sectionColor[kind] }} />
        {kind}<time>{clock(Math.round(start))}</time>
      </button>)}
    </div>
  </details>
}
