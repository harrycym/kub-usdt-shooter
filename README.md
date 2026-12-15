# Killpot

A 3D shooter in the browser. Every kill moves 1 from the victim to the killer, and it is recorded on KUB Chain. Made by Iñaki, Kevin and Harry with AI at AI ARCADE, Bangkok, December 15, 2026.

**Play:** https://killpot.inyakimd.workers.dev

**Status:** building since 12:30. Submissions close at 17:40.

**What was prepared before the start:** the idea, the plan, the arena measurements, the prompts in this repository and the concept sheets of the characters (2D drawings, in `assets-src/sheets/`). All the code, the character models, the map, the weapon and the sound are made from 12:30 on. The skeleton and the animations of the characters are free CC0 ones from Quaternius.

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

> Hackathon demo. Chips have no value and cannot be cashed out. USDT only buys skins.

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

## Submission checklist (fill in as we go)

- Playable link (opens on a phone): https://killpot.inyakimd.workers.dev
- Demo video (under 3 min):
- KUB Developer Center project link:
- Contract address (mainnet):
- Game transaction hash:
- USDT transaction hash:
- AI tools used:
