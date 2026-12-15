// Two scripted guests who play simulated 1v1 duels against each other, so the watch screen has a real match to show.
// They connect like any browser (/ws?mode=duel) and aim with the same brain as the arena bots. No wallet, no stakes.
// Usage: node tools/duelists.ts [url] [--rounds 1] [--names Nova,Rusty] [--gap 2] [--map foundry|tilt|rift|drydock]  (gap: seconds before the rival joins)
import { FLAG, MAPS, PLAYER, TICK_RATE, drydockMap, mapId, newPlayerState, type Command, type RoomMessage, type RoomEvent } from '@killpot/shared'
import { Predictor } from '../client/src/game/predict.ts'
import { Bot } from '../server/src/room/bots.ts'
import type { Player } from '../server/src/room/room.ts'

const args = process.argv.slice(2)
const option = (name: string, other: string) => { const i = args.indexOf(`--${name}`); return i < 0 ? other : args[i + 1] }
const base = new URL(args.find((a) => a.startsWith('http')) ?? `http://localhost:${process.env.PORT || 5173}`)
const rounds = Number(option('rounds', '1'))
const names = option('names', 'Nova,Rusty').split(',')
const gap = Number(option('gap', '2')) * 1000
const map = MAPS[mapId(option('map', 'foundry'))]
const characters = ['fox', 'robot'] as const

/** What the bot needs to know about a player. Only position, life and health are kept up to date. */
function body(id: number): Player {
  return {
    id, name: '', bot: null, character: 'human', weapon: 'gun', reserve: {}, color: 0, skin: 0, address: null, chips: 0, kills: 0, deaths: 0,
    startChips: 0, state: newPlayerState(), health: PLAYER.health, alive: false, respawnAt: 0, protectedUntil: 0, spawnStep: 0,
    past: [], link: null, ticket: null, asking: false, queue: [], budget: 0, ack: 0, queued: 0, lastHeard: 0, lastActive: 0, events: [],
  }
}

function duelist(name: string, character: (typeof characters)[number]): Promise<string> {
  return new Promise((done, fail) => {
    const url = new URL('/ws', base)
    url.protocol = url.protocol.replace('http', 'ws')
    url.searchParams.set('mode', 'duel')
    if (map.id !== 'foundry') url.searchParams.set('map', map.id)
    const ws = new WebSocket(url)
    const self = new Predictor()
    self.map = map
    const bot = new Bot(Math.random, map)
    let me: Player | null = null
    const others = new Map<number, Player>()
    let tick = 0
    let clock = 0
    let room = ''
    let result = ''
    let panels = -1
    // How steady the room's snapshots are for this player: viewers must never slow them down.
    const snaps = { count: 0, first: 0, last: 0, gap: 0, at: 0 }
    const world = () => ({ time: tick / TICK_RATE, players: [me!, ...others.values()], random: Math.random })
    const frame = setInterval(() => {
      if (!me) return
      const now = performance.now()
      const dt = clock ? (now - clock) / 1000 : 0
      clock = now
      tick += dt * TICK_RATE
      self.advance(dt, (): Command => bot.command(world(), 1 / 60), !me.alive, () => {})
      const out = self.take()
      if (out && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'i', v: Math.round((tick - 3) * 100) / 100, ...out }))
    }, 16)
    const happened = (e: RoomEvent) => {
      if (!me) return
      if (e.e === 'spawn') {
        const p = e.id === me.id ? me : others.get(e.id)
        if (!p) return
        p.alive = true
        p.health = PLAYER.health
        p.protectedUntil = tick / TICK_RATE + 1.5
        if (p === me) {
          self.place(e.x, e.y, e.z, character)
          self.state.yaw = e.yaw
          bot.spawned(me)
        }
      } else if (e.e === 'kill') {
        const victim = e.victim === me.id ? me : others.get(e.victim)
        if (victim) victim.alive = false
      } else if (e.e === 'hurt') {
        me.health = e.health
        const by = others.get(e.by)
        if (by) bot.hurt(by, tick / TICK_RATE)
      } else if (e.e === 'join' && e.player.id !== me.id) others.set(e.player.id, body(e.player.id))
      else if (e.e === 'leave') others.delete(e.id)
      else if (e.e === 'duel' && e.duel.phase === 'finished') {
        result = `${room}: ${e.duel.reason}, winner ${e.duel.winner === me.id ? name : e.duel.winner === null ? 'none' : 'rival'}`
      }
    }
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name, character }))
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data)) as RoomMessage
      if (msg.t === 'welcome') {
        room = msg.room
        tick = msg.tick
        me = body(msg.id)
        me.state = self.state
        for (const p of msg.players) if (p.id !== msg.id) others.set(p.id, body(p.id))
        console.log(`${name} is in ${room}`)
      } else if (msg.t === 's' && me) {
        const now = performance.now()
        if (snaps.last && now - snaps.last > snaps.gap) { snaps.gap = now - snaps.last; snaps.at = Date.now() }
        snaps.first ||= now
        snaps.last = now
        snaps.count++
        tick = Math.abs(msg.k - tick) > 10 ? msg.k : tick + (msg.k - tick) * 0.06
        // Drydock walls break: move and aim on the map as it is now.
        if (msg.panels !== undefined && msg.panels !== panels) {
          panels = msg.panels
          self.map = drydockMap(panels)
          bot.setMap(self.map)
        }
        for (const e of msg.ev ?? []) happened(e)
        for (const pose of msg.p) {
          const p = others.get(pose[0])
          if (!p) continue
          ;[, p.state.x, p.state.y, p.state.z, p.state.yaw, p.state.pitch] = pose
          p.alive = (pose[6] & FLAG.alive) !== 0
          p.state.crouched = (pose[6] & FLAG.crouched) !== 0
        }
        const mine = msg.p.find((pose) => pose[0] === me!.id)
        if (me.alive) self.correct(msg.a, msg.y, false, !!mine && (mine[6] & FLAG.crouched) !== 0)
      } else if (msg.t === 'full') fail(new Error(`${name}: every duel is full`))
    }
    ws.onclose = () => {
      clearInterval(frame)
      const rate = snaps.count / Math.max(0.001, (snaps.last - snaps.first) / 1000)
      console.log(`${name}: ${snaps.count} snapshots, ${rate.toFixed(1)} per second, longest gap ${Math.round(snaps.gap)} ms at ${new Date(snaps.at).toISOString().slice(11, 22)}`)
      done(result || `${room}: closed`)
    }
    ws.onerror = () => { clearInterval(frame); fail(new Error(`${name}: could not connect to ${url.host}`)) }
  })
}

for (let round = 1; round <= rounds; round++) {
  const first = duelist(names[0], characters[0])
  await new Promise((r) => setTimeout(r, gap))
  const second = duelist(names[1] ?? 'Rusty', characters[1])
  const [a] = await Promise.all([first, second])
  console.log(`round ${round}: ${a}`)
  await new Promise((r) => setTimeout(r, 3000))
}
