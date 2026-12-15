// Runs the real program on a local Solana chain (solana-test-validator) and checks every rule.
// Needs: cargo build-sbf (program/target/deploy/killpot_escrow.so) and solana-test-validator on PATH.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  OUTCOME,
  Rpc,
  TOKEN_PROGRAM,
  addr,
  addrStr,
  associatedTokenAddress,
  buildJoin,
  compileTransaction,
  configAddress,
  decodeConfig,
  deserializeTransaction,
  duelAddress,
  escrowErrorCode,
  fromBase64,
  ixCreateAccount,
  ixCreateAta,
  ixInitConfig,
  ixInitializeMint2,
  ixJoin,
  ixMintTo,
  ixRefund,
  ixSettle,
  ixTokenTransferChecked,
  ixUpdateConfig,
  newDuelId,
  randomKeypair,
  readConfig,
  readDuel,
  refund,
  serializeTransaction,
  settle,
  settleToWinner,
  signTransaction,
  sleep,
  submitJoin,
  toBase64,
  vaultAddress,
  type Address,
  type Instruction,
  type Keypair,
  type ServerCtx,
} from '../src/escrow.ts'

const here = dirname(fileURLToPath(import.meta.url))
const SO = join(here, '../program/target/deploy/killpot_escrow.so')
const PROGRAM = randomKeypair().address // any address works on a local chain
const PORT = 18000 + Math.floor(Math.random() * 2000)
const TIMEOUT = 60 // shortest allowed deadline, so the "anyone can refund" test runs in about a minute
const USDT = (n: number) => BigInt(Math.round(n * 1_000_000))

let validator: ChildProcess
let rpc: Rpc
const admin = randomKeypair()
const settler = randomKeypair()
const mintKp = randomKeypair()
const mint = mintKp.address
const ids = { programId: PROGRAM, mint }
let ctx: ServerCtx

async function send(feePayer: Keypair, ixs: Instruction[], ...others: Keypair[]): Promise<string> {
  const { blockhash } = await rpc.latestBlockhash()
  const tx = compileTransaction(feePayer.address, ixs, blockhash)
  signTransaction(tx, feePayer, ...others)
  return rpc.sendAndConfirm(tx)
}

async function expectError(p: Promise<unknown>, code: number | RegExp) {
  try {
    await p
  } catch (e) {
    if (typeof code === 'number') assert.equal(escrowErrorCode(e), code, String((e as Error).message) + ' ' + JSON.stringify((e as { data?: unknown }).data ?? '').slice(0, 600))
    else assert.match(String((e as Error).message) + JSON.stringify((e as { data?: unknown }).data ?? ''), code)
    return
  }
  assert.fail('expected the transaction to fail')
}

/** A player with no SOL at all, holding `usdt` test USDT in their associated token account. */
async function newPlayer(usdt: number): Promise<Keypair> {
  const p = randomKeypair()
  const ata = associatedTokenAddress(p.address, mint)
  await send(admin, [ixCreateAta(admin.address, p.address, mint), ixMintTo(mint, ata, admin.address, USDT(usdt))])
  return p
}

const bal = (p: Keypair) => rpc.tokenBalance(associatedTokenAddress(p.address, mint))

/** The full phone flow: the server builds and signs, the player's wallet signs, the server checks and sends. */
async function stake(p: Keypair, duelId: Uint8Array, amount: bigint): Promise<string> {
  const unsigned = await buildJoin(ctx, p.address, duelId, amount)
  const tx = deserializeTransaction(fromBase64(unsigned))
  signTransaction(tx, p) // what Phantom does
  return submitJoin(ctx, toBase64(serializeTransaction(tx)), p.address, unsigned)
}

