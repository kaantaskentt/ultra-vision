export const AIR_TARGET_DWELL_MS = 650
export const AIR_TARGET_MAX_DRIFT = 0.055

export type AirHandSlot = 'left' | 'right'

export type AirTargetId =
  | 'cue-a'
  | 'play-a'
  | 'cue-b'
  | 'play-b'
  | 'volume'
  | 'filter'
  | 'fx-phaser'
  | 'fx-flanger'
  | 'fx-echo'
  | 'fx-delay'
  | 'fx-reset'

export type AirTargetRect = Readonly<{
  left: number
  top: number
  right: number
  bottom: number
}>

export type AirTargetBounds = Readonly<
  Partial<Record<AirTargetId, AirTargetRect>>
>

const AIR_TARGET_IDS: readonly AirTargetId[] = [
  'cue-a',
  'play-a',
  'cue-b',
  'play-b',
  'volume',
  'filter',
  'fx-phaser', 'fx-flanger', 'fx-echo', 'fx-delay', 'fx-reset',
]

const SLOT_TARGETS: Readonly<Record<AirHandSlot, ReadonlySet<AirTargetId>>> = {
  left: new Set(['cue-a', 'play-a', 'volume', 'fx-phaser', 'fx-flanger', 'fx-echo', 'fx-delay', 'fx-reset']),
  right: new Set(['cue-b', 'play-b', 'filter', 'fx-phaser', 'fx-flanger', 'fx-echo', 'fx-delay', 'fx-reset']),
}

export type AirDwellState<T extends string = AirTargetId> = {
  target: T | null
  startedAt: number
  progress: number
  fired: boolean
  originX: number | null
  originY: number | null
}

export function createAirDwellState<T extends string = AirTargetId>(): AirDwellState<T> {
  return {
    target: null,
    startedAt: 0,
    progress: 0,
    fired: false,
    originX: null,
    originY: null,
  }
}

export function airTargetAtBounds(
  x: number,
  y: number,
  bounds: AirTargetBounds,
  slot?: AirHandSlot,
): AirTargetId | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null

  let match: { target: AirTargetId; area: number } | null = null
  for (const target of AIR_TARGET_IDS) {
    if (slot && !SLOT_TARGETS[slot].has(target)) continue
    const rect = bounds[target]
    if (
      !rect ||
      x < rect.left || x > rect.right ||
      y < rect.top || y > rect.bottom
    ) {
      continue
    }

    const area = Math.max(0, rect.right - rect.left) *
      Math.max(0, rect.bottom - rect.top)
    if (!match || area < match.area) match = { target, area }
  }

  return match?.target ?? null
}

export function transitionAirDwell<T extends string>(
  state: AirDwellState<T>,
  event: {
    enabled: boolean
    target: T | null
    now: number
    x?: number
    y?: number
  },
) {
  if (!event.enabled || !event.target) {
    return { state: createAirDwellState<T>(), activate: null as T | null }
  }

  if (state.target !== event.target) {
    return {
      state: {
        target: event.target,
        startedAt: event.now,
        progress: 0,
        fired: false,
        originX: event.x ?? null,
        originY: event.y ?? null,
      },
      activate: null as T | null,
    }
  }

  const drift =
    state.originX === null ||
    state.originY === null ||
    event.x === undefined ||
    event.y === undefined
      ? 0
      : Math.hypot(event.x - state.originX, event.y - state.originY)
  if (!state.fired && drift > AIR_TARGET_MAX_DRIFT) {
    return {
      state: {
        target: event.target,
        startedAt: event.now,
        progress: 0,
        fired: false,
        originX: event.x ?? null,
        originY: event.y ?? null,
      },
      activate: null as T | null,
    }
  }

  const progress = Math.min(
    1,
    Math.max(0, (event.now - state.startedAt) / AIR_TARGET_DWELL_MS),
  )
  const shouldActivate = progress >= 1 && !state.fired
  return {
    state: { ...state, progress, fired: state.fired || shouldActivate },
    activate: shouldActivate ? event.target : null,
  }
}
