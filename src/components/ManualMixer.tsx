import type { useDjMixer } from '../hooks/useDjMixer'

export function ManualMixer({ mixer }: { mixer: ReturnType<typeof useDjMixer> }) {
  const deck = mixer.decks[mixer.activeDeck]
  return (
    <fieldset className="uv-mix-strip" aria-label="Manual mixer">
      <label>
        <span>Volume · {mixer.activeDeck.toUpperCase()} <b>{deck.volume}%</b></span>
        <input aria-label="Selected deck volume" type="range" min="0" max="100" value={deck.volume}
          onChange={(event) => {
            mixer.claimManualControl('volume')
            mixer.setDeckVolume(mixer.activeDeck, Number(event.target.value))
          }} />
      </label>
      <label className="uv-crossfade">
        <span>A <b>{mixer.crossfader < -5 ? 'A leads' : mixer.crossfader > 5 ? 'B leads' : 'Both decks'}</b> B</span>
        <input aria-label="Crossfader" type="range" min="-100" max="100" value={mixer.crossfader}
          onChange={(event) => {
            mixer.claimManualControl('crossfader')
            mixer.setCrossfader(Number(event.target.value))
          }} />
      </label>
      <div className="uv-manual-filter">
        <span>Filter · {deck.filter === 50 ? 'Neutral' : deck.filter < 50 ? 'Low pass' : 'High pass'}
          <button type="button" onClick={() => mixer.resetControl('filter')} aria-label="Reset selected deck filter">Reset</button>
        </span>
        <input aria-label="Selected deck filter" type="range" min="0" max="100" value={deck.filter}
          onChange={(event) => {
            mixer.claimManualControl('filter')
            mixer.setDeckFilter(mixer.activeDeck, Number(event.target.value))
          }} />
      </div>
    </fieldset>
  )
}
