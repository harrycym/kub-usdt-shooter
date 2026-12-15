import { Vector3, type PerspectiveCamera } from 'three'
import type { Look, SoundName } from './index'

type Mix = (time: number, noise: number, metal: number) => number
const tau = 2 * Math.PI
const ping = (t: number, f: number, decay: number) =>
  t < 0 ? 0 : Math.sin(t * tau * f) * Math.exp(-t * decay)
const click = (t: number, n: number) => (t < 0 ? 0 : (n * 0.41 + ping(t, 721, 73)) * Math.exp(-t * 65))

const voices: Record<SoundName, [number, Mix]> = {
  ping: [0.24, (t) => 0.2 * ping(t, 821, 18) + 0.095 * ping(t, 1232, 17)],
  multi: [0.69, (t) => 0.19 * (ping(t, 440, 10) + ping(t - 0.073, 554, 10) + ping(t - 0.146, 659, 10) + ping(t - 0.22, 880, 9))],
  magnet: [
    0.44,
    (t) => Math.sin(Math.PI * t / 0.44) * (0.13 * Math.sin(tau * t * (520 - 500 * t)) +
      0.06 * Math.sin(tau * t * (690 - 630 * t))) + 0.08 * ping(t - 0.22, 990, 18),
  ],
  spring: [0.39, (t) => 0.21 * Math.sin(2 * Math.PI * (215 * t + 925 * t * t)) * Math.exp(-t * 8)],
  warp: [
    0.52,
    (t, n) => Math.sin(Math.PI * t / 0.52) * (n * 0.13 + Math.sin(tau * t * (132 + 295 * t)) * 0.2 +
      Math.sin(tau * t * (198 + 443 * t)) * 0.08),
  ],
  break: [
    0.80,
    (t, n, m) => 0.29 * ping(t, 93, 16) + m * 0.35 * Math.exp(-9 * t) +
      0.22 * click(t - 0.04, n) + 0.12 * ping(t - 0.055, 427, 16) +
      0.14 * click(t - 0.16, n) + 0.08 * ping(t - 0.27, 811, 16) +
      0.16 * click(t - 0.31, n) + 0.07 * click(t - 0.45, n),
  ],
  swing: [
    0.33,
    (t, n, m) => {
      const air = Math.exp(-(((t - 0.135) / 0.057) ** 2))
      return air * (0.27 * m + 0.042 * n + 0.055 * Math.sin(tau * (310 * t - 450 * t * t)))
    },
  ],
  shot: [
    0.62,
    (t, n, m) =>
      0.44 * Math.sin(tau * (48 * t + 3.4 * (1 - Math.exp(-64 * t)))) * Math.exp(-14 * t) +
      0.39 * n * Math.exp(-37 * t) +
      0.16 * m * Math.exp(-15 * t) +
      0.22 * Math.sin(tau * (140 * t + 21 * (1 - Math.exp(-43 * t)))) * Math.exp(-24 * t) +
      0.12 * click(t - 0.089, n),
  ],
  impact: [
    0.46,
    (t, n, m) =>
      n * 0.33 * Math.exp(-98 * t) +
      m * 0.23 * Math.exp(-22 * t) +
      0.085 * ping(t, 2312, 16) +
      0.065 * ping(t, 3671, 19),
  ],
  step: [
    0.34,
    (t, n, m) =>
      0.18 * ping(t, 92, 29) +
      0.05 * ping(t, 321, 29) +
      0.09 * m * Math.exp(-21 * t) +
      0.08 * click(t - 0.048, n),
  ],
  reload: [
    0.88,
    (t, n, m) =>
      0.28 * (click(t, n) + click(t - 0.076, n) + click(t - 0.42, n) + click(t - 0.57, n)) +
      0.24 * m * Math.exp(-Math.abs(t - 0.32) * 13) +
      0.13 * ping(t - 0.57, 177, 29) +
      0.05 * ping(t - 0.6, 1175, 19),
  ],
  death: [
    1.16,
    (t, n, m) => (Math.sin(tau * (62 * t - 20 * t * t)) * 0.32 + m * 0.29 + n * 0.09) * Math.exp(-t * 4.7),
  ],
  hit: [0.22, (t, n) => 0.2 * ping(t, 807, 32) + 0.09 * click(t, n)],
  kill: [
    0.76,
    (t) => 0.15 * ping(t, 880, 12) + 0.14 * ping(t - 0.078, 1320, 9) + 0.075 * ping(t - 0.085, 1760, 8),
  ],
}

