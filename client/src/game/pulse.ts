// Slot 3 uses the shared animated prop. The original core covers a missing or late asset.
import {
  Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshNormalMaterial, TorusGeometry, type Object3D,
} from 'three'
import type { Gesture } from './gesture.ts'

export function pulseModel(source?: Object3D, straight = false): Group {
  if (source) {
    const held = new Group()
    held.name = 'Knife'
    if (straight) {
      source.rotation.set(-0.45, 0.72, -0.10)
      source.userData.bladeLength = 0.37
    } else source.rotation.set(-0.13, 0.78, -0.10)
    source.name = 'KnifeAsset'
    held.add(source)
    return held
  }
  const orb = new Group()
  orb.name = 'Core'
  const white = new MeshBasicMaterial({ color: 0xe4ffff, toneMapped: false })
  const cyan = new MeshBasicMaterial({ color: 0x31edff, toneMapped: false })
  const amber = new MeshBasicMaterial({ color: 0xffaf2d, toneMapped: false })
  const blue = new MeshBasicMaterial({ color: 0x036690, wireframe: true })
  const dark = new MeshBasicMaterial({ color: 0x112440 })
  const core = new Group()
  const shell = new MeshNormalMaterial({ flatShading: true, transparent: true, opacity: 0.32, depthWrite: false })
  core.add(new Mesh(new IcosahedronGeometry(0.038, 1), white))
  core.add(new Mesh(new IcosahedronGeometry(0.046, 0), cyan))
  core.add(new Mesh(new IcosahedronGeometry(0.056, 1), shell))
  core.add(new Mesh(new IcosahedronGeometry(0.056, 0), blue))
  orb.add(core)

  const halo = new Group()
  halo.add(new Mesh(new TorusGeometry(0.077, 0.005, 8, 48), dark))
  halo.add(new Mesh(new TorusGeometry(0.071, 0.0016, 6, 48), cyan))
  const arc = new TorusGeometry(0.082, 0.0035, 6, 16, Math.PI * 0.42)
  for (let i = 0; i < 4; i++) {
    const band = new Mesh(arc, i % 2 ? cyan : amber)
    band.rotation.z = i * Math.PI / 2
    halo.add(band)
  }
  orb.add(halo)
  const orbit = new Mesh(new TorusGeometry(0.091, 0.002, 6, 48), white)
  orbit.rotation.x = 1.1
  orb.add(orbit)
  posePulse(orb, 0)
  return orb
}

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** World avatars already follow the animated palm. Only the view rig travels. */
export function posePulse(orb: Object3D, cooldown: number, firstPerson = false, gesture?: Gesture): void {
  const t = reduced ? 0 : performance.now() * 0.001
  const reach = reduced ? 0 : Math.sin(Math.max(0, cooldown - 0.28) * Math.PI / 0.22)
  if (orb.children[0].name === 'KnifeAsset') {
    if (!gesture) return
    const { position, rotation } = gesture
    if (firstPerson) {
      orb.position.copy(position)
      orb.position.y += 0.004 * Math.sin(t * 2)
    }
    orb.rotation.set(rotation.x, rotation.y, rotation.z)
    return
  }
  orb.position.set(0, 0.066 + 0.004 * Math.sin(t * 2), 0.105 + reach * 0.26)
  const [core, halo, orbit] = orb.children
  core.rotation.set(t * 0.33, t * 0.7, 0)
  core.scale.setScalar(cooldown > 0 ? 0.5 + 0.5 * (1 - cooldown * 2) : 1)
  halo.rotation.set(0.32, -0.4, t * 0.85)
  orbit.rotation.y = 0.35 * Math.sin(t)
  orbit.rotation.z = -t
}
