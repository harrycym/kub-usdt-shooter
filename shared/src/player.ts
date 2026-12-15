// One step of a player: movement and gun. The server runs it to decide, and the client to not wait for the server.
import { moveBody, type Body } from './physics.ts'
import { PLAYER, WEAPONS, profileFor, type CharacterId, type WeaponId } from './settings.ts'

export const KEY = { jump: 1, run: 2, fire: 4, reload: 8 } as const

export interface Command {
  /** Sum of KEY values. */
  keys: number
  /** Where the stick points, from -100 to 100. Right and forward are positive. */
  right: number
  forward: number
  yaw: number
  pitch: number
}

export interface PlayerState extends Body {
  character: CharacterId
  weapon: WeaponId
  yaw: number
  pitch: number
  running: boolean
  /** Seconds until the next shot. */
  cooldown: number
  ammo: number
  /** Seconds left of reload, or 0. */
  reload: number
}

export const newPlayerState = (character: CharacterId = 'human', weapon: WeaponId = 'gun'): PlayerState => ({
  character, weapon,
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: true, yaw: 0, pitch: 0, running: false,
  cooldown: 0, ammo: WEAPONS[weapon].magazine, reload: 0,
})

const JUMP_SPEED = Math.sqrt(2 * PLAYER.gravity * PLAYER.jump)
export const MAX_PITCH = 1.54

/** What happened in the step, for whoever has to draw it or judge it. */
export interface StepResult { fired: boolean; reloadStarted: boolean; jumped: boolean }

export function stepPlayer(p: PlayerState, c: Command, dt: number): StepResult {
  const out: StepResult = { fired: false, reloadStarted: false, jumped: false }
  p.yaw = c.yaw
  p.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, c.pitch))

  const weapon = WEAPONS[p.weapon]
  // Carry fractional steps only while firing. Arc's 7.5-step interval alternates 8 and 7.
  const remaining = p.cooldown > 0 ? p.cooldown - dt : 0
  p.cooldown = remaining > 1e-6 ? remaining : 0
  if (p.reload > 0) {
    p.reload -= dt
    if (p.reload < 1e-6) p.reload = 0
    if (p.reload === 0) p.ammo = weapon.magazine
  } else if (p.ammo === 0 || (c.keys & KEY.reload && p.ammo < weapon.magazine)) {
    p.reload = weapon.reload
    out.reloadStarted = true
  } else if (c.keys & KEY.fire && p.cooldown === 0) {
    p.ammo--
    p.cooldown = 1 / weapon.shotsPerSecond + remaining
    out.fired = true
  }

  let right = c.right / 100
  let forward = c.forward / 100
  const size = Math.hypot(right, forward)
  if (size > 1) { right /= size; forward /= size }
  p.running = (c.keys & KEY.run) !== 0 && forward > 0.3
  const profile = profileFor(p.character)
  const mobility = p.cooldown > 0 ? weapon.firingSpeedPct / 100 : 1
  const speed = (p.running ? profile.run : profile.walk) * mobility
  const sin = Math.sin(p.yaw)
  const cos = Math.cos(p.yaw)
  const wx = (right * cos - forward * sin) * speed
  const wz = (-right * sin - forward * cos) * speed
  const k = Math.min(1, (p.ground ? PLAYER.groundGrip : PLAYER.airGrip) * dt)
  p.vx += (wx - p.vx) * k
  p.vz += (wz - p.vz) * k
  if (size === 0 && p.ground && Math.hypot(p.vx, p.vz) < 0.05) p.vx = p.vz = 0

  if (p.ground && c.keys & KEY.jump) {
    p.vy = JUMP_SPEED
    p.ground = false
    out.jumped = true
  }
  p.vy -= PLAYER.gravity * dt
  moveBody(p, dt)

  return out
}

/** Unit vector of where a yaw and a pitch look. */
export function direction(yaw: number, pitch: number): [number, number, number] {
  const c = Math.cos(pitch)
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]
}
