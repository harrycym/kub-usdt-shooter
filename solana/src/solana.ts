// Minimal Solana helpers with no Solana SDK: base58, PDAs, legacy transactions, signing, JSON-RPC.
// Runs in browsers, Cloudflare Workers and Node (only @noble/curves and @noble/hashes).
import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'

export type Address = Uint8Array // 32 bytes

// ---------------------------------------------------------------- base58 / base64

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function b58encode(bytes: Uint8Array): string {
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++
  const digits: number[] = []
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8
      digits[j] = carry % 58
      carry = (carry / 58) | 0
    }
    while (carry > 0) {
      digits.push(carry % 58)
      carry = (carry / 58) | 0
    }
  }
  let out = '1'.repeat(zeros)
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]]
  return out
}

export function b58decode(s: string): Uint8Array {
  let zeros = 0
  while (zeros < s.length && s[zeros] === '1') zeros++
  const bytes: number[] = []
  for (let i = zeros; i < s.length; i++) {
    const v = B58.indexOf(s[i])
    if (v < 0) throw new Error('Not base58: ' + s)
    let carry = v
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58
      bytes[j] = carry & 0xff
      carry >>= 8
    }
    while (carry > 0) {
      bytes.push(carry & 0xff)
      carry >>= 8
    }
  }
  const out = new Uint8Array(zeros + bytes.length)
  for (let i = 0; i < bytes.length; i++) out[out.length - 1 - i] = bytes[i]
  return out
}

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Parses a base58 address (or passes 32 bytes through). */
export function addr(a: string | Address): Address {
  const b = typeof a === 'string' ? b58decode(a) : a
  if (b.length !== 32) throw new Error('An address is 32 bytes')
  return b
}

export function addrStr(a: Address): string {
  return b58encode(a)
}

export function sameAddr(a: Address, b: Address): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export const SYSTEM_PROGRAM = addr('11111111111111111111111111111111')
export const TOKEN_PROGRAM = addr('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
export const ATA_PROGRAM = addr('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
export const UPGRADEABLE_LOADER = addr('BPFLoaderUpgradeab1e11111111111111111111111')

// ---------------------------------------------------------------- keys and PDAs

export type Keypair = { address: Address; secret: Uint8Array } // secret = 32-byte ed25519 seed

export function keypairFromSeed(seed: Uint8Array): Keypair {
  if (seed.length !== 32) throw new Error('A key seed is 32 bytes')
  return { address: ed25519.getPublicKey(seed), secret: seed }
}

export function randomKeypair(): Keypair {
  return keypairFromSeed(ed25519.utils.randomSecretKey())
}

/** Reads a Solana CLI keypair file's contents (JSON array of 64 numbers). */
export function keypairFromJson(json: string): Keypair {
  const arr = Uint8Array.from(JSON.parse(json) as number[])
  const kp = keypairFromSeed(arr.slice(0, 32))
  if (!sameAddr(kp.address, arr.slice(32, 64))) throw new Error('Keypair file does not match its public key')
  return kp
}

export function keypairToJson(kp: Keypair): string {
  return JSON.stringify([...kp.secret, ...kp.address])
}

export function isOnCurve(bytes: Uint8Array): boolean {
  try {
    ed25519.Point.fromBytes(bytes, true)
    return true
  } catch {
    return false
  }
}

const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress')

export function createProgramAddress(seeds: Uint8Array[], programId: Address): Address {
  const parts = [...seeds, programId, PDA_MARKER]
  const len = parts.reduce((n, p) => n + p.length, 0)
  const buf = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    buf.set(p, o)
    o += p.length
  }
  const h = sha256(buf)
  if (isOnCurve(h)) throw new Error('Address is on the curve')
  return h
}

export function findProgramAddress(seeds: Uint8Array[], programId: Address): [Address, number] {
  for (let bump = 255; bump >= 0; bump--) {
    try {
      return [createProgramAddress([...seeds, Uint8Array.of(bump)], programId), bump]
    } catch {
      // try the next bump
    }
  }
  throw new Error('No program address found')
}

/** The player's associated token account for a mint. */
export function associatedTokenAddress(owner: Address, mint: Address): Address {
  return findProgramAddress([owner, TOKEN_PROGRAM, mint], ATA_PROGRAM)[0]
}

// ---------------------------------------------------------------- instructions and transactions

export type AccountMeta = { address: Address; signer: boolean; writable: boolean }
export type Instruction = { programId: Address; accounts: AccountMeta[]; data: Uint8Array }

export const meta = {
  w: (a: Address): AccountMeta => ({ address: a, signer: false, writable: true }),
  r: (a: Address): AccountMeta => ({ address: a, signer: false, writable: false }),
  ws: (a: Address): AccountMeta => ({ address: a, signer: true, writable: true }),
  rs: (a: Address): AccountMeta => ({ address: a, signer: true, writable: false }),
}

function shortVec(n: number): number[] {
  const out: number[] = []
  for (;;) {
    let b = n & 0x7f
    n >>= 7
    if (n === 0) {
      out.push(b)
      return out
    }
    out.push(b | 0x80)
  }
}

function readShortVec(buf: Uint8Array, at: number): [number, number] {
  let n = 0
  let shift = 0
  for (let i = 0; i < 3; i++) {
    const b = buf[at + i]
    n |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) return [n, at + i + 1]
    shift += 7
  }
  throw new Error('Bad length')
}

