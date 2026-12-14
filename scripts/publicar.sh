#!/usr/bin/env bash
# Publica una versión de setops a partir de su etiqueta de git. Se ejecuta a mano, en un
# PC con `gh` y Docker ya autenticados: el script no guarda ni pide credenciales.
#
#   scripts/publicar.sh [--en-seco] [--desde-dist] firmware-vX.Y.Z
#   scripts/publicar.sh [--en-seco] web-vX.Y.Z
#
# firmware-v*: compila, genera el binario de aplicación (para actualizar por WiFi), la
#   imagen completa para flashear desde cero (firmware/tools/imagen-completa.sh), los
#   avisos de licencias de terceros con la fuente del núcleo Arduino (LGPL,
#   firmware/tools/avisos-terceros.mjs), LICENSE y SHA256SUMS, y crea la GitHub Release con `gh release create` y las notas de esa
#   versión en CHANGELOG.md. Después pone la imagen completa en el instalador desde el
#   navegador (docs/instalar/, con scripts/instalador-web.mjs) y dice cómo subirlo a main.
# web-v*: construye con `docker buildx` para linux/amd64 y linux/arm64 la imagen de web/
#   (lleva LICENSE y los avisos de terceros en /app), la de la app de Home Assistant (la etapa
#   `ha` del mismo Dockerfile; home-assistant/setops/config.yaml la pide con la versión de la
#   web) y la del actualizador (actualizador/), las sube a GHCR con la versión y `latest`
#   (ghcr.io/<dueño>/setops-web, ghcr.io/<dueño>/setops-ha y ghcr.io/<dueño>/setops-actualizador;
#   otras con SETOPS_IMAGEN, SETOPS_IMAGEN_HA y SETOPS_IMAGEN_ACTUALIZADOR) y crea la GitHub
#   Release con la instalación de referencia:
#   instalacion/docker-compose.yml, instalacion/.env.ejemplo (con la versión puesta),
#   instalar.sh y SHA256SUMS. Las imágenes se suben antes que la release: cuando una web
#   instalada ve la release, sus imágenes ya existen. El Dockerfile de la web compila en la
#   arquitectura de la máquina y no ejecuta nada en la de destino, así que arm64 no necesita
#   QEMU; el del actualizador sí ejecuta (apk), y para él hace falta la emulación de arm64
#   (binfmt) o SETOPS_PLATAFORMAS_ACTUALIZADOR=linux/amd64. SETOPS_PLATAFORMAS cambia las
#   arquitecturas de todas.
#
# --en-seco hace todo menos publicar: comprueba versiones y CHANGELOG, compila, genera
# los archivos en dist/<etiqueta>/ o construye las imágenes (sin subirlas), y dice qué
# publicaría. No necesita `gh`, ni que la etiqueta exista, ni un árbol limpio.
#
# --desde-dist (solo firmware) publica lo que ya dejó en dist/<etiqueta>/ un --en-seco
# anterior, sin compilar: la compilación puede correr en un contenedor sin credenciales y
# la publicación en el host. Comprueba antes las sumas de SHA256SUMS.
#
# Pasos completos en «Publicar una versión» de README.md.
set -euo pipefail

raiz="$(cd "$(dirname "$0")/.." && pwd)"
en_seco=no
desde_dist=no
etiqueta=""

uso() {
  echo "Uso: $0 [--en-seco] [--desde-dist] firmware-vX.Y.Z|web-vX.Y.Z" >&2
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
    --desde-dist) desde_dist=si ;;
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
[ "$desde_dist" = no ] || [ "$pieza" = firmware ] || falla "--desde-dist es solo para el firmware"

necesita() {
  command -v "$1" >/dev/null || falla "falta $1: $2"
}
necesita git "https://git-scm.com/"
necesita node "Node 22 o posterior, para scripts/comprobar-version.mjs"
if command -v sha256sum >/dev/null; then sumar() { sha256sum "$@"; }
elif command -v shasum >/dev/null; then sumar() { shasum -a 256 "$@"; }
else falla "falta sha256sum (o shasum en macOS)"; fi
if [ "$pieza" = firmware ]; then
  [ "$desde_dist" = si ] ||
    necesita pio "PlatformIO Core, https://docs.platformio.org/en/latest/core/installation/"
else
  necesita docker "instala Docker y arranca su servicio"
  docker info >/dev/null 2>&1 || falla "Docker no responde: arranca el servicio o añade tu usuario al grupo docker"
  docker buildx version >/dev/null 2>&1 ||
    falla "falta docker buildx (el complemento de Docker para construir varias arquitecturas)"
