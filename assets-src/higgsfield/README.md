# Characters: Higgsfield + Blender (second version)

Higher-quality versions of Kevin's characters, made from the new concept views in `views/`.

1. **Higgsfield, Hunyuan 3D v3.1 Image to 3D** (PBR on, 500k faces) from three views in this order: front, back, left
   (`*_left.png` is the side view mirrored). Run from the Higgsfield add-on inside Blender.
2. `pipeline/grade_textures.py` darkens the armour to match the sheet and builds an emissive map from the red lights.
3. `pipeline/build_character_pbr.py` (Blender 5.3) keeps the PBR maps, welds UV seams, reduces to ~40k triangles,
   binds the mesh to the same Quaternius CC0 rig as the other characters (`hand_r`, clips `idle`, `run`, `shoot`),
   and keeps the whole head rigid so the face never stretches.
4. `gltf-transform optimize` (meshopt + WebP, 2048 textures). `pipeline/make_hy.sh <name> <file.glb>` runs it all.

Game file: `client/public/models/higgsfield/<name>.glb`, listed in `client/public/models/manifest.json`.
The first version (free, local) stays in `client/public/models/claude-blender/`; swapping is one line in the manifest.

| Character | Status | Triangles | Size |
|---|---|---|---|
| human | in the game | 39k | 1.43 MB |
| robot | in the game (relief and metal maps generated from colour: Hunyuan returned colour only) | 39k | 2.02 MB |
| fox | in the game (orange glowing goggles and chest light) | 39k | 1.55 MB |
| alien | in the game (purple glowing chest, eyes and armour accents) | 39k | 1.26 MB |
| valkyrie | in the game (darkened more: Hunyuan returned it pale; small gold accents glow) | 39k | 1.29 MB |
