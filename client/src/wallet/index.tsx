// The wallet: a provider, what the game may know about it, and three plain components without any design.
//
// How to dress them: every component is <div class="wallet wallet-connect|wallet-enter|wallet-buy" data-state="...">
// with <button class="wallet-button"> and <p class="wallet-text" role="status">. data-state is one of
// idle, loading, signing, confirming, done or error. No wallet code is needed outside this folder.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain, WagmiProvider, type Connector } from 'wagmi'
import { NETWORK, SKINS, txLink, type Address, type Hash, type Hex } from '@killpot/shared'
import { buySkin, enterMatch, skinsOf, type Step } from './actions.ts'
import { explain } from './errors.ts'
import { config, getPhoneWallet, hasPhoneWallet, kub } from './kub.ts'

const queries = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 2, retryDelay: 12_000 } } })
const skinsKey = (address: Address | null) => ['killpot-skins', address]

/** Wraps the whole page. */
export function WalletProvider({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queries}>{children}</QueryClientProvider>
    </WagmiProvider>
  )
}

/** What the rest of the game may know about the wallet. skins are the ids the player owns. */
export function useWallet(): { address: Address | null; skins: number[] } {
  const { address = null } = useConnection()
  const { data } = useQuery({ queryKey: skinsKey(address), queryFn: () => skinsOf(address!), enabled: !!address })
  return { address, skins: data ?? NO_SKINS }
}
const NO_SKINS: number[] = []

type View = { state: 'idle' } | Step | { state: 'done'; text: string; hash?: Hash } | { state: 'error'; text: string }

/** Runs one action at a time and turns every step into something to show. */
function useSteps() {
  const [view, setView] = useState<View>({ state: 'idle' })
  const busy = useRef(false)
  const run = useCallback(async (action: (report: (step: Step) => void) => Promise<{ text: string; hash?: Hash }>) => {
    if (busy.current) return
    busy.current = true
    try {
      setView({ state: 'done', ...(await action(setView)) })
    } catch (error) {
      console.warn('[wallet]', error)
      setView({ state: 'error', text: explain(error) })
    } finally {
      busy.current = false
    }
  }, [])
  const reset = useCallback(() => { if (!busy.current) setView({ state: 'idle' }) }, [])
  return { view, run, reset, isBusy: view.state === 'loading' || view.state === 'signing' || view.state === 'confirming' }
}

function Box({ name, view, children }: { name: string; view: View; children?: ReactNode }) {
  return (
    <div className={`wallet wallet-${name}`} data-state={view.state}>
      {children}
      {'text' in view && view.text && (
        <p className="wallet-text" role="status">
          {view.text}{' '}
          {'hash' in view && view.hash && <a className="wallet-link" href={txLink(NETWORK, view.hash)} target="_blank" rel="noreferrer">See it on KUB Scan</a>}
        </p>
      )}
    </div>
  )
}

/** Asks the wallet to move to KUB, adding the network if the wallet does not know it. */
function useKub() {
  const { chainId } = useConnection()
  const { mutateAsync: switchChain } = useSwitchChain()
  return useCallback(async (report: (step: Step) => void) => {
    if (chainId === kub.id) return
    report({ state: 'signing', text: `Your wallet is on another network. Let it switch to ${kub.name}.` })
    await switchChain({ chainId: kub.id })
  }, [chainId, switchChain])
}

interface Wallet { id: string; name: string; icon?: string; connector: () => Connector }

/** The wallets to offer: the ones that announce themselves, or whatever the page has when none does. KUB Wallet first. */
function useWallets(): Wallet[] {
  const all = useConnectors()
  const announced = all.filter((c) => c.type === 'injected' && c.id !== 'injected')
  const plain = announced.length || !('ethereum' in window) ? [] : all.filter((c) => c.id === 'injected')
  const isKub = (c: Connector) => Number(c.id === 'com.kubwallet')
  const here = [...announced.sort((a, b) => isKub(b) - isKub(a)), ...plain]
  const wallets: Wallet[] = here.map((c) => ({ id: c.uid, name: c.id === 'injected' ? 'Browser wallet' : c.name, icon: c.icon?.trim(), connector: () => c }))
  if (hasPhoneWallet) wallets.push({ id: 'phone', name: 'KUB Wallet on your phone', connector: getPhoneWallet })
  return wallets
}

