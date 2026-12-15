// Real 1v1 stakes on Solana (USDT), held by the Killpot escrow program. The room only sees StakePort.
// Off unless the Worker has the SOLANA_* settings; then the duel stays simulated exactly as before.
//
// The server key is the escrow's "settler": it co-signs each stake and pays the Solana fee and the rent
// (players need only USDT), and it can only pay one of the two players or refund both.
import {
  addr, addrStr, b58decode, duelAddress, checkJoin, closeTransaction, decodeDuel, duelIdFromHex, fromBase64, joinTransaction, keypairFromJson, keypairFromSeed,
  sameAddr, stakeErrorText, type Keypair,
} from '@killpot/solana'
import type { Hex } from '@killpot/shared'
import type { Env } from '../env.ts'

export { stakeErrorText }

/**
 * The room's port to the escrow. It never reaches Solana itself: the free public RPCs refuse
 * Cloudflare, and the free plan allows 50 outgoing calls per invocation. The players' browsers
 * fetch the blockhash and the duel account, and send the transactions signed here.
 */
export interface StakePort {
  readonly network: 'devnet' | 'mainnet'
  /** Per player, for display: "0.10". */
  readonly amount: string
  /** The public RPC the browsers use. */
  readonly rpcUrl: string
  /** The duel's account address (base58). */
  accountOf(duelId: Hex): string
  /** The stake transaction for one player on the browser's blockhash, signed by the server first (base64). */
  prepare(duelId: Hex, wallet: string, blockhash: string): string
  /** Checks the wallet-signed transaction is the one prepared. Returns its Solana signature. */
  check(wallet: string, signed: string, prepared: string): string
  /**
   * The payout from the duel account a browser read (base64): the pot to the winner when both stakes
   * are in, otherwise every stake back. Throws if the account is not this duel's.
   */
  close(duelId: Hex, account: string, wallets: string[], winner: string | null, blockhash: string): StakePayout
}

export interface StakePayout {
  /** Signed by the server, base64. Anyone can send it. */
  tx: string
  signature: string
  status: 'paid' | 'refunded'
  outcome: 0 | 1 | 2
  winner: string
  pot: bigint
}

const BLOCKHASH = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

const DECIMALS = 6

/** Reads a Solana secret key: base58 (64 bytes, as Phantom and most tools export it) or a JSON array. */
export function parseSolanaKey(text: string): Keypair {
  const t = text.trim()
  if (t.startsWith('[')) return keypairFromJson(t)
  const bytes = b58decode(t)
  if (bytes.length === 64) {
    const kp = keypairFromSeed(bytes.slice(0, 32))
    if (!sameAddr(kp.address, bytes.slice(32))) throw new Error('SOLANA_SERVER_KEY does not match its public key')
    return kp
  }
  if (bytes.length === 32) return keypairFromSeed(bytes)
  throw new Error('SOLANA_SERVER_KEY is not a Solana secret key')
}

export function toUnits(amount: string): bigint {
  if (!/^\d+(\.\d{1,6})?$/.test(amount)) throw new Error(`Bad stake amount: ${amount}`)
  const [whole, frac = ''] = amount.split('.')
  return BigInt(whole) * 10n ** BigInt(DECIMALS) + BigInt(frac.padEnd(DECIMALS, '0'))
}

export function createSolanaStakes(opts: { rpcUrl: string; programId: string; mint: string; key: Keypair; amount: string; network: 'devnet' | 'mainnet' }): StakePort {
  const ids = { programId: addr(opts.programId), mint: addr(opts.mint) }
  const units = toUnits(opts.amount)
  const settler = opts.key
  const hash = (h: string) => {
    if (!BLOCKHASH.test(h) || b58decode(h).length !== 32) throw new Error('Bad blockhash')
    return h
  }
  return {
    network: opts.network,
    amount: opts.amount,
    rpcUrl: opts.rpcUrl,
    accountOf: (duelId) => addrStr(duelAddress(ids.programId, duelIdFromHex(duelId))),
    prepare: (duelId, wallet, blockhash) => joinTransaction(ids, settler, addr(wallet), duelIdFromHex(duelId), units, hash(blockhash)),
    check: (wallet, signed, prepared) => checkJoin(signed, prepared, settler.address, addr(wallet)),
    close(duelId, account, wallets, winner, blockhash) {
      const id = duelIdFromHex(duelId)
      const d = decodeDuel(fromBase64(account))
      if (!sameBytes(d.duelId, id)) throw new Error('Not this duel')
      const known = (a: Uint8Array) => wallets.some((w) => sameAddr(addr(w), a))
      if (!known(d.playerA) || (d.playerB && !known(d.playerB))) throw new Error('Unknown player in the duel')
      if (!sameAddr(d.rentPayer, settler.address)) throw new Error('Not paid by this server')
      return closeTransaction(ids, settler, id, d, winner ? addr(winner) : null, hash(blockhash))
    },
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/** Each room calls this once. null keeps the duel simulated. */
export function createStakes(env: Env): StakePort | null {
  const network = env.SOLANA_NETWORK === 'mainnet' ? 'mainnet' : env.SOLANA_NETWORK === 'devnet' ? 'devnet' : null
  if (!network || !env.SOLANA_SERVER_KEY || !env.SOLANA_PROGRAM_ID || !env.SOLANA_USDT_MINT) return null
  try {
    return createSolanaStakes({
      network,
      rpcUrl: env.SOLANA_RPC_URL || (network === 'mainnet' ? 'https://api.mainnet-beta.solana.com' : 'https://api.devnet.solana.com'),
      programId: env.SOLANA_PROGRAM_ID,
      mint: env.SOLANA_USDT_MINT,
      key: parseSolanaKey(env.SOLANA_SERVER_KEY),
      amount: env.SOLANA_STAKE || '0.10',
    })
  } catch (e) {
    console.log(`[stakes] off: ${(e as Error).message}`)
    return null
  }
}
