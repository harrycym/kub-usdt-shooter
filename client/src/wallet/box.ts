// The duel balance: the player's own deposit box on KUB (PlayVault + PlayBox). Nothing here knows about React.
//
// - The player's wallet confirms three things only: a deposit (which also starts a play session), starting a new
//   session, and taking everything out. Only the player can take anything out of their box.
// - A stake needs no wallet prompt: a key kept in this browser (the session key) signs it, and the game server sends
//   it and pays the KUB fee. The box only lets that key stake in the duel pot, up to the session's limit.
import { createPublicClient, createWalletClient, custom, defineChain, formatUnits, getAddress, http, isAddressEqual, parseUnits, toFunctionSelector, type Chain, type EIP1193Provider, type PublicClient } from 'viem'
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { getConnection } from 'wagmi/actions'
import type { Address, Hash, Hex, KubStakeInfo } from '@killpot/shared'
import { usdtAbi } from '@killpot/shared/abi'
import { playBoxAbi, playVaultAbi, CALL_TYPES, PLAYBOX_DOMAIN } from '@killpot/shared/playbox'
import { PlayerError } from './errors.ts'
import { config } from './kub.ts'
import type { Step } from './actions.ts'

type Report = (step: Step) => void
const KEY = 'killpot.duelKey'
const SESSION_HOURS = 6
const READ_AGAIN = 4_000
const JOIN = toFunctionSelector('join(bytes32)')

export interface BoxState {
  player: Address
  box: Address
  /** USDT in the box, and in the player's wallet (6 decimals). */
  usdt: bigint
  walletUsdt: bigint
  /** This browser's session: stakes need no prompt until `expiry`, up to `usdtLeft`. */
  session: { active: boolean; expiry: number; usdtLeft: bigint } | null
  /** Most a session can be opened for, and most one deposit can be. */
  sessionCap: bigint
  depositCap: bigint
}

export const usdtText = (v: bigint) => {
  const s = formatUnits(v, 6)
  const [w, f = ''] = s.split('.')
  return `${w}.${f.padEnd(2, '0')}`
}

/** This browser's session key. Made once and kept here; it can only stake within a session the player opened. */
export function sessionKey(): PrivateKeyAccount {
  let k = localStorage.getItem(KEY) as Hex | null
  if (!k || !/^0x[0-9a-fA-F]{64}$/.test(k)) {
    k = generatePrivateKey()
    localStorage.setItem(KEY, k)
  }
  return privateKeyToAccount(k)
}

function chainOf(info: KubStakeInfo): Chain {
  return defineChain({
    id: info.chainId,
    name: info.chainId === 96 ? 'KUB Mainnet' : info.chainId === 25925 ? 'KUB Testnet' : `KUB ${info.chainId}`,
    nativeCurrency: { name: 'KUB Coin', symbol: info.chainId === 96 ? 'KUB' : 'tKUB', decimals: 18 },
    rpcUrls: { default: { http: [info.rpc] } },
    blockExplorers: { default: { name: 'KUB Scan', url: info.explorer } },
  })
}

const readers = new Map<string, PublicClient>()
function reader(info: KubStakeInfo): PublicClient {
  let r = readers.get(info.rpc)
  if (!r) {
    r = createPublicClient({ chain: chainOf(info), transport: http(info.rpc, { batch: true, retryCount: 1, retryDelay: 2_000 }) }) as PublicClient
    readers.set(info.rpc, r)
  }
  return r
}

