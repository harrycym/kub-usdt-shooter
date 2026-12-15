// The room runs one shared table. Players can steer it, but it never mutates player data.
import { flipperIndex, BUMPERS, MAGNETS, MAGNET_RADIUS, MAGNET_SECONDS, PIN_RADIUS, STAR_REACH, TICK_RATE, TILT, type TiltEffect, type TiltFrame } from '@killpot/shared'
import type { Player } from './room.ts'

type Ball = { x: number; z: number; vx: number; vz: number; lock: number; owner: number; credit: number }
const walls = TILT.solids.filter(b => b.min[1] === 0 && !b.name.startsWith('bumper'))
const ball = (x: number, z: number, vx: number, vz: number): Ball => ({ x, z, vx, vz, lock: 0, owner: 0, credit: 0 })
const rounded = (n: number) => Math.round(n * 100) / 100
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const radius = PIN_RADIUS
const dt = 1 / (2 * TICK_RATE)

/** Separate a ball from a point or disk and rebound along the actual contact normal. */
function bounce(b: Ball, x: number, z: number, r: number, boost: number, separate = true) {
  const dx = b.x - x, dz = b.z - z
  const d2 = dx * dx + dz * dz
  if (d2 > r * r || d2 < 1e-10) return false
  const d = Math.sqrt(d2)
  const nx = dx / d, nz = dz / d
  // A passing player may deflect a ball, but must never push its center through a wall.
  if (separate) {
    b.x = x + nx * (r + 0.001)
    b.z = z + nz * (r + 0.001)
  }
  const dot = b.vx * nx + b.vz * nz
  if (dot >= 0) return false
  b.vx += (boost - 2 * dot) * nx
  b.vz += (boost - 2 * dot) * nz
  return true
}

export class Pinball {
  private balls = [ball(0, 3.2, 7, 0.94)]
  private lights = 0
  private bonus = 0
  private chime = 0
  private readonly flips = [0, 0, 0, 0]
  private tag = 0
  private tagUntil = 0
  private source?: TiltFrame['source']
  private readonly cooldown = MAGNETS.map(() => 0)
  private occupied = 0
  private effects: TiltEffect[] = []
  private actions: { id: number; x: number; z: number; warp: boolean }[] = []
  private readonly scores: Record<number, number> = {}

  leave(id: number) {
    delete this.scores[id]
    for (const b of this.balls) if (b.owner === id) b.owner = 0
    if (this.tag === id) this.tag = 0
  }

  // Only the room can enqueue a launch, following an actual step on the map.
  action(p: Player, warp: boolean) {
    this.actions.push({ id: p.id, x: p.state.x, z: p.state.z, warp })
  }

  private claim(b: Ball, id: number, source?: TiltFrame['source']) {
    b.owner = id
    b.credit = 6 * 2 * TICK_RATE
    this.tag = id
    this.tagUntil = TICK_RATE
    this.source = source
    b.lock = 12
  }

  private direct(b: Ball, x: number, z: number, id: number, source: 'magnet' | 'star') {
    const d = Math.hypot(x, z)
    if (d < 0.001) return
    const speed = source === 'magnet' ? 13 : 15
    b.vx = x * speed / d
    b.vz = z * speed / d
    this.claim(b, id, source)
  }

  private interact(players: readonly Player[]) {
    let occupied = 0
    for (const [i, pad] of MAGNETS.entries()) {
      if (this.cooldown[i]) this.cooldown[i]--
      const bit = 1 << i
      for (const p of players) {
        const s = p.state
        if (!p.alive || !s.ground || s.y > 0.02 || (s.x - pad.x) ** 2 + (s.z - pad.z) ** 2 > MAGNET_RADIUS ** 2) continue
        occupied |= bit
        // A new entry is required even after a full recharge.
        if (this.cooldown[i] || (this.occupied & bit)) break
        let index = 0, distance = Infinity
        for (const [j, b] of this.balls.entries()) {
          const d = (pad.x - b.x) ** 2 + (pad.z - b.z) ** 2
          if (d < distance) { distance = d; index = j }
        }
        const b = this.balls[index]
        if (distance < 0.001) break
        this.direct(b, pad.x - b.x, pad.z - b.z, p.id, 'magnet')
        this.cooldown[i] = MAGNET_SECONDS * TICK_RATE
        this.effects.push(['magnet', i, index])
        break
      }
    }
    this.occupied = occupied
    for (const { id, x, z, warp } of this.actions) {
      if (warp) { this.effects.push(['warp']); continue }
      const center = BUMPERS.find(a => Math.abs(x - a.x) < 2 && Math.abs(z - a.z) < 2)
      const cx = center?.x ?? 0, cz = center?.z ?? 0
      this.effects.push(['star', cx, cz])
      for (const b of this.balls) {
        const dx = b.x - cx, dz = b.z - cz
        if (dx * dx + dz * dz <= STAR_REACH ** 2) this.direct(b, dx, dz, id, 'star')
      }
    }
    this.actions.length = 0
  }

