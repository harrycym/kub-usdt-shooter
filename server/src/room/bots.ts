// A bot plays with the same commands as a person: it decides which keys to press and where to aim.
// Arena bots rely on sight and sound. Survival bots also track the squad between encounters.
import { FOUNDRY, type ArenaMap, KEY, PLAYER, WEAPONS, blocked, clearLine, eyeHeight, type Command } from '@killpot/shared'
import { clearWalk, findPath, getNav, nearest, type Point } from './nav.ts'
import type { Player } from './room.ts'

const CHEST = 1.1
const chest = (crouched: boolean) => crouched ? 0.72 : CHEST
const SIGHT = 34
const FIELD_OF_VIEW = 1.35
const MEMORY = 5
const LOW_HEALTH = 35

export interface BotWorld {
  hunt?: boolean
  /** Seconds since the room started. */
  time: number
  players: Iterable<Player>
  random(): number
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export class Bot {
  private me!: Player
  /** 0 is clumsy and 1 is good. */
  private skill: number
  private target: Player | null = null
  private seen: Point | null = null
  private seenAt = -99
  private canSee = false
  private readyAt = 0
  private path: number[] = []
  private goal = -1
  private pathAt = -99
  private steer: Point | null = null
  private hiding = false
  private pursuing = false
  private strafe = 1
  private strafeUntil = 0
  private burst = 0
  private restUntil = 0
  private thinkAt = 0
  private jump = false
  private stuck = 0
  private lastX = 0
  private lastZ = 0
  private yaw = 0
  private pitch = 0
  private wobbleX = 0
  private wobbleY = 0
  private shaky = 1

  private map: ArenaMap

  constructor(random: () => number, map = FOUNDRY) {
    this.map = map
    this.skill = random()
  }

  setMap(map: ArenaMap) {
    this.map = map
    // Path indices refer to the previous navigation grid.
    this.path = []
    this.goal = -1
    this.steer = null
  }

  spawned(me: Player): void {
    this.me = me
    this.target = this.seen = this.steer = null
    this.canSee = this.hiding = false
    this.path = []
    this.goal = -1
    this.yaw = me.state.yaw
    this.pitch = 0
    this.lastX = me.state.x
    this.lastZ = me.state.z
  }

  /** Someone shot. If it was close, the bot goes to look. */
  hear(who: Player, time: number): void {
    const { x, y, z } = who.state
    const d = Math.hypot(x - this.me.state.x, z - this.me.state.z)
    if (this.canSee || d > 16 || time - this.seenAt < 1.5) return
    this.seen = { x, y, z }
    this.seenAt = time - MEMORY * 0.4
  }

  /** Being hit tells you where it came from. */
  hurt(by: Player, time: number): void {
    if (this.target && this.canSee) return
    this.target = by
    this.seen = { x: by.state.x, y: by.state.y, z: by.state.z }
    this.seenAt = time
    this.thinkAt = 0
  }

  /** The keys for the next step. Called 60 times per second. */
  command(w: BotWorld, dt: number): Command {
    if (w.time >= this.thinkAt) {
      this.think(w)
      this.thinkAt = w.time + 0.1 + w.random() * 0.05
    }
    const me = this.me.state
    const weapon = WEAPONS[me.weapon]
    let keys = 0

    // Where to look: at the rival, at where they were last seen, or at where the bot is going.
    let wantYaw = this.yaw
    let wantPitch = 0
    let off = Infinity
    const fighting = this.target !== null && this.canSee
    if (fighting) {
      const t = this.target!.state
      const dx = t.x - me.x
      const dz = t.z - me.z
      const flat = Math.hypot(dx, dz)
      wantYaw = Math.atan2(-dx, -dz)
      wantPitch = Math.atan2(t.y + chest(t.crouched) - (me.y + PLAYER.eyes), flat)
      // The error moves slowly around the rival and shrinks while the bot keeps them in sight.
      const settle = Math.exp(-dt * 0.9)
      this.shaky = 1 + (this.shaky - 1) * settle
      const size = (0.075 - 0.035 * this.skill) * this.shaky
      const pull = Math.exp(-dt * 3.2)
      const kick = Math.sqrt(1 - pull * pull) * size
      this.wobbleX = this.wobbleX * pull + gauss(w.random) * kick
      this.wobbleY = this.wobbleY * pull + gauss(w.random) * kick * 0.7
      off = Math.hypot(wrap(wantYaw - this.yaw), wantPitch - this.pitch)
      wantYaw += this.wobbleX
      wantPitch += this.wobbleY
    } else if (this.seen && w.time - this.seenAt < 2 && !this.hiding) {
      wantYaw = Math.atan2(-(this.seen.x - me.x), -(this.seen.z - me.z))
    } else if (this.steer) {
      wantYaw = Math.atan2(-(this.steer.x - me.x), -(this.steer.z - me.z))
    }
    const quick = 1 - Math.exp(-dt * (fighting ? 9 + 5 * this.skill : 6))
    const most = (5 + 3 * this.skill) * dt
    this.yaw = wrap(this.yaw + clamp(wrap(wantYaw - this.yaw) * quick, -most, most))
    this.pitch = clamp(this.pitch + clamp((wantPitch - this.pitch) * quick, -most, most), -1.4, 1.4)

    // When to shoot: in bursts, once the aim is close and the bot has had time to react.
    if (fighting && w.time > this.readyAt && me.reload === 0 && off < 0.16) {
      if (this.burst > 0) {
        keys |= KEY.fire
        this.burst -= dt * weapon.shotsPerSecond
        if (this.burst <= 0) this.restUntil = w.time + 0.2 + w.random() * (0.55 - 0.3 * this.skill)
      } else if (w.time > this.restUntil) this.burst = 3 + w.random() * 5
    }
    if (!fighting && me.reload === 0 && me.ammo < weapon.magazine * 0.5 && w.time - this.seenAt > 1.2) keys |= KEY.reload

    // Where to go.
    let mx = 0
    let mz = 0
    if (fighting && !this.hiding && !this.pursuing) {
      const t = this.target!.state
      const dx = t.x - me.x
      const dz = t.z - me.z
      const flat = Math.hypot(dx, dz) || 1
      if (w.time > this.strafeUntil) {
        this.strafe = w.random() < 0.15 ? 0 : w.random() < 0.5 ? -1 : 1
        this.strafeUntil = w.time + 0.35 + w.random() * 0.8
      }
      const close = flat > (w.hunt ? 7 : 13) ? 0.8 : flat < 5 ? -0.7 : 0.15
      mx = (dx / flat) * close - (dz / flat) * this.strafe * 0.85
      mz = (dz / flat) * close + (dx / flat) * this.strafe * 0.85
      if (blocked(me.x + mx * 0.5, me.y + 0.36, me.z + mz * 0.5, this.map)) {
        this.strafe = -this.strafe || 1
        mx = -(dz / flat) * this.strafe
        mz = (dx / flat) * this.strafe
      }
      // Hold the high ground instead of sidestepping off a platform every time.
      if (w.hunt && me.ground && me.y > 0 && !clearWalk(me, { x: me.x + mx, y: me.y, z: me.z + mz }, this.map)) {
        mx = mz = 0
      }
    } else {
      this.follow()
      if (this.steer) {
        mx = this.steer.x - me.x
        mz = this.steer.z - me.z
        const l = Math.hypot(mx, mz) || 1
        mx /= l
        mz /= l
        if (w.time - this.seenAt > 1 || this.hiding) keys |= KEY.run
      }
    }
    if (this.jump && me.ground) {
      keys |= KEY.jump
      this.jump = false
    }

    const sin = Math.sin(this.yaw)
    const cos = Math.cos(this.yaw)
    return {
      keys,
      right: clamp((mx * cos - mz * sin) * 100, -100, 100),
      forward: clamp((-mx * sin - mz * cos) * 100, -100, 100),
      yaw: this.yaw,
      pitch: this.pitch,
    }
  }

  /** Ten times per second: who to fight and where to go. */
  private think(w: BotWorld): void {
    const me = this.me.state
    const eye = me.y + PLAYER.eyes

    let best: Player | null = null
    let least = Infinity
    for (const p of w.players) {
      if (p === this.me || !p.alive) continue
      const dx = p.state.x - me.x
      const dz = p.state.z - me.z
      const d = Math.hypot(dx, dz)
      if (d > SIGHT) continue
      const known = w.hunt || (p === this.target && w.time - this.seenAt < 1.5)
      if (!known && d > 2.5 && Math.abs(wrap(Math.atan2(-dx, -dz) - this.yaw)) > FIELD_OF_VIEW) continue
      let score = d + (p.health < 45 ? -4 : 0) + (p === this.target ? -5 : 0) + (w.time < p.protectedUntil ? 12 : 0)
      // Two bots on the same person is a fight, four is an execution.
      for (const q of w.players) if (q !== this.me && q.bot?.target === p && q.alive) score += p.bot ? 3 : 7
      if (score >= least) continue
      if (!clearLine(me.x, eye, me.z, p.state.x, p.state.y + chest(p.state.crouched), p.state.z, this.map)
        && !clearLine(me.x, eye, me.z, p.state.x, p.state.y + eyeHeight(p.state.crouched), p.state.z, this.map)) continue
      best = p
      least = score
    }

    if (best) {
      if (best !== this.target || !this.canSee) {
        const again = best === this.target && w.time - this.seenAt < 2
        this.readyAt = w.time + (again ? 0.12 : 0.28 + 0.3 * (1 - this.skill)) + w.random() * 0.15
        this.shaky = again ? 1.4 : 2.4
        this.burst = 0
      }
      this.target = best
      this.canSee = true
      this.seen = { x: best.state.x, y: best.state.y, z: best.state.z }
      this.seenAt = w.time
      if (w.random() < 0.012) this.jump = true
    } else {
      this.canSee = false
      if (this.target && !this.target.alive) {
        this.target = this.seen = null
        this.seenAt = -99
      }
    }

    // Take cover when hurt or out of ammo in front of someone.
    const danger = this.target?.alive && w.time - this.seenAt < 3
    const weak = this.me.health < LOW_HEALTH || me.reload > 0.5
    if (!w.hunt && danger && weak && !this.hiding && w.random() < 0.35) {
      const cover = this.findCover(w)
      if (cover >= 0) {
        this.hiding = true
        this.go(cover, w.time)
      }
    } else if (this.hiding && (!danger || (this.path.length === 0 && me.reload === 0))) this.hiding = false

    // A narrow sight line across cover can otherwise keep a whole wave in place.
    this.pursuing = !!(w.hunt && best && Math.hypot(best.state.x - me.x, best.state.z - me.z) > 7
      && !clearWalk(me, best.state, this.map))
    if (this.hiding || (this.canSee && !this.pursuing)) {
      this.checkStuck(w, this.hiding)
      return
    }
    if (w.hunt) {
      if (w.time - this.pathAt > 0.65) {
        let distance = Infinity
        let closest: Player | null = null
        for (const p of w.players) {
          if (!p.alive) continue
          const d = Math.hypot(p.state.x - me.x, p.state.z - me.z)
          if (d < distance) { distance = d; closest = p }
        }
        if (closest) {
          const { x, y, z } = closest.state
          const goal = nearest(getNav(this.map), x, y, z)
          if (goal !== this.goal || !this.path.length) this.go(goal, w.time)
        }
      }
    } else if (this.seen && w.time - this.seenAt < MEMORY) {
      const { x, y, z } = this.seen
      const n = nearest(getNav(this.map), x, y, z)
      if (n !== this.goal && w.time - this.pathAt > 0.6) this.go(n, w.time)
      if (Math.hypot(x - me.x, z - me.z) < 1.5) this.seen = null
    } else if (this.path.length === 0) this.wander(w)
    this.checkStuck(w, true)
  }

  private go(goal: number, time: number): void {
    const { x, y, z } = this.me.state
    const nav = getNav(this.map)
    this.goal = goal
    this.pathAt = time
    this.path = findPath(nav, nearest(nav, x, y, z), goal)
  }

  /** Looks for people where they usually are: around the pot and near whoever is alive, not in empty corners. */
  private wander(w: BotWorld): void {
    const nav = getNav(this.map)
    const people = [...w.players].filter((p) => p !== this.me && p.alive)
    let goal = -1
    if (people.length && w.random() < 0.55) {
      const p = people[Math.floor(w.random() * people.length)].state
      const a = w.random() * Math.PI * 2
      goal = nearest(nav, p.x + Math.cos(a) * 5, p.y, p.z + Math.sin(a) * 5)
    }
    for (let i = 0; goal < 0 && i < 20; i++) {
      const n = Math.floor(w.random() * nav.points.length)
      if (nav.links[n].length) goal = n
    }
    this.go(goal, w.time)
  }

  /** The nearest place where the rival cannot see the bot. */
  private findCover(w: BotWorld): number {
    const nav = getNav(this.map)
    const me = this.me.state
    const foe = this.target!.state
    let best = -1
    let least = Infinity
    for (let i = 0; i < 14; i++) {
      const a = w.random() * Math.PI * 2
      const r = 1.5 + w.random() * 6
      const n = nearest(nav, me.x + Math.cos(a) * r, me.y, me.z + Math.sin(a) * r)
      if (n < 0) continue
      const p = nav.points[n]
      const d = Math.hypot(p.x - me.x, p.z - me.z) + Math.abs(p.y - me.y) * 2
      if (d >= least || clearLine(foe.x, foe.y + eyeHeight(foe.crouched), foe.z, p.x, p.y + CHEST, p.z, this.map)) continue
      best = n
      least = d
    }
    return best
  }

  /** Advances along the path, cutting corners when the straight line is walkable. */
  private follow(): void {
    const { points } = getNav(this.map)
    const me = this.me.state
    while (this.path.length) {
      const p = points[this.path[0]]
      if (Math.hypot(p.x - me.x, p.z - me.z) > 0.35) break
      this.path.shift()
    }
    if (!this.path.length) { this.steer = null; return }
    this.steer = points[this.path[0]]
    for (const ahead of [7, 4, 2]) {
      const n = this.path[ahead]
      if (n === undefined || !clearWalk(me, points[n], this.map)) continue
      this.path.splice(0, ahead)
      this.steer = points[n]
      break
    }
  }

  private checkStuck(w: BotWorld, moving: boolean): void {
    const { x, z } = this.me.state
    const moved = Math.hypot(x - this.lastX, z - this.lastZ)
    this.lastX = x
    this.lastZ = z
    this.stuck = moving && this.path.length && moved < 0.12 ? this.stuck + 1 : 0
    if (this.stuck < 6) return
    this.stuck = 0
    this.hiding = false
    this.jump = true
    this.path = []
    this.goal = -1
    this.wander(w)
  }
}

function gauss(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
}
