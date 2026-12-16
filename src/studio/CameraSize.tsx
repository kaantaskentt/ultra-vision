import { useRef, useState } from 'react'
import { cameraScale, defaultCameraSize } from './controls'
import { Maximize2, Minimize2 } from 'lucide-react'

const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value)))

export function CameraSize({ size, change }: { size: number; change: (size: number) => void }) {
  const drag = useRef({ x: 0, y: 0, initial: 0, distance: 1, moved: false })
  const previous = useRef(defaultCameraSize)
  const [dragging, setDragging] = useState(false)
  const full = size === 100
  const label = full ? 'Restore camera size' : 'Enlarge camera'
  function set(next: number) {
    if (!full) previous.current = size
    change(clamp(next))
  }
  return <button type="button" aria-label={label} className="duo-resize" data-dragging={dragging}
    title={label + ' · Drag or use arrow keys to resize'}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return
      const target = event.currentTarget
      const width = target.parentElement!.getBoundingClientRect().width
      drag.current = { x: event.clientX, y: event.clientY, initial: size,
        distance: Math.max(44, width / cameraScale(size) * (1 - cameraScale(0)) / 2), moved: false }
      target.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      const start = drag.current
      const x = start.x - event.clientX, y = start.y - event.clientY
      const delta = Math.abs(x) >= Math.abs(y) ? x : y
      if (!start.moved && Math.abs(delta) < 4) return
      if (!start.moved && start.initial < 100) previous.current = start.initial
      start.moved = true
      setDragging(true)
      change(clamp(start.initial + delta * 100 / start.distance))
    }}
    onLostPointerCapture={() => setDragging(false)}
    onClick={event => {
      if (event.detail && drag.current.moved) return
      set(full ? previous.current : 100)
    }}
    onKeyDown={event => {
      const targets: Record<string, number> = {
        ArrowRight: size + 10, ArrowUp: size + 10, ArrowLeft: size - 10, ArrowDown: size - 10,
        Home: 0, End: 100, Escape: defaultCameraSize,
      }
      if (Object.hasOwn(targets, event.key)) {
        event.preventDefault()
        set(targets[event.key])
      }
    }}>
    {full ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
  </button>
}
