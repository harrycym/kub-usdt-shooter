// Time the playfield lights, trails and sparks against the room's interpolated clock.
import * as T from 'three'
import {
  BUMPERS, MAGNETS, MAGNET_RADIUS, MAGNET_SECONDS, PIN_RADIUS, STAR_REACH, TICK_RATE,
  type TiltEffect, type TiltFrame,
} from '@killpot/shared'
import { chargeArt, gleamArt, gold, magnetArt, mint, pink, pointsArt } from './tilt-art.ts'

const tau = Math.PI * 2
const blue = '#55b8ff', violet = '#c986ff', white = '#fff7da'
const hues = [mint, pink, gold]
const palettes = [gold, mint, pink, white, blue, violet]
const colors = new Map(palettes.map(tint => [tint, new T.Color(tint)]))
const flat = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2)
const vertical = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2)
const duration = { magnet: 0.8, star: 0.74, warp: 0.55, kick: 0.36, bumper: 0.58, multi: 1.45 }
type Burst = { event: TiltEffect; start: number; mine: boolean }

/** One draw per shape, with a fixed upper limit even during multiball. */
function pool(root: T.Group, name: string, geo: T.BufferGeometry, capacity: number, map?: T.Texture, blending: T.Blending = T.AdditiveBlending) {
  const material = new T.MeshBasicMaterial({
    map: map ?? null, blending, transparent: true, depthWrite: false,
    side: map ? T.FrontSide : T.DoubleSide, forceSinglePass: true, fog: false,
  })
  const mesh = new T.InstancedMesh(geo, material, capacity)
  mesh.name = name
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  root.add(mesh)
  const marker = new T.Object3D(), color = new T.Color()
  function add(x: number, y: number, z: number, size: number, tint: string, intensity: number, q: T.Quaternion) {
    if (mesh.count >= capacity || intensity <= 0.005 || size <= 0.001) return
    marker.position.set(x, y, z)
    marker.quaternion.copy(q)
    marker.scale.setScalar(size)
    marker.updateMatrix()
    mesh.setMatrixAt(mesh.count, marker.matrix)
    mesh.setColorAt(mesh.count++, color.copy(colors.get(tint)!).multiplyScalar(intensity))
  }
  function finish() {
    mesh.visible = mesh.count > 0
    if (!mesh.visible) return
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor!.needsUpdate = true
  }
  return { add, clear: () => { mesh.count = 0 }, finish }
}

