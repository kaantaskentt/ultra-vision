import type { DeckState } from '../hooks/useDjMixer'
import type { SectionKind, Structure } from '../lib/trackStructure'
import { clock } from './controls'

export const sectionColor: Record<SectionKind, string> = {
  Intro: '#8abfff', Groove: '#49dfbe', Break: '#ad98ff',
  Build: '#ffbe53', Drop: '#ff647f', Outro: '#91adcc',
}

type Timeline = Pick<DeckState, 'structure' | 'bpm' | 'beatGridConfidence' | 'beatLoop' | 'tempo' | 'currentTime'>

// All boundaries are in source seconds. A synced deck moves through them
// faster, but a four-bar gap remains four bars at any playback rate.
export function phraseStatus(deck: Timeline) {
  const sections = deck.structure?.sections
  if (!sections?.length) return null
  const playhead = deck.currentTime + .001 // media time can round down after a seek
  const current = sections.findLast(section => section.start <= playhead) ?? sections[0]
  const drop = sections.find(section => section.kind === 'Drop' && section.start > playhead)
  let countdown = ''
  let approaching = false
  if (drop && !deck.beatLoop) {
    const delta = drop.start - deck.currentTime
    if (deck.bpm && deck.beatGridConfidence >= .65) {
      const beats = Math.max(1, Math.ceil(delta * deck.bpm / 60 - .0001))
      const bars = Math.ceil(beats / 4)
      approaching = bars <= 16
      countdown = beats <= 4 ? beats + (beats === 1 ? ' beat' : ' beats') : bars + ' bars'
    } else {
      const seconds = Math.ceil(delta / (1 + deck.tempo / 100))
      approaching = seconds <= 30
      countdown = clock(seconds)
    }
  }
  return { current, countdown, approaching }
}

// Shared by the controller display, the platter LCD and the track map.
// Draw from the outside in so the bass stays visible through bright hats.
export function drawBands(ctx: CanvasRenderingContext2D, map: Structure, x: number, y: number, w: number, h: number, strip: boolean) {
  const { bands, sections, duration } = map
  const wave = strip && sections.length ? h * .76 : h
  const dx = w / bands.length
  const center = y + wave / 2
  for (let i = 0; i < bands.length; i++) {
    const { low, mid, high } = bands[i]
    const bass = low * .58, body = bass + mid * .32
    const draw = (height: number, color: string) => {
      ctx.fillStyle = color
      ctx.fillRect(x + i * dx, center - height * wave / 2, dx * .94, height * wave)
    }
    draw(Math.min(1, body + high * .32), '#ffe5b9')
    draw(body, '#f49932')
    draw(bass, '#359eff')
  }
  sections.forEach(({ kind, start }, i) => {
    const left = x + start / duration * w
    ctx.fillStyle = sectionColor[kind]
    if (strip) {
      const end = sections[i + 1]?.start ?? duration
      ctx.fillRect(left, y + h * .85, Math.max(1, (end - start) / duration * w - 2), h * .15)
    }
    if (kind === 'Drop') {
      const size = Math.min(w * .013, h * .16)
      ctx.fillRect(left - 1.5, y, 3, wave)
      for (let row = 0; row < size; row++) ctx.fillRect(left - size + row, y + row, (size - row) * 2, 1.1)
    }
  })
}
