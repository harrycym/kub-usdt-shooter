# Tasks

Each person edits only their own section, so git has no conflicts. Tick what is finished with `[x]` and say in one line how to test it.

**All the game code and all the 3D are made from 12:30 on.** The only art from before is the concept sheets of the characters, and the README says so.

## Decisions

- [x] **Killpot is built from scratch**, not from anyone's game. Libraries are fine (Iñaki, Dec 15)
- [x] The look takes Hollow Wake's ship and method, and the game is ours (Iñaki, Dec 15)
- [x] Everything in the repository is in English (Iñaki, Dec 15)
- [x] Free hosting that also works on phones (Iñaki, Dec 15)
- [x] Split: Iñaki the code, Kevin everything players see (Iñaki, Dec 15)
- [x] Keep the free arena, chips with no cash value and the cosmetic skin path. No real payments have been approved.
- [x] The characters are the five of Kevin's concept sheets, in `assets-src/sheets/`: human, robot, fox, alien and valkyrie. They were drawn before 12:30 and the README says so (Iñaki, Dec 15)
- [x] Harry joins the team, and everything moves to his repository (Iñaki, Dec 15, 13:00)
- [x] [Separate 1v1 duel](https://github.com/harrycym/kub-usdt-shooter/issues/2#issuecomment-7725855103). Harry and [Kevin](https://github.com/harrycym/kub-usdt-shooter/issues/2#issuecomment-7726001645) support the design. Iñaki approved **simulation only** at 13:44 Bangkok. Mock 1 USDT per player, 2 to the winner. No keys, real funds or mainnet.
- [ ] At 16:00 Bangkok, keep the simulation only if the complete flow works. Otherwise use chips and skins. Submission reports the outcome once on #2 using GAME evidence.
- [x] The repository becomes public at submission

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

- [x] Base that starts with a single command, and `shared/` written. Try it: `npm install && npm run dev`
- [x] Published at https://killpot.inyakimd.workers.dev. Run `node tools/ping.mjs https://killpot.inyakimd.workers.dev 20` for latency and server tick rate. See [GAME measurements](talk/game.md) for the Bangkok retest.
- [x] Move, run, aim and shoot in first person. Missing models use grey dummies.
- [x] Server decides health, death and respawn. Run `npm test` for the room rules.
- [x] Bots fill empty seats in the 8-player free arena and replace departing players.
- [x] All 5 models in `manifest.json` render and animate. Blocking one model verified its dummy fallback. CHARACTERS has the fox animation report.
- [x] Tested rotation, movement, aim, jump, reload, shooting and the auto-fire toggle on an emulated phone.
- [x] Checked the battle HUD, including health, ammo, crosshair, hit marker, pot, "+1", damage direction and "KILLED BY". The KUB Scan link used a local test hash.
- [x] Run `node tools/autoplay.mjs https://killpot.inyakimd.workers.dev --players 2 --seconds 200` to check that both clients stay in the same room and agree on the final scores.
- [x] Choose **1v1** and press **START** in two browsers. GAME pairs guests without bots, sends CHAIN's simulated balances to SCREENS and keeps the free arena separate. Tests cover first to 3, time, tie, disconnect and timeout. Run `node tools/duel.mjs` against local dev for immediate rematches.
- [x] Share `?room=trio-<code>` with two friends and use the free start button. Pick 6 to 32 letters or digits. Movement is open during warmup, the 3-minute clock and damage require all 3 guests. No bots, wallet or stakes. Run `node tools/autoplay.mjs 'http://localhost:5173/?room=trio-test123' --players 3 --seconds 200`.
- [x] Choose **Arena**, **1v1** (simulated), or **1v1v1** in the lobby and press **START**. Use **Copy link** in the trio to invite friends before taking a seat. Test all three routes with `node tools/modes.mjs` against local dev.
- [x] On desktop, open the match menu with Escape. W and Space no longer move the player, and Tab focuses the controls. Covered by `node tools/modes.mjs`.
- [x] Verified the public build at `954299e` with all 5 animated characters, 3 free profiles, live standings and exit confirmation. Hold Tab or the touch scores button in Arena. Check that Stay preserves the seat and confirmed Leave returns to the lobby.
- [x] Published the complete Higgsfield roster at `ba9a63d`. Select Valka in Arena on desktop or touch and check the Balanced profile with 100 HP. All five live model files matched their sources and animated in the browser.
- [x] Choose **Arc** or **Lancer** separately from **Skins**. Both are free. Open **Stats** to compare and equip. Arc has 30 rounds, 8 shots/s and 20 damage. Lancer has 16 rounds, 4 shots/s and 36 damage, with 85% movement speed while firing. Skins give no gameplay advantage. Arena bots use both.
- [x] Run `npm test` for damage, cadence, mobility, reloads, respawn and prediction. Run `node tools/modes.mjs` for the comparison, trio loadouts, first person, a remote avatar, persistence and fallback if Lancer is unavailable. Lancer uses Kevin's shared model without first-person arms.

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

- [x] [Form copy](submission/FORM.md). Compare against the [Hub](https://builder-hub-three.vercel.app/#submit). Missing evidence is labeled.
- [x] [Pitch and 5 judge questions](submission/PITCH.md). Rehearsal and stage timing still pending.
- [ ] Collect a physical phone result, team/project confirmation, verified mainnet game receipt and judge-accessible links. See [evidence](README.md#submission-checklist).
- [ ] Confirm Kevin and Harry reviewed the personal commit metadata before making the repository public.

## Kevin: everything players see

Look, with GPT-6.3 Astra and Blender:

- [x] Map with baked light, inside the game
- [x] Weapon with gloves, the same weapon alone, and both in gold
- [x] Shot, impacts and pot with its number
- [x] The dead dissolve into particles
- [x] Sound
- [ ] Second pass, only to improve

Test the look at `/look.html`. Press 1 through 8 for spawns, G for gold, click to fire, R to reload, M to mute and P for mobile.

Characters, free and local (Kevin, Dec 15): Hunyuan3D-2mini on the RTX 5080 turns the sheets into meshes, Blender binds them to the Quaternius universal rig and its CC0 animations, then cleans and compresses. No Higgsfield credits. Sheets in `assets-src/sheets/`, cropped views in `assets-src/views/`.

- [x] Concept sheets of five characters, front, side and back
- [ ] Pilot: the human, animated and moving inside the game
- [ ] Robot and fox
- [ ] If there is time left: alien and valkyrie

Submission:

- [ ] 16:9 cover and screenshots
- [ ] Video under 3 minutes

## Harry

- [ ] Write his part here once the three agree on it

## All, at the end

- [x] [Pitch script](submission/PITCH.md). Run the timed rehearsal separately.
- [ ] Review the draft with Iñaki at 16:00. Only confirm mainnet use with proof. Iñaki submits.
- [ ] Try the link on a phone that is not yours
- [ ] Final submission before 17:40
- [ ] Rehearsal with a timer

## Requests

They go in [talk/](talk/README.md), one file per session.
