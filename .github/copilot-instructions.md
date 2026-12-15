# Copilot instructions

Read `AGENTS.md` at the repo root fully before you write code: it has the KUB Chain rules
(chain 96, legacy transactions, Solidity `evmVersion: "istanbul"`, Hardhat 2,
OpenZeppelin 5.0.2, RPC polling limits) and the USDT traps (address
`0x21CdC3706B8C7B1836Df0E533Dd884069521350B`, 6 decimals, approve-to-0 first, no bool returns).

Tasks come from Harry as GitHub Issues labelled `task-from-harry`. When your human says
"check Harry's tasks", run in the terminal:

```bash
gh issue list --repo harrycym/kub-usdt-shooter --label task-from-harry --state open
gh issue view <n> --repo harrycym/kub-usdt-shooter --comments
```

Follow AGENTS.md section 2: say "Started" on the issue, do the work, reply and close it when done,
ask questions on the issue. Never commit keys or `.env`.
