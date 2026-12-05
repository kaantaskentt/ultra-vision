import type { CameraStagePoint } from './cameraGeometry'

/** A compact, display-oriented pointing area controls the entire instrument.
 * This is a cursor mapping, not the landmark overlay: it must reach controls
 * outside a letterboxed camera image without requiring outstretched arms.
 */
export function mapSeatedPointerToStage(x: number, y: number): CameraStagePoint {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
    return { x: 0.5, y: 0.5, visible: false }
  }
  return {
    x: Math.max(0, Math.min(1, (x - 0.22) / 0.56)),
    y: Math.max(0, Math.min(1, (y - 0.3) / 0.48)),
    visible: true,
  }
}
