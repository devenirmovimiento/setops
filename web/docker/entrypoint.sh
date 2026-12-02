#!/bin/sh
# Arranque del contenedor: comprueba que la carpeta de la base de datos existe y se puede
# escribir y lanza el servidor. Al arrancar, el servidor (src/instrumentation.ts) aplica
# las migraciones de SQLite pendientes antes de atender peticiones y pone en marcha el
# recolector, que sondea las estaciones y guarda el histórico sin necesidad de navegador.
set -eu

ruta="${SETOPS_DB:-}"
if [ -z "$ruta" ]; then
  case "${DATABASE_URL:-}" in
    file:*) ruta="${DATABASE_URL#file:}"; ruta="${ruta#//}"; ruta="${ruta%%\?*}" ;;
    sqlite:*) ruta="${DATABASE_URL#sqlite:}"; ruta="${ruta#//}"; ruta="${ruta%%\?*}" ;;
  esac
fi

if [ -n "$ruta" ]; then
  carpeta="$(dirname "$ruta")"
  mkdir -p "$carpeta" 2>/dev/null || true
  if [ ! -w "$carpeta" ]; then
    echo "[setops] No se puede escribir en $carpeta (usuario $(id -u)). Da permisos al volumen: chown $(id -u):$(id -g) en el host o un volumen con nombre." >&2
    exit 1
  fi
  echo "[setops] Base de datos en $ruta; las migraciones se aplican al arrancar."
fi

exec "$@"
