# Killpot

[Play Killpot](https://killpot.inyakimd.workers.dev) · [Entry draft](submission/FORM.md) · [Pitch and questions](submission/PITCH.md)

**8 players. 3 minutes.** Take a chip from a rival, then try to keep it when they come back. Iñaki, Kevin and Harry built Killpot for AI Arcade in Bangkok on December 15, 2026.

Press **START** to join as a guest. Bots fill empty seats. You enter with 20 chips. A kill moves 1 chip if the other player has one left. Most kills wins, with fewer deaths breaking ties. Chips have no cash value.

![The arena bridge and the illuminated chip counter between the corridors](submission/screenshots/arena.jpg)

*Arena preview from the team's [render tests](docs/ASSETS.md#log). The room counter shows the sum of the current players' balances.*

## What runs today

The [guest game](https://killpot.inyakimd.workers.dev) runs in a browser on Three.js and Cloudflare Workers. Each room has a server that decides hits and standings. At 14:00 Bangkok the [live API](https://killpot.inyakimd.workers.dev/api/health) reported **testnet**, with 8 seats. The registry had no configured game addresses on either network. A guest match creates no wallet receipt.

- [KillpotArena](contracts/src/KillpotArena.sol) is designed to record wallet entries, chip movements and results. An authorized server reports a kill once per match and index.
- [KillpotSkins](contracts/src/KillpotSkins.sol) is designed to exchange USDT for a cosmetic ERC-721. The [network registry](shared/src/chain.ts) and [evidence below](#submission-checklist) distinguish code from verified deployments.
- The separate [duel proposal](docs/PLAN.md#duel-simulation) is for simulation only. No real stakes or payouts.

## Run locally

Use Node.js 22.18 or later and npm. From a fresh clone, in the repository root, run the following for guest play.

```sh
npm ci
npm run check
npm test
npm run dev
```

Open the local URL Vite prints in 2 browser windows. Press START in both and look for the other player in the same room. Use WASD to move and the mouse to aim. With a configured team worktree, keep the port assigned to your session.

## What we built with AI

Claude Code helped build the game, contracts and tests. Codex helped with the environment, lighting, sound, browser checks and entry materials. Kevin used [Hunyuan3D-2mini and Blender](assets-src/claude-blender/README.md) for the 5 characters. The rig and animations are CC0 assets from Quaternius.

Before 12:30 we had the idea, plan, arena measurements, prompts and [2D character concepts](assets-src/sheets/). We built the game code, environment, character meshes and sound during the event. The post-event loadout adds [4 licensed Sketchfab models](docs/ASSETS.md#post-event-loadout).

| To | Open |
|---|---|
| See what is next and who owns it | [TASKS.md](TASKS.md) |
| Understand the idea and the open questions | [docs/IDEA.md](docs/IDEA.md) |
| Scope, technical pieces, network and schedule | [docs/PLAN.md](docs/PLAN.md) |
| How it should look and play: the reference games | [docs/GAMES.md](docs/GAMES.md) |
| The arena plan, with its measurements | [docs/ARENA.md](docs/ARENA.md) |
| **The prompts used to build it, and when each one runs** | [docs/prompts/](docs/prompts/README.md) |
| Where the look comes from | [docs/HOLLOW-WAKE.md](docs/HOLLOW-WAKE.md) |
| Brief, scoring and what to submit | [docs/EVENT.md](docs/EVENT.md) |
| Models to make, with their limits and how to deliver them | [docs/ASSETS.md](docs/ASSETS.md) |
| Models, animations and tools | [docs/REFERENCES.md](docs/REFERENCES.md) |

## Team: how we work today

- **Tasks come as GitHub Issues** labelled `task-from-harry`
  ([open tasks](https://github.com/harrycym/kub-usdt-shooter/issues?q=is%3Aopen+label%3Atask-from-harry)).
  Your AI helper reads them, says "Started", does the work and replies on the issue.
  Just tell it: **"check Harry's tasks"**.
- **Rules for AI helpers:** [`AGENTS.md`](AGENTS.md) (KUB chain rules, USDT traps, team rules).
  Claude Code reads it through [`CLAUDE.md`](CLAUDE.md); VS Code Copilot through
  [`.github/copilot-instructions.md`](.github/copilot-instructions.md).
- `main` only. `git pull --rebase` before you start, push small commits often.
- Who owns each folder and who takes each task: [`AGENTS.md`](AGENTS.md), section 0.
- The originals of the characters go in `assets-src/`. Other art, sound and fonts, in `assets/`.
- **Never commit a private key or `.env`.** This repo goes public for the judges.

## One-time setup (each person)

1. Accept the GitHub invite (email, or https://github.com/notifications).
2. Get the code:
   - **Claude Code desktop:** clone `https://github.com/harrycym/kub-usdt-shooter.git`, open the folder.
   - **VS Code:** Command Palette → "Git: Clone" → paste the same link.
3. Install the GitHub CLI (https://cli.github.com) and run `gh auth login` once, so your AI can read the issues.
4. Tell your AI: *"Read AGENTS.md, then check Harry's tasks."*

## Links

- Organisers' kits (rules, wallet connect, USDT swap, randomness): https://builder-hub-three.vercel.app/llms-full.txt
- KUB Scan: https://www.kubscan.com · Testnet: https://testnet.kubscan.com · Faucet: https://faucet.kubchain.com
- Entries close **17:40 Bangkok**. Submit early.

## Submission checklist

[Official form](https://builder-hub-three.vercel.app/#submit) · [Field-by-field copy](submission/FORM.md) · **Closes at 17:40 Bangkok**

| Evidence | Last verified status |
|---|---|
| [Game](https://killpot.inyakimd.workers.dev) | Short guest checks passed on desktop and mobile emulation. [GAME reported](talk/game.md) stalls of about 2 seconds in longer tests. Retest and physical phone check pending. |
| [Character models](client/public/models/manifest.json) | All 5 live files matched 8b71f53. All 5 joined the live scene with active animation clocks in mobile emulation. Fox face deformation during running is under review. |
| [Source](https://github.com/harrycym/kub-usdt-shooter) | Private at last check. Owner review and signed-out access check pending. |
| Team and [Developer Center project](https://developers.kubchain.com/) | Hub roster and exact project URL pending confirmation. |
| Cover, gameplay shots and video | [Arena previews](submission/screenshots/) available. Final media and shareable video pending. |
| KUB Mainnet contract address | Pending verified deployment. |
| Game transaction hash | Pending a successful game call to that contract on chain 96. |
| USDT transaction hash | Pending proof of a purchase using the official token. |
| AI process | [Build history](https://github.com/harrycym/kub-usdt-shooter/commits/main/) and [asset log](docs/ASSETS.md#log). |

The team will confirm mainnet operation only after verifying a real game transaction on [KUB Scan](https://www.kubscan.com/).
