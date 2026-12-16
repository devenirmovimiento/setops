#!/bin/sh
# Instala la web de setops en este servidor con Docker, a partir de la última versión
# publicada: baja docker-compose.yml y .env.ejemplo de la release web-vX.Y.Z, comprueba sus
# sumas, pregunta lo justo (dónde escucha, zona horaria, contraseña, actualizador y si se
# quieren las cajas en Home Assistant por MQTT), escribe el .env y arranca. No pide sudo ni toca nada fuera de su carpeta (por defecto ~/setops).
# Volver a ejecutarlo no pisa un .env que ya exista.
#
#   sh instalar.sh [--dir CARPETA] [--version X.Y.Z] [--desde CARPETA] [--si] [--en-seco]
#
#   --dir       carpeta de la instalación (por defecto ~/setops)
#   --version   una versión concreta en vez de la última
#   --desde     usar los archivos de una carpeta (docker-compose.yml, .env.ejemplo y
#               SHA256SUMS de la release, ya descargados) en vez de bajarlos
#   --si        no preguntar: valores por defecto (o los de SETOPS_ESCUCHA, SETOPS_PUERTO,
#               SETOPS_TZ, SETOPS_CLAVE, SETOPS_CON_ACTUALIZADOR=si y SETOPS_MQTT_URL,
#               SETOPS_MQTT_USUARIO y SETOPS_MQTT_CLAVE del entorno)
#   --en-seco   decir lo que haría sin escribir nada ni arrancar nada
#
# Necesita Docker con el complemento de Compose, y curl o wget.
set -eu

REPO="${SETOPS_REPO:-devenirmovimiento/setops}"
dir="${HOME}/setops"
version=""
desde=""
preguntar=si
en_seco=no

falla() {
  echo "ERROR: $*" >&2
  exit 1
}
uso() {
  sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dir) [ "$#" -ge 2 ] || uso; dir="$2"; shift 2 ;;
    --version) [ "$#" -ge 2 ] || uso; version="$2"; shift 2 ;;
    --desde) [ "$#" -ge 2 ] || uso; desde="$2"; shift 2 ;;
    --si) preguntar=no; shift ;;
    --en-seco) en_seco=si; shift ;;
    -h | --ayuda | --help) uso ;;
    *) echo "Opción desconocida: $1" >&2; uso ;;
  esac
done

if [ -n "$version" ]; then
  printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || falla "--version tiene que ser X.Y.Z"
