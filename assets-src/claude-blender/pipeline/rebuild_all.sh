#!/usr/bin/env bash
# Rehace en Blender los personajes cuyas formas ya existen (sin GPU), comprime y saca fotos de control.
cd "/c/Proyectos_NEW/Claude CODE/herramientas-3d"
H="C:/Proyectos_NEW/Claude CODE/herramientas-3d"
unset KP_DEBUG
for n in "$@"; do
  echo "=== $n $(date +%H:%M:%S)"
  [ -f "gen/${n}_views.json" ] || .venv/Scripts/python.exe prep_views.py "../killpot-characters/assets-src/views" "$n" gen >/dev/null
  BL_WAIT=600 blender/run.sh "$H/blender/build_character.py" "$H/gen/${n}_shape.glb" "$H/gen" "$n" "$H/gen/${n}.glb" | grep -E "centrado|hombro|girado|no eran|cortadas|OK|ERROR" | cut -c1-60
  gltf/node_modules/.bin/gltf-transform optimize "gen/${n}.glb" "gen/${n}_opt.glb" --compress meshopt --texture-compress webp --texture-size 1024 --simplify false --join false --flatten false --palette false 2>&1 | grep "→"
  blender/run.sh "$H/blender/probe.py" "$H/gen/${n}.glb" >/dev/null
  blender/run.sh "$H/blender/verify.py" "$H/gen/${n}.glb" "$H/gen/check_${n}" | grep -E "^(idle|run|shoot)"
  .venv/Scripts/python.exe -c "
from PIL import Image
n='$n'
ims=[Image.open(f'gen/{n}_{c}.png') for c in ('restF','idleF','idleS')]+[Image.open(f'gen/check_{n}_{c}.png').resize((346,500)) for c in ('run','shoot')]
out=Image.new('RGB',(1500+692,500)); x=0
for i in ims: out.paste(i,(x,0)); x+=i.width
out.save(f'gen/{n}_probe_all.png')"
done
echo "=== FIN $(date +%H:%M:%S)"
