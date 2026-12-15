# Killpot | AI Arcade entry

[Open the form](https://builder-hub-three.vercel.app/#submit) · [Proof and live status](../README.md#submission-checklist) · [Pitch](PITCH.md)

**Draft for Iñaki.** One entry for the team. Check for an existing entry before saving. The Hub permits edits until 17:40 Bangkok on December 15. Use only verified fields. A simulated duel does not qualify as a mainnet transaction or a USDT payment.

## 1. Team

Confirm the correct team and all 3 members in the signed-in Hub. Keep optional contact information in the form only.

## 2. Game

**Game name**

```text
Killpot
```

**One-line pitch**

```text
8 players. 3 minutes. Take a chip from a rival, then try to keep it when they come back.
```

**About the game**

```text
Press START to join a first-person arena in your browser. You start with 20 chips. Take down a rival with chips left and 1 of theirs becomes yours. Get caught on the way out and you can lose it just as fast.

Cross the exposed bridge for a clear view or take the lower corridor to surprise someone on the stairs. The clock runs for 3 minutes. Kills decide the standings, with fewer deaths breaking a tie. The chip counter tells you what each fight cost.

Bots fill empty seats so you can play immediately, even if you open the link alone. Guest play needs no wallet. Chips have no cash value.
```

**Genre**

```text
Action
```

**Cover and screenshots.** Kevin supplies a 16:9 cover and 1 to 3 gameplay shots in PNG, JPEG or WebP. Aim for the chip counter changing in a fight, the arena from the bridge and a phone view. The [arena preview](screenshots/arena.jpg) is a scene study. Verify the final character build before choosing the gameplay shots.

## 3. Links

**Playable game link**

```text
https://killpot.inyakimd.workers.dev
```

**Source code** · Check access while signed out before sharing.

```text
https://github.com/harrycym/kub-usdt-shooter
```

**Demo video.** Pending Kevin's link. Check playback signed out on YouTube, Drive or Loom. Team target under 3 minutes.

**KUB Developer Center project link.** Pending the team's project page on [Developer Center](https://developers.kubchain.com/). The portal home page is insufficient.

**Pitch deck.** Optional. Leave blank unless a shareable deck exists.

## 4. On KUB Mainnet

**Contract address and game transaction.** Pending [proof](../README.md#submission-checklist). Use the full address of the game contract and a successful transaction sent to that same contract on chain 96. Prefer a `Kill` event with a nonzero chip transfer. Copy the raw address and hash, with the 0x prefix. A deployment hash alone does not show gameplay.

**What's on-chain, and why** · Use only after verifying the arena on mainnet. Trim any unverified events.

```text
The server judges hits so play never waits for a block. KillpotArena records wallet entries, chip movements and round results on KUB. Players can look up a kill by match and index and check how many chips moved. The contract rejects duplicate kills. Players still trust the server to report the right outcome.
```

## 5. Built with AI

**AI tools** · Claude Code, Codex and Other (Hunyuan3D-2mini).

**What AI helped you build**

```text
Claude Code helped build the Three.js client, Cloudflare room server, Solidity contracts and automated tests. Codex helped create the arena and lighting with Blender, write effects and sound, test the browser game and prepare the submission. Kevin used Hunyuan3D-2mini to turn his earlier 2D sheets into 5 meshes. Claude Code helped script Blender to bind them to a Quaternius CC0 rig and animations. We checked the game with automated players and reviewed the rendered scenes.
```

[Asset log](../docs/ASSETS.md#log) · [Character process](../assets-src/claude-blender/README.md) · [Project history](https://github.com/harrycym/kub-usdt-shooter/commits/main/)

## 6. Bonus

**Solana feature and proof.** Leave both blank unless a working integration and its proof exist.

**USDT in the game** · Use only after verifying the official token, a successful purchase and the item in the game.

```text
Players can buy the Gold Blaster cosmetic with USDT on KUB. The purchase transfers USDT and mints an ERC-721 skin to the buyer. It changes the appearance of the blaster. It gives no advantage in a match.
```

**USDT transaction.** Pending. Match the transaction's token transfer and `SkinBought` event to the buyer. An allowance, a mock result or a testnet hash cannot prove a purchase.

## 7. Confirm and submit

Iñaki checks the team entry, the mainnet evidence and consent for public display before confirming. If evidence or consent is missing, keep the draft and leave confirmation unchecked. After submission, reopen the same entry and verify the saved links. Record the time in [Tasks](../TASKS.md#all-at-the-end).
