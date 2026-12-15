# Weapons: Higgsfield + Blender

`rifle_c` ("Lancer"): white-and-graphite sci-fi rifle from `rifle_c_view.png`.

1. Higgsfield, Hunyuan 3D v3.1 Image to 3D (PBR on, 500k faces) from one view, run in the Blender add-on.
2. `pipeline/grade_weapon.py`: bone-white satin panels, cool graphite metal for the dark parts, red ring accent with a soft emissive glow.
3. `pipeline/weapon_fit.py` (Blender 5.3): puts it in the same frame as `gun.glb` (grip at the origin, barrel along +Z, Y up, 0.80 m long), reduced to 30k triangles.
4. `gltf-transform optimize` (meshopt + WebP 1024): 508 KB.

Game file: `client/public/models/higgsfield/weapons/rifle_c.glb`, listed in `manifest.json` under `weapons.rifle_c`.
It is a third-person model; `firstPerson` points to the same file until a first-person version with arms exists.
`rifle_a_side.png` and `rifle_b_side.png` are two more concepts, not modelled yet.
