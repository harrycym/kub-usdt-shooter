// Check player zones through the simulation, room and both guest streams.
// Usage: node --test server/test/zones.test.ts
// Process: send real commands at fixed positions with no external services.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CHARACTERS, KEY, profileFor, rayPlayer,
  type ChainPort, type CharacterId, type HitZone, type RoomMessage, type WeaponId,
} from '@killpot/shared'
import { Room } from '../src/room/room.ts'

const unexpected = (): never => assert.fail('No guest chain calls')
const chain: ChainPort = {
  newTicket: unexpected, playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
}
const pitch = { legs: -0.25, body: -0.12, head: 0 }
const expected = {
  gun: { legs: 16, body: 20, head: 44 },
  rifle_c: { legs: 29, body: 36, head: 66 },
}

function pair(weapon: WeaponId, target: CharacterId, name = 'duel-5') {
  const room = new Room({ name, chain })
  function guest(character: CharacterId) {
    const inbox: RoomMessage[] = []
    const id = room.join({ send: text => inbox.push(JSON.parse(text)), close: () => room.leave(id) })
    room.message(id, JSON.stringify({ t: 'hello', name: character, character, weapon }))
    return () => inbox.flatMap(m => m.t === 's' ? m.ev ?? [] : [])
  }
  const shooter = guest('human')
  const receiver = guest(target)
  const [a, b] = room.players
  Object.assign(a.state, { x: -12, y: 0, z: -8 })
  Object.assign(b.state, { x: -7, y: 0, z: -8 })
  b.protectedUntil = 0
  let s = 0
  function fire(angle: number) {
    // Duplicate delivery and bogus client claims must not change the award.
    const c = [[KEY.fire, 0, 0, -Math.PI / 2, angle]]
    const packet = JSON.stringify({ t: 'i', s: ++s, v: room.step + 1, c, zone: 'head', damage: 999 })
    room.message(a.id, packet)
    room.message(a.id, packet)
    room.tick()
  }
  return { room, a, b, shooter, receiver, fire }
}

for (const weapon of ['gun', 'rifle_c'] as const) {
  for (const target of ['fox', 'human', 'robot'] as const) {
    for (const zone of ['legs', 'body', 'head'] as HitZone[]) {
      const hp = profileFor(target).health
      const damage = expected[weapon][zone]
      test(`${weapon} / ${zone} / ${hp} HP leaves ${hp - damage} HP on both streams`, () => {
        const { a, b, shooter, receiver, fire, room } = pair(weapon, target)
        fire(pitch[zone])
        room.tick()
        assert.equal(b.health, hp - damage)
        assert(b.alive && b.health > 0)
        const shot = shooter().find(e => e.e === 'shot')
        assert(shot && shot.hit === b.id && shot.to.every(Number.isFinite))
        for (const events of [shooter(), receiver()]) {
          assert.deepEqual(events.filter(e => e.e === 'impact'), [
            { e: 'impact', by: a.id, target: b.id, at: shot.to, zone },
          ])
          assert.equal(events.filter(e => e.e === 'kill').length, 0)
        }
        assert.deepEqual(shooter().filter(e => e.e === 'hit'), [
          { e: 'hit', target: b.id, damage, head: zone === 'head', killed: false },
        ])
        assert.deepEqual(receiver().filter(e => e.e === 'hurt'), [
          { e: 'hurt', by: a.id, damage, health: hp - damage, from: shot.from },
        ])
        assert(!shooter().some(e => e.e === 'hurt'))
        assert(!receiver().some(e => e.e === 'hit'))
      })
    }
  }
}