before(async () => {
  assert.ok(existsSync(SO), 'build the program first: cd program && cargo build-sbf')
  const ledger = mkdtempSync(join(tmpdir(), 'killpot-ledger-'))
  validator = spawn(
    'solana-test-validator',
    [
      '--ledger', ledger, '--reset', '--quiet',
      '--bind-address', '127.0.0.1',
      '--rpc-port', String(PORT),
      '--faucet-port', String(PORT + 300),
      '--gossip-port', String(PORT + 301),
      '--dynamic-port-range', `${PORT + 310}-${PORT + 400}`,
      '--upgradeable-program', addrStr(PROGRAM), SO, addrStr(admin.address),
    ],
    { stdio: 'ignore', detached: true },
  )
  rpc = new Rpc(`http://127.0.0.1:${PORT}`)
  // "healthy" comes before the first slots and the faucet are ready: wait for a few slots.
  for (let i = 0; ; i++) {
    try {
      if ((await rpc.call<number>('getSlot', [{ commitment: 'confirmed' }])) >= 5) break
    } catch {
      // still starting
    }
    if (i > 120) throw new Error('validator did not start')
    await sleep(500)
  }
  await rpc.airdrop(admin.address, 100e9)
  await rpc.airdrop(settler.address, 100e9)
  const rent = await rpc.minimumBalance(82)
  await send(admin, [ixCreateAccount(admin.address, mint, rent, 82, TOKEN_PROGRAM), ixInitializeMint2(mint, 6, admin.address)], mintKp)
  ctx = { rpc, ids, settler }
})

after(() => {
  if (validator?.pid) {
    try {
      process.kill(-validator.pid, 'SIGKILL')
    } catch {
      validator.kill('SIGKILL')
    }
  }
})

// ---------------------------------------------------------------- config

test('only the upgrade authority can create the config', async () => {
  const stranger = randomKeypair()
  await rpc.airdrop(stranger.address, 1e9)
  await expectError(send(stranger, [ixInitConfig(PROGRAM, stranger.address, mint, settler.address, USDT(1), TIMEOUT)]), 2)
})

test('the server key cannot be the admin key', async () => {
  await expectError(send(admin, [ixInitConfig(PROGRAM, admin.address, mint, admin.address, USDT(1), TIMEOUT)]), 15)
})

test('the deadline must be between 1 minute and 1 day', async () => {
  await expectError(send(admin, [ixInitConfig(PROGRAM, admin.address, mint, settler.address, USDT(1), 59)]), 14)
  await expectError(send(admin, [ixInitConfig(PROGRAM, admin.address, mint, settler.address, USDT(1), 86_401)]), 14)
})

test('admin creates the config once', async () => {
  await send(admin, [ixInitConfig(PROGRAM, admin.address, mint, settler.address, USDT(1), TIMEOUT)])
  const cfg = await readConfig(rpc, PROGRAM)
  assert.ok(cfg)
  assert.equal(addrStr(cfg.admin), addrStr(admin.address))
  assert.equal(addrStr(cfg.settler), addrStr(settler.address))
  assert.equal(addrStr(cfg.mint), addrStr(mint))
  assert.equal(cfg.decimals, 6)
  assert.equal(cfg.maxStake, USDT(1))
  assert.equal(cfg.timeoutSec, TIMEOUT)
  await expectError(send(admin, [ixInitConfig(PROGRAM, admin.address, mint, settler.address, USDT(1), TIMEOUT)]), 3)
})

// A duel opened early so its deadline has passed by the time the last test runs.
const lateDuel = newDuelId()
let latePlayer: Keypair

test('setup: open a duel for the deadline test', async () => {
  latePlayer = await newPlayer(1)
  await stake(latePlayer, lateDuel, USDT(0.1))
})

// ---------------------------------------------------------------- join

