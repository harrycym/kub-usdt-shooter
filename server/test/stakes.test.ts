// Staked duels: the room with a stand-in Solana escrow. The real program is tested in solana/test.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEY, TICK_RATE, type ChainPort, type DuelState, type RoomEvent, type RoomMessage, type SolanaDuelRecord } from '@killpot/shared'
import { Room } from '../src/room/room.ts'
import type { StakePayout, StakePort } from '../src/chain/stakes.ts'

const unexpected = (): never => assert.fail('Guest play must not use the arena')
const WALLET_A = 'A1TEX1nhdK75FiZ1V8T7D2wcgXokUbqdU28NzGDdZMZG'
const WALLET_B = 'BqSJcqCrF3UDxw4hXSBy2hZJ1Ef2Q52fc5UN6P7QY1ue'
const HASH = 'GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi'
const flush = () => new Promise((r) => setImmediate(r))

/**
 * A stand-in escrow. The room never calls Solana: the tests play the browsers, which hold the
 * "chain" here (who staked) and read the duel account as JSON.
 */
function fakeStakes() {
  const calls = { prepare: [] as string[], check: [] as string[], close: [] as (string | null)[] }
  const chain = { staked: [] as string[] }
  const port: StakePort = {
    chain: 'solana',
    network: 'devnet',
    isWallet: (w) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w),
    amount: '0.10',
    rpcUrl: 'https://rpc.example',
    accountOf: () => 'DuelAccount1111111111111111111111111111111',
    prepare(_duelId, wallet, blockhash) {
      assert.equal(blockhash, HASH)
      calls.prepare.push(wallet)
      return `prepared-for-${wallet}`
    },
    check(wallet, signed, prepared) {
      calls.check.push(wallet)
      assert.equal(prepared, `prepared-for-${wallet}`)
      if (signed !== `signed:${prepared}`) throw new Error('The wallet changed the transaction')
      return `stake-sig-${wallet.slice(0, 4)}`
    },
    close(_duelId, account, wallets, winner, blockhash): StakePayout {
      assert.equal(blockhash, HASH)
      calls.close.push(winner)
      const d = JSON.parse(account) as { players: string[] }
      if (!d.players.every((p) => wallets.includes(p))) throw new Error('Unknown player in the duel')
      const n = calls.close.length
      if (winner && d.players.length === 2) {
        return { tx: `payout-tx-${n}`, signature: `payout-sig-${n}`, status: 'paid', pot: 200_000n, outcome: winner === d.players[0] ? 0 : 1, winner }
      }
      return { tx: `refund-tx-${n}`, signature: `refund-sig-${n}`, status: 'refunded', pot: 100_000n * BigInt(d.players.length), outcome: 2, winner: '' }
    },
  }
  return { port, calls, chain }
}

function setup(stakes: StakePort) {
  const records: SolanaDuelRecord[] = []
  const chain: ChainPort = {
    newTicket: unexpected, playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected,
    recordSolanaDuel: async (r) => { records.push(r); return '0xkubrecord' },
  }
  const room = new Room({ name: 'duel-9', chain, stakes })
  const connect = (name: string) => {
    const messages: RoomMessage[] = []
    const id = room.join({ send: (text) => messages.push(JSON.parse(text)), close: () => room.leave(id) })
    room.message(id, JSON.stringify({ t: 'hello', name }))
    return {
      id, messages,
      events: () => messages.flatMap((m) => (m.t === 's' ? m.ev ?? [] : [])),
      duels: () => messages.flatMap((m) => (m.t === 's' ? (m.ev ?? []).filter((e): e is Extract<RoomEvent, { e: 'duel' }> => e.e === 'duel').map((e) => e.duel) : [])),
      send: (m: object) => room.message(id, JSON.stringify(m)),
    }
  }
  const a = connect('A')
  room.tick()
  const b = connect('B')
  room.tick()
  return { room, a, b, records }
}

type Seat = ReturnType<typeof setup>['a']

