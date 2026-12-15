// The rules of a room: who is in, who dies and who gets the chip. Nothing here knows about Cloudflare, so it also runs on Node.
import {
  CHARACTERS, COLORS, FLAG, MATCH, MAX_PITCH, MAX_VIEWERS, NET, NETWORK, RECORD_MATCHES, SEATS, SKINS, SQUAD_LIMIT, MAPS, type ArenaMap, type MapId, STEP, STEP_RATE, TICK_RATE, VIEW_EVERY, WEAPONS,
  DRYDOCK, PANELS, INTACT, drydockMap, KEY_MASK, shotDirection, eyeHeight, newPlayerState, profileFor, rayPlayer, raycast, stepPlayer, isKnife, isWeaponId, weaponId, type WeaponId,
  type Address, type ChainPort, type CharacterId, type ClientMessage, type Command, type Hex, type LiveDuel, type OwnState, type PlayerInfo,
  type DuelState, type HitZone, type PlayerState, type Pose, type Result, type RoomEvent, type RoomMessage, type TiltEffect, type WatchMessage,
} from '@killpot/shared'
import { keccak256 } from 'viem'
import { MockDuelPot } from '../chain/duel.ts'
import { Pinball } from './pinball.ts'
import { stakeErrorText, type StakePayout, type StakePort } from '../chain/stakes.ts'
import { Bot } from './bots.ts'
import { Survival } from './survival.ts'

export interface Link { send(text: string): void; close(): void }
export interface RoomOptions {
  map?: MapId
  name: string
  chain: ChainPort
  /** Real Solana stakes for duels. null or missing: the duel stays simulated. */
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
/** How long the room waits for a browser to say whether its signed stake landed. */
const STAKE_SEND_SECONDS = 75
/** A payout's blockhash lasts about a minute: after this, a new request gets a freshly signed one. */
const PAYOUT_RESIGN_SECONDS = 30

const BOT_NAMES = [
  'Rusty', 'Nova', 'Blink', 'Tuk', 'Echo', 'Mango', 'Vex', 'Pixel', 'Orbit', 'Dash', 'Koi', 'Zap', 'Moss', 'Juno', 'Riff', 'Bolt',
]

export interface Player {
  id: number
  name: string
  bot: Bot | null
  readonly character: CharacterId
  weapon: WeaponId
  reserve: Partial<Record<WeaponId, number>>
  pendingEquip?: { weapon: WeaponId; after: number }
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
  past: { x: number; y: number; z: number; crouched: boolean }[]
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
  /** Signature of each signed stake a browser is sending now, per player id. */
  private readonly sending = new Map<number, { sig: string; since: number }>()
  /** The winner's wallet once the duel is over (null: refund). */
  private payWinner: string | null = null
  /** Every payout signed so far, by signature. Only one can land: the duel closes. */
  private readonly payouts = new Map<string, StakePayout>()
  private lastPayout: { tx: string; step: number } | null = null
  private paying = false
  private payoutEnds = 0
  step = 0
  phase: 'play' | 'break' = 'play'
  matchId: Hex = randomHex()
  private readonly name: string
  private readonly trio: boolean
  private readonly survival?: Survival
  private readonly chain: ChainPort
  private readonly random: () => number
  private readonly waiting = new Map<number, { link: Link; since: number }>()
  private phaseEnds = MATCH.seconds * TICK_RATE
  private killIndex = 0
  private recorded = false
  private nextId = 1
  private shared: RoomEvent[] = []
  /** People watching: no seat, no input, and they never keep the room running. */
  private readonly viewers = new Map<number, Link>()
  /** The shared events since the last watch snapshot, as `[step,event]` JSON. */
  private watched: string[] = []
  /** Pinball effects since the last watch snapshot. */
  private tableEffects: TiltEffect[] = []

  private table?: Pinball
  map: ArenaMap
  private panels = INTACT
  private cracked = 0

