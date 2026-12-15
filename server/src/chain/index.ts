// The server side of the chain. Every room talks to one Durable Object, ChainQueue, which owns the server wallet.
// If the chain fails the game goes on and the queue waits. Ticket and skin reads are independent. Writes need an arena and signer.
import { DurableObject } from 'cloudflare:workers'
import { privateKeyToAccount } from 'viem/accounts'
import { ADDRESSES, CHAIN_ID, NETWORK, RECORD_MATCHES, type Address, type ChainPort, type Hash, type Hex } from '@killpot/shared'
import type { Env } from '../env.ts'
import { kubClient, reasonOf } from './network.ts'
import { TxQueue, type Action } from './queue.ts'
import { ChainReader } from './reader.ts'

const WAIT_FOR_HASH = 25_000
const GIVE_UP_ON_HASH = 10 * 60_000 // The kill is still recorded later. Only its link is lost

/** The single object that sends transactions in order. An alarm wakes it up while there is work left. */
export class ChainQueue extends DurableObject<Env> {
  private readonly queue?: TxQueue
  private readonly reader?: ChainReader

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const { arena, skins, solanaLedger } = ADDRESSES[NETWORK]
    if (!arena && !skins) return
    const client = kubClient(NETWORK, NETWORK === 'mainnet' ? env.KUB_RPC_URL : env.KUB_TESTNET_RPC_URL)
    this.reader = new ChainReader(client, arena, skins)
    if (!arena || !RECORD_MATCHES[NETWORK] || env.KUB_NETWORK !== NETWORK) return
    const key = env.SERVER_PRIVATE_KEY?.trim()
    if (!key) return
    const account = privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as Hex)
    this.queue = new TxQueue({ client, account, arena, ledger: solanaLedger, chainId: CHAIN_ID[NETWORK], storage: ctx.storage })
  }

  /** Stores the action. Returns false when it will never be on the chain. */
  async add(action: Action): Promise<boolean> {
    if (!this.queue || !(await this.queue.add(action))) return false
    const alarm = await this.ctx.storage.getAlarm()
    // During a pause step() only returns what is left of it, so waking up early is harmless.
    if (alarm === null || alarm > Date.now()) await this.ctx.storage.setAlarm(Date.now())
    return true
  }

  async hashOf(action: Action, timeout: number): Promise<Hash | null> {
    return (await this.queue?.hashOf(action, timeout)) ?? null
  }

  async playerOfTicket(ticket: Hex): Promise<Address | null> {
    return (await this.reader?.playerOfTicket(ticket)) ?? null
  }

  async skinsOf(player: Address): Promise<number[]> {
    return (await this.reader?.skinsOf(player)) ?? []
  }

  async alarm(): Promise<void> {
    const wait = await this.queue?.step()
    if (wait == null) return
    const next = Date.now() + wait
    const alarm = await this.ctx.storage.getAlarm()
    if (alarm === null || alarm > next) await this.ctx.storage.setAlarm(next)
  }
}

/** Each room calls this once. Nothing here throws: a chain problem is never a game problem. */
export function createChain(env: Env): ChainPort {
  const { arena, skins, solanaLedger } = ADDRESSES[NETWORK]
  const queue = () => env.CHAIN.get(env.CHAIN.idFromName(NETWORK === 'mainnet' ? 'queue-96' : 'queue'))
  let last: Promise<unknown> = Promise.resolve()

  async function record(action: Action): Promise<Hash | null> {
    if (!arena || !RECORD_MATCHES[NETWORK]) return null
    // Stored one by one, so the order of the fight is the order on the chain.
    const added = last.then(() => retry(() => queue().add(action)))
    last = added
    if (!(await added)) return null
    const giveUpAt = Date.now() + GIVE_UP_ON_HASH
    while (Date.now() < giveUpAt) {
      const hash = await retry(() => queue().hashOf(action, WAIT_FOR_HASH))
      if (hash) return hash
    }
    return null
  }

  return {
    newTicket: () => toHex(crypto.getRandomValues(new Uint8Array(32))),
    playerOfTicket: async (ticket) => arena ? (await retry(() => queue().playerOfTicket(ticket))) ?? null : null,
    skinsOf: async (player) => skins ? (await retry(() => queue().skinsOf(player))) ?? [] : [],
    recordKill: async (kill) => (kill.killer || kill.victim ? record({ kind: 'kill', ...kill }) : null),
    closeMatch: (matchId, winner) => record({ kind: 'close', matchId, winner }),
    recordSolanaDuel: async ({ duelId, ...rest }) => (solanaLedger ? record({ kind: 'solana', matchId: duelId, ...rest }) : null),
  }
}

/** The Durable Object restarts on every deploy: a call that was open then fails once and works the next time. */
async function retry<T>(call: () => Promise<T>): Promise<T | undefined> {
  for (let i = 0; i < 5; i++) {
    try {
      return await call()
    } catch (error) {
      console.log(`[chain] ${reasonOf(error)}`)
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** i))
    }
  }
}

function toHex(bytes: Uint8Array): Hex {
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}
