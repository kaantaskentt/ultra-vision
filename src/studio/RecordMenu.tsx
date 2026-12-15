import { useEffect, useRef, useState } from 'react'
import { AudioLines, MonitorPlay, Video, X } from 'lucide-react'
import type { RecordingMode } from './recording'

export function RecordMenu({ live, start, close }: {
  live: boolean
  start: (mode: RecordingMode, camera: boolean) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [camera, setCamera] = useState(false)
  const video = typeof HTMLCanvasElement.prototype.captureStream === 'function'
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} className="cs-sheet cs-record-menu" onCancel={close} aria-labelledby="cs-record-title">
    <header><h2 id="cs-record-title">Record your mix</h2><button aria-label="Close recording options" onClick={close}><X /></button></header>
    <p>Up to 3 minutes · Master audio · No microphone</p>
    {video && <>
      <button className="cs-choice cs-primary" aria-label="Record Casa video" onClick={() => start('studio', live && camera)}>
        <Video /><span><b>Record Casa video</b><small>Live decks, waveforms and your mix</small></span>
      </button>
      {live && <label className="cs-camera-opt"><input type="checkbox" checked={camera} onChange={e => setCamera(e.target.checked)} />Include my camera in Casa video</label>}
    </>}
    {typeof navigator.mediaDevices?.getDisplayMedia === 'function' &&
      <button className="cs-choice" aria-label="Record this tab" onClick={() => start('tab', false)}>
        <MonitorPlay /><span><b>Record this tab</b><small>Choose the Casa tab. Everything shown, including live camera, is recorded.</small></span>
      </button>}
    <button className="cs-choice" aria-label="Audio only" onClick={() => start('audio', false)}>
      <AudioLines /><span><b>Audio only</b><small>Save just the sound of your set</small></span>
    </button>
    <footer>Each take stays in this tab until you reload or close it.</footer>
  </dialog>
}