fi
case "$dir" in /*) ;; *) dir="$(pwd)/$dir" ;; esac

# Sin terminal (p. ej. con una tubería) no se pregunta.
if [ "$preguntar" = si ] && ! { [ -t 0 ] || [ -r /dev/tty ]; }; then preguntar=no; fi

paso() { printf '\n== %s\n' "$*"; }

# --- Comprobaciones -------------------------------------------------------------------
paso "Comprobaciones"
docker_ok=si
if ! command -v docker >/dev/null 2>&1; then
  docker_ok=no
  aviso="falta Docker: instálalo (https://docs.docker.com/engine/install/) y vuelve a ejecutar esto"
elif ! docker compose version >/dev/null 2>&1; then
  docker_ok=no
  aviso="falta el complemento de Compose de Docker («docker compose version» no responde)"
elif ! docker info >/dev/null 2>&1; then
  docker_ok=no
  aviso="Docker no responde: arranca su servicio o añade tu usuario al grupo docker (y vuelve a entrar)"
fi
if [ "$docker_ok" = no ]; then
  if [ "$en_seco" = si ]; then echo "AVISO (en seco): $aviso"; else falla "$aviso"; fi
else
  echo "Docker y Compose responden."
fi

if command -v curl >/dev/null 2>&1; then
  bajar() { curl -fsSL --max-time 60 -o "$2" "$1"; }
  leer_url() { curl -fsS --max-time 5 "$1"; }
elif command -v wget >/dev/null 2>&1; then
  bajar() { wget -q -T 60 -O "$2" "$1"; }
  leer_url() { wget -q -T 5 -O - "$1"; }
else
  [ -n "$desde" ] || falla "falta curl o wget para bajar los archivos"
  bajar() { return 1; }
  leer_url() { return 1; }
fi
if command -v sha256sum >/dev/null 2>&1; then
  sumar() { sha256sum "$1" | cut -d' ' -f1; }
elif command -v shasum >/dev/null 2>&1; then
  sumar() { shasum -a 256 "$1" | cut -d' ' -f1; }
else
  falla "falta sha256sum (o shasum en macOS) para comprobar lo descargado"
fi

# --- Archivos de la release -----------------------------------------------------------
temporal="$(mktemp -d "${TMPDIR:-/tmp}/setops-instalar.XXXXXX")"
trap 'rm -rf "$temporal"' EXIT INT TERM

if [ -n "$desde" ]; then
  paso "Archivos de $desde"
  for f in docker-compose.yml .env.ejemplo SHA256SUMS; do
    [ -f "$desde/$f" ] || falla "falta $desde/$f"
    cp "$desde/$f" "$temporal/$f"
  done
  if [ -z "$version" ]; then
    version="$(sed -n 's/^SETOPS_WEB_VERSION=\([0-9][0-9.]*\)$/\1/p' "$temporal/.env.ejemplo" | head -n 1)"
  fi
else
  if [ -z "$version" ]; then
    paso "Última versión publicada"
    leer_url "https://api.github.com/repos/$REPO/releases?per_page=50" >"$temporal/releases.json" ||
      falla "no se ha podido preguntar a GitHub por las versiones publicadas"
    version="$(grep -o '"tag_name": *"web-v[0-9]*\.[0-9]*\.[0-9]*"' "$temporal/releases.json" |
      sed 's/.*"web-v\([0-9.]*\)"/\1/' | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)"
    [ -n "$version" ] || falla "todavía no hay ninguna versión de la web publicada en https://github.com/$REPO/releases"
  fi
  paso "Bajar los archivos de la versión $version"
  base="https://github.com/$REPO/releases/download/web-v$version"
  for f in docker-compose.yml .env.ejemplo SHA256SUMS; do
    bajar "$base/$f" "$temporal/$f" || falla "no se ha podido bajar $base/$f"
  done
fi
[ -n "$version" ] || falla "no sé qué versión instalar: usa --version X.Y.Z"
echo "Versión: $version"

for f in docker-compose.yml .env.ejemplo; do
  esperada="$(awk -v f="$f" '($2 == f || $2 == "*" f) { print $1 }' "$temporal/SHA256SUMS" | head -n 1)"
  [ -n "$esperada" ] || falla "SHA256SUMS no trae la suma de $f"
  [ "$(sumar "$temporal/$f")" = "$esperada" ] || falla "la suma de $f no coincide con la publicada: no se instala nada"
done
echo "Sumas SHA-256 comprobadas."

# --- Preguntas ------------------------------------------------------------------------
preguntar_valor() {
  # preguntar_valor <texto> <valor por defecto>: escribe la respuesta (o el valor por defecto).
  if [ "$preguntar" = no ]; then
    printf '%s\n' "$2"
    return
  fi
  if [ -n "$2" ]; then printf '%s [%s]: ' "$1" "$2" >/dev/tty; else printf '%s: ' "$1" >/dev/tty; fi
  IFS= read -r respuesta </dev/tty || respuesta=""
  if [ -n "$respuesta" ]; then printf '%s\n' "$respuesta"; else printf '%s\n' "$2"; fi
}

env_existe=no
[ -f "$dir/.env" ] && env_existe=si

if [ "$env_existe" = no ]; then
  paso "Configuración"
  if [ "$preguntar" = si ]; then
    cat >/dev/tty <<'EOF'
La web es para una red privada (tu LAN o una VPN como Tailscale), nunca para internet,
aunque tenga contraseña. Escribe la IP de este servidor en esa red (127.0.0.1: solo
desde el propio servidor).
EOF
  fi
  escucha="$(preguntar_valor "IP en la que escucha la web" "${SETOPS_ESCUCHA:-127.0.0.1}")"
  printf '%s\n' "$escucha" | grep -Eq '^[0-9a-fA-F:.]+$' || falla "«$escucha» no es una IP"
  [ "$escucha" != "0.0.0.0" ] || echo "AVISO: 0.0.0.0 escucha en todas las interfaces; si el servidor tiene IP pública, la web queda en internet."
  puerto="$(preguntar_valor "Puerto" "${SETOPS_PUERTO:-3000}")"
  printf '%s\n' "$puerto" | grep -Eq '^[0-9]{1,5}$' || falla "«$puerto» no es un puerto"
  zona_defecto="${SETOPS_TZ:-}"
  if [ -z "$zona_defecto" ] && [ -f /etc/timezone ]; then zona_defecto="$(head -n 1 /etc/timezone)"; fi
  if [ -z "$zona_defecto" ] && [ -L /etc/localtime ]; then
    zona_defecto="$(readlink /etc/localtime | sed -n 's#.*/zoneinfo/##p')"
  fi
  zona="$(preguntar_valor "Zona horaria" "${zona_defecto:-Europe/Madrid}")"
  printf '%s\n' "$zona" | grep -Eq '^[A-Za-z0-9_+/-]+$' || falla "«$zona» no es una zona horaria (p. ej. Europe/Madrid)"
  clave="${SETOPS_CLAVE:-}"
  if [ "$preguntar" = si ]; then
    printf 'Contraseña de acceso a la web (vacía: sin contraseña; no se ve al escribir): ' >/dev/tty
    stty -echo </dev/tty 2>/dev/null || true
    IFS= read -r clave </dev/tty || clave=""
    stty echo </dev/tty 2>/dev/null || true
    printf '\n' >/dev/tty
  fi
  case "$clave" in *"'"*) falla "la contraseña no puede llevar comillas simples" ;; esac
  if [ "$preguntar" = si ]; then
    cat >/dev/tty <<'EOF'

