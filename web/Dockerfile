# Imagen de la web de setops para un servidor siempre encendido (Coolify, docker compose).
# Multietapa: dependencias, compilación con salida `standalone` de Next.js y una imagen
# final mínima que corre como usuario sin privilegios.
#
#   docker build -t setops-web .
#   docker run -p 3000:3000 -v setops-datos:/data setops-web
#
# Node 22.13 o posterior: la base de datos usa `node:sqlite`, sin módulos nativos.

ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:${NODE_VERSION} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# La compilación no debe tocar /data: deja su base temporal dentro de la etapa.
RUN SETOPS_DB=/tmp/build.db SETOPS_MDNS=no npm run build

FROM node:${NODE_VERSION} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_URL=file:/data/setops.db \
    SETOPS_MDNS=no

# Usuario sin privilegios y el volumen de datos, suyo.
RUN addgroup -S setops && adduser -S -G setops -h /app setops \
    && mkdir -p /data && chown setops:setops /data

COPY --from=build --chown=setops:setops /app/.next/standalone ./
COPY --from=build --chown=setops:setops /app/.next/static ./.next/static
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/setops-entrypoint

USER setops
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/salud').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["setops-entrypoint"]
CMD ["node", "server.js"]
