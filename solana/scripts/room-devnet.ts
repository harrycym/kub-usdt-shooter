// End to end on Solana devnet with the game's real room code: two players (no SOL, 1 test USDT each)
// join a duel, each signs their stake like Phantom would, player A scores 3 kills, and the room pays A.
// As in the game, the room never calls Solana: this script plays both browsers (relay.ts) for it.
// The KUB record goes to a stand-in (printed), since the ledger is not deployed yet.
//   node --env-file=.env solana/scripts/room-devnet.ts <programId>    (SOLANA_DEVNET_SEED, see keys.ts)
import assert from 'node:assert/strict'
import { KEY, TICK_RATE, type ChainPort, type RoomEvent, type RoomMessage, type SolanaDuelRecord } from '@killpot/shared'
import { Room } from '../../server/src/room/room.ts'
import { createSolanaStakes } from '../../server/src/chain/stakes.ts'
import {
  Rpc, addrStr, associatedTokenAddress, compileTransaction, deserializeTransaction, explorerTx, fromBase64, ixCreateAta, ixMintTo,
  randomKeypair, serializeTransaction, signTransaction, toBase64, type Keypair,
} from '../src/escrow.ts'
import { stakeRelay } from '../src/relay.ts'
import { devnetKey } from './keys.ts'

const RPC = process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com'
const MINT = addrStr(devnetKey('test-usdt-mint').address)
const programId = process.argv[2] ?? 'EUAVEFz7EVEBqMHEA4mpG587SAgdQgN4GDR58iPgwmMH'

const rpc = new Rpc(RPC)
const admin = devnetKey('admin')
const settler = devnetKey('settler')
const mint = (await import('../src/escrow.ts')).addr(MINT)
const flush = () => new Promise((r) => setTimeout(r, 50))

async function fund(p: Keypair) {
  const { blockhash } = await rpc.latestBlockhash()
  const tx = compileTransaction(admin.address, [ixCreateAta(admin.address, p.address, mint), ixMintTo(mint, associatedTokenAddress(p.address, mint), admin.address, 1_000_000n)], blockhash)
  signTransaction(tx, admin)
  await rpc.sendAndConfirm(tx)
}

const walletA = randomKeypair()
const walletB = randomKeypair()
await fund(walletA)
await fund(walletB)
console.log('players', addrStr(walletA.address), addrStr(walletB.address), '(1 test USDT each, 0 SOL)')

const records: SolanaDuelRecord[] = []
const no = (): never => { throw new Error('not used by guests') }
const chain: ChainPort = { newTicket: no, playerOfTicket: no, recordKill: no, closeMatch: no, skinsOf: no, recordSolanaDuel: async (r) => { records.push(r); return null } }
const stakes = createSolanaStakes({ rpcUrl: RPC, programId, mint: MINT, key: settler, amount: '0.10', network: 'devnet' })
const room = new Room({ name: 'duel-devnet', chain, stakes })

function connect(name: string, wallet: Keypair) {
  const messages: RoomMessage[] = []
  const id = room.join({ send: (t) => messages.push(JSON.parse(t)), close: () => room.leave(id) })
  room.message(id, JSON.stringify({ t: 'hello', name }))
  const events = () => messages.flatMap((m) => (m.t === 's' ? m.ev ?? [] : [])) as RoomEvent[]
  return { id, wallet, events, send: (m: object) => room.message(id, JSON.stringify(m)) }
}
const a = connect('A', walletA)
const b = connect('B', walletB)
room.tick()

const relay = stakeRelay(RPC)
const waitFor = async <T>(get: () => T | undefined, what: string): Promise<T> => {
  for (let i = 0; i < 1200; i++) {
    const v = get()
    if (v !== undefined) return v
    await flush()
    room.tick()
  }
  throw new Error('no ' + what)
}

// The phones: press Stake (with a blockhash), sign in the wallet, hand it back, send it, say it landed.
for (const seat of [a, b]) {
  seat.send({ t: 'stake', wallet: addrStr(seat.wallet.address), blockhash: await relay.blockhash() })
  room.tick()
  const tx = await waitFor(() => { const e = seat.events().find((x) => x.e === 'stake-tx'); return e?.e === 'stake-tx' ? e.tx : undefined }, 'stake tx')
  const signed = deserializeTransaction(fromBase64(tx))
  signTransaction(signed, seat.wallet) // what Phantom does
  const b64 = toBase64(serializeTransaction(signed))
  seat.send({ t: 'staked', tx: b64 })
  room.tick()
  await relay.send(b64)
  seat.send({ t: 'stake-sent', ok: true })
  room.tick()
}
const lastDuel = () => a.events().filter((e) => e.e === 'duel').at(-1) as Extract<RoomEvent, { e: 'duel' }> | undefined
for (let i = 0; i < 1200 && lastDuel()?.duel.phase !== 'playing'; i++) {
  await flush()
  room.tick()
}
const playing = lastDuel()!.duel
assert.equal(playing.phase, 'playing', JSON.stringify(playing))
for (const s of playing.stake!.seats) console.log('stake in', s.wallet, explorerTx(s.tx!))

// The match: A scores 3 kills (positions set directly, as in the room tests).
const [left, right] = room.players
for (let i = 0; i < 60 * TICK_RATE && room.phase === 'play'; i++) {
  const attack = left.kills < 3 && right.alive && room.time >= right.protectedUntil
  if (attack) {
    Object.assign(left.state, { x: -12, y: 0, z: -8 })
    Object.assign(right.state, { x: -7, y: 0, z: -8 })
  }
  for (const id of [a.id, b.id]) {
    const command = [attack && id === a.id ? KEY.fire : 0, 0, 0, -Math.PI / 2, 0]
    room.message(id, JSON.stringify({ t: 'i', s: 2 * i + 1, v: room.step, c: [command, command] }))
  }
  room.tick()
}
console.log('match over: A', left.kills, 'kills, B', right.kills)
// Player B's browser reads the duel account, gets the signed payout, sends it and reports it.
const account = lastDuel()!.duel.stake!.account
b.send({ t: 'stake-close', duel: await relay.account(account), blockhash: await relay.blockhash() })
room.tick()
const payout = await waitFor(() => { const e = b.events().find((x) => x.e === 'stake-payout'); return e?.e === 'stake-payout' ? e.tx : undefined }, 'payout')
b.send({ t: 'stake-paid', tx: await relay.send(payout) })
await waitFor(() => (['paid', 'refunded', 'failed'].includes(lastDuel()!.duel.stake!.status) ? true : undefined), 'paid')
const final = lastDuel()!.duel
console.log('result', final.reason, 'winner seat', final.winner, 'stake', final.stake?.status, final.stake?.payoutTx && explorerTx(final.stake.payoutTx))
const balA = await rpc.tokenBalance(associatedTokenAddress(walletA.address, mint))
const balB = await rpc.tokenBalance(associatedTokenAddress(walletB.address, mint))
console.log('balances A', Number(balA) / 1e6, 'B', Number(balB) / 1e6, '| SOL A', await rpc.balance(walletA.address), 'B', await rpc.balance(walletB.address))
console.log('KUB record the room asked for:', JSON.stringify(records[0]))
assert.equal(final.stake?.status, 'paid')
assert.equal(balA, 1_100_000n)
assert.equal(balB, 900_000n)
console.log(JSON.stringify({ duelId: final.stake!.duelId, stakeA: playing.stake!.seats[0].tx, stakeB: playing.stake!.seats[1].tx, payout: final.stake!.payoutTx, playerA: addrStr(walletA.address), playerB: addrStr(walletB.address) }))
process.exit(0)
