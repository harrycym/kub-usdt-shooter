/// <reference types="node" />
// Tests of the transaction queue against a pretend node that checks nonces like a real one.
// Usage: KILLPOT_CHECK_ONLY=1 node --test server/src/chain/test/queue.test.ts
// Process: simulate restarts and delayed receipts. Check-only runs serialize unsigned data.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeFunctionData, keccak256, parseTransaction, serializeTransaction, type PublicClient, type TransactionSerializableLegacy } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import type { Address, Hex } from '@killpot/shared'
import { arenaAbi } from '@killpot/shared/abi'
import { TxQueue, type Action, type QueueStorage } from '../queue.ts'

const checkOnly = process.env.KILLPOT_CHECK_ONLY === '1'
const A = '0x00000000000000000000000000000000000000a1' as Address
const B = '0x00000000000000000000000000000000000000b2' as Address
const ARENA = '0x00000000000000000000000000000000000000cc' as Address
const MATCH = `0x${'11'.repeat(32)}` as Hex
const kill = (killIndex: number, killer: Address | null = A, victim: Address | null = null): Action =>
  ({ kind: 'kill', matchId: MATCH, killIndex, killer, victim })

class MemoryStorage implements QueueStorage {
  data = new Map<string, string>()
  async get<T>(key: string) { const v = this.data.get(key); return v === undefined ? undefined : JSON.parse(v) as T }
  async put<T>(entries: Record<string, T>) { for (const [k, v] of Object.entries(entries)) this.data.set(k, JSON.stringify(v)) }
  async delete(key: string) { return this.data.delete(key) }
  async list<T>({ prefix, limit = Infinity }: { prefix: string; limit?: number }) {
    const keys = [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort().slice(0, limit)
    return new Map(keys.map((k) => [k, JSON.parse(this.data.get(k)!) as T]))
  }
}

/** Keeps a mempool, mines in nonce order and rejects repeated kills, like the contract. */
class PretendNode {
  mempool = new Map<number, Hex>()
  receipts = new Map<Hex, '0x1' | '0x0'>()
  recorded: string[] = []
  nonce = 0
  calls: string[] = []
  /** Runs before each request. Throw here to make it fail. */
  before: (method: string) => void = () => {}
  /** Runs after the node accepted the transaction. Throw here to lose the answer. */
  after: (method: string) => void = () => {}

  mine() {
    for (let raw = this.mempool.get(this.nonce); raw; raw = this.mempool.get(this.nonce)) {
      this.mempool.delete(this.nonce++)
      const { functionName, args } = decodeFunctionData({ abi: arenaAbi, data: parseTransaction(raw).data! })
      const what = functionName === 'recordKill' ? `kill ${args![1]}` : 'close'
      const ok = !this.recorded.includes(what)
      if (ok) this.recorded.push(what)
      this.receipts.set(keccak256(raw), ok ? '0x1' : '0x0')
    }
  }

  private async call<T>(method: string, run: () => T): Promise<T> {
    this.calls.push(method)
    this.before(method)
    const result = run()
    this.after(method)
    return result
  }

  client = {
    getGasPrice: () => this.call('gasPrice', () => 30_000_000_000n),
    getTransactionCount: () => this.call('nonce', () => this.nonce + this.mempool.size),
    request: ({ method, params: [value] }: { method: string; params: [Hex] }) => this.call(method, () => {
      if (method === 'eth_getTransactionReceipt') {
        const status = this.receipts.get(value)
        return status ? { status } : null
      }
      const tx = parseTransaction(value)
      assert.equal(tx.type, 'legacy')
      assert.equal(tx.chainId, 25925)
      assert.equal(tx.to?.toLowerCase(), ARENA)
      if (checkOnly) {
        assert.equal(tx.r, undefined)
        assert.equal(tx.s, undefined)
      }
      const nonce = tx.nonce ?? 0
      if (nonce < this.nonce) throw new Error('nonce too low')
      const waiting = this.mempool.get(nonce)
      if (waiting === value) throw new Error('already known')
      if (waiting && tx.gasPrice! < (parseTransaction(waiting).gasPrice! * 110n) / 100n) throw new Error('replacement transaction underpriced')
      this.mempool.set(nonce, value)
      return keccak256(value)
    }),
  } as unknown as PublicClient
}

function setup() {
  const node = new PretendNode()
  const storage = new MemoryStorage()
  // The in-memory node only needs the fields and deterministic bytes for its retry checks.
  const account = checkOnly
    ? { address: A, signTransaction: async (data: TransactionSerializableLegacy) => serializeTransaction(data) }
    : privateKeyToAccount(generatePrivateKey())
  const clock = { now: 1_000_000 }
  const open = () => new TxQueue({ client: node.client, account, arena: ARENA, chainId: 25925, storage, now: () => clock.now, log: () => {} })
  /** Runs the queue like the alarm does, until it is empty or `rounds` run out. */
  async function run(queue: TxQueue, rounds = 60, mine = true): Promise<boolean> {
    for (let i = 0; i < rounds; i++) {
      const wait = await queue.step()
      if (wait === null) return true
      clock.now += wait
      if (mine) node.mine()
    }
    return false
  }
  return { node, storage, clock, open, run }
}

test('records kills in order and closes the match at the end', async () => {
  const { node, open, run } = setup()
  const queue = open()
  for (let i = 1; i <= 20; i++) await queue.add(kill(i))
  await queue.add({ kind: 'close', matchId: MATCH, winner: A })
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, [...Array.from({ length: 20 }, (_, i) => `kill ${i + 1}`), 'close'])
})

