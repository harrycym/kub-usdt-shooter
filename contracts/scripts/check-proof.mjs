// Cross-check saved KUB transaction and receipt data without connecting to a chain.
// Usage: node contracts/scripts/check-proof.mjs arena|skin transaction.json receipt.json
// Process: compare mined JSON-RPC results with the game's configured addresses and events.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getAddress, Interface, isHexString, parseUnits, ZeroAddress, ZeroHash } from 'ethers'
import { ADDRESSES, CHAIN_ID, SKINS, txLink } from '../../shared/src/chain.ts'
import { arenaAbi, skinsAbi } from '../../shared/src/abi.ts'

const arena = new Interface(arenaAbi)
const skins = new Interface(skinsAbi)
const token = new Interface(['event Transfer(address indexed from, address indexed to, uint256 value)'])

function address(value) {
  assert(value && getAddress(value) !== ZeroAddress, 'Missing contract address')
  return getAddress(value)
}

export function checkProof(kind, tx, receipt, addresses = ADDRESSES.mainnet) {
  assert(kind === 'arena' || kind === 'skin', 'Select arena or skin')
  assert.equal(Number(tx.chainId), CHAIN_ID.mainnet, 'Expected KUB Mainnet (96)')
  assert(isHexString(tx.hash, 32) && tx.hash !== ZeroHash, 'Invalid transaction hash')
  assert(isHexString(tx.blockHash, 32) && tx.blockHash !== ZeroHash, 'Expected a mined transaction')
  assert.equal(receipt.transactionHash, tx.hash, 'Different transaction')
  assert.equal(receipt.blockHash, tx.blockHash, 'Different block')
  assert.equal(receipt.status, '0x1', 'Expected a successful JSON-RPC receipt')
  assert.equal(address(tx.to), address(receipt.to), 'Different transaction target')
  function events(contract, abi) {
    return receipt.logs.filter(log => getAddress(log.address) === contract).map(log => {
      assert(!log.removed && log.transactionHash === tx.hash && log.blockHash === tx.blockHash, 'Unrelated or removed log')
      return abi.parseLog(log)
    }).filter(Boolean)
  }

  if (kind === 'arena') {
    const target = address(addresses.arena)
    assert.equal(address(tx.to), target, 'Expected a direct call to KillpotArena')
    const event = events(target, arena).find(e => ['Entered', 'Kill', 'MatchClosed'].includes(e.name))
    assert(event, 'Missing arena gameplay event')
    return event.name
  }

  // A wallet can wrap the purchase. Identify each event by its emitting contract.
  const shop = address(addresses.skins)
  const usdt = address(addresses.usdt)
  assert.notEqual(shop, usdt)
  const sale = events(shop, skins)
  const payments = events(usdt, token)
  for (const { name, args } of sale) {
    if (name !== 'SkinBought') continue
    const { player, skinId, tokenId, price } = args
    const item = SKINS.find(skin => BigInt(skin.id) === skinId)
    if (!item || price <= 0n || price !== parseUnits(item.priceUsdt, 6) || player === ZeroAddress) continue
    const paid = payments.some(e => e.name === 'Transfer' && e.args.from === player &&
      e.args.to === shop && e.args.value === price)
    const minted = sale.some(e => e.name === 'Transfer' && e.args.from === ZeroAddress &&
      e.args.to === player && e.args.tokenId === tokenId)
    if (paid && minted) return 'SkinBought'
  }
  throw new Error('Missing matching USDT payment, skin mint and SkinBought event')
}

if (import.meta.main) {
  try {
    const [kind, transactionPath, receiptPath] = process.argv.slice(2)
    const read = path => {
      const json = JSON.parse(readFileSync(path, 'utf8'))
      return json.result ?? json
    }
    const tx = read(transactionPath)
    const event = checkProof(kind, tx, read(receiptPath))
    console.log(`Local data matches ${event}. Verify independently on ${txLink('mainnet', tx.hash)}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
