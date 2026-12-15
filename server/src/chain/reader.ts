// Reads from KUB for the whole server: everything asked meanwhile goes in one Multicall3, at most once every 12 seconds.
import { zeroAddress, type PublicClient } from 'viem'
import type { Address, Hex } from '@killpot/shared'
import { arenaAbi, skinsAbi } from '@killpot/shared/abi'
import { backoff, MULTICALL3, reasonOf } from './network.ts'

const READ_EVERY = 12_000
const GIVE_UP_AFTER = 60_000
const TICKET_TRIES = 4 // about 40 seconds for an entry to show up

interface Call { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] }
interface Question { call: Call; askedAt: number; answer: (value: unknown) => void }

export class ChainReader {
  private readonly players = new Map<Hex, Address>()
  private questions: Question[] = []
  private nextRead = 0
  private failures = 0
  private timer?: ReturnType<typeof setTimeout>

  private readonly client: PublicClient
  private readonly arena: Address | null
  private readonly skins: Address | null

  constructor(client: PublicClient, arena: Address | null, skins: Address | null) {
    this.client = client
    this.arena = arena
    this.skins = skins
  }

  /** Which wallet entered with this ticket. It keeps looking for a while, because the entry may have just been signed. */
  async playerOfTicket(ticket: Hex): Promise<Address | null> {
    if (!this.arena) return null
    for (let i = 0; i < TICKET_TRIES && !this.players.has(ticket); i++) {
      const player = await this.ask({ address: this.arena, abi: arenaAbi, functionName: 'playerOfTicket', args: [ticket] })
      if (player && player !== zeroAddress) this.players.set(ticket, player as Address)
    }
    return this.players.get(ticket) ?? null
  }

  async skinsOf(player: Address): Promise<number[]> {
    if (!this.skins) return []
    const ids = await this.ask({ address: this.skins, abi: skinsAbi, functionName: 'skinsOf', args: [player] })
    return ((ids as bigint[] | null) ?? []).map(Number)
  }

  private ask(call: Call): Promise<unknown> {
    return new Promise((answer) => {
      this.questions.push({ call, askedAt: Date.now(), answer })
      this.schedule()
    })
  }

  private schedule(): void {
    if (this.timer || !this.questions.length) return
    this.timer = setTimeout(() => void this.read(), Math.max(0, this.nextRead - Date.now()))
  }

  private async read(): Promise<void> {
    const batch = this.questions
    this.questions = []
    this.nextRead = Date.now() + READ_EVERY
    try {
      const results = await this.client.multicall({
        contracts: batch.map((q) => q.call) as never, multicallAddress: MULTICALL3, allowFailure: true,
      }) as { status: string; result?: unknown; error?: Error }[]
      // A block from the node can come back as a failure of every call.
      if (results.every((r) => r.status === 'failure')) throw results[0].error
      this.failures = 0
      batch.forEach((q, i) => q.answer(results[i].result ?? null))
    } catch (error) {
      const wait = Math.max(READ_EVERY, backoff(error, ++this.failures))
      this.nextRead = Date.now() + wait
      console.log(`[chain] Reading failed: ${reasonOf(error)}. Next try in ${Math.round(wait / 1000)} s`)
      for (const q of batch) {
        if (Date.now() + wait - q.askedAt > GIVE_UP_AFTER) q.answer(null)
        else this.questions.push(q)
      }
    } finally {
      this.timer = undefined
      this.schedule()
    }
  }
}
