// Verify Survival using real room messages and combat simulation.
// Usage: node --test server/test/survival.test.ts
// Process: put players on a clear test lane and only control their inputs and positions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  KEY, MATCH, TICK_RATE, hasBoss, price, waveGoal,
  type ChainPort, type RoomMessage, type SurvivalCommand, type SurvivalState,
} from '@killpot/shared'
import { Room, type Player } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('No chain calls in Survival')
const chain: ChainPort = { newTicket: unexpected, playerOfTicket: unexpected,
  recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected }
const name = 'survival-0123456789abcdef01234567'
const aim = { right: 0, forward: 0, yaw: -Math.PI / 2, pitch: -0.12, keys: 0 }

function setup() {
  let seed = 14
  const room = new Room({ name, chain, random: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 })
  function connect() {
    let state!: SurvivalState
    let closed = false
    const messages: RoomMessage[] = []
    const id = room.join({
      send(text) {
        const msg = JSON.parse(text) as RoomMessage
        if (msg.t === 'welcome') state = msg.survival!
        if (msg.t === 's') for (const e of msg.ev ?? []) if (e.e === 'survival') state = e.state
        if (msg.t !== 's' || msg.ev) messages.push(msg)
      },
      close() { closed = true; room.leave(id) },
    })
    const send = (m: object) => room.message(id, JSON.stringify(m))
    send({ t: 'hello', character: 'human', session: '0x' + 'ab'.repeat(32), weapon: 'rifle_c' })
    send({ t: 'entered' })
    send({ t: 'profile', skin: 1 })
    const p = room.players.find(q => q.id === id)!
    const self = () => state.team.find(s => s.id === id)!
    function act(action: SurvivalCommand['action']) {
      const msg = { t: 'survival', run: state.run, wave: state.wave, revision: self().revision, action }
      send(msg)
      return msg
    }
    const input = (keys = 0) => send({ t: 'i', s: p.queued + 1, v: room.step + 1, c: [[keys, 0, 0, aim.yaw, aim.pitch]] })
    return { id, p, send, act, input, messages, self, state: () => state, closed: () => closed }
  }
  const one = connect()
  function lane(target?: Player) {
    Object.assign(one.p.state, { x: -12, y: 0, z: -8 })
    for (const p of room.players) {
      if (!p.bot) continue
      Object.assign(p.state, { x: -7, y: 0, z: p === target ? -8 : -12 })
      p.bot.command = () => aim
    }
  }
  function fire(p: Player) {
    lane(p)
    one.p.state.ammo = 16
    one.p.state.cooldown = 0
    one.input(KEY.fire)
    room.tick()
  }
  function clear() {
    let ticks = 0
    const bosses = new Set<number>()
    const wave = one.state().wave
    while (one.state().phase === 'wave' && ticks++ < 2000) {
      const target = room.players.find(p => p.bot)
      if (target) {
        const e = one.state().enemies.find(e => e.id === target.id)!
        if (e.kind === 'boss') {
          bosses.add(e.id)
          assert.equal(one.state().kills, one.state().goal - 1)
          assert.ok(e.maxHp >= 480)
        }
        fire(target)
      } else room.tick()
    }
    assert.equal(bosses.size, Number(hasBoss(wave)))
    assert.equal(one.state().phase, 'shop')
    assert.equal(one.state().kills, one.state().goal)
    assert.ok(room.players.every(p => !p.bot))
  }
  function attack(p: Player) {
    const bot = room.players.find(q => q.bot)!
    lane(bot)
    Object.assign(p.state, { x: p === one.p ? -12 : -10, y: 0, z: -8 })
    p.protectedUntil = 0
    bot.state.cooldown = 0
    bot.bot!.command = () => ({ ...aim, keys: KEY.fire, yaw: Math.PI / 2 })
    room.tick()
  }
  return { room, connect, one, lane, clear, fire, attack }
}

test('private guest seats ignore wallet, reject a fourth guest and never backfill Arena', () => {
  const { room, one, connect } = setup()
  assert.equal(room.players.length, 1)
  assert.equal(one.state().phase, 'camp')
  const two = connect(), three = connect(), four = connect()
  room.tick()
  assert.equal(four.messages[0].t, 'full')
  assert.ok(four.closed())
  assert.equal(room.pot, 0)
  assert.equal(room.humans, 3)
  one.act('ready')
  two.act('ready')
  room.tick()
  assert.equal(one.state().seconds, 20)
  one.act('cancel')
  two.act('cancel')
  room.tick()
  assert.equal(three.state().seconds, 0)
  room.leave(three.id)
  room.leave(two.id)
  room.tick()
  assert.equal(room.players.length, 1)
  assert.equal(room.players[0].skin, 0)
})

