// Check that a guest returning from a trio gets the same Arena as a direct visitor.
// Usage: PORT=5176 node client/src/ui/test/invitation.mjs [screenshot-directory]
// Process: compare the lobby controls, visit Skins and reject invalid invitations without joining a room.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const base = new URL('http://127.0.0.1:' + Number(process.env.PORT || 5176))
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({
  args: ['--enable-gpu', '--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
})

async function check(touch) {
  const viewport = touch ? { width: 320, height: 568 } : { width: 1280, height: 720 }
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch })
  const device = touch ? 'touch' : 'desktop'
  const button = id => page.getByTestId(id)
  const press = locator => touch ? locator.tap() : locator.click()
  const shot = tag => shots && page.screenshot({ path: `${shots}/${device}-${tag}.png` })
  const unexpected = []
  page.on('pageerror', e => unexpected.push(e.name))
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base.origin) return route.continue()
    unexpected.push('external request')
    return route.abort()
  })
  await page.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url())
    if (url.origin === 'ws://' + base.host && url.pathname !== '/ws') return socket.connectToServer()
    unexpected.push('game or external socket')
    return socket.close()
  })
  await page.addInitScript(() => {
    window.ethereum = {
      on() {}, removeListener() {},
      request() { localStorage.setItem('walletRequested', 'yes'); return Promise.reject(new Error('No wallet')) },
    }
  })
  const open = async url => {
    await page.goto(url)
    await page.waitForFunction(() => window.killpot?.getState().status === 'idle')
    if (shots) await page.waitForFunction(() => document.querySelectorAll('.portraits img').length === 5)
    await button('name').fill('Orbit')
    await press(button('robot'))
  }
  const controls = async () => ({
    market: await button('market').isVisible(),
    loadout: await button('loadout').isVisible(),
    wallet: await button('wallet').isVisible(),
    publicLink: await page.locator('.public-lobby').isVisible(),
  })
  const arena = async () => {
    await page.locator('[data-testid="mode-arena"][aria-pressed="true"]').waitFor()
    assert.equal(new URL(page.url()).searchParams.has('room'), false)
    assert.equal(await button('name').inputValue(), 'Orbit')
    assert.equal(await button('robot').getAttribute('aria-pressed'), 'true')
    assert(await button('start').isEnabled())
    return controls()
  }
  try {
    await open(base.origin + '/?debug')
    const direct = await arena()
    assert.deepEqual(direct, { market: !touch, loadout: true, wallet: true, publicLink: false })
    await shot('direct')
    await press(button('mode-trio'))
    const invite = page.url()
    await open(invite)
    await button('copy-invite').waitFor()
    assert(!await button('market').isVisible())
    await shot('invited')
    await press(button('mode-arena'))
    const returned = await arena()
    await shot('returned')
    console.log(device, { direct, returned })
    assert.deepEqual(returned, direct)
    for (const entry of touch ? ['loadout'] : ['market', 'loadout']) {
      await press(button(entry))
      await press(button('skin-1'))
      assert(await page.locator('.preview-note').isVisible())
      if (entry === 'market' || touch) await shot('skins')
      await press(button('back'))
      assert.deepEqual(await arena(), direct)
    }
    await press(button('mode-trio'))
    await press(page.locator('.public-lobby'))
    assert.deepEqual(await arena(), direct)
    await open(base.origin + '/?debug&room=trio-!')
    assert(await button('start').isDisabled())
    assert.match(await page.getByRole('alert').innerText(), /Invalid invitation/)
    assert(!await button('copy-invite').isVisible())
    await shot('invalid')
    await press(page.locator('.public-lobby'))
    assert.deepEqual(await arena(), direct)
    assert.equal(await page.evaluate(() => localStorage.getItem('walletRequested')), null)
    assert.deepEqual(unexpected, [])
    console.log('PASS', device, 'Arena, Skins, public lobby, invalid link, no game or wallet access')
  } finally {
    await page.close()
  }
}

try {
  for (const touch of [false, true]) {
    try { await check(touch) }
    catch (error) { console.error(error); process.exitCode = 1 }
  }
} finally {
  await browser.close()
}
