// The rules of a room: who is in, who dies and who gets the chip. Nothing here knows about Cloudflare, so it also runs on Node.
import {
  CHARACTERS, COLORS, FLAG, MATCH, MAX_PITCH, NET, NETWORK, PLAYER, SEATS, SKINS, SPAWNS, STEP, STEP_RATE, TICK_RATE, WEAPONS,
  direction, newPlayerState, profileFor, rayPlayer, raycast, stepPlayer, weaponId, type WeaponId,
  type Address, type ChainPort, type CharacterId, type ClientMessage, type Command, type Hex, type OwnState, type PlayerInfo,
  type DuelState, type PlayerState, type Pose, type Result, type RoomEvent, type RoomMessage,
} from '@killpot/shared'
import { keccak256 } from 'viem'
import { MockDuelPot } from '../chain/duel.ts'
import { stakeErrorText, type StakePort } from '../chain/stakes.ts'
import { Bot } from './bots.ts'

export interface Link { send(text: string): void; close(): void }
export interface RoomOptions {
  name: string
  chain: ChainPort
  /** Real stakes for duels (Solana, or KUB deposit boxes). null or missing: the duel stays simulated. */
  stakes?: StakePort | null
  random?: () => number
}

const STEPS_PER_TICK = STEP_RATE / TICK_RATE
const HISTORY = Math.ceil(NET.historySeconds * TICK_RATE)
/** The oldest view of the world a shot can be judged with, in room steps. Beyond this, aiming at the past would be unfair. */
const MAX_REWIND = 0.5 * TICK_RATE
/** How many steps a client may be owed after a network hiccup. */
const MAX_BUDGET = STEP_RATE / 2
const MAX_QUEUE = STEP_RATE
const HELLO_SECONDS = 8
/** Someone who sends nothing, or does not touch anything, leaves the seat to another. */
const SILENT_SECONDS = 45
const IDLE_SECONDS = 180
const MAX_MESSAGE = 4096
const DUEL_WAIT = 30
const DUEL_SECONDS = 60
const DUEL_GOAL = 3
/** Both players must have their stake in the escrow within this time, or both are refunded. */
const STAKE_SECONDS = 120
/** How long a finished staked duel stays open to show the payout. The escrow refunds by itself after its deadline anyway. */
const PAYOUT_SECONDS = 90

const BOT_NAMES = [
  'Rusty', 'Nova', 'Blink', 'Tuk', 'Echo', 'Mango', 'Vex', 'Pixel', 'Orbit', 'Dash', 'Koi', 'Zap', 'Moss', 'Juno', 'Riff', 'Bolt',
]

export interface Player {
  id: number
  name: string
  bot: Bot | null
  readonly character: CharacterId
  readonly weapon: WeaponId
  color: number
  skin: number
  address: Address | null
  chips: number
  kills: number
  deaths: number
  startChips: number
  state: PlayerState
  health: number
  alive: boolean
  respawnAt: number
  protectedUntil: number
  spawnStep: number
  past: { x: number; y: number; z: number }[]
  link: Link | null
  ticket: Hex | null
  asking: boolean
  queue: { n: number; view: number; command: Command }[]
  budget: number
  ack: number
  queued: number
  lastHeard: number
  lastActive: number
  events: RoomEvent[]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r3 = (n: number) => Math.round(n * 1000) / 1000
const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

function randomHex(): Hex {
  return `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')}`
}

function cleanName(name: unknown): string {
  return typeof name === 'string' ? name.replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14) : ''
}

