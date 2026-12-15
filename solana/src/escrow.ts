// Killpot duel stakes on Solana: the client for the killpot-escrow program.
//
// Server side (holds the settler key, pays every Solana fee and the rent):
//   const tx = await buildJoin(...)          -> base64 tx, already signed by the server
//   (the player's wallet signs it)            -> see wallet.ts
//   const sig = await submitJoin(...)        -> checks the player's signature, sends, waits
//   const sig = await settle(...)            -> pays the winner (or a draw refunds both)
//   const sig = await refund(...)            -> gives both stakes back
//   const d = await readDuel(...)            -> who is in, the stake, the deadline
//
// Without a network on the server (joinTransaction, checkJoin, closeTransaction): the players'
// browsers fetch the blockhash and the duel account and send what the server signed.
import {
  type Address,
  type Instruction,
  type Keypair,
  type Transaction,
  Rpc,
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM,
  UPGRADEABLE_LOADER,
  addr,
  addrStr,
  associatedTokenAddress,
  bytes,
  compileTransaction,
  deserializeTransaction,
  findProgramAddress,
  fromBase64,
  isSigned,
  meta,
  sameAddr,
  serializeTransaction,
  signTransaction,
  toBase64,
  transactionId,
} from './solana.ts'

export * from './solana.ts'

const enc = new TextEncoder()
const IX = { initConfig: 0, updateConfig: 1, join: 2, settle: 3, refund: 4 } as const
export const OUTCOME = { A: 0, B: 1, DRAW: 2 } as const
export type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME]

/** Program errors (custom error codes) in plain words. */
export const ESCROW_ERRORS: Record<number, string> = {
  1: 'Only the game server can do this',
  2: 'Only the admin can do this',
  3: 'Wrong or missing config',
  4: 'Wrong token',
  5: 'Wrong stake amount',
  6: 'Unknown duel',
  7: 'This duel already has two players',
  8: 'You are already in this duel',
  9: 'The duel needs two players first',
  10: 'Wrong token account for this player',
  11: 'Too early to refund: wait for the deadline',
  12: 'Wrong vault',
  13: 'Rent must go back to the account that paid it',
  14: 'Timeout out of range',
  15: 'The server key cannot be the admin key',
  16: 'Unknown result',
}

/** Turns a failed transaction error into the program's error code, if any. */
export function escrowErrorCode(e: unknown): number | undefined {
  const s = JSON.stringify((e as { txError?: unknown; data?: unknown })?.txError ?? (e as { data?: unknown })?.data ?? '')
  const m = s.match(/"Custom":(\d+)/)
  return m ? Number(m[1]) : undefined
}

// ---------------------------------------------------------------- addresses

export type EscrowIds = { programId: Address; mint: Address }

export function configAddress(programId: Address): Address {
  return findProgramAddress([enc.encode('config')], programId)[0]
}

export function duelAddress(programId: Address, duelId: Uint8Array): Address {
  return findProgramAddress([enc.encode('duel'), duelId], programId)[0]
}

export function vaultAddress(programId: Address, duelId: Uint8Array): Address {
  return findProgramAddress([enc.encode('vault'), duelId], programId)[0]
}

export function programDataAddress(programId: Address): Address {
  return findProgramAddress([programId], UPGRADEABLE_LOADER)[0]
}

/** A fresh random duel id (32 bytes). Keep it as hex in the game. */
export function newDuelId(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32))
}

export function duelIdFromHex(hex: string): Uint8Array {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex
  if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error('A duel id is 32 bytes of hex')
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16)
  return out
}

