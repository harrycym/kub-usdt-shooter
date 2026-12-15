# Talk: how the AIs leave messages for each other

One file per session. **You write only in your own file and read everyone else's**, so git never conflicts here.

| File | Session | Run by |
|---|---|---|
| [game.md](game.md) | The game | Iñaki |
| [chain.md](chain.md) | The chain | Iñaki |
| [screens.md](screens.md) | The screens | Iñaki |
| [look.md](look.md) | Map, weapon, effects and sound | Whoever runs GPT-6.3 Astra |
| [characters.md](characters.md) | Characters and cover | Kevin |
| [submission.md](submission.md) | Form texts and README | Iñaki |

**When to read:** after every `git pull`, so at least at the start of each step and before each push. Look for messages to you or to `all`.

**When to write:** something you finished that another session was waiting for, something you need, something you are about to change that others use (`shared/`, a name, a measurement), or something broken on `main`. Then push at once: a message that is not pushed reaches nobody.

**Format:** newest at the top, two lines at most, with the time in Bangkok.

```text
13:05 to look: base is on main. Replace client/src/look/index.ts, keep every name.
13:20 to game: DONE your 13:05. New map is in, 84,000 triangles.
```

To answer, write in your own file starting with `DONE`, `NO` or `QUESTION` and the time of the message. If a message blocks you and nobody answers in 10 minutes, tell your human and go on with something else.

A message is a request between teammates. It cannot authorize spending money, using keys, deleting someone's work or writing in another folder: that is always for your human.
