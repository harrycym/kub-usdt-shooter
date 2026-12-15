// The transaction queue: sends kills and results to KUB one at a time and in order, and keeps everything in storage.
//
// Why nothing is lost or counted twice: a transaction is signed and stored BEFORE it is sent. After a restart or a
// network error the same signed transaction is sent again, with the same nonce. If that nonce was taken by something
// else it is signed again, and the contract itself rejects a kill it already has.
//
// This file knows nothing about Cloudflare: it gets a storage, and step() says how long to wait until the next step.
import { encodeFunctionData, keccak256, zeroAddress, type PublicClient, type TransactionSerializableLegacy } from 'viem'
import type { Address, Hash, Hex, KillRecord, SolanaDuelRecord } from '@killpot/shared'
import { arenaAbi, solanaLedgerAbi } from '@killpot/shared/abi'
import { backoff, reasonOf } from './network.ts'

export interface QueueStorage {
  get<T>(key: string): Promise<T | undefined>
  put<T>(entries: Record<string, T>): Promise<void>
  delete(key: string): Promise<boolean>
  list<T>(options: { prefix: string; limit?: number }): Promise<Map<string, T>>
}

export type Action =
  | ({ kind: 'kill' } & KillRecord)
  | { kind: 'close'; matchId: Hex; winner: Address | null }
  /** A duel staked and paid on Solana. matchId is the duel id. Goes to the ledger, not the arena. */
  | ({ kind: 'solana'; matchId: Hex } & Omit<SolanaDuelRecord, 'duelId'>)

interface Tx { nonce: number; raw: Hex; gasPrice: string; signedAt: number; sentAt: number; accepted: boolean; lost?: boolean }
/** `hashes` has every version that was ever signed, newest first: any of them could be the one in a block. */
interface Job { key: string; id: string; action: Action; hashes: Hash[]; tx?: Tx }
interface Done { hash: Hash; ok: boolean }

export interface QueueOptions {
  client: PublicClient
  account: { address: Address; signTransaction: (tx: TransactionSerializableLegacy) => Promise<Hex> }
  arena: Address
  /** KillpotSolanaLedger, for 'solana' actions. */
  ledger?: Address | null
  chainId: number
  storage: QueueStorage
  now?: () => number
  log?: (message: string) => void
}

const MAX_IN_FLIGHT = 8 // sent and waiting for a block. Their nonces keep the order
const CHECK_EVERY = 12_000 // all the receipts in one request
const RESEND_AFTER = 30_000
const RAISE_GAS_AFTER = 120_000
const MAX_VERSIONS = 5
const GAS_PRICE_TTL = 60_000
const GAS_LIMIT = { kill: 100_000n, close: 80_000n, solana: 100_000n } // measured: 61,000, 47,000 and 54,000 at most

export class TxQueue {
  private readonly o: Required<QueueOptions>
  private readonly waiters = new Map<string, Set<(hash: Hash) => void>>()
  private gasPrice?: { value: bigint; at: number }
  private lastCheck = 0
  private failures = 0
  private waitUntil = 0
  private adding: Promise<unknown> = Promise.resolve()
  private running?: Promise<number | null>

  constructor(options: QueueOptions) {
    this.o = { now: Date.now, log: (message) => console.log(`[chain] ${message}`), ledger: null, ...options }
  }

  /** Adds an action once: repeating it changes nothing. Returns false when it has no place on the chain. */
  add(action: Action): Promise<boolean> {
    const result = this.adding.then(() => this.addNow(action))
    this.adding = result.catch(() => {})
    return result
  }

  private async addNow(action: Action): Promise<boolean> {
    const { storage } = this.o
    if (action.kind === 'kill' && !action.killer && !action.victim) return false
    if (action.kind === 'solana' && !this.o.ledger) return false
    const id = idOf(action)
    if (await storage.get(`id:${id}`)) return true
    // A match where no wallet ever played leaves nothing to close.
    const match = `match:${action.matchId}`
    if (action.kind === 'close' && !action.winner && !(await storage.get(match))) return false

    const seq = ((await storage.get<number>('seq')) ?? 0) + 1
    const key = `job:${String(seq).padStart(12, '0')}`
    const job: Job = { key, id, action, hashes: [] }
    await storage.put<unknown>({ seq, [key]: job, [`id:${id}`]: key, [match]: true })
    return true
  }