  private setPanels(mask: number) {
    if (mask === this.panels) return
    this.panels = mask
    this.map = mask === INTACT ? DRYDOCK : drydockMap(mask)
    for (const p of this.players) p.bot?.setMap(this.map)
  }


  constructor({ name, chain, map = 'foundry', stakes = null, random = Math.random }: RoomOptions) {
    this.name = name
    this.map = MAPS[map]
    if (map === 'tilt') this.table = new Pinball()
    this.trio = name.startsWith('trio-')
    this.chain = chain
    this.stakes = name.startsWith('duel-') ? stakes : null
    this.random = random
    if (name.startsWith('survival-')) {
      this.survival = new Survival()
    } else if (name.startsWith('duel-')) {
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
  get capacity(): number { return this.duel ? 2 : this.survival ? SQUAD_LIMIT : this.trio ? 3 : SEATS }
  private get guestOnly(): boolean { return this.trio || !!this.duel || !!this.survival }
  private get combat(): boolean { return this.phase === 'play' && (!this.survival || this.survival.fighting) }
  private get tableActive(): boolean { return this.combat && this.duel?.phase !== 'waiting' }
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
    if (this.survival) {
      this.survival.leave(p)
      p.alive = false
    }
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
    else if (m.t === 'survival') this.survival?.command(p, m, this.step)
    else if (m.t === 'equip') {
      if (p.alive && this.combat && isWeaponId(m.weapon)) {
        // Only the last selection per tick matters. Finish commands received before the switch first.
        p.pendingEquip = { weapon: m.weapon, after: p.queued }
      }
    }
    else if (m.t === 'ping') send(p.link, { t: 'pong', c: m.c })
    else if (m.t === 'entered' && !this.guestOnly) this.askWallet(p)
    else if (m.t === 'stake') this.stakeRequest(p, m.wallet, m.blockhash)
    else if (m.t === 'staked') this.stakeSigned(p, m.tx)
    else if (m.t === 'stake-sent') this.stakeSent(p, m.ok, m.reason)
    else if (m.t === 'stake-close') this.stakeClose(p, m.duel, m.blockhash)
    else if (m.t === 'stake-paid') this.stakePaid(m.tx)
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
      ...(this.map.id === 'drydock' ? { panels: this.panels, cracked: this.cracked } : {}),
      t: 'welcome', map: this.map.id, id, room: this.name, session, ticket: p.ticket, network: NETWORK, tick: this.step,
      duel: this.duel ?? undefined,
      survival: this.survival?.state(this.step),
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
    p.bot = new Bot(this.random, this.map)
    this.enter(p)
  }

  private create(id: number, name: string, requested?: CharacterId, weapon: WeaponId = 'gun'): Player {
    const colors = new Set(this.players.map((p) => p.color))
    const color = COLORS.findIndex((_, i) => !colors.has(i))
    const character = requested && CHARACTERS.includes(requested) ? requested : CHARACTERS[color % CHARACTERS.length]
    return {
      id, name, bot: null, color, character, weapon, reserve: {}, skin: 0, address: null,
      chips: this.survival ? 0 : MATCH.chips, startChips: this.survival ? 0 : MATCH.chips, kills: 0, deaths: 0,
      state: newPlayerState(character, weapon), health: profileFor(character).health, alive: false, respawnAt: 0, protectedUntil: 0, spawnStep: 0, past: [],
      link: null, ticket: null, asking: false, queue: [], budget: MAX_BUDGET, ack: 0, queued: 0,
      lastHeard: this.time, lastActive: this.time, events: [],
    }
  }

  private enter(p: Player): void {
    this.players.push(p)
    this.shared.push({ e: 'join', player: info(p), pot: this.pot })
    if (this.survival && !p.bot) {
      // Camp and shop are menus. Only deploy a guest at the next wave boundary.
      this.survival.join(p)
    } else if (this.trio && this.players.length === this.capacity) {
      if (this.table) this.table = new Pinball()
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
    this.table?.leave(p.id)
    this.players.splice(this.players.indexOf(p), 1)
    this.shared.push({ e: 'leave', id: p.id, pot: this.pot })
  }

  private find(id: number): Player | undefined { return this.players.find((p) => p.id === id) }

  // ---- Viewers. They see what everyone sees, a little less often, and touch nothing ----

  get watching(): number { return this.viewers.size }

  /** Someone opened the watch link. null: the room has as many viewers as it takes. */
  watch(link: Link): number | null {
    if (this.viewers.size >= MAX_VIEWERS) return null
    // Numbered like players, so a viewer's number can never reach a player.
    const id = this.nextId++
    this.viewers.set(id, link)
    send(link, {
      t: 'watch', room: this.name, map: this.map.id, tick: this.step, players: this.players.map(info), health: this.players.map((p) => p.health),
      pot: this.pot, phase: this.phase, matchId: this.matchId, left: this.left, duel: this.duel ?? undefined, viewers: this.viewers.size,
      ...(this.map.id === 'drydock' ? { panels: this.panels, cracked: this.cracked } : {}),
    })
    return id
  }

  unwatch(id: number): void {
    this.viewers.delete(id)
  }

  /** A viewer can only ask for the time, to measure its delay. */
  watchMessage(id: number, text: string): void {
    const link = this.viewers.get(id)
    if (!link || text.length > 64) return
    let m: { t?: unknown; c?: unknown }
    try { m = JSON.parse(text) } catch { return }
    if (m?.t === 'ping' && isNumber(m.c)) send(link, { t: 'pong', c: m.c })
  }

  /** The room is closing: the viewers get the last events, then they go. */
  closeViewers(): void {
    if (!this.viewers.size) return
    // What happened since the last step, too: the round may have ended with the last player leaving.
    for (const e of this.shared) if (e.e !== 'stake-payout') this.watched.push(`[${this.step},${JSON.stringify(e)}]`)
    this.shared = []
    this.sendViewers()
    const links = [...this.viewers.values()]
    this.viewers.clear()
    for (const link of links) link.close()
  }

  /** For the list of duels to watch. null when nothing is being played here. */
  live(): LiveDuel | null {
    if (!this.duel || !this.humans) return null
    return {
      room: this.name, map: this.map.id, phase: this.duel.phase, viewers: this.viewers.size,
      players: this.players.map((p) => ({ name: p.name, color: p.color, kills: p.kills })),
      ...(this.duel.stake && { stake: this.duel.stake.amount }),
    }
  }

  private sendViewers(): void {
    const ev = this.watched.length ? `,"ev":[${this.watched.join(',')}]` : ''
    const effects = this.tableEffects
    this.watched = []
    this.tableEffects = []
    if (!this.viewers.size) return
    const health = this.players.map((p) => p.health)
    let table = ''
    if (this.table) {
      const { effects: _, ...frame } = this.table.frame(this.tableActive)
      table = ',"tilt":' + JSON.stringify(effects.length ? { ...frame, effects } : frame)
    }
    const text = `{"t":"w","k":${this.step},"l":${r2(this.left)},"p":${JSON.stringify(this.poses())},"h":${JSON.stringify(health)},"n":${this.viewers.size}${table}${this.dock()}${ev}}`
    for (const link of [...this.viewers.values()]) link.send(text)
  }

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

  private get left(): number { return this.survival ? 0 : Math.max(0, (this.phaseEnds - this.step) / TICK_RATE) }

  /** One step of the room. Whoever owns the room calls it 30 times per second. */
  tick(): void {
    this.step++
    this.kickSilent()
    // Movement, snapshots and disconnect checks keep running during warmup.
    if (this.warmup) this.phaseEnds++
    if (!this.survival && this.step >= this.phaseEnds) {
      if (this.duel?.phase === 'finished') {
        // Keep the screen up until the payout is on Solana, so both players see its link.
        if (this.paying && this.step < this.payoutEnds) this.phaseEnds = this.step + TICK_RATE
        else if (this.paying) {
          // Nobody could send the payout. The escrow lets anyone refund after its deadline. Show it, then close.
          this.paying = false
          this.updateStake({ status: 'failed' })
          this.phaseEnds = this.step + TICK_RATE
        } else {
          for (const player of [...this.players]) player.link?.close()
          return
        }
      } else if (this.duel) {
        this.finishDuel(this.duel.phase === 'waiting' ? 'timeout' : this.duel.phase === 'staking' ? 'unstaked' : 'time')
      }
      else if (this.phase === 'play') this.endMatch()
      else this.startMatch()
    }

    if (!this.survival && this.phase === 'play' && this.duel?.phase !== 'waiting' && this.duel?.phase !== 'staking') {
      for (const p of this.players) if (!p.alive && this.step >= p.respawnAt) this.spawn(p)
    }
    for (const p of [...this.players]) {
      if (p.bot) this.playBot(p)
      else this.playQueue(p)
    }
    this.survival?.advance(this.step, {
      enemy: plan => {
        const p = this.create(this.nextId++, plan.name, plan.character, plan.weapon)
        p.bot = new Bot(this.random, this.map)
        this.enter(p)
        return p
      },
      remove: p => this.remove(p),
      strike: (boss, victim, damage) => this.hurt(boss, victim, damage, false),
      prepareWave: retry => {
        if (this.map.id === 'drydock') {
          this.cracked = 0
          this.setPanels(INTACT)
        }
        if (!retry) return
        if (this.table) this.table = new Pinball()
        this.matchId = randomHex()
        this.killIndex = 0
      },
      deploy: p => {
        p.queue.length = 0
        p.ack = p.queued
        p.lastActive = this.time
        this.spawn(p)
        this.shared.push({ e: 'player', player: info(p) })
      },
    })
    for (const p of this.players) {
      p.past[this.step % HISTORY] = { x: p.state.x, y: p.state.y, z: p.state.z, crouched: p.state.crouched }
    }
    if (this.table && this.tableActive) this.table.tick(this.players)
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
      const resting = this.survival && (!this.survival.fighting || !p.alive)
      if (!p.link || (this.time - p.lastHeard < SILENT_SECONDS && (trioResults || resting || this.time - p.lastActive < IDLE_SECONDS))) continue
      p.link.close()
    }
  }

  private playBot(p: Player): void {
    if (!p.alive || this.phase !== 'play') return
    const world = { time: this.time, players: this.survival ? this.players.filter(q => !q.bot) : this.players,
      hunt: !!this.survival, random: this.random }
    for (let i = 0; i < STEPS_PER_TICK && p.alive; i++) {
      this.run(p, p.bot!.command(world, STEP), this.step)
    }
  }

  private applyEquipment(p: Player): void {
    if (!p.pendingEquip || p.ack < p.pendingEquip.after) return
    const { weapon } = p.pendingEquip
    p.pendingEquip = undefined
    if (!p.alive || this.phase !== 'play' || weapon === p.weapon) return
    const s = p.state
    if (!isKnife(p.weapon)) p.reserve[p.weapon] = s.ammo
    p.weapon = s.weapon = weapon
    s.ammo = isKnife(weapon) ? 0 : p.reserve[weapon] ?? WEAPONS[weapon].magazine
    // Switching cancels the reload without granting ammo or shortening a previous cooldown.
    s.reload = 0
    s.cooldown = Math.max(s.cooldown, 0.15)
    this.shared.push({ e: 'player', player: info(p) })
  }

  /** Runs the steps a client sent, but never faster than the clock: that is what stops speed cheats. */
  private playQueue(p: Player): void {
    p.budget = Math.min(MAX_BUDGET, p.budget + STEPS_PER_TICK * 1.03)
    if (p.pendingEquip) this.applyEquipment(p)
    let item
    while (p.budget >= 1 && (item = p.queue.shift())) {
      p.budget--
      p.ack = item.n
      if (p.alive && this.combat) this.run(p, item.command, item.view)
      if (p.pendingEquip) this.applyEquipment(p)
    }
  }

  private run(p: Player, command: Command, view: number): void {
    const { fired, boosted, warped } = stepPlayer(p.state, command, STEP, this.map)
    if ((boosted || warped) && this.tableActive) this.table?.action(p, !!warped)
    if (fired) {
      if (p.bot && this.survival) p.state.cooldown = this.survival.cooldown(p)
      this.shoot(p, view)
    }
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
        keys: c[0] & KEY_MASK,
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
    const { x, y, z } = p.state
    const oy = y + eyeHeight(p.state.crouched)
    const [dx, dy, dz] = shotDirection(p.state)
    const { range } = WEAPONS[p.weapon]
    const wall = raycast(x, oy, z, dx, dy, dz, range, this.map)
    let reach = wall?.distance ?? range
    let victim: Player | null = null
    let zone: HitZone = 'body'
    for (const q of this.players) {
      if (q === p || !q.alive || (this.survival && !!q.bot === !!p.bot)) continue
      const at = this.where(q, view)
      const hit = at && rayPlayer(x, oy, z, dx, dy, dz, at.x, at.y, at.z, at.crouched)
      if (!hit || hit.distance >= reach) continue
      reach = hit.distance
      zone = hit.zone
      victim = q
    }
    // Only a direct collision may damage a panel. Ignore bots and practice time.
    if (this.map.id === 'drydock' && wall && !victim && !p.bot && !this.warmup && this.phase === 'play') {
      const index = PANELS.indexOf(wall.box)
      if (index >= 0) {
        const bit = 1 << index
        if (isKnife(p.weapon) || (this.cracked & bit)) {
          this.cracked &= ~bit
          this.setPanels(this.panels & ~bit)
        } else this.cracked |= bit
      }
    }
    const to: [number, number, number] = [r2(x + dx * reach), r2(oy + dy * reach), r2(z + dz * reach)]
    this.shared.push({
      e: 'shot', by: p.id, from: [r2(x), r2(oy), r2(z)], to,
      hit: victim?.id ?? -1, ...(!victim && wall ? { n: [wall.nx, wall.ny, wall.nz] as [number, number, number] } : {}),
    })
    if (!this.survival || !p.bot) {
      for (const q of this.players) if (q.bot && q !== p && q !== victim && q.alive) q.bot.hear(p, this.time)
    }
    if (victim && !this.warmup && this.time >= victim.protectedUntil) this.damage(p, victim, zone, to)
  }

  /** Where the shooter was seeing that player. null if they had not respawned yet. */
  private where(q: Player, view: number): Player['past'][number] | null {
    const t = Math.max(this.step - MAX_REWIND, Math.min(this.step, view))
    if (t >= this.step - 1 + 1e-6) return t < q.spawnStep ? null : q.state
    if (t < q.spawnStep) return null
    const low = Math.floor(t)
    const a = q.past[low % HISTORY] ?? q.state
    const b = low + 1 >= this.step ? q.state : q.past[(low + 1) % HISTORY] ?? q.state
    if (Math.abs(a.x - b.x) > 25) return a
    const k = t - low
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, crouched: a.crouched }
  }

