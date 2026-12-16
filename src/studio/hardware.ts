import {
  AmbientLight, BoxGeometry, CanvasTexture, CircleGeometry, DirectionalLight,
  Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhongMaterial, PerspectiveCamera,
  Scene, SRGBColorSpace, Vector2, WebGLRenderer, type Material,
} from 'three'
import { effectiveDeckBpm } from '../lib/performanceWaveform'
import { fxPosition } from '../lib/fxDial'
import { drawBands, phraseStatus, sectionColor } from './trackDisplay'
import type { DeckState } from '../hooks/useDjMixer'
import { clock, dialAngle } from './controls'
import type { Mixer } from './Console'

const tau = Math.PI * 2
type Profile = [radius: number, height: number][]

// The profiles are in the same units as the unprojected faceplate. Cutting
// grooves into the sidewall changes both the silhouette and the reflected light.
function turn(profile: Profile, material: Material, grooves = 0, depth = 0) {
  const geometry = new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), grooves ? grooves * 12 : 128)
  if (grooves) {
    const positions = geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const row = i % profile.length
      const fraction = row / (profile.length - 1)
      const angle = Math.floor(i / profile.length) * tau / 12
      const cut = Math.max(0, Math.cos(angle)) * Math.sin(Math.PI * fraction) ** 0.6
      const scale = 1 - depth * cut / profile[row][0]
      positions.setXYZ(i, positions.getX(i) * scale, positions.getY(i), positions.getZ(i) * scale)
    }
    geometry.computeVertexNormals()
  }
  geometry.rotateX(Math.PI / 2)
  return new Mesh(geometry, material)
}

function face(accent: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 768
  const ctx = canvas.getContext('2d')!
  ctx.translate(384, 384)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  const surface = new Mesh(new CircleGeometry(116, 128), new MeshBasicMaterial({ map }))
  surface.position.z = 36
  function circle(radius: number, color: string, width = 1) {
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, tau)
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke()
  }
  const grain = ctx.createConicGradient(0, 0, 0)
  const colors = ['#161719','#252528','#101011','#1f1e1e','#101012','#393835','#171719','#242424','#161719']
  colors.forEach((color, i) => grain.addColorStop(i / (colors.length - 1), color))
  ctx.fillStyle = grain
  ctx.fillRect(-384, -384, 768, 768)
  for (let r = 248; r < 384; r += 3) circle(r, r % 2 ? '#ffffff11' : '#00000060')
  circle(378, '#080808', 6)
  circle(366, '#ffffff3d', 2)
  ctx.fillStyle = '#b8b7af'
  for (let i = 0; i < 120; i++) {
    ctx.fillRect(-1.6, -355, 3.2, i % 5 ? 8 : 16)
    ctx.rotate(tau / 120)
  }
  circle(245, '#080809', 9)
  circle(237, '#515153', 3)
  circle(228, accent, 6)
  ctx.textAlign = 'center'
  let last = ''
  let lastSection = ''
  let source: DeckState['structure'] | undefined
  return {
    surface,
    update(deck: DeckState) {
      const bpm = effectiveDeckBpm(deck)
      const text = bpm ? String(Math.round(bpm)) : '–'
      const remaining = deck.duration ? Math.ceil(Math.max(0, deck.duration - deck.currentTime) / (1 + deck.tempo / 100)) : 0
      const key = text + ':' + remaining
      const status = phraseStatus(deck)
      const name = status?.current.kind ?? ''
      if (last === key && source === deck.structure && lastSection === name) return
      lastSection = name
      last = key
      source = deck.structure
      ctx.fillStyle = '#0c1117'
      ctx.beginPath()
      ctx.arc(0, 0, 224, 0, tau)
      ctx.fill()
      ctx.fillStyle = '#fffaf1'
      ctx.font = 'bold 104px monospace'
      ctx.fillText(text, 0, source ? -43 : 11)
      ctx.fillStyle = accent
      ctx.font = 'bold 42px sans-serif'
      ctx.fillText('B P M', 0, source ? -134 : 80)
      if (source) {
        const w = 394
        drawBands(ctx, source, -w / 2, -17, w, 76, false)
        const progress = Math.min(1, deck.currentTime / source.duration) * w
        ctx.fillStyle = '#05091099'
        ctx.fillRect(-w / 2, -17, progress, 76)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(progress - w / 2 - 3, -26, 6, 91)
        ctx.font = 'bold 62px monospace'
        ctx.fillText('−' + clock(remaining), 0, 126)
        if (status) {
          ctx.fillStyle = sectionColor[status.current.kind]
          ctx.font = 'bold 47px sans-serif'
          ctx.fillText(status.current.kind.toUpperCase(), 0, 179, 238)
        }
      }
      map.needsUpdate = true
    },
  }
}