fi
if [ "$en_seco" = no ]; then
  # La release la crea gh, también la de la web.
  necesita gh "GitHub CLI, https://cli.github.com/"
  gh auth status >/dev/null 2>&1 || falla "gh no tiene sesión: ejecuta «gh auth login»"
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
  aplicacion="setops-firmware-$version.bin"
  completa="setops-firmware-$version-completo.bin"
  avisos=AVISOS-DE-TERCEROS.txt

  if [ "$desde_dist" = si ]; then
    paso "Archivos ya compilados en dist/$etiqueta"
    for f in "$aplicacion" "$completa" LICENSE "$avisos" SHA256SUMS; do
      [ -f "$dist/$f" ] || falla "falta $dist/$f: compílalo antes con «scripts/publicar.sh --en-seco $etiqueta»"
    done
    fuente_nucleo="$(cd "$dist" && ls fuente-arduino-esp32-*.tar.gz)"
    archivos=("$aplicacion" "$completa" LICENSE "$avisos" "$fuente_nucleo")
    (cd "$dist" && sumar -c SHA256SUMS) || falla "las sumas de dist/$etiqueta no coinciden: vuelve a compilar"
  else
    rm -rf "$dist"
    mkdir -p "$dist"

    paso "Compilar y generar la imagen completa"
    firmware/tools/imagen-completa.sh "$dist/$completa"
    cp firmware/.pio/build/esp32dev/firmware.bin "$dist/$aplicacion"

    paso "Licencias y avisos de terceros"
    cp LICENSE "$dist/LICENSE"
    node firmware/tools/avisos-terceros.mjs "$dist"
    fuente_nucleo="$(cd "$dist" && ls fuente-arduino-esp32-*.tar.gz)"
    archivos=("$aplicacion" "$completa" LICENSE "$avisos" "$fuente_nucleo")

    paso "Sumas SHA-256"
    (cd "$dist" && sumar "${archivos[@]}" >SHA256SUMS && cat SHA256SUMS)
  fi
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
    node scripts/instalador-web.mjs --en-seco "$version" "$dist/$completa"
    exit 0
  fi

  paso "Crear la GitHub Release"
  gh release create "$etiqueta" --verify-tag --title "Firmware $version" --notes-file "$dist/NOTAS.md" \
    "${archivos[@]/#/$dist/}" "$dist/SHA256SUMS"
  echo "Publicada: $(gh release view "$etiqueta" --json url --jq .url)"

  paso "Instalador desde el navegador (docs/instalar)"
  # La misma imagen completa que la release, junto a la página que sirve GitHub Pages.
  node scripts/instalador-web.mjs "$version" "$dist/$completa"
  if [ -n "$(git status --porcelain -- docs/instalar)" ]; then
    echo "Súbelo a main para que lo sirva GitHub Pages:"
    echo "  git add docs/instalar && git commit -m \"Instalador: firmware $version\" && git push origin main"
  fi
