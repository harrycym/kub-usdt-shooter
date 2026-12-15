// KUB stakes from deposit boxes, against a real local chain: the PlayVault, the boxes, KillpotDuelPot and a
// Tether-like USDT, all deployed from server/test/fixtures/kub-box-contracts.json.
// Usage: node --test server/test/stakes-kub.test.ts   (needs `npm install` in contracts/ for its hardhat node;
// skipped without it)
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createWalletClient, encodeFunctionData, getAddress, http, toFunctionSelector, type Abi, type PublicClient } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import type { Address, Hex } from '@killpot/shared'
import { duelPotAbi, playBoxAbi, playVaultAbi } from '@killpot/shared/playbox'
import { createKubStakes, KubStakeError, kubStakeErrorText, testClient } from '../src/chain/stakes-kub.ts'
import { stakeErrorText, type KubStakePort } from '../src/chain/stakes.ts'
import { kubChain } from '../src/chain/network.ts'

const root = new URL('../../', import.meta.url).pathname
const hardhat = `${root}contracts/node_modules/.bin/hardhat`
const skip = existsSync(hardhat) ? false : 'contracts/node_modules is not installed (cd contracts && npm install)'
const PORT = 8561 + Math.floor(Math.random() * 300)
const URL_ = `http://127.0.0.1:${PORT}`
const U = (x: number) => BigInt(Math.round(x * 1e6))
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/kub-box-contracts.json', import.meta.url), 'utf8')) as
  Record<'PlayVault' | 'KillpotDuelPot' | 'MockUSDT', { abi: Abi; bytecode: Hex }>

let node: ChildProcess | null = null
let client: PublicClient
const keys = { owner: generatePrivateKey(), server: generatePrivateKey(), a: generatePrivateKey(), b: generatePrivateKey(), c: generatePrivateKey() }
const acct = (k: Hex) => privateKeyToAccount(k)
const wallet = (k: Hex) => createWalletClient({ account: acct(k), chain: kubChain('testnet'), transport: http(URL_, { fetchOptions: { headers: { connection: 'close' } } }) })
let usdt: Address, pot: Address, vault: Address

async function write(k: Hex, address: Address, abi: Abi, functionName: string, args: unknown[] = []) {
  const hash = await wallet(k).writeContract({ address, abi, functionName, args } as never)
  const r = await client.waitForTransactionReceipt({ hash, pollingInterval: 50 })
  assert.equal(r.status, 'success', `${functionName} failed`)
  return hash
}
async function read<T>(address: Address, abi: Abi, functionName: string, args: unknown[] = []): Promise<T> {
  return client.readContract({ address, abi, functionName, args } as never) as Promise<T>
}
async function deploy(k: Hex, name: keyof typeof fixtures, args: unknown[] = []): Promise<Address> {
  const hash = await wallet(k).deployContract({ abi: fixtures[name].abi, bytecode: fixtures[name].bytecode, args } as never)
  const r = await client.waitForTransactionReceipt({ hash, pollingInterval: 50 })
  return getAddress(r.contractAddress!)
}

/** A player with USDT in their box and a session for `sessionKey`, as the deposit screen leaves them. */
async function player(k: Hex, sessionKey: Hex, deposit = 3, limit = 2) {
  await write(keys.owner, usdt, fixtures.MockUSDT.abi, 'mint', [acct(k).address, U(10)])
  await write(k, usdt, fixtures.MockUSDT.abi, 'approve', [vault, U(deposit)])
  const now = Number((await client.getBlock()).timestamp)
  const session = { key: acct(sessionKey).address, expiry: BigInt(now + 3600), kubLimit: 0n, usdtLimit: U(limit), gas: 0n, games: [pot] }
  await write(k, vault, playVaultAbi as Abi, 'deposit', [U(deposit), session])
  return getAddress(await read<Address>(vault, playVaultAbi as Abi, 'boxOf', [acct(k).address]))
}

/** What the browser does with `stake-tx`: sign the prepared call with the session key. No wallet prompt. */
async function sign(sessionKey: Hex, prepared: string): Promise<Hex> {
  const p = JSON.parse(prepared)
  const m = p.message
  return acct(sessionKey).signTypedData({
    domain: p.domain, types: p.types, primaryType: 'Call',
    message: { target: m.target, value: BigInt(m.value), usdtApprove: BigInt(m.usdtApprove), data: m.data, nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) },
  })
}

const usdtOf = (a: Address) => read<bigint>(usdt, fixtures.MockUSDT.abi, 'balanceOf', [a])
const duel = async (id: Hex) => {
  const [playerA, playerB, stake, , status] = await read<[Address, Address, bigint, bigint, number]>(pot, duelPotAbi as Abi, 'duels', [id])
  return { playerA, playerB, stake, status: Number(status) }
}
let n = 0
const duelId = () => `0x${(++n).toString(16).padStart(4, '0')}${'ab'.repeat(30)}` as Hex

