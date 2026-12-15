// An automatic player: opens the game like a person, plays a match and says if something is broken.
// Usage: node tools/autoplay.mjs [url] [--seconds 60] [--phone] [--players 2] [--shots folder] [--show]
import { mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const args = process.argv.slice(2)
const option = (name, other) => { const i = args.indexOf(`--${name}`); return i < 0 ? other : args[i + 1] }
const url = new URL(args.find((a) => a.startsWith('http')) ?? `http://localhost:${process.env.PORT || 5173}`)
const seconds = Number(option('seconds', 60))
const invited = url.searchParams.get('room')?.toLowerCase()
const trio = invited?.startsWith('trio-')
const players = Number(option('players', trio ? 3 : 1))
if (trio && players !== 3) throw new Error('A trio test requires exactly 3 players')
const phone = args.includes('--phone')
const shots = option('shots', '')
if (!Number.isInteger(players) || players < 1 || !Number.isFinite(seconds) || seconds <= 0) {
  throw new Error('Use a positive player count and duration')
}
if (shots) mkdirSync(shots, { recursive: true })
url.searchParams.set('debug', '')

const browser = await chromium.launch({ headless: !args.includes('--show'), args: ['--use-angle=metal', '--enable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
const problems = []
const reports = []
const scores = new Map()

async function play(n) {
  const { defaultBrowserType: _, ...iphone } = devices['iPhone 14 landscape']
  const context = await browser.newContext(phone ? { ...iphone, viewport: { width: 844, height: 390 } } : { viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  const bad = (text) => problems.push(`player ${n}: ${text}`)
  // The client clock keeps advancing even if the room stops. Measure actual snapshots.
  let lastSnapshot = 0, maxGap = 0
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/ws') return
    socket.on('framereceived', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.t !== 's') return
      const now = performance.now()
      if (lastSnapshot) maxGap = Math.max(maxGap, now - lastSnapshot)
      lastSnapshot = now
      for (const event of m.ev ?? []) {
        if (event.e !== 'end') continue
        const score = JSON.stringify(event.results)
        if (!scores.has(event.matchId)) scores.set(event.matchId, { score, seen: new Set() })
        const match = scores.get(event.matchId)
        if (match.score !== score) bad('different final scores for the same match')
        match.seen.add(n)
      }
    })
  })
  page.on('pageerror', (e) => bad(`error: ${e.message}`))
  // wagmi sets state while it renders, and React complains about it only in development. It breaks nothing.
  const known = (text) => text.startsWith('Cannot update a component') && text.includes('Hydrate')
  page.on('console', (m) => { if (m.type() === 'error' && !known(m.text())) bad(`console: ${m.text()}`) })
  const picture = (name) => shots && page.screenshot({ path: `${shots}/${n}-${name}.png` })

  // A browser without a window never captures the mouse, so this answers as a real one would.
  if (!phone && !args.includes('--show')) await page.addInitScript(() => {
    let held = null
    const tell = () => document.dispatchEvent(new Event('pointerlockchange'))
    Object.defineProperty(document, 'pointerLockElement', { get: () => held })
    Element.prototype.requestPointerLock = function () { held = this; tell(); return Promise.resolve() }
    Document.prototype.exitPointerLock = () => { held = null; tell() }
  })
  await page.goto(url.href)
  const start = page.getByTestId('start')
  await page.waitForFunction(() => window.killpot?.getState().status === 'idle', null, { timeout: 60_000 })
  await picture('start')
  const clicked = Date.now()
  await (phone ? start.tap() : start.click())
  await page.waitForFunction(() => window.killpot.getState().alive, null, { timeout: 15_000 }).catch(() => bad('not in the arena 15 s after START'))
  const entered = Date.now() - clicked
  await picture('spawn')

  // Inside the page it presses keys and turns the view: never anything a person could not do.
  await page.evaluate(() => {
    const { game, getState } = window.killpot
    const r = window.report = { frames: 0, fired: 0, meters: 0, kills: 0, deaths: 0, slips: [], ammo: getState().ammo }
    let last = performance.now(), from = null, side = 1, turnAt = 0, stuck = 0
    const step = (now) => {
      requestAnimationFrame(step)
      const s = getState(), { input, self, remotes } = game
      const dt = (now - last) / 1000
      last = now
      r.frames++
      r.slips.push(Math.hypot(self.slip.x, self.slip.y, self.slip.z))
      const me = s.players.find((p) => p.id === s.me)
      if (me && s.phase === 'play') { r.kills = Math.max(r.kills, me.kills); r.deaths = Math.max(r.deaths, me.deaths) }
      if (s.ammo < r.ammo) r.fired += r.ammo - s.ammo
      r.ammo = s.ammo
      const at = self.state
      if (!s.alive) { from = null; input.touch.fire = false; return }
      const moved = from ? Math.hypot(at.x - from.x, at.z - from.z) : 0
      r.meters += moved < 1 ? moved : 0
      from = { x: at.x, z: at.z }
      stuck = moved < 0.01 ? stuck + dt : 0
      let best = null, near = 1e9
      for (const q of remotes.all.values()) {
        if (!q.alive) continue
        const d = Math.hypot(q.x - at.x, q.y - at.y, q.z - at.z)
        if (d < near) { near = d; best = q }
      }
      if (now > turnAt) { side = Math.random() < 0.5 ? -1 : 1; turnAt = now + 500 + Math.random() * 900 }
      if (best) {
        const yaw = Math.atan2(at.x - best.x, at.z - best.z)
        const pitch = Math.atan2(best.y + 1.15 - at.y - 1.6, Math.hypot(best.x - at.x, best.z - at.z))
        const k = Math.min(1, dt * 9)
        input.yaw += Math.atan2(Math.sin(yaw - input.yaw), Math.cos(yaw - input.yaw)) * k
        input.pitch += (pitch - input.pitch) * k
      }
      input.stick.y = near > 6 ? 0.9 : -0.4
      input.stick.x = side * (stuck > 0.4 ? 1 : 0.6)
      input.touch.jump = stuck > 0.6
      input.touch.fire = s.onTarget
    }
    requestAnimationFrame(step)
  })

  const t0 = Date.now()
  let dead = false, ended = false
  while (Date.now() - t0 < seconds * 1000) {
    await page.waitForTimeout(250)
    const s = await page.evaluate(() => { const g = window.killpot.getState(); return { status: g.status, alive: g.alive, killedBy: !!g.killedBy, phase: g.phase, n: g.players.length } })
    if (s.status !== 'playing') { bad(`status is ${s.status}`); break }
    if (s.killedBy && !dead) { dead = true; await picture('killed') }
    if (s.phase === 'break' && !ended) { ended = true; await page.waitForTimeout(400); await picture('end') }
  }
  await picture('last')
  const r = await page.evaluate(() => {
    const { slips, ...rest } = window.report
    slips.sort((a, b) => a - b)
    const s = window.killpot.getState()
    return { ...rest, slip95: slips[Math.floor(slips.length * 0.95)], slipMax: slips.at(-1), room: s.room, ping: s.ping, seats: s.players.length, people: s.players.filter((p) => !p.bot).length, draws: window.killpot.renderer.info.render.calls }
  })
  const took = (Date.now() - t0) / 1000
  const report = { player: n, room: r.room, people: r.people, 'ms to play': entered, fps: Math.round(r.frames / took), ping: r.ping, shots: r.fired, kills: r.kills, deaths: r.deaths, meters: Math.round(r.meters), 'correction 95% (m)': +r.slip95.toFixed(3), 'worst (m)': +r.slipMax.toFixed(2), 'matches ended': ended ? 1 : 0 }
  maxGap = Math.max(maxGap, performance.now() - lastSnapshot)
  reports.push({ ...report, 'max gap (ms)': Math.round(maxGap) })
  if (!lastSnapshot || maxGap > 2000) bad('room snapshots stopped for over 2 seconds')
  if (entered > 10_000) bad(`took ${entered} ms to play`)
  const seats = trio ? 3 : 8
  if (r.seats !== seats) bad(`${r.seats} players in the room, not ${seats}`)
  if (trio && r.room !== invited) bad('joined a different room than the invitation')
  if (r.meters < took) bad(`only moved ${Math.round(r.meters)} m`)
  if (r.fired < 5) bad(`only fired ${r.fired} shots`)
  if (r.slip95 > 0.15) bad(`the room corrects me too much: ${r.slip95.toFixed(2)} m`)
  if (took > 45 && r.kills === 0) bad('not a single kill')
  if (players > 1 && r.people < players) bad(`sees ${r.people} people, not ${players}`)
  if (seconds >= 200 && !ended) bad('no match ended')
}

// Leaving changes the player count. Keep every seat until
// the slowest player has taken the final sample, even if one test failed.
try {
  const results = await Promise.allSettled(Array.from({ length: players }, (_, i) => play(i + 1)))
  results.forEach((result, i) => {
    if (result.status === 'rejected') problems.push(`player ${i + 1}: ${result.reason}`)
  })
  if (new Set(reports.map((r) => r.room)).size > 1) problems.push('players joined different rooms')
  if (seconds >= 200 && ![...scores.values()].some((match) => match.seen.size === players)) {
    problems.push('no common final scoreboard')
  }
} finally {
  try {
    const closed = await Promise.allSettled(browser.contexts().map((context) => context.close()))
    for (const result of closed) if (result.status === 'rejected') problems.push(`cleanup: ${result.reason}`)
  } finally {
    await browser.close()
  }
}
console.table(reports)
if (problems.length) {
  console.log(`BROKEN\n- ${[...new Set(problems)].join('\n- ')}`)
  process.exit(1)
}
console.log('OK: it plays')
