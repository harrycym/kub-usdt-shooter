import * as T from 'three'
import type { Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { createRift } from './rift.ts'
import { loadRings, type MapPart } from './rings.ts'
import { separateCargo } from './freight.ts'
import { createPanelView } from './panels.ts'
import { SOLIDS, INTACT, cargo, GUN, type MapId, type TiltFrame } from '@killpot/shared'
import { createTilt } from './tilt.ts'
import { atmosphere } from './air'
import { sound } from './audio'
import { effects } from './effects'
import { createFeedback } from './feedback'
import { digits, environment, glowTexture, steel, surface } from './finish'

export type Quality = 'mobile' | 'high'
export type SkinId = 'default' | 'gold'
export type SoundName = 'break' | 'magnet' | 'spring' | 'warp' | 'ping' | 'multi' | 'swing' | 'shot' | 'impact' | 'hit' | 'kill' | 'death' | 'reload' | 'step'

export interface Look {
  selectMap(id: MapId): void
  dockState(panels: number | undefined, cracked: number | undefined, tick: number, reset?: boolean): number
  pinball(k: number, state: TiltFrame, leader: string, viewer: number): void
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
    setVisible(v: boolean, amount?: number): void
  }
  fx: ReturnType<typeof createFeedback>['fx'] & {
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

export interface LookOptions {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  quality: Quality
}

function emergencyHull() {
  const group = new T.Group()
  const steel = new T.MeshStandardMaterial({ color: 0x84928f })
  for (const { name, min, max } of SOLIDS) {
    if (name.startsWith('crate_step_')) continue // detailPass draws these even without the GLB.
    const a = new T.Vector3(...min),
      b = new T.Vector3(...max)
    const size = b.clone().sub(a)
    const mesh = new T.Mesh(new T.BoxGeometry(size.x, size.y, size.z), steel)
    mesh.position.addVectors(a, b).multiplyScalar(0.5)
    if (cargo(name)) mesh.userData.freight = true
    group.add(mesh)
  }
  return group
}

type Manifest = {
  // lightmapPhone: a 2048 px copy made at build time (vite.config.ts), for phones.
  // parts: the map cut into rings at build time (tools/split-map.mjs); then there is no single `file`.
  map?: { arena?: { file?: string; lightmap: string; lightmapPhone?: string; parts?: MapPart[] } }
  weapons?: Partial<Record<'gun' | 'gold', { firstPerson: string }>>
}

export async function createLook({ renderer, scene, camera, quality }: LookOptions): Promise<Look> {
  const audio = sound(camera)
  const base = '/models/'
  const files: Manifest = await fetch(base + 'manifest.json')
    .then((r) => r.json())
    .catch(() => ({}))
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  async function model(file?: string) {
    if (!file) return
    try {
      return (await loader.loadAsync(base + file)).scene
    } catch (error) {
      console.warn('Unable to load ' + file, error)
    }
  }
  // A map in rings: Start waits for ring 1 only, the rest streams in at the end of this function.
  let more: Awaited<ReturnType<typeof loadRings>>['more'] | undefined
  async function rings(parts: MapPart[]) {
    try {
      const loaded = await loadRings(loader, base, parts)
      more = loaded.more
      return loaded.root
    } catch (error) {
      console.warn('Unable to load ' + parts[0]?.file, error)
    }
  }
  const arena = files.map?.arena
  const lightmap = (quality === 'mobile' && arena?.lightmapPhone) || arena?.lightmap
  const [map, fullLight, plain, gold] = await Promise.all([
    arena?.parts?.length ? rings(arena.parts) : model(arena?.file),
    lightmap
      ? new T.TextureLoader().loadAsync(base + lightmap).catch(() => undefined)
      : undefined,
    model(files.weapons?.gun?.firstPerson),
    model(files.weapons?.gold?.firstPerson),
  ])
  let light: T.Texture | undefined = fullLight
  if (light) {
    // Avoid the full-resolution GPU copy on smaller devices.
    if (quality === 'mobile' && fullLight && fullLight.image.width > 2048) {
      const half = document.createElement('canvas')
      half.width = half.height = 2048
      const ctx = half.getContext('2d')
      if (ctx) {
        ctx.drawImage(fullLight.image, 0, 0, 2048, 2048)
        light.dispose()
        light = new T.CanvasTexture(half)
      }
    }
    light.flipY = false
    light.channel = 1
    light.colorSpace = T.SRGBColorSpace
    light.anisotropy = 4
  }
  const foundry = new T.Group()
  foundry.name = 'Foundry'
  const hull = map ?? emergencyHull()
  foundry.add(hull)
  scene.add(foundry)
  const lighting = environment(scene, renderer)
  const detail = steel()
  const glow = glowTexture()
  const air = atmosphere(foundry, camera, glow, detail)
  const indoor = { fog: scene.fog, background: scene.background }
  const haze = new T.FogExp2(0x372359, 0.016)
  let table: ReturnType<typeof createTilt> | undefined
  let lab: ReturnType<typeof createRift> | undefined
  const mist = new T.FogExp2(0x35546c, 0.020)
  let panels: ReturnType<typeof createPanelView> | undefined
  let setCargo: ReturnType<typeof separateCargo> | undefined
  const dock = new T.Group()
  dock.visible = false
  dock.name = 'Drydock'
  foundry.add(dock)
  function selectMap(id: MapId) {
    const demolition = id === 'drydock'
    if (demolition && !panels) {
      if (map) setCargo = separateCargo(map)
      panels = createPanelView(dock, (gone, at) => audio.play(gone ? 'break' : 'impact', at))
    }
    if (demolition !== dock.visible) {
      dock.visible = demolition
      setCargo?.(demolition)
      if (!map) hull.children.forEach(c => { if (c.userData.freight) c.visible = !demolition })
      const steps = foundry.getObjectByName('CrateSteps')
      if (steps) steps.visible = !demolition
    }
    if (demolition) panels?.sync(INTACT, 0, -1, true)
    const arcade = id === 'tilt'
    if (arcade && !table) {
      table = createTilt(glow, audio, counter.mesh.material.map!)
      scene.add(table.root)
    }
    if (table) { table.root.visible = arcade; table.reset() }
    if (id === 'rift' && !lab) {
      lab = createRift(glow)
      scene.add(lab.root)
    }
    if (lab) lab.root.visible = id === 'rift'
    counter.mesh.visible = aura.visible = !arcade
    foundry.visible = id === 'foundry' || demolition
    scene.fog = arcade ? haze : id === 'rift' ? mist : indoor.fog
    scene.background = arcade ? null : indoor.background
  }
  const layers = [...(map ? [surface(map, detail, light)] : [])]
  const counter = digits('#ffb340', true)
  counter.mesh.position.set(0, 3.29, 0)
  counter.mesh.scale.setScalar(1.45)
  scene.add(counter.mesh)
  const aura = new T.Sprite(
    new T.SpriteMaterial({
      map: glow,
      color: 0xff7b14,
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.6,
    }),
  )
  aura.position.set(0, 2.78, 0)
  aura.scale.set(3.4, 3.2, 1)
  scene.add(aura)

  const mount = new T.Group()
  const view = new T.PerspectiveCamera(62, 1, 0.008, 4)
  camera.add(mount)
  mount.visible = false
  const readout = digits('#6effff', false)
  readout.mesh.rotation.y = Math.PI
  readout.mesh.scale.set(0.054, 0.061, 1)
  readout.set(GUN.magazine)
  const flash = new T.Sprite(
    new T.SpriteMaterial({
      map: glow,
      color: 0x9fffff,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  for (const mesh of [plain, gold])
    if (mesh) {
      layers.push(surface(mesh, detail))
      mount.add(mesh)
    }
  let selected: T.Object3D | undefined
  function setSkin(id: SkinId) {
    selected = id === 'gold' ? (gold ?? plain) : (plain ?? gold)
    if (plain) plain.visible = selected === plain
    if (gold) gold.visible = selected === gold
    selected?.getObjectByName('readout')?.add(readout.mesh)
    selected?.getObjectByName('muzzle')?.add(flash)
  }
  setSkin('default')
  let raise = 1,
    visible = true,
    kick = 0,
    velocity = 0,
    burst = 0,
    load = 0,
    reloadTime = 1
  let speed = 0,
    stride = 0,
    walk = 0,
    time = 0,
    yawLag = 0,
    pitchLag = 0
  const last = camera.quaternion.clone()
  const relative = new T.Quaternion()
  const muzzle = new T.Vector3()
  const feedback = createFeedback(scene)
  const sparks = effects(scene, glow, () => {
    if (!visible || !selected) return camera.getWorldPosition(muzzle)
    flash.getWorldPosition(muzzle)
    // Project the first-person tip back to the world camera's field of view.
    camera.worldToLocal(muzzle)
    const ratio = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((view.fov * Math.PI) / 360)
    muzzle.x *= ratio
    muzzle.y *= ratio
    return camera.localToWorld(muzzle)
  })
  function updateWeapon(dt: number) {
    relative.copy(last).invert().multiply(camera.quaternion)
    last.copy(camera.quaternion)
    yawLag = T.MathUtils.clamp((yawLag + relative.y) * Math.exp(-dt * 12), -0.11, 0.11)
    pitchLag = T.MathUtils.clamp((pitchLag + relative.x) * Math.exp(-dt * 12), -0.1, 0.1)
    walk = T.MathUtils.damp(walk, Math.min(1, speed / 6), 10, dt)
    stride += dt * (5.7 + speed * 0.83)
    // Exact critically damped spring, stable even at a low frame rate.
    const a = velocity + 27 * kick,
      damp = Math.exp(-27 * dt)
    velocity = (velocity - 27 * dt * a) * damp
    kick = (kick + dt * a) * damp
    // Animate the foreground layer only. Never change the world projection.
    const scale = feedback.minimal() ? 0.18 : 1
    const pulse = Math.min(kick, 0.063) * scale
    const tilt = Math.sin((Math.PI * load) / reloadTime) ** 2
    load = Math.max(0, load - dt)
    mount.position.set(
      0.166 + scale * (0.014 * walk * Math.cos(stride) + yawLag * 0.24) - 0.06 * tilt,
      -0.228 - (1 - raise) * 0.38 +
        pulse * 0.18 + scale * (0.0027 * Math.sin(2 * time) +
        walk * 0.009 * Math.sin(stride * 2)) -
        0.074 * tilt -
        0.18 * pitchLag * scale,
      -0.492 + pulse + 0.055 * tilt,
    )
    mount.rotation.set(
      -0.037 - pulse * 2.05 - 0.27 * tilt + pitchLag * 0.38 * scale,
      Math.PI + 0.121 + yawLag * 0.5 * scale + 0.27 * tilt,
      0.024 - 0.54 * tilt + walk * 0.014 * Math.cos(stride) * scale,
      'YXZ',
    )
    flash.visible = burst > 0
    flash.scale.setScalar((0.4 * burst * scale) / 0.067)
    burst = Math.max(0, burst - dt)
  }

  let width = 0,
    height = 0
  function resize(w: number, h: number) {
    width = w
    height = h
    camera.aspect = view.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
    view.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'mobile' ? 1 : 1.5))
    renderer.setSize(w, h, false)
  }
  let reflection: T.Texture | undefined
  function setQuality(q: Quality) {
    quality = q
    const high = q === 'high'
    reflection = lighting(high)
    for (const layer of layers) layer(high, reflection)
    if (width && height) resize(width, height)
  }
  setQuality(quality)
  air(0, quality === 'high')
  updateWeapon(0)
  // Later rings get the same finish, and their shaders are built before they show, so nothing stutters.
  void more?.(async (part) => {
    const layer = surface(part, detail, light)
    layers.push(layer)
    layer(quality === 'high', reflection)
    await renderer.compileAsync(part, camera, scene).catch(() => undefined)
  }).then(() => {
    // The floor's reflection was taken while only ring 1 was in.
    if (quality === 'high' && map) lighting(true, map)
  })
  return {
    resize,
    setQuality,
    selectMap,
    dockState(mask, marks, k, reset) { return panels?.sync(mask, marks, k, reset) ?? INTACT },
    pinball(k, frame, leader, viewer) { table?.push(k, frame, leader, viewer) },
    setPot: counter.set,
    audio,
    fx: { ...sparks.fx, ...feedback.fx },
    weapon: {
      setSkin,
      setAmmo: readout.set,
      setMove(value) {
        speed = Math.max(0, value)
      },
      setVisible(value, amount = 1) {
        raise = amount
        visible = value
        if (!value) kick = velocity = burst = 0
      },
      fire() {
        velocity = Math.min(velocity + 4.15, 4.4)
        burst = 0.067
      },
      reload(seconds) {
        load = reloadTime = Math.max(0.01, seconds)
      },
    },
    update(seconds) {
      const dt = T.MathUtils.clamp(seconds, 0, 0.1)
      time += dt
      counter.mesh.quaternion.copy(camera.quaternion)
      counter.mesh.position.y = 3.27 + Math.sin(time * 1.85) * 0.046
      if (dock.visible) panels?.update(dt, camera.position)
      if (foundry.visible) air(time, quality === 'high')
      else if (lab?.root.visible) lab.update(time)
      else if (table?.root.visible) table.update(time, camera, quality === 'mobile')
      updateWeapon(dt)
      sparks.update(dt, camera)
      feedback.update(dt)
      audio.update()
    },
    render() {
      const reset = renderer.info.autoReset
      const clear = renderer.autoClear
      if (reset) renderer.info.reset()
      renderer.info.autoReset = false
      try {
        renderer.render(scene, camera)
        if (!visible || !selected) return
        renderer.autoClear = false
        renderer.clearDepth()
        camera.matrixWorld.decompose(view.position, view.quaternion, view.scale)
        mount.visible = true
        mount.updateWorldMatrix(true, true)
        renderer.render(mount, view)
      } finally {
        mount.visible = false
        renderer.info.autoReset = reset
        renderer.autoClear = clear
      }
    },
  }
}
