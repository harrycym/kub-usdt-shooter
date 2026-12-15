import * as T from 'three'
import { GUN, KEY, PLAYER, SPAWNS, newPlayerState, stepPlayer, raycast } from '@killpot/shared'
import { createLook } from './index'

const canvas = document.querySelector('canvas')!
const status = document.querySelector('output')!
const params = new URLSearchParams(location.search)
const renderer = new T.WebGLRenderer({ canvas, antialias: true })
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(75, 1, 0.05, 90)
scene.add(camera)
let mobile =
  params.get('quality') === 'mobile' || (!params.has('quality') && matchMedia('(pointer:coarse)').matches)
const look = await createLook({ renderer, scene, camera, quality: mobile ? 'mobile' : 'high' })
const resize = () => look.resize(innerWidth, innerHeight)
addEventListener('resize', resize)
resize()
const player = newPlayerState()
let flying = false,
  muted = false,
  gold = false,
  pressed = false,
  clicked = false
const keys = new Set<string>()
const views = [
  ...SPAWNS,
  { x: 0, y: 3, z: 7.4, yaw: Math.PI / 2 },
  { x: -3.7, y: 0, z: -7, yaw: -Math.PI / 2 },
  { x: -3.3, y: 0, z: -0.8, yaw: -1.78 },
  { x: -9, y: 0, z: -2.1, yaw: -1.84 },
  { x: -11, y: 0, z: 3.6, yaw: 1.36 },
]
function go(index: number) {
  Object.assign(player, newPlayerState(), views[index - 1] ?? views[11])
  player.pitch = index === 11 ? 0.37 : index === 12 ? 0.081 : 0
}
go(Number(params.get('view') ?? 12))
look.setPot(160)
status.hidden = params.has('clean')
addEventListener('keydown', (e) => {
  keys.add(e.code)
  if (e.repeat) return
  if (/^Digit[1-8]$/.test(e.code)) go(Number(e.key))
  if (e.code === 'KeyH') status.hidden = !status.hidden
  if (e.code === 'KeyF') {
    flying = !flying
    look.weapon.setVisible(!flying)
    if (!flying) go(12)
  }
  if (e.code === 'KeyG') look.weapon.setSkin((gold = !gold) ? 'gold' : 'default')
  if (e.code === 'KeyM') look.audio.setMuted((muted = !muted))
  if (e.code === 'KeyP') look.setQuality((mobile = !mobile) ? 'mobile' : 'high')
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('blur', () => {
  keys.clear()
  pressed = false
})
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId)
  pressed = clicked = true
}
canvas.onpointerup = canvas.onpointercancel = () => {
  pressed = false
}
canvas.onpointermove = (e) => {
  if (!pressed && e.pointerType !== 'mouse') return
  player.yaw -= e.movementX * 0.0025
  player.pitch = T.MathUtils.clamp(player.pitch - e.movementY * 0.0025, -1.48, 1.48)
}
const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b))
let last = performance.now(),
  foot = 0
const dir = new T.Vector3()
function frame(now: number) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000))
  last = now
  const right = axis('KeyD', 'KeyA'),
    forward = axis('KeyW', 'KeyS')
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ')
  if (flying) {
    camera.translateX(right * dt * 6)
    camera.translateZ(-forward * dt * 6)
    camera.position.y += axis('KeyE', 'KeyQ') * dt * 6
  } else {
    const flags =
      (pressed || clicked ? KEY.fire : 0) |
      (keys.has('KeyR') ? KEY.reload : 0) |
      (keys.has('Space') ? KEY.jump : 0) |
      (keys.has('ShiftLeft') ? KEY.run : 0)
    clicked = false
    const step = stepPlayer(
      player,
      { keys: flags, right: right * 100, forward: forward * 100, yaw: player.yaw, pitch: player.pitch },
      dt,
    )
    camera.position.set(player.x, player.y + PLAYER.eyes, player.z)
    const speed = Math.hypot(player.vx, player.vz)
    look.weapon.setMove(speed)
    look.weapon.setAmmo(player.ammo)
    foot += speed * dt
    if (foot > 2 && player.ground) {
      look.audio.play('step')
      foot = 0
    }
    if (step.reloadStarted) {
      look.weapon.reload(GUN.reload)
      look.audio.play('reload')
    }
    if (step.fired) {
      look.weapon.fire()
      look.audio.play('shot')
      camera.getWorldDirection(dir)
      const o = camera.position
      const hit = raycast(o.x, o.y, o.z, dir.x, dir.y, dir.z, 55)
      const end = o.clone().addScaledVector(dir, hit?.distance ?? 55)
      look.fx.shot(o, end, true)
      if (hit) {
        look.fx.impact(end, new T.Vector3(hit.nx, hit.ny, hit.nz))
        look.audio.play('impact', end)
      }
    }
  }
  look.update(dt)
  look.render()
  const info = renderer.info.render
  status.textContent = [
    mobile ? 'Mobile' : 'High',
    info.triangles + ' tris',
    info.calls + ' calls',
    'WASD · F fly · Q/E height · 1 to 8 spawn · G gold · R reload · P quality · M mute · H hide',
  ].join('   ')
  canvas.dataset.ready = 'true'
}
renderer.setAnimationLoop(frame)
if (import.meta.env.DEV) Object.assign(window, { preview: { go, look, scene, camera, renderer, frame } })
