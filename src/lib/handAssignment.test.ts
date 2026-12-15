import { describe, expect, it } from 'vitest'
import {
  HAND_ASSIGNMENT_LOSS_GRACE_MS,
  assignHandsToStableSlots,
  createHandAssignmentState,
  physicalSlotForRawHandedness,
} from './handAssignment'
import type { HandSummary } from './vision'

function hand(id: string, label: string, x: number, y: number): HandSummary {
  return {
    id,
    label,
    count: 5,
    raised: { thumb: true, index: true, middle: true, ring: true, pinky: true },
    x,
    y,
    pointerX: x,
    pointerY: y,
    wristAngle: 0,
  }
}

describe('stable hand assignment', () => {
  it('does not move a newly acquired hand to an empty slot when its label flickers', () => {
    const initial = assignHandsToStableSlots(createHandAssignmentState(), [hand('left', 'Left', .3, .5)], 100)
    const uncertain = assignHandsToStableSlots(initial.state, [hand('left', 'Right', .31, .5)], 150)
    expect(uncertain.left).toBeNull()
    expect(uncertain.right).toBeNull()
    const recovered = assignHandsToStableSlots(uncertain.state, [hand('left', 'Left', .32, .5)], 200)
    expect(recovered.left?.id).toBe('left')
    expect(recovered.right).toBeNull()
  })
  it('keeps established hands through label flicker while their trajectories cross', () => {
    let state = createHandAssignmentState()
    for (let frame = 0; frame < 10; frame++) {
      const flipped = frame >= 4
      const result = assignHandsToStableSlots(state, [
        hand('physical-left', flipped ? 'Right' : 'Left', 0.2 + frame * 0.065, 0.4),
        hand('physical-right', flipped ? 'Left' : 'Right', 0.8 - frame * 0.065, 0.45),
      ].reverse(), 100 + frame * 50)
      expect(result.left?.id).toBe('physical-left')
      expect(result.right?.id).toBe('physical-right')
      state = result.state
    }
  })

  it('keeps an established lone hand when rotation flips its detector label', () => {
    let state = createHandAssignmentState()
    for (let frame = 0; frame < 8; frame++) {
      const result = assignHandsToStableSlots(state, [
        hand('same-hand', frame >= 3 ? 'Right' : 'Left', 0.3 + frame * 0.025, 0.5),
      ], 100 + frame * 50)
      expect(result.left?.id).toBe('same-hand')
      expect(result.right).toBeNull()
      state = result.state
    }
  })

  it('holds both controls at an ambiguous overlap instead of swapping ownership', () => {
    let state = createHandAssignmentState()
    for (let frame = 0; frame < 3; frame++) {
      state = assignHandsToStableSlots(state, [hand('l', 'Left', .4, .4), hand('r', 'Right', .6, .4)], frame * 50).state
    }
    const result = assignHandsToStableSlots(state, [hand('unknown1', 'Left', .5, .4), hand('unknown2', 'Left', .5, .4)], 150)
    expect(result.left).toBeNull()
    expect(result.right).toBeNull()
  })

  it('keeps the raw Left label on the physical left hand', () => {
    expect(physicalSlotForRawHandedness('Left')).toBe('left')
  })

  it('keeps the raw Right label on the physical right hand', () => {
    expect(physicalSlotForRawHandedness('Right')).toBe('right')
  })

  it('assigns normalized physical slots without changing mirrored cursor coordinates', () => {
    const result = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('physical-right', 'rIgHt', 0.8, 0.4), hand('physical-left', 'LEFT', 0.2, 0.4)],
      100,
    )

    expect(result.left?.id).toBe('physical-left')
    expect(result.right?.id).toBe('physical-right')
    expect(result.state.left).toMatchObject({ x: 0.2, y: 0.4, missingSince: null })
    expect(result.state.right).toMatchObject({ x: 0.8, y: 0.4, missingSince: null })
    expect(result.left?.pointerX).toBe(0.2)
    expect(result.right?.pointerX).toBe(0.8)
  })

  it('keeps stable slots when detector ordering changes', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left-first', 'Left', 0.2, 0.4), hand('right-first', 'Right', 0.8, 0.4)],
      100,
    )
    const reordered = assignHandsToStableSlots(
      initial.state,
      [hand('right-next', 'Right', 0.78, 0.41), hand('left-next', 'Left', 0.22, 0.39)],
      116,
    )

    expect(reordered.left?.id).toBe('left-next')
    expect(reordered.right?.id).toBe('right-next')
  })

  it('prefers same-label continuity when both candidates are closer to the opposite anchor', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left-first', 'Left', 0.4, 0.4), hand('right-first', 'Right', 0.6, 0.4)],
      100,
    )
    const crossed = assignHandsToStableSlots(
      initial.state,
      [hand('left-next', 'Left', 0.58, 0.4), hand('right-next', 'Right', 0.42, 0.4)],
      116,
    )

    expect(crossed.left?.id).toBe('left-next')
    expect(crossed.right?.id).toBe('right-next')
  })

  it('rejects a one-frame label swap in favor of spatial continuity', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left-first', 'Left', 0.2, 0.4), hand('right-first', 'Right', 0.8, 0.4)],
      100,
    )
    const swappedLabels = assignHandsToStableSlots(
      initial.state,
      [hand('physical-left', 'Right', 0.21, 0.4), hand('physical-right', 'Left', 0.79, 0.4)],
      116,
    )

    expect(swappedLabels.left?.id).toBe('physical-left')
    expect(swappedLabels.right?.id).toBe('physical-right')
  })

  it('keeps anchors during a short loss without outputting stale live hands', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left', 'Left', 0.2, 0.4), hand('right', 'Right', 0.8, 0.4)],
      100,
    )
    const lost = assignHandsToStableSlots(initial.state, [], 150)

    expect(lost.left).toBeNull()
    expect(lost.right).toBeNull()
    expect(lost.state.left).toMatchObject({ x: 0.2, y: 0.4, lastSeenAt: 100, missingSince: 150 })
    expect(lost.state.right).toMatchObject({ x: 0.8, y: 0.4, lastSeenAt: 100, missingSince: 150 })
  })

  it('never assigns a lone physical Right candidate to a missing Left slot during grace', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left', 'Left', 0.2, 0.4), hand('right', 'Right', 0.8, 0.4)],
      100,
    )
    const onlyRightNearLeft = assignHandsToStableSlots(
      initial.state,
      [hand('right-near-left', 'Right', 0.22, 0.4)],
      150,
    )

    expect(onlyRightNearLeft.left).toBeNull()
    expect(onlyRightNearLeft.right).toBeNull()
    expect(onlyRightNearLeft.state.left).toMatchObject({
      x: 0.2,
      lastSeenAt: 100,
      missingSince: 150,
    })
  })

  it('cancels loss when a nearby hand returns', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left', 'Left', 0.2, 0.4), hand('right', 'Right', 0.8, 0.4)],
      100,
    )
    const lost = assignHandsToStableSlots(initial.state, [], 150)
    const returned = assignHandsToStableSlots(
      lost.state,
      [hand('left-returned', 'Left', 0.23, 0.42)],
      180,
    )

    expect(returned.left?.id).toBe('left-returned')
    expect(returned.right).toBeNull()
    expect(returned.state.left?.missingSince).toBeNull()
    expect(returned.state.right?.missingSince).toBe(150)
  })

  it('rejects a far return during grace and accepts it after grace expires', () => {
    const initial = assignHandsToStableSlots(
      createHandAssignmentState(),
      [hand('left', 'Left', 0.15, 0.2)],
      100,
    )
    const lost = assignHandsToStableSlots(initial.state, [], 120)
    const tooSoon = assignHandsToStableSlots(
      lost.state,
      [hand('far-left', 'Left', 0.85, 0.8)],
      100 + HAND_ASSIGNMENT_LOSS_GRACE_MS,
    )
    const reacquired = assignHandsToStableSlots(
      tooSoon.state,
      [hand('far-left', 'Left', 0.85, 0.8)],
      100 + HAND_ASSIGNMENT_LOSS_GRACE_MS + 1,
    )

    expect(tooSoon.left).toBeNull()
    expect(tooSoon.state.left).toMatchObject({ x: 0.15, y: 0.2, lastSeenAt: 100 })
    expect(reacquired.left?.id).toBe('far-left')
    expect(reacquired.state.left).toMatchObject({
      x: 0.85,
      y: 0.8,
      lastSeenAt: 100 + HAND_ASSIGNMENT_LOSS_GRACE_MS + 1,
      missingSince: null,
    })
  })
})
