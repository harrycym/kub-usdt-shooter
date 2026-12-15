# Characters: Claude + Blender

The five characters made locally and for free, from Kevin's concept sheets (`assets-src/sheets/`):

1. **Hunyuan3D-2mini** on an RTX 5080 turns the sheet views into a mesh (`models/*_shape.glb`).
2. **Blender 5.3.1**, driven by Claude Code with the scripts in `pipeline/`, textures it from the views,
   binds it to the Quaternius universal rig and its CC0 animations (idle, run, shoot), cleans and compresses it
   (`models/*_src.glb` is the source before compression).
3. The game files are in `client/public/models/claude-blender/`, listed in `client/public/models/manifest.json`.

This folder keeps this version apart so another version (for example made with Higgsfield) can sit next to it
and be swapped in the manifest.
