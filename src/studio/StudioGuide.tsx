import { useEffect, useRef, useState } from 'react'
import { ArrowDownUp, ArrowRight, Hand, MousePointer2, RotateCw, X } from 'lucide-react'

const topics = ['Mix', 'Hands', 'Record'] as const

function Illustration({ page, swapped }: { page: number; swapped: boolean }) {
  if (page === 1) return <div className="cs-lesson-art cs-hands-art" aria-hidden="true">
    {[false, true].map(right => {
      const filter = right !== swapped
      return <div key={String(right)} className={filter ? 'cs-turn' : 'cs-lift'}>
        <Hand />{filter ? <RotateCw /> : <ArrowDownUp />}
        <b>{right ? 'Right' : 'Left'} · {filter ? 'Filter' : 'Volume'}</b>
      </div>
    })}
  </div>
  if (page === 2) return <div className="cs-lesson-art cs-take-art" aria-hidden="true">
    <span><i /> REC</span><ArrowRight /><span>Preview</span><ArrowRight /><span>Save</span>
  </div>
  return <div className="cs-lesson-art cs-blend-art" aria-hidden="true">
    <b>A</b><div><i><MousePointer2 /></i></div><b>B</b>
  </div>
}

export function StudioGuide({ swapped, close, duo }: { duo?: boolean; swapped: boolean; close: () => void }) {
  const [page, setPage] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const level = swapped ? 'right' : 'left'
  const filter = swapped ? 'left' : 'right'
  const lessons = [
    [
      ['Play a track', 'Start the demo or use Load to choose an audio file. Tap a platter to select its deck.'],
      ['Move between songs', 'Blend starts the next deck and fades it in. For a manual mix, play both tracks and slide the crossfader.'],
      ['Match the tempo', 'With B playing, tap Sync on A. Start A to align the beats. Tap Bass to cut the low end, then tap again to restore it.'],
      ...(duo ? [
        ['Hot cues', 'Tap A–D to save a position. Tap again to play from it. Hold or Shift-click to clear.'],
        ['FX strip', 'Select a deck, choose an effect with the arrows and tap On/off. Drag Depth to blend it in. The small deck knob adjusts rate or reverb depth.'],
      ] : [
      ['Turn FX', 'Tap a pad, then drag the knob between Cue and Play. Raise it for faster repeats, a faster sweep or deeper Reverb. Tap the lit pad to exit.'],
      ]),
    ],
    [
      ['Start camera', 'Hold an open palm steady until the green bar fills. On desktop, drag the top grip to move your preview. Use the curved arrow beside it to recenter.'],
      ...(duo ? [['Resize the camera', 'Tap the upper-left arrows to expand or restore. Drag them outwards to enlarge, or inwards to shrink.']] : []),
      ['Control the selected deck', 'Raise or lower your ' + level + ' palm for volume. Turn your ' + filter + ' wrist for filter. Relax to hold the level and release the filter.'],
      ['Add Reverb', 'Point anywhere in the camera. Pinch when Reverb turns green. Raise your open ' + level + ' palm for more, lower it for less. Relax to hold. Pinch again to exit.'],
    ],
    [
      ['Choose what to capture', 'Casa video shows the decks with an optional camera. Choose Audio only for just the music. No microphone is used.'],
      ['Keep the studio visible', 'Stop to preview your take. Recording ends at three minutes or if you switch tabs.'],
      ['Save your set', 'Download or share from the preview. This tab holds three takes until you reload or leave Casa.'],
    ],
  ]
  return <dialog ref={dialog} className="cs-sheet cs-lesson" onCancel={close} aria-labelledby="cs-guide-title">
    <header><h2 id="cs-guide-title">Playing in Casa</h2><button aria-label="Close help" onClick={close}><X /></button></header>
    <fieldset className="cs-pages" aria-label="Studio guide">
      {topics.map((topic, i) => <button key={topic} aria-pressed={page === i} onClick={() => setPage(i)}>{topic}</button>)}
    </fieldset>
    <Illustration page={page} swapped={swapped} />
    <ol key={page}>
      {lessons[page].map(([title, description]) => <li key={title}><b>{title}</b>{description}</li>)}
    </ol>
    <button className="cs-primary" onClick={close}>Back to studio</button>
  </dialog>
}
