// The bodies of the other players: the models in manifest.json, or a grey dummy of the same size if one is missing.
import {
  AnimationMixer, Box3, MathUtils, PlaneGeometry, ShaderMaterial, CapsuleGeometry, Color, Group, Mesh, MeshStandardMaterial, BoxGeometry, SphereGeometry, Vector3,
  type Material, type AnimationAction, type AnimationClip, type Object3D,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { COLORS, PLAYER, SKINS, WEAPON_IDS, isKnife, isWeaponId, type PlayerInfo, type WeaponId } from '@killpot/shared'
import { upperBody } from './upperBody.ts'
import { Ribbon } from './ribbon.ts'
import { Gesture } from './gesture.ts'
import { crouchPose } from './crouch.ts'
import { getState } from './store.ts'
import { pulseModel, posePulse } from './pulse.ts'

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
weapons.set('pulse', pulseModel())

export const weaponModel = (id: WeaponId) => weapons.get(id)
function equipped(weapon: WeaponId | undefined, skin: number) {
  if (weapon && weapon !== 'gun') return weapon
  return SKINS.find(k => k.id === skin)?.weapon ?? 'gun'
}

/** A broken optional model must never block the lobby or other downloads. */
export async function loadModels(onReady: () => void, onWeapon: (id: WeaponId, available: boolean) => void): Promise<void> {
  const optional = WEAPON_IDS.filter(id => id !== 'gun' && id !== 'pulse')
  try {
    manifest = await (await fetch(`${BASE}manifest.json`, { cache: 'no-cache' })).json()
  } catch {
    for (const id of optional) onWeapon(id, false)
    return
  }
  for (const id of optional) {
    const model = manifest.weapons?.[id]
    if (!model) { onWeapon(id, false); continue }
    void loader.loadAsync(BASE + model.file).then(({ scene }) => {
      weapons.set(id, isKnife(id) ? pulseModel(scene, true) : scene)
      onWeapon(id, true)
      onReady()
    }, () => onWeapon(id, false))
  }
  const knife = manifest.weapons?.karambit
  if (knife) void loader.loadAsync(BASE + knife.file).then(gltf => {
    weapons.set('pulse', pulseModel(gltf.scene))
    onReady()
  }, () => { /* The local fallback remains available. */ })
  const jobs = [
    ...Object.entries(manifest.characters ?? {}).map(([id, m]) => async () => {
      const gltf = await loader.loadAsync(BASE + m.file)
      characters.set(id, { scene: fit(gltf.scene), clips: gltf.animations, handBone: m.handBone })
    }),
    ...Object.entries(manifest.weapons ?? {}).filter(([id]) => id !== 'karambit' && (id === 'gun' || !isWeaponId(id))).map(([id, m]) => async () => {
      weapons.set(id, (await loader.loadAsync(BASE + m.file)).scene)
    }),
  ]
  for (const job of jobs) {
    try { await job(); onReady() } catch (e) { console.warn('Model not loaded', e) }
  }
}

/** The model a character would get now. It changes while files arrive. */
export const modelName = (character: string): string => characters.has(character) ? character : 'dummy'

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

export const gunsReady = (): boolean => weapons.has('gun')

const shade = new PlaneGeometry(1.25, 1.48)
const shadow = new ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `varying vec2 v;
    void main(){ v = 2. * uv - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `varying vec2 v;
    void main(){ gl_FragColor = vec4(0.01, 0.021, 0.033, 0.6 * pow(max(0., 1. - dot(v,v)), 2.)); }`,
})

export class Avatar {
  /** Faces +Z, like the models. */
  readonly root = new Group()
  /** Name of the model it was made with. */
  readonly model: string
  readonly color: number
  private readonly body: Object3D
  private readonly gesture = new Gesture()
  private readonly arms: ReturnType<typeof upperBody>
  private readonly fingers?: Object3D
  private readonly pose: ReturnType<typeof crouchPose>
  private readonly gun = new Group()
  private readonly previewSkin?: number
  private selection: string
  private source?: Object3D
  private readonly bone: Object3D | undefined
  private readonly mixer: AnimationMixer | null = null
  private readonly clips = new Map<string, AnimationAction>()
  private contact?: Mesh
  private trail?: Ribbon
  private heading = 0
  private moving = 0
  private shooting = 0
  private pulseTime = 0
  private phase = 0

  constructor(info: PlayerInfo) {
    this.color = COLORS[info.color] ?? COLORS[0]
    const source = characters.get(info.character)
    this.model = modelName(info.character)
    this.body = source ? clone(source.scene) : dummy(this.color)
    // Moving skeletons leave their original box, and Three would hide them by mistake.
    this.body.traverse((o) => { if ((o as Mesh).isMesh) o.frustumCulled = !source })
    // The turntable uses player zero. Live players always use their own server selection.
    if (info.id === 0) this.previewSkin = info.skin
    this.selection = equipped(info.weapon, info.skin)
    this.refreshWeapon()
    this.bone = source?.handBone ? this.body.getObjectByName(source.handBone) : undefined
    this.root.add(this.body, this.gun)
    this.fingers = this.body.getObjectByName('middle_01_r')
    this.arms = upperBody(this.body, this.root)
    this.pose = crouchPose(this.body, this.root)
    if (source?.clips.length) {
      this.mixer = new AnimationMixer(this.body)
      for (const clip of source.clips) this.clips.set(clip.name, this.mixer.clipAction(clip))
      for (const [name, a] of this.clips) if (name === 'idle' || name === 'run') a.play().setEffectiveWeight(name === 'idle' ? 1 : 0)
    }
  }

  // Only the local avatar gets private materials. Leave every other instance opaque.
  private readonly localMaterials = new Map<Material, Material>()
  private dimmed = false

  setOpacity(amount: number): void {
    if (!this.contact) {
      this.trail = new Ribbon(this.root)
      this.contact = new Mesh(shade, shadow)
      this.contact.rotation.x = -Math.PI / 2
      this.contact.position.y = 0.018
      this.root.add(this.contact)
      this.body.traverse(o => {
        if (!(o instanceof Mesh)) return
        const copy = (base: Material) => {
          let own = this.localMaterials.get(base)
          if (!own) {
            own = base.clone()
            if (own instanceof MeshStandardMaterial) {
              own.emissiveMap = own.map
              own.emissive.setRGB(0.28, 0.34, 0.4)
            }
            this.localMaterials.set(base, own)
          }
          return own
        }
        o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material)
      })
    }
    for (const [source, own] of this.localMaterials) {
      own.opacity = amount * source.opacity
      if (this.dimmed !== (amount < 1)) {
        own.transparent = amount < 1 || source.transparent
        own.needsUpdate = true
      }
    }
    this.gun.visible = amount > 0.45
    this.dimmed = amount < 1
  }

  disposeView(): void {
    this.trail?.dispose()
    for (const m of this.localMaterials.values()) m.dispose()
    this.localMaterials.clear()
  }

  /** Replace just the accessory when its file arrives, preserving the current animation. */
  refreshWeapon(info?: PlayerInfo): void {
    if (info && !isKnife(info.weapon)) {
      this.gesture.reset()
      this.pulseTime = 0
    }
    if (info) this.selection = equipped(info.weapon, info.skin)
    const lobby = getState()
    const id = this.previewSkin === undefined ? this.selection
      : equipped(lobby.previewKnife ? lobby.knife : lobby.weapon, this.previewSkin)
    const source = weapons.get(id) ?? weapons.get('gun')
    if (source === this.source && this.gun.children.length) return
    this.source = source
    this.gun.clear().add(source?.clone() ?? new Mesh(gunShape, dark))
    this.gun.name = weapons.has(id) ? id : source ? 'gun' : 'placeholder'
  }

  fire(): void {
    if (isKnife(this.selection)) {
      this.gesture.start()
      this.pulseTime = 0.5
      return
    }
    this.shooting = 0.25
    const a = this.clips.get('shoot')
    if (a) {
      if (!a.isRunning()) a.reset().play()
      a.setEffectiveWeight(1)
    }
  }

  update(dt: number, x: number, y: number, z: number, yaw: number, pitch: number, speed: number,
         crouched = false, localGesture?: Gesture, grounded = true): void {
    this.arms?.restore()
    this.pose?.restore()
    if (this.previewSkin !== undefined) this.refreshWeapon()
    // Face the steps into a strafe while the upper body keeps its heading.
    const dx = x - this.root.position.x, dz = z - this.root.position.z
    const stride = Math.hypot(dx, dz)
    const travel = grounded && speed > 0.2 && stride > 0.0001 && stride < 1
    const sideways = travel ? (dz * Math.sin(yaw) - dx * Math.cos(yaw)) / stride : 0
    const reverse = travel && dx * Math.sin(yaw) + dz * Math.cos(yaw) > stride * 0.38
    this.heading = MathUtils.damp(this.heading, sideways * (reverse ? -0.85 : 0.85), 13, dt)
    if (this.contact) this.contact.visible = grounded && this.root.visible && !this.dimmed
    this.root.position.set(x, y, z)
    this.root.rotation.y = yaw + Math.PI
    const target = Math.min(1, speed / 2.5)
    this.moving += (target - this.moving) * Math.min(1, dt * 10)
    if (this.mixer) {
      const run = this.clips.get('run')
      this.clips.get('idle')?.setEffectiveWeight(1 - this.moving)
      run?.setEffectiveWeight(this.moving).setEffectiveTimeScale((reverse ? -1 : 1) * Math.max(0.6, speed / CLIP_SPEED))
      // Start the fade once. Restarting it every frame keeps the pose active forever.
      if (this.shooting > 0) {
        this.shooting = Math.max(0, this.shooting - dt)
        if (this.shooting === 0) this.clips.get('shoot')?.fadeOut(0.15)
      }
      this.mixer.update(dt)
    } else {
      this.phase += dt * speed * 2.2
      this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.06 * this.moving
      this.body.rotation.x = 0.12 * this.moving
    }
    if (this.pose) {
      if (crouched) this.pose.apply(dt, speed)
    } else {
      // Unrigged loading placeholder.
      this.body.scale.y = crouched ? (PLAYER.height - PLAYER.crouchDrop) / PLAYER.height : 1
    }
    this.arms?.faceTravel(this.heading)
    const motion = localGesture ?? this.gesture
    const knife = isKnife(this.gun.name) && this.gun.children[0].children[0]?.name === 'KnifeAsset'
    if (knife) {
      if (!localGesture) motion.advance(dt)
      this.arms?.apply(motion, dt, speed, pitch)
    }
    // The gun follows the hand and points where the player aims, whatever the axes of the bone are.
    if (this.bone) {
      this.root.updateWorldMatrix(true, false)
      this.bone.getWorldPosition(hand)
      this.gun.position.copy(this.root.worldToLocal(hand))
      if (knife && this.fingers) this.gun.position.lerp(this.root.worldToLocal(this.fingers.getWorldPosition(hand)), 0.62)
    } else this.gun.position.set(-0.24, 1.28 - (crouched ? PLAYER.crouchDrop : 0), 0.32)
    this.gun.rotation.set(-pitch, 0, knife ? 0.73 : 0)
    if (isKnife(this.gun.name)) {
      this.pulseTime = Math.max(0, this.pulseTime - dt)
      posePulse(this.gun.children[0], this.pulseTime, false, motion)
    }
    if (knife && motion.streak && this.gun.visible) this.trail?.update(this.gun.children[0], dt, this.gun)
    else this.trail?.clear()
  }

  muzzle(out: Vector3): Vector3 {
    return out.set(0, 0.02, 0.45).applyEuler(this.gun.rotation).add(this.gun.position).applyMatrix4(this.root.matrixWorld)
  }
}