/** A legacy transaction: the message bytes plus one signature slot per required signer. */
export type Transaction = { message: Uint8Array; signers: Address[]; signatures: Uint8Array[] }

/** Compiles a legacy message. The fee payer is always the first account. */
export function compileTransaction(feePayer: Address, instructions: Instruction[], recentBlockhash: string): Transaction {
  type K = { a: Address; s: boolean; w: boolean }
  const keys: K[] = [{ a: feePayer, s: true, w: true }]
  const find = (a: Address) => keys.find((k) => sameAddr(k.a, a))
  for (const ix of instructions) {
    for (const m of ix.accounts) {
      const k = find(m.address)
      if (k) {
        k.s ||= m.signer
        k.w ||= m.writable
      } else keys.push({ a: m.address, s: m.signer, w: m.writable })
    }
    if (!find(ix.programId)) keys.push({ a: ix.programId, s: false, w: false })
  }
  const payer = keys[0]
  const rest = keys.slice(1)
  const order = (k: K) => (k.s ? (k.w ? 0 : 1) : k.w ? 2 : 3)
  rest.sort((x, y) => order(x) - order(y)) // Array.sort is stable
  const all = [payer, ...rest]
  const numSigners = all.filter((k) => k.s).length
  const numReadonlySigned = all.filter((k) => k.s && !k.w).length
  const numReadonlyUnsigned = all.filter((k) => !k.s && !k.w).length
  const index = (a: Address) => all.findIndex((k) => sameAddr(k.a, a))

  const out: number[] = [numSigners, numReadonlySigned, numReadonlyUnsigned]
  out.push(...shortVec(all.length))
  for (const k of all) out.push(...k.a)
  const bh = b58decode(recentBlockhash)
  if (bh.length !== 32) throw new Error('Bad blockhash')
  out.push(...bh)
  out.push(...shortVec(instructions.length))
  for (const ix of instructions) {
    out.push(index(ix.programId))
    out.push(...shortVec(ix.accounts.length))
    for (const m of ix.accounts) out.push(index(m.address))
    out.push(...shortVec(ix.data.length))
    out.push(...ix.data)
  }
  const signers = all.slice(0, numSigners).map((k) => k.a)
  return { message: Uint8Array.from(out), signers, signatures: signers.map(() => new Uint8Array(64)) }
}

/** Adds signatures from the given keys (each must be a required signer). */
export function signTransaction(tx: Transaction, ...keys: Keypair[]): Transaction {
  for (const kp of keys) {
    const i = tx.signers.findIndex((s) => sameAddr(s, kp.address))
    if (i < 0) throw new Error('Not a signer of this transaction: ' + addrStr(kp.address))
    tx.signatures[i] = ed25519.sign(tx.message, kp.secret)
  }
  return tx
}

export function isSigned(tx: Transaction, who: Address): boolean {
  const i = tx.signers.findIndex((s) => sameAddr(s, who))
  if (i < 0) return false
  const sig = tx.signatures[i]
  if (sig.every((b) => b === 0)) return false
  return ed25519.verify(sig, tx.message, who)
}

