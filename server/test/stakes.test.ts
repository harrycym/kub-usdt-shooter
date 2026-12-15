// Staked duels: the room with a stand-in Solana escrow. The real program is tested in solana/test.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEY, TICK_RATE, type ChainPort, type DuelState, type RoomEvent, type RoomMessage, type SolanaDuelRecord } from '@killpot/shared'
import { Room } from '../src/room/room.ts'
import type { StakePort, StakeResult } from '../src/chain/stakes.ts'

const unexpected = (): never => assert.fail('Guest play must not use the arena')
const WALLET_A = 'A1TEX1nhdK75FiZ1V8T7D2wcgXokUbqdU28NzGDdZMZG'
const WALLET_B = 'BqSJcqCrF3UDxw4hXSBy2hZJ1Ef2Q52fc5UN6P7QY1ue'
const flush = () => new Promise((r) => setImmediate(r))

function fakeStakes(opts: { failSubmit?: number } = {}) {
  const calls = { prepare: [] as string[], submit: [] as string[], close: [] as (string | null)[] }
  let failures = opts.failSubmit ?? 0
  const staked = new Set<string>()
  const port: StakePort = {
    chain: 'solana',
    network: 'devnet',
    isWallet: (w) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w),
    amount: '0.10',
    async prepare(_duelId, wallet) {
      calls.prepare.push(wallet)
      return `prepared-for-${wallet}`
    },
    async submit(_duelId, wallet, signed, prepared) {
      calls.submit.push(wallet)
      assert.equal(prepared, `prepared-for-${wallet}`)
      if (failures > 0) {
        failures--
        throw new Error('Transaction failed: {"InstructionError":[0,{"Custom":1}]}')
      }
      assert.equal(signed, `signed:${prepared}`)
      staked.add(wallet)
      return `stake-sig-${wallet.slice(0, 4)}`
    },
    async close(_duelId, winner): Promise<StakeResult> {
      calls.close.push(winner)
      const both = staked.size === 2
      if (winner && both) return { status: 'paid', tx: 'payout-sig', pot: 200_000n, outcome: winner === WALLET_A ? 0 : 1, winner }
      return { status: 'refunded', tx: staked.size ? 'refund-sig' : null, pot: 100_000n * BigInt(staked.size), outcome: 2, winner: '' }
    },
  }
  return { port, calls }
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

/** What the phone does: ask, get the tx, sign it in the wallet, send it back. */
async function stake(room: Room, seat: ReturnType<typeof setup>['a'], wallet: string) {
  seat.send({ t: 'stake', wallet })
  await flush()
  room.tick()
  const tx = seat.events().filter((e) => e.e === 'stake-tx').at(-1)
  assert(tx && tx.e === 'stake-tx', 'got a transaction to sign')
  seat.send({ t: 'staked', tx: `signed:${tx.tx}` })
  await flush()
  room.tick()
}

const last = (duels: DuelState[]) => duels.at(-1)!

test('with Solana settings a full duel first collects both stakes, then plays', async () => {
  const { port, calls } = fakeStakes()
  const { room, a, b } = setup(port)
  const s = last(a.duels())
  assert.equal(s.phase, 'staking')
  assert.equal(s.stake?.amount, '0.10')
  assert.equal(s.stake?.network, 'devnet')
  assert.match(s.stake!.duelId, /^0x[0-9a-f]{64}$/)
  assert.deepEqual(s.stake?.seats.map((x) => x.status), ['waiting', 'waiting'])
  assert.equal(s.funds, undefined, 'no simulated funds in a staked duel')
  for (let i = 0; i < 5 * TICK_RATE; i++) room.tick()
  assert(room.players.every((p) => !p.alive), 'nobody spawns before both stakes are in')

  await stake(room, a, WALLET_A)
  assert.equal(b.events().filter((e) => e.e === 'stake-tx').length, 0, 'the transaction is private')
  assert.deepEqual(last(b.duels()).stake?.seats.map((x) => x.status), ['in', 'waiting'])
  assert.equal(last(b.duels()).phase, 'staking')

  await stake(room, b, WALLET_B)
  const playing = last(a.duels())
  assert.equal(playing.phase, 'playing')
  assert.equal(playing.stake?.status, 'locked')
  assert.deepEqual(playing.stake?.seats.map((x) => x.tx), ['stake-sig-A1TE', 'stake-sig-BqSJ'])
  assert.deepEqual(calls.prepare, [WALLET_A, WALLET_B])
  room.tick()
  assert(room.players.every((p) => p.alive), 'both spawn')
})

