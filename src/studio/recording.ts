import type { Mixer } from './Console'
import type { ReplayAudioCapture } from '../lib/airMixReplay'
import { clock, dialAngle, filterLabel } from './controls'
import { drawBands, phraseStatus } from './trackDisplay'
import { fxLabel, fxPosition } from '../lib/fxDial'
import { effectiveDeckBpm } from '../lib/performanceWaveform'
import oak from './oak.webp'

export type RecordingMode = 'studio' | 'tab' | 'audio'
type Visual = { stream: MediaStream; release: () => void }
type Rect = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>
const accent = { a: '#74e0ff', b: '#ffc36c' }
const wood = new Image()
wood.src = oak

// Recompose the room without browser chrome, popups, recording controls or
// unrequested camera pixels. Reuse the actual WebGL layer and desk geometry.
function studioVideo(root: HTMLElement, current: () => Mixer, camera: boolean): Visual {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx || !canvas.captureStream) throw Error('Video unavailable. Choose audio only.')
  const scale = 1280 / Math.max(innerWidth, innerHeight)
  canvas.width = Math.round(innerWidth * scale / 2) * 2
  canvas.height = Math.round(innerHeight * scale / 2) * 2
  const duo = root.dataset.duo === 'true'
  const room = root.querySelector<HTMLImageElement>('.cs-room img')!
  const terrace = root.dataset.terrace === 'true' ? root.querySelector<HTMLImageElement>('.terrace img') : null
  const crowd = root.querySelector<HTMLCanvasElement>('.terrace canvas')
  const mirror = root.querySelector<HTMLElement>('.cs-mirror')!
  const video = root.querySelector<HTMLVideoElement>('.cs-mirror video')!
  const hardware = root.querySelector<HTMLCanvasElement>('.cs-hardware')!
  const copy = document.createElement('canvas')
  const layer = copy.getContext('2d')!
  let copied = false
  const copyFrame = () => {
    if (copy.width !== hardware.width || copy.height !== hardware.height) {
      copy.width = hardware.width
      copy.height = hardware.height
    }
    layer.clearRect(0, 0, copy.width, copy.height)
    layer.drawImage(hardware, 0, 0)
    copied = true
  }
  const bounds = new Map<string, DOMRect>()
  function rect(selector: string) {
    if (!bounds.has(selector)) bounds.set(selector, root.querySelector(selector)!.getBoundingClientRect())
    return bounds.get(selector)!
  }
  const resize = () => { bounds.clear(); copied = false; hardware.dispatchEvent(new Event('casa-redraw')) }
  function box(r: Rect, color: string | CanvasGradient, radius = 4) {
    ctx!.fillStyle = color
    ctx!.beginPath()
    ctx!.roundRect(r.x, r.y, r.width, r.height, radius)
    ctx!.fill()
  }
  function text(r: Rect, label: string, color: string, size: number) {
    ctx!.textAlign = 'center'
    ctx!.textBaseline = 'middle'
    ctx!.font = 'bold ' + size + 'px system-ui'
    ctx!.fillStyle = color
    ctx!.fillText(label, r.x + r.width / 2, r.y + r.height / 2, r.width * .92)
  }
  function image(source: CanvasImageSource, r: Rect) {
    ctx!.drawImage(source, r.x, r.y, r.width, r.height)
  }
  let frame = 0
  let last = -Infinity
  const draw = (now: number) => {
    const interval = 1000 / 24
    if (now - last >= interval) {
      last = now - last >= 2 * interval ? now : last + interval
      const mixer = current()
      const zoom = Math.min(canvas.width / innerWidth, canvas.height / innerHeight)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = '#1a120b'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(zoom, 0, 0, zoom, (canvas.width - innerWidth * zoom) / 2, (canvas.height - innerHeight * zoom) / 2)
      if (terrace?.naturalWidth) {
        image(terrace, rect('.terrace img'))
        if (crowd?.width) image(crowd, rect('.terrace canvas'))
      } else if (room.naturalWidth) image(room, rect('.cs-room img'))
      const unit = rect('.cs-unit')
      const table = { x: 0, y: unit.y - unit.height * .05, width: innerWidth, height: innerHeight }
      box(table, '#ab6c39')
      if (wood.naturalWidth) image(wood, table)
      const base = ctx.createLinearGradient(unit.x, 0, unit.right, 0)
      base.addColorStop(0, '#403e3b')
      base.addColorStop(.5, '#181819')
      base.addColorStop(1, '#373534')
      box({ x: unit.x, y: unit.y + 8, width: unit.width, height: unit.height }, '#141313', 14)
      box(unit, base, 14)
      if (duo) {
        const strip = rect('.duo-strip')
        const active = mixer.activeDeck
        const effect = mixer.effects[active]
        box(strip, '#141415', 6)
        text(rect('.duo-select'), effect.selected?.toUpperCase() ?? 'FX OFF', accent[active], Math.min(strip.height, strip.width) * .15)
        const power = rect('.duo-power')
        box(power, effect.selected ? '#4cdfff' : '#363638', power.width)
        text(power, effect.amount + '%', effect.selected ? '#112322' : '#fcf8f2', power.width * .23)
      } else box(rect('.cs-display'), '#0b1014', 6)
      const fader = rect('.cs-fader input')
      box({ x: fader.x, y: fader.y + fader.height / 2 - 2, width: fader.width, height: 4 }, '#060505')
      const gl = copied && hardware.dataset.ready === 'true'
      if (!gl) box({ x: fader.x + (mixer.crossfader + 100) / 200 * (fader.width - 8), y: fader.y, width: 8, height: fader.height }, '#f2e2c2')
      const meter = rect('.cs-meters')
      box(meter, '#0c0c0c')
      for (const id of ['a', 'b'] as const) {
        const deck = mixer.decks[id], color = accent[id], fx = mixer.effects[id]
        const prefix = '.cs-deck.cs-' + id + ' '
        const jog = rect(prefix + '.cs-jog')
        const font = jog.width * .055
        const level = meter.height * deck.audioLevel / 100
        box({ x: meter.x + meter.width * (id === 'a' ? .15 : .56), y: meter.bottom - level, width: meter.width * .29, height: level }, '#92ff9c', 0)
        if (!gl) {
          box(jog, '#0d0e11', jog.width)
          text(jog, Math.round(effectiveDeckBpm(deck) || 0) + ' BPM', color, font * 1.4)
        }
        for (const key of ['volume', 'filter', 'fx'] as const) {
          const selector = key === 'fx' ? prefix + '.cs-fx ' : '.cs-channel.cs-' + id + ' .cs-knob:' + (key === 'filter' ? 'first-child' : 'nth-child(2)') + ' '
          const dial = rect(selector + '.cs-dial')
          text(rect(selector + 'span'), key.toUpperCase(), '#fff1d6', font)
          text(rect(selector + 'b'), key === 'fx' ? fxLabel(fx) : key === 'filter' ? filterLabel(deck.filter) : deck.volume + '%', color, font)
          if (!gl) {
            box(dial, '#090909', dial.width)
            ctx.save()
            ctx.translate(dial.x + dial.width / 2, dial.y + dial.height / 2)
            ctx.rotate(dialAngle(key === 'fx' ? fxPosition(fx) : deck[key]) * Math.PI / 180)
            ctx.fillStyle = color
            ctx.fillRect(-1, -dial.height * .42, 2, dial.height * .3)
            ctx.restore()
          }
        }
        const track = rect('.cs-track.cs-' + id)
        const status = phraseStatus(deck)
        const section = status ? ' · ' + (status.approaching ? 'Drop in ' + status.countdown : status.current.kind) : ''
        if (duo) {
          box(track, '#08090a', 7)
          text({ x: track.x, y: track.y, width: track.width, height: track.height * .21 },
            id.toUpperCase() + '  ' + deck.name + section + '   ' + clock(deck.currentTime), color, track.height * .073)
          const roll = '.duo-screen.cs-' + id + ' .duo-roll'
          image(root.querySelector<HTMLCanvasElement>(roll)!, rect(roll))
          const map = rect('.duo-screen.cs-' + id + ' .duo-overview')
          if (deck.structure) drawBands(ctx, deck.structure, map.x, map.y, map.width, map.height, true)
          ctx.fillStyle = '#fff'
          ctx.fillRect(map.x + deck.currentTime / (deck.duration || 1) * map.width, map.y, 2, map.height)
          const rail = rect('.cs-channel.cs-' + id + ' .duo-level')
          const vertical = rail.height > rail.width
          const x = rail.x + rail.width * (vertical ? .5 : deck.volume / 100)
          const y = rail.y + rail.height * (vertical ? 1 - deck.volume / 100 : .5)
          box({ x: vertical ? x - 2 : rail.x, y: vertical ? rail.y : y - 2,
            width: vertical ? 4 : rail.width, height: vertical ? rail.height : 4 }, '#080808')
          box({ x: x - 5, y: y - 4, width: 10, height: 8 }, color, 2)
        } else {
          text({ x: track.x, y: track.y, width: track.width, height: track.height * .4 },
            id.toUpperCase() + '   ' + deck.name + section + '    ' + clock(deck.currentTime), color, track.height * .33)
          if (deck.structure) {
            drawBands(ctx, deck.structure, track.x, track.y + track.height * .4, track.width, track.height * .55, true)
          } else {
            ctx.fillStyle = color
            for (let i = 0; i < 120; i++) {
              const h = track.height * .55 * (deck.overview[Math.floor(i * deck.overview.length / 120)] || .06)
              ctx.fillRect(track.x + i * track.width / 120, track.y + track.height * .7 - h / 2, track.width / 150, h)
            }
          }
          ctx.fillStyle = '#fff'
          ctx.fillRect(track.x + track.width * deck.currentTime / (deck.duration || 1), track.y, 1.5, track.height)
        }
        const pad = (selector: string, label: string, on = false, round = false) => {
          const r = rect(prefix + selector)
          box(r, on ? color : '#141415', round ? r.width : 4)
          text(r, label, on ? '#141314' : '#f6e7ce', font)
        }
        pad('.cs-deck-head button', 'DECK ' + id.toUpperCase(), mixer.activeDeck === id)
        pad('.cs-deck-head button:nth-child(2)', 'LOAD')
        pad('.cs-bass', deck.bassDb ? deck.bassDb + ' dB' : 'BASS', deck.bassDb < 0, true)
        pad('.cs-sync', mixer.bpmSyncMaster === id ? 'LEAD' : 'SYNC', mixer.bpmSyncTarget === id, true)
        pad('.cs-transport button:first-child', 'CUE', false, true)
        pad('.cs-transport button:last-child', deck.playing ? 'Ⅱ' : '▶', deck.playing, true)
        const pads = duo ? ['A', 'B', 'C', 'D'] : ['echo', 'delay', 'reverb', 'flanger']
        pads.forEach((name, i) => {
          const selector = '.cs-pads button:nth-child(' + (i + 1) + ')'
          pad(selector, name.toUpperCase(), duo ? root.querySelector<HTMLElement>(prefix + selector)?.dataset.saved === 'true' : fx.selected === name)
        })
      }
      if (gl) image(copy, rect('.cs-hardware'))
      // A dragged camera changes position without firing ResizeObserver.
      const monitor = mirror.getBoundingClientRect()
      if (camera || (!terrace && !mirror.dataset.floating)) box(monitor, '#1d1b19', 10)
      if (camera && video.readyState >= 2 && video.srcObject) {
        ctx.save()
        ctx.translate(monitor.x + monitor.width, monitor.y)
        ctx.scale(-1, 1)
        const fit = Math.min(monitor.width / video.videoWidth, monitor.height / video.videoHeight)
        const w = video.videoWidth * fit, h = video.videoHeight * fit
        ctx.drawImage(video, (monitor.width - w) / 2, (monitor.height - h) / 2, w, h)
        ctx.restore()
      } else if (!terrace && !mirror.dataset.floating) {
        text(monitor, 'Casa', '#fff2d7', monitor.height * .32)
        text({ ...monitor, y: monitor.y + monitor.height * .26 }, 'U L T R A   V I S I O N', '#d7b17c', monitor.height * .07)
      }
    }
    frame = requestAnimationFrame(draw)
  }
  const stream = canvas.captureStream(24)
  // Duo's camera can resize without a window resize. Discard old geometry
  // before composing the next frame, including the moving screen bezels.
  const monitorObserver = duo && typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => bounds.clear()) : null
  const release = () => {
    monitorObserver?.disconnect()
    cancelAnimationFrame(frame)
    hardware.removeEventListener('casa-frame', copyFrame)
    hardware.removeAttribute('data-capture')
    window.removeEventListener('resize', resize)
    stream.getTracks().forEach(track => track.stop())
  }
  try {
    monitorObserver?.observe(root.querySelector('.cs-mirror')!)
    hardware.dataset.capture = 'true'
    hardware.addEventListener('casa-frame', copyFrame)
    window.addEventListener('resize', resize)
    resize()
    draw(performance.now())
    return { stream, release }
  } catch (error) {
    release()
    throw error
  }
}