export function serializeTransaction(tx: Transaction): Uint8Array {
  const out: number[] = [...shortVec(tx.signatures.length)]
  for (const s of tx.signatures) out.push(...s)
  out.push(...tx.message)
  return Uint8Array.from(out)
}

/** Reads a serialized legacy transaction (as signed by a wallet). */
export function deserializeTransaction(bytes: Uint8Array): Transaction {
  const [n, at] = readShortVec(bytes, 0)
  const signatures: Uint8Array[] = []
  let o = at
  for (let i = 0; i < n; i++) {
    signatures.push(bytes.slice(o, o + 64))
    o += 64
  }
  const message = bytes.slice(o)
  if (message[0] & 0x80) throw new Error('Only legacy transactions are supported')
  const numSigners = message[0]
  const [numKeys, kAt] = readShortVec(message, 3)
  if (numSigners !== n || numKeys < n) throw new Error('Signature count does not match the message')
  const signers: Address[] = []
  for (let i = 0; i < numSigners; i++) signers.push(message.slice(kAt + 32 * i, kAt + 32 * (i + 1)))
  return { message, signers, signatures }
}

/** The transaction id (base58 of the fee payer's signature). */
export function transactionId(tx: Transaction): string {
  return b58encode(tx.signatures[0])
}

// ---------------------------------------------------------------- JSON-RPC

export type Commitment = 'processed' | 'confirmed' | 'finalized'

export class Rpc {
  readonly url: string
  private id = 0
  constructor(url: string) {
    this.url = url
  }

