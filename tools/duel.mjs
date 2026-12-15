// Repeat simulated guest duels against a local dev server.
// Usage: PORT=5173 node tools/duel.mjs
// Process: disconnect one of two browsers, then immediately queue both again.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = `http://localhost:${process.env.PORT || 5173}/?debug`
const browser = await chromium.launch({ args: ['--enable-gpu', '--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] })
const errors = []
const start = (page, name) => page.evaluate((name) => window.killpot.game.startDuel({ name }), name)
const leave = (page) => page.evaluate(() => window.killpot.game.leave())
const read = (page) => page.evaluate(() => {
  const { room, me, players, duel, ticket } = window.killpot.getState()
  return { room, me, duel, guest: ticket === null, people: players.filter((p) => !p.bot).length, seats: players.length }
})
const wait = (page, phase) => page.waitForFunction((phase) => {
  const s = window.killpot.getState()
  return s.status === 'playing' && s.duel?.phase === phase
}, phase, { timeout: 5000 })

try {
  const pages = await Promise.all(Array.from({ length: 2 }, async () => {
    const page = await browser.newPage({ viewport: { width: 800, height: 450 } })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(url)
    await page.waitForFunction(() => window.killpot?.getState().status === 'idle')
    return page
  }))
  const [first, second] = pages
  for (let round = 1; round <= 15; round++) {
    await start(first, 'A')
    await wait(first, 'waiting')
    assert.equal((await read(first)).duel.funds, undefined)
    await start(second, 'B')
    await second.waitForFunction(() => window.killpot.getState().status === 'playing')
    const [a, b] = await Promise.all(pages.map(read))
    assert.equal(a.room, b.room, `round ${round} split between ${a.room} and ${b.room}`)
    assert.match(a.room, /^duel-\d+$/)
    assert.notEqual(a.me, b.me)
    assert(a.guest && b.guest)
    await Promise.all(pages.map((page) => wait(page, 'playing')))
    for (const p of await Promise.all(pages.map(read))) {
      assert.equal(p.people, 2)
      assert.equal(p.seats, 2)
      assert.deepEqual(p.duel.funds, {
        simulated: true, status: 'locked', pot: 2, balances: { [a.me]: 0, [b.me]: 0 },
      })
    }
    await leave(second)
    await wait(first, 'finished')
    assert.deepEqual((await read(first)).duel, {
      phase: 'finished', winner: null, reason: 'disconnect',
      funds: { simulated: true, status: 'refunded', pot: 0, balances: { [a.me]: 1, [b.me]: 1 } },
    })
    await leave(first)
  }
  assert.deepEqual(errors, [])
  console.log('OK: 15 consecutive pairs and disconnects')
} finally {
  await browser.close()
}
