// Real 1v1 stakes on KUB, taken from each player's deposit box and held by KillpotDuelPot.
// The room only sees KubStakePort (stakes.ts); this is the KUB kind of it.
//
// How a stake goes in, with no wallet prompt for the player:
// - The player put USDT in their box (PlayVault.deposit) and opened a session for a key kept in their browser.
// - prepare(): the server writes the box call `pot.join(duelId)` as EIP-712 typed data for that box.
// - The browser's session key signs it. submit(): the server checks the call is the one it prepared, sends
//   box.executeSigned(...) and pays the KUB fee. The box checks the signature, the session's limits and the game.
// - close(): the server (the pot's `server`) pays the winner's box, or refunds both. The pot can do nothing else,
//   and anyone can refund once its 30 minutes have passed.
//
// The server key sends from several rooms at once, so its sends here go one at a time and retry a taken nonce.
// Use a key of its own (KUB_STAKES_SERVER_KEY): the kill queue sends from SERVER_PRIVATE_KEY on its own schedule.
import {
  createPublicClient, decodeErrorResult, encodeFunctionData, formatUnits, getAddress, http, isAddress, isAddressEqual,
  keccak256, parseUnits, zeroAddress, BaseError, type PublicClient,
} from 'viem'
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { CHAIN_ID, EXPLORER, type Address, type Hash, type Hex, type KubStakeInfo, type NetworkName } from '@killpot/shared'
import { CALL_TYPES, PLAYBOX_DOMAIN, duelPotAbi, playBoxAbi } from '@killpot/shared/playbox'
import type { Env } from '../env.ts'
import { kubChain, kubClient } from './network.ts'
import type { KubStakePort, StakeResult } from './stakes.ts'

const DECIMALS = 6
const SIGN_SECONDS = 300
const POT_STATUS = { None: 0, Open: 1, Locked: 2, Paid: 3, Refunded: 4 } as const
const PUBLIC_RPC: Record<NetworkName, string> = { testnet: 'https://rpc-testnet.bitkubchain.io', mainnet: 'https://rpc.bitkubchain.io' }
/** Errors of the box and of the pot, so a refused call can be named. */
const ABI = [...playBoxAbi, ...duelPotAbi.filter((x) => x.type === 'error')]

/** An error whose `text` is written for the player. */
export class KubStakeError extends Error {
  readonly text: string
  constructor(text: string, message?: string) {
    super(message ?? text)
    this.text = text
  }
}

const PLAYER_TEXT: [RegExp, string][] = [
  [/NoSession/, 'Your play session has ended. Start a new one, then press Stake.'],
  [/SessionLimit/, 'Your session limit is used up. Start a new session, then press Stake.'],
  [/NotThisGame/, 'Your session is not for duels. Start a new session, then press Stake.'],
  [/NotAllowed/, 'Stakes are paused right now. Your balance is safe.'],
  [/SignatureExpired/, 'Took too long. Press Stake again.'],
  [/DuelFull|AlreadyJoined/, 'You are already in this duel.'],
  [/\ballowance\b|\bbalance\b|exceeds balance|underflow|0x11\b|SafeERC20FailedOperation/i, 'Not enough USDT in your balance. Deposit first.'],
]

/** Short words for the player, or null when the error is not from a KUB stake. */
export function kubStakeErrorText(e: unknown): string | null {
  return e instanceof KubStakeError ? e.text : null
}

/** The name of the contract error in a refused call (box, pot, or a revert string), if the node sent it back. */
function revertName(e: unknown): string {
  if (!(e instanceof BaseError)) return ''
  const hex = (x: unknown): Hex | null => (typeof x === 'string' && /^0x[0-9a-fA-F]{8}/.test(x) ? (x as Hex) : null)
  let data: Hex | null = null
  e.walk((x) => {
    const d = (x as { data?: unknown })?.data
    data ??= hex(d) ?? hex((d as { data?: unknown })?.data)
    return false
  })
  if (!data) return ''
  try {
    const r = decodeErrorResult({ abi: ABI, data }) as { errorName: string; args?: readonly unknown[] }
    return r.errorName === 'Error' ? String(r.args?.[0] ?? '') : r.errorName
  } catch {
    return ''
  }
}

