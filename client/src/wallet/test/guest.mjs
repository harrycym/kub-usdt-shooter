// Check wallet isolation in the local preview with a returning player and a guest.
// Usage: PORT=5174 node client/src/wallet/test/guest.mjs against an unconfigured local dev server.
// Process: inject two fake providers, refuse all interactive requests and check character selection across modes.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const port = Number(process.env.PORT ?? 5174)
const origin = new URL('http://127.0.0.1:' + port).origin
const browser = await chromium.launch({
  args: ['--enable-gpu', '--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
})
const errors = []
let gameSockets = 0
const calls = page => page.evaluate(() => window.walletCalls)
async function open(returning) {
  const page = await browser.newPage(returning
    ? { viewport: { width: 1280, height: 720 } }
    : { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  page.setDefaultTimeout(15_000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    errors.push(url.origin)
    return route.abort()
  })
  await page.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url())
    if (url.origin === origin.replace('http:', 'ws:')) {
      if (url.pathname === '/ws') gameSockets++
      socket.connectToServer()
    } else {
      errors.push(new URL(socket.url()).origin)
      void socket.close()
    }
  })
  await page.addInitScript(returning => {
    if (returning) localStorage.setItem('wagmi.injected.connected', 'true')
    localStorage.setItem('killpot.autoFire', 'off')
    window.walletCalls = []
    window.ethereum = {
      on() {}, removeListener() {},
      async request({ method }) {
        window.walletCalls.push(method)
        if (method === 'eth_accounts') return returning ? ['0x00000000000000000000000000000000000000a1'] : []
        if (method === 'eth_chainId') return '0x1' // The returning wallet is on a different network.
        throw Object.assign(new Error('User rejected the request'), { code: 4001 })
      },
    }
  }, returning)
  await page.goto(origin + '/?debug')
  await page.waitForFunction(() => window.killpot?.getState().status === 'idle')
  return page
}

async function state(page, phase) {
  const snapshot = await page.waitForFunction(phase => {
    const s = window.killpot.getState()
    if (s.status !== 'playing' || s.duel?.phase !== phase) return false
    const player = s.players.find(p => p.id === s.me)
    return { id: s.me, ticket: s.ticket, funds: s.duel.funds, address: player?.address, skin: player?.skin, character: player?.character }
  }, phase)
  const result = await snapshot.jsonValue()
  assert.equal(result.ticket, null)
  assert.ok(!result.address)
  return result
}

async function compareProfiles(page) {
  for (const [profile, first, hp, speed] of [
    ['light', 'fox', 90, 110], ['balanced', 'human', 100, 100], ['heavy', 'robot', 110, 90],
  ]) {
    const button = page.getByTestId('profile-' + profile)
    await button.click()
    assert.equal(await page.getByTestId(first).getAttribute('aria-pressed'), 'true')
    assert.equal(await button.locator('b').textContent(), hp + ' HP')
    assert.equal(await button.locator('span').textContent(), speed + '% speed')
  }
  for (const [character, profile, walk, sprint] of [
    ['fox', 'light', 5.5, 7.7], ['human', 'balanced', 5, 7], ['robot', 'heavy', 4.5, 6.3],
    ['alien', 'light', 5.5, 7.7], ['valkyrie', 'balanced', 5, 7],
  ]) {
    await page.getByTestId(character).click()
    const selected = page.getByTestId('profile-' + profile)
    assert.equal(await selected.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await page.locator('.profile-detail b').allTextContents(), [walk.toFixed(1), sprint.toFixed(1)])
    await selected.click()
    assert.equal(await page.getByTestId(character).getAttribute('aria-pressed'), 'true')
  }
}

async function fullHealth(page, hp) {
  const meter = page.getByTestId('health').getByRole('meter')
  await meter.waitFor()
  assert.equal(await meter.getAttribute('aria-valuemax'), String(hp))
  assert.equal(await meter.getAttribute('aria-valuenow'), String(hp))
  assert.equal(await meter.locator('i').evaluate(bar => bar.style.width), '100%')
}

