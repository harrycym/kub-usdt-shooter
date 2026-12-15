/** One private run. Points and upgrades expire when the squad starts over. */
export const BOSS_INTERVAL = 3
export const SQUAD_LIMIT = 3
export const BOSS_NAME = 'Warden'
export const SURVIVAL_ROOM = /^survival-[a-f0-9]{24}$/i
export const waveGoal = (wave: number, size: number) => Math.min(24, 3 + wave + (size - 1) * 2)
export const hasBoss = (wave: number) => wave > 0 && wave % BOSS_INTERVAL === 0
export const nextBoss = (wave: number) => Math.ceil(wave / BOSS_INTERVAL) * BOSS_INTERVAL

/** A fixed landing zone, telegraphed in room ticks. Move out or jump at impact. */
export interface Shock {
  x: number
  y: number
  z: number
  at: number
}
export const SHOCK_RADIUS = 4.5
export const SHOCK_SECONDS = 2
export function inShock(p: { x: number; y: number; z: number }, shock: Shock): boolean {
  return Math.hypot(p.x - shock.x, p.z - shock.z) <= SHOCK_RADIUS && Math.abs(p.y - shock.y) < 1.8
}

export type EnemyKind = 'scout' | 'guard' | 'heavy' | 'boss'
export interface EnemyStatus {
  id: number
  kind: EnemyKind
  hp: number
  maxHp: number
}
export interface Survivor {
  id: number
  hp: number
  maxHp: number
  armor: number
  points: number
  power: number
  siphon: number
  ready: boolean
  revision: number
}
export interface SurvivalState {
  run: number
  phase: 'camp' | 'wave' | 'shop' | 'over'
  /** Zero in camp. In the shop this is the wave just completed. */
  wave: number
  goal: number
  kills: number
  total: number
  seconds: number
  team: Survivor[]
  enemies: EnemyStatus[]
  shock?: Shock
}
export type SurvivalCommand = {
  t: 'survival'
  run: number
  wave: number
  revision: number
  action: 'ready' | 'cancel' | Upgrade
}

export const UPGRADES = ['power', 'heal', 'armor', 'siphon'] as const
export type Upgrade = typeof UPGRADES[number]
export const ARMOR_MAX = 100
export const HEAL = 45
export const PLATE = 40
export const POWER = 15
export const SIPHON = 3
export const POWER_MAX = 8
export const SIPHON_MAX = 4
export const CLEAR_POINTS = 40
export const KILL_POINTS = 20
export const BOSS_POINTS = 80

/** Both shop display and server use these prices. Null means already full. */
export function price(item: Upgrade, s: Survivor): number | null {
  switch (item) {
    case 'power': return s.power < POWER_MAX ? 80 + 40 * s.power : null
    case 'heal': return s.hp < s.maxHp ? 35 : null
    case 'armor': return s.armor < ARMOR_MAX ? 40 : null
    case 'siphon': return s.siphon < SIPHON_MAX ? 100 + 60 * s.siphon : null
    default: return null
  }
}
