#!/usr/bin/env bash
# Genera la imagen completa del firmware para flashear una placa desde cero: cargador,
# tabla de particiones, boot_app0 y aplicación en un solo archivo que se escribe en 0x0.
#
#   tools/imagen-completa.sh [salida.bin]      (desde firmware/)
#
# Compila con `pio run -e esp32dev` y toma los desplazamientos y las rutas de lo que
# dice PlatformIO (`pio project metadata`), no de una lista escrita aquí; la combina
# con el `esptool merge-bin` de PlatformIO. Sin salida escribe
# .pio/build/esp32dev/firmware-completo.bin. La usa scripts/publicar.sh.
#
# Ojo: la imagen rellena con 0xFF los huecos entre piezas, también la NVS (0x9000):
# flashearla borra la WiFi, el nombre y las consignas guardadas. Ver firmware/README.md.
set -euo pipefail

ENTORNO=esp32dev
# Los mismos parámetros de flash con los que PlatformIO sube a la placa (esp32dev).
CHIP=esp32
MODO_FLASH=dio
FRECUENCIA_FLASH=40m
TAMANO_FLASH=4MB

if [ $# -gt 1 ]; then
  echo "Uso: $0 [salida.bin]" >&2
  exit 2
fi

directorio="$(cd "$(dirname "$0")/.." && pwd)"
salida="${1:-$directorio/.pio/build/$ENTORNO/firmware-completo.bin}"

command -v pio >/dev/null || { echo "Falta PlatformIO (pio): https://docs.platformio.org/en/latest/core/installation/" >&2; exit 1; }

cd "$directorio"
echo "Compilando ($ENTORNO)..."
pio run -e "$ENTORNO" --silent

# «desplazamiento ruta» por línea: las imágenes extra (cargador, particiones,
# boot_app0) y la aplicación.
metadatos="$(pio project metadata -e "$ENTORNO" --json-output)"
leer_piezas() {
  local programa='
import json, os, sys
d = json.load(sys.stdin)[sys.argv[1]]
extra = d["extra"]
for img in extra["flash_images"]:
    print(img["offset"], img["path"])
print(extra["application_offset"], os.path.splitext(d["prog_path"])[0] + ".bin")
'
  if command -v python3 >/dev/null; then
    python3 -c "$programa" "$ENTORNO"
  elif command -v node >/dev/null; then
    node -e '
let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => {
  const d = JSON.parse(t)[process.argv[1]];
  for (const i of d.extra.flash_images) console.log(i.offset, i.path);
  console.log(d.extra.application_offset, d.prog_path.replace(/\.elf$/, ".bin"));
});' "$ENTORNO"
  else
    echo "Falta python3 o node para leer los metadatos de PlatformIO" >&2
    return 1
  fi
}
piezas="$(leer_piezas <<<"$metadatos")"

argumentos=()
echo "Piezas:"
while read -r desplazamiento ruta; do
  [ -r "$ruta" ] || { echo "No se puede leer $ruta" >&2; exit 1; }
  printf '  %-8s %s (%s bytes)\n' "$desplazamiento" "$(basename "$ruta")" "$(wc -c <"$ruta" | tr -d ' ')"
  argumentos+=("$desplazamiento" "$ruta")
done <<<"$piezas"

mkdir -p "$(dirname "$salida")"
pio pkg exec -p platformio/tool-esptool -- esptool --chip "$CHIP" merge-bin \
  --flash-mode "$MODO_FLASH" --flash-freq "$FRECUENCIA_FLASH" --flash-size "$TAMANO_FLASH" \
  -o "$salida" "${argumentos[@]}"
echo "Imagen completa: $salida ($(wc -c <"$salida" | tr -d ' ') bytes, se escribe en 0x0)"
