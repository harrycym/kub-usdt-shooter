// Turns any wallet or network error into one sentence a player understands.
import { NETWORK } from '@killpot/shared'

/** An error whose message is already written for the player. */
export class PlayerError extends Error {}

const COIN = NETWORK === 'mainnet' ? 'KUB' : 'tKUB'

const KNOWN: [RegExp, string][] = [
  [/user rejected|user denied|rejected the request|declined|\b4001\b/i, 'You declined it in your wallet. Nothing was charged.'],
  [/insufficient funds|gas required exceeds allowance|exceeds the balance/i, `You need a little ${COIN} in your wallet to pay the network fee.`],
  [/AlreadyOwned/, 'You already own this skin.'],
  [/NotForSale/, 'This skin is not on sale right now.'],
  [/TicketAlreadyUsed/, 'This entry was already used. Reload the page to get a new one.'],
  [/already pending|\b-32002\b/i, 'Your wallet is already asking you something. Open it to continue.'],
  [/does not match the target chain|chain.*(mismatch|not configured|not supported)|unrecognized chain|\b4902\b/i, `Your wallet is on another network. Switch it to ${COIN === 'KUB' ? 'KUB Mainnet' : 'KUB Testnet'} and try again.`],
  [/connector not connected|not connected|unauthorized/i, 'Your wallet disconnected. Connect it again.'],
  [/provider not found|no provider/i, 'We cannot find that wallet. Install it or choose another one.'],
  [/connection request reset|proposal expired|modal closed/i, 'The connection was closed before it finished. Try again.'],
  [/\b(403|429)\b|too many requests|fetch failed|failed to fetch|http request failed|timed out|took too long/i, 'KUB is not answering right now. Wait a minute and try again.'],
]

export function explain(error: unknown): string {
  if (error instanceof PlayerError) return error.message
  const text = textOf(error)
  return KNOWN.find(([pattern]) => pattern.test(text))?.[1] ?? 'Could not confirm the request. Check your wallet before retrying.'
}

function textOf(error: unknown): string {
  const parts: string[] = []
  for (let e = error as { name?: string; code?: unknown; message?: string; cause?: unknown } | undefined, i = 0; e && i < 8; e = e.cause as typeof e, i++) {
    parts.push(String(e.name ?? ''), String(e.code ?? ''), String(e.message ?? e))
  }
  return parts.join(' ')
}
