# Imagen de frente (fondo blanco) -> malla 3D con Hunyuan3D-2mini, todo local en la GPU.
# Uso: python gen_shape.py <vista_frente.png> <salida.glb> [semilla] [caras]
import sys, time, os
import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "Hunyuan3D-2"))
import torch
from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline
from hy3dgen.shapegen.postprocessors import FloaterRemover, DegenerateFaceRemover, FaceReducer

src, out = sys.argv[1], sys.argv[2]
seed = int(sys.argv[3]) if len(sys.argv) > 3 else 1234
faces = int(sys.argv[4]) if len(sys.argv) > 4 else 40000
HERE = os.path.dirname(os.path.abspath(__file__))
DIT = os.path.join(HERE, "descargas", "hy", "hunyuan3d-dit-v2-mini")


def white_to_alpha(path):
    """Fondo blanco unido al borde -> transparente. El blanco dentro del personaje se queda."""
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(np.int16)
    near_white = (rgb.min(axis=2) > 235)
    lab, _ = ndimage.label(near_white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    bg = ndimage.binary_opening(bg, iterations=1)
    alpha = np.where(bg, 0, 255).astype(np.uint8)
    rgba = np.dstack([rgb.astype(np.uint8), alpha])
    return Image.fromarray(rgba, "RGBA")


t0 = time.time()
img = white_to_alpha(src)
img.save(out.replace(".glb", "_alpha.png"))
pipe = Hunyuan3DDiTFlowMatchingPipeline.from_single_file(
    os.path.join(DIT, "model.fp16.safetensors"), os.path.join(DIT, "config.yaml"),
    use_safetensors=True, device="cuda", dtype=torch.float16)
print(f"modelo cargado {time.time()-t0:.0f}s", flush=True)
mesh = pipe(image=img, num_inference_steps=30, octree_resolution=380, num_chunks=20000,
            generator=torch.manual_seed(seed), output_type="trimesh")[0]
print(f"malla {len(mesh.faces)} caras {time.time()-t0:.0f}s", flush=True)
mesh = FloaterRemover()(mesh)
mesh = DegenerateFaceRemover()(mesh)
mesh = FaceReducer()(mesh, max_facenum=faces)
mesh.export(out)
print(f"OK {out} caras={len(mesh.faces)} total {time.time()-t0:.0f}s", flush=True)
