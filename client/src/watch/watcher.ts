// A duel seen from the stands: the socket of a viewer, the players drawn a little in the past and a camera that films them.
// It never sends input. Nothing here changes how the players' own game works.
import { MathUtils, Vector3, type PerspectiveCamera, type Scene } from 'three'
import {
  INTACT, MAPS, NET, PLAYER, TICK_RATE, clearLine, direction, drydockMap, raycast,
  type ArenaMap, type LiveDuel, type MapId, type RoomEvent, type TiltFrame, type WatchMessage,
} from '@killpot/shared'
import type { Look, Quality } from '../look/index.ts'
import { loadModels } from '../game/avatars.ts'
import { Remotes, type Remote } from '../game/remotes.ts'
import type { FeedItem } from '../game/store.ts'
import { getWatch, setWatch, type Shot } from './store.ts'

/** Drawn this far in the past. At 10 snapshots a second there are always two to blend, and the shots land with the bodies. */
const DELAY = 0.3
/** How often the list of live duels is read while nothing is on screen. */
const LOOK_MS = 5000
/** In "any duel" mode, how long a result stays up before the next duel. */
const RESULT_MS = 12_000
const FEED = 6
/** Across, in degrees: a little narrower than the players' view, like a TV camera. */
const SIGHT = 78
/** Auto: after a kill the camera stays on the fallen player this long, then cuts to who did it. */
const HOLD_MS = 1100
type Spot = [number, number, number]
/**
 * Places high up where a camera can see a whole hall. Foundry and Drydock: the four corners of each hall, the middle of its
 * long walls and of its end wall (over the bridge the hull is too low). Tilt: under the roof, over the corners, the sides
 * and the ends. Rift: see below.
 */
const FOUNDRY_SPOTS: Spot[] = [-1, 1].flatMap((side) => [
  [side * 17.4, 6.2, -8.5], [side * 17.4, 6.2, 8.5], [side * 11, 6.4, -8.6], [side * 11, 6.4, 8.6], [side * 17.6, 6.2, 0],
] as Spot[])
const SPOTS: Record<MapId, Spot[]> = {
  foundry: FOUNDRY_SPOTS,
  // The Drydock is the Foundry's hull with other cover inside.
  drydock: FOUNDRY_SPOTS,
  tilt: [
    ...[-1, 1].flatMap((side) => [
      [side * 17.5, 7, -10.5], [side * 17.5, 7, 10.5], [side * 9, 7.2, -11], [side * 9, 7.2, 11], [side * 18, 7, 0],
    ] as Spot[]),
    [0, 7.5, -11], [0, 7.5, 11],
  ],
  // Rift: the middle of the long walls and over the ends; the corners are often behind a tank or a post.
  rift: [
    ...[-1, 1].flatMap((side) => [
      [side * 8, 7.2, -11.3], [side * 8, 7.2, 11.3], [side * 15.3, 7, 5], [side * 15.3, 7, -5], [side * 15, 7, side * 11],
    ] as Spot[]),
    [0, 7.5, -11.3], [0, 7.5, 11.3],
  ],
}
/** While nobody is in play: high places and what they look at, each held for a few seconds. Every line of sight is clear. */
const FOUNDRY_TOUR: [Spot, Spot][] = [
  [[17.4, 6.2, -8.5], [9, 0.8, 0]], [[-11, 6.4, -8.6], [-11, 0.8, 3]], [[17.6, 6.2, 0], [5, 1, 0]],
  [[-17.4, 6.2, 8.5], [-9, 0.8, 0]], [[11, 6.4, -8.6], [11, 0.8, 3]], [[-17.6, 6.2, 0], [-5, 1, 0]],
]
const TOUR: Record<MapId, [Spot, Spot][]> = {
  foundry: FOUNDRY_TOUR,
  drydock: FOUNDRY_TOUR,
  tilt: [
    [[17.5, 7, -10.5], [0, 2.6, 0]], [[0, 7.5, 11], [0, 2.6, -2]], [[-17.5, 7, 10.5], [0, 2.6, 0]], [[-18, 7, 0], [0, 2.6, 0]],
  ],
  rift: [
    [[8, 7.2, 11.3], [0, 2.6, 0]], [[-15.3, 7, -5], [0, 2.6, 0]], [[0, 7.5, -11.3], [0, 2.6, 0]], [[15.3, 7, 5], [0, 2.6, 0]],
    [[-8, 7.2, -11.3], [0, 2.6, 0]],
  ],
}
const TOUR_SECONDS = 8
/**
 * Where the chase camera can sit, as a turn away from straight behind and a height. With a wall right behind the player,
 * straight behind would be inside their head: it swings to a side or goes up instead.
 */
