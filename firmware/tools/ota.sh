#!/usr/bin/env bash
# Actualiza el firmware de una estación por WiFi (POST /api/ota, ver docs/api.md).
#
#   SETOPS_OTA_CLAVE=... tools/ota.sh <ip-o-nombre> [firmware.bin]
#
# Sin firmware.bin compila el proyecto y sube .pio/build/esp32dev/firmware.bin.
# La contraseña se lee de la variable de entorno SETOPS_OTA_CLAVE; si no está y hay
# terminal, se pide sin mostrarla. No se escribe en disco ni se pasa como argumento
# de ningún programa (curl la recibe por la entrada estándar).
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "Uso: SETOPS_OTA_CLAVE=... $0 <ip-o-nombre> [firmware.bin]" >&2
  echo "Ejemplo: $0 setops-caja1.local" >&2
  exit 2
fi

estacion="${1#http://}"
estacion="${estacion%%/*}"
base="http://$estacion"
directorio="$(cd "$(dirname "$0")/.." && pwd)"

command -v curl >/dev/null || { echo "Falta curl" >&2; exit 1; }

if [ $# -eq 2 ]; then
  firmware="$2"
else
  command -v pio >/dev/null || { echo "Falta PlatformIO (pio) para compilar" >&2; exit 1; }
  echo "Compilando..."
  (cd "$directorio" && pio run -e esp32dev --silent)
  firmware="$directorio/.pio/build/esp32dev/firmware.bin"
fi
[ -r "$firmware" ] || { echo "No se puede leer $firmware" >&2; exit 1; }

if command -v md5sum >/dev/null; then
  md5="$(md5sum "$firmware" | cut -d' ' -f1)"
else
  md5="$(md5 -q "$firmware")"  # macOS
fi
bytes="$(wc -c <"$firmware" | tr -d ' ')"

# Comprobación previa: que la estación responde y tiene el OTA habilitado.
if ! antes="$(curl -sS --fail --max-time 10 "$base/api/info")"; then
  echo "La estación $estacion no responde en $base/api/info" >&2
  exit 1
fi
echo "Estación: $antes"
case "$antes" in
  *'"habilitado":true'*) ;;
  *'"habilitado":false'*)
    echo "Esta estación no tiene contraseña de actualización: fíjala en el portal" >&2
    echo "de configuración (botón BOOT 3 s). Ver firmware/README.md." >&2
    exit 1 ;;
  *)
    echo "El firmware de esta estación no admite actualización por WiFi (anterior a" >&2
    echo "la 0.3.0): hay que flashearla una vez por USB. Ver firmware/README.md." >&2
    exit 1 ;;
esac

clave="${SETOPS_OTA_CLAVE:-}"
if [ -z "$clave" ]; then
  if [ -t 0 ]; then
    read -rs -p "Contraseña de actualización: " clave
    echo
  else
    echo "Falta la contraseña: define SETOPS_OTA_CLAVE" >&2
    exit 1
  fi
fi

echo "Subiendo $firmware ($bytes bytes, MD5 $md5) a $estacion..."
# «Expect: 100-continue» hace que curl espere antes de mandar el cuerpo: si la
# estación rechaza la petición (contraseña, tamaño...), contesta sin recibirlo.
# printf es interno del shell: la contraseña no aparece en la lista de procesos.
if ! respuesta="$(printf 'Authorization: Bearer %s\n' "$clave" |
  curl -sS --fail-with-body --max-time 240 --expect100-timeout 3 \
    -X POST "$base/api/ota" \
    -H @- \
    -H 'Expect: 100-continue' \
    -H 'Content-Type: application/octet-stream' \
    -H "X-MD5: $md5" \
    --data-binary "@$firmware")"; then
  echo "La estación ha rechazado la actualización o la subida se ha cortado:" >&2
  echo "$respuesta" >&2
  echo "Sigue funcionando con el firmware anterior." >&2
  exit 1
fi
unset clave
echo "Recibido: $respuesta"

echo "Esperando a que la estación reinicie..."
sleep 5
for _ in $(seq 1 30); do
  if despues="$(curl -sS --fail --max-time 3 "$base/api/info" 2>/dev/null)"; then
    echo "Estación: $despues"
    echo "Hecho. El firmware nuevo queda a prueba 60 s (\"confirmado\":false); si se"
    echo "reinicia antes de confirmarse, la estación vuelve sola al anterior."
    exit 0
  fi
  sleep 2
done
echo "La estación no ha vuelto a responder en un minuto. Si el firmware nuevo no" >&2
echo "arranca, vuelve sola al anterior; compruébalo con: curl $base/api/info" >&2
exit 1
