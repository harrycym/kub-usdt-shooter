# KUB stakes for the 1v1 duel (duel balance)

A 1v1 duel can take a real USDT stake on KUB, from the player's **duel balance**: their own deposit box in the
PlayVault. The player connects their wallet once and deposits; that same transaction starts a play session for a
key kept in the browser. From then on a stake needs **no wallet pop-up**: the session key signs it, the server
sends it and pays the KUB fee. The stakes wait in `KillpotDuelPot`, which pays the whole pot to the winner's box or
refunds both. Only the player can take money out of their box, any time, back to their own wallet.

It is the KUB kind of the same `StakePort` the Solana stakes use (`server/src/chain/stakes.ts`): the room code is
shared, only the port differs. With the `KUB_STAKES_*` settings empty (see `.env.example`), nothing changes.
When both are set, KUB stakes are used.

## Contracts

| Contract | What |
|---|---|
| `PlayVault` | One per network, shared with other games. Deposits (with caps), makes each player's box, and lists the game actions boxes may call (here `join` and `refund` of the duel pot). Its owner can allow or stop actions, set caps and pause, never touch a box. Source: the foil-frenzy repository, `contracts/contracts/vault` (commit 07aa41d). |
| `PlayBox` | One per player, at an address known before the first deposit (`predictBox`). A session (key, expiry, USDT limit, games) lets the key call allowed actions; `executeSigned` lets anyone send what the key signed (EIP-712, domain `PlayBox` v1). Only the player can withdraw (`withdrawAll`), also while paused. |
| `KillpotDuelPot` | `contracts/src/KillpotDuelPot.sol`, unchanged. The box is the player it sees. Its `server` must be the address of `KUB_STAKES_SERVER_KEY`. |

## KUB Testnet test copies

Deployed 15 Dec 2026 for testing (test USDT anyone can mint; nothing here is worth anything):

| | KUB Testnet (25925) |
|---|---|
| `KUB_STAKES_VAULT` (PlayVault) | `0x02556B36c5E1b81CDF0EFc0597ADE21D1816ee11` |
| `KUB_STAKES_POT` (KillpotDuelPot, stake 1.00) | `0x3c2465B53B725006fab3206322f0728d010D12dD` |
| `KUB_STAKES_USDT` (test USDT, open `mint`) | `0x879f65846B8d49c780EC39DF35Ff001Bc98C1bf3` |

One full duel ran there through `stakes-kub.ts`: two deposits, both stakes signed by session keys and relayed by
the server, the winner's box paid, both players took everything out. The test pot's `server` is a throwaway
address; to run it with your own `KUB_STAKES_SERVER_KEY`, ask for the test pot to be pointed at that key's address
(`setServer`, owner only).

## Flow

1. **Deposit** (browser, `client/src/wallet/box.ts`): approve USDT for the vault if needed (Tether-style: to 0
   first), then `PlayVault.deposit(amount, session)` with `session = { key: this browser's key, expiry: 6 h,
   usdtLimit: what is in the box (up to the vault's cap), kubLimit: 0, gas: 0, games: [pot] }`.
2. **Stake** (room → `stakes-kub.ts`): the client sends `{ t: 'stake', wallet: <box> }`. `prepare` returns the call
   `pot.join(duelId)` as EIP-712 typed data (JSON) with the box's nonce and a 5-minute deadline. The browser checks
   it is a stake in this pot from its box for at most the shown amount, signs it with the session key and sends
   `{ t: 'staked', tx: <signature> }`. `submit` checks the call is the one prepared, runs it first (a refused stake
   costs nothing and comes back with its reason), then sends `box.executeSigned(...)` as a legacy transaction.
3. **Payout** (`close`): both in → `settle(duelId, winnerBox)` or `settle(duelId, 0)` for a draw; one in →
   `refund(duelId)`. The result lands in the boxes; players take it out with **Take everything out**.

Lost answers (a busy RPC): the transaction is signed before it is sent, so its hash is known; the receipt, or the
pot's own record of the duel, decides. The port sends one transaction at a time and retries a taken nonce.

## Settings

| Variable | |
|---|---|
| `KUB_STAKES_NETWORK` | `testnet` or `mainnet`. |
| `KUB_STAKES_VAULT`, `KUB_STAKES_POT`, `KUB_STAKES_USDT` | Addresses on that network. |
| `KUB_STAKES_SERVER_KEY` | Secret. The pot's `server`. Its own key: the kill queue sends from `SERVER_PRIVATE_KEY`. Needs a little KUB for fees. |
| `KUB_STAKES_RPC_URL`, `KUB_STAKES_PUBLIC_RPC` | Optional: the server's RPC and the one browsers read from. Default: the public RPC. |
| `KUB_STAKES_AMOUNT` | Per player, default `1.00`. Must equal the pot's `stakeAmount`, or nobody is asked to stake. |

With `KUB_STAKES_NETWORK=testnet` the rest of the site (skins, kill records) stays on KUB Mainnet, so after a
deposit or a take-out the wallet panel offers to switch the wallet back to mainnet. Stakes themselves never use the
wallet. On mainnet both are the same network.

## Tests

`node --test server/test/stakes-kub.test.ts` starts a local chain (`contracts/node_modules`' hardhat, chain id 25925),
deploys the vault, the pot and a Tether-like USDT from `server/test/fixtures/kub-box-contracts.json`, and covers:
both stakes relayed and the winner's box paid, a draw, a one-seat refund, changed calls refused before anything is
sent, the shown stake checked against the pot, lost answers, and the session limit. Skipped without
`contracts/node_modules`. `server/test/stakes.test.ts` covers the room with a KUB port.
