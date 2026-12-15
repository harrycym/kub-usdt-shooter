// Exercise both free choices using a fixed virtual clock.
// Usage: node --test shared/test/weapons.test.ts
// Process: compare actual steps, including reload boundaries and base movement.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHARACTERS, KEY, PLAYER, STEP, STEP_RATE, newPlayerState, profileFor, stepPlayer } from '../src/index.ts'

const still = { right: 0, forward: 0, yaw: 0, pitch: 0 }
const fire = { ...still, keys: KEY.fire }

for (const [id, capacity, rate, seconds, mobility] of [
  ['gun', 30, 8, 1.5, 1], ['rifle_c', 16, 4, 2, .85],
] as const) {
  test(`${id} holds its advertised rate for three seconds and reloads exactly one magazine`, () => {
    const s = newPlayerState('human', id)
    assert.equal(s.ammo, capacity)
    for (let second = 1; second <= 3; second++) {
      for (let t = 0; t < STEP_RATE; t++) stepPlayer(s, fire, STEP)
      assert.equal(s.ammo, capacity - rate * second)
    }
    for (const empty of [false, true]) {
      if (empty) {
        for (let i = 0; i < STEP_RATE * 5 && s.ammo; i++) stepPlayer(s, fire, STEP)
        assert.equal(s.ammo, 0)
      }
      assert(stepPlayer(s, { ...still, keys: empty ? KEY.fire : KEY.reload }, STEP).reloadStarted)
      assert.equal(s.reload, seconds)
      for (let t = 0; t < seconds * STEP_RATE; t++) {
        assert(s.reload > 0)
        assert(!stepPlayer(s, fire, STEP).fired)
      }
      assert.equal(s.reload, 0)
      assert.equal(s.ammo, capacity)
      assert(!stepPlayer(s, { ...still, keys: KEY.reload }, STEP).reloadStarted)
    }
  })

  test(`${id} scales only the active firing movement of each character`, () => {
    for (const character of CHARACTERS) for (const run of [0, KEY.run]) {
      const profile = profileFor(character)
      const speed = run ? profile.run : profile.walk
      const s = Object.assign(newPlayerState(character, id), { x: -12, z: -8 })
      const walk = { ...still, keys: run, forward: 100, yaw: -Math.PI / 2 }
      stepPlayer(s, { ...walk, keys: run | KEY.fire }, STEP)
      assert.ok(Math.abs(s.vx - speed * mobility * PLAYER.groundGrip * STEP) < 1e-8)
      for (let t = 1; t < Math.ceil(STEP_RATE / rate); t++) stepPlayer(s, walk, STEP)
      const before = s.vx
      stepPlayer(s, walk, STEP)
      assert.ok(Math.abs(s.vx - (before + (speed - before) * PLAYER.groundGrip * STEP)) < 1e-8)
    }
  })
}
