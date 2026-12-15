// What the game and the chain agree on. docs/PLAN.md explains each call.

export type Hex = `0x${string}`
export type Address = Hex
export type Hash = Hex

export interface KillRecord {
  matchId: Hex
  /** Counts up from 1 inside a match. A pair of matchId and killIndex is never repeated. */
  killIndex: number
  /** null is the house: a bot or a guest. */
  killer: Address | null
  victim: Address | null
}

export interface ChainPort {
  /** One per connection. */
  newTicket(): Hex
  /** Which wallet used that ticket, or null if nobody has. */
  playerOfTicket(ticket: Hex): Promise<Address | null>
  /** The game calls it in order and does not wait for the answer. */
  recordKill(k: KillRecord): Promise<Hash>
  closeMatch(matchId: Hex, winner: Address | null): Promise<Hash>
  skinsOf(player: Address): Promise<number[]>
}

export type NetworkName = 'mainnet' | 'testnet'

export interface Addresses { arena: Address | null; skins: Address | null; usdt: Address | null }

/** Filled in by CHAIN after each deployment. */
export const ADDRESSES: Record<NetworkName, Addresses> = {
  testnet: { arena: null, skins: null, usdt: null },
  mainnet: { arena: null, skins: null, usdt: null },
}

export const EXPLORER: Record<NetworkName, string> = {
  testnet: 'https://testnet.kubscan.com',
  mainnet: 'https://www.kubscan.com',
}

export const txLink = (network: NetworkName, hash: Hash) => `${EXPLORER[network]}/tx/${hash}`

/** Skins on sale. `weapon` is the SkinId the look understands. Prices in USDT, with 6 decimals on chain. */
export const SKINS = [{ id: 1, name: 'Gold Blaster', weapon: 'gold', priceUsdt: '0.10' }] as const
