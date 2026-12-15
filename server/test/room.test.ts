// Exercise actual room ticks with independent clients and an in-memory chain port.
// Usage: npm test
// Process: send only client messages, then check the published state and room outcomes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CHARACTERS, FLAG, KEY, MATCH, SEATS, SEND_RATE, STEP, STEP_RATE, TICK_RATE, profileFor,
  type ChainPort, type CharacterId, type DuelState, type RoomMessage, type WeaponId,
} from '@killpot/shared'
import { Predictor } from '../../client/src/game/predict.ts'
import { Room } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('Guest play must not use the chain')
const guests: ChainPort = {
  newTicket: () => '0x12', playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
}

function connect(room: Room, name: string, session?: string, character?: CharacterId, weapon?: WeaponId) {
  const messages: RoomMessage[] = []
  const id = room.join({ send: (text) => messages.push(JSON.parse(text)), close: () => room.leave(id) })
  room.message(id, JSON.stringify({ t: 'hello', name, session, character, weapon }))
  return { id, messages }
}

test('free weapon selection is visible to later guests, separate from skins and locked on entry', () => {
  for (const name of ['room-1', 'trio-choices', 'duel-2']) {
    const room = new Room({ name, chain: guests })
    const equip = (weapon: unknown) => {
      const messages: RoomMessage[] = []
      const id = room.join({ send: text => messages.push(JSON.parse(text)), close: () => room.leave(id) })
      room.message(id, JSON.stringify({ t: 'hello', name: 'Test', character: 'human', weapon, skin: 1 }))
      const welcome = messages.find(m => m.t === 'welcome')
      assert.ok(welcome)
      return { id, welcome }
    }
    const first = equip('rifle_c')
    const second = equip('gold')
    assert.equal(first.welcome.players.find(p => p.id === first.id)?.weapon, 'rifle_c')
    const a = second.welcome.players.find(p => p.id === first.id)!
    const b = second.welcome.players.find(p => p.id === second.id)!
    assert.equal(a.weapon, 'rifle_c')
    assert.equal(b.weapon, 'gun')
    assert.equal(a.skin, 0)
    assert.equal(b.skin, 0)
    assert.equal(a.chips, b.chips)
    room.message(first.id, JSON.stringify({ t: 'profile', name: 'Updated', weapon: 'gun', skin: 1 }))
    const player = room.players.find(p => p.id === first.id)!
    assert.equal(player.weapon, 'rifle_c')
    assert.equal(player.skin, 0)
    assert.equal(player.health, profileFor('human').health)
  }
})

test('the room locks each free profile, matches client prediction and restores it on respawn', () => {
  for (const character of CHARACTERS) {
    const room = new Room({ name: 'trio-profiles', chain: { ...guests, newTicket: unexpected } })
    const { id, messages } = connect(room, 'A', undefined, character)
    const [p] = room.players
    const stats = profileFor(character)
    assert.equal(p.health, stats.health)
    p.health -= 10
    room.message(id, JSON.stringify({ t: 'profile', name: 'B', character: character === 'robot' ? 'fox' : 'robot' }))
    assert.equal(p.character, character)
    assert.equal(p.name, 'B')
    assert.equal(p.health, stats.health - 10)
    p.alive = false
    p.respawnAt = room.step + 1
    room.tick()
    assert.ok(p.alive)
    assert.equal(p.health, stats.health)
    const client = new Predictor()
    Object.assign(p.state, { x: -12, y: 0, z: -8 })
    client.place(-12, 0, -8, character)
    const read = () => ({ keys: KEY.run, right: 0, forward: 100, yaw: -Math.PI / 2, pitch: 0 })
    for (let i = 0; i < 3; i++) client.advance(STEP, read, false, () => {})
    room.message(id, JSON.stringify({ t: 'i', ...client.take(), v: room.step }))
    room.tick()
    assert.ok(p.state.x > -12)
    assert.equal(p.state.x, client.state.x)
    const snapshot = messages.at(-1)
    assert(snapshot?.t === 's' && snapshot.y[10] === stats.health)
    client.advance(STEP, read, false, () => {})
    const predicted = client.state.x
    client.correct(snapshot.a, snapshot.y, false)
    assert.equal(client.state.x, predicted)
  }
})