for (const crouched of [false, true]) {
  test(`stance crouched=${crouched} uses the first surface for sides, caps and overlap`, () => {
    const drop = crouched ? 0.56 : 0
    const top = 1.45 - drop
    const eps = 1e-6
    const side = (h: number) => rayPlayer(-5, 2 + h, 0, 1, 0, 0, 0, 2, 0, crouched)
    assert.equal(side(-eps), null)
    assert.equal(side(0)?.zone, 'legs')
    assert.equal(side(top / 2 - eps)?.zone, 'legs')
    assert.equal(side(top / 2)?.zone, 'body')
    assert.equal(side(top)?.zone, 'body')
    assert.equal(side(top)?.head, false)
    assert.equal(side(top + eps)?.zone, 'head')
    assert.equal(side(1.62 - drop)?.head, true)
    assert.equal(side(1.82 - drop + eps), null)
    assert.equal(rayPlayer(0, 4, 0, 0, -1, 0, 0, 2, 0, crouched)?.zone, 'head')
    assert.equal(rayPlayer(0.3, 4, 0, 0, -1, 0, 0, 2, 0, crouched)?.zone, 'body')
    assert.equal(rayPlayer(0, 1, 0, 0, 1, 0, 0, 2, 0, crouched)?.zone, 'legs')
  })
}

test('all five characters have the same contact point at each zone', () => {
  for (const angle of Object.values(pitch)) {
    const positions = CHARACTERS.map(character => {
      const { fire, shooter } = pair('gun', character)
      fire(angle)
      const e = shooter().find(e => e.e === 'impact')
      assert(e)
      return JSON.stringify([e.zone, e.at])
    })
    assert.equal(new Set(positions).size, 1)
  }
})

for (const condition of ['warmup', 'protected', 'miss']) {
  test(`${condition} produces no damage or confirmed effect`, () => {
    const { b, shooter, receiver, fire } = pair('rifle_c', 'fox', condition === 'warmup' ? 'trio-warmup' : 'duel-5')
    if (condition === 'protected') b.protectedUntil = 2
    fire(condition === 'miss' ? 0.7 : 0)
    assert.equal(b.health, 90)
    for (const events of [shooter(), receiver()]) {
      assert.equal(events.find(e => e.e === 'shot')?.hit, condition === 'miss' ? -1 : b.id)
      assert(!events.some(e => ['impact', 'hit', 'hurt', 'kill'].includes(e.e)))
    }
  })
}

test('a lethal follow-up scores once and preserves the legacy head flag', () => {
  const { room, a, b, fire, shooter, receiver } = pair('rifle_c', 'fox')
  fire(0)
  assert.equal(b.health, 24)
  const c = Array.from({ length: 2 }, () => [KEY.fire, 0, 0, -Math.PI / 2, 0])
  for (let i = 0; i < 12; i++) {
    const message = JSON.stringify({ t: 'i', s: 2 + i * 2, v: room.step + 1, c })
    room.message(a.id, message)
    room.message(a.id, message)
    room.tick()
  }
  assert.equal(b.health, 0)
  assert.equal(b.deaths, 1)
  assert.equal(a.kills, 1)
  for (const events of [shooter(), receiver()]) {
    assert.equal(events.filter(e => e.e === 'impact').length, 2)
    const kills = events.filter(e => e.e === 'kill')
    assert.equal(kills.length, 1)
    assert.equal(kills[0].head, true)
  }
})

// A owns the stance input and its history. Run these cases as soon as the two patches meet.
if ('crouch' in KEY) {
  for (const [zone, angle] of [['legs', -0.28], ['body', -0.19], ['head', -0.12], ['miss', 0]] as const) {
    test(`rewind uses crouched pose for ${zone}, even after standing up`, () => {
      const { room, a, b, shooter, receiver } = pair('gun', 'human')
      const pose = (keys: number) => {
        room.message(b.id, JSON.stringify({ t: 'i', s: room.step + 1, v: room.step + 1, c: [[keys, 0, 0, 0, 0]] }))
        room.tick()
      }
      pose(Number(KEY.crouch))
      assert.equal(Reflect.get(b.state, 'crouched'), true)
      const v = room.step
      pose(0)
      assert.equal(Reflect.get(b.state, 'crouched'), false)
      room.message(a.id, JSON.stringify({ t: 'i', s: 1, v, c: [[KEY.fire, 0, 0, -Math.PI / 2, angle]] }))
      room.tick()
      for (const events of [shooter(), receiver()]) {
        assert.deepEqual(events.filter(e => e.e === 'impact').map(e => e.zone), zone === 'miss' ? [] : [zone])
      }
      assert.equal(b.health, zone === 'miss' ? 100 : 100 - expected.gun[zone])
    })
  }
}
