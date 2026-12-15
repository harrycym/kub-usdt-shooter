// PLACEHOLDER by GAME. From the first push this folder belongs to LOOK: replace everything, keep every name.
import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, Mesh, MeshStandardMaterial,
  type Object3D, type PerspectiveCamera, type Scene, type Vector3, type WebGLRenderer,
} from 'three'
import { BOXES } from '@killpot/shared'

export type Quality = 'mobile' | 'high'
export type SkinId = 'default' | 'gold'
export type SoundName = 'shot' | 'impact' | 'hit' | 'kill' | 'death' | 'reload' | 'step'

export interface Look {
  update(dt: number): void
  render(): void
  resize(width: number, height: number): void
  setQuality(q: Quality): void
  /** The number on the pot hologram. */
  setPot(n: number): void
  weapon: {
    fire(): void
    reload(seconds: number): void
    setAmmo(n: number): void
    setMove(speed: number): void
    setSkin(id: SkinId): void
    setVisible(v: boolean): void
  }
  fx: {
    shot(from: Vector3, to: Vector3, own: boolean): void
    impact(point: Vector3, normal: Vector3): void
    dissolve(object: Object3D, color: number): Promise<void>
  }
  audio: {
    unlock(): void
    setMuted(m: boolean): void
    play(name: SoundName, at?: Vector3): void
  }
}

export interface LookOptions { renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; quality: Quality }

export async function createLook({ renderer, scene, camera }: LookOptions): Promise<Look> {
  scene.background = new Color(0x15181a)
  const grey = new MeshStandardMaterial({ color: 0x8a9094, roughness: 0.9 })
  const amber = new MeshStandardMaterial({ color: 0xffa51f, emissive: 0xff8a00, emissiveIntensity: 0.6 })
  for (const b of BOXES) {
    const [w, h, d] = [0, 1, 2].map((i) => b.max[i] - b.min[i])
    const mesh = new Mesh(new BoxGeometry(w, h, d), b.name === 'pot' ? amber : grey)
    mesh.position.set(b.min[0] + w / 2, b.min[1] + h / 2, b.min[2] + d / 2)
    scene.add(mesh)
  }
  const floor = new Mesh(new BoxGeometry(37, 0.1, 19), new MeshStandardMaterial({ color: 0x4c5255, roughness: 1 }))
  floor.position.y = -0.05
  const light = new DirectionalLight(0xffffff, 2)
  light.position.set(6, 12, 8)
  scene.add(floor, light, new AmbientLight(0xffffff, 1.2))

  const nothing = () => {}
  return {
    update: nothing,
    render: () => renderer.render(scene, camera),
    resize: (w, h) => renderer.setSize(w, h, false),
    setQuality: nothing,
    setPot: nothing,
    weapon: { fire: nothing, reload: nothing, setAmmo: nothing, setMove: nothing, setSkin: nothing, setVisible: nothing },
    fx: {
      shot: nothing,
      impact: nothing,
      dissolve: async (object) => { object.visible = false },
    },
    audio: { unlock: nothing, setMuted: nothing, play: nothing },
  }
}
