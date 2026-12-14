import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { PerformanceWaveform } from '../components/PerformanceWaveform'
import type { DjEffect } from '../lib/djEffects'
import type { Mixer } from './Console'

type Props = { mixer: Mixer; close: () => void; follow: boolean; onFollow: (value: boolean) => void }

export function MixTools({ mixer, close, follow, onFollow }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  const looping = Object.values(mixer.decks).some(deck => deck.beatLoop || deck.loopPending)
  return (
    <dialog className="cs-tools" aria-labelledby="tools-title" ref={dialog} onCancel={close}>
      <header><h2 id="tools-title">Mix tools</h2>
        <button aria-label="Close mix tools" onClick={close}><X size={18} /></button>
      </header>
      {(['a','b'] as const).map(id => {
        const deck = mixer.decks[id]
        const name = 'Deck ' + id.toUpperCase()
        const fx = mixer.effects[id]
        return <div className={'cs-strip cs-' + id} key={id}>
          <PerformanceWaveform deckId={id} deck={deck} onSeek={time => mixer.seek(id, time)}
            onSetCue={() => mixer.setCuePoint(id)} onToggleLoop={() => void mixer.toggleBeatLoop(id)}
            getPlaybackTime={() => mixer.getPlaybackTime(id)} />
          <div className="cs-actions">
            <button disabled={!deck.loaded || looping} aria-label={name + ' tap BPM'} onClick={() => mixer.tapTempo(id)}>Tap BPM</button>
            <select aria-label={name + ' effect'} value={fx.selected ?? ''} disabled={!deck.loaded || fx.pending}
              onChange={event => {
                const next = event.target.value as DjEffect | ''
                if (next) void mixer.toggleEffect(id, next)
                else mixer.resetEffect(id)
              }}>
              <option value="">FX off</option>
              <option value="echo">Echo</option>
              <option value="delay">Delay</option>
              <option value="reverb">Reverb</option>
              <option value="phaser">Phaser</option>
              <option value="flanger">Flanger</option>
            </select>
            <label>Depth <input type="range" aria-label={name + ' FX depth'} min={0} max={100}
              value={fx.amount} onChange={e => mixer.setEffectAmount(id, e.target.valueAsNumber)} /> {fx.amount}%</label>
            <button disabled={fx.pending} onClick={() => mixer.resetEffect(id)} aria-label={name + ' clear effect'}>Reset FX</button>
          </div>
          <label className="cs-manual-level">Volume
            <input type="range" aria-label={name + ' channel level'} min={0} max={100} value={deck.volume}
              onChange={event => { mixer.claimManualControl('volume', id); mixer.setDeckVolume(id, event.target.valueAsNumber) }} />
            <b>{deck.volume}%</b>
          </label>
          {deck.tempo !== 0 && !mixer.bpmSyncActive &&
            <button onClick={() => mixer.restoreTempo(id)}>Restore {name} to {deck.bpm?.toFixed(1)} BPM</button>}
          {deck.bpmStatus.includes('tap') && <small>{deck.bpmStatus}</small>}
        </div>
      })}
      <div className="cs-actions">
        <button aria-pressed={mixer.bpmSyncActive} disabled={looping} onClick={mixer.toggleBpmSync}>BPM sync</button>
        <button disabled={!mixer.bpmSyncActive} onClick={mixer.alignBeats}>Align beats</button>
        <output>{looping ? 'Exit the loop to sync or blend.' : mixer.bpmSyncMessage}</output>
      </div>
      <div className="cs-actions">
        <label>Hand response
          <select value={mixer.gestureSensitivity} onChange={event => mixer.setGestureSensitivity(event.target.value as Mixer['gestureSensitivity'])}>
            <option value="fine">Fine</option><option value="balanced">Balanced</option><option value="responsive">Responsive</option>
          </select>
        </label>
        <button aria-pressed={mixer.performanceHandsSwapped} onClick={mixer.swapPerformanceHands}>Swap hands</button>
        <label><input type="checkbox" checked={follow} onChange={e => onFollow(e.target.checked)} />Follow deck after blend</label>
      </div>
    </dialog>
  )
}