try {
  const pages = await Promise.all([open(true), open(false)])
  const [returning, guest] = pages
  await returning.getByTestId('wallet').click()
  await returning.getByRole('button', { name: /Switch to KUB/ }).waitFor()
  await returning.getByRole('button', { name: 'Close' }).click()
  await guest.getByTestId('wallet').click()
  assert.deepEqual(await calls(guest), [])
  await guest.getByRole('dialog').getByRole('button', { name: 'Connect wallet' }).click()
  await guest.getByText(/You declined it in your wallet/).waitFor()
  await guest.getByRole('button', { name: 'Close' }).click()
  const rejected = await calls(guest)
  assert.equal(rejected.length, 1)
  assert.ok(['wallet_requestPermissions', 'eth_requestAccounts'].includes(rejected[0]))

  const reads = await calls(returning)
  assert.ok(reads.includes('eth_accounts') && reads.includes('eth_chainId'))
  assert.deepEqual(reads.filter(method => !['eth_accounts', 'eth_chainId'].includes(method)), [])
  const picks = new Map([[returning, 'robot'], [guest, 'fox']])
  for (const [page, pick] of picks) {
    await compareProfiles(page)
    await page.getByTestId(pick).click()
    await page.getByTestId('market').click()
    await page.getByTestId('skin-1').click()
    assert.match(await page.locator('.preview-note').innerText(), /Purchases are unavailable/)
    assert.equal(await page.locator('.wallet-buy').count(), 0)
    await page.getByTestId('back').click()
    await page.getByTestId('mode-trio').click()
    await page.getByTestId('copy-invite').waitFor()
    await page.getByTestId('mode-duel').click()
    assert.equal(await page.getByTestId(pick).getAttribute('aria-pressed'), 'true')
    assert.equal(await page.getByTestId('mode-duel').getAttribute('aria-pressed'), 'true')
    assert.equal(await page.evaluate(() => window.killpot.getState().status), 'idle')
  }
  assert.equal(gameSockets, 0, 'browsing characters, market and modes must not join a room')
  assert.deepEqual(await calls(returning), reads)
  assert.deepEqual(await calls(guest), rejected)

  await returning.getByTestId('start').click()
  assert.equal((await state(returning, 'waiting')).funds, undefined)
  await guest.getByTestId('start').click()
  const [a, b] = await Promise.all(pages.map(page => state(page, 'playing')))
  assert.notEqual(a.id, b.id)
  assert.deepEqual([a.character, b.character], [...picks.values()])
  await Promise.all([fullHealth(returning, 110), fullHealth(guest, 90)])
  assert.deepEqual([a.skin, b.skin], [0, 0])
  assert.deepEqual(a.funds, b.funds)
  assert.deepEqual(a.funds, { simulated: true, status: 'locked', pot: 2, balances: { [a.id]: 0, [b.id]: 0 } })
  await guest.getByTestId('menu').click()
  await guest.getByRole('button', { name: /leave/i }).click()
  await guest.getByTestId('stay').click()
  assert.deepEqual((await state(guest, 'playing')).funds, b.funds)
  await guest.getByRole('button', { name: /leave/i }).click()
  await guest.getByTestId('confirm-leave').click()
  const result = await state(returning, 'finished')
  assert.deepEqual(result.funds, { simulated: true, status: 'refunded', pot: 0, balances: { [a.id]: 1, [b.id]: 1 } })
  await returning.getByTestId('lobby').click()
  for (const [page, pick] of picks) {
    await page.getByTestId('mode-arena').click()
    assert.equal(await page.getByTestId(pick).getAttribute('aria-pressed'), 'true')
    await page.getByTestId('start').click()
    await page.waitForFunction(expected => {
      const s = window.killpot.getState()
      const me = s.players.find(p => p.id === s.me)
      return s.alive && !s.duel && me?.skin === 0 && !me.address && me.character === expected
    }, pick)
  }
  assert.deepEqual(await calls(returning), reads)
  assert.deepEqual(await calls(guest), rejected)
  assert.deepEqual(errors, [])
  console.log('PASS. Five characters, three profiles, full health, skin preview, stay, confirmed 1/1 refund and guest play without wallet prompts.')
} finally {
  await browser.close()
}
