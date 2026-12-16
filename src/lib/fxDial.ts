import type { DjEffect } from './djEffects'

type EffectState = { selected: DjEffect | null; amount: number; rate: number }

export function isRepeat(effect: DjEffect | null) {
  return effect === 'echo' || effect === 'delay'
}

export function dialStep(effect: DjEffect | null) {
  return isRepeat(effect) ? 25 : 1
}

export function snapRate(effect: DjEffect, rate: number) {
  const step = dialStep(effect)
  return Number.isFinite(rate) ? Math.round(Math.max(0, Math.min(100, rate)) / step) * step : 50
}

// Clockwise means faster. The middle detent retains the original timing.
const divisions = {
  echo: [[2, '2'], [1.5, '3/2'], [1, '1'], [.5, '1/2'], [.25, '1/4']],
  delay: [[1, '1'], [.75, '3/4'], [.5, '1/2'], [.25, '1/4'], [.125, '1/8']],
} as const
export function repeatBeats(effect: 'echo' | 'delay', rate: number) {
  const [beats, fraction] = divisions[effect][snapRate(effect, rate) / 25]
  return { fraction, beats }
}

export function sweepHz(effect: 'flanger' | 'phaser', rate: number) {
  return (effect === 'flanger' ? .16 : .22) * 2 ** ((snapRate(effect, rate) - 50) / 12.5)
}

export function fxPosition({ selected, amount, rate }: EffectState) {
  return !selected ? 0 : selected === 'reverb' ? amount : rate
}

export function fxLabel({ selected, amount, rate }: EffectState) {
  switch (selected) {
    case null: return 'Off'
    case 'reverb': return amount + '%'
    case 'echo':
    case 'delay': return repeatBeats(selected, rate).fraction
    case 'flanger':
    case 'phaser': return sweepHz(selected, rate).toFixed(2) + ' Hz'
  }
}
