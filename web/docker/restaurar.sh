#!/bin/sh
# setops-restaurar <copia>: pone como base de datos una copia de antes de actualizar. Lo lanza
# el actualizador (actualizador/logica.mjs) con la web parada, cuando una versión nueva no
# arranca o cuando se pide volver a la anterior restaurando los datos:
#
#   docker compose run --rm --no-deps --entrypoint setops-restaurar web setops-antes-de-X.Y.Z-AAAAMMDD-HHMMSS.db
#
# Solo acepta un nombre con el patrón de las copias que hace la web, de la carpeta
# `copias-actualizacion` junto a la base. Antes de tocar nada comprueba que la copia pasa
# `PRAGMA integrity_check`. La base que había no se borra: queda como
# `setops-fallida-<fecha>.db` (con su -wal, si lo tenía) en la misma carpeta.
set -eu

falla() {
  echo "[setops-restaurar] $*" >&2
  exit 1
}

[ "$#" -eq 1 ] || falla "uso: setops-restaurar <nombre de la copia>"
copia="$1"
printf '%s\n' "$copia" | grep -Eq '^setops-antes-de-[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}-[0-9]{8}-[0-9]{6}\.db$' ||
  falla "«$copia» no es el nombre de una copia de antes de actualizar"

# La ruta de la base, como en el arranque (docker/entrypoint.sh).
ruta="${SETOPS_DB:-}"
if [ -z "$ruta" ]; then
  case "${DATABASE_URL:-}" in
    file:*) ruta="${DATABASE_URL#file:}"; ruta="${ruta#//}"; ruta="${ruta%%\?*}" ;;
    sqlite:*) ruta="${DATABASE_URL#sqlite:}"; ruta="${ruta#//}"; ruta="${ruta%%\?*}" ;;
  esac
fi
[ -n "$ruta" ] || falla "no sé dónde está la base: falta SETOPS_DB o DATABASE_URL"

carpeta="$(dirname "$ruta")"
origen="$carpeta/copias-actualizacion/$copia"
if [ ! -f "$origen" ] || [ -L "$origen" ]; then falla "no existe la copia $origen"; fi

node --no-warnings -e '
const { DatabaseSync } = require("node:sqlite");
let filas;
try {
  const base = new DatabaseSync(process.argv[1], { readOnly: true });
  filas = base.prepare("PRAGMA integrity_check").all().map((f) => f.integrity_check);
  base.close();
} catch (e) {
  filas = [e.message];
}
if (filas.length !== 1 || filas[0] !== "ok") {
  console.error("[setops-restaurar] " + filas.slice(0, 3).join("; "));
  process.exit(1);
}
' "$origen" || falla "no se restaura nada: la copia $copia no pasa la comprobación de integridad"

fecha="$(date +%Y%m%d-%H%M%S)"
if [ -f "$ruta" ]; then
  fallida="$carpeta/setops-fallida-$fecha.db"
  mv "$ruta" "$fallida"
  [ ! -f "$ruta-wal" ] || mv "$ruta-wal" "$fallida-wal"
  echo "[setops-restaurar] La base que había queda en $fallida"
fi
rm -f "$ruta-wal" "$ruta-shm"
temporal="$carpeta/.setops-restaurar-$fecha.tmp"
cp "$origen" "$temporal"
mv "$temporal" "$ruta"
echo "[setops-restaurar] Base restaurada desde $copia"
