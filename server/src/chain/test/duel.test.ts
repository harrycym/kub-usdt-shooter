// Verify the two-seat simulation without a wallet or chain transport.
// Usage: node --test server/src/chain/test/duel.test.ts
// Process: check immutable room snapshots, conservation and replayed results.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MockDuelPot, type MockDuelFunds } from '../duel.ts'

const a = 0
const b = 17

function check(funds: MockDuelFunds, status: MockDuelFunds['status'], pot: number, left: number, right: number) {
  assert.deepEqual(funds, { simulated: true, status, pot, balances: { [a]: left, [b]: right } })
  assert.equal(funds.pot + Object.values(funds.balances).reduce((sum, n) => sum + n, 0), 2)
}

test('starting with two seats locks exactly one simulated USDT from each', () => {
  const duel = new MockDuelPot(a, b)
  const start = duel.snapshot()
  check(start, 'locked', 2, 0, 0)
  assert(Object.isFrozen(start) && Object.isFrozen(start.balances))
  duel.settle(b, 'score')
  check(start, 'locked', 2, 0, 0)
})

for (const reason of ['score', 'time'] as const) {
  for (const winner of [a, b]) {
    test(`${reason} pays seat ${winner} once, even after a conflicting result or leave`, () => {
      const duel = new MockDuelPot(a, b)
      const paid = duel.settle(winner, reason)
      check(paid, 'paid', 0, winner === a ? 2 : 0, winner === b ? 2 : 0)
      assert.strictEqual(duel.settle(winner, reason), paid)
      assert.strictEqual(duel.settle(winner === a ? b : a, reason), paid)
      assert.strictEqual(duel.settle(null, 'disconnect'), paid)
      assert.strictEqual(duel.snapshot(), paid)
    })
  }
}

for (const reason of ['time', 'score', 'disconnect', 'abandon', 'timeout'] as const) {
  test(`${reason} without a winner returns both entries once and ignores late results`, () => {
    const duel = new MockDuelPot(a, b)
    const refunded = duel.settle(null, reason)
    check(refunded, 'refunded', 0, 1, 1)
    assert.strictEqual(duel.settle(null, reason), refunded)
    assert.strictEqual(duel.settle(a, 'score'), refunded)
    assert.strictEqual(duel.snapshot(), refunded)
  })
}

test('a stale leader on cancellation or an unknown winner cannot take the pot', () => {
  for (const reason of ['disconnect', 'timeout', 'abandon'] as const) {
    check(new MockDuelPot(a, b).settle(b, reason), 'refunded', 0, 1, 1)
  }
  check(new MockDuelPot(a, b).settle(99, 'score'), 'refunded', 0, 1, 1)
})

test('duplicate and invalid seats cannot open a pot', () => {
  for (const bad of [a, -1, 0.5, NaN, Infinity, 2 ** 53]) {
    assert.throws(() => new MockDuelPot(a, bad), RangeError)
    assert.throws(() => new MockDuelPot(bad, a), RangeError)
  }
})

test('two rooms with the same seat IDs keep independent immutable balances', () => {
  const first = new MockDuelPot(a, b)
  const second = new MockDuelPot(a, b)
  const paid = first.settle(b, 'time')
  assert(Object.isFrozen(paid) && Object.isFrozen(paid.balances))
  check(second.snapshot(), 'locked', 2, 0, 0)
  check(second.settle(null, 'disconnect'), 'refunded', 0, 1, 1)
  check(first.snapshot(), 'paid', 0, 0, 2)
})
