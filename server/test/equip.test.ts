// Exercise equipment changes on two independent guest streams.
// Usage: node --test server/test/equip.test.ts
// Process: queue client messages around room ticks and check shared and private results.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEY, TICK_RATE, type ChainPort, type RoomMessage, type WeaponId } from '@killpot/shared'
import { Room } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('Guests must stay offline')
const chain: ChainPort = {
  newTicket: unexpected, playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
}

function setup(initial: WeaponId = 'gun') {
  const room = new Room({ name: 'duel-equip', chain })
  function connect(name: string, weapon: WeaponId) {
    const messages: RoomMessage[] = []
    const id = room.join({ send: text => messages.push(JSON.parse(text)), close: () => room.leave(id) })
    const send = (m: object) => room.message(id, JSON.stringify(m))
    send({ t: 'hello', name, weapon, character: 'human' })
    const events = () => messages.flatMap(m => m.t === 's' ? m.ev ?? [] : [])
    const changes = () => events().filter(e => e.e === 'player').map(e => [e.player.id, e.player.weapon])
    const equip = (weapon: unknown) => send({ t: 'equip', weapon, ammo: 999, skin: 1, character: 'robot' })
    let n = 1
    const input = (keys: number, count = 2) => {
      const c = Array.from({ length: count }, () => [keys, 0, 0, -Math.PI / 2, -0.12])
      send({ t: 'i', s: n, c, v: room.step + 1 })
      n += count
    }
    return { id, messages, changes, events, equip, input }
  }
  const one = connect('One', initial)
  one.equip(initial === 'gun' ? 'rifle_c' : 'gun')
  room.tick()
  assert.equal(room.players[0].weapon, initial === 'pulse' || initial === 'blade' ? 'gun' : initial, 'no changes while waiting')
  const two = connect('Two', 'gun')
  room.tick()
  const [a, b] = room.players
  return { room, one, two, a, b }
}

test('rapid changes reduce to one server selection on both clients with no cosmetic or stat override', () => {
  const { room, one, two, a } = setup()
  const protectedUntil = a.protectedUntil
  for (let i = 0; i < 101; i++) one.equip(i % 2 ? 'gun' : 'rifle_c')
  for (const bad of [null, 'gold', 'toString', 1, {}, ['gun']]) one.equip(bad)
  room.tick()
  assert.deepEqual([a.weapon, a.state.weapon, a.state.ammo, a.skin, a.character], ['rifle_c', 'rifle_c', 16, 0, 'human'])
  assert.equal(a.protectedUntil, protectedUntil)
  one.equip('gun')
  one.equip('rifle_c')
  room.tick()
  assert.deepEqual(one.changes(), [[a.id, 'rifle_c']])
  assert.deepEqual(two.changes(), one.changes())
  const last = one.messages.at(-1)
  assert(last?.t === 's' && last.y[8] === 16)
})

test('the previous command keeps its profile, with independent ammo and no cooldown shortcut', () => {
  const { room, one, two, a, b } = setup('rifle_c')
  Object.assign(a.state, { x: -12, y: 0, z: -8 })
  Object.assign(b.state, { x: -7, y: 0, z: -8 })
  b.protectedUntil = 0
  one.input(KEY.fire, 1)
  one.equip('gun')
  room.tick()
  assert.equal(b.health, 64)
  assert.equal(a.state.cooldown, 0.25)
  assert.equal(a.state.ammo, 30)
  one.input(KEY.fire, 14)
  room.tick()
  assert.equal(a.state.ammo, 30)
  one.input(KEY.fire, 1)
  room.tick()
  assert.equal(a.state.ammo, 29)
  assert.deepEqual(one.events().filter(e => e.e === 'hit').map(e => e.damage), [36, 20])
  assert.deepEqual(two.events().filter(e => e.e === 'hurt').map(e => e.damage), [36, 20])
  one.input(KEY.reload)
  room.tick()
  assert(a.state.reload > 0)
  one.equip('rifle_c')
  room.tick()
  assert.equal(a.state.reload, 0)
  assert.equal(a.state.ammo, 15)
  one.equip('gun')
  room.tick()
  assert.equal(a.state.ammo, 29)
})

