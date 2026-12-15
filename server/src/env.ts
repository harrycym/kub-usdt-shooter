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
  /** Real 1v1 stakes on KUB, from each player's deposit box (PlayVault). Set these and duels use them instead of Solana. */
  KUB_STAKES_NETWORK?: string // 'testnet' | 'mainnet'
  KUB_STAKES_VAULT?: string
  KUB_STAKES_POT?: string // KillpotDuelPot; its `server` must be the address of KUB_STAKES_SERVER_KEY
  KUB_STAKES_USDT?: string
  /** Secret. Sends the signed stakes (pays the KUB fee) and settles. Its own key, not SERVER_PRIVATE_KEY. */
  KUB_STAKES_SERVER_KEY?: string
  /** Optional: the server's RPC, and the RPC the browser reads boxes from. Both default to the public one. */
  KUB_STAKES_RPC_URL?: string
  KUB_STAKES_PUBLIC_RPC?: string
  /** Per player, e.g. "1.00" (default). Must equal the pot's stake. */
  KUB_STAKES_AMOUNT?: string
}
