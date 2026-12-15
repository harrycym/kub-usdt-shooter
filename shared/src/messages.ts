// Everything that travels between the client and the room, as JSON over one WebSocket.
import type { Address, Hash, Hex, NetworkName } from './chain.ts'
import type { CharacterId, WeaponId } from './settings.ts'
import type { MapId } from './arena.ts'
import type { HitZone } from './physics.ts'
import type { SurvivalCommand, SurvivalState } from './survival.ts'

// ---- Client to room ----

export type ClientMessage =
  | SurvivalCommand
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
  | { t: 'equip'; weapon: WeaponId }
  /** The player signed `enter` with their ticket, so the server should look up their wallet. */
  | { t: 'entered' }
  | { t: 'ping'; c: number }
  // Staked duels only. The server never reaches Solana: the browser fetches what it needs and sends
  // the transactions the server signed, through the public RPC in `DuelStake.rpc`.
  /** The player's Solana wallet address (base58) and a recent blockhash. The room answers with `stake-tx`. */
  | { t: 'stake'; wallet: string; blockhash: string }
  /** The `stake-tx` transaction after the player's wallet signed it (base64). The browser sends it next. */
  | { t: 'staked'; tx: string }
  /** Whether the signed stake landed on Solana. */
  | { t: 'stake-sent'; ok: boolean; reason?: string }
  /** While the stake is `paying`: the duel account as read now (base64, null if gone) and a recent blockhash. */
  | { t: 'stake-close'; duel: string | null; blockhash: string }
  /** The `stake-payout` transaction landed (its signature). */
  | { t: 'stake-paid'; tx: string }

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
export const FLAG = { alive: 1, running: 2, protected: 4, reloading: 8, ground: 16, crouched: 32 } as const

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

/** One seat of a staked duel. `wallet` is the player's Solana address (base58). */
export interface StakeSeat {
  id: number
  wallet: string | null
  status: 'waiting' | 'signing' | 'sending' | 'in' | 'failed'
  /** The Solana transaction that put this stake in the escrow. */
  tx: string | null
}

/**
 * Real stakes held by the Killpot escrow program on Solana. Only when the server has Solana settings;
 * otherwise the duel uses the simulated `funds` as before. The program can only pay one of the two
 * players or refund both, and anyone can refund once the deadline has passed.
 */
export interface DuelStake {
  network: 'devnet' | 'mainnet'
  /** Per player, for display: "0.10". */
  amount: string
  token: 'USDT'
  /** The public Solana RPC the browsers use. */
  rpc: string
  /** The duel's account in the escrow program (base58), for the browsers to read. */
  account: string
  /** The duel's id in the escrow program and on the KUB ledger. */
  duelId: Hex
  seats: StakeSeat[]
  status: 'collecting' | 'locked' | 'paying' | 'paid' | 'refunded' | 'failed'
  /** The Solana transaction that paid the winner or refunded the stakes. */
  payoutTx?: string
  /** The KUB record of the result. */
  kubTx?: Hash
}

/** A two-player duel: simulated funds, or real stakes on Solana when the server is set up for it. */
export interface DuelState {
  /** `staking`: both players are in and each signs their stake; the match starts when both are in the escrow. */
  phase: 'waiting' | 'staking' | 'playing' | 'finished'
  winner: number | null
  /** `unstaked`: the stakes were not both in before the staking clock ran out. */
  reason: 'score' | 'time' | 'disconnect' | 'timeout' | 'unstaked' | null
  /** No stake until both guests have joined. */
  funds?: DuelFunds
  stake?: DuelStake
}

export type RoomEvent =
  | { e: 'survival'; state: SurvivalState }
  | { e: 'duel'; duel: DuelState }
  /** Only for one player: the stake transaction to sign in their Solana wallet (base64, the server already signed it). */
  | { e: 'stake-tx'; tx: string }
  /** Only for one player: why their stake did not go through. They can press Stake again. */
  | { e: 'stake-error'; reason: string }
  /** The payout or refund, signed by the server (base64). Every browser sends it; the same signature lands once. */
  | { e: 'stake-payout'; tx: string }
  /** hit is the id of who it hit, or -1. nx, ny, nz is the surface. */
  | { e: 'shot'; by: number; from: [number, number, number]; to: [number, number, number]; hit: number; n?: [number, number, number] }
  /** Broadcast once after the room awards damage. A shot alone does not confirm damage. */
  | { e: 'impact'; by: number; target: number; at: [number, number, number]; zone: HitZone }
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
  | { e: 'start'; matchId: Hex; seconds: number; pot: number }
  | { e: 'end'; matchId: Hex; results: Result[]; seconds: number }

/** Transient table events use the same room clock as the ball positions. */
export type TiltEffect =
  | ['magnet', pad: number, ball: number]
  | ['star', x: number, z: number]
  | ['warp']
  | ['kick', x: number, z: number]
  | ['bumper', index: number, points: number, owner: number]
  | ['multi']

export interface TiltFrame {
  effects?: TiltEffect[]
  recharge?: number[]
  source?: 'magnet' | 'star'
  /** Round-only pinball points, by seat. Unrelated to chips and match placement. */
  scores: Record<number, number>
  balls: [number, number][]
  lights: number
  remaining: number
  flips: number
  chime: number
  tag: number
}

/** How many people may watch one room. More than this get `full`. */
export const MAX_VIEWERS = 50
/** Viewers get one snapshot every this many room steps (10 per second), players get every step. */
export const VIEW_EVERY = 3

/** A live duel someone can watch, for the list on the watch screen (`/api/duels`). */
export interface LiveDuel {
  room: string
  map: MapId
  phase: DuelState['phase']
  players: { name: string; color: number; kills: number }[]
  viewers: number
  /** Per player, when the duel has real stakes. */
  stake?: string
}

/** Only for viewers. They send nothing but `ping`, and never count as players. */
export type WatchMessage =
  | {
      t: 'watch'
      room: string
      map: MapId
      tick: number
      players: PlayerInfo[]
      /** Health per player, same order as `players`. */
      health: number[]
      pot: number
      phase: 'play' | 'break'
      matchId: Hex
      left: number
      duel?: DuelState
      viewers: number
      /** Drydock: which wall panels are down and which are cracked, as on the players' welcome. */
      panels?: number
      cracked?: number
    }
  /**
   * The watch snapshot. `h` is the health per pose, same order as `p`. `ev` are the shared events since the last
   * snapshot, each with the step it happened on, so the screen plays it when it draws that step.
   */
  | { t: 'w'; k: number; l: number; p: Pose[]; h: number[]; n: number; ev?: [number, RoomEvent][]; tilt?: TiltFrame; panels?: number; cracked?: number }
  /** Nothing is being played in that room right now. */
  | { t: 'quiet' }
  | { t: 'full' }
  | { t: 'pong'; c: number }

export type RoomMessage =
  | {
      t: 'welcome'
      map: MapId
      panels?: number
      cracked?: number
      duel?: DuelState
      survival?: SurvivalState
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
  | { t: 's'; panels?: number; cracked?: number; tilt?: TiltFrame; k: number; a: number; y: OwnState; p: Pose[]; l: number; ev?: RoomEvent[] }
  | { t: 'pong'; c: number }
  | { t: 'full' }
