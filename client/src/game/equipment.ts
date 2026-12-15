import { DirectionalLight, HemisphereLight, type Mesh, type Object3D, type PerspectiveCamera } from 'three'
import { SKINS, type PlayerInfo } from '@killpot/shared'
import type { Look } from '../look/index.ts'
import { weaponModel } from './avatars.ts'
import { Ribbon } from './ribbon.ts'
import { Gesture } from './gesture.ts'
import { bendSleeve, glove } from './gauntlet.ts'
import { posePulse } from './pulse.ts'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

/** Each held object and its gloves move as a unit in the foreground pass. */
export class Equipment {
  private readonly arc?: Object3D
  private readonly look: Look
  private lancer?: Object3D
  private pulse?: Object3D
  private pulseSource?: Object3D
  private selected?: Object3D
  private draw = 0
  readonly gesture = new Gesture()
  private hand?: Mesh
  private trail?: Ribbon

  constructor(camera: PerspectiveCamera, look: Look) {
    this.look = look
    this.arc = camera.getObjectByName('Arc')
  }

  swing(): void {
    this.draw = 0
    this.gesture.start()
  }

  update(dt: number, cooldown: number): void {
    const item = this.selected
    if (!item) return
    this.draw = reduced.matches ? 0 : Math.max(0, this.draw - dt / 0.22)
    const slide = this.draw ** 2
    if (item === this.pulse) {
      this.gesture.advance(dt)
      item.rotation.z = 0
      posePulse(item, cooldown, true, this.gesture)
      const lift = Math.sin(Math.PI * this.draw) ** 2
      item.rotation.z += 0.32 * lift - 0.88 * slide
      item.position.x += 0.047 * slide - 0.018 * lift
      item.position.y += 0.041 * lift - 0.31 * slide
      if (this.hand) bendSleeve(this.hand)
      if (this.gesture.streak && item.children[0].name === 'KnifeAsset') this.trail?.update(item, dt)
      else this.trail?.clear()
    } else {
      item.position.y = 0.054 - 0.26 * slide
      item.rotation.z = -0.38 * slide
    }
  }

  show(player: PlayerInfo): void {
    const arc = this.arc
    const alternate = player.weapon === 'rifle_c'
    const pulse = player.weapon === 'pulse'
    this.look.weapon.setSkin(alternate || pulse ? 'default' : SKINS.find(k => k.id === player.skin)?.weapon ?? 'default')
    if (!arc) return
    if (pulse && this.pulseSource !== weaponModel('pulse')) {
      this.pulse?.removeFromParent()
      this.pulseSource = weaponModel('pulse')!
      this.pulse = this.pulseSource.clone()
      this.pulse.name = 'PulseView'
      const key = new DirectionalLight(0xe6f4ff, 2.7)
      key.position.set(1, 2, -1)
      this.hand = glove('right', true)
      this.pulse.add(this.hand, key, key.target, new HemisphereLight(0xe6f5ff, 0x8498aa, 2.5))
      arc.add(this.pulse)
      this.trail ??= new Ribbon(arc)
    }
    if (alternate && !this.lancer) {
      const source = weaponModel('rifle_c')
      if (!source) return
      const model = source.clone()
      model.name = 'LancerView'
      const right = glove('right')
      const left = glove('left')
      right.position.set(0, -0.036, -0.018)
      left.position.set(0, -0.016, 0.304)
      left.rotation.z = -0.38
      model.add(right, left)
      // The first-person pass is separate from the arena and has no scene lights.
      const key = new DirectionalLight(0xe6f4ff, 2.5)
      key.position.set(1, 2, -1)
      model.add(key, key.target, new HemisphereLight(0xe6f5ff, 0x8498aa, 2.4))
      arc.add(model)
      this.lancer = model
    }
    if (!this.lancer && !this.pulse) return
    const held = pulse ? this.pulse : alternate ? this.lancer : undefined
    if (this.selected !== held) {
      this.draw = 1
      this.gesture.reset()
      this.trail?.clear()
    }
    this.selected = held
    // Keep the existing animation and flash. Arc's embedded display belongs to its own model.
    for (const child of arc.children) {
      if (child.name !== 'muzzle') {
        child.visible = child === this.pulse ? pulse : child === this.lancer ? alternate : !alternate && !pulse
      }
    }
  }
}
