// Phone/browser side: find Phantom (or any Solana wallet) through the Wallet Standard, connect,
// and sign the stake transaction the game server prepared. No Solana SDK needed.
//
//   const w = await connectSolanaWallet()               // opens Phantom's connect prompt
//   const signed = await w.signTransactionBase64(txB64)  // the player approves the 0.10 USDT stake
//
// On a phone, Phantom only exists inside Phantom's own browser: use phantomBrowseLink(location.href)
// to offer an "Open in Phantom" button when no wallet is found.
import { fromBase64, toBase64 } from './solana.ts'

type WalletAccount = { address: string; publicKey: Uint8Array; chains: readonly string[]; features: readonly string[] }
type StandardWallet = {
  name: string
  icon: string
  chains: readonly string[]
  accounts: readonly WalletAccount[]
  features: Record<string, unknown>
}
type ConnectFeature = { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> }
type DisconnectFeature = { disconnect(): Promise<void> }
type SignTxFeature = {
  supportedTransactionVersions?: readonly (string | number)[]
  signTransaction(...inputs: { account: WalletAccount; transaction: Uint8Array; chain?: string }[]): Promise<readonly { signedTransaction: Uint8Array }[]>
}

export type SolanaCluster = 'devnet' | 'mainnet'

export type ConnectedWallet = {
  name: string
  icon: string
  address: string
  /** Signs one transaction (base64 in, base64 out). Throws if the player rejects. */
  signTransactionBase64(txBase64: string): Promise<string>
  disconnect(): Promise<void>
}

/** Collects every Wallet Standard wallet the page can see (Phantom, Solflare, Backpack...). */
export function discoverWallets(target: EventTarget = globalThis as unknown as EventTarget): StandardWallet[] {
  const found: StandardWallet[] = []
  const api = Object.freeze({
    register(...wallets: StandardWallet[]) {
      for (const w of wallets) if (!found.includes(w)) found.push(w)
      return () => undefined
    },
  })
  const onRegister = (e: Event) => {
    const cb = (e as CustomEvent).detail
    if (typeof cb === 'function') cb(api)
  }
  target.addEventListener('wallet-standard:register-wallet', onRegister)
  target.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }))
  target.removeEventListener('wallet-standard:register-wallet', onRegister)
  return found
}

function usable(w: StandardWallet, chain: string): boolean {
  return 'standard:connect' in w.features && 'solana:signTransaction' in w.features && w.chains.includes(chain)
}

/** Waits briefly for wallets that register late (some mobile in-app browsers inject after load). */
export async function findSolanaWallets(cluster: SolanaCluster = 'devnet', target?: EventTarget, waitMs = 600): Promise<StandardWallet[]> {
  const chain = `solana:${cluster}`
  const deadline = Date.now() + waitMs
  for (;;) {
    const ws = discoverWallets(target).filter((w) => usable(w, chain))
    if (ws.length || Date.now() >= deadline) {
      // Phantom first.
      return ws.sort((a, b) => Number(/phantom/i.test(b.name)) - Number(/phantom/i.test(a.name)))
    }
    await new Promise((r) => setTimeout(r, 100))
  }
}

/** Connects the first Solana wallet found (Phantom preferred). Throws NoWalletError if there is none. */
export async function connectSolanaWallet(cluster: SolanaCluster = 'devnet', opts: { target?: EventTarget; prefer?: string } = {}): Promise<ConnectedWallet> {
  const chain = `solana:${cluster}`
  const wallets = await findSolanaWallets(cluster, opts.target)
  const wallet = (opts.prefer && wallets.find((w) => w.name === opts.prefer)) || wallets[0]
  if (!wallet) throw new NoWalletError()
  const { accounts } = await (wallet.features['standard:connect'] as ConnectFeature).connect()
  const account = accounts.find((a) => a.chains.includes(chain)) ?? accounts[0]
  if (!account) throw new Error('The wallet did not share an account')
  const signer = wallet.features['solana:signTransaction'] as SignTxFeature
  return {
    name: wallet.name,
    icon: wallet.icon,
    address: account.address,
    async signTransactionBase64(txBase64: string) {
      const [out] = await signer.signTransaction({ account, transaction: fromBase64(txBase64), chain })
      if (!out?.signedTransaction) throw new Error('The wallet returned nothing')
      return toBase64(out.signedTransaction)
    },
    async disconnect() {
      const d = wallet.features['standard:disconnect'] as DisconnectFeature | undefined
      await d?.disconnect()
    },
  }
}

export class NoWalletError extends Error {
  constructor() {
    super('No Solana wallet found. On a phone, open the game inside the Phantom app.')
    this.name = 'NoWalletError'
  }
}

/** True when the player cancelled in the wallet (so the game can say "Stake cancelled" instead of an error). */
export function isUserRejection(e: unknown): boolean {
  const err = e as { code?: number; name?: string; message?: string }
  return err?.code === 4001 || /reject|cancel|denied|declined/i.test(`${err?.name} ${err?.message}`)
}

/** A link that opens this page inside the Phantom app (for phones without the wallet in the browser). */
export function phantomBrowseLink(pageUrl: string): string {
  const ref = new URL(pageUrl).origin
  return `https://phantom.app/ul/browse/${encodeURIComponent(pageUrl)}?ref=${encodeURIComponent(ref)}`
}
