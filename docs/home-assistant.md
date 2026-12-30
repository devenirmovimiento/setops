# setops como app de Home Assistant

En Home Assistant OS o Supervised, setops se instala como **app** (lo que antes se llamaba
complemento o *add-on*) y su web sale en la barra lateral de Home Assistant (*ingress*). Es la
misma web que la de Docker: local, sin cuenta y con la base SQLite en los datos de la app.
Las estaciones siguen funcionando solas aunque la app esté parada.

Lo que ve quien la instala (instalación, opciones, acceso, límites) está en
[home-assistant/setops/DOCS.md](../home-assistant/setops/DOCS.md), que Home Assistant enseña
en la pestaña **Documentación** de la app. Aquí, cómo está hecha.

## Instalar

[![Abrir Home Assistant con el repositorio de setops](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fdevenirmovimiento%2Fsetops)

1. **Ajustes › Apps › Instalar app**, menú **⋮ › Repositorios**: añade
   `https://github.com/devenirmovimiento/setops` (o usa el botón de arriba).
2. Abre **setops** en la tienda, **Instalar**, pon las opciones en **Configuración** e
   **Iniciar**.
3. **Mostrar en la barra lateral** y ábrela desde ahí.

Requisitos: Home Assistant OS o Supervised (no Container ni Core, que no tienen apps), en
amd64 o aarch64 (una Raspberry Pi 4 o 5 con el sistema de 64 bits). La imagen viene hecha de
GHCR: el equipo no compila nada. Con Container o Core, o con Home Assistant en otro equipo, la
web va con Docker (`instalar.sh`) y las cajas salen igual como entidades por MQTT («Home
Assistant por MQTT» en [web/README.md](../web/README.md)). Antes de todo hace falta al menos una
caja con su firmware en la red: el recorrido entero, en «Cómo empezar» de la web
(`/empezar`, también en la [demo](https://setops.devenirmovimiento.es/empezar)).

## Piezas

| Archivo | Qué es |
|---|---|
| `repository.yaml` (raíz) | Hace del repositorio un repositorio de apps. Home Assistant lo busca en la raíz. |
| `home-assistant/setops/config.yaml` | La app: nombre, `version` (la de la web, que es la etiqueta de la imagen), `image: ghcr.io/devenirmovimiento/setops-ha`, `arch`, ingress, permisos, opciones y su esquema. |
| `home-assistant/setops/DOCS.md`, `README.md`, `CHANGELOG.md`, `translations/` | Lo que enseña Home Assistant: documentación, presentación en la tienda, cambios de la app y los nombres de las opciones. |
| `home-assistant/setops/icon.png`, `logo.png` | El icono (`npm run iconos`, de `web/src/lib/icono.ts`) y el logo (`npm run logo-home-assistant`, con sharp). |
| `web/Dockerfile`, etapa `ha` | La imagen `setops-ha`: la web compilada con la ruta marcadora y el arranque de `web/docker/ha/`. |
| `web/docker/ha/arrancar.mjs` | El arranque: opciones, ruta base, importación de una base, permisos de `/data`, broker MQTT, proxy de ingress, puerto directo y Next. |
| `web/docker/ha/ruta-base.mjs` | Cambia la ruta marcadora por la de verdad en lo compilado. |
| `web/docker/ha/salud.mjs` | La comprobación de salud de la imagen. |

## La ruta base

Home Assistant sirve la app bajo `/api/hassio_ingress/<token>/`, un token distinto en cada
instalación, y le quita ese prefijo antes de pasarle la petición (manda la ruta en la cabecera
`X-Forwarded-Prefix`, y en `X-Ingress-Path`, que se retira en 2027.12). El navegador, en cambio,
tiene que pedir todo con el prefijo delante: un enlace a `/tareas` iría a la raíz de Home
Assistant y daría 404.

Next.js pone un prefijo a todas sus direcciones con `basePath`, pero lo fija al compilar, y el
token solo se sabe al arrancar. Opciones que se miraron:

- **Reescribir las respuestas en un proxy** (nginx con `sub_filter`): frágil, porque las
  direcciones van también dentro del JavaScript, del formato RSC y de los JSON, comprimidas o
  partidas en trozos.
- **Direcciones relativas** (lo que recomienda Home Assistant): Next no las admite.
- **Compilar con una ruta marcadora y cambiarla al arrancar**: la elegida.

Cómo va:

1. La imagen `setops-ha` se compila con `SETOPS_RUTA_BASE=/__setops_ruta_base__` (y
   `SETOPS_HOME_ASSISTANT=si`, abajo). `node docker/ha/ruta-base.mjs preparar` apunta los
   archivos de lo compilado (`server.js` y `.next/`, sin `node_modules`) que llevan la
   marcadora y guarda una copia de cada uno en `.ruta-base/`. Falla si un binario la lleva o si
   cae dentro de una fila de texto RSC (`<id>:T<longitud>,…`), cuya longitud se rompería.
2. Al arrancar, `arrancar.mjs` pregunta al Supervisor (`GET http://supervisor/addons/self/info`,
   con `SUPERVISOR_TOKEN`; por eso `hassio_api: true`) la ruta de ingress (`ingress_entry`) y el
   puerto (`ingress_port`), y `aplicar` escribe los archivos desde sus copias con la marcadora
   cambiada por `<ingress_entry>/setops` en todas las formas en que sale (`/`, `\/` en las
   expresiones regulares, `\\/` dentro de JSON, `%2F`). Si queda alguna, no arranca. Con la misma
   ruta que la vez anterior no toca nada.
3. Abre el puerto de ingress con un proxy mínimo en Node (`servidorIngress`) que solo acepta
   conexiones del Supervisor (172.30.32.2; el resto, 403), pone delante la ruta de ingress que
   el Supervisor quitó y pasa la petición a Next, que escucha en `127.0.0.1` en un puerto libre.
   Pasa el flujo de avisos (SSE, `/api/eventos`) trozo a trozo, deja en su ruta un `Location`
   con la dirección interna, y lleva la raíz de ingress (`/`) a la web.
4. Deja de ser root (pasa a `setops`, uid 100) y arranca `server.js` de Next en el mismo
   proceso.

Antes de dar `/data` a `setops` importa la base de otra instalación si la hay (abajo,
«Importar una base»), y antes de arrancar Next pide el broker MQTT al Supervisor (abajo,
«Entidades por MQTT»). Con `puerto_web`, abre además el puerto directo (abajo).

¿Por qué `<token>/setops` y no solo `<token>`? Next escribe la raíz de la web sin barra final
(`/api/hassio_ingress/<token>`), y Home Assistant solo atiende las direcciones de ingress con
algo detrás del token: la portada daría 404 al volver a ella. Con el segmento `setops` la raíz
es `…/<token>/setops`, y `ingress_entry: setops` en `config.yaml` hace que el panel abra ahí.

### Lo que Next no cubre

`basePath` lo ponen solas las piezas de Next: `Link` (y el `Enlace` de la web), `router.push`,
`redirect()`, el `<Form>` de `next/form`, los estáticos de `/_next/` y los iconos y el
manifiesto que declara. Lo demás pasa por `conRutaBase()` de `web/src/lib/ruta-base.ts`:

- `<a href>`, `<form action>`, `<img src>`/`srcSet` nativos: descargas CSV, copias de la base,
  fotos del diario, formularios GET de filtros y búsqueda, la marca del error global…
- `fetch` (`/api/buscar`, `/api/salud`, el manifiesto), `new EventSource` (`/api/eventos`),
  `location.assign`/`replace`;
- las cabeceras `Location` escritas a mano (`/abrir`, `/vistas/usar`) y la redirección a
  `/entrar` de `src/proxy.ts` (que usa `nextUrl`, que ya la lleva);
- el manifiesto (`start_url`, `scope`, iconos, accesos directos) y el service worker, que con
  ruta base no se registra (dentro de Home Assistant no pinta nada, y Home Assistant tiene el
  suyo);
- las direcciones absolutas que la web arma con su origen (QR de las etiquetas, calendario,
  base del paquete de sensores), con `origenDeCabeceras`;
- las letras: `url()` relativa a `public/fuentes/` en `estilos/variables.css`, para que Next las
  empaquete en `/_next/static/media/` con la ruta base.

`web/tests/ruta-base.test.ts` repasa `src/` con el analizador de TypeScript y falla si un
elemento nativo, una de esas llamadas o una cabecera `Location` lleva una ruta sin
`conRutaBase()`, o si una hoja pide `url("/…")`. El `matcher` de `src/proxy.ts` lleva la raíz
aparte (`"/"`): con ruta base, su otro patrón no la cubre y la portada quedaría sin contraseña.

La ruta base vale también fuera de Home Assistant: `SETOPS_RUTA_BASE=/setops npm run build`
deja la web bajo `/setops` (detrás de un proxy que la sirva ahí). Sin la variable, todo queda
como antes.

## Marcos y cabeceras

Home Assistant enseña el panel en un `<iframe>` de su misma dirección. La web prohíbe los marcos
(`frame-ancestors 'none'`, `X-Frame-Options: DENY`) salvo en la imagen `setops-ha`, compilada con
`SETOPS_HOME_ASSISTANT=si`: ahí admite solo los de su misma dirección (`frame-ancestors 'self'`,
`X-Frame-Options: SAMEORIGIN`). Se decide al compilar porque Next fija las cabeceras al compilar;
la imagen `setops-web` sigue igual de estricta (`web/tests/cabeceras-seguridad.test.ts`).

## Acceso

Home Assistant solo pasa peticiones al panel con una sesión suya, y el proxy solo acepta las del Supervisor: con `host_network`
el puerto se comparte con el sistema, y sin ese filtro se podría entrar desde la LAN sin sesión.
Con el puerto directo (`puerto_web`, arriba) hay además una entrada sin Home Assistant, que solo
protege la contraseña propia. La contraseña propia de setops (`SETOPS_CLAVE`, opción `clave`) es
opcional y **por ingress no se pide**: el proxy de ingress (`cabecerasIngress` en `arrancar.mjs`)
cambia la cookie `setops_sesion` de cada petición por una recién firmada con la contraseña (el
mismo formato que `crearValorSesion` de `src/lib/sesion.ts`, comprobado en los tests), porque
por ahí solo llega quien ya tiene sesión de Home Assistant. Así la web (proxy, acciones de
servidor y rutas) ve una sesión válida sin cambiar nada en ella. El puerto directo no la
pone: allí se entra con la contraseña. Las cookies van con `path=/`, como la del tema y la
vista.

### Usuarios que no son administradores

La app lleva `panel_admin: false`: con `true` (lo de fábrica en Home Assistant) el Supervisor
responde 403 a quien no administra, y una app no puede cambiarlo con una opción. Quién entra lo
decide el proxy de ingress (`accesoDe` en `arrancar.mjs`) con `X-Remote-User-Groups`, que el
Supervisor pone desde 2026.11 tras quitar la que mande el navegador: con `system-admin`, todo; sin
él, lo que diga `acceso_usuarios`:

- `ninguno` (de fábrica): 403 con una página que dice a quién pedírselo. Nada llega a Next. El
  icono sale igual en su barra lateral: es lo que cuesta poder elegirlo.
- `ver`: el proxy añade `X-Setops-Acceso: ver` (y quita la que venga del navegador). La web
  (`src/lib/acceso.ts`) rechaza en `src/proxy.ts` todo lo que no sea GET o HEAD y, además, Sistema y
  `/api/copia`, que enseñan el token de la API y la base entera; `exigirSesion()` lo repite en cada
  acción. Tampoco cambia preferencias del dispositivo (el tema, la barra): van por POST.
- `todo`: como un administrador.

Sin la cabecera de grupos (Supervisor anterior, o Home Assistant arrancando) no se sabe quién es y
se aplica la opción: con `ninguno`, la página lo explica. La cabecera interna solo quita permisos,
así que falsearla fuera de Home Assistant no da nada.

### Puerto directo (`puerto_web`)

Con la opción `puerto_web` (0, cerrado, por defecto), `arrancar.mjs` abre además ese puerto en
`0.0.0.0` (la app usa la red del sistema: es un puerto del equipo de Home Assistant) con otro
proxy, `servidorDirecto`, que pasa las peticiones a la misma Next que el de ingress. Es para
entrar sin Home Assistant: desde la LAN (`http://<ip>:<puerto>`) o detrás de un proxy inverso
en otro equipo (Traefik, Coolify…) que publica la web con su dominio apuntando a
`<ip-de-la-pi>:<puerto>`. Una sola web, dos puertas.

- **Ruta base.** La web está compilada con la de ingress (`<ingress_entry>/setops`). Lo que la
  trae (todos los enlaces de la web) pasa tal cual; lo que no (`/`, `/tareas`, lo que se
  escribe a mano), se le pone delante (`destinoDirecto`). Las direcciones que ve el navegador
  llevan esa ruta; no hay redirección. El token de ingress que va en ella no da acceso a nada:
  Home Assistant pide su sesión aparte.
- **Sin filtro de IP.** Lo atiende para todos: lo que protege la web aquí es su contraseña
  (`clave`). Sin ella, la app arranca igual pero lo avisa en el registro, en mayúsculas. Se
  decidió no negarse a arrancar porque el uso típico es la LAN de casa, donde la imagen de
  Docker también va sin contraseña por defecto, y porque negarse dejaría la opción a medias sin
  que se vea por qué en el panel (que sí funciona). La descripción de la opción lo pide.
- **Cabeceras.** No pasan a Next las que solo pone Home Assistant (`X-Ingress-Path`,
  `X-Forwarded-Prefix`, `X-Hass-Source`, `X-Remote-User-*`) ni `X-Setops-Acceso`: por aquí cualquiera puede
  mandarlas. La IP de quien conecta va al final de `X-Forwarded-For`, como en cualquier proxy:
  detrás de Traefik, el límite de intentos de contraseña cuenta por la IP del cliente que manda
  Traefik, igual que la imagen de Docker detrás de un proxy (con el tope global de 50 fallos
  por si alguien falsea la cabecera). `X-Forwarded-Proto` y `X-Forwarded-Host` pasan: con
  HTTPS en el proxy, la cookie de sesión sale `Secure` y las direcciones absolutas (QR,
  calendario) llevan el dominio.
- **Cookies.** Todas van con `path=/` y sin dominio: valen igual en la dirección de Home
  Assistant y en la del puerto directo (en el mismo host comparten cookie, que es la misma
  porque la contraseña es la misma).
- Si el puerto está ocupado o es el de ingress, lo dice y sigue sin él.

## Importar una base

Para pasar una instalación de Docker a la app (los pasos, en DOCS.md): si existe
`/share/setops/importar.db` (`SETOPS_HA_IMPORTAR` lo cambia, para las pruebas),
`importarBase` en `arrancar.mjs`, antes de arrancar Next:

1. Comprueba que empieza por la cabecera de SQLite (`SQLite format 3\0`) y que no trae al lado
   un `importar.db-wal` con datos (copiada con la web en marcha: le faltaría lo último). Si
   no, lo dice en el registro y no toca nada.
2. La copia a `/data/setops.db.importando` y la pone en su sitio con un `rename`. La anterior
   queda como `setops.db.antes-<fecha>`, con su `-wal` como `setops.db.antes-<fecha>-wal`
   (SQLite lo encuentra con ese nombre: la copia sale entera); los `-shm` y `-journal` viejos se
   borran. Los archivos pasan a `setops`.
3. Renombra el origen a `importar.db.importada-<fecha>`: no se vuelve a importar.

Las migraciones las aplica la web al arrancar, como siempre.

## Entidades por MQTT

`services: - mqtt:want` en `config.yaml` deja a la app pedir al Supervisor el broker MQTT
(`GET http://supervisor/services/mqtt` con `SUPERVISOR_TOKEN`: `host`, `port`, `ssl`,
`username`, `password`), el del add-on Mosquitto. `arrancar.mjs` lo hace con la opción `mqtt`
encendida (por defecto) y si la persona no puso su broker en `variables` (`SETOPS_MQTT_URL`), y
lo pasa a `SETOPS_MQTT_URL`, `SETOPS_MQTT_USUARIO` y `SETOPS_MQTT_CLAVE` (`variablesMqtt`). Con
la red del sistema, el nombre interno del broker (`core-mosquitto`) puede no resolverse: si no,
usa `127.0.0.1` con el mismo puerto, que Mosquitto publica en el sistema. Sin broker (`result`
distinto de `ok`), sigue sin MQTT. Con `mqtt` apagado se quitan las `SETOPS_MQTT_*` de
`variables`.

Lo demás lo hace la web, igual que en Docker: [«Home Assistant por MQTT» en
docs/api-web.md](api-web.md#home-assistant-por-mqtt).

## Si es setops lo que se para

Las alertas las manda la web: parada ella, el silencio parece normalidad. Lo cubren tres cosas (los
detalles, en [web/README.md](../web/README.md), «Si es setops lo que se para»):

- **Las entidades pasan a no disponibles.** Con la app parada o caída, por la última voluntad (LWT)
  de `setops/disponible`; con la web viva y el recolector parado, a los 90 s; y, pase lo que pase con el
  broker, a los 15 min sin mensajes (`expire_after`). «Integraciones» genera la automatización
  `packages/setops_parado.yaml`, que avisa a los 10 min de no estar disponible
  `sensor.setops_cajas_conectadas`; vale también con el paquete `rest`. De fábrica crea una
  notificación en Home Assistant: para el móvil, cambia su acción por `notify.mobile_app_<móvil>`.
- **El latido** (`latido_url`), para que avise un programa de otro equipo si se para la Raspberry
  entera: Home Assistant se para con ella y no puede avisar.
- **El aviso al volver**, por los canales, con las horas de la parada.

## Red

`host_network: true` porque el descubrimiento por mDNS no cruza la red interna de Home
Assistant. Con la red del sistema, el puerto de ingress lo elige el Supervisor
(`ingress_port: 0`, entre 62000 y 65500) y Next escucha solo en `127.0.0.1`. Las estaciones
se alcanzan como desde cualquier equipo de la LAN (HTTP, puerto 80).

## Opciones y variables

`arrancar.mjs` lee `/data/options.json` (lo escribe el Supervisor antes de cada arranque) y lo
pasa a las variables de la web (`entornoDeOpciones`):

| Opción | Variable |
|---|---|
| `zona_horaria` | `SETOPS_TZ` (vacía: `TZ`, la del sistema, que pone el Supervisor) |
| `retencion_dias` | `SETOPS_RETENCION_DIAS` (0: sin definir) |
| `descubrir_estaciones` | `SETOPS_MDNS` |
| `acceso_usuarios` | La usa el arranque, no pasa a variable (arriba, «Usuarios que no son administradores») |
| `clave` | `SETOPS_CLAVE` |
| `carpeta_copias` | `SETOPS_COPIAS_DIR`, solo dentro de `/share` o `/data` |
| `latido_url` | `SETOPS_LATIDO_URL` (vacía: sin latido). De tipo `password`: es un secreto |
| `mqtt` | Pedir el broker al Supervisor (`SETOPS_MQTT_*`); apagada, sin MQTT |
| `puerto_web` | El puerto directo, que abre el propio arranque (0: cerrado) |
| `variables` | `SETOPS_NOMBRE=valor`, salvo las que pone la app (`SETOPS_RUTA_BASE`, `SETOPS_HOME_ASSISTANT`, `SETOPS_DB`, `SETOPS_DEMO_DB`) |

Además, siempre: `DATABASE_URL=file:/data/setops.db`, `SETOPS_FIRMWARE_DIR=/data/firmware` y
`SETOPS_BUSCAR_VERSIONES=no` (Home Assistant avisa de las versiones de la app); las dos últimas
se pueden cambiar con `variables`. Lo que no vale se ignora con un aviso en el registro de la
app; nunca impide arrancar.

## Copias de seguridad

`backup: cold`: Home Assistant para la app mientras copia sus datos, para que el SQLite (con su
WAL) salga entero. Son unos segundos; las cajas siguen solas y falta ese rato en el histórico.

Al parar la app (copia, actualización o parada desde el Supervisor), la parada es de
`arrancar.mjs`, no de Next (`NEXT_MANUAL_SIG_HANDLE`; Next sale siempre con 143 y el Supervisor
lo anota como «did not handle SIGTERM»): `parar` deja de aceptar peticiones, corta los flujos de
avisos de las páginas abiertas, espera a las peticiones en curso, cierra la base (que vuelca su
WAL) y sale con 0. Si en 10 s (`TOPE_PARADA_MS`, por debajo del `timeout: 30` de `config.yaml`)
queda alguna, la corta, lo dice en el registro y sale con 0 igual.
La copia lleva también las fotos automáticas y los timelapses (`/data/camara`); la que se descarga
de la web, no.
Las copias propias de setops (`carpeta_copias`) van en `/share` (`map: share`), fuera de las
copias de la app.

## Imagen y publicación

`web/Dockerfile` construye las dos imágenes sin emular arm64: `deps`, `fuentes`, `build` y
`build-ha` corren en la arquitectura de la máquina (`--platform=$BUILDPLATFORM`), y las finales
solo copian. Lo nativo, sharp, se cambia por el de la arquitectura de destino
(`web/docker/nativos.sh`, que baja `@img/sharp-linuxmusl-<cpu>` y su libvips con
`npm install --cpu --os --libc`). El usuario `setops` (uid 100, gid 101) se crea en otra etapa y
se copia con `/etc/passwd`. La etapa `ha` lleva las etiquetas `io.hass.type=app` e
`io.hass.version` (no `io.hass.arch`: la misma etapa sale para las dos arquitecturas y el
Supervisor no la usa en las apps) y arranca como root para dar `/data`
(de root, la monta el Supervisor) a `setops` antes de dejar de serlo.

`scripts/publicar.sh web-vX.Y.Z` construye y sube `ghcr.io/devenirmovimiento/setops-ha:X.Y.Z`
junto a `setops-web`. La `version` de `config.yaml` es la de la web
(`scripts/comprobar-version.mjs` falla si no coincide): se sube en el mismo PR que
`web/package.json`. Home Assistant lee `config.yaml` de `main`, así que desde que se fusiona
ese PR hasta que `publicar.sh` sube la imagen, quien actualice verá un error al bajarla:
publica justo después de fusionar. El paquete `setops-ha` de GHCR tiene que ser público
(la primera vez sale privado: *Package settings › Change visibility*).

## Probarla sin Home Assistant

```sh
cd web
SETOPS_RUTA_BASE=/__setops_ruta_base__ SETOPS_HOME_ASSISTANT=si npm run build
mkdir -p /tmp/ha-app && cp -r .next/standalone/. /tmp/ha-app/ && cp -r .next/static /tmp/ha-app/.next/ && cp -r public /tmp/ha-app/
node docker/ha/ruta-base.mjs preparar /tmp/ha-app
echo '{"variables":["SETOPS_DEMO=si"]}' > /tmp/opciones.json
SETOPS_HA_ENTRADA=/api/hassio_ingress/prueba SETOPS_HA_PUERTO=8099 SETOPS_HA_CLIENTES=127.0.0.1 \
  SETOPS_HA_APP=/tmp/ha-app SETOPS_HA_OPCIONES=/tmp/opciones.json node docker/ha/arrancar.mjs
```

`SETOPS_HA_ENTRADA` y `SETOPS_HA_PUERTO` evitan preguntar al Supervisor y `SETOPS_HA_CLIENTES`
cambia las IP admitidas. Con `"puerto_web":8100` en las opciones, `http://127.0.0.1:8100/` abre la
web sin nada delante; con `SETOPS_HA_IMPORTAR=/tmp/importar.db` se prueba la importación, y con
`"variables":["SETOPS_MQTT_URL=mqtt://127.0.0.1:1883"]` (sin demo), MQTT contra un broker local
(sin `SUPERVISOR_TOKEN` no se pregunta por el de Home Assistant); `SETOPS_HA_ESTADO` cambia el archivo que deja para la comprobación de salud (por defecto `/tmp/setops-ha.json`). Delante hace falta algo que haga de Home Assistant: que atienda
`/api/hassio_ingress/prueba/<ruta>` y lo pase a `127.0.0.1:8099/<ruta>`. Con la imagen:
`docker build --target ha -t setops-ha web/` y el mismo entorno con `-e`.
