import {
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  Euler,
  Quaternion,
  Group,
  HemisphereLight,
  Mesh,
  MeshPhongMaterial,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  WebGLRenderer,
  type BufferGeometry,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Pose } from './kinematics'

export function buildRobot(canvas: HTMLCanvasElement, pose: { current: Pose | null }) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setSize(864, 864, false)
  const scene = new Scene()
  const camera = new OrthographicCamera(-270, 270, 270, -270, 0.1, 2000)
  camera.position.z = 700
  scene.add(new HemisphereLight(0xfff6df, 0xba7957, 1.42))
  function sun(x: number, y: number, z: number, color: number, intensity: number) {
    const light = new DirectionalLight(color, intensity)
    light.position.set(x, y, z)
    scene.add(light)
  }
  sun(-4, 3, 2, 0xfff1d1, 2.14)
  sun(3, 1, -3, 0xffe1ac, 3.4)
  sun(2, 3, 2, 0xfffaf1, 0.45)
  const ceramic = new MeshPhongMaterial({ color: 0xfff6e8, specular: 0xfff1d9, shininess: 60 })
  const copper = new MeshPhongMaterial({ color: 0xc88d4d, specular: 0xffe2a1, shininess: 22 })
  const seam = new MeshPhongMaterial({ color: 0x402b20, specular: 0x887564, shininess: 30 })
  const bones = new Set<BufferGeometry>()
  function add(parent: Group, shape: BufferGeometry, mat: MeshPhongMaterial, x: number, y: number, z: number) {
    bones.add(shape)
    const mesh = new Mesh(shape, mat)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  const sphere = new SphereGeometry(1, 24, 16)
  const root = new Group()
  scene.add(root)
  const ball = (parent: Group, mat: MeshPhongMaterial, x: number, y: number, z: number, r: number) => {
    const m = add(parent, sphere, mat, x, y, z)
    m.scale.setScalar(r)
    return m
  }
  ball(root, copper, 0, 1, 0, 24)
  const palm = new Group()
  root.add(palm)
  const ring = (r: number, h: number, y: number, mat: MeshPhongMaterial) =>
    add(palm, new CylinderGeometry(r, r, h, 48), mat, 0, y, 0)
  ring(25, 6, 13, seam)
  ring(27, 7, 18, copper)
  ring(26, 15, 27, ceramic)
  ring(25, 4, 36, copper)
  add(palm, new RoundedBoxGeometry(100, 84, 38, 5, 17), ceramic, 0, 77, 0)
  add(palm, new RoundedBoxGeometry(71, 64, 32, 4, 13), seam, 0, 78, 4)
  add(palm, new RoundedBoxGeometry(69, 62, 34, 5, 13), ceramic, 0, 78, 4)
  const cap = add(palm, new CylinderGeometry(14, 14, 3, 40), copper, 0, 76, 22)
  cap.rotation.x = Math.PI / 2
  add(palm, new BoxGeometry(13, 2, 2), seam, 0, 76, 24)
  for (const x of [-34, 34]) for (const y of [55, 100]) ball(palm, copper, x, y, 16, 3)
  // A vented back plate makes the two sides readable as the wrist turns.
  add(palm, new RoundedBoxGeometry(70, 60, 10, 3, 5), copper, 0, 77, -15)
  add(palm, new RoundedBoxGeometry(67, 57, 10, 3, 5), ceramic, 0, 77, -16)
  const vent = new RoundedBoxGeometry(32, 3, 3, 2, 1.5)
  for (const y of [71, 77, 83]) add(palm, vent, seam, 0, y, -20)
  for (const x of [-25, 25]) for (const y of [57, 97]) ball(palm, copper, x, y, -20, 2.3)
  const fingers = [
    [44, 57, -0.9, 31, 28, 26, 24],
    [37, 113, -0.165, 46, 34, 30, 22],
    [12, 116, 0, 50, 37, 31, 23],
    [-13, 114, 0.11, 46, 34, 29, 22],
    [-37, 107, 0.28, 34, 27, 24, 19],
  ].map(([x, y, rest, a, b, c, d], i) => {
    const joints: Group[] = []
    let parent = palm
    for (const [n, length] of [a, b, c].entries()) {
      const joint = new Group()
      parent.add(joint)
      joint.position.set(n ? 0 : x, n ? [a, b][n - 1] : y, i === 0 && n === 0 ? 10 : 0)
      const w = d - n * 1.5
      ball(joint, seam, 0, 0, 0, w * 0.46)
      add(joint, new CylinderGeometry(w * 0.44, w * 0.44, w * 0.95, 24), copper, 0, 0, 0).rotation.z = Math.PI / 2
      for (const side of [-1, 1]) ball(joint, ceramic, side * w * 0.46, 0, 0, 3.2)
      add(joint, new RoundedBoxGeometry(w, length - 7, w * 0.93, 4, w * 0.4), ceramic, 0, length * 0.5 + 1, 0)
      add(joint, new CylinderGeometry(w * 0.47, w * 0.47, 2.5, 24), copper, 0, length * 0.29, 0)
      if (n === 2) ball(joint, ceramic, 0, length - 8, 0, w * 0.45)
      parent = joint
      joints.push(joint)
    }
    return { joints, rest }
  })
  let frame = 0,
    last = 0
  const angles = new Euler(0, 0, 0, 'ZXY')
  const targetRotation = new Quaternion()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    if (now - last < 30) return
    const elapsed = Math.min(now - last, 80)
    last = now
    const sample = pose.current
    const tracking = sample && now - sample.at < 410 ? sample : null
    const idle = reduced.matches ? 0 : Math.sin(now * 0.0018)
    angles.set(tracking?.pitch ?? 0, tracking?.tilt ?? -0.21, tracking?.turn ?? 0.13 + idle * 0.052)
    // Follow the short arc through ±π, including when returning to rest.
    targetRotation.setFromEuler(angles)
    palm.quaternion.slerp(targetRotation, 1 - Math.exp(-elapsed / (tracking ? 64 : 115)))
    palm.scale.x = tracking?.side ?? palm.scale.x
    fingers.forEach(({ joints, rest }, i) => {
      const curl = tracking?.bend[i] ?? 0.06 + idle * 0.038
      const angle = tracking && i !== 0 ? rest * 0.38 + tracking.spread[i] * 0.62 * (1 - curl) : rest
      joints[0].rotation.z += (angle - joints[0].rotation.z) * 0.33
      joints.forEach((joint, n) => {
        const target = curl * [1.24, 1.61, 1.12][n] + (i === 0 ? 0.24 : 0)
        joint.rotation.x += (target - joint.rotation.x) * 0.38
      })
    })
    renderer.render(scene, camera)
    if (!canvas.dataset.ready) canvas.dataset.ready = 'true'
  }
  frame = requestAnimationFrame(draw)
  return () => {
    cancelAnimationFrame(frame)
    bones.forEach((g) => g.dispose())
    for (const mat of [ceramic, copper, seam]) mat.dispose()
    renderer.dispose()
  }
}
