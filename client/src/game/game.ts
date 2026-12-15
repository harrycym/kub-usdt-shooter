// The match as this player lives it: it joins the keys, the socket, the prediction, the others and the look.
import { MathUtils, Matrix4, Quaternion, Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three'
import {
  ADDRESSES, INTACT, PANELS, drydockMap, BUMPERS, FLAG, MAPS, MATCH, NET, NETWORK, PLAYER, TICK_RATE, WEAPONS, isKnife, onStar, direction, shotDirection, eyeHeight, profileFor, raycast,
  type CharacterId, type DuelState, type Hex, type PlayerInfo, type RoomEvent, type RoomMessage, type StepResult, type SurvivalCommand,
} from '@killpot/shared'
import { TEXT } from '../ui/text.ts'
import type { Look, Quality } from '../look/index.ts'
import { ShoulderCamera } from './shoulder.ts'
import { Avatar, loadModels, modelName } from './avatars.ts'
import { Equipment } from './equipment.ts'
import { bindLoadout } from './loadout.tsx'
import { Input } from './input.ts'
import { Net } from './net.ts'
import { Predictor } from './predict.ts'
import { Remotes } from './remotes.ts'
import { getState, setState, type FeedItem, type GameState } from './store.ts'
import type { ConnectedWallet } from '@killpot/solana/wallet'
import type { StakeRelay } from '@killpot/solana/relay'

const FEED = 5
const RETRIES = 6
/** Across, in degrees. A wide screen sees more at the sides, never less above. */
const SIGHT = 96
const STEP_METERS = 2.3
const CROSSHAIR_METERS = 35

export interface Profile { name?: string; character?: CharacterId; skin?: number }
type Setting = 'muted' | 'sensitivity' | 'thirdPerson'

export class Game {
  readonly input: Input
  readonly remotes: Remotes
  readonly self = new Predictor()
  private readonly net = new Net()
  /** Staked duels: the player's Solana wallet (Phantom), kept for a rematch. */
  private wallet: ConnectedWallet | null = null
  /** Staked duels: this browser talks to Solana for the server (the server cannot reach it). */
  private relay: { url: string; relay: StakeRelay; errorText: (e: unknown) => string } | null = null
  /** The payout this browser is sending now, and the duel it is asking a payout for. */
  private payoutSending: string | null = null
  private closing: string | null = null
  private readonly renderer: WebGLRenderer
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  private readonly look: Look

  private preview: GameState['map'] | null = null
  private me: PlayerInfo | null = null
  private readonly equipment: Equipment
  private readonly shoulder = new ShoulderCamera()
  private body: Avatar | null = null
  private readonly forward = new Vector3()
  private alive = false
  private health: number = PLAYER.health
  private tick = 0
  get roomTick(): number { return this.tick }
  private profile: Profile = {}
  /** Only kept once a wallet has entered with it. */
  private session: Hex | null = sessionStorage.getItem('killpot.session') as Hex | null
  private offered: Hex | null = null
  private tries = 0
  private retry = 0
  private effects = 0
  private walked = 0
  private jolt = 0
  private diedAt = 0
  private killer = -1
  private readonly eye = new Vector3()
  private readonly a = new Vector3()
  private readonly b = new Vector3()
  private readonly face = new Quaternion()
  private readonly turned = new Matrix4()

  private quality: Quality
  private scale = 1
  private frames = 0
  private frameTime = 0
  private slow = 0

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, look: Look, quality: Quality) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.look = look
    this.quality = quality
    this.input = new Input(renderer.domElement, () => this.changeView())
    this.equipment = new Equipment(camera, look)
    bindLoadout(renderer.domElement, this.net)
    this.remotes = new Remotes(scene, look)
    camera.rotation.order = 'YXZ'
    look.weapon.setVisible(false)
    look.setPot(0)
    look.audio.setMuted(getState().muted)
    addEventListener('resize', () => this.resize())
    this.resize()
    void loadModels(() => {
      this.remotes.refresh()
      if (this.me && isKnife(this.me.weapon)) this.equipment.show(this.me)
      if (this.body && this.me) {
        if (this.body.model !== modelName(this.me.character)) this.dropBody()
        else this.body.refreshWeapon(this.me)
      }
    }, (id, available) => {
      const s = getState()
      setState({
        weaponModels: { ...s.weaponModels, [id]: available ? 'ready' : 'missing' },
        weapon: !available && s.weapon === id ? 'gun' : s.weapon,
        knife: !available && s.knife === id ? 'pulse' : s.knife,
      })
      if (available && this.me?.weapon === id && !isKnife(id)) this.equipment.show(this.me)
    })
  }

  // ---- What the screens can ask for ----

  /** Call it from a click: that is when the browser gives the mouse and the sound. */
  start(profile: Profile = {}): void {
    this.begin(profile, getState().mode === 'duel')
  }

  /** A one-round simulation with another guest. No wallet is offered or resumed. */
  startDuel(profile: Profile = {}): void {
    this.begin(profile, true)
  }

  private begin(profile: Profile, duel: boolean): void {
    clearTimeout(this.retry)
    this.profile = { ...this.profile, ...profile }
    this.look.audio.unlock()
    if (getState().mode !== 'survival') this.input.lock()
    this.tries = 0
    this.connect('connecting', duel)
  }

  leave(): void {
    clearTimeout(this.retry)
    this.net.close()
    this.input.release()
    this.input.unlock()
    this.empty()
    setState({ status: 'idle' })
  }

  /** Back to the game after a pause. Also from a click. */
  resume(): void {
    this.look.audio.unlock()
    this.input.lock()
  }

  survivalAction(action: SurvivalCommand['action']): void {
    const { survival, me } = getState()
    const player = survival?.team.find(p => p.id === me)
    if (!survival || !player || survival.phase === 'wave') return
    if (action === 'ready') this.resume()
    if (action === 'cancel') this.input.unlock()
    this.net.send({ t: 'survival', action, run: survival.run, wave: survival.wave, revision: player.revision })
  }

  setProfile(profile: Pick<Profile, 'name' | 'skin'>): void {
    this.profile = { ...this.profile, ...profile }
    this.net.send({ t: 'profile', ...profile })
  }

  /** The player signed `enter` with their wallet. */
  entered(): void {
    if (!this.offered) return
    this.session = this.offered
    sessionStorage.setItem('killpot.session', this.offered)
    this.net.send({ t: 'entered' })
  }

  /** Staked duels, from a click: connect Phantom and ask the room for this player's stake transaction. */
  async stake(): Promise<void> {
    const stake = getState().duel?.stake
    if (getState().duel?.phase !== 'staking' || !stake) return
    setState({ staking: { ...getState().staking, busy: true, error: null, noWallet: false } })
    try {
      const { connectSolanaWallet } = await import('@killpot/solana/wallet')
      this.wallet ??= await connectSolanaWallet(stake.network)
      setState({ staking: { ...getState().staking, wallet: this.wallet.address } })
      const blockhash = await (await this.solana(stake.rpc)).relay.blockhash()
      this.net.send({ t: 'stake', wallet: this.wallet.address, blockhash })
    } catch (e) {
      const noWallet = (e as Error)?.name === 'NoWalletError'
      setState({ staking: { ...getState().staking, busy: false, noWallet, error: noWallet ? null : stakeMessage(e) } })
    }
  }

  private async solana(url: string) {
    if (this.relay?.url !== url) {
      const { stakeRelay, stakeErrorText } = await import('@killpot/solana/relay')
      this.relay = { url, relay: stakeRelay(url), errorText: stakeErrorText }
    }
    return this.relay
  }

  /** The room sent this player's stake transaction: the wallet asks the player to approve it, then this browser sends it. */
  private async signStake(tx: string): Promise<void> {
    const stake = getState().duel?.stake
    if (!this.wallet || !stake) return
    let signed: string
    try {
      signed = await this.wallet.signTransactionBase64(tx)
    } catch (e) {
      setState({ staking: { ...getState().staking, busy: false, error: stakeMessage(e) } })
      return
    }
    this.net.send({ t: 'staked', tx: signed })
    const solana = await this.solana(stake.rpc)
    try {
      await solana.relay.send(signed)
      this.net.send({ t: 'stake-sent', ok: true })
    } catch (e) {
      this.net.send({ t: 'stake-sent', ok: false, reason: solana.errorText(e) })
    }
  }

  /** The duel is over and the room waits for its payout: read the duel account for it, every few seconds until it is done. */
  private async askPayout(stake: NonNullable<DuelState['stake']>): Promise<void> {
    if (this.closing === stake.duelId) return
    this.closing = stake.duelId
    const solana = await this.solana(stake.rpc)
    while (getState().duel?.stake?.duelId === stake.duelId && getState().duel?.stake?.status === 'paying' && this.closing === stake.duelId) {
      if (!this.payoutSending) {
        try {
          const [duel, blockhash] = await Promise.all([solana.relay.account(stake.account), solana.relay.blockhash()])
          this.net.send({ t: 'stake-close', duel, blockhash })
        } catch { /* the RPC was busy: ask again */ }
      }
      await new Promise((r) => setTimeout(r, 5000))
    }
    if (this.closing === stake.duelId) this.closing = null
  }

  /** The room signed the payout: every browser sends it, and the first that lands closes the duel. */
  private async sendPayout(tx: string): Promise<void> {
    const stake = getState().duel?.stake
    if (!stake || this.payoutSending === tx) return
    this.payoutSending = tx
    try {
      const sig = await (await this.solana(stake.rpc)).relay.send(tx)
      this.net.send({ t: 'stake-paid', tx: sig })
    } catch { /* expired or already closed by another payout: the next stake-close asks again */ }
    if (this.payoutSending === tx) this.payoutSending = null
  }

  set<K extends Setting>(key: K, value: GameState[K]): void {
    localStorage.setItem(`killpot.${key}`, typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value))
    setState({ [key]: value })
    if (key === 'muted') this.look.audio.setMuted(value as boolean)
  }

  swapTouchSlot(): void {
    const s = getState()
    if (!s.touch || !this.me || this.frozen || s.status !== 'playing' || (s.duel && s.duel.phase !== 'playing')) return
    const primary = s.weaponModels[s.weapon] === 'ready' ? s.weapon : 'gun'
    this.net.send({ t: 'equip', weapon: isKnife(this.me.weapon) ? primary : s.knife })
  }

  changeView(): void {
    const s = getState()
    if (s.status === 'playing' && !this.frozen && (!s.duel || s.duel.phase === 'playing')) {
      this.set('thirdPerson', !s.thirdPerson)
    }
  }

  private dropBody(): void {
    this.body?.disposeView()
    this.body?.root.removeFromParent()
    this.body = null
    this.shoulder.reset()
    this.placeReticle()
  }

  // ---- The connection ----

  private connect(status: 'connecting' | 'lost', duel = false): void {
    setState({ status, duel: duel ? { phase: 'waiting', winner: null, reason: null } : null })
    const { name, character } = this.profile
    const room = new URLSearchParams(location.search).get('room') ?? ''
    this.net.open(
      room,
      { t: 'hello', name, character, weapon: getState().weapon, session: duel || /^(trio|survival)-/i.test(room) ? undefined : this.session ?? undefined },
      (m) => this.receive(m),
      (byRoom) => this.dropped(byRoom || duel),
      duel, getState().map,
    )
  }

  private dropped(byRoom: boolean): void {
    // The room closes a finished staked duel once its payout is out: keep the result on screen.
    if (getState().duel?.phase === 'finished') { this.input.release(); return }
    if (getState().survival) this.input.unlock()
    this.empty()
    this.input.release()
    if (byRoom) {
      this.input.unlock()
      setState({ status: 'away' })
    } else if (++this.tries > RETRIES) {
      this.input.unlock()
      setState({ status: 'error' })
    } else {
      setState({ status: 'lost' })
      this.retry = window.setTimeout(() => this.connect('lost'), Math.min(4000, 250 * 2 ** this.tries))
    }
  }

  private empty(): void {
    this.dropBody()
    this.remotes.clear()
    this.me = null
    this.preview = null
    this.look.setPot(0)
    this.alive = false
    this.look.weapon.setVisible(false)
    this.offered = null
    this.diedAt = 0
    setState({ alive: false, players: [], me: -1, onTarget: false, killedBy: null, results: null, ticket: null, duel: null, survival: null })
  }

  private dockMask = INTACT
  private syncDock(panels: number | undefined, cracked: number | undefined, tick: number, initial = false) {
    const mask = this.look.dockState(panels, cracked, tick, initial)
    if (!initial && mask === this.dockMask) return
    this.dockMask = mask
    this.self.map = drydockMap(mask)
    this.shoulder.setMap(this.self.map)
    let broken = 0
    for (let bits = INTACT ^ mask; bits; bits &= bits - 1) broken++
    setState({ broken })
  }

  private receive(m: RoomMessage): void {
    if (m.t === 'full') {
      this.leave()
      setState({ status: 'full' })
    } else if (m.t === 'welcome') {
      // On a rolling deployment an older room still speaks for the original arena.
      const map = MAPS[m.map ?? 'foundry']
      const selected = getState()
      const wrongRoom = selected.mode === 'survival' ? !m.survival || m.room !== selected.survivalRoom : !!m.survival
      if (wrongRoom || !map || map.id !== selected.map) {
        this.leave()
        setState({ status: 'away' })
        return
      }
      this.self.map = map
      this.shoulder.setMap(map)
      this.look.selectMap(map.id)
      if (map.id === 'drydock') this.syncDock(m.panels, m.cracked, m.tick, true)
      this.tries = 0
      this.remotes.clear()
      this.self.restart()
      this.tick = m.tick
      const guestOnly = !!m.duel || !!m.survival || m.room.startsWith('trio-')
      this.offered = guestOnly ? null : m.session
      for (const p of m.players) if (p.id !== m.id) this.remotes.add(p)
      this.me = m.players.find((p) => p.id === m.id)!
      this.equipment.show(this.me)
      this.look.setPot(m.survival ? m.survival.goal - m.survival.kills : m.pot)
      setState({
        pinPoints: 0, pinAction: undefined, bumpers: 0, multiball: 0, kick: false, onStar: false,
        status: 'playing', me: m.id, room: m.room, players: m.players, pot: m.pot, phase: m.phase, left: Math.ceil(m.left),
        ticket: guestOnly || m.network !== NETWORK ? null : m.ticket, duel: m.duel ?? null, survival: m.survival ?? null,
        feed: [], records: [], killedBy: null, results: null, alive: false,
      })
      if (this.me.weapon === 'gun' && this.profile.skin && !guestOnly) this.net.send({ t: 'profile', skin: this.profile.skin })
    } else if (m.t === 's' && this.me) {
      if (this.self.map.id === 'drydock') this.syncDock(m.panels, m.cracked, m.k)
      const off = m.k - this.tick
      this.tick = Math.abs(off) > 10 ? m.k : this.tick + off * 0.06
      for (const e of m.ev ?? []) this.happened(e)
      if (m.tilt && this.self.map.id === 'tilt') {
        const frame = m.tilt
        let high = 0, name = '', winner = 0
        for (const p of getState().players) {
          const score = frame.scores[p.id] ?? 0
          if (score > high || (score === high && p.id < winner)) {
            high = score
            winner = p.id
            name = p.name
          }
        }
        this.look.pinball(m.k, frame, high ? name + '   ' + high + ' PTS' : '', this.me.id)
        setState({ pinPoints: frame.scores[this.me.id] ?? 0, bumpers: BUMPERS.filter((_, i) => frame.lights & (1 << i)).length,
          multiball: frame.remaining, pinAction: frame.tag === this.me.id ? frame.source : undefined, kick: frame.tag === this.me.id })
      }
      this.remotes.push(m.k, m.p)
      const mine = m.p.find((p) => p[0] === this.me?.id)
      if (this.alive && mine && mine[6] & FLAG.alive) {
        this.self.correct(m.a, m.y, this.frozen, !!(mine[6] & FLAG.crouched))
        this.health = m.y[10]
      }
      setState({ left: Math.ceil(m.l), health: this.alive ? this.health : 0 })
    }
  }

  private get frozen(): boolean {
    const s = getState()
    return !this.alive || s.phase === 'break' || (!!s.survival && s.survival.phase !== 'wave')
  }

  private happened(e: RoomEvent): void {
    const { look } = this
    const s = getState()
    const me = this.me!
    if (e.e === 'survival') {
      if (e.state.phase !== 'wave' && s.survival?.phase === 'wave') {
        this.input.release()
        this.input.unlock()
      }
      const retry = e.state.run !== s.survival?.run
      look.setPot(e.state.goal - e.state.kills)
      setState({ survival: e.state, ...(retry ? { feed: [], plusOne: null } : {}) })
      return
    }
    if (e.e === 'impact') {
      const target = s.players.find(p => p.id === e.target)
      if (target) look.fx.confirmedHit(e, target.character)
      return
    }
    if (e.e === 'shot') {
      if (e.by === me.id) return
      const r = this.remotes.all.get(e.by)
      const from = r?.avatar ? r.avatar.muzzle(this.a) : this.a.set(...e.from)
      r?.avatar?.fire()
      if (isKnife(r?.info.weapon)) return look.audio.play('swing', from)
      look.fx.shot(from, this.b.set(...e.to), false)
      look.audio.play('shot', from)
      if (e.n) this.impact(this.b, e.n)
    } else if (e.e === 'hit') {
      if (!e.killed) look.audio.play('hit')
      setState({ hit: { id: ++this.effects, head: e.head, killed: e.killed } })
    } else if (e.e === 'hurt') {
      const from = Math.atan2(this.self.state.x - e.from[0], this.self.state.z - e.from[2])
      this.health = e.health
      this.jolt = Math.min(1, this.jolt + e.damage / 40)
      setState({ health: e.health, hurt: [...s.hurt.slice(-3), { id: ++this.effects, angle: this.input.yaw - from }] })
    } else if (e.e === 'kill') this.killed(e)
    else if (e.e === 'spawn') {
      if (e.id === me.id) this.spawned(e)
      else this.remotes.spawned(e.id)
    } else if (e.e === 'join') {
      if (e.player.id !== me.id) this.remotes.add(e.player)
      if (!s.survival) look.setPot(e.pot)
      setState({ pot: e.pot, players: [...s.players.filter((p) => p.id !== e.player.id), e.player] })
    } else if (e.e === 'leave') {
      this.remotes.remove(e.id)
      if (!s.survival) look.setPot(e.pot)
      setState({ pot: e.pot, players: s.players.filter((p) => p.id !== e.id) })
    } else if (e.e === 'player') {
      if (e.player.id === me.id) {
        this.me = e.player
        this.self.state.weapon = e.player.weapon ?? 'gun'
        this.equipment.show(e.player)
        this.body?.refreshWeapon(e.player)
      } else this.remotes.add(e.player)
      setState({ players: s.players.map((p) => (p.id === e.player.id ? e.player : p)) })
    } else if (e.e === 'tx') {
      const key = `${e.matchId}/${e.index}`
      const write = (f: FeedItem) => (f.key === key ? { ...f, hash: e.hash } : f)
      setState({ feed: s.feed.map(write), records: s.records.map(write), killedBy: s.killedBy && write(s.killedBy) })
    } else if (e.e === 'duel') {
      const seat = e.duel.stake?.seats.find((x) => x.id === me.id)
      const busy = seat?.status === 'signing' || seat?.status === 'sending'
      setState({ duel: e.duel, ...(e.duel.stake && { staking: { ...s.staking, busy, error: seat?.status === 'failed' ? s.staking.error : null } }) })
      // A staked duel stays connected after the end, until its payout (and KUB record) is known.
      if (e.duel.phase === 'finished' && e.duel.stake && s.phase === 'break' && payoutKnown(e.duel.stake)) this.net.close()
      if (e.duel.stake?.status === 'paying') void this.askPayout(e.duel.stake)
    } else if (e.e === 'stake-tx') {
      void this.signStake(e.tx)
    } else if (e.e === 'stake-payout') {
      void this.sendPayout(e.tx)
    } else if (e.e === 'stake-error') {
      setState({ staking: { ...s.staking, busy: false, error: e.reason } })
    } else if (e.e === 'start') {
      look.setPot(e.pot)
      setState({ phase: 'play', pot: e.pot, results: null, records: [], feed: [], killedBy: null })
      this.input.lock()
    } else if (e.e === 'end') {
      this.dropBody()
      this.input.release()
      this.input.unlock()
      if (s.duel) {
        // Keep the one-round result visible until the user leaves it.
        if (!s.duel.stake || payoutKnown(s.duel.stake)) this.net.close()
        this.look.weapon.setVisible(false)
      }
      setState({ phase: 'break', results: e.results, killedBy: null, onTarget: false })
    }
  }

  private killed(e: Extract<RoomEvent, { e: 'kill' }>): void {
    const s = getState()
    const { look } = this
    const players = s.players.map((p) => {
      if (p.id === e.killer) return { ...p, kills: p.kills + 1, chips: p.chips + e.moved }
      if (p.id === e.victim) return { ...p, deaths: p.deaths + 1, chips: p.chips - e.moved }
      return p
    })
    const killer = players.find((p) => p.id === e.killer)
    const victim = players.find((p) => p.id === e.victim)
    if (!s.survival) look.setPot(e.pot)
    setState({ players, pot: e.pot })
    if (killer && victim) {
      const mine = e.killer === s.me || e.victim === s.me
      const item: FeedItem = { key: `${e.matchId}/${e.index}`, killer, victim, head: e.head, mine, onChain: e.onChain, hash: null }
      setState({ feed: [item, ...s.feed].slice(0, FEED), records: mine && e.onChain ? [item, ...s.records] : s.records })
      if (e.victim === s.me) setState({ killedBy: item })
      if (!s.survival && e.killer === s.me) setState({ plusOne: { id: ++this.effects, name: victim.name } })
    }
    if (e.killer === s.me) look.audio.play('kill')
    if (e.victim === s.me) this.died(e.killer)
    else this.remotes.die(e.victim)
  }

  private spawned(e: Extract<RoomEvent, { e: 'spawn' }>): void {
    this.input.release()
    this.dropBody()
    this.alive = true
    const { character, weapon } = this.me!
    this.health = profileFor(character).health
    this.self.place(e.x, e.y, e.z, character, weapon)
    this.input.yaw = e.yaw
    this.input.pitch = 0
    this.jolt = 0
    this.look.weapon.setVisible(true)
    const { ammo } = this.self.state
    this.look.weapon.setAmmo(ammo)
    setState({ alive: true, crouched: false, health: this.health, ammo, reloading: false, killedBy: null, hurt: [], respawn: 0 })
  }

  /** Give the effect its own body so a respawn cannot reuse a dissolving model. */
  private died(killer: number): void {
    this.input.zoom.release()
    this.alive = false
    this.input.release()
    this.dropBody()
    this.killer = killer
    this.diedAt = performance.now()
    const body = new Avatar(this.me!)
    const { x, y, z } = this.self.at
    this.scene.add(body.root)
    body.update(0, x, y, z, this.input.yaw, 0, 0, this.self.state.crouched)
    this.look.weapon.setVisible(false)
    this.look.audio.play('death')
    void this.look.fx.dissolve(body.root, body.color).catch(() => {}).finally(() => body.root.removeFromParent())
    setState({ alive: false, crouched: false, health: 0, respawn: MATCH.respawn, onTarget: false })
  }

  // ---- Every frame ----

  frame(dt: number): void {
    const s = getState()
    if (!this.me && this.preview !== s.map) {
      this.look.selectMap(s.map)
      this.preview = s.map
    }
    const canZoom = !this.frozen && s.status === 'playing' && !s.touch
      && (!s.duel || s.duel.phase === 'playing') && this.input.locked && document.hasFocus() && !document.hidden
    this.input.zoom.update(this.camera, dt, canZoom)
    if (this.me && s.duel?.phase !== 'finished') {
      this.tick += dt * TICK_RATE
      const view = this.tick - NET.blendSeconds * TICK_RATE
      this.self.advance(dt, () => this.input.command(), this.frozen, (r) => this.stepped(r))
      const out = this.self.take()
      if (out) this.net.send({ t: 'i', v: Math.round(view * 100) / 100, ...out })
      this.remotes.update(dt, view, this.camera.position)
      if (s.survival && s.survival.phase !== 'wave') {
        this.look.weapon.setVisible(false)
        if (this.body) this.body.root.visible = false
      } else if (s.survival && !this.alive) {
        this.spectate(dt)
      } else if (this.alive) {
        this.equipment.update(dt, this.self.state.cooldown)
        this.walk(dt)
      } else if (this.diedAt) this.lie(dt)
      const p = this.self.state
      if (this.alive) {
        if (p.ammo !== s.ammo) this.look.weapon.setAmmo(p.ammo)
        setState({ onStar: s.map === 'tilt' && onStar(p), crouched: p.crouched, ammo: p.ammo, reloading: p.reload > 0 })
      } else if (s.phase === 'play') {
        setState({ respawn: Math.max(0, Math.ceil(MATCH.respawn - (performance.now() - this.diedAt) / 1000)) })
      }
    } else this.tour(dt)
    this.look.update(dt)
    this.look.render()
    this.measure(dt)
  }

  private stepped(r: StepResult): void {
    if (r.boosted) this.look.audio.play('spring')
    if (r.warped) {
      this.look.audio.play('warp')
      this.shoulder.reset()
    }
    if (r.reloadStarted) {
      this.look.weapon.reload(this.self.state.reload)
      this.look.audio.play('reload')
    }
    if (!r.fired) return
    if (isKnife(this.self.state.weapon)) {
      this.equipment.swing()
      this.look.audio.play('swing')
      return
    }
    if (this.body?.root.visible) this.body.fire()
    // Only what is seen and heard. The room decides who was hit.
    const { x, y, z } = this.self.state
    const [dx, dy, dz] = shotDirection(this.self.state)
    const top = y + eyeHeight(this.self.state.crouched)
    const { range } = WEAPONS[this.self.state.weapon]
    const wall = raycast(x, top, z, dx, dy, dz, range, this.self.map)
    const reach = wall?.distance ?? range
    const rival = this.remotes.hit(x, top, z, dx, dy, dz, reach, !!getState().survival)
    const far = rival?.distance ?? reach
    this.b.set(x + dx * far, top + dy * far, z + dz * far)
    this.look.weapon.fire()
    this.look.fx.shot(this.eye, this.b, true)
    this.look.audio.play('shot')
    if (wall && !rival) this.impact(this.b, [wall.nx, wall.ny, wall.nz])
  }

  private impact(at: Vector3, n: [number, number, number]): void {
    // Breakable faces have their own cracks and particles. Fixed decals would float.
    if (this.self.map.id === 'drydock' && PANELS.some(({min, max}) =>
      at.x >= min[0] - 0.01 && at.x <= max[0] + 0.01 &&
      at.y >= min[1] - 0.01 && at.y <= max[1] + 0.01 &&
      at.z >= min[2] - 0.01 && at.z <= max[2] + 0.01)) return
    this.look.fx.impact(at, this.a.set(...n))
    this.look.audio.play('impact', at)
  }

  private sightElement: HTMLElement | null = null

  private placeReticle(): void {
    if (!this.sightElement?.isConnected) this.sightElement = document.querySelector('.cross')
    if (!this.sightElement) return
    const { x, y } = this.shoulder.reticle
    this.sightElement.style.translate = x || y ? Math.round(x * innerWidth / 2) + 'px ' + Math.round(-y * innerHeight / 2) + 'px' : ''
  }

  private walk(dt: number): void {
    const { at, state } = this.self
    const speed = Math.hypot(state.vx, state.vz)
    this.jolt *= Math.exp(-dt * 9)
    this.eye.set(at.x, at.y + eyeHeight(state.crouched), at.z)
    this.camera.position.copy(this.eye)
    this.camera.rotation.set(this.input.pitch + this.jolt * 0.02, this.input.yaw, this.jolt * 0.035)
    const third = getState().thirdPerson && !this.frozen
    const depth = this.updateCrosshair(third)
    const outside = third && this.shoulder.place(this.camera, this.eye, this.forward, depth, dt)
    if (outside) {
      if (!this.body) {
        this.body = new Avatar(this.me!)
        this.scene.add(this.body.root)
      }
      this.body.root.visible = this.shoulder.opacity > 0
      this.body.setOpacity(this.shoulder.opacity)
      this.body.update(dt, at.x, at.y, at.z, this.input.yaw, this.input.pitch, speed, state.crouched, this.equipment.gesture, state.ground)
    } else if (this.body) {
      this.body.root.visible = false
    }
    if (!third) this.shoulder.reset()
    this.placeReticle()
    const foreground = third ? this.shoulder.foreground : 1
    this.look.weapon.setVisible(foreground > 0 && !this.frozen, foreground)
    this.camera.updateMatrixWorld()
    this.look.weapon.setMove(state.ground ? speed : 0)
    if (state.ground) this.walked += speed * dt
    if (this.walked > STEP_METERS) {
      this.walked = 0
      this.look.audio.play('step')
    }
  }

  /** Stay with a living teammate until the next wave. */
  private spectate(dt: number): void {
    for (const r of this.remotes.all.values()) {
      if (!r.alive || r.info.bot) continue
      const [dx, , dz] = direction(r.yaw, 0)
      const top = r.y + eyeHeight(r.crouched)
      const wall = raycast(r.x, top, r.z, -dx, 0.32, -dz, 3, this.self.map)
      const back = Math.max(0, (wall?.distance ?? 3) - 0.25)
      this.a.set(r.x - dx * back, top + back * 0.32, r.z - dz * back)
      this.camera.position.lerp(this.a, 1 - Math.exp(-dt * 12))
      this.camera.lookAt(r.x + dx * 6, top, r.z + dz * 6)
      return
    }
  }

  /** Dead: the camera backs off and turns to whoever did it. */
  private lie(dt: number): void {
    const [dx, , dz] = direction(this.input.yaw, 0)
    const wall = raycast(this.eye.x, this.eye.y, this.eye.z, -dx, 0.25, -dz, 2.6, this.self.map)
    const back = Math.max(0, (wall?.distance ?? 2.6) - 0.3)
    this.a.set(this.eye.x - dx * back, this.eye.y + 0.25 * back, this.eye.z - dz * back)
    this.camera.position.lerp(this.a, 1 - Math.exp(-dt * 5))
    const r = this.remotes.all.get(this.killer)
    if (r?.alive) {
      this.turned.lookAt(this.camera.position, this.b.set(r.x, r.y + 1.2, r.z), this.camera.up)
      this.camera.quaternion.slerp(this.face.setFromRotationMatrix(this.turned), 1 - Math.exp(-dt * 4))
    }
  }

  /** On the start screen the camera goes around the pot. */
  private tour(dt: number): void {
    this.tick += dt
    const angle = this.tick * 0.06
    this.camera.position.set(Math.cos(angle) * 9, 4.6, Math.sin(angle) * 6)
    this.camera.lookAt(0, 1.8, 0)
  }

  /** Visual feedback only. A target never changes the player's input. */
  private updateCrosshair(third: boolean): number {
    if (this.frozen) return CROSSHAIR_METERS
    const [dx, dy, dz] = direction(this.input.yaw, this.input.pitch)
    this.forward.set(dx, dy, dz)
    const { x, y, z } = this.eye
    const rival = this.remotes.hit(x, y, z, dx, dy, dz, CROSSHAIR_METERS, !!getState().survival)
    const inRange = rival && rival.distance <= WEAPONS[this.self.state.weapon].range
    const wall = rival || third ? raycast(x, y, z, dx, dy, dz, rival?.distance ?? CROSSHAIR_METERS, this.self.map) : null
    setState({ onTarget: !!inRange && !wall })
    return wall?.distance ?? rival?.distance ?? CROSSHAIR_METERS
  }

  // ---- The screen ----

  private resize(): void {
    this.input.zoom.release()
    const [w, h] = [innerWidth, innerHeight]
    const half = Math.tan(MathUtils.degToRad(SIGHT / 2))
    this.camera.fov = MathUtils.clamp(2 * MathUtils.radToDeg(Math.atan(half / (w / h))), 50, 80)
    this.look.resize(w, h)
    if (this.scale < 1) {
      this.renderer.setPixelRatio(this.renderer.getPixelRatio() * this.scale)
      this.renderer.setSize(w, h, false)
    }
  }

  /** Under 30 frames per second for four seconds, it drops one level. It never goes back up, to not flicker. */
  private measure(dt: number): void {
    this.frames++
    this.frameTime += dt
    if (this.frameTime < 1) return
    const fps = this.frames / this.frameTime
    this.frames = this.frameTime = 0
    setState({ fps: Math.round(fps), ping: Math.round(this.net.ping) })
    this.slow = fps < 30 && document.visibilityState === 'visible' ? this.slow + 1 : 0
    if (this.slow < 4) return
    this.slow = 0
    if (this.quality === 'high') {
      this.quality = 'mobile'
      this.look.setQuality('mobile')
    } else if (this.scale > 0.5) this.scale -= 0.2
    this.resize()
  }
}

/** The payout is final once it is paid or refunded and the KUB record is in (or failed, or there is nothing to record). */
function payoutKnown(stake: NonNullable<DuelState['stake']>): boolean {
  if (stake.status === 'failed') return true
  if (stake.status !== 'paid' && stake.status !== 'refunded') return false
  return !!stake.kubTx || !stake.payoutTx || !ADDRESSES[NETWORK].solanaLedger
}

function stakeMessage(e: unknown): string {
  const m = `${(e as Error)?.name ?? ''} ${(e as Error)?.message ?? e}`
  if ((e as { code?: number })?.code === 4001 || /reject|cancel|denied|declined/i.test(m)) return TEXT.duel.stakeCancelled
  return TEXT.duel.stakeFailed
}
