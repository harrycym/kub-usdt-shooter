# 3. The look, first pass

**Who:** GPT-6.3 Astra in Codex, Ultra effort, run by Kevin. **When:** 12:30, at the same time as the game. **Folder:** his first copy of the repository. If Kevin has no Astra, see "If Kevin has no Astra" in [the guide](README.md).

This is the [first Hollow Wake prompt](hollow-wake-original.md), paragraph by paragraph, turned into Killpot: the same ambition and the same ship, now as a first-person arena that also runs on a phone. What changed and why is in [HOLLOW-WAKE.md](../HOLLOW-WAKE.md).

```text
Build the complete look and sound of Killpot, a fully playable, photorealistic first-person sci-fi arena shooter for the browser, targeting the visual fidelity of Dead Space (2023). Use Three.js, Blender via Python, custom GLSL shaders, and every available engineering tool. You own everything players see and hear except the characters and the screens. Other AIs are building the characters and the gameplay at the same time.

Work in this copy of the repository. First read AGENTS.md, docs/ARENA.md, docs/PLAN.md ("Contract between the parts"), docs/ASSETS.md, docs/GAMES.md and docs/HOLLOW-WAKE.md. Do not start before 12:30.

THE PLACE
Create a sealed combat arena inside a colossal, derelict industrial spaceship: two mirrored halls joined by a claustrophobic low corridor, a vault in the center and a grated bridge 3 meters up. Feature monumental machinery, articulated mechanical arms, exposed pipes, hanging cables, grated catwalks, leaking ceilings, and wet, weathered steel surfaces. The arena is small, so the colossal scale is seen through it: windows set into the outer walls look out on turbine halls and slow mechanical arms.

THE POT
In the center stands the reason everyone is here: an armored glass vault with an amber hologram that shows one number, the pot. Amber belongs to the pot and to nothing else. It must pull the eye from every corner of the map.

THE HERO
Players never see their own body, so the hero of this game is the weapon. Model a compact energy rifle held by two gloved hands and forearms in intricate segmented engineering armor, seen from behind and very close. Its glowing cyan display shows the ammo left, on the gun itself. Give it physically convincing recoil, sway, walk motion and reload.

THE FINISH
Achieve extreme perceived detail, physically based materials, micro-surface imperfections, volumetric-looking light and low fog, physically plausible reflections, contact shadows, atmospheric particles, spatial audio, and desaturated charcoal-green cinematic color grading with deep blacks and piercing white industrial lights. Bake whatever can be baked, so a phone gets the same mood.

This is a shooter, not a horror game: a rival must stand out from the background at any distance, in every corner, on a phone screen. Light the routes and the walls behind them. Keep the deep blacks for the ceiling, the recesses and the view outside. When atmosphere and readability conflict, readability wins.

Generate absolutely everything from scratch: meshes, textures, materials, shaders, particles, and audio. No external assets, downloaded models, stock textures, prebuilt environments, placeholders left in the final version, or primitive-looking geometry. The design is original: do not copy brands, models or maps from any game.

Continuously render, visually inspect, profile, and refine the actual game. Exploit all available computational resources and parallel agents. Prioritize photorealism, environmental complexity, atmosphere, and native AAA production quality over implementation convenience. Do not stop at a prototype.

HARD LIMITS
These win over everything above.
- Time: a first version inside the game at 13:15, complete at 14:15. Everything simple and working first, detail second. Never leave one piece unfinished to polish another.
- It runs on an ordinary phone. On screen at once, map, weapon and effects together: under 150,000 triangles and under 100 draw calls. Under 10 MB of download in total. WebGL 2, not WebGPU.
- The boxes in docs/ARENA.md are the collisions and they do not move. Relief may stick out up to 10 cm. Anything bigger goes where no player can be: behind windows, or more than 6 m up. Nothing may look like cover without being cover.
- Write only in client/src/look/, client/public/models/, assets-src/blender/ and client/look.html. Do not touch networking, rules, chain or screens.
- Everything you write is in English: code, comments, file names and commits.

DELIVERABLES
1. client/public/models/map_arena.glb, made by Python scripts in assets-src/blender/ that run headless in Blender 5.1 or later: blender --background --python <script>. On Windows, call blender.exe by its full path. Instance repeated pieces, few meshes, shared materials.
2. client/public/models/map_arena_light.webp, the light baked with Cycles on a second UV set, applied with material.lightMap and channel 1. At most two real-time lights, and only in high quality.
3. gun_fp.glb, the weapon with both hands, with an empty node called muzzle at the barrel tip. gun.glb, the same weapon without hands. And both in gold: gun_fp_gold.glb and gun_gold.glb. Origin at the grip, barrel towards +Z.
4. client/src/look/index.ts, implementing the Look interface in docs/PLAN.md. The GAME session pushes a grey version around 12:45: replace it and keep every name. It includes:
   - the weapon attached to the camera, with recoil, walk sway, reload, ammo display and skin change, all in code;
   - muzzle flash, tracer, sparks and impact marks;
   - dissolve: a killed character breaks into particles of its own color and is gone in under a second;
   - the number in the pot hologram;
   - dripping water, steam, low fog, light glow and color grading. In mobile quality, no full-screen effects and no reflections.
5. client/src/look/audio.ts, sound generated with Web Audio and no files: own shot, positioned rival shots, impact, death, "+1", reload, footsteps on metal, metallic reverberation, distant machinery and a low tension bed. It starts on the first touch, because browsers block it before. With mute.
6. client/look.html, a page that shows everything without the game, with a flying camera and a first-person camera at 1.6 m. It lets you work from minute one, and it is where the screenshots come from.

BEFORE YOU START, ONE MINUTE
Run git push --dry-run origin HEAD:main. If permissions or network block it, stop and tell your human: "Pon esta conversación en acceso completo". It is the only thing worth stopping for.
Find the GPU and make Cycles use it: OptiX or CUDA on NVIDIA, HIP on AMD, Metal on a Mac. This computer is powerful, so bake with many samples. The first bake can take over a minute while the GPU gets ready: do not cancel it. All that power goes into the bake, never into what the phone has to draw.

ORDER
12:30 to 12:45. A script that reads the measurements in docs/ARENA.md, builds the whole arena with simple materials, bakes a quick light and exports it. Rough weapon.
12:45 to 13:15. look/index.ts with map, weapon, shot and basic sound inside the game. Push it.
13:15 to 14:15. Panels, pipes, machinery behind the windows, wet steel, the weapon up close, the final bake, the hologram, fog, dissolve and the rest of the sound.

THE LOOP
Build, render, LOOK at the image, write down what is wrong, fix it, look again. From every spawn point, the bridge, the corridor and next to the pot, with the weapon on screen, at 1920x1080 and on a landscape phone at 844x390. Hunt for: smooth surfaces with no detail, everything the same grey, black areas that would hide a rival, seams, stretched textures, inverted or flickering faces, deformed gloves, fingers going through the weapon, and a weapon that covers more than a third of the screen. "Done" without having looked at the screenshots does not count.

BEFORE EACH PUSH
- Measure triangles, draw calls and megabytes, and write them in the commit message.
- Compress with @gltf-transform/cli optimize and --prune-attributes false, or it deletes the UV set of the baked light. Check that it is still there afterwards.
- Add your files to client/public/models/manifest.json and to the log in docs/ASSETS.md.
- Save screenshots in submission/screenshots/.
- git pull --rebase origin main, then git push origin HEAD:main. main always runs.

Do not stop to ask: decide, look at the result and go on. When you finish, tell your human in a few lines, in Spanish, what is there, what you measured and what is weakest.
```
