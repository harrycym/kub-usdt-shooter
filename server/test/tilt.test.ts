// Exercise both maps, including Tilt's shared table, gates and launch pads.
// Usage: node --test server/test/tilt.test.ts
// Process: play guest rooms against the client predictor and advance the table with a fixed clock.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BUMPERS, FOUNDRY, KEY, MAGNETS, MAGNET_SECONDS, PIN_RADIUS, STEP, TICK_RATE, TILT, blocked, mapId, newPlayerState, onStar, stepPlayer,
  type ChainPort, type RoomMessage,
} from '@killpot/shared'
import { Predictor } from '../../client/src/game/predict.ts'
import { findPath, getNav, nearest } from '../src/room/nav.ts'
import { Pinball } from '../src/room/pinball.ts'
import { Room } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('A private guest must not use the chain')
const chain: ChainPort = {
  newTicket: unexpected, playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
}

function guest(room: Room) {
  const messages: RoomMessage[] = []
  const id = room.join({ send: text => messages.push(JSON.parse(text)), close: () => room.leave(id) })
  room.message(id, JSON.stringify({ t: 'hello', name: 'Nova' }))
  return { id, messages }
}

test('the original stays the default and all Tilt starts are clear, grounded and connected', () => {
  for (const input of [null, undefined, 'foundry', 'unknown', 'constructor']) assert.equal(mapId(input), 'foundry')
  assert.equal(mapId('tilt'), 'tilt')
  const nav = getNav(TILT)
  assert.notEqual(nav, getNav(FOUNDRY))
  assert.equal(nav, getNav(TILT))
  assert.equal(TILT.spawns.length, 12)
  const starts = TILT.spawns.map(({ x, y, z }) => {
    assert.equal(blocked(x, y, z, TILT), false)
    assert.equal(blocked(x, y - 0.02, z, TILT), true)
    const i = nearest(nav, x, y, z)
    assert(i >= 0 && Math.hypot(x - nav.points[i].x, z - nav.points[i].z) < 1)
    return i
  })
  assert.equal(new Set(starts).size, starts.length)
  for (const i of starts.slice(1)) {
    assert(findPath(nav, starts[0], i).length > 1)
    assert(findPath(nav, i, starts[0]).length > 1)
  }
})

test('both gate directions agree with the server without interpolating across the table', () => {
  for (const sign of [-1, 1]) {
    const room = new Room({ name: 'trio-portals', map: 'tilt', chain })
    const { id, messages } = guest(room)
    const client = new Predictor()
    client.map = TILT
    const initial = { x: sign * 18.32, y: 0, z: 0, vx: sign * 6, ground: true }
    client.place(initial.x, 0, 0)
    Object.assign(client.state, initial)
    Object.assign(room.players[0].state, initial)
    const read = () => ({ keys: KEY.run, right: 0, forward: 100, yaw: -sign * Math.PI / 2, pitch: 0 })
    let warps = 0
    for (let i = 0; i < 3; i++) client.advance(STEP, read, false, r => { if (r.warped) warps++ })
    room.message(id, JSON.stringify({ t: 'i', ...client.take(), v: room.step }))
    room.tick()
    const snap = messages.at(-1)
    assert(snap?.t === 's' && snap.tilt)
    assert.equal(warps, 1)
    assert(snap.tilt.effects?.some(e => e[0] === 'warp'))
    assert(sign * client.at.x < -16 && sign * client.state.vx > 0)
    assert.equal(snap.y[0], client.state.x)
    assert.equal(room.players[0].state.x, client.state.x)
  }
})

test('standing on a star never launches a player until they jump, and the boost ends on landing', () => {
  const idle = { keys: 0, right: 0, forward: 0, yaw: 0, pitch: 0 }
  for (const { x, z, y } of [...BUMPERS.map(a => ({ ...a, y: 1 })), { x: 0, z: 0, y: 2.4 }]) {
    const p = Object.assign(newPlayerState(), { x, z, y, ground: true })
    stepPlayer(p, idle, STEP, TILT)
    assert(onStar(p))
    assert(stepPlayer(p, { ...idle, keys: KEY.jump }, STEP, TILT).boosted)
    assert(!onStar(p))
    let peak = p.y
    for (let i = 0; i < 90; i++) {
      stepPlayer(p, idle, STEP, TILT)
      peak = Math.max(peak, p.y)
    }
    assert(peak - y > 3.4 && peak - y < 3.7)
    assert(p.ground && onStar(p))
  }
  for (const map of [FOUNDRY, TILT]) {
    const p = Object.assign(newPlayerState(), { ...map.spawns[0], ground: true })
    const event = stepPlayer(p, { ...idle, keys: KEY.jump }, STEP, map)
    assert(event.jumped && !event.boosted)
  }
})