/** What the phone does: ask with a blockhash, sign the tx in the wallet, hand it back, send it, say how it went. */
function stake(room: Room, seat: Seat, wallet: string, chain?: { staked: string[] }, land: { ok: boolean; reason?: string } = { ok: true }) {
  seat.send({ t: 'stake', wallet, blockhash: HASH })
  room.tick()
  const tx = seat.events().filter((e) => e.e === 'stake-tx').at(-1)
  assert(tx && tx.e === 'stake-tx', 'got a transaction to sign')
  seat.send({ t: 'staked', tx: `signed:${tx.tx}` })
  room.tick()
  if (land.ok && chain) chain.staked.push(wallet)
  seat.send({ t: 'stake-sent', ...land })
  room.tick()
}

/** What a browser does while the stake is `paying`: read the duel account, get the signed payout, send it, report it. */
async function pay(room: Room, seat: Seat, chain: { staked: string[] }) {
  seat.send({ t: 'stake-close', duel: chain.staked.length ? JSON.stringify({ players: chain.staked }) : null, blockhash: HASH })
  room.tick()
  const payout = seat.events().filter((e) => e.e === 'stake-payout').at(-1)
  if (payout?.e !== 'stake-payout') return null
  const sig = payout.tx.replace('-tx-', '-sig-')
  seat.send({ t: 'stake-paid', tx: sig })
  await flush()
  room.tick()
  return sig
}

function play(room: Room, a: Seat, b: Seat) {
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
}

/** Both clients keep sending (as the game does every frame), so nobody is kicked for silence. */
function wait(room: Room, seats: Seat[], seconds: number) {
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    for (const s of seats) room.message(s.id, JSON.stringify({ t: 'i', s: room.step + 1, v: room.step, c: [[0, 0, 0, 0, 0]] }))
    room.tick()
  }
}

const last = (duels: DuelState[]) => duels.at(-1)!

test('with Solana settings a full duel first collects both stakes, then plays', () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  const s = last(a.duels())
  assert.equal(s.phase, 'staking')
  assert.equal(s.stake?.amount, '0.10')
  assert.equal(s.stake?.network, 'devnet')
  assert.equal(s.stake?.rpc, 'https://rpc.example', 'the browsers get the RPC to use')
  assert.equal(s.stake?.account, 'DuelAccount1111111111111111111111111111111')
  assert.match(s.stake!.duelId, /^0x[0-9a-f]{64}$/)
  assert.deepEqual(s.stake?.seats.map((x) => x.status), ['waiting', 'waiting'])
  assert.equal(s.funds, undefined, 'no simulated funds in a staked duel')
  for (let i = 0; i < 5 * TICK_RATE; i++) room.tick()
  assert(room.players.every((p) => !p.alive), 'nobody spawns before both stakes are in')

  stake(room, a, WALLET_A, chain)
  assert.equal(b.events().filter((e) => e.e === 'stake-tx').length, 0, 'the transaction is private')
  assert.deepEqual(last(b.duels()).stake?.seats.map((x) => x.status), ['in', 'waiting'])
  assert.equal(last(b.duels()).phase, 'staking')

  stake(room, b, WALLET_B, chain)
  const playing = last(a.duels())
  assert.equal(playing.phase, 'playing')
  assert.equal(playing.stake?.status, 'locked')
  assert.deepEqual(playing.stake?.seats.map((x) => x.tx), ['stake-sig-A1TE', 'stake-sig-BqSJ'])
  assert.deepEqual(calls.prepare, [WALLET_A, WALLET_B])
  room.tick()
  assert(room.players.every((p) => p.alive), 'both spawn')
})

test('a signed stake counts only once its browser says it landed', () => {
  const { port } = fakeStakes()
  const { room, a } = setup(port)
  a.send({ t: 'stake', wallet: WALLET_A, blockhash: HASH })
  room.tick()
  const tx = a.events().find((e) => e.e === 'stake-tx')
  assert(tx?.e === 'stake-tx')
  a.send({ t: 'staked', tx: `signed:${tx.tx}` })
  room.tick()
  assert.equal(last(a.duels()).stake?.seats[0].status, 'sending')
  a.send({ t: 'stake-sent', ok: true })
  room.tick()
  assert.equal(last(a.duels()).stake?.seats[0].status, 'in')
})

