// Devnet tools for the Killpot escrow. Keys come from SOLANA_DEVNET_SEED (see keys.ts) and are never printed
// or stored, except `keyfile`, which writes the admin key for one `solana program deploy` (delete it after).
//
//   node solana/scripts/devnet.ts keys                      addresses only
//   node solana/scripts/devnet.ts fund <sol>                devnet SOL from the faucet to the admin and the settler
//   node scripts/devnet.ts keyfile <path>            admin keypair file for the Solana CLI (delete after use)
//   node scripts/devnet.ts setup <programId>         test USDT mint + config (settler = stand-in server key)
//   node scripts/devnet.ts settler <programId> <addr> point the config at the game server's key
//   node scripts/devnet.ts give <address> [usdt]     test USDT for a player's wallet (default 1)
//   node scripts/devnet.ts duel <programId>          one full duel: two players with no SOL stake 0.10, B wins
import { writeFileSync, chmodSync } from 'node:fs'
import { devnetKey } from './keys.ts'
import {
  OUTCOME,
  Rpc,
  TOKEN_PROGRAM,
  addr,
  addrStr,
  associatedTokenAddress,
  buildJoin,
  compileTransaction,
  configAddress,
  deserializeTransaction,
  duelIdToHex,
  explorerAddress,
  explorerTx,
  fromBase64,
  ixCreateAccount,
  ixCreateAta,
  ixInitConfig,
  ixInitializeMint2,
  ixMintTo,
  ixUpdateConfig,
  keypairToJson,
  newDuelId,
  randomKeypair,
  readConfig,
  readDuel,
  serializeTransaction,
  settleToWinner,
  signTransaction,
  submitJoin,
  toBase64,
  vaultAddress,
  type Instruction,
  type Keypair,
} from '../src/escrow.ts'

const RPC = process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com'
const rpc = new Rpc(RPC)
async function send(feePayer: Keypair, ixs: Instruction[], ...others: Keypair[]): Promise<string> {
  const { blockhash } = await rpc.latestBlockhash()
  const tx = compileTransaction(feePayer.address, ixs, blockhash)
  signTransaction(tx, feePayer, ...others)
  return rpc.sendAndConfirm(tx, { timeoutMs: 90_000 })
}

const SOL = (n: number) => Math.round(n * 1e9)
const USDT = (n: number) => BigInt(Math.round(n * 1e6))
const fmt = (raw: bigint) => (Number(raw) / 1e6).toFixed(2)

const [cmd, ...args] = process.argv.slice(2)
const admin = devnetKey('admin')
const settler = devnetKey('settler')
const mintKp = devnetKey('test-usdt-mint')

