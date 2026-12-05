export const MUSIC_STYLES = ['Deep house', 'UK garage', 'Melodic techno', 'Disco', 'Ambient'] as const

export function buildMusicBrief(style: string, bpm: number, direction: string) {
  const tempo = Math.round(Math.min(180, Math.max(70, Number.isFinite(bpm) ? bpm : 120)))
  const detail = direction.trim().slice(0, 1200)
  return `${style.trim() || 'Electronic'} instrumental, ${tempo} BPM, steady 4/4 groove. ${detail || 'Warm bass, crisp percussion, and a memorable original melodic motif.'} Clean 8-bar drum intro and outro for DJ mixing. Gradual arrangement changes, a clear downbeat, no tempo changes, no vocals.`
}
