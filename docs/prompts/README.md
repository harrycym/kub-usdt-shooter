# Start

## Current handoff for Iñaki's sessions

December 15, 13:55 Bangkok. Use GPT in Codex. The 12:30 prompts below document the original split. The [duel decision](../PLAN.md#duel-simulation) and [GAME messages](../../talk/game.md) take priority. Read AGENTS.md, TASKS.md and all of talk/ after syncing a clean worktree. If someone already owns the session, continue there. Submission handles coordination replies on #2.

**CHAIN**

```text
Work in ~/.worktrees/killpot/chain. Check the branch and local edits. If clean, run git pull --rebase origin main. Read AGENTS.md, docs/RULES.md, TASKS.md, docs/PLAN.md and talk/. Acknowledge GAME's 13:44 request in talk/chain.md. Own only the local simulated balance logic in your chain area. Agree on the interface with GAME first. Demonstrate a winner, a tie, a lone player timeout, disconnects and duplicate result protection. No wallet, keys, transfers, deployment or mainnet. Leave the existing arena and skin contracts alone. Report evidence in talk/chain.md.
```

**SCREENS**

```text
Work in ~/.worktrees/killpot/screens. Check the branch and local edits. If clean, run git pull --rebase origin main. Read AGENTS.md, docs/RULES.md, TASKS.md, docs/PLAN.md and talk/. Acknowledge GAME's 13:44 request in talk/screens.md. Own client/src/ui/ only. Keep guest START available. Coordinate the optional duel state with GAME before enabling a separate simulation entry. Show mock amounts, waiting, result and return to the free arena. No wallet prompts, real stakes or changes in GAME files. Report desktop and touch evidence separately in talk/screens.md.
```

## Original kickoff

At 12:30, each person opens their sessions and pastes the message for their row. The full prompt is in its own file: the AI reads it by itself.

| | Prompt | With | When | Who |
|---|---|---|---|---|
| 1 | [The game](1-game.md) | Claude Code | 12:30, the first one | Iñaki |
| 2 | [The chain](2-chain.md) | Claude Code, another session | 12:30 | Iñaki |
| 3 | [The look, build](3-look-build.md) | GPT-6.3 Astra in Codex, on Ultra | 12:30 | Iñaki |
| 6 | [The characters](6-characters.md) | Kevin's AI, with Hunyuan3D and Blender | 12:30 | Kevin |
| 4 | [The screens](4-screens.md) | Claude Code, another session | Around 13:30, once you can play | Iñaki |
| 5 | [The look, refine](5-look-refine.md) | The same Astra conversation | Around 14:15 | Iñaki |
| 7 | [The submission and the pitch](7-submission.md) | One AI session each | Around 15:00 | Both |

## What to paste

Iñaki, one message per session:

```text
Work in ~/.worktrees/killpot/game. Run git pull --rebase origin main there, read docs/prompts/1-game.md and do what it says.
```

```text
Work in ~/.worktrees/killpot/chain. Run git pull --rebase origin main there, read docs/prompts/2-chain.md and do what it says.
```

Later:

```text
Work in ~/.worktrees/killpot/screens. Run git pull --rebase origin main there, read docs/prompts/4-screens.md and do what it says.
```

Kevin, after cloning the repository twice, once per session:

```text
git clone https://github.com/harrycym/kub-usdt-shooter.git killpot-look
git clone https://github.com/harrycym/kub-usdt-shooter.git killpot-characters
```

In Codex, inside `killpot-look`:

```text
Run git pull --rebase origin main, read docs/prompts/3-look-build.md and do what it says.
```

In his other session, inside `killpot-characters`:

```text
Run git pull --rebase origin main, read docs/prompts/6-characters.md and do what it says.
```

Around 14:15, in the same Codex conversation:

```text
Run git pull --rebase origin main, read docs/prompts/5-look-refine.md and do what it says.
```

## Codex needs full access

With the default permissions, Codex cannot commit, push or use the network. Choose full access in the permission selector of the conversation before pasting.

## If Kevin has no Astra

The look is split in two, and nothing else changes:

- **Kevin, with the AI he has**, does deliverables 1 to 3 of the prompt: map, light and weapon models. He pastes: `Run git pull --rebase origin main, read docs/prompts/3-look-build.md and do only deliverables 1 to 3.`
- **Iñaki, with Astra**, does deliverables 4 to 6: the code in `client/src/look/`, effects, sound and `look.html`. He pastes: `Work in ~/.worktrees/killpot/look. Run git pull --rebase origin main there, read docs/prompts/3-look-build.md and do only deliverables 4 to 6. Use grey boxes until Kevin's models arrive.`

## Folders and ports

Each session has its own copy of the repository, and pushes to `main` with `git push origin HEAD:main`.

| Session | Folder | `PORT` |
|---|---|---|
| Game | `~/.worktrees/killpot/game` | 5173 |
| Chain | `~/.worktrees/killpot/chain` | 5174 |
| Look, only if Iñaki runs it | `~/.worktrees/killpot/look` | 5175 |
| Screens | `~/.worktrees/killpot/screens` | 5176 |
| Kevin: look | `killpot-look` | 5173 |
| Kevin: characters | `killpot-characters` | 5174 |

## How it all comes together

1. Before 12:45 the game session pushes the base, with placeholders for what the others make. From then on everything runs, even if it is grey.
2. Each session replaces its placeholder with the real thing, without touching the others.
3. The layout in [ARENA.md](../ARENA.md) is valid from minute zero: the map and the collisions come from the same measurements.

## Accounts and money

Keys go in `.env`, never here or in a chat.

| What | Who | Needed by |
|---|---|---|
| Server wallet with about 1 KUB | Iñaki | 14:30 |
| Player wallet with about 0.5 KUB and a little USDT, to test | Iñaki | 15:00 |
| Project ID from https://cloud.reown.com | Iñaki | 13:30 |
| Project at https://developers.kubchain.com | Iñaki | 15:00 |
| Official USDT address | Ask the organizers | 14:00 |
| Blender, Higgsfield and the AI sessions ready | Kevin | 12:30 |
