# Oscurece el color (gunmetal gastado) y crea el mapa emisivo de las luces rojas de un GLB de Hunyuan ya separado
# con `gltf-transform copy in.glb dir/name.gltf`. Uso: python grade_textures.py <dir> <name>
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
d, name = sys.argv[1], sys.argv[2]; S = 2048
a = np.asarray(Image.open(f"{d}/baseColor_1.png").convert("RGB").resize((S, S), Image.LANCZOS)).astype(np.float32) / 255
r, g, b = a[..., 0], a[..., 1], a[..., 2]
glow = ndimage.binary_opening((r > 0.70) & (r - g > 0.30) & (r - b > 0.30), iterations=1)
lab, n = ndimage.label(glow); sizes = ndimage.sum(glow, lab, range(1, n + 1))
keep = np.isin(lab, 1 + np.nonzero(sizes >= 20)[0])
soft = ndimage.gaussian_filter(keep.astype(np.float32), 1.2)
em = np.zeros_like(a); em[..., 0] = 1.0; em[..., 1] = 0.18; em[..., 2] = 0.08
Image.fromarray((em * np.clip(soft * 1.6, 0, 1)[..., None] * 255).astype(np.uint8)).save(f"{d}/emissive.png")
lum = a.mean(-1, keepdims=True)
dark = np.clip(lum + (a - lum) * 1.10, 0, 1) ** 1.35 * 0.82
Image.fromarray((np.clip(np.where(keep[..., None], a, dark), 0, 1) * 255).astype(np.uint8)).save(f"{d}/baseColor_g.png")
for f in ("normal_1.png", "metallicRoughness_1.png"):
    Image.open(f"{d}/{f}").resize((S, S), Image.LANCZOS).save(f"{d}/{f.replace('_1', '_s')}")
j = json.load(open(f"{d}/{name}.gltf"))
ren = {"baseColor_1.png": "baseColor_g.png", "normal_1.png": "normal_s.png", "metallicRoughness_1.png": "metallicRoughness_s.png"}
for im in j["images"]: im["uri"] = ren.get(im["uri"], im["uri"])
j["images"].append({"uri": "emissive.png", "mimeType": "image/png"})
t = {"source": len(j["images"]) - 1}
if "sampler" in j["textures"][0]: t["sampler"] = j["textures"][0]["sampler"]
j["textures"].append(t)
m = j["materials"][0]; m["emissiveTexture"] = {"index": len(j["textures"]) - 1}; m["emissiveFactor"] = [1, 1, 1]
m.setdefault("extensions", {})["KHR_materials_emissive_strength"] = {"emissiveStrength": 4.0}
j.setdefault("extensionsUsed", []).append("KHR_materials_emissive_strength")
json.dump(j, open(f"{d}/{name}_g.gltf", "w"))
print("zonas que brillan:", int((sizes >= 20).sum()))
