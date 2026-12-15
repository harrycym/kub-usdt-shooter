// PLACEHOLDER by GAME. From the first push this folder belongs to CHAIN: replace everything, keep every name.
// A chain that only lives in memory: it accepts everything and returns made-up hashes.
import { DurableObject } from 'cloudflare:workers'
import type { ChainPort, Hex } from '@killpot/shared'
import type { Env } from '../env.ts'

const randomHex = (): Hex =>
  `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')}`

/** The single object that sends transactions in order. Already bound as CHAIN in wrangler.jsonc. */
export class ChainQueue extends DurableObject<Env> {}

/** Each room calls this once. */
export function createChain(_env: Env): ChainPort {
  return {
    newTicket: randomHex,
    playerOfTicket: async () => null,
    recordKill: async () => randomHex(),
    closeMatch: async () => randomHex(),
    skinsOf: async () => [],
  }
}
