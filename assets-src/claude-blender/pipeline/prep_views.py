# Prepara las 3 vistas de un personaje para pintar el modelo:
# - estira el color del personaje sobre el fondo blanco (sin bordes blancos al proyectar)
# - guarda la caja del personaje dentro de cada imagen (0..1) en un json
# Uso: python prep_views.py <carpeta_vistas> <nombre> <carpeta_salida>
import sys, json, os
import numpy as np
from PIL import Image
from scipy import ndimage

views_dir, name, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)
info = {}
for v in ("front", "side", "back"):
    rgb = np.asarray(Image.open(os.path.join(views_dir, f"{name}_{v}.png")).convert("RGB"))
    near_white = rgb.astype(np.int16).min(axis=2) > 235
    lab, _ = ndimage.label(near_white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = ndimage.binary_dilation(np.isin(lab, list(border)), iterations=2)
    fg = ~bg
    ys, xs = np.nonzero(fg)
    H, W = fg.shape
    # caja en coordenadas de textura (u a la derecha, v hacia arriba)
    info[v] = {"u0": xs.min() / W, "u1": (xs.max() + 1) / W, "v0": 1 - (ys.max() + 1) / H, "v1": 1 - ys.min() / H}
    idx = ndimage.distance_transform_edt(bg, return_distances=False, return_indices=True)
    filled = rgb[idx[0], idx[1]]
    Image.fromarray(filled).save(os.path.join(out_dir, f"{name}_{v}_fill.png"))
json.dump(info, open(os.path.join(out_dir, f"{name}_views.json"), "w"), indent=1)
print(json.dumps(info))
