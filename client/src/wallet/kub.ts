// Which network the wallet uses and how to reach it. The network itself is chosen in shared/src/chain.ts.
import { defineChain } from 'viem'
import { createConfig, fallback, http, injected, type Connector } from 'wagmi'
import { walletConnect } from 'wagmi/connectors/walletConnect'
import { CHAIN_ID, EXPLORER, NETWORK } from '@killpot/shared'

const isMainnet = NETWORK === 'mainnet'
const RPC = isMainnet
  ? ['https://rpc.bitkubchain.io', 'https://rpc.kubchain.io']
  : ['https://rpc-testnet.bitkubchain.io']

export const kub = defineChain({
  id: CHAIN_ID[NETWORK],
  name: isMainnet ? 'KUB Mainnet' : 'KUB Testnet',
  nativeCurrency: { name: 'KUB Coin', symbol: isMainnet ? 'KUB' : 'tKUB', decimals: 18 },
  rpcUrls: { default: { http: RPC } },
  blockExplorers: { default: { name: 'KUB Scan', url: EXPLORER[NETWORK] } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
})

/** KUB Wallet in the WalletConnect list, so it comes first. */
const KUB_WALLET = '014d1c4aaa277b04791ac27433485d1440a6aabbcb6b8228719ed1574eac4472'
const projectId: string | undefined = import.meta.env?.VITE_REOWN_PROJECT_ID

// KUB Wallet only exists on phones and only works on mainnet, so on testnet WalletConnect has nothing to offer.
const phoneWallet = isMainnet && projectId
  ? walletConnect({
      projectId,
      metadata: {
        name: 'Killpot',
        description: 'A 3D browser shooter on KUB Chain',
        url: globalThis.location?.origin ?? 'https://killpot.inyakimd.workers.dev',
        icons: [],
      },
      customStoragePrefix: 'killpot',
      qrModalOptions: { explorerRecommendedWalletIds: [KUB_WALLET] },
    })
  : null

/** WalletConnect is heavy and downloads as soon as it is in the list, so it starts there only if it was the last wallet used. */
function usedPhoneWallet() {
  try { return !!localStorage.getItem('wagmi.recentConnectorId')?.includes('walletConnect') } catch { return false }
}

const transport = fallback(RPC.map((url) => http(url, { batch: true, retryCount: 1, retryDelay: 2_000 })))

export const config = createConfig({
  chains: [kub],
  // Wallets that announce themselves appear on their own. injected() is for the ones that do not.
  connectors: [injected(), ...(phoneWallet && usedPhoneWallet() ? [phoneWallet] : [])],
  // The whole venue shares one address: everything is grouped, and nothing is asked on a timer.
  transports: { [CHAIN_ID.mainnet]: transport, [CHAIN_ID.testnet]: transport },
  pollingInterval: 12_000,
})

export const hasPhoneWallet = phoneWallet !== null

let phone: Connector | undefined
/** The WalletConnect connector. The first call starts its download. */
export function getPhoneWallet(): Connector {
  return phone ??= config.connectors.find((c) => c.type === 'walletConnect') ?? config._internal.connectors.setup(phoneWallet!)
}
