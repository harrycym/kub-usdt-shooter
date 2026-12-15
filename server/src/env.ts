import type { ChainQueue } from './chain/index.ts'
import type { LobbyObject } from './lobby.ts'
import type { RoomObject } from './room/object.ts'

/** What Cloudflare hands to the server. Names match wrangler.jsonc and .env.example. */
export interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>
  LOBBY: DurableObjectNamespace<LobbyObject>
  CHAIN: DurableObjectNamespace<ChainQueue>
  KUB_NETWORK?: string
  KUB_RPC_URL?: string
  KUB_TESTNET_RPC_URL?: string
  SERVER_PRIVATE_KEY?: string
  /** Real 1v1 stakes on Solana. All four must be set, or duels stay simulated. */
  SOLANA_NETWORK?: string // 'devnet' | 'mainnet'
  SOLANA_PROGRAM_ID?: string
  SOLANA_USDT_MINT?: string
  /** Secret. The escrow's settler: co-signs stakes, pays Solana fees, settles. Base58 or JSON array. */
  SOLANA_SERVER_KEY?: string
  SOLANA_RPC_URL?: string
  /** Per player, e.g. "0.10" (default). */
  SOLANA_STAKE?: string
}