test('a player with no SOL stakes: the server pays the fee and the rent', async () => {
  const a = await newPlayer(1)
  const duelId = newDuelId()
  const settlerBefore = await rpc.balance(settler.address)
  await stake(a, duelId, USDT(0.1))
  assert.equal(await rpc.balance(a.address), 0, 'player still has no SOL')
  assert.equal(await bal(a), USDT(0.9))
  assert.equal(await rpc.tokenBalance(vaultAddress(PROGRAM, duelId)), USDT(0.1))
  assert.ok((await rpc.balance(settler.address)) < settlerBefore, 'server paid')
  const d = await readDuel(rpc, PROGRAM, duelId)
  assert.ok(d)
  assert.equal(d.status, 'open')
  assert.equal(d.stake, USDT(0.1))
  assert.equal(addrStr(d.playerA), addrStr(a.address))
  assert.equal(d.playerB, null)
  assert.equal(addrStr(d.rentPayer), addrStr(settler.address))
  const slot = await rpc.call<number>('getSlot', [{ commitment: 'confirmed' }])
  const chainNow = await rpc.call<number>('getBlockTime', [slot])
  assert.ok(Math.abs(d.refundAfter - (chainNow + TIMEOUT)) < 20, `deadline ${d.refundAfter} vs chain time ${chainNow} + ${TIMEOUT}`)
})

test('a join needs the game server to co-sign', async () => {
  const a = await newPlayer(1)
  const fake = randomKeypair()
  await rpc.airdrop(fake.address, 1e9)
  await expectError(send(fake, [ixJoin(ids, fake.address, a.address, newDuelId(), USDT(0.1))], a), 1)
})

test('the stake must be above 0 and at most the cap', async () => {
  const a = await newPlayer(5)
  await expectError(stake(a, newDuelId(), USDT(1.01)), 5)
  await expectError(stake(a, newDuelId(), 0n), 5)
})

test('the second player must stake the same amount; nobody joins twice; no third player', async () => {
  const a = await newPlayer(1)
  const b = await newPlayer(1)
  const c = await newPlayer(1)
  const duelId = newDuelId()
  await stake(a, duelId, USDT(0.1))
  await expectError(stake(a, duelId, USDT(0.1)), 8)
  await expectError(stake(b, duelId, USDT(0.2)), 5)
  await stake(b, duelId, USDT(0.1))
  const d = await readDuel(rpc, PROGRAM, duelId)
  assert.equal(d?.status, 'locked')
  assert.equal(addrStr(d!.playerB!), addrStr(b.address))
  await expectError(stake(c, duelId, USDT(0.1)), 7)
  assert.equal(await rpc.tokenBalance(vaultAddress(PROGRAM, duelId)), USDT(0.2))
})

test('the server refuses a transaction the wallet changed', async () => {
  const a = await newPlayer(1)
  const duelId = newDuelId()
  const unsigned = await buildJoin(ctx, a.address, duelId, USDT(0.1))
  const other = await buildJoin(ctx, a.address, duelId, USDT(0.2))
  const tx = deserializeTransaction(fromBase64(other))
  signTransaction(tx, a)
  await assert.rejects(submitJoin(ctx, toBase64(serializeTransaction(tx)), a.address, unsigned), /changed/)
  // and one the player never signed
  await assert.rejects(submitJoin(ctx, unsigned, a.address, unsigned), /Player signature missing/)
})

// ---------------------------------------------------------------- settle

async function lockedDuel(amount = USDT(0.1)) {
  const a = await newPlayer(1)
  const b = await newPlayer(1)
  const duelId = newDuelId()
  await stake(a, duelId, amount)
  await stake(b, duelId, amount)
  return { a, b, duelId }
}

test('the winner gets the whole pot; the server gets the rent back; the duel is closed', async () => {
  const { a, b, duelId } = await lockedDuel()
  const before = await rpc.balance(settler.address)
  const sig = await settleToWinner(ctx, duelId, b.address)
  assert.ok(sig.length > 60)
  assert.equal(await bal(a), USDT(0.9))
  assert.equal(await bal(b), USDT(1.1))
  assert.equal(await readDuel(rpc, PROGRAM, duelId), null)
  assert.equal(await rpc.accountInfo(vaultAddress(PROGRAM, duelId)), null)
  const after = await rpc.balance(settler.address)
  assert.ok(after > before, 'rent came back to the server (more than the fee)')
})

