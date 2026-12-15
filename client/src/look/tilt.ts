// Render the authoritative pinball stream with the same interpolation delay as remote players.
import * as T from 'three'
import { BUMPERS, GATE, NET, PIN_RADIUS, TICK_RATE, type TiltFrame } from '@killpot/shared'
import { tableEffects } from './tilt-effects.ts'
import { cabinet } from './tilt-cabinet.ts'
import { gold, mint, pink, print } from './tilt-art.ts'
import type { Look } from './index.ts'

const tau = Math.PI * 2
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

function display() {
  const map = print(1024, 256, () => {})
  const c = (map.image as HTMLCanvasElement).getContext('2d')!
  let last = ''
  const update = (frame: TiltFrame, leader = '') => {
    const count = BUMPERS.filter((_, i) => frame.lights & (1 << i)).length
    const key = count + '/' + frame.remaining + '/' + leader
    if (last === key) return
    last = key
    c.fillStyle = '#100e27'
    c.fillRect(0, 0, 1024, 256)
    const color = frame.remaining ? gold : mint
    c.fillStyle = color
    c.shadowColor = color
    c.shadowBlur = 13
    c.textAlign = 'center'
    c.font = '900 104px monospace'
    c.fillText(frame.remaining ? 'MULTIBALL  ' + String(frame.remaining).padStart(2, '0') : 'BUMPERS  ' + count + '/3', 512, 116)
    c.font = 'bold 32px monospace'
    c.fillStyle = '#ffe2e9'
    const record = leader ? 'HIGH SCORE   ' + leader.toUpperCase() : 'KICK THE BALL TO SCORE'
    c.fillText(record + (frame.remaining ? '   ×3' : ''), 512, 183, 930)
    c.shadowBlur = 0
    for (let j = 0; j < 3; j++) {
      c.fillStyle = count > j ? gold : '#3c3561'
      c.fillRect(46 + j * 316, 212, 300, 16)
    }
    c.fillStyle = '#09031f40'
    for (let i = 0; i < 256; i += 5) c.fillRect(0, i, 1024, 1)
    map.needsUpdate = true
  }
  return { map, update }
}

