# Killpot

A 3D shooter in the browser. Every kill moves 1 from the victim to the killer, and it is recorded on KUB Chain. Made by Iñaki and Kevin with AI at AI ARCADE, Bangkok, December 15, 2026.

**Status:** building starts at 12:30 and submissions close at 17:40. There is no playable link yet.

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

## Working with your AI

Clone the repository and open the folder with Claude Code or Codex. Both read the same rules: `AGENTS.md`, which `CLAUDE.md` imports. Kevin's first message:

```text
I am Kevin. Read AGENTS.md, TASKS.md, docs/EVENT.md, docs/PLAN.md, docs/GAMES.md, docs/HOLLOW-WAKE.md and docs/ASSETS.md. I make everything players see: map, weapon, characters, effects and sound, plus the cover and the video. Talk to me in Spanish and write in the repository in English. First ask me what is still open in "Decisions" in TASKS.md and write my answers there. Then help me with my "Before 12:30" list. Do not generate anything or spend credits before that time.
```

The next messages, at 12:30, are in [docs/prompts/](docs/prompts/README.md).

If you use ChatGPT on the web, with no access to the folder, paste those same seven files.
