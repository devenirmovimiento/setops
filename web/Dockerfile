# Imagen de la web de setops para un servidor siempre encendido (Coolify, docker compose).
# Multietapa: dependencias, compilación con salida `standalone` de Next.js y una imagen
# final mínima que corre como usuario sin privilegios.
#
#   docker build -t setops-web .
#   docker run -p 3000:3000 -v setops-datos:/data setops-web
#
# La etapa `ha` es la imagen de la app de Home Assistant (home-assistant/setops/,
# docs/home-assistant.md), compilada con la ruta marcadora que se cambia al arrancar:
#
#   docker build --target ha -t setops-ha .
#
# Varias arquitecturas sin emulación: lo que compila (npm ci, next build) corre en la de la
# máquina que construye (`$BUILDPLATFORM`) y las imágenes finales no ejecutan nada (solo
# copian), así que `docker buildx build --platform linux/amd64,linux/arm64` no necesita QEMU.
# Lo único nativo que va en la imagen, sharp (las miniaturas de las fotos), se cambia por el
# de la arquitectura de destino (docker/nativos.sh), y ffmpeg, para los timelapses, se baja ya
# para ella (docker/ffmpeg.sh).
#
# Node 22.13 o posterior: la base de datos usa `node:sqlite`, sin módulos nativos.

ARG NODE_VERSION=22-alpine

FROM --platform=$BUILDPLATFORM docker.io/library/node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# El código y sus dependencias, común a las dos compilaciones.
FROM --platform=$BUILDPLATFORM docker.io/library/node:${NODE_VERSION} AS fuentes
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Avisos de licencias de los paquetes de npm que van en la imagen (los de producción).
RUN node scripts/avisos-terceros.mjs /app/AVISOS-DE-TERCEROS.txt
# CHANGELOG.md para /sistema/novedades, si viene en el contexto (scripts/publicar.sh lo copia).
RUN mkdir -p /app/notas && if [ -f CHANGELOG.md ]; then cp CHANGELOG.md /app/notas/; fi

FROM fuentes AS build
ARG TARGETARCH
# La compilación no debe tocar /data: deja su base temporal dentro de la etapa.
RUN SETOPS_DB=/tmp/build.db SETOPS_MDNS=no npm run build
RUN sh docker/nativos.sh /app/.next/standalone "$TARGETARCH"

FROM fuentes AS build-ha
ARG TARGETARCH
# Con la ruta marcadora (docker/ha/ruta-base.mjs) y admitiendo el marco de Home Assistant.
RUN SETOPS_DB=/tmp/build.db SETOPS_MDNS=no SETOPS_RUTA_BASE=/__setops_ruta_base__ SETOPS_HOME_ASSISTANT=si npm run build
RUN sh docker/nativos.sh /app/.next/standalone "$TARGETARCH"
# Lo que se cambia al arrancar: el servidor y lo compilado, con los estáticos ya en su sitio.
RUN cp -r .next/static .next/standalone/.next/static \
    && node docker/ha/ruta-base.mjs preparar /app/.next/standalone

# ffmpeg de la arquitectura de destino, en su propia carpeta, para los timelapses.
FROM --platform=$BUILDPLATFORM docker.io/library/node:${NODE_VERSION} AS ffmpeg
ARG TARGETARCH
COPY docker/ffmpeg.sh /ffmpeg.sh
RUN sh /ffmpeg.sh /ffmpeg "$TARGETARCH"

# El usuario sin privilegios (uid 100, gid 101, los de siempre: los volúmenes de antes siguen
# siendo suyos) y carpetas vacías para /data y /app (su casa), suyas. En la arquitectura que
# construye: en la final no se ejecuta nada.
FROM --platform=$BUILDPLATFORM docker.io/library/node:${NODE_VERSION} AS usuario
RUN addgroup -S -g 101 setops && adduser -S -u 100 -G setops -h /app setops && mkdir -p /vacio/data /vacio/app

# La app de Home Assistant. Arranca como root (la carpeta /data que monta el Supervisor es
# suya), se la da a `setops` y deja de ser root antes de arrancar Next (docker/ha/arrancar.mjs).
#
# Lleva io.hass.type e io.hass.version; io.hass.arch no, porque la misma etapa sale para las dos
# arquitecturas y el Supervisor no la usa en las apps (la ponen sus herramientas de compilar).
FROM docker.io/library/node:${NODE_VERSION} AS ha
ARG VERSION=dev
LABEL org.opencontainers.image.licenses="MIT" \
      io.hass.type="app" \
      io.hass.version="${VERSION}"
COPY --from=usuario /etc/passwd /etc/group /etc/shadow /etc/
COPY --from=usuario --chown=setops:setops /vacio/ /
COPY --from=ffmpeg /ffmpeg/ /
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL=file:/data/setops.db \
    SETOPS_MDNS=si
# De `setops`, como en la otra imagen (Next escribe su caché en .next/cache).
COPY --from=build-ha --chown=setops:setops /app/.next/standalone ./
COPY --from=build-ha --chown=setops:setops /app/public ./public
COPY LICENSE ./LICENSE
COPY --from=build-ha /app/AVISOS-DE-TERCEROS.txt ./AVISOS-DE-TERCEROS.txt
COPY --from=build-ha /app/notas/ ./
COPY docker/ha/ ./ha/
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["node", "/app/ha/salud.mjs"]
ENTRYPOINT ["node", "/app/ha/arrancar.mjs"]

FROM docker.io/library/node:${NODE_VERSION} AS runtime
LABEL org.opencontainers.image.licenses="MIT"
# Usuario sin privilegios, y el volumen de datos y la carpeta de la web, suyos.
COPY --from=usuario /etc/passwd /etc/group /etc/shadow /etc/
COPY --from=usuario --chown=setops:setops /vacio/ /
COPY --from=ffmpeg /ffmpeg/ /
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_URL=file:/data/setops.db \
    SETOPS_MDNS=no

COPY --from=build --chown=setops:setops /app/.next/standalone ./
COPY --from=build --chown=setops:setops /app/.next/static ./.next/static
# Los iconos del manifiesto, las letras y las capturas de la portada (public/): la salida standalone no los copia sola.
COPY --from=build --chown=setops:setops /app/public ./public
# La licencia de setops (web/LICENSE, copia de la de la raíz: el contexto es web/) y los
# avisos de terceros: /app/LICENSE y /app/AVISOS-DE-TERCEROS.txt.
COPY LICENSE ./LICENSE
COPY --from=build /app/AVISOS-DE-TERCEROS.txt ./AVISOS-DE-TERCEROS.txt
COPY --from=build /app/notas/ ./
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/setops-entrypoint
# Restauración de la copia de antes de actualizar, que lanza el actualizador si una versión
# nueva no arranca (docker/restaurar.sh).
COPY --chmod=755 docker/restaurar.sh /usr/local/bin/setops-restaurar

USER setops
VOLUME ["/data"]
EXPOSE 3000

# El margen de arranque es para el modo demo, que no responde hasta que acaba de sembrar (README.md,
# «Modo demo»). A una web normal no la retrasa: en cuanto una comprobación sale bien, está sana.
HEALTHCHECK --interval=30s --timeout=5s --start-period=300s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/salud').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["setops-entrypoint"]
CMD ["node", "server.js"]
