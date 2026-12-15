# Drydock art

Run from the repository root with Blender 5.1 or later, glTF Transform CLI 4.5.1 on PATH and cwebp. The GLBs here are uncompressed sources. Only client/public/models travels to the browser. Repeated static sections share one batch per paint so each face can receive independent light. The articulated exterior loaders, light halos, leaks and shot effects use runtime instances.

```sh
blender -b --factory-startup --python-exit-code 1 -P assets-src/blender/forge.py
python3 assets-src/blender/pack.py
cwebp -mt -m 5 -size 3450000 -pass 4 assets-src/blender/map_arena_light.png -o client/public/models/map_arena_light.webp
```

The default bake uses 4096 pixels and 96 samples. Prefix the Blender command with ATLAS=2048 SAMPLES=12 to preview the lighting. Use GUN_ONLY=1 to regenerate just the four Arc models. The bake PNG is a local intermediate. Do not mix a new mesh with an old bake. The compressor checks the second UV set, gameplay attachment nodes and geometry budgets. Load with GLTFLoader and MeshoptDecoder.

Run the game dev server and open /look.html. WASD moves, mouse aims, click fires, Shift runs and Space jumps. R reloads. F switches between walking and flying, Q and E change altitude, H hides counters, P switches quality, M toggles sound and G swaps the finish. V brings in the pilot from the shared manifest. Press V again to dissolve it. Number keys 1 through 8 return to spawns.

For repeatable captures use /look.html?clean&quality=mobile&view=11 at 844 by 390 or quality=high at 1920 by 1080. Views 1 through 8 use the shared spawn transforms. Views 9 through 13 cover the bridge, corridor, vault, hall and machinery. The counter sums world and view model passes. Test volume after a tap or key press.


## Verification

With the development server running on 5175 and the Playwright Chromium browser installed, run the following from the root. Pick a fresh directory outside the checkout for each run.

```sh
node assets-src/blender/check-look.mjs "$HOME/killpot-captures" http://localhost:5175
```

The check saves the shots and a JSON report of WebGL errors, frame intervals, resources, geometry and calls. It needs the shared pilot to test a skinned mesh. The scripted burst deliberately stacks 48 impacts in a line. The report measures a desktop GPU at both viewport sizes. Only a physical phone can establish phone performance.
