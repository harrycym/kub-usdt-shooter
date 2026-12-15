// Bend the shared character rig at the hips and knees, keeping the feet on the floor.
// Usage: restore before the animation mixer and apply after it. Process: two-link leg IK in avatar space.
import { Quaternion, Vector3, type Object3D } from 'three'
import { PLAYER } from '@killpot/shared'

const axis = new Vector3(1, 0, 0)
const hip = new Vector3()
const rotation = new Quaternion()
const basis = new Quaternion()

function leg(body: Object3D, side: string) {
  const thigh = body.getObjectByName('thigh_' + side)
  const calf = body.getObjectByName('calf_' + side)
  const foot = body.getObjectByName('foot_' + side)
  if (!thigh || !calf || !foot) return null
  return { thigh, calf, foot, rest: foot.getWorldQuaternion(new Quaternion()) }
}

/** Set a bone relative to the avatar, independent of the parent's animated pitch. */
function orient(bone: Object3D, target: Quaternion) {
  bone.parent!.getWorldQuaternion(bone.quaternion).invert().multiply(basis).multiply(target)
}

export function crouchPose(body: Object3D, root: Object3D) {
  const spine = body.getObjectByName('spine_01')
  const left = leg(body, 'l')
  const right = leg(body, 'r')
  if (!left || !right || !spine) return null
  const bones = [spine, left.thigh, left.calf, left.foot, right.thigh, right.calf, right.foot]
    .map(bone => ({ bone, original: new Quaternion() }))
  const position = new Vector3()
  let applied = false
  let phase = 0

  function step(limb: NonNullable<ReturnType<typeof leg>>, side: number, speed: number) {
    const { thigh, calf, foot, rest } = limb
    root.worldToLocal(thigh.getWorldPosition(hip))
    const stride = Math.min(1, speed / 2.5) * side
    const down = hip.y - 0.085 - Math.max(0, Math.sin(phase) * stride) * 0.055
    const forward = 0.04 + 0.08 * side + Math.cos(phase) * stride * 0.15 - hip.z
    const a = calf.position.length() * body.scale.y
    const b = foot.position.length() * body.scale.y
    const d = Math.max(0.01, Math.hypot(down, forward))
    const angle = Math.PI - Math.atan2(forward, down)
    const bend = (x: number, y: number) => Math.acos(Math.max(-1, Math.min(1, (d*d + x*x - y*y) / (2*d*x))))
    orient(thigh, rotation.setFromAxisAngle(axis, angle - bend(a, b)))
    orient(calf, rotation.setFromAxisAngle(axis, angle + bend(b, a)))
    orient(foot, rest)
  }

  return {
    restore() {
      if (!applied) return
      for (const { bone, original } of bones) bone.quaternion.copy(original)
      body.position.copy(position)
      applied = false
    },
    apply(dt: number, speed: number) {
      for (const { bone, original } of bones) original.copy(bone.quaternion)
      position.copy(body.position)
      applied = true
      root.getWorldQuaternion(basis)
      body.position.y -= PLAYER.crouchDrop
      body.position.z -= 0.12
      spine.rotateX(0.21)
      phase += dt * speed * 5
      step(left, 1, speed)
      step(right, -1, speed)
    },
  }
}