export class Room {
  readonly players: Player[] = []
  private duel: DuelState | null = null
  private duelPot: MockDuelPot | null = null
  private readonly stakes: StakePort | null
  /** The prepared stake transaction per player id, to check the signed one against. */
  private readonly prepared = new Map<number, string>()
  /** Stake calls still running. The payout waits for them, so a late stake is refunded too. */
  private readonly stakeCalls = new Set<Promise<unknown>>()
  private paying = false
  private payoutEnds = 0
  step = 0
  phase: 'play' | 'break' = 'play'
  matchId: Hex = randomHex()
  private readonly name: string
  private readonly trio: boolean
  private readonly chain: ChainPort
  private readonly random: () => number
  private readonly waiting = new Map<number, { link: Link; since: number }>()
  private phaseEnds = MATCH.seconds * TICK_RATE
  private killIndex = 0
  private recorded = false
  private nextId = 1
  private shared: RoomEvent[] = []

  constructor({ name, chain, stakes = null, random = Math.random }: RoomOptions) {
    this.name = name
    this.trio = name.startsWith('trio-')
    this.chain = chain
    this.stakes = name.startsWith('duel-') ? stakes : null
    this.random = random
    if (name.startsWith('duel-')) {
      this.duel = { phase: 'waiting', winner: null, reason: null }
      this.phaseEnds = DUEL_WAIT * TICK_RATE
    } else if (!this.trio) {
      while (this.players.length < SEATS) this.addBot()
    }
    this.shared = []
  }

  /** Seconds since the room started. */
  get time(): number { return this.step / TICK_RATE }
  get humans(): number { return this.waiting.size + this.players.filter((p) => p.link).length }
  get capacity(): number { return this.duel ? 2 : this.trio ? 3 : SEATS }
  private get guestOnly(): boolean { return this.trio || !!this.duel }
  private get warmup(): boolean { return this.trio && this.phase === 'play' && this.players.length < this.capacity }
  get accepting(): boolean { return this.humans < this.capacity && (!this.duel || this.duel.phase === 'waiting') }
  /** Every chip in the room. The number on the hologram. */
  get pot(): number { return this.players.reduce((sum, p) => sum + p.chips, 0) }

  // ---- People coming and going ----

  join(link: Link): number {
    const id = this.nextId++
    this.waiting.set(id, { link, since: this.time })
    return id
  }

  leave(id: number): void {
    this.waiting.delete(id)
    const p = this.find(id)
    if (!p) return
    if (this.duel?.phase === 'playing' || this.duel?.phase === 'staking') this.finishDuel('disconnect')
    this.remove(p)
    if (!this.guestOnly) this.addBot()
  }

  message(id: number, text: string): void {
    if (text.length > MAX_MESSAGE) return
    let m: ClientMessage
    try { m = JSON.parse(text) } catch { return }
    if (typeof m !== 'object' || m === null) return
    const waiting = this.waiting.get(id)
    if (waiting) {
      if (m.t === 'hello') this.seat(id, waiting.link, m)
      else if (m.t === 'ping') send(waiting.link, { t: 'pong', c: m.c })
      return
    }
    const p = this.find(id)
    if (!p?.link) return
    if (m.t === 'i') this.receive(p, m)
    else if (m.t === 'ping') send(p.link, { t: 'pong', c: m.c })
    else if (m.t === 'entered' && !this.guestOnly) this.askWallet(p)
    else if (m.t === 'stake') this.stakeRequest(p, m.wallet)
    else if (m.t === 'staked') this.stakeSigned(p, m.tx)
    else if (m.t === 'profile') {
      p.name = cleanName(m.name) || p.name
      // Character stats are fixed when the player joins. Only cosmetics and name can change here.
      if (!this.guestOnly && p.weapon === 'gun' && isNumber(m.skin)) this.wear(p, m.skin)
      this.shared.push({ e: 'player', player: info(p) })
    }
  }