const BOOMS: [number, number][] = [[0, 0.55], [0.55, 0.7], [-0.55, 0.7], [1.1, 0.9], [-1.1, 0.9], [0, 2.4]]
/** Closer than this, the camera looks for a better place around the player. */
const ROOM = 2.2
/** The pinball table is drawn as far in the past as the players, not at the players' own shorter delay. */
const TABLE_SHIFT = (DELAY - NET.blendSeconds) * TICK_RATE
/** The overview likes to be about this far from the action, in meters: close enough to read, far enough to see both. */
const FAR = 11

const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate)

export class Watcher {
  readonly remotes: Remotes
  private readonly camera: PerspectiveCamera
  private readonly look: Look
  private ws: WebSocket | null = null
  private map: ArenaMap = MAPS[getWatch().map]
  private tick = 0
  /** Events and health wait here until the step they belong to is on screen. */
  private pending: { k: number; e: RoomEvent }[] = []
  private healths: { k: number; h: Record<number, number> }[] = []
  /** Drydock: which wall panels stand, by step, so they break when the shot that breaks them is on screen. */
  private docks: { k: number; panels: number; cracked: number }[] = []
  private dockMask = INTACT
  private looking = 0
  private next = 0
  private tries = 0
  private effects = 0
  private switchAt = 0
  private switchTo = -1
  private killer = -1
  /** The last player killed: only they get the fallen shot. A player who is about to spawn for the first time does not. */
  private down = -1
  private cut = true
  private yaw = 0
  private spot = -1
  private boom = 0
  private spotAt = 0
  private tour = 0
  private readonly aim = new Vector3()
  private readonly want = new Vector3()
  private readonly a = new Vector3()
  private readonly b = new Vector3()
  private readonly n = new Vector3()
  private quality: Quality
  private frames = 0
  private frameTime = 0
  private slow = 0

