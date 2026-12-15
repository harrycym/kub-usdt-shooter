// Original screen-printed artwork. Generate the cabinet once, with the playfield drawn in metres.
import * as T from 'three'
import { BUMPERS, TILT } from '@killpot/shared'

type Ink = CanvasRenderingContext2D
const tau = Math.PI * 2
export const pink = '#ff4089', mint = '#50ffed', gold = '#ffc850'
export function print(width: number, height: number, draw: (c: Ink) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function inkColors(c: Ink, y: number, h: number, colors: string[]) {
  const gradient = c.createLinearGradient(0, y, 0, y + h)
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color))
  return gradient
}

function star(c: Ink, x: number, y: number, r: number, color: string, n = 4) {
  c.fillStyle = color
  c.beginPath()
  for (let i = 0; i < n * 2; i++) {
    const l = r * (i % 2 ? (n === 4 ? 0.22 : 0.5) : 1)
    c.lineTo(x + l * Math.sin(i * Math.PI / n), y - l * Math.cos(i * Math.PI / n))
  }
  c.closePath()
  c.fill()
}

function circle(c: Ink, x: number, y: number, r: number, color: string, w = 0) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  if (!w) { c.fillStyle = color; c.fill() }
  else { c.lineWidth = w; c.strokeStyle = color; c.stroke() }
}

function cosmos(c: Ink, w: number, h: number, count: number) {
  c.fillStyle = inkColors(c, 0, h, ['#141333', '#313462', '#292351', '#111431'])
  c.fillRect(0, 0, w, h)
  let seed = 83241
  const roll = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < count; i++) {
    const x = roll() * w, y = roll() * h
    const r = roll() ** 4 * w * 0.0025 + w / 2500
    if (i % 13) circle(c, x, y, r * 0.47, '#c6d6ff75')
    else star(c, x, y, r * 3, i % 5 ? '#d3efffaf' : '#ffcb68')
  }
}

function planet(c: Ink, x: number, y: number, r: number) {
  c.save()
  c.translate(x, y)
  c.rotate(-0.32)
  c.scale(r, r)
  c.lineWidth = 0.07
  c.strokeStyle = gold
  c.beginPath(); c.ellipse(0, 0, 1.65, 0.22, 0, 0, tau); c.stroke()
  const g = c.createRadialGradient(-0.44, -0.55, 0.06, 0, 0, 1.06)
  ;['#fff5ae', '#ff9844', '#fa3e68', '#710d6b', '#510e58'].forEach((v, i) => g.addColorStop(i / 4, v))
  c.fillStyle = g
  c.beginPath(); c.arc(0, 0, 1, 0, tau); c.fill()
  c.strokeStyle = '#ffb999'; c.lineWidth = 0.037; c.stroke()
  for (const v of [-0.54, -0.4, -0.33, 0.48, 0.57]) {
    const dx = Math.sqrt(1 - v * v)
    c.strokeStyle = '#fff3ac70'; c.lineWidth = 0.04
    c.beginPath(); c.moveTo(-dx, v); c.quadraticCurveTo(0, v + 0.25, dx, v); c.stroke()
  }
  c.strokeStyle = '#fff1ad'; c.lineWidth = 0.08
  c.beginPath(); c.ellipse(0, 0, 1.65, 0.22, 0, 0, Math.PI); c.stroke()
  c.restore()
}

function logo(c: Ink, x: number, y: number, size: number) {
  c.save()
  c.translate(x, y)
  c.transform(1.16, -0.09, -0.2, 1, 0, 0)
  c.textAlign = 'center'
  c.font = '1000 ' + size + 'px Arial Black, Helvetica Neue, Arial, sans-serif'
  c.lineJoin = 'round'
  c.lineWidth = size * 0.12; c.strokeStyle = '#260d50'
  c.strokeText('TILT', 0, size * 0.4)
  c.lineWidth = size * 0.071; c.strokeStyle = '#ff2981'
  c.strokeText('TILT', 0, size * 0.365)
  c.lineWidth = size * 0.042; c.strokeStyle = '#fffce8'
  c.strokeText('TILT', 0, size * 0.29)
  c.fillStyle = inkColors(c, -size * 0.45, size * 0.75, ['#ffffff', '#fff985', '#ffbb44', '#ff5f2b'])
  c.fillText('TILT', 0, size * 0.29)
  c.restore()
}