test('client prediction replays firing, movement and reloads with the server loadout', () => {
  for (const weapon of ['gun', 'rifle_c'] as const) {
    const room = new Room({ name: 'trio-prediction', chain: guests })
    const { id, messages } = connect(room, 'Test', undefined, 'fox', weapon)
    const client = new Predictor()
    const server = room.players[0].state
    Object.assign(server, { x: -12, y: 0, z: -8 })
    client.place(-12, 0, -8, 'fox', weapon)
    const read = () => ({ keys: KEY.fire, right: 0, forward: 100, yaw: -Math.PI / 2, pitch: 0 })
    let reloaded = false
    const advance = () => client.advance(STEP, read, false, step => { reloaded ||= step.reloadStarted })
    for (let batch = 0; batch < 140; batch++) {
      for (let i = batch === 0 ? 0 : 1; i < 3; i++) advance()
      room.message(id, JSON.stringify({ t: 'i', ...client.take(), v: room.step }))
      room.tick()
      if (batch % 2) room.tick()
      const snapshot = messages.at(-1)
      assert(snapshot?.t === 's')
      assert.deepEqual(client.state, server)
      // The next input has been predicted locally but has not reached the room yet.
      advance()
      const ahead = { ...client.state }
      client.correct(snapshot.a, snapshot.y, false)
      assert.deepEqual(client.state, ahead)
    }
    assert(reloaded)
  }
})

test('prediction batches inputs, measures ping in-band and drops old buttons at spawn', () => {
  const room = new Room({ name: 'room-1', chain: guests })
  const { id, messages } = connect(room, 'A')
  const client = new Predictor()
  const read = () => ({ keys: KEY.run, right: 0, forward: 100, yaw: 0, pitch: 0 })
  let sent = 0
  for (let frame = 0; frame < STEP_RATE; frame++) {
    client.advance(STEP, read, false, () => {})
    const packet = client.take()
    if (!packet) continue
    room.message(id, JSON.stringify({ t: 'i', ...packet, v: frame / 2, ping: sent++ === 0 ? 42 : undefined }))
  }
  assert.equal(sent, SEND_RATE)
  assert.deepEqual(messages.filter((m) => m.t === 'pong'), [{ t: 'pong', c: 42 }])
  client.advance(STEP, read, false, () => {})
  client.place(1, 0, 2)
  for (let i = 0; i < 12; i++) client.advance(STEP, read, true, unexpected)
  const idle = client.take()
  assert(idle && idle.c.every(([keys, right, forward]) => !keys && !right && !forward))
})

test('guests replace bots and their departure is visible to the remaining player', () => {
  const room = new Room({ name: 'room-1', chain: guests, random: () => 0.5 })
  const a = connect(room, 'A')
  const b = connect(room, 'B')
  room.tick()
  assert.equal(room.players.length, SEATS)
  assert.equal(room.humans, 2)
  assert.equal(room.players.filter((p) => p.bot).length, SEATS - 2)
  assert.deepEqual(new Set(room.players.filter(p => p.bot).map(p => p.weapon)), new Set(['gun', 'rifle_c']))
  assert(room.players.every(p => p.state.weapon === p.weapon))
  assert.deepEqual(new Set(room.players.map((p) => p.character)), new Set(CHARACTERS))
  room.leave(b.id)
  room.tick()
  assert.equal(room.humans, 1)
  assert.equal(room.players.filter((p) => p.bot).length, SEATS - 1)
  const state = a.messages.at(-1)
  assert(state?.t === 's' && state.ev?.some((e) => e.e === 'leave' && e.id === b.id))
  room.leave(a.id)
  assert.equal(room.humans, 0)
})

test('the server decides damage for both loadouts and restores the correct magazine on respawn', () => {
  for (const [weapon, capacity, body, head] of [['gun', 30, 20, 44], ['rifle_c', 16, 36, 66]] as const) {
    for (const critical of [false, true]) {
      const room = new Room({ name: 'duel-5', chain: guests })
      const { id, messages } = connect(room, 'One', undefined, 'human', weapon)
      connect(room, 'Two', undefined, 'human')
      const [a, b] = room.players
      Object.assign(a.state, { x: -12, y: 0, z: -8 })
      Object.assign(b.state, { x: -7, y: 0, z: -8 })
      b.protectedUntil = 0
      const c = [KEY.fire, 0, 0, -Math.PI / 2, critical ? 0 : -0.12]
      room.message(id, JSON.stringify({ t: 'i', s: 1, v: room.step + 1, c: [c], damage: 999, weapon: 'gold' }))
      room.tick()
      const expected = critical ? head : body
      assert.equal(b.health, 100 - expected)
      const ack = messages.at(-1)
      assert(ack?.t === 's' && ack.ev?.some(e => e.e === 'hit' && e.damage === expected && e.head === critical))
      assert.equal(ack.y[8], capacity - 1)
      a.alive = false
      a.respawnAt = room.step + 1
      room.tick()
      assert.equal(a.state.ammo, capacity)
      assert.equal(a.state.weapon, weapon)
    }
  }
})