function explain(e: unknown): KubStakeError {
  if (e instanceof KubStakeError) return e
  const text = `${revertName(e)} ${(e as Error)?.message ?? e}`
  const hit = PLAYER_TEXT.find(([re]) => re.test(text))
  return new KubStakeError(hit?.[1] ?? 'The stake did not go through. Try again.', text.trim().slice(0, 300))
}

class LostAnswer extends Error {
  constructor(hash: Hash) { super(`no receipt for ${hash}`) }
}

/** The answer was lost (timeout, dropped connection), so the chain decides what happened. */
const isLost = (e: unknown) => !(e instanceof KubStakeError) && !/revert|nonce|underpriced|insufficient funds|invalid/i.test(String((e as Error)?.message ?? e))
const isNonceTaken = (e: unknown) => /nonce too low|nonce has already been used|already known|replacement transaction underpriced|nonce.*(lower|used)/i.test(String((e as Error)?.message ?? e))

export interface KubStakesOptions {
  network: NetworkName
  /** The server's RPC. Defaults to the public one. */
  rpcUrl?: string
  /** The RPC the browser reads boxes from. Defaults to the public one. */
  publicRpc?: string
  vault: Address
  pot: Address
  usdt: Address
  /** The pot's `server`: sends the stakes and settles. */
  key: Hex
  /** Per player, for display: "1.00". Must equal the pot's stake. */
  amount: string
  /** Tests. */
  client?: PublicClient
  chainId?: number
  pollingMs?: number
  now?: () => number
}

interface Prepared {
  v: 1
  duelId: Hex
  domain: { name: string; version: string; chainId: number; verifyingContract: Address }
  types: typeof CALL_TYPES
  primaryType: 'Call'
  message: { target: Address; value: string; usdtApprove: string; data: Hex; nonce: string; deadline: string }
}

