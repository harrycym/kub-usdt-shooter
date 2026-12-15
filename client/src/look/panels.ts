import * as T from 'three'
import { BOXES, cargo, PANELS, INTACT } from '@killpot/shared'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { panel } from './finish'

function plateMaterial(cracked: boolean, crate: boolean) {
  const { ctx, material } = panel(384, 768)
  material.depthWrite = true
  material.vertexColors = true
  material.transparent = false
  material.fog = true
  function rect(color: string, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  rect('#101d20', 0, 0, 384, 768)
  rect('#748882', 6, 6, 372, 756)
  rect('#233234', 14, 14, 356, 740)
  const steel = ctx.createLinearGradient(0, 30, 0, 724)
  steel.addColorStop(0, crate ? '#cc8b36' : '#d97939')
  steel.addColorStop(0.45, crate ? '#884922' : '#ae4828')
  steel.addColorStop(1, crate ? '#402620' : '#5f281e')
  ctx.fillStyle = steel
  ctx.fillRect(28, 36, 328, 696)
  for (let i = 0; i < 15; i++) {
    rect('#1c090636', 35, 62 + i * 44, 314, 6)
    rect('#ffdea323', 35, 68 + i * 44, 314, 2)
  }
  for (const x of [36, 322]) for (const y of [48, 690]) {
    rect('#132326', x, y, 26, 30)
    rect('#97a8a0', x + 7, y + 6, 12, 14)
  }
  for (const y of [90, 640]) {
    rect('#151d20', 28, y, 328, 38)
    for (let i = 0; i < 8; i++) {
      for (let row = 0; row < 38; row++) rect('#ffb13f', 32 + i * 40 + row * 0.45, y + row, 18, 1)
    }
  }
  ctx.save()
  ctx.translate(192, 370)
  ctx.rotate(Math.PI / 4)
  rect('#ffdb90', -95, -95, 190, 190)
  rect('#281f1a', -85, -85, 170, 170)
  ctx.restore()
  ctx.strokeStyle = '#ffcb70'
  ctx.lineWidth = 14
  ctx.beginPath()
  ctx.moveTo(219, 298)
  ctx.lineTo(163, 368)
  ctx.lineTo(213, 368)
  ctx.lineTo(166, 442)
  ctx.stroke()
  for (let i = 0; i < 4500; i++) {
    rect(i % 2 ? '#fff1ac24' : '#180e0b22', (i * 71.131) % 384, (i * i * 0.714) % 768, 1 + i % 5, 2)
  }
  if (cracked) {
    // Stable fracture paths keep a partly broken piece identical on every client.
    ctx.fillStyle = '#2309085e'
    ctx.fillRect(6, 6, 372, 756)
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6 + 0.13 * Math.cos(23 * i)
      ctx.beginPath()
      ctx.moveTo(191, 373)
      for (let j = 1; j <= 7; j++) {
        const r = j * (i % 3 ? 32 : 21)
        ctx.lineTo(191 + r * Math.cos(a) + 17 * Math.sin(j * 38 + i),
          373 + 1.95 * r * Math.sin(a) + 26 * Math.cos(j * 79 + i))
      }
      ctx.lineJoin = 'round'
      ctx.lineWidth = 13
      ctx.strokeStyle = '#1e1213'
      ctx.stroke()
      ctx.lineWidth = 3
      ctx.strokeStyle = '#ffd876'
      ctx.stroke()
    }
  }
  return material
}