export async function captureMix(mode: RecordingMode, root: HTMLElement, current: () => Mixer, camera: boolean): Promise<ReplayAudioCapture> {
  if (mode === 'audio') return current().createMasterCapture()
  let visual: Visual | undefined
  let audio: ReplayAudioCapture | undefined
  try {
    if (mode === 'tab') {
      const options = { video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' }
      const stream = await navigator.mediaDevices.getDisplayMedia(options)
      visual = { stream, release: () => stream.getTracks().forEach(track => track.stop()) }
      const surface = stream.getVideoTracks()[0]?.getSettings().displaySurface
      if (surface !== 'browser') throw Error('Select the Casa browser tab or use Casa video.')
    } else visual = studioVideo(root, current, camera)
    const video = visual.stream.getVideoTracks()[0]
    if (!video || video.readyState === 'ended') throw Error('No video available. Try recording audio only.')
    audio = await current().createMasterCapture()
    const stream = new MediaStream([video, ...audio.stream.getAudioTracks()])
    return { stream, release: () => { visual?.release(); audio?.release() } }
  } catch (error) {
    visual?.release()
    audio?.release()
    if (error instanceof DOMException && error.name === 'NotAllowedError') throw Error('Tab capture cancelled. Choose Casa video or try again.')
    throw error
  }
}
