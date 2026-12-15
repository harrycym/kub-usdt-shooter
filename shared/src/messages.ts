// Everything that travels between the client and the room, as JSON over one WebSocket.
import type { Address, Hash, Hex, NetworkName } from './chain.ts'
import type { CharacterId, WeaponId } from './settings.ts'
import type { MapId } from './arena.ts'
import type { HitZone } from './physics.ts'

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
  | { t: 'equip'; weapon: WeaponId }
  /** The player signed `enter` with their ticket, so the server should look up their wallet. */
  | { t: 'entered' }
  | { t: 'ping'; c: number }
  /** Staked duels only: the player's Solana wallet address (base58), or their KUB box address (0x) for KUB stakes.
   *  Solana also needs a recent blockhash. The room answers with `stake-tx`. */
  | { t: 'stake'; wallet: string; blockhash?: string }
  /** Staked duels only: the `stake-tx` after signing. Solana: the transaction signed by the wallet (base64).
   *  KUB: the session key's signature of the prepared call (0x hex). */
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

/** One seat of a staked duel. `wallet` is the player's Solana address (base58), or their KUB box address (0x). */
export interface StakeSeat {
  id: number
  wallet: string | null
  status: 'waiting' | 'signing' | 'sending' | 'in' | 'failed'
  /** The transaction that put this stake in the escrow (Solana) or in the duel pot (KUB). */
  tx: string | null
}

/** Where KUB stakes live: the player's deposit box (PlayVault + PlayBox) and the duel pot. Sent by the server. */
export interface KubStakeInfo {
  chainId: number
  /** A public RPC the browser reads the box from. */
  rpc: string
  explorer: string
  vault: Address
  pot: Address
  usdt: Address
}

/**
 * Real stakes. 'solana': held by the Killpot escrow program on Solana. 'kub': taken from each player's deposit
 * box on KUB and held by the KillpotDuelPot contract. Only when the server has the settings for one of them;
 * otherwise the duel uses the simulated `funds` as before. Either can only pay one of the two players or refund
 * both, and anyone can refund once the deadline has passed.
 */
export interface DuelStake {
  chain: 'solana' | 'kub'
  network: 'devnet' | 'testnet' | 'mainnet'
  /** chain 'kub' only. */
  kub?: KubStakeInfo
  /** Per player, for display: "0.10". */
  amount: string
  token: 'USDT'
  /** The public Solana RPC the browsers use. */
  rpc?: string
  /** The duel's account in the escrow program (base58), for the browsers to read. */
  account?: string
  /** The duel's id in the escrow program (and on the KUB ledger), or in the KUB duel pot. */
  duelId: Hex
  seats: StakeSeat[]
  status: 'collecting' | 'locked' | 'paying' | 'paid' | 'refunded' | 'failed'
  /** The transaction that paid the winner or refunded the stakes (Solana, or KUB for chain 'kub'). */
  payoutTx?: string
  /** Solana stakes only: the KUB record of the result. */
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
  | { e: 'duel'; duel: DuelState }
  /** Only for one player: what to sign. Solana: the stake transaction (base64, the server already signed it).
   *  KUB: the box call as EIP-712 typed data (JSON), signed by the player's session key with no wallet prompt. */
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

export interface TiltFrame {
  /** Round-only pinball points, by seat. Unrelated to chips and match placement. */
  scores: Record<number, number>
  balls: [number, number][]
  lights: number
  remaining: number
  flips: number
  chime: number
  tag: number
}

export type RoomMessage =
  | {
      t: 'welcome'
      map: MapId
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
  | { t: 's'; tilt?: TiltFrame; k: number; a: number; y: OwnState; p: Pose[]; l: number; ev?: RoomEvent[] }
  | { t: 'pong'; c: number }
  | { t: 'full' }