test('the winner is paid on Solana and the result is written on KUB', async () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b, records } = setup(port)
  stake(room, a, WALLET_A, chain)
  stake(room, b, WALLET_B, chain)
  play(room, a, b)
  const finished = last(a.duels())
  assert.equal(finished.phase, 'finished')
  assert.equal(finished.winner, a.id)
  assert.equal(finished.stake?.status, 'paying')
  const sig = await pay(room, b, chain)
  assert.equal(a.events().filter((e) => e.e === 'stake-payout').length, 1, 'every browser gets the payout to send')
  const paid = last(b.duels())
  assert.equal(paid.stake?.status, 'paid')
  assert.equal(paid.stake?.payoutTx, sig)
  assert.equal(paid.stake?.kubTx, '0xkubrecord')
  assert.deepEqual(calls.close, [WALLET_A])
  assert.deepEqual(records, [{ duelId: paid.stake!.duelId, outcome: 0, winner: WALLET_A, pot: '200000', solanaTx: sig, network: 'devnet' }])
})

test('if the stakes are not both in on time, every stake goes back', async () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  wait(room, [a, b], 121)
  const s = last(b.duels())
  assert.equal(s.phase, 'finished')
  assert.equal(s.reason, 'unstaked')
  assert.equal(s.winner, null)
  assert.equal(s.stake?.status, 'paying')
  const sig = await pay(room, a, chain)
  assert.deepEqual(calls.close, [null])
  assert.equal(last(a.duels()).stake?.status, 'refunded')
  assert.equal(last(a.duels()).stake?.payoutTx, sig)
})

test('when nobody staked, there is nothing to pay', () => {
  const { port, calls } = fakeStakes()
  const { room, a, b } = setup(port)
  wait(room, [a, b], 121)
  assert.equal(last(a.duels()).stake?.status, 'refunded')
  assert.equal(last(a.duels()).stake?.payoutTx, undefined)
  assert.deepEqual(calls.close, [])
})

test('a rival who leaves during staking ends the duel with a refund', async () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  room.leave(b.id)
  room.tick()
  assert.equal(last(a.duels()).reason, 'disconnect')
  await pay(room, a, chain)
  assert.deepEqual(calls.close, [null])
  assert.equal(last(a.duels()).stake?.status, 'refunded')
})

test('the payout waits for a stake still being sent', async () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  b.send({ t: 'stake', wallet: WALLET_B, blockhash: HASH })
  room.tick()
  const tx = b.events().find((e) => e.e === 'stake-tx')
  assert(tx?.e === 'stake-tx')
  b.send({ t: 'staked', tx: `signed:${tx.tx}` })
  room.leave(b.id) // gone mid-send: its stake may still land
  room.tick()
  a.send({ t: 'stake-close', duel: JSON.stringify({ players: [WALLET_A] }), blockhash: HASH })
  room.tick()
  assert.deepEqual(calls.close, [], 'no payout while the other stake may still land')
  wait(room, [a], 76)
  chain.staked.push(WALLET_B) // it did land
  await pay(room, a, chain)
  assert.deepEqual(calls.close, [null], 'refunds both')
})

test('a duel account that is gone means nothing is left to pay', () => {
  const { port, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  room.leave(b.id)
  room.tick()
  chain.staked.length = 0 // say A's stake did not land after all
  a.send({ t: 'stake-close', duel: null, blockhash: HASH })
  room.tick()
  assert.equal(last(a.duels()).stake?.status, 'refunded')
  assert.equal(last(a.duels()).stake?.payoutTx, undefined)
})

test('repeated asks get the same signed payout until it may have expired', () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  room.leave(b.id)
  room.tick()
  const ask = () => a.send({ t: 'stake-close', duel: JSON.stringify({ players: [WALLET_A] }), blockhash: HASH })
  ask()
  ask()
  room.tick()
  assert.equal(calls.close.length, 1)
  const txs = a.events().filter((e) => e.e === 'stake-payout').map((e) => e.e === 'stake-payout' && e.tx)
  assert.deepEqual(txs, ['refund-tx-1', 'refund-tx-1'])
  wait(room, [a], 31)
  ask()
  room.tick()
  assert.equal(calls.close.length, 2, 'signed again on a fresh blockhash')
})

