import {
  ARMOR_MAX, BOSS_NAME, BOSS_POINTS, CLEAR_POINTS, HEAL, KILL_POINTS, PLATE, POWER, SIPHON, TICK_RATE,
  SHOCK_SECONDS, hasBoss, inShock, price, profileFor, waveGoal, type CharacterId, type EnemyKind, type EnemyStatus, type Shock,
  type SurvivalCommand, type SurvivalState, type Survivor, type WeaponId,
} from '@killpot/shared'
import type { Player } from './room.ts'

interface Encounter {
  kind: EnemyKind
  name: string
  character: CharacterId
  weapon: WeaponId
  hp: number
}
interface Arena {
  enemy(plan: Encounter): Player
  remove(p: Player): void
  deploy(p: Player): void
  strike(boss: Player, victim: Player, damage: number): void
  prepareWave(retry: boolean): void
}

function encounter(wave: number, index: number, goal: number, size: number): Encounter {
  if (hasBoss(wave) && index === goal) {
    return { kind: 'boss', name: BOSS_NAME, character: 'robot', weapon: 'rifle_c', hp: (480 + 80 * wave) * size }
  }
  const bonus = 10 * (wave - 1)
  if (wave >= 2 && index % 4 === 0) {
    return { kind: 'heavy', name: 'Bastion', character: 'robot', weapon: 'rifle_c', hp: 155 + 2 * bonus }
  }
  if (index % 2 === 0) return { kind: 'guard', name: 'Guard', character: 'human', weapon: 'gun', hp: 100 + bonus }
  return { kind: 'scout', name: 'Scout', character: 'alien', weapon: 'gun', hp: 72 + bonus }
}

function recruit(p: Player): Survivor {
  return {
    id: p.id, hp: p.health, maxHp: profileFor(p.character).health, armor: 0, points: 0,
    power: 0, siphon: 0, ready: false, revision: 0,
  }
}

/** Only the room owns this state. Commands carry no prices, damage or balances. */
export class Survival {
  private run = 1
  private phase: SurvivalState['phase'] = 'camp'
  private wave = 0
  private size = 0
  private goal = 0
  private kills = 0
  private total = 0
  private nextSpawn = 0
  private deadline = 0
  private shock?: Shock
  private nextShock = 0
  private target = 0
  private sent = ''
  private team = new Map<Player, Survivor>()
  private enemies = new Map<Player, EnemyStatus>()

  get fighting(): boolean { return this.phase === 'wave' }

  join(p: Player): void {
    this.team.set(p, recruit(p))
    // Joining mid-wave cannot supply an endless stream of fresh lives.
    if (this.fighting || this.phase === 'over') p.health = 0
    else p.alive = true
  }

  leave(p: Player): void { this.team.delete(p) }

  state(tick: number): SurvivalState {
    return {
      run: this.run, phase: this.phase, wave: this.wave, goal: this.goal, kills: this.kills, total: this.total,
      seconds: this.deadline ? Math.max(0, Math.ceil((this.deadline - tick) / TICK_RATE)) : 0,
      shock: this.shock, team: Array.from(this.team, ([p, s]) => ({ ...s, hp: p.health })),
      enemies: Array.from(this.enemies, ([p, e]) => ({ ...e, hp: p.health })),
    }
  }

  change(tick: number): SurvivalState | undefined {
    const state = this.state(tick)
    const key = JSON.stringify(state)
    if (this.sent === key) return
    this.sent = key
    return state
  }

  command(p: Player, m: SurvivalCommand, tick: number): void {
    const s = this.team.get(p)
    if (!s || this.fighting || m.run !== this.run || m.wave !== this.wave || m.revision !== s.revision) return
    if (m.action === 'ready' || m.action === 'cancel') {
      s.ready = m.action === 'ready'
      if (s.ready && !this.deadline && this.team.size > 1) this.deadline = tick + 20 * TICK_RATE
      if (![...this.team.values()].some(member => member.ready)) this.deadline = 0
    } else {
      if (this.phase !== 'shop' || s.ready || !p.alive) return
      const cost = price(m.action, { ...s, hp: p.health })
      if (cost === null || cost > s.points) return
      switch (m.action) {
        case 'power': s.power++; break
        case 'heal': p.health = Math.min(s.maxHp, p.health + HEAL); break
        case 'armor': s.armor = Math.min(ARMOR_MAX, s.armor + PLATE); break
        case 'siphon': s.siphon++; break
      }
      s.points -= cost
    }
    s.revision++
    p.lastActive = tick / TICK_RATE
  }

  cooldown(p: Player): number {
    const e = this.enemies.get(p)!
    const boss = e.kind === 'boss'
    if (boss) return p.health <= e.maxHp / 2 ? 0.27 : 0.44
    return Math.max(0.26, 0.58 - 0.025 * this.wave) + (e.kind === 'heavy' ? 0.15 : 0)
  }

