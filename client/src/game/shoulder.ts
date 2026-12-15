// Place the view only. Movement, aim and hit tests always originate at the player.
import { Box3, MathUtils, Ray, Vector3, type PerspectiveCamera } from 'three'
import { FOUNDRY, type ArenaMap, raycast } from '@killpot/shared'

const clearance = (map: ArenaMap) => map.solids.map(({ min, max }) =>
  new Box3(new Vector3(...min), new Vector3(...max)).expandByScalar(0.14))
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)')

export class ShoulderCamera {
  private map = FOUNDRY
  private obstacles = clearance(FOUNDRY)
  setMap(map: ArenaMap) {
    if (map === this.map) return
    this.map = map
    this.obstacles = clearance(map)
    this.reset()
  }
  private distance = Infinity
  private elevation = NaN
  private readonly arm = new Ray()
  private readonly point = new Vector3()
  private readonly focus = new Vector3()
  private readonly sight = new Vector3()
  readonly reticle = new Vector3()
  opacity = 1
  foreground = 0

  reset(): void {
    this.distance = Infinity
    this.elevation = NaN
    this.foreground = 0
    this.reticle.set(0, 0, 0)
  }

  private blocked(distance: number): boolean {
    this.arm.at(distance, this.point)
    const s = this.sight.subVectors(this.focus, this.point)
    const length = s.length()
    s.normalize()
    return !!raycast(this.point.x, this.point.y, this.point.z, s.x, s.y, s.z, length - 0.015, this.map)
  }

  /** Keep the character centered. Project the sight instead of turning the camera towards it. */
  place(camera: PerspectiveCamera, eye: Vector3, forward: Vector3, depth: number, dt: number): boolean {
    const arm = this.arm
    const back = MathUtils.clamp(2.68 / Math.tan(MathUtils.degToRad(camera.fov / 2)), 3.6, 5.4)
    // Smooth the step between eye heights while keeping the collision origin exact.
    this.elevation = !Number.isFinite(this.elevation) || (reduced && reduced.matches)
      ? eye.y : MathUtils.damp(this.elevation, eye.y, 15, dt)
    const height = 1.22 + MathUtils.clamp(this.elevation - eye.y, -0.42, 0.42)
    arm.origin.copy(eye)
    arm.direction.set(0, height, back).applyQuaternion(camera.quaternion)
    const reach = arm.direction.length()
    arm.direction.normalize()
    let limit = reach
    for (const box of this.obstacles) {
      if (box.containsPoint(eye)) { limit = 0; break }
      if (arm.intersectBox(box, this.point)) limit = Math.min(limit, this.point.distanceTo(eye))
    }
    this.focus.copy(eye).addScaledVector(forward, depth)
    // A low lintel can hide the sight even when the boom itself fits.
    if (limit > 0 && this.blocked(limit)) {
      let lo = 0, hi = limit
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2
        if (this.blocked(mid)) hi = mid
        else lo = mid
      }
      limit = lo
    }
    if (this.distance >= limit || (reduced && reduced.matches)) this.distance = limit
    else this.distance = MathUtils.damp(this.distance, limit, 5.8, dt)
    // Fold into the eye at a wall, without a sudden cut to the foreground weapon.
    const blend = MathUtils.smoothstep(this.distance, 0.35, 1.25)
    this.foreground = 1 - MathUtils.smoothstep(this.distance, 0.3, 0.95)
    if (!blend) {
      this.reticle.set(0, 0, 0)
      return false
    }
    arm.at(this.distance * blend, camera.position)
    camera.rotateX(-Math.atan2(1.22, back + 2.55) * blend)
    camera.updateMatrixWorld()
    this.reticle.copy(this.focus).project(camera)
    this.opacity = MathUtils.smoothstep(this.distance, 0.70, 1.28)
      * (0.22 + 0.78 * MathUtils.smoothstep(depth, 0.45, 2.35))
    return true
  }
}