export function tableEffects(root: T.Group, glow: T.Texture, reduced: boolean) {
  const disc = new T.InstancedMesh(new T.CircleGeometry(MAGNET_RADIUS, 48),
    new T.MeshBasicMaterial({ map: magnetArt() }), MAGNETS.length)
  disc.name = 'Magnetic switches'
  root.add(disc)
  const dummy = new T.Object3D(), ready = new T.Color(0xffffff), spent = new T.Color(0x796290)
  const meters = MAGNETS.map(({ x, z }, i) => {
    dummy.position.set(x, 0.025, z)
    dummy.rotation.set(-Math.PI / 2, 0, z < 0 ? Math.PI : 0)
    dummy.updateMatrix()
    disc.setMatrixAt(i, dummy.matrix)
    disc.setColorAt(i, ready)
    const meter = new T.Mesh(new T.RingGeometry(MAGNET_RADIUS, MAGNET_RADIUS + 0.085, 60, 1, Math.PI / 2),
      new T.MeshBasicMaterial({ color: mint }))
    meter.quaternion.copy(flat)
    meter.position.set(x, 0.028, z)
    root.add(meter)
    return meter
  })
  const signs = pool(root, 'Charged magnets', new T.PlaneGeometry(), MAGNETS.length, chargeArt(), T.NormalBlending)
  const rings = pool(root, 'Arcade ripples', new T.RingGeometry(0.972, 1, 64), 42)
  const dots = pool(root, 'Plasma trails', new T.PlaneGeometry(), 320, glow)
  const stars = pool(root, 'Star sparks', new T.PlaneGeometry(), 220, gleamArt())
  const bursts: Burst[] = []
  const history: { k: number; balls: TiltFrame['balls'] }[] = []
  const points = ([1, 3] as const).map(n =>
    pool(root, 'Score +' + n, new T.PlaneGeometry(), 12, pointsArt(n), T.NormalBlending))
  const pools = [rings, dots, stars, signs, ...points]
  function reset() {
    bursts.length = history.length = 0
    meters.forEach((m, i) => {
      m.geometry.setDrawRange(0, 360)
      m.material.color.set(mint)
      disc.setColorAt(i, ready)
    })
    disc.instanceColor!.needsUpdate = true
    for (const batch of pools) { batch.clear(); batch.finish() }
  }
  function sample(k: number, state: TiltFrame, viewer: number) {
    if (reduced) return
    history.push({ k, balls: state.balls })
    while (history.length > 10) history.shift()
    if (state.effects) for (const event of state.effects) {
      if (bursts.length >= 24) bursts.shift()
      const mine = event[0] === 'bumper' && event[2] > 0 && event[3] === viewer
      bursts.push({ event, start: k, mine })
    }
  }
  function update(clock: number, state: TiltFrame, camera: T.PerspectiveCamera, mobile: boolean) {
    const q = camera.quaternion
    const time = clock / TICK_RATE
    for (const batch of pools) batch.clear()
    for (const [i, { x, z }] of MAGNETS.entries()) {
      const left = state.recharge?.[i] ?? 0
      const meter = meters[i]
      const progress = 1 - left / (MAGNET_SECONDS * TICK_RATE)
      meter.geometry.setDrawRange(0, Math.floor(progress * 60) * 6)
      meter.material.color.set(left ? gold : mint)
      disc.setColorAt(i, left ? spent : ready)
      if (left) continue
      const d = Math.hypot(x - camera.position.x, z - camera.position.z)
      const size = T.MathUtils.clamp(d - 1.1, 0, 1) * 0.86
      signs.add(x, 0.71 + (reduced ? 0 : 0.07 * Math.sin(time * 3.7)), z, size, white, 1, q)
      if (!reduced) {
        rings.add(x, 0.04, z, 1.32 + Math.sin(3.7 * time) * 0.055, mint, 0.32, flat)
        for (let j = 0; j < 2; j++) {
          const angle = 2.2 * time + j * Math.PI
          stars.add(x + 1.19 * Math.cos(angle), 0.09, z + 1.19 * Math.sin(angle), 0.4, mint, 1, q)
        }
      }
    }
    disc.instanceColor!.needsUpdate = true
    if (reduced) { signs.finish(); return }

    // Follow the actual route around corners. Never connect two separate multiball rounds.
    for (let i = 0; i < state.balls.length; i++) {
      const tint = hues[i]
      let next = state.balls[i]
      for (let h = history.length - 1; h >= 0; h--) {
        const frame = history[h], xy = frame.balls[i]
        const fade = 1 - (clock - frame.k) / 9
        if (!xy || fade <= 0) break
        const [x, z] = xy
        const width = (0.25 + 0.94 * fade) * PIN_RADIUS * 2
        dots.add(x, PIN_RADIUS, z, width, tint, fade * 0.67, q)
        if (!mobile) dots.add((x + next[0]) / 2, PIN_RADIUS, (z + next[1]) / 2, width * 0.42, tint, fade * 0.65, q)
        next = xy
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const { event, start, mine } = bursts[i]
      const t = Math.max(0, (clock - start) / (TICK_RATE * duration[event[0]]))
      if (t >= 1) { bursts.splice(i, 1); continue }
      const fade = 1 - t, eased = 1 - fade * fade
      if (event[0] === 'magnet') {
        const pad = MAGNETS[event[1]], ball = state.balls[event[2]]
        const { x, z } = pad
        rings.add(x, 0.05, z, 3.6 - 3.4 * eased, mint, fade, flat)
        if (!ball) continue
        const dx = ball[0] - x, dz = ball[1] - z
        const len = Math.max(0.1, Math.hypot(dx, dz))
        const count = Math.min(mobile ? 28 : 48, 8 + Math.round(len * 4))
        for (let j = 0; j < count; j++) {
          const u = (j + 1 - (t * 20 % 1)) / count
          const wave = 0.22 * Math.sin(u * Math.PI)
          for (const sign of [-1, 1]) {
            const a = u * 18 + 14 * t, w = sign * wave * Math.cos(a)
            dots.add(x + dx * u - dz / len * w, 0.13 + u * 0.42 + wave * (2 + sign * Math.sin(a)),
              z + dz * u + dx / len * w, 0.6, sign > 0 ? mint : violet, Math.min(0.8, fade * 2), q)
          }
        }
      } else if (event[0] === 'warp') {
        for (const s of [-1, 1]) for (let j = 0; j < 3; j++) {
          const u = Math.max(0, t - j * 0.12)
          rings.add(s * (18.8 - 3.4 * u), 1.65, 0, 0.65 + 1.4 * u, j === 1 ? violet : mint, fade, vertical)
        }
      } else if (event[0] === 'multi') {
        for (const s of [-1, 1]) {
          for (let j = 0; j < (mobile ? 24 : 44); j++) {
            const x = (j % 2 ? 1 : -1) * ((j * 1.731) % 18.5)
            const u = (t - Math.abs(x) / 49) * 1.55
            if (u <= 0 || u >= 1) continue
            stars.add(x, 1.2 + u * (12 + j % 5) - 12 * u * u, s * (11.8 - u * 2.4),
              (1 - u) * 0.72, palettes[j % 6], 1.15, q)
          }
        }
        rings.add(0, 0.055, 0, 1.4 + eased * 19, gold, fade * 0.5, flat)
      } else {
        const hit = event[0] === 'bumper', jump = event[0] === 'star'
        const x = hit ? BUMPERS[event[1]].x : event[1], z = hit ? BUMPERS[event[1]].z : event[2]
        const color = jump ? gold : hit ? (event[2] ? gold : pink) : mint
        const y = jump && !x ? 2.42 : jump || hit ? 1.06 : 0.55
        const reach = jump ? STAR_REACH : hit ? 2.9 : 1.6
        rings.add(x, 0.055, z, (jump || hit ? 1.28 : 0.32) * (1 - eased) + reach * eased, color, fade, flat)
        if (jump) rings.add(x, y + 1.8 * t, z, 1.3 + eased * 1.3, gold, fade * 0.6, flat)
        if (hit && mine) {
          const size = Math.min(1, 0.4 + 6 * t, 5 * fade)
          const scale = T.MathUtils.clamp(Math.hypot(camera.position.x - x, camera.position.z - z) / 7, 0.54, 1.7)
          points[event[2] === 3 ? 1 : 0].add(x, 1.56 + 1.22 * eased, z, size * scale, white, 1, q)
        }
        const count = (mobile ? 6 : 10) * (jump ? 2 : 1)
        for (let j = 0; j < count; j++) {
          const a = j * tau / count + start * 0.5
          const r = (jump || hit ? 1.03 : 0.22) + eased * (0.56 + (j % 3) * 0.3)
          const rise = (jump ? 4.6 : 2.4) * (0.72 + (j % 5) / 10)
          stars.add(x + r * Math.cos(a), y + rise * t - 2.45 * t * t, z + r * Math.sin(a),
            (jump ? 0.61 : 0.44) * Math.sqrt(fade), j % 3 ? color : white, fade * 1.4, q)
        }
      }
    }
    for (const batch of pools) batch.finish()
  }
  reset()
  return { sample, update, reset }
}
