// One step of a player: movement and gun. The server runs it to decide, and the client to not wait for the server.
import { BUMPERS, FOUNDRY, GATE } from './arena.ts'
import { blocked, moveBody, type Body } from './physics.ts'
import { PLAYER, WEAPONS, profileFor, type CharacterId, type WeaponId } from './settings.ts'

export const KEY = { jump: 1, run: 2, fire: 4, reload: 8, crouch: 16 } as const
export const KEY_MASK = Object.values(KEY).reduce<number>((all, key) => all | key, 0)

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
  crouched: boolean
  /** Seconds until the next shot. */
  cooldown: number
  ammo: number
  /** Seconds left of reload, or 0. */
  reload: number
}

export const newPlayerState = (character: CharacterId = 'human', weapon: WeaponId = 'gun'): PlayerState => ({
  character, weapon,
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: true, yaw: 0, pitch: 0, running: false, crouched: false,
  cooldown: 0, ammo: WEAPONS[weapon].magazine, reload: 0,
})

/** The stars are optional launch pads. Walking onto one never takes control away. */
export function onStar(p: Body): boolean {
  if (!p.ground) return false
  if (Math.abs(p.y - 2.4) < 0.01) return p.x * p.x + p.z * p.z < 1.6 ** 2
  if (Math.abs(p.y - 1) > 0.01) return false
  return BUMPERS.some(a => (p.x - a.x) ** 2 + (p.z - a.z) ** 2 < 1.55 ** 2)
}

const STAR_SPEED = Math.sqrt(2 * PLAYER.gravity * 3.65)
const JUMP_SPEED = Math.sqrt(2 * PLAYER.gravity * PLAYER.jump)
export const MAX_PITCH = 1.54

/** What happened in the step, for whoever has to draw it or judge it. */
export interface StepResult { fired: boolean; reloadStarted: boolean; jumped: boolean; warped?: boolean; boosted?: boolean }

export function stepPlayer(p: PlayerState, c: Command, dt: number, map = FOUNDRY): StepResult {
  const out: StepResult = { fired: false, reloadStarted: false, jumped: false }
  p.yaw = c.yaw
  p.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, c.pitch))

  const weapon = WEAPONS[p.weapon]
  // Carry fractional steps only while firing. Arc's 7.5-step interval alternates 8 and 7.
  const remaining = p.cooldown > 0 ? p.cooldown - dt : 0
  p.cooldown = remaining > 1e-6 ? remaining : 0
  if (p.weapon === 'pulse') {
    // The charge is a view of the shared action timer. No separate ammo pool or reload.
    if (c.keys & KEY.fire && p.cooldown === 0) {
      p.cooldown = 1 / weapon.shotsPerSecond + remaining
      out.fired = true
    }
    p.ammo = p.cooldown === 0 ? 1 : 0
  } else if (p.reload > 0) {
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
  // Only stand up if the full body fits. Both simulations check the same solids.
  p.crouched = !!(c.keys & KEY.crouch) || (p.crouched && blocked(p.x, p.y, p.z, map))
  p.running = !p.crouched && (c.keys & KEY.run) !== 0 && forward > 0.3
  const profile = profileFor(p.character)
  const mobility = p.cooldown > 0 ? weapon.firingSpeedPct / 100 : 1
  const pace = p.crouched ? profile.walk * PLAYER.crouchSpeed : p.running ? profile.run : profile.walk
  const speed = pace * mobility * (p.running && p.weapon === 'pulse' ? PLAYER.knifeSprint : 1)
  const sin = Math.sin(p.yaw)
  const cos = Math.cos(p.yaw)
  const wx = (right * cos - forward * sin) * speed
  const wz = (-right * sin - forward * cos) * speed
  const k = Math.min(1, (p.ground ? PLAYER.groundGrip : PLAYER.airGrip) * dt)
  p.vx += (wx - p.vx) * k
  p.vz += (wz - p.vz) * k
  if (size === 0 && p.ground && Math.hypot(p.vx, p.vz) < 0.05) p.vx = p.vz = 0

  if (p.ground && c.keys & KEY.jump) {
    if (map.id === 'tilt' && onStar(p)) out.boosted = true
    p.vy = out.boosted ? STAR_SPEED : JUMP_SPEED
    p.ground = false
    out.jumped = true
  }
  p.vy -= PLAYER.gravity * dt
  moveBody(p, dt, map)
  if (map.id === 'tilt' && Math.abs(p.x) >= GATE.edge && Math.abs(p.z) < GATE.halfWidth && p.vx * p.x > 0) {
    p.x = -Math.sign(p.x) * GATE.exit
    out.warped = true
  }

  return out
}

/** Unit vector of where a yaw and a pitch look. */
export function direction(yaw: number, pitch: number): [number, number, number] {
  const c = Math.cos(pitch)
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]
}

/** Same spread for a given shot on the predicted client and the room. No extra network state. */
export function shotDirection(p: PlayerState): [number, number, number] {
  const { yaw, pitch, weapon, ammo, crouched } = p
  // A steady crouch and the opening shot retain the exact center of the reticle.
  if (weapon === 'pulse' || crouched || ammo === WEAPONS[weapon].magazine - 1) return direction(yaw, pitch)
  const angle = ammo * 2.399963229728653
  const spread = weapon === 'gun' ? 0.008 : 0.005
  return direction(yaw + Math.cos(angle) * spread, pitch + Math.sin(angle) * spread)
}
