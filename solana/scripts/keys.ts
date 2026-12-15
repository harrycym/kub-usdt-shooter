// Devnet keys for the escrow tools. Each role's key comes from one secret, SOLANA_DEVNET_SEED (hex, kept in
// .env, never committed), so the same admin, settler and test USDT mint come back on every run.
import { sha256 } from '@noble/hashes/sha2.js'
import { keypairFromSeed, type Keypair } from '../src/escrow.ts'

export function devnetKey(role: 'admin' | 'settler' | 'test-usdt-mint'): Keypair {
  const seed = process.env.SOLANA_DEVNET_SEED?.replace(/^0x/, '')
  if (!seed || !/^([0-9a-fA-F]{2}){32,}$/.test(seed)) throw new Error('set SOLANA_DEVNET_SEED (at least 32 bytes of hex) in .env')
  const label = new TextEncoder().encode('killpot/solana-devnet/' + role)
  const key = Uint8Array.from(seed.match(/../g)!.map((h) => parseInt(h, 16)))
  const buf = new Uint8Array(label.length + key.length)
  buf.set(label)
  buf.set(key, label.length)
  return keypairFromSeed(sha256(buf))
}
