# Drydock art

## Rebuild the textured arena

Run from the repository root with the project dependencies, Playwright Chromium, Blender 5.2 and cwebp. The checked-in `assets-src/blender/map_arena.glb` is the uncompressed geometry with the original light UVs. `forge.py` builds that base. Running just `pack.py` would replace the textured runtime map with the unpainted base.

`drydock/materials.mjs` draws the four texture sources in Chromium. `drydock/drydock.mjs` adds the paint coordinates, tangents and embedded maps while checking geometry. `drydock/relight.py` bakes the fixtures onto the original UV1 charts. Build into an empty folder so both runtime files stay intact until review.

```sh
OUT="$(mktemp -d)"
SRC=assets-src/blender
node_modules/.bin/gltf-transform optimize "$SRC/map_arena.glb" "$OUT/base.glb" \
  --compress meshopt --simplify false --join false --flatten false \
  --palette false --prune-attributes false --prune false
node "$SRC/drydock/drydock.mjs" "$OUT/base.glb" "$OUT/map_arena.glb"
node_modules/.bin/gltf-transform validate "$OUT/map_arena.glb"
SAMPLES=96 blender -b --factory-startup --python-exit-code 1 \
  -P "$SRC/drydock/relight.py" -- "$SRC/map_arena.glb" "$OUT/light.png"
cwebp -quiet -mt -m 6 -size 2750000 -pass 6 "$OUT/light.png" -o "$OUT/map_arena_light.webp"
```

Review the two outputs together before replacing `client/public/models/map_arena.glb` and `client/public/models/map_arena_light.webp`. The checked-in pair matches the live Drydock build from 15 December 2026. Rasterized lettering and GPU light bakes can vary between runs. Keep the intermediate GLB and PNG out of the client.

## Preview

Run the game dev server and open /look.html. WASD moves, mouse aims, click fires, Shift runs and Space jumps. R reloads. F switches between walking and flying, Q and E change altitude, H hides counters, P switches quality, M toggles sound and G swaps the finish. V brings in the pilot from the shared manifest. Press V again to dissolve it. Number keys 1 through 8 return to spawns.

For repeatable captures use /look.html?clean&quality=mobile&view=11 at 844 by 390 or quality=high at 1920 by 1080. Views 1 through 8 use the shared spawn transforms. Views 9 through 13 cover the bridge, corridor, vault, hall and machinery. The counter sums world and view model passes. Test volume after a tap or key press.


## Verification

With the development server running on 5175 and the Playwright Chromium browser installed, run the following from the root. Pick a fresh directory outside the checkout for each run.

```sh
node assets-src/blender/check-look.mjs "$HOME/killpot-captures" http://localhost:5175
```

The check saves the shots and a JSON report of WebGL errors, frame intervals, resources, geometry and calls. It needs the shared pilot to test a skinned mesh. The scripted burst deliberately stacks 48 impacts in a line. The report measures a desktop GPU at both viewport sizes. Only a physical phone can establish phone performance.
