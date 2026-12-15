// The bodies of the other players: the models in manifest.json, or a grey dummy of the same size if one is missing.
import {
  AnimationMixer, Box3, CapsuleGeometry, Color, Group, Mesh, MeshStandardMaterial, BoxGeometry, SphereGeometry, Vector3,
  type AnimationAction, type AnimationClip, type Object3D,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { COLORS, PLAYER, SKINS, type PlayerInfo } from '@killpot/shared'

const BASE = '/models/'
/** The `run` clip is made for this speed. */
const CLIP_SPEED = 5

interface Manifest {
  characters?: Record<string, { file: string; name?: string; handBone?: string }>
  weapons?: Record<string, { file: string; firstPerson?: string; name?: string }>
}
interface Model { scene: Object3D; clips: AnimationClip[]; handBone?: string }

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
let manifest: Manifest = {}
const characters = new Map<string, Model>()
const weapons = new Map<string, Object3D>()

/** Loads what exists, one at a time and after the game is already running. A broken file never stops anything. */
export async function loadModels(onReady: () => void): Promise<void> {
  try {
    manifest = await (await fetch(`${BASE}manifest.json`, { cache: 'no-cache' })).json()
  } catch { return }
  const jobs = [
    ...Object.entries(manifest.characters ?? {}).map(([id, m]) => async () => {
      const gltf = await loader.loadAsync(BASE + m.file)
      characters.set(id, { scene: fit(gltf.scene), clips: gltf.animations, handBone: m.handBone })
    }),
    ...Object.entries(manifest.weapons ?? {}).map(([id, m]) => async () => {
      weapons.set(id, (await loader.loadAsync(BASE + m.file)).scene)
    }),
  ]
  for (const job of jobs) {
    try { await job(); onReady() } catch (e) { console.warn('Model not loaded', e) }
  }
}

/** A character whose model has not arrived yet is drawn as the human, and as a grey dummy while there is none. */
const modelOf = (character: string): [id: string, model: Model] | null => {
  for (const id of [character, 'human']) {
    const m = characters.get(id)
    if (m) return [id, m]
  }
  return null
}

/** The model a character would get now. It changes while files arrive. */
export const modelName = (character: string): string => modelOf(character)?.[0] ?? 'dummy'

/** Some tools export in centimeters. Every character ends up 1.8 m tall with its feet on the floor. */
function fit(scene: Object3D): Object3D {
  scene.updateMatrixWorld(true)
  const box = new Box3().setFromObject(scene, true)
  const height = box.max.y - box.min.y
  if (height > 0 && Math.abs(height - PLAYER.height) > 0.1) scene.scale.multiplyScalar(PLAYER.height / height)
  scene.position.y -= box.min.y * (height > 0 ? scene.scale.y : 1)
  return scene
}

const dark = new MeshStandardMaterial({ color: 0x23282b, roughness: 0.6, metalness: 0.3 })
const bodyShape = new CapsuleGeometry(0.3, 0.85, 4, 12)
const headShape = new SphereGeometry(0.2, 16, 12)
const visorShape = new BoxGeometry(0.28, 0.09, 0.12)
const gunShape = new BoxGeometry(0.07, 0.12, 0.6)

function dummy(color: number): Group {
  const g = new Group()
  const grey = new MeshStandardMaterial({ color: new Color(0x9aa2a6).lerp(new Color(color), 0.25), roughness: 0.8 })
  const light = new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9 })
  const body = new Mesh(bodyShape, grey)
  body.position.y = 0.73
  const head = new Mesh(headShape, grey)
  head.position.y = 1.6
  const visor = new Mesh(visorShape, light)
  visor.position.set(0, 1.62, 0.14)
  g.add(body, head, visor)
  return g
}

const hand = new Vector3()

export const gunsReady = (): boolean => weapons.size > 0

export class Avatar {
  /** Faces +Z, like the models. */
  readonly root = new Group()
  /** Name of the model it was made with. */
  readonly model: string
  readonly gunReady: boolean
  readonly color: number
  private readonly body: Object3D
  private readonly gun: Object3D
  private readonly bone: Object3D | undefined
  private readonly mixer: AnimationMixer | null = null
  private readonly clips = new Map<string, AnimationAction>()
  private moving = 0
  private shooting = 0
  private phase = 0

  constructor(info: PlayerInfo) {
    this.color = COLORS[info.color] ?? COLORS[0]
    const source = modelOf(info.character)?.[1]
    this.model = modelName(info.character)
    this.body = source ? clone(source.scene) : dummy(this.color)
    // Moving skeletons leave their original box, and Three would hide them by mistake.
    this.body.traverse((o) => { if ((o as Mesh).isMesh) o.frustumCulled = !source })
    const gun = weapons.get(SKINS.find((k) => k.id === info.skin)?.weapon ?? 'gun') ?? weapons.get('gun')
    this.gunReady = gun !== undefined
    this.gun = gun ? gun.clone() : new Mesh(gunShape, dark)
    this.bone = source?.handBone ? this.body.getObjectByName(source.handBone) : undefined
    this.root.add(this.body, this.gun)
    if (source?.clips.length) {
      this.mixer = new AnimationMixer(this.body)
      for (const clip of source.clips) this.clips.set(clip.name, this.mixer.clipAction(clip))
      for (const [name, a] of this.clips) if (name === 'idle' || name === 'run') a.play().setEffectiveWeight(name === 'idle' ? 1 : 0)
    }
  }

  fire(): void {
    this.shooting = 0.25
    const a = this.clips.get('shoot')
    if (a && !a.isRunning()) a.reset().setEffectiveWeight(1).play()
  }

  update(dt: number, x: number, y: number, z: number, yaw: number, pitch: number, speed: number): void {
    this.root.position.set(x, y, z)
    this.root.rotation.y = yaw + Math.PI
    const target = Math.min(1, speed / 2.5)
    this.moving += (target - this.moving) * Math.min(1, dt * 10)
    this.shooting = Math.max(0, this.shooting - dt)
    if (this.mixer) {
      const run = this.clips.get('run')
      this.clips.get('idle')?.setEffectiveWeight(1 - this.moving)
      run?.setEffectiveWeight(this.moving).setEffectiveTimeScale(Math.max(0.6, speed / CLIP_SPEED))
      const shoot = this.clips.get('shoot')
      if (shoot?.isRunning() && this.shooting === 0) shoot.fadeOut(0.15)
      this.mixer.update(dt)
    } else {
      this.phase += dt * speed * 2.2
      this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.06 * this.moving
      this.body.rotation.x = 0.12 * this.moving
    }
    // The gun follows the hand and points where the player aims, whatever the axes of the bone are.
    if (this.bone) {
      this.root.updateWorldMatrix(true, false)
      this.bone.getWorldPosition(hand)
      this.gun.position.copy(this.root.worldToLocal(hand))
    } else this.gun.position.set(-0.24, 1.28, 0.32)
    this.gun.rotation.x = -pitch
  }

  muzzle(out: Vector3): Vector3 {
    return out.set(0, 0.02, 0.45).applyEuler(this.gun.rotation).add(this.gun.position).applyMatrix4(this.root.matrixWorld)
  }
}