test('server decides damage, scores, protection and timed respawn from grouped inputs', () => {
  const room = new Room({ name: 'room-1', chain: guests, random: () => 0.5 })
  const clients = Array.from({ length: SEATS }, (_, i) => connect(room, String(i)))
  const [a, b] = room.players
  Object.assign(a.state, { x: -12, y: 0, z: -8 })
  Object.assign(b.state, { x: -7, y: 0, z: -8 })
  let seq = 1
  function fire() {
    const command = [KEY.fire, 0, 0, -Math.PI / 2, 0]
    room.message(a.id, JSON.stringify({ t: 'i', s: seq, v: room.step, c: [command, command] }))
    seq += 2
    room.tick()
  }
  fire()
  assert.equal(b.health, profileFor(b.character).health)
  room.message(a.id, JSON.stringify({ t: 'kill', victim: b.id }))
  while (room.time < MATCH.protection) room.tick()
  assert.equal(a.kills, 0)
  for (let i = 0; i < TICK_RATE && b.alive; i++) fire()
  assert.equal(b.health, 0)
  assert.equal(b.deaths, 1)
  assert.equal(a.kills, 1)
  assert.equal(room.pot, MATCH.chips * SEATS)
  assert.equal(a.chips, MATCH.chips + 1)
  const kills = clients.map(({ messages }) => messages.flatMap((m) =>
    m.t === 's' ? m.ev?.filter((event) => event.e === 'kill') ?? [] : []))
  assert.equal(kills[0].length, 1)
  for (const events of kills) assert.deepEqual(events, kills[0])
  for (let i = 1; i < MATCH.respawn * TICK_RATE; i++) room.tick()
  assert.equal(b.alive, false)
  room.tick()
  assert.equal(b.alive, true)
  assert.equal(b.health, profileFor(b.character).health)
})

test('a trio warms up until three guests arrive, reserves seats and never calls the chain', () => {
  const room = new Room({ name: 'trio-friends', chain: { ...guests, newTicket: unexpected } })
  assert.equal(room.capacity, 3)
  const session = '0x' + 'ab'.repeat(32)
  const a = connect(room, 'A', session)
  const welcome = a.messages[0]
  assert(welcome.t === 'welcome' && welcome.session !== session && !welcome.duel)
  room.message(a.id, JSON.stringify({ t: 'entered' }))
  const b = connect(room, 'B')
  assert.equal(room.players.length, 2)
  const [one, two] = room.players
  Object.assign(one.state, { x: -12, y: 0, z: -8 })
  Object.assign(two.state, { x: -7, y: 0, z: -8 })
  for (let i = 0; i < 6 * TICK_RATE; i++) {
    const command = [KEY.fire, 0, 0, -Math.PI / 2, 0]
    room.message(a.id, JSON.stringify({ t: 'i', s: 2 * i + 1, v: room.step, c: [command, command] }))
    room.tick()
  }
  const warmup = b.messages.at(-1)
  assert(warmup?.t === 's' && warmup.l === MATCH.seconds)
  assert.equal(two.health, profileFor(two.character).health)
  assert.equal(one.kills, 0)
  const pending = room.join({ send: unexpected, close: unexpected })
  assert.equal(room.accepting, false)
  room.leave(pending)
  assert.equal(room.accepting, true)
  const c = connect(room, 'C')
  assert.equal(room.accepting, false)
  assert.deepEqual(connect(room, 'D').messages, [{ t: 'full' }])
  assert(room.players.every(p => !p.bot && p.alive && p.spawnStep === room.step))
  for (let i = 0; i < TICK_RATE; i++) room.tick()
  const playing = a.messages.at(-1)
  assert(playing?.t === 's' && playing.l === MATCH.seconds - 1)
  room.leave(c.id)
  for (let i = 0; i < TICK_RATE; i++) room.tick()
  const paused = a.messages.at(-1)
  assert(paused?.t === 's' && paused.l === playing.l && paused.p.length === 2)
  const replacement = connect(room, 'C')
  assert.equal(room.players.length, 3)
  assert(room.players.every(p => !p.bot && !p.address))
  const clients = [a, b, replacement]
  for (let i = 0; i < (MATCH.seconds - 1) * TICK_RATE; i++) {
    if (i % TICK_RATE === 0) for (const { id } of clients) {
      room.message(id, JSON.stringify({ t: 'i', s: 500 + i, v: room.step, c: [[0, 0, 1, 0, 0]] }))
    }
    room.tick()
  }
  assert.equal(room.phase, 'break')
  for (const client of clients) {
    const last = client.messages.at(-1)
    const end = last?.t === 's' && last.ev?.find(e => e.e === 'end')
    assert(end && end.results.length === 3 && end.results.every(p => !p.bot))
  }
  for (let i = 0; i < MATCH.breakSeconds * TICK_RATE; i++) room.tick()
  assert.equal(room.phase, 'play')
  assert(room.players.every(p => p.alive && !p.bot && p.kills === 0))
})

