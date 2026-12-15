// Check the lobby selector and the actual rooms it opens.
// Usage: PORT=5173 node tools/modes.mjs [url] [screenshot-folder]
// Process: use three independent guest contexts, including one emulated phone.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const base = new URL(process.argv[2] ?? `http://localhost:${process.env.PORT || 5173}`)
const shots = process.argv[3]
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ args: ['--enable-gpu', '--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] })
const errors = []
const connections = []
const shot = (p, tag) => shots && p.screenshot({ path: `${shots}/${tag}.png` })
const state = p => p.evaluate(() => {
  const { mode, status, duel, room, players, ticket } = window.killpot.getState()
  return { mode, status, duel: duel?.phase, room, seats: players.length, people: players.filter(p => !p.bot).length, ticket: !!ticket }
})
const ready = p => p.waitForFunction(() => window.killpot?.getState().status === 'idle', null, { timeout: 60000 })
const leave = async p => {
  await p.evaluate(() => window.killpot.game.leave())
  await ready(p)
}

async function guest(href, name, touch = false) {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 14 landscape']
  const p = await browser.newPage(touch ? { ...phone, viewport: { width: 844, height: 390 } } : { viewport: { width: 1280, height: 720 } })
  const url = new URL(href)
  url.searchParams.set('debug', '')
  p.on('pageerror', e => errors.push(e.message))
  p.on('websocket', ws => {
    if (new URL(ws.url()).pathname !== '/ws') return
    connections.push(ws.url())
    ws.on('framesent', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.t === 'entered' || m.session) errors.push('unexpected wallet message')
    })
  })
  // Do not overwrite the developer's clipboard during the test.
  await p.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async value => { window.copiedInvite = value } },
  }))
  await p.goto(url.href)
  await ready(p)
  await p.getByTestId('mode-trio').waitFor({ timeout: 5000 })
  await p.getByTestId('name').fill(name)
  return p
}

try {
  const host = await guest(base, 'Amber')
  assert.equal((await state(host)).mode, 'arena')
  for (const mode of ['arena', 'duel', 'trio']) {
    assert(await host.getByTestId('mode-' + mode).isVisible(), 'missing ' + mode + ' option')
  }
  if (shots) await host.waitForFunction(() => document.querySelectorAll('.portraits img').length === 5)
  await host.getByTestId('robot').click()
  await shot(host, 'arena')
  await host.getByTestId('mode-trio').click()
  const firstRoom = new URL(host.url()).searchParams.get('room')
  await host.getByTestId('new-trio').click()
  await host.getByTestId('copy-invite').click()
  const link = new URL(await host.evaluate(() => window.copiedInvite))
  const room = link.searchParams.get('room')
  assert.equal(link.origin, base.origin)
  assert.match(room, /^trio-[a-z0-9]{6,32}$/)
  assert.notEqual(firstRoom, room)
  assert.deepEqual([...link.searchParams.keys()], ['room'])
  assert.equal(link.hash, '')
  await shot(host, 'trio')
  await host.getByTestId('mode-duel').click()
  assert.equal((await state(host)).mode, 'duel')
  assert.equal(new URL(host.url()).searchParams.has('room'), false)
  assert.match(await host.locator('.modes').innerText(), /simulat/i)
  await shot(host, 'duel')
  await host.getByTestId('mode-trio').click()
  assert.equal(new URL(host.url()).searchParams.get('room'), room)
  assert.equal(await host.getByTestId('name').inputValue(), 'Amber')
  assert.equal(await host.getByTestId('robot').getAttribute('aria-pressed'), 'true')
  const phone = await guest(link, 'Birch', true)
  const third = await guest(link, 'Cedar')
  assert.equal(connections.length, 0, 'selecting or copying occupied a seat')
  await shot(phone, 'invite-phone')
  const pages = [host, phone, third]
  for (const [i, p] of pages.entries()) {
    assert.equal((await state(p)).mode, 'trio')
    await p.getByTestId('start')[p === phone ? 'tap' : 'click']()
    await host.waitForFunction(n => window.killpot.getState().players.length === n, i + 1, { timeout: 15000 })
  }
  for (const p of pages) {
    await p.waitForFunction(() => window.killpot.getState().left < 180 && window.killpot.getState().players.length === 3)
    const s = await state(p)
    assert.equal(s.room, room)
    assert.equal(s.people, 3)
    assert(!s.duel && !s.ticket)
    assert(await p.evaluate(() => window.killpot.getState().players.some(g => g.name === 'Amber' && g.character === 'robot')))
  }
  await shot(phone, 'playing-phone')
  // Leaving mouse capture opens the match menu without leaving the trio.
  await host.evaluate(() => document.exitPointerLock())
  await host.getByTestId('resume').waitFor()
  await host.keyboard.down('w')
  await host.keyboard.down('Space')
  const paused = await host.evaluate(() => window.killpot.game.input.command())
  await host.keyboard.up('Space')
  await host.keyboard.up('w')
  assert.equal(paused.forward, 0, 'movement leaked through the menu')
  assert.equal(paused.keys, 0, 'jump leaked through the menu')
  await host.keyboard.press('Tab')
  assert(await host.evaluate(() => !!document.activeElement?.closest('.pause')), 'Tab did not focus the menu')
  await Promise.all(pages.map(leave))
  await phone.getByTestId('mode-arena').tap()
  assert.equal(new URL(phone.url()).searchParams.has('room'), false)
  await phone.getByTestId('start').tap()
  await phone.waitForFunction(() => window.killpot.getState().alive)
  const arena = await state(phone)
  assert.match(arena.room, /^room-\d+$/)
  assert.equal(arena.seats, 8)
  await leave(phone)
  await host.getByTestId('mode-duel').click()
  await host.getByTestId('start').click()
  await host.waitForFunction(() => window.killpot.getState().status === 'playing')
  const duel = await state(host)
  assert.match(duel.room, /^duel-\d+$/)
  assert(duel.duel && !duel.ticket && duel.seats <= 2)
  await leave(host)
  assert.deepEqual(errors, [])
  console.log('PASS lobby selection, clean invitation, three guests, match menu, touch arena and simulated duel')
} finally {
  await browser.close()
}