test('the table lights distinct bumpers, operates the flippers and resets after exactly 12 seconds', () => {
  const table = new Pinball()
  let span = 0, rounds = 0, flips = 0, behind = 0
  for (let i = 0; i < 200 * TICK_RATE; i++) {
    table.tick([])
    const f = table.frame()
    flips |= f.flips
    const [x, z] = f.balls[0]
    behind = Math.abs(z) > 10.2 && Math.abs(x) > 4.4 && Math.abs(x) < 8.2 ? behind + 1 : 0
    assert(behind < TICK_RATE, 'ball stuck in the return lane')
    for (const [x, z] of f.balls) {
      assert(Math.abs(x) <= TILT.halfX - PIN_RADIUS + 0.01 && Math.abs(z) <= TILT.halfZ - PIN_RADIUS + 0.01)
    }
    assert.equal(f.balls.length, f.remaining ? 3 : 1)
    if (f.remaining) {
      assert(BUMPERS.filter((_, n) => f.lights & (1 << n)).length >= 3)
      assert.equal(f.remaining, 12 - Math.floor(span++ / TICK_RATE))
    } else if (span) {
      assert.equal(span, 12 * TICK_RATE)
      span = 0
      rounds++
    }
  }
  assert(rounds > 0 && flips > 0 && table.frame().chime > 0)
})

test('a runner can launch the ball without changing the player or the pot', () => {
  const room = new Room({ name: 'trio-kicker', map: 'tilt', chain })
  const { id } = guest(room)
  Object.assign(room.players[0].state, { x: -0.45, y: 0, z: 3.2, vx: 6, vz: 0, ground: true })
  const before = { ...room.players[0].state }
  const table = new Pinball()
  table.tick(room.players)
  assert.equal(table.frame().tag, id)
  assert(table.frame().balls[0][0] > 0.3)
  assert.deepEqual(room.players[0].state, before)
  assert.equal(room.pot, 20)
  for (let i = 0; i < TICK_RATE; i++) table.tick([])
  assert.equal(table.frame().tag, 0)
})

test('three guests receive the same table from a fresh start while Foundry keeps its original snapshot', () => {
  for (const map of ['tilt', 'foundry'] as const) {
    const room = new Room({ name: 'trio-common', map, chain })
    const one = guest(room)
    for (let i = 0; i < 2 * TICK_RATE; i++) room.tick()
    const group = [one, guest(room), guest(room)]
    const fresh = new Pinball()
    for (let i = 0; i < TICK_RATE; i++) {
      room.tick()
      fresh.tick([])
      for (const { messages } of group) {
        const hello = messages.find(m => m.t === 'welcome')
        assert(hello && hello.map === map)
        const snap = messages.at(-1)
        assert(snap?.t === 's' && snap.p.length === 3)
        assert.deepEqual(snap.tilt, map === 'tilt' ? fresh.frame() : undefined)
      }
    }
  }
})

test('only the last runner to launch a ball scores, and leaving clears their credit', () => {
  const room = new Room({ name: 'trio-takeover', map: 'tilt', chain })
  guest(room)
  const { id } = guest(room)
  const [a, b] = room.players
  Object.assign(a.state, { x: -0.45, y: 0, z: 3.2, vx: 6, vz: 0 })
  const table = new Pinball()
  table.tick([a])
  for (let i = 0; i < 6; i++) table.tick([])
  Object.assign(b.state, { x: table.frame().balls[0][0] - 0.33, y: 0, z: 3.2, vx: 7, vz: 2 })
  table.tick([b])
  assert.equal(table.frame().tag, id)
  for (let i = 0; i < 10; i++) table.tick([])
  const before = table.frame()
  assert.deepEqual(before.scores, { [id]: 1 })
  assert.equal(room.pot, 40)
  table.leave(id)
  for (let i = 0; i < 5 * TICK_RATE; i++) table.tick([])
  assert.deepEqual(table.frame().scores, {})
  assert.deepEqual(before.scores, { [id]: 1 })
})

