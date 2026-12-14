# setops

Estaciones automatizadas de cultivo de setas: dos cajas de fructificación con un ESP32
que controla la humedad, el aire fresco y la temperatura, y una web en Next.js que se
ejecuta en local para monitorizarlas y ajustarlas.

## Piezas del sistema

```
 caja 1 ─ ESP32 ─┐                       ┌─ panel en tiempo real
                 ├─ WiFi (LAN, HTTP) ─── web Next.js local ─┼─ histórico (SQLite)
 caja 2 ─ ESP32 ─┘                       └─ consignas por caja
```

- **`firmware/`**: PlatformIO + framework Arduino para ESP32 DevKit de 38 pines.
  Cada estación funciona sola aunque la web esté apagada: el lazo de control corre en
  el ESP32 y las consignas quedan en su memoria (NVS). El ciclo día y noche de consignas lo
  lleva la placa desde el firmware 0.27.0 (sigue cambiando de tramo con la web parada). Lo que
  sí depende de la web son los cambios de fase programados (y, con un firmware anterior, ese
  ciclo): con la web parada, la caja se queda con las últimas consignas que recibió. Expone una API HTTP JSON en la LAN
  y se anuncia por mDNS (`setops-<nombre>.local`, servicio `_setops._tcp`). El contrato
  de esa API está en [docs/api.md](docs/api.md).
- **`web/`**: Next.js (App Router, TypeScript). Se ejecuta en local con `npm run dev` o
  `npm start`, o en un servidor como contenedor Docker (`web/Dockerfile`). Descubre o da de alta estaciones por IP o mDNS, guarda el histórico en
  SQLite y permite cambiar las consignas. Incluye un simulador de estación para desarrollar
  sin hardware. La guía de construcción de una estación, de la caja vacía a la caja en marcha, está
  en la propia web (`/construir`). Instalación:
  [web/README.md](web/README.md).
- **`docs/`**: [materiales, pines y esquemas de conexión](docs/hardware.md), la
  [API entre firmware y web](docs/api.md), la [API de lectura de la web](docs/api-web.md)
  para integraciones como Home Assistant, la [solución de problemas y el
  mantenimiento](docs/problemas.md) y la [hoja de ruta](docs/roadmap.md). Lo que
  cambia en cada versión, en [CHANGELOG.md](CHANGELOG.md).
- **CI**: el proyecto no usa GitHub Actions. Un verificador propio, fuera del repo,
  comprueba cada PR y cada push a `main` y publica el resultado como estado de commit
  `ci/propio`: compila el firmware (`pio run -e esp32dev`) y pasa sus tests nativos
  (`pio test -e native`), y en la web pasa `npm run typecheck`, `lint`, `test` y `build`.
  `node scripts/comprobar-version.mjs` comprueba que las versiones están alineadas (ver
  «Publicar una versión»).
  Son los mismos comandos de [AGENTS.md](AGENTS.md): ejecútalos en local antes de abrir
  un PR.

**Red**: la web tiene que poder llegar a las estaciones (HTTP, puerto 80); las estaciones
no necesitan llegar a la web, porque la conexión nunca la inician ellas.

## Instalar

Para instalar setops en un servidor de tu red (un mini PC, una Raspberry Pi, un NAS con
Docker), baja `instalar.sh`, **léelo** y ejecútalo:

```sh
curl -fsSLO https://raw.githubusercontent.com/devenirmovimiento/setops/main/instalar.sh
less instalar.sh
sh instalar.sh
```