else
  # dueño/repo de origin: da el nombre de las imágenes y las enlaza con el repositorio.
  origen="$(git remote get-url origin 2>/dev/null || true)"
  repo="$(sed -nE 's#^(https://|ssh://git@|git@)github\.com[:/]([^/]+/[^/]+)$#\2#p' <<<"${origen%.git}")"
  dueno=""
  [ -z "$repo" ] || dueno="$(tr '[:upper:]' '[:lower:]' <<<"${repo%%/*}")"
  if [ -n "${SETOPS_IMAGEN:-}" ]; then
    imagen="$SETOPS_IMAGEN"
  else
    [ -n "$dueno" ] ||
      falla "no sé el dueño en GitHub (origin: «$origen»): define SETOPS_IMAGEN=ghcr.io/<dueño>/setops-web"
    imagen="ghcr.io/$dueno/setops-web"
  fi
  imagen_actualizador="${SETOPS_IMAGEN_ACTUALIZADOR:-${imagen%/*}/setops-actualizador}"
  imagen_ha="${SETOPS_IMAGEN_HA:-${imagen%/*}/setops-ha}"
  plataformas="${SETOPS_PLATAFORMAS:-linux/amd64,linux/arm64}"
  plataformas_actualizador="${SETOPS_PLATAFORMAS_ACTUALIZADOR:-$plataformas}"
  etiquetas_oci=(--label "org.opencontainers.image.version=$version"
    --label "org.opencontainers.image.revision=$(git rev-parse HEAD)")
  [ -z "$repo" ] || etiquetas_oci+=(--label "org.opencontainers.image.source=https://github.com/$repo")
  # Sin --push, buildx solo construye (queda en su caché): es el «en seco».
  subir=()
  [ "$en_seco" = si ] || subir=(--push)

  paso "Archivos de la release (instalación de referencia)"
  dist="$raiz/dist/$etiqueta"
  rm -rf "$dist"
  mkdir -p "$dist"
  cp instalacion/docker-compose.yml "$dist/docker-compose.yml"
  # El .env de ejemplo, con la versión de esta release puesta (instalar.sh la lee de ahí).
  sed "s/^SETOPS_WEB_VERSION=.*/SETOPS_WEB_VERSION=$version/" instalacion/.env.ejemplo >"$dist/.env.ejemplo"
  grep -qx "SETOPS_WEB_VERSION=$version" "$dist/.env.ejemplo" ||
    falla "instalacion/.env.ejemplo no tiene la línea SETOPS_WEB_VERSION="
  cp instalar.sh "$dist/instalar.sh"
  archivos=(docker-compose.yml .env.ejemplo instalar.sh)
  (cd "$dist" && sumar "${archivos[@]}" >SHA256SUMS && cat SHA256SUMS)
  printf '%s\n' "$notas" >"$dist/NOTAS.md"
  cat >>"$dist/NOTAS.md" <<FIN

### Instalar o actualizar

- Instalación nueva con Docker: baja \`instalar.sh\`, léelo y ejecútalo (\`sh instalar.sh\`). Deja la web en \`~/setops\`.
- Con el actualizador instalado, la web avisa de esta versión y se actualiza desde **Sistema › Versión**.
- A mano: \`SETOPS_WEB_VERSION=$version\` en el \`.env\` y \`docker compose pull && docker compose up -d\`.
- Imágenes (amd64 y arm64): \`$imagen:$version\`, \`$imagen_ha:$version\` (la app de Home Assistant) y \`$imagen_actualizador:$version\`.

### Archivos

- \`docker-compose.yml\`: la instalación de referencia (web y actualizador opcional).
- \`.env.ejemplo\`: su configuración, con esta versión puesta.
- \`instalar.sh\`: instala en un servidor con Docker, sin sudo.
- \`SHA256SUMS\`: compruébalo con \`sha256sum -c SHA256SUMS\`.
FIN

  paso "Construir $imagen:$version ($plataformas)"
  # El contexto es web/: CHANGELOG.md (de la raíz) entra copiado, para /sistema/novedades.
  cp CHANGELOG.md web/CHANGELOG.md
  trap 'rm -f "$raiz/web/CHANGELOG.md"' EXIT
  docker buildx build --platform "$plataformas" "${etiquetas_oci[@]}" ${subir[@]+"${subir[@]}"} \
    -t "$imagen:$version" -t "$imagen:latest" web/ ||
    falla "no se pudo construir o subir $imagen (para subir: «gh auth token | docker login ghcr.io -u <usuario> --password-stdin», con write:packages)"

  paso "Construir $imagen_ha:$version ($plataformas)"
  # La app de Home Assistant: la etapa `ha` (docs/home-assistant.md). Su config.yaml pide
  # exactamente esta etiqueta; comprobar-version.mjs ya ha visto que dice la misma versión.
  docker buildx build --platform "$plataformas" --target ha "${etiquetas_oci[@]}" ${subir[@]+"${subir[@]}"} \
    --build-arg "VERSION=$version" \
    -t "$imagen_ha:$version" -t "$imagen_ha:latest" web/ ||
    falla "no se pudo construir o subir $imagen_ha"
  rm -f web/CHANGELOG.md

  paso "Construir $imagen_actualizador:$version ($plataformas_actualizador)"
  docker buildx build --platform "$plataformas_actualizador" "${etiquetas_oci[@]}" ${subir[@]+"${subir[@]}"} \
    --build-arg "VERSION=$version" \
    -t "$imagen_actualizador:$version" -t "$imagen_actualizador:latest" actualizador/ ||
    falla "no se pudo construir o subir $imagen_actualizador (sin emulación de arm64: SETOPS_PLATAFORMAS_ACTUALIZADOR=linux/amd64)"

  if [ "$en_seco" = si ]; then
    paso "En seco: no se publica nada"
    echo "Se subirían $imagen:$version, $imagen_ha:$version ($plataformas), $imagen_actualizador:$version ($plataformas_actualizador) y sus :latest."
    echo "Se crearía la release $etiqueta («Web $version») con:"
    ls -la "$dist"
    echo "Comando: gh release create $etiqueta --verify-tag --title \"Web $version\" --notes-file $dist/NOTAS.md$(printf ' %s' "${archivos[@]/#/$dist/}") $dist/SHA256SUMS"
    exit 0
  fi
  echo "Subidas: $imagen:$version, $imagen_ha:$version, $imagen_actualizador:$version y sus :latest."

  paso "Crear la GitHub Release"
  gh release create "$etiqueta" --verify-tag --title "Web $version" --notes-file "$dist/NOTAS.md" \
    "${archivos[@]/#/$dist/}" "$dist/SHA256SUMS"
  echo "Publicada: $(gh release view "$etiqueta" --json url --jq .url)"
fi
