#!/usr/bin/env bash
# Publica una versión de setops a partir de su etiqueta de git. Se ejecuta a mano, en un
# PC con `gh` y Docker ya autenticados: el script no guarda ni pide credenciales.
#
#   scripts/publicar.sh [--en-seco] firmware-vX.Y.Z
#   scripts/publicar.sh [--en-seco] web-vX.Y.Z
#
# firmware-v*: compila, genera el binario de aplicación (para actualizar por WiFi), la
#   imagen completa para flashear desde cero (firmware/tools/imagen-completa.sh), los
#   avisos de licencias de terceros con la fuente del núcleo Arduino (LGPL,
#   firmware/tools/avisos-terceros.mjs), LICENSE y SHA256SUMS, y crea la GitHub Release con `gh release create` y las notas de esa
#   versión en CHANGELOG.md.
# web-v*: construye la imagen Docker de web/ (lleva LICENSE y los avisos de terceros en
#   /app) y la sube a GHCR con la versión y `latest`
#   (ghcr.io/<dueño>/setops-web; otra con SETOPS_IMAGEN=registro/nombre).
#
# --en-seco hace todo menos publicar: comprueba versiones y CHANGELOG, compila, genera
# los archivos en dist/<etiqueta>/ o construye la imagen, y dice qué publicaría. No
# necesita `gh`, ni que la etiqueta exista, ni un árbol limpio.
#
# Pasos completos en «Publicar una versión» de README.md.
set -euo pipefail

raiz="$(cd "$(dirname "$0")/.." && pwd)"
en_seco=no
etiqueta=""

uso() {
  echo "Uso: $0 [--en-seco] firmware-vX.Y.Z|web-vX.Y.Z" >&2
  exit 2
}
falla() {
  echo "ERROR: $*" >&2
  exit 1
}
paso() { echo; echo "== $*"; }

for a in "$@"; do
  case "$a" in
    --en-seco) en_seco=si ;;
    -h|--ayuda|--help) uso ;;
    -*) echo "Opción desconocida: $a" >&2; uso ;;
    *) [ -z "$etiqueta" ] || uso; etiqueta="$a" ;;
  esac
done
[ -n "$etiqueta" ] || uso

case "$etiqueta" in
  firmware-v*) pieza=firmware; version="${etiqueta#firmware-v}" ;;
  web-v*) pieza=web; version="${etiqueta#web-v}" ;;
  *) falla "la etiqueta tiene que ser firmware-vX.Y.Z o web-vX.Y.Z, no «$etiqueta»" ;;
esac

necesita() {
  command -v "$1" >/dev/null || falla "falta $1: $2"
}
necesita git "https://git-scm.com/"
necesita node "Node 22 o posterior, para scripts/comprobar-version.mjs"
if [ "$pieza" = firmware ]; then
  necesita pio "PlatformIO Core, https://docs.platformio.org/en/latest/core/installation/"
  if command -v sha256sum >/dev/null; then sumar() { sha256sum "$@"; }
  elif command -v shasum >/dev/null; then sumar() { shasum -a 256 "$@"; }
  else falla "falta sha256sum (o shasum en macOS)"; fi
else
  necesita docker "instala Docker y arranca su servicio"
  docker info >/dev/null 2>&1 || falla "Docker no responde: arranca el servicio o añade tu usuario al grupo docker"
fi
if [ "$en_seco" = no ]; then
  if [ "$pieza" = firmware ]; then
    necesita gh "GitHub CLI, https://cli.github.com/"
    gh auth status >/dev/null 2>&1 || falla "gh no tiene sesión: ejecuta «gh auth login»"
  fi
fi

cd "$raiz"

paso "Versión"
node scripts/comprobar-version.mjs --etiqueta "$etiqueta"

paso "Notas de la versión (CHANGELOG.md)"
# La sección «## Firmware X.Y.Z …» o «## Web X.Y.Z …», hasta la siguiente «## ».
titulo="Firmware"; [ "$pieza" = web ] && titulo="Web"
notas="$(awk -v cabecera="## $titulo $version" '
  index($0, cabecera) == 1 && (length($0) == length(cabecera) || substr($0, length(cabecera) + 1, 1) == " ") { dentro = 1; next }
  dentro && /^## / { exit }
  dentro { print }
' CHANGELOG.md)"
[ -n "$(tr -d '[:space:]' <<<"$notas")" ] ||
  falla "CHANGELOG.md no tiene la sección «## $titulo $version»: añádela antes de publicar"
echo "$notas"

paso "Etiqueta y árbol de trabajo"
problemas=()
if git rev-parse -q --verify "refs/tags/$etiqueta" >/dev/null; then
  [ "$(git rev-parse "$etiqueta^{commit}")" = "$(git rev-parse HEAD)" ] ||
    problemas+=("la etiqueta $etiqueta no apunta a HEAD: haz «git checkout $etiqueta»")
  git ls-remote --exit-code --tags origin "refs/tags/$etiqueta" >/dev/null 2>&1 ||
    problemas+=("la etiqueta $etiqueta no está en origin: «git push origin $etiqueta»")
else
  problemas+=("no existe la etiqueta $etiqueta: «git tag $etiqueta && git push origin $etiqueta»")
fi
[ -z "$(git status --porcelain --untracked-files=no)" ] ||
  problemas+=("hay cambios sin commit: lo publicado tiene que ser exactamente la etiqueta")
