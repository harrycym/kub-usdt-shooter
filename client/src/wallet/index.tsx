// PLACEHOLDER by GAME. From the first push this folder belongs to CHAIN: replace everything, keep every name.
import type { ReactNode } from 'react'
import type { Address, Hash, Hex } from '@killpot/shared'

/** Wraps the whole page. */
export function WalletProvider({ children }: { children: ReactNode }) {
  return <>{children}</>
}

/** What the rest of the game may know about the wallet. skins are the ids the player owns. */
export function useWallet(): { address: Address | null; skins: number[] } {
  return { address: null, skins: [] }
}

export function ConnectWallet() {
  return null
}

/** Signs enter(ticket). The game tells the server when onEntered fires. */
export function EnterMatch(_: { ticket: Hex | null; onEntered: (hash: Hash) => void }) {
  return null
}

/** Pays for a skin. onBought fires once the purchase is confirmed, never before. */
export function BuySkin(_: { skinId: number; onBought: (hash: Hash) => void }) {
  return null
}
