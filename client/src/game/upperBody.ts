// Layer the gesture over the existing locomotion clips, including the crouched pose.
import { Quaternion, Vector3, type Object3D } from 'three'
import type { Gesture } from './gesture.ts'

const origin = new Vector3(), current = new Vector3(), target = new Vector3()
const axis = new Vector3(), pole = new Vector3(), bend = new Vector3()
const turn = new Quaternion(), parent = new Quaternion()
const vertical = new Vector3(0, 1, 0), lateral = new Vector3(1, 0, 0)

function rotate(bone: Object3D, change: Quaternion): void {
  bone.parent!.getWorldQuaternion(parent)
  bone.quaternion.premultiply(parent).premultiply(change).premultiply(parent.invert())
}

function aim(bone: Object3D, child: Object3D, toward: Vector3): void {
  bone.getWorldPosition(origin)
  child.getWorldPosition(current).sub(origin).normalize()
  axis.subVectors(toward, origin).normalize()
  rotate(bone, turn.setFromUnitVectors(current, axis))
}

function chain(body: Object3D, side: string) {
  const arm = body.getObjectByName('upperarm_' + side)
  const forearm = body.getObjectByName('lowerarm_' + side)
  const palm = body.getObjectByName('hand_' + side)
  return arm && forearm && palm ? { arm, forearm, palm } : null
}

// Each skeleton supplies its own segment lengths. Keep the elbow on the outside
// of the bend plane even when the hands pass the middle of the body.
function placeArm(root: Object3D, limb: NonNullable<ReturnType<typeof chain>>, side: number,
                  x: number, y: number, z: number): void {
  const { arm, forearm, palm } = limb
  arm.getWorldPosition(origin)
  const a = forearm.getWorldPosition(current).distanceTo(origin)
  const b = palm.getWorldPosition(target).distanceTo(current)
  if (a < 0.001 || b < 0.001) return
  root.worldToLocal(current.copy(origin))
  root.localToWorld(target.set(x, current.y + y, current.z + z))
  axis.subVectors(target, origin)
  const distance = Math.min(a + b - 0.001, Math.max(Math.abs(a - b) + 0.001, axis.length()))
  axis.normalize()
  target.copy(origin).addScaledVector(axis, distance)
  pole.set(side * 0.85, -1, -0.64).applyQuaternion(root.quaternion)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const along = (distance * distance + a * a - b * b) / (2 * distance)
  bend.copy(origin).addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
  aim(arm, forearm, bend)
  aim(forearm, palm, target)
}

export function upperBody(body: Object3D, root: Object3D) {
  const left = chain(body, 'l'), right = chain(body, 'r')
  const back = body.getObjectByName('spine_01'), chest = body.getObjectByName('spine_03')
  const head = body.getObjectByName('Head')
  if (!left || !right || !back || !chest || !head) return null
  const hips = body.getObjectByName('pelvis')
  const originals = [...(hips ? [hips] : []), back, chest, head, left.arm, left.forearm, right.arm, right.forearm]
    .map(bone => ({ bone, rotation: new Quaternion() }))
  let active = false, phase = 0
  let width: number | undefined
  return {
    restore() {
      if (!active) return
      for (const { bone, rotation } of originals) bone.quaternion.copy(rotation)
      active = false
    },
    faceTravel(angle: number) {
      if (!hips || Math.abs(angle) < 0.001) return
      for (const { bone, rotation } of originals) rotation.copy(bone.quaternion)
      active = true
      rotate(hips, turn.setFromAxisAngle(vertical, angle))
      rotate(back, turn.setFromAxisAngle(vertical, -angle))
    },
    apply(gesture: Gesture, dt: number, speed: number, pitch: number) {
      if (!active) for (const { bone, rotation } of originals) rotation.copy(bone.quaternion)
      active = true
      // Wider characters need room around their shoulder plates.
      width ??= Math.max(0, (left.arm.getWorldPosition(origin).distanceTo(right.arm.getWorldPosition(target)) - 0.52) * 0.62)
      phase += dt * speed * 2.4
      const stride = Math.sin(phase) * Math.min(1, speed / 4)
      const { x, y, z } = gesture.position
      const cross = x + 0.062, lift = y - 0.048, reach = z - 0.105
      const twist = cross * 2.18 + reach * 0.95 - 0.16 + stride * 0.055
      rotate(back, turn.setFromAxisAngle(vertical, twist * 0.45))
      rotate(chest, turn.setFromAxisAngle(vertical, twist * 0.55))
      rotate(chest, turn.setFromAxisAngle(axis.copy(lateral).applyQuaternion(root.quaternion), reach * 0.88 - pitch * 0.22))
      rotate(head, turn.setFromAxisAngle(vertical, -twist * 0.84))
      placeArm(root, right, -1, -0.395 - width + cross * (2.21 + width * 3), -0.185 + width * 0.63 + lift * 2.2 + reach * 0.82 + cross * 0.24 + pitch * 0.16,
        0.35 + reach * 1.18 - cross * 0.26 - stride * 0.08)
      placeArm(root, left, 1, 0.205 + width + cross * 0.34, -0.27 - reach * 0.44, 0.29 - cross * 0.78 + stride * 0.105)
    },
  }
}