test('six exact waves, variable NPC health, 2 bosses, upgrades, shop replay and run reset', () => {
  const { room, one, clear, fire, attack } = setup()
  let total = 0
  let stale: object = {}
  for (let wave = 1; wave <= 6; wave++) {
    one.act('ready')
    room.tick()
    assert.equal(one.state().goal, waveGoal(wave, 1))
    const first = one.state().enemies[0]
    assert.equal(first.hp, 72 + 10 * (wave - 1))
    const before = one.self().points
    one.act('power')
    fire(room.players[1])
    assert.equal(one.self().points, before, 'no purchases in combat')
    assert.equal(first.hp - one.state().enemies[0].hp, wave === 1 ? 36 : 41)
    if (wave === 2) {
      attack(one.p)
      assert.equal(one.p.health, 100)
      assert.ok(one.self().armor < 40 && one.self().armor > 0)
    }
    if (wave === 3) one.p.health = 40
    clear()
    total += waveGoal(wave, 1)
    assert.equal(one.state().total, total)
    assert.equal(one.self().points, before + 20 * waveGoal(wave, 1) + 40 + (hasBoss(wave) ? 60 : 0))
    if (wave === 1) {
      assert.equal(price('heal', one.self()), null)
      one.act('heal')
      one.send({ ...one.act('power'), cost: -999, points: 999 })
      room.tick()
      assert.equal(one.self().power, 1)
      assert.equal(one.self().points, 40)
      one.act('power')
      one.act('armor')
      room.tick()
      assert.equal(one.self().armor, 40)
      assert.equal(one.self().points, 0)
    }
    if (wave === 2) {
      stale = one.act('siphon')
      room.tick()
      assert.equal(one.self().siphon, 1)
    }
    if (wave === 3) {
      assert.equal(one.p.health, 40 + 3 * 6)
      one.act('heal')
      room.tick()
      assert.equal(one.p.health, 100)
    }
  }
  assert.equal(one.p.kills, total)
  one.act('ready')
  room.tick()
  for (let i = 0; i < 60 && one.p.alive; i++) attack(one.p)
  assert.equal(one.state().phase, 'over')
  assert.equal(one.state().total, total)
  assert.equal(room.players.length, 1)
  one.act('ready')
  room.tick()
  assert.equal(one.state().run, 2)
  assert.equal(one.state().wave, 1)
  assert.equal(one.p.health, 100)
  assert.equal(one.p.kills, 0)
  clear()
  one.act('ready')
  room.tick()
  clear()
  one.send(stale)
  room.tick()
  assert.deepEqual([one.self().armor, one.self().power, one.self().siphon], [0, 0, 0])
})

test('twelve waves fund every upgrade, capped purchases and unknown items never debit points', () => {
  const { room, one, clear, fire } = setup()
  for (let n = 1; n <= 12; n++) {
    one.act('ready')
    room.tick()
    clear()
  }
  assert.equal(one.state().total, 114)
  assert.equal(one.self().points, 3000)
  for (const [item, count] of [['armor', 3], ['power', 8], ['siphon', 4]] as const) {
    for (let i = 0; i < count; i++) {
      const before = one.self()
      const cost = price(item, before)
      assert.notEqual(cost, null)
      const request = one.act(item)
      one.send(request)
      room.tick()
      assert.equal(one.self().points, before.points - cost!)
      assert.equal(one.self().revision, before.revision + 1)
    }
    assert.equal(price(item, one.self()), null)
    const full = one.self()
    one.act(item)
    room.tick()
    assert.deepEqual(one.self(), full)
  }
  const capped = one.self()
  assert.deepEqual([capped.armor, capped.power, capped.siphon, capped.points], [100, 8, 4, 360])
  one.send({ ...one.act('heal'), action: 'refund', cost: -1000 })
  room.tick()
  assert.deepEqual(one.self(), capped)
  one.act('ready')
  room.tick()
  const initial = one.state().enemies[0].hp
  fire(room.players[1])
  assert.equal(initial - one.state().enemies[0].hp, 79)
  assert.equal(waveGoal(100, 3), 24)
})

test('the last cancelled vote removes the countdown even if the first voter disconnected', () => {
  const { room, one, connect } = setup()
  const second = connect()
  const third = connect()
  one.act('ready')
  second.act('ready')
  room.tick()
  assert.equal(third.state().seconds, 20)
  room.leave(one.id)
  second.act('cancel')
  for (let tick = 0; tick <= 21 * TICK_RATE; tick++) room.tick()
  assert.equal(third.state().seconds, 0)
  assert.equal(third.state().phase, 'camp')
  second.act('ready')
  third.act('ready')
  room.tick()
  assert.equal(third.state().goal, 6)
  assert.deepEqual(second.state(), third.state())
})