  private seat(id: number, link: Link, hello: Extract<ClientMessage, { t: 'hello' }>): void {
    this.waiting.delete(id)
    if (this.guestOnly) {
      if (!this.accepting) { send(link, { t: 'full' }); link.close(); return }
    } else {
      // The bot that is doing worst leaves its seat.
      const bot = this.players.filter((p) => p.bot).sort((a, b) => a.kills - b.kills || Number(a.alive) - Number(b.alive))[0]
      if (!bot) { send(link, { t: 'full' }); link.close(); return }
      this.remove(bot)
    }
    const known = !this.guestOnly && typeof hello.session === 'string' && /^0x[0-9a-f]{64}$/.test(hello.session)
    const session = this.guestOnly ? randomHex() : known ? hello.session! : this.chain.newTicket()
    const p = this.create(id, cleanName(hello.name) || `Player ${100 + Math.floor(this.random() * 900)}`, hello.character, weaponId(hello.weapon))
    p.link = link
    p.ticket = keccak256(session)
    this.enter(p)
    send(link, {
      t: 'welcome', id, room: this.name, session, ticket: p.ticket, network: NETWORK, tick: this.step,
      duel: this.duel ?? undefined,
      players: this.players.map(info), pot: this.pot, phase: this.phase, matchId: this.matchId, left: this.left,
    })
    if (known) this.askWallet(p)
  }

  private addBot(): void {
    const used = new Set(this.players.map((p) => p.name))
    const free = BOT_NAMES.filter((n) => !used.has(n))
    // Mix the two free choices even when a guest is the only person in Arena.
    const bots = this.players.filter(p => p.bot)
    const weapon = bots.filter(p => p.weapon === 'gun').length > bots.length / 2 ? 'rifle_c' : 'gun'
    const p = this.create(this.nextId++, free[Math.floor(this.random() * free.length)], undefined, weapon)
    p.bot = new Bot(this.random)
    this.enter(p)
  }

  private create(id: number, name: string, requested?: CharacterId, weapon: WeaponId = 'gun'): Player {
    const colors = new Set(this.players.map((p) => p.color))
    const color = COLORS.findIndex((_, i) => !colors.has(i))
    const character = requested && CHARACTERS.includes(requested) ? requested : CHARACTERS[color % CHARACTERS.length]
    return {
      id, name, bot: null, color, character, weapon, skin: 0, address: null,
      chips: MATCH.chips, startChips: MATCH.chips, kills: 0, deaths: 0,
      state: newPlayerState(character, weapon), health: profileFor(character).health, alive: false, respawnAt: 0, protectedUntil: 0, spawnStep: 0, past: [],
      link: null, ticket: null, asking: false, queue: [], budget: MAX_BUDGET, ack: 0, queued: 0,
      lastHeard: this.time, lastActive: this.time, events: [],
    }
  }

  private enter(p: Player): void {
    this.players.push(p)
    this.shared.push({ e: 'join', player: info(p), pot: this.pot })
    if (this.trio && this.players.length === this.capacity) {
      // Give all three a fresh spawn together, even if two have been exploring.
      for (const player of this.players) {
        player.lastActive = this.time
        player.queue.length = 0
        this.spawn(player)
      }
    } else if (!this.duel) this.spawn(p)
    else if (this.players.length === this.capacity && this.stakes) this.startStaking()
    else if (this.players.length === this.capacity) {
      const [a, b] = this.players
      this.duelPot = new MockDuelPot(a.id, b.id)
      this.duel = { phase: 'playing', winner: null, reason: null, funds: this.duelPot.snapshot() }
      this.phaseEnds = this.step + DUEL_SECONDS * TICK_RATE
      this.shared.push({ e: 'duel', duel: this.duel })
      for (const player of this.players) this.spawn(player)
    }
  }

  private remove(p: Player): void {
    this.players.splice(this.players.indexOf(p), 1)
    this.shared.push({ e: 'leave', id: p.id, pot: this.pot })
  }

  private find(id: number): Player | undefined { return this.players.find((p) => p.id === id) }

  // ---- Wallets. The chain is slow: nothing here stops the game ----

