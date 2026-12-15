// The two views share one gesture clock. Animation never advances the simulation.
import { MathUtils, Vector3 } from 'three'

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)')
// Time in seconds, hand position in view space, then three wrist angles.
// The passing poses lead into a longer deceleration and a small settling movement.
type Key = [number, number, number, number, number, number, number]
const rest: Key = [0, -0.062, 0.048, 0.105, 0, 0, 0]
const settle: Key = [...rest]
settle[0] = 0.49
const down: Key[] = [
  rest,
  [0.060, -0.142, 0.088, 0.066, -0.18, -0.28, 0.52],
  [0.105, -0.058, 0.130, 0.168, 0.04, -0.14, 0.32],
  [0.145,  0.150, 0.120, 0.267, 0.39, 0.12, -0.42],
  [0.200,  0.358, 0.046, 0.218, 0.70, 0.42, -1.14],
  [0.245,  0.374, 0.003, 0.171, 0.65, 0.48, -1.25],
  [0.325,  0.169,-0.031, 0.100, 0.24, 0.18, -0.69],
  [0.433, -0.069, 0.042, 0.096, -0.07, -0.04, 0.08],
  settle,
]
const up: Key[] = [
  rest,
  [0.058, -0.116,-0.009, 0.052, 0.28, -0.32, -0.53],
  [0.108,  0.011, 0.015, 0.206, 0.52, -0.03, -0.70],
  [0.156,  0.235, 0.109, 0.279, 0.33, 0.22, -0.49],
  [0.205,  0.330, 0.185, 0.192, -0.18, 0.46, 0.10],
  [0.247,  0.313, 0.178, 0.152, -0.20, 0.43, 0.33],
  [0.333,  0.120, 0.041, 0.118, 0.09, 0.16, 0.10],
  [0.430, -0.068, 0.026, 0.090, 0.04, -0.06, -0.09],
  settle,
]

export class Gesture {
  private elapsed = Infinity
  private alternate = false
  readonly position = new Vector3(rest[1], rest[2], rest[3])
  readonly rotation = new Vector3()

  get streak(): boolean {
    return !(reduced && reduced.matches) && this.elapsed > 0.048 && this.elapsed < 0.235
  }

  start(): void {
    this.alternate = this.elapsed < 0.95 && !this.alternate
    this.elapsed = 0
  }

  reset(): void { this.elapsed = Infinity }

  advance(dt: number): void {
    this.elapsed += dt
    const keys = this.alternate ? up : down
    if (this.elapsed >= keys[keys.length - 1][0]) {
      this.position.set(rest[1], rest[2], rest[3])
      this.rotation.set(0, 0, 0)
      return
    }
    let i = 0
    while (keys[i + 1][0] < this.elapsed) i++
    const a = keys[Math.max(i - 1, 0)], b = keys[i], c = keys[i + 1], d = keys[Math.min(i + 2, keys.length - 1)]
    const t = (this.elapsed - b[0]) / (c[0] - b[0])
    const amount = reduced && reduced.matches ? 0.25 : 1
    // Cubic Hermite segments with time-weighted tangents and stationary endpoints.
    for (let n = 1; n <= 6; n++) {
      const m = (c[0] - b[0]) * (a === b ? 0 : (c[n] - a[n]) / (c[0] - a[0]))
      const v = (c[0] - b[0]) * (c === d ? 0 : (d[n] - b[n]) / (d[0] - b[0]))
      const x = b[n] + (c[n] - b[n]) * (3 - 2 * t) * t * t + t * (1 - t) * ((1 - t) * m - t * v)
      const value = MathUtils.lerp(rest[n], x, amount)
      if (n < 4) this.position.setComponent(n - 1, value)
      else this.rotation.setComponent(n - 4, value)
    }
  }
}
