import { DirectionalLight, HemisphereLight, type Object3D, type PerspectiveCamera } from 'three'
import { SKINS, type PlayerInfo } from '@killpot/shared'
import type { Look } from '../look/index.ts'
import { weaponModel } from './avatars.ts'

/** Use the existing animated view layer. The shared Lancer asset has no separate view rig. */
export class Equipment {
  private readonly arc?: Object3D
  private readonly look: Look
  private lancer?: Object3D

  constructor(camera: PerspectiveCamera, look: Look) {
    this.look = look
    this.arc = camera.getObjectByName('Arc')
  }

  show(player: PlayerInfo): void {
    const arc = this.arc
    const alternate = player.weapon === 'rifle_c'
    this.look.weapon.setSkin(alternate ? 'default' : SKINS.find(k => k.id === player.skin)?.weapon ?? 'default')
    if (!arc) return
    if (alternate && !this.lancer) {
      const source = weaponModel('rifle_c')
      if (!source) return
      const model = source.clone()
      model.name = 'LancerView'
      // The first-person pass is separate from the arena and has no scene lights.
      const key = new DirectionalLight(0xe6f4ff, 2.5)
      key.position.set(1, 2, -1)
      model.add(key, key.target, new HemisphereLight(0xe6f5ff, 0x8498aa, 2.4))
      arc.add(model)
      this.lancer = model
    }
    if (!this.lancer) return
    // Keep the existing animation and flash. Arc's embedded display belongs to its own model.
    for (const child of arc.children) {
      if (child.name !== 'muzzle') child.visible = child === this.lancer ? alternate : !alternate
    }
  }
}
