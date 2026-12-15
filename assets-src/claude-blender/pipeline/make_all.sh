#!/usr/bin/env bash
# Hace cada personaje de punta a punta: forma (GPU) -> vistas -> Blender -> comprimido -> fotos de control
cd "/c/Proyectos_NEW/Claude CODE/herramientas-3d"
H="C:/Proyectos_NEW/Claude CODE/herramientas-3d"
V="../killpot-characters/assets-src/views"
export HF_HUB_OFFLINE=1
for n in "$@"; do
  echo "=== $n $(date +%H:%M:%S)"
  .venv/Scripts/python.exe gen_shape.py "$V/${n}_front.png" "gen/${n}_shape.glb" 1234 2>&1 | grep -E "^OK|Error|error" | tail -2
  .venv/Scripts/python.exe prep_views.py "$V" "$n" gen >/dev/null
  BL_WAIT=600 blender/run.sh "$H/blender/build_character.py" "$H/gen/${n}_shape.glb" "$H/gen" "$n" "$H/gen/${n}.glb" | grep -E "brazo|pesos|cortadas|OK|ERROR" 
  gltf/node_modules/.bin/gltf-transform optimize "gen/${n}.glb" "gen/${n}_opt.glb" --compress meshopt --texture-compress webp --texture-size 1024 --simplify false --join false --flatten false --palette false 2>&1 | grep "→"
  blender/run.sh "$H/blender/look.py" "$H/gen/${n}_shape.glb" "$H/gen/${n}_shape.png" >/dev/null
  blender/run.sh "$H/blender/probe.py" "$H/gen/${n}.glb" >/dev/null
  blender/run.sh "$H/blender/verify.py" "$H/gen/${n}.glb" "$H/gen/check_${n}" | grep -E "idle|run|shoot"
done
echo "=== FIN $(date +%H:%M:%S)"
