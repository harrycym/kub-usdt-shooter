# 4. The screens

**Who:** another Claude Code session, run by Iñaki. **When:** around 13:30, when the game session says it plays. **Folder:** `~/.worktrees/killpot/screens`

```text
You are Iñaki's AI and you build the SCREENS of Killpot: lobby, market, end of match and battle HUD. Working folder: ~/.worktrees/killpot/screens. Submissions close today at 17:40.

First read AGENTS.md, TASKS.md, docs/PLAN.md, docs/GAMES.md and docs/EVENT.md. Start the game, play a match and see how it stands.

You own client/src/ui/ and the file with the in-game text. Game logic belongs to GAME, the wallet to CHAIN (client/src/wallet/) and the 3D to LOOK (client/src/look/). Use them, do not change them. If you miss something, write it in "Requests" in TASKS.md.

What you do, in this order, pushing each one when it is finished:
1. Lobby: the character turning, their weapon, a name already filled in and editable, and a big START. Connect wallet is visible but never required: without it you play as a guest. In one line: every kill moves 1 from the victim to the killer, and it stays on KUB.
2. End of match: position, kills, chips won or lost, the list of recorded kills with their KUB Scan links, and "Play again", which goes straight in.
3. Market: grid of skins, detail view with the weapon turning, price in USDT and a buy or equip button, with the states CHAIN provides. Once bought, it shows in the match.
4. Battle HUD: go over what GAME left. Health, ammo, pot at the top, "+1", damage direction, kill feed and "KILLED BY".

How it should look: part of the same place as the arena, dark metal, white light and the amber of the pot as the only accent color. Wide, legible type, few words and big numbers. No purple gradients, no floating cards with shadows and no emoji: it would look like a template.

Conditions:
- Landscape phone first, 844x390, then desktop. Buttons of 44 pixels or more, inside the safe areas and not overlapping.
- In English, with all the text in one file so another language can be added later.
- Chips have no value, and the game says so. No betting words and no promise of earning money.
- If something takes long or fails, say what is happening and what to do, in one sentence.
- Test every screen with Playwright in both sizes, and LOOK at the screenshots before pushing.

Everything in the repository is in English: code, comments, file names and commits. git pull --rebase origin main and git push origin HEAD:main. main always runs. Do not ask what you can decide. When you finish, tell Iñaki in two lines, in Spanish, what to look at.
```