if (cmd === 'keys') {
  console.log('admin  ', addrStr(admin.address), (await rpc.balance(admin.address)) / 1e9, 'SOL')
  console.log('settler', addrStr(settler.address), (await rpc.balance(settler.address)) / 1e9, 'SOL')
  console.log('mint   ', addrStr(mintKp.address))
} else if (cmd === 'fund') {
  // The public faucet gives at most a few SOL a day per address; https://faucet.solana.com is the other way.
  const sol = Number(args[0])
  await rpc.airdrop(admin.address, SOL(sol * 0.8))
  await rpc.airdrop(settler.address, SOL(sol * 0.2))
  console.log('funded', sol, 'SOL:', addrStr(admin.address), (await rpc.balance(admin.address)) / 1e9, '|', addrStr(settler.address), (await rpc.balance(settler.address)) / 1e9)
} else if (cmd === 'keyfile') {
  writeFileSync(args[0], keypairToJson(admin), { mode: 0o600 })
  chmodSync(args[0], 0o600)
  console.log('admin keyfile written for', addrStr(admin.address))
} else if (cmd === 'setup') {
  const programId = addr(args[0])
  if (!(await rpc.accountInfo(mintKp.address))) {
    const rent = await rpc.minimumBalance(82)
    const sig = await send(admin, [ixCreateAccount(admin.address, mintKp.address, rent, 82, TOKEN_PROGRAM), ixInitializeMint2(mintKp.address, 6, admin.address)], mintKp)
    console.log('test USDT mint', addrStr(mintKp.address), explorerTx(sig))
  }
  if (!(await readConfig(rpc, programId))) {
    const sig = await send(admin, [ixInitConfig(programId, admin.address, mintKp.address, settler.address, USDT(1), 1800)])
    console.log('config', addrStr(configAddress(programId)), explorerTx(sig))
  }
  console.log(await readConfig(rpc, programId).then((c) => c && { admin: addrStr(c.admin), settler: addrStr(c.settler), mint: addrStr(c.mint), maxStake: fmt(c.maxStake), timeoutSec: c.timeoutSec }))
} else if (cmd === 'settler') {
  const programId = addr(args[0])
  const c = (await readConfig(rpc, programId))!
  const sig = await send(admin, [ixUpdateConfig(programId, admin.address, addr(args[1]), c.maxStake, c.timeoutSec, admin.address)])
  console.log('settler set to', args[1], explorerTx(sig))
} else if (cmd === 'give') {
  // Test USDT for a player's wallet (e.g. a Phantom set to devnet). Creates their token account if needed.
  const to = addr(args[0])
  const amount = USDT(Number(args[1] ?? '1'))
  const sig = await send(admin, [ixCreateAta(admin.address, to, mintKp.address), ixMintTo(mintKp.address, associatedTokenAddress(to, mintKp.address), admin.address, amount)])
  console.log('gave', fmt(amount), 'test USDT to', args[0], explorerTx(sig))
} else if (cmd === 'duel') {
  const programId = addr(args[0])
  const ids = { programId, mint: mintKp.address }
  const ctx = { rpc, ids, settler }
  const a = randomKeypair()
  const b = randomKeypair()
  const stake = USDT(0.1)
  // Give both players 1 test USDT and nothing else (no SOL).
  for (const p of [a, b]) {
    await send(admin, [ixCreateAta(admin.address, p.address, mintKp.address), ixMintTo(mintKp.address, associatedTokenAddress(p.address, mintKp.address), admin.address, USDT(1))])
  }
  const duelId = newDuelId()
  console.log('duel', duelIdToHex(duelId))
  const sigs: Record<string, string> = {}
  for (const [name, p] of [['A', a], ['B', b]] as const) {
    const unsigned = await buildJoin(ctx, p.address, duelId, stake)
    const tx = deserializeTransaction(fromBase64(unsigned))
    signTransaction(tx, p) // the player's wallet
    sigs['stake' + name] = await submitJoin(ctx, toBase64(serializeTransaction(tx)), p.address, unsigned)
    console.log('stake', name, addrStr(p.address), explorerTx(sigs['stake' + name]))
  }
  const d = await readDuel(rpc, programId, duelId)
  console.log('duel status', d?.status, 'vault', fmt(await rpc.tokenBalance(vaultAddress(programId, duelId))), 'USDT')
  sigs.settle = await settleToWinner(ctx, duelId, b.address)
  console.log('settle (B wins)', explorerTx(sigs.settle))
  const balA = await rpc.tokenBalance(associatedTokenAddress(a.address, mintKp.address))
  const balB = await rpc.tokenBalance(associatedTokenAddress(b.address, mintKp.address))
  console.log('A', fmt(balA), 'USDT', (await rpc.balance(a.address)) / 1e9, 'SOL | B', fmt(balB), 'USDT', (await rpc.balance(b.address)) / 1e9, 'SOL')
  console.log(JSON.stringify({ duelId: duelIdToHex(duelId), playerA: addrStr(a.address), playerB: addrStr(b.address), ...sigs, balA: fmt(balA), balB: fmt(balB), program: explorerAddress(programId) }))
  void OUTCOME
} else {
  console.log('usage: keys | fund <sol> | keyfile <path> | setup <programId> | settler <programId> <addr> | give <address> [usdt] | duel <programId>')
}