/** Everything the duel balance shows, in one batch of reads. */
export async function readBox(info: KubStakeInfo, player: Address): Promise<BoxState> {
  const r = reader(info)
  const key = sessionKey().address
  const box = await r.readContract({ address: info.vault, abi: playVaultAbi, functionName: 'predictBox', args: [player] })
  const [made, usdt, walletUsdt, limits] = await Promise.all([
    r.readContract({ address: info.vault, abi: playVaultAbi, functionName: 'boxOf', args: [player] }),
    r.readContract({ address: info.usdt, abi: usdtAbi, functionName: 'balanceOf', args: [box] }),
    r.readContract({ address: info.usdt, abi: usdtAbi, functionName: 'balanceOf', args: [player] }),
    r.readContract({ address: info.vault, abi: playVaultAbi, functionName: 'limits' }),
  ])
  let session: BoxState['session'] = null
  if (!isAddressEqual(made, '0x0000000000000000000000000000000000000000')) {
    const [[active, expiry, , usdtLeft], forDuels] = await Promise.all([
      r.readContract({ address: box, abi: playBoxAbi, functionName: 'sessionOf', args: [key] }),
      r.readContract({ address: box, abi: playBoxAbi, functionName: 'sessionCanPlay', args: [key, info.pot] }),
    ])
    session = { active: active && forDuels, expiry: Number(expiry), usdtLeft }
  }
  return { player, box, usdt, walletUsdt, session, sessionCap: limits.sessionCapUsdt, depositCap: limits.depositCapUsdt }
}

/** The connected wallet, on the stakes' network (switching or adding it if needed). */
async function walletOn(info: KubStakeInfo, report: Report) {
  const { address, connector } = getConnection(config)
  if (!address || !connector) throw new PlayerError('Connect your wallet first.')
  const provider = (await connector.getProvider()) as EIP1193Provider
  const chain = chainOf(info)
  const current = Number(await provider.request({ method: 'eth_chainId' }))
  if (current !== info.chainId) {
    report({ state: 'signing', text: `Your wallet is on another network. Let it switch to ${chain.name}.` })
    const id = `0x${info.chainId.toString(16)}` as const
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: id }] })
    } catch (e) {
      if ((e as { code?: number })?.code !== 4902 && !/unrecognized|not added|unknown chain/i.test(String((e as Error)?.message))) throw e
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [{ chainId: id, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: [info.rpc], blockExplorerUrls: [info.explorer] }],
      })
    }
  }
  return { player: getAddress(address), wallet: createWalletClient({ account: getAddress(address), chain, transport: custom(provider) }) }
}

/** Sends one wallet transaction (legacy: KUB has no EIP-1559) and waits until the chain shows `isDone`. */
async function send(info: KubStakeInfo, report: Report, ask: string, busy: string, call: Parameters<ReturnType<typeof createWalletClient>['writeContract']>[0], isDone: () => Promise<boolean>): Promise<Hash> {
  const { wallet } = await walletOn(info, report)
  const r = reader(info)
  report({ state: 'signing', text: ask })
  const hash = await wallet.writeContract({ ...call, type: 'legacy', gasPrice: await r.getGasPrice() } as never)
  report({ state: 'confirming', text: busy, hash })
  // Some phone wallets return a hash the node does not know: then what counts is whether the chain shows the change.
  const receipt = await r.waitForTransactionReceipt({ hash, pollingInterval: READ_AGAIN, timeout: 45_000 }).catch(() => null)
  if (receipt?.status === 'success') return hash
  if (receipt) throw new PlayerError('The network rejected it. Only the network fee was charged. Try again.')
  for (let i = 0; i < 3; i++) {
    if (await isDone()) return hash
    await new Promise((resolve) => setTimeout(resolve, READ_AGAIN * 3))
  }
  throw new PlayerError('KUB is taking too long. Look at your wallet before you try again, it may still go through.')
}

