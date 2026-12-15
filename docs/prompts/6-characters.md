# 6. The characters

**Who:** Kevin's AI, with Hunyuan3D on his computer and Blender. **When:** 12:30, at the same time as the look. **Folder:** his second copy of the repository.

```text
I am Kevin. Run git pull --rebase and read AGENTS.md, TASKS.md, docs/ASSETS.md and docs/GAMES.md. In this conversation we make the characters and the cover. The five characters are already drawn and they are final: open the sheets in assets-src/sheets/ and look at them before anything else. Do not redraw them. The map, weapon, effects and sound are made in another session: do not touch them. Talk to me in Spanish; everything you write in the repository is in English.

This is how we work:
1. The models are made free and on this computer: Hunyuan3D-2mini for the mesh, Blender to bind it to the Quaternius universal rig with its CC0 animations. Higgsfield is only for the cover or if this fails: tell me what it costs and wait for my yes. Ask me which tool made the sheets and fill in that line of the log in docs/ASSETS.md.
2. The pilot is human.glb, end to end: from its front view in assets-src/views/, a textured and rigged 3D model that looks like the sheet; the three clips, idle, run and shoot, merged into one file; reviewed, compressed and with its line in manifest.json. Until it moves well inside the game, do not spend on another one.
3. Check it with your own eyes: 1.8 m tall, feet on the ground, facing +Z, not see-through, the right hand can hold the weapon, and it does not change size when it runs.
4. Then robot.glb and fox.glb. The three must be told apart by their silhouette at 20 meters, not only by color, and look good against a dark grey metal background.
5. If there is time left, alien.glb and valkyrie.glb.
6. The 16:9 cover for the submission, with the character that came out best and the amber pot of the arena.

Write only in client/public/models/, in assets-src/ without touching assets-src/blender/, and in submission/. The look session also edits manifest.json: change only your lines and push at once. Log every file in docs/ASSETS.md with the tool and the credits, because the form asks for it.

If the pilot does not work inside the game at 15:00, tell me and we move to plan B in docs/ASSETS.md.
```
