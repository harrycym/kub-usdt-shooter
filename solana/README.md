# Solana stakes for the 1v1 duel

A 1v1 duel can take a real stake in USDT on Solana. Each player stakes from their own wallet (Phantom),
the stakes wait in an escrow program, and the server pays the whole pot to the winner or refunds both.
Players need only USDT: the server's key pays every Solana fee and the rent.
Each result is then recorded on KUB by `contracts/src/KillpotSolanaLedger.sol`.

With the `SOLANA_*` settings empty (see `.env.example`), nothing changes: the duel stays simulated.

## Parts

| Path | What |
|---|---|
| `program/` | The escrow program (Rust, pinocchio). `cargo build-sbf` gives `target/deploy/killpot_escrow.so`, about 23 KB. |
| `src/solana.ts` | Small Solana client: addresses, PDAs, legacy transactions, JSON-RPC with backoff. |
| `src/escrow.ts` | The program's instructions and accounts, plus the server calls: `buildJoin`, `submitJoin`, `settle`, `refund`. |
| `src/wallet.ts` | Browser side: finds Phantom (Wallet Standard), connects, signs the stake transaction. |
| `../server/src/chain/stakes.ts` | The room's port to the escrow (`prepare`, `submit`, `close`). |
| `scripts/devnet.ts` | Devnet setup: test USDT mint, config, test USDT for a wallet, a full scripted duel. |
| `scripts/room-devnet.ts` | The real `Room` with real devnet stakes: two players with no SOL, A wins 3 to 0, A is paid. |

## The program

Accounts are PDAs of the program: `config` (`["config"]`), one `duel` per match (`["duel", id]`) and its
token vault (`["vault", id]`, owned by the duel account).

| Instruction | Who signs | What |
|---|---|---|
| `InitConfig` | the upgrade authority | Sets the admin, the settler (server key), the USDT mint, the stake cap and the refund timeout (60 s to 24 h). |
| `UpdateConfig` | admin | New settler, cap, timeout or admin. The settler can never be the admin. |
| `Join` | player and settler | Moves the stake from the player's token account to the vault. The first join opens the duel; the second must use the same stake and locks it. The settler pays the fee and the rent. |
| `Settle` | settler | A wins, B wins or draw. Pays the whole vault to the winner (draw: each gets their stake back), closes the vault and the duel, rent back to whoever paid it. |
| `Refund` | settler at any time, anyone after the timeout | Each player gets their stake back. |

Money can only go to the two players' own USDT accounts, and only through `Settle` or `Refund`.
The server signs each stake transaction first; the player's wallet adds its signature; `submitJoin`
checks that the wallet changed nothing before sending it.

## Run it

```bash
npm test                      # includes the wallet tests
npm run test:solana           # the program on a local validator (needs the Solana CLI), about 5 minutes
cd solana/program && cargo build-sbf
```

Devnet (`.env` needs `SOLANA_DEVNET_SEED`, 32 bytes of hex, which gives the admin, settler and test mint keys):

```bash
node --env-file=.env solana/scripts/devnet.ts keys
node --env-file=.env solana/scripts/devnet.ts fund 2
node --env-file=.env solana/scripts/devnet.ts keyfile "$TMPDIR/admin.json"
solana program deploy solana/program/target/deploy/killpot_escrow.so --url devnet --keypair "$TMPDIR/admin.json" --upgrade-authority "$TMPDIR/admin.json"
rm "$TMPDIR/admin.json"
node --env-file=.env solana/scripts/devnet.ts setup <programId>
node --env-file=.env solana/scripts/devnet.ts give <phantom address> 1     # test USDT for a player
```

Server settings: `SOLANA_NETWORK=devnet`, `SOLANA_PROGRAM_ID`, `SOLANA_USDT_MINT`, `SOLANA_SERVER_KEY`
(the settler), and optionally `SOLANA_RPC_URL`.

**The server never calls Solana.** The free public RPCs refuse Cloudflare Workers (403 or 429), and the
free Workers plan allows 50 outgoing calls per invocation. So the players' browsers do it, through
`src/relay.ts` and the public RPC in `SOLANA_RPC_URL` (default `api.devnet.solana.com`):
1. Stake: the browser sends a recent blockhash; the server builds the join on it and signs it
   (`joinTransaction`); the wallet signs; the server checks it (`checkJoin`); the browser sends it and
   reports whether it landed.
2. Payout: the browser reads the duel account and sends it with a blockhash; the server signs the
   payout or refund for it (`closeTransaction`); every browser sends it (the same signature lands once).

A browser can only send or not send. The escrow pays one of the two players or refunds both, whatever a
browser claims, and anyone can refund after the deadline if nobody sends the payout.

The current devnet deployment: program `EUAVEFz7EVEBqMHEA4mpG587SAgdQgN4GDR58iPgwmMH`,
test USDT `DuCzB5p1sc3HFvbG8WVMHKWAJCwnYtLxXefdbwA8TSSi`, stake cap 1.00, refund after 30 minutes.
