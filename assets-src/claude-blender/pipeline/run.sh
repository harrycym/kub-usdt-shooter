#!/usr/bin/env bash
# Corre un script de Blender sin ventana y espera a que escriba su marca de fin.
# Uso: run.sh script.py [args...]   (el script debe escribir el archivo $BL_DONE al terminar)
export KP_DEBUG="${KP_DEBUG:-}"
export BL_DONE="$(mktemp -u)_done.txt"
"$LOCALAPPDATA/Microsoft/WindowsApps/blender-launcher.exe" -b --factory-startup --python "$1" -- "$BL_DONE" "${@:2}" >/dev/null 2>&1
for i in $(seq 1 ${BL_WAIT:-300}); do [ -f "$BL_DONE" ] && { cat "$BL_DONE"; rm -f "$BL_DONE"; exit 0; }; sleep 1; done
echo "TIMEOUT"; exit 1
