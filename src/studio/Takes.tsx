import ReplaySheet from '../components/ReplaySheet'
import { clock } from './controls'
import type { useTakes } from './useTakes'

export function Takes({ library, solo }: { library: ReturnType<typeof useTakes>; solo: (value: boolean) => void }) {
  const { takes, selected, select, remove } = library
  if (!selected) return null
  return (
    <ReplaySheet key={selected.url} artifact={selected} duration={clock(selected.durationMs / 1000)}
      onPreview={solo} onClose={() => select(null)} onDiscard={() => remove(selected)}>
      <div className="cs-actions">
        {takes.map(take => <button key={take.url} aria-pressed={take === selected}
          onClick={() => select(take)}>Take {take.number}</button>)}
      </div>
      <small>{takes.length === 3 ? 'Three takes saved. Discard one to record again.' : 'Preview mutes the live decks until you pause or close.'}</small>
    </ReplaySheet>
  )
}
