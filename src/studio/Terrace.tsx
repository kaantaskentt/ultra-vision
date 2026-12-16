import { useEffect, useRef, useState } from 'react'
import {
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  WebGLRenderer,
} from 'three'
import type { Mixer } from './Console'
import { advanceDance, danceSource } from './kinematics'
import { armMove, createGroove, danceMove, type Groove } from './crowd'
import sunset from './terrace.webp'

// Local joint space in centimetres. Each body is assembled once. Only three
// instanced draw calls per frame, independent of the number of moving joints.
function cast(scene: Scene) {
  const material = new MeshStandardMaterial({ roughness: 0.75 })
  const batches = [
    new SphereGeometry(1, 12, 10),
    new CylinderGeometry(0.82, 1, 1, 12),
    new CylinderGeometry(1, 1, 1, 12),
  ].map((shape) => {
    const mesh = new InstancedMesh(shape, material, 1200)
    mesh.count = 0
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  })
  const pieces: { bone: Object3D; batch: InstancedMesh; index: number }[] = []
  function joint(parent: Object3D, x = 0, y = 0, z = 0) {
    const bone = new Object3D()
    bone.position.set(x, y, z)
    parent.add(bone)
    return bone
  }
  function part(
    parent: Object3D,
    tint: number,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    kind = 0,
  ) {
    const bone = joint(parent, x, y, z)
    bone.scale.set(rx, ry, rz)
    const batch = batches[kind],
      index = batch.count++
    batch.setColorAt(index, new Color(tint))
    pieces.push({ bone, batch, index })
    return bone
  }
  const skins = [0xb36c44, 0xdf9d68, 0xa15d38, 0x85462b, 0xd68a56]
  const fabrics = [0x6c3825, 0xf5dbc0, 0xbc5e2d, 0x2d2422, 0xeac18b, 0x914229, 0x392925]
  const people = new Group()
  const dancers = [
    [94, 270, 1.68, 2.55],
    [218, 275, 1.53, -2.45],
    [306, 260, 1.68, 0.95],
    [424, 253, 1.6, -0.72],
    [515, 275, 1.76, 2.65],
    [607, 249, 1.62, 1.2],
    [730, 252, 1.51, -2.22],
    [802, 264, 1.63, -0.91],
    [925, 249, 1.57, -2.2],
    [155, 235, 2.04, 1.76],
    [334, 223, 2.2, -1.8],
    [466, 205, 1.89, 2.89],
    [635, 225, 2.12, 2.23],
    [846, 213, 2.25, -1.64],
    [66, 181, 2.24, 2.71],
    [252, 177, 2.49, 2.48],
    [752, 175, 2.52, -2.56],
    [934, 195, 2.38, -2.26],
  ].map(([x, height, scale, yaw], i) => {
    const slim = i % 3 !== 1
    const skin = skins[i % skins.length],
      cloth = fabrics[(i * 3 + 1) % fabrics.length]
    const hair = [0x271916, 0x422619, 0x784525, 0x261d1b][i % 4]
    const waist = slim ? 13 : 16.5
    const root = joint(people, x, height - 85 * scale, i * 60)
    root.scale.setScalar(scale)
    const body = joint(root)
    // Extend the silhouette below the deck even at the top of a jump.
    part(body, cloth, 0, -42, 0, waist + 5, 98, 13, 1)
    part(body, cloth, 0, 23, 0, waist + 1, 28, 11)
    part(body, cloth, 0, 35, 0, waist, 29, 10, 1).rotation.z = Math.PI
    part(body, cloth, 0, 48, 0, slim ? 19 : 23, 7, 10)
    part(body, skin, 0, 55, 0, 6, 17, 6, 2)
    const head = joint(body, 0, 60)
    part(head, skin, 0, 10, 0, 9.5, 12.2, 10)
    part(head, skin, 0, 5, 3.5, 7.6, 7, 7.4)
    part(head, skin, 0, 8, 10.6, 1.7, 2.6, 2.1)
    part(head, hair, 0, 14, -2, 10.5, 10.7, 11.2)
    part(head, hair, 0, 8, -5, 9.5, 11.3, 7)
    if (i % 4 === 1) part(head, hair, 0, 20, -10, 7, 6.8, 7)
    else if (slim) {
      part(head, hair, 0, -1, -8, 11.6, 19, 7.7).rotation.x = -0.17
      for (const s of [-1, 1]) part(head, hair, s * 8.1, 2, -3, 4.5, 15, 7)
    }
    const arms = [-1, 1].map((s) => {
      const shoulder = joint(body, s * (slim ? 16 : 19), 47, 0)
      part(shoulder, skin, 0, -14, 0, 4.7, 16.9, 5)
      if (!slim || i % 4 === 0) part(shoulder, cloth, 0, -6, 0, 6.9, 16, 7, 1)
      const elbow = joint(shoulder, 0, -29)
      part(elbow, skin, 0, 0, 0, 3.7, 4.4, 3.8)
      part(elbow, skin, 0, -12, 0, 3.6, 14.3, 3.7)
      const wrist = joint(elbow, 0, -25)
      part(wrist, skin, 0, -3.7, 0, 3.7, 5.7, 2.3)
      if (i % 3 === 0) part(wrist, 0xb89347, 0, 0, 0, 3.5, 2.3, 3, 2)
      for (let f = 0; f < 4; f++)
        part(wrist, skin, (f - 1.5) * 1.5, -10, 0, 0.76, 4.1 - Math.abs(f - 1) * 0.4, 1).rotation.z =
          (f - 1.5) * 0.09
      part(wrist, skin, -s * 3.8, -4, 1, 1, 3.8, 1.4).rotation.z = -s * 0.55
      return { shoulder, elbow, wrist, s }
    })
    return (phase: number, music: Groove) => {
      const move = danceMove(i, phase, music)
      body.position.set(move.x, move.lift, 0)
      body.rotation.set(move.lean, yaw + move.twist, move.tilt)
      head.rotation.set(move.nod, move.look, -.12 * move.wave * move.strength)
      for (const { shoulder, elbow, wrist, s } of arms) {
        const arm = armMove(i, s, move, music)
        shoulder.rotation.set(arm.forward, 0, arm.out)
        elbow.rotation.set(arm.bend, 0, arm.elbow)
        wrist.rotation.set(arm.wrist, 0, .24 * move.wave * move.strength)
      }
    }
  })
  return {
    render(phase: number, music: Groove) {
      dancers.forEach((move) => move(phase, music))
      people.updateMatrixWorld()
      for (const { batch, index, bone } of pieces) batch.setMatrixAt(index, bone.matrixWorld)
      for (const batch of batches) batch.instanceMatrix.needsUpdate = true
    },
    dispose() {
      batches.forEach((b) => {
        b.dispose()
        b.geometry.dispose()
      })
      material.dispose()
    },
  }
}

export default function Terrace({ mixer }: { mixer: Mixer }) {
  const [loaded, setLoaded] = useState(false)
  const [drawn, setDrawn] = useState(false)
  const ref = useRef<HTMLCanvasElement>(null)
  const current = useRef(mixer)
  useEffect(() => {
    current.current = mixer
  }, [mixer])
  useEffect(() => {
    const canvas = ref.current!
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true })
    if (!context) {
      setDrawn(true)
      return
    }
    const renderer = new WebGLRenderer({
      canvas,
      context,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    })
    renderer.setSize(1004, 469, false)
    const scene = new Scene(),
      camera = new OrthographicCamera(0, 1004, 469, 0, 1, 4000)
    camera.position.z = 2500
    const sun = new DirectionalLight(0xffc073, 5)
    sun.position.set(3, 2, -5)
    scene.add(sun, new HemisphereLight(0xffcca1, 0x985744, 1.06))
    const crowd = cast(scene)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const groove = createGroove()
    let first = true,
      frame = 0,
      last = 0,
      phase = 0,
      resting = false
    function animate(now: number) {
      frame = requestAnimationFrame(animate)
      if (now - last < 1000 / 30 - 1) return
      const elapsed = Math.min(.22, (now - last) / 1000)
      last = now
      const mix = current.current
      const { a, b } = mix.decks
      const sample = danceSource(a, b, mix.crossfader)
      const tempo = mix.decks[sample.id].tempo
      const rate = (sample.bpm || 120) * (1 + tempo / 100) / 60
      const left = !reduced.matches && a.playing && a.volume && mix.crossfader < 100 ? mix.readDanceBands('a') : null
      const right = !reduced.matches && b.playing && b.volume && mix.crossfader > -100 ? mix.readDanceBands('b') : null
      if (resting && !left && !right) return
      const timeA = left ? mix.getPlaybackTime('a') : 0
      const timeB = right ? mix.getPlaybackTime('b') : 0
      // Finish the release immediately when reduced motion is switched on.
      const music = groove(left, right, a, b, timeA, timeB, reduced.matches ? 1 : elapsed, rate)
      if (resting && !music.power) return
      resting = !music.power
      phase = advanceDance(
        phase, sample.id === 'a' ? timeA : timeB, sample.bpm, sample.offset,
        tempo, elapsed, music.power,
      )
      crowd.render(phase, music)
      renderer.render(scene, camera)
      if (first) {
        first = false
        setDrawn(true)
      }
    }
    frame = requestAnimationFrame(animate)
    return () => {
      cancelAnimationFrame(frame)
      crowd.dispose()
      renderer.dispose()
    }
  }, [])
  return (
    <div className="terrace" aria-hidden="true" data-ready={loaded && drawn}>
      <img src={sunset} onLoad={() => setLoaded(true)} alt="" />
      <canvas ref={ref} />
    </div>
  )
}
