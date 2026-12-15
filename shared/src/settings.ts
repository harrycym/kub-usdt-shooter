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
  stepUp: 0.35,
  jump: 1.1,
  gravity: 20,
  walk: 5,
  run: 7,
  /** How fast the speed reaches what the keys ask for. Higher is sharper. */
  groundGrip: 14,
  airGrip: 2.5,
  health: 100,
} as const

export const GUN = {
  damage: 20,
  headDamage: 40,
  shotsPerSecond: 8,
  magazine: 30,
  reload: 1.5,
  range: 60,
} as const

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

/** One light color per seat, easy to tell apart from far away. Amber belongs to the pot. */
export const COLORS = [0x35d6ff, 0xff3b5c, 0x7dff4a, 0xd65cff, 0x3d7bff, 0xff7ad9, 0x2dffc0, 0xf4f7ff] as const
