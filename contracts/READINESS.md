# Killpot chain checks

**Simulation only.** On December 15, 2026 at 14:22 Bangkok the [live health endpoint](https://killpot.inyakimd.workers.dev/api/health) returned `testnet`. Both address sets in [shared configuration](../shared/src/chain.ts) were empty. No testnet deployment, measured testnet gas, mainnet deployment or qualifying transaction is evidenced here. Keep both transaction fields and the mainnet declaration pending.

## Duel decision at 16:00

The server creates one [mock pot](../server/src/chain/duel.ts) per paired round. Waiting alone never debits a seat. Each seat contributes 1 simulated USDT. The server's first final result closes the pot. Later callbacks return the same frozen snapshot.

| Situation | Simulated balances by seat | Pot |
| --- | --- | --- |
| Waiting or lone timeout | No debit or funds snapshot | 0 |
| Paired | 0 and 0 | 2 |
| Score or time winner | 2 for the winner, 0 for the other player | 0 |
| Draw, disconnect or abandoned round without a result | 1 and 1 | 0 |

Two local Chromium guests on `81ee9c4` confirmed no debit while waiting, a disconnect refund, an immediate rematch, a 60 s tie, a lone timeout and a return to free play. On `d4ecf5f` both used the simulated button, agreed on a 3 to 0 result and saw the same 2/0 split. Both kept their chips and returned to the free arena. No external requests were observed in those checks. Physical phone and public release checks remain separate. See [GAME](../talk/game.md) and [SCREENS](../talk/screens.md).

On `810ced7` desktop and emulated touch clients saw the gold preview with purchases disabled. Cancel before pairing took 0. Leaving on either side and a 60 s draw returned 1 each. Both clients resumed free play. The [wallet browser check](../client/src/wallet/test/guest.mjs) also passed against `7fd5aae` with a returning wallet on the wrong network and a guest who declined connection. Neither client requested wallet access again during the preview, simulated duel, refund or free game.

The profile integration on `f54526a` passed locally with Chromium. All five free characters entered the arena with their advertised health and speed profile. In a simulated duel, Unit-7 started at 110 HP and Fox at 90 HP, each with a full health bar. Staying in the match kept 2 simulated USDT locked. Confirming exit returned 1 to each seat. Both players returned to the arena without a further wallet request. The skin preview had no purchase action.

## Checks without keys

Use Node 22.18+ with root and contract dependencies installed and Solidity 0.8.24 cached. From the repository root on macOS or Linux, run

```sh
npm run check
KILLPOT_CHECK_ONLY=1 node --test shared/test/profiles.test.ts server/src/chain/test/*.test.ts server/test/room.test.ts
node --experimental-test-module-mocks --test client/src/wallet/test/actions.test.mjs
npm --prefix contracts run check:offline
```

The 75 checks on `f54526a` cover 45 profile, room, pot, configuration and queue cases, 13 wallet cases and 17 contract, planning and receipt cases. Keep `KILLPOT_CHECK_ONLY=1` for the queue. It serializes unsigned data and sends it to an in-memory node that checks the target, chain ID and absence of signatures. The default queue tests use generated keys. Wallet action tests replace the connector and wagmi actions. The offline contract task skips the root environment file and sets up zero accounts. The full contract suite deploys local fixtures and is outside this check.

For the additional browser check, run `PORT=5174 node client/src/wallet/test/guest.mjs` with Playwright Chromium installed and a clean local development server on 127.0.0.1:5174. Use a tracked-file snapshot without secrets, contract addresses or other players in the duel queue. The test uses fake wallet providers and blocks external HTTP and WebSocket traffic.

The clean build compiled 20 Solidity files for Istanbul. Arena runtime was 2,405 bytes and skins runtime was 7,330 bytes, both below 24,576 bytes. The client and Worker also built from a tracked-file snapshot without secrets. Local compilation cannot establish gas costs on the network.

## Arena and optional skins

The [server](../server/src/chain/index.ts) skips the queue when both contracts are absent. With an arena alone it can read tickets. With a skins contract alone it can check ownership. Writes still require an arena and a configured server signer. Local tests exercise all 4 configurations.

The [offline plan](scripts/deployment-plan.js) handles `KILLPOT_DEPLOY_TARGET` for the [deployment script](scripts/deploy.js). Selecting `arena` needs no USDT address. Selecting `skins` later leaves the existing arena untouched. Omitting the setting keeps the combined `all` plan. A mainnet shop needs a confirmed token. The plan checks saved network and constructor addresses and skips recorded steps. Local records alone cannot confirm deployed code. Only the plan was tested. No deployment was run.

## What still blocks the entry

The [event kit](https://builder-hub-three.vercel.app/llms-full.txt) and [submission form](https://builder-hub-three.vercel.app/#submit) require KUB Mainnet, chain 96, a game contract address, a successful game call to that address and a Developer Center project link. The optional USDT bonus is worth 250 points and depends on the core criteria. The simulated duel supplies neither hash.

| Owner | Missing evidence or dependency |
| --- | --- |
| Coordination | Confirm team and [Developer Center](https://developers.kubchain.com/) project link. Confirm the accepted USDT address with the organizers. At 14:27 Bangkok the [Hub](https://builder-hub-three.vercel.app/#brief) marked it TBA. The kit lists bridged USDT at `0x21CdC3706B8C7B1836Df0E533Dd884069521350B` with 6 decimals. This is a candidate only. |
| Iñaki and CHAIN | No authorization for keys, signatures, deployment, gas or payments on either network. A testnet rehearsal with measured gas and a separate mainnet decision are pending. No real-money duel is needed for the cosmetic route. |
| CHAIN | Verify the deployed code, distinct owner and server addresses, public contract addresses and actual game receipt on [KUB Scan](https://www.kubscan.com/). |
| GAME and CHAIN | Keep the shared network and Worker health setting in sync. Check the server queue and ticket ownership on the authorized network. KUB Wallet requires mainnet, a Reown project ID and the allowed origin. These settings and a real phone session are unverified. |
| SCREENS and CHAIN | The [market](../client/src/ui/Market.tsx) is preview-only. Publishing addresses alone will leave sales disabled. For the bonus, confirm the official token, a successful purchase, delivery and the equipped cosmetic in a match. Never count a permission, a testnet purchase or a wallet status message as evidence. |

## Reviewing public receipts later

Use already saved JSON-RPC results from `eth_getTransactionByHash` and `eth_getTransactionReceipt` for the same transaction. The checker accepts raw results or response envelopes. Keep the files outside git. It uses the configured mainnet addresses and makes no network requests.

```sh
node contracts/scripts/check-proof.mjs arena /path/to/game-tx.json /path/to/game-receipt.json
node contracts/scripts/check-proof.mjs skin /path/to/skin-tx.json /path/to/skin-receipt.json
```

For the arena, the checker requires a direct call and an `Entered`, `Kill` or `MatchClosed` event. For the shop it matches the configured token transfer, ERC-721 mint and `SkinBought` event for the same buyer and item in one receipt. Gold currently costs 0.10 USDT, or 100,000 units at 6 decimals. A smart account may wrap the call.

Local JSON can be fabricated. Cross-check the hash, block, emitting contracts and success on KUB Scan, then match the event to the game. The mobile wallet can recover from a receipt timeout by reading state. That fallback alone cannot prove a transaction to the judges.