  damage(by: Player, victim: Player, base: number): number {
    const foe = this.enemies.get(victim)
    if (foe) {
      const power = this.team.get(by)!.power
      const scaled = Math.round(base * (100 + POWER * power) / 100)
      return victim.health === foe.maxHp ? Math.min(foe.maxHp - 1, scaled) : scaled
    }
    const extra = this.enemies.get(by)!.kind === 'boss' ? 0.09 : 0
    const incoming = Math.round(base * (Math.min(0.55, 0.12 + this.wave * 0.025) + extra))
    return this.absorb(victim, incoming)
  }

  private absorb(victim: Player, incoming: number): number {
    const s = this.team.get(victim)!
    const absorbed = Math.min(s.armor, incoming)
    s.armor -= absorbed
    return incoming - absorbed
  }

  private warden(tick: number, arena: Arena): void {
    const alive = [...this.team.keys()].filter(p => p.alive)
    const boss = [...this.enemies].find(([p, e]) => p.alive && e.kind === 'boss')?.[0]
    if (!boss || !alive.length) {
      this.shock = undefined
      return
    }
    if (this.shock) {
      if (tick < this.shock.at) return
      for (const p of alive) {
        if (!p.state.ground || !inShock(p.state, this.shock) || tick < p.protectedUntil * TICK_RATE) continue
        arena.strike(boss, p, this.absorb(p, Math.min(40, 18 + 2 * this.wave)))
      }
      this.shock = undefined
      this.nextShock = tick + (boss.health <= this.enemies.get(boss)!.maxHp / 2 ? 1 : 3) * TICK_RATE
    } else if (tick >= this.nextShock) {
      const { x, y, z } = alive[this.target++ % alive.length].state
      this.shock = { x, y, z, at: tick + SHOCK_SECONDS * TICK_RATE }
    }
  }

  defeated(by: Player, victim: Player): void {
    const enemy = this.enemies.get(victim)
    if (!enemy) return
    this.kills++
    this.total++
    for (const [p, s] of this.team) {
      s.points += enemy.kind === 'boss' ? BOSS_POINTS : KILL_POINTS
      if (p === by) p.health = Math.min(s.maxHp, p.health + SIPHON * s.siphon)
    }
  }

  private begin(tick: number, arena: Arena): void {
    const retry = this.phase === 'over'
    arena.prepareWave(retry)
    if (retry) {
      this.run++
      this.wave = this.total = 0
    }
    this.wave++
    this.kills = this.deadline = 0
    this.size = this.team.size
    this.goal = waveGoal(this.wave, this.size)
    this.phase = 'wave'
    this.nextSpawn = tick
    for (const [p, s] of this.team) {
      const health = p.health
      if (retry) {
        Object.assign(s, recruit(p))
        p.kills = p.deaths = 0
      }
      s.ready = false
      arena.deploy(p)
      if (!retry) p.health = health
    }
  }

  /** Run once after all accepted inputs for the tick. */
  advance(tick: number, arena: Arena): void {
    if (!this.team.size) return
    if (!this.fighting) {
      const members = [...this.team.values()]
      if (!members.some(s => s.ready)) this.deadline = 0
      if (!members.every(s => s.ready) && (!this.deadline || tick < this.deadline)) return
      this.begin(tick, arena)
    }
    if (hasBoss(this.wave) && this.kills >= this.goal - 1) this.warden(tick, arena)
    const wiped = ![...this.team.keys()].some(p => p.alive)
    for (const [p] of this.enemies) {
      if (p.alive && !wiped) continue
      arena.remove(p)
      this.enemies.delete(p)
    }
    if (wiped) {
      this.phase = 'over'
      return
    }
    if (this.kills === this.goal) {
      this.phase = 'shop'
      for (const [p, s] of this.team) {
        if (!p.alive) {
          p.alive = true
          p.health = Math.ceil(s.maxHp / 2)
        }
        s.points += CLEAR_POINTS
      }
      return
    }

    const index = this.kills + this.enemies.size + 1
    const limit = Math.min(5, 1 + this.size + Math.floor(this.wave / 3))
    if (index > this.goal || this.enemies.size >= limit || tick < this.nextSpawn) return
    const plan = encounter(this.wave, index, this.goal, this.size)
    if (plan.kind === 'boss' && this.enemies.size) return
    const p = arena.enemy(plan)
    if (plan.kind === 'boss') {
      this.target = 0
      this.nextShock = tick + Math.round(0.4 * TICK_RATE)
    }
    p.health = plan.hp
    p.protectedUntil = 0
    this.enemies.set(p, { id: p.id, kind: plan.kind, hp: plan.hp, maxHp: plan.hp })
    this.nextSpawn = tick + Math.round(TICK_RATE * Math.max(0.45, 1.25 - this.wave * 0.08))
  }
}
