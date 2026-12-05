import { useRef, useState } from 'react'
import { Copy, ExternalLink, Upload } from 'lucide-react'
import { buildMusicBrief, MUSIC_STYLES } from '../lib/musicBrief'

export default function MusicStudio({ onImport }: { onImport: () => void }) {
  const [style, setStyle] = useState<string>('Deep house')
  const [bpm, setBpm] = useState(120)
  const [direction, setDirection] = useState('Warm analog bass, shuffling hats, a late-night piano hook.')
  const [copyStatus, setCopyStatus] = useState('')
  const briefRef = useRef<HTMLDetailsElement | null>(null)
  const brief = buildMusicBrief(style, bpm, direction)
  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(brief)
      setCopyStatus('Copied. Paste this brief into Suno.')
    } catch {
      if (briefRef.current) briefRef.current.open = true
      setCopyStatus('Copy is unavailable. Select the brief below and copy it manually.')
    }
  }
  return (
    <section className="uv-music-studio" aria-labelledby="music-studio-title">
      <header><span>CREATE YOUR NEXT TRACK</span><h2 id="music-studio-title">Your sound. Your next mix.</h2></header>
      <p>Shape a brief here, create in Suno, then bring your downloaded audio straight to a deck.</p>
      <div className="uv-studio-fields">
        <label>Style<select value={style} onChange={(event) => setStyle(event.target.value)}>{MUSIC_STYLES.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Tempo<input type="number" min={70} max={180} value={bpm} onChange={(event) => setBpm(Number(event.target.value))} /><small>BPM target</small></label>
      </div>
      <label>What should it sound like?<textarea rows={3} maxLength={1200} value={direction} onChange={(event) => setDirection(event.target.value)} /></label>
      <div className="uv-studio-actions">
        <button type="button" className="button secondary" onClick={() => void copyBrief()}><Copy aria-hidden="true" />Copy brief</button>
        <a className="button primary" href="https://suno.com/create" target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />Create in Suno</a>
        <button type="button" className="button secondary" onClick={onImport}><Upload aria-hidden="true" />Import finished track</button>
      </div>
      {copyStatus && <output>{copyStatus}</output>}
      <details ref={briefRef}><summary>Your DJ-ready brief</summary><p className="uv-brief-text">{brief}</p></details>
      <p className="uv-studio-note">Creation opens in your Suno account. Downloads depend on your Suno plan. Imported audio stays in this browser; it is never uploaded from here.</p>
    </section>
  )
}
