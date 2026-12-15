// First-person gloves. The knife hand pivots independently at its cuff.
import { BufferAttribute, Color, CylinderGeometry, Mesh, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const fabric = 0x172633, armor = 0x344b61, pad = 0x0c161e, alloy = 0x8298a6, light = 0x37edf3
const up = new Vector3(0, 1, 0)
const finish = new MeshStandardMaterial({ vertexColors: true, metalness: 0.22, roughness: 0.66 })

export function glove(side: 'right' | 'left', knife = false): Mesh {
  const parts: BufferGeometry[] = []
  const sign = side === 'right' ? -1 : 1
  const palm = new Vector3(sign * 0.036, -0.022, 0)
  const wrist = new Vector3(sign * 0.066, -0.054, -0.041)
  const end = new Vector3(sign * (side === 'left' ? 0.45 : 0.31), -0.32, side === 'left' ? -0.58 : -0.49)
  const add = (g: BufferGeometry, color: number, at: Vector3, rotation?: Quaternion) => {
    if (rotation) g.applyQuaternion(rotation)
    g.translate(at.x, at.y, at.z)
    const rgb = new Color(color)
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
    g.setAttribute('color', new BufferAttribute(colors, 3))
    parts.push(g)
  }
  const slab = (w: number, h: number, d: number, color: number, at: Vector3, rotation?: Quaternion) =>
    add(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.026, w / 2, h / 2, d / 2)), color, at, rotation)
  const axis = end.clone().sub(wrist).normalize()
  const sleeve = new Quaternion().setFromUnitVectors(up, axis)
  const along = (d: number) => wrist.clone().addScaledVector(axis, d)
  const length = wrist.distanceTo(end)
  const cuff = (a: number, b: number, near: number, far: number, color: number) =>
    add(new CylinderGeometry(far, near, b - a, 12).toNonIndexed(), color, along((a + b) / 2), sleeve)
  cuff(-0.029, length, 0.043, 0.084, fabric)
  cuff(0.024, 0.093, 0.057, 0.059, pad)
  cuff(0.03, 0.04, 0.058, 0.059, armor)
  cuff(0.061, 0.068, 0.060, 0.060, light)
  cuff(0.08, 0.111, 0.061, 0.065, armor)
  cuff(0.12, 0.28, 0.063, 0.079, armor)
  cuff(0.14, 0.145, 0.066, 0.067, alloy)
  cuff(0.236, 0.248, 0.076, 0.078, pad)
  const arm = knife ? mergeGeometries(parts.splice(0)) : null
  slab(0.075, 0.092, 0.098, fabric, palm)
  const tilt = (r: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), r)
  const plate = new Vector3(sign * 0.047, -0.023, -0.036)
  slab(0.062, 0.066, 0.035, pad, plate, tilt(-sign * 0.28))
  slab(0.052, 0.056, 0.035, armor, plate.clone().add(new Vector3(0, 0, -0.005)), tilt(-sign * 0.28))
  for (let i = 0; i < 3; i++) {
    slab(0.021, 0.004, 0.004, i === 0 ? light : fabric, new Vector3(sign * (0.044 + 0.003 * i), -0.013 - i * 0.009, -0.059), tilt(-sign * 0.28))
  }
  // Curl each finger around the centerline, with an inset panel per knuckle.
  for (let i = 0; i < 4; i++) {
    const y = 0.015 - i * 0.022
    const offset = Math.abs(i - 1.5) * 0.004
    slab(0.089 - offset, 0.021, 0.033, pad, new Vector3(0, y, 0.032))
    slab(0.029, 0.021, 0.064 - offset, pad, new Vector3(-sign * (0.037 - offset), y, 0.01))
    slab(0.043 - offset, 0.02, 0.026, armor, new Vector3(-sign * 0.024, y, -0.024), tilt(sign * (i - 1) * 0.11))
  }
  slab(0.085, 0.031, 0.038, fabric, new Vector3(sign * 0.005, 0.014, -0.042),
    new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -sign * 0.35))
  slab(0.038, 0.023, 0.022, armor, new Vector3(-sign * 0.021, 0.026, -0.052))
  const mesh = new Mesh(mergeGeometries(parts), finish)
  mesh.name = side === 'right' ? 'RightGlove' : 'LeftGlove'
  if (arm) {
    arm.translate(-wrist.x, -wrist.y, -wrist.z).applyQuaternion(sleeve.invert())
    const forearm = new Mesh(arm, finish)
    forearm.name = 'Forearm'
    forearm.position.copy(wrist)
    mesh.rotation.z = -0.14
    mesh.add(forearm)
  }
  return mesh
}

const elbow = new Vector3(-0.32, -0.27, -0.36)
const direction = new Vector3()
const align = new Quaternion()

/** Solve in mount space to keep the sleeve coming from the same side of the screen. */
export function bendSleeve(hand: Mesh): void {
  const sleeve = hand.children[0]
  const held = hand.parent!
  align.copy(held.quaternion).multiply(hand.quaternion)
  direction.copy(sleeve.position).applyQuaternion(align).add(held.position)
  direction.subVectors(elbow, direction).applyQuaternion(align.invert())
  sleeve.scale.y = direction.length() / 0.576
  sleeve.quaternion.setFromUnitVectors(up, direction.normalize())
}
