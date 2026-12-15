// Viewers of a duel: they see the match from the watch link, touch nothing and cost the players nothing.
// Usage: npm test
// Process: two guests duel in a room while viewers watch, then check what each side received.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  KEY, MAX_VIEWERS, TICK_RATE, VIEW_EVERY,
  type ChainPort, type RoomEvent, type RoomMessage, type WatchMessage,
} from '@killpot/shared'
import { Room } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('Guest play must not use the chain')
const guests: ChainPort = {
  newTicket: unexpected, playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
}

function connect(room: Room, name: string) {
  const messages: RoomMessage[] = []
  const id = room.join({ send: (text) => messages.push(JSON.parse(text)), close: () => room.leave(id) })
  room.message(id, JSON.stringify({ t: 'hello', name }))
  return { id, messages }
}

function viewer(room: Room) {
  const messages: WatchMessage[] = []
  let closed = false
  const id = room.watch({ send: (text) => messages.push(JSON.parse(text)), close: () => { closed = true } })
  return { id, messages, get closed() { return closed } }
}

/** The watch snapshots, and their events with the step each happened on. */
function seen(messages: WatchMessage[]) {
  const snapshots = messages.filter((m) => m.t === 'w')
  const events = snapshots.flatMap((m) => m.ev ?? [])
  return { snapshots, events, of: <E extends RoomEvent['e']>(e: E) => events.filter(([, x]) => x.e === e) as [number, Extract<RoomEvent, { e: E }>][] }
}

/** Two guests in a live duel, A standing in B's sights. */
function liveDuel() {
  const room = new Room({ name: 'duel-1', chain: guests })
  const a = connect(room, 'A')
  room.tick()
  const b = connect(room, 'B')
  return { room, a, b }
}

