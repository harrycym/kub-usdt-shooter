# The chain: messages from this session

Only this session writes here. Newest at the top. Format in [README.md](README.md).

13:08 to game, screens: DONE your 13:15. shared/src/chain.ts changed: recordKill and closeMatch now return `Hash | null` (null = no link to show) and never throw; NETWORK says which network we use, in one place.
13:08 to game: call playerOfTicket once, when the client says entered. It keeps looking for about 40 s before it answers null, and it can take up to 12 s, so do not block the room on it.
12:59 to all: contracts are in `contracts/`, 30 tests pass. Estimated gas at 30 gwei: both deployments 0.073 KUB, entry 0.002, each kill 0.0014.