function hardware(scene: Scene, unit: HTMLElement) {
  const rubber = new MeshPhongMaterial({ color: 0x141415, specular: 0x484644, shininess: 23 })
  const black = new MeshPhongMaterial({ color: 0x29282a, specular: 0x999998, shininess: 46 })
  const alloy = new MeshPhongMaterial({ color: 0xaaa59c, specular: 0xffffff, shininess: 32 })
  const white = new MeshBasicMaterial({ color: 0xfff6de })
  const plate = new Group()
  scene.add(plate)
  const mounts: { model: Group; target: HTMLElement; diameter: number }[] = []
  function mount(selector: string, diameter: number) {
    const target = unit.querySelector<HTMLElement>(selector)!
    const model = new Group()
    mounts.push({ model, target, diameter })
    plate.add(model)
    return model
  }

  const decks = (['a', 'b'] as const).map(id => {
    const wheel = mount('.cs-' + id + ' .cs-jog', 266)
    const accent = id === 'a' ? '#72deff' : '#ffbc5f'
    const light = new MeshBasicMaterial({ color: accent })
    const display = face(accent)
    const rotor = new Group()
    rotor.name = id + '-rotor'
    wheel.add(
      turn([[132,0],[134,3],[134,8],[130,11],[121,12]], rubber),
      turn([[128,10],[128,12],[125,13]], black),
      rotor, display.surface,
    )
    rotor.add(
      turn([[122,12],[129,14],[130,16],[130,19],[130,22],[130,25],[129,28],[128,30],[126,32]], alloy, 36, 6),
      turn([[126,32],[124,34],[117,36],[115,36]], alloy),
      turn([[117,35],[116,36.5],[115,36.5]], black),
    )
    const marker = new Mesh(new BoxGeometry(9, 13, 1), light)
    marker.position.set(0, 103, 36.5)
    rotor.add(marker)
    const knobs = (['filter', 'volume', 'fx'] as const).map((key, index) => {
      const base = mount(key === 'fx' ? '.cs-deck.cs-' + id + ' .cs-fx .cs-dial'
        : '.cs-channel.cs-' + id + ' .cs-knob:nth-child(' + (index + 1) + ') .cs-dial', 86)
      const dial = new Group()
      dial.name = id + '-' + key
      base.add(
        turn([[36,0],[36,2],[34,4],[28,4]], rubber),
        turn([[33,3],[33,5],[30,6]], light), dial,
      )
      dial.add(
        turn([[29,5],[29,8],[28,16],[27,28],[26,31]], rubber, 32, 1.9),
        turn([[26,31],[25,33],[23,34],[0,34]], black),
        turn([[26.5,28],[26.5,30],[26,31]], alloy),
      )
      const pointer = new Mesh(new BoxGeometry(key === 'fx' ? 6 : 4, 20, 1), white)
      pointer.position.set(0, 15, 34.4)
      dial.add(pointer)
      return { key, dial }
    })
    return { id, rotor, knobs, display }
  })

  const track = mount('.cs-fader input', 0)
  const thumb = new Group()
  thumb.name = 'crossfader'
  const grip = new Mesh(new BoxGeometry(30, 46, 14), black)
  grip.position.z = 9
  const stripe = new Mesh(new BoxGeometry(3, 46, 1), white)
  stripe.position.z = 16.5
  thumb.add(grip, stripe)
  for (const x of [-12, 12]) {
    const edge = new Mesh(new BoxGeometry(3, 46, 4), alloy)
    edge.position.set(x, 0, 16)
    thumb.add(edge)
  }
  track.add(thumb)
  let travel = 0
  function slide(value: number) {
    thumb.position.x = value / 100 * travel
  }

  // Measure layout without CSS transforms. The camera applies the same tilt
  // and perspective as the table, including during the entrance transition.
  function layout() {
    for (const { model, target, diameter } of mounts) {
      let x = target.offsetWidth / 2 - unit.offsetWidth / 2
      let y = target.offsetHeight / 2 - unit.offsetHeight / 2
      for (let node: HTMLElement | null = target; node && node !== unit; node = node.offsetParent as HTMLElement | null) {
        x += node.offsetLeft
        y += node.offsetTop
      }
      model.position.set(x, -y, 0)
      if (model === track) {
        const scale = target.offsetHeight > 60 ? 1.65 : 1
        thumb.scale.setScalar(scale)
        travel = (target.offsetWidth - 30 * scale) / 2
      } else model.scale.setScalar(target.offsetWidth / diameter)
    }
  }
  return { decks, layout, plate, slide }
}

