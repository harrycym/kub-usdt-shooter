# Assets brief

Kevin makes the characters, the cover and the video. GPT-6.3 Astra makes the map, weapon, light, effects and sound. The game does not wait for them: while one is missing, a grey dummy of the same size appears.

The original brief called for new 3D work from 12:30 on. The character concepts predate the event. The [post-event loadout](#post-event-loadout) includes licensed third-party models.

## Before 12:30

1. Install Blender 5.1 or later and the [Higgsfield plugin](https://higgsfield.ai/plugins/blender): download the `.zip` and drag it into the Blender window.
2. So that your AI can generate with commands, install the CLI too:

```bash
curl -fsSL https://raw.githubusercontent.com/higgsfield-ai/cli/main/install.sh | sh
higgsfield auth login
higgsfield account status
npx skills add higgsfield-ai/skills
```

3. Write down here the balance shown by `account status`: `____ credits`.
4. Check how much a character costs **without generating it**: the plugin shows it on the Generate button, and the CLI with `generate cost` instead of `generate create`. Asking for several variants multiplies the price.

```bash
higgsfield generate cost image_to_3d --image assets-src/views/human_front.png --should_texture true --enable_rigging true --enable_animation true
```

Keep a third of the credits to repeat what goes wrong.

## The characters are already drawn

Kevin drew five, and they are the final designs: worn armor plates, hazard stripes and one colored light each. The grey robot was rejected: do not use it.

| Character | Sheet | Colored light |
|---|---|---|
| Human | [human.jpg](../assets-src/sheets/human.jpg) | Red |
| Robot | [robot.jpg](../assets-src/sheets/robot.jpg) | Cyan, on yellow plates |
| Fox | [fox.jpg](../assets-src/sheets/fox.jpg) | Orange |
| Alien | [alien.jpg](../assets-src/sheets/alien.jpg) | Purple |
| Valkyrie | [valkyrie.jpg](../assets-src/sheets/valkyrie.jpg) | Amber |

Each one has its front, side and back, alone on white, in `assets-src/views/`.

## List, in order

**GPT-6.3 Astra makes 2, 3, 4 and 7** with Blender scripts ([its prompt](prompts/3-look-build.md)). **Kevin makes 1, 5 and 6 on his own computer**, and then 8 and 9 ([its prompt](prompts/6-characters.md)). The limits in this table apply to both.

First the pilot, from start to finish and working inside the game. Until then, no credits go to the others.

| Order | File | What it is | Triangles | Animated |
|---|---|---|---|---|
| 1 | `human.glb` | Human. **This is the pilot** | 15,000 | Yes |
| 2 | `gun_fp.glb` | **What is seen most in the game:** the weapon with both gloves and forearms, as the player sees it | 8,000 to 12,000 | No, code moves it |
| 3 | `gun.glb` | The same weapon without hands, for rivals and the market | 1,000 to 5,000 | No |
| 4 | `map_arena.glb` and `map_arena_light.webp` | The whole arena, with the measurements in [ARENA.md](ARENA.md) and its light already baked | Under 100,000 in total | No |
| 5 | `robot.glb` | Robot | 15,000 | Yes |
| 6 | `fox.glb` | Humanoid fox, standing on two legs | 15,000 | Yes |
| 7 | `gun_fp_gold.glb` and `gun_gold.glb` | The skin bought with USDT: 2 and 3 in other colors | same | No |
| 8 | `alien.glb` | Alien woman | 15,000 | Yes |
| 9 | `valkyrie.glb` | Valkyrie. The skirt must move with the legs, not through them | 15,000 | Yes |
| 10 | `melee.glb` | Melee weapon | 1,000 to 5,000 | No |

**With the first seven there is a game.** From 8 on, only if there is time left.

- **The map and the weapon use no credits.** Neither do the characters, with the local route. Higgsfield is left for the cover and for emergencies.
- **Only if the map fails and both agree:** the [Modular Sci-Fi Megakit](https://quaternius.com/packs/modularscifimegakit.html), 190 free pieces with a CC0 license.
- Number 2 is seen from behind and from very close, so the back is the part that needs care.

Sound is generated with code in the browser, with no files. Astra does it.

## How to generate a character

**The route we use, free and on Kevin's computer:** Hunyuan3D-2mini turns the front view into a mesh, Blender binds it to the Quaternius universal rig with its CC0 animations, and then it is cleaned and compressed. What matters to the game does not change: the clips are called `idle`, `run` and `shoot`, and everything in "How to deliver" applies.

The steps below are the backup, with Higgsfield, in case the local route fails. They cost credits: ask Kevin first.

1. **Start from its views**, which already exist: do not pay for another reference image. If the tool takes several images of the same character, give it front, side and back. If it takes only one, the front.
2. **Image to 3D**, with texture, skeleton and animation:

```bash
higgsfield preset list animation-action --query idle --json

higgsfield generate create image_to_3d --image assets-src/views/human_front.png \
  --should_texture true --enable_rigging true --enable_animation true \
  --pose_mode a-pose --animation_action_id 0 --wait --json
```

3. **One animation per job.** We need three clips with these exact names: `idle`, `run` and `shoot`. Death has no animation, because the character dissolves into particles. `melee`, only if we get to the melee weapon. Find the number of each one with the first command. `idle` is 0 and `run` is 16.
4. **Join the clips** in a single file with `glb_merge_anims.py`, from the [Higgsfield skills](https://github.com/higgsfield-ai/skills/tree/main/higgsfield-websites/scripts). It also fixes a known bug that changes the size of the character when it is animated:

```bash
python3 glb_merge_anims.py rigged.glb idle.glb:idle run.glb:run shoot.glb:shoot human.glb
python3 glb_inspect.py human.glb
```

5. **Compress after checking, never before.** The inspector gives false alarms with a compressed file:

```bash
npx @gltf-transform/cli optimize human.glb client/public/models/human.glb \
  --compress meshopt --texture-compress webp --texture-size 1024 \
  --simplify false --join false --flatten false --palette false
```

**With the pilot, see if we can save credits:** generate the second character with `idle` only and compare its bone names with the pilot's. If they match, the other two animations may be copied instead of paid for again. Not verified.

## How to deliver

An asset is delivered when it meets this list and looks right **inside the game**:

- `.glb` format, under 3 MB per character and under 1 MB per weapon. The map with its light, under 6 MB. The game has to open fast on a phone.
- Character 1.8 m tall, feet on the floor (height 0) and facing +Z.
- Weapon with its origin at the grip and the barrel towards +Z. It goes in its own file: the game attaches it to the hand. The first person one, the same, with an empty called `muzzle` at the tip of the barrel, where the shot comes out.
- Opaque materials. If the model looks inside out or you can see through it, it is usually `alphaMode: BLEND`: change it to `OPAQUE`.
- If you change a model that is already published, change its name (`human_v2.glb`), or the browser will show the old one.
- The uncompressed original, in `assets-src/`. Nothing over 50 MB.

Then add its line in `client/public/models/manifest.json`. With that it appears in the game, without touching code:

```json
{
  "characters": {
    "human": { "file": "human.glb", "name": "Human", "handBone": "RightHand" }
  },
  "weapons": {
    "gun": { "file": "gun.glb", "firstPerson": "gun_fp.glb", "name": "Blaster" }
  },
  "map": {
    "arena": { "file": "map_arena.glb", "lightmap": "map_arena_light.webp" }
  }
}
```

`handBone` is the exact name of the right hand bone. Copy it from your model, because it can vary.

## Log

The form asks what each AI did, so write it down as it happens.

| File | Tool and model | Credits | Status |
|---|---|---|---|
| `assets-src/sheets/` (five characters) | Kevin fills in the tool and model | Kevin fills it in | Final. Drawn before 12:30 |
| `client/public/models/human.glb` | Placeholder: Quaternius Universal Base Characters (male) + Universal Animation Library, both CC0. Bound and cut to `idle`, `run`, `shoot` in Blender 5.3.1 with `assets-src/blender/assemble.py`, compressed with glTF-Transform. 1.82 m, 12.6k tris, 426 KB | 0 | Placeholder until the generated human replaces it |
| `map_arena.glb`, `map_arena_light.webp` | OpenAI Codex (GPT), Blender 5.2, Cycles Metal, glTF Transform and cwebp | 0 paid credits | 80,952 triangles. 4096 px, 96 samples, UV1. 2048 px upload for mobile |
| `gun.glb`, `gun_fp.glb`, `gun_gold.glb`, `gun_fp_gold.glb` | OpenAI Codex (GPT), Blender 5.2 and glTF Transform | 0 paid credits | 3,356 triangles per world model, 9,732 in first person |
| `client/src/look/` | OpenAI Codex (GPT), Three.js, GLSL and Web Audio | 0 paid credits | Self-reviewed in Chromium at 1920 by 1080 and 844 by 390, including the shared pilot dissolve and a 48-impact burst |

## Post-event loadout

These 4 models are by the credited Sketchfab artists and are shared under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The lobby comparison links to each original. The source GLBs in `assets-src/sketchfab/` are from the [Objaverse mirror](https://huggingface.co/datasets/allenai/objaverse). Each filename matches its runtime copy in `client/public/models/sketchfab/`.

| Model | Creator | File | Runtime bytes |
| --- | --- | --- | ---: |
| [ARX-160 Weapon](https://sketchfab.com/3d-models/arx-160-weapon-d0fdd93f90bb47eea8c98bbb2ae85d40) | o0ozexo0o | `arx160.glb` | 570392 |
| [SciFi Weapon No.2](https://sketchfab.com/3d-models/scifi-weapon-no2-c44822dbdbc84a0197b37107940bd4cf) | SixSong (formerly No.cccccc) | `scifi2.glb` | 968600 |
| [Sci-Fi Rifle](https://sketchfab.com/3d-models/sci-fi-rifle-a78881c37ceb4303814279c0807f2f0f) | Slayver | `scifi_rifle.glb` | 971024 |
| [Sci-Fi Blade](https://sketchfab.com/3d-models/sci-fi-blade-adee8ff6f569493ea27667f0f9f5c917) | KBLevasseur577 | `blade.glb` | 125476 |

Run `node assets-src/sketchfab/prepare.mjs` after `npm ci` to reproduce the runtime files. Codex used glTF Transform and Three.js to bake the transforms and align each model, then Sharp and Meshopt to compress textures and geometry. The blade uses an opaque emissive finish. Both knives use the existing gesture and gloves. Karambit is Killpot's existing `higgsfield/weapons/karambit.glb`.

## Plan B

Only for an emergency: if the pilot does not work at 15:00, Iñaki and Kevin decide whether to use free CC0 characters, already animated. They are in [REFERENCES.md](REFERENCES.md). The credits left go to the cover.