test('multiball triples points per hit on the launched ball only', () => {
  const room = new Room({ name: 'trio-triple', map: 'tilt', chain })
  const { id } = guest(room)
  const table = new Pinball()
  for (let i = 0; i < 200 * TICK_RATE && !table.frame().remaining; i++) table.tick([])
  assert.equal(table.frame().balls.length, 3)
  Object.assign(room.players[0].state, { x: 15.4, z: 1.92, y: 0, vx: -7, vz: 1.55 })
  table.tick(room.players)
  const receipts = []
  for (let i = 0; i < TICK_RATE; i++) {
    table.tick([])
    for (const e of table.frame().effects ?? []) if (e[0] === 'bumper' && e[2]) receipts.push(e.slice(2))
  }
  assert.deepEqual(receipts, [[3, id]])
  assert.deepEqual(table.frame().scores, { [id]: 3 })
  assert.equal(room.pot, 20)
})

test('a grounded entry pulls once, then the plate needs both a recharge and a new entry', () => {
  const room = new Room({ name: 'trio-magnet', map: 'tilt', chain })
  const { id } = guest(room)
  const [p] = room.players
  const table = new Pinball()
  Object.assign(p.state, MAGNETS[3], { y: 0, vx: 0, vz: 0, ground: false })
  table.tick([p])
  assert.equal(table.frame().recharge, undefined)
  p.state.ground = true
  const before = { ...p.state }
  const prev = table.frame().balls[0][0]
  table.tick([p])
  const frame = table.frame()
  assert(frame.balls[0][0] < prev)
  assert.equal(frame.tag, id)
  assert.equal(frame.source, 'magnet')
  assert.deepEqual(frame.effects, [['magnet', 3, 0]])
  assert.equal(table.frame(false).effects, undefined)
  assert.deepEqual(frame.recharge, [0, 0, 0, MAGNET_SECONDS * TICK_RATE])
  table.tick([])
  for (let i = 0; i < 7 * TICK_RATE + 20; i++) {
    table.tick([p])
    assert(!table.frame().effects?.some(e => e[0] === 'magnet'))
  }
  assert.equal(table.frame().recharge, undefined)
  table.tick([])
  table.tick([p])
  assert.equal(table.frame().source, 'magnet')
  assert.deepEqual(p.state, before)
  assert.equal(room.pot, 20)
})

test('the nearest ball is pulled in multiball and the other trajectories are preserved', () => {
  const room = new Room({ name: 'trio-nearest', map: 'tilt', chain })
  guest(room)
  const [p] = room.players
  Object.assign(p.state, MAGNETS[2], { y: 0, ground: true })
  const table = new Pinball(), control = new Pinball()
  for (let i = 0; i < 200 * TICK_RATE && !table.frame().remaining; i++) {
    table.tick([])
    control.tick([])
  }
  assert.equal(table.frame().balls.length, 3)
  table.tick([p])
  control.tick([])
  assert(table.frame().effects?.some(e => e[0] === 'magnet' && e[1] === 2 && e[2] === 2))
  assert.deepEqual(table.frame().balls.slice(0, 2), control.frame().balls.slice(0, 2))
  assert.notDeepEqual(table.frame().balls[2], control.frame().balls[2])
})

test('a real jump broadcasts one pulse and only balls within its radius change course', () => {
  for (const near of [true, false]) {
    const room = new Room({ name: 'trio-jump', map: 'tilt', chain })
    const { id, messages } = guest(room)
    const [x, y, z] = near ? [0, 2.4, 0] : [-6, 1, -4]
    Object.assign(room.players[0].state, { x, y, z, ground: true })
    const client = new Predictor()
    client.map = TILT
    client.place(x, y, z)
    for (let i = 0; i < 3; i++) client.advance(STEP, () => ({
      keys: KEY.jump, right: 0, forward: 0, yaw: 0, pitch: 0,
    }), false, () => {})
    room.message(id, JSON.stringify({ t: 'i', ...client.take(), v: room.step }))
    room.tick()
    const snap = messages.at(-1)
    assert(snap?.t === 's' && snap.tilt)
    assert.deepEqual(snap.tilt.effects, [['star', x, z]])
    if (near) {
      assert.equal(snap.tilt.tag, id)
      assert.equal(snap.tilt.source, 'star')
      assert(snap.tilt.balls[0][1] > 3.5)
    } else {
      const control = new Pinball()
      control.tick([])
      assert.deepEqual(snap.tilt.balls, control.frame().balls)
      assert.equal(snap.tilt.tag, 0)
    }
    room.tick()
    const next = messages.at(-1)
    assert(next?.t === 's' && next.tilt && !next.tilt.effects)
  }
})
