// Moulded cabinet parts share a handful of instanced draws, including trim and bulbs.
import * as T from 'three'
import { TILT, flipperIndex } from '@killpot/shared'
import { floorArt, gold, label, mint, pink, orbitArt, print, rocketArt, targetArt, titleArt } from './tilt-art.ts'

const tau = 2 * Math.PI
const navy = '#191936', rubber = '#15152a', blue = '#39469b', chrome = '#bbd8ff', rose = '#c61e5a'
type Part = { matrix: T.Matrix4; color: T.Color }

function mould(geo: T.BufferGeometry, shiny = false) {
  const { normal: n, position: p } = geo.attributes
  const rgb: number[] = []
  for (let i = 0; i < n.count; i++) {
    const h = 0.5 + p.getY(i)
    const edge = Math.abs(n.getY(i))
    const t = Math.atan2(n.getX(i), n.getZ(i))
    const light = shiny ? 0.18 + 0.6 * Math.cos(t * 2 + 0.7) ** 10 + 0.47 * Math.sin(t * 3) ** 16 : 0.54 + 0.2 * n.getZ(i)
    const value = edge * (n.getY(i) > 0 ? 1.02 : 0.17) + (1 - edge) * light * (0.38 + 0.65 * h)
    rgb.push(value, value, value * 1.1)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  return geo
}

function kit(parent: T.Group) {
  const solid = new T.MeshBasicMaterial({ vertexColors: true })
  const bulb = new T.MeshBasicMaterial()
  const batches: (() => void)[] = []
  const dummy = new T.Object3D()
  function batch(geo: T.BufferGeometry, mat = solid) {
    const list: Part[] = []
    batches.push(() => {
      if (!list.length) return
      const mesh = new T.InstancedMesh(geo, mat, list.length)
      list.forEach((a, i) => { mesh.setMatrixAt(i, a.matrix); mesh.setColorAt(i, a.color) })
      parent.add(mesh)
    })
    return (x: number, y: number, z: number, w: number, h: number, d: number, color: string, rz = 0, rx = 0, ry = 0) => {
      dummy.position.set(x, y, z); dummy.scale.set(w, h, d); dummy.rotation.set(rx, ry, rz)
      dummy.updateMatrix()
      list.push({ matrix: dummy.matrix.clone(), color: new T.Color(color) })
    }
  }
  const box = batch(mould(new T.BoxGeometry()))
  const strip = batch(new T.BoxGeometry(), bulb)
  const round = batch(mould(new T.CylinderGeometry(1, 1, 1, 40), true))
  const ring = batch(new T.CylinderGeometry(1, 1, 1, 40), bulb)
  const dot = batch(new T.SphereGeometry(1, 8, 6), bulb)
  const sheets = new Map<T.Texture, ReturnType<typeof batch>>()
  const sign = (map: T.Texture, x: number, y: number, z: number, w: number, h: number, yaw = 0, pitch = 0) => {
    if (!sheets.has(map)) sheets.set(map, batch(new T.PlaneGeometry(), new T.MeshBasicMaterial({ map })))
    sheets.get(map)!(x, y, z, w, h, 1, 'white', 0, pitch, yaw)
  }
  return { box, strip, round, ring, dot, sign, finish: () => batches.forEach(f => f()) }
}

function cap(root: T.Group, map: T.Texture, x: number, y: number, z: number, radius: number) {
  const face = new T.Mesh(new T.CircleGeometry(radius, 40), new T.MeshBasicMaterial({ map }))
  face.rotation.x = -Math.PI / 2
  face.position.set(x, y, z)
  root.add(face)
}

export function cabinet(root: T.Group, glow: T.Texture, board: T.Texture, pot: T.Texture) {
  const { box, strip, round, ring, dot, sign, finish } = kit(root)
  const paddles: { arm: T.Group; sign: number }[] = []
  const art = titleArt(), target = targetArt(), planets = orbitArt()
  const stamps = ['T', 'I', 'L', 'T'].map((letter, i) => rocketArt(i < 2 ? pink : mint, letter))
  const warp = label('WARP', mint), orbit = label('ORBIT', gold), bonus = label('TILT', pink)
  const potLabel = label('POT', gold, 125)
  const grille = print(512, 512, c => {
    c.fillStyle = '#232344'; c.fillRect(0, 0, 512, 512)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const dx = 8 + x * 16, dy = 8 + y * 16
      c.fillStyle = '#444570'; c.beginPath(); c.arc(dx, dy + 1.8, 6, 0, tau); c.fill()
      c.fillStyle = '#070819'; c.beginPath(); c.arc(dx, dy, 6, 0, tau); c.fill()
    }
  })
  const halo = (x: number, y: number, z: number, color: string, w: number, h: number, opacity = 0.47) => {
    const light = new T.Sprite(new T.SpriteMaterial({ map: glow, color, opacity,
      blending: T.AdditiveBlending, transparent: true, depthWrite: false }))
    light.scale.set(w, h, 1)
    light.position.set(x, y, z)
    root.add(light)
  }
  sign(floorArt(), 0, 0, 0, 38, 24, 0, -Math.PI / 2)
  // A dark arcade ceiling with reflected colour bands between the support ribs.
  box(0, 12.4, 0, 47, 0.6, 33, '#171337')
  for (let i = -4; i <= 4; i++) {
    box(i * 5, 11.7, 0, 0.34, 0.8, 33, navy)
    for (const s of [-1, 1]) strip(i * 5, 11.26, s * 7.75, 0.14, 0.08, 6.5, i % 2 ? '#553097' : '#27588f')
  }

  // Illuminated end screens and stereo speakers are behind the playfield boundary.
  for (const s of [-1, 1]) {
    const yaw = -s * Math.PI / 2
    const accent = s === -1 ? mint : pink
    box(20 * s, 5.8, 0, 1.9, 12, 30, '#252047')
    box(19.3 * s, 7.25, 0, 0.5, 5.55, 15.6, chrome)
    sign(art, 19.026 * s, 7.25, 0, 15.15, 5.05, yaw)
    for (const y of [4.58, 9.93]) strip(19.005 * s, y, 0, 0.06, 0.095, 15.8, accent)
    for (const t of [-1, 1]) {
      sign(grille, 19.018 * s, 6.78, 9.9 * t, 4, 4, yaw)
      for (let i = 0; i < 8; i++) {
        strip(19 * s, 2 + i * 0.253, 8 * t, 0.03, 0.115, 5.8, i < 4 ? '#493476' : '#7643a5')
      }
      box(18.91 * s, 0.52, 7.55 * t, 0.18, 1.04, 8.9, blue)
      for (const y of [0.17, 0.75, 1.05]) strip(18.81 * s, y, 7.55 * t, 0.045, 0.055, 8.9, y < 1 ? chrome : accent)
      for (let j = 0; j < 18; j++) dot(18.78 * s, 0.49, (3.35 + j * 0.49) * t, 0.06, 0.06, 0.06, j % 2 ? gold : '#ffa974')
    }
    box(0, 5.8, s * 13, 42, 12, 1.98, '#272349')
    box(0, 0.52, s * 11.96, 38, 1.04, 0.22, blue)
    for (const y of [0.14, 0.78, 1.04, 4.3, 8.57]) {
      strip(0, y, s * 11.84, 38, y > 1 ? 0.095 : 0.048, 0.038, y === 1.04 || y === 4.3 ? accent : chrome)
    }
    for (let i = -37; i <= 37; i++) {
      dot(0.5 * i, 0.48, s * 11.82, 0.07, 0.07, 0.065, i % 3 ? '#ff9964' : '#ffffad')
      dot(0.5 * i, 8.96, s * 11.87, 0.105, 0.105, 0.105, i % 3 ? '#8e55df' : accent)
    }
    const sideYaw = s > 0 ? Math.PI : 0
    sign(board, 0, 6.41, 11.96 * s, 15.6, 3.9, sideYaw)
    for (const t of [-1, 1]) {
      sign(planets, t * 13.44, 6.41, 11.96 * s, 10.9, 3.9, sideYaw)
      for (let j = 0; j < 5; j++) {
        box(t * (2.1 + j * 3.78), 2.62, 12 * s, 3.69, 2.89, 0.14, j % 2 ? blue : '#402973')
        sign(grille, t * (2.1 + j * 3.78), 2.62, 11.92 * s, 3.5, 2.6, sideYaw)
        strip(t * (0.2 + j * 3.78), 2.6, 11.9 * s, 0.055, 2.9, 0.065, '#785abc')
      }
    }
    // The two portal frames line up with the server's entry plane.
    sign(warp, 17.44 * s, 3.85, 0, 4.5, 1.09, yaw)
    box(18.24 * s, 3.83, 0, 1.51, 1.12, 6, navy)
    halo(17.23 * s, 2.2, 0, mint, 6, 5, 0.25)
    for (const t of [-1, 1]) {
      strip(17.44 * s, 1.66, 2.1 * t, 0.1, 3.28, 0.12, mint)
      for (let i = 0; i < 7; i++) strip(17.45 * s, i * 0.46 + 0.19, 2.61 * t, 0.06, 0.16, 0.5, i % 2 ? '#3765c7' : mint)
    }
  }

  // Trim fits the contact volumes. Raised playfield features cast soft shadows in the floor print.
  for (const b of TILT.solids) {
    const [x0, , z0] = b.min, [x1, h, z1] = b.max
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0
    const kind = b.name.replace(/[-0-9A-Z]+$/, '')
    if (kind === 'bumper' || kind === 'core') {
      const center = kind === 'core'
      const radius = center ? 1.3 : 1.25
      const hue = center ? gold : pink
      round(x, 0.11, z, radius, 0.22, radius, chrome)
      round(x, h / 2, z, radius * 0.79, h * 0.82, radius * 0.79, center ? '#a84245' : '#68348d')
      for (let i = 0; i < (center ? 7 : 2); i++) ring(x, 0.29 + i * 0.25, z, radius * 0.84, 0.064, radius * 0.84, hue)
      round(x, h - 0.16, z, radius, 0.27, radius, center ? gold : rose)
      ring(x, h - 0.245, z, radius + 0.015, 0.05, radius + 0.015, '#fff3c1')
      round(x, h - 0.028, z, radius, 0.05, radius, chrome)
      cap(root, target, x, h + 0.002, z, radius * 0.95)
      if (center) for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2
        const dx = Math.sin(a), dz = Math.cos(a)
        box(dx * 1.1, 1.18, dz * 1.1, 1.63, 1.36, 0.16, navy, 0, 0, a)
        sign(potLabel, dx * 1.19, 1.57, dz * 1.19, 1.5, 0.45, a)
        sign(pot, dx * 1.19, 0.96, dz * 1.19, 1.49, 0.71, a)
      }
      continue
    }
    if (kind === 'bank') {
      // The raised pivot flicks over a fixed rubber contact rail.
      const sx = Math.sign(x), sz = Math.sign(z)
      const pivot = x + sx * 1.24
      box(x, 0.14, z, w, 0.28, d, rubber)
      box(x, 0.32, z, w, 0.16, d, rose)
      strip(x, 0.43, z, w, 0.05, d, gold)
      round(pivot, 0.75, z, 0.53, 0.5, 0.53, chrome)
      ring(pivot, 1.025, z, 0.41, 0.055, 0.41, gold)
      round(pivot, 1.045, z, 0.26, 0.055, 0.26, rose)
      const arm = new T.Group()
      arm.position.set(pivot, 0.62, z)
      arm.scale.x = -sx
      const shape = new T.Shape()
      shape.absarc(0, 0, 0.52, Math.PI * 0.5, Math.PI * 1.5, false)
      shape.lineTo(2.67, -0.31)
      shape.absarc(2.67, 0, 0.31, -Math.PI * 0.5, Math.PI * 0.5, false)
      shape.closePath()
      const geo = new T.ExtrudeGeometry(shape, { depth: 0.32, bevelThickness: 0.035, bevelSize: 0.034, bevelSegments: 2 })
      geo.rotateX(-Math.PI / 2)
      const fin = new T.Mesh(geo, [new T.MeshBasicMaterial({ color: '#fff0aa' }), new T.MeshBasicMaterial({ color: '#ff5239' })])
      fin.position.y = -0.13
      arm.add(fin)
      const stripe = new T.Mesh(new T.BoxGeometry(2.18, 0.012, 0.16), new T.MeshBasicMaterial({ color: '#cb2359' }))
      stripe.position.set(1.68, 0.23, 0)
      arm.add(stripe)
      root.add(arm)
      paddles[flipperIndex(x, z)] = { arm, sign: -sx * sz }
      continue
    }
    if (!['gate', 'rocket', 'rack', 'spring'].includes(kind)) continue
    const post = kind === 'gate'
    const color = post ? mint : x < 0 ? '#ff488a' : x > 0 ? '#3ee6ef' : gold
    const tall = h > 2
    box(x, h / 2, z, w, h, d, post ? blue : tall ? '#3e3672' : '#9f315f')
    box(x, h - 0.055, z, w + 0.04, 0.11, d + 0.04, chrome)
    box(x, h + 0.004, z, w - 0.16, 0.014, d - 0.16, tall ? blue : rose)
    box(x, 0.14, z, w + 0.04, 0.28, d + 0.04, rubber)
    for (const y of [0.29, h - 0.18]) strip(x, y, z, w + 0.03, 0.056, d + 0.03, color)
    if (post) continue
    const stamp = stamps[(x < 0 ? 0 : 2) + (z < 0 ? 0 : 1)]
    if (tall) {
      const dim = Math.min(w, d) * 0.76
      sign(kind === 'rack' ? stamp : target, x, h + 0.02, z, dim, dim, 0, -Math.PI / 2)
    }
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        const a = x + s * (w * 0.5 - 0.08), v = z + t * (d * 0.5 - 0.08)
        round(a, h / 2, v, 0.128, h, 0.128, chrome)
        dot(a, h + 0.037, v, 0.057, 0.046, 0.057, color)
      }
      if (tall) {
        if (kind === 'rocket') sign(planets, x, h * 0.6, z + s * (d / 2 + 0.014), w * 0.9, 1.84, s > 0 ? 0 : Math.PI)
        else sign(bonus, x, h * 0.61, z + s * (d / 2 + 0.014), w * 0.8, w * 0.26, s > 0 ? 0 : Math.PI)
        const side = x + s * (w / 2 + 0.022)
        if (kind === 'rack') {
          sign(stamp, side, 1.55, z, 1.95, 1.95, s * Math.PI / 2)
          for (const end of [-1, 1]) {
            strip(side, 1.55, z + end * 1.3, 0.05, 1.93, 0.07, color)
            for (let i = 0; i < 6; i++) dot(side, 0.62 + i * 0.36, z + end * 1.53, 0.06, 0.066, 0.066, i % 2 ? color : gold)
          }
          continue
        }
        sign(orbit, side, h * 0.62, z, d * 0.82, d * 0.25, s * Math.PI / 2)
        for (let j = -3; j <= 3; j++) dot(side, 0.82, z + j * d * 0.11, 0.06, 0.07, 0.07, j % 2 ? gold : color)
        for (let j = 0; j < 3; j++) strip(x, 0.52 + j * 0.13, z + s * (d / 2 + 0.01), w - 0.41, 0.04, 0.02, color)
      } else {
        for (let j = -2; j <= 2; j++) strip(x + j * w * 0.165, h * 0.55, z + s * (d / 2 + 0.022), 0.085, 0.25, 0.04, gold, -0.5)
      }
    }
  }
  finish()
  return (mask: number, dt: number) => {
    for (const [i, p] of paddles.entries()) {
      const raised = mask & (1 << i)
      p.arm.rotation.y = T.MathUtils.damp(p.arm.rotation.y, raised ? 0.38 * p.sign : 0, raised ? 34 : 15, dt)
    }
  }
}
