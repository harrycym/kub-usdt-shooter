# The two reference games

Iñaki, December 15: **the battle like The Forge Arena, and the market and the other screens like Mini Royale, without polishing the screens too much.** It comes from his two videos, watched in full: [The Forge Arena](https://www.youtube.com/watch?v=HKf6R8OXeHI) and [Mini Royale: Nations](https://www.youtube.com/watch?v=4qkkheKTyaQ).

We take the feeling, never the models, the names or the logos.

## The battle, like The Forge Arena

| What you see | How Killpot does it |
|---|---|
| First person, with the weapon and gloves taking up a lot of the screen ([1:44](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=104s)) | The weapon with hands is the most visible model in the game |
| Industrial sci-fi interior: grey and beige panels, thick frames, strips of white light, signs on the floor ([2:45](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=165s)) | A single map: two halls, a corridor and a raised bridge. Measurements in [ARENA.md](ARENA.md), matte grey and two accent colors |
| Characters in full armor with a color you can tell from far away ([2:16](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=136s)) | Grey armor and one colored light per player |
| The dead dissolve into blue particles ([2:56](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=176s)) | The same. **It saves us a death animation for every character** |
| "+1300" floating on a kill ([1:50](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=110s)) | "+1" floating, and "-1" for the one who dies |
| Score of both teams at the top center | The room pot, always visible |
| "KILLED BY" with the name of your killer ([2:56](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=176s)) | The same, with a countdown to respawn and the link to the transaction on KUB Scan |
| Crosshair with a red ring, an arc that warns where the damage comes from, health at the bottom ([2:40](https://www.youtube.com/watch?v=HKf6R8OXeHI&t=160s)) | All three. They are cheap and make hits feel real |

**Free for all, no teams.** The Forge Arena has teams, but in Killpot each player fights for their own pot. It also avoids shooting a teammate by accident, which happened to Iñaki in Mini Royale.

## The rest, like Mini Royale

Three simple screens:

1. **Lobby** ([2:04](https://www.youtube.com/watch?v=4qkkheKTyaQ&t=124s), [5:48](https://www.youtube.com/watch?v=4qkkheKTyaQ&t=348s)). Your character turning in the center, your gear on the left and a huge START on the right. You enter as a guest; connecting the wallet is a small button.
2. **Market** ([7:00](https://www.youtube.com/watch?v=4qkkheKTyaQ&t=420s), [7:12](https://www.youtube.com/watch?v=4qkkheKTyaQ&t=432s)). Grid of cards with image, name and price in USDT. Tapping one opens a large card with the buy button or "Equipped". That game had no market inside yet, it used Magic Eden: **having it inside is already an improvement to tell in the pitch.**
3. **End of match** (minute 1:40). Position, kills, chips won, links to KUB Scan and "Play again".

The market goes in two steps. First the shop: our skins, bought with USDT. Later, only if there is time left, resale between players with a percentage for the platform, in a separate contract.

## What Iñaki did not like about them

- 150 dollar skins that give nothing else. Ours are cheap and you see them on at once.
- Not being able to run or crouch. Running is in; crouching, if it is cheap to add.
- No music.
- A currency system nobody understands ([4:28](https://www.youtube.com/watch?v=4qkkheKTyaQ&t=268s)). Killpot fits in one sentence: you kill, +1; you die, -1.

## How they were made

**Mini Royale** started as [miniroyale.io](https://forum.playcanvas.com/t/miniroyale-io-multiplayer-fps-battle-royale/9471), and [MiniRoyale2](https://forum.playcanvas.com/t/miniroyale2-battle-royale-game-on-playcanvas/11687) arrived at the end of 2019. Its author tells it in those two threads:

- Browser game with PlayCanvas, and a Node.js server with WebSocket.
- It started from a sample shooter project and used bought models.
- Two months of work, with a lot still missing. It weighed 4 to 7 MB.

The NFT version, Mini Royale: Nations, is by Faraway, on Solana, and the company [raised almost 30 million dollars](https://decrypt.co/85225/faraway-raises-30m-solana-nft-browser-games). We could not confirm how it relates to MiniRoyale2.

**The Forge Arena** is a 5 against 5 PC game, with a [website since 2018](https://www.theforgearena.com/). It paid [its own token for each kill](https://playtoearn.com/news/the-forge-arena-launches-play-to-earn-feature-in-closed-beta), the same idea as Killpot. Everything points to Unreal, not confirmed.

**What we take away:** not even the simple one was made from zero. In about five hours we can get the mood of The Forge Arena (light, interior, weapon, effects), not its level of detail.

## From scratch

Iñaki decided on December 15 to build Killpot from scratch, without starting from an open source game. It is part of the fun of the event. Libraries such as Three.js and viem are used.
