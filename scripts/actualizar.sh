#!/bin/sh
# Actualiza una instalación de la web de setops hecha con Node directo desde un clon del
# repositorio (sin Docker) a la última versión publicada (la mayor etiqueta web-vX.Y.Z):
# copia de la base, cambio a la etiqueta, `npm ci` y `npm run build`. Con Docker se
# actualiza con el botón de /sistema o con `docker compose pull` (web/README.md).
#
#   scripts/actualizar.sh [--version X.Y.Z] [--url http://127.0.0.1:3000] [--servicio UNIDAD] [--en-seco]
#
#   --version   una versión concreta en vez de la última
#   --url       dónde contesta la web, para la copia en caliente (GET /api/copia)
#   --servicio  unidad de systemd que reiniciar al terminar (o SETOPS_SERVICIO)
#   --en-seco   decir lo que haría sin cambiar nada
#
# La copia: si la web contesta, se descarga en caliente de /api/copia; si no (está parada),
# se copia el archivo de la base (SETOPS_DB o web/datos/setops.db). Va a
# web/datos/copias-actualizacion/ (o junto a SETOPS_DB). Para volver atrás: la etiqueta
# anterior (la dice al terminar) y esa copia.
set -eu

raiz="$(cd "$(dirname "$0")/.." && pwd)"
version=""
url="${SETOPS_URL:-http://127.0.0.1:3000}"
servicio="${SETOPS_SERVICIO:-}"
en_seco=no

falla() {
  echo "ERROR: $*" >&2
  exit 1
}
uso() {
  sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}
while [ "$#" -gt 0 ]; do
  case "$1" in
    --version) [ "$#" -ge 2 ] || uso; version="$2"; shift 2 ;;
    --url) [ "$#" -ge 2 ] || uso; url="$2"; shift 2 ;;
    --servicio) [ "$#" -ge 2 ] || uso; servicio="$2"; shift 2 ;;
    --en-seco) en_seco=si; shift ;;
    -h | --ayuda | --help) uso ;;
    *) echo "Opción desconocida: $1" >&2; uso ;;
  esac
done
paso() { printf '\n== %s\n' "$*"; }

cd "$raiz"
command -v git >/dev/null 2>&1 || falla "falta git"
command -v node >/dev/null 2>&1 || falla "falta Node 22.13 o posterior"
[ -f web/package.json ] || falla "esto no parece un clon de setops (falta web/package.json)"

paso "Árbol de trabajo"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  if [ "$en_seco" = si ]; then echo "AVISO (en seco): hay cambios sin commit"; else falla "hay cambios sin commit: guárdalos o descártalos antes de actualizar"; fi
else
  echo "Limpio."
fi

paso "Versiones"
if git remote get-url origin >/dev/null 2>&1; then
  git fetch --tags --quiet origin || echo "AVISO: no se ha podido traer las etiquetas de origin; se usan las que hay."
else
  echo "AVISO: sin remoto «origin»: se usan las etiquetas que hay."
fi
instalada="$(node -p "require('./web/package.json').version")"
if [ -z "$version" ]; then
  version="$(git tag -l 'web-v*' | sed -n 's/^web-v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$/\1/p' |
    sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)"
  [ -n "$version" ] || falla "no hay ninguna etiqueta web-vX.Y.Z publicada"
else
  printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || falla "--version tiene que ser X.Y.Z"
  git rev-parse -q --verify "refs/tags/web-v$version" >/dev/null || falla "no existe la etiqueta web-v$version"
fi
echo "Instalada: $instalada. Última publicada: $version."
mayor="$(printf '%s\n%s\n' "$instalada" "$version" | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)"
if [ "$mayor" = "$instalada" ]; then
  echo "Ya está al día: no hay nada que hacer."
  exit 0
fi
antes="$(git rev-parse --abbrev-ref HEAD)"
[ "$antes" != HEAD ] || antes="$(git describe --tags --always)"

# La base: la misma regla que la web (SETOPS_DB, DATABASE_URL de SQLite o web/datos/setops.db).
base="${SETOPS_DB:-}"
if [ -z "$base" ]; then
  case "${DATABASE_URL:-}" in
    file:*) base="${DATABASE_URL#file:}"; base="${base#//}"; base="${base%%\?*}" ;;
    *) base="web/datos/setops.db" ;;
  esac
fi
case "$base" in /*) ;; *) base="$raiz/$base" ;; esac
copias="$(dirname "$base")/copias-actualizacion"
copia="$copias/setops-antes-de-$version-$(date -u +%Y%m%d-%H%M%S).db"

if command -v curl >/dev/null 2>&1; then
  pedir() { curl -fsS --max-time "$1" -o "$3" "$2"; }
elif command -v wget >/dev/null 2>&1; then
  pedir() { wget -q -T "$1" -O "$3" "$2"; }
else
  pedir() { return 1; }
fi
web_viva=no
if pedir 5 "$url/api/salud" /dev/null 2>/dev/null; then web_viva=si; fi

if [ "$en_seco" = si ]; then
  paso "En seco: no se cambia nada"
  if [ "$web_viva" = si ]; then
    echo "Copia en caliente de $url/api/copia a $copia"
  else
    echo "La web no contesta en $url: se copiaría el archivo $base a $copia"
  fi
  echo "Órdenes: git checkout web-v$version && (cd web && npm ci && npm run build)"
  [ -z "$servicio" ] || echo "Y se reiniciaría la unidad $servicio."
  echo "Para volver: git checkout $antes y la copia $copia"
  exit 0
fi

paso "Copia de la base"
mkdir -p "$copias"
if [ "$web_viva" = si ]; then
  pedir 600 "$url/api/copia" "$copia" ||
    falla "la web contesta pero no da la copia (¿tiene contraseña?): para la web y vuelve a ejecutar esto (se copiará el archivo), o descarga la copia desde Sistema"
else
  [ -f "$base" ] || falla "no encuentro la base en $base (define SETOPS_DB)"
  cp "$base" "$copia"
  [ ! -f "$base-wal" ] || cp "$base-wal" "$copia-wal"
fi
echo "Copia en $copia"

paso "Cambiar a web-v$version"
git -c advice.detachedHead=false checkout "web-v$version"

paso "Dependencias y compilación"
(cd web && npm ci --no-audit --no-fund && npm run build)

if [ -n "$servicio" ]; then
  paso "Reiniciar $servicio"
  systemctl restart "$servicio" || systemctl --user restart "$servicio" ||
    echo "No se ha podido reiniciar $servicio: hazlo a mano."
else
  echo
  echo "Listo. Reinicia la web (la unidad de systemd o «npm start» en web/) para usar la versión $version;"
  echo "las migraciones de la base se aplican solas al arrancar."
fi
echo "Para volver: git checkout $antes, recompila y pon la copia $copia como base con la web parada."