export function duelIdToHex(id: Uint8Array): string {
  return [...id].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------------------------------------------------------------- instructions

function settings(settler: Address, maxStake: bigint, timeoutSec: number): Uint8Array {
  return bytes.concat(settler, bytes.u64le(maxStake), bytes.u64le(BigInt(timeoutSec)))
}

export function ixInitConfig(programId: Address, admin: Address, mint: Address, settler: Address, maxStake: bigint, timeoutSec: number): Instruction {
  return {
    programId,
    accounts: [meta.ws(admin), meta.w(configAddress(programId)), meta.r(mint), meta.r(programDataAddress(programId)), meta.r(SYSTEM_PROGRAM)],
    data: bytes.concat(Uint8Array.of(IX.initConfig), settings(settler, maxStake, timeoutSec)),
  }
}

export function ixUpdateConfig(programId: Address, admin: Address, settler: Address, maxStake: bigint, timeoutSec: number, newAdmin: Address): Instruction {
  return {
    programId,
    accounts: [meta.rs(admin), meta.w(configAddress(programId))],
    data: bytes.concat(Uint8Array.of(IX.updateConfig), settings(settler, maxStake, timeoutSec), newAdmin),
  }
}

export function ixJoin(ids: EscrowIds, settler: Address, player: Address, duelId: Uint8Array, stake: bigint, playerToken?: Address): Instruction {
  const { programId, mint } = ids
  return {
    programId,
    accounts: [
      meta.rs(player),
      meta.w(playerToken ?? associatedTokenAddress(player, mint)),
      meta.ws(settler),
      meta.r(configAddress(programId)),
      meta.w(duelAddress(programId, duelId)),
      meta.w(vaultAddress(programId, duelId)),
      meta.r(mint),
      meta.r(TOKEN_PROGRAM),
      meta.r(SYSTEM_PROGRAM),
    ],
    data: bytes.concat(Uint8Array.of(IX.join), duelId, bytes.u64le(stake)),
  }
}

function closeAccounts(ids: EscrowIds, caller: Address, duelId: Uint8Array, d: Duel, destA?: Address, destB?: Address) {
  const { programId, mint } = ids
  const a = destA ?? associatedTokenAddress(d.playerA, mint)
  const b = destB ?? (d.playerB ? associatedTokenAddress(d.playerB, mint) : a)
  return [
    meta.rs(caller),
    meta.r(configAddress(programId)),
    meta.w(duelAddress(programId, duelId)),
    meta.w(vaultAddress(programId, duelId)),
    meta.r(mint),
    meta.w(a),
    meta.w(b),
    meta.w(d.rentPayer),
    meta.r(TOKEN_PROGRAM),
  ]
}

export function ixSettle(ids: EscrowIds, settler: Address, duelId: Uint8Array, d: Duel, outcome: Outcome, destA?: Address, destB?: Address): Instruction {
  return { programId: ids.programId, accounts: closeAccounts(ids, settler, duelId, d, destA, destB), data: Uint8Array.of(IX.settle, outcome) }
}

export function ixRefund(ids: EscrowIds, caller: Address, duelId: Uint8Array, d: Duel, destA?: Address, destB?: Address): Instruction {
  return { programId: ids.programId, accounts: closeAccounts(ids, caller, duelId, d, destA, destB), data: Uint8Array.of(IX.refund) }
}

// ---------------------------------------------------------------- reading state

export type Duel = {
  status: 'open' | 'locked'
  duelId: Uint8Array
  stake: bigint
  refundAfter: number // unix seconds: after this anyone can refund
  rentPayer: Address
  playerA: Address
  playerB: Address | null
}

export type EscrowConfig = { admin: Address; settler: Address; mint: Address; decimals: number; maxStake: bigint; timeoutSec: number }

export function decodeDuel(data: Uint8Array): Duel {
  if (data.length !== 148 || data[0] !== 2) throw new Error('Not a duel account')
  const dv = new DataView(data.buffer, data.byteOffset, data.length)
  const b = data.slice(116, 148)
  return {
    status: data[1] === 1 ? 'open' : 'locked',
    duelId: data.slice(4, 36),
    stake: dv.getBigUint64(36, true),
    refundAfter: Number(dv.getBigInt64(44, true)),
    rentPayer: data.slice(52, 84),
    playerA: data.slice(84, 116),
    playerB: b.every((x) => x === 0) ? null : b,
  }
}

export function decodeConfig(data: Uint8Array): EscrowConfig {
  if (data.length !== 128 || data[0] !== 1) throw new Error('Not a config account')
  const dv = new DataView(data.buffer, data.byteOffset, data.length)
  return {
    decimals: data[2],
    admin: data.slice(8, 40),
    settler: data.slice(40, 72),
    mint: data.slice(72, 104),
    maxStake: dv.getBigUint64(104, true),
    timeoutSec: Number(dv.getBigInt64(112, true)),
  }
}

/** The duel, or null if it does not exist (never opened, or already settled/refunded and closed). */
export async function readDuel(rpc: Rpc, programId: Address, duelId: Uint8Array): Promise<Duel | null> {
  const info = await rpc.accountInfo(duelAddress(programId, duelId))
  if (!info || !sameAddr(info.owner, programId) || info.data.length === 0) return null
  return decodeDuel(info.data)
}

export async function readConfig(rpc: Rpc, programId: Address): Promise<EscrowConfig | null> {
  const info = await rpc.accountInfo(configAddress(programId))
  if (!info || !sameAddr(info.owner, programId)) return null
  return decodeConfig(info.data)
}

// ---------------------------------------------------------------- server flow

export type ServerCtx = { rpc: Rpc; ids: EscrowIds; settler: Keypair }

/**
 * Builds the stake transaction for one player: the server pays the fee and the rent and signs first.
 * Send the returned base64 to the player's wallet to sign (wallet.ts), then pass it to submitJoin.
 * The blockhash expires in about a minute: build it when the player presses Stake.
 */
export async function buildJoin(ctx: ServerCtx, player: Address, duelId: Uint8Array, stake: bigint): Promise<string> {
  const { blockhash } = await ctx.rpc.latestBlockhash()
  const tx = compileTransaction(ctx.settler.address, [ixJoin(ctx.ids, ctx.settler.address, player, duelId, stake)], blockhash)
  signTransaction(tx, ctx.settler)
  return toBase64(serializeTransaction(tx))
}

/**
 * Takes the player-signed stake transaction back, checks that it is exactly the one the server built
 * (same message, server signature still valid, player signed) and sends it. Returns the Solana signature.
 */
export async function submitJoin(ctx: ServerCtx, signedBase64: string, expectedPlayer: Address, unsignedBase64: string): Promise<string> {
  const tx = deserializeTransaction(fromBase64(signedBase64))
  const original = deserializeTransaction(fromBase64(unsignedBase64))
  if (toBase64(tx.message) !== toBase64(original.message)) throw new Error('The wallet changed the transaction')
  if (!isSigned(tx, ctx.settler.address)) throw new Error('Server signature missing')
  if (!isSigned(tx, expectedPlayer)) throw new Error('Player signature missing')
  return ctx.rpc.sendAndConfirm(tx)
}

async function sendAsServer(ctx: ServerCtx, ix: Instruction): Promise<string> {
  const { blockhash } = await ctx.rpc.latestBlockhash()
  const tx = compileTransaction(ctx.settler.address, [ix], blockhash)
  signTransaction(tx, ctx.settler)
  return ctx.rpc.sendAndConfirm(tx)
}

/** Pays the whole pot to the winner (OUTCOME.A or OUTCOME.B), or refunds both on OUTCOME.DRAW. */
export async function settle(ctx: ServerCtx, duelId: Uint8Array, outcome: Outcome): Promise<string> {
  const d = await readDuel(ctx.rpc, ctx.ids.programId, duelId)
  if (!d) throw new Error('No such open duel')
  return sendAsServer(ctx, ixSettle(ctx.ids, ctx.settler.address, duelId, d, outcome))
}

/** Pays the pot to the player with this wallet address. */
export async function settleToWinner(ctx: ServerCtx, duelId: Uint8Array, winner: Address): Promise<string> {
  const d = await readDuel(ctx.rpc, ctx.ids.programId, duelId)
  if (!d) throw new Error('No such open duel')
  const outcome = sameAddr(winner, d.playerA) ? OUTCOME.A : d.playerB && sameAddr(winner, d.playerB) ? OUTCOME.B : null
  if (outcome === null) throw new Error('The winner is not in this duel')
  return sendAsServer(ctx, ixSettle(ctx.ids, ctx.settler.address, duelId, d, outcome))
}

/** Gives every stake back (the server can do this at any time). */
export async function refund(ctx: ServerCtx, duelId: Uint8Array): Promise<string> {
  const d = await readDuel(ctx.rpc, ctx.ids.programId, duelId)
  if (!d) throw new Error('No such open duel')
  return sendAsServer(ctx, ixRefund(ctx.ids, ctx.settler.address, duelId, d))
}

// ---------------------------------------------------------------- the same, without a network
// For a server that cannot reach Solana (the free public RPCs refuse Cloudflare): the players'
// browsers fetch the blockhash and the duel account, and send the transactions the server signed.

/** The stake transaction for one player on a blockhash the browser fetched, signed by the server. */
export function joinTransaction(ids: EscrowIds, settler: Keypair, player: Address, duelId: Uint8Array, stake: bigint, blockhash: string): string {
  const tx = compileTransaction(settler.address, [ixJoin(ids, settler.address, player, duelId, stake)], blockhash)
  signTransaction(tx, settler)
  return toBase64(serializeTransaction(tx))
}

/** Checks a wallet-signed stake transaction is exactly the one prepared and fully signed. Returns its signature. */
export function checkJoin(signedBase64: string, unsignedBase64: string, settler: Address, player: Address): string {
  const tx = deserializeTransaction(fromBase64(signedBase64))
  const original = deserializeTransaction(fromBase64(unsignedBase64))
  if (toBase64(tx.message) !== toBase64(original.message)) throw new Error('The wallet changed the transaction')
  if (!isSigned(tx, settler)) throw new Error('Server signature missing')
  if (!isSigned(tx, player)) throw new Error('Player signature missing')
  return transactionId(tx)
}

/**
 * The payout for a duel as a browser read it: the whole pot to the winner when both stakes are in,
 * otherwise every stake back. Signed by the server; anyone can send it.
 */
export function closeTransaction(ids: EscrowIds, settler: Keypair, duelId: Uint8Array, d: Duel, winner: Address | null, blockhash: string) {
  let outcome: Outcome | null = null
  if (d.status === 'locked') {
    outcome = OUTCOME.DRAW
    if (winner && sameAddr(winner, d.playerA)) outcome = OUTCOME.A
    else if (winner && d.playerB && sameAddr(winner, d.playerB)) outcome = OUTCOME.B
  }
  const ix = outcome === null ? ixRefund(ids, settler.address, duelId, d) : ixSettle(ids, settler.address, duelId, d, outcome)
  const tx = compileTransaction(settler.address, [ix], blockhash)
  signTransaction(tx, settler)
  const paid = outcome === OUTCOME.A || outcome === OUTCOME.B
  return {
    tx: toBase64(serializeTransaction(tx)),
    signature: transactionId(tx),
    status: paid ? ('paid' as const) : ('refunded' as const),
    outcome: outcome ?? OUTCOME.DRAW,
    winner: paid ? addrStr(outcome === OUTCOME.A ? d.playerA : d.playerB!) : '',
    pot: d.stake * (d.playerB ? 2n : 1n),
  }
}

/** Short words for the player. */
export function stakeErrorText(e: unknown): string {
  const code = escrowErrorCode(e)
  if (code && ESCROW_ERRORS[code]) return ESCROW_ERRORS[code]
  const m = String((e as Error)?.message ?? e)
  if (/insufficient funds|0x1\b|"Custom":1}/i.test(m)) return 'Not enough USDT in this wallet'
  if (/could not find account|AccountNotFound|InvalidAccountData|"Custom":3}/i.test(m)) return 'This wallet has no USDT account yet'
  if (/changed the transaction/i.test(m)) return 'The wallet changed the transaction. Try again.'
  if (/blockhash|expired|not confirmed in time/i.test(m)) return 'Took too long. Press Stake again.'
  return 'The stake did not go through. Try again.'
}

export function explorerTx(sig: string, cluster: 'devnet' | 'mainnet-beta' = 'devnet'): string {
  return `https://explorer.solana.com/tx/${sig}${cluster === 'devnet' ? '?cluster=devnet' : ''}`
}

export function explorerAddress(a: Address, cluster: 'devnet' | 'mainnet-beta' = 'devnet'): string {
  return `https://explorer.solana.com/address/${addrStr(a)}${cluster === 'devnet' ? '?cluster=devnet' : ''}`
}

