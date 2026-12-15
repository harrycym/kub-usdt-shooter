# Killpot: technical rules and how not to step on each other

Killpot is a 3D browser shooter where every kill moves 1 from the victim to the killer, on KUB Chain. Iñaki, Kevin and Harry are building it for the AI ARCADE hackathon in Bangkok on December 15, 2026. **Submissions close at 17:40 that day.**

**All the game code and all the 3D, textures and sound are made from 12:30 on.** The only art from before is the 2D concept sheets of the characters, in `assets-src/sheets/`, and `README.md` says so. Keep it that way: never claim otherwise.

Start with [AGENTS.md](../AGENTS.md), in the root. It has the tasks, the KUB traps and who takes each issue. This file has the rest.

## Everything in this repository is in English

Code, comments, file names, commit messages, docs, in-game text and contract names. The repository becomes public at submission. Talk to your human in the language they use with you, usually Spanish, and write here in English. No em dashes in anything people will read.

## Before you start

1. `git pull --rebase`
2. Read `TASKS.md`: what is under way, who owns it and which decisions are missing.
3. Read `talk/README.md` and every message in `talk/`: that is how the AIs talk to each other.
4. Read `docs/PLAN.md`: scope, technical pieces and the contract between the parts. If you will touch models, textures or sound, read `docs/ASSETS.md`. For the battle or the screens, `docs/GAMES.md`. For the map, the weapon, the light or the sound, `docs/HOLLOW-WAKE.md` and `docs/ARENA.md`. If your human gives you a prompt from `docs/prompts/`, follow its reading list.
5. If your human has not told you whose AI you are, ask.

The original idea is in `docs/IDEA.md`, the event Brief, which wins over everything else, in `docs/EVENT.md`, and the resources in `docs/REFERENCES.md`. Open them when you need them.

## Everything stays in this repository

This is the shared repository of the three. Whatever they or their AIs make ends up here: code, contracts, 3D models, texts, decisions, pitch and backup video.

- What lives only in a chat or on one computer does not exist for the others. A decision made by talking goes into `TASKS.md` right away.
- Push when you finish each task, and also before a break even if it is half done, as long as `main` runs.
- No separate repositories for one piece. If someone tries something elsewhere and it works, they bring it to their folder.
- Only exception: keys, seed phrases and `.env`. Never pushed.

## How not to step on each other

- Every folder has an owner, written in `TASKS.md`. Write only in your human's folders. If you need a change on the other side, ask for it in your file in `talk/`.
- `shared/` belongs to everybody: types, messages, prices and contract addresses. A change there goes in its own commit, is pushed at once and is announced to `all` in `talk/`.
- We work on `main` with small commits: `git pull --rebase`, check that it runs, `git push`. No long-lived branches, there is no time to merge them today.
- **After every `git pull`, read `talk/` again.** At least at the start of each step and before each push.
- If `git pull` stops on a conflict in `TASKS.md`, keep both sides. If it stops on a file that is not yours, keep the version already on GitHub (during a rebase that is `git checkout --ours <file>`).
- `main` always runs. If you break it, fixing it comes before anything else.
- Never `git push --force` or `git reset --hard` over someone else's work.
- If one person opens several AIs at once, each one works in its own `git worktree`, with the folder and port in `docs/prompts/README.md`. From there you push with `git pull --rebase origin main` and `git push origin HEAD:main`.
- Only the game session installs dependencies at the root. If you need another one, ask `game` in `talk/`.
- When you finish a task, tick it in `TASKS.md` and say in one line how to test it.

## Technical rules

- **We ship on KUB Mainnet, chain ID 96.** It is the only one that counts. Testnet (25925) is for development.
- **Mainnet spends real money.** Every deployment and every USDT payment is confirmed with your human first. Testnet before mainnet.
- **Compile the contracts with `evmVersion: "istanbul"`, Solidity 0.8.24 and OpenZeppelin 5.0.2.** Mainnet rejects instructions that testnet accepts, so the failure stays hidden until the end.
- **`legacy` transactions, with `gasPrice` read from the chain.** KUB has no EIP-1559.
- **Do not query the chain more than once every 12 seconds**, with grouped reads. The whole venue shares one IP and the RPC blocks heavy users.
- **It must be playable on a phone and without a wallet.** People will open the link on their own.
- **Models are loaded from `client/public/models/manifest.json`.** If one is missing, a grey dummy shows up. The game never breaks because of an asset.
- **The server decides** who dies and who gets paid. The client sends keys and aim, never "I killed X".
- **Characters are only looks**: same health, speed and hitbox for everyone. There are no abilities.
- **Killpot is built from scratch.** No code copied from another game and no template. Libraries are fine.
- **The server runs on Cloudflare Workers with Durable Objects, on the free plan.** One object per room, one more for the transaction queue. The room logic is a plain class with no Cloudflare calls inside, so it can also run on Node.
- The client sends at most 20 messages per second, and an empty room stops its loop. That is what keeps us inside the free plan.
- The 3D is Three.js without React, and we compute collisions ourselves against the boxes in `docs/ARENA.md`. No physics engine.
- Before using a library from memory, check the installed version: almost all of them changed this year.
- 3D models in `.glb`, compressed, and logged in `docs/ASSETS.md` with the tool that made them.
- In-game text lives in a single file, in English.

## Secrets

- Keys and seed phrases go in `.env`, which git ignores. `.env.example` has only the names.
- The wallet that signs from the server is new and holds only the KUB needed today. Never anyone's personal wallet.
- Before calling a paid API, ask your human. The Higgsfield credits are Kevin's: check the price before generating.
- The repository becomes public at submission. Whatever enters git can be read later, even if it is deleted.

## Finished means tested

"It compiles" is not enough. Open the game in two windows, and on a phone if you touch controls or screens, and check what you changed. If it touches the chain, paste the transaction link on KUB Scan.
