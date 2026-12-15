// The boxes and spawn points of docs/ARENA.md, as data. Collisions, bots and the map all read this.
// Meters. x goes from side to side, z from top to bottom of the drawing, y is the height.

export interface Box {
  name: string
  min: readonly [number, number, number]
  max: readonly [number, number, number]
}

type Row = [name: string, x: [number, number], y: [number, number], z: [number, number], mirror?: boolean]

const rows: Row[] = [
  ['west_wall', [-18.5, -18], [0, 7], [-9.5, 9.5], true],
  ['north_wall', [-18, 18], [0, 7], [-9.5, -9]],
  ['south_wall', [-18, 18], [0, 7], [9, 9.5]],
  ['north_block', [-4, 4], [0, 7], [-5, -2.5]],
  ['south_block', [-4, 4], [0, 7], [2.5, 5]],
  ['bridge', [-4, 4], [0, 3], [5, 9]],
  ['corridor_ceiling', [-4, 4], [3.2, 7], [-9, -5]],
  ['center_ceiling', [-4, 4], [4.5, 7], [-2.5, 2.5]],
  ['catwalk', [-18, -4], [2.7, 3], [6, 9], true],
  ['railing_1', [-14, -10], [3, 4], [5.9, 6], true],
  ['railing_2', [-8, -4], [3, 4], [5.9, 6], true],
  ['center_crate', [-12.5, -10.5], [0, 1.3], [-1, 1], true],
  // Three half-metre treads. The top of the crate is the fourth step.
  ['crate_step_1', [-12.2, -10.8], [0, 0.325], [2, 2.5], true],
  ['crate_step_2', [-12.2, -10.8], [0, 0.650], [1.5, 2], true],
  ['crate_step_3', [-12.2, -10.8], [0, 0.975], [1, 1.5], true],
  ['pillar', [-9, -8], [0, 7], [-5.5, -4.5], true],
  ['container', [-16.5, -13.5], [0, 2.6], [-7, -5.5], true],
  ['south_crate', [-7.5, -6], [0, 1.3], [2.5, 4], true],
  ['pot', [-1, 1], [0, 2.4], [-1, 1]],
]

// Twelve steps per hall. Rounded so both sides of the network hold the same numbers.
const r = (n: number) => Math.round(n * 1000) / 1000
for (let i = 1; i <= 12; i++) {
  const z = 1.2 + 0.4 * (i - 1)
  rows.push([`stair_${i}`, [-18, -16], [0, r(0.25 * i)], [r(z), r(z + 0.4)], true])
}

const toBox = (name: string, x: [number, number], y: [number, number], z: [number, number]): Box => ({
  name,
  min: [x[0], y[0], z[0]],
  max: [x[1], y[1], z[1]],
})

/** The arena boxes, mirrors included. The mirror of `pillar` is `pillar_b`. */
export const BOXES: readonly Box[] = rows.flatMap(([name, x, y, z, mirror]) =>
  mirror ? [toBox(name, x, y, z), toBox(`${name}_b`, [-x[1], -x[0]], y, z)] : [toBox(name, x, y, z)],
)

export const CEILING_HEIGHT = 7

/** Everything that stops a player or a shot: the boxes plus the floor and the ceiling. */
export const SOLIDS: readonly Box[] = [
  ...BOXES,
  toBox('floor', [-18.5, 18.5], [-1, 0], [-9.5, 9.5]),
  toBox('ceiling', [-18.5, 18.5], [CEILING_HEIGHT, CEILING_HEIGHT + 1], [-9.5, 9.5]),
]

/** Yaw is in radians. 0 looks towards -z and grows to the left, like a Three.js camera. */
export interface Spawn { x: number; y: number; z: number; yaw: number }

const spawn = (x: number, y: number, z: number): Spawn => ({ x, y, z, yaw: x < 0 ? -Math.PI / 2 : Math.PI / 2 })

export const SPAWNS: readonly Spawn[] = [
  spawn(-16.5, 0, -3), spawn(-15, 0, -8), spawn(-6, 0, 7.5), spawn(-12, 3, 7.5),
  spawn(16.5, 0, -3), spawn(15, 0, -8), spawn(6, 0, 7.5), spawn(12, 3, 7.5),
]

export type MapId = 'foundry' | 'tilt' | 'rift' | 'drydock'
export const mapId = (value: unknown): MapId => value === 'tilt' || value === 'rift' || value === 'drydock' ? value : 'foundry'

export interface ArenaMap {
  id: MapId
  solids: readonly Box[]
  spawns: readonly Spawn[]
  halfX: number
  halfZ: number
}

export const FOUNDRY: ArenaMap = {
  id: 'foundry', solids: SOLIDS, spawns: SPAWNS, halfX: 18, halfZ: 9,
}

// Both end pockets lead to each other, preserving the runner's direction.
export const GATE = { edge: 18.42, exit: 16.5, halfWidth: 1.65 }
export const flipperIndex = (x: number, z: number) => (x > 0 ? 2 : 0) + (z > 0 ? 1 : 0)
export const PIN_RADIUS = 0.54
export const MAGNETS = [
  { x: -10, z: -3.65 }, { x: 10, z: -3.65 }, { x: 10, z: 3.65 }, { x: -10, z: 3.65 },
] as const
export const MAGNET_RADIUS = 1.16
export const MAGNET_SECONDS = 7
export const STAR_REACH = 7
export const BUMPERS = [
  { x: -6, z: -4 }, { x: 6, z: -4 }, { x: 6, z: 4 }, { x: -6, z: 4 },
] as const

function pinball(): ArenaMap {
  const solids: Box[] = []
  const spawns: Spawn[] = []
  const box = (name: string, x: number, z: number, w: number, top: number, d: number) =>
    solids.push(toBox(name, [r(x - w / 2), r(x + w / 2)], [0, top], [r(z - d / 2), r(z + d / 2)]))
  const place = (x: number, z: number, towardX: number, towardZ: number) =>
    spawns.push({ x, y: 0, z, yaw: Math.atan2(x - towardX, z - towardZ) })
  solids.push(toBox('floor', [-20, 20], [-1, 0], [-13, 13]), toBox('ceiling', [-20, 20], [9, 10], [-13, 13]))
  box('core', 0, 0, 2.6, 2.4, 2.6)
  for (const [i, a] of BUMPERS.entries()) box('bumper' + i, a.x, a.z, 2.5, 1, 2.5)
  for (const s of [-1, 1]) {
    box('end' + s, 19.5 * s, 0, 1, 9, 26)
    box('side' + s, 0, 12.5 * s, 38, 9, 1)
    box('rocket' + s, 0, 7.8 * s, 3.1, 3.35, 1.75)
    box('spring' + s, 11 * s, 0, 1.8, 1, 2.7)
    for (const t of [-1, 1]) {
      const id = (s < 0 ? 'W' : 'E') + (t < 0 ? 'N' : 'S')
      box('gate' + id, 18.25 * s, 2.55 * t, 1.5, 4.4, 1)
      box('rack' + id, 12.25 * s, 6.5 * t, 2, 2.75, 3.6)
      box('bank' + id, 6.3 * s, 9.6 * t, 3.6, 0.9, 1.15)
      place(16 * s, 8.8 * t, 13.8 * s, 0.5 * t)
      place(15.4 * s, 3.5 * t, 0, 0)
      place(3.6 * s, 10.5 * t, 3.4 * s, 0)
    }
  }
  return { id: 'tilt', halfX: 19, halfZ: 12, solids, spawns }
}

export const TILT = pinball()

// Rift. The two galleries have open underpasses and four runs of twelve steps.
function containment(): ArenaMap {
  const solids: Box[] = []
  const spawns: Spawn[] = []
  const add = (name: string, x: number, z: number, w: number, d: number, y: number, top: number) =>
    solids.push(toBox(name, [r(x - w / 2), r(x + w / 2)], [y, r(top)], [r(z - d / 2), r(z + d / 2)]))
  add('floor', 0, 0, 33, 25, -1, 0)
  add('ceiling', 0, 0, 33, 25, 9, 10)
  add('sample', 0, 0, 2.6, 2.6, 0, 2.4)
  for (const s of [-1, 1]) {
    add('end' + s, s * 16.25, 0, 0.5, 25, 0, 9)
    add('side' + s, 0, s * 12.25, 32, 0.5, 0, 9)
    add('deck' + s, 0, s * 7.5, 12, 3.6, 2.28, 2.65)
    add('tank' + s, s * 12, 0, 2.6, 2.6, 0, 9)
    for (const t of [-1, 1]) {
      const id = (s < 0 ? 'N' : 'S') + (t < 0 ? 'W' : 'E')
      for (let i = 0; i < 12; i++) {
        add('step' + id + i, t * (6 + (11.5 - i) / 3), s * 7.5, 1 / 3, 3.6, 0, ((i + 1) * 2.65) / 12)
      }
      add('post' + id, t * 5.3, s * 3.6, 1.25, 1.25, 0, 9)
      add('case' + id, t * 8.65, s * 2.3, 1.65, 1.65, 0, 1.5)
      add('cargo' + id, t * 2.7, s * 8.25, 1.9, 1.9, 0, 1.9)
      add('rail' + id, t * 3.95, s * 5.8, 2.9, 0.2, 2.65, 3.53)
      const place = (x: number, z: number, tx: number, tz: number) =>
        spawns.push({ x: x * t, y: 0, z: z * s, yaw: Math.atan2((x - tx) * t, (z - tz) * s) })
      place(13.8, 4.3, 1, 0)
      place(12.75, 9.9, 5, 5)
      place(1, 10.8, 0, 0)
    }
  }
  return { id: 'rift', halfX: 16, halfZ: 12, solids, spawns }
}

export const RIFT = containment()

export const cargo = (name: string) => /^(center_crate|south_crate|container|crate_step_)/.test(name)
export const FIXED: readonly Box[] = SOLIDS.filter(b => !cargo(b.name))
const parts: Box[] = []
for (const box of SOLIDS.filter(b => cargo(b.name))) {
  const { name, min, max } = box
  if (!name.startsWith('container')) parts.push(box)
  else {
    // Split these wide freight stacks into independently supported bays.
    const x = (min[0] + max[0]) / 2
    parts.push({ name: name + '_left', min, max: [x, max[1], max[2]] },
      { name: name + '_right', min: [x, min[1], min[2]], max })
  }
}
function screen(name: string, x: number, y: number, z: number, width: number, count: number) {
  // These sheets are free-standing. Every opening fits a standing character.
  for (let i = 0; i < count; i++) parts.push({
    name: name + '_' + i,
    min: [x - 0.105, y, z + i * width],
    max: [x + 0.105, y + 2.08, z + (i + 1) * width],
  })
}
screen('bridge', 0, 3, 6.1, 0.96, 3)
screen('tunnel', 0, 0, -8.98, 0.98, 3)
for (const side of [-1, 1]) {
  screen('dock' + side, side * 12.75, 0, -4.36, 1.22, 2)
  screen('vault' + side, side * 6.25, 0, -1.18, 1.18, 2)
}
export const PANELS: readonly Box[] = parts
if (parts.length > 30) throw new Error('Too many pieces for one signed mask')
export const INTACT = (1 << parts.length) - 1

// Build only layouts actually seen, without keeping old rooms alive.
const layouts = new Map<number, readonly Box[]>()
export function panelSolids(mask: number): readonly Box[] {
  mask &= INTACT
  let layout = layouts.get(mask)
  if (!layout) {
    layout = [...FIXED, ...parts.filter((_, i) => mask & (1 << i))]
    if (layouts.size >= 64) layouts.delete(layouts.keys().next().value!)
    layouts.set(mask, layout)
  }
  return layout
}

// Only the destructible variant has replaceable geometry. Never mutate the stock map.
const dockSpawns = SPAWNS.map(s => {
  if (s.z === -3) return {...s, z: -3.75}
  if (s.y === 0 && s.z === 7.5) return {...s, yaw: Math.sign(s.x) * 0.37}
  return s
})
export const DRYDOCK: ArenaMap = { ...FOUNDRY, id: 'drydock', solids: panelSolids(INTACT), spawns: dockSpawns }
export const drydockMap = (mask: number): ArenaMap =>
  mask === INTACT ? DRYDOCK : { ...DRYDOCK, solids: panelSolids(mask) }

export const MAPS: Record<MapId, ArenaMap> = { foundry: FOUNDRY, tilt: TILT, rift: RIFT, drydock: DRYDOCK }
