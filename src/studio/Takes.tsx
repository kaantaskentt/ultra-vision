import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Share2, Trash2, X } from 'lucide-react'
import { shareableMix } from '../lib/shareableMix'
import { clock } from './controls'
import type { useTakes } from './useTakes'

type Props = { library: ReturnType<typeof useTakes>; solo: (value: boolean) => void }

export function Takes({ library, solo }: Props) {
  return library.selected && <TakePreview key={library.selected.url} library={library} solo={solo} />
}

function TakePreview({ library, solo }: Props) {
  const { takes, select, remove } = library
  const take = library.selected!
  const video = take.mimeType.startsWith('video/')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState(false)
  const share = useMemo(() => shareableMix(take), [take])
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => { node.close(); solo(false) }
  }, [solo])
  const stopped = {
    manual: '',
    'max-duration': 'The take reached the three-minute limit.',
    'max-size': 'The take reached the file size limit.',
    'tab-hidden': 'Recording stopped when the studio left the screen.',
    'stream-ended': 'Recording stopped when capture ended.',
  }[take.stopReason]
  const events = {
    src: take.url, controls: true, preload: 'auto',
    onPlay: () => solo(true), onPause: () => solo(false), onEnded: () => solo(false),
    onError: () => { solo(false); setNotice('Preview unavailable. Download the file to play it on your device.') },
  }
  return <dialog ref={dialog} className="cs-sheet cs-takes" aria-labelledby="cs-preview-title" onCancel={() => select(null)}>
    <header><h2 id="cs-preview-title">Take {take.number}</h2>
      <button aria-label="Close preview" onClick={() => select(null)}><X /></button>
    </header>
    <p>{clock(take.durationMs / 1000)} · {take.filename.split('.').pop()?.toUpperCase()} · {take.blob.size < 104858 ? Math.ceil(take.blob.size / 1024) + ' KB' : (take.blob.size / 1048576).toFixed(1) + ' MB'}</p>
    {stopped && <p>{stopped}</p>}
    {video ? <video {...events} playsInline aria-label="Recorded Casa mix" /> : <audio {...events} aria-label="Recorded audio mix" />}
    <div className="cs-download">
      <a className="cs-primary" href={take.url} download={take.filename}
        onClick={() => setNotice('Download requested. Check your browser’s Downloads or Files.')}>
        <Download /> Download mix
      </a>
      {share && <button onClick={async () => {
        try { await navigator.share(share) } catch (error) {
          if (!(error instanceof DOMException && error.name === 'AbortError')) setNotice('Could not share. Download the file to share it.')
        }
      }}><Share2 /> Share</button>}
    </div>
    <div className="cs-shelf">
      {takes.map(item => <button key={item.url} aria-pressed={item === take}
        onClick={() => select(item)}>Take {item.number}</button>)}
      <button className="cs-trash" onClick={() => confirm ? remove(take) : setConfirm(true)}>
        <Trash2 />{confirm ? 'Confirm discard' : 'Discard'}
      </button>
    </div>
    <footer><output>{notice || (takes.length === 3 ? 'Three takes in this tab. Download and discard one to record more.' : 'Saved in this tab. Download before reloading or closing.')}</output></footer>
    <button className="cs-keep" onClick={() => select(null)}><Check /> Keep for this tab</button>
  </dialog>
}