El actualizador deja actualizar la web con un botón desde /sistema (copia de seguridad,
versión nueva y vuelta atrás sola si no arranca). Para eso tiene acceso al socket de
Docker, que equivale a root en este servidor: no publica puertos y solo sabe instalar
versiones publicadas. Sin él, se actualiza a mano con «docker compose pull».
EOF
  fi
  con_actualizador="$(preguntar_valor "¿Instalar el actualizador? (s/n)" "$([ "${SETOPS_CON_ACTUALIZADOR:-no}" = si ] && echo s || echo n)")"
  case "$con_actualizador" in s | S | si | sí | Si | SI) con_actualizador=si ;; *) con_actualizador=no ;; esac

  if [ "$preguntar" = si ]; then
    cat >/dev/tty <<'EOF'

Con Home Assistant y un broker MQTT en tu red (el add-on Mosquitto, por ejemplo), la web
publica cada caja y sus cultivos como dispositivos y entidades de Home Assistant. Es para
Home Assistant Container o Core, o en otro equipo: la app de Home Assistant no lo necesita.
EOF
  fi
  mqtt_url="${SETOPS_MQTT_URL:-}"
  mqtt_usuario="${SETOPS_MQTT_USUARIO:-}"
  mqtt_clave="${SETOPS_MQTT_CLAVE:-}"
  con_mqtt="$(preguntar_valor "¿Ver las cajas en Home Assistant por MQTT? (s/n)" "$([ -n "$mqtt_url" ] && echo s || echo n)")"
  case "$con_mqtt" in s | S | si | sí | Si | SI) con_mqtt=si ;; *) con_mqtt=no ;; esac
  if [ "$con_mqtt" = si ]; then
    mqtt_url="$(preguntar_valor "Dirección del broker, como mqtt://192.168.1.10:1883" "$mqtt_url")"
    printf '%s\n' "$mqtt_url" | grep -Eq '^(mqtts?|tcp|ssl|wss?)://[^/[:space:]][^[:space:]]*$' ||
      falla "«$mqtt_url» no es la dirección de un broker MQTT (mqtt://IP:1883)"
    mqtt_usuario="$(preguntar_valor "Usuario del broker (vacío: sin usuario)" "$mqtt_usuario")"
    if [ "$preguntar" = si ]; then
      printf 'Contraseña del broker (vacía: sin contraseña; no se ve al escribir): ' >/dev/tty
      stty -echo </dev/tty 2>/dev/null || true
      IFS= read -r mqtt_clave </dev/tty || mqtt_clave=""
      stty echo </dev/tty 2>/dev/null || true
      printf '\n' >/dev/tty
    fi
    case "$mqtt_usuario$mqtt_clave" in *"'"*) falla "el usuario y la contraseña del broker no pueden llevar comillas simples" ;; esac
  else
    mqtt_url=""
    mqtt_usuario=""
    mqtt_clave=""
  fi

  token=""
  url_actualizador=""
  perfiles=""
  grupo_docker=""
  if [ "$con_actualizador" = si ]; then
    token="$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')"
    [ "${#token}" -eq 64 ] || falla "no se ha podido generar el token con /dev/urandom"
    url_actualizador="http://actualizador:8080"
    perfiles="actualizador"
    socket=/var/run/docker.sock
    if [ -S "$socket" ]; then
      grupo_docker="$(stat -c %g "$socket" 2>/dev/null || stat -f %g "$socket" 2>/dev/null || echo "")"
    fi
    [ -n "$grupo_docker" ] || echo "AVISO: no encuentro $socket; pon SETOPS_DOCKER_GID a mano en el .env (el grupo del socket de Docker)."
  fi

  # El .env, a partir del ejemplo: cada variable conocida con su valor, el resto como venga.
  export E_COMPOSE_PROJECT_NAME="setops"
  export E_SETOPS_WEB_VERSION="$version"
  export E_SETOPS_ESCUCHA="$escucha"
  export E_SETOPS_PUERTO="$puerto"
  export E_SETOPS_TZ="$zona"
  export E_SETOPS_CLAVE="$clave"
  export E_COMPOSE_PROFILES="$perfiles"
  export E_SETOPS_ACTUALIZADOR_URL="$url_actualizador"
  export E_SETOPS_ACTUALIZADOR_TOKEN="$token"
  export E_SETOPS_PROYECTO_DIR="$dir"
  E_SETOPS_UID="$(id -u)"
  E_SETOPS_GID="$(id -g)"
  export E_SETOPS_UID E_SETOPS_GID
  export E_SETOPS_DOCKER_GID="$grupo_docker"
  export E_SETOPS_MQTT_URL="$mqtt_url"
  export E_SETOPS_MQTT_USUARIO="$mqtt_usuario"
  export E_SETOPS_MQTT_CLAVE="$mqtt_clave"
  awk '
    /^[A-Z_][A-Z0-9_]*=/ {
      clave = substr($0, 1, index($0, "=") - 1)
      if (("E_" clave) in ENVIRON) {
        valor = ENVIRON["E_" clave]
        # Las contraseñas (y el usuario del broker), entre comillas simples: Compose no
        # interpreta nada dentro (ni «$» ni «#»).
        if ((clave == "SETOPS_CLAVE" || clave == "SETOPS_MQTT_USUARIO" || clave == "SETOPS_MQTT_CLAVE") && valor != "")
          valor = sprintf("%c%s%c", 39, valor, 39)
        print clave "=" valor
        next
      }
    }
    { print }
  ' "$temporal/.env.ejemplo" >"$temporal/.env"