test('a browser cannot claim a payout the server did not sign, or slip in another player', () => {
  const { port, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  room.leave(b.id)
  room.tick()
  a.send({ t: 'stake-paid', tx: 'made-up-sig' })
  a.send({ t: 'stake-close', duel: JSON.stringify({ players: ['Mallory1111111111111111111111111111111111'] }), blockhash: HASH })
  room.tick()
  assert.equal(last(a.duels()).stake?.status, 'paying')
  assert.equal(a.events().filter((e) => e.e === 'stake-payout').length, 0)
})

test('a failed stake tells only that player, and they can try again', () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain, { ok: false, reason: 'Not enough USDT in this wallet' })
  const err = a.events().find((e) => e.e === 'stake-error')
  assert(err && err.e === 'stake-error')
  assert.equal(err.reason, 'Not enough USDT in this wallet')
  assert.equal(b.events().filter((e) => e.e === 'stake-error').length, 0)
  assert.equal(last(b.duels()).stake?.seats[0].status, 'failed')
  stake(room, a, WALLET_A, chain)
  assert.equal(last(b.duels()).stake?.seats[0].status, 'in')
  assert.deepEqual(calls.check, [WALLET_A, WALLET_A])
})

test('a wallet that changed the transaction is refused', () => {
  const { port } = fakeStakes()
  const { room, a } = setup(port)
  a.send({ t: 'stake', wallet: WALLET_A, blockhash: HASH })
  room.tick()
  a.send({ t: 'staked', tx: 'something else' })
  room.tick()
  const err = a.events().find((e) => e.e === 'stake-error')
  assert(err?.e === 'stake-error')
  assert.equal(err.reason, 'The wallet changed the transaction. Try again.')
  assert.equal(last(a.duels()).stake?.seats[0].status, 'failed')
})

test('both seats cannot use the same wallet, and junk is ignored', () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  b.send({ t: 'stake', wallet: WALLET_A, blockhash: HASH })
  room.tick()
  assert.equal(b.events().find((e) => e.e === 'stake-error')?.e, 'stake-error')
  b.send({ t: 'stake', wallet: 'not a wallet', blockhash: HASH })
  b.send({ t: 'stake', wallet: WALLET_B })
  b.send({ t: 'staked', tx: 'nothing prepared' })
  b.send({ t: 'stake-sent', ok: true })
  a.send({ t: 'stake', wallet: WALLET_B, blockhash: HASH }) // already in
  room.tick()
  assert.deepEqual(calls.prepare, [WALLET_A])
  assert.deepEqual(calls.check, [WALLET_A])
  assert.equal(last(a.duels()).stake?.seats[1].status, 'waiting')
})

test('the finished duel stays open while waiting for the payout, then gives up', () => {
  const { port, chain } = fakeStakes()
  const { room, a, b } = setup(port)
  stake(room, a, WALLET_A, chain)
  room.leave(b.id)
  room.tick()
  wait(room, [a], 30)
  assert.equal(room.players.length, 1, 'still open while paying')
  wait(room, [a], 70)
  assert.equal(last(a.duels()).stake?.status, 'failed', 'nobody sent it: the escrow deadline refunds it')
})

