import { Hand, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PerformanceWaveform } from '../components/PerformanceWaveform'
import type { DjEffect } from '../lib/djEffects'
import { PhraseMap } from './TrackSections'
import type { Mixer } from './Console'

type Props = { initialDeck: 'a' | 'b'; mixer: Mixer; close: () => void; follow: boolean; onFollow: (value: boolean) => void }

export function MixTools({ initialDeck, mixer, close, follow, onFollow }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState<'a' | 'b' | 'hands'>(initialDeck)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const id = page === 'hands' ? mixer.activeDeck : page
  const deck = mixer.decks[id]
  const fx = mixer.effects[id]
  const name = 'Deck ' + id.toUpperCase()
  const swapped = mixer.performanceHandsSwapped
  const looping = Object.values(mixer.decks).some(track => track.beatLoop || track.loopPending)
  return <dialog className="cs-sheet cs-tools" aria-labelledby="tools-title" ref={dialog} onCancel={close}>
    <header><h2 id="tools-title">Mix tools</h2>
      <button aria-label="Close mix tools" onClick={close}><X /></button>
    </header>
    <fieldset className="cs-pages" aria-label="Mix tools sections">
      {(['a', 'b', 'hands'] as const).map(key =>
        <button key={key} className={'cs-' + key} aria-pressed={key === page} onClick={() => setPage(key)}>
          {key === 'hands' ? <><Hand /> Hands</> : 'Deck ' + key.toUpperCase()}
        </button>)}
    </fieldset>
    {page === 'hands' ? <>
      <p>{swapped ? 'Right' : 'Left'} palm ↕ Volume or Reverb · {swapped ? 'Left' : 'Right'} wrist ↻ Filter</p>
      <div className="cs-row">
        <label>Response
          <select value={mixer.gestureSensitivity} onChange={e => mixer.setGestureSensitivity(e.target.value as Mixer['gestureSensitivity'])}>
            <option value="fine">Fine</option><option value="balanced">Balanced</option><option value="responsive">Responsive</option>
          </select>
        </label>
        <button aria-pressed={swapped} onClick={mixer.swapPerformanceHands}>Swap hands</button>
      </div>
      <label className="cs-camera-opt"><input type="checkbox" checked={follow} onChange={e => onFollow(e.target.checked)} />Follow deck after blend</label>
      <footer>Pinch to select Reverb. Raise your open {swapped ? 'right' : 'left'} palm for more, lower it for less. Relax to hold. Pinch again to exit.</footer>
    </> : <div key={id} className={'cs-strip cs-' + id}>
      <PerformanceWaveform deckId={id} deck={deck} onSeek={time => mixer.seek(id, time)}
        onSetCue={() => mixer.setCuePoint(id)} onToggleLoop={() => void mixer.toggleBeatLoop(id)}
        getPlaybackTime={() => mixer.getPlaybackTime(id)} />
      <PhraseMap deck={deck} seek={seconds => mixer.seek(id, seconds)} />
      <label className="cs-slider">Volume
        <input type="range" aria-label={name + ' channel level'} min={0} max={100} value={deck.volume}
          onChange={e => { mixer.claimManualControl('volume', id); mixer.setDeckVolume(id, e.target.valueAsNumber) }} />
        <b>{deck.volume}%</b>
      </label>
      <label className="cs-slider">Bass
        <input type="range" aria-label={name + ' bass'} min={-24} max={0}
          aria-valuetext={deck.bassDb + ' dB'} value={deck.bassDb}
          onChange={e => mixer.setDeckBass(id, e.target.valueAsNumber)} />
        <b>{deck.bassDb} dB</b>
      </label>
      <div className="cs-row">
        <label>Effect
          <select aria-label={name + ' effect'} value={fx.selected ?? ''} disabled={!deck.loaded || fx.pending}
            onChange={event => {
              const next = event.target.value as DjEffect | ''
              if (next) void mixer.toggleEffect(id, next)
              else mixer.resetEffect(id)
            }}>
            <option value="">Off</option><option value="reverb">Reverb</option>
            <option value="delay">Delay</option><option value="echo">Echo</option>
            <option value="phaser">Phaser</option><option value="flanger">Flanger</option>
          </select>
        </label>
        {fx.selected && <button disabled={fx.pending} onClick={() => mixer.resetEffect(id)} aria-label={name + ' clear effect'}>Reset FX</button>}
      </div>
      {fx.error && <output role="alert">{fx.error}</output>}
      {fx.selected && <label className="cs-slider">Depth
        <input type="range" aria-label={name + ' FX depth'} min={0} max={100}
          value={fx.amount} onChange={e => mixer.setEffectAmount(id, e.target.valueAsNumber)} />
        <b>{fx.amount}%</b>
      </label>}
      <details>
        <summary>Tempo &amp; beat alignment</summary>
        <div className="cs-row">
          <button disabled={!deck.loaded || looping} aria-label={name + ' tap BPM'} onClick={() => mixer.tapTempo(id)}>Tap BPM</button>
          <button aria-pressed={mixer.bpmSyncTarget === id} disabled={looping || mixer.bpmSyncMaster === id} onClick={() => mixer.syncDeck(id)}>
            {mixer.bpmSyncMaster === id ? 'Lead' : mixer.bpmSyncTarget === id ? 'Sync off' : 'BPM sync'}
          </button>
          {mixer.bpmSyncActive && <button onClick={mixer.alignBeats}>Align beats</button>}
          {deck.tempo !== 0 && !mixer.bpmSyncActive && <button onClick={() => mixer.restoreTempo(id)}>Restore BPM</button>}
        </div>
        <footer>{looping ? 'Exit the loop to sync or blend.' : deck.bpmStatus.includes('tap') ? deck.bpmStatus : mixer.bpmSyncMessage}</footer>
      </details>
    </div>}
  </dialog>
}