export function sound(camera: PerspectiveCamera): Look['audio'] & { update(): void } {
  let ctx: AudioContext | undefined
  let master: GainNode, bus: GainNode
  let muted = false
  const sounds = new Map<SoundName, AudioBuffer>()
  const right = new Vector3(),
    offset = new Vector3(),
    origin = new Vector3()
  function update() {
    if (!ctx || muted) return
    camera.getWorldPosition(origin)
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize()
  }

  function start(ac: AudioContext) {
    master = ac.createGain()
    master.gain.value = muted ? 0 : 0.68
    master.connect(ac.destination)
    bus = ac.createGain()
    bus.connect(master)
    const room = ac.createConvolver()
    const returnGain = ac.createGain()
    returnGain.gain.value = 0.17
    const ir = ac.createBuffer(2, Math.floor(ac.sampleRate * 0.91), ac.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const channel = ir.getChannelData(ch)
      for (let i = 0; i < channel.length; i++) {
        const t = i / ac.sampleRate
        channel[i] = t < 0.018 ? 0 : (Math.random() - 0.5) * Math.exp(-t * 7)
      }
      for (const ms of [23, 51, 76, 117]) channel[Math.floor(((ms + ch * 2) * ac.sampleRate) / 1000)] += 4
    }
    room.buffer = ir
    bus.connect(room).connect(returnGain).connect(master)
    for (const [name, [length, mix]] of Object.entries(voices)) {
      const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * length), ac.sampleRate)
      const pcm = b.getChannelData(0)
      let low = 0,
        mid = 0
      for (let i = 0; i < pcm.length; i++) {
        const n = Math.random() * 2 - 1
        low += (n - low) * 0.036
        mid += (n - mid) * 0.28
        pcm[i] = mix(i / ac.sampleRate, n, (mid - low) * 1.9) * Math.min(1, i / 16, (pcm.length - i) / 280)
      }
      sounds.set(name as SoundName, b)
    }
    // Integer cycles form a seamless 12 second motor loop with two detuned drones.
    const bed = ac.createBuffer(2, ac.sampleRate * 12, ac.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const pcm = bed.getChannelData(ch)
      let air = 0
      for (let i = 0; i < pcm.length; i++) {
        const t = (tau * i) / pcm.length
        air += (Math.random() - 0.5 - air) * 0.016
        pcm[i] =
          0.025 * Math.sin(t * 494 + ch) +
          0.014 * Math.sin(t * 660) +
          (0.012 * Math.sin(t * 989) + 0.037 * air) * (0.65 + 0.35 * Math.sin(t * 3 + ch)) +
          0.006 * Math.sin(1320 * t + 0.2 * Math.sin(t * 48))
      }
    }
    const motor = ac.createBufferSource()
    motor.buffer = bed
    motor.loop = true
    motor.connect(master)
    motor.start()
    update()
  }

  function unlock() {
    if (!window.AudioContext) return
    if (!ctx) {
      ctx = new AudioContext()
      start(ctx)
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  }
  for (const type of ['pointerdown', 'keydown', 'touchend']) {
    window.addEventListener(type, unlock, { once: true, passive: true })
  }

  return {
    unlock,
    update,
    setMuted(value) {
      muted = value
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.68, ctx.currentTime, 0.013)
    },
    play(name, at) {
      if (!ctx || muted || ctx.state !== 'running') return
      const src = ctx.createBufferSource()
      src.buffer = sounds.get(name)!
      if (name !== 'kill') src.playbackRate.value = 0.95 + Math.random() * 0.1
      if (at) {
        offset.subVectors(at, origin)
        const distance = offset.length()
        const pan = ctx.createStereoPanner()
        pan.pan.value = offset.normalize().dot(right)
        const gain = ctx.createGain()
        gain.gain.value = 3 / (3 + distance)
        const filter = ctx.createBiquadFilter()
        filter.frequency.value = 15000 / (1 + distance * 0.19)
        src.connect(filter).connect(pan).connect(gain).connect(bus)
      } else src.connect(bus)
      src.start()
    },
  }
}