// The backglass, with its own custom wordmark, pinstripes and ringed planet.
export function titleArt() {
  return print(1536, 512, c => {
    cosmos(c, 1536, 512, 560)
    ;[mint, '#317dec', '#ab47dc', pink, '#ff904b'].forEach((v, i) => {
      c.strokeStyle = v; c.lineWidth = 18
      c.beginPath()
      c.moveTo(-10, 330 + i * 23); c.bezierCurveTo(370, 368 + i * 23, 980, 38 + i * 23, 1544, 53 + i * 23); c.stroke()
    })
    planet(c, 1256, 239, 159)
    star(c, 164, 165, 102, '#ffb536', 5)
    star(c, 164, 165, 64, '#fff9c7', 5)
    star(c, 320, 98, 56, '#fffaba')
    star(c, 1030, 388, 56, '#fffaba')
    logo(c, 664, 238, 296)
    c.font = '900 31px monospace'
    c.fillStyle = '#bcfffd'; c.textAlign = 'center'
    c.fillText('K I L L P O T    /    A R C A D E', 625, 462)
  })
}

export function floorArt() {
  return print(2280, 1440, c => {
    cosmos(c, 2280, 1440, 3900)
    c.translate(1140, 720)
    c.scale(60, 60)
    // Pinstripes follow the travel lanes around the slingshots and through the centre.
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      c.save()
      c.scale(x, z)
      ;['#859cf0', '#2975ab', '#52c5db', '#ff5684', '#ffb651'].forEach((color, i) => {
        c.strokeStyle = color; c.lineWidth = i === 2 ? 0.16 : 0.064
        const n = i * 0.22
        c.beginPath(); c.moveTo(0, 10.15 + n)
        c.lineTo(2.3 - n * 0.35, 10.15 + n); c.lineTo(4.1 - n * 0.35, 11.05 + n * 0.6)
        c.lineTo(12.1, 11.05 + n * 0.6)
        c.quadraticCurveTo(16.95 + n, 11.05 + n * 0.6, 16.95 + n, 6.5)
        c.lineTo(16.95 + n, 3.2); c.stroke()
        c.beginPath(); c.moveTo(0, 2.25 + n)
        c.lineTo(3.2 - n * 0.2, 2.25 + n)
        c.bezierCurveTo(5, 1.1 - n, 6.6, 1.1 - n, 9.25, 2.4 - n)
        c.lineTo(12.5 + n, 4.25); c.stroke()
      })
      c.strokeStyle = '#6c6bcd'; c.lineWidth = 0.055
      c.beginPath(); c.moveTo(0, 5.62); c.lineTo(3.35, 5.62); c.lineTo(5.12, 7.25)
      c.lineTo(9.6, 7.25); c.lineTo(12.15, 3.8); c.stroke()
      for (let i = 0; i < 4; i++) {
        const a = 3.4 + i * 1.37
        star(c, a, 0.34, 0.2, '#f8c086', 5)
        star(c, 14.8, 4.2 + i * 1.24, 0.31, i % 2 ? '#7ae4ff' : '#ffbf67', 5)
      }
      c.restore()
    }
    for (const s of [-1, 1]) {
      c.save(); c.scale(s, s)
      planet(c, 0, -4.25, 0.99)
      for (let i = 0; i < 3; i++) {
        c.strokeStyle = i === 1 ? '#80eaff' : '#5982bd'; c.lineWidth = 0.22
        c.beginPath(); c.moveTo(13.4 + i * 1.15, -1.2); c.lineTo(14.22 + i * 1.15, 0); c.lineTo(13.4 + i * 1.15, 1.2); c.stroke()
      }
      c.restore()
    }
    for (const { x, z } of BUMPERS) {
      circle(c, x, z, 2.19, '#fc8d50', 0.05)
      circle(c, x, z, 1.98, '#ec518b', 0.11)
      for (let i = 0; i < 16; i++) star(c, x + 2.4 * Math.cos(i * tau / 16), z + 2.4 * Math.sin(i * tau / 16), 0.155, '#ffcf7c', 5)
    }
    for (const b of TILT.solids) {
      if (b.min[1] !== 0) continue
      const [x, , z] = b.min, w = b.max[0] - x, d = b.max[2] - z
      c.fillStyle = '#060720'; c.shadowColor = '#05051e'; c.shadowBlur = 42
      c.shadowOffsetX = 7; c.shadowOffsetY = 15
      if (/^(bumper|core)/.test(b.name)) circle(c, x + w / 2, z + d / 2, w / 2, '#060720')
      else c.fillRect(x, z, w, d)
      c.shadowBlur = 0; c.shadowOffsetX = c.shadowOffsetY = 0
    }
    for (const b of TILT.solids) {
      if (b.min[1] !== 0) continue
      const x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2
      const rx = (b.max[0] - b.min[0]) / 2, rz = (b.max[2] - b.min[2]) / 2
      if (rx > 10 || rz > 10) continue
      c.save()
      c.translate(x + 0.15, z + 0.15)
      c.scale(rx + 0.88, rz + 0.88)
      const a = c.createRadialGradient(0, 0, 0.27, 0, 0, 1)
      a.addColorStop(0, '#010315ef'); a.addColorStop(1, '#03021500')
      c.fillStyle = a; c.fillRect(-1, -1, 2, 2)
      c.restore()
    }
    // Printed light pools keep the glow cheap and stable on mobile GPUs.
    c.globalCompositeOperation = 'screen'
    for (const s of [-1, 1]) {
      const g = c.createLinearGradient(0, s * 12, 0, s * 9.8)
      g.addColorStop(0, s < 0 ? '#1eb6e769' : '#ff43a658'); g.addColorStop(1, '#120b2700')
      c.fillStyle = g; c.fillRect(-19, s < 0 ? -12 : 9.8, 38, 2.2)
    }
    for (const b of TILT.solids) {
      if (b.min[1] !== 0) continue
      const x = (b.min[0] + b.max[0]) / 2, z = (b.min[2] + b.max[2]) / 2
      if (Math.abs(x) > 19 || Math.abs(z) > 12) continue
      const color = b.name.startsWith('bumper') ? '#fe507c' : b.name.startsWith('gate') ? '#39ffff' : '#856aff'
      const a = c.createRadialGradient(x, z, 0.75, x, z, 3.35)
      a.addColorStop(0, color + '70'); a.addColorStop(1, color + '00')
      c.fillStyle = a; c.fillRect(x - 3.5, z - 3.5, 7, 7)
    }
  })
}