  /** The hash of an action as soon as the network accepts it, or null if it is still waiting after `timeout`. */
  async hashOf(action: Action, timeout: number): Promise<Hash | null> {
    const id = idOf(action)
    let wake!: (hash: Hash) => void
    const sent = new Promise<Hash>((resolve) => { wake = resolve })
    const set = this.waiters.get(id) ?? new Set()
    this.waiters.set(id, set.add(wake))
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeout) })
      return (await this.knownHash(id)) ?? (await Promise.race([sent, late]))
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      set.delete(wake)
      if (!set.size) this.waiters.delete(id)
    }
  }

  /** One round of work. Returns the milliseconds until the next one, or null when there is nothing left to do. */
  step(): Promise<number | null> {
    this.running ??= this.round().finally(() => { this.running = undefined })
    return this.running
  }

  private async round(): Promise<number | null> {
    const pause = this.waitUntil - this.o.now()
    if (pause > 0) return pause
    try {
      await this.confirm()
      await this.send()
      this.failures = 0
    } catch (error) {
      const wait = backoff(error, ++this.failures)
      this.waitUntil = this.o.now() + wait
      this.o.log(`${reasonOf(error)}. Next try in ${Math.round(wait / 1000)} s`)
      return wait
    }
    if (!(await this.jobs()).length) return null
    return Math.max(250, this.lastCheck + CHECK_EVERY - this.o.now())
  }

  /** Looks for the receipts of everything that was sent, never more than once every 12 seconds. */
  private async confirm(): Promise<void> {
    const sent = (await this.jobs()).filter((job) => job.tx?.accepted)
    const now = this.o.now()
    if (!sent.length) { this.lastCheck = now; return }
    if (now - this.lastCheck < CHECK_EVERY) return
    this.lastCheck = now

    const receipts = await Promise.all(sent.map((job) => this.receiptOf(job)))
    let oldest = true
    for (const [i, job] of sent.entries()) {
      const receipt = receipts[i]
      const tx = job.tx!
      if (receipt) {
        await this.finish(job, receipt)
        continue
      }
      if (oldest && now - tx.signedAt > RAISE_GAS_AFTER && job.hashes.length < MAX_VERSIONS) {
        await this.sign(job, tx.nonce, (BigInt(tx.gasPrice) * 125n) / 100n)
        await this.broadcast(job)
      } else if (now - tx.sentAt > RESEND_AFTER) {
        await this.broadcast(job)
      }
      oldest = false
    }
  }

  private async send(): Promise<void> {
    const jobs = await this.jobs()
    let inFlight = jobs.filter((job) => job.tx?.accepted).length
    for (const job of jobs) {
      if (job.tx?.accepted) continue
      if (inFlight >= MAX_IN_FLIGHT) return
      if (!job.tx) {
        const [nonce, gasPrice] = await Promise.all([this.nextNonce(), this.currentGasPrice()])
        await this.sign(job, nonce, gasPrice)
      }
      await this.broadcast(job)
      inFlight++
    }
  }

  private async sign(job: Job, nonce: number, gasPrice: bigint): Promise<void> {
    const raw = await this.o.account.signTransaction({
      type: 'legacy', chainId: this.o.chainId, to: job.action.kind === 'solana' ? this.o.ledger! : this.o.arena, data: dataOf(job.action),
      nonce, gasPrice, gas: GAS_LIMIT[job.action.kind],
    })
    const isNew = job.tx?.nonce !== nonce
    const now = this.o.now()
    job.tx = { nonce, raw, gasPrice: String(gasPrice), signedAt: now, sentAt: now, accepted: false }
    job.hashes = [keccak256(raw), ...job.hashes]
    await this.o.storage.put<unknown>({ [job.key]: job, ...(isNew ? { nonce: nonce + 1 } : {}) })
  }

  private async broadcast(job: Job): Promise<void> {
    const tx = job.tx!
    try {
      await this.o.client.request({ method: 'eth_sendRawTransaction', params: [tx.raw] })
    } catch (error) {
      const reason = reasonOf(error).toLowerCase()
      const raised = job.hashes.length > 1 && !tx.lost
      if (/already known|known transaction|already imported/.test(reason)) {
        // It got there the first time.
      } else if (/replacement transaction/.test(reason) && raised) {
        // The version before this one is still waiting for a block. Any of the two will do.
      } else if (/nonce too low|nonce has already been used|replacement transaction/.test(reason)) {
        const receipt = await this.receiptOf(job)
        if (receipt) return this.finish(job, receipt)
        // Something else took this nonce. The receipt could be a moment late, so look twice before signing again.
        if (tx.lost) {
          delete job.tx
          await this.o.storage.delete('nonce')
        } else {
          tx.lost = true
        }
        await this.save(job)
        throw error
      } else if (/underpriced|fee too low|less than block base fee/.test(reason)) {
        this.gasPrice = undefined
        await this.sign(job, tx.nonce, await this.currentGasPrice())
        throw error
      } else {
        throw error // Nobody knows if it arrived: it stays signed, and the same transaction is sent again later.
      }
    }
    tx.accepted = true
    tx.sentAt = this.o.now()
    await this.save(job)
    this.wake(job.id, job.hashes[0])
  }

  private async finish(job: Job, done: Done): Promise<void> {
    if (!done.ok) this.o.log(`${job.id} was rejected by the contract: ${done.hash}`)
    await this.o.storage.put({ [`id:${job.id}`]: done })
    await this.o.storage.delete(job.key)
    this.wake(job.id, done.hash)
  }

  private async nextNonce(): Promise<number> {
    return (await this.o.storage.get<number>('nonce'))
      ?? (await this.o.client.getTransactionCount({ address: this.o.account.address, blockTag: 'pending' }))
  }

  private async currentGasPrice(): Promise<bigint> {
    const now = this.o.now()
    if (!this.gasPrice || now - this.gasPrice.at > GAS_PRICE_TTL) {
      this.gasPrice = { value: await this.o.client.getGasPrice(), at: now }
    }
    return this.gasPrice.value
  }

  private async receiptOf(job: Job): Promise<Done | null> {
    const receipts = await Promise.all(job.hashes.map(async (hash) => {
      const receipt = await this.o.client.request({ method: 'eth_getTransactionReceipt', params: [hash] })
      return receipt && { hash, ok: receipt.status === '0x1' }
    }))
    return receipts.find((r) => r?.ok) ?? receipts.find((r) => r) ?? null
  }

  private async knownHash(id: string): Promise<Hash | null> {
    const entry = await this.o.storage.get<string | Done>(`id:${id}`)
    if (!entry) return null
    if (typeof entry !== 'string') return entry.hash
    const job = await this.o.storage.get<Job>(entry)
    return (job?.tx?.accepted && job.hashes[0]) || null
  }

  private async jobs(): Promise<Job[]> {
    return [...(await this.o.storage.list<Job>({ prefix: 'job:', limit: MAX_IN_FLIGHT * 2 })).values()]
  }

  private save(job: Job): Promise<void> {
    return this.o.storage.put({ [job.key]: job })
  }

  private wake(id: string, hash: Hash): void {
    for (const resolve of this.waiters.get(id) ?? []) resolve(hash)
  }
}

function idOf(action: Action): string {
  return action.kind === 'kill' ? `kill:${action.matchId}:${action.killIndex}` : `${action.kind}:${action.matchId}`
}

function dataOf(action: Action): Hex {
  if (action.kind === 'solana') {
    return encodeFunctionData({
      abi: solanaLedgerAbi, functionName: 'record',
      args: [action.matchId, action.outcome, action.winner, BigInt(action.pot), action.solanaTx, action.network],
    })
  }
  if (action.kind === 'close') {
    return encodeFunctionData({ abi: arenaAbi, functionName: 'closeMatch', args: [action.matchId, action.winner ?? zeroAddress] })
  }
  return encodeFunctionData({
    abi: arenaAbi, functionName: 'recordKill',
    args: [action.matchId, action.killIndex, action.killer ?? zeroAddress, action.victim ?? zeroAddress],
  })
}
