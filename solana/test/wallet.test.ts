// The phone side without a phone: a stand-in Wallet Standard wallet that signs like Phantom.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addrStr,
  compileTransaction,
  deserializeTransaction,
  fromBase64,
  isSigned,
  ixJoin,
  newDuelId,
  randomKeypair,
  serializeTransaction,
  signTransaction,
  toBase64,
  type Keypair,
} from '../src/escrow.ts'
import { connectSolanaWallet, findSolanaWallets, isUserRejection, NoWalletError, phantomBrowseLink } from '../src/wallet.ts'

function fakeWallet(target: EventTarget, kp: Keypair, name = 'Phantom', chains = ['solana:devnet', 'solana:mainnet'], reject = false) {
  const account = { address: addrStr(kp.address), publicKey: kp.address, chains, features: ['solana:signTransaction'] }
  const wallet = {
    name,
    icon: 'data:image/svg+xml,',
    chains,
    accounts: [account],
    features: {
      'standard:connect': { connect: async () => ({ accounts: [account] }) },
      'solana:signTransaction': {
        supportedTransactionVersions: ['legacy', 0],
        signTransaction: async (...inputs: { transaction: Uint8Array }[]) => {
          if (reject) throw Object.assign(new Error('User rejected the request.'), { code: 4001 })
          return inputs.map(({ transaction }) => {
            const tx = deserializeTransaction(transaction)
            signTransaction(tx, kp)
            return { signedTransaction: serializeTransaction(tx) }
          })
        },
      },
    },
  }
  target.addEventListener('wallet-standard:app-ready', (e) => (e as CustomEvent).detail.register(wallet))
  return wallet
}

const ids = { programId: randomKeypair().address, mint: randomKeypair().address }
const BLOCKHASH = '9oymagxQCMYk2WtHbkPHSE2HgLREupxJgcBSW8UAZzaU'

test('connects to Phantom and adds the player signature next to the server one', async () => {
  const target = new EventTarget()
  const server = randomKeypair()
  const player = randomKeypair()
  fakeWallet(target, randomKeypair(), 'Solflare')
  fakeWallet(target, player, 'Phantom')
  const w = await connectSolanaWallet('devnet', { target })
  assert.equal(w.name, 'Phantom', 'Phantom is preferred')
  assert.equal(w.address, addrStr(player.address))

  const tx = compileTransaction(server.address, [ixJoin(ids, server.address, player.address, newDuelId(), 100_000n)], BLOCKHASH)
  signTransaction(tx, server)
  const signed = deserializeTransaction(fromBase64(await w.signTransactionBase64(toBase64(serializeTransaction(tx)))))
  assert.ok(isSigned(signed, server.address))
  assert.ok(isSigned(signed, player.address))
  assert.equal(addrStr(signed.signers[0]), addrStr(server.address), 'the server pays the fee')
})

test('only wallets on the right Solana cluster count', async () => {
  const target = new EventTarget()
  fakeWallet(target, randomKeypair(), 'Phantom', ['solana:mainnet'])
  assert.equal((await findSolanaWallets('devnet', target, 0)).length, 0)
  assert.equal((await findSolanaWallets('mainnet', target, 0)).length, 1)
})

test('no wallet: a clear error and an Open in Phantom link', async () => {
  await assert.rejects(connectSolanaWallet('devnet', { target: new EventTarget() }), NoWalletError)
  assert.equal(
    phantomBrowseLink('https://killpot.example/duel?x=1'),
    'https://phantom.app/ul/browse/https%3A%2F%2Fkillpot.example%2Fduel%3Fx%3D1?ref=https%3A%2F%2Fkillpot.example',
  )
})

test('a cancelled signature is recognised as the player saying no', async () => {
  const target = new EventTarget()
  fakeWallet(target, randomKeypair(), 'Phantom', ['solana:devnet'], true)
  const w = await connectSolanaWallet('devnet', { target })
  try {
    await w.signTransactionBase64(toBase64(serializeTransaction(compileTransaction(randomKeypair().address, [], BLOCKHASH))))
    assert.fail('should throw')
  } catch (e) {
    assert.ok(isUserRejection(e))
  }
})
