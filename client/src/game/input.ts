// Keyboard, mouse and touch, turned into the same few numbers.
import { KEY, MAX_PITCH, type Command } from '@killpot/shared'
import { actions, held, matches } from './bindings.ts'
import { getState, setState } from './store.ts'
import { DesktopZoom } from './zoom.ts'

const MOUSE = 0.0022
const TOUCH = 0.0062
/** Chrome sometimes reports a huge jump when it captures the mouse. */
const BIGGEST_JUMP = 400

const round = (n: number) => Math.round(n * 1e4) / 1e4

export class Input {
  yaw = 0
  pitch = 0
  /** The touch buttons write here. */
  readonly stick = { x: 0, y: 0 }
  readonly touch = { fire: false, jump: false, reload: false, crouch: false }
  private taps = 0
  private readonly down = new Set<string>()
  readonly zoom = new DesktopZoom()
  private mouse = false
  private readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, changeView: () => void) {
    this.canvas = canvas
    addEventListener('keydown', (e) => {
      // Desktop menus own the keyboard until Resume captures the mouse again.
      if (!this.active || (!this.locked && !getState().touch) || e.isComposing || e.altKey) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input, textarea, select'))) return
      // Only the explicitly bound left Command key can start a crouch during captured play.
      if (e.metaKey || e.code === 'MetaLeft') {
        if (!this.locked || !matches('crouch', 'MetaLeft')) return
        if (e.code !== 'MetaLeft' && (!this.down.has('MetaLeft') || !actions.some(a => matches(a, e.code)))) return
        e.preventDefault()
      } else if (e.code.startsWith('Control') || e.ctrlKey) e.preventDefault()
      if (e.repeat && !this.down.has(e.code)) return
      if (this.locked && !e.repeat && matches('camera', e.code)) {
        e.preventDefault()
        changeView()
        return
      }
      this.down.add(e.code)
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      // macOS can omit keyup for letters released while Command is held.
      if (this.down.delete(e.code) && e.code === 'MetaLeft') {
        for (const code of this.down) {
          if (!code.startsWith('Shift') && !code.startsWith('Control')) this.down.delete(code)
        }
      }
    })
    addEventListener('blur', () => this.release())
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release() })
    if (typeof screen !== 'undefined') screen.orientation?.addEventListener('change', () => this.release())
    addEventListener('mousedown', (e) => { if (e.button === 0 && this.locked) this.mouse = true })
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse = false })
    addEventListener('mousedown', (e) => {
      if (e.button !== 2 || !this.locked) return
      const s = getState()
      if (!s.touch && s.alive && s.status === 'playing') this.zoom.press()
    })
    addEventListener('mouseup', (e) => { if (e.button === 2) this.zoom.release() })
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
    this.zoom.release()
    this.down.clear()
    this.taps = 0
    this.touch.crouch = false
    this.mouse = this.touch.fire = this.touch.jump = this.touch.reload = false
    this.stick.x = this.stick.y = 0
  }

  /** Even a tap shorter than a simulation step counts once. */
  press(button: 'fire' | 'reload' | 'jump'): void {
    this.taps |= KEY[button]
    this.touch[button] = true
  }

  /** A finger moved this many pixels over the look area. */
  swipe(dx: number, dy: number): void { this.turn(dx * TOUCH, dy * TOUCH) }

  private turn(x: number, y: number): void {
    const s = getState().sensitivity
    this.yaw = Math.atan2(Math.sin(this.yaw - x * s), Math.cos(this.yaw - x * s))
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - y * s))
  }

  command(): Command {
    let right = (held('right', this.down) ? 100 : 0) - (held('left', this.down) ? 100 : 0)
    let forward = (held('forward', this.down) ? 100 : 0) - (held('back', this.down) ? 100 : 0)
    const push = Math.hypot(this.stick.x, this.stick.y)
    if (push > 0.12) {
      right = Math.round(this.stick.x * 100)
      forward = Math.round(this.stick.y * 100)
    }
    // On a phone, pushing the stick to the edge is running.
    const run = held('sprint', this.down) || push > 0.92
    const fire = this.mouse || this.touch.fire || held('fire', this.down)
    const taps = this.taps
    this.taps = 0
    return {
      keys: taps | (held('jump', this.down) || this.touch.jump ? KEY.jump : 0) | (run ? KEY.run : 0) | (fire ? KEY.fire : 0)
        | (held('crouch', this.down) || this.touch.crouch ? KEY.crouch : 0)
        | (held('reload', this.down) || this.touch.reload ? KEY.reload : 0),
      right,
      forward,
      // Rounded here, so the server computes with exactly the same numbers.
      yaw: round(this.yaw),
      pitch: round(this.pitch),
    }
  }
}
