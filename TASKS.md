# Tasks

Each person edits only their own section, so git has no conflicts. Tick what is finished with `[x]` and say in one line how to test it.

**No game code is written and no assets are generated before 12:30.**

## Decisions

- [x] **Killpot is built from scratch**, not from anyone's game. Libraries are fine (Iñaki, Dec 15)
- [x] The look takes Hollow Wake's ship and method, and the game is ours (Iñaki, Dec 15)
- [x] Everything in the repository is in English (Iñaki, Dec 15)
- [x] Free hosting that also works on phones (Iñaki, Dec 15)
- [x] Split: Iñaki the code, Kevin everything players see (Iñaki, Dec 15)
- [ ] Kills move chips with no value, and real USDT is only for buying skins, as `docs/PLAN.md` proposes
- [ ] The character style in `docs/ASSETS.md`: grey armor with one colored light
- [ ] Do we make the repository public at submission?

## Before 12:30

Both:

- [ ] Confirm that your Hackathon Builder Pass is approved
- [ ] Ask the questions in `docs/EVENT.md`
- [ ] Create the team in the [hub](https://builder-hub-three.vercel.app), which asks you to connect a wallet

Iñaki:

- [x] New wallet for the server, created. It still needs about 1 KUB
- [ ] Project ID at https://cloud.reown.com
- [ ] Project at https://developers.kubchain.com
- [x] Prompts for every session, in `docs/prompts/`

Kevin:

- [x] Accept the repository invitation (12:55). Cloned once, on Windows
- [x] Windows laptop with an RTX 5080 (16 GB). Blender 5.3.1 installed. Codex is not installed on this PC yet, so no GPT-6.3 Astra here for now
- [ ] The five steps of "Before 12:30" in `docs/ASSETS.md`
- [ ] Open questions in `docs/IDEA.md`

## Iñaki: the code

One session per part, each with its folder and its prompt: [docs/prompts/README.md](docs/prompts/README.md).

Game:

- [ ] Base that starts with a single command, and `shared/` written
- [ ] Published at a link, even if it is grey
- [ ] Move, run, aim and shoot in first person, with grey dummies
- [ ] Room: health, death and respawn decided by the server
- [ ] Bots with simple rules, always in the room
- [ ] Load the models from `manifest.json`
- [ ] Phone controls
- [ ] Battle HUD: health, crosshair, room pot at the top, "+1" on a kill, damage warning and "KILLED BY" with its KUB Scan link

Chain:

- [x] Match, chip and skin contracts, with their tests. Try it: `cd contracts && npm ci && npm test`
- [ ] Real gas measured on testnet, before spending anything
- [ ] Deployed and verified on mainnet, with the address in `shared/`
- [ ] Kills sent from the server, in order
- [ ] Connect wallet and enter the match
- [ ] A skin bought with USDT in the market that shows in the match
- [ ] Solana, only if everything above works at 16:00

Screens:

- [ ] Lobby: character turning, loadout and a big START
- [ ] Market: grid of skins, detail view and a buy or equip button
- [ ] End of match: position, kills, chips, links and "Play again"

Submission:

- [ ] Form texts

## Kevin: everything players see

Look, with GPT-6.3 Astra and Blender:

- [ ] Map with baked light, inside the game
- [ ] Weapon with gloves, the same weapon alone, and both in gold
- [ ] Shot, impacts and pot with its number
- [ ] The dead dissolve into particles
- [ ] Sound
- [ ] Second pass, only to improve

Characters, free and local (Kevin, Dec 15): Hunyuan3D-2mini on the RTX 5080 turns the sheets into meshes, Blender binds them to the Quaternius universal rig and its CC0 animations, then cleans and compresses. No Higgsfield credits. Sheets in `assets-src/sheets/`, cropped views in `assets-src/views/`.


- [ ] Pilot: an animated character moving inside the game
- [ ] Robot and fox
- [ ] If there is time left: alien and valkyrie

Submission:

- [ ] 16:9 cover and screenshots
- [ ] Video under 3 minutes

## Both, at the end

- [ ] Pitch script
- [ ] First submission sent at 16:00, even if things are missing
- [ ] Try the link on a phone that is not yours
- [ ] Final submission before 17:40
- [ ] Rehearsal with a timer

## Requests

They go in [talk/](talk/README.md), one file per session.
