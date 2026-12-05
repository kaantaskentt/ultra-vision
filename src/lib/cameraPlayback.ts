/** Bound video startup after permission is granted; permission itself may wait. */
export function waitForCameraPlayback(video: HTMLVideoElement, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    let timer: ReturnType<typeof setTimeout>
    const finish = (error?: unknown) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    const abort = () => finish(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    timer = setTimeout(() => finish(new DOMException('Camera video did not start.', 'TimeoutError')), 15_000)
    try {
      void video.play().then(() => finish(), finish)
    } catch (error) {
      finish(error)
    }
  })
}
