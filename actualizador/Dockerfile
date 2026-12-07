# Actualizador de setops: un servidor HTTP mínimo (Node, sin dependencias) con la CLI de
# Docker y su complemento de Compose, que cambia la versión de la web cuando ella se lo
# pide. Va en una red interna de Compose, sin puertos publicados (instalacion/docker-compose.yml).
#
#   docker build --build-arg VERSION=X.Y.Z -t setops-actualizador actualizador/

ARG NODE_VERSION=22-alpine
FROM node:${NODE_VERSION}
ARG VERSION=desarrollo
LABEL org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.title="setops-actualizador"

# docker-cli y docker-cli-compose están en el repositorio «community» de Alpine.
RUN apk add --no-cache docker-cli docker-cli-compose

WORKDIR /app
COPY logica.mjs servidor.mjs ./

# Sistema de archivos de solo lectura en el Compose: la configuración de la CLI de Docker
# va a /tmp (un tmpfs). La versión propia no se llama SETOPS_ACTUALIZADOR_VERSION: esa es la
# del .env, que el actualizador reescribe al relevarse.
ENV NODE_ENV=production \
    HOME=/tmp \
    DOCKER_CONFIG=/tmp/.docker \
    SETOPS_VERSION_PROPIA=${VERSION}

# El usuario lo pone el Compose (el dueño de la carpeta de la instalación, con el grupo del
# socket de Docker); sin él, uno sin privilegios.
USER node
EXPOSE 8080
ENTRYPOINT ["node", "/app/servidor.mjs"]