test('the same kill twice is one transaction', async () => {
  const { node, open, run } = setup()
  const queue = open()
  await Promise.all([queue.add(kill(1)), queue.add(kill(1)), queue.add(kill(2))])
  assert.ok(await run(queue))
  await queue.add(kill(1))
  assert.ok(await run(queue))
  assert.equal(node.nonce, 2)
  assert.deepEqual(node.recorded, ['kill 1', 'kill 2'])
})

test('nothing goes to the chain when nobody has a wallet', async () => {
  const { node, open, run } = setup()
  const queue = open()
  assert.equal(await queue.add(kill(1, null, null)), false)
  assert.equal(await queue.add({ kind: 'close', matchId: MATCH, winner: null }), false)
  assert.equal(await queue.add(kill(2, null, B)), true)
  assert.equal(await queue.add({ kind: 'close', matchId: MATCH, winner: null }), true)
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, ['kill 2', 'close'])
})

test('an answer lost on the way back does not send a second transaction', async () => {
  const { node, open, run } = setup()
  const queue = open()
  let lost = 0
  node.after = (method) => { if (method === 'eth_sendRawTransaction' && lost++ < 3) throw new Error('fetch failed') }
  for (let i = 1; i <= 3; i++) await queue.add(kill(i))
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, ['kill 1', 'kill 2', 'kill 3'])
  assert.equal(node.nonce, 3)
})

test('survives a restart at any moment', async () => {
  for (let stopAt = 1; stopAt <= 14; stopAt++) {
    const { node, open, run } = setup()
    let queue = open()
    for (let i = 1; i <= 3; i++) await queue.add(kill(i))
    let calls = 0
    let stopped = false
    const stop = () => { if (!stopped && ++calls === stopAt) { stopped = true; throw new Error('restart') } }
    node.before = stop
    node.after = stop
    for (let i = 0; i < 60; i++) {
      const was: boolean = stopped
      if (await run(queue, 1)) break
      if (stopped && !was) queue = open()
    }
    assert.deepEqual(node.recorded, ['kill 1', 'kill 2', 'kill 3'], `stopped at call ${stopAt}`)
    assert.equal(node.nonce, 3, `stopped at call ${stopAt}`)
  }
})

test('rebuilds the request when something else used its nonce', async () => {
  const { node, storage, open, run } = setup()
  const queue = open()
  await queue.add(kill(1))
  assert.ok(await run(queue))
  node.nonce = 5 // the same wallet sent four transactions from somewhere else
  await queue.add(kill(2))
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, ['kill 1', 'kill 2'])
  assert.equal(await storage.get('nonce'), 6)
})

test('raises the gas price when a transaction is stuck', async () => {
  const { node, open, run } = setup()
  const queue = open()
  await queue.add(kill(1))
  await run(queue, 14, false)
  assert.ok(parseTransaction(node.mempool.get(0)!).gasPrice! > 30_000_000_000n)
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, ['kill 1'])
  assert.equal(node.nonce, 1)
})

test('a transaction the node forgot is sent again', async () => {
  const { node, open, run } = setup()
  const queue = open()
  await queue.add(kill(1))
  await run(queue, 1, false)
  node.mempool.clear()
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, ['kill 1'])
})

test('waits longer and longer when the node blocks us, and kills keep their place', async () => {
  const { node, clock, open, run } = setup()
  const queue = open()
  let blocked = true
  node.before = () => { if (blocked) throw Object.assign(new Error('Forbidden'), { status: 403 }) }
  await queue.add(kill(1))
  const waits: (number | null)[] = []
  for (let i = 0; i < 4; i++) {
    const wait = await queue.step()
    waits.push(wait)
    assert.equal(await queue.step(), wait, 'asking early does not call the node')
    clock.now += wait!
  }
  assert.deepEqual(waits, [30_000, 60_000, 120_000, 120_000])
  assert.ok(node.calls.length <= 8)
  await queue.add(kill(2))
  blocked = false
  assert.ok(await run(queue))
  assert.deepEqual(node.recorded, ['kill 1', 'kill 2'])
})

test('without funds it waits, and goes on when they arrive', async () => {
  const { node, open, run } = setup()
  const queue = open()
  let poor = true
  node.before = (method) => { if (poor && method === 'eth_sendRawTransaction') throw new Error('insufficient funds for gas * price + value') }
  await queue.add(kill(1))
  assert.equal(await queue.step(), 60_000)
  assert.equal(await run(queue, 3), false)
  poor = false
  assert.ok(await run(queue))
  assert.equal(node.nonce, 1)
})

test('asks for receipts in groups, at most once every 12 seconds', async () => {
  const { node, clock, open, run } = setup()
  const queue = open()
  const asked: number[] = []
  node.before = (method) => { if (method === 'eth_getTransactionReceipt') asked.push(clock.now) }
  for (let i = 1; i <= 30; i++) await queue.add(kill(i))
  assert.ok(await run(queue))
  const moments = [...new Set(asked)]
  for (let i = 1; i < moments.length; i++) assert.ok(moments[i] - moments[i - 1] >= 12_000)
})

test('hashOf answers when the network accepts the kill, and null if it takes too long', async () => {
  const { open } = setup()
  const queue = open()
  await queue.add(kill(1))
  assert.equal(await queue.hashOf(kill(1), 5), null)
  const hash = queue.hashOf(kill(1), 5_000)
  await queue.step()
  assert.match((await hash)!, /^0x[0-9a-f]{64}$/)
  assert.equal(await queue.hashOf(kill(1), 5), await hash)
})
