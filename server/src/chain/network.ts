// The connection to KUB, and how to behave when it fails.
import { createPublicClient, defineChain, fallback, http, type Chain, type PublicClient } from 'viem'
import { CHAIN_ID, EXPLORER, type NetworkName } from '@killpot/shared'

const PUBLIC_RPC: Record<NetworkName, string[]> = {
  testnet: ['https://rpc-testnet.bitkubchain.io'],
  mainnet: ['https://rpc.bitkubchain.io', 'https://rpc.kubchain.io'],
}

export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11'

export function kubChain(network: NetworkName): Chain {
  return defineChain({
    id: CHAIN_ID[network],
    name: network === 'mainnet' ? 'KUB Mainnet' : 'KUB Testnet',
    nativeCurrency: { name: 'KUB Coin', symbol: network === 'mainnet' ? 'KUB' : 'tKUB', decimals: 18 },
    rpcUrls: { default: { http: PUBLIC_RPC[network] } },
    blockExplorers: { default: { name: 'KUB Scan', url: EXPLORER[network] } },
    contracts: { multicall3: { address: MULTICALL3 } },
  })
}

/** The second address is only for when the first one is down. If it blocks us, we wait instead of going around it. */
export function kubClient(network: NetworkName, rpcUrl?: string): PublicClient {
  const urls = [...new Set([rpcUrl || PUBLIC_RPC[network][0], ...(rpcUrl?.includes('127.0.0.1') ? [] : PUBLIC_RPC[network])])]
  return createPublicClient({
    chain: kubChain(network),
    transport: fallback(urls.map((url) => http(url, { batch: true, retryCount: 0, timeout: 10_000 })), {
      retryCount: 0,
      shouldThrow: (error) => isBlocked(error) || !isUnreachable(error),
    }),
  }) as PublicClient
}

/** How long to wait after an error. A 403 or a 429 means we ask too much: 30 s, 60 s and then 120 s. */
export function backoff(error: unknown, failures: number): number {
  if (/insufficient funds/i.test(reasonOf(error))) return 60_000
  if (isBlocked(error)) return Math.min(30_000 * 2 ** (failures - 1), 120_000)
  return Math.min(2_000 * 2 ** (failures - 1), 60_000)
}

export function isBlocked(error: unknown): boolean {
  return causes(error).some((e) => e.status === 403 || e.status === 429)
}

function isUnreachable(error: unknown): boolean {
  return causes(error).some((e) => e.name === 'HttpRequestError' || e.name === 'TimeoutError')
}

export function reasonOf(error: unknown): string {
  const e = error as { details?: string; shortMessage?: string; message?: string } | undefined
  return (e?.details || e?.shortMessage || e?.message || String(error)).split('\n')[0]
}

interface Cause { name?: string; status?: number; cause?: unknown }

function causes(error: unknown): Cause[] {
  const list: Cause[] = []
  for (let e = error as Cause | undefined; e && typeof e === 'object' && list.length < 10; e = e.cause as Cause | undefined) list.push(e)
  return list
}
