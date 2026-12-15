# Assets brief

Kevin makes everything players see: the characters and the cover with Higgsfield and Blender, and the map, weapon, light, effects and sound with GPT-6.3 Astra. The game does not wait for them: while one is missing, a grey dummy of the same size appears.

**Nothing is generated before 12:30.**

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
higgsfield generate cost image_to_3d --image human.png --should_texture true --enable_rigging true --enable_animation true
```

5. Decide the style and close the list below.

Keep a third of the credits to repeat what goes wrong.

## One style for everything

Every reference image carries the same style sentence. That is what makes it look like a single game. Proposal to get close to [The Forge Arena](GAMES.md), Kevin decides:

```text
sci-fi arena shooter character in full hard-surface armor, clean chunky panels, matte light grey and dark grey metal, one glowing accent color on visor and chest, strong silhouette, full body, arms away from the body, A-pose, front view, plain white background, empty hands
```

Warframe, Valorant and Fortnite are references for finish. Their names and characters are not used in the prompts.

## List, in order

**GPT-6.3 Astra makes 2, 3, 4 and 7** with Blender scripts ([its prompt](prompts/3-look-build.md)). **Higgsfield makes 1, 5 and 6**, and then 8 and 9 ([its prompt](prompts/6-characters.md)). The limits in this table apply to both.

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
| 9 | `valkyrie.glb` | Valkyrie. No loose wings and no cape: they break the skeleton | 15,000 | Yes |
| 10 | `melee.glb` | Melee weapon | 1,000 to 5,000 | No |

**With the first seven there is a game.** From 8 on, only if there is time left.

- **The map and the weapon use no credits.** Higgsfield credits go to characters and cover.
- **Only if the map fails and both agree:** the [Modular Sci-Fi Megakit](https://quaternius.com/packs/modularscifimegakit.html), 190 free pieces with a CC0 license.
- Number 2 is seen from behind and from very close, so the back is the part that needs care.

Sound is generated with code in the browser, with no files. Astra does it.

## How to generate a character

1. **Reference image** with the style sentence. A single figure, full body, empty hands, arms away from the body. What the image does not show does not exist in the model.
2. **Image to 3D**, with texture, skeleton and animation:

```bash
higgsfield preset list animation-action --query idle --json

higgsfield generate create image_to_3d --image human.png \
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
| | | | |

## Plan B

Only for an emergency: if the pilot does not work at 15:00, Iñaki and Kevin decide whether to use free CC0 characters, already animated. They are in [REFERENCES.md](REFERENCES.md). The credits left go to the cover.
