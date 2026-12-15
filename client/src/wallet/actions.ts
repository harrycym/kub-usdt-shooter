// What the wallet signs: entering a match and buying a skin. Nothing here knows about React.
import { formatUnits, parseUnits } from 'viem'
import { getGasPrice, multicall, readContract, waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import { ADDRESSES, NETWORK, SKINS, type Address, type Hash, type Hex } from '@killpot/shared'
import { arenaAbi, skinsAbi, usdtAbi } from '@killpot/shared/abi'
import { PlayerError } from './errors.ts'
import { config, kub } from './kub.ts'

export type Step =
  | { state: 'loading'; text: string }
  | { state: 'signing'; text: string }
  | { state: 'confirming'; text: string; hash: Hash }

type Report = (step: Step) => void

const NOT_READY = 'This is not open yet. Try again in a few minutes.'
const { arena, skins, usdt } = ADDRESSES[NETWORK]
const READ_AGAIN = 12_000

export async function enterMatch(player: Address, ticket: Hex, report: Report): Promise<Hash> {
  if (!arena) throw new PlayerError(NOT_READY)
  report({ state: 'loading', text: 'Checking your Arena ticket.' })
  const current = await readContract(config, { address: arena, abi: arenaAbi, functionName: 'playerOfTicket', args: [ticket] })
  if (BigInt(current) !== 0n) throw new PlayerError('This ticket is already registered. No new entry is needed.')
  report({ state: 'signing', text: 'Confirm the entry in your wallet. It only costs the network fee.' })
  const hash = await writeContract(config, {
    ...(await legacy(player)), address: arena, abi: arenaAbi, functionName: 'enter', args: [ticket],
  })
  report({ state: 'confirming', text: 'Entering the match.', hash })
  return settle(hash, async () =>
    (await readContract(config, { address: arena, abi: arenaAbi, functionName: 'playerOfTicket', args: [ticket] })).toLowerCase() === player.toLowerCase())
}

/** Checks the balance and the permission, asks only for what is missing, pays, and ends once the skin is in the wallet. */
export async function buySkin(player: Address, skinId: number, report: Report): Promise<Hash> {
  if (!skins || !usdt) throw new PlayerError(NOT_READY)
  const id = BigInt(skinId)
  report({ state: 'loading', text: 'Checking your USDT.' })
  const [price, owned, balance, allowed, token, decimals] = await multicall(config, {
    allowFailure: false,
    contracts: [
      { address: skins, abi: skinsAbi, functionName: 'priceOf', args: [id] },
      { address: skins, abi: skinsAbi, functionName: 'skinBalance', args: [player, id] },
      { address: usdt, abi: usdtAbi, functionName: 'balanceOf', args: [player] },
      { address: usdt, abi: usdtAbi, functionName: 'allowance', args: [player, skins] },
      { address: skins, abi: skinsAbi, functionName: 'usdt' },
      { address: usdt, abi: usdtAbi, functionName: 'decimals' },
    ],
  })
  if (token.toLowerCase() !== usdt.toLowerCase() || decimals !== 6) {
    throw new PlayerError('The shop token does not match the configured USDT.')
  }
  if (owned > 0n) throw new PlayerError('You already own this skin.')
  if (price === 0n) throw new PlayerError('This skin is not on sale right now.')
  // The price on the screen is a promise: if the contract asks for something else, nobody pays.
  const shown = SKINS.find((skin) => skin.id === skinId)
  if (!shown || parseUnits(shown.priceUsdt, decimals) !== price) throw new PlayerError('The price has changed. Reload the page to see the new one.')
  if (balance < price) throw new PlayerError(`You need ${shown.priceUsdt} USDT on ${kub.name} and you have ${formatUnits(balance, decimals)}.`)

  const approve = async (amount: bigint, text: string) => {
    report({ state: 'signing', text })
    const hash = await writeContract(config, {
      ...(await legacy(player)), address: usdt, abi: usdtAbi, functionName: 'approve', args: [skins, amount],
    })
    report({ state: 'confirming', text: 'Saving your permission.', hash })
    await settle(hash, async () =>
      (await readContract(config, { address: usdt, abi: usdtAbi, functionName: 'allowance', args: [player, skins] })) === amount)
  }
  if (allowed < price) {
    // USDT does not let you change a permission that is not zero.
    if (allowed > 0n) await approve(0n, 'Clear your old USDT permission in your wallet.')
    await approve(price, `Step 1 of 2: allow ${shown.priceUsdt} USDT in your wallet. Nothing is paid yet.`)
  }

  report({ state: 'signing', text: `${allowed < price ? 'Step 2 of 2: pay' : 'Pay'} ${shown.priceUsdt} USDT in your wallet.` })
  const hash = await writeContract(config, {
    ...(await legacy(player)), address: skins, abi: skinsAbi, functionName: 'buySkin', args: [id],
  })
  report({ state: 'confirming', text: 'Paying for your skin.', hash })
  return settle(hash, async () =>
    (await readContract(config, { address: skins, abi: skinsAbi, functionName: 'skinBalance', args: [player, id] })) > 0n)
}

/** The skins in a wallet, by id. */
export async function skinsOf(player: Address): Promise<number[]> {
  if (!skins) return []
  return (await readContract(config, { address: skins, abi: skinsAbi, functionName: 'skinsOf', args: [player] })).map(Number)
}

/** KUB has no EIP-1559, so the gas price is read from the chain and set by hand. */
async function legacy(player: Address) {
  return { account: player, chainId: kub.id, type: 'legacy', gasPrice: await getGasPrice(config) } as const
}

/**
 * Waits until the transaction is in a block. Some phone wallets return a hash the node does not know,
 * so when there is no receipt in time, what counts is whether the contract already shows the change.
 */
async function settle(hash: Hash, isDone: () => Promise<boolean>): Promise<Hash> {
  const receipt = await waitForTransactionReceipt(config, { hash, pollingInterval: READ_AGAIN, timeout: 45_000 }).catch((error: Error) => {
    if (/timed out|could not be found|took too long/i.test(error.message)) return null
    throw error
  })
  if (receipt?.status === 'success') return receipt.transactionHash
  if (receipt) throw new PlayerError('The network rejected it. Only the network fee was charged. Try again.')
  for (let i = 0; i < 3; i++) {
    if (await isDone()) return hash
    await new Promise((resolve) => setTimeout(resolve, READ_AGAIN))
  }
  throw new PlayerError('KUB is taking too long. Look at your wallet before you try again, it may still go through.')
}
