// Local presentation only. The room decides whether a contact counts.
import * as T from 'three'
import { CHARACTERS, type CharacterId } from '@killpot/shared'

export interface ConfirmedHit {
  e: 'impact'
  by: number
  target: number
  at: readonly [number, number, number]
  zone: 'head' | 'body' | 'legs'
}

const capacity = 144
const up = new T.Vector3(0, 1, 0)
const palette = {
  robot: [0x86faff, 0xffb335, 0xfff8cc],
  organic: [0xff9562, 0xffe4b7, 0xff7847],
  blood: [0xb31937, 0xf0424a, 0x840c28],
}

export function createFeedback(scene: T.Scene) {
  const preference = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined
  let reduced = false, blood = false, cursor = 0, active = false
  const minimal = () => reduced || !!preference?.matches
  const seen = new WeakSet<ConfirmedHit>()
  const shards = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({ toneMapped: false, depthWrite: false, transparent: true }),
    capacity,
  )
  shards.name = 'ConfirmedHitShards'
  shards.count = 0
  shards.visible = false
  shards.frustumCulled = false
  shards.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const pool = Array.from({ length: capacity }, () => ({
    p: new T.Vector3(), v: new T.Vector3(), color: new T.Color(), life: 0, duration: 0, width: 0, length: 0,
  }))
  const transform = new T.Object3D()
  const direction = new T.Vector3()
  scene.add(shards)

  function confirmedHit(event: ConfirmedHit, character: CharacterId) {
    if (event?.e !== 'impact' || !Number.isSafeInteger(event.by) || event.by < 1 ||
        !Number.isSafeInteger(event.target) || event.target < 1 ||
        !Array.isArray(event.at) || event.at.length !== 3 || ![...event.at].every(Number.isFinite) ||
        !['head', 'body', 'legs'].includes(event.zone) || !CHARACTERS.includes(character) || seen.has(event)) return false
    seen.add(event)
    const machine = character === 'robot'
    const colors = machine ? palette.robot : blood ? palette.blood : palette.organic
    const quiet = minimal()
    const count = quiet ? 4 : machine ? 16 : 10
    const phase = Math.random() * Math.PI * 2
    for (let i = 0; i < count; i++) {
      const part = pool[cursor++ % capacity]
      const y = 1 - (2 * (i + 0.5)) / count
      const radius = Math.sqrt(1 - y * y)
      const angle = phase + i * 2.399963
      part.v.set(radius * Math.cos(angle), y, radius * Math.sin(angle))
      part.p.fromArray(event.at).addScaledVector(part.v, quiet ? 0.055 : 0.018)
      part.v.multiplyScalar(quiet ? 0.18 : (machine ? 2.75 : 1.95) * (0.64 + Math.random() * 0.5))
      part.color.setHex(colors[i % colors.length])
      part.width = quiet ? 0.016 : machine ? 0.015 : 0.024
      part.length = quiet ? 0.036 : machine ? 0.108 : 0.061
      part.life = part.duration = quiet ? 0.11 : 0.16 + Math.random() * 0.095
    }
    active = true
    return true
  }

  function update(dt: number) {
    if (!active) return
    const quiet = minimal()
    shards.count = 0
    for (const p of pool) {
      if (p.life <= 0) continue
      p.life = Math.max(0, p.life - dt)
      if (!p.life) continue
      if (!quiet) {
        p.v.y -= dt * 6.5
        p.p.addScaledVector(p.v, dt)
      }
      const fade = Math.sqrt(p.life / p.duration)
      transform.position.copy(p.p)
      transform.quaternion.setFromUnitVectors(up, direction.copy(p.v).normalize())
      transform.scale.set(p.width * fade, p.length * fade, p.width * fade)
      transform.updateMatrix()
      shards.setColorAt(shards.count, p.color)
      shards.setMatrixAt(shards.count++, transform.matrix)
    }
    active = shards.visible = shards.count > 0
    if (active) {
      shards.instanceMatrix.needsUpdate = true
      if (shards.instanceColor) shards.instanceColor.needsUpdate = true
    }
  }

  return {
    minimal, update,
    fx: {
      confirmedHit,
      setReducedMotion(value: boolean) { reduced = value },
      setBlood(value: boolean) { blood = value },
    },
  }
}
