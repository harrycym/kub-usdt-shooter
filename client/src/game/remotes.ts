// Everyone else, drawn a little in the past so there are always two positions to blend.
import { Vector3, type Scene } from 'three'
import { FLAG, TICK_RATE, rayPlayer, type PlayerInfo, type Pose } from '@killpot/shared'
import type { Look } from '../look/index.ts'
import { Avatar, modelName } from './avatars.ts'

const KEEP = 40
const STEP_METERS = 2.3
const STEPS_HEARD = 14

export interface Remote {
  info: PlayerInfo
  avatar: Avatar | null
  past: { k: number; pose: Pose }[]
  x: number; y: number; z: number
  yaw: number; pitch: number
  speed: number
  walked: number
  alive: boolean
  protected: boolean
  crouched: boolean
}

const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k
const point = new Vector3()

export class Remotes {
  readonly all = new Map<number, Remote>()
  private readonly scene: Scene
  private readonly look: Look

  constructor(scene: Scene, look: Look) {
    this.scene = scene
    this.look = look
  }

  add(info: PlayerInfo): void {
    const r = this.all.get(info.id)
    if (r) {
      if (r.info.character !== info.character) this.drop(r)
      else if (r.info.skin !== info.skin || r.info.weapon !== info.weapon) r.avatar?.refreshWeapon(info)
      r.info = info
      return
    }
    this.all.set(info.id, {
      info, avatar: null, past: [], x: 0, y: 0, z: 0, yaw: 0, pitch: 0, speed: 0, walked: 0, alive: false, protected: false, crouched: false,
    })
  }

  remove(id: number): void {
    const r = this.all.get(id)
    if (r) this.drop(r)
    this.all.delete(id)
  }

  clear(): void { for (const id of [...this.all.keys()]) this.remove(id) }

  /** A model finished loading: whoever was a dummy becomes a character. */
  refresh(): void {
    for (const r of this.all.values()) {
      if (!r.avatar) continue
      if (r.avatar.model !== modelName(r.info.character)) this.drop(r)
      else r.avatar.refreshWeapon()
    }
  }

  /** Forgets where they were, so they do not slide from where they died to where they respawn. */
  spawned(id: number): void {
    const r = this.all.get(id)
    if (r) r.past = []
  }

  push(k: number, poses: Pose[]): void {
    for (const pose of poses) {
      const r = this.all.get(pose[0])
      if (!r) continue
      r.past.push({ k, pose })
      if (r.past.length > KEEP) r.past.shift()
    }
  }

  /** Dies: the body stays where it is and turns into particles. */
  die(id: number): void {
    const r = this.all.get(id)
    if (!r?.avatar) return
    const { root, color } = r.avatar
    root.visible = true
    r.avatar = null
    r.alive = false
    r.past = []
    this.look.audio.play('death', root.position)
    this.look.fx.dissolve(root, color).catch(() => {}).finally(() => root.removeFromParent())
  }

  update(dt: number, view: number, ears: Vector3): void {
    for (const r of this.all.values()) {
      const { past } = r
      if (!past.length) continue
      let i = past.length - 1
      while (i > 0 && past[i].k > view) i--
      const a = past[i]
      const b = past[i + 1] ?? a
      const warp = Math.abs(b.pose[1] - a.pose[1]) > 25
      const k = b === a || warp ? 0 : Math.max(0, Math.min(1, (view - a.k) / (b.k - a.k)))
      const [x0, z0] = [r.x, r.z]
      r.x = a.pose[1] + (b.pose[1] - a.pose[1]) * k
      r.y = a.pose[2] + (b.pose[2] - a.pose[2]) * k
      r.z = a.pose[3] + (b.pose[3] - a.pose[3]) * k
      r.yaw = turn(a.pose[4], b.pose[4], k)
      r.pitch = a.pose[5] + (b.pose[5] - a.pose[5]) * k
      const flags = a.pose[6]
      const alive = (flags & FLAG.alive) !== 0
      r.crouched = !!(flags & FLAG.crouched)
      r.protected = (flags & FLAG.protected) !== 0
      if (alive && !r.avatar) {
        r.avatar = new Avatar(r.info)
        this.scene.add(r.avatar.root)
        r.speed = 0
      } else if (!alive && r.avatar) this.drop(r)
      else if (alive && b !== a && !warp) {
        const s = (Math.hypot(b.pose[1] - a.pose[1], b.pose[3] - a.pose[3]) * TICK_RATE) / (b.k - a.k)
        r.speed += (s - r.speed) * Math.min(1, dt * 15)
      }
      r.alive = alive
      if (!r.avatar) continue
      r.avatar.update(dt, r.x, r.y, r.z, r.yaw, r.pitch, r.speed, r.crouched)
      // Blinks while nobody can hurt them.
      r.avatar.root.visible = !r.protected || Math.floor(view / 3) % 2 === 0
      if (flags & FLAG.ground) r.walked += Math.min(1, Math.hypot(r.x - x0, r.z - z0))
      if (r.walked > STEP_METERS) {
        r.walked = 0
        if (point.set(r.x, r.y, r.z).distanceTo(ears) < STEPS_HEARD) this.look.audio.play('step', point)
      }
    }
  }

  /** The first player on a ray, as they are drawn right now. */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, botsOnly = false): { remote: Remote; distance: number } | null {
    let best: { remote: Remote; distance: number } | null = null
    for (const remote of this.all.values()) {
      if (!remote.alive || (botsOnly && !remote.info.bot)) continue
      const h = rayPlayer(ox, oy, oz, dx, dy, dz, remote.x, remote.y, remote.z, remote.crouched)
      if (h && h.distance < (best?.distance ?? reach)) best = { remote, distance: h.distance }
    }
    return best
  }

  private drop(r: Remote): void {
    r.avatar?.root.removeFromParent()
    r.avatar = null
  }
}
