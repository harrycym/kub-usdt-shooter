// Real 1v1 stakes in USDT. The room only sees StakePort. Two kinds:
// - Solana (this file): held by the Killpot escrow program. On with the SOLANA_* settings.
// - KUB (stakes-kub.ts): taken from each player's deposit box and held by KillpotDuelPot. On with the KUB_STAKES_* settings.
// With neither, the duel stays simulated exactly as before.
//
// The server key is the escrow's "settler": it co-signs each stake and pays the Solana fee and the rent
// (players need only USDT), and it can only pay one of the two players or refund both.
import {
  OUTCOME, Rpc, addr, addrStr, b58decode, buildJoin, duelIdFromHex, escrowErrorCode, ESCROW_ERRORS, keypairFromJson, keypairFromSeed,
  deserializeTransaction, fromBase64, readDuel, refund, sameAddr, settle, submitJoin, transactionId, type Keypair, type ServerCtx,
} from '@killpot/solana'
import type { Hex, KubStakeInfo } from '@killpot/shared'
import type { Env } from '../env.ts'
import { createKubStakesFromEnv, kubStakeErrorText } from './stakes-kub.ts'

export interface StakeResult {
  status: 'paid' | 'refunded'
  tx: string | null
  pot: bigint
  outcome: 0 | 1 | 2
  winner: string
  /** false when the payout is known only from the chain afterwards: no KUB record then. */
  recordable?: boolean
}

export interface StakePort {
  readonly chain: 'solana' | 'kub'
  readonly network: 'devnet' | 'testnet' | 'mainnet'
  /** chain 'kub': where the box, the vault and the pot are, for the browser. */
  readonly kub?: KubStakeInfo
  /** Whether a string the player sent can be a wallet here (Solana address, or KUB box address). */
  isWallet(wallet: string): boolean
  /** Per player, for display: "0.10". */
  readonly amount: string
  /** The stake transaction for one player, signed by the server first (base64). */
  prepare(duelId: Hex, wallet: string): Promise<string>
  /** Checks the wallet-signed transaction is the one prepared, sends it and waits. Returns the Solana signature. */
  submit(duelId: Hex, wallet: string, signed: string, prepared: string): Promise<string>
  /** Pays the winner's wallet, or refunds whatever is in when winner is null. */
  close(duelId: Hex, winner: string | null): Promise<StakeResult>
}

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

/** Short words for the player. */
export function stakeErrorText(e: unknown): string {
  const kub = kubStakeErrorText(e)
  if (kub) return kub
  const code = escrowErrorCode(e)
  if (code && ESCROW_ERRORS[code]) return ESCROW_ERRORS[code]
  const m = String((e as Error)?.message ?? e)
  if (/insufficient funds|0x1\b|"Custom":1}/i.test(m)) return 'Not enough USDT in this wallet'
  if (/could not find account|AccountNotFound|InvalidAccountData|"Custom":3}/i.test(m)) return 'This wallet has no USDT account yet'
  if (/changed the transaction/i.test(m)) return 'The wallet changed the transaction. Try again.'
  if (/blockhash|expired|not confirmed in time/i.test(m)) return 'Took too long. Press Stake again.'
  return 'The stake did not go through. Try again.'
}

export function createSolanaStakes(opts: { rpcUrl: string; programId: string; mint: string; key: Keypair; amount: string; network: 'devnet' | 'mainnet' }): StakePort {
  const ctx: ServerCtx = { rpc: new Rpc(opts.rpcUrl), ids: { programId: addr(opts.programId), mint: addr(opts.mint) }, settler: opts.key }
  const units = toUnits(opts.amount)
  return {
    chain: 'solana',
    network: opts.network,
    isWallet: (wallet) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet),
    amount: opts.amount,
    prepare: (duelId, wallet) => buildJoin(ctx, addr(wallet), duelIdFromHex(duelId), units),
    async submit(duelId, wallet, signed, prepared) {
      try {
        return await submitJoin(ctx, signed, addr(wallet), prepared)
      } catch (e) {
        // The answer can be lost (a busy RPC) while the stake did land: the chain decides.
        if (!(e as { txError?: unknown }).txError && (await isIn(duelId, wallet))) return transactionId(deserializeTransaction(fromBase64(signed)))
        throw e
      }
    },
    async close(duelId, winner) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await closeOnce(duelId, winner)
        } catch (e) {
          // Lost answer: if the duel is gone from the chain, our payout went through.
          const sig = (e as { signature?: string }).signature
          if (sig && !(e as { txError?: unknown }).txError && !(await readDuel(ctx.rpc, ctx.ids.programId, duelIdFromHex(duelId)).catch(() => 1))) {
            return { status: winner ? 'paid' : 'refunded', tx: sig, pot: 0n, outcome: OUTCOME.DRAW, winner: '', recordable: false }
          }
          if (attempt >= 2) throw e
        }
      }
    },
  }

  async function isIn(duelId: Hex, wallet: string): Promise<boolean> {
    const d = await readDuel(ctx.rpc, ctx.ids.programId, duelIdFromHex(duelId)).catch(() => null)
    const w = addr(wallet)
    return !!d && (sameAddr(d.playerA, w) || (!!d.playerB && sameAddr(d.playerB, w)))
  }

  async function closeOnce(duelId: Hex, winner: string | null): Promise<StakeResult> {
    {
      const id = duelIdFromHex(duelId)
      const d = await readDuel(ctx.rpc, ctx.ids.programId, id)
      if (!d) return { status: 'refunded', tx: null, pot: 0n, outcome: OUTCOME.DRAW, winner: '' }
      const pot = d.stake * (d.playerB ? 2n : 1n)
      if (d.status === 'locked' && winner) {
        const outcome = sameAddr(addr(winner), d.playerA) ? OUTCOME.A : d.playerB && sameAddr(addr(winner), d.playerB) ? OUTCOME.B : null
        if (outcome !== null) {
          const tx = await settle(ctx, id, outcome)
          return { status: 'paid', tx, pot, outcome, winner: addrStr(outcome === OUTCOME.A ? d.playerA : d.playerB!) }
        }
      }
      const tx = d.status === 'locked' ? await settle(ctx, id, OUTCOME.DRAW) : await refund(ctx, id)
      return { status: 'refunded', tx, pot, outcome: OUTCOME.DRAW, winner: '' }
    }
  }
}

/** Each room calls this once. null keeps the duel simulated. KUB stakes win when both are configured. */
export function createStakes(env: Env): StakePort | null {
  if (env.KUB_STAKES_NETWORK) return createKubStakesFromEnv(env)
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