const short = (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`

export function ConnectWallet() {
  const { address, chainId, status } = useConnection()
  const { mutateAsync: connect } = useConnect()
  const { mutate: disconnect } = useDisconnect()
  const wallets = useWallets()
  const toKub = useKub()
  const { view, run, reset, isBusy } = useSteps()
  const [isOpen, setOpen] = useState(false)

  useEffect(() => { if (address) setOpen(false) }, [address])

  if (address) {
    return (
      <Box name="connect" view={view.state === 'idle' ? { state: 'done', text: '' } : view}>
        <span className="wallet-address">{short(address)}</span>
        {chainId !== kub.id && (
          <button className="wallet-button" disabled={isBusy} onClick={() => run(async (report) => { await toKub(report); return { text: '' } })}>Switch to {kub.name}</button>
        )}
        <button className="wallet-button wallet-quiet" onClick={() => { reset(); disconnect() }}>Disconnect</button>
      </Box>
    )
  }

  const open = (wallet: Wallet) => run(async (report) => {
    report({ state: 'signing', text: `Accept the connection in ${wallet.id === 'phone' ? 'your wallet' : wallet.name}.` })
    await connect({ connector: wallet.connector(), chainId: kub.id })
    return { text: '' }
  })
  const isWaiting = isBusy || status === 'reconnecting'

  return (
    <Box name="connect" view={view}>
      {!isOpen && (
        <button className="wallet-button" disabled={isWaiting} onClick={() => { reset(); if (wallets.length === 1) void open(wallets[0]); else setOpen(true) }}>Connect wallet</button>
      )}
      {isOpen && (wallets.length
        ? wallets.map((w) => (
            <button key={w.id} className="wallet-button" disabled={isWaiting} onClick={() => open(w)}>
              {w.icon && <img className="wallet-icon" src={w.icon} alt="" width={20} height={20} />} {w.name}
            </button>
          ))
        : <p className="wallet-text">No wallet found here. Open this page inside your wallet app, or play as a guest.</p>)}
    </Box>
  )
}

/** Signs enter(ticket). The game tells the server when onEntered fires. Shows nothing until a wallet is connected. */
export function EnterMatch({ ticket, onEntered }: { ticket: Hex | null; onEntered: (hash: Hash) => void }) {
  const { address } = useConnection()
  const toKub = useKub()
  const { view, run, reset, isBusy } = useSteps()

  // A new connection to the server brings a new ticket, and that one has to be signed again.
  useEffect(reset, [ticket, address, reset])
  if (!address) return null

  const enter = () => run(async (report) => {
    await toKub(report)
    const hash = await enterMatch(address, ticket!, report)
    onEntered(hash)
    return { text: 'Arena entry confirmed on ' + kub.name + '.', hash }
  })
  return (
    <Box name="enter" view={view}>
      {view.state !== 'done' && <>
        <span className="wallet-text">{kub.name} · Entry costs a {kub.nativeCurrency.symbol} network fee. Match results stay in the game.</span>
        <button className="wallet-button" disabled={!ticket || isBusy} onClick={enter}>Enter with wallet</button>
      </>}
    </Box>
  )
}

/** Pays for a skin. onBought fires once the purchase is confirmed, never before. */
export function BuySkin({ skinId, onBought }: { skinId: number; onBought: (hash: Hash) => void }) {
  const { address, skins } = useWallet()
  const client = useQueryClient()
  const toKub = useKub()
  const { view, run, reset, isBusy } = useSteps()
  const skin = SKINS.find((s) => s.id === skinId)

  useEffect(reset, [address, skinId, reset])
  if (!address || !skin) return null

  const buy = () => run(async (report) => {
    await toKub(report)
    const hash = await buySkin(address, skinId, report)
    client.setQueryData<number[]>(skinsKey(address), (owned = []) => [...new Set([...owned, skinId])])
    onBought(hash)
    return { text: `${skin.name} is yours.`, hash }
  })
  if (skins.includes(skinId) && !isBusy) {
    return <Box name="buy" view={view.state === 'done' ? view : { state: 'done', text: `You own ${skin.name}.` }} />
  }
  return (
    <Box name="buy" view={view}>
      <button className="wallet-button" disabled={isBusy} onClick={buy}>Buy {skin.name} for {skin.priceUsdt} USDT</button>
    </Box>
  )
}