test('the new Arena pot follows the guest balance and the replenished bots before the first kill', () => {
  const room = new Room({ name: 'room-1', chain: guests })
  room.step = MATCH.seconds * TICK_RATE - 1
  const { id, messages } = connect(room, 'Orbit')
  const guest = room.players.find(p => p.id === id)!
  const bot = room.players.find(p => p.bot)!
  guest.chips -= 3
  bot.chips += 3
  assert.equal(room.pot, SEATS * MATCH.chips)
  room.tick()
  assert.equal(room.phase, 'break')
  for (let i = 0; i < MATCH.breakSeconds * TICK_RATE; i++) room.tick()
  const frame = messages.at(-1)
  assert(frame?.t === 's' && frame.ev)
  const start = frame.ev.find(e => e.e === 'start')
  assert(start)
  assert.equal(guest.chips, MATCH.chips - 3)
  assert.equal(bot.chips, MATCH.chips)
  assert.equal(room.pot, SEATS * MATCH.chips - 3)
  assert.equal(start.pot, room.pot)
  const seats = frame.ev.filter(e => e.e === 'player')
  assert.equal(seats.length, SEATS)
  assert.equal(seats.reduce((sum, e) => sum + e.player.chips, 0), start.pot)
})

test('a connected but idle trio guest cannot stop the scoreboard on the final tick', () => {
  const room = new Room({ name: 'trio-idletest', chain: { ...guests, newTicket: unexpected } })
  const clients = ['A', 'B', 'C'].map(name => connect(room, name))
  for (let i = 0; i < MATCH.seconds * TICK_RATE; i++) {
    if (i % TICK_RATE === 0) for (const p of room.players) {
      const forward = p.id === clients[2].id ? 0 : 1
      room.message(p.id, JSON.stringify({ t: 'i', s: i + 1, v: room.step, c: [[0, 0, forward, p.state.yaw, 0]] }))
    }
    room.tick()
  }
  assert.equal(room.phase, 'break')
  for (const { messages } of clients) {
    const last = messages.at(-1)
    assert(last?.t === 's' && last.ev?.some(e => e.e === 'end' && e.results.length === 3))
  }
  for (let i = 0; i < MATCH.breakSeconds * TICK_RATE; i++) room.tick()
  assert.equal(room.humans, 3)
  room.tick()
  assert.equal(room.humans, 2)
})

function duel() {
  const room = new Room({ name: 'duel-1', chain: { ...guests, newTicket: unexpected } })
  const a = connect(room, 'A')
  room.tick()
  assert.equal(room.players.length, 1)
  assert.equal(room.players[0].alive, false)
  const welcome = a.messages[0]
  assert(welcome.t === 'welcome' && welcome.duel?.phase === 'waiting')
  assert.equal(welcome.duel.funds, undefined)
  return { room, a }
}

function result(messages: RoomMessage[]) {
  const events = messages.flatMap((m) => m.t === 's' ? m.ev ?? [] : [])
  const ends = events.filter((e) => e.e === 'end')
  const states = events.filter((e) => e.e === 'duel').map((e) => e.duel).filter((s) => s.phase === 'finished')
  assert.equal(ends.length, 1)
  assert.equal(states.length, 1)
  return { state: states[0], end: ends[0] }
}

test('a lone duel seat times out without a winner or a chain call', () => {
  const { room, a } = duel()
  room.message(a.id, JSON.stringify({ t: 'entered' }))
  for (let i = 0; i < 30 * TICK_RATE; i++) room.tick()
  assert.deepEqual(result(a.messages).state, { phase: 'finished', winner: null, reason: 'timeout' })
  assert.equal(room.accepting, false)
})