test('player A can win too', async () => {
  const { a, b, duelId } = await lockedDuel()
  await settle(ctx, duelId, OUTCOME.A)
  assert.equal(await bal(a), USDT(1.1))
  assert.equal(await bal(b), USDT(0.9))
})

test('a draw gives both stakes back', async () => {
  const { a, b, duelId } = await lockedDuel()
  await settle(ctx, duelId, OUTCOME.DRAW)
  assert.equal(await bal(a), USDT(1))
  assert.equal(await bal(b), USDT(1))
})

test('only the server can settle', async () => {
  const { a, duelId } = await lockedDuel()
  const d = (await readDuel(rpc, PROGRAM, duelId))!
  const thief = randomKeypair()
  await rpc.airdrop(thief.address, 1e9)
  await expectError(send(thief, [ixSettle(ids, thief.address, duelId, d, OUTCOME.A)]), 1)
  // even player A, who would profit
  await rpc.airdrop(a.address, 1e9)
  await expectError(send(a, [ixSettle(ids, a.address, duelId, d, OUTCOME.A)]), 1)
  await settle(ctx, duelId, OUTCOME.DRAW)
})

test('the pot can only go to the players own token accounts', async () => {
  const { duelId } = await lockedDuel()
  const d = (await readDuel(rpc, PROGRAM, duelId))!
  const thief = await newPlayer(0)
  const thiefAta = associatedTokenAddress(thief.address, mint)
  await expectError(send(settler, [ixSettle(ids, settler.address, duelId, d, OUTCOME.A, thiefAta)]), 10)
  await expectError(send(settler, [ixSettle(ids, settler.address, duelId, d, OUTCOME.B, undefined, thiefAta)]), 10)
  await settle(ctx, duelId, OUTCOME.A)
})

test('the rent can only go back to whoever paid it', async () => {
  const { duelId } = await lockedDuel()
  const d = (await readDuel(rpc, PROGRAM, duelId))!
  const ix = ixSettle(ids, settler.address, duelId, d, OUTCOME.A)
  ix.accounts[7] = { address: randomKeypair().address, signer: false, writable: true }
  await expectError(send(settler, [ix]), 13)
  await settle(ctx, duelId, OUTCOME.A)
})

test('no settle before both players are in', async () => {
  const a = await newPlayer(1)
  const duelId = newDuelId()
  await stake(a, duelId, USDT(0.1))
  await expectError(settle(ctx, duelId, OUTCOME.A), 9)
  await refund(ctx, duelId)
  assert.equal(await bal(a), USDT(1))
})

test('a result code other than A, B or draw is refused', async () => {
  const { duelId } = await lockedDuel()
  const d = (await readDuel(rpc, PROGRAM, duelId))!
  const ix = ixSettle(ids, settler.address, duelId, d, OUTCOME.A)
  ix.data = Uint8Array.of(3, 7)
  await expectError(send(settler, [ix]), 16)
  await settle(ctx, duelId, OUTCOME.DRAW)
})

test('tokens sent straight to the vault go out with the pot, so it always closes', async () => {
  const { a, b, duelId } = await lockedDuel()
  const donor = await newPlayer(1)
  await rpc.airdrop(donor.address, 1e9)
  await send(donor, [ixTokenTransferChecked(associatedTokenAddress(donor.address, mint), mint, vaultAddress(PROGRAM, duelId), donor.address, USDT(0.05), 6)])
  await settle(ctx, duelId, OUTCOME.DRAW)
  assert.equal(await bal(a), USDT(1))
  assert.equal(await bal(b), USDT(1.05))
  assert.equal(await rpc.accountInfo(vaultAddress(PROGRAM, duelId)), null)
})