Pregunta lo justo (dónde escucha, la zona horaria, si quieres contraseña y si instalas el
actualizador), baja la última versión publicada y la arranca con Docker Compose. Luego, en
`/sistema`, la web avisa de las versiones nuevas y, con el actualizador, se actualiza con un
botón (copia de la base antes y vuelta atrás si no arranca). Sin Docker, desde un clon:
`scripts/actualizar.sh`. Detalle en [web/README.md](web/README.md), «Instalar desde lo
publicado». El firmware de las placas, la primera vez por USB con la imagen completa de la
release (`firmware/README.md`) o desde el navegador con el
[instalador web](https://devenirmovimiento.github.io/setops/instalar/); después se actualizan solas por WiFi desde la web.

**Con Home Assistant** (HA OS o Supervised): setops se instala como app, con su panel en la
barra lateral de Home Assistant. En **Ajustes › Apps › Instalar app › ⋮ › Repositorios**,
añade `https://github.com/devenirmovimiento/setops`, instala **setops** y ábrelo desde la
barra. Detalle, opciones y límites en [docs/home-assistant.md](docs/home-assistant.md).

**Demo**: [setops.devenirmovimiento.es](https://setops.devenirmovimiento.es), con datos de
ejemplo y estaciones simuladas, de solo lectura.

## Publicar una versión

El firmware y la web se versionan por separado y se publican a mano, sin GitHub Actions,
con `scripts/publicar.sh` desde un PC con [`gh`](https://cli.github.com/) y Docker con
`buildx` y sesión iniciada en GHCR. Las dos tienen GitHub Release: la del firmware con el
binario para WiFi y la imagen completa para USB; la de la web con
`instalacion/docker-compose.yml`, `.env.ejemplo`, `instalar.sh` y `SHA256SUMS`. Las imágenes
`setops-web`, `setops-ha` (la [app de Home Assistant](docs/home-assistant.md)) y
`setops-actualizador` se publican para `linux/amd64` y `linux/arm64` (`SETOPS_PLATAFORMAS`
cambia la lista; `--en-seco` con varias pide un builder `docker-container`: `docker buildx
create --use`). Las dos de la web no necesitan emular arm64 (compilan en la arquitectura de
la máquina y no ejecutan nada en la de destino); la del actualizador sí: sin la emulación de
arm64 registrada, `SETOPS_PLATAFORMAS_ACTUALIZADOR=linux/amd64`. `--desde-dist` publica el firmware ya
compilado en `dist/`. Cada versión vive en varios archivos, que tienen que coincidir:

| Pieza | Archivos con la versión | Etiqueta | Se publica como |
|---|---|---|---|
| Firmware | `firmware/include/config.h` (`SETOPS_VERSION`) y `firmware/lib/setops_core/library.json` | `firmware-vX.Y.Z` | GitHub Release con la aplicación, la imagen completa, `LICENSE`, los avisos de terceros, la fuente del núcleo Arduino (LGPL) y `SHA256SUMS` |
| Web | `web/package.json`, `web/package-lock.json` y `home-assistant/setops/config.yaml` (`version`) | `web-vX.Y.Z` | Imágenes `ghcr.io/devenirmovimiento/setops-web:X.Y.Z` y `setops-ha:X.Y.Z` (la app de Home Assistant), y `:latest`, con `LICENSE` y los avisos de terceros en `/app` |

El simulador de la web anuncia la versión del firmware que lee de `config.h`, con el
sufijo `-sim`. `node scripts/comprobar-version.mjs` (o `npm run comprobar-version` en
`web/`) falla si alguna no coincide, y también si HEAD tiene una etiqueta
`firmware-v*` o `web-v*` que no es la versión de los archivos. Con `--base <ref>` (p. ej.
`--base origin/main`) falla además si `firmware/src`, `firmware/lib` o `firmware/include`
han cambiado respecto a esa referencia y la versión del firmware no es mayor que la suya.

La versión del firmware sube en cada PR que toca su código, no al publicar: así dos
placas con firmwares distintos no dicen la misma.

Pasos, p. ej. para el firmware 0.4.0:

1. En un PR: sube la versión en sus archivos si no lo está ya (en la web, `npm version
   X.Y.Z --no-git-tag-version` dentro de `web/` cambia los dos de `web/`, y `version` de
   `home-assistant/setops/config.yaml` va a mano) y pasa lo de «Sin publicar»
   de [CHANGELOG.md](CHANGELOG.md) a una sección `## Firmware 0.4.0 — <fecha>`, que
   serán las notas de la release. Fusiónalo.
2. Etiqueta `main` y sube la etiqueta:
   `git checkout main && git pull && git tag firmware-v0.4.0 && git push origin firmware-v0.4.0`.
3. Prueba sin publicar nada: `scripts/publicar.sh --en-seco firmware-v0.4.0`. Comprueba
   versiones y CHANGELOG, compila y deja los archivos en `dist/firmware-v0.4.0/` (o, en la
   web, construye la imagen) y dice qué publicaría.
4. Publica: `scripts/publicar.sh firmware-v0.4.0`. Exige que la etiqueta apunte a HEAD,
   esté en `origin` y no haya cambios sin commit.
5. Solo el firmware: el script deja además la imagen completa en el instalador desde el
   navegador (`docs/instalar/firmware/` y `docs/instalar/manifest.json`, con
   `scripts/instalador-web.mjs`). Haz commit y súbelo a `main`, como dice al terminar:
   GitHub Pages sirve la carpeta `docs/` de `main` (se activa una vez en *Settings › Pages*,
   «Deploy from a branch», `main` y `/docs`; sin workflow) y la página queda en
   `https://devenirmovimiento.github.io/setops/instalar/`. La imagen va junto a la página y
   no enlazada a la release porque las descargas de las releases no mandan cabeceras CORS.

Credenciales: el script no guarda ni pide ninguna. Para el firmware basta `gh auth
login`; para la web, `gh auth refresh -s write:packages` y después
`gh auth token | docker login ghcr.io -u <tu-usuario> --password-stdin`. Si falta `gh`,
Docker o la sesión, el script lo dice y para.

Instalar desde lo publicado: el firmware, en «Desde una versión publicada» de
[firmware/README.md](firmware/README.md); la web, en «Instalar desde lo publicado» de
[web/README.md](web/README.md).

## Estado y hoja de ruta

El firmware (0.21.1, pendiente de publicar) y la web tienen tests, y la web se prueba con
un simulador de estación. El firmware se ha flasheado en una placa real, todavía sin sensores ni actuadores cableados: el control no está probado
con hardware. Lo que falta y lo que se ha descartado está en
[docs/roadmap.md](docs/roadmap.md).

## Contribuir y seguridad

Cómo montar el entorno y qué comprobar antes de un PR: [CONTRIBUTING.md](CONTRIBUTING.md).
Qué protege el sistema, qué no y cómo avisar de un fallo: [SECURITY.md](SECURITY.md).

## Licencia

- **Código** (`firmware/`, `web/`, `scripts/`): [MIT](LICENSE).
- **Documentación** (`docs/`, los README, la guía de construcción, esquemas e imágenes):
  [CC BY-SA 4.0](docs/LICENSE).

Las dependencias de terceros conservan sus propias licencias. Lo que se publica las lleva
consigo: cada Release del firmware incluye `LICENSE`, `AVISOS-DE-TERCEROS.txt` (lo genera
`firmware/tools/avisos-terceros.mjs`) y la fuente del núcleo Arduino-ESP32, que es
LGPL-2.1 y va enlazado de forma estática; la imagen de la web lleva en `/app` el
`LICENSE` y los avisos de sus paquetes de npm (`web/scripts/avisos-terceros.mjs`). Como
la imagen se construye con `web/` de contexto, `web/LICENSE` es una copia de la de la
raíz; un test comprueba que no se separan.

## Control

| Actuador | Controla | Regla inicial |
|---|---|---|
| Atomizadores ultrasónicos | Humedad relativa (SHT45) | Histéresis: encender por debajo de la consigna − banda |
| Ventilador que mete aire por el filtro HEPA (sobrepresión), con salida pasiva enfrente | CO₂ (SCD40) | Ciclo mínimo de renovación + extra si CO₂ > consigna |
| Calentador de tela | Temperatura | Histéresis, con tiempo máximo encendido de seguridad |

Valores de partida para fructificación (gírgola u ostra, *Pleurotus*): HR 85–95 %,
CO₂ < 800 ppm, 18–24 °C. Cada caja tiene su propio perfil.

Hardware y lista de materiales: [docs/hardware.md](docs/hardware.md).
