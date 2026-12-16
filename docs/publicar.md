# Publicar una versión

Para quien mantiene setops: cómo se publican el firmware y la web. Para instalar lo publicado,
mira «Cómo empezar» en la web (`/empezar`, también en la
[demo](https://setops.devenirmovimiento.es/empezar)).

El firmware y la web se versionan por separado y se publican a mano, sin GitHub Actions,
con `scripts/publicar.sh` desde un PC con [`gh`](https://cli.github.com/) y Docker con
`buildx` y sesión iniciada en GHCR. Las dos tienen GitHub Release: la del firmware con el
binario para WiFi y la imagen completa para USB; la de la web con
`instalacion/docker-compose.yml`, `.env.ejemplo`, `instalar.sh` y `SHA256SUMS`. Las imágenes
`setops-web`, `setops-ha` (la [app de Home Assistant](home-assistant.md)) y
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
   de [CHANGELOG.md](../CHANGELOG.md) a una sección `## Firmware 0.4.0 — <fecha>`, que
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
[firmware/README.md](../firmware/README.md); la web, en «Instalar desde lo publicado» de
[web/README.md](../web/README.md).