test('the winner is paid on Solana and the result is written on KUB', async () => {
  const { port, calls } = fakeStakes()
  const { room, a, b, records } = setup(port)
  await stake(room, a, WALLET_A)
  await stake(room, b, WALLET_B)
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
  const finished = last(a.duels())
  assert.equal(finished.phase, 'finished')
  assert.equal(finished.winner, a.id)
  assert.equal(finished.stake?.status, 'paying')
  await flush()
  await flush()
  room.tick()
  const paid = last(b.duels())
  assert.equal(paid.stake?.status, 'paid')
  assert.equal(paid.stake?.payoutTx, 'payout-sig')
  assert.equal(paid.stake?.kubTx, '0xkubrecord')
  assert.deepEqual(calls.close, [WALLET_A])
  assert.deepEqual(records, [{ duelId: paid.stake!.duelId, outcome: 0, winner: WALLET_A, pot: '200000', solanaTx: 'payout-sig', network: 'devnet' }])
})

test('if the stakes are not both in on time, every stake goes back', async () => {
  const { port, calls } = fakeStakes()
  const { room, a, b } = setup(port)
  await stake(room, a, WALLET_A)
  // Both clients keep sending (as the game does every frame) while nobody stakes the second seat.
  for (let i = 0; i < 121 * TICK_RATE; i++) {
    for (const id of [a.id, b.id]) room.message(id, JSON.stringify({ t: 'i', s: i + 1, v: room.step, c: [[0, 0, 0, 0, 0]] }))
    room.tick()
  }
  const s = last(b.duels())
  assert.equal(s.phase, 'finished')
  assert.equal(s.reason, 'unstaked')
  assert.equal(s.winner, null)
  await flush()
  await flush()
  room.tick()
  assert.deepEqual(calls.close, [null])
  assert.equal(last(a.duels()).stake?.status, 'refunded')
  assert.equal(last(a.duels()).stake?.payoutTx, 'refund-sig')
})

test('a rival who leaves during staking ends the duel with a refund', async () => {
  const { port, calls } = fakeStakes()
  const { room, a, b } = setup(port)
  await stake(room, a, WALLET_A)
  room.leave(b.id)
  room.tick()
  assert.equal(last(a.duels()).reason, 'disconnect')
  await flush()
  await flush()
  assert.deepEqual(calls.close, [null])
})

test('a failed stake tells only that player, and they can try again', async () => {
  const { port, calls } = fakeStakes({ failSubmit: 1 })
  const { room, a, b } = setup(port)
  a.send({ t: 'stake', wallet: WALLET_A })
  await flush()
  room.tick()
  const tx = a.events().find((e) => e.e === 'stake-tx')
  assert(tx && tx.e === 'stake-tx')
  a.send({ t: 'staked', tx: `signed:${tx.tx}` })
  await flush()
  room.tick()
  const err = a.events().find((e) => e.e === 'stake-error')
  assert(err && err.e === 'stake-error')
  assert.equal(err.reason, 'Not enough USDT in this wallet')
  assert.equal(b.events().filter((e) => e.e === 'stake-error').length, 0)
  assert.equal(last(b.duels()).stake?.seats[0].status, 'failed')
  await stake(room, a, WALLET_A)
  assert.equal(last(b.duels()).stake?.seats[0].status, 'in')
  assert.deepEqual(calls.submit, [WALLET_A, WALLET_A])
})

