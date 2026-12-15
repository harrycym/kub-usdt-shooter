// Check standing clearance, cover and speed for the same characters used by the room.
// Usage: node --test shared/test/crouch.test.ts
// Process: use real arena geometry with deterministic shared movement steps.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHARACTERS, KEY, PLAYER, STEP, eyeHeight, newPlayerState, profileFor, rayPlayer, raycast, stepPlayer } from '../src/index.ts'

const command = (keys: number, forward = 0) => ({ keys, right: 0, forward, yaw: 0, pitch: 0 })

test('every profile crouches below the center crate and slows even with sprint held', () => {
  for (const character of CHARACTERS) {
    const p = Object.assign(newPlayerState(character), { x: -6, z: 0 })
    for (let n = 0; n < 45; n++) stepPlayer(p, command(KEY.run | KEY.crouch, 100), STEP)
    assert(p.crouched && !p.running && p.ground)
    assert(Math.abs(-p.vz - profileFor(character).walk * PLAYER.crouchSpeed) < 0.01)
    assert(raycast(-9, eyeHeight(true), 0, -1, 0, 0, 2))
    assert.equal(raycast(-9, eyeHeight(false), 0, -1, 0, 0, 2), null)
    stepPlayer(p, command(0), STEP)
    assert(!p.crouched)
  }
})

test('a crouched body stays under the catwalk until there is room to stand', () => {
  const p = Object.assign(newPlayerState(), { x: -11, y: 1.4, z: 7, ground: false, crouched: true })
  stepPlayer(p, command(0), STEP)
  assert(p.crouched)
  p.vy = 10
  stepPlayer(p, command(0), STEP)
  assert(p.crouched && p.vy === 0)
  assert(p.y + PLAYER.height - PLAYER.crouchDrop <= 2.7)
  for (let n = 0; n < 50; n++) stepPlayer(p, command(0), STEP)
  assert(p.ground && !p.crouched && p.y === 0)
})

test('remote hit volume follows the same stance as the camera', () => {
  const cross = (y: number, crouched: boolean) => rayPlayer(0, y, 3, 0, 0, -1, 0, 0, 0, crouched)
  assert(cross(1.6, false)?.head)
  assert.equal(cross(1.6, true), null)
  assert(cross(eyeHeight(true), true)?.head)
  assert.equal(cross(0.52, true)?.head, false)
  assert.equal(cross(1.3, true), null)
})
