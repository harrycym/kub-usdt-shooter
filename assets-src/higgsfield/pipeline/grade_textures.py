# Prepara las texturas de un personaje de Hunyuan ya separado con `gltf-transform copy in.glb dir/name.gltf`:
# oscurece el color (metal gastado), crea el mapa de luces que brillan y, si Higgsfield no trajo relieve
# ni metal/rugosidad, los genera a partir del color. Uso: python grade_textures.py <dir> <name> [red|cyan|orange|purple|gold] [dark]
import sys, os, json, numpy as np
from PIL import Image
from scipy import ndimage
d, name = sys.argv[1], sys.argv[2]
glowc = sys.argv[3] if len(sys.argv) > 3 else "red"
darkf = float(sys.argv[4]) if len(sys.argv) > 4 else 0.82
S = 2048
j = json.load(open(f"{d}/{name}.gltf"))
m = j["materials"][0]; pbr = m.setdefault("pbrMetallicRoughness", {})
uri = lambda ti: j["images"][j["textures"][ti]["source"]]["uri"]
base = uri(pbr["baseColorTexture"]["index"])
a = np.asarray(Image.open(f"{d}/{base}").convert("RGB").resize((S, S), Image.LANCZOS)).astype(np.float32) / 255
r, g, b = a[..., 0], a[..., 1], a[..., 2]
if glowc == "red":
    glow = (r > 0.70) & (r - g > 0.30) & (r - b > 0.30); ecol = (1.0, 0.18, 0.08)
elif glowc == "purple":
    glow = (b > 0.62) & (r > 0.42) & (g < 0.45) & (b - g > 0.30) & (r - g > 0.12); ecol = (0.72, 0.30, 1.0)
elif glowc == "gold":
    glow = (r > 0.62) & (g > 0.42) & (b < 0.38) & (r - b > 0.32) & (g - b > 0.15); ecol = (1.0, 0.62, 0.18)
elif glowc == "orange":
    glow = (r > 0.92) & (g > 0.45) & (g < 0.85) & (b < 0.40) & (r - b > 0.55); ecol = (1.0, 0.55, 0.12)
else:
    glow = (g > 0.62) & (b > 0.62) & (g - r > 0.22) & (b - r > 0.22); ecol = (0.25, 0.95, 1.0)
glow = ndimage.binary_opening(glow, iterations=1)
lab, n = ndimage.label(glow); sizes = ndimage.sum(glow, lab, range(1, n + 1))
keep = np.isin(lab, 1 + np.nonzero(sizes >= 20)[0])
soft = ndimage.gaussian_filter(keep.astype(np.float32), 1.2)
em = np.ones_like(a) * np.array(ecol, np.float32)
Image.fromarray((em * np.clip(soft * 1.6, 0, 1)[..., None] * 255).astype(np.uint8)).save(f"{d}/emissive.png")
lum = a.mean(-1, keepdims=True)
dark = np.clip(lum + (a - lum) * 1.10, 0, 1) ** 1.35 * darkf
Image.fromarray((np.clip(np.where(keep[..., None], a, dark), 0, 1) * 255).astype(np.uint8)).save(f"{d}/baseColor_g.png")
imgs = j["images"]; texs = j["textures"]
samp = {"sampler": texs[0]["sampler"]} if "sampler" in texs[0] else {}
def add_tex(fn):
    imgs.append({"uri": fn, "mimeType": "image/png"}); texs.append({"source": len(imgs) - 1, **samp}); return len(texs) - 1
for im in imgs:
    if im["uri"] == base: im["uri"] = "baseColor_g.png"
made = []
if "normalTexture" in m:
    f = uri(m["normalTexture"]["index"]); Image.open(f"{d}/{f}").resize((S, S), Image.LANCZOS).save(f"{d}/normal_s.png")
    for im in imgs:
        if im["uri"] == f: im["uri"] = "normal_s.png"
else:
    h = ndimage.gaussian_filter(lum[..., 0], 1.0)
    gx = ndimage.sobel(h, 1); gy = ndimage.sobel(h, 0); k = 2.5
    nn = np.dstack([-gx * k, gy * k, np.ones_like(h)]); nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    Image.fromarray(((nn * 0.5 + 0.5) * 255).astype(np.uint8)).save(f"{d}/normal_s.png")
    m["normalTexture"] = {"index": add_tex("normal_s.png"), "scale": 0.8}; made.append("relieve")
if "metallicRoughnessTexture" in pbr:
    f = uri(pbr["metallicRoughnessTexture"]["index"]); Image.open(f"{d}/{f}").resize((S, S), Image.LANCZOS).save(f"{d}/metallicRoughness_s.png")
    for im in imgs:
        if im["uri"] == f: im["uri"] = "metallicRoughness_s.png"
else:
    sat = a.max(-1) - a.min(-1); L = lum[..., 0]
    paint = np.clip((sat - 0.12) / 0.2, 0, 1)            # pintura amarilla = menos metal
    metal = np.clip(0.85 - 0.6 * paint - np.clip((0.18 - L) / 0.18, 0, 1) * 0.4, 0.05, 0.9)
    rough = np.clip(0.38 + 0.35 * paint + (0.5 - L) * 0.25, 0.25, 0.9)
    mr = np.dstack([np.zeros_like(L), rough, metal])
    Image.fromarray((mr * 255).astype(np.uint8)).save(f"{d}/metallicRoughness_s.png")
    pbr["metallicRoughnessTexture"] = {"index": add_tex("metallicRoughness_s.png")}; pbr["metallicFactor"] = 1.0; pbr["roughnessFactor"] = 1.0
    made.append("metal/rugosidad")
m["emissiveTexture"] = {"index": add_tex("emissive.png")}; m["emissiveFactor"] = [1, 1, 1]
m.setdefault("extensions", {})["KHR_materials_emissive_strength"] = {"emissiveStrength": 4.0}
eu = j.setdefault("extensionsUsed", [])
if "KHR_materials_emissive_strength" not in eu: eu.append("KHR_materials_emissive_strength")
json.dump(j, open(f"{d}/{name}_g.gltf", "w"))
print("zonas que brillan:", int((sizes >= 20).sum()), "| mapas generados:", made or "ninguno")
