// Everything that travels between the client and the room, as JSON over one WebSocket.
import type { Address, Hash, Hex, NetworkName } from './chain.ts'
import type { CharacterId, WeaponId } from './settings.ts'

// ---- Client to room ----

export type ClientMessage =
  | {
      t: 'hello'
      name?: string
      character?: CharacterId
      weapon?: WeaponId
      /** The secret from an earlier welcome. With it, a player who reconnects keeps their wallet. */
      session?: Hex
    }
  | {
      t: 'i'
      /** Optional client clock sample, echoed without sending a separate ping request. */
      ping?: number
      /** Number of the first step in `c`. */
      s: number
      /** Room step the player was looking at, with decimals. The server goes back to it to judge shots. */
      v: number
      /** Steps since the last message: keys, right, forward, yaw, pitch. */
      c: [number, number, number, number, number][]
    }
  | { t: 'profile'; name?: string; character?: CharacterId; skin?: number }
  /** The player signed `enter` with their ticket, so the server should look up their wallet. */
  | { t: 'entered' }
  | { t: 'ping'; c: number }

// ---- Room to client ----

export interface PlayerInfo {
  id: number
  name: string
  bot: boolean
  character: CharacterId
  /** Index in COLORS. */
  color: number
  /** Older clients and bots default to Arc. */
  weapon?: WeaponId
  /** 0 is the stock finish. Other values are verified ids in SKINS. */
  skin: number
  address: Address | null
  chips: number
  kills: number
  deaths: number
}

/** id, x, y, z, yaw, pitch, flags. */
export type Pose = [number, number, number, number, number, number, number]
export const FLAG = { alive: 1, running: 2, protected: 4, reloading: 8, ground: 16 } as const

/** The player's own state at full precision, to correct the prediction. */
export type OwnState = [
  x: number, y: number, z: number, vx: number, vy: number, vz: number, ground: 0 | 1,
  cooldown: number, ammo: number, reload: number, health: number,
]

export interface Result { id: number; name: string; bot: boolean; kills: number; deaths: number; chips: number; change: number }

/** Whole simulated units. Balances are indexed by the room's numeric player IDs. */
export interface DuelFunds {
  simulated: true
  status: 'locked' | 'paid' | 'refunded'
  pot: number
  balances: Record<number, number>
}

/** A separate two-player simulation. No wallet or chain state is involved. */
export interface DuelState {
  phase: 'waiting' | 'playing' | 'finished'
  winner: number | null
  reason: 'score' | 'time' | 'disconnect' | 'timeout' | null
  /** No stake until both guests have joined. */
  funds?: DuelFunds
}

export type RoomEvent =
  | { e: 'duel'; duel: DuelState }
  /** hit is the id of who it hit, or -1. nx, ny, nz is the surface. */
  | { e: 'shot'; by: number; from: [number, number, number]; to: [number, number, number]; hit: number; n?: [number, number, number] }
  /** Only for who shot. */
  | { e: 'hit'; target: number; damage: number; head: boolean; killed: boolean }
  /** Only for who was hit. from is where the shot came from. */
  | { e: 'hurt'; by: number; damage: number; health: number; from: [number, number, number] }
  | { e: 'kill'; index: number; matchId: Hex; killer: number; victim: number; head: boolean; pot: number; moved: 0 | 1; onChain: boolean }
  | { e: 'spawn'; id: number; x: number; y: number; z: number; yaw: number }
  | { e: 'join'; player: PlayerInfo; pot: number }
  | { e: 'leave'; id: number; pot: number }
  | { e: 'player'; player: PlayerInfo }
  /** A kill is on chain. */
  | { e: 'tx'; matchId: Hex; index: number; hash: Hash }
  | { e: 'start'; matchId: Hex; seconds: number }
  | { e: 'end'; matchId: Hex; results: Result[]; seconds: number }

export type RoomMessage =
  | {
      t: 'welcome'
      duel?: DuelState
      id: number
      room: string
      /** Secret. Never shown and never sent to the chain. */
      session: Hex
      /** What the player signs with `enter`. Public once used. */
      ticket: Hex
      network: NetworkName
      tick: number
      players: PlayerInfo[]
      pot: number
      phase: 'play' | 'break'
      matchId: Hex
      /** Seconds left of the phase. */
      left: number
    }
  | { t: 's'; k: number; a: number; y: OwnState; p: Pose[]; l: number; ev?: RoomEvent[] }
  | { t: 'pong'; c: number }
  | { t: 'full' }