test('both seats cannot use the same wallet, and junk is ignored', async () => {
  const { port, calls } = fakeStakes()
  const { room, a, b } = setup(port)
  await stake(room, a, WALLET_A)
  b.send({ t: 'stake', wallet: WALLET_A })
  await flush()
  room.tick()
  assert.equal(b.events().find((e) => e.e === 'stake-error')?.e, 'stake-error')
  b.send({ t: 'stake', wallet: 'not a wallet' })
  b.send({ t: 'staked', tx: 'nothing prepared' })
  a.send({ t: 'stake', wallet: WALLET_B }) // already in
  await flush()
  assert.deepEqual(calls.prepare, [WALLET_A])
  assert.deepEqual(calls.submit, [WALLET_A])
})

test('the finished duel stays open until the payout is known', async () => {
  let release: (r: StakeResult) => void = () => {}
  const { port } = fakeStakes()
  port.close = () => new Promise((r) => { release = r })
  const { room, a, b } = setup(port)
  await stake(room, a, WALLET_A)
  room.leave(b.id)
  room.tick()
  await flush()
  for (let i = 0; i < 30 * TICK_RATE; i++) room.tick()
  assert.equal(room.players.length, 1, 'still open while paying')
  release({ status: 'refunded', tx: 'late-refund', pot: 100_000n, outcome: 2, winner: '' })
  await flush()
  await flush()
  room.tick()
  assert.equal(last(a.duels()).stake?.payoutTx, 'late-refund')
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

test('a player who cancelled in the wallet can press Stake again', async () => {
  const { port, calls } = fakeStakes()
  const { room, a } = setup(port)
  a.send({ t: 'stake', wallet: WALLET_A })
  await flush()
  room.tick()
  // The wallet said no: nothing comes back. The player presses Stake again.
  await stake(room, a, WALLET_A)
  assert.deepEqual(calls.prepare, [WALLET_A, WALLET_A])
  assert.equal(last(a.duels()).stake?.seats[0].status, 'in')
})

test('KUB stakes: boxes (0x) are the wallets, the browser learns where they are, and no Solana record is written', async () => {
  const BOX_A = '0x00000000000000000000000000000000000000A1'
  const BOX_B = '0x00000000000000000000000000000000000000B2'
  const { port, calls } = fakeStakes()
  const kub = { chainId: 25925, rpc: 'https://rpc-testnet.bitkubchain.io', explorer: 'https://testnet.kubscan.com', vault: '0x00000000000000000000000000000000000000F1', pot: '0x00000000000000000000000000000000000000F2', usdt: '0x00000000000000000000000000000000000000F3' } as const
  const kubPort: StakePort = { ...port, chain: 'kub', network: 'testnet', kub, isWallet: (w) => /^0x[0-9a-fA-F]{40}$/.test(w) }
  const { room, a, b, records } = setup(kubPort)
  const s = last(a.duels())
  assert.equal(s.stake?.chain, 'kub')
  assert.deepEqual(s.stake?.kub, kub)
  // a Solana address is not a box
  a.send({ t: 'stake', wallet: WALLET_A })
  await flush()
  room.tick()
  assert.equal(a.events().filter((e) => e.e === 'stake-tx').length, 0)
  assert.deepEqual(calls.prepare, [])
  await stake(room, a, BOX_A)
  await stake(room, b, BOX_B)
  assert.equal(last(a.duels()).phase, 'playing')
  room.leave(a.id) // a leaver refunds both, like the Solana kind
  for (let i = 0; i < 3; i++) { await flush(); room.tick() }
  assert.deepEqual(calls.close, [null])
  assert.equal(last(b.duels()).stake?.status, 'refunded')
  assert.deepEqual(records, [], 'KUB payouts are on KUB already')
})
