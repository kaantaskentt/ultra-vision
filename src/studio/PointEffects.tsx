import { useLayoutEffect, useRef } from 'react'
import type { Mixer } from './Console'
import { POINT_SETTLE_MS, trackReverb, type ReverbPose } from './reverbGesture'

export function PointEffects({ aspect, mixer }: { aspect: number; mixer: Mixer }) {
  const deck = mixer.activeDeck
  const fx = mixer.effects[deck]
  const { studioPointRef, toggleEffect, setEffectAmount } = mixer
  const last = useRef<ReverbPose | null>(null)
  const surface = useRef<HTMLDivElement>(null)

  // Render the tip from the very same mirrored sample used for audio, rather
  // than the slower diagnostic UI. The surface matches video object-fit: contain.
  useLayoutEffect(() => {
    const view = surface.current!
    studioPointRef.current = (hands, now) => {
      const previous = last.current
      const pose = trackReverb(previous, hands, now, fx.amount)
      last.current = pose
      if (!pose) {
        if (previous) view.hidden = true
        return null
      }
      const hand = hands[pose.slot]!
      view.hidden = now - pose.since < POINT_SETTLE_MS
      view.style.setProperty('--x', hand.pointerX * 100 + '%')
      view.style.setProperty('--y', hand.pointerY * 100 + '%')
      view.dataset.top = String(hand.pointerY > 0.65)
      view.dataset.grab = String(!!pose.grab)
      if (pose.grab && !fx.pending) {
        if (!previous?.grab && fx.selected !== 'reverb') void toggleEffect(deck, 'reverb')
        else if (fx.selected === 'reverb' && fx.amount !== pose.amount) setEffectAmount(deck, pose.amount)
      }
      return pose.slot
    }
    return () => { studioPointRef.current = null }
  }, [deck, fx, studioPointRef, toggleEffect, setEffectAmount])

  return <div ref={surface} hidden className="cs-point-surface" aria-hidden="true"
    style={{ width: 'min(100%, ' + aspect * 100 + 'cqh)', aspectRatio: aspect }}>
    <div className="cs-tip" />
    <div className="cs-reverb">
      <b>Reverb</b>
      <strong>{fx.error ? 'Retry' : fx.pending ? '…' : fx.amount + '%'}</strong>
      <em>Pinch</em>
      {fx.selected === 'reverb' && <div style={{ width: fx.amount + '%' }} />}
    </div>
  </div>
}
