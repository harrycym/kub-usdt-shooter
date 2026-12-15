# kub-usdt-shooter

A shooter for the **AI Arcade on KUB Chain** hackathon (15 Dec 2026, Bangkok):
a player comes in with **1 USDT** and can **win more USDT**. Runs on KUB Mainnet (chain 96).

> Hackathon demo with tiny amounts. Pay-to-play, win-money games need a legal check
> before any real public launch.

## Team: how we work today

- **Tasks come as GitHub Issues** labelled `task-from-harry`
  ([open tasks](https://github.com/harrycym/kub-usdt-shooter/issues?q=is%3Aopen+label%3Atask-from-harry)).
  Your AI helper reads them, says "Started", does the work and replies on the issue.
  Just tell it: **"check Harry's tasks"**.
- **Rules for AI helpers:** [`AGENTS.md`](AGENTS.md) (KUB chain rules, USDT traps, team rules).
  Claude Code reads it through [`CLAUDE.md`](CLAUDE.md); VS Code Copilot through
  [`.github/copilot-instructions.md`](.github/copilot-instructions.md).
- `main` only. `git pull --rebase` before you start, push small commits often.
- Art, sound and fonts go in `assets/`.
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

- Playable link (opens on a phone):
- Demo video (under 3 min):
- KUB Developer Center project link:
- Contract address (mainnet):
- Game transaction hash:
- USDT transaction hash:
- AI tools used:
