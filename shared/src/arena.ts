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

/** The 48 boxes, mirrors included. The mirror of `pillar` is `pillar_b`. */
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
