// Rift route and map selection checks.
// Usage: node --test server/test/rift.test.ts
// Process: run the production movement and bot graph on all four entrances.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RIFT, MAPS, PLAYER, blocked, moveBody, mapId } from '@killpot/shared'
import { getNav, nearest } from '../src/room/nav.ts'

test('Rift is opt-in and has twelve usable spawns', () => {
  for (const id of ['foundry', 'tilt', 'rift']) assert.equal(MAPS[mapId(id)].id, id)
  for (const id of ['unknown', null, '', 'Rift']) assert.equal(mapId(id), 'foundry')
  assert.equal(RIFT.spawns.length, 12)
  const nav = getNav(RIFT)
  for (const { x, y, z } of RIFT.spawns) {
    assert.equal(blocked(x, y, z, RIFT), false)
    assert.ok(blocked(x, y - 0.01, z, RIFT))
    const at = nav.points[nearest(nav, x, y, z)]
    assert.ok(at && Math.hypot(at.x - x, at.z - z) < 0.5)
  }
})

for (const t of [-1, 1])
  for (const s of [-1, 1]) {
    test('Stairs and gallery ' + s + ',' + t + ' are reachable on foot and by bots', () => {
      const nav = getNav(RIFT)
      const z = 7.5 * t
      for (const v of [PLAYER.walk, PLAYER.run]) {
        const p = { x: s * 11, y: 0, z, vx: -s * v, vy: 0, vz: 0, ground: true }
        let landed = false
        for (let i = 0; i < Math.ceil((8 * 30) / v); i++) {
          p.vx = -s * v
          p.vy -= PLAYER.gravity / 30
          moveBody(p, 1 / 30, RIFT)
          if (p.y === 2.65 && p.ground) landed = true
        }
        assert.ok(landed && p.x * s < 3.2 && p.y === 2.65, JSON.stringify(p))
      }
      const reached = new Set([nearest(nav, 11 * s, 0, z)])
      for (const index of reached) for (const { to } of nav.links[index]) reached.add(to)
      assert.ok(
        [...reached].some(
          (i) => nav.points[i].y === 2.65 && Math.abs(nav.points[i].z - z) < 1 && Math.abs(nav.points[i].x) < 1,
        ),
      )
      for (let k = 0; k <= 24; k++) assert.equal(blocked(0, 0, t * (4.5 + k / 4), RIFT), false)
    })
  }
