// Check the free roster and its movement using the same step as the room and the client.
// Usage: node --test shared/test/profiles.test.ts
// Process: exercise each character from rest in both movement modes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHARACTERS, CHARACTER_PROFILE, KEY, PLAYER, STEP, newPlayerState, profileFor, stepPlayer } from '../src/index.ts'

const expected = {
  human: ['balanced', 100, 5, 7],
  robot: ['heavy', 110, 4.5, 6.3],
  fox: ['light', 90, 5.5, 7.7],
  alien: ['light', 90, 5.5, 7.7],
  valkyrie: ['balanced', 100, 5, 7],
} as const

for (const character of CHARACTERS) {
  test(`${character} gets the advertised health, walk and sprint speeds`, () => {
    const [id, health, walk, run] = expected[character]
    assert.equal(CHARACTER_PROFILE[character], id)
    assert.equal(profileFor(character).health, health)
    for (const keys of [0, KEY.run]) {
      const player = Object.assign(newPlayerState(character), { x: -12, z: -8 })
      stepPlayer(player, { keys, right: 0, forward: 100, yaw: -Math.PI / 2, pitch: 0 }, STEP)
      const target = keys === KEY.run ? run : walk
      assert.ok(Math.abs(player.vx - target * PLAYER.groundGrip * STEP) < 1e-8)
    }
  })
}
