// Keyboard, mouse and touch, turned into the same few numbers.
import { KEY, MAX_PITCH, type Command } from '@killpot/shared'
import { getState, setState } from './store.ts'

const MOUSE = 0.0022
const TOUCH = 0.0062
/** Chrome sometimes reports a huge jump when it captures the mouse. */
const BIGGEST_JUMP = 400

const round = (n: number) => Math.round(n * 1e4) / 1e4

export class Input {
  yaw = 0
  pitch = 0
  /** Slows the turn while a rival is under the crosshair. Only on touch. */
  drag = 1
  /** The touch buttons write here. */
  readonly stick = { x: 0, y: 0 }
  readonly touch = { fire: false, jump: false, reload: false }
  autoFire = false
  private readonly down = new Set<string>()
  private mouse = false
  private readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    addEventListener('keydown', (e) => {
      // Desktop menus own the keyboard until Resume captures the mouse again.
      if (!this.active || (!this.locked && !getState().touch) || e.target instanceof HTMLInputElement) return
      this.down.add(e.code)
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault()
    })
    addEventListener('keyup', (e) => this.down.delete(e.code))
    addEventListener('blur', () => this.release())
    addEventListener('mousedown', (e) => { if (e.button === 0 && this.locked) this.mouse = true })
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse = false })
    addEventListener('mousemove', (e) => {
      if (!this.locked || Math.abs(e.movementX) > BIGGEST_JUMP || Math.abs(e.movementY) > BIGGEST_JUMP) return
      this.turn(e.movementX * MOUSE, e.movementY * MOUSE)
    })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('click', () => { if (this.active && !getState().touch) this.lock() })
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.release()
      setState({ locked: this.locked })
    })
  }

  get locked(): boolean { return document.pointerLockElement === this.canvas }
  private get active(): boolean { return getState().status === 'playing' }

  /** Asks for the mouse. The browser only gives it after a click. */
  lock(): void {
    if (this.locked || getState().touch) return
    // Older Safari returns nothing instead of a promise.
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {})
  }

  unlock(): void { if (this.locked) document.exitPointerLock() }

  release(): void {
    this.down.clear()
    this.autoFire = false
    this.drag = 1
    this.mouse = this.touch.fire = this.touch.jump = this.touch.reload = false
    this.stick.x = this.stick.y = 0
  }

  /** A finger moved this many pixels over the look area. */
  swipe(dx: number, dy: number): void { this.turn(dx * TOUCH * this.drag, dy * TOUCH * this.drag) }

  private turn(x: number, y: number): void {
    const s = getState().sensitivity
    this.yaw = Math.atan2(Math.sin(this.yaw - x * s), Math.cos(this.yaw - x * s))
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - y * s))
  }

  command(): Command {
    const on = (...codes: string[]) => codes.some((c) => this.down.has(c))
    let right = (on('KeyD', 'ArrowRight') ? 100 : 0) - (on('KeyA', 'ArrowLeft') ? 100 : 0)
    let forward = (on('KeyW', 'ArrowUp') ? 100 : 0) - (on('KeyS', 'ArrowDown') ? 100 : 0)
    const push = Math.hypot(this.stick.x, this.stick.y)
    if (push > 0.12) {
      right = Math.round(this.stick.x * 100)
      forward = Math.round(this.stick.y * 100)
    }
    // On a phone, pushing the stick to the edge is running.
    const run = on('ShiftLeft', 'ShiftRight') || push > 0.92
    const fire = this.mouse || this.touch.fire || this.autoFire || on('KeyF')
    return {
      keys: (on('Space') || this.touch.jump ? KEY.jump : 0) | (run ? KEY.run : 0) | (fire ? KEY.fire : 0)
        | (on('KeyR') || this.touch.reload ? KEY.reload : 0),
      right,
      forward,
      // Rounded here, so the server computes with exactly the same numbers.
      yaw: round(this.yaw),
      pitch: round(this.pitch),
    }
  }
}
