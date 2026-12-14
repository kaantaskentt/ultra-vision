import { useEffect, useRef, useState } from 'react'
import type { useLocalReplay } from '../hooks/useLocalReplay'
import type { LocalReplayArtifact } from '../lib/localReplay'

export type Replay = ReturnType<typeof useLocalReplay>
type Take = LocalReplayArtifact & { number: number }

export function useTakes({ artifact, discard }: Replay) {
  const [takes, setTakes] = useState<Take[]>([])
  const [selected, select] = useState<Take | null>(null)
  const urls = useRef(new Set<string>())
  const serial = useRef(0)
  useEffect(() => {
    const active = urls.current
    return () => {
      for (const url of active) URL.revokeObjectURL(url)
      active.clear()
    }
  }, [])
  useEffect(() => {
    if (!artifact) return
    const url = URL.createObjectURL(artifact.blob)
    const take = { ...artifact, url, number: ++serial.current }
    urls.current.add(url)
    setTakes(previous => [...previous, take])
    select(take)
    discard()
  }, [artifact, discard])
  function remove(take: Take) {
    URL.revokeObjectURL(take.url)
    urls.current.delete(take.url)
    setTakes(previous => previous.filter(item => item !== take))
    select(null)
  }
  return { takes, selected, select, remove }
}