  private askWallet(p: Player): void {
    if (p.asking || p.address || !p.ticket) return
    p.asking = true
    this.chain.playerOfTicket(p.ticket).then(async (address) => {
      if (!address || !this.players.includes(p)) return
      p.address = address
      this.shared.push({ e: 'player', player: info(p) })
    }).catch(() => {}).finally(() => { p.asking = false })
  }

  /** Only skins the wallet owns. The default one needs nothing. */
  private wear(p: Player, skin: number): void {
    if (skin === 0) { p.skin = 0; return }
    if (!p.address || !SKINS.some((s) => s.id === skin)) return
    this.chain.skinsOf(p.address).then((owned) => {
      if (!owned.includes(skin) || !this.players.includes(p)) return
      p.skin = skin
      this.shared.push({ e: 'player', player: info(p) })
    }).catch(() => {})
  }

  // ---- The clock ----

  private get left(): number { return Math.max(0, (this.phaseEnds - this.step) / TICK_RATE) }

  /** One step of the room. Whoever owns the room calls it 30 times per second. */
  tick(): void {
    this.step++
    this.kickSilent()
    // Movement, snapshots and disconnect checks keep running during warmup.
    if (this.warmup) this.phaseEnds++
    if (this.step >= this.phaseEnds) {
      if (this.duel?.phase === 'finished') {
        // Keep the screen up until the payout is on Solana, so both players see its link.
        if (this.paying && this.step < this.payoutEnds) this.phaseEnds = this.step + TICK_RATE
        else {
          for (const player of [...this.players]) player.link?.close()
          return
        }
      } else if (this.duel) {
        this.finishDuel(this.duel.phase === 'waiting' ? 'timeout' : this.duel.phase === 'staking' ? 'unstaked' : 'time')
      }
      else if (this.phase === 'play') this.endMatch()
      else this.startMatch()
    }

    if (this.phase === 'play' && this.duel?.phase !== 'waiting' && this.duel?.phase !== 'staking') {
      for (const p of this.players) if (!p.alive && this.step >= p.respawnAt) this.spawn(p)
    }
    for (const p of [...this.players]) {
      if (p.bot) this.playBot(p)
      else this.playQueue(p)
    }
    for (const p of this.players) {
      p.past[this.step % HISTORY] = { x: p.state.x, y: p.state.y, z: p.state.z }
    }
    this.publish()
  }

  private kickSilent(): void {
    for (const [id, w] of this.waiting) {
      if (this.time - w.since < HELLO_SECONDS) continue
      this.waiting.delete(id)
      w.link.close()
    }
    // The idle limit equals a full round. Removing the third guest on the
    // final tick would put everyone back in warmup instead of showing results.
    const trioResults = this.trio && (this.phase === 'break' || this.step >= this.phaseEnds)
    for (const p of [...this.players]) {
      if (!p.link || (this.time - p.lastHeard < SILENT_SECONDS && (trioResults || this.time - p.lastActive < IDLE_SECONDS))) continue
      p.link.close()
    }
  }

  private playBot(p: Player): void {
    if (!p.alive || this.phase !== 'play') return
    const world = { time: this.time, players: this.players, random: this.random }
    for (let i = 0; i < STEPS_PER_TICK && p.alive; i++) {
      this.run(p, p.bot!.command(world, STEP), this.step)
    }
  }

  /** Runs the steps a client sent, but never faster than the clock: that is what stops speed cheats. */
  private playQueue(p: Player): void {
    p.budget = Math.min(MAX_BUDGET, p.budget + STEPS_PER_TICK * 1.03)
    let item
    while (p.budget >= 1 && (item = p.queue.shift())) {
      p.budget--
      p.ack = item.n
      if (p.alive && this.phase === 'play') this.run(p, item.command, item.view)
    }
  }

  private run(p: Player, command: Command, view: number): void {
    const { fired } = stepPlayer(p.state, command, STEP)
    if (fired) this.shoot(p, view)
  }

