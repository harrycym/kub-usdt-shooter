// Every number worth tuning by playing.

export const SEATS = 8
/** The room runs at 30 steps per second. */
export const TICK_RATE = 30
/** Movement is computed in smaller steps, the same on both sides. */
export const STEP_RATE = 60
export const STEP = 1 / STEP_RATE
/** Most messages per second a client may send. This is what keeps us inside the free plan. */
export const SEND_RATE = 20

export const PLAYER = {
  radius: 0.4,
  height: 1.8,
  eyes: 1.6,
  crouchDrop: 0.56,
  crouchSpeed: 0.5,
  stepUp: 0.35,
  jump: 1.1,
  gravity: 20,
  walk: 5,
  run: 7,
  knifeSprint: 1.15,
  /** How fast the speed reaches what the keys ask for. Higher is sharper. */
  groundGrip: 14,
  airGrip: 2.5,
  health: 100,
} as const

export const eyeHeight = (crouched: boolean) => PLAYER.eyes - (crouched ? PLAYER.crouchDrop : 0)

/** Free loadouts. A skin can change a model, never its gameplay. */
const arc = {
  name: 'Arc', legDamage: 16, damage: 20, headDamage: 44, shotsPerSecond: 8,
  magazine: 30, reload: 1.5, range: 60, firingSpeedPct: 100,
} as const
const lancer = {
  name: 'Lancer', legDamage: 29, damage: 36, headDamage: 66, shotsPerSecond: 4,
  magazine: 16, reload: 2, range: 60, firingSpeedPct: 85,
} as const
const knife = {
  legDamage: 32, damage: 40, headDamage: 48, shotsPerSecond: 2,
  magazine: 1, reload: 0, range: 2.1, firingSpeedPct: 100,
} as const

export const WEAPONS = {
  gun: arc,
  rifle_c: lancer,
  arx160: { ...arc, name: 'ARX-160' },
  scifi2: { ...lancer, name: 'Sci-Fi No.2' },
  scifi_rifle: {
    name: 'Sci-Fi Rifle', legDamage: 11, damage: 14, headDamage: 24, shotsPerSecond: 12,
    magazine: 36, reload: 1.8, range: 60, firingSpeedPct: 90,
  },
  pulse: { ...knife, name: 'Karambit' },
  blade: { ...knife, name: 'Sci-Fi Blade' },
} as const
export type WeaponId = keyof typeof WEAPONS
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[]
export const isWeaponId = (id: unknown): id is WeaponId => WEAPON_IDS.some(value => value === id)
export const isKnife = (id: unknown): id is 'pulse' | 'blade' => id === 'pulse' || id === 'blade'

/** A player always joins with a primary. Both knife models use the same renewable charge. */
export function weaponId(value: unknown) {
  return isWeaponId(value) && !isKnife(value) ? value : 'gun'
}
/** Default for the standalone LOOK preview and clients without a selection. */
export const GUN = WEAPONS.gun

export const MATCH = {
  seconds: 180,
  /** Time to see the results before the next one starts by itself. */
  breakSeconds: 10,
  respawn: 2,
  protection: 1.5,
  /** Chips on entry. They have no value. */
  chips: 20,
} as const

export const NET = {
  /** Rivals are drawn this far in the past, to always have two positions to blend. */
  blendSeconds: 0.1,
  /** How far back the server goes to judge a shot. It keeps one second of positions. */
  historySeconds: 1,
} as const

export const CHARACTERS = ['human', 'robot', 'fox', 'alien', 'valkyrie'] as const
export type CharacterId = (typeof CHARACTERS)[number]

function stats(health: number, speedPct: number) {
  return { health, speedPct, walk: PLAYER.walk * speedPct / 100, run: PLAYER.run * speedPct / 100 }
}

/** All three builds are free. Collision, jumping and equipment are shared. */
export const PROFILES = {
  light: stats(90, 110),
  balanced: stats(PLAYER.health, 100),
  heavy: stats(110, 90),
} as const
export type ProfileId = keyof typeof PROFILES

export const CHARACTER_PROFILE = {
  human: 'balanced', robot: 'heavy', fox: 'light', alien: 'light', valkyrie: 'balanced',
} as const satisfies Record<CharacterId, ProfileId>

export function profileFor(character: CharacterId) {
  return PROFILES[CHARACTER_PROFILE[character]]
}

/** One light color per seat, easy to tell apart from far away. Amber belongs to the pot. */
export const COLORS = [0x35d6ff, 0xff3b5c, 0x7dff4a, 0xd65cff, 0x3d7bff, 0xff7ad9, 0x2dffc0, 0xf4f7ff] as const
