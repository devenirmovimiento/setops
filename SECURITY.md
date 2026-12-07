# Seguridad

setops controla aparatos que calientan y mojan, y está pensado para una **red privada**
(la LAN de las cajas o una VPN como Tailscale). **No expongas a internet ni las
estaciones ni la web**: nada de puertos abiertos en el router ni dominios públicos. La
única excepción prevista es el **modo demo** (`SETOPS_DEMO`, como
`https://setops.devenirmovimiento.es`): sin datos ni estaciones reales (siembra su propia
base desechable y simula las cajas dentro del proceso), rechaza en el servidor toda petición
que no sea `GET` o `HEAD` y no entrega la base.

## Qué sale de tu red

- **Comprobación de versiones**: una vez al día la web pregunta a la API pública de GitHub
  si hay una versión nueva. No envía ningún dato de la instalación (ni credenciales ni
  identificador). Se apaga con `SETOPS_BUSCAR_VERSIONES=no`.
- **Firmware de una release**: solo cuando la persona lo pide (o al actualizar con el
  botón), la web baja el binario de la release de GitHub y comprueba su `SHA256SUMS`.
- Nada más: ni telemetría ni cuentas.

## El actualizador

El botón «Actualizar» de `/sistema` usa un contenedor aparte, **opcional**
(`instalacion/docker-compose.yml`, perfil `actualizador`), que tiene acceso al socket de
Docker, **lo que equivale a root en el servidor**. Para acotarlo: no publica puertos, vive
en una red interna que solo comparte con la web, exige un token de al menos 32 caracteres,
solo sabe «actualizar a una versión publicada mayor que la instalada» y «volver a la
anterior», no ejecuta órdenes por un intérprete, corre con el sistema de archivos de solo
lectura y sin capacidades, y hace una copia de la base antes de cambiar nada. Aun así, quien
controle la cuenta que publica las imágenes en GHCR controla lo que se instala con el botón:
ni las imágenes ni el firmware van firmados. Si no quieres darle ese poder, no lo actives y
actualiza a mano con `docker compose pull && docker compose up -d`.

## Qué protege

- **Salvaguardas físicas en el firmware**, que no dependen de la web ni de la red y no se
  pueden desactivar desde la API: tiempo máximo encendido de cada actuador (con un tope
  que la API no deja subir) y pausa posterior, nebulización y calor apagados sin SHT45,
  bloqueo del actuador sin efecto (p. ej. depósito vacío) y perro guardián. Detalle en
  [docs/api.md](docs/api.md), «Comportamiento ante fallos».
- **Actualización por WiFi**: desactivada de fábrica; solo funciona si se pone una
  contraseña en el portal de la estación.
- **Token de las escrituras** (opcional, apagado de fábrica): pide esa misma contraseña
  para cambiar consignas o ajustes y para calibrar el CO₂.
- **Contraseña de la web** (opcional, `SETOPS_CLAVE`): pide sesión para ver y cambiar
  cosas, con límite de intentos. Ver [web/README.md](web/README.md).
- **Token de la API de lectura** (opcional, `SETOPS_API_TOKEN`): con la contraseña puesta,
  deja leer `/api/v1` a una integración sin sesión; no abre nada más. Ver
  [docs/api-web.md](docs/api-web.md).

## Qué no protege

- **No hay TLS.** La web y las estaciones hablan HTTP: contraseñas, token y cookie de
  sesión viajan en claro y quien escuche el tráfico puede leerlos. Detrás de un proxy con
  HTTPS se cifra el tramo del navegador a la web, no el de la web a las estaciones.
- **De fábrica no hay autenticación**: cualquiera en la red puede cambiar las consignas
  (dentro de sus rangos) y usar la web. Leer una estación (`GET`) sigue abierto aunque se
  active el token.
- **El portal de configuración** de la estación es una red WiFi abierta salvo que se
  compile con `PORTAL_CLAVE`. Se abre al pulsar BOOT, sin WiFi configurada o tras un
  minuto sin conexión; quien esté cerca entonces puede cambiar la WiFi y el nombre, y
  poner una contraseña de actualización si aún no hay ninguna guardada. Con una guardada,
  cambiarla, quitarla o tocar la casilla del token pide la actual.
- **La web puede guardar la contraseña de actualización** de una estación, si la persona
  lo pide, para actualizar su firmware con un clic o sola. Se guarda en claro en la base de
  datos de la web (como el token de las escrituras): quien pueda leer esa base o su copia
  de seguridad puede cargar un firmware en esa estación. No se guarda si no se pide, no sale
  en ninguna página y «Olvidar la contraseña» la borra.
- **El firmware no va firmado**: quien tenga la contraseña de actualización puede cargar
  cualquier firmware, también uno sin salvaguardas.
- **Acceso físico y datos guardados**: la placa no cifra su memoria, y la web guarda en
  claro en SQLite los tokens de las estaciones. Protege la placa, la base de datos y sus
  copias como protegerías esas contraseñas.
- **Las salvaguardas son de software**: no cubren un MOSFET en cortocircuito, un mal
  cableado ni una fuente defectuosa. No sustituyen a un montaje eléctrico seguro (ver
  [docs/hardware.md](docs/hardware.md)). Hoy se comprueban con tests nativos; las pruebas
  con hardware están pendientes ([hoja de ruta](docs/roadmap.md)).

## Cómo avisar de un fallo

**No publiques los detalles en un issue, un PR ni una discusión.**

1. En el repositorio de GitHub, entra en la pestaña **Security** y usa **Report a
   vulnerability** (aviso privado).
2. Si no aparece ese botón, abre un issue que solo diga que tienes un aviso de seguridad
   y pide un canal privado, sin detalles.

Cuenta qué versión del firmware o de la web usas, cómo reproducirlo y qué permite hacer.
No incluyas contraseñas ni datos de tu red. Es un proyecto personal: no hay plazos de
respuesta garantizados. Las correcciones se hacen sobre la última versión.

Los fallos que no son de seguridad van en un issue normal (ver
[CONTRIBUTING.md](CONTRIBUTING.md)).