  private receive(p: Player, m: Extract<ClientMessage, { t: 'i' }>): void {
    p.lastHeard = this.time
    if (p.link && isNumber(m.ping)) send(p.link, { t: 'pong', c: m.ping })
    if (!isNumber(m.s) || !isNumber(m.v) || !Array.isArray(m.c)) return
    const list = m.c.slice(-MAX_QUEUE)
    const first = m.s + m.c.length - list.length
    for (const [i, c] of list.entries()) {
      const n = first + i
      if (n <= p.queued || !Array.isArray(c) || c.length !== 5 || !c.every(isNumber)) continue
      const command: Command = {
        keys: c[0] & 15,
        right: Math.max(-100, Math.min(100, c[1])),
        forward: Math.max(-100, Math.min(100, c[2])),
        yaw: c[3],
        pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, c[4])),
      }
      if (command.keys || command.right || command.forward || command.yaw !== p.state.yaw) p.lastActive = this.time
      p.queued = n
      p.queue.push({ n, view: m.v - (list.length - 1 - i) / STEPS_PER_TICK, command })
    }
    if (p.queue.length > MAX_QUEUE) p.queue.splice(0, p.queue.length - MAX_QUEUE)
  }

  // ---- Shots, deaths and respawns ----

  private shoot(p: Player, view: number): void {
    p.protectedUntil = 0
    const { x, y, z, yaw, pitch } = p.state
    const oy = y + PLAYER.eyes
    const [dx, dy, dz] = direction(yaw, pitch)
    const { range } = WEAPONS[p.weapon]
    const wall = raycast(x, oy, z, dx, dy, dz, range)
    let reach = wall?.distance ?? range
    let victim: Player | null = null
    let head = false
    for (const q of this.players) {
      if (q === p || !q.alive) continue
      const at = this.where(q, view)
      const hit = at && rayPlayer(x, oy, z, dx, dy, dz, at.x, at.y, at.z)
      if (!hit || hit.distance >= reach) continue
      reach = hit.distance
      head = hit.head
      victim = q
    }
    this.shared.push({
      e: 'shot', by: p.id, from: [r2(x), r2(oy), r2(z)], to: [r2(x + dx * reach), r2(oy + dy * reach), r2(z + dz * reach)],
      hit: victim?.id ?? -1, ...(!victim && wall ? { n: [wall.nx, wall.ny, wall.nz] as [number, number, number] } : {}),
    })
    for (const q of this.players) if (q.bot && q !== p && q !== victim && q.alive) q.bot.hear(p, this.time)
    if (victim && !this.warmup && this.time >= victim.protectedUntil) this.damage(p, victim, head)
  }

  /** Where the shooter was seeing that player. null if they had not respawned yet. */
  private where(q: Player, view: number): { x: number; y: number; z: number } | null {
    const t = Math.max(this.step - MAX_REWIND, Math.min(this.step, view))
    if (t >= this.step - 1 + 1e-6) return t < q.spawnStep ? null : q.state
    if (t < q.spawnStep) return null
    const low = Math.floor(t)
    const a = q.past[low % HISTORY] ?? q.state
    const b = low + 1 >= this.step ? q.state : q.past[(low + 1) % HISTORY] ?? q.state
    const k = t - low
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k }
  }

  private damage(by: Player, victim: Player, head: boolean): void {
    const weapon = WEAPONS[by.weapon]
    const damage = head ? weapon.headDamage : weapon.damage
    victim.health = Math.max(0, victim.health - damage)
    const killed = victim.health === 0
    by.events.push({ e: 'hit', target: victim.id, damage, head, killed })
    victim.events.push({
      e: 'hurt', by: by.id, damage, health: victim.health, from: [r2(by.state.x), r2(by.state.y + PLAYER.eyes), r2(by.state.z)],
    })
    if (killed) this.kill(by, victim, head)
    else victim.bot?.hurt(by, this.time)
  }

  private kill(killer: Player, victim: Player, head: boolean): void {
    victim.alive = false
    victim.respawnAt = this.step + MATCH.respawn * TICK_RATE
    victim.deaths++
    killer.kills++
    const moved = !this.duel && victim.chips > 0 ? 1 : 0
    victim.chips -= moved
    killer.chips += moved

    // A kill between bots or guests still has its number, but the chain never hears about it.
    const index = ++this.killIndex
    const { matchId } = this
    const onChain = killer.address !== null || victim.address !== null
    this.shared.push({ e: 'kill', index, matchId, killer: killer.id, victim: victim.id, head, pot: this.pot, moved, onChain })
    if (this.duel && killer.kills >= DUEL_GOAL) this.finishDuel('score')
    if (!onChain) return
    this.recorded = true
    this.chain.recordKill({ matchId, killIndex: index, killer: killer.address, victim: victim.address })
      .then((hash) => { if (hash) this.shared.push({ e: 'tx', matchId, index, hash }) })
      .catch(() => {})
  }

  private spawn(p: Player): void {
    // The place farthest from whoever is alive. A little chance, so it cannot be predicted.
    let best = SPAWNS[0]
    let most = -Infinity
    for (const s of SPAWNS) {
      let near = 40
      for (const q of this.players) {
        if (q !== p && q.alive) near = Math.min(near, Math.hypot(q.state.x - s.x, (q.state.y - s.y) * 2, q.state.z - s.z))
      }
      const score = near + this.random() * 4
      if (score > most) { most = score; best = s }
    }
    Object.assign(p.state, newPlayerState(p.character, p.weapon), { x: best.x, y: best.y, z: best.z, yaw: best.yaw })
    p.health = profileFor(p.character).health
    p.alive = true
    p.protectedUntil = this.time + MATCH.protection
    p.spawnStep = this.step
    p.past = []
    p.bot?.spawned(p)
    this.shared.push({ e: 'spawn', id: p.id, x: best.x, y: best.y, z: best.z, yaw: r3(best.yaw) })
  }

  // ---- Matches ----

  private finishDuel(reason: NonNullable<DuelState['reason']>): void {
    if (!this.duel || this.duel.phase === 'finished') return
    const [a, b] = this.players
    const winner = (reason === 'score' || reason === 'time') && a && b && a.kills !== b.kills
      ? (a.kills > b.kills ? a.id : b.id) : null
    const stake = this.duel.stake
    this.duel = { phase: 'finished', reason, winner }
    if (this.duelPot) this.duel.funds = this.duelPot.settle(winner, reason)
    if (stake) {
      this.duel.stake = { ...stake, status: 'paying' }
      const wallet = winner === null ? null : stake.seats.find((s) => s.id === winner)?.wallet ?? null
      this.payout(wallet)
    }
    this.shared.push({ e: 'duel', duel: this.duel })
    this.endMatch()
  }

  // ---- Real stakes (Solana or KUB). The chain is slow: the game never waits on it, except to start the duel ----

  private startStaking(): void {
    const [a, b] = this.players
    const seat = (id: number) => ({ id, wallet: null, status: 'waiting' as const, tx: null })
    this.duel = {
      phase: 'staking', winner: null, reason: null,
      stake: {
        chain: this.stakes!.chain, network: this.stakes!.network, ...(this.stakes!.kub && { kub: this.stakes!.kub }),
        amount: this.stakes!.amount, token: 'USDT', duelId: randomHex(),
        seats: [seat(a.id), seat(b.id)], status: 'collecting',
      },
    }
    this.phaseEnds = this.step + STAKE_SECONDS * TICK_RATE
    this.shared.push({ e: 'duel', duel: this.duel })
  }

  private seatOf(p: Player) {
    return this.duel?.phase === 'staking' ? this.duel.stake?.seats.find((s) => s.id === p.id) : undefined
  }

  private pushStake(): void {
    if (this.duel) this.shared.push({ e: 'duel', duel: { ...this.duel, stake: this.duel.stake && { ...this.duel.stake, seats: this.duel.stake.seats.map((s) => ({ ...s })) } } })
  }

  private track<T>(call: Promise<T>): Promise<T> {
    this.stakeCalls.add(call)
    const done = () => { this.stakeCalls.delete(call) }
    call.then(done, done)
    return call
  }

  /** The player connected their wallet: prepare their stake transaction. */
  private stakeRequest(p: Player, wallet: unknown): void {
    const seat = this.seatOf(p)
    const stake = this.duel?.stake
    p.lastHeard = this.time
    // 'signing' again: the player cancelled in the wallet, or took too long, and presses Stake again.
    if (!seat || !stake || !this.stakes || seat.status === 'in' || seat.status === 'sending') return
    if (typeof wallet !== 'string' || !this.stakes.isWallet(wallet)) return
    if (stake.seats.some((s) => s !== seat && s.wallet === wallet)) {
      p.events.push({ e: 'stake-error', reason: 'Your rival already uses this wallet' })
      return
    }
    seat.wallet = wallet
    seat.status = 'signing'
    this.pushStake()
    this.prepared.delete(p.id)
    this.track(this.stakes.prepare(stake.duelId, wallet)).then((tx) => {
      if (this.seatOf(p) !== seat || seat.status !== 'signing' || seat.wallet !== wallet) return
      this.prepared.set(p.id, tx)
      p.events.push({ e: 'stake-tx', tx })
    }).catch((e) => this.stakeFailed(p, seat, e))
  }

  /** The player's wallet signed: send it and start the duel once both stakes are in. */
  private stakeSigned(p: Player, tx: unknown): void {
    const seat = this.seatOf(p)
    const stake = this.duel?.stake
    const prepared = this.prepared.get(p.id)
    p.lastHeard = this.time
    if (!seat || !stake || !this.stakes || seat.status !== 'signing' || !prepared || !seat.wallet || typeof tx !== 'string' || tx.length > 2048) return
    this.prepared.delete(p.id)
    seat.status = 'sending'
    this.pushStake()
    this.track(this.stakes.submit(stake.duelId, seat.wallet, tx, prepared)).then((sig) => {
      seat.tx = sig
      seat.status = 'in'
      if (this.duel?.phase !== 'staking') return // ended meanwhile: the payout refunds it
      this.pushStake()
      if (this.duel.stake!.seats.every((s) => s.status === 'in')) this.startStakedDuel()
    }).catch((e) => this.stakeFailed(p, seat, e))
  }

  private stakeFailed(p: Player, seat: { status: string }, e: unknown): void {
    console.log(`[stakes] ${(e as Error)?.message ?? e}`)
    if (this.duel?.phase !== 'staking') return
    seat.status = 'failed'
    p.events.push({ e: 'stake-error', reason: stakeErrorText(e) })
    this.pushStake()
  }

  private startStakedDuel(): void {
    this.duel = { ...this.duel!, phase: 'playing', stake: { ...this.duel!.stake!, status: 'locked' } }
    this.phaseEnds = this.step + DUEL_SECONDS * TICK_RATE
    this.pushStake()
    for (const player of this.players) this.spawn(player)
  }

  /** Pays the winner's wallet, or refunds every stake that is in. Then writes the KUB record. */
  private payout(winner: string | null): void {
    const stakes = this.stakes!
    const duelId = this.duel!.stake!.duelId
    this.paying = true
    this.payoutEnds = this.step + PAYOUT_SECONDS * TICK_RATE
    const update = (change: Partial<NonNullable<DuelState['stake']>>) => {
      if (this.duel?.stake) this.duel.stake = { ...this.duel.stake, ...change }
      this.pushStake()
    }
    // A stake still being sent must land first, so it is refunded too.
    Promise.allSettled([...this.stakeCalls]).then(() => stakes.close(duelId, winner)).then(async (r) => {
      update({ status: r.status, ...(r.tx && { payoutTx: r.tx }) })
      this.paying = false
      // Solana payouts get a KUB record. KUB payouts are on KUB already.
      if (!r.tx || r.recordable === false || stakes.chain !== 'solana' || !this.chain.recordSolanaDuel) return
      const kubTx = await this.chain.recordSolanaDuel({
        duelId, outcome: r.outcome, winner: r.winner, pot: String(r.pot), solanaTx: r.tx, network: stakes.network === 'mainnet' ? 'mainnet' : 'devnet',
      })
      if (kubTx) update({ kubTx })
    }).catch((e) => {
      console.log(`[stakes] payout: ${(e as Error)?.message ?? e}`)
      update({ status: 'failed' })
      this.paying = false
    })
  }

  private endMatch(): void {
    this.phase = 'break'
    this.phaseEnds = this.step + MATCH.breakSeconds * TICK_RATE
    const order = [...this.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
    const results: Result[] = order.map((p) => ({
      id: p.id, name: p.name, bot: p.bot !== null, kills: p.kills, deaths: p.deaths, chips: p.chips, change: p.chips - p.startChips,
    }))
    this.shared.push({ e: 'end', matchId: this.matchId, results, seconds: MATCH.breakSeconds })
    if (this.recorded) this.chain.closeMatch(this.matchId, order[0].address).catch(() => {})
  }

  private startMatch(): void {
    this.phase = 'play'
    this.phaseEnds = this.step + MATCH.seconds * TICK_RATE
    this.matchId = randomHex()
    this.killIndex = 0
    this.recorded = false
    for (const p of this.players) {
      p.kills = p.deaths = 0
      p.alive = false
      // A bot with an empty pocket is no fun to hunt.
      if (p.bot) p.chips = MATCH.chips
      p.startChips = p.chips
    }
    this.shared.push({ e: 'start', matchId: this.matchId, seconds: MATCH.seconds })
    for (const p of this.players) this.shared.push({ e: 'player', player: info(p) })
  }

  // ---- What everyone sees ----

  private publish(): void {
    const poses = this.players.map((p): Pose => [
      p.id, r3(p.state.x), r3(p.state.y), r3(p.state.z), r3(p.state.yaw), r3(p.state.pitch),
      (p.alive ? FLAG.alive : 0) | (p.state.running ? FLAG.running : 0) | (this.time < p.protectedUntil ? FLAG.protected : 0)
        | (p.state.reload > 0 ? FLAG.reloading : 0) | (p.state.ground ? FLAG.ground : 0),
    ])
    // The common part is written once. Only what is private to each player is added.
    const common = `"k":${this.step},"l":${r2(this.left)},"p":${JSON.stringify(poses)}`
    const events = this.shared.map((e) => JSON.stringify(e)).join(',')
    this.shared = []
    for (const p of [...this.players]) {
      if (p.link) {
        const s = p.state
        const own: OwnState = [s.x, s.y, s.z, s.vx, s.vy, s.vz, s.ground ? 1 : 0, s.cooldown, s.ammo, s.reload, p.health]
        const mine = p.events.map((e) => JSON.stringify(e)).join(',')
        const ev = events && mine ? `${events},${mine}` : events || mine
        p.link.send(`{"t":"s",${common},"a":${p.ack},"y":${JSON.stringify(own)}${ev ? `,"ev":[${ev}]` : ''}}`)
      }
      p.events = []
    }
  }
}

function send(link: Link, m: RoomMessage): void {
  link.send(JSON.stringify(m))
}

function info(p: Player): PlayerInfo {
  return {
    id: p.id, name: p.name, bot: p.bot !== null, character: p.character, color: p.color, weapon: p.weapon, skin: p.skin,
    address: p.address, chips: p.chips, kills: p.kills, deaths: p.deaths,
  }
}