export function label(text: string, color: string, size = 116) {
  return print(512, 160, c => {
    c.fillStyle = '#100f28'; c.fillRect(0, 0, 512, 160)
    c.textAlign = 'center'; c.textBaseline = 'middle'
    c.fillStyle = c.shadowColor = color; c.shadowBlur = 14
    c.font = '900 ' + size + 'px Arial Black, Arial, sans-serif'
    c.fillText(text, 256, 88, 452)
    c.shadowBlur = 0; c.strokeStyle = color; c.lineWidth = 5; c.strokeRect(6, 6, 500, 148)
  })
}

export function targetArt() {
  return print(512, 512, c => {
    circle(c, 256, 256, 256, '#471342')
    circle(c, 256, 256, 230, '#ff5378', 16)
    circle(c, 256, 256, 186, '#ec335d')
    circle(c, 256, 256, 184, '#ffdf99', 6)
    star(c, 256, 264, 158, '#ffe89c', 5)
    star(c, 256, 264, 107, '#f98a26', 5)
  })
}

// Two-colour comic illustration on the stand-up targets, with matching enamel tops.
export function rocketArt(accent: string, letter: string) {
  return print(512, 512, c => {
    cosmos(c, 512, 512, 180)
    c.strokeStyle = accent; c.lineWidth = 12; c.strokeRect(8, 8, 496, 496)
    c.save()
    c.translate(206, 241)
    c.rotate(0.6)
    const shape = (color: string, a: number[][]) => {
      c.beginPath()
      for (const [x, y] of a) c.lineTo(x, y)
      c.closePath(); c.fillStyle = color; c.fill()
    }
    for (const s of [-1, 1]) {
      c.save(); c.scale(s, 1)
      shape(pink, [[30, 2], [93, 59], [113, 140], [49, 92]])
      c.restore()
    }
    shape('#ff602a', [[-34, 98], [0, 291], [35, 98]])
    shape('#fff1ad', [[-20, 98], [0, 213], [20, 98]])
    c.beginPath(); c.moveTo(0, -174)
    c.bezierCurveTo(-61, -126, -90, -39, -41, 94)
    c.lineTo(41, 94)
    c.bezierCurveTo(90, -39, 61, -126, 0, -174)
    c.fillStyle = inkColors(c, -160, 256, [accent, '#f4ffff', '#c1c3ef', '#9873cd'])
    c.fill()
    c.strokeStyle = 'white'; c.lineWidth = 5; c.stroke()
    shape(pink, [[0, -174], [-47, -103], [48, -103]])
    circle(c, 0, -39, 41, '#383574')
    circle(c, 0, -39, 30, mint)
    circle(c, -9, -47, 11, '#ffffff')
    c.fillStyle = '#623476'; c.fillRect(-47, 67, 94, 15)
    c.restore()
    star(c, 416, 83, 40, gold)
    star(c, 71, 158, 34, '#ffa05f')
    c.textAlign = 'center'
    c.font = '1000 italic 224px Arial Black, Arial, sans-serif'
    c.lineWidth = 10; c.strokeStyle = '#140f28'
    c.strokeText(letter, 365, 438)
    c.fillStyle = accent; c.fillText(letter, 365, 438)
  })
}

