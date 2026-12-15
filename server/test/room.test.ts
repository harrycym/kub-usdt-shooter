// Exercise actual room ticks with independent clients and an in-memory chain port.
// Usage: npm test
// Process: send only client messages, then check the published state and room outcomes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHARACTERS, KEY, MATCH, PLAYER, SEATS, SEND_RATE, STEP, STEP_RATE, TICK_RATE, type ChainPort, type RoomMessage } from '@killpot/shared'
import { Predictor } from '../../client/src/game/predict.ts'
import { Room } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('Guest play must not use the chain')
const guests: ChainPort = {
  newTicket: () => '0x12', playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
}

function connect(room: Room, name: string) {
  const messages: RoomMessage[] = []
  const id = room.join({ send: (text) => messages.push(JSON.parse(text)), close: () => room.leave(id) })
  room.message(id, JSON.stringify({ t: 'hello', name }))
  return { id, messages }
}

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
  assert.equal(b.health, PLAYER.health)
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
  assert.equal(b.health, PLAYER.health)
})
