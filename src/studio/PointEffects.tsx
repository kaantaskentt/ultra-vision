import { useEffect, useRef, useState } from 'react'
import { createAirDwellState, transitionAirDwell } from '../lib/airTarget'
import type { HandSummary } from '../lib/vision'
import type { Mixer } from './Console'

const zones = ['delay', 'reverb', 'off'] as const
type Zone = typeof zones[number]

// The overlay has the same aspect ratio and object-fit as the video. Hand
// coordinates are already mirrored. Sample only on fresh camera frames.
export function PointEffects({ pointer, aspect, mixer }: {
  pointer: HandSummary | null; aspect: number; mixer: Mixer
}) {
  const deck = mixer.activeDeck
  const { selected, pending } = mixer.effects[deck]
  const { toggleEffect, resetEffect } = mixer
  const [dwell, setDwell] = useState(createAirDwellState<Zone>)
  const last = useRef({ state: dwell, at: 0, label: '' })

  useEffect(() => {
    const now = performance.now()
    const x = pointer?.pointerX ?? -1
    const y = pointer?.pointerY ?? -1
    const target = x >= 0 && x < 1 && y >= 0 && y <= 0.43 ? zones[Math.floor(x * 3)] : null
    const previous = last.current
    const restart = now - previous.at > 260 || pointer?.label !== previous.label
    const { state, activate } = transitionAirDwell(restart ? createAirDwellState<Zone>() : previous.state,
      { enabled: !!pointer, target, now, x, y })
    last.current = { state, at: now, label: pointer?.label ?? '' }
    if (target || previous.state.target) setDwell(state)
    if (!activate || pending) return
    if (activate === 'off') resetEffect(deck)
    else if (selected !== activate) void toggleEffect(deck, activate)
  }, [pointer, deck, pending, selected, resetEffect, toggleEffect])

  if (!pointer) return null
  return <div className="cs-point-surface" aria-hidden="true" style={{ width: 'min(100%, ' + aspect * 100 + 'cqh)', aspectRatio: aspect }}>
    <div className="cs-point-options">
      {zones.map(zone => <b key={zone} data-target={dwell.target === zone} data-on={selected === zone}>
        {zone}
        {dwell.target === zone && <em style={{ transform: 'scaleX(' + dwell.progress + ')' }} />}
      </b>)}
    </div>
    <div className="cs-tip" style={{ left: pointer.pointerX * 100 + '%', top: pointer.pointerY * 100 + '%' }} />
  </div>
}