export function orbitArt() {
  return print(1024, 384, c => {
    cosmos(c, 1024, 384, 430)
    for (let i = 0; i < 5; i++) {
      c.strokeStyle = [pink, '#806fe9', mint, gold, '#ff7341'][i]
      c.lineWidth = i === 3 ? 18 : 9
      c.beginPath(); c.moveTo(-20, 106 + i * 18)
      c.bezierCurveTo(220, 79 + i * 19, 459, 376 + i * 19, 1050, 43 + i * 19)
      c.stroke()
    }
    planet(c, 508, 178, 138)
    for (const x of [118, 846]) {
      star(c, x, x === 118 ? 274 : 81, 61, gold, 5)
      star(c, x + 74, x === 118 ? 316 : 106, 31, '#ffecc8')
    }
  })
}

/** Twin poles, brass terminals and guide arrows printed into the magnetic switch. */
function magnetSymbol(c: Ink) {
  for (const s of [-1, 1]) {
    c.save()
    c.scale(s, 1)
    c.strokeStyle = c.shadowColor = s > 0 ? pink : mint
    c.shadowBlur = 23
    c.lineWidth = 56
    c.beginPath()
    c.moveTo(85, -55)
    c.lineTo(85, 11)
    c.arc(0, 11, 85, 0, Math.PI / 2 + 0.015)
    c.stroke()
    c.shadowBlur = 0
    c.fillStyle = '#fff9ef'
    c.fillRect(57, -97, 56, 35)
    for (let i = 0; i < 2; i++) {
      c.lineWidth = 10
      c.beginPath(); c.moveTo(156 + 23 * i, -22); c.lineTo(139 + 23 * i, 0); c.lineTo(156 + 23 * i, 22); c.stroke()
    }
    c.restore()
  }
  c.fillStyle = gold
  c.beginPath()
  c.moveTo(28, -136); c.lineTo(-32, -58); c.lineTo(-7, -58)
  c.lineTo(-19, -5); c.lineTo(36, -81); c.lineTo(11, -81); c.closePath(); c.fill()
}

// A marker above each charged plate keeps it readable from a shallow camera angle.
export function chargeArt() {
  return print(448, 448, c => {
    c.translate(224, 180)
    c.fillStyle = '#19113fee'
    c.beginPath()
    c.arc(0, 0, 153, 0, tau)
    c.fill()
    circle(c, 0, 0, 153, '#c4ffff', 9)
    magnetSymbol(c)
    c.strokeStyle = c.shadowColor = mint
    c.shadowBlur = 14
    c.lineWidth = 20
    c.beginPath()
    c.moveTo(-62, 185)
    c.lineTo(0, 225)
    c.lineTo(62, 185)
    c.stroke()
  })
}

export function magnetArt() {
  return print(512, 512, c => {
    const bg = c.createRadialGradient(256, 256, 5, 256, 256, 254)
    bg.addColorStop(0, '#49198a')
    bg.addColorStop(0.7, '#231755')
    bg.addColorStop(1, '#0a1030')
    c.fillStyle = bg
    c.fillRect(0, 0, 512, 512)
    circle(c, 256, 256, 239, '#81aeff', 7)
    circle(c, 256, 256, 223, '#542d9d', 12)
    for (let i = 0; i < 40; i++) {
      const a = i * tau / 40
      circle(c, 256 + 223 * Math.cos(a), 256 + 223 * Math.sin(a), 4.4, i % 2 ? mint : '#786aff')
    }
    c.translate(256, 256)
    magnetSymbol(c)
    c.fillStyle = '#fff'
    c.textAlign = 'center'
    c.font = '900 44px Arial Black,Arial,sans-serif'
    c.fillText('PULL', 0, 180)
    c.rotate(Math.PI)
    c.fillText('PULL', 0, 180)
  })
}

export function pointsArt(points: 1 | 3) {
  return print(256, 256, c => {
    c.translate(128, 128)
    c.rotate(-0.12)
    c.font = 'italic 900 148px Arial Black,Arial,sans-serif'
    c.lineJoin = 'round'
    c.textAlign = 'center'
    const label = '+' + points
    c.strokeStyle = points === 3 ? pink : '#6932bd'
    c.lineWidth = 31
    c.strokeText(label, -5, 58)
    c.strokeStyle = '#130f36'
    c.lineWidth = 24
    c.strokeText(label, -5, 48)
    c.fillStyle = inkColors(c, -56, 100, ['#ffffff', '#fffaca', gold])
    c.fillText(label, -5, 48)
  })
}

export function gleamArt() {
  return print(96, 96, c => {
    const halo = c.createRadialGradient(48, 48, 1, 48, 48, 47)
    halo.addColorStop(0, '#ffffff')
    halo.addColorStop(0.3, '#ffffff66')
    halo.addColorStop(1, '#ffffff00')
    c.fillStyle = halo
    c.fillRect(0, 0, 96, 96)
    star(c, 48, 48, 45, '#fff')
  })
}