export function createKubStakes(o: KubStakesOptions): KubStakePort {
  const chainId = o.chainId ?? CHAIN_ID[o.network]
  const client = o.client ?? kubClient(o.network, o.rpcUrl)
  const account: PrivateKeyAccount = privateKeyToAccount(o.key)
  const pot = getAddress(o.pot)
  const units = parseUnits(o.amount, DECIMALS)
  const now = o.now ?? (() => Date.now())
  const pollingInterval = o.pollingMs ?? 5_000
  const kub: KubStakeInfo = {
    chainId, rpc: o.publicRpc || PUBLIC_RPC[o.network], explorer: EXPLORER[o.network],
    vault: getAddress(o.vault), pot, usdt: getAddress(o.usdt),
  }
  const joinData = (duelId: Hex) => encodeFunctionData({ abi: duelPotAbi, functionName: 'join', args: [duelId] })

  const readDuel = async (duelId: Hex) => {
    const [playerA, playerB, stake, , status] = await client.readContract({ address: pot, abi: duelPotAbi, functionName: 'duels', args: [duelId] })
    return { playerA, playerB, stake, status: Number(status) }
  }
  const seated = (d: { playerA: Address; playerB: Address }, box: Address) => isAddressEqual(d.playerA, box) || isAddressEqual(d.playerB, box)

  // One send at a time from this port: both players' stakes often arrive together.
  let line: Promise<unknown> = Promise.resolve()
  function send(to: Address, data: Hex): Promise<{ hash: Hash; lost: boolean }> {
    const run = line.then(() => sendNow(to, data))
    line = run.then(() => {}, () => {})
    return run
  }

  /** Signs before sending, so the hash is known even when the answer to the send is lost. */
  async function sendNow(to: Address, data: Hex): Promise<{ hash: Hash; lost: boolean }> {
    // Runs the call first: a refused stake costs nothing and comes back with its reason.
    const gas = await client.estimateGas({ account: account.address, to, data }).catch((e) => { throw explain(e) })
    for (let attempt = 0; ; attempt++) {
      const [nonce, gasPrice] = await Promise.all([
        client.getTransactionCount({ address: account.address, blockTag: 'pending' }),
        client.getGasPrice(),
      ])
      // KUB Mainnet has no EIP-1559: a legacy transaction with the chain's gas price.
      const raw = await account.signTransaction({ chainId, type: 'legacy', to, data, gas: (gas * 6n) / 5n, gasPrice, nonce })
      const hash = keccak256(raw)
      try {
        await client.sendRawTransaction({ serializedTransaction: raw })
        return { hash, lost: false }
      } catch (e) {
        if (isNonceTaken(e) && attempt < 3) {
          await new Promise((r) => setTimeout(r, 300 + Math.random() * 700))
          continue
        }
        if (isLost(e)) return { hash, lost: true }
        throw explain(e)
      }
    }
  }

  /** true: in a block and fine. false: in a block and refused. null: no receipt in time (the chain decides). */
  async function confirm(hash: Hash, timeout = 90_000): Promise<boolean | null> {
    const receipt = await client.waitForTransactionReceipt({ hash, pollingInterval, timeout }).catch(() => null)
    return receipt ? receipt.status === 'success' : null
  }

  function check(p: Prepared, duelId: Hex, box: Address) {
    const m = p.message
    const ok = p.v === 1 && p.duelId === duelId && p.primaryType === 'Call'
      && p.domain.name === PLAYBOX_DOMAIN.name && p.domain.version === PLAYBOX_DOMAIN.version && p.domain.chainId === chainId
      && isAddress(p.domain.verifyingContract) && isAddressEqual(p.domain.verifyingContract, box)
      && isAddress(m.target) && isAddressEqual(m.target, pot) && m.value === '0' && m.data === joinData(duelId)
      && BigInt(m.usdtApprove) > 0n && BigInt(m.usdtApprove) <= units
    if (!ok) throw new KubStakeError('Something changed. Press Stake again.', 'prepared call does not match this duel')
  }

  return {
    chain: 'kub',
    network: o.network,
    amount: o.amount,
    kub,
    isWallet: (wallet) => /^0x[0-9a-fA-F]{40}$/.test(wallet),

    async prepare(duelId, wallet) {
      const box = getAddress(wallet)
      const [nonce, d, stakeAmount] = await Promise.all([
        client.readContract({ address: box, abi: playBoxAbi, functionName: 'nonce' }),
        readDuel(duelId),
        client.readContract({ address: pot, abi: duelPotAbi, functionName: 'stakeAmount' }),
      ]).catch((e) => { throw explain(e) })
      // Seat A pays the pot's stake, seat B what seat A paid. It must be what the player was shown.
      const stake = d.status === POT_STATUS.Open ? d.stake : stakeAmount
      if (stake !== units) {
        throw new KubStakeError('The stake has changed. Reload the page.', `pot stake ${formatUnits(stake, DECIMALS)} != shown ${o.amount}`)
      }
      const prepared: Prepared = {
        v: 1,
        duelId,
        domain: { ...PLAYBOX_DOMAIN, chainId, verifyingContract: box },
        types: CALL_TYPES,
        primaryType: 'Call',
        message: {
          target: pot, value: '0', usdtApprove: stake.toString(), data: joinData(duelId),
          nonce: nonce.toString(), deadline: String(Math.floor(now() / 1000) + SIGN_SECONDS),
        },
      }
      return JSON.stringify(prepared)
    },

    async submit(duelId, wallet, signed, prepared) {
      const box = getAddress(wallet)
      let p: Prepared
      try { p = JSON.parse(prepared) as Prepared } catch { throw new KubStakeError('Something changed. Press Stake again.', 'prepared is not JSON') }
      check(p, duelId, box)
      if (!/^0x[0-9a-fA-F]{130}$/.test(signed)) throw new KubStakeError('The signature is not valid. Press Stake again.', 'bad signature format')
      const m = p.message
      const data = encodeFunctionData({
        abi: playBoxAbi, functionName: 'executeSigned',
        args: [m.target, 0n, BigInt(m.usdtApprove), m.data, BigInt(m.deadline), signed as Hex],
      })
      const out = await send(box, data) // a refused stake throws here, before anything is sent
      // The answer to the send can be lost (a busy RPC) while the stake did land: the chain decides.
      const ok = await confirm(out.hash, out.lost ? 45_000 : 90_000)
      if (ok) return out.hash
      if (ok === false) throw new KubStakeError('The stake did not go through. Try again.', `reverted ${out.hash}`)
      const d = await readDuel(duelId).catch(() => null)
      if (d && seated(d, box)) return out.hash
      throw new KubStakeError('KUB is slow right now. Press Stake again in a moment.', `no receipt for ${out.hash}`)
    },

    async close(duelId, winner) {
      for (let attempt = 0; ; attempt++) {
        let hash: Hash | null = null
        if (attempt) await new Promise((r) => setTimeout(r, 2_000 * attempt))
        try {
          const d = await readDuel(duelId)
          const both = d.status === POT_STATUS.Locked
          const pot2 = d.stake * (both ? 2n : 1n)
          if (d.status === POT_STATUS.None) return { status: 'refunded', tx: null, pot: 0n, outcome: 2, winner: '', recordable: false }
          if (d.status === POT_STATUS.Paid || d.status === POT_STATUS.Refunded) {
            // An earlier try went through and its answer was lost.
            return { status: d.status === POT_STATUS.Paid ? 'paid' : 'refunded', tx: null, pot: d.stake * 2n, outcome: 2, winner: '', recordable: false }
          }
          const w = winner && isAddress(winner) && both && seated(d, getAddress(winner)) ? getAddress(winner) : null
          const data = both
            ? encodeFunctionData({ abi: duelPotAbi, functionName: 'settle', args: [duelId, w ?? zeroAddress] })
            : encodeFunctionData({ abi: duelPotAbi, functionName: 'refund', args: [duelId] })
          const out = await send(pot, data)
          hash = out.hash
          const ok = await confirm(hash, out.lost ? 45_000 : 90_000)
          if (ok === false) throw new Error(`payout reverted ${hash}`)
          if (ok === null) throw new LostAnswer(hash)
          const result: StakeResult = w
            ? { status: 'paid', tx: hash, pot: pot2, outcome: isAddressEqual(w, d.playerA) ? 0 : 1, winner: w, recordable: false }
            : { status: 'refunded', tx: hash, pot: pot2, outcome: 2, winner: '', recordable: false }
          return result
        } catch (e) {
          if (hash && (e instanceof LostAnswer || isLost(e))) {
            const d = await readDuel(duelId).catch(() => null)
            if (d && (d.status === POT_STATUS.Paid || d.status === POT_STATUS.Refunded)) {
              return { status: d.status === POT_STATUS.Paid ? 'paid' : 'refunded', tx: hash, pot: d.stake * 2n, outcome: 2, winner: '', recordable: false }
            }
          }
          if (attempt >= 2) throw explain(e)
        }
      }
    },
  }
}

