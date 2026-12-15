import * as T from 'three'
import type { Look } from './index'

const forward = new T.Vector3(0, 0, 1)

export function effects(scene: T.Scene, glow: T.Texture, origin: () => T.Vector3) {
  const pointCount = 1100
  const positions = new Float32Array(pointCount * 3)
  const colors = new Float32Array(pointCount * 3)
  const velocities = new Float32Array(pointCount * 3)
  const life = new Float32Array(pointCount)
  const pointsGeo = new T.BufferGeometry()
  pointsGeo.setAttribute('position', new T.BufferAttribute(positions, 3))
  pointsGeo.setAttribute('color', new T.BufferAttribute(colors, 3))
  const particles = new T.Points(
    pointsGeo,
    new T.PointsMaterial({
      size: 0.086,
      vertexColors: true,
      map: glow,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  )
  particles.frustumCulled = false
  let cursor = 0
  function spark(at: T.Vector3, color: T.Color, burst: boolean) {
    const i = cursor++ % pointCount
    at.toArray(positions, i * 3)
    const power = burst ? 5 : 1.55
    velocities[i * 3] = (Math.random() - 0.5) * power
    velocities[i * 3 + 1] = Math.random() * power
    velocities[i * 3 + 2] = (Math.random() - 0.5) * power
    color.toArray(colors, i * 3)
    life[i] = burst ? 0.14 + Math.random() * 0.25 : 0.32 + Math.random() * 0.4
  }

  const streaks = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({
      color: 0x99faff,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
    32,
  )
  const marks = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      color: 0x020608,
      map: glow,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    48,
  )
  const flashes = new T.InstancedMesh(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      color: 0x76eaff,
      map: glow,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      forceSinglePass: true,
    }),
    32,
  )
  for (const mesh of [marks, flashes, streaks]) {
    mesh.frustumCulled = false
    mesh.count = 0
  }
  scene.add(streaks, marks, flashes, particles)
  const lines = Array.from({ length: 32 }, () => ({ age: 1, a: new T.Vector3(), b: new T.Vector3() }))
  const scars = Array.from({ length: 48 }, () => ({ age: 10, p: new T.Vector3(), q: new T.Quaternion() }))
  let shot = 0,
    mark = 0
  const t = new T.Object3D(),
    delta = new T.Vector3()
  function put(mesh: T.InstancedMesh) {
    t.updateMatrix()
    mesh.setMatrixAt(mesh.count++, t.matrix)
  }

  const fx: Pick<Look['fx'], 'shot' | 'impact' | 'dissolve'> = {
    shot(from, to, own) {
      const s = lines[shot++ % lines.length]
      s.a.copy(own ? origin() : from)
      s.b.copy(to)
      s.age = 0
    },
    impact(point, normal) {
      const s = scars[mark++ % scars.length]
      s.p.copy(point).addScaledVector(normal, 0.012)
      s.q.setFromUnitVectors(forward, delta.copy(normal).normalize())
      s.age = 0
      const hot = new T.Color(0xafffff)
      for (let i = 0; i < 13; i++) spark(s.p, hot, true)
    },
    dissolve(object, color) {
      const samples: T.Mesh[] = []
      object.updateWorldMatrix(true, true)
      object.traverseVisible((m) => {
        if (m instanceof T.Mesh && m.geometry.attributes.position?.count) {
          if (m instanceof T.SkinnedMesh) m.skeleton.update()
          samples.push(m)
        }
      })
      const count = samples.reduce((n, m) => n + m.geometry.attributes.position.count, 0)
      const tint = new T.Color(color).lerp(new T.Color(0xcfffff), 0.12).multiplyScalar(2)
      const at = new T.Vector3()
      for (const m of samples) {
        const n = m.geometry.attributes.position.count
        for (let i = 0; i < (320 * n) / count; i++) {
          m.getVertexPosition(Math.floor(Math.random() * n), at)
          spark(at.applyMatrix4(m.matrixWorld), tint, false)
        }
      }
      object.visible = false
      return new Promise<void>((resolve) => setTimeout(resolve, 740))
    },
  }

  function update(dt: number, camera: T.Camera) {
    let active = false
    for (let i = 0; i < pointCount; i++) {
      if (life[i] <= 0) continue
      active = true
      life[i] -= dt
      velocities[3 * i + 1] -= dt * 4.8
      for (let k = i * 3; k < i * 3 + 3; k++) {
        positions[k] += velocities[k] * dt
        if (life[i] < 0.15) colors[k] *= Math.max(0, life[i]) / (life[i] + dt)
      }
    }
    particles.visible = active
    if (active) {
      pointsGeo.attributes.position.needsUpdate = true
      pointsGeo.attributes.color.needsUpdate = true
    }
    flashes.count = streaks.count = marks.count = 0
    for (const line of lines) {
      if (line.age >= 0.086) continue
      const f = line.age / 0.086
      delta.subVectors(line.b, line.a)
      t.position.copy(line.a).lerp(line.b, 0.5 + 0.5 * f)
      t.scale.set(0.014 * (1 - f), 0.014 * (1 - f), delta.length() * (1 - f))
      t.quaternion.setFromUnitVectors(forward, delta.normalize())
      put(streaks)
      t.quaternion.copy(camera.quaternion)
      t.position.copy(line.a)
      t.scale.setScalar(0.58 * (1 - f))
      put(flashes)
      line.age += dt
    }
    for (const scar of scars) {
      if (scar.age >= 6) continue
      t.position.copy(scar.p)
      t.quaternion.copy(scar.q)
      t.scale.setScalar(0.39 * Math.min(1, 6 - scar.age))
      put(marks)
      scar.age += dt
    }
    for (const mesh of [marks, flashes, streaks]) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
  return { fx, update }
}
