import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Camera, CameraOff, Hand, ScanFace, Activity } from 'lucide-react'
import { useVisionRuntime } from '../hooks/useVisionRuntime'
import { trackLabHand, type LabPose } from './kinematics'
import backdrop from './atelier.webp'
import portrait from './atelier-portrait.webp'
import './lab.css'

const studies = ['Hands', 'Face', 'Motion'] as const
const icons = { Hands: Hand, Face: ScanFace, Motion: Activity }
const noop = () => undefined
function count(n: number, label: string) {
  return n + ' ' + label + (n === 1 ? '' : 's')
}

export default function VisionLab({ exit, transport }: { exit: () => void; transport: ReactNode }) {
  const [mode, setMode] = useState<(typeof studies)[number]>('Hands')
  const pose = useRef<LabPose | null>(null)
  const robot = useRef<HTMLCanvasElement>(null)
  const chart = useRef<HTMLCanvasElement>(null)
  const [fallback, setFallback] = useState(false)
  // A separate lifecycle keeps lab samples out of the DJ gesture callbacks.
  const vision = useVisionRuntime({
    targetColor: 'purple',
    enableFace: true,
    labMode: mode,
    onGestureFrame: noop,
    onLabHand(frame, aspect) {
      const next = trackLabHand(frame, aspect, performance.now(), pose.current)
      if (next) pose.current = next
    },
  })
  const { analysis, status, message } = vision
  const live = status === 'running',
    starting = status === 'loading',
    failed = status === 'error'
  const Icon = icons[mode]
  const faceReady = analysis.faceLabel !== 'Face tracking off'
  useEffect(() => {
    const surface = robot.current!
    let closed = false
    let dispose: (() => void) | undefined
    if (!surface.getContext('webgl2', { alpha: true, antialias: true })) {
      setFallback(true)
      return
    }
    void import('./robot')
      .then(({ buildRobot }) => {
        if (!closed) dispose = buildRobot(surface, pose)
      })
      .catch(() => {
        if (!closed) setFallback(true)
      })
    return () => {
      closed = true
      dispose?.()
    }
  }, [])
  useEffect(() => {
    const pen = chart.current?.getContext('2d')
    if (!pen) return
    pen.clearRect(0, 0, 200, 44)
    pen.fillStyle = '#985219'
    analysis.motionHistory.forEach((val, i) => {
      const h = 2 + val * 0.4
      pen.fillRect(i * 5, 22 - h / 2, 3, h)
    })
  }, [analysis.motionHistory])
  const pending = starting || live
  const hint =
    mode === 'Hands'
      ? 'Raise a hand to move the robot'
      : mode === 'Face'
        ? 'Look into the camera'
        : 'Move to reveal changing pixels'
  const faceUnavailable = !faceReady && /could not|paused/.test(message)
  return (
    <section className="atelier" aria-labelledby="lab-name">
      <div className="lab-set">
        <picture>
          <source media="(max-aspect-ratio: 1/1)" srcSet={portrait} />
          <img alt="" src={backdrop} fetchPriority="high" />
        </picture>
        <canvas className="lab-robot" ref={robot} aria-hidden="true" />
        <div className="lab-screen">
          <video ref={vision.setVideoElement} muted playsInline aria-label="Mirrored lab camera" />
          <canvas ref={vision.setCanvasElement} aria-hidden="true" />
          {live ? (
            <>
              <span className="lab-light">Live</span>
              {((mode === 'Hands' && !analysis.hands.length) ||
                (mode === 'Face' && !analysis.faceCount) ||
                mode === 'Motion') && (
                <span className="lab-hint">
                  {mode === 'Motion'
                    ? analysis.changeRegion
                    : mode === 'Face' && !faceReady
                      ? faceUnavailable
                        ? 'Face tracking unavailable · Restart camera'
                        : 'Loading face tracking…'
                      : hint}
                </span>
              )}
            </>
          ) : (
            <div className="lab-intro">
              <Icon aria-hidden="true" />
              <strong>
                {starting
                  ? 'Opening camera…'
                  : failed
                    ? 'Camera unavailable'
                    : mode === 'Hands' && !fallback
                      ? 'Move the robotic hand'
                      : mode === 'Hands'
                        ? 'Track your fingers'
                        : mode === 'Face'
                          ? 'Explore face tracking'
                          : 'See frame changes'}
              </strong>
              <output>{failed ? message : 'Camera stays on this device'}</output>
              <button onClick={starting ? vision.stop : () => void vision.start()}>
                <Camera />
                {starting ? 'Cancel' : failed ? 'Retry camera' : 'Start camera'}
              </button>
            </div>
          )}
        </div>
        <div className="lab-readout">
          {mode === 'Hands' ? (
            <>
              <span>{live ? count(analysis.hands.length, 'hand') : 'Hands'}</span>
              <span>{live ? count(analysis.fingerCount ?? 0, 'finger') : 'Fingers'}</span>
              <span>{live && faceReady ? count(analysis.faceCount, 'face') : 'Faces'}</span>
            </>
          ) : mode === 'Face' ? (
            <>
              <span>{live && faceReady ? count(analysis.faceCount, 'face') : 'Faces'}</span>
              <span>Smile {analysis.faceCount ? analysis.smileScore + '%' : '–'}</span>
              <span>Eyes open {analysis.faceCount ? analysis.eyeOpenScore + '%' : '–'}</span>
            </>
          ) : (
            <>
              <span>{live ? analysis.motionChangedPercent + '% changed' : 'Motion'}</span>
              <span>{live ? analysis.fps + ' FPS' : 'Frame rate'}</span>
            </>
          )}
          <canvas ref={chart} width="200" height="44" aria-hidden="true" />
          <span>Frame change</span>
        </div>
      </div>
      <button
        className="house-back"
        onClick={() => {
          vision.stop()
          exit()
        }}
      >
        <ArrowLeft /> Rooms
      </button>
      {transport}
      <h1 id="lab-name">Vision Lab</h1>
      <nav className="lab-bar" aria-label="Vision studies">
        {studies.map((name) => (
          <button key={name} aria-pressed={name === mode} onClick={() => setMode(name)}>
            {name}
          </button>
        ))}
        {pending && (
          <button
            className="lab-stop"
            aria-label={starting ? 'Cancel camera' : 'Stop camera'}
            onClick={vision.stop}
          >
            <CameraOff />
            <span>Stop camera</span>
          </button>
        )}
      </nav>
    </section>
  )
}