  private damage(by: Player, victim: Player, zone: HitZone, at: [number, number, number]): void {
    const weapon = WEAPONS[by.weapon]
    const head = zone === 'head'
    const base = head ? weapon.headDamage : zone === 'legs' ? weapon.legDamage : weapon.damage
    const damage = this.survival?.damage(by, victim, base) ?? base
    this.shared.push({ e: 'impact', by: by.id, target: victim.id, zone, at })
    by.events.push({ e: 'hit', target: victim.id, damage, head, killed: victim.health <= damage })
    this.hurt(by, victim, damage, head)
  }

  private hurt(by: Player, victim: Player, damage: number, head: boolean): void {
    victim.health = Math.max(0, victim.health - damage)
    victim.events.push({
      e: 'hurt', by: by.id, damage, health: victim.health, from: [r2(by.state.x), r2(by.state.y + eyeHeight(by.state.crouched)), r2(by.state.z)],
    })
    if (!victim.health) this.kill(by, victim, head)
    else victim.bot?.hurt(by, this.time)
  }

  private kill(killer: Player, victim: Player, head: boolean): void {
    victim.alive = false
    victim.respawnAt = this.step + MATCH.respawn * TICK_RATE
    victim.deaths++
    killer.kills++
    this.survival?.defeated(killer, victim)
    const moved = !this.survival && !this.duel && victim.chips > 0 ? 1 : 0
    victim.chips -= moved
    killer.chips += moved

    // A kill between bots or guests still has its number, but the chain never hears about it.
    const index = ++this.killIndex
    const { matchId } = this
    const onChain = !this.survival && RECORD_MATCHES[NETWORK] && (killer.address !== null || victim.address !== null)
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
    let best = this.map.spawns[0]
    let most = -Infinity
    for (const s of this.map.spawns) {
      let near = 40
      for (const q of this.players) {
        if (q !== p && q.alive) near = Math.min(near, Math.hypot(q.state.x - s.x, (q.state.y - s.y) * 2, q.state.z - s.z))
      }
      // Prefer a clear view of a breakable screen on the first spawn.
      const dockStart = this.map.id === 'drydock' && !p.bot && p.spawnStep === 0 && s.z === -3.75 && near > 1.6
      const score = near + this.random() * 4 + (dockStart ? 50 : 0)
      if (score > most) { most = score; best = s }
    }
    Object.assign(p.state, newPlayerState(p.character, p.weapon), { x: best.x, y: best.y, z: best.z, yaw: best.yaw })
    p.reserve = {}
    p.pendingEquip = undefined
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
      this.payWinner = winner === null ? null : stake.seats.find((s) => s.id === winner)?.wallet ?? null
      // Nothing was ever signed: nothing can be on chain.
      if (stake.seats.some((s) => s.status === 'in' || s.status === 'sending')) {
        this.paying = true
        this.payoutEnds = this.step + PAYOUT_SECONDS * TICK_RATE
      } else this.duel.stake.status = 'refunded'
    }
    this.shared.push({ e: 'duel', duel: this.duel })
    this.endMatch()
  }

