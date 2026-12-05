import type { HandSummary } from './vision'

export type HandSlot = 'left' | 'right'

export type HandAssignmentAnchor = Readonly<{
  x: number
  y: number
  lastSeenAt: number
  missingSince: number | null
  velocityX: number
  velocityY: number
  samples: number
}>

export type HandAssignmentState = Readonly<
  Record<HandSlot, HandAssignmentAnchor | null>
>

export type HandAssignmentResult = Readonly<{
  state: HandAssignmentState
  left: HandSummary | null
  right: HandSummary | null
}>

export const HAND_ASSIGNMENT_LOSS_GRACE_MS = 260
export const HAND_ASSIGNMENT_MAX_JUMP = 0.35

const SLOTS: readonly HandSlot[] = ['left', 'right']

export function createHandAssignmentState(): HandAssignmentState {
  return { left: null, right: null }
}

export function physicalSlotForRawHandedness(label: string): HandSlot | null {
  const normalized = label.trim().toLowerCase()
  // HandLandmarker sees the unmirrored video frame, while MediaPipe handedness
  // labels assume mirrored selfie input. Swap the raw label once at the
  // performance ownership boundary: physical left and right retain stable slots.
  if (normalized === 'right') return 'left'
  if (normalized === 'left') return 'right'
  return null
}

function distanceFromAnchor(hand: HandSummary, anchor: HandAssignmentAnchor) {
  return Math.hypot(hand.x - anchor.x, hand.y - anchor.y)
}

function continuityIsActive(anchor: HandAssignmentAnchor, now: number) {
  return Math.max(0, now - anchor.lastSeenAt) <= HAND_ASSIGNMENT_LOSS_GRACE_MS
}

export function assignHandsToStableSlots(
  previous: HandAssignmentState,
  candidates: readonly HandSummary[],
  now: number,
): HandAssignmentResult {
  const usableCandidates = candidates
    .map((hand, index) => ({ hand, index }))
    .filter(({ hand }) => Number.isFinite(hand.x) && Number.isFinite(hand.y))
  const assignedHands: Record<HandSlot, HandSummary | null> = {
    left: null,
    right: null,
  }
  const assignedCandidateIndexes = new Set<number>()
  // Match the entire pair against motion predictions before consulting labels.
  // Detector order and screen side are never ownership signals. Labels are
  // useful on first acquisition, but can invert when a palm rotates.
  const active = SLOTS.filter((slot) => {
    const anchor = previous[slot]
    return anchor && continuityIsActive(anchor, now)
  })
  const cost = (slot: HandSlot, hand: HandSummary) => {
    const anchor = previous[slot]!
    if (distanceFromAnchor(hand, anchor) > HAND_ASSIGNMENT_MAX_JUMP) return Infinity
    const dt = Math.min(80, Math.max(0, now - anchor.lastSeenAt))
    const predicted = Math.hypot(
      hand.x - anchor.x - anchor.velocityX * dt,
      hand.y - anchor.y - anchor.velocityY * dt,
    )
    const mismatch = physicalSlotForRawHandedness(hand.label) !== slot
    // A lone newly seen or reacquired hand is not sufficient evidence to
    // override handedness. An established continuous trajectory is.
    if (mismatch && usableCandidates.length === 1 &&
      (anchor.samples < 3 || anchor.missingSince !== null || predicted > 0.10)) return Infinity
    return predicted + (mismatch ? (anchor.samples < 3 ? 0.3 : 0.045) : 0)
  }
  const options: Array<{ matches: Array<{ slot: HandSlot; index: number }>; cost: number }> = []
  const enumerate = (index: number, matches: Array<{ slot: HandSlot; index: number }>, total: number) => {
    if (index === active.length) { options.push({ matches, cost: total }); return }
    const slot = active[index]
    enumerate(index + 1, matches, total + 0.5)
    for (const candidate of usableCandidates) {
      if (matches.some((match) => match.index === candidate.index)) continue
      const score = cost(slot, candidate.hand)
      if (Number.isFinite(score)) enumerate(index + 1, [...matches, { slot, index: candidate.index }], total + score)
    }
  }
  enumerate(0, [], 0)
  options.sort((a, b) => a.cost - b.cost)
  const best = options[0]
  const next = options[1]
  // At an ambiguous overlap, hold values rather than handing a control to the
  // other person/hand. Fresh pickup follows if tracking was interrupted.
  const ambiguous = best && next && best.matches.length > 0 &&
    next.matches.length === best.matches.length && next.cost - best.cost < 0.018
  if (best && !ambiguous) {
    for (const match of best.matches) {
      const candidate = usableCandidates.find(({ index }) => index === match.index)!
      assignedHands[match.slot] = candidate.hand
      assignedCandidateIndexes.add(candidate.index)
    }
  }

  for (const slot of SLOTS) {
    if (assignedHands[slot]) continue
    const anchor = previous[slot]

    // While an anchor is still fresh, a far-away candidate is more likely to
    // be a detector reorder or handedness glitch than the same physical hand.
    if (anchor && continuityIsActive(anchor, now)) continue

    const matchingCandidate = usableCandidates.find(
      ({ hand, index }) =>
        !assignedCandidateIndexes.has(index) &&
        physicalSlotForRawHandedness(hand.label) === slot &&
        !active.some((other) => other !== slot && !assignedHands[other] &&
          distanceFromAnchor(hand, previous[other]!) <= HAND_ASSIGNMENT_MAX_JUMP),
    )
    if (!matchingCandidate) continue

    assignedHands[slot] = matchingCandidate.hand
    assignedCandidateIndexes.add(matchingCandidate.index)
  }

  const nextState = {} as Record<HandSlot, HandAssignmentAnchor | null>
  for (const slot of SLOTS) {
    const hand = assignedHands[slot]
    const anchor = previous[slot]
    if (hand) {
      const continuous = anchor && continuityIsActive(anchor, now) && anchor.missingSince === null
      const dt = continuous ? Math.max(16, now - anchor.lastSeenAt) : 1
      nextState[slot] = {
        x: hand.x, y: hand.y, lastSeenAt: now, missingSince: null,
        velocityX: continuous ? (hand.x - anchor.x) / dt : 0,
        velocityY: continuous ? (hand.y - anchor.y) / dt : 0,
        samples: continuous ? anchor.samples + 1 : 1,
      }
    } else {
      nextState[slot] = anchor ? { ...anchor, missingSince: anchor.missingSince ?? now } : null
    }
  }

  return {
    state: nextState,
    left: assignedHands.left,
    right: assignedHands.right,
  }
}
