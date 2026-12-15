#!/usr/bin/env bash
# Personaje de Hunyuan 3D (Higgsfield) -> listo para Killpot. Uso: make_hy.sh <nombre> <ruta.glb> [red|cyan|orange|purple|gold] [oscurecer 0-1]
cd "/c/Proyectos_NEW/Claude CODE/herramientas-3d"; H="C:/Proyectos_NEW/Claude CODE/herramientas-3d"; n=$1
mkdir -p hf/$n hf/final && cp "$2" hf/${n}_hy.glb
gltf/node_modules/.bin/gltf-transform copy hf/${n}_hy.glb hf/$n/$n.gltf >/dev/null 2>&1
.venv/Scripts/python.exe hf/grade_textures.py hf/$n $n ${3:-red} ${4:-0.82}
BL_WAIT=1500 blender/run.sh "$H/blender/build_character_pbr.py" "$H/hf/$n/${n}_g.gltf" "$H/hf" $n "$H/hf/final/$n.glb" 40000 | grep -E "cabeza|cortadas|OK|ERROR"
gltf/node_modules/.bin/gltf-transform optimize hf/final/$n.glb hf/final/${n}_opt.glb --compress meshopt --texture-compress webp --texture-size 2048 --simplify false --join false --flatten false --palette false 2>&1 | grep "→"
blender/run.sh "$H/blender/verify.py" "$H/hf/final/$n.glb" "$H/hf/final/check_$n" | grep -E "^(idle|run|shoot)"
BL_WAIT=600 blender/run.sh "$H/hf/eevee.py" "$H/hf/final/${n}_opt.glb" "$H/hf/final/${n}_opt_eevee.png" >/dev/null