  /** One JSON-RPC call. Rate limits and server hiccups are retried with backoff (public RPCs limit hard). */
  async call<T>(method: string, params: unknown[]): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await fetch(this.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }),
        })
      } catch (e) {
        if (attempt < 5) {
          await sleep(500 * 2 ** attempt)
          continue
        }
        throw e
      }
      const body = (await res.json().catch(() => ({}))) as { result?: T; error?: { code: number; message: string; data?: unknown } }
      const limited = res.status === 429 || res.status >= 500 || (body.error && /too many requests|rate limit/i.test(body.error.message))
      if (limited && attempt < 5) {
        await sleep(500 * 2 ** attempt)
        continue
      }
      if (body.error || !res.ok) {
        const err = new Error(`${method}: ${body.error?.message ?? `HTTP ${res.status}`}`) as Error & { data?: unknown; code?: number }
        err.data = body.error?.data
        err.code = body.error?.code ?? res.status
        throw err
      }
      return body.result as T
    }
  }

  async latestBlockhash(commitment: Commitment = 'confirmed'): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
    const r = await this.call<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment }])
    return r.value
  }

  async accountInfo(a: Address, commitment: Commitment = 'confirmed'): Promise<{ data: Uint8Array; owner: Address; lamports: number } | null> {
    const r = await this.call<{ value: null | { data: [string, string]; owner: string; lamports: number } }>('getAccountInfo', [
      addrStr(a),
      { encoding: 'base64', commitment },
    ])
    if (!r.value) return null
    return { data: fromBase64(r.value.data[0]), owner: addr(r.value.owner), lamports: r.value.lamports }
  }

  async balance(a: Address, commitment: Commitment = 'confirmed'): Promise<number> {
    const r = await this.call<{ value: number }>('getBalance', [addrStr(a), { commitment }])
    return r.value
  }

  async tokenBalance(tokenAccount: Address): Promise<bigint> {
    const info = await this.accountInfo(tokenAccount)
    if (!info || info.data.length < 72) return 0n
    return new DataView(info.data.buffer, info.data.byteOffset).getBigUint64(64, true)
  }

  async minimumBalance(space: number): Promise<number> {
    return this.call<number>('getMinimumBalanceForRentExemption', [space])
  }

  /** Sends a fully signed transaction and waits until it is confirmed. Returns the signature. */
  async sendAndConfirm(tx: Transaction, opts: { commitment?: Commitment; timeoutMs?: number } = {}): Promise<string> {
    const commitment = opts.commitment ?? 'confirmed'
    const raw = toBase64(serializeTransaction(tx))
    const sig = await this.call<string>('sendTransaction', [raw, { encoding: 'base64', preflightCommitment: commitment }])
    const deadline = Date.now() + (opts.timeoutMs ?? 60_000)
    let resendAt = Date.now() + 4000
    while (Date.now() < deadline) {
      await sleep(1000)
      // A failed status check is not a failed transaction: keep asking until the deadline.
      const r = await this.call<{ value: Array<null | { err: unknown; confirmationStatus?: string }> }>('getSignatureStatuses', [[sig]]).catch(() => null)
      const st = r?.value[0]
      if (st) {
        if (st.err) throw Object.assign(new Error('Transaction failed: ' + JSON.stringify(st.err)), { signature: sig, txError: st.err })
        const level = st.confirmationStatus
        if (level === commitment || level === 'finalized' || (commitment === 'processed' && level)) return sig
      }
      if (Date.now() > resendAt) {
        await this.call<string>('sendTransaction', [raw, { encoding: 'base64', skipPreflight: true }]).catch(() => undefined)
        resendAt = Date.now() + 4000
      }
    }
    throw Object.assign(new Error('Transaction not confirmed in time'), { signature: sig })
  }

  async airdrop(a: Address, lamports: number): Promise<void> {
    const sig = await this.call<string>('requestAirdrop', [addrStr(a), lamports])
    for (let i = 0; i < 60; i++) {
      const r = await this.call<{ value: Array<null | { confirmationStatus?: string }> }>('getSignatureStatuses', [[sig]])
      const s = r.value[0]?.confirmationStatus
      if (s === 'confirmed' || s === 'finalized') return
      await sleep(300)
    }
    throw new Error('Airdrop not confirmed')
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

// ---------------------------------------------------------------- system + SPL token instructions

function u64le(v: bigint | number): Uint8Array {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, BigInt(v), true)
  return b
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export const bytes = { u64le, concat }

export function ixCreateAccount(from: Address, to: Address, lamports: number, space: number, owner: Address): Instruction {
  const data = new Uint8Array(52)
  const dv = new DataView(data.buffer)
  dv.setUint32(0, 0, true)
  dv.setBigUint64(4, BigInt(lamports), true)
  dv.setBigUint64(12, BigInt(space), true)
  data.set(owner, 20)
  return { programId: SYSTEM_PROGRAM, accounts: [meta.ws(from), meta.ws(to)], data }
}

export function ixTransferSol(from: Address, to: Address, lamports: number): Instruction {
  const data = new Uint8Array(12)
  const dv = new DataView(data.buffer)
  dv.setUint32(0, 2, true)
  dv.setBigUint64(4, BigInt(lamports), true)
  return { programId: SYSTEM_PROGRAM, accounts: [meta.ws(from), meta.w(to)], data }
}

export function ixInitializeMint2(mint: Address, decimals: number, authority: Address): Instruction {
  const data = concat(Uint8Array.of(20, decimals), authority, Uint8Array.of(0))
  return { programId: TOKEN_PROGRAM, accounts: [meta.w(mint)], data }
}

export function ixCreateAta(payer: Address, owner: Address, mint: Address): Instruction {
  const ata = associatedTokenAddress(owner, mint)
  return {
    programId: ATA_PROGRAM,
    accounts: [meta.ws(payer), meta.w(ata), meta.r(owner), meta.r(mint), meta.r(SYSTEM_PROGRAM), meta.r(TOKEN_PROGRAM)],
    data: Uint8Array.of(1), // CreateIdempotent
  }
}

export function ixMintTo(mint: Address, dest: Address, authority: Address, amount: bigint): Instruction {
  return { programId: TOKEN_PROGRAM, accounts: [meta.w(mint), meta.w(dest), meta.rs(authority)], data: concat(Uint8Array.of(7), u64le(amount)) }
}

export function ixTokenTransferChecked(from: Address, mint: Address, to: Address, owner: Address, amount: bigint, decimals: number): Instruction {
  return {
    programId: TOKEN_PROGRAM,
    accounts: [meta.w(from), meta.r(mint), meta.w(to), meta.rs(owner)],
    data: concat(Uint8Array.of(12), u64le(amount), Uint8Array.of(decimals)),
  }
}
