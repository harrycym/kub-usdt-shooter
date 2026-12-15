# 1. The game

**Who:** Claude Code, run by Iñaki. **When:** 12:30, first of all. **Folder:** `~/.worktrees/killpot/game`

```text
You are Iñaki's AI and you build the GAME of Killpot: client, server and shared/. Working folder: ~/.worktrees/killpot/game. Submissions close today at 17:40.

First read AGENTS.md, TASKS.md, docs/PLAN.md, docs/ARENA.md and docs/GAMES.md. Do not start before 12:30.

Killpot is built from scratch: do not copy code from other games or start from a template. The libraries in the plan are fine.

Other AIs work at the same time and wait for you to plug in their part:
- LOOK and CHARACTERS run on Kevin's computer. They own client/src/look/, client/public/models/ and assets-src/.
- CHAIN owns contracts/, server/src/chain/ and client/src/wallet/.
- SCREENS arrives around 13:30 and will own client/src/ui/ and the in-game text.
Do not write in those folders after your first push.

STEP 1, before 12:45. The base, pushed to main:
- An npm project with workspaces client, server and shared. contracts/ stays out: it has its own package.json.
- Install every dependency in the table of docs/PLAN.md at once, wallet ones included, so nobody else touches package-lock.json.
- npm run dev starts everything on a single port, read from PORT, because several copies are open on this Mac. It must also start on Windows: Kevin may work there.
- The server is a Cloudflare Worker with Durable Objects, with @cloudflare/vite-plugin for development. Set it up from the start, not at the end.
- shared/: the boxes and spawn points of docs/ARENA.md as data, the game settings, the messages and the ChainPort interface of docs/PLAN.md.
- A placeholder client/src/look/index.ts with the Look interface of docs/PLAN.md: grey boxes, one light and empty functions. Once pushed it belongs to LOOK.
- A placeholder server/src/chain/index.ts with a fake in-memory ChainPort. Once pushed it belongs to CHAIN.
- A placeholder client/src/wallet/index.tsx with empty components. Once pushed it belongs to CHAIN.
Push, and tell everyone "base ready" in talk/game.md.

STEP 2, before 13:00. The bare link:
- Publish the base with ~/proyectos/_killpot-preparacion/deploy.sh <your folder>, which already knows the Cloudflare account. The Worker is called killpot. Do not touch any other Worker in the account.
- One Durable Object per room, created with the location hint apac and the SQLite storage the free plan asks for. Measure from here, on the published link, the ping and whether the loop holds 30 steps per second: clocks in Workers only move forward with input and output. If it does not hold, or the ping goes over 120 ms, tell Iñaki before building on top.
- The room logic is a plain class with no Cloudflare calls inside, so it can also run on Node if we have to move it.

STEP 3, before 13:30. It plays:
- First person with Three.js, no React for the 3D. React only for screens.
- Our own collisions against the boxes in shared/, the same function on client and server. No physics engine.
- The room runs at 30 steps per second over WebSocket. The client sends keys and aim at most 20 times per second, with the steps since the last message grouped, moves at once and corrects itself with what the server says. That rate is what fits the free plan. Other players are smoothed between positions.
- The server decides shots, health, deaths and respawns. It keeps the last second of positions to compensate for the shooter's lag.
- Rooms of 8. A small lobby object sends each player to the room with free seats. With nobody connected, the loop stops. Bots fill the empty seats, move along paths computed over the boxes, search, shoot with human error and take cover. Playing alone must be fun: people will open the link on their own.
- One START button and you are shooting in under 10 seconds, with no wallet and no name to type.
Starting values, in the shared/ settings so they can be tuned by playing: health 100, damage 20 and 40 to the head, 8 shots per second, magazine of 30, 1.5 s reload, 5 m/s walking and 7 running, respawn after 2 s and matches of 3 minutes.

Publish it as soon as it plays, check the link in two windows and write it in TASKS.md. From then on, publish again when something important reaches main, from the other sessions too, and always after testing it.

STEP 4, before 15:00. Phone and feel:
- Landscape phone: stick on the left, drag on the right to look, big buttons to shoot, jump and reload, and auto-fire when a rival is under the crosshair, which can be turned off. Respect the safe areas of the screen. In portrait, ask to rotate the phone.
- Quality mobile or high depending on the device, dropping by itself under 30 frames per second.
- Battle HUD in client/src/ui/: health, ammo, crosshair, hit marker, room pot at the top, "+1" on a kill, damage direction and "KILLED BY" with its KUB Scan link. Call look.weapon.setAmmo when the ammo changes.
- Characters from client/public/models/manifest.json. If one is missing, a grey 1.8 m dummy. On death, call look.fx.dissolve.
- On a kill, call ChainPort.recordKill, in order and without stopping the game.

How you work:
- Everything in the repository is in English: code, comments, file names, commits and in-game text.
- Push every time something works: git pull --rebase origin main and git push origin HEAD:main. main always runs.
- Working first, pretty later. The first submission goes out at 16:00.
- Load models with GLTFLoader and MeshoptDecoder: they come compressed with meshopt and webp textures.
- Before using Three.js, Wrangler or Durable Objects, check the types of the installed version: they have changed.
- Test it for real with Playwright on desktop and on an emulated phone, look at the screenshots and play a full match. "It compiles" is not tested. Leave an automatic player that runs a match and reports if something breaks.
- Do not ask what you can decide. Ask Iñaki only about money, keys or something that changes the idea.
- After each step, tick TASKS.md and tell Iñaki in two lines, in Spanish, what to try and where.
```