function port(over: Partial<Parameters<typeof createKubStakes>[0]> = {}): KubStakePort {
  return createKubStakes({ network: 'testnet', client, vault, pot, usdt, key: keys.server, amount: '1.00', pollingMs: 50, ...over })
}

async function stakeBoth(s: KubStakePort, id: Hex, seats: [Address, Hex][]) {
  for (const [box, key] of seats) {
    const prepared = await s.prepare(id, box)
    const tx = await s.submit(id, box, await sign(key, prepared), prepared)
    assert.match(tx, /^0x[0-9a-f]{64}$/)
  }
}

let boxA: Address, boxB: Address, boxC: Address
const sk = { a: generatePrivateKey(), b: generatePrivateKey(), c: generatePrivateKey() }

before(async () => {
  if (skip) return
  node = spawn(hardhat, ['node', '--hostname', '127.0.0.1', '--port', String(PORT)], {
    cwd: `${root}contracts`, env: { ...process.env, LOCAL_CHAIN_ID: '25925' }, stdio: 'ignore',
  })
  client = testClient('testnet', URL_)
  for (let i = 0; ; i++) {
    try { await client.getChainId(); break } catch { if (i > 120) throw new Error('local chain did not start'); await new Promise((r) => setTimeout(r, 250)) }
  }
  for (const k of Object.values(keys)) await client.request({ method: 'hardhat_setBalance' as never, params: [acct(k).address, '0x56BC75E2D63100000'] as never })
  usdt = await deploy(keys.owner, 'MockUSDT')
  pot = await deploy(keys.owner, 'KillpotDuelPot', [acct(keys.owner).address, acct(keys.server).address, usdt, U(1)])
  const limits = {
    depositCapKub: 10n ** 19n, depositCapUsdt: U(20), boxCapKub: 10n ** 20n, boxCapUsdt: U(50),
    sessionCapKub: 10n ** 19n, sessionCapUsdt: U(20), gasCapKub: 10n ** 17n, maxSessionLength: 86400n,
  }
  vault = await deploy(keys.owner, 'PlayVault', [acct(keys.owner).address, usdt, limits])
  await write(keys.owner, vault, playVaultAbi as Abi, 'setAllowed', [pot, [toFunctionSelector('join(bytes32)'), toFunctionSelector('refund(bytes32)')], true])
  boxA = await player(keys.a, sk.a)
  boxB = await player(keys.b, sk.b)
  boxC = await player(keys.c, sk.c)
})

after(() => { node?.kill() })

test('both stakes go in from the boxes, sent by the server; the winner\'s box gets the pot and the player takes it out', { skip }, async () => {
  const s = port()
  const id = duelId()
  const before = { a: await usdtOf(boxA), b: await usdtOf(boxB) }
  const serverStart = await client.getBalance({ address: acct(keys.server).address })
  // both at once, as in a real room: the server's sends must not trip over each other
  await Promise.all([[boxA, sk.a], [boxB, sk.b]].map(async ([box, key]) => {
    const prepared = await s.prepare(id, box as Address)
    return s.submit(id, box as Address, await sign(key as Hex, prepared), prepared)
  }))
  const d = await duel(id)
  assert.equal(d.status, 2) // Locked
  assert.deepEqual(new Set([d.playerA, d.playerB]), new Set([boxA, boxB]))
  assert.equal(await usdtOf(boxA), before.a - U(1))
  assert.ok((await client.getBalance({ address: acct(keys.server).address })) < serverStart, 'the server paid the fees')

  const r = await s.close(id, boxA)
  assert.equal(r.status, 'paid')
  assert.equal(r.winner, boxA)
  assert.equal(r.pot, U(2))
  assert.equal(r.recordable, false)
  assert.equal(await usdtOf(boxA), before.a + U(1))
  assert.equal(await usdtOf(boxB), before.b - U(1))

  const wallet = await usdtOf(acct(keys.a).address)
  const inBox = await usdtOf(boxA)
  await write(keys.a, boxA, playBoxAbi as Abi, 'withdrawAll')
  assert.equal(await usdtOf(acct(keys.a).address), wallet + inBox)
  assert.equal(await usdtOf(boxA), 0n)
})

test('a draw gives both stakes back to the boxes', { skip }, async () => {
  const s = port()
  const id = duelId()
  const before = { b: await usdtOf(boxB), c: await usdtOf(boxC) }
  await stakeBoth(s, id, [[boxB, sk.b], [boxC, sk.c]])
  const r = await s.close(id, null)
  assert.equal(r.status, 'refunded')
  assert.equal((await duel(id)).status, 4)
  assert.equal(await usdtOf(boxB), before.b)
  assert.equal(await usdtOf(boxC), before.c)
})

