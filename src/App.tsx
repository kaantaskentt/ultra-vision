import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import './styles/dj-stage.css'
import {
  AppHeader,
  PrivacyFooter,
  type Screen,
} from './components/AppShell'
import { useDjMixer } from './hooks/useDjMixer'
import { useLocalReplay } from './hooks/useLocalReplay'
import { useVisionRuntime } from './hooks/useVisionRuntime'
import type { HandSummary, TargetColor } from './lib/vision'
import type { LocalCrateTrack } from './lib/localCrate'
const DjRoomScreen = lazy(() => import('./screens/DjRoomScreen').then(module => ({ default: module.DjRoomScreen })))
const CasaStudio = lazy(() => import('./studio/CasaStudio'))
const VisionScreen = lazy(() => import('./screens/VisionScreen').then((module) => ({ default: module.VisionScreen })))

const ignorePrimaryGestureFrame = () => undefined

function App() {
  const [screen, setScreen] = useState<Screen>('dj-room')
  const [djNavigationLocked, setDjNavigationLocked] = useState(false)
  const [targetColor, setTargetColor] = useState<TargetColor>('purple')
  const [localCrate, setLocalCrate] = useState<LocalCrateTrack[]>([])
  const studio = ['', '/studio', '/fixed-demo'].includes(window.location.pathname.replace(/\/$/, ''))
  const mixer = useDjMixer(studio)
  const replay = useLocalReplay({ createMasterCapture: mixer.createMasterCapture })
  const {
    cancelDemoMix,
    handleHandsFrame,
    releaseGestureSession,
    setAudioElement,
  } = mixer
  const setDeckAAudioElement = useCallback(
    (element: HTMLAudioElement | null) => setAudioElement('a', element),
    [setAudioElement],
  )
  const setDeckBAudioElement = useCallback(
    (element: HTMLAudioElement | null) => setAudioElement('b', element),
    [setAudioElement],
  )
  const handleVisionHands = useCallback(
    (hands: HandSummary[], sampleTime: number) => {
      if (screen === 'dj-room') handleHandsFrame(hands, sampleTime)
    },
    [handleHandsFrame, screen],
  )
  const vision = useVisionRuntime({
    enableFace: screen === 'vision',
    targetColor,
    onGestureFrame: ignorePrimaryGestureFrame,
    onHandsFrame: handleVisionHands,
  })
  const previousScreenRef = useRef(screen)
  const previousCameraStatusRef = useRef(vision.status)

  useEffect(() => {
    const previousScreen = previousScreenRef.current
    const previousCameraStatus = previousCameraStatusRef.current
    previousScreenRef.current = screen
    previousCameraStatusRef.current = vision.status

    if (previousScreen === 'dj-room' && screen === 'vision') {
      cancelDemoMix()
      releaseGestureSession('left-dj-room')
    } else if (
      screen === 'dj-room' &&
      previousCameraStatus !== vision.status &&
      vision.status === 'idle'
    ) {
      releaseGestureSession('camera-stopped')
    } else if (screen === 'dj-room' && vision.status === 'error') {
      releaseGestureSession('camera-error')
    }
  }, [cancelDemoMix, releaseGestureSession, screen, vision.status])

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [screen])

  if (studio) {
    return (
      <>
        <audio ref={setDeckAAudioElement} preload="metadata" />
        <audio ref={setDeckBAudioElement} preload="metadata" />
        <Suspense fallback={<output className="uv-opening">Casa</output>}>
          <CasaStudio replay={replay} mixer={mixer} vision={vision} />
        </Suspense>
      </>
    )
  }

  return (
    <div className="app">
      <audio ref={setDeckAAudioElement} preload="metadata" />
      <audio ref={setDeckBAudioElement} preload="metadata" />
      <AppHeader
        screen={screen}
        onScreenChange={setScreen}
        navigationLocked={djNavigationLocked}
      />
      <main id="main-content" className="app-main">
        {screen === 'vision' && (
          <Suspense fallback={<output>Opening Vision…</output>}><VisionScreen
            vision={vision}
            targetColor={targetColor}
            onTargetColorChange={setTargetColor}
          /></Suspense>
        )}
        {screen === 'dj-room' && (
          <Suspense fallback={<output>Opening DJ Room…</output>}><DjRoomScreen
            vision={vision}
            mixer={mixer}
            replay={replay}
            localCrate={localCrate}
            onLocalCrateChange={setLocalCrate}
            onNavigationLockChange={setDjNavigationLocked}
          /></Suspense>
        )}
      </main>
      <PrivacyFooter />
      <div className="sr-only" aria-live="polite">
        {vision.message}
      </div>
    </div>
  )
}

export default App