test('respawning restores both magazines in the selected slot, discarding dead inputs', () => {
  const { room, one, two, a } = setup()
  one.input(KEY.fire)
  one.equip('rifle_c')
  room.tick()
  one.input(KEY.fire, 16)
  room.tick()
  assert.equal(a.state.ammo, 15)
  a.alive = false
  a.respawnAt = room.step + 2
  one.equip('gun')
  room.tick()
  room.tick()
  assert(a.alive)
  assert.equal(a.state.weapon, 'rifle_c')
  assert.equal(a.state.ammo, 16)
  one.equip('gun')
  room.tick()
  assert.equal(a.state.ammo, 30)
  assert.deepEqual(two.changes(), [[a.id, 'rifle_c'], [a.id, 'gun']])
})

test('a complete duel with repeated changes yields exactly one matching result per client', () => {
  const { room, one, two, a, b } = setup()
  for (let i = 0; i < 60 * TICK_RATE && room.phase === 'play'; i++) {
    if (i % 30 === 0) {
      one.equip(i % 60 ? 'gun' : 'rifle_c')
      two.equip(i % 60 ? 'rifle_c' : 'gun')
    }
    Object.assign(a.state, { x: -12, y: 0, z: -8 })
    Object.assign(b.state, { x: -7, y: 0, z: -8 })
    one.input(b.alive && room.time >= b.protectedUntil ? KEY.fire : 0)
    two.input(0)
    room.tick()
  }
  assert.equal(room.phase, 'break')
  assert.equal(a.kills, 3)
  assert.equal(b.deaths, 3)
  const changes = one.changes()
  assert(changes.length > 3)
  one.equip(a.weapon === 'gun' ? 'rifle_c' : 'gun')
  room.tick()
  assert.deepEqual(one.changes(), changes)
  assert.deepEqual(two.changes(), changes)
  const summary = (events: ReturnType<typeof one.events>) => events.filter(e =>
    e.e === 'kill' || e.e === 'end' || (e.e === 'duel' && e.duel.phase === 'finished'))
  assert.deepEqual(summary(one.events()), summary(two.events()))
  assert.deepEqual(summary(one.events()).map(e => e.e), ['kill', 'kill', 'kill', 'duel', 'end'])
})

function pulsePair() {
  const pair = setup()
  const { room, one, a, b } = pair
  one.equip('pulse')
  one.input(0, 10)
  room.tick()
  assert.equal(a.state.weapon, 'pulse')
  assert.equal(a.state.ammo, 1)
  Object.assign(a.state, { x: -12, y: 0, z: -8 })
  Object.assign(b.state, { x: -10.5, y: 0, z: -8 })
  b.protectedUntil = 0
  function act(angle = 0, keys: number = KEY.fire) {
    const packet = { t: 'i', s: a.queued + 1, v: room.step + 1, c: [[keys, 0, 0, -Math.PI / 2, angle]] }
    room.message(a.id, JSON.stringify(packet))
    room.message(a.id, JSON.stringify(packet))
    room.tick()
  }
  return { ...pair, act }
}

for (const [zone, angle, damage] of [['legs', -0.72, 32], ['body', -0.4, 40], ['head', 0, 48]] as const) {
  test(`Pulse / ${zone} has a single, nonlethal first contact on both streams`, () => {
    const { one, two, act, b } = pulsePair()
    b.health = 90
    act(angle)
    assert.equal(b.health, 90 - damage)
    assert(b.alive)
    assert.deepEqual(one.events().filter(e => e.e === 'hit').map(e => e.damage), [damage])
    assert.deepEqual(two.events().filter(e => e.e === 'hurt').map(e => e.damage), [damage])
    const contacts = one.events().filter(e => e.e === 'shot')
    assert.equal(contacts.length, 1)
    assert.equal(contacts[0].hit, b.id)
    assert.deepEqual(two.events().filter(e => e.e === 'shot'), contacts)
  })
}