const chipColors = [0xff762d, 0xffc458, 0x253336, 0x94a89e].map(c => new T.Color(c))
const count = 28
function shape() {
  const g = new RoundedBoxGeometry(1, 1, 1, 1, 0.024)
  const normal = g.getAttribute('normal'), colors = []
  for (let i = 0; i < normal.count; i++) {
    const value = 0.78 + normal.getY(i) * 0.42 + normal.getZ(i) * 0.14
    colors.push(value, value, value)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return g
}

// The static lightmap contains black silhouettes under the old freight.
// One instanced loading grate covers those baked shadows at deck level.
function addLoadingGrates(scene: T.Object3D) {
  const boxes = BOXES.filter(b => cargo(b.name) && !b.name.startsWith('crate_step_'))
  const { ctx, material } = panel(512, 512)
  material.depthWrite = true
  material.transparent = false
  material.fog = true
  function fill(color: string, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  fill('#10191e', 0, 0, 512, 512)
  fill('#60757a', 3, 3, 506, 506)
  fill('#29383e', 6, 7, 500, 498)
  fill('#162228', 20, 20, 472, 472)
  for (let i = 0; i < 25; i++) {
    const y = 32 + i * 18
    fill('#37484c', 32, y, 448, 11)
    fill('#6a797b', 32, y, 448, 2)
  }
  for (const x of [24, 247, 470]) {
    fill('#46565a', x, 22, 18, 468)
    fill('#839397', x, 22, 2, 468)
    for (const y of [36, 256, 470]) fill('#121a20', x + 5, y, 8, 7)
  }
  for (const x of [12, 434]) for (const y of [9, 495]) fill('#d89142', x, y, 66, 7)
  const grates = new T.InstancedMesh(new T.PlaneGeometry(), material, boxes.length)
  grates.name = 'FreightGrates'
  const plate = new T.Object3D()
  plate.rotation.x = -Math.PI / 2
  boxes.forEach(({min, max}, i) => {
    plate.position.set((min[0] + max[0]) / 2, 0.028, (min[2] + max[2]) / 2)
    plate.scale.set(max[0] - min[0] + 0.12, max[2] - min[2] + 0.12, 1)
    plate.updateMatrix()
    grates.setMatrixAt(i, plate.matrix)
  })
  scene.add(grates)
}

export function createPanelView(scene: T.Object3D, impact: (gone: boolean, p: T.Vector3) => void) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  addLoadingGrates(scene)
  const piece = shape()
  const groups = Array.from({ length: 4 }, (_, id) => {
    const batch = new T.InstancedMesh(piece, plateMaterial(!!(id & 1), id > 1), PANELS.length)
    batch.frustumCulled = false
    batch.name = 'Drydock_' + id
    scene.add(batch)
    return batch
  })
  const pieces = PANELS.map(({ name, min, max }) => {
    const p = new T.Object3D()
    p.position.set(...min).lerp(new T.Vector3(...max), 0.5)
    p.scale.set(...max).sub(new T.Vector3(...min)).multiplyScalar(0.998)
    p.updateMatrix()
    return { p, base: min[1], group: /crate|container/.test(name) ? 2 : 0, time: 2, fractured: false }
  })
  const chips = new T.InstancedMesh(piece, new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), count * pieces.length)
  chips.name = 'DrydockChips'
  chips.frustumCulled = chips.visible = false
  chips.count = 0
  chips.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(chips)
  const obj = new T.Object3D()
  let mask = 0, cracks = 0, last = -1
  function sync(value: number | undefined, damaged: number | undefined, tick: number, initial = false) {
    if (!initial && tick <= last) return mask
    last = tick
    const next = (value ?? INTACT) & INTACT
    const marks = next & (damaged ?? 0)
    const reset = initial || (next & ~mask) !== 0
    if (reset || mask !== next || cracks !== marks) {
      if (reset) { chips.visible = false; chips.count = 0 }
      else {
        const changed = (mask & ~next) || (marks & ~cracks)
        const part = pieces[31 - Math.clz32(changed)]
        if (part) impact(!!(mask & ~next), part.p.position)
      }
      for (const batch of groups) batch.count = 0
      pieces.forEach((part, i) => {
        const bit = 1 << i
        if (reset) part.time = 2
        else if (((mask & ~next) | (marks & ~cracks)) & bit) {
          part.time = 0
          part.fractured = !!(next & bit)
        }
        if (next & bit) {
          const batch = groups[part.group + (marks & bit ? 1 : 0)]
          batch.setMatrixAt(batch.count++, part.p.matrix)
        }
      })
      for (const batch of groups) {
        batch.visible = !!batch.count
        batch.instanceMatrix.needsUpdate = true
      }
      mask = next
      cracks = marks
    }
    return mask
  }
  sync(INTACT, 0, -1, true)

  function update(dt: number, eye: T.Vector3) {
    let n = 0
    for (const part of pieces) {
      if (part.time > 1 || reduced.matches) { part.time = 2; continue }
      const t = part.time += dt
      const { position: pos, scale: size } = part.p
      const life = part.fractured ? 0.31 : 0.86
      if (t >= life) continue
      const fade = 1 - T.MathUtils.smoothstep(t, life * 0.56, life)
      for (let j = 0; j < (part.fractured ? 9 : count); j++) {
        const a = j * 2.39996
        const launch = 1.3 + (j % 5) * 0.42
        const h = size.y * (0.1 + (j % 7) / 8)
        const y = h + launch * t - 8.9 * t * t
        const bounce = y < 0 ? Math.min(0.15, -y * 0.19) * fade : y
        obj.position.set(
          pos.x + Math.cos(a) * (size.x * 0.4 + t * 1.6),
          part.base + 0.035 + bounce,
          pos.z + Math.sin(a) * (size.z * 0.41 + t * 1.42))
        obj.rotation.set(a + 7 * t, -a + t * 5, j - t * 8)
        // Keep debris from obscuring the view when standing flush against a panel.
        const proximity = T.MathUtils.smoothstep(obj.position.distanceTo(eye), 0.16, 0.86)
        const r = proximity * (part.fractured ? 0.033 : 0.075 + (j % 6) * 0.031) * fade
        if (r < 0.0001) continue
        obj.scale.set(1.12 * r, 0.46 * r, r * (1.1 + (j % 3) * 0.45))
        obj.updateMatrix()
        chips.setMatrixAt(n, obj.matrix)
        chips.setColorAt(n++, chipColors[(j + (j % 3)) % 4])
      }
    }
    chips.count = n
    chips.visible = n > 0
    if (n) {
      chips.instanceMatrix.needsUpdate = true
      if (chips.instanceColor) chips.instanceColor.needsUpdate = true
    }
  }
  return { sync, update }
}
