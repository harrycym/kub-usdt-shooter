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

async function guest(href, name, touch = false, delayModel) {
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
  if (delayModel) await p.route('**/higgsfield/weapons/rifle_c.glb', async route => {
    await delayModel
    await route.continue()
  })
  await p.goto(url.href)
  await ready(p)
  await p.getByTestId('mode-trio').waitFor({ timeout: 5000 })
  await p.getByTestId('name').fill(name)
  return p
}

try {
  const host = await guest(base, 'Amber')
  assert.equal((await state(host)).mode, 'arena')
  for (const map of ['foundry', 'tilt', 'drydock', 'rift']) {
    assert(await host.getByTestId('map-' + map).isVisible(), 'missing ' + map + ' map')
  }
  for (const mode of ['arena', 'duel', 'trio', 'survival']) {
    assert(await host.getByTestId('mode-' + mode).isVisible(), 'missing ' + mode + ' option')
  }
  assert.doesNotMatch(await host.locator('.modes').innerText(), /No wallet needed|Chips have no cash value/i)
  await host.getByTestId('mode-survival').click()
  assert.equal((await state(host)).mode, 'survival')
  assert.match(new URL(host.url()).searchParams.get('room') ?? '', /^survival-[a-z0-9]{6,32}$/)
  await host.getByTestId('mode-arena').click()
  assert.equal(new URL(host.url()).searchParams.has('room'), false)
  if (shots) await host.waitForFunction(() => document.querySelectorAll('.portraits img').length === 5)
  await host.getByTestId('robot').click()
  await shot(host, 'arena')
  assert.equal(await host.getByTestId('weapon-gun').getAttribute('aria-pressed'), 'true')
  await host.getByTestId('weapon-stats').click()
  const rows = await host.getByRole('dialog').locator('tbody tr').evaluateAll(trs =>
    trs.map(tr => [...tr.cells].map(c => c.textContent)))
  assert.deepEqual(rows.map(row => row.slice(0, -1)), [
    ['Arc', '16', '20', '44', '8/s', '30', '1.5 s', '100%'],
    ['Lancer', '29', '36', '66', '4/s', '16', '2 s', '85%'],
    ['ARX-160', '16', '20', '44', '8/s', '30', '1.5 s', '100%'],
    ['Sci-Fi No.2', '29', '36', '66', '4/s', '16', '2 s', '85%'],
    ['Sci-Fi Rifle', '11', '14', '24', '12/s', '36', '1.8 s', '90%'],
    ['Karambit', '32', '40', '48', '2/s', 'Melee', 'None', '100%'],
    ['Sci-Fi Blade', '32', '40', '48', '2/s', 'Melee', 'None', '100%'],
  ])
  await shot(host, 'stats')
  await host.keyboard.press('Escape')
  await host.getByTestId('weapon-rifle_c').click()
  await host.getByTestId('market').click()
  await host.getByTestId('skin-1').click()
  await host.getByTestId('back').click()
  assert.equal(await host.getByTestId('weapon-rifle_c').getAttribute('aria-pressed'), 'true')
  await shot(host, 'lancer')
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
  // Keep the spawn count observable even if Arena spawns a bot under the crosshair.
  await phone.evaluate(() => window.killpot.game.set('autoFire', false))
  await phone.getByTestId('weapon-blade').tap()
  await phone.getByTestId('weapon-stats').tap()
  await shot(phone, 'stats-phone')
  await phone.getByRole('button', { name: 'Equip Lancer' }).tap()
  assert(await phone.getByRole('dialog').isHidden())
  assert.equal(await phone.getByTestId('weapon-rifle_c').getAttribute('aria-pressed'), 'true')
  const download = Promise.withResolvers()
  const third = await guest(link, 'Cedar', false, download.promise)
  await third.getByTestId('weapon-stats').click()
  const pending = third.getByRole('button', { name: 'Equip Lancer' })
  assert(await pending.isDisabled())
  assert.match(await pending.textContent(), /Loading/)
  await third.keyboard.press('Escape')
  assert.equal(connections.length, 0, 'selecting or copying occupied a seat')
  await shot(phone, 'invite-phone')
  const pages = [host, phone, third]
  for (const [i, p] of pages.entries()) {
    assert.equal((await state(p)).mode, 'trio')
    await p.getByTestId('start')[p === phone ? 'tap' : 'click']()
    await host.waitForFunction(n => window.killpot.getState().players.length === n, i + 1, { timeout: 15000 })
    await p.waitForFunction(() => window.killpot.getState().alive)
    const maxAmmo = p === third ? 30 : 16
    assert.equal(await p.evaluate(() => window.killpot.game.self.state.weapon), p === third ? 'gun' : 'rifle_c')
    await p.waitForFunction(n => window.killpot.getState().ammo === n, maxAmmo, { timeout: 3000 })
  }
  for (const p of pages) {
    await p.waitForFunction(() => window.killpot.getState().left < 180 && window.killpot.getState().players.length === 3)
    const s = await state(p)
    assert.equal(s.room, room)
    assert.equal(s.people, 3)
    assert(!s.duel && !s.ticket)
    assert(await p.evaluate(() => window.killpot.getState().players.some(g => g.name === 'Amber' && g.character === 'robot')))
    const models = await p.evaluate(() => window.killpot.getState().players.map(g => [g.name, g.weapon, g.skin]))
    assert.deepEqual(models, [['Amber', 'rifle_c', 0], ['Birch', 'rifle_c', 0], ['Cedar', 'gun', 0]])
  }
  await phone.waitForFunction(() => window.killpot.game.camera.getObjectByName('LancerView')?.visible)
  // A late download replaces the fallback on an existing, animated remote avatar.
  await third.waitForFunction(() => [...window.killpot.game.remotes.all.values()].some(r =>
    r.avatar?.model === 'robot' && r.avatar.root.getObjectByName('gun')))
  const before = await third.evaluateHandle(() => [...window.killpot.game.remotes.all.values()].find(r => r.info.name === 'Amber').avatar)
  download.resolve()
  await third.waitForFunction(() => [...window.killpot.game.remotes.all.values()].some(r => r.avatar?.root.getObjectByName('rifle_c')))
  assert(await third.evaluate(avatar => [...window.killpot.game.remotes.all.values()].some(r =>
    r.avatar === avatar && avatar.root.getObjectByName('rifle_c')), before))
  await before.dispose()
  await shot(phone, 'playing-phone')
  await phone.getByTestId('swap').tap()
  await phone.waitForFunction(() => window.killpot.game.self.state.weapon === 'blade' && window.killpot.getState().ammo === 1)
  await host.waitForFunction(() => [...window.killpot.game.remotes.all.values()].some(r =>
    r.info.name === 'Birch' && r.avatar?.root.getObjectByName('blade')?.getObjectByName('KnifeAsset')))
  await phone.locator('.fire').tap()
  await phone.waitForFunction(() => window.killpot.game.self.state.cooldown > 0)
  await shot(phone, 'blade-phone')
  await phone.getByTestId('swap').tap()
  await phone.waitForFunction(() => window.killpot.game.self.state.weapon === 'rifle_c')
  assert.equal(await phone.evaluate(() => window.killpot.getState().knife), 'blade')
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
  await phone.getByTestId('weapon-gun').tap()
  await phone.getByTestId('mode-arena').tap()
  assert.equal(new URL(phone.url()).searchParams.has('room'), false)
  await phone.getByTestId('start').tap()
  await phone.waitForFunction(() => window.killpot.getState().alive)
  const arena = await state(phone)
  assert.match(arena.room, /^room-\d+$/)
  assert.equal(arena.seats, 8)
  assert.equal(await phone.evaluate(() => window.killpot.getState().ammo), 30)
  assert(await phone.evaluate(() => !window.killpot.game.camera.getObjectByName('LancerView')?.visible))
  await leave(phone)
  await host.getByTestId('mode-duel').click()
  await host.getByTestId('start').click()
  await host.waitForFunction(() => window.killpot.getState().status === 'playing')
  const duel = await state(host)
  assert.match(duel.room, /^duel-\d+$/)
  assert(duel.duel && !duel.ticket && duel.seats <= 2)
  await leave(host)
  await host.reload()
  await ready(host)
  await host.waitForFunction(() => window.killpot.getState().weaponModels.rifle_c === 'ready')
  assert.equal(await host.getByTestId('weapon-rifle_c').getAttribute('aria-pressed'), 'true')
  await host.route('**/higgsfield/weapons/rifle_c.glb', route => route.abort())
  await host.reload()
  await ready(host)
  await host.waitForFunction(() => window.killpot.getState().weaponModels.rifle_c === 'missing')
  assert(await host.getByTestId('weapon-rifle_c').isDisabled())
  assert.match(await host.getByTestId('weapon-rifle_c').textContent(), /Unavailable/)
  assert.equal(await host.getByTestId('weapon-gun').getAttribute('aria-pressed'), 'true')
  await shot(host, 'unavailable')
  assert.deepEqual(errors, [])
  console.log('PASS independent weapons and skins, lobby selection, clean invitation, three guests, match menu, touch arena and simulated duel')
} finally {
  await browser.close()
}