test('allies cannot harm each other, fallen players and late guests wait for the next wave', () => {
  const { room, connect, one, clear, fire, attack } = setup()
  const two = connect()
  one.act('ready')
  two.act('ready')
  room.tick()
  Object.assign(two.p.state, { x: -10, y: 0, z: -8 })
  two.p.protectedUntil = 0
  fire(room.players[2])
  assert.equal(two.p.health, 100)
  assert.equal(room.players[2].health, 36)
  Object.assign(one.p.state, { x: -15, y: 0, z: -12 })
  two.p.health = 1
  // Put the injured ally first in the line.
  Object.assign(two.p.state, { x: -10, y: 0, z: -8 })
  attack(two.p)
  assert.ok(!two.p.alive)
  const three = connect()
  assert.equal(three.self().hp, 0)
  assert.equal(one.state().goal, waveGoal(1, 2))
  clear()
  assert.equal(two.self().hp, 50)
  assert.equal(three.self().hp, 50)
  assert.equal(two.self().points, one.self().points)
  assert.deepEqual(two.state(), one.state())
  one.act('ready')
  for (let i = 0; i <= 20 * TICK_RATE; i++) room.tick()
  assert.equal(three.state().phase, 'wave')
  assert.equal(three.state().goal, waveGoal(2, 3))
  assert.ok(three.p.alive && two.p.alive)
})

test('camp ignores the Arena clock, then autonomous NPCs pursue and defeat an idle player', () => {
  const { room, one } = setup()
  for (let i = 0; i < (MATCH.seconds + 1) * TICK_RATE; i++) {
    if (i % 30 === 0) one.input()
    room.tick()
  }
  assert.equal(room.phase, 'play')
  assert.equal(one.state().phase, 'camp')
  one.act('ready')
  for (let i = 0; i < 90 * TICK_RATE && one.state().phase !== 'over'; i++) {
    if (i % 30 === 0) one.input()
    room.tick()
  }
  assert.equal(one.state().phase, 'over')
  assert.equal(room.pot, 0)
})

test('Warden locks a zone, consumes armor first, misses airborne and distant guests, and cancels on death', () => {
  const { room, one, clear, fire, lane } = setup()
  for (let i = 0; i < 2; i++) {
    one.act('ready')
    room.tick()
    clear()
  }
  one.act('armor')
  room.tick()
  one.act('ready')
  room.tick()
  for (let tick = 0; !one.state().enemies.some(e => e.kind === 'boss') && tick < 500; tick++) {
    const target = room.players.find(p => p.bot)
    if (target) fire(target)
    else room.tick()
  }
  const boss = room.players.find(p => p.bot)!
  assert.equal(one.state().enemies[0]?.kind, 'boss')
  lane(boss)
  const warning = () => {
    for (let tick = 0; tick < 5 * TICK_RATE && !one.state().shock; tick++) room.tick()
    const zone = one.state().shock!
    assert.equal(zone.at, room.step + 2 * TICK_RATE)
    for (let i = 0; i < 2 * TICK_RATE - 1; i++) room.tick()
    assert.deepEqual(one.state().shock, zone)
    return zone
  }
  warning()
  assert.equal(one.self().armor, 40)
  room.tick()
  assert.equal(one.self().armor, 16)
  assert.equal(one.self().hp, 100)
  const zone = warning()
  one.p.state.x = zone.x + 6
  room.tick()
  assert.equal(one.self().armor, 16)
  lane(boss)
  warning()
  one.input(KEY.jump)
  room.tick()
  assert.equal(one.p.state.ground, false)
  assert.equal(one.self().armor, 16)
  for (let i = 0; i < 50; i++) {
    one.input()
    room.tick()
  }
  assert.equal(one.p.state.ground, true)
  warning()
  room.tick()
  assert.equal(one.self().armor, 0)
  assert.equal(one.p.health, 92)
  warning()
  boss.health = 1
  fire(boss)
  assert.equal(one.p.health, 92)
  assert.equal(one.state().phase, 'shop')
  assert.equal(one.state().shock, undefined)
})

test('a disconnect cannot strand spectators or leak upgrades into another run', () => {
  const { room, one, connect, clear } = setup()
  one.act('ready')
  room.tick()
  clear()
  one.act('power')
  room.tick()
  one.act('ready')
  room.tick()
  const waiting = connect()
  assert.equal(waiting.self().hp, 0)
  room.leave(one.id)
  room.tick()
  assert.equal(waiting.state().phase, 'over')
  waiting.act('ready')
  room.tick()
  assert.equal(waiting.self().hp, 100)
  assert.equal(waiting.self().power, 0)
  assert.equal(waiting.self().points, 0)
  assert.equal(waiting.state().wave, 1)
  assert.equal(waiting.messages.filter(m => m.t === 's').flatMap(m => m.ev ?? [])
    .filter(e => e.e === 'spawn' && e.id === waiting.id).length, 1)
})
