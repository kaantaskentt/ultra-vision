import { useEffect, useRef } from 'react'
import type { Mixer } from './Console'
import type { buildHardware } from './hardware'

type Hardware = ReturnType<typeof buildHardware>

export function HardwareLayer({ mixer, phase }: { mixer: Mixer; phase: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const hardware = useRef<Hardware | null>(null)
  const latest = useRef({ mixer, phase })
  useEffect(() => {
    latest.current = { mixer, phase }
    hardware.current?.update(mixer, phase === 'moving')
  }, [mixer, phase])

  useEffect(() => {
    const surface = canvas.current!
    let disposed = false
    const context = surface.getContext('webgl2', { alpha: true, antialias: true })
    if (!context) return
    // The native deck remains usable on browsers without WebGL or if the
    // optional renderer fails to load.
    function fallback() { surface.dataset.ready = 'false' }
    surface.addEventListener('webglcontextlost', fallback)
    void import('./hardware').then(({ buildHardware }) => {
      if (disposed) return
      hardware.current = buildHardware(surface, context)
      hardware.current.update(latest.current.mixer, latest.current.phase === 'moving')
    }).catch(fallback)
    return () => {
      disposed = true
      surface.removeEventListener('webglcontextlost', fallback)
      hardware.current?.dispose()
      hardware.current = null
    }
  }, [])
  return <canvas className="cs-hardware" ref={canvas} aria-hidden="true" />
}