function tunnels(root: T.Group) {
  const material = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main(){vUv=uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);}
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float clock;
      void main() {
        vec2 p=(vUv-.5)*vec2(2.25,2.);
        float r=length(p);
        float a=atan(p.y,p.x);
        float tunnel=-log(max(.035,r))*.97-clock*.37;
        float arc = smoothstep(.78, .97, cos(29.*tunnel));
        float sparks = pow(.5+.5*cos(18.*a+8.*tunnel+clock),18.);
        vec3 col = mix(vec3(.012,.003,.066),vec3(.01,.47,.67),r*.64);
        col+=vec3(.05,.68,.86)*(arc*.86+sparks*.4)*min(1.,r*2.);
        col+=vec3(.4,.07,.79)*pow(1.-min(1.,r),3.);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }
    `,
  })
  for (const s of [-1, 1]) {
    const gate = new T.Mesh(new T.PlaneGeometry(4.14, 3.39), material)
    gate.rotation.y = -s * Math.PI / 2
    gate.position.set(s * (GATE.edge + 0.42), 1.66, 0)
    root.add(gate)
  }
  return (time: number) => { material.uniforms.clock.value = reduced ? 0 : time }
}

function silver() {
  // Curved reflections of the rails and overhead strips in a small matcap.
  const matcap = print(256, 256, c => {
    const image = c.createImageData(256, 256)
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
      const x = (i - 128) / 128, y = (128 - j) / 128
      const f = Math.sqrt(Math.max(0, 1 - x * x - y * y))
      const u = Math.atan2(2 * x * f, 2 * f * f - 1), v = 2 * y * f
      const bands = Math.max(0, Math.cos(5 * u + v)) ** 6
      const a = 90 + 100 * v + 160 * (1 - f) + 160 * Math.exp(-120 * (v + 0.15) ** 2)
      const b = (v > 0.48 ? 175 : 90 * bands) + 225 * Math.exp(-480 * (v - 0.38) ** 2)
      const t = Math.max(0, (1 - f) ** 3)
      image.data.set([a + b + 120 * Math.max(0, x), a + b + 140 * Math.max(0, -x), a + b + 90 + 140 * t, 255], 4 * (256 * j + i))
    }
    c.putImageData(image, 0, 0)
  })
  return new T.MeshMatcapMaterial({ matcap })
}

export function createTilt(glow: T.Texture, audio: Look['audio'], pot: T.Texture) {
  const root = new T.Group()
  root.name = 'Tilt'
  const screen = display()
  const paddles = cabinet(root, glow, screen.map, pot)
  const gate = tunnels(root)
  const fx = tableEffects(root, glow, reduced)
  const rim = new T.TorusGeometry(1.4, 0.064, 8, 48)
  const bumpers = BUMPERS.map(({ x, z }) => {
    const hoop = new T.Mesh(rim, new T.MeshBasicMaterial({ color: pink }))
    hoop.rotation.x = -Math.PI / 2
    hoop.position.set(x, 0.07, z)
    const flare = new T.Sprite(new T.SpriteMaterial({ color: gold, map: glow, blending: T.AdditiveBlending, depthWrite: false }))
    flare.scale.set(4, 3.2, 1)
    flare.position.set(x, 1.1, z)
    root.add(hoop, flare)
    return { hoop, flare, on: false, strength: 0 }
  })
  const mat = silver()
  const sphere = new T.SphereGeometry(PIN_RADIUS, 32, 20)
  const shadow = new T.MeshBasicMaterial({ map: glow, color: 0x07021a, transparent: true, depthWrite: false })
  const balls = [mint, pink, gold].map(color => {
    const holder = new T.Group()
    const item = new T.Mesh(sphere, mat)
    item.position.y = PIN_RADIUS
    const shadowPlane = new T.Mesh(new T.PlaneGeometry(3.2, 3.2), shadow)
    shadowPlane.rotation.x = -Math.PI / 2
    shadowPlane.position.y = 0.019
    const light = new T.Sprite(new T.SpriteMaterial({ map: glow, color,
      transparent: true, opacity: 0.92, blending: T.AdditiveBlending, depthWrite: false }))
    light.position.y = 0.54
    light.scale.setScalar(3)
    const mark = new T.Mesh(new T.TorusGeometry(0.543, 0.026, 6, 32), new T.MeshBasicMaterial({ color }))
    item.add(mark)
    holder.add(item, shadowPlane, light)
    root.add(holder)
    return { holder, item, light }
  })
  const empty: TiltFrame = { scores: {}, balls: [], lights: 0, remaining: 0, flips: 0, chime: 0, tag: 0 }
  const frames: { k: number; state: TiltFrame; leader: string; viewer: number }[] = []
  let clock = 0, lastTime = 0, previous = empty, sampled = -1
  function reset() {
    frames.length = 0
    fx.reset()
    sampled = -1
    lastTime = 0
    previous = empty
    screen.update(empty)
    for (const b of balls) b.holder.visible = false
    paddles(0, 1)
    for (const p of bumpers) {
      p.on = false
      p.strength = 0
      p.hoop.material.color.set(pink)
      p.hoop.position.y = 0.07
      p.flare.material.opacity = 0.04
    }
  }
  reset()
  function push(k: number, state: TiltFrame, leader = '', viewer = 0) {
    // A warmup may restart the table while the room clock keeps advancing.
    const last = frames.at(-1)
    const old = last?.state.balls[0], ball = state.balls[0]
    const jumped = last && old && ball && Math.hypot(old[0] - ball[0], old[1] - ball[1]) > 1 + 0.51 * (k - last.k)
    if (!last || k <= last.k || jumped || Math.abs(clock - k) > 12) {
      frames.length = 0
      fx.reset()
      sampled = -1
      clock = k - NET.blendSeconds * TICK_RATE
      previous = state
    }
    frames.push({ k, state, leader, viewer })
    if (frames.length > 14) frames.shift()
  }

  // Sample every consumed snapshot once. A low render rate should not lose a one-tick effect.
  function sample(frame: typeof frames[number]) {
    if (frame.k <= sampled || frame.k > clock) return
    sampled = frame.k
    fx.sample(frame.k, frame.state, frame.viewer)
    if (frame.state.effects?.some(e => e[0] === 'magnet')) audio.play('magnet')
  }
  function update(time: number, camera: T.PerspectiveCamera, mobile: boolean) {
    const dt = lastTime ? Math.min(0.1, time - lastTime) : 0
    lastTime = time
    gate(time)
    if (!frames.length) return
    const latest = frames[frames.length - 1].k
    clock = Math.min(latest, clock + dt * TICK_RATE)
    clock += Math.max(0, latest - clock - NET.blendSeconds * TICK_RATE) * 0.08
    while (frames.length > 1 && frames[1].k <= clock) sample(frames.shift()!)
    sample(frames[0])
    const { k, state } = frames[0]
    const next = frames[1] ?? frames[0]
    const blend = T.MathUtils.clamp((clock - k) / Math.max(1, next.k - k), 0, 1)
    if (!previous.remaining && state.remaining) audio.play('multi')
    else if (previous.chime < state.chime) audio.play('ping')
    paddles(state.flips, dt)
    screen.update(state, frames[0].leader)
    fx.update(clock, state, camera, mobile)
    for (let i = 0; i < bumpers.length; i++) {
      const p = bumpers[i]
      const on = state.remaining > 0 || !!(state.lights & (1 << i))
      if (!p.on && on) p.strength = 1
      p.on = on
      p.strength = Math.max(0, p.strength - dt * 1.7)
      p.hoop.material.color.set(on ? gold : pink)
      p.hoop.position.y = on ? 0.83 + (reduced ? 0 : 0.06 * Math.sin(4 * time)) : 0.07
      p.flare.material.opacity = (on ? 0.32 : 0.04) + (reduced ? 0 : p.strength * 0.65)
    }
    for (let i = 0; i < balls.length; i++) {
      const { holder, item, light } = balls[i]
      const a = state.balls[i]
      if (!a) { holder.visible = false; continue }
      const b = next.state.balls[i] ?? a
      const x = a[0] + (b[0] - a[0]) * blend, z = a[1] + (b[1] - a[1]) * blend
      if (holder.visible) {
        item.rotateOnWorldAxis(axisX, (z - holder.position.z) / PIN_RADIUS)
        item.rotateOnWorldAxis(axisZ, (holder.position.x - x) / PIN_RADIUS)
      }
      holder.position.set(x, 0, z)
      holder.visible = true
      light.material.opacity = state.tag !== previous.tag ? 1 : 0.68
    }
    previous = state
  }
  return { root, push, update, reset }
}
const axisX = new T.Vector3(1, 0, 0), axisZ = new T.Vector3(0, 0, 1)
