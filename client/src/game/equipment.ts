import { DirectionalLight, HemisphereLight, type Vector3, type Mesh, type Object3D, type PerspectiveCamera } from 'three'
import { SKINS, WEAPONS, isKnife, type PlayerInfo, type WeaponId } from '@killpot/shared'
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
  private readonly views = new Map<WeaponId, { source: Object3D; model: Object3D; hand?: Mesh }>()
  private readonly marker?: Object3D
  private readonly originalTip?: Vector3
  private readonly original: Set<Object3D>
  private selected?: Object3D
  private draw = 0
  readonly gesture = new Gesture()
  private hand?: Mesh
  private trail?: Ribbon

  constructor(camera: PerspectiveCamera, look: Look) {
    this.look = look
    this.arc = camera.getObjectByName('Arc')
    this.original = new Set(this.arc?.children)
    this.marker = this.arc?.getObjectByName('muzzle')
    this.originalTip = this.marker?.position.clone()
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
    if (this.hand) {
      this.gesture.advance(dt)
      item.rotation.z = 0
      posePulse(item, cooldown, true, this.gesture)
      const lift = Math.sin(Math.PI * this.draw) ** 2
      item.rotation.z += 0.32 * lift - 0.88 * slide
      item.position.x += 0.047 * slide - 0.018 * lift
      item.position.y += 0.041 * lift - 0.31 * slide
      bendSleeve(this.hand)
      if (this.gesture.streak && item.children[0].name === 'KnifeAsset') this.trail?.update(item, dt)
      else this.trail?.clear()
    } else {
      item.position.y = 0.054 - 0.26 * slide
      item.rotation.z = -0.38 * slide
    }
  }

  show(player: PlayerInfo): void {
    const arc = this.arc
    const id = player.weapon ?? 'gun'
    const skin = id === 'gun' && SKINS.find(k => k.id === player.skin)
    this.look.weapon.setSkin(skin ? skin.weapon : 'default')
    if (!arc) return
    const source = id === 'gun' ? undefined : weaponModel(id)
    let view = this.views.get(id)
    if (source && source !== view?.source) {
      // Keep a single rig per choice, replacing the temporary core once Karambit arrives.
      view?.model.removeFromParent()
      const model = source.clone()
      model.name = id === 'pulse' ? 'PulseView' : WEAPONS[id].name + 'View'
      const knife = isKnife(id)
      const right = glove('right', knife)
      if (knife) {
        this.trail ??= new Ribbon(arc)
      } else {
        const left = glove('left')
        right.position.set(0, id === 'rifle_c' ? -0.036 : 0, -0.018)
        left.position.set(0, id === 'arx160' ? 0.024 : -0.016, 0.304)
        left.rotation.z = -0.38
        model.add(left)
      }
      const key = new DirectionalLight(0xe6f4ff, knife ? 2.7 : 2.5)
      key.position.set(1, 2, -1)
      const fill = id === 'scifi_rifle' ? 4 : knife ? 2.5 : 2.4
      model.add(right, key, key.target, new HemisphereLight(0xe6f5ff, 0x8498aa, fill))
      arc.add(model)
      view = { source, model, hand: knife ? right : undefined }
      this.views.set(id, view)
    }
    const held = view?.model
    if (this.selected !== held) {
      this.draw = 1
      this.gesture.reset()
      this.trail?.clear()
    }
    this.selected = held
    this.hand = view?.hand
    for (const child of arc.children) {
      if (child !== this.marker) child.visible = held ? child === held : this.original.has(child)
    }
    const tip = held?.getObjectByName('muzzle')?.position
    if (tip && this.marker) this.marker.position.copy(tip).y += 0.054
    else if (this.originalTip) this.marker?.position.copy(this.originalTip)
  }
}