/** Puts `amount` USDT in the box and starts a session for this browser. amount 0: only starts a session. */
export async function deposit(info: KubStakeInfo, amount: bigint, report: Report): Promise<Hash> {
  const { player } = await walletOn(info, report)
  report({ state: 'loading', text: 'Checking your USDT.' })
  const s = await readBox(info, player)
  if (amount > s.walletUsdt) throw new PlayerError(`You have ${usdtText(s.walletUsdt)} USDT in your wallet.`)
  if (amount > s.depositCap) throw new PlayerError(`One deposit can be at most ${usdtText(s.depositCap)} USDT.`)
  const r = reader(info)
  const steps = amount > 0n ? 2 : 1
  if (amount > 0n) {
    const allowed = await r.readContract({ address: info.usdt, abi: usdtAbi, functionName: 'allowance', args: [player, info.vault] })
    if (allowed < amount) {
      const approve = (value: bigint, ask: string) => send(info, report, ask, 'Saving your permission.',
        { address: info.usdt, abi: usdtAbi, functionName: 'approve', args: [info.vault, value], account: player, chain: chainOf(info) } as never,
        async () => (await r.readContract({ address: info.usdt, abi: usdtAbi, functionName: 'allowance', args: [player, info.vault] })) === value)
      // USDT does not let you change a permission that is not zero.
      if (allowed > 0n) await approve(0n, 'Clear your old USDT permission in your wallet.')
      await approve(amount, `Step 1 of 2: allow ${usdtText(amount)} USDT in your wallet. Nothing is paid yet.`)
    }
  }
  // The session may stake everything in the box (up to the vault's cap), for a few hours, in duels only.
  const limit = s.usdt + amount < s.sessionCap ? s.usdt + amount : s.sessionCap
  const now = Math.floor(Date.now() / 1000)
  const session = { key: sessionKey().address, expiry: BigInt(now + SESSION_HOURS * 3600), kubLimit: 0n, usdtLimit: limit, gas: 0n, games: [info.pot] }
  const before = s.usdt
  return send(info, report,
    amount > 0n ? `${steps === 2 ? 'Step 2 of 2: confirm' : 'Confirm'} the deposit of ${usdtText(amount)} USDT in your wallet.` : 'Confirm in your wallet to start playing. Nothing is paid.',
    amount > 0n ? 'Depositing.' : 'Starting your session.',
    { address: info.vault, abi: playVaultAbi, functionName: 'deposit', args: [amount, session], account: player, chain: chainOf(info) } as never,
    async () => {
      const now2 = await readBox(info, player)
      return now2.usdt >= before + amount && !!now2.session?.active
    })
}

/** All USDT in the box back to the player's wallet. */
export async function takeOut(info: KubStakeInfo, report: Report): Promise<Hash> {
  const { player } = await walletOn(info, report)
  const s = await readBox(info, player)
  if (s.usdt === 0n) throw new PlayerError('Your duel balance is empty.')
  return send(info, report, `Confirm in your wallet: take ${usdtText(s.usdt)} USDT back to your wallet.`, 'Taking everything out.',
    { address: s.box, abi: playBoxAbi, functionName: 'withdrawAll', account: player, chain: chainOf(info) } as never,
    async () => (await readBox(info, player)).usdt === 0n)
}

/**
 * Signs what the server prepared for a stake, with the session key and no prompt, after checking it is a stake in this
 * duel pot from this box for at most the shown amount. Anything else is refused.
 */
export function stakeSigner(info: KubStakeInfo, box: Address, amount: string) {
  const most = parseUnits(amount, 6)
  return async (prepared: string): Promise<Hex> => {
    const p = JSON.parse(prepared)
    const m = p?.message ?? {}
    const ok = p?.primaryType === 'Call' && p?.domain?.name === PLAYBOX_DOMAIN.name && p?.domain?.version === PLAYBOX_DOMAIN.version
      && Number(p?.domain?.chainId) === info.chainId && isAddressEqual(p.domain.verifyingContract, box)
      && isAddressEqual(m.target, info.pot) && BigInt(m.value) === 0n && BigInt(m.usdtApprove) <= most
      && typeof m.data === 'string' && m.data.slice(0, 10) === JOIN && m.data.length === 74
    if (!ok) throw new PlayerError('That was not a stake for this duel. Nothing was signed.')
    return sessionKey().signTypedData({
      domain: { ...PLAYBOX_DOMAIN, chainId: info.chainId, verifyingContract: box },
      types: CALL_TYPES,
      primaryType: 'Call',
      message: { target: m.target, value: 0n, usdtApprove: BigInt(m.usdtApprove), data: m.data, nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) },
    })
  }
}
