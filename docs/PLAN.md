# Plan

Based on the [official brief](EVENT.md). Whatever Iñaki, Kevin and Harry decide wins over this file.

## What has to be seen

The public link opens the free arena without a wallet. The submission target is a verified arena event on KUB Mainnet and, if separately approved and proven, a cosmetic purchase with USDT. Check the [evidence](../README.md#submission-checklist) before describing either as live.

The battle feels like The Forge Arena; the lobby, the market and the end of the match, like Mini Royale. What we take from each one is in [GAMES.md](GAMES.md). The map, the weapon, the light and the sound follow the Hollow Wake method with GPT-6.3 Astra: [HOLLOW-WAKE.md](HOLLOW-WAKE.md).

## Build order

1. Protect guest play, real phone controls and a working link for the judges. Keep bots in empty seats.
2. Collect actual evidence for the KUB and AI criteria. A testnet configuration does not establish a deployment. The team needs a separate human decision before any mainnet operation.
3. Develop the mock duel alongside the free game. Keep wallet and simulation paths separate.
4. Finish the cover, gameplay screenshots, video, [form](../submission/FORM.md) and [pitch](../submission/PITCH.md). Consider extra integrations only after the 4 core criteria are covered.

## What moves on each kill

A guest starts with 20 chips. A kill moves 1 chip if the victim has a positive balance. The room counter adds the current players' chips, so a new seat can change the total. Chips have no monetary value. A normal round lasts 180 seconds. Kills rank first and fewer deaths break a tie.

The cosmetic shop is the proposed USDT bonus path. The [Hub](https://builder-hub-three.vercel.app/#brief) gives an item purchase as an example. A duel is unnecessary for that criterion. A confirmed token transfer for a usable item would support the claim.

## Duel simulation

[Harry's brief](https://github.com/harrycym/kub-usdt-shooter/issues/2#issuecomment-7725855103) and [Iñaki's decision](https://github.com/harrycym/kub-usdt-shooter/issues/2#issuecomment-7726380092) define the scope. Separate 1v1 mode. First to 3 kills or 60 seconds. Each player commits 1 mock USDT and a winner receives 2 mock USDT. No real funds, wallet prompts, private keys, signing or chain calls.

| Owner | Evidence to return in their own talk file |
|---|---|
| GAME | 2 distinct players in an isolated round. Both see the same server result. Check a score finish, time finish, tie, disconnect and timeout. |
| CHAIN | Local mock balances only. Check 2 in, 2 out, no double credit, return of each player's mock entry on no result and recovery for a lone player. |
| SCREENS | A separate, clearly labeled simulation. Show waiting, result, refund when applicable, and a way back to free play. |
| Submission | At 16:00 Bangkok, check the full flow and report the decision once on #2. Without end-to-end evidence, present chips and skins. Omit unverified purchases. |

The [GAME handoff](../talk/game.md) owns the integration details. A simulated outcome is ineligible as proof of a mainnet game transaction or USDT utility. Harry's original 16:30 real duel target has no spending approval.

## Parts

**Everything is built from scratch.** Decided by Iñaki on December 15. We do not start from anyone's game; libraries are tools.

| Part | Built with | Why |
|---|---|---|
| Game | Vite, TypeScript and Three.js. React only for the screens | Opens from a link, also on a phone, and the look plugs in without depending on React |
| Collisions | Our own, against the boxes in [ARENA.md](ARENA.md) | Same function on client and server. No physics engine to keep in sync |
| Multiplayer | Our own room server on Cloudflare Workers and Durable Objects | Free, runs next to the page and needs no other account. The room logic does not depend on Cloudflare |
| Contracts | Solidity, Hardhat 2, OpenZeppelin 5.0.2 | What the event guides use |
| Wallet | wagmi and viem, with the wallets in the event guide | viem already includes the network: `bitkub` |
| Map, weapon, light, effects and sound | Codex with Blender and Three.js | The method in [HOLLOW-WAKE.md](HOLLOW-WAKE.md) |
| Characters and cover | Hunyuan3D and Blender on Kevin's computer. Kevin owns the cover | The whole brief is in [ASSETS.md](ASSETS.md) |

Versions on December 15: three 0.187.0, vite 8.4.3, wrangler 4.173.1, `@cloudflare/vite-plugin` 2.0.3, `@cloudflare/workers-types` 5.20261211.1, viem 2.58.13, wagmi 3.7.12, typescript 7.0.2, react 19.3.1, hardhat 2.30.0.

**Free plan limits:** 100,000 requests per day, where 20 incoming WebSocket messages count as one and outgoing ones are free, and 13,000 GB-seconds per day of running rooms. It resets at 07:00 in Bangkok. If we go over, it stops; it never charges. That is why the client sends at most 20 messages per second and an empty room stops its loop.

## Folders

```text
client/                 the game: movement, controls, connection (GAME)
  src/look/             map, weapon, light, effects and sound (LOOK)
  src/ui/               screens and texts (SCREENS)
  src/wallet/           wallet, entry and purchase (CHAIN)
client/public/models/   finished models and manifest.json (LOOK and CHARACTERS)
assets-src/             character originals (CHARACTERS)
  blender/              map and weapon scripts (LOOK)
server/                 rooms, shots, health, kills, bots (GAME)
  src/chain/            sending transactions (CHAIN)
contracts/              chips, kills and skins (CHAIN)
shared/                 arena, settings, messages, prices and addresses (GAME)
submission/             cover, screenshots, texts and pitch script
```

## Contract between the parts

The GAME session writes it before anything else, with placeholders for every part.

**Game and arena:** the boxes and spawn points of [ARENA.md](ARENA.md), as data in `shared/`. The map players see comes from the same measurements.

**Game and look** talk through `client/src/look/index.ts`:

```ts
type Quality = 'mobile' | 'high'
type SkinId = 'default' | 'gold'

export async function createLook(o: {
  renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; quality: Quality
}): Promise<Look>

interface Look {
  update(dt: number): void
  render(): void
  resize(width: number, height: number): void
  setQuality(q: Quality): void
  setPot(n: number): void                       // the number on the pot hologram
  weapon: {
    fire(): void; reload(seconds: number): void; setAmmo(n: number): void
    setMove(speed: number): void; setSkin(id: SkinId): void; setVisible(v: boolean): void
  }
  fx: {
    shot(from: Vector3, to: Vector3, own: boolean): void
    impact(point: Vector3, normal: Vector3): void
    dissolve(object: Object3D, color: number): Promise<void>
  }
  audio: {
    unlock(): void; setMuted(m: boolean): void
    play(name: 'shot' | 'impact' | 'hit' | 'kill' | 'death' | 'reload' | 'step', at?: Vector3): void
  }
}
```

The game creates the renderer, the scene and the camera, and calls `update` and `render` every frame. Only visuals live here: collisions do not.

**Game and characters** meet in `client/public/models/manifest.json`. If a model is listed, the game loads it. If not, a grey dummy of the same size appears. Nobody waits for anybody. The format is in [ASSETS.md](ASSETS.md).

**Game and chain** talk through this interface, with a fake in-memory version until the real one exists:

```ts
interface ChainPort {
  newTicket(): Hex                                    // one per connection
  playerOfTicket(ticket: Hex): Promise<Address | null> // which wallet used it
  recordKill(k: { matchId: Hex; killIndex: number; killer: Address | null; victim: Address | null }): Promise<Hash | null>
  closeMatch(matchId: Hex, winner: Address | null): Promise<Hash | null>
  skinsOf(player: Address): Promise<number[]>
}
```

Contract:

| Function | Who calls it | What it does |
|---|---|---|
| `enter(ticket)` | Player, once per session | Links their wallet to their connection and leaves them with 20 chips |
| `recordKill(matchId, killIndex, killer, victim)` | Server | Moves 1 chip and records the kill, which cannot be repeated |
| `closeMatch(matchId, winner)` | Server | Closes the match and stores who won |
| `buySkin(skinId)` | Player | Charges USDT and delivers the skin as an NFT |

- The player signs on entry and on purchase. Nothing is signed during the match, or to play another one.
- **The ticket** is a random number the server gives to each connection. Only its owner knows it, so the server learns which wallet belongs to whom without another signature, KUB Wallet included.
- A bot or a guest is the house: `null` here, and the zero address on chain.
- Without a wallet you play the same, as a guest, and nothing is recorded on chain.
- Only kills that involve someone with a wallet are recorded. Bot against bot is not.
- Kills are sent one at a time and in order, without stopping the game while they confirm.

In the pitch we say it as it is: the server decides the kills and the chain keeps the public record.

## KUB

| | Mainnet, the one that counts | Testnet, for development |
|---|---|---|
| Chain ID | 96 | 25925 |
| RPC | https://rpc.bitkubchain.io | https://rpc-testnet.bitkubchain.io |
| Backup RPC | https://rpc.kubchain.io | none |
| Explorer | https://www.kubscan.com | https://testnet.kubscan.com |
| Block time, measured today | 3 seconds | 1 second |
| Gas price | 30 gwei | 30 gwei |
| Currency | Real KUB | 5 tKUB per day at https://faucet.kubchain.com |

- **`legacy` transactions.** The network has no EIP-1559. Read `gasPrice` from the chain, do not hardcode it.
- **Compile for `istanbul`**, with Solidity 0.8.24 and OpenZeppelin 5.0.2. Mainnet rejects `PUSH0`, `MCOPY` and `TSTORE`; testnet accepts them, so the failure would stay hidden until the end.
- **Careful with the RPC limit.** At the venue we all share one IP, and abuse blocks everyone (error 403, "1006"). Poll every 12 seconds, group reads with Multicall3 (`0xcA11bde05977b3631167028862bE2a173976CA11`; viem does not include it for this network, so pass it in) and back off on a 403 or a 429.
- **No spending is approved.** Obtain a measured estimate and a separate human decision for any proposed mainnet operation. Earlier estimates are planning figures only.

**USDT.** The event guide gives `0x21CdC3706B8C7B1836Df0E533Dd884069521350B`. On chain it is called USDT and has **6 decimals**. Do not use it until the organizers confirm the official address. Its `approve` returns nothing, so use `SafeERC20`, and set it to 0 before changing it. Order: balance, approval, payment, confirmation, and only then the skin is delivered. The first skin costs 0.10 USDT.

## Wallets

**KUB Wallet** only works on the phone, and each signature forces a switch between apps: that is why players sign so little. It is a smart account: no `tx.origin == msg.sender`, no signature checks with `ecrecover`, and NFTs with `_mint`, not `_safeMint`. It needs a free Project ID from https://cloud.reown.com with the allowed domains.

Wallet guide: https://builder-hub-three.vercel.app/llms-full.txt, part "kub-wallet-connect".

## Schedule

December 15, Bangkok time. These are targets. [Tasks](../TASKS.md) and [submission evidence](../README.md#submission-checklist) track actual completion.

| Time | Check |
|---|---|
| 14:00 | Verify guest play and whether an arena receipt exists. Flag any missing app, team or chain evidence. |
| 14:30 | Kevin's [art brief](https://github.com/harrycym/kub-usdt-shooter/issues/3). Keep concept art separate from the working models. |
| 15:00 | Check Developer Center project, team roster, physical phone play and KUB evidence. If mainnet is still blocked, raise it with the team. |
| 15:30 | Assemble final cover and gameplay shots. Review the form with Iñaki. |
| 16:00 | Decide the duel fallback. Have the first entry ready for Iñaki. Never confirm unverified mainnet operation. |
| 16:30 | Freeze features. Check Kevin's backup video and signed-out access. |
| 17:15 | Rehearse with a timer. Check final links on a second phone and verify the saved entry. |
| 17:40 | Submissions and edits close. |
| 18:00 | Final 30 announced. Be ready to pitch. |