test('leaving a live duel cancels the round without a replacement bot', () => {
  const { room, a } = duel()
  const b = connect(room, 'B')
  room.tick()
  room.leave(b.id)
  room.leave(b.id)
  room.tick()
  assert.deepEqual(result(a.messages).state, {
    phase: 'finished', winner: null, reason: 'disconnect',
    funds: { simulated: true, status: 'refunded', pot: 0, balances: { [a.id]: 1, [b.id]: 1 } },
  })
  assert.equal(room.players.length, 1)
  assert.equal(room.accepting, false)
})

for (const goal of [0, 1, 3]) {
  test(`both duel clients see the same single result with ${goal} kills`, () => {
    const { room, a } = duel()
    const b = connect(room, 'B')
    const started = room.step
    assert.notEqual(a.id, b.id)
    const welcome = b.messages[0]
    assert(welcome.t === 'welcome' && welcome.duel?.phase === 'playing')
    const locked = { simulated: true, status: 'locked', pot: 2, balances: { [a.id]: 0, [b.id]: 0 } }
    assert.deepEqual(welcome.duel.funds, locked)
    assert.equal(room.accepting, false)
    assert(room.players.every((p) => !p.bot))
    const extra = connect(room, 'C')
    assert.deepEqual(extra.messages, [{ t: 'full' }])
    room.message(a.id, JSON.stringify({ t: 'entered' }))
    room.message(b.id, JSON.stringify({ t: 'profile', skin: 1 }))
    room.message(b.id, JSON.stringify({ t: 'end', winner: b.id }))
    const [left, right] = room.players
    for (let i = 0; i < 60 * TICK_RATE && room.phase === 'play'; i++) {
      const attack = left.kills < goal && right.alive && room.time >= right.protectedUntil
      if (attack) {
        Object.assign(left.state, { x: -12, y: 0, z: -8 })
        Object.assign(right.state, { x: -7, y: 0, z: -8 })
      }
      for (const id of [a.id, b.id]) {
        const command = [attack && id === a.id ? KEY.fire : 0, 0, 0, -Math.PI / 2, 0]
        room.message(id, JSON.stringify({ t: 'i', s: 2 * i + 1, v: room.step, c: [command, command] }))
      }
      room.tick()
    }
    const outcome = result(a.messages)
    assert.deepEqual(outcome, result(b.messages))
    for (const seat of [a, b]) {
      const events = seat.messages.flatMap((m) => m.t === 's' ? m.ev ?? [] : [])
      const playing = events.flatMap((e) => e.e === 'duel' && e.duel.phase === 'playing' ? [e.duel.funds] : [])
      assert.deepEqual(playing, [locked])
    }
    const expected: DuelState = {
      phase: 'finished', winner: goal ? a.id : null, reason: goal === 3 ? 'score' : 'time',
      funds: {
        simulated: true, status: goal ? 'paid' : 'refunded', pot: 0,
        balances: { [a.id]: goal ? 2 : 1, [b.id]: goal ? 0 : 1 },
      },
    }
    assert.deepEqual(outcome.state, expected)
    assert.equal(outcome.end.results[0].kills, goal)
    assert(outcome.end.results.every((p) => p.change === 0))
    if (goal < 3) assert.equal(room.step - started, 60 * TICK_RATE)
    else assert(room.step - started < 60 * TICK_RATE)
    room.leave(b.id)
    room.tick()
    assert.deepEqual(result(a.messages), outcome)
  })
}

test('crouch survives input masking, prediction correction and remote snapshots, then resets on spawn', () => {
  const room = new Room({ name: 'trio-stance', chain: { ...guests, newTicket: unexpected } })
  const a = connect(room, 'A')
  const b = connect(room, 'B')
  const [p] = room.players
  const client = new Predictor()
  client.place(p.state.x, p.state.y, p.state.z)
  for (const down of [true, false, true]) {
    const read = () => ({ keys: down ? KEY.crouch : 0, right: 0, forward: 0, yaw: 0, pitch: 0 })
    for (let i = 0; i < 3; i++) client.advance(STEP, read, false, () => {})
    room.message(a.id, JSON.stringify({ t: 'i', ...client.take(), v: room.step }))
    room.tick()
    assert.equal(p.state.crouched, down)
    const local = a.messages.at(-1)
    const remote = b.messages.at(-1)
    assert(local?.t === 's' && remote?.t === 's')
    const pose = remote.p.find(row => row[0] === p.id)
    assert(pose)
    assert.equal(!!(pose[6] & FLAG.crouched), down)
    client.state.crouched = !down
    client.correct(local.a, local.y, false, !!(pose[6] & FLAG.crouched))
    assert.equal(client.state.crouched, down)
  }
  p.alive = false
  p.respawnAt = room.step + 1
  room.tick()
  assert(p.alive && !p.state.crouched)
})
