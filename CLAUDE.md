# CLAUDE.md

All the rules for this repo are in AGENTS.md. Read it fully before you write code:

@AGENTS.md
@docs/RULES.md

## First thing in every session

Check Harry's tasks before anything else (AGENTS.md, section 2):

```bash
gh issue list --repo harrycym/kub-usdt-shooter --label task-from-harry --state open
```

Take only the ones for your part (AGENTS.md, section 0). Read each of those with `gh issue view <n> --repo harrycym/kub-usdt-shooter --comments`,
tell your human what's there, say "Started" on the issue, do it, reply and close it when done.
Ask questions on the issue (`Question for Harry:` + label `question-for-harry`), not by guessing.

If `gh` isn't installed or logged in, tell your human: install it from https://cli.github.com,
then run `gh auth login` once.
