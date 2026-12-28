#!/bin/sh
# Deja en <dir> el ffmpeg de Alpine de la arquitectura de destino (amd64 o arm64), con todas sus
# bibliotecas y su propio cargador: hace los timelapses (src/lib/timelapse.ts). Las imágenes
# finales no ejecutan nada al construirse (Dockerfile), así que no pueden instalarlo con apk:
# aquí se baja con `--arch` desde la máquina que construye y ellas solo lo copian.
#
#   sh docker/ffmpeg.sh /ffmpeg arm64      → /ffmpeg/opt/ffmpeg/… y /ffmpeg/usr/local/bin/ffmpeg
set -eu

dir="${1:?falta la carpeta de destino}"
case "${2:-}" in
  amd64) arch=x86_64 ;;
  arm64) arch=aarch64 ;;
  *) echo "ffmpeg.sh: arquitectura no admitida: «${2:-}» (amd64 o arm64)" >&2; exit 1 ;;
esac

raiz="$dir/opt/ffmpeg"
mkdir -p "$raiz/etc/apk/keys" "$dir/usr/local/bin"
cp /etc/apk/repositories "$raiz/etc/apk/"
cp /usr/share/apk/keys/"$arch"/* "$raiz/etc/apk/keys/"
# Sin scripts: son de la otra arquitectura y aquí no hacen falta.
apk add --quiet --root "$raiz" --arch "$arch" --initdb --no-cache --no-scripts ffmpeg
[ -x "$raiz/usr/bin/ffmpeg" ] || { echo "ffmpeg.sh: apk no ha dejado ffmpeg" >&2; exit 1; }

# Qué lleva y de dónde sale su código: ffmpeg y x264 son GPL.
{
  echo "FFmpeg y las bibliotecas que usa, sin modificar, de los paquetes de Alpine Linux."
  echo "Van aparte de la web, que los ejecuta como un programa externo para hacer los timelapses."
  echo "FFmpeg (con x264 y x265) se distribuye con la licencia GPL versión 2 o posterior; cada"
  echo "biblioteca, con la suya. Código fuente y licencias: https://pkgs.alpinelinux.org/packages y"
  echo "https://gitlab.alpinelinux.org/alpine/aports (los originales, en https://distfiles.alpinelinux.org)."
  echo
  echo "Paquetes, con su versión y su licencia:"
  for lista in "$raiz/lib/apk/db/installed" "$raiz/usr/lib/apk/db/installed"; do
    [ ! -f "$lista" ] || awk -F: '
      /^P:/ { p = substr($0, 3) } /^V:/ { v = substr($0, 3) } /^L:/ { l = substr($0, 3) }
      /^$/ { if (p) print "- " p " " v " (" l ")"; p = "" }' "$lista"
  done | sort -u
} >"$raiz/AVISOS.txt"
grep -q '^- ffmpeg ' "$raiz/AVISOS.txt" || { echo "ffmpeg.sh: no se ha podido leer la lista de paquetes" >&2; exit 1; }

# Lo que es de apk y no hace falta para ejecutarlo.
rm -rf "${raiz:?}/etc" "${raiz:?}/var" "${raiz:?}/lib/apk" "${raiz:?}/usr/lib/apk"

# Con su cargador y sus bibliotecas, sin tocar las del sistema.
cat >"$dir/usr/local/bin/ffmpeg" <<FIN
#!/bin/sh
r=/opt/ffmpeg
exec \$r/lib/ld-musl-$arch.so.1 --library-path \$r/lib:\$r/usr/lib:\$r/usr/lib/pulseaudio \$r/usr/bin/ffmpeg "\$@"
FIN
chmod 755 "$dir/usr/local/bin/ffmpeg"
echo "[setops] ffmpeg para linux/$2: $(du -sh "$raiz" | cut -f1)"
