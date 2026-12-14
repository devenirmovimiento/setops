#!/bin/sh
# Deja en la salida standalone de Next (<dir>/node_modules) los binarios de sharp de la
# arquitectura de destino (amd64 o arm64, Alpine/musl), y quita los demás. La compilación
# corre en la arquitectura de la máquina que construye (Dockerfile, `$BUILDPLATFORM`), así que
# npm instaló los suyos; sharp es lo único nativo que lleva la imagen.
#
#   sh docker/nativos.sh /app/.next/standalone arm64
set -eu

dir="$1"
case "${2:-}" in
  amd64) cpu=x64 ;;
  arm64) cpu=arm64 ;;
  *) echo "nativos.sh: arquitectura no admitida: «${2:-}» (amd64 o arm64)" >&2; exit 1 ;;
esac

img="$dir/node_modules/@img"
[ -d "$dir/node_modules/sharp" ] || { echo "nativos.sh: no hay sharp en $dir/node_modules" >&2; exit 1; }

# El mismo sharp, instalado aparte para la plataforma de destino: npm elige así sus binarios
# (dependencias opcionales) con --os, --cpu y --libc, como explica la documentación de sharp.
v_sharp="$(node -p 'require(process.argv[1]).version' "$PWD/node_modules/sharp/package.json")"
binario="@img/sharp-linuxmusl-$cpu"
libvips="@img/sharp-libvips-linuxmusl-$cpu"

temporal="$(mktemp -d)"
(
  cd "$temporal"
  echo '{"private":true}' >package.json
  npm install --no-save --no-package-lock --no-audit --no-fund --ignore-scripts \
    --os=linux --cpu="$cpu" --libc=musl "sharp@$v_sharp" >/dev/null
)
for p in "$binario" "$libvips"; do
  [ -d "$temporal/node_modules/$p" ] || { echo "nativos.sh: npm no ha bajado $p" >&2; exit 1; }
done

# Fuera los de cualquier otra plataforma (y los de glibc, que en Alpine no cargan); se queda
# el de WebAssembly, el respaldo de sharp.
for p in "$img"/sharp-*; do
  case "$(basename "$p")" in
    sharp-wasm32) ;;
    *) rm -rf "$p" ;;
  esac
done
cp -R "$temporal/node_modules/@img/." "$img/"
rm -rf "$temporal"
echo "[setops] sharp $v_sharp para linux/$2 (musl): $(ls "$img" | tr '\n' ' ')"
