// My own player, moved at once and corrected with what the room says.
import { FOUNDRY, SEND_RATE, STEP, STEP_RATE, newPlayerState, stepPlayer, type CharacterId, type Command, type OwnState, type PlayerState, type StepResult, type WeaponId } from '@killpot/shared'

/** Commands per message. 60 steps per second in groups of 3 are 20 messages per second. */
const GROUP = Math.ceil(STEP_RATE / SEND_RATE)
/** Standing still, it sends less often: the free plan counts messages. */
const IDLE_GROUP = 12
const SNAP = 2

type Packed = [number, number, number, number, number]

export class Predictor {
  map = FOUNDRY
  readonly state: PlayerState = newPlayerState()
  /** Where the eyes are drawn: between two steps, and with the corrections spread over some frames. */
  readonly at = { x: 0, y: 0, z: 0 }
  private before = { x: 0, y: 0, z: 0 }
  private slip = { x: 0, y: 0, z: 0 }
  private pending: { n: number; c: Command }[] = []
  private unsent: Packed[] = []
  private quiet = true
  private last = ''
  private next = 1
  private owed = 0

  restart(): void {
    this.pending = []
    this.unsent = []
    this.next = 1
    this.owed = 0
  }

  /** Puts the player somewhere else, without sliding there. */
  place(x: number, y: number, z: number, character: CharacterId = 'human', weapon: WeaponId = 'gun'): void {
    Object.assign(this.state, newPlayerState(character, weapon), { x, y, z })
    this.pending = []
    this.unsent = []
    this.before = { x, y, z }
    this.slip = { x: 0, y: 0, z: 0 }
    Object.assign(this.at, this.before)
  }

  /** Runs the steps this frame needs. `onStep` hears what happened in each one. */
  advance(dt: number, read: () => Command, frozen: boolean, onStep: (r: StepResult) => void): void {
    this.owed = Math.min(0.25, this.owed + dt)
    while (this.owed >= STEP) {
      this.owed -= STEP
      // Commands queued while dead or on the scoreboard can arrive after a
      // respawn on a slow link. Never replay those buttons in the new life.
      const c = frozen ? { keys: 0, right: 0, forward: 0, yaw: this.state.yaw, pitch: this.state.pitch } : read()
      const { x, y, z } = this.state
      this.before = { x, y, z }
      this.pending.push({ n: this.next++, c })
      if (this.pending.length > STEP_RATE * 2) this.pending.shift()
      const packed: Packed = [c.keys, c.right, c.forward, c.yaw, c.pitch]
      const text = packed.join()
      this.quiet = (this.unsent.length === 0 || this.quiet) && text === this.last && !c.keys && !c.right && !c.forward
      this.last = text
      this.unsent.push(packed)
      if (!frozen) {
        const result = stepPlayer(this.state, c, STEP, this.map)
        if (result.warped) {
          this.before.x = this.state.x
          this.slip = { x: 0, y: 0, z: 0 }
        }
        onStep(result)
      }
    }
    const k = this.owed / STEP
    const fade = Math.exp(-dt * 12)
    for (const i of ['x', 'y', 'z'] as const) {
      this.slip[i] *= fade
      this.at[i] = this.before[i] + (this.state[i] - this.before[i]) * k + this.slip[i]
    }
  }

  /** The steps to send now, or null to wait. */
  take(): { s: number; c: Packed[] } | null {
    if (this.unsent.length < (this.quiet ? IDLE_GROUP : GROUP)) return null
    const c = this.unsent
    this.unsent = []
    return { s: this.next - c.length, c }
  }

  /** The room says where I was at step `ack`: start from there and repeat what it has not seen yet. */
  correct(ack: number, own: OwnState, frozen: boolean, crouched = false): void {
    const s = this.state
    const old = { x: s.x, y: s.y, z: s.z }
    while (this.pending.length && this.pending[0].n <= ack) this.pending.shift()
    ;[s.x, s.y, s.z, s.vx, s.vy, s.vz] = own
    s.ground = own[6] === 1
    s.crouched = crouched
    ;[, , , , , , , s.cooldown, s.ammo, s.reload] = own
    if (!frozen) for (const { c } of this.pending) stepPlayer(s, c, STEP, this.map)
    const dx = old.x - s.x
    const dy = old.y - s.y
    const dz = old.z - s.z
    const far = Math.hypot(dx, dy, dz)
    if (far < 1e-4) return
    this.before.x -= dx
    this.before.y -= dy
    this.before.z -= dz
    if (far > SNAP) this.slip = { x: 0, y: 0, z: 0 }
    else {
      this.slip.x += dx
      this.slip.y += dy
      this.slip.z += dz
    }
  }
}