for (const condition of ['past reach', 'behind pillar', 'protected']) {
  test(`Pulse cannot score when ${condition}`, () => {
    const { a, b, one, two, act } = pulsePair()
    if (condition === 'past reach') b.state.x = -9.70
    if (condition === 'behind pillar') {
      Object.assign(a.state, { x: -9.47, z: -5 })
      Object.assign(b.state, { x: -7.53, z: -5 })
    }
    if (condition === 'protected') b.protectedUntil = 2
    act()
    assert.equal(b.health, 100)
    for (const events of [one.events(), two.events()]) {
      assert.equal(events.filter(e => e.e === 'shot').length, 1)
      assert(!events.some(e => ['hit', 'hurt', 'impact', 'kill'].includes(e.e)))
      if (condition === 'behind pillar') assert(events.some(e => e.e === 'shot' && e.n))
    }
  })
}

test('Pulse restores one charge in 30 steps, ignores reload and scores once', () => {
  const { a, b, act, one, two } = pulsePair()
  b.health = 90
  act()
  for (let i = 1; i < 30; i++) {
    act(0, KEY.fire | KEY.reload)
    assert.equal(a.state.ammo, 0)
    assert.equal(a.state.reload, 0)
    assert.equal(b.health, 42)
  }
  act()
  assert.equal(b.health, 0)
  assert.equal(a.kills, 1)
  for (let i = 0; i < 30; i++) act(0, KEY.reload)
  assert.equal(a.state.ammo, 1)
  assert.equal(a.state.reload, 0)
  for (const events of [one.events(), two.events()]) {
    assert.equal(events.filter(e => e.e === 'kill').length, 1)
    assert.equal(events.filter(e => e.e === 'shot').length, 2)
  }
})

test('Pulse cannot bypass recovery by changing slots and is absent from the lobby', () => {
  const { a, b, act, room, one } = pulsePair()
  act()
  one.equip('gun')
  room.tick()
  assert.equal(a.state.ammo, 30)
  act()
  assert.equal(a.state.ammo, 30)
  one.equip('pulse')
  room.tick()
  act()
  assert.equal(a.state.ammo, 0)
  assert.equal(b.health, 52)
  a.alive = false
  a.respawnAt = room.step + 1
  room.tick()
  assert.equal(a.state.weapon, 'pulse')
  assert.equal(a.state.ammo, 1)
  assert.equal(setup('pulse').a.weapon, 'gun')
})


test('the previous Pulse cutoff is now in reach, with a firm boundary at 2.1 from contact', () => {
  for (const [x, expected] of [[-9.98, true], [-9.72, true], [-9.70, false]] as const) {
    const { b, act, one, two } = pulsePair()
    b.state.x = x
    act()
    assert.equal(b.health < 100, expected)
    for (const events of [one.events(), two.events()]) {
      const shot = events.find(e => e.e === 'shot')
      assert(shot && (shot.hit === b.id) === expected)
    }
  }
})

test('the room honors posture when resolving the same follow-up shot', () => {
  for (const primary of ['gun', 'rifle_c'] as const) {
    for (const crouch of [0, KEY.crouch]) {
      const { a, b, one, room } = setup(primary)
      Object.assign(a.state, { x: -12, y: 0, z: -8, ammo: 6 })
      Object.assign(b.state, { x: -6, y: 0, z: 6 })
      const c = [[KEY.fire | crouch, 0, 0, -Math.PI / 2, 0]]
      room.message(a.id, JSON.stringify({ t: 'i', s: a.queued + 1, v: room.step + 1, c }))
      room.tick()
      const shot = one.events().find(e => e.e === 'shot')
      assert(shot)
      assert.equal(shot.from[1] === shot.to[1] && shot.from[2] === shot.to[2], !!crouch)
    }
  }
})

test('a knife is a secondary and changing models preserves the primary on both clients', () => {
  assert.equal(setup('blade').a.weapon, 'gun')
  for (const [id, capacity] of [['arx160', 30], ['scifi2', 16], ['scifi_rifle', 36]] as const) {
    const { room, one, two, a } = setup(id)
    assert.equal(a.state.ammo, capacity)
    one.input(KEY.fire)
    room.tick()
    assert.equal(a.state.ammo, capacity - 1)
    for (const next of ['blade', 'pulse', id]) {
      one.equip(next)
      room.tick()
      assert.equal(a.state.weapon, next)
      assert.equal(a.state.ammo, next === id ? capacity - 1 : 0)
      assert.deepEqual(one.changes().at(-1), [a.id, next])
      assert.deepEqual(two.changes().at(-1), [a.id, next])
    }
  }
})
