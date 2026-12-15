import type { LocalReplayArtifact } from './localReplay'

export function shareableMix(artifact: LocalReplayArtifact) {
  if (!navigator.share || !navigator.canShare) return null
  const files = [new File([artifact.blob], artifact.filename, { type: artifact.mimeType.split(';')[0] })]
  try {
    return navigator.canShare({ files }) ? { files } : null
  } catch {
    return null
  }
}