/** A fires at B every step until the duel is over or the time runs out. */
function play(room: Room, a: { id: number }, b: { id: number }, seconds = 60) {
  const [left, right] = room.players
  for (let i = 0; i < seconds * TICK_RATE && room.phase === 'play'; i++) {
    const attack = right.alive && room.time >= right.protectedUntil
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
}

test('a viewer of a waiting duel is not a player and does not take the rival seat', () => {
  const room = new Room({ name: 'duel-1', chain: guests })
  const a = connect(room, 'A')
  room.tick()
  const v = viewer(room)
  assert.notEqual(v.id, null)
  assert.equal(room.humans, 1)
  assert.equal(room.watching, 1)
  assert.equal(room.accepting, true)
  const welcome = v.messages[0]
  assert(welcome.t === 'watch')
  assert.equal(welcome.room, 'duel-1')
  assert.equal(welcome.map, 'foundry')
  assert.equal(welcome.duel?.phase, 'waiting')
  assert.deepEqual(welcome.players.map((p) => p.name), ['A'])
  assert.equal(welcome.health.length, 1)
  assert.equal(welcome.viewers, 1)
  // The rival still gets the seat, and the duel starts for both players.
  const b = connect(room, 'B')
  const started = b.messages[0]
  assert(started.t === 'welcome' && started.duel?.phase === 'playing')
  assert.equal(room.players.length, 2)
  for (let i = 0; i < VIEW_EVERY; i++) room.tick()
  assert.equal(seen(v.messages).of('duel').at(-1)?.[1].duel.phase, 'playing')
  assert.deepEqual(seen(v.messages).of('join').map(([, e]) => e.player.name), ['B'])
  room.leave(a.id)
})

test('a viewer cannot move, shoot, take a seat or change a name', () => {
  const { room, a, b } = liveDuel()
  const v = viewer(room)
  const before = room.players.map((p) => ({ ...p.state }))
  const id = v.id!
  room.watchMessage(id, JSON.stringify({ t: 'hello', name: 'Sneaky' }))
  room.watchMessage(id, JSON.stringify({ t: 'i', s: 1, v: room.step, c: [[KEY.fire, 100, 100, 1, 0]] }))
  room.watchMessage(id, JSON.stringify({ t: 'profile', name: 'Sneaky' }))
  room.watchMessage(id, 'x'.repeat(5000))
  // The viewer's number is not a player's number: a message under it reaches nobody.
  room.message(id, JSON.stringify({ t: 'profile', name: 'Sneaky' }))
  for (let i = 0; i < 5; i++) room.tick()
  assert.equal(room.players.length, 2)
  assert(room.players.every((p) => p.name !== 'Sneaky'))
  assert.deepEqual(room.players.map((p) => ({ x: p.state.x, z: p.state.z })), before.map((s) => ({ x: s.x, z: s.z })))
  assert.equal(room.humans, 2)
  room.watchMessage(id, JSON.stringify({ t: 'ping', c: 42 }))
  assert.deepEqual(v.messages.at(-1), { t: 'pong', c: 42 })
  assert.equal(seen(v.messages).of('shot').length, 0)
  room.leave(a.id)
  room.leave(b.id)
})

test('viewers get a third of the snapshots with health, and players still get every step', () => {
  const { room, a, b } = liveDuel()
  const v = viewer(room)
  const playerSnapshots = a.messages.filter((m) => m.t === 's').length
  for (let i = 0; i < TICK_RATE; i++) room.tick()
  assert.equal(a.messages.filter((m) => m.t === 's').length - playerSnapshots, TICK_RATE)
  const { snapshots } = seen(v.messages)
  assert.equal(snapshots.length, TICK_RATE / VIEW_EVERY)
  for (const s of snapshots) {
    assert.equal(s.k % VIEW_EVERY, 0)
    assert.equal(s.p.length, 2)
    assert.deepEqual(s.h, room.players.map((p) => p.health))
    assert.equal(s.n, 1)
  }
  // The players' own messages do not change with someone watching.
  const quiet = liveDuel()
  for (let i = 0; i < TICK_RATE; i++) quiet.room.tick()
  const shape = (m: RoomMessage) => m.t === 's' ? Object.keys(m).sort().join() : m.t
  assert.deepEqual(a.messages.slice(-5).map(shape), quiet.a.messages.slice(-5).map(shape))
  room.leave(a.id)
  room.leave(b.id)
})

test('viewers see every shot, hit and kill of the duel on the step it happened, and the final result', () => {
  const { room, a, b } = liveDuel()
  const v = viewer(room)
  const from = room.step
  play(room, a, b)
  // The last events wait for the next watch snapshot.
  for (let i = 0; i < VIEW_EVERY; i++) room.tick()
  const watched = seen(v.messages)
  const playerEvents = a.messages.flatMap((m) => m.t === 's' && m.k > from ? (m.ev ?? []).map((e) => [m.k, e] as const) : [])
  const shared = (e: RoomEvent) => !['hit', 'hurt', 'stake-tx', 'stake-error', 'stake-payout'].includes(e.e)
  // Same events, same steps, same order: what a player sees of the others is what a viewer sees.
  assert.deepEqual(watched.events, playerEvents.filter(([, e]) => shared(e)))
  assert.equal(watched.of('kill').length, 3)
  assert.equal(watched.of('shot').length > 3, true)
  const finished = watched.of('duel').at(-1)![1].duel
  assert.equal(finished.phase, 'finished')
  assert.equal(finished.reason, 'score')
  assert.equal(finished.winner, a.id)
  assert.equal(watched.of('end').length, 1)
  // Health after each kill: the victim is at zero in the next snapshot.
  const [, firstKill] = watched.of('kill')[0]
  const after = watched.snapshots.find((s) => s.ev?.some(([, e]) => e === firstKill))!
  assert.equal(after.h[after.p.findIndex((p) => p[0] === firstKill.victim)], 0)
  room.leave(a.id)
  room.leave(b.id)
})

test('the last events reach the viewers when the room closes, then they are let go', () => {
  const { room, a, b } = liveDuel()
  const v = viewer(room)
  room.tick()
  while (room.step % VIEW_EVERY !== 1) room.tick()
  // B leaves between two watch snapshots: the round ends right away.
  room.leave(b.id)
  room.leave(a.id)
  assert.equal(room.humans, 0)
  room.closeViewers()
  assert.equal(v.closed, true)
  assert.equal(room.watching, 0)
  const finished = seen(v.messages).of('duel').at(-1)?.[1].duel
  assert.equal(finished?.phase, 'finished')
  assert.equal(finished?.reason, 'disconnect')
  assert.equal(seen(v.messages).of('end').length, 1)
})

test(`a room takes ${MAX_VIEWERS} viewers, and one who leaves frees a place`, () => {
  const { room, a, b } = liveDuel()
  const all = Array.from({ length: MAX_VIEWERS }, () => viewer(room))
  assert(all.every((v) => v.id !== null))
  assert.equal(viewer(room).id, null)
  assert.equal(room.watching, MAX_VIEWERS)
  room.unwatch(all[0].id!)
  assert.notEqual(viewer(room).id, null)
  // A crowd watching never counts as players.
  assert.equal(room.humans, 2)
  room.tick()
  assert.deepEqual(room.live(), {
    room: 'duel-1', map: 'foundry', phase: 'playing', viewers: MAX_VIEWERS,
    players: room.players.map((p) => ({ name: p.name, color: p.color, kills: 0 })),
  })
  room.leave(a.id)
  room.leave(b.id)
  assert.equal(room.live(), null)
})

test('a payout transaction for the players is not passed on to viewers', () => {
  const { room, a, b } = liveDuel()
  const v = viewer(room)
  ;(room as unknown as { shared: RoomEvent[] }).shared.push({ e: 'stake-payout', tx: 'AQID' }, { e: 'player', player: { ...a.messages[0] as never, id: a.id } })
  for (let i = 0; i < VIEW_EVERY; i++) room.tick()
  assert.equal(seen(v.messages).of('stake-payout').length, 0)
  assert.equal(seen(v.messages).of('player').length, 1)
  assert.equal(a.messages.flatMap((m) => m.t === 's' ? m.ev ?? [] : []).filter((e) => e.e === 'stake-payout').length, 1)
  room.leave(a.id)
  room.leave(b.id)
})

test('a duel on the pinball table tells viewers its arena and sends them the table with every snapshot', () => {
  const room = new Room({ name: 'duel-1', map: 'tilt', chain: guests })
  const a = connect(room, 'A')
  room.tick()
  const b = connect(room, 'B')
  const v = viewer(room)
  const welcome = v.messages[0]
  assert.equal(welcome.t === 'watch' && welcome.map, 'tilt')
  for (let i = 0; i < VIEW_EVERY * 4; i++) room.tick()
  const { snapshots } = seen(v.messages)
  assert.ok(snapshots.length >= 4)
  for (const s of snapshots) assert.ok(s.t === 'w' && s.tilt && Array.isArray(s.tilt.balls))
  assert.equal(room.live()?.map, 'tilt')
  room.leave(a.id)
  room.leave(b.id)
})

test('viewers of a Drydock duel get the wall panels in the welcome and in every snapshot', () => {
  const room = new Room({ name: 'duel-1', map: 'drydock', chain: guests })
  const a = connect(room, 'A')
  room.tick()
  const b = connect(room, 'B')
  const v = viewer(room)
  const welcome = v.messages[0]
  assert.ok(welcome.t === 'watch' && welcome.map === 'drydock' && typeof welcome.panels === 'number')
  for (let i = 0; i < VIEW_EVERY * 2; i++) room.tick()
  const { snapshots } = seen(v.messages)
  assert.ok(snapshots.length >= 2)
  for (const s of snapshots) assert.ok(s.t === 'w' && typeof s.panels === 'number' && typeof s.cracked === 'number')
  room.leave(a.id)
  room.leave(b.id)
})