test('without Solana settings the duel is simulated as before', () => {
  const room = new Room({ name: 'duel-3', chain: { newTicket: unexpected, playerOfTicket: unexpected, recordKill: unexpected, closeMatch: unexpected, skinsOf: unexpected }, stakes: null })
  const msgs: RoomMessage[] = []
  const id1 = room.join({ send: (t) => msgs.push(JSON.parse(t)), close: () => {} })
  room.message(id1, JSON.stringify({ t: 'hello', name: 'A' }))
  const id2 = room.join({ send: () => {}, close: () => {} })
  room.message(id2, JSON.stringify({ t: 'hello', name: 'B' }))
  room.tick()
  const duel = msgs.flatMap((m) => (m.t === 's' ? m.ev ?? [] : [])).find((e) => e.e === 'duel')
  assert(duel && duel.e === 'duel')
  assert.equal(duel.duel.phase, 'playing')
  assert.equal(duel.duel.funds?.simulated, true)
  assert.equal(duel.duel.stake, undefined)
})

test('a player who cancelled in the wallet can press Stake again', () => {
  const { port, calls, chain } = fakeStakes()
  const { room, a } = setup(port)
  a.send({ t: 'stake', wallet: WALLET_A, blockhash: HASH })
  room.tick()
  // The wallet said no: nothing comes back. The player presses Stake again.
  stake(room, a, WALLET_A, chain)
  assert.deepEqual(calls.prepare, [WALLET_A, WALLET_A])
  assert.equal(last(a.duels()).stake?.seats[0].status, 'in')
})

async function boxStake(room: Room, seat: ReturnType<typeof setup>['a'], wallet: string) {
  seat.send({ t: 'stake', wallet })
  await flush()
  room.tick()
  const tx = seat.events().filter((e) => e.e === 'stake-tx').at(-1)
  assert(tx && tx.e === 'stake-tx', 'got a transaction to sign')
  seat.send({ t: 'staked', tx: `signed:${tx.tx}` })
  await flush()
  room.tick()
}

test('KUB stakes: boxes (0x) are the wallets, the browser learns where they are, and no Solana record is written', async () => {
  const BOX_A = '0x00000000000000000000000000000000000000A1'
  const BOX_B = '0x00000000000000000000000000000000000000B2'
  const calls = { prepare: [] as string[], close: [] as (string | null)[] }
  const kub = { chainId: 25925, rpc: 'https://rpc-testnet.bitkubchain.io', explorer: 'https://testnet.kubscan.com', vault: '0x00000000000000000000000000000000000000F1', pot: '0x00000000000000000000000000000000000000F2', usdt: '0x00000000000000000000000000000000000000F3' } as const
  const kubPort: StakePort = {
    chain: 'kub', network: 'testnet', amount: '0.10', kub,
    isWallet: (w) => /^0x[0-9a-fA-F]{40}$/.test(w),
    async prepare(_id, wallet) {
      calls.prepare.push(wallet)
      return 'prepared-for-' + wallet
    },
    async submit(_id, wallet, signed, prepared) {
      assert.equal(prepared, 'prepared-for-' + wallet)
      assert.equal(signed, 'signed:' + prepared)
      return 'kub-' + wallet
    },
    async close(_id, winner) {
      calls.close.push(winner)
      return { status: 'refunded', tx: 'refund', pot: 200_000n, outcome: 2, winner: '' }
    },
  }
  const { room, a, b, records } = setup(kubPort)
  const s = last(a.duels())
  assert.equal(s.stake?.chain, 'kub')
  assert.deepEqual(s.stake?.kub, kub)
  assert.equal(s.stake?.rpc, undefined)
  assert.equal(s.stake?.account, undefined)
  // a Solana address is not a box
  a.send({ t: 'stake', wallet: WALLET_A })
  await flush()
  room.tick()
  assert.equal(a.events().filter((e) => e.e === 'stake-tx').length, 0)
  assert.deepEqual(calls.prepare, [])
  await boxStake(room, a, BOX_A)
  await boxStake(room, b, BOX_B)
  assert.equal(last(a.duels()).phase, 'playing')
  room.leave(a.id) // a leaver refunds both, like the Solana kind
  for (let i = 0; i < 3; i++) { await flush(); room.tick() }
  assert.deepEqual(calls.close, [null])
  assert.equal(last(b.duels()).stake?.status, 'refunded')
  assert.deepEqual(records, [], 'KUB payouts are on KUB already')
})
