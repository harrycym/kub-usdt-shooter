// The browser's side of a staked duel: it talks to Solana for the server, which cannot (the free public
// RPCs refuse Cloudflare). It fetches blockhashes and the duel account, and sends transactions that are
// already signed. Nothing here can move money on its own: every transaction is the server's and the player's.
import { Rpc, addr, deserializeTransaction, fromBase64, stakeErrorText, toBase64, transactionId } from './escrow.ts'

export interface StakeRelay {
  blockhash(): Promise<string>
  /** The account's data (base64), or null when it does not exist. */
  account(address: string): Promise<string | null>
  /** Sends a fully signed transaction (base64) and waits until it is confirmed. Returns its signature. */
  send(signed: string): Promise<string>
}

export { stakeErrorText }

export function stakeRelay(rpcUrl: string): StakeRelay {
  const rpc = new Rpc(rpcUrl)
  return {
    blockhash: async () => (await rpc.latestBlockhash()).blockhash,
    async account(address) {
      const info = await rpc.accountInfo(addr(address))
      return info && info.data.length ? toBase64(info.data) : null
    },
    async send(signed) {
      const tx = deserializeTransaction(fromBase64(signed))
      const sig = transactionId(tx)
      try {
        return await rpc.sendAndConfirm(tx)
      } catch (e) {
        // The other player's browser may have sent the same transaction first.
        const r = await rpc.call<{ value: Array<null | { err: unknown; confirmationStatus?: string }> }>(
          'getSignatureStatuses', [[sig], { searchTransactionHistory: true }],
        ).catch(() => null)
        const st = r?.value[0]
        if (st && !st.err && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return sig
        throw e
      }
    },
  }
}
