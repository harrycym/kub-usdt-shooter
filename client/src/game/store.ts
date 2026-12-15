// What the screens can know about the game. The game writes it, React reads it and nothing else is shared.
import { useSyncExternalStore } from 'react'
import { mapId, type MapId, GUN, PLAYER, weaponId, type DuelState, type Hash, type Hex, type PlayerInfo, type Result, type SurvivalState, type WeaponId } from '@killpot/shared'

export interface FeedItem {
  /** matchId and index, so it never repeats. */
  key: string
  killer: PlayerInfo
  victim: PlayerInfo
  head: boolean
  /** I am in it. */
  mine: boolean
  /** It goes to the chain. The hash arrives some seconds later, or never. */
  onChain: boolean
  hash: Hash | null
}

export type GameMode = 'arena' | 'duel' | 'trio' | 'survival'

export interface GameState {
  /** The selection survives a trip to the arena and back to the lobby. */
  map: MapId
  broken: number
  bumpers: number
  multiball: number
  kick: boolean
  pinAction?: 'magnet' | 'star'
  onStar: boolean
  pinPoints: number
  mode: GameMode
  weapon: ReturnType<typeof weaponId>
  knife: 'pulse' | 'blade'
  previewKnife: boolean
  weaponModels: Partial<Record<WeaponId, 'ready' | 'missing'>>
  trioRoom: string
  survivalRoom: string
  survival: SurvivalState | null
  /** idle: start screen. lost: the connection dropped and it is coming back. away: the room freed the seat. */
  status: 'loading' | 'idle' | 'connecting' | 'playing' | 'lost' | 'away' | 'error' | 'full'
  phase: 'play' | 'break'
  duel: DuelState | null
  /** Whole seconds left of the match or of the break. */
  left: number
  room: string
  me: number
  players: PlayerInfo[]
  pot: number
  health: number
  ammo: number
  reloading: boolean
  alive: boolean
  /** Whole seconds until respawn. */
  respawn: number
  /** The last kills, newest first. */
  feed: FeedItem[]
  /** Every kill of this match with me in it that goes to the chain, newest first. */
  records: FeedItem[]
  killedBy: FeedItem | null
  /** The three of them change `id` every time, to start their animation again. */
  hit: { id: number; head: boolean; killed: boolean } | null
  plusOne: { id: number; name: string } | null
  hurt: { id: number; angle: number }[]
  results: Result[] | null
  /** What the player signs to enter with their wallet. */
  ticket: Hex | null
  /** The mouse belongs to the game. */
  locked: boolean
  touch: boolean
  onTarget: boolean
  crouched: boolean
  thirdPerson: boolean
  muted: boolean
  sensitivity: number
  fps: number
  ping: number
  /** Real 1v1 stakes on Solana, from /api/health. null: the duel is simulated. */
  stakes: { network: 'devnet' | 'mainnet'; amount: string } | null
  /** The player's side of staking: waiting on the wallet, the last error, the connected wallet. */
  staking: { busy: boolean; error: string | null; noWallet: boolean; wallet: string | null }
}

const requested = new URLSearchParams(location.search).get('room') ?? ''
const trioRoom = /^trio-/i.test(requested) ? requested.toLowerCase() : ''
const survivalRoom = /^survival-/i.test(requested) ? requested.toLowerCase() : ''
const initial: GameState = {
  broken: 0, pinPoints: 0, bumpers: 0, multiball: 0, kick: false, onStar: false,
  map: mapId(new URLSearchParams(location.search).get('map')),
  mode: survivalRoom ? 'survival' : trioRoom ? 'trio' : 'arena', trioRoom, survivalRoom, survival: null,
  weapon: weaponId(localStorage.getItem('killpot.weapon')),
  knife: localStorage.getItem('killpot.knife') === 'blade' ? 'blade' : 'pulse',
  previewKnife: false, weaponModels: { gun: 'ready', pulse: 'ready' },
  status: 'loading', phase: 'play', duel: null, left: 0, room: '', me: -1, players: [], pot: 0,
  health: PLAYER.health, ammo: GUN.magazine, reloading: false, alive: false, respawn: 0,
  feed: [], records: [], killedBy: null, hit: null, plusOne: null, hurt: [], results: null, ticket: null,
  locked: false, touch: matchMedia('(pointer: coarse)').matches, onTarget: false,
  crouched: false, thirdPerson: localStorage.getItem('killpot.thirdPerson') === 'on',
  muted: localStorage.getItem('killpot.muted') === 'on',
  sensitivity: Number(localStorage.getItem('killpot.sensitivity')) || 1,
  fps: 0, ping: 0,
  stakes: null, staking: { busy: false, error: null, noWallet: false, wallet: null },
}

let state = initial
const listeners = new Set<() => void>()

export const getState = (): GameState => state

export function setState(patch: Partial<GameState>): void {
  const keys = Object.keys(patch) as (keyof GameState)[]
  if (keys.every((k) => Object.is(state[k], patch[k]))) return
  state = { ...state, ...patch }
  for (const f of listeners) f()
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

/** Reads one piece of the state. `pick` must return something stored, not a new object. */
export function useGame<T>(pick: (s: GameState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state))
}
