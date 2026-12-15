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
}
