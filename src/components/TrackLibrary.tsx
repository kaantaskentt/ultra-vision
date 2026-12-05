import { Disc3, Upload, ListMusic, FolderOpen, Trash2 } from 'lucide-react'
import type { DeckId, useDjMixer } from '../hooks/useDjMixer'
import { formatLocalTrackSize, type LocalCrateTrack } from '../lib/localCrate'

function deckLabel(id: DeckId) { return id === 'a' ? 'Deck A' : 'Deck B' }

function TrackSlot({
  id,
  mixer,
  onChoose,
  disabled,
}: {
  id: DeckId
  mixer: ReturnType<typeof useDjMixer>
  onChoose: () => void
  disabled: boolean
}) {
  const deck = mixer.decks[id]
  return (
    <article className={`uv-track-slot deck-${id} ${deck.loaded ? 'loaded' : ''}`}>
      <div className="uv-track-slot-heading">
        <span>{deckLabel(id)}{id === 'b' ? ' · optional' : ''}</span>
        {deck.loaded && <b>Ready</b>}
      </div>
      <div className="uv-track-pulse" aria-hidden="true">
        <Disc3 />
      </div>
      {deck.loaded ? (
        <>
          <strong title={deck.name}>{deck.name}</strong>
          <small>{deck.bpm ? `${deck.bpm.toFixed(1)} BPM` : deck.bpmStatus}</small>
          <div className="uv-track-preview" aria-hidden="true">
            {deck.waveform.map((amplitude, index) => (
              <i key={index} style={{ height: `${Math.max(10, amplitude)}%` }} />
            ))}
          </div>
        </>
      ) : (
        <>
          <strong>Choose audio</strong>
          <small>MP3, WAV, FLAC, or OGG</small>
        </>
      )}
      <button type="button" className="button secondary" onClick={onChoose} disabled={disabled}>
        <Upload aria-hidden="true" />
        {deck.loaded ? `Replace ${deckLabel(id)}` : `Choose ${deckLabel(id)}`}
      </button>
      {deck.loaded && deck.sourceKind === 'local' && (
        <div className="uv-tempo-recovery">
          <button type="button" className="button secondary" disabled={disabled} onClick={() => mixer.tapTempo(id)} aria-label={`Tap BPM for ${deckLabel(id)}`}>Tap BPM</button>
          <output>{deck.bpmStatus.includes('tapp') ? deck.bpmStatus : deck.bpm ? 'Tempo estimated. Tap to correct.' : 'Tap on the beat to set tempo.'}</output>
          <small>Tempo only · align beats by ear.</small>
        </div>
      )}
      {deck.error && <p className="inline-error" role="alert">{deck.error}</p>}
    </article>
  )
}

export default function TrackLibrary({ mixer, localCrate, onLocalCrateChange, localCrateNotice, interactionLocked, onChooseTracks, onChooseDeck }: {
  mixer: ReturnType<typeof useDjMixer>
  localCrate: LocalCrateTrack[]
  onLocalCrateChange: (tracks: LocalCrateTrack[]) => void
  localCrateNotice: string
  interactionLocked: boolean
  onChooseTracks: () => void
  onChooseDeck: (id: DeckId) => void
}) {
  return <>
<section className="uv-local-crate" aria-labelledby="uv-local-crate-title">
            <header>
              <div>
                <span><ListMusic aria-hidden="true" /> PRIVATE LOCAL CRATE</span>
                <h2 id="uv-local-crate-title">
                  {localCrate.length
                    ? `${localCrate.length} track${localCrate.length === 1 ? '' : 's'} ready`
                    : 'Bring your own set'}
                </h2>
                <p>Choose up to ten tracks. They stay in this browser tab and are analyzed when loaded.</p>
              </div>
              <button
                type="button"
                className="button secondary"
                onClick={() => onChooseTracks()}
                disabled={interactionLocked}
              >
                <FolderOpen aria-hidden="true" />
                {localCrate.length ? 'Add tracks' : 'Choose up to 10 tracks'}
              </button>
            </header>
            {localCrateNotice && <output className="uv-local-crate-notice">{localCrateNotice}</output>}
            {localCrate.length > 0 && (
              <ol>
                {localCrate.map((track, index) => (
                  <li key={track.id}>
                    <b>{String(index + 1).padStart(2, '0')}</b>
                    <div>
                      <strong title={track.name}>{track.name}</strong>
                      <span>{formatLocalTrackSize(track.size)} · local only</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void mixer.loadFile('a', track.file)}
                      disabled={interactionLocked}
                      aria-label={`Load ${track.name} into Deck A`}
                    >
                      A
                    </button>
                    <button
                      type="button"
                      onClick={() => void mixer.loadFile('b', track.file)}
                      disabled={interactionLocked}
                      aria-label={`Load ${track.name} into Deck B`}
                    >
                      B
                    </button>
                    <button
                      type="button"
                      className="uv-crate-remove"
                      disabled={interactionLocked}
                      onClick={() => onLocalCrateChange(localCrate.filter((item) => item.id !== track.id))}
                      aria-label={`Remove ${track.name} from crate`}
                      title="Remove from crate; loaded decks keep playing"
                    ><Trash2 size={15} aria-hidden="true" /></button>
                  </li>
                ))}
              </ol>
            )}
          </section>
    <div className="uv-track-grid">
      <TrackSlot id="a" mixer={mixer} disabled={interactionLocked} onChoose={() => onChooseDeck('a')} />
      <TrackSlot id="b" mixer={mixer} disabled={interactionLocked} onChoose={() => onChooseDeck('b')} />
    </div>
  </>
}