  constructor(scene: Scene, camera: PerspectiveCamera, look: Look, quality: Quality) {
    this.camera = camera
    this.look = look
    this.quality = quality
    this.remotes = new Remotes(scene, look)
    camera.rotation.order = 'YXZ'
    look.weapon.setVisible(false)
    look.setPot(0)
    look.selectMap(this.map.id)
    const muted = localStorage.getItem('killpot.watch.muted') === 'on'
    look.audio.setMuted(muted)
    setWatch({ muted })
    addEventListener('resize', () => this.resize())
    this.resize()
    void loadModels(() => this.remotes.refresh(), () => {})
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.idle) this.lookNow() })
    this.lookNow()
  }

  // ---- What the screen can ask for ----

  setShot(shot: Shot, follow?: number): void {
    const s = getWatch()
    if (shot === s.shot && (follow === undefined || follow === s.follow)) return
    this.cut = true
    this.spot = -1
    this.switchAt = 0
    setWatch({ shot, ...(follow !== undefined && { follow }) })
  }

  /** The other player, from a tap or the Tab key. */
  swap(): void {
    const s = getWatch()
    const other = s.players.find((p) => p.id !== s.follow)
    if (other) this.setShot('follow', other.id)
  }

  watch(room: string, map: MapId): void {
    setWatch({ wanted: room, map })
    history.replaceState(null, '', `?watch=${room}${map === 'foundry' ? '' : '&map=' + map}`)
    this.close()
    this.connect(room, map)
  }

  /** Back to "any live duel", one after another. */
  watchAny(): void {
    setWatch({ wanted: '' })
    history.replaceState(null, '', '?watch')
    if (getWatch().status !== 'live') this.lookNow()
  }

  setMuted(muted: boolean): void {
    localStorage.setItem('killpot.watch.muted', muted ? 'on' : 'off')
    this.look.audio.setMuted(muted)
    setWatch({ muted })
  }

  /** From a click: that is when the browser lets the sound play. */
  unlock(): void {
    this.look.audio.unlock()
  }

  // ---- Finding a duel ----

  private get idle(): boolean {
    const { status } = getWatch()
    return status === 'looking' || status === 'full'
  }

  private lookNow(): void {
    clearTimeout(this.looking)
    void this.lookForDuels()
  }

  /** Reads the live duels and joins the one in the link, or the best one on now. Checks again in a few seconds. */
  private async lookForDuels(): Promise<void> {
    if (!this.idle) return
    if (document.visibilityState === 'visible') {
      try {
        const { duels } = await (await fetch('/api/duels', { cache: 'no-store' })).json() as { duels: LiveDuel[] }
        setWatch({ duels })
        const { wanted, map } = getWatch()
        const order: LiveDuel['phase'][] = ['playing', 'staking', 'waiting']
        const pick = wanted ? duels.find((d) => d.room === wanted && d.map === map && d.phase !== 'finished')
          : order.map((phase) => duels.find((d) => d.phase === phase)).find(Boolean)
        if (pick && this.idle) {
          this.connect(pick.room, pick.map)
          return
        }
      } catch { /* the list is busy: try again soon */ }
    }
    clearTimeout(this.looking)
    this.looking = window.setTimeout(() => void this.lookForDuels(), LOOK_MS)
  }

  // ---- The connection ----

  private connect(room: string, map: MapId): void {
    clearTimeout(this.looking)
    clearTimeout(this.next)
    setWatch({ status: 'connecting', room })
    const url = new URL('/ws', location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    url.searchParams.set('watch', room)
    if (map !== 'foundry') url.searchParams.set('map', map)
    const ws = new WebSocket(url)
    this.ws = ws
    let welcomed = false
    ws.onmessage = (e) => {
      if (ws !== this.ws) return
      const m = JSON.parse(e.data as string) as WatchMessage
      if (m.t === 'watch') welcomed = true
      this.receive(m)
    }
    ws.onclose = (e) => {
      if (ws !== this.ws) return
      this.ws = null
      if (e.code === 1000 || welcomed) this.ended()
      else if (++this.tries <= 4) this.next = window.setTimeout(() => this.connect(room, map), 500 * 2 ** this.tries)
      else this.ended()
    }
  }

  private close(): void {
    const ws = this.ws
    this.ws = null
    ws?.close()
  }

  /** The room let us go: it finished, or nothing was on. A result stays on screen for a while. */
  private ended(): void {
    const s = getWatch()
    if (s.status === 'full') { this.lookLater(); return }
    const shown = s.status === 'live' && (s.duel?.phase === 'finished' || s.results)
    if (!shown) {
      this.clear()
      setWatch({ status: 'looking', room: '' })
      this.lookLater()
      return
    }
    setWatch({ status: 'ended' })
    this.next = window.setTimeout(() => {
      if (getWatch().status !== 'ended') return
      this.clear()
      setWatch({ status: 'looking', room: '' })
      this.lookNow()
    }, RESULT_MS)
  }

  private lookLater(): void {
    clearTimeout(this.looking)
    this.looking = window.setTimeout(() => void this.lookForDuels(), LOOK_MS)
  }

  private clear(): void {
    this.remotes.clear()
    this.pending = []
    this.healths = []
    this.docks = []
    this.down = this.killer = -1
    this.look.setPot(0)
    setWatch({ players: [], health: {}, duel: null, results: null, feed: [], banner: null, follow: -1, viewers: 0 })
  }

  private receive(m: WatchMessage): void {
    if (m.t === 'full') {
      this.close()
      setWatch({ status: 'full', room: '' })
      this.lookLater()
    } else if (m.t === 'quiet') {
      // The room closes the socket next: `ended` takes it from there.
    } else if (m.t === 'watch') {
      this.tries = 0
      this.clear()
      // A room from before the arenas came in has no map: it is the Foundry.
      this.map = MAPS[m.map ?? 'foundry'] ?? MAPS.foundry
      this.look.selectMap(this.map.id)
      if (this.map.id === 'drydock') this.dock(m.panels, m.cracked, m.tick, true)
      this.tick = m.tick
      for (const p of m.players) this.remotes.add(p)
      this.look.setPot(m.pot)
      const health = Object.fromEntries(m.players.map((p, i) => [p.id, m.health[i]]))
      const s = getWatch()
      const follow = m.players.some((p) => p.id === s.follow) ? s.follow : m.players[0]?.id ?? -1
      this.cut = true
      setWatch({
        status: 'live', room: m.room, map: this.map.id, players: m.players, health, duel: m.duel ?? null, phase: m.phase, left: Math.ceil(m.left),
        viewers: m.viewers, results: null, feed: [], follow,
      })
    } else if (m.t === 'w') {
      const off = m.k - this.tick
      this.tick = Math.abs(off) > 15 ? m.k : this.tick + off * 0.1
      for (const [k, e] of m.ev ?? []) {
        // Who is in the room must be known before their positions arrive.
        if (e.e === 'join' || e.e === 'player') this.happened(e)
        else this.pending.push({ k, e })
      }
      if (m.tilt && this.map.id === 'tilt') this.table(m.k, m.tilt)
      if (m.panels !== undefined && this.map.id === 'drydock') this.docks.push({ k: m.k, panels: m.panels, cracked: m.cracked ?? 0 })
      this.remotes.push(m.k, m.p)
      this.healths.push({ k: m.k, h: Object.fromEntries(m.p.map((p, i) => [p[0], m.h[i]])) })
      setWatch({ left: Math.ceil(m.l), viewers: m.n })
    }
  }

  /** The pinball table's lights and balls, with the highest score on its screen, as the players see it. */
  private table(k: number, frame: TiltFrame): void {
    let high = 0, name = '', leader = 0
    for (const p of getWatch().players) {
      const score = frame.scores[p.id] ?? 0
      if (score > high || (score === high && p.id < leader)) {
        high = score
        leader = p.id
        name = p.name
      }
    }
    this.look.pinball(k - TABLE_SHIFT, frame, high ? name + '   ' + high + ' PTS' : '', 0)
  }

  /** The Drydock's walls as of step `k`. The cameras see through panels that are down. */
  private dock(panels: number | undefined, cracked: number | undefined, k: number, reset = false): void {
    const mask = this.look.dockState(panels, cracked, k, reset)
    if (!reset && mask === this.dockMask) return
    this.dockMask = mask
    this.map = drydockMap(mask)
  }

  /** Plays what happened up to the step on screen. */
  private catchUp(view: number): void {
    let done = 0
    while (done < this.pending.length && this.pending[done].k <= view) this.happened(this.pending[done++].e)
    if (done) this.pending.splice(0, done)
    while (this.docks.length && this.docks[0].k <= view) {
      const d = this.docks.shift()!
      this.dock(d.panels, d.cracked, d.k)
    }
    let h: Record<number, number> | null = null
    while (this.healths.length && this.healths[0].k <= view) h = this.healths.shift()!.h
    if (h) setWatch({ health: { ...getWatch().health, ...h } })
  }

  private happened(e: RoomEvent): void {
    const { look } = this
    const s = getWatch()
    if (e.e === 'shot') {
      const r = this.remotes.all.get(e.by)
      const from = r?.avatar ? r.avatar.muzzle(this.a) : this.a.set(...e.from)
      r?.avatar?.fire()
      look.fx.shot(from, this.b.set(...e.to), false)
      look.audio.play('shot', from)
      if (e.n) {
        look.fx.impact(this.b, this.n.set(...e.n))
        look.audio.play('impact', this.b)
      }
    } else if (e.e === 'kill') this.killed(e)
    else if (e.e === 'spawn') this.remotes.spawned(e.id)
    else if (e.e === 'join') {
      this.remotes.add(e.player)
      look.setPot(e.pot)
      setWatch({
        players: [...s.players.filter((p) => p.id !== e.player.id), e.player],
        health: { ...s.health, [e.player.id]: PLAYER.health },
        follow: s.follow === -1 ? e.player.id : s.follow,
      })
    } else if (e.e === 'leave') {
      this.remotes.remove(e.id)
      look.setPot(e.pot)
      setWatch({ players: s.players.filter((p) => p.id !== e.id) })
    } else if (e.e === 'player') {
      this.remotes.add(e.player)
      setWatch({ players: s.players.map((p) => (p.id === e.player.id ? e.player : p)) })
    } else if (e.e === 'tx') {
      const key = `${e.matchId}/${e.index}`
      setWatch({ feed: s.feed.map((f) => (f.key === key ? { ...f, hash: e.hash } : f)) })
    } else if (e.e === 'duel') setWatch({ duel: e.duel })
    else if (e.e === 'start') {
      this.down = -1
      setWatch({ phase: 'play', results: null, feed: [] })
    }
    else if (e.e === 'end') setWatch({ phase: 'break', results: e.results })
  }

  private killed(e: Extract<RoomEvent, { e: 'kill' }>): void {
    const s = getWatch()
    const players = s.players.map((p) => {
      if (p.id === e.killer) return { ...p, kills: p.kills + 1, chips: p.chips + e.moved }
      if (p.id === e.victim) return { ...p, deaths: p.deaths + 1, chips: p.chips - e.moved }
      return p
    })
    const killer = players.find((p) => p.id === e.killer)
    const victim = players.find((p) => p.id === e.victim)
    this.look.setPot(e.pot)
    this.killer = e.killer
    this.down = e.victim
    const patch: Partial<typeof s> = { players, health: { ...s.health, [e.victim]: 0 } }
    if (killer && victim) {
      const item: FeedItem = { key: `${e.matchId}/${e.index}`, killer, victim, head: e.head, mine: false, onChain: e.onChain, hash: null }
      patch.feed = [item, ...s.feed].slice(0, FEED)
      patch.banner = { id: ++this.effects, killer, victim, head: e.head }
    }
    setWatch(patch)
    this.look.audio.play('kill')
    this.remotes.die(e.victim)
    if (s.shot === 'auto' && s.follow !== e.killer) {
      this.switchAt = performance.now() + HOLD_MS
      this.switchTo = e.killer
    }
  }

  // ---- Every frame ----

  frame(dt: number): void {
    const s = getWatch()
    if ((s.status === 'live' || s.status === 'ended') && s.players.length) {
      if (s.status === 'live') this.tick += dt * TICK_RATE
      const view = this.tick - DELAY * TICK_RATE
      this.catchUp(view)
      this.remotes.update(dt, view, this.camera.position)
      this.film(dt, s.shot, s.follow)
    } else this.wide(dt)
    this.look.update(dt)
    this.look.render()
    this.measure(dt)
  }

  /** Chooses the shot: behind the followed player, on them while they are down, or from high up. */
  private film(dt: number, shot: Shot, follow: number): void {
    const alive = [...this.remotes.all.values()].filter((r) => r.alive)
    if (!alive.length) return this.wide(dt)
    if (this.switchAt && performance.now() >= this.switchAt) {
      this.switchAt = 0
      if (getWatch().shot === 'auto' && this.remotes.all.has(this.switchTo)) {
        this.cut = true
        setWatch({ follow: this.switchTo })
        follow = this.switchTo
      }
    }
    if (shot === 'overview') return this.overview(dt, alive)
    let target = this.remotes.all.get(follow)
    if (!target) {
      target = alive[0]
      setWatch({ follow: target.info.id })
    }
    if (target.alive) this.chase(dt, target)
    else if (this.down === target.info.id) this.fallen(dt, target)
    // Not killed, only not in yet (the start of the duel): stay on the wide shot until they appear.
    else this.wide(dt)
  }

  /** Over the shoulder of one player, turning a little slower than they do so the screen stays easy to follow. */
  private chase(dt: number, r: Remote): void {
    const cut = this.cut
    this.cut = false
    this.yaw = cut ? r.yaw : turn(this.yaw, r.yaw, ease(dt, 6))
    const hx = r.x, hy = r.y + PLAYER.eyes + 0.3, hz = r.z
    // How far the camera gets from the head on each boom, stopping short of walls.
    const reach = (i: number) => {
      const [swing, up] = BOOMS[i]
      const [fx, , fz] = direction(this.yaw + swing, 0)
      const [sx, , sz] = direction(this.yaw + swing - Math.PI / 2, 0)
      let bx = -fx * 3.3 + sx * 0.75, by = up, bz = -fz * 3.3 + sz * 0.75
      const length = Math.hypot(bx, by, bz)
      bx /= length; by /= length; bz /= length
      const wall = raycast(hx, hy, hz, bx, by, bz, length, this.map)
      return { bx, by, bz, back: wall ? Math.max(0.35, wall.distance - 0.3) : length }
    }
    // Straight behind when there is room; otherwise the boom with the most room, kept until it is blocked too.
    if (cut) this.boom = 0
    let use = reach(this.boom)
    if (use.back < ROOM) {
      for (let i = 0; i < BOOMS.length; i++) {
        if (i === this.boom) continue
        const other = reach(i)
        if (other.back > use.back + 0.3) { use = other; this.boom = i }
        if (use.back >= ROOM) break
      }
    } else if (this.boom && reach(0).back >= ROOM + 0.6) {
      this.boom = 0
      use = reach(0)
    }
    this.want.set(hx + use.bx * use.back, hy + use.by * use.back, hz + use.bz * use.back)
    const [lx, ly, lz] = direction(this.yaw, r.pitch * 0.6)
    this.a.set(hx + lx * 10, hy - 0.35 + ly * 10, hz + lz * 10)
    // Through a warp gate the player is at the other end at once: cut there instead of flying across.
    this.place(dt, cut || this.camera.position.distanceToSquared(this.want) > 100, 12, 9)
  }

  /** The followed player is down: rise up and back from the body and turn to whoever did it, until they are back. */
  private fallen(dt: number, r: Remote): void {
    const killer = this.remotes.all.get(this.killer)
    // Back the way the camera already was, so it never looks straight down.
    let bx = this.camera.position.x - r.x, bz = this.camera.position.z - r.z
    const flat = Math.hypot(bx, bz) || 1
    bx = (bx / flat) * 2
    bz = (bz / flat) * 2
    const by = PLAYER.eyes + 0.6
    const length = Math.hypot(bx, by, bz)
    const wall = raycast(r.x, r.y + 1, r.z, bx / length, (by - 1) / length, bz / length, length, this.map)
    const back = wall ? Math.max(0.3, wall.distance - 0.3) / length : 1
    this.want.set(r.x + bx * back, r.y + 1 + (by - 1) * back, r.z + bz * back)
    if (killer?.alive) this.a.set(killer.x, killer.y + 1.2, killer.z)
    else this.a.set(r.x, r.y + 0.6, r.z)
    this.place(dt, this.cut, 2.5, 4)
    this.cut = false
  }

  /** High in the hull, from the spot that sees the most of them. It cuts to another spot only when it loses them. */
  private overview(dt: number, alive: Remote[]): void {
    const mid = this.b.set(0, 0, 0)
    for (const r of alive) mid.add(this.n.set(r.x, r.y + 1.1, r.z))
    mid.divideScalar(alive.length)
    const now = performance.now()
    const spots = SPOTS[this.map.id]
    let cut = this.cut
    if (this.spot < 0 || now - this.spotAt > 500) {
      this.spotAt = now
      const score = (i: number) => {
        const [x, y, z] = spots[i]
        let seen = 0
        for (const r of alive) if (clearLine(x, y, z, r.x, r.y + 1.1, r.z, this.map)) seen++
        return seen * 10 - Math.abs(Math.hypot(x - mid.x, z - mid.z) - FAR) * 0.3
      }
      let best = 0
      for (let i = 1; i < spots.length; i++) if (score(i) > score(best)) best = i
      if (this.spot < 0 || score(best) > score(this.spot) + 4) {
        cut ||= best !== this.spot
        this.spot = best
      }
    }
    this.cut = false
    this.want.set(...spots[this.spot])
    this.a.copy(mid)
    this.place(dt, cut, 3, 5)
  }

  /** Nobody in play: high shots of the arena, one after another, each moving in a little. */
  private wide(dt: number): void {
    this.tour += dt
    const shots = TOUR[this.map.id]
    const [from, to] = shots[Math.floor(this.tour / TOUR_SECONDS) % shots.length]
    const t = (this.tour % TOUR_SECONDS) / TOUR_SECONDS
    const k = 0.04 + 0.1 * t
    this.camera.position.set(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k)
    const sway = Math.sin(this.tour * 0.35) * 1.5
    this.aim.set(to[0] + sway * 0.6, to[1], to[2] + sway)
    this.camera.lookAt(this.aim)
    this.cut = true
  }

  /** Moves the camera to `want`, looking at `a`. A cut jumps there at once, like a TV switch. */
  private place(dt: number, cut: boolean, move: number, turnRate: number): void {
    if (cut) {
      this.camera.position.copy(this.want)
      this.aim.copy(this.a)
    } else {
      this.camera.position.lerp(this.want, ease(dt, move))
      this.aim.lerp(this.a, ease(dt, turnRate))
    }
    this.camera.lookAt(this.aim)
    this.camera.updateMatrixWorld()
  }

  // ---- The screen ----

  private resize(): void {
    const [w, h] = [innerWidth, innerHeight]
    const half = Math.tan(MathUtils.degToRad(SIGHT / 2))
    this.camera.fov = MathUtils.clamp(2 * MathUtils.radToDeg(Math.atan(half / (w / h))), 45, 75)
    this.look.resize(w, h)
  }

  /** Under 30 frames per second for four seconds, it drops to the phone look. */
  private measure(dt: number): void {
    this.frames++
    this.frameTime += dt
    if (this.frameTime < 1) return
    const fps = this.frames / this.frameTime
    this.frames = this.frameTime = 0
    this.slow = fps < 30 && document.visibilityState === 'visible' ? this.slow + 1 : 0
    if (this.slow < 4 || this.quality === 'mobile') return
    this.quality = 'mobile'
    this.look.setQuality('mobile')
    this.resize()
  }
}