  private roll(b: Ball, players: readonly Player[]) {
    b.x += b.vx * dt
    b.z += b.vz * dt
    if (b.lock > 0) b.lock--
    if (b.credit && !--b.credit) b.owner = 0
    for (const p of players) {
      if (!p.alive || p.state.y > 2 * radius || b.lock) continue
      const s = p.state
      const dx = b.x - s.x, dz = b.z - s.z
      if (dx * dx + dz * dz > 1.06 * 1.06) continue
      const speed = Math.hypot(s.vx, s.vz)
      if (speed > 1 && dx * s.vx + dz * s.vz > 0) {
        const force = Math.min(15, 7 + speed)
        b.vx = force * s.vx / speed
        b.vz = force * s.vz / speed
        // Attribute each ball separately for six seconds or until its next kick.
        this.claim(b, p.id)
        this.effects.push(['kick', rounded(b.x), rounded(b.z)])
      } else if (bounce(b, s.x, s.z, 1.01, 0, false)) b.lock = 6
    }
    for (const [i, a] of BUMPERS.entries()) {
      if (bounce(b, a.x, a.z, 1.25 + radius, 3.8)) {
        this.chime++
        const points = b.owner ? (this.bonus ? 3 : 1) : 0
        this.effects.push(['bumper', i, points, b.owner])
        if (b.owner) this.scores[b.owner] = (this.scores[b.owner] ?? 0) + points
        if (!this.bonus) this.lights |= 1 << i
      }
    }
    for (const { min, max, name } of walls) {
      if (b.x < min[0] - radius || b.x > max[0] + radius || b.z < min[2] - radius || b.z > max[2] + radius) continue
      const paddle = name.startsWith('bank')
      const hit = bounce(b, clamp(b.x, min[0], max[0]), clamp(b.z, min[2], max[2]), radius,
        paddle ? 5 : name.startsWith('spring') ? 4 : 0)
      if (paddle && hit) {
        this.flips[flipperIndex(min[0], min[2])] = 6
        // The back of a paddle feeds the narrow outside lane. Send the ball
        // along the rail so that repeated rebounds cannot trap it behind the arm.
        if (Math.abs(b.z) > Math.max(Math.abs(min[2]), Math.abs(max[2]))) {
          const heading = Math.abs(b.vx) > 1 ? Math.sign(b.vx) : -Math.sign(b.x)
          b.vx = heading * Math.max(9, Math.abs(b.vx))
          b.vz *= 0.5
        } else if (b.vz * min[2] < 0) b.vx -= Math.sign(b.x) * 1.6
      }
    }
    // A gentle table tilt prevents long axis-aligned rallies. Cap the energy after every contact.
    b.vz -= 0.31 * dt
    const speed = Math.hypot(b.vx, b.vz)
    if (speed < 1e-6) { b.vx = 6; return }
    const pace = clamp(speed * 0.9982, 6, 15) / speed
    b.vx *= pace
    b.vz *= pace
  }

  tick(players: readonly Player[]) {
    this.effects = []
    if (this.tagUntil && !--this.tagUntil) this.tag = 0
    for (let i = 0; i < this.flips.length; i++) if (this.flips[i]) this.flips[i]--
    if (this.bonus && !--this.bonus) {
      this.balls.length = 1
      this.lights = 0
    }
    this.interact(players)
    for (let step = 0; step < 2; step++) {
      for (const b of this.balls) this.roll(b, players)
    }
    // Three different lit targets start a timed three-ball round.
    if (!this.bonus && BUMPERS.filter((_, i) => this.lights & (1 << i)).length >= 3) {
      this.effects.push(['multi'])
      this.bonus = 12 * TICK_RATE
      this.balls.push(ball(-15, -2, 10, -3.8), ball(15, 2, -10, 3.8))
    }
  }

  frame(active = true): TiltFrame {
    return { ...(active && this.effects.length ? { effects: this.effects } : {}),
      ...(this.cooldown.some(Boolean) ? { recharge: this.cooldown.slice() } : {}),
      ...(this.tag && this.source ? { source: this.source } : {}),
      scores: { ...this.scores }, balls: this.balls.map(b => [rounded(b.x), rounded(b.z)]),
      flips: this.flips.reduce((n, v, i) => v ? n | (1 << i) : n, 0),
      lights: this.lights, remaining: Math.ceil(this.bonus / TICK_RATE), chime: this.chime, tag: this.tag }
  }
}