export function buildHardware(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const table = canvas.parentElement!.querySelector<HTMLElement>('.cs-table')!
  const rig = canvas.closest('.cs-rig')
  const unit = table.querySelector<HTMLElement>('.cs-unit')!
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(35, 1, 10, 8000)
  const key = new DirectionalLight(0xffe3bc, 3.2)
  key.position.set(-6, 4, 3)
  const rim = new DirectionalLight(0xe0f1ff, 1.65)
  rim.position.set(4, 2, -1)
  scene.add(new AmbientLight(0xfff5ee, 0.85), key, rim)
  const { decks, layout, plate, slide } = hardware(scene, unit)
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let lastFrame = 0
  let lastCopy = -Infinity
  let moving = false
  let mixer: Mixer
  let dirty = true
  function resize() {
    layout()
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    // Size for the final desk even when the renderer loads midway through the rise.
    const scale = rig ? new DOMMatrix(getComputedStyle(rig).transform).a : canvas.getBoundingClientRect().width / width
    renderer.setPixelRatio(Math.min(1.8, Math.max(0.85, window.devicePixelRatio * scale * 1.35)))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    dirty = true
    requestDraw()
  }
  function draw(now: number) {
    frame = 0
    if (!mixer || document.hidden || context.isContextLost()) return
    if (dirty || moving) {
      const matrix = new DOMMatrix(getComputedStyle(table).transform)
      plate.rotation.x = -Math.atan2(matrix.m23, matrix.m22)
      // A parallel CSS view has no perspective term. Approximate it with
      // a long lens, keeping depth precision close to the hardware.
      camera.position.z = matrix.m34 ? -matrix.m33 / matrix.m34 : 1_000_000
      camera.near = Math.max(10, camera.position.z - 1500)
      camera.far = camera.position.z + 1500
      camera.fov = 360 / Math.PI * Math.atan(canvas.clientHeight / (2 * camera.position.z))
      camera.updateProjectionMatrix()
      dirty = false
    }
    const elapsed = Math.min(80, now - lastFrame)
    lastFrame = now
    let animate = moving
    for (const { id, rotor, knobs, display } of decks) {
      const deck = mixer.decks[id]
      display.update(deck)
      if (!motion.matches) {
        // One revolution per four source beats, even after a sync or a jog.
        rotor.rotation.z = -mixer.getPlaybackTime(id) * (deck.bpm || 120) * tau / 240
        if (deck.playing) animate = true
      }
      for (const { key, dial } of knobs) {
        const angle = -dialAngle(key === 'fx' ? fxPosition(mixer.effects[id]) : deck[key]) * Math.PI / 180
        const delta = angle - dial.rotation.z
        if (motion.matches || Math.abs(delta) < 0.004) dial.rotation.z = angle
        else {
          dial.rotation.z += delta * (1 - Math.exp(-elapsed / 45))
          animate = true
        }
      }
    }
    slide(mixer.crossfader)
    renderer.render(scene, camera)
    // Copy the live 3D pass before WebGL clears its drawing buffer.
    if (canvas.hasAttribute('data-capture') && (!animate || now - lastCopy >= 1000 / 24)) {
      canvas.dispatchEvent(new Event('casa-frame'))
      lastCopy = now - lastCopy >= 2000 / 24 ? now : lastCopy + 1000 / 24
    }
    if (canvas.dataset.ready !== 'true') canvas.dataset.ready = 'true'
    if (animate) requestDraw()
  }
  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function renderCaptureStart() {
    lastCopy = -Infinity
    // Populate the first recorded frame even when reduced motion stops the render loop.
    cancelAnimationFrame(frame)
    draw(performance.now())
  }
  const observer = new ResizeObserver(() => {
    resize()
    // ResizeObserver runs after animation callbacks. Repaint before the
    // compositor can show the old knobs over the newly positioned controls.
    if (canvas.dataset.ready === 'true') {
      cancelAnimationFrame(frame)
      draw(performance.now())
    }
  })
  observer.observe(unit)
  // In portrait both layouts share the same chassis size. The mixer moves
  // when the FX row appears, so also remeasure the mounted 3D controls.
  const strip = unit.querySelector('.cs-channel-strip')
  if (strip) observer.observe(strip)
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', requestDraw)
  canvas.addEventListener('webglcontextrestored', resize)
  canvas.addEventListener('casa-redraw', renderCaptureStart)
  motion.addEventListener('change', requestDraw)
  return {
    update(next: Mixer, entering: boolean) {
      if (!mixer || moving !== entering) {
        moving = entering
        resize()
      }
      // Meter and clock updates do not move the hardware. In reduced motion
      // avoid spending a frame on them while the camera is tracking a pinch.
      const changed = !mixer || mixer.crossfader !== next.crossfader || decks.some(({ id }) => {
        const before = mixer.decks[id]
        const after = next.decks[id]
        return fxPosition(mixer.effects[id]) !== fxPosition(next.effects[id]) ||
          before.volume !== after.volume || before.filter !== after.filter ||
          effectiveDeckBpm(before) !== effectiveDeckBpm(after) || before.structure !== after.structure ||
          (after.structure && (before.duration !== after.duration || before.currentTime !== after.currentTime)) ||
          (!motion.matches && (before.playing !== after.playing || before.currentTime !== after.currentTime))
      })
      mixer = next
      if (changed) requestDraw()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', requestDraw)
      canvas.removeEventListener('webglcontextrestored', resize)
      canvas.removeEventListener('casa-redraw', renderCaptureStart)
      motion.removeEventListener('change', requestDraw)
      scene.traverse(node => {
        if (node instanceof Mesh) {
          node.geometry.dispose()
          node.material.map?.dispose()
          node.material.dispose()
        }
      })
      renderer.dispose()
    },
  }
}
