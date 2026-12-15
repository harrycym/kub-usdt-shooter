// Verify mainnet entry decisions with mocked wallet actions.
// Usage: node --experimental-test-module-mocks --test client/src/wallet/test/mainnet.test.mjs
// Process: use the release configuration and capture every request in memory.
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { ADDRESSES, NETWORK, CHAIN_ID } from '@killpot/shared'

const player = '0x0000000000000000000000000000000000000001'
const empty = '0x' + '00'.repeat(20)
const ticket = '0x' + '17'.repeat(32)
const arena = ADDRESSES.mainnet.arena
const actions = []
let current = empty
const intercept = (name, values) => mock.module(name, Number(process.versions.node.split('.')[0]) >= 26
  ? { exports: values } : { namedExports: values })
intercept('../kub.ts', { config: {}, kub: { id: CHAIN_ID[NETWORK] } })
intercept('wagmi/actions', {
  getGasPrice: async () => 17n,
  multicall: () => assert.fail('Unexpected request'),
  readContract: async (_, request) => {
    assert.equal(request.address, arena)
    assert.equal(request.functionName, 'playerOfTicket')
    assert.deepEqual(request.args, [ticket])
    actions.push('lookup')
    return current
  },
  writeContract: async (_, req) => {
    assert.equal(req.type, 'legacy')
    assert.equal(req.account, player)
    assert.equal(req.chainId, 96)
    assert.equal(req.address, arena)
    assert.equal(req.functionName, 'enter')
    assert.deepEqual(req.args, [ticket])
    assert.equal(req.value ?? 0n, 0n)
    actions.push('entry')
    return 'receipt'
  },
  waitForTransactionReceipt: async (_, { hash }) => {
    actions.push('receipt')
    return { status: 'success', transactionHash: hash }
  },
})
const { enterMatch } = await import('../actions.ts')

test('an unused mainnet ticket prompts one entry and waits for its receipt', async () => {
  assert.equal(NETWORK, 'mainnet')
  actions.length = 0
  current = empty
  assert.equal(await enterMatch(player, ticket, () => {}), 'receipt')
  assert.deepEqual(actions, ['lookup', 'entry', 'receipt'])
})

test('an existing mainnet ticket never triggers another transaction', async () => {
  actions.length = 0
  current = player
  await assert.rejects(enterMatch(player, ticket, () => {}), /already registered/)
  assert.deepEqual(actions, ['lookup'])
})
