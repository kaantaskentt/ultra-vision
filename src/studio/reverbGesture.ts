import { isPointingHand, type HandSummary } from '../lib/vision'
import type { HandSlot } from '../lib/handAssignment'

export const POINT_SETTLE_MS = 90

type Hands = Record<HandSlot, HandSummary | null>
type Grab = { y: number; amount: number }
export type ReverbPose = {
  slot: HandSlot
  at: number
  pointedAt: number
  since: number
  palmX: number
  palmY: number
  grab: Grab | null
  amount: number
}

// Distances are in palm lengths. Separate close/open thresholds suppress chatter.
// A bent index can stop looking like a point just before the fingers touch.
export function trackReverb(last: ReverbPose | null, hands: Hands, now: number, amount: number): ReverbPose | null {
  // A slow render can skip the frame where thumb and index meet. Preserve
  // a confirmed aim for the same, stationary palm only. A missing hand
  // still clears it immediately and an existing drag never gets this grace.
  const palm = last && hands[last.slot]
  const sameAim = last && !last.grab && last.pointedAt - last.since >= POINT_SETTLE_MS && palm &&
    Math.hypot(palm.x - last.palmX, palm.y - last.palmY) < 0.1
  const windowMs = sameAim ? 750 : 300
  const prior = last && now - last.at <= windowMs ? last : null
  const pointing = (['left', 'right'] as const).filter(slot => isPointingHand(hands[slot]))
  if (pointing.length > 1) return null
  const slot = prior?.slot ?? pointing[0]
  if (!slot || (pointing.length && pointing[0] !== slot)) return null
  const hand = hands[slot]
  if (!hand?.pinch || !(hand.pointerX >= 0 && hand.pointerX <= 1 && hand.pointerY >= 0 && hand.pointerY <= 1)) return null
  const { gap, y, reach } = hand.pinch
  if (reach < 0.95 || !Number.isFinite(y + reach + gap)) return null

  if (prior?.grab && gap < 0.42) {
    const delta = prior.grab.y - y
    const travel = Math.sign(delta) * Math.max(0, Math.abs(delta) - 0.012)
    const target = Math.min(100, Math.max(0, prior.grab.amount + travel * 280))
    // Suppress one-percent flicker while holding still, while retaining both stops.
    const next = Math.round(target)
    return { ...prior, at: now, amount: next === 0 || next === 100 || Math.abs(next - prior.amount) >= 2 ? next : prior.amount }
  }
  if (pointing.length && gap >= 0.42) {
    return { slot, at: now, palmX: hand.x, palmY: hand.y, pointedAt: now,
      since: prior && !prior.grab ? prior.since : now, grab: null, amount }
  }
  if (!prior || prior.grab || now - prior.pointedAt > windowMs || gap >= 0.42) return null
  if (gap > 0.24) return { ...prior, at: now }
  if (now - prior.since < POINT_SETTLE_MS) return null
  return { ...prior, at: now, grab: { y, amount }, amount }
}
