// Where bots can walk: a grid over the boxes, with every link tested by walking it with the real movement code.
import { PLAYER, FOUNDRY, type ArenaMap, blocked, moveBody, type Body } from '@killpot/shared'

const CELL = 0.5
function grid(map: ArenaMap) {
  return { X0: -map.halfX + CELL / 2, Z0: -map.halfZ + CELL / 2, NX: 2 * map.halfX / CELL, NZ: 2 * map.halfZ / CELL }
}
const MAX_FALL_STEPS = 50

export interface Point { x: number; y: number; z: number }
interface Link { to: number; cost: number }
export interface Nav { grid: ReturnType<typeof grid>; points: Point[]; links: Link[][]; byCell: number[][] }

const supported = (x: number, y: number, z: number, map: ArenaMap) => blocked(x, y - 0.05, z, map)

const built = new WeakMap<ArenaMap, Nav>()

/** Built the first time a room needs it and shared by all the rooms of the machine. */
export function getNav(map = FOUNDRY): Nav {
  const cached = built.get(map)
  if (cached) return cached
  const nav = build(map)
  built.set(map, nav)
  return nav
}

function build(map: ArenaMap): Nav {
  const dims = grid(map)
  const { NX, NZ, X0, Z0 } = dims
  const points: Point[] = []
  const byCell: number[][] = []
  const tops = [...new Set(map.solids.map((b) => b.max[1]))].filter((y) => y < 5)
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) {
      const x = X0 + i * CELL
      const z = Z0 + j * CELL
      const here: number[] = []
      for (const y of tops) {
        if (blocked(x, y, z, map) || !supported(x, y, z, map)) continue
        here.push(points.length)
        points.push({ x, y, z })
      }
      byCell.push(here)
    }
  }

  const links: Link[][] = points.map(() => [])
  const index = new Map(points.map((p, i) => [p, i]))
  const nearby = { ...map, solids: [] as ArenaMap['solids'] }
  for (const [from, p] of points.entries()) {
    // A one-cell walk can only touch boxes within one cell plus the body radius.
    const margin = CELL + PLAYER.radius + 0.01
    nearby.solids = map.solids.filter(b => b.min[0] <= p.x + margin && b.max[0] >= p.x - margin &&
      b.min[2] <= p.z + margin && b.max[2] >= p.z - margin)
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue
        const i = Math.round((p.x - X0) / CELL) + di
        const j = Math.round((p.z - Z0) / CELL) + dj
        if (i < 0 || j < 0 || i >= NX || j >= NZ) continue
        const targets = byCell[i * NZ + j]
        if (!targets.length) continue
        const end = walk(p, di, dj, nearby)
        if (!end) continue
        for (const to of targets) {
          const q = points[to]
          if (Math.abs(q.y - end.y) > 0.05) continue
          const drop = Math.max(0, p.y - q.y - 0.6)
          links[from].push({ to: index.get(q)!, cost: Math.hypot(di, dj) * CELL + drop })
        }
      }
    }
  }

  // Some tops can be stood on but not reached, like the lid of a container. Bots only use what connects.
  const start = nearest({ grid: dims, points, links, byCell }, 0, 0, -7)
  const reached = new Set([start])
  for (const n of reached) for (const l of links[n]) reached.add(l.to)
  for (const cell of byCell) cell.splice(0, cell.length, ...cell.filter((n) => reached.has(n)))
  for (const [n, list] of links.entries()) links[n] = reached.has(n) ? list : []
  return { grid: dims, points, links, byCell }
}

