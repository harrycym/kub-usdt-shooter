// Exercise the room's real chain adapter with optional contracts and no wallet.
// Usage: node --test server/src/chain/test/availability.test.ts
// Process: stub the Worker base class and answer grouped reads entirely in memory.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test, type TestContext } from 'node:test'
import { decodeFunctionData, encodeFunctionResult, multicall3Abi, type Hex } from 'viem'
import { ADDRESSES, NETWORK, type Addresses } from '@killpot/shared'
import { arenaAbi, skinsAbi } from '@killpot/shared/abi'
import type { Env } from '../../env.ts'

const hook = registerHooks({
  resolve(name, context, next) {
    if (name === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true }
    return next(name, context)
  },
})
const { ChainQueue, createChain } = await import('../index.ts')
hook.deregister()

const arena = '0x0000000000000000000000000000000000000011'
const skins = '0x0000000000000000000000000000000000000022'
const player = '0x0000000000000000000000000000000000000033'
const ticket: Hex = `0x${'12'.repeat(32)}`

function setup(t: TestContext, addresses: Pick<Addresses, 'arena' | 'skins'>) {
  const original = ADDRESSES[NETWORK]
  ADDRESSES[NETWORK] = { ...addresses, usdt: null, solanaLedger: null }
  t.after(() => { ADDRESSES[NETWORK] = original })
  const batches: string[][] = []
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: { body: string }) => {
    const payload = JSON.parse(init.body)
    const reply = (request: { id: number; method: string; params: [{ data: Hex }] }) => {
      assert.equal(request.method, 'eth_call')
      const { functionName, args } = decodeFunctionData({ abi: multicall3Abi, data: request.params[0].data })
      assert.equal(functionName, 'aggregate3')
      const calls = args[0]
      batches.push(calls.map(c => c.target))
      const results = calls.map(({ target }) => ({
        success: true,
        returnData: target === arena
          ? encodeFunctionResult({ abi: arenaAbi, functionName: 'playerOfTicket', result: player })
          : encodeFunctionResult({ abi: skinsAbi, functionName: 'skinsOf', result: [1n] }),
      }))
      const result = encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: results })
      return { id: request.id, jsonrpc: '2.0', result }
    }
    return Response.json(Array.isArray(payload) ? payload.map(reply) : reply(payload))
  })
  let lookups = 0
  const env = {
    KUB_TESTNET_RPC_URL: 'http://127.0.0.1:1',
    KUB_RPC_URL: 'http://127.0.0.1:1',
    CHAIN: { idFromName: () => 'queue', get: () => { lookups++; return queue } },
  } as unknown as Env
  const queue = new ChainQueue({} as DurableObjectState, env)
  return { port: createChain(env), batches, lookups: () => lookups }
}

test('unconfigured guest rooms never wake the queue, even on a stale session', async t => {
  const { port, batches, lookups } = setup(t, { arena: null, skins: null })
  assert.equal(await port.playerOfTicket(ticket), null)
  assert.deepEqual(await port.skinsOf(player), [])
  assert.equal(await port.recordKill({ matchId: ticket, killIndex: 1, killer: player, victim: null }), null)
  assert.equal(await port.closeMatch(ticket, player), null)
  assert.equal(lookups(), 0)
  assert.deepEqual(batches, [])
})

test('arena-only entry is readable and cached without USDT, skins or a signer', { timeout: 3000 }, async t => {
  const { port, batches, lookups } = setup(t, { arena, skins: null })
  assert.deepEqual(await port.skinsOf(player), [])
  assert.equal(lookups(), 0)
  assert.equal(await port.playerOfTicket(ticket), player)
  assert.equal(await port.playerOfTicket(ticket), player)
  assert.equal(await port.recordKill({ matchId: ticket, killIndex: 1, killer: player, victim: null }), null)
  assert.deepEqual(batches, [[arena]])
})

test('skin ownership is readable without an arena and cannot enroll a player', { timeout: 3000 }, async t => {
  const { port, batches, lookups } = setup(t, { arena: null, skins })
  assert.equal(await port.playerOfTicket(ticket), null)
  assert.equal(await port.closeMatch(ticket, player), null)
  assert.equal(lookups(), 0)
  assert.deepEqual(await port.skinsOf(player), [1])
  assert.deepEqual(batches, [[skins]])
})

test('both contracts still share one grouped read when sales are disabled', { timeout: 3000 }, async t => {
  const { port, batches } = setup(t, { arena, skins })
  const both = await Promise.all([port.playerOfTicket(ticket), port.skinsOf(player)])
  assert.deepEqual(both, [player, [1]])
  assert.deepEqual(batches, [[arena, skins]])
})

test('mainnet can read tickets without accessing a signer or sending match results', async () => {
  assert.equal(NETWORK, 'mainnet')
  assert.ok(ADDRESSES[NETWORK].arena && ADDRESSES[NETWORK].skins)
  const env = {
    KUB_NETWORK: NETWORK,
    get SERVER_PRIVATE_KEY() { throw new Error('Mainnet signing is disabled') },
    CHAIN: { idFromName: () => 'queue-96', get: () => queue },
  } as unknown as Env
  const queue = new ChainQueue({} as DurableObjectState, env)
  const port = createChain(env)
  assert.equal(await port.recordKill({ matchId: ticket, killIndex: 1, killer: player, victim: null }), null)
  assert.equal(await port.closeMatch(ticket, player), null)
  assert.equal(await queue.add({ kind: 'close', matchId: ticket, winner: player }), false)
})
