import { Check, Download, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { LocalReplayArtifact } from '../lib/localReplay'

function shareableMix(artifact: LocalReplayArtifact) {
  if (!navigator.share || !navigator.canShare) return null
  const files = [new File([artifact.blob], artifact.filename, { type: artifact.mimeType.split(';')[0] })]
  try {
    return navigator.canShare({ files }) ? { files } : null
  } catch {
    return null
  }
}

function closeDialog(dialog: HTMLDialogElement | null) {
  if (!dialog?.open) return
  if (typeof dialog.close === 'function') dialog.close()
  else dialog.removeAttribute('open')
}

export default function ReplaySheet({ artifact, duration, onClose, onDiscard, onPreview, children }: {
  artifact: LocalReplayArtifact
  duration: string
  onClose: () => void
  onDiscard: () => void
  onPreview?: (solo: boolean) => void
  children?: React.ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const shareData = useMemo(() => shareableMix(artifact), [artifact])
  const [sharing, setSharing] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
    return () => closeDialog(dialog)
  }, [])

  useEffect(() => () => onPreview?.(false), [onPreview])

  function dismiss(action: () => void) {
    closeDialog(dialogRef.current)
    action()
  }

  async function share() {
    if (!shareData || sharing) return
    setSharing(true)
    setMessage('')
    try {
      await navigator.share(shareData)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setMessage('Sharing could not open. Download the mix to share it as a file.')
      }
    } finally {
      setSharing(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="uv-replay-sheet" aria-labelledby="uv-replay-title" onCancel={(event) => {
      event.preventDefault()
      dismiss(onClose)
    }}>
      <header>
        <h2 id="uv-replay-title">Your master mix is ready</h2>
        <strong>{duration}</strong>
      </header>
      <p>Audio only. Save a copy before closing this tab.</p>
      {children}
      <audio controls onPlay={() => onPreview?.(true)} onPause={() => onPreview?.(false)}
        onEnded={() => onPreview?.(false)} onError={() => onPreview?.(false)} src={artifact.url} preload="metadata">Your browser cannot preview this audio file.</audio>
      <div className="uv-replay-primary">
        {shareData && <button type="button" onClick={() => void share()} disabled={sharing}>
          {sharing ? 'Opening share sheet…' : 'Share mix'}
        </button>}
        <a href={artifact.url} download={artifact.filename}><Download aria-hidden="true" /> Download mix</a>
      </div>
      {message && <output className="uv-share-status">{message}</output>}
      <div className="uv-replay-sheet-actions">
        <button type="button" onClick={() => dismiss(onClose)}><Check aria-hidden="true" /> Keep for this tab</button>
        <button type="button" onClick={() => dismiss(onDiscard)}><Trash2 aria-hidden="true" /> Discard</button>
      </div>
    </dialog>
  )
}