/** Walks one cell over and returns where it ends, or null if something is in the way. */
function walk(p: Point, di: number, dj: number, map: ArenaMap): Point | null {
  const b: Body = { ...p, vx: 0, vy: 0, vz: 0, ground: true }
  const tx = p.x + di * CELL
  const tz = p.z + dj * CELL
  const steps = 8
  const dt = (Math.hypot(di, dj) * CELL) / PLAYER.walk / steps
  for (let i = 0; i < steps; i++) {
    b.vx = (di * CELL) / (dt * steps)
    b.vz = (dj * CELL) / (dt * steps)
    b.vy -= PLAYER.gravity * dt
    moveBody(b, dt, map)
  }
  if (Math.hypot(b.x - tx, b.z - tz) > 0.05) return null
  b.vx = b.vz = 0
  for (let i = 0; i < MAX_FALL_STEPS && !b.ground; i++) {
    b.vy -= PLAYER.gravity / 60
    moveBody(b, 1 / 60, map)
  }
  return b.ground ? b : null
}

/** The closest usable point, or -1. */
export function nearest(nav: Nav, x: number, y: number, z: number): number {
  const { X0, Z0, NX, NZ } = nav.grid
  const i0 = Math.round((x - X0) / CELL)
  const j0 = Math.round((z - Z0) / CELL)
  for (let ring = 0; ring < 6; ring++) {
    let best = -1
    let least = Infinity
    for (let i = i0 - ring; i <= i0 + ring; i++) {
      for (let j = j0 - ring; j <= j0 + ring; j++) {
        if (i < 0 || j < 0 || i >= NX || j >= NZ) continue
        if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== ring) continue
        for (const n of nav.byCell[i * NZ + j]) {
          const p = nav.points[n]
          const d = Math.hypot(p.x - x, p.z - z) + Math.abs(p.y - y) * 3
          if (d < least) { least = d; best = n }
        }
      }
    }
    if (best >= 0) return best
  }
  return -1
}

/** Shortest way between two points, both included. Empty if there is none. */
export function findPath(nav: Nav, from: number, to: number): number[] {
  if (from < 0 || to < 0) return []
  const goal = nav.points[to]
  const guess = (n: number) => Math.hypot(nav.points[n].x - goal.x, nav.points[n].z - goal.z)
  const cost = new Map([[from, 0]])
  const came = new Map<number, number>()
  const done = new Set<number>()
  const heap: [number, number][] = [[guess(from), from]]
  while (heap.length) {
    const n = pop(heap)
    if (n === to) {
      const path = [to]
      while (came.has(path[0])) path.unshift(came.get(path[0])!)
      return path
    }
    if (done.has(n)) continue
    done.add(n)
    for (const l of nav.links[n]) {
      const c = cost.get(n)! + l.cost
      if (c >= (cost.get(l.to) ?? Infinity)) continue
      cost.set(l.to, c)
      came.set(l.to, n)
      push(heap, [c + guess(l.to), l.to])
    }
  }
  return []
}

function push(heap: [number, number][], item: [number, number]) {
  let i = heap.push(item) - 1
  while (i > 0) {
    const up = (i - 1) >> 1
    if (heap[up][0] <= heap[i][0]) break
    ;[heap[up], heap[i]] = [heap[i], heap[up]]
    i = up
  }
}

function pop(heap: [number, number][]): number {
  const top = heap[0][1]
  const last = heap.pop()!
  if (heap.length) {
    heap[0] = last
    for (let i = 0; ;) {
      let low = i
      for (const child of [2 * i + 1, 2 * i + 2]) if (child < heap.length && heap[child][0] < heap[low][0]) low = child
      if (low === i) break
      ;[heap[low], heap[i]] = [heap[i], heap[low]]
      i = low
    }
  }
  return top
}

/** Can someone walk straight from one place to the other, without falling or bumping into anything? */
export function clearWalk(a: Point, b: Point, map = FOUNDRY): boolean {
  if (Math.abs(a.y - b.y) > 0.1) return false
  const l = Math.hypot(b.x - a.x, b.z - a.z)
  const n = Math.ceil(l / 0.25)
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n
    const z = a.z + ((b.z - a.z) * i) / n
    if (blocked(x, a.y + 0.02, z, map) || !supported(x, a.y, z, map)) return false
  }
  return true
}