test('only one stake in: it goes back, whoever the room names as winner', { skip }, async () => {
  const s = port()
  const id = duelId()
  const before = await usdtOf(boxC)
  await stakeBoth(s, id, [[boxC, sk.c]])
  assert.equal((await duel(id)).status, 1)
  const r = await s.close(id, boxC)
  assert.equal(r.status, 'refunded')
  assert.equal(await usdtOf(boxC), before)
  // a duel nobody staked: nothing to send
  assert.deepEqual(await s.close(duelId(), null), { status: 'refunded', tx: null, pot: 0n, outcome: 2, winner: '', recordable: false })
})

test('a changed call is refused before anything is sent: other duel, other target, more USDT, other box', { skip }, async () => {
  const s = port()
  const id = duelId()
  const prepared = await s.prepare(id, boxC)
  const sig = await sign(sk.c, prepared)
  const nonce = await client.getTransactionCount({ address: acct(keys.server).address })
  const p = JSON.parse(prepared)
  const changed = [
    { ...p, duelId: duelId() },
    { ...p, message: { ...p.message, target: boxB } },
    { ...p, message: { ...p.message, usdtApprove: String(U(2)) } },
    { ...p, message: { ...p.message, data: encodeFunctionData({ abi: duelPotAbi, functionName: 'join', args: [duelId()] }) } },
    { ...p, domain: { ...p.domain, verifyingContract: boxB } },
  ]
  for (const c of changed) {
    await assert.rejects(s.submit(id, boxC, sig, JSON.stringify(c)), (e: Error) => e instanceof KubStakeError && /Something changed/.test(kubStakeErrorText(e)!))
  }
  await assert.rejects(s.submit(id, boxB, sig, prepared), KubStakeError) // prepared for C, sent as B
  await assert.rejects(s.submit(id, boxC, 'nonsense', prepared), KubStakeError)
  // a key with no session in that box: the chain would refuse it, so the server never sends it
  const stranger = await sign(generatePrivateKey(), prepared)
  await assert.rejects(s.submit(id, boxC, stranger, prepared), (e: Error) => /session has ended/.test(stakeErrorText(e)))
  assert.equal(await client.getTransactionCount({ address: acct(keys.server).address }), nonce, 'nothing was sent')
  assert.equal((await duel(id)).status, 0)
})

test('the shown stake must be the pot\'s stake, or nobody is asked to sign', { skip }, async () => {
  await assert.rejects(port({ amount: '0.50' }).prepare(duelId(), boxC), (e: Error) => /stake has changed/.test(stakeErrorText(e)))
})

test('lost answers: the stake and the payout still count when the chain has them', { skip }, async () => {
  // A client that sends but then "loses" the node's answer, like a busy RPC.
  const lossy = new Proxy(client, {
    get(target, prop, recv) {
      if (prop === 'sendRawTransaction') {
        return async (args: { serializedTransaction: Hex }) => {
          await target.sendRawTransaction(args)
          throw new Error('fetch failed: socket hang up')
        }
      }
      return Reflect.get(target, prop, recv)
    },
  }) as PublicClient
  const s = port({ client: lossy })
  const id = duelId()
  const kb = generatePrivateKey(), kc = generatePrivateKey()
  await player(keys.b, kb, 1, 1)
  await player(keys.c, kc, 1, 1)
  const before = await usdtOf(boxB)
  await stakeBoth(s, id, [[boxB, kb], [boxC, kc]])
  assert.equal((await duel(id)).status, 2)
  const r = await s.close(id, boxB)
  assert.equal(r.status, 'paid')
  assert.match(r.tx ?? '', /^0x[0-9a-f]{64}$/)
  assert.equal(await usdtOf(boxB), before + U(1))
  // and a second close after a lost one finds it done instead of paying twice
  const again = await port().close(id, boxB)
  assert.equal(again.status, 'paid')
  assert.equal(again.tx, null)
})

test('the session limit holds: a box can\'t stake more than its session allows', { skip }, async () => {
  const s = port()
  // A's session allowed 2 USDT and A staked 1 in the first test; A deposits again with a 1 USDT session
  const k = generatePrivateKey()
  await player(keys.a, k, 1, 1)
  const id1 = duelId(), id2 = duelId()
  let prepared = await s.prepare(id1, boxA)
  await s.submit(id1, boxA, await sign(k, prepared), prepared)
  prepared = await s.prepare(id2, boxA)
  await assert.rejects(s.submit(id2, boxA, await sign(k, prepared), prepared), (e: Error) => /limit is used up/.test(stakeErrorText(e)))
  await s.close(id1, null)
})

test('the port says what the browser needs', { skip }, () => {
  const s = port()
  assert.equal(s.chain, 'kub')
  assert.equal(s.kub?.chainId, 25925)
  assert.equal(s.kub?.pot, pot)
  assert.equal(s.kub?.vault, vault)
  assert.ok(s.isWallet(boxA))
  assert.ok(!s.isWallet('A1TEX1nhdK75FiZ1V8T7D2wcgXokUbqdU28NzGDdZMZG'))
})
