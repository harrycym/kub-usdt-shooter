// Collisions against the boxes of the arena. The client and the server run exactly this.
import { SOLIDS, type Box } from './arena.ts'
import { PLAYER } from './settings.ts'

const GAP = 0.001
const R = PLAYER.radius
const H = PLAYER.height

export interface Body {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  ground: boolean
}

/** Does a player standing at this point touch any box? */
export function blocked(x: number, y: number, z: number): boolean {
  for (const b of SOLIDS) if (touches(b, x, y, z)) return true
  return false
}

function touches(b: Box, x: number, y: number, z: number): boolean {
  return x + R > b.min[0] && x - R < b.max[0] && z + R > b.min[2] && z - R < b.max[2] && y + H > b.min[1] && y < b.max[1]
}

/** Slides along x and then z. Returns how far it got, squared. */
function slide(p: Body, dx: number, dz: number): number {
  const x0 = p.x
  const z0 = p.z
  p.x += dx
  for (const b of SOLIDS) {
    if (!touches(b, p.x, p.y, p.z)) continue
    p.x = dx > 0 ? b.min[0] - R - GAP : b.max[0] + R + GAP
  }
  p.z += dz
  for (const b of SOLIDS) {
    if (!touches(b, p.x, p.y, p.z)) continue
    p.z = dz > 0 ? b.min[2] - R - GAP : b.max[2] + R + GAP
  }
  return (p.x - x0) ** 2 + (p.z - z0) ** 2
}

/** Moves up or down until something stops it. Returns true if it was stopped. */
function lift(p: Body, dy: number): boolean {
  p.y += dy
  let hit = false
  for (const b of SOLIDS) {
    if (!touches(b, p.x, p.y, p.z)) continue
    p.y = dy > 0 ? b.min[1] - H - GAP : b.max[1]
    hit = true
  }
  return hit
}

/** Moves a body for one step with its current speed: slides on walls, climbs steps and falls. */
export function moveBody(p: Body, dt: number): void {
  const dx = p.vx * dt
  const dz = p.vz * dt
  const wasGround = p.ground
  const wanted = dx * dx + dz * dz

  if (wanted > 0) {
    const { x, y, z } = p
    const flat = slide(p, dx, dz)
    if (wasGround && flat < wanted * 0.98) {
      // Something is in the way: try again from one step higher and keep whichever got further.
      const fx = p.x
      const fz = p.z
      p.x = x
      p.z = z
      lift(p, PLAYER.stepUp)
      const high = slide(p, dx, dz)
      if (high > flat + 1e-7) lift(p, y - p.y)
      else {
        p.x = fx
        p.y = y
        p.z = fz
      }
    }
    p.vx = (p.x - x) / dt
    p.vz = (p.z - z) / dt
  }

  p.ground = false
  if (lift(p, p.vy * dt)) {
    p.ground = p.vy <= 0
    p.vy = 0
  } else if (wasGround && p.vy <= 0) {
    // Going down stairs: stay glued to the next step instead of flying over it.
    const y = p.y
    if (lift(p, -PLAYER.stepUp)) {
      p.ground = true
      p.vy = 0
    } else p.y = y
  }
}

export interface RayHit { distance: number; nx: number; ny: number; nz: number }

/** First box the ray meets, or null. The direction must have length 1. */
export function raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number): RayHit | null {
  const o = [ox, oy, oz]
  const d = [dx, dy, dz]
  let best = range
  let axis = -1
  for (const b of SOLIDS) {
    let near = 0
    let far = best
    let side = -1
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (o[i] < b.min[i] || o[i] > b.max[i]) { near = Infinity; break }
        continue
      }
      let a = (b.min[i] - o[i]) / d[i]
      let c = (b.max[i] - o[i]) / d[i]
      if (a > c) [a, c] = [c, a]
      if (a > near) { near = a; side = i }
      if (c < far) far = c
      if (near > far) { near = Infinity; break }
    }
    if (side >= 0 && near < best) { best = near; axis = side }
  }
  if (axis < 0) return null
  const n = [0, 0, 0]
  n[axis] = d[axis] > 0 ? -1 : 1
  return { distance: best, nx: n[0], ny: n[1], nz: n[2] }
}

/** Can one point see the other? */
export function clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const l = Math.hypot(dx, dy, dz)
  return l < 1e-6 || raycast(ax, ay, az, dx / l, dy / l, dz / l, l - 0.001) === null
}

const HEAD_HEIGHT = 1.62
const HEAD_RADIUS = 0.2
const BODY_RADIUS = 0.36
const BODY_TOP = 1.45

/** Does a shot hit a player standing at (px, py, pz)? Same shape for every character. */
export function rayPlayer(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, px: number, py: number, pz: number,
): { distance: number; head: boolean } | null {
  let best = Infinity
  let head = false

  // Head: a sphere.
  const hx = ox - px
  const hy = oy - (py + HEAD_HEIGHT)
  const hz = oz - pz
  const hb = hx * dx + hy * dy + hz * dz
  const hc = hx * hx + hy * hy + hz * hz - HEAD_RADIUS ** 2
  const hd = hb * hb - hc
  if (hd >= 0) {
    const t = -hb - Math.sqrt(hd)
    if (t >= 0) { best = t; head = true }
  }

  // Body: an upright cylinder.
  const a = dx * dx + dz * dz
  if (a > 1e-9) {
    const b = hx * dx + hz * dz
    const c = hx * hx + hz * hz - BODY_RADIUS ** 2
    const q = b * b - a * c
    if (q >= 0) {
      const t = (-b - Math.sqrt(q)) / a
      const y = oy + dy * t
      if (t >= 0 && t < best && y >= py && y <= py + BODY_TOP) { best = t; head = false }
    }
  }
  if (Math.abs(dy) > 1e-9) {
    // Top and bottom of the cylinder, for shots from the bridge.
    const t = ((dy < 0 ? py + BODY_TOP : py) - oy) / dy
    const cx = hx + dx * t
    const cz = hz + dz * t
    if (t >= 0 && t < best && cx * cx + cz * cz <= BODY_RADIUS ** 2) { best = t; head = false }
  }
  return best === Infinity ? null : { distance: best, head }
}