  // ---- Real stakes on Solana. The server never calls Solana: the players' browsers fetch the blockhash
  // and the duel account, and send what the server signed. A browser can only send or not send: the
  // escrow pays one of the two players or refunds both, whatever a browser claims.

  private startStaking(): void {
    const [a, b] = this.players
    const seat = (id: number) => ({ id, wallet: null, status: 'waiting' as const, tx: null })
    const duelId = randomHex()
    this.duel = {
      phase: 'staking', winner: null, reason: null,
      stake: {
        network: this.stakes!.network, amount: this.stakes!.amount, token: 'USDT', rpc: this.stakes!.rpcUrl, duelId, account: this.stakes!.accountOf(duelId),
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

  private updateStake(change: Partial<NonNullable<DuelState['stake']>>): void {
    if (this.duel?.stake) this.duel.stake = { ...this.duel.stake, ...change }
    this.pushStake()
  }

  /** The player connected their wallet: their stake transaction on the blockhash their browser fetched. */
  private stakeRequest(p: Player, wallet: unknown, blockhash: unknown): void {
    const seat = this.seatOf(p)
    const stake = this.duel?.stake
    p.lastHeard = this.time
    // 'signing' again: the player cancelled in the wallet, or took too long, and presses Stake again.
    if (!seat || !stake || !this.stakes || seat.status === 'in' || seat.status === 'sending') return
    if (typeof wallet !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet) || typeof blockhash !== 'string') return
    if (stake.seats.some((s) => s !== seat && s.wallet === wallet)) {
      p.events.push({ e: 'stake-error', reason: 'Your rival already uses this wallet' })
      return
    }
    let tx: string
    try {
      tx = this.stakes.prepare(stake.duelId, wallet, blockhash)
    } catch (e) {
      this.stakeFailed(p, seat, e)
      return
    }
    seat.wallet = wallet
    seat.status = 'signing'
    this.prepared.set(p.id, tx)
    p.events.push({ e: 'stake-tx', tx })
    this.pushStake()
  }

  /** The player's wallet signed. Their browser sends it now and tells us with `stake-sent`. */
  private stakeSigned(p: Player, tx: unknown): void {
    const seat = this.seatOf(p)
    const prepared = this.prepared.get(p.id)
    p.lastHeard = this.time
    if (!seat || !this.stakes || seat.status !== 'signing' || !prepared || !seat.wallet || typeof tx !== 'string' || tx.length > 2048) return
    let sig: string
    try {
      sig = this.stakes.check(seat.wallet, tx, prepared)
    } catch (e) {
      this.stakeFailed(p, seat, e)
      return
    }
    this.prepared.delete(p.id)
    this.sending.set(p.id, { sig, since: this.step })
    seat.status = 'sending'
    this.pushStake()
  }

  /** The browser sent the signed stake: it landed, or not. */
  private stakeSent(p: Player, ok: unknown, reason: unknown): void {
    const pending = this.sending.get(p.id)
    const seat = this.duel?.stake?.seats.find((s) => s.id === p.id)
    p.lastHeard = this.time
    if (!pending || !seat || seat.status !== 'sending') return
    this.sending.delete(p.id)
    if (ok !== true) {
      seat.status = 'failed'
      if (this.duel?.phase === 'staking') {
        p.events.push({ e: 'stake-error', reason: typeof reason === 'string' && reason ? reason.slice(0, 80) : stakeErrorText(reason) })
        this.pushStake()
      }
      return
    }
    seat.tx = pending.sig
    seat.status = 'in'
    if (this.duel?.phase !== 'staking') return // ended meanwhile: the payout refunds it
    this.pushStake()
    if (this.duel.stake!.seats.every((s) => s.status === 'in')) this.startStakedDuel()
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

  /** A browser read the duel account (null: there is none): sign the payout for it, or call it done. */
  private stakeClose(p: Player, account: unknown, blockhash: unknown): void {
    const stake = this.duel?.stake
    p.lastHeard = this.time
    if (!this.paying || !stake || !this.stakes || typeof blockhash !== 'string') return
    // A stake still on its way: wait for it, so it is refunded too.
    if ([...this.sending.values()].some((s) => this.step - s.since < STAKE_SEND_SECONDS * TICK_RATE)) return
    if (account === null) {
      // Gone: nothing landed, or a payout we signed did (`stake-paid` names it when its sender is still here).
      const first = this.payouts.values().next().value
      this.paying = false
      this.updateStake({ status: first ? first.status : 'refunded' })
      return
    }
    if (typeof account !== 'string' || account.length > 400) return
    // Every browser asks every few seconds: sign again only once the last one may have expired.
    if (this.lastPayout && this.step - this.lastPayout.step < PAYOUT_RESIGN_SECONDS * TICK_RATE) {
      p.events.push({ e: 'stake-payout', tx: this.lastPayout.tx })
      return
    }
    let r: StakePayout
    try {
      const wallets = stake.seats.flatMap((s) => (s.wallet ? [s.wallet] : []))
      r = this.stakes.close(stake.duelId, account, wallets, this.payWinner, blockhash)
    } catch (e) {
      console.log(`[stakes] payout: ${(e as Error)?.message ?? e}`)
      return
    }
    this.payouts.set(r.signature, r)
    this.lastPayout = { tx: r.tx, step: this.step }
    this.shared.push({ e: 'stake-payout', tx: r.tx })
  }

  /** A browser saw one of our payouts land. Then the KUB record. */
  private stakePaid(sig: unknown): void {
    const r = typeof sig === 'string' ? this.payouts.get(sig) : undefined
    const stake = this.duel?.stake
    if (!r || !stake || !this.stakes || stake.payoutTx) return
    this.paying = false
    this.updateStake({ status: r.status, payoutTx: r.signature })
    if (!this.chain.recordSolanaDuel) return
    const duelId = stake.duelId
    this.chain.recordSolanaDuel({
      duelId, outcome: r.outcome, winner: r.winner, pot: String(r.pot), solanaTx: r.signature, network: this.stakes.network,
    }).then((kubTx) => { if (kubTx) this.updateStake({ kubTx }) }).catch((e) => console.log(`[stakes] KUB record: ${(e as Error)?.message ?? e}`))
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
    this.cracked = 0
    this.setPanels(INTACT)
    if (this.table) this.table = new Pinball()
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
    this.shared.push({ e: 'start', matchId: this.matchId, seconds: MATCH.seconds, pot: this.pot })
    for (const p of this.players) this.shared.push({ e: 'player', player: info(p) })
  }

  // ---- What everyone sees ----

  private poses(): Pose[] {
    return this.players.map((p): Pose => [
      p.id, r3(p.state.x), r3(p.state.y), r3(p.state.z), r3(p.state.yaw), r3(p.state.pitch),
      (p.alive ? FLAG.alive : 0) | (p.state.running ? FLAG.running : 0) | (this.time < p.protectedUntil ? FLAG.protected : 0)
        | (p.state.reload > 0 ? FLAG.reloading : 0) | (p.state.ground ? FLAG.ground : 0)
        | (p.state.crouched ? FLAG.crouched : 0),
    ])
  }

  /** The Drydock's broken wall panels, for players and viewers. */
  private dock(): string {
    return this.map.id === 'drydock' ? `,"panels":${this.panels},"cracked":${this.cracked}` : ''
  }

  private publish(): void {
    const state = this.survival?.change(this.step)
    if (state) this.shared.push({ e: 'survival', state })
    // The common part is written once. Only what is private to each player is added.
    const frame = this.table?.frame(this.tableActive)
    const table = frame ? ',"tilt":' + JSON.stringify(frame) : ''
    const common = `"k":${this.step},"l":${r2(this.left)},"p":${JSON.stringify(this.poses())}${table}${this.dock()}`
    // The table's effects last one step; viewers get every third, so theirs are kept until their next snapshot.
    if (this.viewers.size && frame?.effects) this.tableEffects.push(...frame.effects)
    const parts = this.shared.map((e) => JSON.stringify(e))
    const events = parts.join(',')
    // Viewers get the same events in their slower snapshots. A payout to send is only for the players' browsers.
    if (this.viewers.size) this.shared.forEach((e, i) => { if (e.e !== 'stake-payout') this.watched.push(`[${this.step},${parts[i]}]`) })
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
    if (this.step % VIEW_EVERY === 0) this.sendViewers()
  }
}

function send(link: Link, m: RoomMessage | WatchMessage): void {
  link.send(JSON.stringify(m))
}

function info(p: Player): PlayerInfo {
  return {
    id: p.id, name: p.name, bot: p.bot !== null, character: p.character, color: p.color, weapon: p.weapon,
    skin: p.weapon === 'gun' ? p.skin : 0,
    address: p.address, chips: p.chips, kills: p.kills, deaths: p.deaths,
  }
}
