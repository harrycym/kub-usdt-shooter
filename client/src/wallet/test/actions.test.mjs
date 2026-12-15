// Exercise wallet decisions with a local call log and no wallet, key or network.
// Usage: node --experimental-test-module-mocks --test client/src/wallet/test/actions.test.mjs
// Process: replace both the connector and wagmi actions before importing the purchase flow.
import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'
import { SKINS } from '@killpot/shared'

const player = '0x0000000000000000000000000000000000000001'
const skins = '0x0000000000000000000000000000000000000002'
const usdt = '0x0000000000000000000000000000000000000003'
const price = 100_000n
const calls = []
let quote, status

beforeEach(() => {
  calls.length = 0
  quote = { priceOf: price, skinBalance: 0n, balanceOf: price, allowance: price, decimals: 6, usdt }
  status = 'success'
})

// Node 22 uses namedExports. Newer releases call this option exports.
const replace = (name, values) => mock.module(name, Number(process.versions.node.split('.')[0]) >= 26
  ? { exports: values } : { namedExports: values })

replace('@killpot/shared', { NETWORK: 'testnet', ADDRESSES: { testnet: { skins, usdt, arena: null } }, SKINS })
replace('../kub.ts', { config: {}, kub: { id: 25925, name: 'Mock KUB' } })
replace('wagmi/actions', {
  multicall: (_, { contracts, allowFailure }) => {
    assert.equal(allowFailure, false)
    return contracts.map(({ functionName, address }) => {
      assert.equal(address, ['priceOf', 'skinBalance', 'usdt'].includes(functionName) ? skins : usdt)
      return quote[functionName]
    })
  },
  getGasPrice: () => 17n,
  writeContract: (_, request) => {
    assert.equal(request.type, 'legacy')
    assert.equal(request.gasPrice, 17n)
    assert.equal(request.chainId, 25925)
    assert.equal(request.account, player)
    calls.push([request.functionName, request.address, ...request.args])
    return 'mock-receipt'
  },
  waitForTransactionReceipt: async (_, { pollingInterval, hash }) => {
    assert.ok(pollingInterval >= 12_000, 'respect the venue RPC limit')
    calls.push(['receipt'])
    return { status, transactionHash: hash }
  },
  readContract: () => assert.fail('Unexpected read outside the grouped quote'),
})

const { buySkin, enterMatch } = await import('../actions.ts')
const buy = () => buySkin(player, 1, () => {})
const payment = [['buySkin', skins, 1n], ['receipt']]

test('an unavailable arena never initiates a wallet request', async () => {
  await assert.rejects(enterMatch(player, '0x00', () => {}), /not open/)
  assert.deepEqual(calls, [])
})

for (const [field, value, error] of [
  ['usdt', player, /token/i],
  ['decimals', 18, /token/i],
  ['priceOf', price + 1n, /price has changed/],
  ['priceOf', 0n, /not on sale/],
  ['skinBalance', 1n, /already own/],
  ['balanceOf', price - 1n, /need 0.10/],
]) {
  test(`rejects ${field} = ${value} before asking for permission`, async () => {
    quote[field] = value
    await assert.rejects(buy(), error)
    assert.deepEqual(calls, [])
  })
}

for (const allowance of [0n, 1n, price, price + 1n]) {
  test(`waits for every receipt with an allowance of ${allowance}`, async () => {
    quote.allowance = allowance
    assert.equal(await buy(), 'mock-receipt')
    const approvals = allowance >= price ? [] : allowance === 0n ? [price] : [0n, price]
    assert.deepEqual(calls, [
      ...approvals.flatMap(amount => [['approve', usdt, skins, amount], ['receipt']]),
      ...payment,
    ])
  })
}

test('a rejected approval stops the purchase', async () => {
  quote.allowance = 0n
  status = 'reverted'
  await assert.rejects(buy(), /rejected/)
  assert.deepEqual(calls, [['approve', usdt, skins, price], ['receipt']])
})

test('a reverted purchase cannot unlock a skin', async () => {
  status = 'reverted'
  await assert.rejects(buy(), /rejected/)
  assert.deepEqual(calls, payment)
})