for p in ${problemas[@]+"${problemas[@]}"}; do
  if [ "$en_seco" = si ]; then echo "AVISO (en seco): $p"; else echo "ERROR: $p" >&2; fi
done
[ "$en_seco" = si ] || [ "${#problemas[@]}" -eq 0 ] || exit 1
[ "${#problemas[@]}" -eq 0 ] && echo "Etiqueta en HEAD, publicada en origin y árbol limpio."

if [ "$pieza" = firmware ]; then
  dist="$raiz/dist/$etiqueta"
  rm -rf "$dist"
  mkdir -p "$dist"
  aplicacion="setops-firmware-$version.bin"
  completa="setops-firmware-$version-completo.bin"

  paso "Compilar y generar la imagen completa"
  firmware/tools/imagen-completa.sh "$dist/$completa"
  cp firmware/.pio/build/esp32dev/firmware.bin "$dist/$aplicacion"

  paso "Licencias y avisos de terceros"
  cp LICENSE "$dist/LICENSE"
  node firmware/tools/avisos-terceros.mjs "$dist"
  avisos=AVISOS-DE-TERCEROS.txt
  fuente_nucleo="$(cd "$dist" && ls fuente-arduino-esp32-*.tar.gz)"
  archivos=("$aplicacion" "$completa" LICENSE "$avisos" "$fuente_nucleo")

  paso "Sumas SHA-256"
  (cd "$dist" && sumar "${archivos[@]}" >SHA256SUMS && cat SHA256SUMS)
  printf '%s\n' "$notas" >"$dist/NOTAS.md"
  cat >>"$dist/NOTAS.md" <<EOF

### Archivos

- \`$aplicacion\`: la aplicación, para actualizar por WiFi (\`firmware/tools/ota.sh <estación> $aplicacion\`) o por USB en 0x10000.
- \`$completa\`: imagen completa para una placa nueva, se escribe en 0x0 (\`esptool --chip esp32 write-flash 0x0 $completa\`). **Borra la WiFi y las consignas guardadas.**
- \`LICENSE\`: la licencia de setops (MIT).
- \`$avisos\`: el software de terceros que lleva el binario (núcleo Arduino-ESP32 con LGPL-2.1, ESP-IDF, ArduinoJson…), sus licencias y cómo volver a enlazarlo.
- \`$fuente_nucleo\`: la fuente del núcleo Arduino-ESP32 con la que se compiló, que pide su licencia LGPL-2.1.
- \`SHA256SUMS\`: compruébalo con \`sha256sum -c SHA256SUMS\`.
EOF

  if [ "$en_seco" = si ]; then
    paso "En seco: no se publica nada"
    echo "Se crearía la release $etiqueta («Firmware $version») con:"
    ls -l "$dist"
    echo "Comando: gh release create $etiqueta --verify-tag --title \"Firmware $version\" --notes-file $dist/NOTAS.md$(printf ' %s' "${archivos[@]/#/$dist/}") $dist/SHA256SUMS"
    exit 0
  fi

  paso "Crear la GitHub Release"
  gh release create "$etiqueta" --verify-tag --title "Firmware $version" --notes-file "$dist/NOTAS.md" \
    "${archivos[@]/#/$dist/}" "$dist/SHA256SUMS"
  echo "Publicada: $(gh release view "$etiqueta" --json url --jq .url)"
else
  # dueño/repo de origin: da el nombre de la imagen y la enlaza con el repositorio.
  origen="$(git remote get-url origin 2>/dev/null || true)"
  repo="$(sed -nE 's#^(https://|ssh://git@|git@)github\.com[:/]([^/]+/[^/]+)$#\2#p' <<<"${origen%.git}")"
  if [ -n "${SETOPS_IMAGEN:-}" ]; then
    imagen="$SETOPS_IMAGEN"
  else
    [ -n "$repo" ] ||
      falla "no sé el dueño en GitHub (origin: «$origen»): define SETOPS_IMAGEN=ghcr.io/<dueño>/setops-web"
    imagen="ghcr.io/$(tr '[:upper:]' '[:lower:]' <<<"${repo%%/*}")/setops-web"
  fi
  etiquetas_oci=(--label "org.opencontainers.image.version=$version"
    --label "org.opencontainers.image.revision=$(git rev-parse HEAD)")
  [ -z "$repo" ] || etiquetas_oci+=(--label "org.opencontainers.image.source=https://github.com/$repo")

  paso "Construir la imagen $imagen:$version"
  # El contexto es web/: CHANGELOG.md (de la raíz) entra copiado, para /sistema/novedades.
  cp CHANGELOG.md web/CHANGELOG.md
  trap 'rm -f "$raiz/web/CHANGELOG.md"' EXIT
  docker build "${etiquetas_oci[@]}" \
    -t "$imagen:$version" -t "$imagen:latest" web/
  rm -f web/CHANGELOG.md

  if [ "$en_seco" = si ]; then
    paso "En seco: no se publica nada"
    echo "Se subirían $imagen:$version y $imagen:latest:"
    echo "Comandos: docker push $imagen:$version && docker push $imagen:latest"
    exit 0
  fi

  paso "Subir a GHCR"
  docker push "$imagen:$version" ||
    falla "no se pudo subir: inicia sesión con «gh auth token | docker login ghcr.io -u <usuario> --password-stdin» (el token necesita write:packages)"
  docker push "$imagen:latest"
  echo "Publicadas: $imagen:$version y $imagen:latest"
fi