test('a settled duel cannot be settled again', async () => {
  const { duelId } = await lockedDuel()
  const d = (await readDuel(rpc, PROGRAM, duelId))!
  await settle(ctx, duelId, OUTCOME.A)
  await expectError(send(settler, [ixSettle(ids, settler.address, duelId, d, OUTCOME.A)]), 6)
})

// ---------------------------------------------------------------- refund

test('the server can refund at any time', async () => {
  const { a, b, duelId } = await lockedDuel()
  await refund(ctx, duelId)
  assert.equal(await bal(a), USDT(1))
  assert.equal(await bal(b), USDT(1))
  assert.equal(await readDuel(rpc, PROGRAM, duelId), null)
})

test('anyone else must wait for the deadline', async () => {
  const { duelId } = await lockedDuel()
  const d = (await readDuel(rpc, PROGRAM, duelId))!
  const stranger = randomKeypair()
  await rpc.airdrop(stranger.address, 1e9)
  await expectError(send(stranger, [ixRefund(ids, stranger.address, duelId, d)]), 11)
  await refund(ctx, duelId)
})

// ---------------------------------------------------------------- admin

test('only the admin changes the settings; the server key cannot become admin', async () => {
  const stranger = randomKeypair()
  await rpc.airdrop(stranger.address, 1e9)
  await expectError(send(stranger, [ixUpdateConfig(PROGRAM, stranger.address, stranger.address, USDT(1), TIMEOUT, stranger.address)]), 2)
  await expectError(send(admin, [ixUpdateConfig(PROGRAM, admin.address, settler.address, USDT(1), TIMEOUT, settler.address)]), 15)
})

test('a new server key takes over; open duels keep their stake', async () => {
  const { a, b, duelId } = await lockedDuel()
  const settler2 = randomKeypair()
  await rpc.airdrop(settler2.address, 10e9)
  await send(admin, [ixUpdateConfig(PROGRAM, admin.address, settler2.address, USDT(2), TIMEOUT, admin.address)])
  await expectError(settle(ctx, duelId, OUTCOME.A), 1) // the old key is out
  const ctx2 = { ...ctx, settler: settler2 }
  await settle(ctx2, duelId, OUTCOME.B)
  assert.equal(await bal(a), USDT(0.9))
  assert.equal(await bal(b), USDT(1.1))
  // the old server still gets the rent it paid
  const cfg = decodeConfig((await rpc.accountInfo(configAddress(PROGRAM)))!.data)
  assert.equal(cfg.maxStake, USDT(2))
  // put things back for the last test
  await send(admin, [ixUpdateConfig(PROGRAM, admin.address, settler.address, USDT(1), TIMEOUT, admin.address)])
})

// ---------------------------------------------------------------- deadline (runs last)

test('after the deadline anyone can refund, and the rent still goes back to the server', async () => {
  const d = (await readDuel(rpc, PROGRAM, lateDuel))!
  const waitMs = d.refundAfter * 1000 - Date.now() + 5000
  if (waitMs > 0) await sleep(waitMs)
  const stranger = randomKeypair()
  await rpc.airdrop(stranger.address, 1e9)
  const settlerBefore = await rpc.balance(settler.address)
  // the chain clock can lag the wall clock a little
  for (let i = 0; ; i++) {
    try {
      await send(stranger, [ixRefund(ids, stranger.address, lateDuel, d)])
      break
    } catch (e) {
      if (escrowErrorCode(e) !== 11 || i > 30) throw e
      await sleep(2000)
    }
  }
  assert.equal(await bal(latePlayer), USDT(1))
  assert.equal(await readDuel(rpc, PROGRAM, lateDuel), null)
  assert.ok((await rpc.balance(settler.address)) > settlerBefore)
})

test('addresses are stable', () => {
  assert.equal(addrStr(addr(addrStr(PROGRAM))), addrStr(PROGRAM))
  assert.notEqual(addrStr(duelAddress(PROGRAM, lateDuel)), addrStr(vaultAddress(PROGRAM, lateDuel)))
})
