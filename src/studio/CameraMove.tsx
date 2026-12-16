import { GripHorizontal, RotateCcw } from 'lucide-react'
import { useRef } from 'react'

// Keep movement out of the mixer render loop. CSS clamps the center again
// whenever the monitor or viewport changes size.
export function CameraMove() {
  const drag = useRef<{ x: number; y: number } | null>(null)
  function reset(el: HTMLElement) {
    delete el.dataset.floating
    el.style.removeProperty('--move-x')
    el.style.removeProperty('--move-y')
  }
  function move(el: HTMLElement, x: number, y: number) {
    el.style.setProperty('--move-x', x + 'px')
    el.style.setProperty('--move-y', y + 'px')
    el.dataset.floating = 'true'
  }
  return <>
    <button className="cs-grip" aria-label="Move camera" title="Drag or use arrow keys to move · Home to center"
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return
        const box = e.currentTarget.parentElement!.getBoundingClientRect()
        drag.current = { x: box.x + box.width / 2 - e.clientX, y: box.y + box.height / 2 - e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        move(e.currentTarget.parentElement!, e.clientX + drag.current.x, e.clientY + drag.current.y)
      }}
      onLostPointerCapture={() => { drag.current = null }}
      onDoubleClick={e => reset(e.currentTarget.parentElement!)}
      onKeyDown={e => {
        const el = e.currentTarget.parentElement!
        if (e.key === 'Home' || e.key === 'Escape') {
          e.preventDefault()
          reset(el)
          return
        }
        const step = e.shiftKey ? 40 : 10
        const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
        const y = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
        if (!x && !y) return
        e.preventDefault()
        const box = el.getBoundingClientRect()
        move(el, box.x + box.width / 2 + x * step, box.y + box.height / 2 + y * step)
      }}>
      <GripHorizontal aria-hidden="true" />
    </button>
    <button className="cs-dock" title="Center camera" aria-label="Center camera" onClick={e => {
      const el = e.currentTarget.parentElement!
      reset(el)
      el.querySelector<HTMLButtonElement>('.cs-grip')?.focus()
    }}><RotateCcw aria-hidden="true" /></button>
  </>
}