/** From the Worker's settings. null (with a log line) when something is missing or wrong. */
export function createKubStakesFromEnv(env: Env): KubStakePort | null {
  const network = env.KUB_STAKES_NETWORK === 'mainnet' ? 'mainnet' : env.KUB_STAKES_NETWORK === 'testnet' ? 'testnet' : null
  try {
    if (!network) throw new Error(`KUB_STAKES_NETWORK must be testnet or mainnet, not ${env.KUB_STAKES_NETWORK}`)
    const need = { KUB_STAKES_VAULT: env.KUB_STAKES_VAULT, KUB_STAKES_POT: env.KUB_STAKES_POT, KUB_STAKES_USDT: env.KUB_STAKES_USDT, KUB_STAKES_SERVER_KEY: env.KUB_STAKES_SERVER_KEY }
    const missing = Object.entries(need).filter(([, v]) => !v?.trim()).map(([k]) => k)
    if (missing.length) throw new Error(`missing ${missing.join(', ')}`)
    for (const k of ['KUB_STAKES_VAULT', 'KUB_STAKES_POT', 'KUB_STAKES_USDT'] as const) if (!isAddress(env[k]!.trim())) throw new Error(`${k} is not an address`)
    const key = env.KUB_STAKES_SERVER_KEY!.trim()
    return createKubStakes({
      network,
      rpcUrl: env.KUB_STAKES_RPC_URL || undefined,
      publicRpc: env.KUB_STAKES_PUBLIC_RPC || undefined,
      vault: env.KUB_STAKES_VAULT!.trim() as Address,
      pot: env.KUB_STAKES_POT!.trim() as Address,
      usdt: env.KUB_STAKES_USDT!.trim() as Address,
      key: (key.startsWith('0x') ? key : `0x${key}`) as Hex,
      amount: env.KUB_STAKES_AMOUNT || '1.00',
    })
  } catch (e) {
    console.log(`[stakes] KUB off: ${(e as Error).message}`)
    return null
  }
}

/** For tests: a client on any RPC with the chain id the box signs for. A new connection per request: a local
 *  hardhat node under load can drop a kept-alive one, which made a test fail now and then. */
export function testClient(network: NetworkName, url: string): PublicClient {
  return createPublicClient({ chain: kubChain(network), transport: http(url, { fetchOptions: { headers: { connection: 'close' } } }) }) as PublicClient
}