fi

# --- Escribir y arrancar --------------------------------------------------------------
if [ "$en_seco" = si ]; then
  paso "En seco: no se escribe ni se arranca nada"
  echo "Carpeta: $dir"
  echo "Se copiaría docker-compose.yml (versión $version) a $dir."
  if [ "$env_existe" = si ]; then
    echo "Ya hay un $dir/.env: no se tocaría."
  else
    echo "Se escribiría $dir/.env (permisos 600), con los secretos tapados:"
    sed -E 's/^(SETOPS_CLAVE|SETOPS_ACTUALIZADOR_TOKEN|SETOPS_MQTT_CLAVE)=.+$/\1=********/' "$temporal/.env"
  fi
  echo "Órdenes: cd $dir && docker compose pull && docker compose up -d"
  exit 0
fi

paso "Instalar en $dir"
umask 077
mkdir -p "$dir"
if [ -f "$dir/docker-compose.yml" ] && ! cmp -s "$temporal/docker-compose.yml" "$dir/docker-compose.yml"; then
  cp "$dir/docker-compose.yml" "$dir/docker-compose.yml.anterior"
  echo "El docker-compose.yml que había queda como docker-compose.yml.anterior."
fi
cp "$temporal/docker-compose.yml" "$dir/docker-compose.yml"
cp "$temporal/.env.ejemplo" "$dir/.env.ejemplo"
chmod 644 "$dir/docker-compose.yml" "$dir/.env.ejemplo"
if [ "$env_existe" = si ]; then
  echo "Ya hay un .env: no se toca (la versión que arranca es la suya)."
else
  cp "$temporal/.env" "$dir/.env"
  chmod 600 "$dir/.env"
  echo "Configuración en $dir/.env (permisos 600)."
fi

paso "Arrancar"
cd "$dir"
docker compose pull
docker compose up -d

escucha_env="$(sed -n 's/^SETOPS_ESCUCHA=//p' .env | head -n 1)"
puerto_env="$(sed -n 's/^SETOPS_PUERTO=//p' .env | head -n 1)"
[ -n "$escucha_env" ] || escucha_env=127.0.0.1
[ -n "$puerto_env" ] || puerto_env=3000
[ "$escucha_env" != "0.0.0.0" ] || escucha_env=127.0.0.1
case "$escucha_env" in *:*) anfitrion="[$escucha_env]" ;; *) anfitrion="$escucha_env" ;; esac
direccion="http://$anfitrion:$puerto_env"

paso "Esperar a que la web conteste"
i=0
while [ "$i" -lt 60 ]; do
  if leer_url "$direccion/api/salud" 2>/dev/null | grep -q '"ok":true'; then
    printf '\nsetops está en marcha: %s\n' "$direccion"
    echo "Da de alta las estaciones en Sistema › Estaciones, con su IP: el anuncio mDNS de las cajas no"
    echo "llega dentro de Docker. Una placa nueva se graba desde el navegador:"
    echo "https://devenirmovimiento.github.io/setops/instalar/ y lo que sigue está en $direccion/empezar"
    exit 0
  fi
  i=$((i + 1))
  sleep 3
done
echo "La web no ha contestado en 3 minutos en $direccion/api/salud. Mira «docker compose logs web» en $dir." >&2
exit 1
