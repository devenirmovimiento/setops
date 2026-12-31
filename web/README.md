# setops — web

Web local para ver y gestionar las estaciones de setops: lista las estaciones de la red,
muestra su estado en tiempo real y guarda los datos en un SQLite del propio equipo. No
usa servicios en la nube ni cuentas. Next.js (App Router) y TypeScript.

Las estaciones funcionan sin la web: si la apagas, las cajas siguen controlando la
humedad, el CO₂ y la temperatura. La web habla con ellas por la API de
[`docs/api.md`](../docs/api.md). Si algo no funciona, y para el mantenimiento periódico de
las cajas: [solución de problemas](../docs/problemas.md).

## Requisitos

- **Node.js 22.13 o posterior** (22 LTS o 24 LTS). La base de datos usa el módulo
  `node:sqlite` que trae Node, así que no hay nada nativo que compilar.
- Las estaciones y el equipo que ejecuta la web, en la misma red local.

Al arrancar, Node avisa de que `SQLite is an experimental feature`: es normal en Node 22 y
no afecta al funcionamiento.

### Linux

Con el gestor de paquetes de la distribución o con [nvm](https://github.com/nvm-sh/nvm):

```sh
nvm install 22
```

Para que el equipo resuelva nombres `setops-caja1.local` hace falta Avahi con
`nss-mdns` (en Debian/Ubuntu: `sudo apt install avahi-daemon libnss-mdns`; en Fedora ya
viene). Si el cortafuegos filtra mDNS, ábrelo: `sudo firewall-cmd --add-service=mdns
--permanent && sudo firewall-cmd --reload` (Fedora) o `sudo ufw allow 5353/udp` (Ubuntu).

### macOS

Con [Homebrew](https://brew.sh): `brew install node@22`, o el instalador de
[nodejs.org](https://nodejs.org). mDNS (Bonjour) viene de serie. La primera vez que
arranques la web, macOS puede preguntar si permites conexiones entrantes a `node`:
acepta, o el descubrimiento automático no verá las estaciones.

### Windows

Instala Node 22 LTS desde [nodejs.org](https://nodejs.org) o con
`winget install OpenJS.NodeJS.LTS`. Los comandos de abajo valen igual en PowerShell. Al
arrancar, el Firewall de Windows preguntará si `node.exe` puede usar la red: permite
**redes privadas**, o no llegarán los anuncios mDNS. Windows 10 y 11 resuelven nombres
`.local`; si alguno no resuelve, da de alta la estación por IP.

## Instalar y arrancar

```sh
cd web
npm install
npm run build
npm start          # http://localhost:3000
```

Para desarrollar, con recarga en caliente: `npm run dev`.

Para otro puerto: `npm start -- -p 8080`. Para verla desde otros equipos de la LAN, abre
`http://<ip-de-este-equipo>:3000` (Next escucha en todas las interfaces).

### Base de datos y migraciones

No hay que preparar nada: al arrancar (`npm start` o `npm run dev`) la web crea
`web/datos/setops.db` si no existe y aplica las migraciones pendientes, antes de atender
peticiones. El histórico
ocupa unos 165 bytes por estación y minuto: unos 90 MB al año por estación. Para guardarla en
otro sitio, define `SETOPS_DB` con la ruta del archivo:

```sh
SETOPS_DB=/var/lib/setops/setops.db npm start          # Linux y macOS
$env:SETOPS_DB="C:\setops\setops.db"; npm start       # Windows (PowerShell)
```

También vale `DATABASE_URL` con una URL de SQLite (`file:/data/setops.db`), que es lo que
usa la imagen Docker; `SETOPS_DB` manda si están las dos. Un `DATABASE_URL` de otro motor
(`postgresql://…`) se ignora.

Las migraciones están en `src/lib/db/migraciones.ts`. Para cambiar el esquema se añade
una al final con el siguiente número; las ya publicadas no se tocan.

La 38 guarda la **composición** de cada estación que la placa no sabe (`src/lib/composicion.ts`):
`composicion_piezas` (qué pieza del catálogo hay en cada salida o sensor, con su rol —carga,
conmutador o sensor—, modelo y notas), `composicion_cambios` (historial: fecha, elemento,
antes y después en JSON, origen `web` o `estacion` y `probado_en`) y `composicion_vista` (la
última composición vista de cada estación, para notar los cambios que no pasan por la web).

La 39 guarda la **actividad de las salidas añadidas** (capacidad `salidas_extra`:
`atomizador_c`, `ventilador_int`, `luz`…; `src/lib/historico.ts`): las cuatro de siempre
siguen en sus columnas `<id>_on` de `lecturas`, y las demás van en la tabla estrecha
`actividad_salidas` (una fila por salida instalada y minuto, con el mismo `ts` que su lectura,
su `funcion`, la `fraccion` encendida y la `carga` si la placa da su potencia) y en su
resumen por hora `actividad_salidas_hora` (como `lecturas_hora`: medias con su `_n`). Además
rehace `consumo_salidas` sin el `CHECK` de los cuatro ids (tabla nueva, copia, borrado y
renombrado, en la misma transacción), para poner la potencia y el caudal de las añadidas.
Una estación sin salidas añadidas no escribe nada en las tablas nuevas.

La 40 lleva el **equipo de las cajas** al inventario (`src/lib/equipo.ts`, ver «Inventario de
insumos»): rehace `insumos` con la categoría `equipo` y la columna `equipo` (clave estable de
la pieza: `placa:esp32`, `pieza:<id del catálogo>`; única, y solo en el equipo), con los
mismos ids, y crea `equipo_montado` (lo que monta cada estación por clave, con su cantidad;
se borra con la estación). Como `insumos` tiene tablas que apuntan a ella
(`movimientos_insumo`, `receta_insumos`, `tareas`), se rehace con las claves foráneas
apagadas (`sinClavesForaneas` en la migración: con ellas, el `DROP TABLE` borraría en cascada
los movimientos); `aplicarMigraciones` las apaga antes de su transacción, comprueba con
`PRAGMA foreign_key_check` que no rompe ninguna antes del `COMMIT` y las vuelve a encender.

La 41 crea las **vistas** (`src/lib/vistas.ts`, ver «Vistas»): `vistas` (nombre único sin
mirar mayúsculas, tipo `todo`, `defecto` o `propia`; solo una de cada tipo fijo) con «Todo»
(id 1) y «Por defecto» (id 2) ya dentro, y `vistas_ocultos` (la clave de lo que oculta cada
una; se borra con su vista). La 44 añade a `vistas` la columna `explicaciones` (`abiertas` o
`plegadas`, ver «Vistas») y pliega «Por defecto» solo si no ocultaba nada: una vista que alguien
ya había editado se queda como estaba.

La 45 añade a `alertas` lo que la persona hace con una alerta en el **centro de alertas**
(`src/lib/centro-alertas.ts`, ver «Alertas y notificaciones»): `vista_en`, `pospuesta_hasta`,
`pospuesta_en` y `silenciada`. La columna `estado` sigue diciendo solo si la condición se cumple
(`activa` o `resuelta`); las alertas no tienen papelera porque nadie las borra: se resuelven
solas y quedan como historial.

La 49 crea `alertas_calladas` (`src/lib/alertas-calladas.ts`, ver «Alertas y notificaciones»):
las reglas de alerta que una caja ya no evalúa, con clave `(estacion_id, regla)`, `desde` y
`nota`. Se borran con la estación.

La 51 crea las **zonas** (`src/lib/zonas.ts`, ver «Zonas»): la tabla `zonas` (`nombre`, único
sin mirar mayúsculas, y `orden`) y la columna `estaciones.zona_id`, opcional, con `ON DELETE SET
NULL`: borrar una zona deja sus cajas sin zona.

La 55 crea las **especies propias** (`src/lib/especies-propias.ts`, ver «Catálogo de especies»):
`especies` (con `borrada_en`) y `especie_fases`, y añade `recetas.especie`, la clave de la especie
de cada receta. A las recetas de setas que ya había les pone la que hasta entonces se deducía de su
perfil de fructificación (si usaban los de dos especies, la primera del catálogo, como antes); las
de perfiles propios se quedan sin ella. No es una clave foránea, porque las especies de serie
están en código: dos disparadores la dejan a `NULL` al borrar del todo una especie propia y
quitan de las fases el perfil propio que se borra.

La 71 añade a `especie_fases` los **límites por fase** (`src/lib/limites-especie.ts`): la
temperatura ideal de noche, el VPD y el CO₂ ideales, el crítico mínimo y máximo y los minutos de
aguante de cada magnitud, y `fuente`. No toca `t_min`, `t_max`, `hr_min` ni `hr_max`, que pasan a
leerse como el rango ideal; lo nuevo queda a `NULL`.

La 56 añade `receta_fases.clase` (`src/lib/clase-fase.ts`, ver «Clase de cada fase» en
«Recetas») y la rellena una sola vez en las recetas propias que ya había, con lo que la web
deducía del nombre de la fase, de su perfil y de su sitio.

**Restablecer la instalación** (`src/lib/restablecer.ts`, `/sistema/restablecer`, desde Sistema › Ajustes).
Borra por partes (`PARTES`: qué tablas vacía cada una y cuáles arrastra) en una transacción, tras confirmar
con una palabra. Antes guarda `setops-antes-de-restablecer-<fecha>.db` junto a la base; si la copia falla, no
borra nada. Una tabla nueva con datos de la persona va en una parte o cuelga en cascada de una: lo comprueba
`tests/restablecer.test.ts`. Dos cosas traerían lo borrado de vuelta: el historial de 24 h de cada caja
(`historico_desde` en `ajustes_web`, que respeta `relleno-historial.ts`) y el mDNS, que daría de alta las
cajas quitadas (`estaciones-ignoradas.ts`; vuelven con un alta a mano o con «Buscar en la red»).

**Registro de errores** (`src/lib/registro-errores.ts`, `/sistema/errores`, una pestaña de «Sistema»). Junta en
un texto los eventos, alertas y reinicios de una caja (o de todas) en unos días, y los errores de la web, que
guarda `src/lib/errores-web.ts` en `errores_web` (los de `onRequestError` y lo que el servidor escribe con
`[setops]`; los 200 últimos, los repetidos en una fila). La web no lo envía: ofrece la descarga y un `mailto:`
con el resumen, que no pasa de 1.900 caracteres. En la página, el texto entero va en un bloque con tope de alto que
se desplaza por dentro (`CopiarOrdenes` con `conTope`). `tapar` quita IP, MAC, direcciones, correos y secretos.

**Papelera** (`src/lib/papelera.ts`, `/sistema/papelera`, una pestaña de «Sistema»). Lo que
se puede recuperar no se borra al momento ni pregunta antes: las **tareas**, las
**anotaciones del diario** (con sus fotos), los **cambios de fase que se cancelan** y las
**especies propias** desde la web se marcan con la columna `borrada_en` (segundos Unix; migraciones 25 y 55) y dejan de
contar en todas partes: listas, totales cosechados, rendimiento, marcas de las gráficas,
fase del cultivo, informe semanal, búsqueda, exportaciones CSV y la API de lectura. Al
borrar sale abajo un aviso («Tarea borrada. Deshacer») durante 8 segundos (ver «Aviso
temporal» en «Componentes compartidos»). En la papelera está lo borrado en los últimos 30
días (`DIAS_PAPELERA`), por tipo, con **Recuperar** (lo deja como estaba) y **Borrar del
todo** (con el modal de confirmación). Un cambio de fase recuperado vuelve a quedar
pendiente, así que solo se recupera si el cultivo sigue en curso y su hora no pasó hace más
de 24 h (el margen en el que el planificador aún lo aplica). Una especie borrada conserva sus recetas,
que mientras tanto se ven sin especie, y no se recupera si otra ha cogido su nombre. Lo que lleva más de 30 días se
borra solo, en la pasada diaria de mantenimiento del histórico
(`src/lib/mantenimiento-historico.ts`, también al arrancar; no depende de
`SETOPS_RETENCION_DIAS`). Las fotos de una anotación van dentro de la base y siguen en ella
mientras la anotación está en la papelera (no se listan ni se sirven): se borran con ella al
purgarla o al borrarla del todo, así que hasta entonces siguen ocupando sitio en la base y
en sus copias. Lo irreversible sigue pidiendo confirmación y no pasa por la papelera: borrar
un cultivo, quitar una estación (que se llevan también lo suyo de la papelera), una foto
suelta, una receta o un perfil propio. Todo funciona sin JavaScript: cada botón es un
formulario. Tests en `tests/papelera.test.ts`.

**Lo que se escribe en disco.** La base va en modo WAL y hay dos clases de escritura, para no
gastar ni atascar la tarjeta SD de una Raspberry:

- Lo que decide la persona (consignas, cultivos, diario, tareas, ajustes) y los eventos se
  confirman con `synchronous = FULL`, lo de siempre en SQLite: al responder, ya está en el disco.
  Es lo que pasa con cualquier escritura nueva, sin hacer nada.
- Lo que la web repite sola (lecturas, resúmenes por hora, micelio, cerrojos de la tabla `lider`,
  registro de errores) va dentro de `enSegundoPlano` (`src/lib/db/segundo-plano.ts`), que baja a
  `NORMAL` solo durante su transacción. No espera al disco. **El compromiso:** la base no se
  corrompe y que se caiga la web no pierde nada, pero un corte de luz puede perder las últimas
  lecturas, las que el sistema no hubiera volcado aún (normalmente medio minuto; como mucho, diez).
  Al volver, la web se las pide a la caja, que guarda su historial de 24 h.

El recolector escribe las lecturas de cada vuelta juntas, en una transacción, y no reescribe lo que
no cambia. Lo lento va en otro hilo (`src/lib/disco.ts`) y no para la web: cada 10 min sincroniza
el WAL y mide lo que tarda, cada 30 lo vuelca a la base, y ahí se hacen también las copias. Si
guardar tarda 2 s o más, **Sistema** lo avisa durante una hora. Lo que guarda la persona sí espera
al disco, así que con él atascado esa acción tarda.

`npm run medir:escrituras` cuenta las sincronizaciones y los bytes por hora con 1 y con 30 cajas
simuladas, y qué tablas los causan (Linux con un compilador de C; con `--minutos 30` entran también
la medida y el volcado del WAL).

**Copia de seguridad.** Con la web en marcha, descarga `GET /api/copia` (enlace
«Descargar una copia de la base de datos» en **Sistema**, `/sistema`): es una copia coherente
de todo el SQLite (estaciones, histórico y perfiles), hecha en caliente con
`VACUUM INTO` en un archivo temporal que se envía y se borra. No hace falta parar nada:
la web sigue guardando lecturas mientras tanto. No copies `setops.db` a mano con la web
en marcha: con el modo WAL lo reciente está en `setops.db-wal` y la copia saldría a
medias. El temporal ocupa lo mismo que la base durante la descarga; va en la carpeta
temporal del sistema (`TMPDIR`, `/tmp` en la imagen Docker). Las fotos del diario de cultivo
van dentro de la base (ver «Cultivos»), así que la copia las lleva (no las automáticas de las
cámaras, que van en la carpeta `camara/`, al lado) y tanto `setops.db` como
ese temporal crecen con ellas: cuenta con sitio libre para otro tanto. Desde un script:

```sh
curl -fOJ http://127.0.0.1:3000/api/copia     # guarda setops-copia-AAAA-MM-DD-HHMM.db
```

Para restaurarla, para la web, pon el archivo en lugar de `setops.db` (y borra
`setops.db-wal` y `setops.db-shm` si quedaron) y vuelve a arrancarla: aplica sola las
migraciones que le falten.

**Copias automáticas** (opcionales, apagadas por defecto). Con `SETOPS_COPIAS_DIR` la
web hace sola una copia al día en esa carpeta:

| Variable | Por defecto | Qué hace |
|---|---|---|
| `SETOPS_COPIAS_DIR` | (sin definir: no se hace nada) | Carpeta de destino; se crea si no existe |
| `SETOPS_COPIAS_HORA` | `03:30` | Hora de la copia diaria (`HH:MM`), en la zona de `SETOPS_TZ` |
| `SETOPS_COPIAS_GUARDAR` | `14` | Cuántas copias se guardan; las más antiguas se borran |

Cada copia se hace con `VACUUM INTO` a un temporal oculto de esa carpeta, se abre aparte
para pasarle `PRAGMA integrity_check` y solo si sale bien se renombra a
`setops-copia-AAAA-MM-DD-HHMM.db`. Al rotar solo se borran archivos con ese patrón de
nombre: lo demás que haya en la carpeta no se toca. Si la web estaba apagada a la hora,
la copia se hace al arrancar si la última tiene más de 24 h. Con dos procesos sobre la
misma base (despliegue rodante) solo copia el que tiene el cerrojo `copias` de la tabla
`lider`. Un fallo (carpeta sin permisos, disco lleno) se escribe en el registro, se ve en
**Sistema**, en «Qué toca ahora» del inicio y en `GET /api/salud` (`copia.ok`; `copia.error`
solo con sesión) y no afecta al sondeo de las estaciones. El resultado del último intento se
guarda en `ajustes_web` (`copias_ultimo_intento`), así que lo ve también el proceso que no
copia y sobrevive a un reinicio. El primer fallo de cada racha y la primera copia buena
después se avisan por los canales de alerta (`tipo: "copia"`, ver «Alertas y
notificaciones»); los reintentos de cada minuto, no. «Qué toca ahora» lo dice sin caja (no
cuenta en el estado de ninguna): grave si el último intento falló, aviso si la última copia
tiene más de dos días. Una hora o un número de copias que no valen también son un fallo: no
se copia ni se borra nada.

**Sistema** lista las copias de la carpeta, de la más reciente a la más antigua, con su fecha
y su tamaño, y cada una se descarga por `GET /api/copia/<nombre>`: con sesión, solo nombres
con el patrón `setops-copia-AAAA-MM-DD-HHMM.db` (sin barras ni `..`) y solo dentro de
`SETOPS_COPIAS_DIR`; cualquier otro nombre, o una copia que ya no está, da 404. En la demo,
403.

> Una copia en el mismo disco que la base no protege de perder el disco. Pon
> `SETOPS_COPIAS_DIR` en otro disco o en una carpeta que se copie fuera de la máquina
> (en Docker, un segundo volumen: hay un ejemplo comentado en `docker-compose.yml`).

## Ejecutar en un servidor

Para que el histórico se guarde las 24 h sin dejar un ordenador encendido, la web corre
como contenedor en un servidor siempre encendido (por ejemplo con Coolify o
`docker compose`). El recolector va dentro del proceso del servidor: el histórico se
sigue guardando aunque nadie tenga la web abierta.

> **Aviso: publica la web solo en una red privada** (la LAN de las cajas o una VPN como
> Tailscale), **nunca a internet**: ni puerto abierto en el router ni dominio público en
> el proxy. La contraseña de acceso opcional (abajo) no sustituye a esa red privada.

### Contraseña de acceso

La web no tiene usuarios. Funciona de dos modos, según la variable `SETOPS_CLAVE`:

- **Sin `SETOPS_CLAVE`** (o vacía), como siempre: quien llegue al puerto puede ver las
  estaciones, darlas de baja, cambiar sus consignas, actualizar su firmware y descargar el
  histórico y la copia de la base de datos.
- **Con `SETOPS_CLAVE`**, todo pide una sesión: las páginas llevan a `/entrar`, donde se
  escribe esa contraseña, y la exportación CSV, `GET /api/copia` (y `/api/copia/<nombre>`), las fotos del diario
  (`/cultivos/fotos/<id>`) y las acciones del panel responden `401` sin ella. Solo `GET /api/salud` (el `HEALTHCHECK`), la página de entrada,
  el manifiesto, los iconos, el service worker y la página sin conexión (ver «Como aplicación») quedan libres. La sesión es una cookie `HttpOnly` y `SameSite=Lax` firmada con una clave
  derivada de la contraseña, dura 30 días y se cierra con «Salir» en la cabecera; cambiar
  `SETOPS_CLAVE` y reiniciar cierra todas las sesiones. Tras 5 contraseñas incorrectas
  desde una IP, esa IP espera 15 minutos (y si hay 50 fallos en 15 minutos, todas), con el
  contador en memoria. La contraseña no se guarda en la base de datos ni sale en el
  registro, que solo anota la IP de cada intento fallido.
- **En modo demo** (`SETOPS_DEMO`, abajo) `SETOPS_CLAVE` se ignora: se entra sin contraseña
  (y el registro lo avisa al arrancar).

```sh
SETOPS_CLAVE='una frase larga que no uses en otro sitio' npm start   # Linux y macOS
$env:SETOPS_CLAVE="una frase larga…"; npm start                       # Windows (PowerShell)
```

En Docker, descomenta `SETOPS_CLAVE` en `docker-compose.yml` (mejor desde un archivo
`.env` junto a él que escrita en el compose) o pásala con `-e SETOPS_CLAVE=…`.

**API de lectura para integraciones.** `GET /api/v1/estaciones`, `/api/v1/estaciones/<id>`
y `/api/v1/estaciones/<id>/historico` dan en JSON la lista de estaciones, el estado en vivo
de cada una y su histórico, para Home Assistant o un script; `/api/v1/cultivos` (los
cultivos en curso con su fase y el próximo cambio), `/api/v1/cultivos/<id>/medidas` (lo
medido en la planta o el bloque), `/api/v1/alertas` (las activas),
`/api/v1/tareas` (las pendientes con su urgencia) y `/api/v1/resumen` (cajas conectadas,
alertas, tareas que tocan y próximo cambio de fase, para un panel); y `GET /api/v1/metricas` da lo
que hay en vivo en el formato de texto de Prometheus. Salen de la memoria del
recolector y de SQLite: nunca preguntan a una estación. Con `SETOPS_CLAVE`, piden la sesión
o, si defines también `SETOPS_API_TOKEN`, la cabecera `Authorization: Bearer <token>`; ese
token no abre nada más (ni páginas, ni `/api/copia`, ni acciones). El calendario en iCal
(`GET /api/v1/calendario.ics`) es la excepción: solo responde con ese token, que admite
también en la URL (`?token=`) porque las aplicaciones de calendario no ponen cabeceras; su
dirección para copiar está en `/sistema#calendario`. Rutas, acceso, ejemplos
de respuesta, un sensor `rest` de Home Assistant y un `scrape_config` de Prometheus: [`docs/api-web.md`](../docs/api-web.md).
**Integraciones** (`/sistema/integraciones`, una pestaña de Sistema) dice si
`SETOPS_API_TOKEN` está definido (sin enseñarlo) y genera, con la dirección base editable,
el paquete de Home Assistant con sensores `rest` de cada estación dada de alta (sus medidas,
cada salida instalada, la conexión, el cultivo y su fase, y en general alertas y tareas), el
`scrape_config` de Prometheus, una tarjeta de Lovelace y una automatización de ejemplo que avisa si setops se para, con «Copiar» y
«Descargar». Solo genera texto (`src/lib/home-assistant.ts`, que corre también en el
navegador): no llama a Home Assistant ni a nada. El token va como `!secret setops_api`; los
`unique_id` salen de la MAC de cada estación, así que renombrarla no crea entidades nuevas.
Una estación que no ha respondido desde que arrancó la web sale con las cuatro salidas de
siempre y sin sensores opcionales (la página lo avisa). Tests en `tests/api-v1.test.ts` y
`tests/integraciones.test.ts` (este valida el YAML con la librería `yaml`, solo de desarrollo).

**Home Assistant por MQTT.** Con un broker MQTT en la LAN (en Home Assistant, el add-on
Mosquitto), la web publica las mismas entidades que el paquete `rest` por MQTT discovery, sin
nada que copiar: un dispositivo por caja (identificado por su MAC) y uno general «SetOps».
Mismos `unique_id` y, con `default_entity_id`, mismos `entity_id` que el paquete, de la misma
lista (`gruposDeEntidades` en `src/lib/home-assistant.ts`); su estado es el JSON de la ruta de
`/api/v1` de cada grupo, que cada entidad lee con la misma plantilla que en el paquete. Lo
publica el proceso que sondea, al acabar cada vuelta del recolector (configuración retenida
solo si cambia, estado si cambia o cada 5 min, disponibilidad con LWT y `offline` también si se para el recolector), y al quitar una caja
borra lo suyo, aunque se quitara con la web parada. Sin broker reintenta cada 15 s y no tumba
nada; `/sistema/integraciones` dice si está conectado y cuántas entidades publica. Temas y
mensajes: «Home Assistant por MQTT» en [`docs/api-web.md`](../docs/api-web.md). Código en
`src/lib/mqtt-home-assistant.ts` (los mensajes) y `src/lib/mqtt-publicador.ts` (la conexión,
con el paquete `mqtt`); tests en `tests/mqtt-home-assistant.test.ts`, con un broker en memoria
(`aedes`, solo de desarrollo).

| Variable | Por defecto | Qué hace |
|---|---|---|
| `SETOPS_MQTT_URL` | (sin definir: sin MQTT) | Broker: `mqtt://host:1883`, `mqtts://…`, `ws://…` o `wss://…` |
| `SETOPS_MQTT_USUARIO` | (ninguno) | Usuario del broker |
| `SETOPS_MQTT_CLAVE` | (ninguna) | Contraseña del broker |
| `SETOPS_MQTT_PREFIJO` | `homeassistant` | Prefijo de descubrimiento de Home Assistant |

Con Docker y la instalación de referencia, `instalar.sh` pregunta si se quieren las cajas en
Home Assistant y, si sí, la dirección del broker, su usuario y su contraseña, y las deja en el
`.env` (`instalacion/docker-compose.yml` se las pasa a la web). Sirve con Home Assistant
Container o Core, que no tienen apps, o con Home Assistant en otro equipo. En la app de Home
Assistant no hace falta: pide el broker al Supervisor ([docs/home-assistant.md](../docs/home-assistant.md)).

**Sin TLS la contraseña y la cookie viajan en claro** por la red: cualquiera que pueda
escuchar el tráfico de la LAN puede leerlas. Sirve para que no entre cualquiera que pase
por la red, no como protección frente a quien ya está dentro de ella. Detrás de un proxy
inverso con HTTPS (que mande `X-Forwarded-Proto: https`) la cookie se marca además como
`Secure`; el límite de intentos usa la IP de `X-Forwarded-For`, así que ese proxy debe
ponerla.

**Cabeceras de seguridad.** Todas las respuestas llevan `X-Content-Type-Options: nosniff`,
`Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, una `Permissions-Policy` que
niega cámara, micrófono y geolocalización y una `Content-Security-Policy` que solo admite
lo que sirve la propia web (scripts y estilos en línea incluidos, porque Next los usa) y
prohíbe meterla en un marco (salvo la imagen de la app de Home Assistant, compilada con
`SETOPS_HOME_ASSISTANT=si`, que admite solo los marcos de su misma dirección:
`frame-ancestors 'self'` y `X-Frame-Options: SAMEORIGIN`; ver
[docs/home-assistant.md](../docs/home-assistant.md)). Se definen en
`src/lib/cabeceras-seguridad.ts` y las pone `next.config.ts`; con `next dev` la política añade `'unsafe-eval'` y WebSocket para la
recarga en caliente. No hay `Strict-Transport-Security`, porque la web se sirve por HTTP:
si la pones detrás de un proxy con HTTPS, esa cabecera la añade el proxy. Si un proxy
inverso añade cabeceras propias, que no ponga otra `Content-Security-Policy` ni
`X-Frame-Options`: el navegador aplicaría las dos. Las páginas no se indexan (`<meta
name="robots" content="noindex, nofollow">`) y una dirección que no existe responde 404
con una página propia; un error inesperado muestra una página con «Reintentar» sin el
mensaje interno, que queda en el registro del servidor.

```sh
cd web
docker compose up -d --build        # usa docker-compose.yml
docker compose logs -f web          # «Base de datos lista en /data/setops.db»
curl http://127.0.0.1:3000/api/salud
```

O sin compose:

```sh
docker build -t setops-web web/
docker run -d --name setops --restart unless-stopped \
  -p 192.168.1.10:3000:3000 -v setops-datos:/data setops-web
```

Publica el puerto en la IP privada del servidor (LAN o tailnet), no en todas sus
interfaces. El `docker-compose.yml` de ejemplo lo deja en `127.0.0.1`: cámbialo por esa
IP.

**Zona horaria.** Las gráficas se dibujan en el servidor, y dentro del contenedor la hora
es UTC. Pon `SETOPS_TZ` con el nombre IANA de tu zona (`SETOPS_TZ=Europe/Madrid`, o
`-e SETOPS_TZ=Europe/Madrid` en `docker run`) para que las marcas del eje (cada 4 h,
cada medianoche) y sus etiquetas sigan tu reloj, también los días de cambio de hora. Sin
ella se usa la zona del proceso; si el valor no es válido, la web lo avisa en el registro
y usa también la del proceso. El pie del histórico dice qué zona se está usando.

Cómo es la imagen (`Dockerfile`):

- Multietapa, con la salida `standalone` de Next.js sobre `node:22-alpine`, y corre como
  el usuario sin privilegios `setops` (uid 100, gid 101).
- Se construye para otra arquitectura sin emularla: la compilación corre en la de la máquina
  (`--platform=$BUILDPLATFORM`) y la imagen final solo copia; sharp, lo único nativo, se cambia
  por el de la arquitectura de destino (`docker/nativos.sh`), y `ffmpeg` (timelapses) se baja ya
  para ella (`docker/ffmpeg.sh`; sus licencias, en `/opt/ffmpeg/AVISOS.txt`). La etapa `ha` es la imagen de la
  app de Home Assistant (`docker build --target ha`, [docs/home-assistant.md](../docs/home-assistant.md)).
- La base de datos vive en el volumen `/data` (`DATABASE_URL=file:/data/setops.db`;
  cámbialo para ponerla en otra ruta). Al arrancar, `docker/entrypoint.sh` comprueba que
  la carpeta se puede escribir y el servidor aplica las migraciones pendientes antes de
  atender peticiones: con un volumen vacío crea la base sola. Si montas una carpeta del
  host en vez de un volumen con nombre, tiene que poder escribirla el usuario del
  contenedor (`docker run --rm setops-web id` dice cuál).
- Lleva la licencia y los avisos de terceros en `/app/LICENSE` y
  `/app/AVISOS-DE-TERCEROS.txt` (`docker run --rm setops-web cat /app/AVISOS-DE-TERCEROS.txt`).
  Los avisos se generan al compilar con `scripts/avisos-terceros.mjs`, de los paquetes
  de producción de `package-lock.json`; `LICENSE` es una copia de la de la raíz, porque
  el contexto de la imagen es `web/`.
- `HEALTHCHECK` contra `GET /api/salud` (con 300 s de margen al arrancar, por la siembra del
  [modo demo](#modo-demo)), que responde 200 con las migraciones aplicadas,
  el número de estaciones, la hora de la última lectura guardada (`ultimaLectura`, Unix
  en segundos), si ese proceso es el que sondea (`recolector`) y el estado de las copias
  automáticas (`copia`: `configuradas`, `ultima` en segundos Unix, `ok` y, solo con sesión,
  `error`; un fallo de copia no cambia el código), o 503 si la base de datos falla. Es pública:
  sin una sesión (con `SETOPS_CLAVE` y su cookie) no lleva el texto de ningún error, que puede
  traer rutas del servidor; el actualizador solo lee `ok` y `version`. No pregunta a las estaciones: una caja
  apagada no pone el contenedor como enfermo.
- Copia de seguridad: descarga `GET /api/copia` con el contenedor en marcha, o activa las
  copias automáticas con `SETOPS_COPIAS_DIR` en un segundo volumen (ver
  [Base de datos y migraciones](#base-de-datos-y-migraciones)); para restaurarla, para el
  contenedor y pon el archivo como `setops.db` en el volumen.

**Estaciones por IP fija.** El mDNS no cruza la red de Docker ni suele llegar a un
servidor de otra subred o de la VPN, así que en la imagen el descubrimiento automático
viene apagado (`SETOPS_MDNS=no`) y las estaciones se dan de alta a mano con su IP. Fija
la IP de cada caja con una reserva DHCP en el router. Si el servidor está en la misma LAN
que las cajas, puedes probar `network_mode: host` y `SETOPS_MDNS=si`; si el mDNS falla,
la web lo avisa en el registro y sigue funcionando. El servidor tiene que poder llegar a
las cajas por HTTP (puerto 80): si está en otra red, enrútala por la VPN.

**Ruta base.** Compilada con `SETOPS_RUTA_BASE=/setops` (`SETOPS_RUTA_BASE=/setops npm run
build`), la web va entera bajo `/setops`, para servirla detrás de un proxy en esa ruta. Next la
pone solo en sus enlaces, redirecciones y estáticos; lo que no pasa por él (un `<a>`, `<form
action>` o `<img>` nativo, `fetch`, `EventSource`, una cabecera `Location` escrita a mano) lleva
`conRutaBase()` de `src/lib/ruta-base.ts`, y `tests/ruta-base.test.ts` falla si alguien escribe
una ruta sin ella. Por eso las letras van con ruta relativa en `estilos/variables.css` y se
sirven desde `/_next/static/media/`. La app de Home Assistant usa lo mismo con una ruta que solo
se sabe al arrancar ([docs/home-assistant.md](../docs/home-assistant.md)).

**En Home Assistant** (HA OS o Supervised), setops se instala como app, con su panel en la barra
lateral: [docs/home-assistant.md](../docs/home-assistant.md).

### Instalar desde lo publicado

Cada versión de la web (etiqueta `web-vX.Y.Z`) se publica como imagen en GHCR, para
`linux/amd64` y `linux/arm64`, con su número y con `latest`, y como GitHub Release con la
instalación de referencia (cómo se publica: [docs/publicar.md](../docs/publicar.md)). Así no hace falta compilar en el servidor.

**Con `instalar.sh`** (lo corto): en un servidor con Docker y su complemento de Compose,

```sh
curl -fsSLO https://raw.githubusercontent.com/devenirmovimiento/setops/main/instalar.sh
less instalar.sh   # léelo antes de ejecutarlo
sh instalar.sh
```

(también va como archivo en cada release `web-vX.Y.Z`). El script baja de la última release
de la web `docker-compose.yml` y `.env.ejemplo`, comprueba sus sumas con `SHA256SUMS`,
pregunta la IP y el puerto en los que escucha (es para una red privada), la zona horaria, si
se quiere contraseña, si se instala el actualizador y si se quieren las cajas en Home Assistant
por MQTT (con la dirección, el usuario y la contraseña del broker; «Home Assistant por MQTT»),
escribe el `.env` (permisos `600`),
arranca y espera a `/api/salud`. Deja todo en `~/setops` (`--dir` para otra carpeta), no
pide `sudo` ni toca nada fuera de su carpeta, y volver a ejecutarlo no pisa un `.env` que ya
exista. `--en-seco` dice lo que haría sin escribir ni arrancar nada; `--si` no pregunta
(valores por defecto o los de `SETOPS_ESCUCHA`, `SETOPS_PUERTO`, `SETOPS_TZ`,
`SETOPS_CLAVE`, `SETOPS_CON_ACTUALIZADOR=si`, `SETOPS_MQTT_URL`, `SETOPS_MQTT_USUARIO` y
`SETOPS_MQTT_CLAVE`); `--version X.Y.Z` instala una concreta.

**A mano**: baja `docker-compose.yml`, `.env.ejemplo` y `SHA256SUMS` de la release,
`sha256sum -c SHA256SUMS --ignore-missing`, copia `.env.ejemplo` a `.env`, rellénalo (cada
variable va explicada) y `docker compose up -d`. Son los mismos archivos que
`instalacion/` del repositorio, con la versión puesta. El `web/docker-compose.yml` de esta
carpeta es otro: el de compilar desde el código.

**Sin Compose**:

```sh
docker run -d --name setops --restart unless-stopped \
  -p 192.168.1.10:3000:3000 -v setops-datos:/data ghcr.io/devenirmovimiento/setops-web:0.2.0
```

Fija siempre una versión en vez de `latest`, para actualizar cuando tú decidas; las
migraciones de la versión nueva se aplican solas al arrancar. Tras actualizar, la web avisa
arriba con una línea discreta y enseña lo nuevo en `/referencia/novedades` (ver «Ayuda,
glosario y novedades»).

El firmware de una placa nueva (la imagen completa, `setops-firmware-X.Y.Z-completo.bin`)
está en la release `firmware-vX.Y.Z` («Desde una versión publicada» en
[firmware/README.md](../firmware/README.md)); para las actualizaciones por WiFi, la web lo
baja sola (abajo).

### Versiones nuevas y actualización

Una vez al día la web pregunta a la API pública de GitHub
(`GET https://api.github.com/repos/devenirmovimiento/setops/releases`) si hay una versión
nueva. Va sin cuenta, sin cookies y con un `User-Agent` genérico: **no envía ningún dato de
la instalación**. Es la única salida a internet que hace la web por su cuenta;
`SETOPS_BUSCAR_VERSIONES=no` la apaga (y en modo demo no existe). La primera, a los 5 minutos
de arrancar; con dos procesos sobre la misma base pregunta solo uno. Lo que sabe se guarda en
`ajustes_web` (`version_disponible`) y un fallo (sin red, el límite de 60 peticiones por hora
y dirección de GitHub) se anota y se reintenta al día siguiente. `SETOPS_REPO=dueño/repo`
mira otro repositorio (una copia propia).
Lo demás que sale de la web es lo que se configura: las estaciones de la LAN, los canales de
aviso que pongas, con `SETOPS_MQTT_URL`, un broker MQTT de la LAN («Home Assistant por
MQTT») y, con `SETOPS_LATIDO_URL`, el latido («Si es setops lo que se para»).

Con una versión de la web mayor que la instalada, arriba sale «Hay una versión nueva de
setops (X.Y.Z)» con «Ver» y «Ahora no» (no vuelve a salir hasta la siguiente), y la sección
pestaña **Versión** de Sistema (`/sistema/version`) enseña sus novedades (las notas de la release),
«Comprobar ahora» y, según la instalación, el botón de actualizar (con el actualizador) o
cómo hacerlo a mano:

- **Docker con el actualizador**: «Actualizar a X.Y.Z». La web hace una copia de la base
  (`VACUUM INTO` + `integrity_check`) en `copias-actualizacion/` junto a la base (guarda las
  tres últimas), baja el firmware nuevo si hay `SETOPS_FIRMWARE_DIR` y pide al actualizador
  que cambie de versión. La página espera preguntando a `/api/salud` (que dice `version`)
  hasta ver la nueva y recarga. Si la nueva no arranca, el actualizador vuelve solo a la
  anterior con esa copia, y la sección lo explica con las últimas líneas del registro. Desde
  ahí mismo se puede **volver a la versión anterior**, conservando los datos de ahora o
  restaurando la copia de antes de actualizar (eso pierde lo registrado desde entonces: pide
  confirmación).
- **Docker sin actualizador**: descarga una copia (Sistema › Copia de seguridad), cambia
  `SETOPS_WEB_VERSION` en el `.env` y `docker compose pull && docker compose up -d`.
- **Node directo desde un clon**: `scripts/actualizar.sh` (árbol limpio, `git fetch --tags`,
  la mayor `web-vX.Y.Z`, copia de la base por `/api/copia` o del archivo con la web parada,
  `git checkout` de la etiqueta, `npm ci && npm run build`; `--servicio <unidad>` reinicia la
  de systemd y `--en-seco` dice lo que haría). Para volver: la etiqueta anterior y la copia.

**Firmware de la release**: si la web tiene `SETOPS_FIRMWARE_DIR` y la última release de
firmware es más nueva que lo que hay en esa carpeta, la sección ofrece «Descargar el firmware
X.Y.Z» (y, si hay cajas atrasadas, bajarlo y ponerlo en todas con un botón). Baja `setops-firmware-X.Y.Z.bin` y `SHA256SUMS` de la release (la dirección la arma
la web), comprueba el nombre, el tamaño (≤ 1 966 080 bytes), el primer byte (`0xE9`) y la
suma, y lo deja en la carpeta de golpe (temporal y renombrar). Las estaciones lo ofrecen y
las que tienen la actualización automática se actualizan solas. Solo cuando se pide (o al
actualizar la web con el botón), nunca por su cuenta.

### Actualizador

Contenedor opcional (`actualizador/`, imagen `ghcr.io/devenirmovimiento/setops-actualizador`,
perfil `actualizador` de `instalacion/docker-compose.yml`) que cambia la versión de la web
cuando ella se lo pide. Es un servidor HTTP de Node sin dependencias con la CLI de Docker y
su complemento de Compose. **Tiene acceso al socket de Docker, que equivale a root en el
servidor**; por eso:

- **No publica puertos**: va en una red de Compose `internal: true` que solo comparte con la
  web, sin salida a internet (las imágenes las baja el demonio de Docker).
- Pide `Authorization: Bearer` con `SETOPS_ACTUALIZADOR_TOKEN` (lo genera `instalar.sh`; el
  mismo en la web), comparado en tiempo constante; no arranca con un token de menos de 32
  caracteres y tras 5 fallos seguidos no acepta nada durante un minuto.
- Hace tres cosas y ninguna más: `GET /estado` (versión actual y anterior, cómo acabó la
  última operación), `POST /actualizar` `{version, copia}` y `POST /volver` `{restaurar}`. De
  la petición solo acepta un número de versión `X.Y.Z`, un nombre de copia con patrón fijo y
  un sí o no; la imagen, el servicio y la carpeta salen de su configuración. Ninguna orden
  pasa por un intérprete de órdenes (`execFile` con lista de argumentos).
- **No baja de versión**: solo a una mayor que la instalada, o «volver» a la anterior
  apuntada. Quien tenga el token puede, como mucho, instalar una versión publicada.
- Sistema de archivos de solo lectura, `no-new-privileges`, sin capacidades, con el usuario
  dueño de la carpeta de la instalación y el grupo del socket (`SETOPS_UID`, `SETOPS_GID`,
  `SETOPS_DOCKER_GID`). Monta solo el socket y esa carpeta, en su misma ruta absoluta
  (`SETOPS_PROYECTO_DIR`), para reescribir el `.env` y guardar su estado
  (`.actualizador-estado.json`).

Al actualizar: `docker pull` de las dos imágenes de la versión (si falla, no se ha cambiado
nada), `SETOPS_WEB_VERSION` y `SETOPS_WEB_VERSION_ANTERIOR` en el `.env` (de golpe),
`docker compose up -d --no-deps web` y espera hasta 240 s a que `/api/salud` diga `ok` con la
versión pedida. Si no: el `.env` de antes, para la web, restaura la copia con
`setops-restaurar` (un script de la imagen de la web, `docker/restaurar.sh`: comprueba el
nombre y la integridad de la copia y guarda la base que había como
`setops-fallida-<fecha>.db`) y arranca la anterior. Si todo va bien se releva a sí mismo: un
contenedor de un solo uso con su imagen nueva recrea el servicio del actualizador.

Para quitarlo: `docker compose --profile actualizador rm -sf actualizador`, deja vacíos
`COMPOSE_PROFILES=` y `SETOPS_ACTUALIZADOR_URL=` en el `.env` y `docker compose up -d`; la web vuelve a dar las instrucciones a mano.
Sin `SETOPS_ACTUALIZADOR_URL` la web no hace ninguna petición al actualizador.

### Modo demo

Con `SETOPS_DEMO=si` la misma web (la misma imagen) se convierte en una demostración que se
puede publicar en internet sin datos ni estaciones reales. Es la única forma prevista de
exponer la web fuera de una red privada:

- **Base propia y desechable.** Usa siempre `SETOPS_DEMO_DB` o, sin ella, `setops-demo.db` en
  la carpeta temporal del sistema; **ignora `SETOPS_DB` y `DATABASE_URL`**, así que activar la
  demo por error en una instalación real no abre ni borra sus datos. En cada arranque la
  borra y la siembra de nuevo con los datos de demostración (`sembrar`, ver «Probar la web
  con datos de ejemplo»).
- **Estaciones simuladas dentro del proceso.** Arranca cuatro cajas simuladas (`caja1`, la
  ampliada, y `caja2`, de setas; `caja3`, un armario de albahaca que comparte una orquídea de
  colección, y `caja4`, unas bandejas de brotes) en `127.0.0.1`, desde `SETOPS_DEMO_PUERTO` (por defecto, de 8081 a 8084; `0`, cuatro
  puertos libres): salen conectadas y sus datos se mueven. El recolector, el
  planificador, el ciclo día y noche y la puesta en hora siguen encendidos (solo hablan con
  ellas).
- **Sin contraseña y de solo lectura.** Se navega todo, pero **ninguna petición que no sea
  `GET` o `HEAD` pasa**: el proxy (`src/proxy.ts`) responde 403 a cualquier otra antes de
  llegar a Next (JSON para las acciones, una página con «Volver» para un formulario sin
  JavaScript), `exigirSesion()` la rechaza también (`SoloLectura`) y
  `tests/acciones-protegidas.test.ts` comprueba que toda acción de servidor pasa por ahí.
  `GET /api/copia` y `GET /api/copia/<nombre>` dan 403. Los botones que escribirían enseñan «En la demo no se puede
  modificar nada» sin enviar nada (`guarda-demo.tsx`); con un modal abierto, el aviso va
  dentro de él como `popover`, encima del modal y fuera de lo inerte. Los filtros y la
  búsqueda funcionan.
  Ni el tema ni plegar la barra se guardan: también son POST. Las **vistas** se miran y se
  cambian (el desplegable de la barra es un GET que deja una cookie, ver «Vistas»; la demo
  siembra «Solo lo diario (demostración)» para que haya a cuál cambiar), pero no se editan:
  las casillas de «Editar vista» y «Gestionar vistas» son POST y avisan como los demás botones.
- **Lo que se apaga:** copias programadas, actualización automática del firmware,
  descubrimiento mDNS, informe semanal, resumen de la mañana, comprobación de versiones y los
  canales de notificación (aunque haya variables). El aviso de novedades, el de versión,
  «Primeros pasos» y «Salir» no salen.
- **Portada de promoción.** `/` enseña qué hace setops: el titular, la primera caja de la
  demo en vivo a tamaño grande (sus tres medidas y su humedad de las últimas 24 h en tramos de
  10 minutos), capturas reales de la web, cuatro mensajes con las ilustraciones, cómo empezar
  en corto (los tres pasos y las tres formas de ver las cajas, con el enlace a la página entera,
  «Cómo empezar») con los enlaces al repositorio y a las versiones, y «Ver la demo», que lleva al panel en `/inicio`
  (sin demo, `/inicio` redirige a `/` y la portada sigue siendo el panel). Solo esa página se
  deja indexar.
- **Capturas de la portada.** Son archivos del repositorio, `public/portada/<id>-<tema>.webp`
  (el panel, una caja en «Ahora», el rendimiento de un cultivo y el panel en el móvil, en
  claro y en oscuro; la lista en `src/lib/capturas-portada.ts`). La portada pinta las del tema
  de quien mira (en automático, con `<picture>` y `prefers-color-scheme`), diferidas salvo la
  primera; por debajo de 56rem solo salen la del móvil y la del panel, y las otras ni se
  descargan. Se regeneran tras un cambio de aspecto con `npm run capturas-portada`
  (`scripts/capturas-portada.ts`): compila si hace falta, arranca la demo como la regresión
  visual (reloj parado y cajas congeladas, así que sin cambios de aspecto salen iguales),
  esconde la leyenda de la demo, captura lo que se ve sin desplazar y lo guarda en WebP con el
  propio Chromium (o el de `SETOPS_E2E_CHROMIUM`), sin dependencias de imagen. Las ocho pesan unos 465 KB;
  `tests/capturas-portada.test.ts` falla si falta o sobra alguna, si no mide lo que dice la
  lista o si pasan de 120 KB cada una o 600 KB entre todas.
- **Leyenda fija** arriba en todas las páginas: «Instancia de demostración: datos de ejemplo
  y estaciones simuladas. Nada de lo que hagas se guarda.», con «Instalar setops», que lleva a
  «Cómo empezar» (`/referencia/empezar`).
- **Reinicio diario.** A la hora de `SETOPS_DEMO_REINICIO` (por defecto `04:30`, en
  `SETOPS_TZ`; `no` lo apaga) el proceso sale con código 0 para que el supervisor lo relance
  (`restart: unless-stopped`, o la política de Coolify) y vuelva a sembrar con las fechas de
  ese día: las tareas «para hoy» siguen siendo de hoy y los id no cambian.

| Variable | Por defecto | Qué hace |
|---|---|---|
| `SETOPS_DEMO` | (apagada) | `si`, `1` o `true` enciende el modo demo |
| `SETOPS_DEMO_DIAS` | `60` | Días de histórico sembrado (1 a 400) |
| `SETOPS_DEMO_PUERTO` | `8081` | Puerto de la primera caja simulada (las otras tres, los siguientes); `0`, libres |
| `SETOPS_DEMO_REINICIO` | `04:30` | Hora del reinicio diario, o `no` |
| `SETOPS_DEMO_DB` | `<temporal>/setops-demo.db` | Dónde va la base desechable |
| `SETOPS_DEMO_CONGELADA` | (apagada) | `si` congela las cajas simuladas (sin tic ni ruido); para las capturas de `npm run test:visual` y el e2e del móvil |

```sh
docker run -d --name setops-demo --restart unless-stopped -p 127.0.0.1:3000:3000 \
  -e SETOPS_DEMO=si -e SETOPS_TZ=Europe/Madrid ghcr.io/devenirmovimiento/setops-web:latest
SETOPS_DEMO=si npm start   # o con Node, tras npm run build
```

Sin volumen: no hay nada que guardar. Arrancar lleva lo que tarde la siembra, y la web no
responde hasta que acaba: con 60 días, de 55 a 75 s medidos en un PC de escritorio con carga
baja o media, y casi 180 s con la CPU saturada (usa un solo núcleo). Con menos días en
`SETOPS_DEMO_DIAS` tarda menos, aunque no en proporción: las dos cajas de plantas llevan los
mismos. El `HEALTHCHECK` de la imagen da 300 s de margen (`--start-period`) antes de contar
fallos; en un servidor más lento, o con más de 60 días, súbelo con `--health-start-period` o
con `start_period` en compose. `npm run sembrar` tarda bastante más que la demo compilada, por
lo que añade `tsx`. Con 60 días la base ocupa unos 60 MB en la carpeta temporal
y el proceso, con las cuatro cajas dentro, unos 150 a 200 MB de memoria. Delante, un proxy con
HTTPS y un límite de peticiones por IP: las lecturas caras (CSV largos, gráficas de meses)
son lo único que se puede abusar.

## Estilos

El aspecto está repartido en hojas, en `src/app/estilos/`. `src/app/globals.css` es solo el
índice: las importa en el orden de la cascada, en seis bloques con su cabecera de
comentario, y no lleva reglas propias. Cada bloque va en una capa (`@layer`), declaradas al
principio del índice en este orden: `variables`, `base`, `componentes` (la de estructura y
componentes, que comparten capa y entre ellas mandan el orden y la especificidad de siempre)
y `paginas`. Entre ellas van las de @bardioc/ui (abajo, «Componentes de Bardioc»), y el
bloque 6 es la única hoja sin capa. Una regla de una capa posterior gana a las de las anteriores sea cual sea su
especificidad: una página no necesita alargar el selector para pisar un componente, y si no
debe pisar algo de un componente, lo excluye en su regla
(`.resumen-portada:not(.cabecera-seccion-debajo *)`,
`.indicadores-rendimiento dd:not(.meta)`).

| Bloque | Hojas | Qué va |
|---|---|---|
| **1. Variables** | `variables.css` | Los tokens: la paleta (de `src/lib/paleta.ts`), la capa semántica y los cortes de anchura. |
| **2. Base** | `base.css` | Elementos HTML sin clase: títulos, enlaces, tablas, `label`, `fieldset`/`legend`, `summary`, campos, botones y animaciones. |
| **3. Estructura** | `estructura/*.css` | Página, barra lateral (y, en el móvil, la cabecera de arriba), panel de una estación, panel derecho y subnavegación. |
| **4. Componentes** | `componentes/*.css` | Todo lo que sale en más de una página o lo pinta un componente de `src/app/componentes/`, una hoja por familia: mensajes, tarjetas, avisos, medidas, botones, gráficas, tablas, campos, tareas, el flujo de fases, el editor de recetas… |
| **5. Páginas** | `paginas/*.css` | Lo que solo usa una página, una hoja por página. |
| **6. Bardioc** | `bardioc.css` | Los tokens de @bardioc/ui atados a los de la web, sin capa (abajo, «Componentes de Bardioc»). |

Dónde va lo nuevo:

- **Una clase, una hoja.** Todo lo que pinta una clase va en la hoja de su componente o de
  su página, también lo que cambia en pantallas estrechas y al imprimir. Si otra pieza
  necesita retocarla (`.tarjeta .meta`, `.acciones-qr .boton`), el retoque va en la hoja de
  esa clase (`.meta` en `componentes/mensajes.css`, `.boton` en `componentes/botones.css`),
  no en la de quien la contiene: así, cambiar una pieza es abrir un archivo. Se mira el
  sujeto del selector, su último compuesto; un sujeto con varias clases
  (`.boton.marcar-tarea`) va en la hoja de cualquiera de ellas. Las pocas excepciones
  (las clases que comparten la caja de papel de `componentes/tarjetas.css` y dos nombres
  homónimos) están listadas, con su porqué, en `tests/reparto-estilos.test.ts`.
- Si algo vale para todos los elementos de un tipo, va en `base.css` y no en una regla por
  contexto. Lo que se usa en más de una página va en `componentes/`, aunque hoy lo pinte una
  página: `paginas/` es solo para lo de esa página.
- Un componente o una página nuevos estrenan hoja (`componentes/<familia>.css`,
  `paginas/<pagina>.css`), que se añade al final de su bloque en el índice. Así dos cambios
  a la vez no tocan el mismo archivo.
- **Pantallas estrechas, en la hoja de su componente**, al final de ella:
  - lo que se adapta al hueco que le dan (tarjetas, tablas en fichas, listas, la línea de
    vida, formularios) pregunta a su contenedor, `@container contenido (width <= 40rem)`.
    El contenedor `contenido` es `main` (`estructura/pagina.css`), el cuerpo del panel
    derecho (`estructura/panel-derecho.css`), el lateral del panel de inicio
    (`paginas/inicio.css`) y el de `/actividad` (`paginas/actividad.css`): con el panel abierto, lo de dentro se pone en estrecho aunque la
    pantalla sea ancha;
  - lo que depende de la pantalla y no del hueco (la barra lateral que pasa arriba, la
    navegación de abajo, lo fijo, las zonas táctiles de 44 px) pregunta a la ventana,
    `@media (width <= 40rem)` o `@media (width < 56rem)`. Las zonas táctiles, además, a si
    la pantalla es táctil: `@media (width <= 40rem), (pointer: coarse)`, para que una tablet
    ancha también las tenga;
  - un enlace **dentro de una frase** no lleva 44 px, que separarían su renglón de los demás: va
    en línea y su zona táctil es tan alta como el renglón (la regla está en `botones.css`, con
    la de lo que se toca). Si es toda la línea o su acción principal, va en su propia fila con
    `.enlace-panel`, o con los demás en `.enlaces-tarjeta`, y ahí sí mide 44 px. Lo comprueba
    `tests/e2e/enlaces-en-frase.e2e.ts`.

  Los cortes son seis y tienen nombre (`variables.css`, «Cortes de anchura»): salida (26rem,
  solo como `@container salidas`, la lista de salidas de `actuadores.css`, que decide por su
  propio hueco si cada una cabe en una línea), estrecho (30rem), móvil (40rem), barra (56rem), amplio (80rem, solo como `@container contenido`:
  desde ahí una página de datos pone a un lado lo secundario) y tope (160rem, solo como
  `@media` en `estructura/`: el tope de `--ancho-datos`, desde donde la página reparte lo que
  sobra). Una variable no vale dentro de `@media` ni de
  `@container`, y `@custom-media` no lo entienden ni Chromium ni la compilación, así que se
  escriben a mano; `tests/reparto-estilos.test.ts` falla con cualquier otra anchura o con
  otro contenedor.
- **Dos anchos de página** (la pauta resumida para pantallas grandes, en
  [`docs/interfaz/pantallas-anchas.md`](../docs/interfaz/pantallas-anchas.md)). La columna de `main` (`estructura/pagina.css`) tiene uno de los
  dos anchos con nombre de `variables.css`: `--ancho-datos` (todo el ancho útil: a 2560 px, un
  monitor 4K con escala del 150 %, la columna llega al borde derecho; su tope de 160rem solo se
  nota en una ventana aún más ancha, donde la columna va centrada en lo que deja la barra, y sin
  la barra, en la portada de promoción, el tope es `--ancho-sin-barra`, 120rem), el de casi
  todas las páginas, o `--ancho-lectura` (42rem, unos 70 caracteres), el de las de texto o de
  una sola acción (Ayuda, Novedades, la guía de construcción, cada acción rápida, quitar una
  estación, error, entrar). Las páginas que son una herramienta y no un texto van en el de datos
  y reparten lo suyo en columnas cuando caben: los grupos de resultados de `/buscar`
  (`.buscar-grupos`), las acciones de `/rapido` (`.rejilla-opciones`), el «Cuando…» y el «…haz
  esto» del editor de reglas (`.bloques-regla`), las comprobaciones y la ficha de «Preparar para
  entregar» (`.reparto-entrega`), la lista y el alta de `/sistema/vistas` (`.reparto-vistas`) y
  lo que se elige y la hoja de `/cultivos/etiquetas` (`.reparto-etiquetas`). Las de datos hacen lo
  mismo con sus listas: las especies de `/recetas` son, en cada tipo, una rejilla de fichas plegadas
  (`.rejilla-especies`; la que se abre ocupa la fila, con su ficha a un lado y sus recetas al otro),
  `/actividad` lleva el resumen de 24 h y los filtros a un lateral (`.reparto-actividad`),
  `/perfiles` pone los propios, si son pocos, al lado de los predefinidos (`.reparto-perfiles`),
  «Qué toca ahora» del panel reparte sus grupos en dos columnas (`.grupos-que-toca`) y, en «Placa y
  composición», la tabla de salidas va junto al dibujo (`.salidas-placa`) y los avisos en fila
  (`.avisos-composicion`). En `/referencia/construir` el texto sigue en su ancho de lectura y el
  plano, los pines, el esquema y la tabla de cables van a su derecha (`.lado-guia`). Una tabla (`.tabla-datos`, `.tabla-caja`, `.tabla-placa`) mide desde el
  corte amplio lo que piden sus datos, no toda la página: ninguna columna queda a cientos de
  píxeles de la anterior. En la lista de actividad la hora va delante de lo que pasó, no al final
  de la fila. La página pide el de lectura con
  `ancho="lectura"` en su `CabeceraSeccion` o, si no tiene, con `data-ancho-pagina="lectura"`
  en su raíz; ninguna hoja de página pone su propio `max-width`. El texto corrido (`main p`)
  no pasa del ancho de lectura en ninguna página: lo que se ensancha son las rejillas, las
  tablas y las tarjetas. Los formularios largos y las páginas de ajustes van en dos columnas
  en escritorio (`.dos-columnas`, `utilidades.css`), o en tantas como quepan con
  `.rejilla-secciones` (columnas de 36rem como poco: una en el portátil y en el móvil, dos a
  1920 px y tres a 2560), que reparte las cajas sin ensanchar los campos: los grupos de
  consignas, «Luz, aire y bomba», la instalación y las secciones cortas de «Configuración» de
  una estación, los ajustes de `/sistema` (`ConIndice` con `rejilla`), las tablas de
  `/inventario` (con columnas de 48rem, `.inventario-reparto`) y la ficha de un insumo, los
  ajustes de un cultivo y las cajas del informe semanal. Lo que no se parte va con
  `.ancho-completo`. El índice lateral (`MarcarIndice`) marca el grupo al que se saltó aunque
  comparta fila con otros. Y a partir del corte amplio el panel de
  inicio pone las tareas y lo último en un lateral en vez de estirarlos.
- Dentro de un bloque el orden de las hojas es el de la cascada: a igual especificidad
  gana la que se importa después. Una hoja nueva va al final de su bloque.
- **Sin restos.** Toda clase escrita en un `className` (o en `clases(...)`) tiene alguna
  regla; lo que solo sirve para encontrar un elemento (los tests, la búsqueda, un script) va en
  un atributo `data-*`. Y toda clase de las hojas la usa algún componente: una regla de una
  clase que ya no se pinta no se aplica, sin avisar. Las reglas van por clase, nunca por
  `#id`. Lo comprueba `tests/limpieza-estilos.test.ts`.
- No hay más CSS que este: ni módulos CSS ni hojas importadas desde un componente.

Los tests leen todas las hojas, en el orden del índice (`tests/hojas.ts`).
`tests/escalas.test.ts` comprueba el orden de los bloques, que cada hoja está en el
directorio y en la capa de su bloque y que el índice importa todas las de `estilos/` una vez
y no lleva reglas; `tests/reparto-estilos.test.ts`, «una clase, una hoja» y los cortes. No
fijan cuántos pasos tiene cada escala: eso lo vigila la regresión visual.

**Tokens: paleta y capa semántica.** Los colores tienen una sola fuente,
`src/lib/paleta.ts`. De ahí salen los dos bloques de paleta de `variables.css` (los escribe
`npm run paleta`; `tests/paleta.test.ts` falla si no coinciden) y los colores de lo que no
puede leer variables CSS: el icono (`src/lib/icono.ts`), la barra del navegador
(`src/app/layout.tsx`), el manifiesto (`src/app/manifest.ts`) y los respaldos de los esquemas
SVG (`src/lib/cableado/svg.ts`). Un color se cambia en `paleta.ts` y luego `npm run paleta`
(y `npm run iconos` y `npm run esquemas` si cambia uno de los suyos).

En la paleta, los **tonos crudos** llevan nombre de color (`--primario`, `--vinculo`, `--verde`,
`--ambar`, `--rojo`, `--azul`, `--papel`, `--hundido`, `--tinta`, `--suave`, `--borde`…) y **solo los usa
`variables.css`**, para definir encima la **capa semántica**, que es lo que usan las hojas y los
SVG. Cada token semántico es un alias; cambiar la identidad es cambiar a qué apunta cada uno:

| Grupo | Tokens |
|---|---|
| Acento | `--acento` (la acción: botón principal; lo elegido o activo) · `--acento-fondo` · `--sobre-acento` (texto encima) · `--enlace` y `--foco` (anillo de foco), en `--vinculo` · `--consigna` y `--consigna-fondo` («en consigna»: objetivo y banda de las gráficas) |
| Estados | `--exito`, `--aviso`, `--peligro` e `--info` (información: una versión nueva, un aviso que se va solo), cada uno con su `-fondo` y su `-borde` |
| Superficies | `--superficie-fondo` (la página) · `--superficie-papel` (tarjetas, campos, gráficas) · `--superficie-hundida` (lo hundido dentro de una tarjeta) · `--superficie-elevada` (diálogos, menús, avisos temporales, panel derecho) · `--superficie-invertida` · `--velo` y `--velo-ligero` (detrás de un diálogo o del panel) |
| Texto y bordes | `--texto` · `--texto-secundario` (meta, ayudas, ejes) · `--texto-tenue` (lo desactivado) · `--texto-invertido` · `--borde-sutil` · `--borde-control` (campos y botones, 3:1) |
| Series y demás | `--serie-hr`, `--serie-co2`, `--serie-temp` y `--serie-vpd` (un color por magnitud, ver abajo), `--categoria-1…4` (lo que no es una magnitud), `--calor-1…5`, `--cable-*` y `--etiqueta-*`: ya tienen nombre de función y se usan tal cual |
| Sombras | `--sombra-1`, `-2` y `-3` (elevación, de menos a más) · anillos y marcas dibujados con sombra: `--sombra-anillo`, `-anillo-control`, `-anillo-acento`, `--sombra-seleccion`, `--sombra-marca-lateral`, `--sombra-marca-encima` |
| Capas | `z-index` con nombre: dentro de un componente `--capa-base`, `-resalte`, `-linea`, `-rotulo`; de la página, de abajo arriba, `--capa-saltar`, `-cabecera`, `-nav-inferior`, `-cabecera-menu`, `-avisos`, `-demo`, `-demo-guarda`, `-velo`, `-panel` |
| Letra | `--fuente-texto` y `--fuente-titulos` (Roboto, la de Home Assistant; los `h1`–`h3` en peso medio), `--fuente-datos` (las cifras de las medidas y los datos, en Roboto con `tabular-nums`) y `--fuente-mono` (IBM Plex Mono, el código) · `--peso-normal`, `-medio`, `-fuerte` · `--interlinea-nula`, `-justa`, `-titulo`, `-compacta`, `-media`, `-lectura`, `-texto`, `-holgada` · `--espaciado-rotulo` (rótulos en versalitas) |
| Medidas | `--grosor-fino`, `-medio`, `-grueso`, `-marca` (bordes) · `--toque-min` (44 px, zona táctil) · `--ancho-lectura` (42rem, unos 70 caracteres: página de lectura, un párrafo, un aviso, un formulario) · `--ancho-datos` (160rem: página de datos) y `--ancho-sin-barra` (120rem: su tope sin la barra lateral) · `--ancho-max-grafica` (80rem) y `--ancho-max-esquema` (72rem) |

**Fuera de `variables.css` no se escriben** colores, sombras, `z-index`, pesos,
interlineados ni familias, ni se usa un tono crudo: `tests/paleta.test.ts` lo comprueba en
todas las hojas. Todos los tokens se enseñan en «Fundamentos» del catálogo
(`/referencia/componentes/fundamentos`), los colores en los dos temas; `tests/catalogo.test.ts`
falla si falta alguno.

**Identidad.** La web se ve como el panel de **Home Assistant**, para que la web suelta y la
app de Home Assistant sean la misma cosa (antes llevaba la dirección «cuaderno de campo»,
registrada en [`docs/interfaz/direcciones/`](../docs/interfaz/direcciones/README.md)):

- **Color.** Los del tema por defecto de Home Assistant, sacados de su panel: fondo `#fafafa`
  (`#111` en oscuro), tarjetas blancas (`#1c1c1c`), texto `#141414` y secundario `#5e5e5e`, y su
  azul (`#009ac7`) como primario (`--acento`, `--consigna`), algo más oscuro en claro para que el
  texto blanco encima pase AA. El éxito, el aviso, el peligro y la información, sus verde, ámbar,
  rojo y azul, oscurecidos lo justo para el texto. El icono de la seta conserva su verde musgo
  (`--icono-fondo`, `--icono-sombrero`, `--icono-pie`).
- **Un color por magnitud.** Humedad azul (`--serie-hr`), CO₂ ocre (`--serie-co2`), temperatura
  teja (`--serie-temp`) y VPD violeta (`--serie-vpd`), siempre que aparece esa magnitud: la cifra
  y la muestra de la tesela (`Medida`, `data-medida`), la pared, las series y minigráficas, la
  actividad de las salidas que la mueven y las filas de clima de la línea de vida. Esos cuatro
  colores no se usan para otra cosa: lo que necesita un color por elemento sin ser una magnitud
  (una caja en el explorador, un cultivo al comparar, una especie apilada, un tipo de evento del
  calendario) usa `--categoria-1…4`, siempre con trazo, icono o texto además del color.
- **Letra.** Roboto, la de Home Assistant, en títulos, texto y cifras (con `tabular-nums`), e
  IBM Plex Mono en el código, servidas desde `public/fuentes/<familia>/` (WOFF2, subconjunto
  latino, de los paquetes de Fontsource, con su licencia SIL Open Font License 1.1 al lado) y
  declaradas en `variables.css` con ruta relativa, así que Next las sirve desde
  `/_next/static/media/` con la ruta base (ver «Ruta base»). Sin red, como el resto de la web, y
  sin pedir sesión (las usa también `/entrar`). Los rótulos de las medidas y los metadatos breves
  van en versalitas pequeñas espaciadas (`--espaciado-rotulo`).
- **Forma.** Los radios de Home Assistant (12 px el de las tarjetas, 8 px lo pequeño), botones e
  insignias en pastilla, títulos de página de 28 px y la entrada activa de la barra con el fondo
  tintado del primario, como la barra lateral de Home Assistant.

Contraste AA de la capa semántica en los dos temas en `tests/accesibilidad.test.ts`.

Los tamaños de letra, los espaciados (`gap`, `padding`, `margin`) y los radios salen de
estas escalas de `:root`:

| Escala | Variables |
|---|---|
| Letra | `--letra-minima` 0.75rem (versalitas, `dt` de las medidas) · `--letra-pequena` 0.875rem (ayudas, metadatos, tablas, etiquetas) · `--letra-base` 1rem (`h3`) · `--letra-titulo` 1.5rem (`h2`, marca) · `--letra-cifra` 1.625rem (la cifra de una tesela de medida) · `--letra-grande` 1.75rem (`h1`). Son los pasos de Home Assistant (12, 14, 16, 24 y 28 px). En el móvil (hasta 40rem) los tres más grandes bajan a 1.375, 1.4375 y 1.5rem. El texto corrido va a 16 px, el del navegador. Aparte, la de la vista de pared (`--letra-pared-texto`, `--letra-pared-titulo`, `--letra-pared-cifra` y `--letra-pared-mosaico`, con `clamp()` que crece con la ventana): solo para `/pared` |
| Espaciado | `--espacio-1` 0.125rem · `--espacio-2` 0.3rem · `--espacio-3` 0.4rem · `--espacio-4` 0.6rem · `--espacio-5` 0.8rem · `--espacio-6` 1.2rem · `--espacio-7` 1.75rem · `--espacio-8` 2.5rem · `--espacio-9` 3.5rem (bloques grandes de una página). Son los apretados de la que era la densidad «compacta», la única desde que no se elige |
| Radio | `--radio-pequeno` 3px (campos, botones, avisos) · `--radio` 6px (tarjetas, gráficas, grupos de campos) · `--radio-pildora` 999px (insignias, rangos) |

**No se escriben medidas sueltas** de esas tres cosas: solo una variable de su escala, `0`,
`auto`, un porcentaje o un `calc()` sin unidades sobre variables de la escala
(`calc(-1 * var(--espacio-5))`). `tests/escalas.test.ts` lo comprueba en todas las reglas,
también las de `@media`; las pocas excepciones (el texto de dentro de los SVG de las
gráficas y del dibujo de la caja en estrecho, en unidades del `viewBox`, el `-1px` de `.solo-lector` y el centrado de la casilla
en su zona táctil de `--toque-min`) están listadas en el propio test con su porqué. Anchos máximos,
alturas y columnas de rejilla no entran en la regla.

**Gráficas y esquemas con tope de ancho.** Sus SVG llevan `viewBox` y ocupan el ancho que les
dan (`width: 100%; height: auto`), así que crecen a escala: en alto y también en letra. Sin
tope, en un monitor de 2560 px una gráfica sola en su fila (las de `/graficas`, las de
`/rendimiento`, la de salud de `/placas/<id>`) llegaba a 2200 × 800 px con letra de 35 px y el
esquema de conexión a 2250 × 2500. Por eso `.grafica` no pasa de `--ancho-max-grafica` (80rem:
una gráfica sola mide como mucho 1280 × unos 600 px) y `.esquema` de `--ancho-max-esquema` (72rem). Se pone
tope al ancho y no al alto para no deformar nada: nada de `preserveAspectRatio="none"` en una
gráfica con texto (solo la minigráfica, que no lleva). **Varias gráficas se reparten la fila**
en la rejilla `.graficas` (`componentes/graficas.css`): cada una pide `--min-grafica` (34rem; 38rem
las series de `/graficas`, `.series-explorador`) y las de una fila se reparten lo que sobra, así
que a 2560 px van tres o cuatro por fila, a 1920 dos y en un portátil o un móvil una. Es flex
y no una rejilla `auto-fit` para que la última fila no deje hueco: la gráfica que se queda sola
se estira hasta el tope. Con cuatro (el histórico de una caja con VPD) nunca van tres y una: de
dos en dos hasta que caben las cuatro. La usan `/graficas`, «Comparar cajas», el histórico de la
caja, la actividad, el informe del cultivo, comparar cultivos y, en `/rendimiento`, las curvas de
cosecha junto a las cosechas en el tiempo (`.pareja-rendimiento`); las figuras pequeñas de
`/rendimiento` (barras por grupo, nubes de clima) siguen en columnas iguales
(`tests/e2e/graficas-anchas.e2e.ts`). **La letra de los rótulos, en cambio,
no escala**: la capa de lectura es contenedor de anchura y `MarcoGrafica` pone en el SVG su
`--ancho-vb`, así que `graficas.css` sabe cuántas unidades del `viewBox` vale un píxel
(`--unidades-por-px`, con división de unidades en `calc()`) y los ejes salen a 12 px en
pantalla, del móvil (donde antes quedaban en 5 px) a la gráfica sola a su ancho máximo, con un suelo de 7 unidades y un tope de 20
(15 y 16 en los rótulos de franja y la leyenda del explorador, que tienen menos hueco). Sin esa
división, el tamaño de siempre. El dibujo de la caja de «Ahora» (`EsquemaCaja`) hace lo mismo
en estrecho: su figura es contenedor de anchura, `EsquemaCaja` pone `--ancho-vb` y sus rótulos
miden `--letra-minima` (12 px) de pantalla, nunca menos de 12 unidades (`actuadores.css`); en
escritorio, la letra del atributo, como siempre. **En el móvil, además, otra forma**: un `viewBox` de 720 × 220
en 320 px de pantalla deja el área en unos 80 px de alto. Las gráficas de líneas (`Grafica`,
`GraficaExplorador`, la de «Comparar cajas»), la distribución, las barras de la actividad, las
del rendimiento (curvas de cosecha, cosechas apiladas, nubes de clima, barras por oleada) y las de
comparar cultivos pasan a `MarcoGrafica` un segundo dibujo (`estrecha`: `ANCHO_ESTRECHO` 360 × `ALTO_ESTRECHO` 270 en
`lib/grafica.ts`, con las fechas del eje aclaradas por `aclararMarcas`), y `graficas.css` enseña
`.variante-estrecha` en vez de `.variante-ancha` con `@container contenido (width <= 40rem)`. El
título, el resumen y la tabla van una sola vez; lo que se duplica es el SVG con su capa de
lectura (en los tests, `soloAncha` quita el segundo). Una gráfica nueva usa `.grafica` y
hereda el tope. **Y sola en un monitor ancho, panorámica**: la gráfica que va sola en su sección (la
actividad del micelio de un cultivo, la señal WiFi del registro de una caja, `/graficas` con una sola gráfica) lleva
`sola` (`Grafica`, `GraficaExplorador`), que pasa a `MarcoGrafica` un tercer dibujo (`panoramica`:
`ANCHO_PANORAMICO` 1440 × `ALTO_PANORAMICO` 300). Esa figura es su propio contenedor
`contenido` y no tiene tope: desde `@container contenido (width >= 80rem)` se ve
`.variante-panoramica`, que a 2560 px llena la fila con menos de 500 px de alto. Es otro dibujo
entero en el HTML, así que solo lo llevan esas; en una rejilla con varias no se pone.

**Una gráfica nueva, con `MarcoGrafica`.** Todas las gráficas SVG (las del histórico y del
explorador, la distribución, las barras por día, la comparación de cultivos, las oleadas, las
cuatro del tablero de rendimiento y la minigráfica) se pintan con `MarcoGrafica`
(`marco-grafica.tsx`): la figura con su título, el SVG con su texto alternativo, el resumen, la
tabla de datos (`TablaGrafica`) y la capa de lectura. Las del histórico (`Grafica`) resaltan
con un segundo trazo en el color de aviso (`serie-fuera`, de `serieFueraDeConsigna`) los ratos
fuera de la consigna, y su texto alternativo lo dice. Cada `Grafica` lista sus marcas debajo; si
varias comparten las mismas (el «Histórico», con cuatro), pasan `sinListaMarcas` y la sección las lista
una vez, bajo todas, en «Alertas y diario del periodo». Dentro van las primitivas de
`primitivas-grafica.tsx` (`EjeY`, `EjeX`, `LineaBase`, `SerieLinea`, `BandaConsigna`,
`BandaExtremos`, `Barras`, `FranjasActuador` —cada franja con el nombre entero de su salida
encima; agranda el margen de abajo en `ALTO_FRANJA`—, `MarcasVerticales`, `RotulosLimite`, `SinDatos`, `Leyenda`
con `MuestraTrazo` o `MuestraColor`) con la geometría de `src/lib/grafica.ts`: `geometria()` da el viewBox y el área
con los márgenes comunes (720 × 220, izquierdo de 52; se cambia solo el que haga falta) y
`escalaX()` y `escalaVertical()` pasan de datos a coordenadas. No se declaran `ANCHO`, `ALTO` ni
márgenes propios ni se copia el camino de una línea (`tests/lectura-grafica.test.ts`). La
lectura (`lectura-grafica.tsx`) es una sola para todas: el servidor calcula los puntos que se
leen (`PuntoLectura`, ya con su texto) y la capa elige el más cercano al puntero o al dedo, o
pasa de uno a otro con las flechas desde un deslizador encima de la gráfica (Tab llega a él; su
`aria-valuetext` es la lectura). Con `cursor` (`{ grupo, desde_s, hasta_s }`), las gráficas de
tiempo apiladas de un mismo grupo comparten el instante que se lee (`cursor-compartido.ts`): el
explorador y el histórico de una estación lo usan. Sin JavaScript no hay deslizador ni capa y la
gráfica es la misma. El color de una serie es `--serie`: lo pone la clase de la magnitud (`hr`, `co2`, `temp`,
`vpd`, de los tokens `--serie-*`) o la de su categoría (`linea-N`, `serie-eN`). Se enseñan en el
catálogo, en «Marco y primitivas de las gráficas».

Los campos (`input`, `select`, `textarea`) no estiran solos: en una `.fila` el campo se
lleva el sitio que sobra (`flex: 1`, como mínimo 14rem) y dentro de un `Campo` ocupa su
columna y encoge con ella. Un `<button>` sin clase no tiene aspecto (`base.css` solo le da la
letra y el cursor): el aspecto es `.boton` (`Boton`, abajo), que tiene hover, activo, foco
visible, desactivado (cursor de «no disponible») y ocupado (cursor de espera, solo con
`aria-busy="true"`).

### Componentes de Bardioc

La galería de componentes de la web es **@bardioc/ui** (Button, Badge, Input… sobre las
primitivas de shadcn y Tailwind 4), usada donde encaja con una web que funciona sin JavaScript.
La web no la usa directamente: la usan sus primitivas, que mantienen su API en español.

| Primitiva | De Bardioc | Notas |
|---|---|---|
| `Boton`, `BotonEnlace` | `Button` (`asChild` en los enlaces) | `primario` → `default`, `secundario` → `outline`, `discreto` → `link`, `peligro` → `destructive`; `normal` → `lg`, `pequeno` → `default`. `plano` y `clasesBoton` siguen siendo nativos. Ocupado (`aria-busy`), el `Spinner` de shadcn gira en el sitio del icono, decorativo (sin su `role="status"` ni su «Loading»). |
| `GrupoBotones` (`boton.tsx`) | `ButtonGroup` de shadcn | Los conmutadores (`BotonConmutador`: tema, atajos…, el modo a mano de una salida, comparar fotos) y las opciones de `SelectorSegmentado` (enlaces con `aria-current`, en un grupo `lista`). Los botones van sueltos y bajan de línea: pegados, como los pone shadcn, no caben a 390 px. |
| `Chip` | `Badge` (`neutral`, `info`, `success`, `warning`, `error`) | La forma es suya; los colores de cada tono, los de la web, con su contraste comprobado. |
| `EtiquetaEstado`, `PuntoEstado` (`etiqueta-estado.tsx`) | `StatusLabel`, `StatusDot` | El estado sin fondo (`EstadoGeneral`, la fila de `EstadoActuador`, la conexión de la pared), con la forma de la web (✓ ▲ ✕ ‖ ○ ● ◆) en lugar de su icono; el punto que late en «conectada». |
| `Campo` | `Input` y el `Textarea` de shadcn | Solo los controles de texto, número, fecha… dentro de un `Campo`: siguen siendo el mismo `<input>` o `<textarea>`, con sus atributos. |
| `Campo` con `unidad`, `ConUnidad` | `InputGroup` (`InputGroupInput`, `InputGroupAddon`, `InputGroupText`) | La unidad dentro del borde del campo, como en Home Assistant, y leída con él (`aria-describedby`). |
| `Tabla`, `TablaDatos` | `Table` (y sus partes) y `Pagination` de shadcn | Los enlaces de la paginación son el `Enlace` de la web con el aspecto de `PaginationLink` (el de shadcn es un `<a>` que recarga la página). |
| `ListaDatos`, `Dato` (`lista-datos.tsx`) | `DescriptionList`, `DescriptionListItem` | Las listas de datos de un cultivo, una regla, un insumo, una placa…; `forma="columnas"` para la ficha de una placa: es `orientation="horizontal"`, con el nombre en una columna de 10rem (`--description-list-label-width`, más ancha en la ficha de entrega) que apila nombre y valor cuando la propia lista mide menos de 28rem. Sin `divided`: la ficha comparte su sección con otros bloques. |
| `Tecla` (`tecla.tsx`) | `Kbd` | Una tecla o un atajo, con la clase `.atajo`. |
| `EstadoVacio` | `Empty` de shadcn | El de shadcn y no el de Bardioc, que pone siempre un `<h2>`. |
| `Esqueleto` (`esqueleto.tsx`) | `Skeleton` de shadcn | Sin su parpadeo: entra apagado y se queda quieto. |

Lo demás se queda nativo a propósito: el `<select>`, las casillas y los radios (los de Bardioc
son de Radix y sin JavaScript no funcionan), `Plegable` (`<details>`), el modal de confirmación
(`<dialog>`), la ayuda de un término y los menús (`popover` del navegador, en vez de su
`Tooltip`, `Popover` o `DropdownMenu`), las pestañas (enlaces, no su `Tabs`), las barras de
avance (`<meter>` y el `role="progressbar"` de `BarraProgreso`, no su `Progress`; `<progress>` no se escribe), las gráficas (SVG propio pintado en el
servidor; las suyas son de Recharts), `Medida` (su estado no cabría en un `StatusLabel`, que no
se parte), `Aviso` y `Tarjeta` (el `Alert` y el `Card` de Bardioc son siempre un `<div>`,
y los nuestros son también `li`, `p`, `article` o `section`, con su `role`). Tampoco se usa lo nuevo de la 0.11.4: `Tile` y `TileGrid` (su
`TileTrigger` es un `<button>` con `onClick`, no un enlace: sin JavaScript no abre nada; la
`Tarjeta` con `href` sí), `FacetedFilter` (menú de Radix con estado en el cliente; los filtros
son formularios GET), el `details` de `StatusLabel` (tooltip de Radix; `EstadoGeneral` usa
`popover`) ni `CopyButton` (textos de `@bardioc/i18n-core` con respaldo en inglés). El modal
de confirmación y el aviso temporal se quedan nativos: `AlertDialog` y `Sonner` necesitan
JavaScript.

La tabla entera, con el porqué de cada pieza nativa, está en el catálogo
(`/referencia/componentes/bardioc`, «Bardioc en setops»), que sale de
`src/app/referencia/componentes/bardioc.ts`; cada sección del catálogo dice además qué
componente de Bardioc lleva debajo. Y `tests/a-mano.test.ts` no deja escribir a mano lo que
tiene su componente: `<table>` fuera de `Tabla`, `<kbd>` fuera de `Tecla`, `<dl>` fuera de
`ListaDatos`, un estado vacío fuera de `EstadoVacio` ni una casilla (`className="casilla"`)
fuera de `CampoCasilla` y `Opcion`, salvo una lista blanca de excepciones con su porqué.

Cómo encaja:

- **Un módulo de cliente.** Sus componentes llevan hooks y no se marcan `"use client"`: se
  importan solo desde `src/app/componentes/bardioc.tsx`, que lo es. Se pintan enteros en el
  servidor y luego se hidratan.
- **Su CSS compilado**, `@bardioc/ui/styles/bardioc-ui.css`, se importa entero al principio de
  `globals.css` (no hace falta Tailwind). Sus capas se intercalan con las nuestras:
  `properties, theme, variables, base, components, utilities, componentes, paginas`. Su `base`
  (el preflight de Tailwind) es la misma capa que la nuestra y va antes, así que nuestra base le
  gana; sus `components` y `utilities` ganan a los estilos de elemento de `base.css`, y los de
  `componentes/` y `paginas/` les ganan a ellas: un retoque por contexto (`.x .boton`) sigue
  valiendo sobre un botón de Bardioc.
- **Sus tokens, atados a los nuestros.** Su tema va en `:root` sin capa (y en `.dark`, que la
  web no pone): `estilos/bardioc.css` (bloque 6, también sin capa) apunta cada uno a un token
  semántico (`--primary` → `--acento`, `--destructive` → `--peligro`…) y repite el
  `color-scheme`, que su `:root` fija en claro. Así sus componentes siguen el tema claro, el
  oscuro y «más contraste» sin más.
- **El aspecto de Home Assistant** que les cambia la web (pastilla, Roboto de peso medio, sin
  versalitas, el alto de los campos, la zona táctil de 44 px en el móvil) va en la hoja de la
  primitiva, sobre su `data-slot` (`.boton[data-slot="button"]`,
  `.campo [data-slot="input"]`), no en clases de Tailwind sueltas: solo existen las que Bardioc
  compiló.
- **Tests.** Su HTML lleva antes sus `data-slot` y clases, y las clases dicen cosas como
  `disabled:opacity-50`: un test mira atributos (`/\sdisabled=""/`, un lookahead por atributo),
  no el orden ni el texto de la etiqueta.

### Componentes compartidos

Lo que se repite en todas las pantallas sale de `src/app/componentes/compartidos.tsx`, con
sus clases en las hojas de `src/app/estilos/componentes/`. No se vuelve a escribir a mano:

| Componente | Clase | Para qué |
|---|---|---|
| `MensajeResultado` | `.region-resultado` y dentro un `Aviso` (`exito` o `peligro`) | El resultado de una acción (lo que devuelve un `useActionState`). Es una región `role="status"` que está siempre en la página, vacía hasta que llega algo, así que el lector de pantalla lo anuncia al llegar. Lleva la lista de errores si la hay, no enseña el resultado anterior mientras se envía y, con `esperando`, dice lo que pasa mientras tanto. |
| `Ayuda` | `.ayuda-seccion` | Qué es una sección y para qué sirve. Con `larga` y `vista="diario"` (la subsección del día a día), no sale. La ayuda de un campo es la de `Campo`. |
| `EstadoVacio` | `.vacio` (recuadro discontinuo), `.vacio-completo` | Solo «no hay nada»: sin datos, sin cultivos, sin eventos… Con `motivo` dice si no hay nada **todavía** (por defecto) o nada **con este filtro** (`data-vacio="filtro"`, con el botón para quitarlo); lo que **no se puede ahora** no es un `EstadoVacio`, es `NoDisponible`. En una pantalla o un bloque principal lleva además `para` (para qué sirve), `accion` (la primera acción, un `BotonEnlace`: si hay algo que hacer para salir del vacío, va) y `dibujo` (una escena o una especie de `ilustracion.tsx`; por defecto «sin datos», ninguno con el filtro): entonces es un bloque con el dibujo y al lado los tres textos, en ese orden. `TablaDatos` lo pasa con `vacioAccion`. |
| `Explicacion` | `.explicacion`, `.ayuda-plegable`; el «?», `.plegable-ayuda` | El cómo se lee de un bloque (una leyenda, de dónde sale una cifra, por qué está así una salida), con un `resumen` de dos o tres palabras. Tras su «?» en las vistas que pliegan las explicaciones; abierto, sin «?», en las demás. Lo que dice qué es el bloque va fuera, a la vista, en una frase. |
| `BotonAyudaBloque` y `TextoAyudaBloque` (`ayuda-bloque.tsx`) | `.ayuda-bloque`, `.ayuda-desplegada`, `.boton-ayuda` | La ayuda **única** de un grupo de un formulario (consignas, perfiles) o de una página: un «?» junto a su título con el texto y los términos del glosario en una sola ventana (`sinBreve` si el texto ya lo dice). Un bloque no lleva a la vez esto y un `AyudaTermino` o una `Explicacion`. En las vistas con las explicaciones abiertas, el texto se ve sin «?». Para la explicación de introducción de una página (la `Seccion` sin título a la vista), `ayudaDePagina` (`ayuda-pagina.tsx`) la pone junto al `h1`. |
| `DetallesTecnicos` | `.detalles-tecnicos` (un `Plegable` discreto) | Variables de entorno, rutas y lo que solo necesita quien instala la web: plegado en cualquier vista, nunca en mitad de una página de ajustes. |
| `NoDisponible` | `.no-disponible` | Lo que la sección haría y ahora no se puede, con el porqué (firmware sin la capacidad, estación que no responde). |
| `Ilustracion`, `IlustracionEspecie` | `.ilustracion` | Dibujos a línea propios (`ilustracion.tsx`): uno por especie del catálogo, el genérico, el de cada tipo de cultivo que no es de setas (`ilustracionDeTipo`), el de la caja y tres escenas de estado vacío, con `currentColor` para los dos temas. Decorativos salvo con `titulo`. Tres tamaños: `pequena` (barra y listas, sin los trazos de detalle), `media` (tarjetas) y `grande` (escenas). Una especie nueva del catálogo necesita su dibujo (`tests/ilustraciones.test.ts`). |
| `AyudaTermino` (`ayuda-termino.tsx`) | `.termino-ayuda`, `.boton-ayuda`, `.ayuda-desplegada` | El «?» junto a un término o un control (VPD, banda, «manda en la caja», oleada…): un botón que despliega la definición breve del glosario y «Más en el glosario». Ver «Ayuda, glosario y novedades». |
| `Seccion` | — | `<section id>` con su título, las acciones a la derecha del título, la ayuda (su **explicación**) debajo y su contenido (sus **datos**). Obedece a la vista de la página («Vistas»): con su `id` (o su `clave`) se puede ocultar entera, o solo sus datos o su explicación, y en «Editar vista» pinta sus casillas. Toda sección con título de la web es una `Seccion`: no se escribe `<section><h2>` a mano. Además: `ayudaAbajo` (la leyenda de unas gráficas, debajo de los datos), `tituloSoloLector` (una introducción o un bloque sin título a la vista: en «Editar vista» el título se ve), `idTitulo`, `cabeza="tarjeta"` (el título en la cabecera de una tarjeta, `CabeceraTarjeta`) y `enTarjeta` (la sección entera es una `Tarjeta`). En el panel de una estación el `id` es el de su entrada en `src/lib/secciones-estacion.ts`; `tests/panel-estacion.test.ts` comprueba que cada `<section id>` o `<Seccion id>` está en esa lista. |
| `Boton`, `BotonEnlace`, `clasesBoton` (`boton.tsx`) | `.boton` + `primario` / `secundario` / `discreto` / `peligro` / `plano`, y `pequeno` | Todo botón, sobre el `Button` de Bardioc salvo `plano` («Componentes de Bardioc»). `Boton` es un `<button>` (sin `type`, el del HTML: `submit` en un formulario); `BotonEnlace`, un enlace con el mismo aspecto (el `Enlace` de la web, o `nativo` para descargas, CSV, la API o fuera de la web; `deshabilitado` lo deja sin `href`). Con la misma `variante` y `tamano`, un `<button>` y un `<a>` miden lo mismo. `icono` va delante del texto; `ocupado` pone `aria-busy` y lo desactiva. `plano` es para el que pinta su propio componente (la «?» de la ayuda, la casilla de una tarea, un nodo del editor de recetas), que pone su hover. `clasesBoton` es para cuando el elemento lo pinta otro (la etiqueta de un selector de archivos). No se escribe `<button>` ni `className="boton…"` a mano: lo comprueba `tests/primitivas-boton-campo.test.ts`. |
| `BotonCopiar` (`boton-copiar.tsx`) | `.boton` + `secundario` y `pequeno` (por defecto) | El único «Copiar» de la web y el único sitio que toca `navigator.clipboard` («Cómo empezar», la dirección del calendario, la lista de la compra, los archivos de integración). Recibe `texto` (o una función que lo da al pulsar), `etiqueta`, `copiado` y `fallo` («No se pudo copiar: selecciónalo a mano.»); el resultado sale en un `role="status"` al lado y desaparece a los 4 s. Los `data-*` van al botón. Sin JavaScript no hace nada y el texto se selecciona a mano. No se escribe `navigator.clipboard` en otro sitio: lo comprueba `tests/boton-copiar.test.ts`. |
| `Campo`, `CampoCasilla`, `GrupoOpciones`, `Opcion` (`campo.tsx`) | `.campo`, `.con-unidad`, `.casilla`, `.grupo-opciones` | Todo campo de formulario. El control va como hijo, tal cual; el campo pinta la etiqueta, la `unidad`, la `ayuda` y el `error`, y le pone al control el `id`, `aria-describedby` (lo que ya traía, el error y la ayuda) y, con error, `aria-invalid`. `estado="cambiado"` marca lo que aún no se ha enviado; `obligatorio` pone `required` y un asterisco fuera del nombre accesible; `accion`, un botón en la misma línea; `trasEtiqueta`, la «?» de un término, en la línea de la etiqueta (la casilla de `CampoCasilla` no encoge nunca); `extra`, lo que va al final; `etiquetaComo="texto"`, para un control que no se etiqueta con `for`. `CampoCasilla` es una casilla (o un radio suelto) con su texto al lado, con `trasEtiqueta` y `extra` como `Campo` y los `data-*` en su caja; `GrupoOpciones` un `<fieldset>` de radios (`radios`: un `radiogroup`) o casillas, cada una en una `Opcion`. No se escribe `className="campo"` a mano (mismo test), ni `className="casilla"` (`tests/a-mano.test.ts`). |
| `BarraAplicar` (`barra-aplicar.tsx`) | `.barra-aplicar`, `[data-pendiente]` | El final de todo formulario que cambia algo en la placa (consignas, luz, aire y bomba, instalación, polaridad, composición): el botón principal (`texto` y `textoOcupado`, por defecto «Aplicar a la estación» y «Aplicando…»), «Deshacer cambios» y el estado en palabras en un `role="status"` («Lo que tiene la estación.», «3 cambios sin aplicar.», con `cambios`; `motivo` añade lo que falta o lo que pasará). Es un `role="group"` con nombre. Con JavaScript, el botón se desactiva sin cambios o con `errores`; antes de hidratar no, para que el formulario se envíe igual sin JavaScript; `bloqueado` (una confirmación propia sin marcar, como la casilla de la polaridad) lo desactiva siempre. Con cambios sin aplicar se queda pegada al borde de abajo del área de contenido (encima de la navegación de abajo del móvil, que no tapa, con la capa `--capa-barra-aplicar`; en el panel derecho, al borde del panel), y salir de la página pide confirmación (`beforeunload`; la navegación interna de Next no se intercepta). No sale al imprimir. No se escribe la fila de «Aplicar» a mano: lo comprueba `tests/barra-aplicar.test.ts`. |
| `Aviso`, `ListaAvisos`, `IconoTono` (`aviso.tsx`) | `.aviso`, `.aviso-info` / `-exito` / `-aviso` / `-peligro`, `.aviso-en-linea`; `.avisos` (la lista) | Todo aviso, resultado o advertencia. Cuatro tonos (`tono`: `info`, `exito`, `aviso`, `peligro`) que se leen por el icono, el fondo y el borde completo, nunca por un borde lateral solo. Dos formas: en línea (`enLinea`: icono y frase) y bloque (con `titulo` y `acciones`). `como` elige el elemento (`div`, `p`, `li`, `section`, `aside`), `role` lo anuncia (`alert`, `status`, `note`) e `icono={false}` lo quita. `ListaAvisos` es la `<ul>` con su `aria-label` para varios. El tono va en `data-tono`. |
| `Chip` (`chip.tsx`) | `.chip`, `.chip-info` / `-exito` / `-aviso` / `-peligro` / `-neutro` | Un estado en una píldora, siempre con texto además del color, con el mismo vocabulario de tonos que `Aviso` más `neutro` (el tipo es `TonoChip`, en `tono.ts`). Lo envuelven la conexión (`EstadoConexion`), el cultivo (`InsigniaCultivo`), la gravedad de un evento (`InsigniaGravedad`), una programación y «Fuera de servicio». El tono va en `data-tono`. |
| `EtiquetaEstado`, `PuntoEstado` (`etiqueta-estado.tsx`) | `.etiqueta-estado`, `.etiqueta-estado-forma`, `.punto-estado` | Un estado en palabra y forma, sin fondo, para filas, listas y cabeceras (el `StatusLabel` y el `StatusDot` de Bardioc): la forma (✓ ▲ ✕ ‖ ○ ● ◆) en el color de su `tono`, y aviso y peligro enteros en su color. Nunca se parte. El punto, lleno o hueco, es decorativo. |
| `ListaDatos`, `Dato` (`lista-datos.tsx`) | `.lista-datos`, `.lista-datos-columnas` | Toda lista de datos (término y valor: los datos de un cultivo, una regla, un insumo, una placa), sobre el `DescriptionList` de Bardioc. `forma="fila"` (los datos seguidos, en varias líneas si no caben) o `"columnas"` (término a la izquierda, valor a la derecha); un `Dato` sin valor dice «—». No se escribe un `<dl>` a mano (`tests/a-mano.test.ts`). |
| `EstadoGeneral` (`estado-general.tsx`) | `.estado-general`, `.estado-general-boton`, `.estado-general-lista`, `.estado-general-largo`, `.estado-general-corto` | El estado de una caja en una `EtiquetaEstado` (el `StatusLabel` de Bardioc) con forma, de un vistazo: ✓ en orden, ▲ avisos, ✕ grave, ‖ parada (fuera de servicio o en pausa), ○ sin datos. Lo calcula `estadoGeneral` (`src/lib/estado-general.ts`) sobre lo mismo que «Qué toca» (`colaQueToca`): alertas sin posponer (también los mantenimientos vencidos), avisos y salidas paradas por una salvaguarda; una medida fuera de consigna no cuenta (ya se ve en su tesela). Un mantenimiento vencido (sin posponer) es un aviso: si es lo único pendiente, el chip dice «▲ 1 mantenimiento» (`data-mantenimientos`) y se abre con él y su «Apuntarlo»; con otros avisos se cuenta entre ellos («2 avisos»), y en pausa o fuera de servicio manda eso. Las páginas lo piden con `estadoDeCaja`, el único sitio con el criterio. En la cabecera de la estación (todas sus subsecciones), la tesela del inicio y la portada; en el móvil, «en orden» no se pinta, y un mantenimiento pendiente va en corto («▲ 1 mant.», `.estado-general-corto`; el lector sigue leyendo el largo, `.estado-general-largo`). Con algo que mirar (y `conMotivos`), el chip es un botón que abre en un `popover` la lista `detalles`: cada motivo con su frase y su enlace («Ir a la caja», «Ver su placa», «Apuntarlo»); se abre sin JavaScript y con el teclado, y en el móvil se toca en 44 px. En la tesela del inicio (`conMotivos={false}`) sigue siendo un chip. |
| `Tarjeta`, `CabeceraTarjeta` (`tarjeta.tsx`) | `.tarjeta`, `.tarjeta-cabecera`, `.tarjeta-acciones`, `.tarjeta-pie`; `.tarjeta-enlace`, `-caducada`, `-destacada`, `-aviso`, `-peligro` | La única caja de papel: cabecera opcional (`titulo` con su `nivel`, lo que va `junto` y sus `acciones`), contenido y `pie`. Con `href`, la tarjeta entera lleva al enlace del título (lo demás que se pulsa queda por encima); con `enlace="cabecera"`, solo la cabecera (`.tarjeta-enlace-cabecera`, la tarjeta de `/estaciones`). `variante`: `caducada` (último estado conocido de algo que no responde), `destacada` (lo que está en curso), `aviso` (lo que pide atención: borde completo del tono, no lateral) y `peligro` (lo grave: borde del peligro). La tesela de una caja en el inicio la elige por su estado general: `peligro` con algo grave, `aviso` con avisos, `caducada` sin conexión; el color nunca va solo, la forma y el texto del estado lo dicen también. `CabeceraTarjeta` es la cabecera sola. Los marcos que no son tarjeta (gráfica, tabla, foto, nodo del flujo) comparten la caja de papel en `tarjetas.css`. |
| `CajasCompactas` (`cajas-compactas.tsx`), `MedidaFila` (`medida.tsx`) | `.cajas-compactas`, `.celda-caja`, `.chips-cultivos`, `.chip-cultivo`, `.alertas-caja`; `.medida-fila`, `.medida-fila-valor` | La vista compacta de las cajas del inicio: una `Tabla` quieta con una fila por caja (estado general, que abre sus motivos; nombre; zona con `conZona`; las tres medidas en `MedidaFila`, la cifra con la flecha de su tendencia y el indicador de franja fino debajo; los cultivos como chips con su fase y su día; y lo que le pasa). Columnas de ancho fijo, para que las tablas de dos zonas queden alineadas. En un hueco estrecho, cada caja es una ficha de tres líneas y cabe a 390 px. Lo grave lleva el fondo tenue del peligro, además de la forma y la palabra de su chip. En el catálogo, con las tarjetas. |
| `TablaEstaciones` (`tabla-estaciones.tsx`), `SeleccionCajas`, `CasillaCaja`, `BarraSeleccion` (`seleccion-cajas.tsx`) | `.tabla-estaciones`, `.rotulo-ficha`, `.barra-estaciones`; `.casilla-caja`, `.barra-seleccion` | La tabla de «Estaciones»: las celdas de `CajasCompactas` más la casilla, las alertas, el firmware y la última lectura, con orden, búsqueda, filtro por estado y páginas. `SeleccionCajas` guarda las cajas elegidas y la barra, que con alguna se queda pegada abajo como `BarraAplicar`, lleva sus acciones (`ACCIONES_SELECCION` en `src/lib/lista-estaciones.ts`). En el catálogo, con la tabla de datos. |
| `MenuLote` (`menu-lote.tsx`), `ResultadoLote` (`resultado-lote.tsx`) | `.menu-lote`, `.resultado-lote` | Las acciones sobre varias cajas («Acciones sobre varias cajas»): el «⋯» de la cabecera de una zona, con los enlaces a la confirmación, y el resultado caja a caja con su progreso, «Reintentar las que fallaron» y, con el firmware en marcha, «No seguir con las que faltan». |
| `Plegable` (`plegable.tsx`) | `.plegable`, `.plegable-titulo`, `.plegable-discreto` | Lo único que pinta un `<details>`: `resumen` es el `<summary>` y lo demás, el contenido. `forma`: `enlace` (la de siempre), `titulo` (un bloque de formulario que casi no se toca) o `discreto` (lo que casi nadie necesita); `abierto`, `propsResumen` (un `aria-label`, un `onClick`) y `onToggle`. `SeccionPlegable` y `BotonConfirmar` lo usan por dentro. |
| `ConIndice` (`indice-lateral.tsx`) | `.con-indice`, `.indice-lateral`, `.plegable-estrecho` | Una página de ajustes larga con su índice: fijo a la izquierda en escritorio, con un enlace al ancla de cada grupo (`entradas`) y el que se ve marcado con `aria-current` (`MarcarIndice`, con JavaScript); en el móvil no se pinta y cada grupo es una `SeccionPlegable` con `soloEstrecho`, que hace de acordeón. Una sección plegada también en escritorio cuenta para el índice por su `<details>`. Sistema › Ajustes y, de una estación, Configuración, Placa y composición y Registro. |
| `SelectorSegmentado` (`selector-segmentado.tsx`) | `.selector-segmentado` | La única forma de elegir una opción que cambia lo que se ve: el periodo del histórico, el tipo de tarea, Mes/Semana/Agenda, cómo agrupar el rendimiento, el color de un mapa de calor, el preajuste del cableado o el paso del zoom de las gráficas. Cada opción es un enlace (sin JavaScript también) y la elegida lleva `aria-current`; una opción con `href: null` sale inactiva. `desplazar={false}` cuando está a media página. Las pestañas de la cabecera son otra cosa: cambian de subsección. |
| `SelectorZona` (`selector-zona.tsx`) | `.selector-zona-cajas` (sobre `.selector-segmentado`) | Filtrar una lista de cajas por su zona (ver «Zonas»): un `SelectorSegmentado` con «Todas», cada zona con cuántas cajas tiene y «Sin zona», que lleva a la misma página con `?zona=<id>`. Recibe la `ruta`, las `opciones` de `opcionesZona` y el `filtro` de `leerFiltroZona`; sin zonas creadas no pinta nada. |
| `DesplegableCajas` (`desplegable-cajas.tsx`), `ListaCajasElegibles` (`lista-cajas-elegibles.tsx`) | `.desplegable-cajas-panel`, `.cajas-elegibles` | Elegir varias cajas cuando son muchas para un botón por caja (`/graficas`): las casillas por zona, con «Elegir toda la zona» y buscador, en un formulario GET. `ListaCajasElegibles` es solo la lista, para ir dentro de un formulario mayor (el panel «Configurar»). Un `popover` nativo, en `componentes/elegir-cajas.css`. |
| `RejillaCajas` (`rejilla-cajas.tsx`) | `.rejilla-graficas`, `.mini-caja` | Comparar muchas cajas en una magnitud: una minigráfica por caja, todas a la misma escala, con su último valor, su mínimo y su máximo (`/graficas?tipo=cajas`; en el catálogo, «Gráfica de varias cajas»). |
| `BarraFiltros` (`barra-filtros.tsx`) | `.barra-filtros` (con `.tabla-filtros`), `.barra-filtros-acciones` | La única barra con la que se filtra una lista (actividad, calendario, diario, rendimiento y toda `TablaDatos`): un formulario GET con sus campos (`Campo`, y los grupos de casillas en un `<fieldset>` con leyenda), y al final siempre «Filtrar» pequeño y secundario y, con `quitar`, «Quitar los filtros» (`data-quitar-filtro`). `ocultos` conserva lo demás de la URL. Con `plegarEnEstrecho`, en pantallas estrechas sale plegada tras «Filtros» (abierta si hay algo filtrado; `.filtros-plegables`, un `Plegable` con `.plegable-estrecho`). |
| `BarraFiltroCajas`, `CampoZona` (`filtro-cajas.tsx`) | (la de `BarraFiltros`) | La `BarraFiltros` de las listas que juntan cosas de muchas cajas, con búsqueda, caja y zona (ver «Zonas»): recibe los `parametros` de la página, conserva los que no son suyos y quita los de `olvidar` (la página, el panel). Plegada en pantallas estrechas. `CampoZona` es solo su desplegable de zona, para la barra de otra página. |
| `MenuAcciones`, `BotonBorrar` (`menu-acciones.tsx`) | `.menu-acciones`, `.menu-acciones-lista`, `.boton-borrar` | Las acciones de una tarjeta o fila (posponer, borrar, cancelar) tras «⋯», un `Plegable` que se abre sin JavaScript, en vez de varios enlaces sueltos. `BotonBorrar` es el único «Borrar» de lo que va a la papelera (un formulario con su `Boton` discreto, `data-borrar`); lo irreversible sigue con `BotonConfirmar`, cuyo «Borrar…» tiene el mismo aspecto (discreto y del color de peligro). |
| `Medida`, `GrupoMedidas` (`medida.tsx`) | `.medidas`, `.medida`, `.franja`, `.forma-estado` | Toda lectura en vivo (la tarjeta de una caja, «Ahora» y «Diagnóstico» de la estación, el cultivo, la vista de pared): el valor grande con su unidad y el color de su magnitud (`data-medida`), su estado frente a la consigna en palabra y forma (● en consigna, ▼ por debajo, ▲ por encima, ○ sin datos), el **indicador de franja** (la banda de la consigna, la raya del objetivo, la marca del valor, los límites y, con un máximo que ventila, su raya de trazos por encima de la banda, una imagen con su texto alternativo) y el objetivo; con `minigrafica`, las últimas 24 h. Tamaños `compacta` (tarjeta de una caja), `normal` (estación) y `enorme` (pared). Sin consignas (o fuera de servicio), solo el valor y una `nota`. Va siempre dentro de un `GrupoMedidas` (un `<dl>`). La lógica, en `src/lib/medida.ts`. Fuera de consigna, la tesela lleva un anillo de aviso, y sin datos uno discontinuo; la marca de la franja se desliza a su sitio nuevo. En «Ahora», por debajo de 30rem, una medida por fila. Los grupos de una caja (las tres principales, el sustrato, las derivadas) van dentro de `MedidasCaja` (`.caja-medidas`, `tarjeta-estado.tsx`): en la misma fila cuando caben a 12rem por tesela, todas del mismo ancho, y si no, cada grupo en su fila. Dentro de una `Tarjeta` `caducada`, las cifras van en tinta secundaria, sin el color de su magnitud ni el anillo de fuera de consigna; el aviso de cuándo son, `AvisoMedidasViejas` (`tarjeta-estado.tsx`). `MedidaPeriodo`, en la misma hoja: el tiempo en consigna de un periodo con su barra, la media y los extremos («Histórico») y, con `anteriorPct` y `periodoAnterior`, la diferencia con el periodo anterior bajo la cifra (▲ ▼ = y texto, sin color de aviso; `diferenciaConsigna` en `src/lib/medida.ts`). No se escribe una tesela a mano (`tests/medida-y-actuador.test.ts`). |
| `EstadoActuador` (`estado-actuador.tsx`) | `.estado-actuador`, `.estado-actuador-punto`, `.icono-salida` | Toda salida de la caja: el icono de su función, su nombre, su estado en palabra y forma (● encendido, ○ apagado, ‖ pausado, ◆ en prueba; `estadoSalida`) y el motivo breve (`motivoBreve`), con la frase de qué hace y por qué al desplegarlo. `forma="fila"` en la lista de salidas; `forma="punto"` en línea (la pared), y con `rotulo="estado"` en una tabla que ya nombra la salida (placa, prueba de salidas). Cada fila en una sola línea (icono, nombre, motivo y estado); si la lista mide menos de 26rem en una página ancha (una tarjeta de unos 370 px), en dos: icono, nombre y estado, y el motivo debajo del nombre; por debajo de 56rem de contenido, compacta: el motivo se recorta con «…» (con la zona táctil como mínimo), el estado se lee entero, un nombre largo se parte en dos renglones dentro de su fila y, al desplegar el motivo, baja a su propia fila a lo ancho con el detalle (las ocho salidas de una caja, unos 420 px a 390). La lista (`.actuadores`, `ListaSalidas`) va en columnas, tantas como quepan de 26rem, para que en un monitor ancho el estado no quede a 1900 px de su salida: una en el móvil y en la tarjeta estrecha de una caja, dos o más en «Ahora», «Diagnóstico» y las tarjetas anchas de `/estaciones`. Fuera de un contenedor `contenido`, dos líneas. Las listas de salidas van ordenadas por función con `ordenarSalidas` (`src/lib/explicacion.ts`): atomizadores, ventilador, recirculación, calentador, luz, bomba y otras. |
| `ResumenSalidas` (`resumen-salidas.tsx`) | `.resumen-salidas-rotulo` | Las salidas de una caja en una línea, para un hueco estrecho: lo parado por una salvaguarda, a mano o en prueba, con su motivo; lo encendido, por su nombre; y lo demás contado. En la tesela del panel y, con `plegadaEnEstrecho` en `ListaSalidas` (`.salidas-plegadas`), como resumen de la lista plegada en la tarjeta de `/estaciones`. |
| `EsquemaCaja` (`esquema-caja.tsx`) | `.esquema-caja`, `.pieza-caja`, `.sensor-caja`, `.caja-deposito` | La caja dibujada: la estación de frente con cada salida montada en el sitio de su función (atomizadores sobre el depósito, ventilador de renovación en la pared, luz en el techo, ventilador interior arriba, calentador en el suelo, bomba fuera con su tubo), sus sensores y el depósito, generada de su composición por `src/lib/esquema-caja.ts` (`esquemaDeEstado` del estado en vivo, `esquemaDePlaca` de la ficha). En vivo («Ahora»), cada pieza en su estado con color y forma (● ○ ‖ ◆), animada lo que se mueve, y su motivo al tocarla, pasar por encima o enfocarla; en estático («Placa y composición», `#salidas`), solo lo montado. Lo que dice está también en texto: el nombre accesible de cada pieza, el pie (salidas, sensores y depósito) y la lista de `EstadoActuador` de al lado. En estrecho, sus rótulos miden 12 px de pantalla (el de la luz a su derecha, «Depósito» bajo el vaso). En estrecho y en cualquier pantalla táctil (`pointer: coarse`), con `menus`, sus piezas no se tocan: la pista remite a la lista (`tests/e2e/ahora-movil.e2e.ts`; en el catálogo, en un hueco de móvil, `.ejemplo-movil`). No enciende nada (`tests/esquema-caja.test.ts`). |
| `Fecha` (`fecha.tsx`) | — | Una fecha en pantalla: un `<time datetime>` con el instante completo y el texto en uno de los estilos de `src/lib/fechas.ts` (`fecha` «7 dic 2026», `fechaHora` «7 dic 2026, 23:12», `corta` «7 dic»…); con `ahora`, relativa si es cercana («hace 3 h»). Si el texto abrevia, la fecha entera sale al pasar por encima. |

**Fechas**: todas salen de `src/lib/fechas.ts`, con un conjunto cerrado de estilos
(`ESTILOS_FECHA`), un formateador guardado por estilo y zona (`formatoFecha`) y la fecha
relativa de lo cercano (`fechaRelativa`). Fuera de ese módulo no se crea un
`Intl.DateTimeFormat` ni se llama a `toLocaleDateString`/`toLocaleTimeString`: lo comprueba
`tests/fechas.test.ts`.

No se escribe a mano un `<details>`, un `<summary>` ni las clases de estas cuatro primitivas
(`aviso`, `tarjeta`, `chip`, `plegable` y sus partes): lo comprueba
`tests/primitivas-aviso-tarjeta.test.ts`, que además falla si un aviso vuelve a llevar como
único acento un borde lateral grueso o si dos reglas de las hojas repiten el mismo bloque de
declaraciones.

**Utilidades de composición** (`estilos/componentes/utilidades.css`, la primera hoja del
bloque de componentes): `pila` (uno debajo de otro), `fila` (uno al lado de otro, y que bajen
si no caben; con `fila-extremos`, `fila-continua` y `alinear-base`), `rejilla` y
`rejilla-ancha` (tantas columnas como quepan), `lista-limpia` (sin viñetas ni sangría) y los
huecos `hueco-1` a `hueco-6` de la escala de espacios. Se combinan en el marcado
(`className="lista-limpia pila hueco-2"`) en vez de repetir `display: grid; gap: …` o
`list-style: none; padding: 0` en una regla con nombre propio; la regla de un componente
pone solo lo suyo. Se enseñan en el catálogo (`/referencia/componentes/composicion`).

Los formularios que editan algo guardado en la estación (consignas y ajustes de la
instalación) comparten `useBaseEditable` (`src/app/componentes/usar-base-editable.ts`): lo
que confirma la estación pasa a ser la base, y si cambia por otro lado sin nada a medio
editar, el formulario se pone al día. Su lógica, sin React, está en `ponerAlDia`, con tests
en `tests/componentes-compartidos.test.ts`.

Un formulario con respuesta (`{ ok, mensaje }` y `MensajeResultado`) no usa `useActionState`
con `<form action={…}>`: React 19 vacía así los campos no controlados al terminar la acción,
también cuando devuelve `ok: false`, y se pierde lo escrito. Usa `useAccionFormulario`
(`src/app/componentes/usar-accion-formulario.ts`), que devuelve lo mismo pero con las
propiedades del formulario en vez de la acción (`<form {...formulario}>`): envía con
`onSubmit` dentro de una transición y hace `form.reset()` solo cuando la respuesta trae
`ok`; sin JavaScript sigue siendo un `action` normal. Un segundo botón con otra acción
(«Probar» en una regla) usa `useAccionBoton`, que no vacía nunca. El estado que no es un campo
(un `useState`, o un componente con el suyo como `CampoFotos`) se reinicia aparte y solo con
`ok` (`key={estado?.ok ? estado.marca : 0}`). Quedan con `useActionState` los que no tienen
nada escrito que perder o ya lo guardan a su manera (`formulario-receta.tsx`, que repinta lo
enviado; `foto-rapida.tsx`; `formulario-nombre.tsx` y `formulario-servicio.tsx`, controlados;
«Buscar» y «Probar el aviso», sin campos; `entrar`). Lo prueba `tests/e2e/formularios.e2e.ts`.

**Catálogo de componentes** (`/referencia/componentes`, una pestaña de «Referencia»): una página
que enseña cada pieza compartida con sus variantes y con datos de ejemplo fijos (nada de la
hora actual ni de la base, para que una captura salga siempre igual). Empieza por
**Fundamentos**: todos los tokens de `variables.css` (los colores en claro y en oscuro, uno al
lado del otro, con su `color-scheme`), la escala de letra, los espacios, los radios y las
sombras. Luego las piezas: botones (también `BotonConmutador` y `BotonImprimirInforme`),
`Chip` (y `EstadoConexion`, `InsigniaCultivo`, `InsigniaFueraDeServicio`), `MensajeResultado`,
`Ayuda`, `EstadoVacio`, `NoDisponible`, `Aviso` en sus cuatro tonos y dos formas, `Avisos` y
`AlertasActivas`, `Plegable` en sus tres formas, las utilidades de composición, `TarjetaEstado`, `Medida` (con
el indicador de franja) y `EstadoActuador` en todos sus estados, `MedidaResumen`, `EnConsignaResumen` y `ActuadorResumen`, `Seccion`, las vistas, tarjetas, tablas, campos,
`SeccionConsignas`, `FormularioTarea`, pestañas, `IconoNav`, panel derecho, modal de
confirmación (`DialogoConfirmar`), gráficas, etiquetas, etc. Es la referencia antes de hacer
una pantalla, y **lo nuevo que sea reutilizable se añade ahí**.

Cada sección vive en su archivo, `src/app/referencia/componentes/piezas/<id>.tsx`, con su ancla
(`/referencia/componentes#<id>`) y su propia dirección (`/referencia/componentes/<id>`, solo esa
sección: para mirarla o capturarla). Una nueva lleva su entrada en `secciones.ts`, su archivo
en `piezas/` y su línea en `piezas/index.ts`; los datos de ejemplo que comparten varias
secciones están en `datos.ts`. `tests/catalogo.test.ts` falla si un componente de
`compartidos.tsx`, o cualquiera de `componentes/` que importen tres archivos o más, no sale
(salvo `AutoRefresco`, que recargaría la página sin parar), o si a «Fundamentos» le falta un
token. Nada de lo que se pulsa en el catálogo cambia datos: los ejemplos que actuarían sobre
tareas, cultivos o estaciones de verdad van dentro de un `inert`. Cada sección se captura en claro y
oscuro y a dos anchos en `npm run test:visual` (abajo, «Regresión visual»): una sección
nueva necesita su referencia (`npm run test:visual -- --actualizar`).

**Modales** (`src/app/componentes/usar-modal.ts`): el de confirmación
(`dialogo-confirmar.tsx`) y la paleta de búsqueda (`paleta.tsx`, ver «Navegación») son un
`<dialog>` nativo que `useModal()` abre con `showModal()` al montarse y cierra al
desmontarse: atrapa el foco, deja el resto inerte y lo devuelve a donde estaba. Un modal
nuevo usa ese gancho y la clase `.dialogo`. `Resaltado` (`resaltado.tsx`) marca con
`<mark class="resaltado">` lo buscado dentro de un texto, sin mirar acentos ni mayúsculas,
y `Tecla` (`tecla.tsx`, el `Kbd` de Bardioc) pinta una tecla.

**Aviso temporal** (`src/app/componentes/aviso-temporal.tsx`, con su cookie en
`src/lib/aviso-temporal.ts`): la frase corta que sale fija abajo tras una acción y se va
sola a los 8 segundos (`DURACION_AVISO_MS`). Es para lo que se puede recuperar: en vez de
preguntar antes de borrar, se borra y se ofrece **Deshacer** (también al marcar una tarea
hecha: `deshacer` de tipo `tarea_hecha`, que la reabre en vez de sacar algo de la papelera); lo que no se puede deshacer
sigue con el modal de confirmación (`BotonConfirmar`, `dialogo-confirmar.tsx`). Una acción
de servidor lo deja con `ponerAviso({ texto, deshacer?, error? })`
(`src/lib/aviso-servidor.ts`), que lo guarda en la cookie `setops_aviso` (10 segundos,
`httpOnly`); el layout lo pinta al repintar la página (`AvisoDeLaAccion`) dentro de
`RegionAvisos`, una región `role="status"` que está siempre en la página, así que los
lectores de pantalla lo anuncian al aparecer. Se puede cerrar antes, espera mientras tiene
el ratón encima o el foco dentro, y con él a la vista la página deja sitio al final para que
no tape lo último. Como va en una cookie y sus botones («Deshacer», «Cerrar») son
formularios, sale y funciona igual sin JavaScript (entonces se queda hasta la siguiente
página). Para un aviso que no viene de una acción de servidor, `AvisoTemporal` se usa
directamente dentro de una `RegionAvisos`, como en el catálogo.

**Tabla de datos** (`src/app/componentes/tabla.tsx`, con su estado en `src/lib/tabla.ts`):
la tabla de cualquier lista que haya que ordenar, filtrar o paginar. No se arma a mano.

- **Qué hace.** Ordena al pulsar la cabecera de una columna (un enlace; la que manda lleva
  `aria-sort` y una flecha), filtra por texto y, si una columna declara `filtro`, por su
  valor (un desplegable), pagina con tamaño de página elegible, lleva una columna de
  «Acciones» si se le da `acciones` y, sin filas, el estado vacío (`EstadoVacio`; con un filtro
  puesto, «Nada coincide» y el enlace para quitarlo).
- **El estado va en la URL y lo resuelve el servidor**, así que funciona sin JavaScript y
  el enlace se puede compartir: `orden=<columna>` (en el sentido propio de la columna, o
  `<columna>.asc` / `.desc`), `buscar=`, `filtro-<columna>=`, `pagina=` y `por=`. Lo que
  vale lo de por defecto no se escribe. Con `prefijo`, los parámetros son
  `<prefijo>-orden`…, para que dos tablas convivan en una página. Los enlaces y el
  formulario del filtro (un `GET`) conservan los demás parámetros de la página (`vista`,
  `panel`, los de otra tabla), como `enlaceVista` y el panel derecho; quien tenga que
  conservar los de una tabla en sus propios enlaces usa `parametrosDeTabla`. Con
  JavaScript, Next navega sin recargar la página ni mover el desplazamiento.
- **Dos formas de usarla.** `TablaDatos` recibe todas las filas y los `searchParams` y
  filtra, ordena y pagina en memoria (`aplicarTabla`): para las listas que caben enteras.
  `Tabla` recibe la página ya resuelta, para lo que resuelve una consulta (el registro de
  eventos, con `listarEventos`): las columnas declaran `orden: true` y el estado sale de
  `leerEstadoTabla`. Sin `url`, cualquiera de las dos es una tabla quieta, sin controles.
- **En pantallas estrechas** (`estrecho`): por defecto cada fila es una ficha, con el
  título de su columna delante de cada celda y los enlaces de orden en una línea
  («Ordenar: …»); con `"desplaza"`, la tabla se desplaza en horizontal con la primera
  columna fija.
- **Quién la usa ya:** los cultivos (`ListaCultivos`: en `/cultivos` la de en curso, con
  el prefijo `curso`, y la de cerrados, con búsqueda, filtro por estación y paginación;
  `?orden=eficiencia` sigue valiendo), los eventos de una estación (`ListaEventos`: en
  `/estaciones/<id>/eventos` con orden por fecha o gravedad, filtro por gravedad y texto,
  y 25, 50 o 100 por página; en el panel, los últimos sin controles), las tareas hechas de
  `/tareas` (`TablaTareasHechas`, prefijo `hechas`), y en «Registro» de una estación los
  arranques de la placa (`SeccionArranques`, prefijo `arranques`, filtro por motivo) y las
  alertas resueltas (`AlertasResueltas`, prefijo `alertas`). Las casillas de comparar de
  `/cultivos/todos` van dentro de sus tablas y ordenar o filtrar conserva `ids`. Quietas, sin
  `url`: lo que trabajó cada salida (`BloqueActividad`, en el «Histórico» y en el explorador)
  y el informe semanal de cada estación (`/informes`, una fila por dato, con lo de esa semana).
- **Qué no se migra.** Las tablas cortas de la placa (pines, sensores y salidas, en
  `src/app/placas/piezas.tsx`: una fila por pieza, en el orden del cableado y con columnas
  que dependen del firmware) y el rendimiento por oleada (pocas filas y una fila de total)
  no ganan nada con ordenar, filtrar ni paginar; las tablas de datos de una gráfica, «Clima
  del cultivo» y la comparación lado a lado son matrices, no listas. Las salidas de «Ahora»
  tampoco son una tabla: son la lista de `EstadoActuador`. Tests en `tests/tabla.test.ts`.

Los estados tienen un solo vocabulario, el de `tono.ts`: `info`, `exito`, `aviso` y
`peligro` (y `neutro` en un `Chip`), con sus tokens `--info`, `--exito`, `--aviso` y
`--peligro` (más `-fondo` y `-borde`). Un aviso es siempre un `Aviso` (los de una estación,
en una `ListaAvisos`; una advertencia suelta de una página, `Aviso tono="aviso"`) y `.error`
es solo el texto de un campo inválido. Los tests leen el tono en `data-tono`, nunca en la
clase.

## Navegación

La web tiene una **barra lateral** a la izquierda (el `<header class="cabecera">` del
layout), fija y a toda la altura, y el contenido ocupa **todo el ancho que queda**, también
en un monitor grande, hasta el tope del ancho de datos (ver «Estilos», «Dos anchos de
página»): lo que se ensancha son las rejillas (los bloques del panel, las gráficas, las
secciones de un grupo), no las líneas de texto, que no pasan del ancho de lectura. Sin
sesión en una web con contraseña (`/entrar`) no hay barra.

Cada estación lleva en la barra cuántas alertas pendientes tiene (`insigniaEstacion`), y estando
en una subsección de una estación, el enlace de otra lleva a esa misma subsección
(`hrefEstacionEn`, `src/lib/navegacion.ts`): comparar el histórico de dos cajas no obliga a
volver a elegir la pestaña.

La barra lleva la marca y el contador de alertas activas sin posponer (enlaza al centro de
alertas, `/actividad/alertas`), las entradas por grupos y, al pie, el desplegable de la
**vista** con «Gestionar vistas» (ver «Vistas»), el
conmutador de tema, **Salir** si la web tiene contraseña y el lema. La entrada de la página
actual va marcada (`aria-current="page"`); qué ruta es de qué entrada lo decide
`entradaActiva` en `src/lib/navegacion.ts`. La estructura que propone la web (el orden de
fábrica) es esta; cada estación sale **una sola vez**, y su control, su mantenimiento y su
configuración son subsecciones de su página («Secciones y subsecciones», abajo):

| Grupo | Entradas | Qué hay |
|---|---|---|
| **Día a día** | Panel (`/`), Actividad (`/actividad`, con su pestaña Alertas en `/actividad/alertas`), Tareas (`/tareas`) y Calendario (`/calendario`) | Lo que se mira a diario: los cultivos en marcha, lo que ha pasado en todas las cajas y cultivos, lo que hay que hacer y cuándo |
| **Cultivos** | Cultivos (`/cultivos/*`, y también `/flujo` y `/recetas`; `/especies` redirige a `/recetas`), cada cultivo en curso si son menos de cinco (`/cultivos/<id>`) y Rendimiento (`/rendimiento`) | Todo lo del cultivo; Cultivos tiene sus subsecciones En curso, Todos (`/cultivos/todos`, con la comparación), Diario (`/cultivos/diario`), Flujo de fases (`/flujo`), Especies y recetas (`/recetas`) y Etiquetas |
| **Estaciones** | Todas (`/estaciones`, solo sin estaciones o con cinco o más), una por estación (`/estaciones/<id>`, todas sus subsecciones, sus `/eventos`, `/entregar` (prepararla para dársela a otra persona: el repaso de `docs/traspaso.md` comprobado en la placa, con su ficha de entrega para imprimir), `/quitar` y `/etiqueta`; `/placas/<id>` redirige a su «Placa y composición»), Gráficas (`/graficas`) y Reglas (`/reglas`, `/reglas/nueva` y `/reglas/<id>`) | Cómo está cada caja, su histórico, su diagnóstico, su mantenimiento, su configuración, su placa y su registro; el explorador de gráficas y las reglas («cuando pase esto, haz esto») |

**Reorganización de diciembre de 2026.** Flujo de fases, Recetas y Especies dejaron de
tener entrada propia: son pestañas de Cultivos (`SUBSECCIONES_CULTIVOS`) y conservan sus
rutas, que se enlazan desde muchos sitios (y los atajos, como «G R», siguen yendo a ellas);
`entradaActiva` las marca como «Cultivos». «Comparar» se fundió con «Todos»:
`/cultivos/comparar` redirige (308) a `/cultivos/todos?ids=…#comparacion`. La lista
`/placas` también se quitó (redirige a `/estaciones`): la placa de cada caja se mira desde
su estación. Después, Recetas y Especies se juntaron en una sola pestaña, «Especies y recetas»
(`/recetas`; `/especies` redirige a ella con su ancla). «Todas» (`/estaciones`) solo sale en la barra sin ninguna estación (para dar
de alta la primera) o con `ESTACIONES_SIN_TODAS` (5) o más; con menos, cada caja ya tiene
su entrada y la página sigue existiendo (la enlazan las migas y otras páginas).
| **Gestión** | Inventario (`/inventario` y `/inventario/<id>`), Informes (`/informes`), Sistema (`/sistema`, `/sistema/vistas`, `/sistema/integraciones`, `/sistema/firmware`, `/sistema/version`, `/sistema/papelera`, `/sistema/errores`, `/sistema/restablecer`) y Referencia (`/referencia/ayuda`, `/referencia/novedades`, `/referencia/construir`, `/referencia/cableado`, `/referencia/componentes`) | Los insumos y la lista de la compra, los informes semanales, los ajustes de la web (altas, canales de alerta, copias, versión) y lo que se consulta (ayuda, novedades, montaje y el catálogo) |

El nombre de un cultivo va en una línea, con puntos suspensivos si no cabe, para que las
estaciones se vean a 1440 × 900 sin desplazar la barra (`tests/e2e/barra-lateral.e2e.ts`): entero
está en el `title` y para el lector de pantalla. En el móvil, tras «Más», baja de línea.

**Orden propio.** Cada dispositivo puede reordenar la barra **arrastrando** las entradas
(dentro de su grupo o a otro) y los títulos de los grupos; con el teclado, Alt+Mayús+↑/↓ con
el foco en una entrada la sube o la baja (al pasar del borde, entra en el grupo de al lado).
El orden va en la cookie `setops_orden_nav` (`grupo:id,id|grupo:…`, un año, escrita por el
navegador) para que el servidor pinte la barra ya ordenada; `ordenarNav` lo aplica sobre
las entradas de ahora: lo que ya no existe desaparece y lo nuevo (una caja, un cultivo) cae
detrás de la entrada que tiene delante en el orden de fábrica. «Restablecer el orden», al
pie de la barra cuando el orden no es el de fábrica, borra la cookie. Un orden guardado con
entradas que ya no existen (las de antes de la reorganización: `flujo`, `recetas`,
`especies`, `placas`, o `todas` con pocas cajas) las descarta sin más
(`tests/navegacion.test.ts`). Un grupo vacío solo se
ve mientras se arrastra (es donde soltar). El arrastre de HTML5 es de ratón: en las
pantallas táctiles no se dispara, así que «Ordenar», al pie de la barra, pone a cada entrada
y a cada grupo sus botones «Subir» y «Bajar» (44 px; «Terminar de ordenar» los quita, y una
recarga también). Una entrada se mueve un puesto como con el teclado (`desplazarEnNav`) y un
grupo cambia de sitio con el de al lado (`desplazarGrupoEnNav`); se guarda en la misma cookie
y el foco sigue al botón (`tests/e2e/movil.e2e.ts`, «ordenar la barra con el dedo»).

**Con muchas cajas.** La barra no crece con cada caja (`cajasDeLaBarra`,
`src/lib/navegacion.ts`; medido con 30 en `docs/interfaz/muchas-cajas.md`):

- **Con zonas** («Zonas»), las cajas van en un grupo por zona, en el orden de las zonas y con
  «Sin zona» al final. Cada grupo es un botón (`aria-expanded`, `aria-controls`) que lo pliega;
  plegado enseña la suma de las alertas de sus cajas (`insigniaGrupoCajas`).
- **Con más de `UMBRAL_CAJAS_BARRA` (8)**, solo salen las cajas con alertas pendientes, las
  **fijadas** (la chincheta de cada fila, un botón con `aria-pressed`) y la que está abierta;
  las demás quedan tras «Todas las cajas (N)», que es la entrada «Todas» con otro nombre y
  lleva a `/estaciones`. Encima de la lista, un campo **filtra por nombre** entre todas (sin
  mirar mayúsculas ni tildes), tengan o no alertas: así se llega a una caja para abrirla o
  fijarla. Con la barra al lado, la lista tiene su propio desplazamiento y ocupa lo que deja
  libre lo demás (lo mide `navegacion.tsx` y lo deja en `--alto-cajas-nav`; unas cuatro filas
  como poco), y la barra va más apretada: a 1440 × 900 Gráficas, Reglas y «Gestión» se ven sin
  desplazarla. En el móvil, tras «Más», la lista va entera.
- Lo fijado y lo plegado son del dispositivo, como el orden: cookie `setops_cajas_nav`
  (`f:<ids de caja>|p:<ids de zona>`, `0` es «Sin zona»; un año), que escribe el navegador y
  lee el layout para pintar la barra ya así.
- **El orden propio vale dentro de cada zona**: una caja se arrastra entre las de su zona, y
  Alt+Mayús+↑/↓ y «Subir»/«Bajar» la cambian de sitio con su vecina a la vista
  (`desplazarEntreHermanos`). El bloque de las cajas va donde la primera caja de su grupo de la
  barra. Al editar una vista salen todas las cajas, desplegadas, para poder ocultar cualquiera.
- **Con `UMBRAL_CAJAS_BARRA` cajas o menos y sin zonas no cambia nada**: una entrada por caja,
  una detrás de otra (`tests/navegacion-cajas.test.ts`, `tests/e2e/muchas-cajas.e2e.ts`).

**Sin entrada en la barra.** Algunas páginas no tienen entrada propia: se llega a ellas
desde otra. Las que cuelgan de una entrada la marcan (`entradaActiva`); las demás no marcan
ninguna.

| Página | Se llega desde | Marca |
|---|---|---|
| Asistente para empezar un cultivo (`/cultivos/nuevo`) | «Empezar un cultivo» en Cultivos, en Etiquetas y en las acciones rápidas, y los enlaces al alta de otras páginas | Cultivos |
| Informe de cierre (`/cultivos/<id>/informe`) y etiqueta de un cultivo (`/cultivos/<id>/etiqueta`) | La página del cultivo (el informe, también la comparación y Rendimiento) | Cultivos (o el cultivo, si tiene entrada) |
| Todos (`/cultivos/todos`, con la comparación), Diario de todos (`/cultivos/diario`), Flujo de fases (`/flujo`), Especies y recetas (`/recetas`) y Etiquetas (`/cultivos/etiquetas`) | Las pestañas de Cultivos (y los atajos, la búsqueda y los enlaces de otras páginas) | Cultivos |
| Estaciones (`/estaciones`), con menos de cinco | Las migas y los enlaces de otras páginas | Ninguna (con «Todas» en la barra, «Todas») |
| Etiqueta de una caja (`/estaciones/<id>/etiqueta`) | La subsección «Mantenimiento» de la estación | La estación |
| Vistas, integraciones, versión y papelera (`/sistema/…`) | Las pestañas de Sistema (la versión, también el aviso de versión nueva) | Sistema |
| Ayuda, novedades, construir, cableado y componentes (`/referencia/…`) | Las pestañas de Referencia (la ayuda, también cada «?» y la tecla `G` `Y`; las novedades, el aviso tras actualizar) | Referencia |
| Buscar (`/buscar`) | «Buscar» sin JavaScript y «Ver todos los resultados» de la paleta (abajo) | Ninguna |
| Acciones rápidas (`/rapido`) | El «+» de la navegación de abajo del móvil («Acciones rápidas») | Ninguna |
| Vista de pared (`/pared`) | «Vista de pared» en el panel de inicio; se pinta sin barra («Vista de pared», abajo) | Ninguna |

**Buscar (Ctrl+K).** Arriba de la barra está «Buscar», que abre la **paleta de comandos**
(`src/app/componentes/paleta.tsx`); también se abre desde cualquier página con Ctrl+K (⌘K
en Mac), y con la misma combinación se cierra. Encuentra:

| Grupo | Qué busca | A dónde lleva |
|---|---|---|
| Acciones | Empezar un cultivo, apuntar una tarea, «Anotar en…» cada cultivo en curso y «Abrir las consignas de…» cada caja | Al formulario correspondiente |
| Ajustes | Al buscar, cada sección de ajustes o acciones de cada estación por sus palabras clave («sonda» o «calibrar» dan «Instalación de caja1»; «token», solo en las cajas que tienen esa sección) y los grupos de Ajustes de `/sistema` («copia» da «Copia de seguridad») | A la sección, con su ancla (`/estaciones/<id>/configuracion#instalacion`, `/sistema#copia`); si va plegada, llega abierta (`AbrirPlegada`) |
| Páginas | Las de la web por su nombre («Flujo de fases», «Informes»…, y algún sinónimo: «copia de seguridad» da «Sistema») y las subpáginas de cada estación («Histórico de caja1») | A la página |
| Cultivos | En curso y cerrados: nombre, especie, sustrato, notas, receta y caja | `/cultivos/<id>` |
| Estaciones | Nombre en la web, nombre de la placa, dirección y MAC | `/estaciones/<id>` |
| Tareas | Pendientes y hechas: título y detalle | `/tareas?tarea=<id>#tarea-<id>` (las hechas, a `/tareas#hechas`) |
| Recetas | Propias y predefinidas: nombre, descripción y nombre de sus fases | `/recetas#receta-…` |
| Especies | Nombre común y científico, de serie y propias | `/recetas#<clave>` (la especie en «Especies y recetas») |
| Diario | El texto de las anotaciones de cualquier cultivo | La anotación en su diario (`…/diario#anotacion-<id>`) |

No distingue mayúsculas ni acentos («girgola» encuentra «Gírgola»), cada palabra de la
consulta tiene que aparecer (en cualquier orden y en cualquier parte del texto) y lo
encontrado sale resaltado. Sin escribir nada ofrece los atajos: las acciones y las páginas.
«Ajustes» va justo debajo de «Acciones», por encima de «Páginas».
Cada grupo enseña como mucho 5 resultados (`LIMITE_PALETA`) y dice cuántos hay; «Ver todos
los resultados» lleva a la página **`/buscar?q=…`**, que da lo mismo con 25 por grupo
(`LIMITE_PAGINA`) y un formulario normal: es a donde lleva «Buscar» **sin JavaScript**.

- **Teclado y accesibilidad.** Es un modal con el patrón de *combobox* con lista: el foco
  no sale del campo (`role="combobox"`, `aria-controls`, `aria-expanded`), ↑ y ↓ (o Re Pág
  y Av Pág) mueven la opción activa (`aria-activedescendant` sobre un `role="listbox"` con
  sus `role="group"` y `role="option"`), Intro la abre y Escape o pulsar fuera cierran. Sin
  opción activa, Intro lleva a `/buscar`. El número de resultados se anuncia
  (`role="status"`), y la opción activa se distingue por el fondo y una marca a la
  izquierda, no solo por el color. Al llegar a una tarea, una anotación, una receta o una
  especie, la fila queda marcada (`:target`); por eso los resultados que llevan a un ancla
  son enlaces normales y no navegación interna de Next.
- **Dónde se resuelve.** En el servidor (`src/lib/busqueda.ts`): lo que está en SQLite, con
  `LIKE` sobre el texto pasado por `sin_acentos()`, una función que la web registra en la
  conexión (`node:sqlite`) y que normaliza igual que el código (`normalizar` en
  `src/lib/busqueda-formato.ts`, que es lo que comparte con el navegador); los comodines
  `%` y `_` de lo escrito se buscan como letras. Lo que vive en el código (especies,
  recetas predefinidas, páginas, acciones y ajustes) se filtra con la misma normalización. No hay
  índice ni migración: con el tamaño de una base local, recorrer las tablas es inmediato.
  La paleta pregunta a `GET /api/buscar?q=…` (JSON, `no-store`) tras 150 ms sin teclear
  (`ESPERA_BUSQUEDA_MS`) y cancela la petición anterior. Es una ruta interna de la web, no
  parte de la API de lectura: **solo con sesión** (sin ella, 401 sin tocar la base; el
  token de `SETOPS_API_TOKEN` no la abre), igual que la página `/buscar`.
- **Añadir algo a la búsqueda**: un tipo nuevo va en `GRUPOS_BUSQUEDA`
  (`busqueda-formato.ts`) y su consulta en `buscar()`; una página nueva, en `PAGINAS`
  (`busqueda.ts`); un ajuste nuevo, con sus palabras clave en la sección o el grupo de
  `src/lib/busqueda-ajustes.ts` (por su `id` de `SECCIONES_ESTACION` o de `GRUPOS_AJUSTES`,
  que un test comprueba). Los ajustes se buscan solo por esas palabras fijas: ningún valor de
  la estación (ni token, ni contraseña, ni dirección) y ninguna petición a la placa; qué
  secciones tiene cada caja lo dice `seccionesPresentes` (`src/lib/secciones-presentes.ts`),
  lo mismo que usa su panel. Tests en `tests/busqueda.test.ts` y
  `tests/e2e/busqueda-ajustes.e2e.ts`.

Cada entrada lleva delante su **icono** (`icono-nav.tsx`, SVG propios, sin librería); la de
un cultivo, el **dibujo de su especie** (`ilustracion.tsx`, la genérica si no es del catálogo),
y la de una estación, una **cajita con su número** (`numerosCajas` en `src/lib/navegacion.ts`:
el número de su nombre si ninguna otra lo lleva, si no el menor libre; dos cajas nunca
comparten número). La barra se puede **plegar** con el botón ««» que hay junto a la marca: se
queda en 4,5rem con solo los iconos y los distintivos (el nombre sale al pasar el ratón), para dejar más sitio al contenido.
La preferencia va en la cookie `setops_barra`, como el tema, así que el servidor la pinta
ya plegada, sin parpadeo; plegada, los conmutadores del pie se guardan. En el móvil no
aplica: allí ya se pliega tras «Más».

Cada estación sale dos veces, una en cada uno de los dos últimos grupos: son sus dos
mitades (`AREAS_ESTACION` en `src/lib/secciones-estacion.ts`). Dentro de una estación, las
pestañas son solo las de su mitad («Ahora | Histórico», o «Mantenimiento | Configuración |
Registro») y un enlace lleva a la otra.

**Panel de inicio** (`/`, `src/app/panel-inicio.tsx`, `src/lib/panel-cultivos.ts` y
`src/lib/que-toca.ts`): un cuadro de mandos de las cajas y sus cultivos. Arriba, el **resumen
del día** (`gruposResumenDia`, `src/lib/resumen-dia.ts`): una lista corta, con un icono, un enlace
y la cifra en negrita en cada línea, en dos grupos. «Qué hacer» lleva las tareas de hoy y las
vencidas, contadas, y los cambios de fase de los próximos siete días; «Cómo han ido las cajas», lo
que cada caja estuvo fuera de consigna una hora o más en las últimas 24 h («caja2 estuvo fría 3 h
esta noche»: de noche si dos tercios o más cayeron entre las 22:00 y las 8:00), primero la que
más. Entre los dos ocupan cinco líneas como mucho (`MAXIMO_LINEAS_RESUMEN`), también con 30 cajas:
lo que no cabe se cuenta en la última línea de su grupo («y 28 cajas más fuera de consigna»), que
lleva al calendario o a Estaciones. Sin nada que contar, una frase, que solo dice «todo en orden»
si tampoco hay nada en «Qué toca ahora». Las alertas no van en la lista: están en la línea de
recuentos y en esa cola. El resumen de la mañana de los canales de aviso tiene su propio texto
(`componerResumenDia`, con `MAXIMO_FASES` y `MAXIMO_CAJAS_FUERA`). Debajo, una línea de recuentos («2 cultivos en marcha en 2 cajas · sin
alertas activas · 2 plazas libres»). En el móvil no sale ninguna de las dos.

**En el móvil, primero cómo están las cajas** (`TiraDeCajas`, `tiraCajas` en `src/lib/inicio.ts`;
hasta 40rem de ventana): una línea por caja con su nombre, su estado general y sus tres medidas
en cifras, que lleva entera a su «Ahora». La medida fuera de consigna va con su forma (▼ ▲) y el
fondo del aviso; una caja que no responde lleva rayas, no su última lectura. Van por gravedad y,
con más de seis cajas (`UMBRAL_TIRA`), solo las tres primeras (`MAXIMO_TIRA`) que piden atención o
tienen una medida fuera de consigna, y «y 5 por mirar · 22 en orden (19 fuera de consigna)».
Debajo, «Qué toca ahora» enseña los tres asuntos más urgentes (`MAXIMO_QUE_TOCA_MOVIL`) y «Ver los
N», un enlace (`?cola=entera`) que pinta la cola entera. En ancho no sale ni una cosa ni la otra.

**Lo urgente va arriba**: en ancho, lo primero del panel es «Qué toca ahora» (abajo), con seis cosas como
mucho, y debajo las cajas. Con más de cuatro cajas, entre la cabecera y la cola va además la
franja de estados («Con muchas cajas», abajo).

Las cajas se pintan **por gravedad** (con incidencia, con aviso, sin conexión, en pausa y las
que van bien; dentro, por nombre) y, si hay zonas, agrupadas por zona. En «tarjetas», **una
tesela por caja** (también las vacías): su
conexión, sus tres medidas con su indicador de franja (`Medida` compacta), los puntos de sus
salidas (`EstadoActuador` en punto; en un hueco estrecho, en su lugar una línea que se lee
sin `title`, que en una pantalla táctil no existe: primero lo parado por una salvaguarda, a mano
o en prueba, con su motivo breve, después «Encendido: calentador, luz» con el icono delante de
cada nombre y el resto contado, «6 apagadas»), sus cultivos (el que manda señalado si hay varios, con
su fase, su día y el avance, los enlaces «Anotar» y «Trasladar» y, si tiene fotos, su foto de
portada en pequeño) y sus plazas libres con
«Empezar un cultivo», «Histórico» y «Consignas». De las alertas, la tesela solo dice cuántas
hay, con un enlace a la cola. **«Anotar» en un cultivo** abre la anotación mínima en un modal
(`AnotarUnToque`, `anotar-un-toque.tsx`), sin pasar por el panel derecho: una foto (con el dedo,
el toque abre la cámara directamente), el peso cosechado, opcional, y una línea de texto; el
segundo toque, «Anotar», la guarda con `anotarEnDiario`. Con peso es una cosecha (en la oleada de
la última) y sin él una nota, «Foto» si solo lleva la foto (`src/lib/anotar-un-toque.ts`). La
confirmación queda junto al botón con «Deshacer» (`borrarAnotacion`, a la papelera); «Más
campos» y, sin JavaScript, el propio enlace llevan al formulario entero
(`/cultivos/<id>?panel=anotar`). La tesela lleva además dos **cuentas atrás**. La del depósito: las horas
de atomizador que le quedan (lo que aguanta, de Mantenimiento, menos lo gastado desde el último
relleno apuntado) y cuántos días son al ritmo de los últimos siete, con su margen del día que
más gastó al que menos. La de la próxima oleada de cada cultivo que ya ha cosechado o está en
una fase de clase «producción» de su receta: en cuántos días, del intervalo más corto al más largo entre
oleadas (los de `/rendimiento`). Sin datos suficientes no hay número, se dice: sin capacidad
o sin relleno apuntado, el depósito lo indica y lleva a Mantenimiento; con menos de dos días
con dato no da días; una oleada con menos de dos intervalos reales en que basarse dice «pocos
datos». En un hueco estrecho, el depósito va sin su margen ni esos avisos. A 1440 y a 390 px, con las dos cajas de
la demo, lo primero de la cola se ve entero en la primera pantalla y las dos teselas van debajo (`tests/e2e/demo.e2e.ts`). Un cultivo se **traslada
arrastrándolo** a otra caja con plazas libres: pide confirmación y hace lo mismo que el
formulario de traslado de su página, llevándose las consignas si va a mandar allí
(`arrastrar-cultivos.tsx`). El arrastre necesita ratón y JavaScript; con el teclado o en una
pantalla táctil se usa «Trasladar».

**«Qué toca ahora»**, arriba del todo: una sola cola con las tareas vencidas y las de hoy y lo que pasa
ahora en las cajas (alertas activas sin posponer, caja que no responde, depósito sin agua, avisos del
recolector, pausa y fuera de servicio), priorizada: lo grave, las tareas vencidas, los avisos y
mantenimientos, las tareas de hoy y lo que solo informa. Se pinta en grupos, cada uno con su
rótulo (un título de nivel 3) y su lista: **«Urgente»** (lo grave, con el fondo y el borde del
peligro, como un aviso de peligro), **«Las cajas»** (avisos, mantenimientos, pausa, fuera de
servicio y el aviso de las copias), **«Tareas vencidas»** y **«Para hoy»**, en ese orden
también en el móvil (`gruposQueToca`, `src/lib/que-toca.ts`); un grupo vacío no sale y, si
solo hay uno, va la lista sin rótulo. Bajo su rótulo, una tarea no repite la insignia
(«Tarea vencida», «Tarea de hoy»): basta «hace 3 días». Cada cosa sale **una vez**: la caja
caída es un solo elemento aunque estén su alerta y su aviso de desconexión, el depósito vacío
tapa el fallo de su sensor y un mantenimiento vencido con su tarea pendiente sale como la tarea.
También avisa del cambio de fase que dejará a un compañero de caja fuera de su límite crítico, que
no cuenta en la tesela de la caja porque aún no le pasa nada (ver «Compañeros de caja»).
Cada elemento lleva su acción, con formularios y enlaces (sin JavaScript): la casilla para
hacer la tarea (o «Hecha y apuntar» si sale de un mantenimiento), «Mañana» para pasarla un día,
«Apuntarlo» para un mantenimiento y «Ir» a la caja, al cultivo o al inventario. El inicio enseña
las `MAXIMO_QUE_TOCA` (6) primeras de la cola, que ya viene por urgencia; lo demás se cuenta
debajo («Y 54 más: 46 tareas y 8 de las cajas.») con «Ver todas las tareas» (`/tareas`) y «Ver
todas las alertas» (`/actividad/alertas`): `recortarQueToca`, `src/lib/inicio.ts`. Después de
las cajas,
**«Lo próximo»** (los cambios de fase programados, que dicen si solo se anotarán porque en la
caja manda otro; las cosechas esperadas, con la fecha aproximada del fin de la fase si tiene
duración, y las tareas de los próximos tres días) y **«Lo último»** (ver «Actividad»), sin las
alertas que siguen activas: esas ya están en la cola. «Lo último» es historia ya pasada y va
callado: sin la raya de color de /actividad y con el tipo («Alerta», «Incidencia») y su icono
en el tono del texto secundario, para no competir con la cola. Desde unos 1600 px de ventana (80rem de
contenido), lo próximo y lo último van en un lateral. Las cuatro partes son secciones que se
ocultan con las vistas (`seccion:inicio/cajas`, `…/que-toca`, `…/proximos` y `…/lo-ultimo`).
La lista de estaciones con su alta está en `/estaciones`.

**Con muchas cajas** (`src/lib/inicio.ts`, `tests/inicio.test.ts`). Con cuatro cajas o menos
el inicio es el de arriba, sin nada más. Con más de cuatro (`UMBRAL_RESUMEN`):

- **Franja de estados** (`ResumenEstados`, un `SelectorSegmentado`), entre la cabecera y la
  cola: «Todas 30 · ✕ 5 con incidencia · ▲ 3 con aviso · ○ 1 sin conexión · ‖ 2 en pausa · ✓ 19
  bien», con las formas de `estado-general.ts`; los estados sin cajas no salen. Cada cifra es un
  enlace (`?estado=incidencia#cajas`) que deja en la lista solo esas cajas; «Ver todas» lo quita.
  El estado sale del estado general y de la conexión (`estadoResumen`): una caja que no responde
  es «grave» en su chip («No responde») y aquí cuenta como «sin conexión»; «en pausa» incluye
  las fuera de servicio. Una caja con un mantenimiento vencido cuenta «con aviso»: «bien» es sin
  nada pendiente, la misma cuenta aquí, en `/estaciones` y en la pared en mosaico (las tres usan
  `estadoDeCaja`, `src/lib/estado-general.ts`).
- **Grupos por zona**: cada zona con su cabecera (nombre, cuántas cajas y su resumen, «✕ 1 · ‖ 1
  · ✓ 6») y sus cajas por gravedad; las sin zona, al final. Sin zonas, un solo grupo sin
  cabecera (`gruposInicio`).
- **Dos densidades**, con un conmutador encima de las cajas: **«Tarjetas»** (las teselas) y
  **«Compacta»** (`CajasCompactas`, `cajas-compactas.tsx`: una fila por caja con su estado, que
  abre sus motivos, su nombre, sus tres medidas con el indicador de franja y la flecha de su
  tendencia —`MedidaFila`—, sus cultivos como chips con su fase y su día, y lo que le pasa en
  palabras). Es una `Tabla`; en el móvil cada caja es una ficha de tres líneas (nombre y estado,
  las tres medidas, cultivos y alertas) y cabe a 390 px. Con más de ocho cajas
  (`UMBRAL_COMPACTA`) la compacta es la de partida. La elección va en la dirección
  (`?densidad=tarjetas`, sin JavaScript) y se recuerda en cada dispositivo en la cookie
  `setops_inicio_densidad` (`RecordarDensidad`; no es un POST, también vale en la demo).
- **En «Tarjetas» con más de ocho cajas, las que van bien siguen en fila**, debajo de las
  tarjetas de su zona: una caja que no pide nada no ocupa media pantalla, y las que sí piden algo
  se ven enteras. Filtrando por «bien» salen todas en tarjeta (`enTarjeta`).

Con las 30 cajas del escenario, a 1440 × 900 y a 390 × 844 la franja y lo primero de la cola se
ven sin desplazarse (`tests/e2e/muchas-cajas.e2e.ts`); medidas y capturas en
[`docs/interfaz/muchas-cajas.md`](../docs/interfaz/muchas-cajas.md).

Pintarlo cuesta las mismas consultas SQL con 2 cajas que con 30: cada dato se lee para todas a la
vez (`cultivosEnCursoPorCaja`, `lineasDeTiempo`, `lecturasRecientes`, `estadosMantenimiento`…).
Algo nuevo que haga falta por caja o por cultivo se lee igual, no dentro del bucle:
`tests/consultas-inicio.test.ts` falla si el número crece con las cajas.

**Primeros pasos** (`src/lib/primeros-pasos.ts`, `componentes/primeros-pasos.tsx`): con la web
recién instalada, arriba del panel sale una lista de siete pasos, cada uno «Hecho» o
«Pendiente» según los datos reales y con su botón a donde se hace: dar de alta una estación
(hay alguna), comprobar sus sensores (cada estación ha guardado alguna lectura con humedad y
CO₂; lleva a la ficha de su placa), poner su altitud y calibrar el CO₂ (cada estación tiene
apuntada una calibración, en su mantenimiento o desde «Calibrar el sensor de CO₂»; lleva a
sus ajustes de la instalación), empezar un cultivo (alguno, en curso o cerrado), configurar un
canal de alertas, programar las copias de seguridad y poner contraseña de acceso (los tres
según el entorno; llevan a su apartado de `/sistema`). No pregunta a ninguna estación. Se
descarta con un botón (para toda la web: queda en `ajustes_web`, `primeros_pasos_descartados`)
y se vuelve a enseñar desde `/referencia/ayuda`; desaparece sola cuando están todos hechos.

**Panel derecho** (`src/app/componentes/panel-derecho.tsx`): un panel pegado a la derecha,
encima del contenido, para hacer algo sin salir de la pantalla en la que se está. Lo abre
un parámetro de la URL (`?panel=<id>`), así que lo pinta el servidor como cualquier página
y funciona sin JavaScript: el botón que lo abre (`EnlacePanel`) y «Cerrar» son enlaces que
conservan los demás parámetros; pulsar fuera lo cierra, y con JavaScript también Escape. Su
**ancho se cambia** arrastrando el borde izquierdo (o con las flechas, con el foco en él) y
se recuerda en el navegador (`localStorage`, clave `setops_panel_ancho`) para todos los
paneles, entre 320 px y el 95 % de la ventana. Es
reutilizable: una página lee `panelPedido(parametros)` y, si hay uno, pinta `<PanelDerecho>`
con el contenido que quiera. Hoy lo usan:

| Dónde | Parámetro | Qué abre |
|---|---|---|
| Panel de inicio, en cada caja («Consignas») | `?panel=consignas-<id de la estación>` | Las consignas de esa caja |
| Panel de inicio, junto a «Vista de pared» («Enlace para una pantalla») | `?panel=pared` | El generador del enlace de la pared: zona, densidad y tema (`GeneradorPared`) |
| Una estación, en Ahora e Histórico (en Ahora, «Cambiar consignas», bajo las medidas) | `?panel=consignas` (y, sin enlace en la página, `instalacion`, `mantenimiento`, `firmware`, `nombre` y `token`) | Esa sección de la otra mitad de la estación, tal cual |
| Un cultivo en curso, sección «Caja» («Consignas de la caja») | `?panel=consignas` | Las consignas de la caja en la que está |

Las páginas no llevan migas de pan: dónde estás lo dicen la entrada marcada de la barra, la
cabecera de la página (su título y, en una sección con subsecciones, la pestaña actual) y el
título de la pestaña del navegador. Cada pestaña tiene su título con la
plantilla «<página> · setops» del layout; la de un cultivo lleva su nombre, y la de una
acción rápida, la acción («Anotar · Acciones rápidas»). En pantallas de
menos de 56rem la barra pasa arriba y se pliega: quedan a la vista la marca, el contador de
alertas. Abajo, fija, va la **navegación inferior** (`navegacion-inferior.tsx`) con los
cuatro destinos de cada día (Panel, Tareas con su contador, Cultivos y Estaciones), el «+» de
las acciones rápidas en medio y «Más»,
que abre la barra entera encima de la página, con su propio desplazamiento, aunque se haya
bajado. «Más» es la etiqueta de la casilla que despliega la barra (se abre sin JavaScript) y
sustituye al antiguo «Menú» de arriba: en el móvil hay un solo sitio para lo demás. Con
JavaScript se vuelve a plegar al cambiar de página. Con un campo con el foco (el teclado en
pantalla abierto) la navegación de abajo se aparta, para no tapar el
botón de enviar (al perder el foco vuelve con un pequeño retraso y nunca mientras se pulsa, para que
el toque a un botón del borde de abajo no acabe en ella; `BarraAplicar` se mueve a la par), y el viewport lleva `interactive-widget=resizes-content`.

**Acciones rápidas** (`/rapido`, `src/lib/acciones-rapidas.ts`). Delante de las cajas se usa
el móvil con una mano y se hace poco y siempre lo mismo. En pantallas de menos de 56rem hay un
**botón de acción** (`boton-accion-rapida.tsx`), el «+» de la navegación inferior, que abre una
hoja (`<dialog>`) con las acciones. Va dentro de la barra y no flotando sobre la página, donde
tapaba campos, textos y botones:

| Acción | Sobre qué | Qué hace (acción de servidor que reutiliza) |
|---|---|---|
| Anotar | un cultivo | Nota o incidencia en el diario (`anotarEnDiario`) |
| Foto | un cultivo | Abre la cámara directamente (`capture="environment"` en `CampoFotos`) y guarda la foto en una nota del diario (`anotarEnDiario`), reducida en el navegador como siempre |
| Cosecha | un cultivo | Peso (teclado decimal), en lo que no son setas también cantidad y unidad, y oleada (teclado numérico; propone la última) (`anotarEnDiario`) |
| Medida | un cultivo | Lo que mide la planta o el bloque (`anotarEnDiario`): el número, con la última medida, su unidad y su ejemplar ya puestos; lo demás, plegado en «Cambiar qué se mide». Si ya se miden varias cosas en él, las otras son botones (`?como=<id de la medida>`) |
| Tarea hecha | — | Las vencidas y las de hoy, cada una con «Hecha» (`completar`, o `completarConMantenimiento` si sale de un aviso de mantenimiento; la de limpiar el depósito lleva además «Y rellenado») |
| Lista de la compra | — | Lo que está bajo su mínimo, marcable «en el carro», con «Comprado» por insumo (`comprar`) y compartir o copiar la lista |
| Encender la luz | una caja | 15 minutos, todas o una por su nombre, y «Volver a su horario»: las luces a mano de «Ahora» (`cambiarLucesAMano`), con su contraseña, que se pide al pulsar si la web no la recuerda. Dice cuánto le queda a la que ya está a mano y, con alguna encendida y un cultivo en la caja, ofrece «Hacer una foto». Solo se ofrece si alguna caja lleva luces; se elige entre las que llevan, y con un firmware sin `luces_a_mano` dice que hay que actualizarlo |
| Pausar la caja | una caja | La pausa de mantenimiento de siempre (`SeccionPausa` y `pausarCaja`): 10, 20 o 30 min, alargar y reanudar |
| Rellené el depósito | una caja | «Hecho hoy» del mantenimiento (`marcarMantenimiento`); debajo, vaciar y limpiar el depósito (en las cajas con atomizadores, y con un segundo botón que apunta también el relleno si la caja lleva su cuenta), el filtro, los discos y la limpieza. Solo se ofrece si alguna caja tiene apuntado lo que aguanta su depósito, y el botón grande solo en esas |

Cada acción es una sola pantalla (`/rapido?accion=…`) con pocos campos, botones de al menos
44 px (los grandes, 3,5rem) y, al terminar, una confirmación clara («Anotado en Bloque A.»,
«Hecha: «Girar los bloques».») con **Deshacer** donde existe: la anotación va a la papelera
(`borrarAnotacion`) y la tarea se reabre con el aviso temporal de la propia acción (el mismo
que en `/tareas`, que también quita la siguiente de una que se repite); son formularios, así
que también funcionan sin JavaScript. **Sobre qué**: si solo hay un cultivo en curso o una caja, no se
pregunta; si hay varios, se eligen con botones grandes, con el **último usado primero**
(cookie del dispositivo `setops_rapido`, `c<id>-e<id>`, que escribe el navegador al elegir).
Si se abre desde la página de un cultivo (también desde el QR de su etiqueta) o de una caja,
ya va elegido (`?cultivo=` o `?estacion=`); desde un cultivo, las acciones de caja van a la
suya, y desde una caja con un solo cultivo, las de cultivo van a ese. **Sin JavaScript** el
botón es un enlace a `/rapido`, que tiene la misma lista. En `/rapido` también es ese enlace
(marcado como página actual) y no abre la hoja.

En las pantallas táctiles (`@media (hover: none)`, en la hoja de cada pieza) no hay nada que dependa de
pasar el ratón: el «+» de cada día del calendario está siempre a la vista y, como el arrastre
de un cultivo a otra caja no funciona con el dedo, cada cultivo del panel de inicio lleva
«Trasladar», que abre la sección «Caja y traslado» de sus «Ajustes». En el flujo de fases
las salidas a mano de cada tarjeta ya son botones.

**Esperas.** Los enlaces internos usan el `Link` de `src/app/componentes/enlace.tsx`, no el de
`next/link` (lo comprueba `tests/espera.test.ts`). Si la página tarda más de 150 ms, en su
sitio sale un esqueleto quieto con la forma de la página (título, pestañas y tarjetas con
sus teselas) y los lectores de pantalla oyen «Cargando la página…». No hay `loading.tsx` a propósito: con él Next manda la primera carga por
partes, así que una estación inexistente respondería 200, `/entrar` no redirigiría desde el
servidor y sin JavaScript se vería solo el esqueleto. La señal es de los enlaces: no sale al
ir atrás o adelante en el historial ni al enviar formularios. Los conmutadores de tema y de
los atajos marcan con `aria-busy` (y borde discontinuo) el botón que se está enviando.

### Ayuda, glosario y novedades

- **Glosario** (`src/lib/glosario.ts`): la única fuente de los términos que se explican (VPD,
  punto de rocío, banda de consigna, ráfagas, autoajuste de la ráfaga, renovación, tiempo máximo, «manda en la caja»,
  eficiencia biológica, oleada, autocalibración del CO₂, altitud, pausa, fuera de servicio,
  fase, receta, actividad del micelio, ciclo día y noche…), cada uno con su clave, su
  definición breve (como mucho 200 caracteres), su explicación y dónde se usa; y «cómo se
  hace» de las tareas frecuentes (empezar un cultivo, trasladarlo, cambiar de fase, actualizar
  el firmware y probar las salidas).
- **Ayuda en su sitio** (`AyudaTermino`, `src/app/componentes/ayuda-termino.tsx`): un botón
  «?» junto al término que despliega su definición breve y «Más en el glosario». Usa el
  atributo `popover` del navegador: se abre y se cierra sin JavaScript, con el teclado (Intro o
  Espacio; Escape lo cierra) y sin pasar el ratón; donde el navegador lo sabe anclar
  (`position-area`) sale debajo del «?», y si no, centrado. No va dentro de un `<label>` ni de
  un `<summary>`: junto a ellos. Un término nuevo se añade al glosario y se usa con su clave
  (`<AyudaTermino clave="vpd" />`); `tests/glosario.test.ts` comprueba que cada clave usada
  existe. La ayuda larga de cada sección no sale en la subsección del día a día.
- **`/referencia/ayuda`**: el glosario entero, en orden alfabético y con un ancla por término
  (`/referencia/ayuda#vpd`, a donde lleva cada «?»), «Cómo se hace», el enlace a
  `docs/problemas.md` y, si se descartaron, el botón para volver a enseñar los primeros pasos.
- **`/referencia/novedades`** (`src/lib/novedades.ts`): las tres últimas entradas de la web en
  `CHANGELOG.md` hasta la versión instalada (la de `web/package.json`), empezando por lo «Sin
  publicar» que ya trae; lo del firmware no sale. El archivo se busca en la carpeta de la
  web, en la de arriba o donde diga `SETOPS_CHANGELOG`; la imagen que construye
  `scripts/publicar.sh` lo lleva (lo copia al contexto de `docker build`). Sin él, la página lo
  dice y no hay aviso. **Aviso tras una actualización**: la web guarda en `ajustes_web`
  (`novedades_vistas`) la huella de lo enseñado; la primera vez solo la apunta, y si cambia
  sale arriba del contenido una línea «La web se ha actualizado» con «Ver las novedades» y
  «Cerrar» (un formulario: funciona sin JavaScript), hasta que se abre la página o se cierra.

### Secciones y subsecciones

No hay modos de vista (hasta diciembre de 2026 hubo un conmutador «Día a día / En
profundidad»; se quitó; las **vistas** de ahora son otra cosa: qué partes se ven, ver «Vistas»). En su lugar, **cada sección enseña primero lo necesario para el día
a día, y lleva lo demás —más complejidad o más profundidad— a sus subsecciones**:

- **Cabecera de sección** (`CabeceraSeccion`, `src/app/componentes/cabecera-seccion.tsx`, en
  el catálogo): la usan todas las secciones. Lleva el `<h1>`, lo que va junto a él (estado de
  la conexión, insignias, el refresco), los botones (los que abren el panel derecho) y las
  **pestañas** de sus subsecciones, enlaces normales con la actual marcada
  (`aria-current="page"`). Si no caben (a 390 px, las siete de una estación), la fila se desplaza
  y `IndicioPestanas` (`indicio-pestanas.tsx`) trae la actual a la vista y pone en el `<nav>`
  `data-mas-izquierda` / `data-mas-derecha` (con el tono de la marca más grave que queda fuera):
  el CSS desvanece ese borde y enseña su forma; sin JavaScript no hay indicio. Una pestaña puede llevar una **marca** (`marca`: tono y etiqueta,
  ▲ aviso, ✕ peligro, ● info) cuando dentro hay algo pendiente: en una estación, «Ahora» con
  avisos o algo grave (si solo le toca un mantenimiento, no) y «Mantenimiento» con tareas vencidas o un firmware nuevo
  (`pestanasConMarcas`, `src/lib/secciones-estacion.ts`). Se queda **pegada arriba** al desplazarse (`position: sticky`), y
  con las flechas **← y →** se pasa a la subsección anterior o siguiente
  (`teclas-pestanas.tsx`), salvo escribiendo en un campo, con un modal o el panel derecho
  abiertos, con una tecla modificadora o si el foco está en algo que usa las flechas (un
  deslizador, una tabla que se desplaza). En una pantalla táctil (móvil o tablet) hace lo mismo
  **deslizar el dedo**: hacia la izquierda, la subsección siguiente; hacia la derecha, la
  anterior. Cuenta solo un gesto claramente horizontal, largo (64 px o el 18 % del ancho) y
  rápido (menos de 0,7 s) que no empiece en los 24 px de cada borde, que son del navegador
  (`src/lib/deslizar.ts`); y no si empieza en algo que ya usa el dedo de lado (una tabla o la
  fila de pestañas que se desplazan, una gráfica con `touch-action` propio, un deslizador, algo
  que se arrastra, o lo marcado con `data-sin-deslizar`), con un modal o el panel derecho
  abiertos, con dos dedos o con la página ampliada. En estas páginas, con pantalla táctil, el
  «atrás» que Chrome hace con ese mismo gesto va apagado (`overscroll-behavior-x` en
  `estructura/cabecera-seccion.css`): haría las dos cosas a la vez. A la derecha van los
  botones de la página, que nunca llevan a una de sus pestañas, y un «⋯» que abre, en un `popover`
  (`popovertarget`: sin JavaScript), «Editar vista» («Vistas») y «Pausar la actualización».
  **En el móvil** (hasta 40rem) ocupa como mucho dos filas: la del título, que no se parte (el
  título se corta con «…», el refresco es solo su punto de en vivo y el resto de lo de junto
  no encoge), con el «⋯» al final, que ahí abre también los botones de la página, y la de
  las pestañas, que se desplazan. La línea bajo el título (`debajo`, un resumen de la página) va después de la cabecera y no se queda pegada.
  En la de una estación, con más de una caja, el nombre lleva al lado un ▾ (`SelectorCaja`,
  `selector-caja.tsx`) que abre en otro `popover` las demás cajas, cada una en la misma
  subsección (`hrefEstacionEn`) y con sus alertas pendientes (`insigniaEstacion`): se cambia
  de caja en dos toques sin abrir «Más». Con zonas las agrupa por zona, y en cada grupo van
  primero las que tienen alertas (`gruposSelectorCaja`); con más de `UMBRAL_CAJAS_BARRA` cajas
  lleva arriba un buscador por nombre (`ListaSelectorCaja`, `selector-caja-lista.tsx`: el
  filtro necesita JavaScript; sin él queda la lista entera) y la lista se desplaza dentro del
  `popover`. Sale mientras no hay barra lateral (hasta 56rem); para
  hacerle sitio, «conectada» se queda en su punto en el móvil (la palabra, para el lector).
- **Títulos**: en cada pestaña el `<h1>` es el de la sección («Cultivos», «Sistema», el nombre
  de la estación o del cultivo) y no cambia al cambiar de pestaña; la pestaña marcada dice
  dónde se está. El `<title>` del navegador es «Pestaña · Sección», o solo «Sección» en la
  primera (`tituloSubseccion`, `src/lib/secciones-web.ts`). Una página que cuelga de una
  pestaña sin serlo (los eventos o quitar una estación, una sección del catálogo) lleva su
  propio `<h1>`, con la pestaña de la que sale marcada y sin migas. Lo comprueba
  `tests/titulos-seccion.test.ts`.
- **La primera subsección es la del día a día.** Las páginas les pasan a sus componentes un
  nivel de detalle (`type Vista = "diario" | "profundo"`, `src/lib/vista.ts`): `diario` en la
  primera y `profundo` en las demás. Lo que no va se omite en el servidor, no se oculta con
  CSS, y lo que solo usa eso no se calcula.
- **Los formularios que no se usan a cada rato van al panel derecho** (`?panel=…`):
  «Empezar un cultivo» (`/cultivos?panel=nuevo`), «Anotar» en un cultivo
  (`/cultivos/<id>?panel=anotar`, desde cualquiera de sus subsecciones, la estación, el QR
  y, sin JavaScript o con «Más campos», el «Anotar» en un toque del panel de inicio) y la configuración del explorador de gráficas
  (`/graficas?panel=configurar`) y el alta de una receta (`/recetas?panel=nueva-receta`,
  botón «Nueva receta» de su cabecera y «Crear una receta» del estado vacío) y su importación
  desde un archivo (`/recetas?panel=importar-receta`, «Importar una receta» de la cabecera).

| Sección | Primera subsección (día a día) | Las siguientes |
|---|---|---|
| Una estación (`/estaciones/<id>`) | **Ahora**: `#ahora` (medidas frente a su consigna con la minigráfica de la última hora, la caja dibujada con, a su lado, pausa, depósito, luz y cultivo en curso, y los actuadores; en un monitor ancho, dibujo, estado y salidas en fila, y las acciones y el cultivo en un lateral: `tests/e2e/ahora-ancho.e2e.ts`), `#pausa`, `#servicio`, `#anotar` (con cultivo en curso) y `#cultivo` | **Histórico** (`/historico`: periodo de 24 h a 1 año, VPD, actividad de las salidas, CSV), **Diagnóstico** (`/diagnostico`: dirección · MAC · firmware · origen, punto de rocío, VPD, tiempo en marcha, WiFi y último reinicio; y `#placa` —chip, red, diagnóstico y pines—), **Mantenimiento** (`#mantenimiento`, `#tareas`, `#firmware`), **Configuración** (`#consignas`, `#funciones` —luz, recirculación y bomba, con sus capacidades—, `#plazas`, `#instalacion`, `#alertas-caja` —las reglas de alerta calladas en esta caja—, `#nombre`, `#token`, `#quitar`), **Placa y composición** (`/composicion`, todo desplegado: `#salidas` y `#sensores`, cada una con su pieza, su pin, su conmutador y su estado; `#piezas` —el formulario para cambiar la composición— con `#esquema` justo debajo, `#cambios`, `#correccion` y `#consumo`) y **Registro** (`#eventos` —los 20 últimos—, `#arranques`, `#alertas`, `#informe` y `#salud`). Cada salida, en el dibujo y la lista de «Ahora» y en la tabla `#salidas`, despliega al tocarla su menú: modo manual y prueba («Menú de cada salida», abajo) |
| Un cultivo (`/cultivos/<id>`) | **Resumen**: `#resumen`, `#estado` («Cómo va»), `#tareas`, `#estres` («Horas fuera de rango»), `#ficha` (con `#coste` y `#linaje`) y `#caja` | **Diario** (`#galeria` y todas las anotaciones en `#diario`), **Fases** (`#programadas`: todos los cambios y el formulario para programar otro), **Rendimiento y clima** (`#vida`, `#micelio`, `#rendimiento` con su tabla y sus barras, `#clima`) y **Ajustes** (`#traslado`, `#cerrar`, `#editar`, `#borrar`) |
| Cultivos (`/cultivos`) | **En curso**: los cultivos en curso con su fase y su día, en una tabla que se filtra por caja, zona y texto y va de 25 en 25 | **Todos** (`/cultivos/todos`: en curso y cerrados, tablas que se ordenan, filtran y paginan, casillas para comparar —con 2 a 4 marcados la comparación sale arriba, en `#comparacion`— y el CSV), **Diario**, **Flujo de fases** (`/flujo`: el tablero por fase y, en «Por receta», el flujo de cada receta), **Especies y recetas** (`/recetas`, cada especie plegada con su ficha y sus recetas, y el alta de una receta en el panel derecho; `/especies` redirige aquí) y **Etiquetas** |
| Sistema (`/sistema`) | **Ajustes**: cada grupo con su estado y sus controles, que se guarda por separado, con índice lateral en escritorio y acordeón en el móvil (`ConIndice`); lo que solo se cambia al desplegar, en la tabla plegada «Solo desde el despliegue» (`src/lib/variables-despliegue.ts`) | Vistas, Integraciones, **Firmware de las cajas** (`/sistema/firmware`: la versión de cada una, cuáles tienen una nueva y la actualización escalonada, «Acciones sobre varias cajas»), **Versión** (`/sistema/version`; antes, `/sistema#version`) y Papelera |
| Referencia (`/referencia/ayuda`; `/referencia` lleva aquí) | **Ayuda** | Novedades, Cómo empezar, Construir, Cableado y Componentes. `/empezar` lleva a Cómo empezar y `/construir` a Construir. Fueron pestañas de Sistema: `/sistema/ayuda`, `/sistema/novedades`, `/cableado` y `/sistema/componentes/…` redirigen (308, con la consulta) a su sitio (`REDIRECCIONES_REFERENCIA`, next.config.ts), y en las vistas conservan su clave de entonces (`seccion:sistema/cableado/…`) |
| Estaciones (`/estaciones`) | Comparar cajas (`#comparar`, con dos o más) y, por caja, lo del día a día (lo demás, en las subsecciones de cada estación, también su placa) | — |

Las secciones de una estación y de un cultivo salen de sus listas (`SECCIONES_ESTACION` y
`SECCIONES_CULTIVO`, con `PAGINAS_ESTACION`/`PAGINAS_CULTIVO` y `pestanasEstacion`/
`pestanasCultivo`); las de Cultivos, Sistema y Referencia, de `src/lib/secciones-web.ts`.
Las páginas largas, Sistema › Ajustes y la Configuración, Placa y composición y el Registro de una estación, llevan
índice lateral (`ConIndice`, `componentes/indice-lateral.tsx`): fijo a la izquierda en
escritorio, con un enlace al ancla de cada grupo y el que se está viendo marcado; en el móvil
no se pinta y, en las de ajustes, cada grupo es una `SeccionPlegable` con `soloEstrecho`, un
acordeón con el primero abierto (el Registro no: sus secciones son cortas). En la
Configuración de una estación, cada panel del acordeón lleva junto al título su valor actual
(«HR 90 % · CO₂ 800 ppm · 21 °C», «2 plazas», «con calentador · flotador · sin sonda del
sustrato», «avisa de todo»), sacado de lo que ya tiene el contexto, sin preguntar a la placa
(`src/lib/resumen-secciones.ts`); si un valor no está ahí, dice lo que hay dentro. «Placa y
composición» lleva en el móvil el mismo acordeón con resumen, con «Salidas» y «Sensores»
abiertas, y en escritorio deja plegadas las de consulta rara (`SECCIONES_PLEGADAS`,
`src/lib/secciones-estacion.ts`).
`tests/secciones.test.ts` pinta cada subsección de una estación y de un cultivo con los
cargadores caros vigilados (`ajustesDelPanel`, `placaDeLaEstacion`, `listarPerfiles`, `climaCultivoEnCache`…):
la del día a día no llama a ninguno, y cada uno solo se llama en su subsección.

**Una subsección nueva** se añade a su lista (o a `secciones-web.ts`) y la página pone
`CabeceraSeccion` con esas `pestanas` y su `actual`; si es de una estación o de un cultivo,
su ruta es una carpeta con un `page.tsx` de tres líneas que llama a `PanelEstacion` o a
`DetalleCultivo` con su `pagina`.

**Textos.** Cada cosa se nombra de una sola forma:

- **Estación** es lo que la web vigila, con su nombre, conexión, consignas, firmware y
  token; **caja**, solo el recinto físico (montarla, abrirla, limpiarla, si lleva
  calentador, su depósito) y lo que pasa dentro («la caja no regula nada»).
- **Actuador** es cada atomizador, el ventilador y el calentador; **salida**, solo el pin
  de la placa que lo manda (la prueba de salidas, la polaridad).
- **Consigna** es lo que se le pide a la estación (objetivo ± banda, máximo de CO₂,
  renovación); **objetivo** es solo el centro de una consigna con banda («objetivo 90 ±
  5 %»), nunca la consigna entera.
- **Fase**, no «paso», para cada etapa de una receta (los pasos son los del asistente y los
  primeros pasos); y lo que se aplica al cambiar de fase son **sus consignas**, no «el
  perfil» (los perfiles son los juegos de consignas guardados del formulario).
- Un mensaje de error dice qué hacer después («…: comprueba que la web sigue en marcha y
  vuelve a intentarlo, o …»), y un botón dice lo que hace («Dar de alta una estación», no
  «Empieza por…»).
- Las ayudas largas (`Ayuda larga`) no salen en la subsección del día a día (`vista="diario"`);
  ahí ninguna ayuda pasa de 200 caracteres (lo comprueba el e2e).
- Los términos que necesitan explicación llevan su «?» (`AyudaTermino`), con el texto del
  glosario: no se escribe a mano otra definición en la pantalla.
- Los nombres de variables de entorno (`SETOPS_…`) solo salen en `/sistema`; las demás
  pantallas remiten a ella (lo comprueba el e2e).

En **Estaciones** (`/estaciones`) sale de cada estación el nombre, la conexión, alertas y
avisos, las tres medidas frente a su consigna con la minigráfica de 24 h, cada salida con
su frase, el cultivo en curso y el enlace a su página, que es también toda la cabecera de la
tarjeta. En un hueco estrecho (el móvil) la tarjeta va compacta, solo con CSS: cada aviso en un
renglón (qué pasa y desde cuándo; el detalle, en la caja), las tres medidas alineadas y las salidas
plegadas tras su resumen (`ResumenSalidas`, el mismo del panel: «Encendido: calentador · 7
apagadas»). Lo demás está en sus subsecciones; quitarla, en su «Configuración». «Añadir una estación», en la cabecera, lleva al alta de
**Sistema**.

La lista se ve en **tarjetas** o en **tabla** (`src/lib/lista-estaciones.ts`,
`tests/lista-estaciones.test.ts`), con un conmutador que sale con dos cajas o más. Con más de ocho
(`UMBRAL_TABLA`) la tabla es la de partida; la elección va en la dirección (`?ver=tabla`) y se
recuerda en cada dispositivo en la cookie `setops_estaciones_forma`. La tabla
(`TablaEstaciones`, `tabla-estaciones.tsx`) lleva una fila por caja: estado general, nombre, zona
(si hay zonas), las tres medidas con su franja, cultivos en curso, alertas activas, firmware y
última lectura (la del recolector o, si la caja no ha contestado desde que arrancó la web, la
última guardada). Es una `Tabla`: se ordena por cualquiera de esas columnas (de partida, por
gravedad), se busca por nombre (`?buscar=`), se filtra por estado
(`?filtro-estado=sin-conexion`, los estados del inicio) y va de 50 en 50 filas; la zona se filtra
con el selector de siempre (`?zona=`). No lee el histórico de 24 h de cada caja, que solo pintan
las tarjetas. En el móvil cada caja es una ficha compacta.

Cada fila tiene su **casilla**, y la barra de debajo (`BarraSeleccion`, `seleccion-cajas.tsx`;
pegada al borde de abajo con alguna elegida) dice cuántas hay y ofrece «Comparar» (de dos a
cuatro, en la misma página) y «Ver en gráficas» (hasta 40, `/graficas?e=1,3`; con más de seis se
abren en «Comparar cajas»); si no se puede, dice por qué. Con cualquier número de cajas ofrece además las acciones de «Acciones sobre varias
cajas» (abajo). Lo elegido se conserva al ordenar, filtrar o pasar de página. Una acción más que
solo lleve a una página se añade a `ACCIONES_SELECCION`; una que haga algo, como `children` de la
barra. Sin JavaScript las casillas son de un formulario que lleva a la comparación.

Con dos o más estaciones, **Comparar cajas** (`#comparar`, clave de vista
`seccion:estaciones/comparar`; `src/lib/comparar-cajas.ts` y `componentes/comparar-cajas.tsx`)
pone de dos a cuatro lado a lado con las mismas escalas: una columna por caja con sus medidas
(la franja con la escala común de todas, `escalaFranjaComun` en `src/lib/medida.ts`), su
objetivo de consigna, sus salidas y el enlace a cambiar sus consignas; debajo, una gráfica por
magnitud con la última hora de todas superpuesta, una línea por caja (trazo y color, como al
comparar cultivos). En el móvil las columnas se apilan y la sección va plegada (`SeccionPlegable` con
`soloEstrecho`), abierta si se han pedido unas cajas (`?cajas=`) o se llega por su ancla. Va siempre detrás de la lista. Con hasta
cuatro cajas van todas y, como cada una ya tiene su tarjeta encima, sin la columna
(`columnas={false}`): solo una fila compacta por caja con sus tres franjas en la escala común
(`FranjasCajas`, sin cifras; cada franja dice su valor en su texto alternativo) y las gráficas.
Con más, cada una lleva su columna y se eligen con casillas (`?cajas=1,3`). Con la lista en
tabla se eligen en ella: la comparación sale solo cuando se pide, sin casillas propias.

En **Cultivos** (`/cultivos`) salen los cultivos en curso, cada uno con su fase y su día
(`faseDelCultivo` en `src/lib/recetas.ts`: la fase de su receta; sin ella, el último cambio
de fase anotado; y si tampoco, «Inicio», como en «Clima del cultivo»). En la cabecera,
«Paso a paso» lleva al asistente y «Empezar un cultivo» abre el **alta rápida en el panel
derecho** (`?panel=nuevo`, con `?estacion=` y `?origen=` ya elegidos). **Todos**
(`/cultivos/todos`) tiene los en curso y los cerrados (`#cerrados`, de los más recientes a
los más antiguos; tablas de datos —«Componentes compartidos»— que se ordenan por sus
columnas, p. ej. con `?orden=eficiencia` por eficiencia biológica de mayor a menor y los que
no la tienen al final, se buscan, se filtran por estación y se paginan), las casillas y el
botón de comparar (`#comparar`) y el CSV (`#exportar`). Los enlaces al alta desde otras
páginas se construyen con `enlaceNuevoCultivo` (`src/lib/secciones-cultivo.ts`).

El **asistente** (`/cultivos/nuevo`, `enlaceAsistente`; admite `?estacion=` y `?origen=`)
da de alta un cultivo en seis pasos: **Tipo** (setas, plantas, brotes o propagación, con su
dibujo; un enlace que ya trae tipo, especie o receta se lo salta), **Qué** (una especie del
catálogo de ese tipo u «Otra», nombre propuesto «Especie, lote N» e inicio), **Cómo** (receta,
solo las de ese tipo y primero las de la especie —la de serie o la primera propia es la que se
propone—, con la vista previa y el calendario de la elegida), **Dónde** (caja: las plazas libres, los cultivos que ya hay y si sus consignas casan
con las de la receta, con la tolerancia de `TOLERANCIA_CONSIGNAS`; si las especies conviven, ver
«Compañeros de caja»; si la caja no la va a
mandar, avisa de que su fase solo se anota; las llenas no se pueden elegir; y si la receta pide algo que
la caja no lleva —calor sin calentador, luz sin salida de luz—, lo explica sin impedir elegirla,
aquí y en el resumen: `faltasDeCaja`, `src/lib/necesidades-receta.ts`; si una fase necesita luz lo
dice el horario de su perfil y, si no lleva, su clase, `clasesConLuz`), **Con qué** (en setas,
sustrato, peso y el inóculo o su lote; en plantas, medio, número de plantas y si salen de semilla,
esqueje o trasplante; en brotes, gramos de semilla por bandeja y bandejas; en propagación, planta
madre y esquejes o alvéolos; y el gasto de insumos propuesto) y **Resumen** (lo que se va
a crear: el cultivo, los cambios de fase con su fecha, las tareas de la fase en curso y las
consignas que se aplican). El estado vive en la URL: cada paso es un formulario GET que
lleva lo anterior en campos ocultos, así que funciona sin JavaScript, «Atrás» no pierde
nada y un paso al que se llega sin lo anterior completo salta al primero que falta
(`resolverPaso`). «Otra» se guarda además como especie propia del tipo elegido al empezar el
cultivo, salvo que se desmarque «Guardarla en mis especies» (el resumen lo dice; en el alta
rápida la casilla está sin marcar). Solo el último envía con POST (`crearConAsistente`), con los mismos
campos que el alta rápida. La lógica, sin React, en `src/lib/asistente-cultivo.ts`; los
pasos se pintan con `PasosAsistente` y `BotonesPaso` (`pasos-asistente.tsx`, en el
catálogo).

**Cerrar** un cultivo pide el motivo (terminado, agotado, contaminado u otro; en los que no
son setas, también plaga, trasplantado y, en plantas, espigado, y «contaminado» se lee
«enfermo»: `motivosOfrecidos`, `src/lib/cierre-cultivo.ts`) y una
valoración breve («qué haría distinto»), y lleva a su **informe de cierre**
(`/cultivos/<id>/informe`, `informeCultivo` en `src/lib/informe-cultivo.ts`): la ficha
(especie, receta, cajas, fechas y origen), las cosechas por oleada con el total y, en setas, la
eficiencia, el clima por fase (medias y % del tiempo en consigna) con las gráficas de
`src/lib/comparar.ts`, las horas fuera de rango por fase y sus diez peores episodios, la línea de vida, la cronología (fases, traslados, cosechas e
incidencias), las notas destacadas (las que tienen etiquetas o fotos), hasta 8 fotos
repartidas por toda su vida, los insumos, la energía y su coste, y la valoración, que se
puede corregir después. Es el resumen de un cultivo cerrado: lo enlazan su página, la comparación y
Rendimiento; de uno en curso sale como provisional. Se imprime (o se guarda como PDF) sin la
barra lateral, en A4, en el tema claro aunque se vea en el oscuro, sin partir tablas ni
gráficas y con las líneas en negro (`estilos/paginas/informe-cultivo.css`).

La **página de un cultivo** (`/cultivos/<id>`) sigue el patrón del panel de una estación:
una lista única de secciones repartidas en subsecciones (`SECCIONES_CULTIVO` en
`src/lib/secciones-cultivo.ts`; la tabla, en «Secciones y subsecciones»). En el Resumen, la
sección `#caja` dice en qué caja está y con quién la comparte; mandar en sus consignas y
trasladarlo a otra están en `#traslado`, en Ajustes. «Anotar» (en la cabecera de todas sus
subsecciones) abre el formulario del diario en el panel derecho (`enlaceAnotar`); desde el QR
de su etiqueta (`?desde=qr`) los botones «Anotar», «Hacer una foto» y «Apuntar una cosecha»
lo abren ya en su tipo.

### Vistas

Una **vista** dice qué partes de la web se ven. La web no tiene cuentas: las vistas son de la
instalación (base de datos, migración 41) y se ven igual desde cualquier dispositivo, y **cada
navegador recuerda cuál usa** (cookie `setops_vista_activa`, un año; `setops_vista` fue otra
cosa hasta diciembre de 2026 y no se reutiliza).

- **Dos de fábrica.** «Todo» lo enseña todo y no se edita, ni se renombra ni se borra.
  «Por defecto» es la que usa un navegador que no ha elegido otra (o cuya vista se borró): se
  edita, pero no se renombra ni se borra. Las demás («propias») se crean, se renombran, se
  duplican (se crean «a partir de» otra, con lo que oculta) y se borran en **Sistema › Vistas**
  (`/sistema/vistas`), donde también se ve lo que oculta cada una, con «Volver a enseñar», y
  «Enseñarlo todo». Borrar pide confirmación; los navegadores que la usaban pasan solos a «Por
  defecto».
- **Cambiar de vista**: el desplegable «Vista» de la barra lateral (al pie, junto al tema; en
  el móvil, tras «Más»; con la barra plegada no sale). Sin nada que elegir (sin vistas propias y
  con «Por defecto» en uso y sin ocultar nada, `hayVistasQueElegir`) queda solo «Gestionar vistas». Es un formulario `GET /vistas/usar?id=…&volver=…`, que
  deja la cookie y vuelve a la página (`volver` solo vale si es una ruta de esta web): sin
  JavaScript lleva su botón «Usar»; con él, cambia al elegir. Por ser un GET funciona también
  en la demo.
- **Qué se puede ocultar** (`src/lib/vistas-claves.ts`): cada **sección** entera, o solo sus
  **datos** o su **explicación**; las **pestañas** de la cabecera de una sección (sus
  subsecciones), y las **entradas** y los **grupos** de la barra lateral. Las claves son
  estables y van **por patrón de página, no por cosa concreta**: ocultar la explicación de
  «Plazas» en la configuración de una estación la quita en todas.

  | Qué | Clave | Ejemplo |
  |---|---|---|
  | Una sección | `seccion:<ámbito>/<id>` | `seccion:estacion/ahora/pausa` |
  | Sus datos / su explicación | `…#datos` / `…#explicacion` | `seccion:estacion/configuracion/plazas#explicacion` |
  | Una pestaña | `pestana:<ámbito de su ruta>` | `pestana:estacion/diagnostico` |
  | Una entrada de la barra | `nav:<id de la entrada>` | `nav:actividad`, `nav:estacion-3` |
  | Un grupo de la barra | `nav:grupo-<id>` | `nav:grupo-gestion` |

  El **ámbito** de una página sale de su ruta (`ambitoDeRuta`): sin los números y con la
  primera subsección con nombre (`/estaciones/3` es `estacion/ahora`; `/estaciones/3/historico`,
  `estacion/historico`; `/cultivos/7`, `cultivo/resumen`; `/cultivos`, `cultivos/en-curso`;
  `/flujo`, `cultivos/flujo`; `/sistema`, `sistema/ajustes`). Las entradas de la barra de una
  caja o de un cultivo concretos sí van una a una (`nav:estacion-3`): es la forma de quitar de
  la barra una caja que no interesa; para todas a la vez está el grupo. Lo mismo los bloques
  de cada caja en `/informes` (`seccion:informes/estacion-3`).
- **Editar vista.** La cabecera de cada página (`CabeceraSeccion`, nivel 1) lleva en su «⋯» «Editar
  vista», que pone la página en ese modo con `?editar-vista=1` (también funciona sin
  JavaScript). Sale una franja con la vista que se edita, «Terminar» y «Gestionar vistas»; cada
  sección enseña sus casillas («Sección», y «Datos» y «Explicación» si los tiene), cada pestaña
  y cada entrada y grupo de la barra la suya. Cada casilla es un botón de un formulario
  (`alternarOcultoVista`, con `aria-pressed`): se envía y la página se vuelve a pintar. Lo oculto
  sigue a la vista, rayado y con el letrero «Oculto en esta vista», para poder volver a
  enseñarlo; una sección oculta entera se queda en su título y sus casillas. Las pestañas
  siguen en modo edición al pasar de una a otra. Con «Todo» en uso no hay casillas: la franja
  ofrece «Editar «Por defecto»» (cambia a ella y sigue editando) o «Crear una vista nueva».
- **Explicaciones plegadas o abiertas** (columna `explicaciones`, migración 44;
  `plegaExplicaciones`). En una vista que las pliega (de fábrica, «Por defecto»; una nueva copia
  lo que tenga su origen) la explicación de cada `Seccion` sigue en el HTML, pero tras un «?»
  junto al título (`InterruptorAyuda`, un `Plegable` de forma `ayuda`) que la abre en su sitio
  sin JavaScript (`ayuda.css`, con `:has()`; sin `:has()` se ve abierta), bajo el título aunque
  la sección la lleve abajo (`ayudaAbajo`). Tocar fuera del «?» y de su texto la cierra
  (`CerrarAyudas`, en el layout), como la de un término. «Todo» las enseña
  siempre abiertas, y al editar la vista también. El layout pone `data-explicaciones="plegadas"`
  en `<html>` para lo que no es una sección: `Explicacion` (el cómo se lee de un bloque, tras su
  propio «?»), la ayuda única de un grupo o de una página (`ayuda-bloque.tsx`) y los resúmenes de
  las gráficas que repiten su tabla (`data-resumen-lista`), que quedan solo para lectores de
  pantalla. Se cambia por vista en Sistema › Vistas
  (`cambiarExplicacionesVista`). Lo que solo sirve a quien instala la web (variables de entorno,
  rutas) va siempre en `DetallesTecnicos`, plegado en cualquier vista.
- **Lo oculto no se pinta**: no se esconde con CSS. Una pestaña oculta no sale (salvo la de la
  página en la que se está, que sigue abriéndose por su enlace) y las flechas ← → se la saltan;
  una entrada oculta no sale en la barra y un grupo sin entradas tampoco. El panel de una
  estación y el de un cultivo, que pintan sus secciones de una lista, ni siquiera calculan las
  ocultas (`seccionOculta`).

**Cómo funciona por dentro.** El proxy pasa la ruta y la búsqueda de la página en una cabecera
interna (`x-setops-url`). Cada página con cabecera llama al empezar a `await cargarVista()`
(`src/lib/vista-activa.ts`), que lee la cookie, la vista y lo que oculta **una vez por
petición** (`cache()` de React) y lo deja para el resto del pintado
(`src/lib/vistas-estado.ts`); `Seccion`, `SeccionPlegable` y `CabeceraSeccion` lo leen sin
`await` (siguen siendo síncronos: se pintan igual en los tests). Sin vista cargada (un test, el
catálogo) se pinta todo, como siempre. El layout la lee aparte (`leerVista`, sin dejarla) para
la barra, cuya parte de edición mira la URL en el navegador: el layout no se vuelve a pintar al
cambiar de página. `tests/vistas.test.ts` comprueba que toda página con `CabeceraSeccion` llama a
`cargarVista`.

**Una sección nueva** es una `Seccion` con su `id` (o con `clave`: sin «/», dentro del ámbito
de la página, como un `id`; con «/», entera; `false`, nunca se oculta). Su explicación va en
`ayuda` (debajo del título, o con `ayudaAbajo` debajo de los datos) y sus datos, en los hijos:
así se pueden ocultar por separado. Una explicación que solo vale en un caso concreto («3
cultivos comparten esta caja») es parte de los datos. Una sección sin título a la vista (un
formulario suelto como «Comparar» en `/cultivos/todos`, el estado vacío de `/graficas`) lleva
igualmente el suyo con `tituloSoloLector`: es el que se marca en «Editar vista».

**Un bloque repetido con título** (el carril de cada receta en `/flujo`, cada día de
`/actividad`, cada grupo de resultados de `/buscar`, cada versión de las novedades, cada bloque
del informe de cierre) es un `Bloque` (`src/app/componentes/bloque.tsx`): una `Seccion` sin
ancla, con el título enlazado por `aria-labelledby` (`idTitulo`) y una `clave` que dice qué es.
La clave va por lo que es el bloque cuando son fijos (`seccion:cultivo/informe/cosechas`,
`seccion:buscar/grupo-cultivo`) y, cuando hay uno por cosa, por esa cosa
(`seccion:cultivos/flujo/carril-3`, `seccion:sistema/novedades/version-0-4-1`);
`claveBloque` la limpia de lo que una clave no admite.

**Lo que no es una sección** y no se oculta: la cabecera de la página, los formularios sueltos
de filtro o de búsqueda (`/actividad`, `/buscar`), los estados vacíos sueltos fuera de una
sección, las tarjetas de una lista (las teselas de cada caja en el panel de inicio), los bloques
dentro de otra sección (la «Actividad» del histórico de una estación, los grupos por fase de
«Fotos»), el calendario, el asistente de un cultivo, la confirmación de quitar una estación,
`/rapido` y las páginas para imprimir o sin barra (etiquetas, armado, vista de pared, la
promoción, `/entrar` y las de error). El informe de cierre sí carga la vista: sus bloques se
ocultan como los demás (`seccion:cultivo/informe/<bloque>`). `tests/vistas.test.ts` falla si
aparece una `<section>` a mano fuera de esa lista.

## Dar de alta estaciones

Se dan de alta en **Sistema** (`/sistema`), apartado «Estaciones»; mientras no hay
ninguna, el mismo formulario sale también en la portada.

- **Automático**: mientras la web está en marcha escucha los anuncios mDNS
  `_setops._tcp` de la red y da de alta sola cada estación que aparece (o le actualiza la
  IP si cambió). El botón **Buscar en la red** hace lo mismo en el momento.
- **A mano**: escribe la IP (`192.168.1.40`) o el nombre (`setops-caja1.local`) y pulsa
  **Dar de alta**. La web lo comprueba con `GET /api/info` antes de guardarla.

Cada estación se identifica por su MAC: darla de alta dos veces no la duplica. Si en su
dirección empieza a responder otra estación (la IP ha cambiado de dueño con el DHCP), el
recolector lo nota por la `mac` de `/api/estado` (o de `/api/info` en firmwares que no la
mandan), no guarda esas lecturas y lo muestra como aviso grave: «en esta dirección
responde otra estación (<nombre>, <mac>)».

**Quitar una estación.** El enlace **Quitar de la lista…** está en la subsección «Configuración»
de la estación, al final («Zona de peligro», `/estaciones/<id>/configuracion#quitar`), y no
en la portada. No borra nada: lleva a `/estaciones/<id>/quitar`, que muestra su nombre, su MAC, cuántas lecturas tiene
guardadas y desde qué fecha (`resumenHistorico` en `src/lib/historico.ts`, que cuenta
también las fotos de sus diarios), cuántos
cultivos tiene, en curso y cerrados (`contarCultivos` en `src/lib/cultivos.ts`), y avisa de
que se borrarán. Solo **Quitar y borrar el histórico** la quita, y con ella todo lo suyo
(lecturas por minuto y por hora, eventos, alertas, cultivos y su diario con sus fotos:
`ON DELETE CASCADE`); luego vuelve a la portada. La acción `eliminar` exige el campo oculto
`confirmar` de ese formulario y sin él no hace nada. «Cancelar» vuelve al panel. Funciona
sin JavaScript. Si quieres
conservar el histórico, descarga antes el CSV o una copia de la base de datos. Una
estación que siga anunciándose por mDNS vuelve a darse de alta sola, pero sin histórico.

El nombre, la versión del firmware, la de la API y las capacidades se refrescan solos:
el recolector vuelve a pedir `/api/info` al primer sondeo, cada 10 minutos y en cuanto
la estación se reinicia (`uptime_s` baja), y actualiza su fila sin darla de alta otra
vez. Las capacidades se guardan en la columna `capacidades` (JSON) y el código pregunta
por ellas con `tieneCapacidad(estacion, nombre)` (`src/lib/estaciones.ts`): el formulario
de consignas no aparece si el firmware no anuncia `consignas`.

**Compatibilidad.** La web entiende las versiones de la API entre `API_MINIMA` y
`VERSION_API` (`src/lib/api-estacion/tipos.ts`). Una estación fuera de ese rango se da de
alta igual, pero queda marcada como **incompatible** con un aviso que dice qué hay que
actualizar (el firmware de la estación o la web) y no se le envía ningún cambio de
consignas. Para
desactivar el descubrimiento automático (por ejemplo en un servidor sin mDNS):
`SETOPS_MDNS=no`; el botón **Buscar en la red** lo dirá y el alta por IP sigue igual.

### Zonas

Con muchas cajas, una **zona** dice dónde está cada una: la sala o la estantería. Una caja sin
zona es válida y es lo normal con pocas: **con ninguna zona creada la web no cambia en nada** (ni
selector ni cabeceras de grupo, y `?zona=` se ignora).

- **Gestión** en **Sistema › Estaciones** (`/sistema#zonas`, `src/app/sistema/zonas.tsx`): crear
  una zona (va al final), renombrarla, subirla o bajarla con ↑ y ↓ y borrarla, con confirmación:
  sus cajas quedan sin zona y de ellas no se borra nada (las zonas no van a la papelera). Debajo,
  «La zona de cada caja»: un desplegable por caja y un solo «Guardar». La de una caja se cambia
  también en su «Configuración», en «Nombre» (`formulario-zona.tsx`), que solo lo enseña si hay
  alguna zona. Las acciones están en `src/app/acciones-zonas.ts`.
- **Datos** (`src/lib/zonas.ts`, migración 51): `listarZonas` las da en su `orden`; el nombre
  tiene hasta 40 caracteres y no se repite. `estacionesPorZona()` es **la función única de las
  listas**: las estaciones agrupadas por zona en su orden (dentro de cada una, por nombre) y, al
  final, las que no tienen zona (`zona: null`); las zonas sin cajas no salen salvo con
  `{ vacias: true }`. `agruparPorZona(estaciones, zonas)` hace lo mismo con una lista que ya se
  tiene (las lecturas de la portada, por ejemplo). Quien pinta no pone cabeceras de grupo si
  `listarZonas()` está vacía.
- **Filtro común `?zona=<id>`**: `leerFiltroZona(parametros.zona, zonas)` lo lee (`0` son las
  cajas sin zona; sin parámetro, con una zona que ya no existe o sin zonas creadas, todas),
  `filtrarPorZona` lo aplica y `hrefConZona(ruta, valor)` hace el enlace conservando lo demás de
  la dirección. El selector es `SelectorZona` (`selector-zona.tsx`, en el catálogo, con los
  demás selectores): «Todas», cada zona con cuántas cajas tiene y «Sin zona» si hay alguna; sin
  zonas no pinta nada. Hoy lo usa **`/estaciones`** (`/estaciones?zona=3`): filtra las tarjetas o la tabla,
  el resumen y las cajas que se pueden comparar, y una zona sin cajas lo dice y ofrece verlas
  todas. La barra y el inicio agrupan por zona.
- **Filtro por caja, zona y texto** (`src/lib/filtro-cajas.ts`, `BarraFiltroCajas` en
  `filtro-cajas.tsx`): `?caja=<id>`, `?zona=<id>` y `?q=<texto>`, la misma barra en `/cultivos`
  (en curso), `/flujo`, `/tareas` y las alertas activas. `leerFiltroCajas` lo lee (una caja o una
  zona que ya no existe se ignora) y `pasaFiltroCajas` lo aplica; lo que no es de ninguna caja no
  pasa un filtro por caja ni por zona. `/actividad`, `/calendario` y su iCal llevan la zona junto a
  sus otros filtros (`CampoZona`). Con una sola caja no sale el campo de caja y, sin zonas, tampoco
  el de zona.
- **Gráficas y pared**: el desplegable de cajas de `/graficas` las agrupa por zona, con «Elegir toda
  la zona» (ver «Explorador de gráficas»), y `/pared?zona=<id>` enseña solo las de una (ver «Vista
  de pared»).
- **Fuera de la web**: `zona` (`id`, `nombre`, `orden`, o `null`) en `GET /api/v1/estaciones` y
  en `GET /api/v1/estaciones/<id>`, y con MQTT es el área sugerida del dispositivo en Home
  Assistant (`docs/api-web.md`). La copia de seguridad es la base entera: las lleva.

### Acciones sobre varias cajas

Aplicar un perfil, poner o quitar la pausa de mantenimiento y actualizar el firmware se pueden
hacer sobre varias cajas a la vez: desde la barra de selección de la tabla de «Estaciones» y desde
el «⋯» de la cabecera de una zona (`MenuLote`, en el inicio y en `/estaciones?zona=`). **El modo
manual y la prueba de salidas no están, a propósito**: encender algo a mano es de una caja y de
quien la tiene delante. No se añaden a `ACCIONES_LOTE` (`src/lib/acciones-lote.ts`).

1. **Confirmación** (`/estaciones/lote?accion=…&cajas=1,2`): qué cambiará en cada caja (las
   consignas de ahora frente a las del perfil, la versión de firmware) y cuáles no se tocan y por
   qué. No escribe nada, y funciona sin JavaScript.
2. **Ejecución** (`src/lib/lotes.ts`), en el servidor: cuatro cajas a la vez como mucho (tres con
   el firmware). Cada caja pasa por lo mismo que a mano (`src/lib/acciones-caja.ts`,
   `actualizarFirmware`): su token, sus rangos, sus capacidades, y el cambio queda en su registro.
   Una que falla o no responde no detiene a las demás.
3. **Resultado** (`/estaciones/lote/<id>`), que se refresca solo: hecho, falló (y por qué) u
   omitida, y «Reintentar las que fallaron», que vuelve a la confirmación solo con ellas.

El **firmware** pide la contraseña de actualización de cada caja que no la tenga guardada; no hay
una común, y la caja que se quede sin ella no se actualiza. Va **escalonado**: primero una caja y,
solo cuando ha arrancado con la versión nueva y ha pasado su minuto de prueba, las demás. Si la
primera recibe el firmware y no queda bien, las demás no se tocan (y a ella no se le vuelve a ofrecer esa versión); si ni llega a recibirlo
(apagada, contraseña mala), la primera pasa a ser la siguiente. Solo hay un despliegue a la vez,
«No seguir con las que faltan» deja sin empezar las que esperan, y mientras dura el actualizador
automático no actualiza ninguna. Se ve también en **Sistema › Firmware de las cajas**.

**Todas con un botón** (`src/lib/actualizar-todas.ts`, `ActualizarTodas` y `AvisoFirmware`): si alguna
caja tiene un firmware anterior al más nuevo que se conoce (el de `SETOPS_FIRMWARE_DIR` o el de la
última release), sale un aviso arriba de las páginas con «Actualizar las N cajas al X.Y.Z»; también está en
**Firmware de las cajas** y en **Versión**. Baja el firmware si no está en la carpeta y empieza ese
mismo despliegue escalonado con todas las atrasadas, sin más confirmación: lo que pasa lo dice junto al
botón. Si a alguna le falta la contraseña guardada, lleva antes a la confirmación para escribirla
(y recordarla: la siguiente vez es un clic). Si la descarga falla, no toca ninguna. «Ahora no» cierra el
aviso hasta el siguiente firmware; con una versión nueva de la web pendiente, sale antes el de la web.

Los lotes viven en memoria (los 20 últimos terminados): si la web se reinicia a mitad, las cajas
que faltaban se quedan como estaban y su página ya no existe; lo hecho sigue en el registro de
cada caja.

## Panel e histórico

Mientras la web está en marcha, un recolector del servidor (`src/lib/recolector.ts`)
pregunta a cada estación por `/api/estado` cada 10 s y por sus consignas cada minuto, y
guarda **una lectura por minuto** de cada una en la tabla `lecturas` del SQLite (HR, CO₂,
temperatura, las consignas en uso y cuántos fallos de sensor había). Cada lectura lleva
también la **actividad de los actuadores**: qué fracción de los sondeos de ese minuto
(de 0 a 1) estaba encendido cada atomizador, el ventilador y el calentador (vacía si no
está instalado), y los datos secundarios del momento: temperatura y HR del SCD40 (si
estaba bien), `wifi_rssi_dbm`, `uptime_s` y, si la caja lleva sonda en el sustrato
(`sensores.sustrato`, capacidad `sustrato`), su temperatura en `sustrato_c` (vacía sin
sonda o con la sonda caída: nunca su último valor); con sensor de luz (`sensores.bh1750`,
capacidad `bh1750`), igual en `luz_lux` (migración 61), y con sondas de humedad del suelo
(`sensores.suelo_1` y `suelo_2`, capacidad `suelo`), en `suelo_1_pct` y `suelo_2_pct` (migración
62; vacías también sin calibrar), y con sondas del agua (`sensores.ph` y `ec`, capacidad `ph_ec`), en
`ph` y `ec_us_cm` (migración 65). Las lecturas anteriores a estas columnas
las tienen vacías. Las salidas añadidas (capacidad `salidas_extra`) guardan la suya aparte,
en `actividad_salidas` (migración 39). El histórico promedia la actividad en los mismos cubos que las
lecturas y la dibuja en franjas bajo cada gráfica: las añadidas, bajo la de lo que mueven
según su función (humedad bajo la HR; extracción y recirculación bajo el CO₂; calor bajo la
temperatura; la luz y la bomba solo salen en el bloque «Actividad»). Las páginas leen de
ese recolector y no de las estaciones, así que cada caja recibe la misma carga aunque
haya varios navegadores con el panel abierto. Lo único que el panel de una estación pide
a la placa es `GET /api/ajustes` (los ajustes de la instalación, que el recolector no
sondea), y no en cada refresco: lo guarda en memoria un minuto por estación
(`src/lib/ajustes-en-cache.ts`), compartido entre pestañas, y dos peticiones a la vez
esperan a la misma lectura. Un error (tiempo agotado, no responde) se guarda solo unos
segundos, así que el siguiente refresco vuelve a preguntar. Cambiar los ajustes desde la
web (o subirle un firmware) borra lo guardado y el panel los lee al momento; **un ajuste
cambiado desde el portal de la placa tarda hasta un minuto en verse** en la web.

- **Portada** (`/`): el panel general. Arriba, en una línea, cuántas estaciones hay,
  cuántas conectadas, cuántas alertas activas y cuántos cultivos en curso. Debajo, una
  tarjeta por estación con las lecturas y los actuadores, y junto a la humedad, el CO₂ y
  la temperatura:
  - una **minigráfica de las últimas 24 h** (`src/app/componentes/minigrafica.tsx`), en
    promedios de 15 min y con los huecos cortando la línea. Es decorativa
    (`aria-hidden`); lo que dice va en un texto oculto para los lectores de pantalla
    («últimas 24 h: de 86 a 93 %»). Sin valores en esas 24 h no se dibuja;
  - el **estado frente a la consigna**, en texto: «en consigna», «por debajo» o «por
    encima» de la franja objetivo ± banda (en CO₂, del máximo), con las consignas que el
    recolector leyó de la estación, y debajo el **objetivo** («objetivo 90 ± 5 %»,
    «máx. 800 ppm»). Sin consignas leídas, o con la caja fuera de servicio, no se dice
    nada.

  Cada actuador lleva una **frase de qué hace y por qué**, la misma que en el panel (ver
  «Qué hace cada actuador»).

  Si la estación no está conectada, la tarjeta no muestra ni lecturas ni minigráficas.
  Si tiene un **cultivo en curso**, la tarjeta da su nombre (enlazado a su página), el
  día en que va y lo cosechado. Las 24 h salen de la misma caché que las gráficas del
  panel (`historicoEnCache`), que se recalcula como mucho una vez por minuto, y lo
  demás del recolector y de la base de datos: la portada no hace ninguna petición a las
  placas. Se actualiza sola cada 5 s; «Pausar la actualización», en el «⋯» de la
  cabecera (junto al nombre de una caja un botón de pausa se leería como «pausar la caja»), la para
  en todas las páginas hasta que se reanude; en pausa, «Reanudar la actualización» sale junto a la
  hora. En el móvil, en vez de la hora, junto al título queda el punto de en vivo (en una
  estación, el de su insignia de conexión; en las demás, relleno en vivo y hueco si se pide
  la página cada pocos segundos); en pausa, se ve ahí
  «Actualización en pausa · Reanudar».
  La hora que se ve es la de los datos que manda el servidor (en la zona
  de `SETOPS_TZ`), no la del navegador: si la web deja de responder, se queda quieta y,
  pasados tres intervalos sin datos nuevos, el indicador lo dice en ámbar («Sin
  respuesta de la web desde las 14:05:09») hasta que vuelvan a llegar
  (`src/app/componentes/auto-refresco.tsx`, con la lógica en `src/lib/refresco.ts`).
  Con la pestaña oculta no se pide nada, y al volver a ella se pide ya. Antes de cada
  refresco pregunta al servidor con un `HEAD` al manifiesto, que no cuesta nada: si no
  contesta no refresca, porque un refresco que falla por la red hace que Next cargue la
  página entera y el navegador se quede en su pantalla de error en vez de avisar.

  **En vivo.** Con JavaScript, el indicador abre además un flujo de eventos del servidor
  (`GET /api/eventos`, `text/event-stream`, solo con sesión) y deja de pedir la página por
  tiempo: la pide (`router.refresh()`) cuando el servidor avisa de algo que afecta a lo
  que se ve, como mucho una vez cada 5 s, y no pide nada si no hay nada nuevo. Con más de ocho
  cajas (`CAJAS_LECTURAS_AGRUPADAS`), el inicio y `/estaciones` juntan las lecturas nuevas y se
  piden por ellas cada 30 s (también en el refresco periódico); lo demás, una alerta o una caja
  que se cae, sigue a los 5 s. El indicador dice «En vivo (lecturas cada 30 s)». Avisan el
  recolector (cada lectura nueva de una caja, un cambio de conexión), el motor de alertas
  (salta o se resuelve una), el registro de una estación y lo que cambia otra pestaña (una
  tarea, una anotación, un cambio de fase, algo recuperado de la papelera). Los avisos son
  pequeños, `{"tipo":"lectura","estacion":1}`: qué ha cambiado y de quién, nunca los
  datos, que siguen saliendo de los componentes de servidor. Cada página dice de qué
  depende (la ficha de una estación y la de su placa, de esa estación; «Cómo va» de un
  cultivo, del cultivo y de su caja; la portada y las listas, de todo). El indicador dice
  el modo: «En vivo · datos de las 14:05:09» o «Se actualiza cada 5 s · …» (atributo
  `data-modo`). Si el flujo no se puede abrir, se cierra, o no llega nada en 35 s (el
  servidor manda un latido cada 15 s; un proxy que almacena la respuesta la deja abierta
  y muda), vuelve al refresco periódico y reintenta con espera creciente (2 s, 4 s, 8 s…
  hasta 1 min); con el saludo del servidor (`event: hola`) vuelve a «En vivo». Con la
  pestaña oculta o en pausa el flujo se cierra, y al volver se reabre y se pide la página
  una vez. Cada sesión puede tener 4 flujos abiertos a la vez (16 en total sin
  contraseña); el siguiente recibe 429 y esa pestaña sigue con el refresco periódico.
  Cuando caduca la sesión, el flujo se cierra en el siguiente latido. Lógica en
  `src/lib/en-vivo.ts` (cliente) y `src/lib/en-vivo-servidor.ts` (ruta y tablón de
  avisos).

  **Detrás de un proxy inverso.** La respuesta lleva `Cache-Control: no-cache, no-store,
  no-transform` (ni se guarda ni se comprime: Next tampoco la comprime) y
  `X-Accel-Buffering: no`, que basta para nginx. Caddy y Traefik (el de Coolify) pasan
  `text/event-stream` sin almacenarlo ni comprimirlo de serie. En cualquier proxy, lo que
  hace falta es que no almacene ni comprima `/api/eventos` y que su tiempo de espera de
  lectura sea mayor que el latido (15 s). Si no se cumple, no se rompe nada: la web lo
  detecta y sigue con el refresco cada 5 s.
- **El panel, en subsecciones con pestañas.** El panel de una estación no es una sola
  página larga: cada subsección lleva unos grupos de secciones, y la primera es la del día
  a día («Secciones y subsecciones»):

  | Subsección | Ruta | Grupos |
  |---|---|---|
  | Ahora | `/estaciones/<id>` | Ahora, Acciones y Cultivo |
  | Histórico | `/estaciones/<id>/historico` | Histórico (`?rango=` solo cuenta aquí) |
  | Diagnóstico | `/estaciones/<id>/diagnostico` | Diagnóstico, con «Chip, red y diagnóstico» |
  | Mantenimiento | `/estaciones/<id>/mantenimiento` | Mantenimiento |
  | Configuración | `/estaciones/<id>/configuracion` | Configuración y Zona de peligro |
  | Placa y composición | `/estaciones/<id>/composicion` | Placa y composición: salidas, sensores y composición, abiertas; esquema, cambios, corrección y consumo, plegadas con su resumen («Placa y composición de una estación», abajo) |
  | Registro | `/estaciones/<id>/registro` | Registro, con «Salud en el último mes» |

  Todas llevan la misma cabecera (`CabeceraSeccion`: nombre, conexión, el indicador de
  refresco y las pestañas, pegada arriba; ← y → pasan de una a otra). En Ahora e Histórico,
  la cabecera lleva además los botones que abren en el panel derecho las consignas, la
  instalación y el mantenimiento, sin salir de ellas. Cada subsección solo calcula lo suyo:
  el histórico solo se lee en la suya, los eventos en Registro y los ajustes de la placa en
  Configuración. No llevan migas (las pestañas ya dicen dónde se está); el título de la
  pestaña del navegador sí lleva la subsección («Histórico · caja1 · Estaciones»). El título de
  un grupo que se llama como su subsección («Configuración», «Placa y composición»,
  «Mantenimiento», «Registro») no se repite a la vista bajo su pestaña: queda solo como
  nombre del grupo para los lectores de pantalla. Un enlace antiguo con ancla a la primera página
  (`/estaciones/<id>#consignas`) se redirige en el navegador a su subsección
  (`redirigir-ancla.tsx`); para enlazar a una sección, `rutaSeccion`.
- **Secciones del panel, por grupos** (`src/lib/secciones-estacion.ts`): una lista única
  dice qué secciones tiene el panel, en qué grupo va cada una y en qué subsección va cada
  grupo (`PAGINAS_ESTACION`). De ella salen las subsecciones, sus pestañas
  (`pestanasEstacion`) y el orden en que se pintan. El módulo compartido
  `src/app/estaciones/[id]/panel.tsx` es el índice: decide qué secciones van según la
  subsección y la vista, y cada ruta (`page.tsx`, `historico/page.tsx`…) lo llama con su
  subsección. El contenido de cada `id` está en `src/app/estaciones/[id]/secciones/`, un
  archivo por grupo (`ahora.tsx`, `historico.tsx`, `composicion.tsx`…), con lo común de la
  petición en `contexto.ts`; lo que solo usa una sección lo calcula ella. Una sección nueva
  se añade a la lista y al archivo de su grupo con el mismo `id` (el tipo de
  `secciones/index.ts` no deja que falte ninguna): `tests/panel-estacion.test.ts` falla si
  hay un `<section id>` fuera de la lista o una entrada sin su sección.

  | Grupo | Qué lleva |
  |---|---|
  | Ahora (`#ahora`) | Las tres medidas con objetivo y estado, cada salida con su frase, alertas activas, avisos y la nota de pausa |
  | Acciones | Pausar o reanudar (`#pausa`), poner o quitar fuera de servicio (`#servicio`) y «Anotar» si hay cultivo (`#anotar`, abre el panel de anotar del cultivo) |
  | Cultivo (`#cultivo`) | Nombre, día, fase actual y siguiente (`lineaDeTiempo`) y cosecha |
  | Histórico (`#historico`) | Selector de periodo, el tiempo en consigna del periodo frente al anterior de la misma duración («▲ 3 puntos más que las 24 h anteriores»; el anterior con caché por cubo en `src/lib/consigna-anterior.ts`, sin nada si no tiene datos o lo recorta la retención), gráficas de humedad, CO₂, temperatura y VPD, el bloque «Actividad» del periodo (`#actividad`: lo que trabajó cada salida, con el agua y la energía estimadas, el depósito y el reparto por cultivo; ver «Actividad de las salidas» en el explorador), leyenda y CSV |
  | Diagnóstico (`#diagnostico`) | La línea dirección · MAC · firmware · origen, las medidas con VPD y punto de rocío, tiempo en marcha, WiFi y último reinicio |
  | Mantenimiento | Mantenimiento de la caja (`#mantenimiento`), sus tareas (`#tareas`) y firmware (`#firmware`); la prueba de cada salida está en su menú |
  | Configuración | De lo que más se toca a lo que se pone una vez, en una sola columna de lectura: consignas y perfiles (`#consignas`), luz, aire y bomba (`#funciones`, con las capacidades `luz`, `recirculacion` o `rellenado`), plazas (`#plazas`), instalación y calibración (`#instalacion`, abierta como las demás: plegada escondía sus ajustes; arriba lleva el enlace a «Placa y composición», donde se declara qué conmuta cada salida), alertas de esta caja (`#alertas-caja`: lo que la caja ya no avisa, con «Volver a avisar»; ver «Alertas y notificaciones»), nombre (`#nombre`) y token (`#token`, si lo pide o hay uno guardado) |
  | Registro | 20 eventos con el enlace a todos (`#eventos`), los últimos arranques de la placa con su motivo y cuánto estuvo encendida (`#arranques`, con la capacidad `registro`; sale del último registro que leyó el recolector, sin preguntar a la placa; tabla de datos que se ordena y se filtra por motivo, prefijo `arranques`), la explicación de las alertas con las resueltas (`#alertas`: las últimas 200 en una tabla de datos de 10 por página, con búsqueda, filtro por gravedad y orden, prefijo `alertas`) y el enlace al informe semanal (`#informe`) |
  | Zona de peligro | «Quitar de la lista…» (`#quitar`) |

  **Un problema, un sitio con color.** En «Ahora», la zona de avisos de arriba (alertas,
  avisos de la estación y mantenimiento vencido) lleva el color y la acción principal. El
  aviso de un mantenimiento vencido lleva su título en negrita («Toca rellenar el depósito»),
  el detalle debajo y una fila de acciones: **Hecho hoy** (un formulario que lo apunta ahí
  mismo, sin nota, y resuelve su alerta; la misma acción que «Apuntarlo» del centro de
  alertas), «Crear tarea» y «Con nota o repuesto», que lleva a su tarjeta de «Mantenimiento».
  Si su alerta está pospuesta en el centro de alertas, no es aviso: una línea discreta dice
  «Depósito de agua: pospuesto hasta el mar, 22 dic, 08:00 · Reanudar en el centro de
  alertas», no cuenta para la marca de la pestaña «Mantenimiento», la fila «Depósito» de «Qué
  hacer con la caja» va sin icono y con «Pospuesto hasta…», y su tarjeta sigue diciendo «Toca
  ya» con esa nota; al vencer el plazo, todo vuelve. Si el mismo problema sale también en «Qué hacer con la caja» (el depósito
  vencido, sin agua o con la bomba bloqueada), su fila conserva el icono, el texto y el enlace
  pero no el fondo tintado (`data-arriba` en vez de `data-tono`); las filas cuyo problema solo
  sale ahí (la pausa, lo que está a mano) conservan su tono, y la marca de la pestaña
  «Mantenimiento» se queda. Una pantalla nueva sigue la misma regla
  (`tests/ahora-jerarquia.test.ts`). Con la caja sin responder, la tarjeta de «Ahora» y la de
  «Diagnóstico» son `caducada`: llevan `AvisoMedidasViejas` («Estas medidas son de las 08:12
  (hace 3 h): la caja no responde.», con la hora de `vivo.ultimaRespuesta`) y sus cifras van
  atenuadas.

  **Ahora no pregunta nada a la placa:** todo sale del recolector, de la caché del
  histórico y de la base de datos. La lectura de los ajustes de la instalación
  (`GET /api/ajustes`, con su caché de un minuto) solo se hace en Configuración (o al abrir
  la instalación en el panel derecho), y la de alertas resueltas, en Registro. Las páginas
  sueltas de una estación (sus eventos, quitarla, su etiqueta y el armado) tampoco llevan
  migas: llevan su cabecera, con las pestañas y marcada la subsección de la que cuelgan
  (Registro, Configuración, Mantenimiento y Placa y composición); el título de la pestaña
  lleva el nombre de la estación («caja1 · Estaciones · setops»).
- **Panel de una estación** (`/estaciones/<id>`, enlace «Panel e histórico»): lecturas en
  tiempo real, cada una con su objetivo y su estado frente a él (como en la portada), cada
  actuador con su frase de qué hace y por qué (ver «Qué hace cada actuador») y las gráficas de HR, CO₂ y temperatura de las
  últimas 24 h, 7 días, 30 días, 90 días o 1 año con la consigna superpuesta (franja
  objetivo ± banda; en CO₂, el máximo). En 24 h se ve cada minuto; en 7 y 30 días,
  promedios de 10 y 30 min sacados de las lecturas por minuto; en 90 días y 1 año,
  promedios de 3 h y de un día sacados de los resúmenes por hora (ver abajo). Esos días y
  tramos de 3 h son los del reloj de `SETOPS_TZ`: cada día va de medianoche a medianoche
  locales (no en UTC), y los de cambio de hora, de 23 o 25 h, salen como un solo punto.
  En zonas con desfase de media hora, cada hora resumida cuenta en el día en que empieza.
  La página se refresca cada 5 s, pero cada gráfica se recalcula como mucho una vez por
  cubo (una vez por minuto en 24 h, una vez al día local en 1 año): el resultado se
  guarda en memoria, por estación, rango y zona. Con el mismo cubo se guardan las marcas
  del diario y de las alertas, el tiempo en consigna y las salidas añadidas con actividad
  del periodo (`src/lib/periodo-historico.ts`), que además se recalculan en cuanto se
  avisa de una anotación, un cambio de fase, una alerta o un suceso de la caja (el tablón
  de «En vivo»): una cosecha recién apuntada sale en el siguiente refresco.
  Los ratos sin datos (estación apagada, o web apagada sin que la placa los guardara:
  ver «Huecos rellenados con el historial de la placa») salen como huecos. Bajo cada gráfica,
  en texto, el mínimo, el máximo, la media y el último valor del periodo, y una tabla
  desplegable con la media de cada hora, para quien no ve la gráfica. Con JavaScript, al
  pasar el ratón o tocar la gráfica, una línea vertical y una etiqueta dan la hora y el
  valor del punto más cercano (`src/app/componentes/lectura-grafica.tsx`, con
  `puntoMasCercano` de `src/lib/grafica.ts`; en un hueco no dice nada). La capa es
  decorativa y no es una región viva: la alternativa accesible siguen siendo el resumen y
  la tabla. Con el dedo, el desplazamiento vertical de la página sigue funcionando.
- **Qué hace cada actuador** (`src/lib/explicacion.ts`, función pura `explicarActuador`): a
  partir del motivo que manda el firmware (docs/api.md, «Motivos»), las lecturas y las
  consignas, una frase con su valor y su umbral: «Nebulizando desde hace 40 s: la humedad
  (82 %) está por debajo de 85 %; para al llegar a 95 %», «Parado: la humedad está en su
  franja (85–95 %)», «Renovando el aire 1 min; lo hace cada 15 min», «Bloqueado 29 min:
  llegó a su tiempo máximo sin subir la humedad (¿depósito vacío?)», «Parado por la pausa
  de mantenimiento; vuelve en unos 10 min», «Fuera de servicio: la caja no regula nada».
  Cubre todos los motivos, también las ráfagas (`reposo`; con el autoajuste de la ráfaga, la
  ráfaga calculada, el reposo de 60 s si `reposo_s` es 0 y el tope en el objetivo, no en
  objetivo + banda; con la capacidad `rafagas_caja`, «Ahora» y «Diagnóstico» leen la ráfaga y el
  reposo de los ajustes, de la caché de un minuto, y sin ellos la frase no cita segundos), la prueba de salidas y el
  sensor caído (si el diagnóstico del bus I²C da la causa, lo dice). Con la histéresis no
  miente: si los atomizadores siguen encendidos con la humedad ya por encima del umbral de
  abajo, dice «hasta que la humedad (88 %) llegue a 95 %». Sin consignas leídas no cita
  umbrales, y un motivo que la web no conoce sale tal cual («Apagado (motivo «…»)»). La
  línea gris de consignas del panel ya solo sale con la renovación del aire cuando la
  frase del ventilador no la dice (p. ej. mientras ventila por CO₂). La tarjeta de estado
  (`src/app/componentes/tarjeta-estado.tsx`) se compone de piezas exportadas que se
  pueden usar sueltas: `MedidasPrincipales`, `MedidasDerivadas`, `ListaSalidas` y
  `PieDiagnostico`. Todas las duraciones de la web salen de `src/lib/duracion.ts`
  («12 min 5 s», «29 min», «2 d 4 h»).
- **VPD y punto de rocío** (`src/lib/psicrometria.ts`): la tarjeta del panel muestra,
  bajo las tres medidas, el déficit de presión de vapor (kPa, presión de saturación de
  Tetens) y el punto de rocío (°C, Magnus con 17,625 y 243,04), y el histórico añade una
  cuarta gráfica, «Déficit de presión de vapor», sin consigna. No se guardan: se calculan
  al leer a partir de `temperatura_c` y `humedad_pct`, así que valen también para las
  lecturas antiguas; sin uno de los dos datos salen como «—» o como hueco. En 7 días o
  más es una aproximación, porque sale de la media de temperatura y de humedad de cada
  cubo y no de la media de los VPD. Si el punto de rocío queda a menos de 1 °C de la
  temperatura, el panel y la portada muestran el aviso «Riesgo de condensación: el aire
  está casi saturado» (un aviso, no una alerta: no se notifica ni va al registro). Con un
  aparato de frío en la caja, a menos de 2 °C y con su propio texto: sus partes frías
  condensan antes que el aire. El
  CSV no cambia: son las lecturas tal cual.
- **Huecos rellenados con el historial de la placa** (`src/lib/relleno-historial.ts`): un
  firmware con la capacidad `historial` guarda por su cuenta una muestra por minuto de sus
  últimas 24 h (`GET /api/historial`, docs/api.md). Cuando la web **vuelve a ver** una
  estación —el primer sondeo bueno tras arrancar la web (o tras tomar el relevo de otro
  proceso) y cada vez que anota una reconexión— mira si le falta algún minuto ya cerrado
  de las últimas 24 h y, si falta, pide ese historial y lo guarda en `lecturas`:
  - **Solo vale dentro del mismo arranque de la placa.** La estación no tiene hora: una
    muestra con `uptime_s = u` ocurrió en `ahora − (uptime_s de la respuesta − u)`. Un
    reinicio vacía su historial, así que de antes del reinicio no se recupera nada y ese
    rato sigue siendo un hueco. La hora queda con un minuto de tolerancia.
  - **Nunca sobrescribe ni duplica**: solo entra un minuto que no tenga ya fila de esa
    estación, sea del recolector o de un relleno anterior; repetirlo no cambia nada, y si
    no falta ningún minuto ni siquiera se le pregunta a la placa. El minuto en curso lo
    guarda el recolector, no el relleno.
  - Las filas recuperadas llevan la columna **`origen = 'placa'`** (vacía en las
    normales) y el `uptime_s` de su muestra. Traen temperatura, humedad, CO₂ (la media
    del minuto, no un instante) y la fracción del minuto encendido de cada actuador
    (vacía en los que no están instalados ahora). **Las consignas quedan vacías** —no se
    sabe cuáles había: en ese tramo la gráfica no pinta la franja del objetivo—, igual
    que la temperatura y la HR del SCD40 y `wifi_rssi_dbm`, y `fallos` va a 0.
  - Va **en segundo plano**, sin que el sondeo lo espere, en páginas de 240 muestras
    (seis para las 24 h), cada una en su transacción. Si falla (la placa deja de
    responder, o empieza una actualización de firmware), lo ya guardado se queda y **se
    reintenta en la siguiente reconexión** o al reiniciar la web, no antes.
  - Al acabar **recalcula `lecturas_hora`** de las horas cerradas que ha tocado
    (`rehacerHoras` en `src/lib/historico.ts`, que solo se usa aquí: el resto del código
    nunca toca una hora ya resumida), vacía la caché de las gráficas de esa estación y
    anota el evento `historial_recuperado` con los minutos recuperados («Recuperados
    30 min de lecturas del historial de la estación…»).
  - Una estación recién dada de alta que ya llevaba horas encendida entra así con hasta
    24 h de histórico anteriores al alta.
  - **Resumen del corte** (`src/lib/resumen-corte.ts`): si al volver faltaban más de 30 min de
    lecturas (la web parada, la caja sin luz o sin WiFi), al acabar el relleno anota el evento
    `resumen_corte`: cuánto duró, los minutos recuperados (o que no se pudo, y si la placa se
    reinició entretanto) y lo peor de ese rato frente al límite crítico de sus cultivos o a la
    consigna de antes; sin nada recuperado, lo que se mide al volver. Es grave si pasó de un
    crítico. Tests en `tests/resumen-corte.test.ts`.
- **Registro de arranques** (`src/lib/arranques.ts`): un firmware con la capacidad
  `registro` guarda en su NVS sus últimos 16 arranques, con el motivo y cuánto estuvo
  encendido en cada uno (`GET /api/registro`), y dice cuántos lleva en
  `diagnostico.arranques` de `/api/estado`. El recolector lee ese registro en segundo plano
  en el primer sondeo bueno (tras arrancar la web o tomar el relevo) y cada vez que
  `diagnostico.arranques` cambia, y anota un evento `reinicio` por cada arranque que no
  hubiera anotado: «Arranque n.º 7: perro guardián (el firmware se colgó) (el arranque
  anterior duró al menos 3 h)», de gravedad «info» si fue un reinicio pedido o un
  encendido y «aviso» si no. Detalles:
  - La columna **`estaciones.ultimo_arranque`** guarda el número del último arranque
    anotado: un reinicio de la web o dos procesos no repiten ninguno, y los que pasaron con
    la web apagada se anotan al volver a verla. **La primera vez** que lee el registro de
    una estación (columna vacía) solo toma nota del número: los arranques de antes de
    vigilarla no se anotan, porque no se sabe cuándo fueron.
  - Hora del evento: el arranque en curso empezó hace `uptime_s`; los anteriores se sitúan
    hacia atrás restando lo que duró cada uno, que es un mínimo (la placa guarda su uptime
    una vez por hora), así que esas horas son aproximadas (`datos.hora_aproximada`).
  - Si la placa ha olvidado arranques (más de 16 desde la última vez), el primero que se
    anota dice cuántos faltan (`datos.perdidos`). Si su contador es menor que el anotado
    (NVS borrada), todo lo que trae se toma por nuevo.
  - Si la lectura falla, se reintenta en el sondeo de al cabo de un minuto. Un firmware sin
    la capacidad sigue como antes: el reinicio se anota al ver que `uptime_s` baja, sin
    motivo.
  - Más de 3 arranques en 24 h dan la alerta `reinicios_repetidos` («Alertas y
    notificaciones»).
- **Exportar a CSV** (`GET /estaciones/<id>/exportar.csv?desde=AAAA-MM-DD&hasta=AAAA-MM-DD`,
  al pie del histórico del panel y en cada tarjeta de la portada): las lecturas tal cual
  se guardaron, una por minuto y sin promediar, de los días pedidos (ambos incluidos, en
  la zona de `SETOPS_TZ`); sin fechas, de hace 30 días a hoy. Separador coma y punto
  decimal; la primera columna, `fecha_hora`, es ISO 8601 con el desfase de la zona
  (`2026-12-03T10:15:00+01:00`) y el resto se llaman como las columnas de `lecturas`.
  `origen` va vacía en las lecturas normales y dice `placa` en las recuperadas
  del historial de la estación (arriba). Las últimas son `sustrato_c`, la temperatura de la
  sonda del sustrato (vacía si la caja no la lleva), y `hr_maxima_pct` y `t_maxima_c`, los
  máximos que ventilan de ese minuto (vacías sin máximo), `luz_lux`, la luz medida (vacía en
  las cajas sin sensor de luz), `suelo_1_pct` y `suelo_2_pct`, la humedad del suelo de cada sonda, y `ph` y `ec_us_cm`, las del agua; van al final para no mover las
  columnas de quien ya lee el CSV por posición. Detrás, si la caja tiene salidas añadidas con
  actividad en esos días, una columna `<id>_on` por cada una (`atomizador_c_on`, `luz_on`…, de
  `actividad_salidas`); sin ellas, la cabecera es la de siempre.
  Lo que no hay (sensor caído, filas anteriores a una columna, actuador no instalado)
  va vacío. El archivo se llama `setops-<nombre>-<desde>-<hasta>.csv` y se genera por
  trozos mientras se descarga, así que un año entero no carga la memoria. Una fecha que
  no vale responde 400 y una estación que no existe, 404. Si la retención (abajo) ya ha
  borrado parte de los días pedidos, el archivo sale con lo que queda, su nombre termina
  en `-incompleto.csv` y la cabecera `X-Setops-Incompleto` dice cuál es la primera
  lectura que queda; el pie del panel lo advierte cuando hay retención.
- **Exportar los cultivos a CSV** (al pie de `/cultivos`): dos archivos aparte de las
  lecturas, con el mismo formato (coma, punto decimal, vacío lo que no hay y fechas ISO
  8601 con el desfase de `SETOPS_TZ`). `GET /cultivos/cultivos.csv` da un cultivo por
  línea, del que empezó antes al último: `cultivo_id`, `estacion`, `nombre`, `especie`,
  `sustrato`, `sustrato_g`, `receta`, `inicio`, `fin` (vacío si sigue en curso), `notas`,
  `cosechas` (cuántas anotaciones de cosecha), `cosechado_g`, `eficiencia_pct` (vacía
  sin peso de sustrato y en lo que no es una seta), su coste, `tipo`
  (`seta`, `planta`, `brotes`, `propagacion` o `coleccion`; ver «Tipo de cultivo». En uno de colección, que no se
  cosecha, las columnas de cosecha van vacías) y, al final, `ejemplares`
  (plantas o bandejas), lo cosechado contado, `cosechado_unidades`, `cosechado_manojos` y
  `cosechado_bandejas`, y `semilla_g` (gramos de semilla por bandeja, solo en brotes). El coste: `coste_insumos`, `coste_energia` (la
  estimada, solo con el precio del kWh puesto), `coste_total`, `coste_incompleto` (1 si
  algún gasto no tenía precio) y `coste_por_kg` (vacío sin coste o sin cosechas pesadas),
  con la misma cuenta que el resumen del cultivo (`src/lib/coste-cultivo.ts`). `GET /cultivos/anotaciones.csv` da el diario, cultivo a cultivo
  y por fecha: `cultivo_id`, `cultivo`, `estacion`, `fecha_hora`, `tipo` (`nota`, `fase`,
  `cosecha`, `incidencia` o `medida`), `texto`, `peso_g`, `oleada` (vacía salvo en las cosechas con
  oleada), `cantidad` y `unidad` (`unidades`, `manojos` o `bandejas`; vacías si no se contó) y, al final, `medida` (`altura`, `hojas`,
  `diametro`, `peso` o el nombre propio), `valor`, `unidad_medida` y `ejemplar`, solo en las medidas; `cultivo_id` lo une al otro archivo.
  Los textos con comas, comillas o saltos de línea van entre comillas, como manda el
  CSV. Con `?estacion=<id>` salen solo los de esa estación (`setops-<nombre>-cultivos.csv`;
  si no, `setops-cultivos.csv`); un id que no es un número responde 400 y una estación
  que no existe, 404 (`src/lib/exportar-cultivos.ts`). `GET /rendimiento/rendimiento.csv`
  da la tabla «Cultivo a cultivo» del tablero de rendimiento, con sus mismos filtros
  (`desde`, `hasta`, `especie`, `caja`): `cultivo_id`, `nombre`, `especie`, `receta`,
  `caja` (en la que estaba en su primera cosecha), `estado` (`en_curso` o `cerrado`),
  `inicio`, `fin`, `sustrato_g`, `cosechado_g`, `eficiencia_pct`, `oleadas`,
  `gramos_por_oleada`, `dias_hasta_primera_cosecha`, `dias_entre_oleadas`, `incidencias`,
  `coste_insumos_por_kg` (solo insumos, como en el tablero), `cierre_motivo` (`terminado`,
  `agotado`, `contaminado`, `plaga`, `espigado`, `trasplantado`, `otro` o vacío), `tipo` (el tipo
  de cultivo) y las mismas cuatro últimas columnas que `cultivos.csv`.
- **Exportar el inventario a CSV** (al pie de `/inventario`, `src/lib/exportar-inventario.ts`),
  con el mismo formato. `GET /inventario/insumos.csv`: `insumo_id`, `nombre`, `categoria`,
  `unidad`, `existencias`, `minimo`, `precio`, `notas` y `retirado` (0 o 1).
  `GET /inventario/movimientos.csv`, del más antiguo al más reciente: `movimiento_id`,
  `fecha_hora`, `insumo_id`, `insumo`, `unidad`, `tipo` (`entrada`, `salida` o `ajuste`),
  `cantidad` (con signo), `existencias_despues`, `motivo`, `cultivo_id`, `cultivo`,
  `estacion` y `coste` (el de las salidas con precio).
- **Resúmenes por hora** (tabla `lecturas_hora`): al cerrar cada hora, el recolector la
  resume por estación con la media, el mínimo y el máximo de HR, CO₂, temperatura y
  temperatura del sustrato (columnas `sustrato_c_*`, migración 18), luz (`luz_lux_*`), humedad del suelo (`suelo_1_pct_*` y
  `suelo_2_pct_*`) y pH y conductividad del agua (`ph_*` y `ec_us_cm_*`), la
  media de las consignas y de las fracciones de actividad, y cuántas lecturas con dato
  entraron en cada media (para combinar horas sin sesgo). Las salidas añadidas se resumen a la
  vez en `actividad_salidas_hora`, y la retención borra sus minutos igual (solo de horas ya
  resumidas). Desde la migración 42, cada hora guarda también lo que la actividad de las
  salidas contaba minuto a minuto (encendidos, minutos en que se pedía cada salida, a plena
  potencia y con algún atomizador; ver «Actividad de las salidas»): la migración lo rellena en
  las horas ya resumidas cuyos minutos siguen enteros (con un año de dos cajas, unos segundos
  la primera vez que arranca), y el relleno con el historial de la placa lo rehace con la hora.
  Al arrancar, la web resume en
  segundo plano, por lotes de un día y cediendo el turno entre lote y lote, las horas
  cerradas que falten (toda la base la primera vez tras actualizar); mientras tanto, 90
  días y 1 año pueden salir incompletos. Una hora ya resumida no se recalcula nunca.
- **Retención** (`SETOPS_RETENCION_DIAS`, opcional): sin definir, **no se borra nada**.
  Con un número de días (`SETOPS_RETENCION_DIAS=365`), una vez al día (y al arrancar) se
  borran las lecturas por minuto más antiguas que eso, en tandas de 500 filas y solo de
  horas ya resumidas (y después de calcular la actividad del micelio de esas horas, que
  sale de ellas: tabla `micelio_hora`); los resúmenes por hora se quedan siempre, así que 90 días y 1 año
  siguen dando datos. Las gráficas de 24 h, 7 y 30 días y el CSV leen las lecturas por
  minuto: con menos de 30 días de retención esas gráficas se cortan donde empieza lo
  que queda. Un valor que no sea un número entero de días (1 o más) se avisa en el
  registro al arrancar y no borra nada. Cada lectura por minuto ocupa unos 175 bytes
  con su índice: un año de una estación son unos 90 MB. Con más de ocho cajas y sin esta variable,
  «Sistema» (en «Copia») avisa de cuánto va a crecer la base y recomienda la retención más larga
  de 365, 180 o 90 días con la que las lecturas por minuto no pasen de 1 GB
  (`src/lib/tamano-base.ts`); solo lo dice, no borra nada. Borrar no encoge el archivo: SQLite
  reutiliza el hueco. Cada pasada diaria termina con un
  `PRAGMA optimize`, que pone al día las estadísticas de los índices que lo necesitan.
- **Accesibilidad**: enlace «Saltar al contenido», foco visible (sobre un botón relleno, el
  anillo sepia lleva además una línea interior del color del texto del botón,
  `--sombra-foco-relleno`, para que no se confunda con el musgo ni con el rojo), colores de texto con
  contraste AA de 4,5:1 (comprobados en `tests/accesibilidad.test.ts`), sin animaciones
  con `prefers-reduced-motion` y, con `prefers-contrast: more`, el texto secundario y los
  bordes finos más oscuros (solo cambian variables, en `variables.css`). Con colores
  forzados (`forced-colors: active`, el alto contraste de Windows) el navegador fuerza los
  colores del HTML pero no los `fill` y `stroke` de los SVG: dentro de un `svg` los tokens de
  color pasan a los del sistema (`--sistema-*` de `variables.css`, aplicados en `base.css`),
  así que las series y las categorías salen del color del texto y se distinguen por su trazo y
  su leyenda, y la consigna y lo elegido, del de la selección. El botón principal, la opción
  elegida de un selector y las pestañas conservan sus colores (`forced-color-adjust: none`)
  con esos mismos colores del sistema, para seguir distinguiéndose. No se cambian los tokens de
  toda la página: un color del sistema escrito por la hoja se respeta también en un fondo. Un `title` nunca es la única
  forma de saber algo: lo que dice va también en el texto, en un `aria-label`, en texto
  `solo-lector` o en la ayuda del campo. Los avisos y las
  alertas no son regiones vivas: a los lectores de pantalla se les anuncia solo el que
  aparece, no la lista en cada refresco. Los modales (`usar-modal.ts`) llevan el foco al
  elemento con `data-autofoco` al abrirse y lo devuelven a donde estaba al cerrarse; el
  panel derecho lo recibe al abrirse y lo devuelve al botón que lo abrió (`FocoPanel`). La
  **auditoría automática** (axe-core y reglas propias en `tests/e2e/auditoria.ts`) corre
  con `npm run test:e2e`; qué se comprueba y qué limitaciones se conocen está en la
  declaración de `/referencia/ayuda#accesibilidad`.
- **Atajos de teclado** (`src/lib/atajos.ts`, la única lista; `componentes/atajos-teclado.tsx`
  los escucha): `G` y luego otra tecla para ir a las secciones (`G` `C` Cultivos, `G` `T`
  Tareas…), `B` buscar, `N` anotar (en el cultivo que se está viendo, por `/rapido`), `T`
  apuntar una tarea, `M` cambiar de modo, `P` plegar la barra y `?` la hoja con todos (la
  misma tabla sale en `/referencia/ayuda#atajos`). Teclas sueltas sin Ctrl, Alt ni ⌘ (ni `/`
  ni `'`, que son de Firefox); no actúan con el foco en un campo, con un modal abierto ni si
  otro componente ya usó la tecla. Se apagan por dispositivo en `/sistema#atajos` (cookie
  `setops_atajos=no`, con las mismas opciones que la del tema); apagados, el layout no
  monta el componente. Un atajo nuevo se añade a `ATAJOS` y, si hace algo que no sea
  navegar, a `hacer` en el componente: la hoja y la ayuda salen solas.
- **Tema claro y oscuro**: por defecto sigue al sistema (`prefers-color-scheme`). El
  conmutador del pie de la barra lateral (`ConmutadorTema`, `conmutador-tema.tsx`; en el móvil,
  dentro de «Más») son tres botones solo con icono en una pastilla: sol («Tema claro»), luna
  («Tema oscuro») y pantalla («Tema del sistema»), con ese nombre en `aria-label` y en `title`,
  `aria-pressed` en el elegido y 44 px cada uno en pantallas táctiles. Es un formulario con acción
  de servidor, así que funciona sin JavaScript y también en `/entrar`, sin sesión: guarda la
  cookie `setops_tema` (`claro` u `oscuro`, un año, `path=/`, `SameSite=Lax`; el del sistema la
  borra) y el servidor pinta `data-tema` en `<html>` ya en el primer HTML, sin parpadeo.
  Los colores son variables de `src/app/estilos/variables.css`: en `:root` van los valores claros y,
  dentro de `@supports (color: light-dark(...))`, cada una como
  `light-dark(<claro>, <oscuro>)`; `color-scheme` decide cuál se usa. Un navegador sin
  `light-dark()` se queda en claro. Los tests comprueban el contraste de los dos temas y
  que no haya colores escritos a mano fuera de esas variables.
- **Una sola densidad, la apretada**: hasta la 0.24 se elegía junto al tema entre «Cómoda» y
  «Compacta». Ahora la web es siempre como era la compacta: sus valores (los pasos de espacio
  desde `--espacio-3` y los interlineados de lectura) son los de `:root` en `variables.css`, sin
  variante ni atributo en `<html>`. Una cookie `setops_densidad` que quedara de antes no se lee.
- **En el móvil**: la web se adapta a pantallas de 360 px de ancho (nada ensancha la
  página; las tablas se desplazan dentro de su caja) y en pantallas de hasta 40rem, o
  táctiles de cualquier ancho, todo lo que se toca mide al menos 44 × 44 px (los círculos
  pequeños, como el «?» o el de marcar una tarea, se ven igual y llevan alrededor un borde
  transparente que también se toca). Las páginas largas no pasan de seis pantallas: las
  secciones que menos se miran salen plegadas en el móvil (en Rendimiento, lo que va tras
  «Por grupos»; en Ayuda, el glosario, «Cómo se hace», los atajos y la accesibilidad; el
  equipo de las cajas en Inventario; los filtros del calendario, con `BarraFiltros
  plegarEnEstrecho`), y Novedades enseña los primeros cambios de la versión más nueva y
  las demás versiones plegadas. Lo comprueba `tests/e2e/movil.e2e.ts` en todas las páginas de
  `tests/e2e/paginas.ts` (`paginasMovil`); las que se excluyen (`EXCLUIDAS_MOVIL`) o pasan del
  tope de alto (`SIN_TOPE_DE_ALTO`: listas que se paginan y documentos para leer o imprimir)
  llevan su porqué.
- **Como aplicación**: la web se instala como una aplicación, con su icono (una seta) y en su
  propia ventana, sin la barra del navegador.
  - **Android (Chrome)**: menú ⋮ → «Instalar aplicación» (o «Añadir a pantalla de inicio»).
  - **iPhone o iPad (Safari)**: botón Compartir → «Añadir a pantalla de inicio».
  - **Escritorio (Chrome, Edge)**: el icono de instalar en la barra de direcciones.

  **Solo es instalable por HTTPS o desde `localhost`** (o `127.0.0.1`, la propia máquina):
  es lo que exigen los navegadores para instalar y para el service worker. Por HTTP en la red
  de casa (`http://setops.lan:3000`) el navegador no ofrece instalarla: Android la deja como
  un **acceso directo** que se abre en el navegador, sin accesos directos ni página sin
  conexión (en iOS, comprueba cómo se abre en tu versión), y Ajustes lo avisa en «Como
  aplicación». Para instalarla de verdad en la red de casa hace falta ponerla detrás de un
  proxy con HTTPS y un certificado en el que confíe el móvil (por ejemplo, `tailscale serve`
  con el nombre de la máquina en tu tailnet, o Caddy con un dominio propio); un certificado
  autofirmado no vale.

  Lo que trae (`src/lib/aplicacion.ts`):
  - **Al tocar el icono** se abre `/abrir` (el `start_url` del manifiesto), que lleva al panel
    o a las acciones rápidas (`/rapido`), según lo elegido en Ajustes → «Como aplicación»
    (una cookie de este dispositivo, `setops_al_abrir`; por defecto, el panel).
  - **Accesos directos** (mantener pulsado el icono en Android; clic derecho en el
    escritorio): Panel (`/inicio`), Anotar (`/rapido?accion=anotar`) y Tareas.
  - **Iconos**: los normales (`public/icono-192.png` y `icono-512.png`, con las esquinas
    redondeadas y transparentes, y `src/app/icon.svg`) y los enmascarables
    (`public/icono-mascara-*.png`, a sangre y con la seta dentro de la zona segura, para que
    Android les ponga su forma). Más `apple-icon.png` (180 px) para iOS. Los dibuja
    `src/lib/icono.ts` sin dependencias: tras cambiarlo, `npm run iconos` y sube el
    resultado; `tests/icono.test.ts` falla si los archivos no coinciden.
  - **Colores**: el manifiesto solo admite uno, el `--fondo` claro, para la pantalla de
    arranque; ya abierta, la barra de la ventana sigue el tema (`themeColor` del layout, uno
    por tema).
  - **Sin conexión** enseña una página propia (`/sin-conexion`): «No llego a la web; es
    local: comprueba que estás en la red de casa», con un botón para volver a intentarlo.
    **Nunca datos viejos**: el service worker (`/sw.js`) solo guarda esa página; las
    navegaciones van siempre a la red, y lo demás (datos en vivo, acciones, estáticos) ni
    pasa por él. Solo se registra en un contexto seguro y con `next start` (no en
    `next dev`). No hay notificaciones push: los avisos van por los canales de alerta.

  Con `SETOPS_CLAVE`, el manifiesto, los iconos, `/sw.js` y `/sin-conexion` responden sin
  sesión (el navegador los pide sin cookie) y no dicen nada de las estaciones; `/abrir`
  sí la pide. Lo comprueban `tests/aplicacion.test.ts` y `tests/e2e/aplicacion.e2e.ts`
  (con Chromium: instalable sin errores en `127.0.0.1` y, sin red, la página sin conexión).
- **Cambiar consignas** (en el panel de cada estación): un formulario con las
  consignas de `PUT /api/consignas`, cada una con su rango al lado. Si el firmware las
  trae (capacidad `rafagas`), el grupo de humedad lleva además «Ráfaga de niebla» y
  «Reposo tras la ráfaga» (nebulizar a ráfagas y esperar a que la niebla se reparta antes
  de volver a medir; con reposo 0, niebla seguida); con un firmware anterior esos dos
  campos ni se muestran ni se envían, y con uno con `rafagas_caja` (0.29.0) tampoco: ahí son
  ajustes de la caja y se editan en «Ajustes de la instalación» (abajo). Su ayuda dice que, con el autoajuste de la ráfaga
  (abajo), la ráfaga es el máximo de cada una y un reposo de 0 cuenta como 60 s. Si la estación
  rechaza una pausa de seguridad que no pasa del reposo de la caja, el error sale en la pausa y
  dice dónde se cambia el reposo; los errores de la estación salen en su campo mientras siga
  con lo que se envió (`usar-errores-estacion.ts`). Avisa mientras se
  escribe de lo que está fuera de rango o incumple una regla entre campos (p. ej. HR
  objetivo + banda ≤ 99), con el mismo criterio que la estación (`src/lib/api-estacion/consignas.ts`),
  y no manda nada si algo no vale. Al aplicar envía solo los campos que has tocado, la
  estación vuelve a validarlos y, si los acepta, los guarda en su memoria y el panel los
  muestra al momento. Acepta coma o punto decimal. El orden es perfil → humedad, CO₂,
  temperatura y renovación → «Aplicar a la estación». Los tiempos máximos van en un
  bloque plegado **«Salvaguardas»**, que se abre solo cuando alguno tiene un error o un
  cambio sin aplicar (plegado a mano, su título lo sigue diciendo). Junto al botón, un
  resumen de lo que se va a mandar, campo por campo («HR objetivo: 90 → 88 %»), con el
  mismo criterio que la marca ámbar de cada campo (`cambiosPendientes` en
  `src/lib/consignas-formulario.ts`). Los botones que mandan algo a la placa dicen
  «Aplicar a la estación»; los que solo guardan en la web, «Guardar».
- **Ajustes de la instalación** (en el panel, bajo las consignas; firmware con la
  capacidad `ajustes`): «Esta caja lleva calentador», altitud en metros (entero de 0 a
  3000), autocalibración del CO₂ y, si el firmware trae el ajuste `deposito_sensor`
  (capacidad `deposito`), «El depósito lleva sensor de nivel (flotador)», y si trae
  `sonda_sustrato` (capacidad `sustrato`), «Hay una sonda de temperatura en el sustrato
  (DS18B20)»; con la sonda marcada y si trae `correccion_sustrato_c` (capacidad
  `correccion_sustrato`, firmware 0.28.0), el campo «Corrección de la sonda del sustrato» (de
  −10 a 10 °C con un decimal; cómo calibrarla junto al SHT45 y, si la sonda está leyendo, lo
  que mide sin corregir, de `sensores.sustrato.medido`, y lo que publicaría con lo escrito; el
  cambio queda en el registro como los demás ajustes), y si trae `ventilador_potencia_pct` (capacidad `ventilador_pwm`), el
  desplegable «Potencia del ventilador» (de 30 a 100 % en pasos de 5), que avisa de que
  por debajo de cierta potencia el ventilador puede no girar y de que se compruebe con la
  prueba de salidas, y si trae `atomizadores_autoajuste` (capacidad `autoajuste_rafaga`,
  firmware 0.23.0), la casilla «Ajustar la ráfaga de niebla sola» (la caja calcula cada ráfaga
  para llegar a la HR objetivo sin pasarse y aprende cuánto sube; `rafaga_s` pasa a ser el
  máximo y siempre reposa después, 60 s si `reposo_s` es 0), con lo aprendido debajo, sacado
  del grupo `autoajuste` del último estado («Aprendido: sube 0,55 % de HR por segundo de
  niebla (6 ráfagas medidas); última ráfaga, 8 s», o «Aún aprendiendo…»; nada si está
  desactivado), y si trae `atomizadores_rafaga_s` y `atomizadores_reposo_s` (capacidad
  `rafagas_caja`, firmware 0.29.0), «Ráfaga de niebla» (de 5 a 600 s) y «Reposo tras la
  ráfaga» (de 0 a 600 s), una sola vez para la caja y para el día y la noche, que con ese
  firmware ya no están en las consignas; un reposo que no cabe en la pausa de seguridad de día
  o de noche lo rechaza la estación y sale en el campo, en un solo mensaje que dice dónde se
  cambia la pausa. Todo con la misma mecánica que las consignas: se valida
  antes de enviar (`src/lib/ajustes-formulario.ts`, con las reglas de
  `src/lib/api-estacion/ajustes.ts`), se manda solo lo que has tocado con
  `PUT /api/ajustes` (botón «Aplicar a la estación») y la estación vuelve a validarlo. Los que se ven salen de la caché
  de un minuto descrita arriba («Panel e histórico»). Con la capacidad
  `calibracion_co2`, el bloque **«Calibrar el sensor de CO₂»** explica el procedimiento
  (caja abierta y ventilada al aire exterior varios minutos; los pasos, plegados en
  «Cómo calibrar, paso a paso» hasta que se va a calibrar; detalle en
  `docs/hardware.md`, «Altitud y calibración del CO₂»), pide la referencia en ppm (420
  por defecto, de 400 a 2000) y no envía nada sin marcar la casilla de confirmación. Las sondas
  de humedad del suelo se calibran en «Mantenimiento», «Humedad del suelo» (solo sale si la caja
  lleva alguna): el asistente mide al aire, mide en agua y guarda los dos puntos con la contraseña
  de actualización; hasta ese último paso no cambia nada en la placa. Las de pH y de conductividad del
  agua, en «pH y conductividad del agua», también solo si la caja las lleva
  (`src/app/componentes/formulario-agua.tsx`): ahí cada punto se guarda en la sonda al ponerlo, así que cada
  paso pide la contraseña y se empieza siempre por el que borra los demás. Los
  Con la capacidad `composicion` (firmware 0.21.0) lo que conmuta cada salida, su polaridad y
  sus pines no están aquí: «Instalación» enlaza a la subsección **«Placa y composición»** (abajo).
  «Potencia del ventilador» se desactiva, con la explicación, si su conmutador no admite PWM
  (solo un MOSFET activo a nivel alto). Sin esa capacidad sigue el bloque de polaridad.
  El bloque **«Polaridad de las salidas»** (firmware con la capacidad `polaridad` y sin la
  `composicion`, que trae `salidas_activas_bajo` en sus ajustes) va en su propio formulario: una casilla por
  salida para marcar las que se activan a nivel bajo, el aviso de que con un relé así la
  carga va al borne **NO** y de que una polaridad que no coincide con lo montado deja la
  salida encendida, una casilla de confirmación y la contraseña de actualización, que se
  escribe en cada envío y la web no guarda ni anota. Al guardar («Guardar y reiniciar la
  estación») la estación se reinicia para aplicarla; el cambio queda en los eventos. El
  formulario general de ajustes nunca manda ese campo. Con un firmware que fija la
  polaridad al compilar, en su lugar se dice que hay que actualizarlo. Los
  errores de la estación salen traducidos: `no_preparado` (el sensor no lleva 3 minutos
  midiendo sin fallos), `calibracion_rechazada`, y `error_interno` o tiempo agotado,
  en que no se sabe si se aplicó. Si el firmware no anuncia esas capacidades, la sección
  dice que hay que actualizarlo.
- **Luz, aire y bomba** (sección `#funciones` de «Configuración», solo con alguna de las
  capacidades `luz`, `recirculacion`, `rellenado` (firmware 0.21.0), `riego` (0.37.0), `secado` (0.39.0), `frio` (0.40.0) o `co2` (0.41.0)): los parámetros de
  `GET`/`PUT /api/funciones`, que son de la caja y no del cultivo (se guardan en la placa y se
  aplican sin reiniciar). Los lee el recolector una vez por minuto, como las consignas, así que
  la sección no pregunta a la placa. Un formulario por función, y solo si la caja tiene alguna
  salida montada de ella; si no, una línea que lleva a «Placa y composición» para añadirla. **Luz**:
  enciende y apaga en hh:mm (zona de `SETOPS_TZ`), puede cruzar la medianoche y como mucho
  20 h; dice que sin hora queda apagada y que sigue encendida en la pausa de mantenimiento.
  Lo pone también un perfil que lleve horario de luz («Horario de luz de un perfil», abajo); lo
  que se cambie aquí después vale hasta el siguiente. Con la capacidad `luz_regulable`
  (firmware 0.34.0), también el brillo, los minutos de amanecer y atardecer y la temperatura que
  la apaga (35 °C como mucho); si ninguna luz se regula por PWM, lo dice. Con `luz_apagada`
  (firmware 0.43.0), «Siempre apagada», que conserva las horas. **Cada luz** (capacidad
  `luz_por_canal`, firmware 0.44.0; con dos luces o más): con el horario común, con el suyo (horas,
  brillo y rampa) o siempre apagada. El color de cada una (`src/lib/tipos-luz.ts`) lo dice su id, que
  pone «Color de la luz» al añadir la salida, y con él se pintan en el dibujo de la caja, en la lista
  de salidas y en su actividad. **Potencia de los
  ventiladores añadidos** (capacidad `potencia_propia`): una por cada uno de extracción o
  recirculación; la del de siempre sigue en «Instalación».
  **Recirculación**: cada cuántos minutos, cuántos segundos (menos que el periodo y no más que
  el tiempo máximo del ventilador de las consignas) y si también mientras nebuliza. Con
  `recirculacion_continua` (firmware 0.51.0), «Siempre encendida», que conserva el ciclo y dice lo que
  cuesta: gasto, ruido y un sustrato que se seca antes; sus horas no dan ningún aviso (no pasa por
  `tiempo_maximo` y el filtro solo cuenta las de extracción). **Bomba de
  rellenado**: tiempo máximo de un llenado, pausa entre llenados y llenados al día, con su
  estado (`rellenado` de `/api/estado`) y, bloqueada, el botón **«Rearmar la bomba»**: su
  confirmación dice la causa del bloqueo (`sin_nivel`, `limite_diario`, `reinicio`), qué mirar
  y qué lee ahora el flotador, y la acción vuelve a mirar el estado antes de rearmar (sin el
  flotador activado no rearma). Como las consignas, se valida antes con la copia de las reglas
  del firmware (`src/lib/api-estacion/funciones.ts`, `src/lib/funciones-formulario.ts`) y se
  manda solo lo que has tocado; cada cambio y cada rearme quedan en los eventos (`funciones`,
  `rellenado_rearme`). En «Placa y composición», una bomba nueva exige el flotador del depósito
  (`deposito_sensor`) y como mucho una por caja, como la placa.
  **Riego** (`componentes/formulario-riego.tsx`, reglas en `src/lib/api-estacion/riego.ts`): cuándo riega
  (nunca, por humedad o a unas horas), sonda, umbral, dosis, pausa, tope del día y hasta cuatro horas,
  con los topes fijos de la placa en la ayuda de cada campo y sin poder pasarlos. Avisa si por horario no
  hay sonda (no se bloqueará aunque el agua no llegue), si por humedad falta la suya y si la caja no
  lleva el flotador de la bandeja. El bloqueo se quita en **«Mantenimiento»** (`#riego`,
  `componentes/seccion-riego.tsx`): dice la causa, qué mirar, el último riego y la bomba de hoy, y pide la
  contraseña de actualización (evento `riego_desbloqueo`).
  **Deshumidificador** (`componentes/formulario-secado.tsx`, reglas en `src/lib/api-estacion/secado.ts`): cómo
  se reparte con el ventilador (primero ventilar, solo secar o a la vez), tiempo máximo seguido y pausa. Dice
  la humedad máxima que lo enciende y, si las consignas no la tienen, avisa de que no secará y lleva a
  ponerla. En su menú solo está «Encender 5 s»: su compresor no puede parpadear.
  **Aparato de frío** (`componentes/formulario-frio.tsx`, reglas en `src/lib/api-estacion/frio.ts`): lo mismo
  con la temperatura máxima. Si lleva compresor o no se dice en «Placa y composición» (`SelectorAparato`).
  **CO₂ para plantas** (`componentes/formulario-co2.tsx`, reglas en `src/lib/api-estacion/co2.ts`): pulso,
  pausa, tope del día y caudal del regulador (solo para estimar el gas), con los límites fijos de la placa
  escritos debajo. Por debajo de cuánto dosifica lo dice el «CO₂ mínimo» de «Cambiar consignas», que solo sale
  si la caja lleva la válvula. Montar la válvula en «Placa y composición» o poner ese mínimo enseña un aviso
  de seguridad (`AvisoSeguridadCo2`) con una casilla que hay que marcar; el servidor la exige también
  (`acepta_co2`) y no se guarda que se aceptó: se lee cada vez que se activa. Los perfiles y las recetas no
  ponen CO₂ mínimo, y lo quitan si su máximo no le deja 200 ppm. El bloqueo se quita en **«Mantenimiento»**
  (`#co2`, `componentes/seccion-co2.tsx`), que dice la causa, qué revisar, lo abierta que ha estado hoy y el
  gas gastado, y pide la contraseña de actualización. En su menú solo está «Encender 2 s».
- **Hora de la placa** (capacidad `hora`): la placa no tiene hora propia y su red no inicia
  conexiones, así que el recolector se la pone (`PUT /api/hora`, con el token de las
  escrituras) tras un sondeo en que no la tenga, tenga más de 6 h, difiera de la de la web más
  de 30 s o lleve otro desfase: el epoch, el desfase de `SETOPS_TZ` y el próximo cambio de hora
  de esa zona, calculado con `Intl` (`src/lib/api-estacion/hora.ts`). Va en segundo plano y un
  fallo no rompe el sondeo; no se reintenta hasta pasados 10 min.
- **Nombre de la estación** (en el panel, entre las consignas y «Ajustes de la
  instalación», sección `#nombre`; solo si el firmware anuncia la capacidad `nombre`,
  desde el 0.11.0): un campo con el nombre actual y «Cambiar nombre», que manda
  `PUT /api/nombre`. Valida mientras se escribe con el mismo criterio que la placa y su
  portal (`src/lib/api-estacion/nombre.ts`): se quitan los espacios de los extremos, las
  mayúsculas A-Z pasan a minúsculas y quedan de 1 a 24 letras, números o guiones, sin
  guion al principio ni al final; si no vale, dice por qué y no envía nada. Si otra
  estación dada de alta ya se llama así lo avisa antes y después de cambiarlo: se
  permite, porque la web identifica cada estación por su MAC, pero confunde. Cuando la
  estación lo acepta, la web apunta el nombre en su base al momento (sin esperar al
  refresco de `/api/info`), cambia también la dirección si la estación estaba dada de
  alta por su `setops-<nombre>.local` y anota un evento «nombre». El histórico, los
  cultivos y las alertas siguen siendo suyos. Con un firmware sin la capacidad, la
  sección explica cómo cambiarlo en el portal de la placa (botón BOOT 3 s, red
  `setops-<nombre>`); con la estación desconectada no se ofrece el campo.
- **Pausar la caja** (en el panel, bajo la tarjeta de estado; solo si el firmware anuncia
  la capacidad `pausa`): tres botones, 10, 20 o 30 minutos, que mandan `POST /api/pausa`
  para cosechar o limpiar sin que la caja nebulice ni ventile abierta. En pausa, la
  tarjeta (también la de la portada) lo dice con lo que queda, cada actuador dice «Parado
  por la pausa de mantenimiento; vuelve en unos …» y el bloque ofrece **«Reanudar»** (`DELETE /api/pausa`) y alargarla;
  pedir menos de lo que queda no la acorta. La caja vuelve sola a regular aunque la web
  se apague. Queda un evento al pausar y otro al reanudar; si la pausa se acaba sola, o
  alguien la empieza por otro lado, lo anota el recolector al verlo. Las alertas de
  humedad, temperatura y CO₂ no cuentan el tiempo en pausa (ver «Alertas»).
- **Servicio** (en el panel, bajo la tarjeta de estado y antes de «Pausar la caja»,
  sección `#servicio`; solo si el firmware anuncia la capacidad `fuera_de_servicio`): el
  interruptor **«En servicio / Fuera de servicio»** para una caja montada pero sin usar.
  Dice el estado con texto y cambia en dos pasos: el botón «Poner fuera de servicio…» (o
  «Poner en servicio…») enseña lo que va a pasar y pide confirmación, y solo «Sí, …»
  manda `PUT /api/servicio`. Fuera de servicio, la caja no nebuliza, no ventila y no
  calienta hasta que se reactive, también tras un reinicio o una actualización; los
  sensores siguen midiendo y el histórico se sigue guardando. La cabecera del panel y la
  tarjeta de la portada llevan la etiqueta «Fuera de servicio» (la de la portada, con un
  enlace para reactivarla), el resumen de la portada cuenta cuántas hay, los actuadores
  dicen «Fuera de servicio: la caja no regula nada», las medidas no se comparan con su
  objetivo y ni la pausa ni la prueba de salidas se
  ofrecen. Queda un evento al ponerla fuera de servicio y otro al reactivarla; si
  alguien lo cambia por otro lado (el portal de la placa), lo anota el recolector al
  verlo. Con la estación desconectada no se puede cambiar desde la web. Qué alertas
  siguen, en «Alertas».
- **Menú de cada salida** (`MenuSalida`, `src/app/componentes/menu-salida.tsx`; qué ofrece,
  `opcionesSalida` en `src/lib/menu-salida.ts`). Cada pieza del dibujo de la caja en «Ahora»
  (`EsquemaCaja` con `menus`: un botón transparente sobre su icono y su rótulo, en un
  `foreignObject`, sin quitar el motivo que sale al pasar por encima; en estrecho, con
  `@container contenido (width <= 40rem)`, y en cualquier pantalla táctil, con
  `@media (pointer: coarse)`, el dibujo deja de ser tocable, porque sus piezas quedan a
  30-50 px unas de otras y no caben 44 px de zona táctil cada una sin pisar la vecina, y su
  pista dice «Toca una salida en la lista de abajo», o «en la lista» en una tablet ancha) y el nombre
  de cada salida, en la lista bajo ese dibujo y en la tabla «Salidas» de «Placa y composición»,
  son un botón que despliega un `popover` (se cierra al pulsar fuera o con Escape; va en la capa de arriba,
  así que no lo recorta la tabla) con dos partes. Desde diciembre de 2026 sustituye a las
  secciones «Control manual» y «Probar las salidas»:
  - **A mano**: Auto / Encendido / Apagado (`PUT /api/manual`, capacidad `manual`, firmware
    0.22.0), solo para las cuatro de siempre. Encendido a mano no tiene tiempo máximo
    (decisión del usuario, 2026-12-09) y vive en la RAM de la placa: un reinicio lo vuelve todo
    a automático; el menú lo avisa. Una salida sin instalar no ofrece «Encendido». Lo que está
    a mano se ve además en la insignia «Manual» (`InsigniaManual`) de la cabecera, la portada y
    el inicio, en la nota de la lista de salidas y en la fila «Control manual» junto al dibujo.
    Cada cambio deja un evento `manual`; el recolector anota los que no pasan por la web.
  - **A mano, en una luz** (`PUT /api/luces`, capacidad `luces_a_mano`, firmware 0.46.0): encenderla o
    apagarla durante un tiempo y a un brillo, para revisar el cultivo o fotografiarlo; después vuelve
    sola a su horario. «Luces a mano» (`LucesAMano`, `luces-a-mano.tsx`), en «Ahora», las junta todas,
    con una fila para todas a la vez: va plegada con su resumen («Todas siguen su horario», «Luz azul
    encendida, quedan 12 min») y se abre sola si hay alguna a mano. Con una sola luz, sus botones están a
    la vista y el tiempo y el brillo, en «Opciones». El brillo no sale si la luz no se regula (`pwm` de la
    composición). Acción `cambiarLucesAMano`; cada orden deja un evento `manual`, y
    la vuelta al horario, no.
  - **Probar**: «Encender 5 s» y «Parpadear 3 veces» (`POST /api/prueba`, capacidad `prueba`),
    para comprobar el cableado: enciende de verdad y sin mirar los sensores, y el menú lo
    advierte. Los botones se desactivan con el motivo («No ahora: …») con la caja en pausa, la
    salida en pausa de seguridad o a mano, la bomba bloqueada o, con un firmware anterior al
    0.17.0, la caja fuera de servicio. Qué significa cada resultado (el LED no cambia, cambia
    pero la carga no, va al revés) lo explica la ayuda de «Salidas».

  Las dos partes van en un solo formulario (acción `accionMenuSalida`, que reparte entre
  `cambiarModoManual` y `probarSalida`) y usan la **contraseña de actualización**: si la web la
  tiene guardada la pone ella; si no, la pide al pulsar (la acción responde con `pideClave` y sale
  `PedirClave`, con un botón que repite esa orden y sin perder lo elegido; sin JavaScript, igual en
  «Luces a mano», y el menú la enseña desde el principio), se escribe una vez y, salvo que se desmarque
  «Recordarla», se guarda cuando la estación la acepta. Nunca se anota. Un enlace a
  `…/composicion#salida-<id>` (desde «Cambios» o tras guardar la composición) abre el menú de
  esa salida. Con la estación desconectada o un firmware sin la capacidad, el menú dice por
  qué no. Pasos al cablear: «Comprobar cada salida recién cableada» en
  [docs/hardware.md](../docs/hardware.md).
- **Perfiles de cultivo**: el desplegable rellena humedad, CO₂, temperatura y renovación
  con un perfil (no los aplica hasta pulsar «Aplicar a la estación»). Los
  predefinidos están en `src/lib/perfiles.ts`: diez de setas (incubación, fructificación de gírgola —los
  valores de fábrica— y uno de fructificación por cada especie) y catorce de brotes, plantas y
  propagación (en su propia sección de `/perfiles`, plegada en el móvil; «Fuentes de los valores de plantas», más abajo), y puedes guardar los tuyos con
  «Guardar como perfil propio», un formulario aparte debajo del de aplicar y plegado en
  «Perfiles propios» (se abre solo con el resultado de guardar), con la lista
  de los tuyos (tabla `perfiles` del SQLite; guarda lo que hay en el formulario de arriba,
  aplicado o no; un nombre repetido sustituye al anterior). Los perfiles no tocan los tiempos máximos (son salvaguardas de cada caja)
  ni la ráfaga y el reposo de la niebla, que dependen de cada caja y no del cultivo.
  Un perfil propio puede llevar una **variante de noche** (plegada en «Guardar como perfil
  propio»): las mismas magnitudes con otros valores y las horas, en `SETOPS_TZ`, en que
  empiezan el día y la noche. Desactivada, el perfil se comporta como uno sin variante. Los
  predefinidos de fructificación y los de crecimiento de plantas traen una noche prudente (dos o tres grados menos) desactivada:
  se activa marcando la casilla y guardando el perfil como propio. Cómo se aplica: «Ciclo día
  y noche de consignas», más abajo.
- **Umbral de riego de un perfil** (`src/lib/umbral-riego.ts` y `src/lib/riego-caja.ts`; columna
  `riego_umbral_pct` de `perfiles`, migración 63): un perfil puede decir por debajo de qué humedad del suelo
  se riega en esa fase (de 5 a 80 %; vacío, no lo toca). Al aplicarlo, a mano o en un cambio de fase, la
  web cambia solo `riego.umbral_pct` en `/api/funciones`: nunca enciende el riego ni toca la dosis, la
  pausa o el tope. En una caja sin bomba aplica lo demás y lo dice.
- **Franja del agua de un perfil** (`src/lib/franja-agua.ts` y `src/lib/franja-caja.ts`; columnas `ph_minimo`,
  `ph_maximo`, `ec_minima_us_cm` y `ec_maxima_us_cm` de `perfiles`, migración 65): entre qué pH y qué
  conductividad se quiere el agua en esa fase. **Solo avisa** (alerta `agua_fuera`), en las cajas con esas
  sondas y según el perfil de la fase en curso: no se manda a la placa y no hay dosificación. Vacía, no
  avisa. La traen los perfiles de lechuga, albahaca y pimiento (fuente OSU-H).
- **Horario de luz de un perfil** (`src/lib/horario-luz.ts` y `src/lib/luz-caja.ts`; columnas
  `luz_*` de `perfiles`, migración 60): un perfil puede decir a qué hora enciende y apaga
  la luz, un tramo de 1 min a 20 h (los límites de la placa, que se comprueban al guardarlo y antes
  de mandarlo), o «siempre apagada». Sin horario, como todos los predefinidos de setas, el perfil **no toca
  la luz**. Al aplicarlo a mano, por lotes o en un cambio de fase (también los de una receta), la
  web lo manda con `PUT /api/funciones` (grupo `luz`) justo antes que las consignas, solo si la
  placa tiene otro, y queda en los eventos de la caja (`funciones`). Si la caja no responde se
  reintenta todo junto. Si no tiene salida de luz, o la placa no admite el horario, recibe las
  consignas igual y se dice: en el mensaje, o en la programación y su evento. «Siempre
  apagada» se manda con `luz.apagada` (capacidad `luz_apagada`, firmware 0.43.0); a uno anterior, el
  tramo mínimo, de 12:00 a 12:01, y solo entonces la interfaz lo dice. Las horas
  de luz salen en la ficha del perfil, en las fases y el editor de cada receta y al empezar un
  cultivo; «Ahora» y el resumen del cultivo dicen las que tiene la caja y cuánto falta para el
  cambio («luz 18 h (06:00–00:00), se apaga en 3 h 20 min»). El ciclo día y noche no la cambia, y
  trasladar un cultivo de caja tampoco.
- **Brillo de la luz común de un perfil** (`src/lib/brillo-luz.ts`; columna `luz_brillo_pct` de
  `perfiles`, migración 79): de 5 a 100 %, el `luz.brillo_pct` de la placa, que es el de todas las luces
  que no van por su cuenta. Vacío, el perfil no toca el que tenga la caja, y ninguno de serie lo lleva. Va
  con el horario o sin él, solo en una caja con salida de luz y firmware con `luz_regulable`; no enciende
  una luz apagada, y con «Siempre apagada» no se guarda.
- **Brillo de cada luz de un perfil** (`src/lib/luces-perfil.ts`; columna `luces` de `perfiles`,
  migración 68): qué brillo lleva la luz azul, la roja, la cálida y la fría en esa fase (de 5 a 100 %, o
  0, apagada) y, si el perfil no lleva horario de luz, a qué horas. Solo se aplica, junto al horario, en
  las cajas con luces de esos tipos y firmware con `luz_por_canal`; en las demás no hace nada. Los de
  serie lo traen: los de setas usan poca luz azul y blanca fría en fructificación y ninguna en
  incubación, sin tocar el horario común; los de plantas reparten las cuatro según la fase. Los
  porcentajes son **criterio nuestro**, un punto de partida: las fuentes dicen el efecto de cada
  color, no un porcentaje de unas tiras cuya potencia no se conoce.
- **Página «Perfiles»** (`/perfiles`, subsección de Cultivos junto a «Especies y recetas»,
  enlazada también desde «Perfiles propios» del formulario de consignas): todos los perfiles,
  los propios primero, cada uno con sus valores, su noche y dónde se usa (las recetas, con sus
  fases, y los cultivos en curso que lo tienen en su fase actual o en un cambio de fase
  programado: `usosDePerfiles`, `src/lib/perfiles-usos.ts`). «Nuevo perfil» abre en el panel
  derecho un formulario con nombre, descripción, los mismos campos y rangos que las consignas
  de un perfil, el horario de luz y la variante de noche, que arranca con los valores de fábrica. Un propio se
  edita por su id (`crearPerfil` y `actualizarPerfil` en `src/lib/perfiles.ts`; el nombre se
  puede cambiar sin crear otro y no puede repetir el de otro propio ni el de un predefinido),
  y «Guardar como perfil propio» de una estación sigue guardando por nombre (`guardarPerfil`).
  Los predefinidos no se editan: «Duplicar» abre el alta con sus valores y «(copia)» en el
  nombre, igual que en los propios. Un propio que usa una receta o un cultivo en curso no se
  borra, ni aquí ni desde la estación (`borrarPerfilSinUso`): sin él, la receta ya no
  empezaría cultivos y sus cambios de fase fallarían. Guardar un perfil no cambia las cajas al
  momento: la que lo tiene en su fase actual recibe los valores nuevos en su siguiente cambio
  de fase o de día a noche (el panel de edición lo dice; el horario de luz, solo en un cambio de
  fase), o antes si se aplica a mano desde sus consignas. La descripción de los propios es la columna `descripcion` (migración 50). Todo va
  por la URL (`?panel=nuevo-perfil&desde=<id>`, `?panel=editar-perfil&perfil=<número>`), así
  que funciona sin JavaScript.
  **Exportar e importar un paquete de perfiles** (`src/lib/perfiles-archivo.ts`): para llevar
  los propios a otra instalación, y lo que hay que traer antes de importar una receta que usa
  alguno. «Exportar» de cada propio, o el panel `?panel=exportar-perfiles` (una casilla por
  propio, todas marcadas, y «Descargar todos»), bajan `GET /perfiles/perfiles.json` (todos los
  propios) o `?perfil=<número>` repetido (solo esos), con sesión como los CSV y como adjunto
  `perfiles.json`; `404` si alguno no existe o no hay propios. El formulario manda además
  `marcados=1`: sin ninguno marcado vuelve al panel, que lo dice, en vez de bajar todos. El
  archivo:

  ```json
  {
    "formato": "setops-perfiles",
    "version": 3,
    "exportado_en": "2026-12-22T10:00:00.000Z",
    "perfiles": [
      {
        "nombre": "Shiitake de invierno",
        "descripcion": "Con noche fría",
        "consignas": {
          "humedad": { "objetivo_pct": 87, "banda_pct": 4 },
          "co2": { "maximo_ppm": 1000 },
          "temperatura": { "objetivo_c": 18, "banda_c": 2 },
          "renovacion": { "periodo_s": 1200, "duracion_s": 60 }
        },
        "noche": {
          "activa": true,
          "dia_desde_min": 480,
          "noche_desde_min": 1230,
          "consignas": { "humedad": {}, "co2": {}, "temperatura": {}, "renovacion": {} }
        },
        "luz": { "encender_min": 480, "apagar_min": 1200 },
        "riego_umbral_pct": 35
      }
    ]
  }
  ```

  Sin ids de la base. `noche` es `null` si el perfil no tiene variante; sus horas van en minutos
  desde la medianoche y sus `consignas` tienen los mismos campos que las de día (en el ejemplo,
  abreviadas). `luz` (desde la versión 2; un archivo de la 1 se sigue leyendo, sin horario) es el
  tramo en minutos, `"apagada"` o `null` si el perfil no toca la luz. `riego_umbral_pct` (desde la versión 3) es el
  umbral del riego, o `null` si no lo toca. `luces` (desde la versión 5) es el brillo de cada tipo de luz y `luz_brillo_pct` (desde la 6), el de la luz común, o `null`. `agua` (desde la versión 4) es la franja, `{"ph": {"minimo": 6, "maximo": 7}, "ec": null}`, o `null`. Un grupo que el perfil no regula lleva además `"regular": false`, y uno con máximo que
  ventila, `"maxima_pct"` (humedad) o `"maxima_c"` (temperatura). `exportado_en` es informativa. «Importar» (`?panel=importar-perfiles`, acción
  `importarPaquete`, con sesión y rechazada en la demo, donde el panel lo avisa) va en dos pasos
  con la misma acción, así que funciona sin JavaScript: primero sube el archivo y no guarda
  nada; más de 256 KB, un JSON roto, otro formato, otra versión, más de 200 perfiles, dos con el
  mismo nombre o uno que no valida (los mismos rangos y reglas que uno escrito a mano:
  `validarPerfil` y `validarVarianteNoche`, también con la noche desactivada) dan un error que
  dice qué perfil y por qué. Si vale, se enseña qué pasará con cada uno (`planDeImportacion`):
  **nuevo**; **igual** a uno que ya hay (mismo nombre, sin distinguir mayúsculas, y mismos
  valores, noche, luz y descripción; o una copia suya de una importación anterior), que se omite;
  **mismo nombre con otros valores**, a elegir por perfil entre guardarlo como «… (copia)» (por
  defecto) o sustituir el de aquí, que conserva su id, así que las recetas y los cultivos que lo
  usan pasan a los valores del archivo; y con el **nombre de un predefinido**, siempre como copia.
  Al confirmar, el paquete ya leído vuelve en un campo oculto, se valida y se planifica otra vez
  y se guarda en una transacción (`importarPerfiles`): o todos o ninguno. La ráfaga y el reposo
  de la niebla, si vinieran, se ignoran como en cualquier perfil.
- **Contraseña de la caja** (sección `clave` de «Configuración»;
  `src/lib/clave-caja.ts`, `src/app/componentes/seccion-clave.tsx`): dice si la caja tiene
  contraseña de actualización (`ota.habilitado` de su `/api/info`, con caché de un minuto como
  los ajustes) y si protege también los cambios (`auth: "token"`). Con la capacidad
  `cambiar_clave` (firmware 0.30.0, `PUT /api/clave`) se **cambia** (la actual, la nueva y
  repetirla, con las reglas del firmware: de 8 a 64 caracteres sin espacios ni tildes) y se
  **quita**, tras confirmar en el modal lo que deja de funcionar. La contraseña actual es la que
  la web tiene guardada si el campo se deja vacío: no viaja nunca al navegador ni se pinta en
  el HTML, y no sale en los eventos ni en el registro del servidor. Si la caja acepta el
  cambio, la web guarda la nueva donde tenía la anterior (`estaciones.clave_ota`, que usan la
  actualización con un clic y sola, la prueba de salidas y el modo manual, y `estaciones.token`
  si la tenía como token), o donde diga «Recordar» si no guardaba ninguna; al quitarla, borra
  las dos y apaga «Actualizar sola». Los errores de la caja salen en su campo: la actual que
  no es (`401`), demasiados intentos (`429`, un minuto de espera) y la nueva que no vale
  (`422`). Sin la capacidad, la sección dice que hace falta un firmware más nuevo y enlaza a
  «Firmware»; sin contraseña en la caja, explica cómo ponerla en el portal (botón BOOT 3 s),
  que es el único sitio donde se pone. Quitarla es un formulario normal que vuelve a la
  sección con un aviso (y el código del error en `?clave=`): todo funciona sin JavaScript.
- **Token de la estación**: si la estación anuncia `auth: "token"` (la casilla «Pedir
  esta contraseña también para cambiar consignas…» de su portal, ver
  `firmware/README.md`), el panel muestra la sección «Token de la estación» y, hasta que
  lo escribes, cambiar consignas o ajustes y calibrar el CO₂ fallan diciendo que la
  estación pide un token. El token es la contraseña de actualización de la caja. Al
  guardarlo la web lo comprueba contra la estación con un cambio vacío (si no lo acepta,
  no lo guarda) y desde entonces lo manda en cada escritura como
  `Authorization: Bearer`; las lecturas no lo llevan. Si la contraseña cambia en la
  estación, el siguiente cambio dice que el token guardado ya no vale. **Se guarda en
  claro en la base de datos** (columna `token` de `estaciones`), porque la web tiene que
  poder enviarlo, y viaja sin cifrar por la red local: quien pueda leer `setops.db`
  tiene la contraseña de actualización de esa caja. No llega al navegador, ni a los
  eventos, ni al registro del servidor, y «Quitar el token guardado» lo borra.
- **Mantenimiento** (subsección «Mantenimiento» de la estación;
  `src/lib/mantenimiento.ts`, tabla `mantenimientos`): una tarjeta por tarea, de la más
  urgente a la que menos (las vencidas primero y después por lo andado), con lo que falta para
  el recordatorio («Faltan 481 h», o «Toca ya»), una **barra de progreso** del uso hasta el
  recordatorio (`BarraProgreso`, `src/app/componentes/barra-progreso.tsx`: lejos, y en ámbar
  «pronto» desde el 80 % y «toca ya», llena; sin recordatorio, sin barra), debajo y en
  pequeño el uso desde la última vez («19 h de ventilador desde el 9 dic 2026 · aviso a las
  500 h») y un botón
  **Hecho hoy** con nota opcional, que apunta la fecha, deja un evento `mantenimiento` y
  resuelve su alerta si la había. Lo que nunca se ha apuntado cuenta desde el alta de la
  estación.

  | Tarea (`tipo`) | Uso que cuenta | Recordatorio (variable) |
  |---|---|---|
  | Depósito de agua (`deposito`) | horas de atomizador desde el último relleno | el de cada caja: «Horas de atomizador que aguanta el depósito», en la misma sección (columna `deposito_horas` de `estaciones`); vacío = sin recordatorio |
  | Limpieza del depósito (`limpieza_deposito`) | días desde la última vez que se vació y se limpió el depósito de la niebla, se haya nebulizado o no (el agua quieta es lo que se quiere evitar); solo en las cajas con atomizadores. No es rellenarlo (`deposito`) ni limpiar la caja (`limpieza`) | 3 días (`SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS`): el plazo de limpieza que la EPA da para un humidificador doméstico, el más largo con una fuente detrás (los CDC piden vaciarlo y limpiarlo a diario: quien lo prefiera, pone 1) |
  | Filtro HEPA (`filtro`) | horas de ventilador desde el último cambio | 500 h (`SETOPS_MANTENIMIENTO_FILTRO_H`) |
  | Discos de los atomizadores (`discos`) | horas de atomizador desde el último cambio | 3 000 h (`SETOPS_MANTENIMIENTO_DISCOS_H`) |
  | Calibración del CO₂ (`calibracion_co2`) | días desde la última; cuenta también cada recalibración hecha desde «Instalación» (evento `calibracion_co2` de gravedad «info») | 180 días (`SETOPS_MANTENIMIENTO_CALIBRACION_DIAS`) |
  | Calibración del pH y de la conductividad (`calibracion_ph`, `calibracion_ec`) | días desde la última, hecha desde el asistente (evento `calibracion_agua`) o apuntada a mano; solo en las cajas que llevan esa sonda | 60 días para las dos (`SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS`); criterio nuestro |
  | Contraste del sensor de humedad (`contraste_humedad`) | días desde el último contraste con la prueba de la sal ([`docs/hardware.md`](../docs/hardware.md), «Contrastar el sensor de humedad»); en todas las cajas, lleven segundo sensor o no: por encima del 80 % un sensor de humedad se desvía (hasta +3 % tras 60 h, según la hoja de datos del SHT45) y no avisa | 180 días (`SETOPS_MANTENIMIENTO_CONTRASTE_HUMEDAD_DIAS`) |
  | Limpieza de la caja (`limpieza`) | días desde la última | 30 días (`SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS`) |

  Las horas salen de la actividad guardada de cada minuto (`lecturas`, suma de las
  fracciones encendidas) y, de lo que la retención ya ha borrado, de los resúmenes de
  `lecturas_hora`. «Horas de atomizador» son las de cualquiera de ellos encendido (el
  más usado de cada minuto), también los añadidos de función `humedad`: van a la vez y gastan
  el mismo depósito. «Horas de ventilador», igual con cualquier ventilador de renovación (el de
  siempre y los añadidos de función `extraccion`): el aire de todos pasa por el filtro. Lo que la web
  no vio (apagada sin historial en la placa) no cuenta, así que el uso puede quedarse algo
  corto. En las variables, `no` quita ese recordatorio y un valor que no vale deja el de
  por defecto con un aviso en el registro. Al pasar un recordatorio, arriba en el panel
  sale un aviso en «Ahora» y en «Qué toca ahora» del panel de inicio («Toca cambiar el filtro HEPA…», con
  «Apuntarlo») y el motor de alertas da una alerta `mantenimiento` (ver «Alertas y
  notificaciones»). El panel guarda el cálculo un minuto por estación; apuntar un
  mantenimiento, cambiar el depósito o recalibrar el CO₂ lo rehace al momento.

  **El agua de la niebla** (decisión 5 de [`docs/especies-delicadas.md`](../docs/especies-delicadas.md)).
  Los atomizadores echan al aire lo que haya en el depósito, minerales y microbios, y eso lo respira quien
  abre la caja. La tarjeta «Limpieza del depósito» lleva plegado «Por qué y cómo» (`ComoLimpiarElDeposito`),
  solo con lo que dicen la EPA («Use and Care of Home Humidifiers») y los CDC («Controlling Legionella in
  Other Devices»), sin prometer que limpiar quite el riesgo. Para no apuntar dos cosas cuando coincide con
  el relleno, en una caja con el recordatorio del relleno puesto su «Hecho hoy» trae marcada la casilla
  «Apuntar también el relleno del depósito», y su aviso en «Ahora» y su alerta en el centro de alertas
  tienen un segundo botón («Hecho hoy, y rellenado», «Apuntarlo, y rellenado»), igual que su tarea (en
  `/tareas`, en «Qué toca ahora» y en `/rapido`) y la acción «Rellené el depósito»: `registrarConRelleno`
  apunta entonces los dos, el relleno con la nota «Con la limpieza del depósito.».
  Debajo, en todas las cajas, la casilla **«Agua de pocas sales (destilada, de ósmosis o de lluvia)»**
  (`src/lib/agua-pocas-sales.ts`, columna `estaciones.agua_pocas_sales`): la declara la persona, sin marcar
  es «no se sabe» y la web no la mide. Una especie puede decir que la pide (casilla «Pide agua de pocas
  sales» de su formulario, `notas.aguaPocasSales`; se ve en su ficha). Con un cultivo de una especie que la
  pide en una caja que no la declara se avisa y nunca se impide: en el asistente, junto a cada caja y en el
  resumen; al empezarlo y al trasladarlo, en el mensaje; y mientras siga ahí, en «Caja» de la página del
  cultivo. Tests en `tests/agua-niebla.test.ts`.
- **Actualizar el firmware** (sección «Firmware» del panel): muestra la versión instalada
  y permite subir un `.bin` (`setops-firmware-X.Y.Z.bin` o `.pio/build/esp32dev/firmware.bin`,
  no el `firmware-completo.bin`) con la contraseña de actualización de la caja. El
  navegador sube el archivo a la web y es **el servidor de la web** quien lo manda a la
  estación con `POST /api/ota` (`src/lib/ota.ts` y `src/lib/api-estacion/ota.ts`): la
  estación nunca descarga nada. Antes de mandar nada comprueba que el archivo pesa como
  mucho 1 966 080 bytes y empieza por el byte mágico `0xE9` de las imágenes de ESP32, y
  pregunta a la estación por `/api/info` que es ella (misma MAC), que anuncia la
  capacidad `ota`, que tiene contraseña (`ota.habilitado`) y que no está probando un
  firmware recién llegado (`ota.confirmado`). Envía con `Expect: 100-continue`: si la
  contraseña no vale, la estación lo rechaza antes de recibir el firmware. Mientras dura,
  el recolector deja de preguntarle (la subida y el reinicio tardan menos de un minuto);
  después espera hasta 2 min a que vuelva, comprueba la versión nueva con `/api/info`, la
  guarda en la tabla `estaciones` y anota el resultado en los eventos (tipo
  `firmware_web`: actualizada, rechazada, misma versión, no arranca o sin respuesta). Si
  vuelve con la versión de antes, distingue si el archivo era esa misma o si el nuevo **no ha
  arrancado bien** y la placa ha vuelto atrás: compara la versión que va dentro del binario (o
  en su nombre) y mira el motivo del último arranque en `GET /api/registro` (capacidad
  `registro`; sin ella no se dice el motivo). **La contraseña se pide en cada actualización y no se
  guarda**: no va a la base, ni a los eventos, ni al registro del servidor. El panel
  avisa de que durante la actualización la caja no controla (todo apagado) y de que no
  se debe cortar la alimentación, junto a lo que actualiza: el botón de la versión
  pendiente y el plegable «Subir un archivo de firmware a mano». Sin nada que actualizar,
  «Firmware» dice la versión y que está al día (o que la web no tiene firmwares que
  ofrecer), sin el aviso. Si el firmware de la estación es anterior al 0.3.0
  (sin capacidad `ota`), hay que flashearla una vez por USB (`firmware/README.md`). Las
  acciones de servidor admiten cuerpos de hasta 3 MB (`next.config.ts`) para que quepa el
  firmware.
- **Actualizar el firmware con un clic o sola** (`src/lib/firmware-disponible.ts`). La web
  no compila el firmware: lo lee de la carpeta de `SETOPS_FIRMWARE_DIR` (sin definir, la
  función no existe y solo queda subir el archivo a mano). En ella se dejan los binarios de
  la aplicación con su nombre de publicación, `setops-firmware-X.Y.Z.bin` (los de «Publicar
  una versión», o los que copie el despliegue); el de número más alto es «el disponible» y
  lo demás se ignora. Una estación con una versión anterior tiene una actualización
  pendiente: sus páginas lo dicen arriba y «Firmware» (subsección Mantenimiento) ofrece
  **«Actualizar a la X.Y.Z»**. La actualización es la de siempre (`actualizarFirmware`): la
  estación comprueba el binario, lo deja a prueba 60 s y vuelve sola al anterior si falla.
  Para no escribir la contraseña de actualización cada vez, la web puede **guardarla** por
  estación (`estaciones.clave_ota`, migración 23): se marca al actualizar («Recordarla en la
  web») o se pone en «Actualizaciones automáticas». Como el token, se guarda en claro en la
  base de datos, no sale en ninguna página, y solo se guarda tras una actualización que
  salió bien o si la persona la escribe ahí; «Olvidar la contraseña» la borra. Con ella
  guardada basta un clic y, si se marca **«Actualizar sola»** (`ota_auto`), lo hace la web:
  cada 5 minutos el actualizador mira si alguna estación con eso pedido tiene una versión
  pendiente y actualiza, de una en una, las que están conectadas y no están en pausa de
  mantenimiento ni con una prueba de salida en marcha. Si un intento falla, deja un evento
  de aviso (`firmware_auto_fallido`) y no lo repite con esa versión hasta pasadas 6 h.
  **Una versión que no arrancó en una caja no se le vuelve a ofrecer** ni a poner sola
  (`src/lib/firmware-fallido.ts`, a partir de sus eventos, sin tabla propia; cuenta también la
  vuelta atrás en el minuto de prueba): sus páginas dicen «El firmware X.Y.Z falló en esta caja; se
  ofrecerá la siguiente versión» y «Firmware» deja «Intentarlo otra vez» como opción secundaria y
  un botón al registro de errores con la caja y las fechas puestas. Si otro intento sale bien, se olvida.
  `SETOPS_OTA_AUTO=no` apaga el actualizador (el clic sigue). Para actualizar varias a la vez,
  «Acciones sobre varias cajas». «Sistema» dice qué firmware
  hay disponible. La placa necesita tener una contraseña de actualización: en su portal, o
  con `OTA_CLAVE` en `secrets.h` al flashearla por USB (desde el firmware 0.18.0 se guarda
  en la placa en el primer arranque).
- **Tareas** (`src/lib/tareas.ts`, tabla `tareas`, `/tareas`). Lo que hay que hacer y aún
  no está hecho, de cinco tipos: **cultivo** (revisar, cosechar, rehidratar),
  **mantenimiento** (limpiar la caja, cambiar un filtro), **compra** (sustrato, grano,
  repuestos), **preparación** (pasteurizar, inocular) y **general**. Una tarea puede ir
  ligada a un cultivo o a una estación (se borra con ellos; la de un cultivo es también de su
  caja), tener fecha (un día, en `SETOPS_TZ`) y **repetirse** cada N días: al marcarla hecha
  se crea la siguiente, contando desde hoy. Al marcarla hecha sale el aviso temporal
  («Hecha: «Regar».») con **Deshacer** (`deshacerHecha`, `deshacerTareaHecha`): la reabre y,
  si se repite, quita la siguiente que se acaba de crear, siempre que nadie la haya tocado
  (sigue pendiente, con su fecha y lo mismo que la reabierta); si se cambió, la reabre sin
  quitarla y lo dice. Esa siguiente se borra del todo, no va a la papelera: es la copia que
  hizo la web y vuelve a salir al marcarla hecha otra vez. La de un aviso de mantenimiento
  («Hecha y apuntar») sale sin «Deshacer», porque reabrirla no quitaría el mantenimiento
  apuntado. Cada pendiente lleva a la vista **Mañana** (la pasa un día) y, tras su «⋯»,
  posponerla una semana, editarla y borrarla; la línea de datos empieza por el cultivo o la
  caja de la que es. Se puede posponer un día o una semana, reabrir
  y borrar (sin preguntar: va a la papelera y el aviso que sale ofrece deshacerlo; ver
  «Papelera»). Se ven en `/tareas` (agrupadas en vencidas, hoy, próximas y sin fecha, con
  filtro por tipo y las hechas plegadas, en una tabla de datos; ver «Con muchas tareas», abajo), en el panel de inicio (las vencidas y las
  de hoy en «Qué toca ahora», donde se hacen o se pasan a mañana, y las de los tres días siguientes
  en «Lo próximo»), en el Resumen de su cultivo y en el Mantenimiento de su
  estación. En la barra lateral, junto a «Tareas», un contador dice cuántas hay vencidas o
  para hoy. Una tarea vencida va siempre en el tono de aviso (`FechaTarea`, el calendario, la
  línea de vida, la pared y el contador): el rojo es solo para las alertas graves. No son
  alertas, pero en «Alertas» de `/sistema` se puede pedir un **resumen de la mañana** a una hora (`src/lib/resumen-tareas.ts`), por
  los canales de alerta y una vez al día, en secciones cortas que solo salen si tienen algo:
  las tareas vencidas y las de hoy (hasta 15 una a una; del resto, cuántas), los cambios de
  fase de los próximos 7 días y las cajas que han estado fuera de consigna una hora o más
  (esta noche o en las últimas 24 h), como en el resumen del día del panel
  (`src/lib/resumen-dia.ts`); los depósitos agotados o para dos días o menos, y las oleadas
  que ya pueden llegar o se retrasan, con el nombre de la caja o del cultivo. Las alertas
  activas solo se cuentan y por sí solas no lo hacen salir: si no hay nada de lo demás, no se
  manda. El título lo resume («2 tareas, caja2 fría 3 h, depósito de caja1 para 1 día»); con
  solo tareas es el de siempre («Tareas: 1 vencida y 1 para hoy»). Se elige en «Alertas» de
  `/sistema` («Resumen de la mañana»; la clave sigue siendo `resumen_tareas_hora`) y en el
  webhook sigue siendo `tipo: "tareas"` (ver «Alertas y notificaciones»). Un canal que falla
  tres veces se reintenta en las vueltas siguientes, con espera creciente y con el resumen de
  ese momento, hasta el final de ese día
  (clave `resumen_tareas_pendiente` de `ajustes_web`); después queda un «Envío abandonado» en
  la actividad. Apagar el resumen olvida lo pendiente. Las integraciones las leen en `GET /api/v1/tareas`
  ([docs/api-web.md](../docs/api-web.md)). Las que tienen fecha salen también en el
  calendario («Calendario», abajo), donde se cambian de día.
  **Con muchas tareas**, `/tareas` se filtra por caja, zona y texto (ver «Zonas», el filtro
  común; la pendiente de un cultivo cuenta en la caja en la que está ahora) y se agrupa por fecha
  o, con `?agrupar=caja`, por caja (primero la que tiene lo más urgente; al final, lo que no es de
  ninguna). Las vencidas y las de hoy salen siempre; las próximas y las que no tienen fecha, de 20
  en 20 (`?pagina=`, `repartirPendientes`). Un enlace a una tarea es `enlaceTarea(id)`
  (`/tareas?tarea=<id>#tarea-<id>`): abre la página en la que está.
- **Calendario** (`src/lib/calendario.ts`, `/calendario`, en «Cultivo»). Todo lo que tiene
  fecha, junto, cada tipo con su icono, su nombre y su color: los **cambios de fase**
  programados (con su hora, como hito: un rombo) y, como **barra continua** que cruza los
  días, la fase en la que está, estuvo o estará cada cultivo (de un cambio de fase de receta
  al siguiente, o hasta que acaba su duración, el cierre u hoy), con la ilustración de su
  especie y un color por cultivo; las **tareas** con fecha (las vencidas en ámbar y con «vencida» en el
  texto, las hechas tachadas) y las próximas **repeticiones** de las que se repiten, como
  previsión (desde su fecha o, si ya venció, desde hoy); las **cosechas** del diario y la
  **próxima oleada** estimada (la del tablero de rendimiento: un hito en el primer día de su
  rango, con el rango en su detalle); el
  **mantenimiento** previsto de cada caja (por días, la fecha; por horas de uso, al ritmo de
  uso desde la última vez; si ya toca, hoy; si ya tiene su tarea, solo sale la tarea), el aviso
  de un cambio de fase que perjudica a un compañero de caja (desde 5 días antes), y el
  **inicio y cierre** de los cultivos. Vistas de **mes** y de **semana** (de lunes a
  domingo) y **agenda** en lista, que es la que se ve en pantallas estrechas y la
  alternativa accesible; anterior, siguiente y hoy. En el mes y la semana, cada semana es una
  fila con las barras de las fases encima de sus días, cada una en su carril si se solapan
  (`barrasDeFila`), y lo demás son puntos de una línea cuyo detalle sale al pasar por encima o
  al enfocar su enlace; en la agenda, las fases son tramos sobre una pista que es el periodo
  entero (sin anchos fijos: no hay desplazamiento horizontal en el móvil), y el detalle de
  cada cosa también sale al enfocarla. En el periodo en curso, la agenda en estrecho empieza en
  hoy: los días pasados van plegados con su resumen («29 días anteriores · 24 hechas, 4
  vencidas»), igual que las fases terminadas, y lo vencido sin hacer se ve sin desplegar; con
  sitio, y en un periodo pasado o futuro, no se pliega nada. La vista (`ver=mes|semana|agenda`), la
  fecha (`fecha=AAAA-MM-DD`) y los filtros por tipo (`tipo`, repetible), caja (`caja`),
  zona (`zona`, si hay zonas creadas) y cultivo (`cultivo`) van en la URL. Los días son los de `SETOPS_TZ`, también en los cambios
  de hora. Desde el calendario: «+» en un día abre el panel derecho para **apuntar una
  tarea** ese día; una tarea pendiente se **cambia de día** arrastrándola a otro o, sin
  ratón, abriéndola (su panel) y usando **Mover a**, que funciona sin JavaScript. Cada cosa
  lleva a su página (la fase y el cambio de fase, a las fases del cultivo; la cosecha, a su
  anotación; el mantenimiento, al de su caja); los cambios de fase se reprograman desde su
  cultivo. Lo mismo, para suscribirse desde otro calendario, en
  `GET /api/v1/calendario.ics` con el token de la API (`src/lib/ical.ts`; ver «API de
  lectura para integraciones» y [docs/api-web.md](../docs/api-web.md)).

  Además de a mano, se crean solas:
  - **Al entrar un cultivo en una fase de su receta** (`src/lib/tareas-receta.ts`): cada fase
    puede llevar hasta 5 tareas plantilla (título, tipo, a cuántos días del inicio de la
    fase y si se repite; tabla `receta_tareas` en las propias). Se crean al empezar el
    cultivo con receta, al cambiarlo de fase a mano y cuando el planificador llega a un
    cambio de fase programado (aplicado, solo anotado o fallido), ligadas al cultivo y
    marcadas con su fase (`tareas.fase` y `tareas.programacion_id`; la lista la dice una vez,
    en el detalle, y solo la añade a la línea de datos si el detalle ya no la nombra). No se duplican: un cambio de fase no crea dos veces las suyas
    (el planificador, al aplicar el que dejó el cambio a mano, ve que ya están) y volver a la
    misma fase el mismo día no repite las que ya se crearon hoy. Con la fase ya empezada (un
    cultivo dado de alta con fecha anterior), las que ya habrían pasado antes de ayer no se
    crean y las que se repiten empiezan en su primera fecha desde hoy. **Al salir de la fase**
    (por el calendario o a mano), las pendientes de receta que aún no tocan o que se repiten
    van a la papelera, de donde se recuperan 30 días; las vencidas o de hoy se quedan, para
    hacerlas o descartarlas a mano. Las predefinidas traen las suyas: revisar si hay
    contaminación a los 3 y 7 días de incubación (y la colonización cada semana desde el día
    14 en las de tres semanas o más) y abrir la bolsa (en el shiitake, sacar el bloque y darle
    un remojo) al empezar la fructificación, con una revisión de primordios unos días después.
  - **Desde un aviso de mantenimiento vencido**: el aviso (arriba en el panel de la estación
    y en el panel de inicio) y su tarjeta en «Mantenimiento» ofrecen **Crear tarea**, una de
    tipo mantenimiento para hoy ligada a la estación (`tareas.mantenimiento`); si ya la hay,
    enlazan con ella: una tarea por aviso. En la lista, esa tarea ofrece **Hecha y apuntar el
    mantenimiento**, que hace las dos cosas; y «Hecho hoy» en el mantenimiento la da por
    hecha.
  - **Al bajar un insumo del inventario de su mínimo**: la tarea de compra (ver
    «Inventario de insumos», abajo).
- **Inventario de insumos** (`src/lib/inventario.ts`, tablas `insumos`,
  `movimientos_insumo` y `receta_insumos`, migración 30; `/inventario`, en «Mantenimiento
  y configuración»). Lo que se gasta y se compra: sustrato, grano, semillas, nutrientes, macetas y
  bandejas (estas tres categorías, desde la migración 57), bolsas, filtros, discos
  de los atomizadores, alcohol, agua destilada… Cada insumo tiene nombre, categoría, unidad
  (g, kg, ml, l o unidades), **mínimo**, un precio orientativo por unidad (opcional) y notas
  (dónde se compra). Se puede empezar con la **lista sugerida**, marcando lo que se usa con
  lo que hay y su mínimo (lo que solo sirve para plantas sale sin marcar); luego cada uno se edita en su ficha (`/inventario/<id>`).
  - **Existencias = suma de los movimientos**: una **entrada** (compra) suma, una
    **salida** (gasto) resta y un **ajuste** deja lo que se cuenta de verdad apuntando la
    diferencia. Las existencias no se editan: se corrigen con un ajuste, que queda en la
    lista de movimientos (fecha, cantidad, lo que quedó y el motivo). Una salida que dejaría
    el insumo en negativo no se apunta sin marcar «Apuntarla aunque quede en negativo»;
    entonces sale en rojo hasta el siguiente ajuste.
  - **Lista de la compra**: al quedar un insumo por debajo de su mínimo se crea **una**
    tarea de tipo compra para hoy ligada a él (`tareas.insumo_id`), y no otra mientras siga
    pendiente; si una entrada lo devuelve a su mínimo, la tarea pendiente se da por hecha.
    En la lista de tareas lleva **Hecha y apuntar la compra** con la cantidad comprada: la
    marca hecha y apunta la entrada (si aún no llega al mínimo, queda otra). Arriba de
    `/inventario` (y en la acción rápida «Lista de la compra») está lo que falta, con lo que
    hay que comprar para volver al mínimo y su precio, como **lista marcable** pensada para el
    móvil (`componentes/lista-compra.tsx`): una casilla grande por insumo para marcarlo «en el
    carro» mientras se compra (se recuerda en el dispositivo, `localStorage`
    `setops_lista_compra`, y no en la base), y **Comprado**, que pide cuánto (de partida, lo
    que falta) y lo pagado en total (opcional) y apunta la entrada con ese coste
    (`apuntarCompra`); si se escribe lo pagado, el precio del insumo pasa a ser el de esa
    compra. Si vuelve a su mínimo sale de la lista y su tarea se da por hecha; si no, sigue.
    La lista se **comparte** (la hoja de compartir del móvil, donde la hay) o se copia como
    texto, con lo ya marcado como «(en el carro)», o se imprime (la hoja de impresión deja
    solo la lista). «Comprado» pide sesión y en la demo se rechaza, como toda acción.
    Retirar un insumo que ya no se usa lo saca de la lista y manda su tarea a la papelera; se
    conserva con sus movimientos y se puede volver a usar.
  - **Gasto al cultivar**: el alta de un cultivo lleva «Insumos que gasta» (los de
    sustrato, grano, envases, limpieza y otros), que se descuentan al empezarlo con el
    cultivo y su caja apuntados. Propone el consumo habitual de la receta elegida y, en el
    insumo de sustrato (el único que se pesa, o el que comparte una palabra con lo escrito en
    «Sustrato»), el peso del sustrato. Con receta se puede marcar «Recordarlo como el consumo
    habitual» (vale también para las predefinidas; se olvida al borrar una propia). Si no
    hay bastante, pide marcar que se descuente igualmente. En el mantenimiento, «Hecho hoy»
    del filtro y de los discos ofrece **descontar un repuesto** (uno, de los insumos de esa
    categoría); si no queda ninguno lo dice y no lo deja en negativo.
  - **Coste por cultivo**: cada salida guarda su coste al precio de ese momento (y cada
    entrada apuntada con «Comprado», lo que se pagó; no cuenta en el coste de los cultivos). El resumen
    del cultivo dice lo que gastó y lo que costó y, con el precio del kWh puesto en
    `/sistema`, le suma la energía estimada que le toca; con eso da el **coste** total y el
    **coste por kilo** cosechado. La cuenta es una sola (`costeCultivo`,
    `src/lib/coste-cultivo.ts`; los datos, `coste-cultivo-datos.ts`) y la usan también el
    informe del cultivo, la comparación de cultivos y `cultivos.csv`, así que dan la misma
    cifra: sin cosechas pesadas o sin ningún precio, «sin dato» (nunca un cero); con algún
    gasto sin precio, la cifra lleva «(incompleto)».
  - Exportación en `GET /inventario/insumos.csv` y `GET /inventario/movimientos.csv`
    (ver «Exportar a CSV»); la copia de seguridad ya los lleva (es la base entera).
  - **Equipo de las cajas** (`src/lib/equipo.ts`, migración 40; sección «Equipo de las
    cajas», `/inventario#equipo`): las piezas que monta cada estación se añaden **solas** al
    inventario, en la categoría **Equipo** (no se gasta): la placa ESP32, el SHT45 y el SCD40,
    el flotador y la sonda DS18B20 si los lleva, y cada pieza del catálogo declarada en su
    composición (conmutadores y cargas; la de una salida que la placa da por no instalada no
    cuenta). Una fila por pieza (`insumos.equipo`, la clave `placa:esp32` o
    `pieza:<id del catálogo>`), nunca dos. Cada fila dice cuántas hay **en uso y en qué
    cajas**, calculado de `equipo_montado` (lo que monta cada estación ahora) y no editable;
    sus existencias son los **repuestos**, que se apuntan con movimientos, igual que el precio,
    el mínimo y las notas, y nada de lo automático los toca (ni el nombre, si se cambia). Lo
    montado de una estación se rehace (`recalcularEquipo`, idempotente: sin cambios no escribe)
    al darla de alta, al guardar su composición, al pintar su «Placa y composición», con su
    estado una vez por minuto desde el recolector (el flotador y la sonda solo los dice la
    placa; sin saberlo se conserva lo apuntado) y al abrir `/inventario`; al quitar la
    estación, su parte se borra en cascada. Una pieza que deja de usarse conserva su fila con
    0 en uso. Si ya había un insumo apuntado a mano con el mismo nombre y en unidades, lo
    adopta en vez de duplicarlo. Con el mínimo de fábrica (0) el equipo no entra nunca en la
    lista de la compra; con un **mínimo de repuestos** puesto, sí, como cualquier insumo. No se
    puede retirar mientras alguna caja lo lleve, y su ficha dice en cuáles (con el enlace a su
    «Placa y composición»).
- **Anotar**: se elige el tipo (cuatro botones) y el formulario enseña solo sus campos, con
  su ejemplo y su ayuda; en una cosecha, el peso y la oleada van delante del comentario. Tras
  anotar, vuelve entero a «Nota».
- **Animaciones y movimiento** (`src/app/estilos/base.css`; tokens `--mov-rapido`, `--mov`,
  `--mov-destello`, `--mov-pulso`, `--mov-retenido`, `--curva` y `--curva-salida` en `variables.css`: ninguna
  hoja escribe una duración ni una curva a mano). Cortas y con un motivo: el panel derecho
  entra desde su borde y su fondo se aclara; lo que llega por una acción (el resultado, una
  tarea nueva, los campos del tipo de anotación, lo que despliega un `<details>`) entra con un
  pequeño desplazamiento; la barra lateral se desliza al plegarla; botones, enlaces y campos
  cambian de color sin saltos; los destinos de un arrastre se marcan y lo arrastrable se
  levanta al pasar. Microinteracciones:
  - una **lectura en vivo que cambia** destella un momento con el color de su magnitud
    (`ValorVivo`, `valor-vivo.tsx`, en las teselas de la caja y en `/pared`); al cargar no;
  - el punto de **«conectada»** late despacio mientras lo está (`.chip.conexion`);
  - al **marcar una tarea hecha**, la casilla se rellena y dibuja la marca y, cuando la tarea se
    va de la lista, su tarjeta se pliega y las de debajo suben (`transicion-tarea.tsx`: solo
    tras pulsar la casilla, nunca en el refresco en vivo ni al irse a otra página);
  - el **panel derecho** sale por su borde al cerrarse («Cerrar», el velo o Escape): con
    JavaScript, `SalidaPanel` (`panel-derecho-cliente.tsx`) anima la salida y solo después
    navega, así que no depende de lo que tarde la página sin panel; sin él, se cierra de golpe;
  - al **pasar de pestaña** (las de `CabeceraSeccion` y sus flechas, con
    `transitionTypes={[TIPO_PESTANA]}`, `transiciones-vista.ts`), la página se funde con la
    siguiente. Es una transición de vista (`<ViewTransition>` de React): solo donde el
    navegador la tiene y con JavaScript; si no, el cambio es de golpe y todo funciona igual.
    El resto de la pantalla no se funde. Si la pestaña tarda más que el esqueleto (150 ms),
    no hay fundido: la página vieja ya se ha ocultado tras el esqueleto y React cancela la
    transición, así que la nueva llega de golpe en su sitio;
  - el **esqueleto** de una página que tarda tiene la forma de lo que llega (título,
    pestañas, tarjetas con sus teselas de medida) y entra apagándose.

  Nada atenúa texto de forma permanente (lo comprueba `accesibilidad.test.ts`) y con
  «reducir movimiento» en el sistema no se ve ninguna, tampoco las transiciones de vista
  (`tests/movimiento.test.ts` mira las hojas; `tests/e2e/movimiento.e2e.ts`, un Chromium de
  verdad con y sin la preferencia). La regresión visual corre con movimiento reducido y
  animaciones apagadas, así que no depende de ellas.
- **Las fases como un flujo** (`src/lib/flujo.ts`, `flujo-receta.tsx`). Una receta es un
  flujo: sus fases, cada una con lo que dura y su perfil, y las transiciones entre ellas.
  **`/flujo?vista=receta`** («Por receta» en la pestaña «Flujo de fases» de Cultivos; la vista por
  defecto es el tablero, abajo) dibuja un carril por receta y coloca cada
  cultivo en curso en la fase en la que está (la última fase de su receta cuya hora ya
  llegó, según sus programaciones), con su vuelta («2.ª vuelta») y, si la fase no tiene fin,
  hasta cuándo («hasta la cosecha»); los que no siguen ninguna receta van aparte, y las
  recetas sin cultivos, plegadas en «Otras recetas». **El dibujo es el grafo**
  (`src/lib/grafo-receta.ts`, sin base de datos): `colocarGrafo` pone cada fase en un nivel
  (columna) y una fila; las transiciones que vuelven atrás se detectan con un recorrido en
  profundidad desde la primera fase y, sin ellas, el nivel es el camino más largo hasta cada
  fase. Las flechas son un SVG propio (`flechas-flujo.tsx`) que mide las fases en el
  navegador y las traza con `trazarArista`, con la condición escrita («14 días», «al
  cosechar», «Terminar ya: a mano»): las de vuelta, arco discontinuo por encima con ↺; las
  que se saltan un nivel, punteado por debajo. En pantallas estrechas va de arriba abajo, una
  fase por fila, y los arcos rodean por la derecha (`--orientacion` en `componentes/flujo.css`). Sin
  JavaScript no hay flechas: una receta lineal pone «→» entre fases y una con ramas dice sus
  salidas en lista en cada fase (que con dibujo quedan para los lectores de pantalla).
  **Cambiar de fase es mover el cultivo a otra**: arrastrándolo (pide confirmación) o, sin
  ratón, con los botones de las salidas «a mano» de su fase que lleva cada tarjeta
  («Terminar ya», o «Pasar a «X»» si la rama no tiene nombre) y con «Pasar a la fase…» en la
  pestaña Fases de su página, que dibuja también su receta con la fase actual resaltada y un
  botón por cada salida que no va por días. Al arrastrar se destacan, con borde y el texto
  «sigue la receta», las fases a las que la suya tiene transición (`data-destinos` de la
  tarjeta); soltar en otra sigue permitido, pero la confirmación avisa de que se salta el
  flujo de la receta. `cambiarFase` cancela sus cambios de fase pendientes y programa los de
  la receta desde esa fase: la primera para ya (el planificador aplica su perfil en la
  siguiente vuelta si el cultivo manda en su caja; si no, solo se anota) y las siguientes a
  las 9:00 del día que toque contando desde hoy. Vale hacia delante y hacia atrás, y a una
  fase de otra receta: entonces el cultivo pasa a seguir esa receta.
- **Tablero de cultivos por fase** (`src/lib/tablero-fases.ts`, `tablero-fases.tsx`,
  `pasar-a-fase.tsx`): la vista por defecto de `/flujo`. Una columna por clase de fase
  (`receta_fases.clase`, nunca por el nombre) con una tarjeta por cultivo en curso: el dibujo de
  su especie, su caja, su día, su fase con su avance y su receta. Los **títulos** salen del
  vocabulario de los cultivos que hay (`vocabularioComun(…).fases`): con solo setas, «Incubación»,
  «Fructificación», «Reposo» y «Cosechado»; con solo plantas, «Germinación», «Vegetativo»,
  «Producción» y «Terminado»; con tipos mezclados, un solo juego de columnas con los nombres
  genéricos («Arranque», «Crecimiento», «Producción»…) y su explicación debajo, en vez de unas
  columnas por tipo, que serían hasta veinte. Salen las habituales de esos tipos
  (`CLASES_HABITUALES`) y las que use la receta de algún cultivo. Los que no están en ninguna fase de receta (sin
  receta, o aún sin empezar la suya) van aparte, en «Sin fase». **Cambiar de columna es
  `cambiarFase`**, lo mismo que arrastrar en el flujo: cada tarjeta trae en
  `data-destinos-columna` a qué fase de su receta va en cada columna (`elegirDestino`: la que
  sigue el flujo desde la suya, si no la primera por delante, si no la primera), y una columna
  sin fase de su receta no lo admite y lo dice al arrastrar. Sin ratón, el «Pasar a…» de la
  tarjeta (un plegable con las fases de su receta, o las de todas si no tiene) pide la misma
  confirmación (`confirmacionCambioFase`, en `arrastrar-fases.tsx`) y cuenta el resultado en la
  misma región viva; sin JavaScript envía `destino` («<receta>#<fase>») a la acción
  `cambiarDeFase`, que lo acepta igual que la receta y la fase por separado. Lo comprueban
  `tests/flujo.test.ts` (las mismas programaciones por los dos caminos) y
  `tests/e2e/tablero-fases.e2e.ts` (arrastrando, con el teclado y sin JavaScript, en Chromium).
  **Convive como pestaña, no sustituye a «En curso»**: «En curso» es el día a día de cada
  cultivo (clima de su caja, tareas, cosechas, oleadas) y el tablero solo dice en qué fase está
  cada uno y deja moverlo; mirar la fase es lo de menos cada día y moverla, lo de vez en cuando,
  y «En curso» ya enseña la fase y su avance en cada fila.
  **Con muchos cultivos**, cada columna (y «Sin fase») enseña hasta 8 tarjetas (`TOPE_COLUMNA`) y
  «Ver N más», que la despliega entera (`?completa=<columna>`, repetible); la cuenta de la cabecera
  es siempre la de todas. Las dos vistas de `/flujo` se filtran por caja, zona y texto (ver
  «Zonas», el filtro común).
- **Cabecera del Resumen de un cultivo** (`FocoCultivo`, `src/app/componentes/foco-cultivo.tsx`):
  lo primero que se ve. La ilustración de su especie, la especie y dónde está, la fase en la
  que va con un anillo de avance («día 3 de 7»; con «~» si la duración es orientativa porque
  la fase sale por un hito o a mano), **lo siguiente**: el próximo cambio de fase programado,
  la salida que espera («Pasa a Reposo al anotar una cosecha») o, sin ninguno, su próxima
  tarea; y su **foto de portada** (la elegida en Fotos o, si no se eligió ninguna, la
  primera de la anotación más reciente que lleva alguna), enlazada a la pestaña Fotos. Sin
  fotos, un enlace para anotar una. El mismo avance
  (`ProgresoFase`, en barra) va bajo la fase en las listas de cultivos.
- **«Cómo va»** (`#estado`, en el Resumen de un cultivo, tras su cabecera y sus tres números): lo inmediato para
  evaluarlo. A un lado, el clima de su caja ahora (las tres medidas frente a su consigna con
  la minigráfica de 24 h y cada salida con su frase), con sus alertas y avisos; al otro, su
  fase con el avance y la siguiente, cuánto de las últimas 24 h ha estado cada medida en
  consigna (en las cajas por las que pasó) y las tres últimas anotaciones.
- **La ficha, detrás de lo que cambia cada día** (`#ficha`, `SeccionFicha` en
  `src/app/cultivos/[id]/secciones/resumen.tsx`). El Resumen abre con el aviso de
  contaminación de los hermanos si lo hay, el enlace al informe en un cultivo cerrado, la
  cabecera y los tres números (día, cosechado y eficiencia); siguen «Cómo va», «Tareas» y «Horas fuera de
  rango» (si su especie dice sus rangos), y solo entonces la ficha: «Insumos y coste» con las notas (`#coste`; solo «Notas» si no gastó
  nada) y «Origen y linaje» (`#linaje`, con la etiqueta, «Empezar uno que salga de este» y la
  comparación con sus hermanos). Cada bloque es un `Plegable` con su resumen en el título
  («Insumos y coste · 1,95 · 13,00 por kg · con notas»; «Origen y linaje · lote externo, 1
  hermano», `resumenLinaje` en `src/lib/genealogia.ts`): con sitio se ve abierto y con su
  título de siempre, y en pantallas estrechas, cerrado (`plegable-estrecho`, como los grupos de
  «Rendimiento»). Todo sigue en el HTML; sin JavaScript se abre con un toque, y un enlace a
  `#coste` o a `#linaje` abre el suyo (`AbrirPlegada`). En las vistas, la ficha se oculta con
  su propia clave (`seccion:cultivo/resumen/ficha`), aparte de la del resumen. Lo comprueba
  `tests/e2e/resumen-cultivo.e2e.ts` (a 390 px, «Cómo va» empieza antes de los 900 px).
- **Cultivos en la barra lateral.** Con menos de cinco cultivos en curso, cada uno tiene su
  entrada bajo «Cultivos», con sus siglas, y sus páginas la marcan (`CULTIVOS_EN_LA_BARRA`).
- **Un cultivo, en seis subsecciones con pestañas** (`src/lib/secciones-cultivo.ts` y
  `src/app/cultivos/[id]/cultivo.tsx`, con el mismo patrón que la estación: la página es el
  índice y cada sección está en `src/app/cultivos/[id]/secciones/`, un archivo por
  subsección): Resumen
  (`/cultivos/<id>`: su cabecera, cómo va, sus tareas, su ficha y su caja), Diario (`/diario`), Fotos
  (`/fotos`: la galería, la comparación, la portada y «Hacer una foto»), Fases
  (`/fases`: los cambios de fase programados), Rendimiento y clima (`/rendimiento`: su
  línea de vida, lo cosechado por oleada, sus medidas y el clima por fases) y Ajustes (`/ajustes`:
  caja y traslado, cerrar, editar y borrar). Todas llevan la misma cabecera con el nombre,
  «Anotar» y las mismas pestañas; cada una solo calcula lo suyo (el clima, solo en la suya). Un enlace antiguo con ancla a la primera
  (`/cultivos/<id>#diario`) se redirige en el navegador a su subpágina.
- **Borrar un cultivo** (`#borrar`, en Ajustes): para limpiar un cultivo de
  prueba o dado de alta por error. Pide confirmar en dos pasos y se lleva su diario, sus
  fotos, sus cambios de fase programados y sus estancias (`eliminarCultivo`); las lecturas
  son de la caja y no se tocan. Si mandaba en su caja, hereda el más antiguo de los que
  quedan. Deja un evento en la estación. Para uno que simplemente ha terminado está «Cerrar».
- **Probar fuera de servicio.** Con un firmware que anuncia `prueba_fuera_de_servicio`
  (0.17.0), la prueba del menú de cada salida funciona también con la caja fuera de servicio,
  que es cuando se comprueba el cableado: enciende solo esa salida y la caja sigue fuera de
  servicio. Con un firmware anterior los botones siguen desactivados y lo dicen.
- **Memoria NVS de la placa.** Con la capacidad `nvs` (0.22.0), un `500 error_interno` por no
  poder guardar trae `{"campo": "nvs", "motivo": "ESP_…"}` y el cliente lo añade al mensaje de
  cualquier escritura (`mensajeConNvs`, `src/lib/api-estacion/nvs.ts`): «(memoria de la placa:
  ESP_FAIL — la flash no aceptó la escritura; suele ser la alimentación)». La ficha de la placa
  («Placa y composición») enseña las entradas usadas y libres y el último error con su código
  traducido y hace cuánto.
- **Caídas de la WiFi y fallos por tipo.** Con la capacidad `diagnostico_red` (0.26.0),
  `GET /api/placa` trae las caídas de la WiFi desde el arranque de la placa, los fallos de cada
  sensor por tipo y las veces que liberó el bus I²C. «Chip, red y diagnóstico» los enseña tras
  su diagnóstico en dos filas, «Caídas de la WiFi» y «Fallos de los sensores», sin lo
  que vale cero y con qué revisar según el tipo de
  fallo que haya habido (sin respuesta: cable suelto o alimentación; CRC: ruido o cable largo):
  es lo que dice si un hueco en el histórico fue de la red o de la placa. Los textos están en
  `src/lib/api-estacion/diagnostico-red.ts`. Con un firmware anterior el bloque no sale.
- **Nombre de la estación: el de la web y el de la red.** Una estación tiene dos nombres
  (`estaciones.nombre` y `nombre_red`, migración 22). El **de la red** es el de la placa: el
  de su `/api/info`, con el que se anuncia (`setops-<nombre>.local`), solo letras minúsculas,
  cifras y guiones; se cambia con `PUT /api/nombre` si el firmware lo admite. El **de la
  web** es el que se ve en todas las páginas y es libre: hasta 60 caracteres con mayúsculas,
  espacios, acentos o símbolos («Caja 1 · Gírgola»). Se pone en «Nombre», en la configuración
  de la estación, sin tocar la placa (`ponerNombreWeb`); mientras no se ponga, es el de la
  placa y lo sigue si cambia, y una vez puesto ya no lo pisa (`nombre_propio`). Vacío, vuelve
  al de la placa. La API de lectura da los dos (`nombre` y `nombre_red`).
- **Cultivos** (`/cultivos`, enlace en la cabecera): cada cultivo es un lote en una
  estación (nombre, especie, sustrato y su peso, inicio, cierre y notas) con un
  **diario** de notas, cambios de fase, cosechas (con su peso, lo contado o las dos cosas), incidencias y medidas, en las
  tablas `cultivos` y `anotaciones` (`src/lib/cultivos.ts`).
  **Tipo de cultivo** (`src/lib/tipo-cultivo.ts`, migración 52): cada cultivo y cada receta es
  `seta`, `planta`, `brotes` (brotes y microverdes), `propagacion` (esquejes y plantel) o
  `coleccion` (plantas que se mantienen años: orquídeas, carnívoras, helechos, terrarios);
  todo lo anterior a la migración queda como `seta`. Ese módulo es el único sitio que dice
  cómo se llama cada tipo (`NOMBRES_TIPO`), qué **vocabulario** lleva (`VOCABULARIO`: una seta
  da «oleadas» sobre un «sustrato» con su «inóculo»; una planta y unos brotes, «cortes» sobre
  un «medio de cultivo» desde «semilla»; la propagación, «tandas» desde una «planta madre»; y también
  cómo se llama en cada uno cada clase de fase, `fases`, qué orígenes ofrece y con qué textos, qué
  se cuenta de él, en qué unidad se propone contar la cosecha y en qué clases de fase necesita luz,
  `clasesConLuz`) y
  qué **módulos** le aplican (`MODULOS_TIPO`, `aplicaModulo`): la actividad del micelio y la
  eficiencia biológica son solo de las setas. Las pantallas no escriben esas palabras a mano:
  se las piden al módulo (la página del cultivo y su resumen, el rendimiento, la comparación,
  el inicio, el tablero de rendimiento, el informe, el resumen de la mañana, el glosario y las
  ayudas), y lo que no aplica a un tipo no se pinta: ni la tarjeta, ni la columna, ni un «sin
  datos». Donde se mezclan tipos (una tabla con setas y plantas) vale `vocabularioComun`, y
  la columna de eficiencia sale solo si alguno de los cultivos la tiene. El tipo se elige al
  empezar el cultivo, antes de la especie (asistente `/cultivos/nuevo` y formulario corto), y
  se corrige en «Ajustes» de su ficha; va como chip junto al nombre en listas y tarjetas
  (`ChipTipo`, `src/app/componentes/chip-tipo.tsx`), pero **solo cuando hay algún cultivo que
  no es una seta** (`hayVariosTipos`): con solo setas la web se ve igual que antes de que
  hubiera tipos. La columna no lleva `CHECK`: el valor se valida en el código
  (`leerTipoCultivo`), y uno desconocido se lee como `seta`.
  **Colección: sin cosecha ni final.** El tipo `coleccion` es el único con el módulo `cosecha`
  apagado (`seCosecha(tipo)`), y de ahí sale todo: no se le pueden apuntar cosechas (`anotar` las
  rechaza), sus totales y su rendimiento son cero aunque quedaran cosechas de antes de corregirle
  el tipo, y ninguna pantalla le pinta cosecha, tandas, eficiencia, coste por kilo ni «próxima
  cosecha» (resumen, diario, «Evolución y clima» en vez de «Rendimiento y clima», informe, lista y
  tarjetas, inicio, `/rapido`, `/informes`, comparación, calendario y CSV; en `/rendimiento` no
  sale). Sus fases se llaman adaptación, crecimiento, floración y reposo (las mismas clases de
  `src/lib/clase-fase.ts`, con sus palabras: `opcionesClase`), y su receta suele acabar en una
  fase sin días, que dura hasta que se cambie a mano o se cierre el cultivo; las de varios años
  con vueltas (floración → reposo → crecimiento) son transiciones como las de cualquier receta.
  Se cierra con otros motivos (`src/lib/cierre-cultivo.ts`: sale de la caja, regalada o vendida,
  muerta…), que reutilizan los valores de siempre de `cultivos.cierre_motivo`. **Hechos de la
  planta** (`src/lib/hechos-planta.ts`): floración, trasplante y poda se anotan desde «Anotar»
  como una nota con su etiqueta («floración»…), así que se filtran en el diario, marcan las
  gráficas, pueden ser el hito de una transición («Al anotar: una nota con esa palabra») y
  tienen carril propio en la línea de vida («Floración y cuidados») y entrada en el informe; no
  hay tipo de anotación nuevo ni migración. **Dividir la planta** (botón en «Origen y linaje»,
  panel `?panel=dividir`, `dividirCultivo`): crea, todo o nada, un cultivo hijo del mismo tipo,
  especie y medio en la caja elegida, con la madre como origen (`origen_relacion = 'division'`),
  y lo apunta en el diario de la madre; el hijo empieza sin receta y sale en el linaje de los dos.
  **Varios cultivos por caja.** Una estación admite varios cultivos en curso a la vez (dos
  bloques de micelio en la misma caja, p. ej.), hasta sus **plazas**: 2 al darla de alta,
  de 1 a 8, y se cambian en su «Configuración» («Plazas», `estaciones.plazas`). Como
  comparten el aire, solo uno **manda en las consignas** (`cultivos.manda`, como mucho uno
  por caja): sus cambios de fase programados aplican su perfil a la caja; los de los demás,
  al llegar su hora, solo anotan la fase en su diario y quedan como «aplicada» con el
  detalle «Solo anotada». Manda el primero que entra en la caja; se cambia con «Hacer que
  mande este cultivo» en la sección «Caja» del otro, y si el que manda se cierra o se
  traslada, hereda el más antiguo de los que quedan. El panel de la caja lista todos, y la
  portada y la API de lectura ponen primero al que manda.
  **Compañeros de caja** (`src/lib/companeros.ts`, puro; `src/lib/companeros-caja.ts` lee la base).
  Con los rangos de cada especie («Rango ideal y límite crítico») en la fase en curso de cada
  cultivo, se cruza variable a variable: si los ideales coinciden, «Conviven»; si solo coinciden los
  límites críticos, «Conviven forzando» esa variable; si ni eso, «No conviven», con las cifras y de
  quién es cada una. El VPD se comprueba con las parejas de temperatura y humedad que quedan, y la
  noche va aparte si alguna especie tiene su temperatura de noche. Si a una especie le faltan rangos
  se dice cuál y qué falta, y no se afirma que convivan. Sale en el asistente («Dónde» y resumen), en
  el mensaje del alta rápida y del traslado, en los Ajustes del cultivo y en la sección «Cultivo» de
  la caja; nada de eso impide elegirla. Un cultivo que pasa su fase fuera de la caja no cuenta.
  «Ver consignas propuestas» abre `/perfiles?panel=nuevo-perfil&convivencia=<caja>` con un perfil
  nuevo **relleno y sin guardar** (`proponerConsignas`): parte del perfil del que manda (o de las
  consignas de la caja), lleva la consigna ± banda dentro del cruce y pasa la misma validación que
  cualquier perfil. Ver o guardar la propuesta no cambia ninguna caja: se aplica a mano, como todos.
  Y si un cambio programado del que manda va a dejar a otro fuera de su límite crítico, se avisa
  desde 5 días antes (`DIAS_AVISO_COMPANERO`) en «Qué toca ahora» y en el calendario. Tests en
  `tests/companeros.test.ts` y `tests/e2e/companeros.e2e.ts`.
  **¿Puede esta caja con esta especie?** (`src/lib/encaje.ts`, puro; `src/lib/encaje-cajas.ts` lee la
  base). Con las horas resumidas (`lecturas_hora`) de los últimos 30 días y del mismo mes de hasta tres
  años atrás, da un veredicto por variable frente al rango ideal y al crítico de cada fase, con su motivo:
  - «llega»: ha estado dentro el 80 % del tiempo o más, y dentro del crítico el 95 %, en general o en las
    horas en que la consigna (o el máximo) caía en ese rango; «justo», si se le pedía y solo lo roza;
  - «no llega»: se le pidió al menos tres días y no pudo, o no puede por construcción: `FRIO_SUELO_C`, el
    tope de `RANGOS.humedad.objetivo_pct`, y sin aparato de frío no baja de la habitación (lo que midió los
    días que no tuvo que calentar o, sin haberlo visto, `TEMPERATURA_HABITACION_FRESCA_C`);
  - «no se sabe»: nunca se le ha pedido, menos de tres días de datos, o la caja no lleva el sensor. Para
    decir que no baja la humedad hace falta que sus consignas llevaran un máximo.

  No cuentan las horas en pausa o fuera de servicio ni, de cada variable, lo anterior a montar o quitar
  una salida que la mueve. Sale en «Dónde» del asistente, que ordena las cajas por lo bien que encajan, en
  su resumen y en la ficha de la especie («En tus cajas»); si no llega, dice qué ayudaría con enlace a la
  guía de construcción. Nunca impide elegir una caja. Son cuatro consultas para todas las cajas, y se
  recuerda hasta la hora siguiente. Tests en `tests/encaje.test.ts` y `tests/e2e/encaje.e2e.ts`.

  **Traslados.** Un cultivo en curso se puede pasar a otra caja con plazas libres (sección
  «Caja y traslado» de sus Ajustes, que dice si convive con los de cada caja; por ejemplo, si la suya se avería), ahora o con la
  hora real si se movió antes. La tabla `estancias` (migración 21) guarda en qué caja ha
  estado y cuándo; `cultivos.estacion_id` es la caja en la que está. El cultivo conserva su
  diario, sus cosechas y sus programaciones pendientes, que desde entonces miran a la caja
  nueva. Si allí va a mandar (la caja estaba vacía), el traslado **se lleva las consignas**
  de la caja de origen (humedad, CO₂, temperatura y renovación; nunca los tiempos máximos),
  salvo que se desmarque la casilla: se leen de la caja de origen o, si no responde, valen
  las últimas que leyó la web (`src/lib/traslado-consignas.ts`). Si no se pueden llevar, el
  traslado queda hecho igual y el mensaje dice que hay que ponerlas a mano. Si en el destino
  ya manda otro cultivo, sus consignas no se tocan. Su **clima** («Clima del cultivo» y la comparación) sale de las lecturas de cada
  caja mientras estuvo en ella (`estadisticasCultivo` en `src/lib/estadisticas.ts`): las
  de la caja de origen siguen contando hasta el traslado. En las medias diarias de la
  comparación, la hora en la que cae el traslado cuenta entera en la caja de la que sale.
  Las marcas de fase y cosecha de las gráficas se quedan en la caja en la que estaba. El
  traslado deja una nota en el diario y un evento en las dos cajas. Quitar una caja borra
  los cultivos que están en ella; los que solo pasaron por ella se conservan, pero pierden
  el clima de ese tiempo (la página de quitar lo avisa). La página de
  cada cultivo suma lo cosechado y, si se anotó el peso del sustrato, da la
  **eficiencia biológica** (gramos cosechados por cada 100 g de sustrato), que solo existe en
  setas. En los demás tipos da lo cosechado por día y, si se anotó el **número de plantas o de
  bandejas** (`cultivos.ejemplares`, opcional; no se pregunta en setas), por planta o bandeja.
  En brotes se puede anotar además la **semilla por bandeja**, en gramos (`cultivos.semilla_g`,
  migración 58): sale en la ficha y en el informe, y propone el gasto del insumo de semillas si
  solo hay uno que se pese.
  Una cosecha lleva su **peso**, una **cantidad** con su unidad (`unidades`, `manojos` o
  `bandejas`) o las dos cosas, y al menos una (`src/lib/cosecha.ts`, migración 57). Los gramos
  van siempre en `anotaciones.peso_g`; lo contado, en `cantidad` y `unidad`. Al sumar no se
  mezclan: «1,2 kg y 12 unidades». Las cosechas de antes sin peso se conservan como estaban.
  Cada cosecha lleva su número: su **oleada** en setas, su corte o su tanda en lo demás (`anotaciones.oleada`, migración 19; nula en las demás
  anotaciones). En el formulario, al elegir «Cosecha» sale el campo «Oleada» con la última
  apuntada (1 si es la primera) y la siguiente para empezar otra; no se puede saltar
  números. Sin JavaScript el campo no sale y la cosecha va a la última oleada. Las cosechas
  apuntadas antes de la migración se quedan **sin oleada** y no se reasignan solas.
  Una **medida** es lo que mide la planta o el bloque, no el aire (`src/lib/medidas-cultivo.ts`,
  migración 70): qué se mide (altura, número de hojas, diámetro, peso de la maceta o del bloque, u
  otra con nombre propio), cuánto, en qué unidad y, si se quiere, de qué ejemplar. Las fijas solo
  admiten sus unidades (`cm`, `mm` o `m` la altura; `cm` o `mm` el diámetro; `g` o `kg` el peso;
  ninguna las hojas) y se guarda lo escrito; al dibujar, lo que se convierte entre sí va a la unidad
  de la última. Es una anotación más: se corrige, se filtra, lleva fotos y va a la papelera.
  En «Rendimiento y clima», la sección **Medidas** (solo si hay alguna) dibuja una gráfica por
  medida (`GraficaMedida`), una línea por ejemplar sobre las fases del cultivo, y dice el ritmo desde
  la anterior y desde la primera, por día si es de 1 o más y si no por semana. Entre dos medidas a
  menos de 18 h no hay ritmo: sería casi todo error de medir. De ahí se va al explorador con ellas
  puestas y a compararlas con otros cultivos de la misma especie.
  Una anotación puede llevar hasta **cuatro fotos** (campo «Fotos» del formulario; JPEG, PNG
  o WebP). El navegador reduce cada una con un `<canvas>` a 1600 px de lado mayor y JPEG de
  calidad 0,8 antes de enviarla (`src/app/componentes/campo-fotos.tsx`), ya derecha según
  su EXIF y sin sus metadatos; sin JavaScript se envía el original tal cual. El servidor
  (`src/lib/fotos.ts`, desde la acción `anotarEnDiario`) reconoce el tipo por los primeros
  bytes del archivo, no por su nombre ni por el `Content-Type`
  (`src/lib/fotos-formato.ts`), y rechaza con un mensaje lo que no sea una de esas tres
  imágenes, una foto de más de **1,5 MB** y la quinta; si una no vale, tampoco se guarda la
  anotación. Al **editar** una anotación (también un cambio de fase) el mismo campo, «Añadir
  fotos», dice cuántas caben todavía (con cuatro no sale y lo dice); la acción
  `editarAnotacionDiario` las valida contando las que ya tiene y las guarda en la misma
  transacción que el cambio de texto (`editarAnotacionConFotos`): si una no vale, no cambia
  nada. Las que tenía se borran una a una, como siempre. Todo el envío tiene que caber en los 3 MB del cuerpo de una acción de servidor
  (`next.config.ts`): el campo avisa y no deja enviar si las fotos ya reducidas suman más de
  2,75 MB, pero sin JavaScript un envío mayor (un original de móvil suele serlo) acaba en
  un error 500 sin explicación, así que para subir fotos conviene tenerlo activado. Se
  guardan **dentro de SQLite** (tabla `fotos`, migración 20: tipo, bytes en un BLOB, ancho,
  alto y fecha) para que `GET /api/copia` siga siendo una copia completa en un solo archivo;
  a cambio **engordan `setops.db`** (hasta 1,5 MB cada una, unos 200 a 500 kB lo habitual
  tras reducirlas) y la copia temporal de `/api/copia`, que ocupa lo mismo que la base. Se
  borran con su anotación, y por ella con el cultivo y la estación (`ON DELETE CASCADE`).
  `GET /cultivos/fotos/<id>` sirve cada una con el tipo guardado, `X-Content-Type-Options:
  nosniff` y `Cache-Control: private, max-age=31536000, immutable` (un id no se reutiliza),
  y pide sesión como el resto (401 sin ella); nunca sale un SVG ni un HTML. En el diario,
  salen como miniaturas (la misma imagen, con `width` y `height` fijados,
  120 px de lado mayor y `loading="lazy"`) que enlazan a la foto entera, cada una con su
  «Borrar…» en dos pasos. No van en `anotaciones.csv`.
  **Miniaturas** (migración 33, `fotos.miniatura`): al elegir las fotos, el navegador hace
  además una de cada una (360 px de lado mayor, JPEG 0,7, 96 kB como mucho) y las manda en
  el campo oculto `miniaturas`, en el mismo orden. El servidor las valida igual que las
  fotos y solo las guarda si vienen tantas como fotos (`emparejarMiniaturas`); si alguna no
  vale, esa foto se queda sin miniatura. `GET /cultivos/fotos/<id>?miniatura=1` sirve la
  miniatura o, si no tiene (fotos de antes de la migración, o subidas sin JavaScript), la
  original. La galería y las listas del diario cargan siempre la de `?miniatura=1`, con
  carga diferida.
  **Etiquetas** (migración 33, tabla `anotacion_etiquetas`): una anotación lleva hasta 8
  etiquetas libres («primordios, contaminación, riego»; campo «Etiquetas» del formulario,
  separadas por comas, con autocompletado de las ya usadas en un `<datalist>`,
  `componentes/campo-etiquetas.tsx`). Se guardan en minúsculas, sin «#» y con 30
  caracteres como mucho (`src/lib/diario-filtro.ts`); salen como pastillas en el diario y
  cada una enlaza al diario filtrado por ella. Una etiqueta cumple la marca del hito de una
  transición de receta igual que si la dijera el texto (es el mismo campo, `hito_marca`).
  **Tamaños** (migración 46, tabla `fotos_tamanos`; `src/lib/fotos-tamanos.ts`): cada foto se
  sirve en la miniatura (360 px de lado mayor) y en un tamaño medio (960 px) con
  `GET /cultivos/fotos/<id>?tam=miniatura` o `?tam=media` (`?miniatura=1` sigue valiendo). Los
  genera el **servidor** con `sharp` (dependencia de la web, la misma biblioteca que usa
  Next.js) la primera vez que se piden, derechos según su EXIF y en JPEG, y los guarda para no
  repetirlo; se borran con la foto y la tabla se puede vaciar sin perder nada. La miniatura
  que manda el navegador al subirla se usa tal cual; una foto que ya es de ese tamaño se
  sirve original, y si `sharp` no carga en la máquina o una foto no se deja reducir, también
  (se ve igual, solo pesa más). La galería, la portada y el informe los piden con `srcset`
  (`srcsetFoto` en `src/lib/fotos-formato.ts`) y el navegador carga el que le basta.
  **Portada** (migración 46, `cultivos.foto_portada`; `portadaDeCultivo` y `elegirPortada` en
  `src/lib/fotos.ts`, acción `ponerPortada`): la foto que sale en la tarjeta del cultivo en el
  panel de inicio, en la cabecera de su Resumen y arriba de su informe. Sin elegir, es la más
  reciente; «Portada» en cualquier foto de la galería la fija (un formulario: funciona sin
  JavaScript) y «Volver a la más reciente» la quita. Si su anotación va a la papelera deja de
  contar (vuelve la más reciente) y, si se borra la foto, la columna vuelve a `NULL`.
  **Hacer una foto** (`componentes/foto-rapida.tsx`, arriba de la pestaña Fotos de un cultivo
  en curso): en el móvil abre la cámara trasera (`capture="environment"`) y, en cuanto se
  hace la foto, la reduce como el campo de fotos y la guarda sola en una nota «Foto» del
  diario (`anotarEnDiario`): un toque. Sin JavaScript es un campo de archivo y «Guardar la
  foto».
  **Cámara de la caja, fotos automáticas y timelapses** (migración 66): cada estación puede llevar una
  cámara (`estaciones.camara_url`), que es una dirección HTTP de la red que devuelve una foto; se
  conecta en Configuración › Cámara, con las instrucciones para montar una, y sale en «Ahora»
  (`componentes/vista-camara.tsx`: otra foto cada 5 s mientras la pestaña está a la vista). Al
  tocarla se amplía a toda resolución en un visor (`componentes/visor-imagen.tsx`, también para
  las fotos automáticas), sin salir de la página. «Hacer una foto ahora» (`componentes/foto-camara.tsx`,
  `src/lib/foto-camara.ts`; ahí y en la pestaña Fotos del cultivo) la guarda en el diario del
  cultivo como una nota «Foto de la cámara», reducida solo si pasa de 1,5 MB; no entra en el
  timelapse. El
  navegador no va nunca a la cámara: la pide la web (`src/lib/camara.ts`, `GET
  /estaciones/<id>/camara`), solo acepta imágenes y no sigue redirecciones. La dirección no sale en
  `Estacion`, solo `tiene_camara`. La captura automática (`src/lib/camara-horario.ts`: cada cuánto,
  primera hora y última) la hace `src/lib/capturas.ts` cada 20 s, con el cerrojo `camara`, solo con
  un cultivo en curso en la caja; si la cámara falla lo reintenta 10 minutos y el motivo sale en
  Configuración. **Luz para la foto** (migración 69; de fábrica, ninguna; `src/lib/foto-con-luz.ts`): con una
  luz de la caja elegida ahí, al hacer una foto para guardar (sola o con «Hacer una foto ahora», no en la
  vista) la web la enciende con `PUT /api/luces` y `duracion_s` de 30 s, espera 5 s a que la cámara ajuste
  la exposición, hace la foto y la devuelve a su horario; si la web se corta, vuelve sola. Una que ya está a
  mano no se toca, y las fotos de una misma caja van de una en una. Si falta la contraseña de actualización
  o la placa no contesta o la rechaza, la foto se hace sin luz y se apunta un solo evento `foto_sin_luz`
  hasta que vuelva a funcionar (`estaciones.camara_luz_fallo`); el encendido no deja evento. Tests en
  `tests/foto-con-luz.test.ts`. Las fotos y los vídeos van en **archivos** junto a la base,
  `<carpeta de la base>/camara/`, y no dentro de ella: la copia de la base no los lleva, así que
  copia también esa carpeta. Los archivos sin fila en la base se borran al cabo de una hora: si
  restauras una copia antigua, las fotos posteriores a ella se pierden. Con menos de 1 GB libre no se guardan más. Son de un cultivo las de
  cada caja mientras estuvo en ella (`estancias`; `src/lib/capturas-cultivo.ts`), y se borran con
  él. El timelapse (`src/lib/timelapse.ts`, tabla `timelapses`) se pide en Fotos › Timelapse, desde
  10 fotos, o se crea solo al cerrar el cultivo: `ffmpeg` hace un MP4 (H.264) en segundo plano, de
  uno en uno y con poca prioridad. La imagen Docker lleva `ffmpeg` (`docker/ffmpeg.sh`; unos 140 MB
  más); con Node hay que instalarlo. La demo no hace ni una cosa ni la otra. Tests en
  `tests/camara.test.ts`.
  **Galería** (pestaña Fotos, `/cultivos/<id>/fotos#galeria`;
  `galeriaDeCultivo` en `src/lib/diario.ts` y `componentes/galeria-diario.tsx`): todas las
  fotos del cultivo de la más antigua a la más reciente (por el momento de su anotación y,
  dentro de ella, por el orden en que se subieron), en tramos por fase (las fases del
  diario, como en «Clima del cultivo»), a buen tamaño (rejilla de 18rem o más por foto; una
  por fila en pantallas estrechas), cada una con su día de cultivo y su fecha. Al
  pulsar una se abre el **visor** a pantalla completa (un `<dialog>` modal, como el de
  confirmación): ← y → pasan de foto, Inicio y Fin van a la primera y la última, Escape
  cierra, en el móvil se pasa deslizando de lado, el foco entra en «Cerrar» y al salir
  vuelve a la miniatura de la última vista. El pie dice la fecha, el día, la fase, la
  anotación con sus etiquetas y el **clima de la caja** en ese momento (`climaEnMomento`:
  la lectura por minuto más cercana, a menos de 15 minutos, de la caja en la que estaba el
  cultivo; si ya se recortó, la media de esa hora). «Ver la evolución» abre el visor en la
  primera y pasa una cada 1,5 s hasta la última; con «reducir movimiento» no arranca sola.
  **Comparar**: el enlace «Comparar» de cada foto la elige (`?comparar=<id>`, y con la
  segunda `?comparar=<a>,<b>`) y arriba de la galería salen las dos, de la más antigua a la
  más reciente, lado a lado («Día 5 frente a día 12 · 7 días después») o, con JavaScript,
  con un deslizador que descubre la segunda sobre la primera. Sin JavaScript cada
  miniatura enlaza a la original y comparar funciona igual.
  **Buscar en el diario**: la pestaña Diario tiene un formulario GET (tipo, texto, desde y
  hasta, etiqueta y «solo con fotos»; `componentes/filtro-diario.tsx`) que deja el filtro
  en la URL (`?tipo=incidencia&q=moho&desde=2026-01-01&fotos=1&etiqueta=riego`); lo resuelve
  el servidor (`buscarAnotaciones`): el texto se busca sin mayúsculas ni tildes en la
  anotación y en sus etiquetas, y las fechas son días de calendario de `SETOPS_TZ` con los
  dos extremos incluidos. Con filtro salen todas las que lo cumplen (hasta 200, de la más
  reciente a la más antigua). **`/cultivos/diario`** es lo mismo para
  todos los cultivos, en curso o cerrados, con el cultivo como filtro más («todas las
  incidencias de este año»); sin filtro enseña las 50 últimas. Lo de la papelera no sale.
  `rendimiento(cultivoId)` (`src/lib/cultivos.ts`) da, por oleada, las cosechas, los gramos, lo contado por unidad,
  la eficiencia, la fecha de la primera y los días desde la primera de la anterior; y del
  cultivo, los días de calendario del inicio a la primera cosecha y desde el último cambio
  de fase anterior a ella, la media de días entre oleadas (sin contar «sin oleada») y los
  gramos por día de cultivo (del inicio al cierre o a hoy, como mínimo un día), y las plantas o
  bandejas entre las que repartirlo. La sección
  **Rendimiento** de la página del cultivo lo enseña como tabla y como un gráfico de barras
  SVG pequeño (`src/app/componentes/rendimiento-cultivo.tsx`), con su resumen en texto en
  el pie de la figura; si todo se contó y nada se pesó no hay barras, solo la tabla: unidades
  distintas no comparten eje. El panel de la
  estación muestra el cultivo en curso con sus días y un botón «Anotar», y las gráficas
  marcan con una línea vertical cada cambio de fase (▼) y cada cosecha (●), también
  listados en texto bajo cada gráfica. Al quitar una estación se borran sus cultivos.
  La sección **Clima del cultivo** de esa página es una tabla con una fila por **fase** y
  otra del total (`src/lib/estadisticas.ts`). Las fases son los tramos entre cambios de
  fase consecutivos del diario, del inicio al cierre (o a ahora): la primera se llama
  «Inicio» y las demás, con el nombre corto de la anotación que las abre
  (`partirTextoFase`, `src/lib/nombre-fase.ts`): de «Fructificación: Fructificación de gírgola
  (programado, sin cambiar las consignas: …)», que es lo que anota el planificador, solo
  «Fructificación»; el resto (el perfil y por qué no se tocaron las consignas) queda en el
  diario y, en la tabla, al pasar por encima. Un texto libre de más de 40 caracteres se
  recorta. Ese nombre corto es el de la fase en todas partes (tablas, línea de vida, listas,
  informe, marcas de las gráficas). Las columnas de cada magnitud llevan una raya y un fondo
  tenue de su color (`ColumnasClima`). Cada cifra sale de
  consultas agregadas sobre las lecturas por minuto del tramo `[desde, hasta)`:
  - **Media (mínimo–máximo)** de humedad, temperatura y CO₂: de los minutos con dato.
  - **En consigna**: porcentaje de los minutos con dato y con consigna guardada en que
    la humedad o la temperatura estaban dentro de objetivo ± banda (los bordes cuentan)
    y el CO₂ no pasaba de su máximo. Se compara con la consigna que lleva cada lectura,
    así que un cambio de consignas a mitad de fase se tiene en cuenta.
  - **VPD medio**: media del VPD de cada minuto (mismas fórmulas que
    `src/lib/psicrometria.ts`).
  - **Cobertura**: minutos con lectura guardada sobre los minutos del tramo (baja si la
    web estuvo apagada o la estación desconectada).
  - **Actuadores**: horas encendido (suma de las fracciones por minuto, entre 60) y, entre
    paréntesis, el porcentaje de los minutos con dato de ese actuador. Solo salen los que
    tienen algún dato en el cultivo.
  - **Desconexiones, reinicios y fallos de sensor**: eventos `desconexion`, `reinicio` y
    `fallo_sensor_inicio` del tramo.

  Si la retención (`SETOPS_RETENCION_DIAS`) ya borró las lecturas por minuto del
  principio del tramo, esa parte se saca de `lecturas_hora`: medias, extremos, cobertura
  y horas de actuador siguen saliendo (cada hora resumida cuenta entera en la fase en la
  que empieza, y el VPD se aproxima con la media de temperatura y humedad de la hora),
  pero el **tiempo en consigna** de esa fila se da como «no disponible», porque el
  resumen por hora no guarda si cada minuto estaba dentro. El resultado se guarda en
  memoria por cultivo y minuto, y se recalcula antes si cambian sus fechas o sus fases.
  **Horas fuera de rango** (`src/lib/estres-cultivo.ts`; `#estres` en el Resumen, el informe y las
  filas «fuera del crítico» y «fuera del ideal» de la comparación): si la especie del cultivo dice
  sus rangos, cuánto tiempo estuvo cada medida por debajo y por encima del ideal y, aparte, del
  crítico, y lo **acumulado** (lo que se alejó por las horas que duró: 2 h a 3 °C de más son
  6 °C·h; en humedad, puntos·h). Sigue sus estancias y compara cada fase con la suya de la especie
  tal como dice la ficha hoy; el tiempo fuera de la caja o en fases que no casan se dice aparte.
  - Los **huecos** son «Sin datos», nunca tiempo dentro.
  - **Episodios**: ratos seguidos fuera (una vuelta de hasta 10 min no los parte) del crítico, desde
    5 min, o del ideal por el lado sin crítico, desde 30 min; los peores primero. Cada uno dice qué
    pasaba en la caja durante ese rato o hasta una hora antes (corte, sensor caído, sin agua,
    actuador sin efecto, pausa, fuera de servicio, reinicio, tiempo máximo, web parada o hueco de
    datos) y enlaza a su gráfica. Que coincidan no prueba la causa.
  - Donde la retención ya borró los minutos se usan los resúmenes por hora, y se dice que es
    aproximado: de cada hora solo hay media, mínimo y máximo.
  - La cuenta (`src/lib/tiempo-en-rango.ts`, pura) y su lectura de la base
    (`src/lib/tiempo-en-rango-datos.ts`, por semanas y con memoria de las que ya no cambian) no
    saben de cultivos: valen para cualquier caja, medida y rango.

  Tests en `tests/tiempo-en-rango.test.ts`, `tests/estres-cultivo.test.ts` y
  `tests/e2e/horas-fuera-de-rango.e2e.ts`.
- **Comparar cultivos** (`/cultivos/todos?ids=1,2,3#comparacion`, dentro de la pestaña
  «Todos» de Cultivos; `src/lib/comparar.ts`, `enlaceComparar`): de dos a cuatro cultivos,
  en curso o cerrados, lado a lado. En «Todos» cada cultivo lleva una casilla y debajo hay
  un botón **Comparar**: es un formulario `GET` corriente (las casillas se unen a él con el
  atributo `form`; el orden y los filtros de las tablas viajan en campos ocultos), así que
  funciona sin JavaScript y manda `ids` repetido (`?ids=1&ids=2`), que la página acepta
  igual que la lista separada por comas. La comparación se pinta en la misma página, arriba
  de las listas (`#comparacion`), con las casillas de lo comparado marcadas; con un solo id,
  más de cuatro, algo que no es un número o un cultivo que no existe, dice el problema y
  deja corregir lo marcado. Hasta diciembre de 2026 fue una pestaña aparte:
  `/cultivos/comparar` redirige (308, `destinoComparar`) a `/cultivos/todos` con los mismos
  `ids` y el ancla. La comparación tiene:
  - Una **tabla lado a lado**, una columna por cultivo: estación, especie, sustrato,
    duración en días, días hasta la primera cosecha, gramos cosechados, número de
    cosechas, eficiencia biológica, una fila por **oleada** (sus gramos y el día de cultivo
    de su primera cosecha; «—» si ese cultivo no la tiene), los días entre oleadas, el
    **coste** (insumos más energía estimada) y el **coste por kilo** («sin dato» sin
    cosechas pesadas o sin precios, «(incompleto)» con algún gasto sin precio), y el total de **Clima del cultivo** (medias y extremos,
    tiempo en consigna, VPD, cobertura, horas de cada actuador e incidencias), y su
    origen, linaje y lote de origen (ver «Trazabilidad», abajo).
  - Una **gráfica por magnitud** (humedad, temperatura y CO₂) con una línea por cultivo y
    el eje X en **días desde el inicio de cada cultivo** (el día del inicio es el 0, en
    días de calendario de `SETOPS_TZ`), para comparar cultivos de fechas distintas. Cada
    punto es la media del día, sacada de las horas cerradas de `lecturas_hora` (ponderadas
    por sus minutos con dato; la hora en curso aún no cuenta), así que sirve también para
    cultivos cuya lectura por minuto ya borró la retención. Un día sin datos corta la
    línea. Las líneas se distinguen por el trazo (continua, discontinua, punteada, de
    raya y punto) además del color, con una leyenda en texto; debajo, un resumen por
    cultivo y una tabla desplegable con la media de cada día.
  - **Medidas por día de cultivo** (`medidasComparadas`): una gráfica igual por cada cosa medida en
    al menos dos de ellos (altura, peso…), en una sola unidad y con la media de los ejemplares
    medidos ese día. Entre dos medidas la línea sigue: no se mide cada día.
  - Debajo de la tabla, **barras por oleada** (`BarrasOleadasComparar`): agrupadas por
    oleada, una barra por cultivo con su color y, en el borde, el trazo de su línea; con
    leyenda y resumen en texto, la tabla desplegable y el dibujo estrecho del móvil. No sale
    si ninguno tiene cosechas.

  Debajo del formulario de elegir, **Por linaje o lote de origen** da un enlace por cada
  linaje o lote con dos cultivos o más (los cuatro más recientes) y otro al tablero de
  rendimiento agrupado igual.
- **Tablero de rendimiento** (`/rendimiento`, «Rendimiento» en la barra lateral, grupo
  Cultivo; `src/lib/tablero-rendimiento.ts` y `src/app/componentes/tablero-rendimiento.tsx`):
  la vista de conjunto de todos los cultivos, para ver qué funciona mejor. Se filtra por
  fechas (entra un cultivo si estuvo en marcha algún día del rango), especie y caja desde la
  URL (`?desde=AAAA-MM-DD&hasta=…&especie=…&caja=<id>`, con un formulario `GET`), y lo que
  no vale se ignora con un aviso. La **caja** de un cultivo, en todo el tablero, es aquella
  en la que estaba en su primera cosecha (un cultivo trasladado cuenta donde fructificó);
  sin cosechas, aquella en la que está o se cerró. Tiene:
  - **Indicadores**: lo cosechado este mes y este año (gramos y, aparte, cada unidad), eficiencia biológica media de
    los cerrados, cultivos cerrados (y en curso) y días medios hasta la primera cosecha.
  - **Por grupos** (`?agrupar=especie|receta|caja|linaje|lote`; el linaje es el cultivo
    raíz de cada árbol, y el lote, el lote externo del que sale): tabla (la tabla
    reutilizable, que se ordena desde la URL con el prefijo `g-`) y una gráfica de barras
    por cifra: eficiencia biológica, gramos por oleada y número de oleadas (medias de los
    **cerrados**: los en curso aún no han dado todo), días hasta la primera cosecha (de todos
    los que ya la tienen), el porcentaje de cultivos con alguna incidencia, el de los cerrados
    con el motivo «contaminado» (`cierre_motivo`) y el **coste por kilo** medio de los cerrados
    con coste y cosechas pesadas. Ese coste es solo el de los insumos, con la cuenta de
    `src/lib/coste-cultivo.ts` y leídos de golpe para todos (`costesDeCultivos`, una consulta,
    no una por cultivo; lo comprueba un test): la energía estimada obligaría a recorrer la
    actividad cultivo a cultivo, así que no entra, y la página lo dice; el resumen y el
    informe de un cultivo sí la suman con el precio del kWh puesto. Con menos de
    tres cultivos en la muestra de un grupo no se da media: se dice «2 cultivos: poco para
    comparar». Una gráfica sale solo si al menos dos grupos tienen esa cifra, y en ella van
    solo esos (los demás siguen en la tabla); si no sale ninguna, una frase dice cuándo
    saldrán. Una columna en la que ningún grupo tiene nada va con «—». La especie sale con su
    nombre común si es del catálogo, aunque el cultivo guarde el científico.
  - **Cultivo a cultivo**: cerrados y en curso en una tabla (prefijo `c-`) con lo cosechado,
    la eficiencia, las oleadas, los gramos por oleada, los días hasta la primera cosecha,
    las incidencias, el coste de los insumos por kilo y el motivo del cierre, y su descarga
    en CSV.
  - **Curvas de cosecha acumulada**: gramos acumulados frente a días desde el inicio, una
    línea en escalera por cultivo (las de los 12 más recientes con cosechas pesadas),
    distintas por trazo y color y numeradas al final, con su tabla.
  - **Cosechas en el tiempo**: gramos por semana (de lunes a domingo) o por mes
    (`?periodo=semana|mes`; sin él, por semanas si entre la primera y la última cosecha
    hay hasta 120 días, y por meses con más de 78 semanas), apiladas por especie: las tres
    o cuatro que más han dado con su color y las demás juntas.
  - **Clima y rendimiento**: para los cerrados con peso de sustrato, la eficiencia frente al
    porcentaje del tiempo en consigna de humedad, temperatura y CO₂ durante la
    **fructificación** (las fases de clase «producción» de su receta, `clasesPorNombre`; si no
    hay, o el cultivo no tiene receta o se borró, desde la fase de
    la primera cosecha hasta el cierre; sin cambios de fase, todo el cultivo). Es una nube
    de puntos descriptiva: no se ajusta ninguna recta ni se calcula significación, y la
    página lo dice.
  - **Próxima oleada**: para cada cultivo en curso con alguna oleada numerada, un rango de
    fechas desde la primera cosecha de su última oleada más el intervalo entre oleadas más
    corto y el más largo vistos en ese cultivo y en los cerrados de su misma especie (sin
    filtrar), con lo típico (la mediana) y de dónde sale cada intervalo. Dice si aún no
    toca, si ya puede llegar o si ya pasó el rango. Sin ningún intervalo, no se estima.
- **Trazabilidad: origen, linaje y etiquetas con QR** (`src/lib/genealogia.ts`,
  `src/lib/etiquetas.ts`, `src/lib/qr.ts`; migración 32):
  - **Origen.** Al empezar un cultivo o en «Editar» se dice de dónde sale, si se quiere:
    de **otro cultivo** (inoculado con él o una división suya en setas; semilla, esqueje,
    trasplante o división en lo demás, según el tipo) o de un **lote externo**
    descrito a mano (proveedor, referencia y fecha). Se guarda en `cultivos`
    (`origen_cultivo_id`, `origen_relacion`, `lote_*`). No se admiten ciclos: un cultivo no
    puede salir de sí mismo ni de uno que sale de él. Si se borra un cultivo (o la caja con
    los suyos), sus hijos pasan a colgar de su origen (el abuelo o su lote) y se apunta en
    su diario. «Empezar uno que salga de este» abre el alta con el origen ya puesto
    (`/cultivos?origen=<id>`).
  - **Linaje.** La ficha del cultivo (`#linaje`, en su Resumen) enseña la ascendencia y la
    descendencia como un árbol pequeño con enlaces. Si el cultivo tiene apuntada una contaminación (una
    incidencia o una anotación que la nombra: moho, trichoderma, bacterias…), avisa de sus
    **hermanos** en curso (mismo cultivo o mismo lote de origen) y ofrece crearles la tarea
    «Revisar si hay contaminación» (sin repetirla a quien ya la tiene pendiente).
  - **Etiquetas imprimibles.** Cada cultivo (`/cultivos/<id>/etiqueta`) y cada estación
    (`/estaciones/<id>/etiqueta`) tienen la suya: nombre, especie, fecha de inicio, origen y
    un QR a su página; `/cultivos/etiquetas` (enlazada desde la lista y la subnavegación)
    junta en una hoja las que se marquen. Formatos (`?formato=`): adhesivas A4 de 70 × 37
    mm (3 × 8), 105 × 57 mm (2 × 5) y 105 × 74 mm (2 × 4), y `recortable` (90 × 60 mm en
    papel normal, con líneas de corte), más `?copias=`. Al imprimir sale solo la hoja, en
    A4 sin márgenes y en blanco y negro en los dos temas.
  - **QR.** Lo genera la propia web (`src/lib/qr.ts`, ISO/IEC 18004: modo byte, corrección
    M, versiones 1 a 10, las ocho máscaras con su penalización), sin servicios externos ni
    dependencias; se dibuja como un SVG. Apunta a la dirección con la que se está viendo la
    web, o a la que se fije en `/sistema#etiquetas` (`ajustes_web`, clave
    `etiquetas_direccion`), útil si se entra por `localhost` pero el móvil llega por la IP.
    El QR de un cultivo abre `/cultivos/<id>?desde=qr`, que pone delante tres botones:
    **Anotar**, **Hacer una foto** (abre el selector de fotos, que en el móvil ofrece la
    cámara) y **Apuntar una cosecha**.
- **Cambios de fase programados** (en la página de cada cultivo en curso): se elige un
  perfil y una fecha y hora, que se interpreta en la zona de `SETOPS_TZ` (p. ej. pasar de
  incubación a fructificación a los 14 días). Se guardan en la tabla `programaciones`
  (`src/lib/programaciones.ts`) y los aplica un planificador que arranca con el servidor
  junto al recolector y revisa cada minuto las vencidas: manda el perfil con
  `PUT /api/consignas` (humedad, CO₂, temperatura y renovación; nunca los tiempos
  máximos), con su horario de luz si lo lleva, apunta un cambio de fase en el diario y un evento en la estación. Si la
  estación no responde, lo reintenta en cada vuelta durante 24 h desde la hora
  programada y después la marca como fallida (con evento). Una programación pendiente
  se puede cancelar (sin preguntar: sale de la lista, va a la papelera y se puede deshacer;
  ver «Papelera»); si el cultivo se cierra antes, se cancela sola y queda en la lista como
  cancelada. **Necesita la web
  encendida**: si está apagada a la hora programada, la caja sigue sola con las
  consignas que tenía (el control vive en el ESP32). Al volver a arrancar, lo vencido
  hace menos de 24 h se aplica y lo más antiguo queda como fallido, sin aplicarse tarde.
  Para desactivar el planificador: `SETOPS_PLANIFICADOR=no`.
- **Ciclo día y noche de consignas** (`src/lib/ciclo.ts`): si el perfil que aplica un cambio
  de fase tiene la variante de noche activada, el planificador pone a cada hora la que toca en
  la caja cuyo cultivo manda. Funciona por estado, no por evento: en cada vuelta calcula qué
  tramo debería estar en vigor (con los límites reales de ese día, así que el día del cambio
  de hora la noche dura una hora más o menos) y, si la caja no lo tiene apuntado como aplicado
  en la tabla `ciclos`, lee sus consignas y, si no son esas, las pone. Así se recupera solo
  tras reiniciar la web o con la caja sin responder un rato, y no repite escrituras. Cada
  cambio de tramo deja un evento (`ciclo_tramo`) en la estación, uno por cambio. Cómo convive
  con lo demás:
  - un cambio de fase aplica el perfil nuevo con la variante del tramo en que cae (a media
    noche, la de noche);
  - si alguien cambia las consignas a mano durante un tramo, el ciclo no las pisa hasta el
    siguiente cambio de tramo (evento `ciclo_manual`); el panel lo dice, con la hora a la que
    vuelve y el botón «Volver al ciclo ya»;
  - con la caja en pausa de mantenimiento o fuera de servicio no se escribe; al volver, la
    vuelta siguiente pone lo que toque;
  - en una caja con varios cultivos solo cuenta el que manda; si deja de mandar, se cierra o
    se traslada, el ciclo de esa caja se para (evento `ciclo_parado`) y la caja se queda con
    las consignas que tenía; en la caja de destino de un traslado no hay ciclo hasta que se
    aplique allí un cambio de fase;
  - si la estación no admite las consignas de un tramo (p. ej. una renovación más larga que
    el máximo del ventilador de esa caja), se avisa una vez (`ciclo_fallido`) y se intenta en
    el tramo siguiente.

  El panel de la caja y «Cómo va» del cultivo dicen qué tramo está en vigor («Noche, hasta
  las 8:00») y enseñan los dos juegos de consignas. Las gráficas dibujan la franja de
  consigna en escalones (cada punto vale para todo su cubo) y el tiempo «en consigna» usa la
  que estaba vigente en cada minuto, que el recolector guarda con cada lectura.

  **Quién lleva el horario.** Con una estación que anuncia la capacidad `ciclo` (firmware
  0.27.0) lo lleva la placa: la web no le escribe consignas en cada tramo, sino que mantiene
  sus consignas de día (`/api/consignas`) y su grupo `ciclo` de `/api/funciones` (horas y
  consignas de noche, con los tiempos máximos y las ráfagas de las de día) iguales a los del
  perfil, y la placa cambia sola con su hora de pared, también con la web parada (sin hora,
  regula con las de día). Las reglas de arriba no cambian: lo que se lee y se cambia desde la
  web son las consignas del tramo en vigor (`ClienteEstacion.consignas()` y
  `cambiarConsignas()`; los tiempos máximos y las ráfagas van a los dos tramos), un cambio a
  mano se respeta hasta el siguiente tramo, y cuando el ciclo se para, o el perfil pierde su
  variante de noche, la web deja en `/api/consignas` las que estaban en vigor y apaga el ciclo
  de la placa (si no responde, lo reintenta cada minuto). Un cambio de fase deja en la placa
  las consignas de día del perfil nuevo y su ciclo, o el ciclo apagado si no tiene variante de
  noche. El panel dice «El horario del ciclo lo lleva la placa». **Límite conocido**, solo
  con un firmware anterior: el horario vive en la web, no en la placa. Si la web está parada,
  la caja se queda con las últimas consignas que recibió, sean las de día o las de noche; lo
  dicen el formulario del perfil y el panel. Al actualizar el firmware de una caja con ciclo,
  la web le pasa el horario en la vuelta siguiente; si se vuelve a un firmware anterior a
  media noche, la web lo toma por un cambio a mano y retoma el ciclo en el tramo siguiente.
  **Más de dos tramos al día** (`src/lib/tramos.ts`). Un perfil propio puede llevar, además del
  día y la noche, hasta 4 tramos de más, cada uno con su hora de inicio y sus consignas (plegable
  «Más tramos al día» del formulario; columna `perfiles.noche_tramos`, migración 81). Cada tramo
  dura 30 min como poco y rige desde su hora hasta que empieza el siguiente. Se llaman `dia`,
  `noche` o `t<minuto>` (`t690` es el que empieza a las 11:30; la migración 82 deja apuntarlo en
  `ciclos.tramo`). Los lleva la placa con la capacidad `tramos` (firmware 0.52.0, `ciclo.tramos`
  de `/api/funciones`); lo que se lee y se cambia desde la web siguen siendo las consignas del
  tramo en vigor, y las franjas de las gráficas, las alertas de consigna, el tiempo en consigna,
  el VPD y la aclimatación (que parte de las del tramo que toque) salen de él. **Una caja sin esa
  capacidad** (firmware anterior, o sin ciclo en la placa) recibe solo el día y la noche del
  perfil (`perfilParaCaja()` en `src/lib/ciclo.ts`), y lo dicen el panel de la caja, «Cómo va»
  del cultivo y el formulario de sus consignas: «Esta caja solo distingue día y noche…». Lo que
  es de la especie (su ideal de noche, el estrés, el encaje, los compañeros de caja) y la luz
  diaria siguen contando día y noche. El día se dibuja con `TramosDia`
  (`componentes/tramos-dia.tsx`, hoja `componentes/tramos-dia.css`): una barra de 24 h con una
  franja por tramo y, debajo, la lista con sus horas, que es la que se lee en un móvil. Un perfil
  sin tramos de más se guarda, se aplica y se ve igual que antes; el paquete de perfiles solo
  pasa a la versión 7 si alguno los lleva.
- **Aclimatación: pasar de un perfil a otro poco a poco** (`src/lib/aclimatacion.ts`, con los
  escalones en `src/lib/aclimatacion-pasos.ts`): un esqueje enraizado, una planta in vitro o una
  plántula necesitan bajar la humedad y subir la luz a lo largo de días, no de golpe. Una fase de
  receta puede llevar «Aclimatar en N días» (0 de fábrica, 21 como mucho), y al programar un perfil
  a mano en un cultivo está «Aplicar poco a poco, en N días». De fábrica hay un paso al día; se
  puede elegir uno cada 12, 8, 6 o 4 horas. No es una rampa continua ni hay lógica en la placa: la
  web le escribe las consignas de cada paso, que son consignas como otras cualesquiera.
  - **Qué cambia por pasos**: la humedad (objetivo, banda y máxima), la temperatura (objetivo,
    banda y máxima), el CO₂ máximo y el brillo que lleve el perfil: el de la luz común (capacidad
    `luz_regulable`) y el de cada tipo de luz (en una caja con luces con tipo y `luz_por_canal`),
    de día y de noche. El paso `k` de `n` pone el origen más `k/n` del camino: el primero ya se
    mueve y el último es el perfil entero. **Qué cambia al empezar**: la renovación, el horario de
    luz, el umbral de riego y todo lo que es sí o no (si un lazo regula, si hay máximo, si una luz
    enciende). Un lazo que no regulaba no tiene de dónde partir y va con los valores nuevos.
  - **De dónde parte**: del perfil que el último cambio de fase puso en esa caja (también su noche
    y sus brillos); si no se sabe, de las consignas y los brillos que tiene la caja en ese momento;
    y si ya se estaba aclimatando, del paso por el que iba.
  - **Cada paso se valida entero** con las reglas de las consignas de esa caja, redondeado al paso
    de cada campo, antes de escribirlo. Si no las cumple no se escribe: se avisa
    (`aclimatacion_fallida`) y la caja sigue con el paso anterior hasta el siguiente.
  - **Por estado, no por evento**, como el ciclo día y noche: cada vuelta del planificador calcula
    qué paso toca ahora y, si no es el apuntado en la tabla `aclimataciones`, lo pone. Tras una
    parada de la web se pone directamente el paso de ese día, y el evento dice cuántos no se
    llegaron a poner. **Con la web parada la caja sigue regulando, segura, con el último paso que
    recibió**: lo que no hace es avanzar.
  - **Un cambio a mano** no se pisa hasta el paso siguiente (con el horario de día y noche en la
    web, hasta el siguiente tramo o paso), y se avisa (`aclimatacion_manual`); el panel tiene
    «Volver a la aclimatación ya». En pausa de mantenimiento o fuera de servicio no se escribe.
  - **Saltar al final y parar**: el bloque «Aclimatando: día 3 de 7» del panel de la caja y de
    «Cómo va» del cultivo enseña las consignas de hoy y las del final, cuándo es el paso siguiente,
    y los botones «Saltar al final» (pone ya el perfil entero) y «Parar aquí» (la caja se queda con
    lo que tiene; se le quita también el ciclo día y noche de la web, que la llevaría al final).
  - **Con variante de noche**, cada paso tiene sus consignas de día y de noche y mientras dura la
    aclimatación es ella, y no el ciclo, quien pone cada tramo (o los dos en la placa, con la
    capacidad `ciclo`); al acabar sigue el ciclo con el perfil entero. Si el cultivo deja de mandar,
    se cierra o se traslada, o se borra el perfil, se para sola (`aclimatacion_parada`).
  - **Sin cultivo ni perfil**: «Cambiar consignas» de una estación tiene también «Aplicar poco a
    poco, en N días» (`aplicarPocoAPoco`, en `src/lib/acciones-caja.ts`). Va de las consignas que
    tiene la caja a las del formulario: el primer paso se pone al aplicar y los demás los lleva el
    planificador, con las mismas reglas. Antes de escribir nada se comprueban el final y todos los
    pasos. La renovación, los tiempos máximos, las ráfagas, el CO₂ mínimo y el VPD objetivo cambian al empezar, y si
    se cargó un perfil, también su horario de luz y su riego; el brillo de sus luces va por pasos.
    El destino se guarda en la propia aclimatación (`destino`, con `cultivo_id` a `NULL`), así que
    borrar o editar el perfil cargado no la cambia. No depende de ningún cultivo; un cambio de fase
    la cierra. En una caja que alterna día y noche no se ofrece, y se para si empieza a hacerlo.
  - Un evento por paso (`aclimatacion_paso`), el calendario marca sus días y el cambio de fase
    programado dice que va poco a poco. Viaja en el archivo de receta (`aclimatar_dias`,
    `aclimatar_cada_h`).
- **Especies y recetas** (`/recetas`, pestaña «Especies y recetas» de Cultivos; una receta
  nueva se crea en el panel derecho, `?panel=nueva-receta`). Desde diciembre de 2026 el
  catálogo de especies y las recetas son una sola página: arriba, el buscador por nombre
  común o científico (`?q=`) y el filtro por tipo (`?tipo=`), un formulario GET que va sin JavaScript
  (`filtrarEspecies`, `src/lib/especies.ts`), y «Tus recetas», con un enlace a cada propia; después, las
  especies en tarjetas agrupadas por tipo, con su dibujo, su dificultad y cuántas recetas tienen. Cada una es una sección plegada
  (`SeccionPlegable`, id `<clave>`) con su ficha (`recetas/ficha-especie.tsx`) y debajo sus
  recetas, las que guardan esa especie (`recetas.especie`; `recetasPorEspecie` y
  `especieDeReceta`, en `src/lib/especies.ts`: el mismo criterio con el que el asistente de
  alta recomienda recetas). La especie de una receta se elige en su editor o en su formulario
  (campo «Especie») y ya no depende de sus perfiles; tiene que ser del mismo tipo de cultivo. Cada receta lleva «Empezar un cultivo»
  (el asistente, `/cultivos/nuevo?especie=…&receta=…`) y «Crear una receta a partir de esta»
  (la duplica como propia), «Descargar» y, en las propias, «Borrar…» en su menú «⋯»; las propias van las
  primeras de su especie, con la insignia «Propia». La cabecera lleva «Importar una receta» (más abajo,
  «Exportar e importar»). De entrada no hay ninguna abierta: solo se pinta así la que se edita o la
  de la receta que se edita o previsualiza; un enlace a una especie o a
  una receta de dentro la abre (`AbrirPlegada`). Las que no tienen especie van al
  final, en «Recetas sin especie» (`#propias`), y la explicación de cómo funciona una receta
  y el aviso general de valores de partida, plegados al pie. `/especies` redirige (308) a
  `/recetas`, y el navegador conserva el ancla: `/especies#girgola` acaba en la gírgola.
  **Recetas**: una receta es una
  lista ordenada de fases, cada una con un nombre, un perfil y una duración de 1 a 120
  días (la última puede no tenerla: dura hasta el cierre). Hay una predefinida por
  especie de serie (en `src/lib/recetas.ts`) y las propias se crean,
  editan y borran en esa página (tablas `recetas` y `receta_fases`, hasta 6 fases); una
  receta con un perfil que no existe o una duración fuera de rango se rechaza con un
  mensaje. Al empezar un cultivo se puede elegir una: el alta deja una programación por
  fase, la primera para ese momento y las siguientes a las 09:00 (hora de `SETOPS_TZ`)
  del día que resulta de sumar las duraciones al día de inicio. Si el inicio es anterior
  a hoy, se programa para ya la fase que toca y las que ya habrían terminado se saltan.
  El alta no habla con la estación: las aplica y reintenta el planificador, como
  cualquier cambio de fase programado, sin tocar los tiempos máximos; se pueden cancelar
  una a una y cerrar el cultivo cancela las pendientes. La página del cultivo muestra el
  nombre de la receta y una línea de tiempo en texto («Incubación, día 6 de 14.
  Siguiente: Fructificación, el…»), y propone la fecha de la siguiente fase en el
  formulario de programar.
  **Clase de cada fase** (`src/lib/clase-fase.ts`, `receta_fases.clase`, migración 56): qué papel
  tiene la fase, se llame como se llame: `arranque` (incubación, germinación, enraizado),
  `crecimiento` (vegetativo), `produccion` (fructificación, floración, cosecha), `reposo` o
  `final`. Se elige en el editor visual y en el formulario; sin elegirla, `proponerClase` la pone
  por el sitio y el tipo de la receta: la primera, arranque; las demás, producción en setas,
  crecimiento en propagación y, en plantas y brotes, crecimiento salvo la última. De ella salen la
  columna del tablero, la cuenta de la próxima cosecha en el inicio y el tramo de fructificación
  de `/rendimiento`. **El nombre de una fase no decide nada**: solo se interpretó en la migración y
  se interpreta al importar un archivo antiguo (`deducirClaseAntigua`; `tests/clase-fase.test.ts`
  comprueba que las dos reglas coinciden). Un cultivo sin receta no tiene clase de fase.
  **Exportar e importar** (`src/lib/recetas-archivo.ts`): «Descargar» de cada receta,
  predefinida o propia, es `GET /recetas/<id>/receta.json` con el id con guion
  (`/recetas/propia-3/receta.json`, `/recetas/predefinida-girgola/receta.json`), con sesión como
  los CSV y como adjunto `setops-receta-<nombre>.json`. Lleva `formato: "setops-receta"`,
  `version: 5` (la 5 añade `fuera` en las fases y la condición `fecha` con su `fecha: {dia, mes}` en las
  transiciones; las anteriores se siguen leyendo), nombre, descripción, `tipo` (el tipo de cultivo; la versión 1 no lo llevaba y
  se sigue leyendo, como `seta`; desde la 2, sin `tipo` también es `seta`, y un tipo que no
  existe es un error), la `clase` de cada fase (desde la 3; en las versiones 1 y 2, o si falta, se
  deduce por el nombre, y una que no existe es un error), `especie` (por nombre; al importar se busca aquí
  una de ese nombre y tipo, de serie o propia, y si no está la receta entra sin especie y el
  mensaje lo dice),
  las fases con sus tareas, su perfil, el nombre de este (`perfil_nombre`) y su horario de luz
  (`luz`, desde la 4, como en el paquete de perfiles: al importar no cambia ningún perfil, pero si
  el de aquí tiene otro horario el mensaje lo dice), las transiciones y el
  consumo habitual de insumos por nombre y unidad (`insumos`), no por id. «Importar una receta»
  (panel derecho, `?panel=importar-receta`; acción `importar`, con sesión y rechazada en la demo)
  sube ese archivo: más de 64 KB, un JSON roto, otro formato u otra versión dan un error y no se
  guarda nada; después se copian solo los campos conocidos, con su tipo, y la receta pasa por
  `guardarReceta` (`validarReceta` y `validarTransiciones`), como una escrita a mano. Se guarda
  siempre como propia, y si el nombre está cogido (también el de una predefinida), con
  `nombreDeCopia`. Los perfiles predefinidos van por id; los propios, por nombre (sin distinguir
  mayúsculas): si aquí no hay uno que se llame igual, no se importa, se dice cuál falta y el
  error enlaza a importar antes el paquete de perfiles de la otra instalación
  (`/perfiles?panel=importar-perfiles`; ver «Página «Perfiles»»). Los
  insumos se enlazan por nombre y unidad con los del inventario en uso; los que no están quedan
  sin enlazar y el mensaje los nombra.
  **Crear receta de un cultivo** (`src/lib/receta-de-cultivo.ts`, `/cultivos/<id>/receta`): de un
  cultivo cerrado, o de uno en curso con más de una fase, una receta propia con lo que de verdad
  tuvo. Por cada fase (los tramos entre cambios de fase del diario, `fasesCultivo`) propone su
  duración real en días (la media, si pasó varias veces por ella; la vuelta en curso no cuenta) y
  las consignas de humedad, temperatura y CO₂ que más minutos estuvieron en vigor, leídas de las
  que guarda cada lectura (`hr_objetivo_pct`…), con la media medida al lado. Si lo medido se
  apartó (la media fuera de la banda, o el CO₂ medio por encima de su máximo) la persona elige
  cuál guarda; de fábrica, la consigna. Con lo medido, el objetivo pasa a ser esa media al paso
  del campo y el máximo de CO₂ sube al múltiplo de 50 ppm de encima (`valorDeMedida`). Lo que las
  lecturas no guardan (renovación, luz, riego, agua y la variante de noche) se copia del perfil
  que se aplicó en la fase (su programación) o del de la receta de origen; con noche activa,
  consigna y medida son las de las horas de día. Con menos de 12 h de lecturas, menos de un 50 %
  de cobertura o lecturas sin consignas (las recuperadas de la placa o ya resumidas por la
  retención), la fase lo dice. Si todas las fases son de la receta de origen, la nueva conserva su
  forma (las fases a las que aún no ha llegado, con su perfil tal cual, las ramas y las tareas que
  caben en la duración nueva); si no, es una lista con las fases que tuvo. Un cultivo con más de 6
  fases distintas no cabe en una receta, y se dice. Son dos pasos sin JavaScript: la propuesta es
  un formulario GET (`nombre`, `dias_<i>`, `v_<i>_<variable>=consigna|medido`) y
  `?paso=diferencias` enseña qué cambia y cuánto respecto a la receta de origen
  (`diferenciasConOrigen`) con el botón que guarda. La acción vuelve a calcular la propuesta y
  crea, todo o nada, un perfil propio por fase vivida («<receta> · <fase>») y la receta
  (`crearRecetaDeCultivo`): los nombres son nuevos, así que nunca escribe sobre una receta ni un
  perfil que ya existan, de serie o propios. La receta guardada se exporta como cualquier otra.
  Tests en `tests/receta-de-cultivo.test.ts`.
  **Ramas, bucles y condiciones de paso** (`src/lib/recetas.ts` y `src/lib/transiciones.ts`,
  tabla `receta_transiciones`, migración 31): una receta es un grafo; sus fases son los
  nodos y sus transiciones dicen cómo se sale de cada una: **por días** (al cumplir los de
  la fase de origen), **a mano** (el cultivo espera hasta que se pulsa) o **por hito** (al
  anotar en el diario una cosecha, una nota o una incidencia, y/o algo que contenga una
  marca como «primordios», sin distinguir mayúsculas ni tildes; vale que la diga el texto
  o que la lleve como **etiqueta** del diario). Una fase tiene hasta 4
  salidas, probadas por orden, y una puede volver a una fase anterior (oleadas) con un
  máximo de vueltas opcional: se sigue solo si la fase destino lleva menos vueltas que
  eso, y si no, la siguiente salida. Sin transiciones propias la receta es una lista
  (cada fase con duración pasa por días a la siguiente): así se convirtieron las que
  había, y se comportan igual. Como no se puede programar todo de antemano, al entrar en
  una fase se programa solo el **camino por días** que sale de ella (hasta una fase que
  espera un hito, a alguien o el cierre, o hasta volver a una que ya está en el camino), y
  el planificador, al llegar a un cambio de fase sin nada más pendiente, programa el
  siguiente tramo. Anotar el hito o pulsar la salida lleva el cultivo a la fase destino
  como un cambio a mano. Cada cambio de fase guarda su nodo y su vuelta
  (`programaciones.nodo`, `vuelta` y `receta`; los anteriores a la 31, en la primera
  vuelta y buscados por el nombre de la fase), y la segunda vez se ve como
  «Fructificación, 2.ª vuelta» en la tarjeta, el diario, el calendario, la línea de vida
  y los próximos pasos del panel. La predefinida «Gírgola por oleadas» es el ejemplo:
  fructificación → cosecha → una semana de reposo → otra fructificación, hasta tres, y
  la tercera cosecha (o «Terminar ya», a mano) lleva a «Bloque agotado».
  **Por fecha del año y fases fuera de la caja** (migración 72; `tests/fases-por-fecha.test.ts`): una
  salida **por fecha** (`condicion: "fecha"`, con `fecha: {dia, mes}`) pasa de fase al llegar ese día
  de cada año, a las 09:00 de la zona de la instalación (`proximaFecha`, con `instanteLocal`, así que
  el cambio de hora no la mueve; un 29 de febrero cae en 28 los años que no son bisiestos). Cuenta como
  automática igual que la de días: `salidaAutomatica` se queda con la que llegue antes, y un bucle con
  salidas por fecha da la vuelta cada año sin límite, porque el planificador programa el tramo siguiente
  al aplicar el último. Si la web estaba parada el día del cambio, al volver se aplica una sola vez (el
  cambio de fase es una programación con su hora, como las demás). Una fase puede marcarse **fuera de
  la caja** (`receta_fases.fuera`, `programaciones.fuera`): el cultivo sigue en curso, pero al llegar no
  se aplica ningún perfil; `sacarDeLaCaja` (`src/lib/cultivos.ts`) cierra su estancia, le quita el mando
  y apunta `cultivos.fuera_desde`, conservando su plaza, y `volverALaCaja` le abre una estancia nueva al
  entrar en la siguiente fase de dentro. Mientras está fuera no manda ni cuenta en el clima de la caja,
  y lo que vigile el clima por cultivo tiene que saltárselo (`fuera_desde IS NULL`). **Sacar la planta no
  apaga ni enciende nada**: si la caja se queda sin cultivos, sigue con las consignas que tenía y el
  aviso de la caja lo dice para que decida la persona; si queda otro, pasa a mandar. La web lo cuenta en
  la página del cultivo, las listas, el panel, el calendario, el iCal y la línea de vida («fuera de la
  caja hasta el 1 de marzo»), y crea sola las tareas «Sacar de la caja» y «Volver a meter en la caja»
  el día de cada cambio. **Empezar a mitad de temporada**: `faseQueToca` propone, por la fecha de
  inicio, la fase del ciclo anual en la que se estaría, y el resumen del asistente deja cambiarla.
  **Mover el calendario** (`desfasarReceta`, en `/recetas`): desplaza todas las fechas de una receta de
  1 a 11 meses (hemisferio sur, ciclo adelantado); reescribe las fechas, no guarda un desfase, y de una
  predefinida hace una copia propia. Los cambios ya programados en un cultivo no se tocan. Una salida
  por fecha no se adelanta con el botón de la salida: para eso está «Pasar a la fase…». **Editor visual** (`editor-receta.tsx`, operaciones en
  `src/lib/editor-receta.ts`): en cada receta propia, «Editar» abre la receta dibujada como
  en `/flujo`; al pulsar una fase se cambian su nombre, su clase, su perfil y su duración, se mueve,
  se quita o se le añade otra detrás, y se eligen sus salidas (a qué fase, cuándo: al cumplir
  sus días, a mano o al anotar algo; límite de vueltas, nombre de la rama y prioridad). Dos
  fases se unen arrastrando una sobre otra, con «Unir con otra fase» y pulsando la de destino,
  o con el desplegable «Nueva salida hacia», sin ratón. Mientras se edita dice lo que tiene
  mal (`problemasReceta`): como error, lo que no se guardaría (una fase a la que no se llega,
  una salida por días sin duración, un hito sin nada que anotar, una salida repetida o a sí
  misma, más de 4 salidas), y como aviso una fase con duración sin salida y un bucle sin
  forma de salir; cada fase afectada lo dice en el dibujo («Error: no se llega aquí»). Cada
  cambio se puede deshacer hasta guardar (`guardarDesdeEditor`, que recibe la receta en
  JSON). **Alternativa por formulario**, completa y sin JavaScript: «Editar con el
  formulario» trae las fases y una fila por transición (de qué fila sale, a cuál llega,
  cuándo, qué anotar, vueltas máximas y nombre de la rama); sin ninguna fila escrita, la
  receta es una lista. Las predefinidas no se editan: **«Crear una receta a partir de esta»** la copia
  como propia («Gírgola (copia)», con fases, tareas y ramas) y abre su editor
  (`?editar=<id>`). **Vista previa** (`previsualizar`, `vista-previa-receta.tsx`): cada
  receta, y el editor mientras se edita, enseña el calendario que saldría empezando el día
  elegido si todo fuera por días, y marca dónde espera a un hito o a una decisión (si esa
  fase tiene duración, sigue con fechas «hacia el…»). Cada fase puede llevar además sus **tareas plantilla**, que se
  crean solas al entrar el cultivo en ella (ver «Tareas»); en el formulario van plegadas
  dentro de cada fase, y en la ficha, bajo la fase. La receta se copia al cultivo al empezarlo (el nombre en
  `cultivos.receta` y cada fase en su programación): editarla o borrarla después no
  cambia los cultivos en marcha.
- **Catálogo de especies** (en «Especies y recetas», `/recetas`; antes `/especies`): una ficha por especie, con su
  nombre científico, el perfil de cada fase, su receta de partida, los días, temperaturas y
  humedad orientativos de cada fase, y notas (cómo se nota el CO₂ alto, la luz que pide y la
  dificultad). De serie hay nueve setas (gírgola, gírgola de verano, seta de cardo, gírgola
  rosa, gírgola amarilla, shiitake, melena de león, reishi y seta de chopo), cuatro de brotes
  (microgreens en general, rábano, guisante y girasol), cuatro plantas (lechuga, albahaca,
  cilantro y guindilla), dos de propagación (esquejes con cúpula y plantel de semillero) y ocho
  de clima delicado (ver «Especies de clima delicado», más abajo).
  Sus datos están en código, en `src/lib/especies.ts`; los de las setas, sacados de la bibliografía que
  citan los perfiles (Stamets, *Growing Gourmet and Medicinal Mushrooms*), y los demás, de
  las guías de «Fuentes de los valores de plantas»: son
  **valores de partida a ajustar**, y cada ficha lo dice. Las cajas, sin un aparato de frío,
  no enfrían, así que una especie que pide menos de 15 °C en alguna fase lleva el aviso
  «Solo en una habitación fresca o con un aparato de frío». No hay cifras de rendimiento. En el alta rápida de un
  cultivo, el campo «Especie» sigue siendo texto libre, pero sugiere las del catálogo del
  tipo elegido (`<datalist>`) y, al escribir una (por nombre común o científico, sin importar
  mayúsculas ni tildes), propone su receta, salvo que ya hayas elegido otra a mano.
  **Fuentes de los valores de plantas.** Los comentarios de `perfiles.ts` y `especies.ts` dicen
  con estas siglas de dónde sale cada rango; lo que no precisa ninguna guía va marcado como «criterio
  nuestro» o «sin fuente». Consultadas en diciembre de 2026; de las marcadas con * solo se leyó
  el extracto del buscador, no la página entera:

  | Sigla | Fuente |
  |---|---|
  | USU-M | Utah State University Extension, [*Grow Your Own Microgreens*](https://extension.usu.edu/yardandgarden/research/grow-your-own-microgreens.pdf): días tapados y de siega de cada semilla, remojo, peso, temperatura y luz |
  | UMD-M | University of Maryland Extension, [*Growing Microgreens and Baby Greens Indoors*](https://extension.umd.edu/resource/growing-microgreens-and-baby-greens-indoors) |
  | AB-M | Gobierno de Alberta, [*Commercial Microgreens*](https://www1.agric.gov.ab.ca/$Department/deptdocs.nsf/all/agdex15965) |
  | VT-M | Virginia Cooperative Extension, [SPES-756](https://www.pubs.ext.vt.edu/content/pubs_ext_vt_edu/en/SPES/spes-756.html) |
  | PSU-M, PSU-H* | Penn State Extension, [*Growing Microgreens*](https://extension.psu.edu/growing-microgreens) y [*Growing Herbs Indoors*](https://extension.psu.edu/growing-herbs-indoors) |
  | MSS-M* | Mississippi State University Extension, [P2857](https://extension.msstate.edu/sites/default/files/publications/P2857_WEBrev.pdf) |
  | UKY-L | University of Kentucky, [*Hydroponic Lettuce Production in Controlled Environments*, CCD-CP-63](https://ccd.uky.edu/sites/default/files/2026-02/ccd-cp-63_hydrolettuce-updated_accessible.pdf) |
  | OSU-H* | Oklahoma State University Extension, [*Electrical Conductivity and pH Guide for Hydroponics*, HLA-6722](https://extension.okstate.edu/fact-sheets/electrical-conductivity-and-ph-guide-for-hydroponics.html): pH y conductividad del agua de la lechuga, la albahaca y el pimiento |
  | CU-L*, RU-L* | Cornell CEA, [*Leafy Greens*](https://cea.cals.cornell.edu/files/2019/06/GPNOctober2016_LeafyGreens.pdf), y Rutgers, [*Environment Control*](https://horteng.envsci.rutgers.edu/fhenv.htm) |
  | SK-A* | Gobierno de Saskatchewan, [*Basil*](https://saskatchewan.ca/business/agriculture-natural-resources-and-industry/agribusiness-farmers-and-ranchers/crops-and-irrigation/field-crops/specialty-crops/herbs-and-spices/basil) |
  | GG-A | Greenhouse Grower, [*Managing Air Temperatures for Basil*](https://www.greenhousegrower.com/production/crop-inputs/managing-air-temperatures-for-basil-growth-and-development/) (ensayo de Iowa State) |
  | RU-A* | Rutgers, [*Controlling Basil Downy Mildew in the Greenhouse*](https://plant-pest-advisory.rutgers.edu/controlling-basil-downy-mildew-in-the-greenhouse/) |
  | JS-C*, OSU-C | Johnny's Selected Seeds, [*Cilantro: Key Growing Information*](https://www.johnnyseeds.com/growers-library/herbs/cilantro-coriander/cilantro-coriander-key-growing-information.html), y Oregon State University Extension, [*How to grow cilantro*](https://extension.oregonstate.edu/news/how-grow-cilantro-leaves-or-coriander-seeds) |
  | ISU-H*, IL-H* | Iowa State University Extension, [*Growing Herbs Indoors*](https://yardandgarden.extension.iastate.edu/how-to/growing-herbs-indoors), y University of Illinois Extension, [*Herbs all winter*](https://extension.illinois.edu/blogs/flowers-fruits-and-frass/2021-01-08-herbs-all-winter-grow-them-indoors) |
  | NMSU-H, NMSU-I | New Mexico State University, [Guide H-240](https://pubs.nmsu.edu/_h/H240/index.html) y [Chile Pepper Institute](https://cpi.nmsu.edu/chile-info/growing-chile-pages/growing-tips.html) |
  | AB-P*, HK-P* | Gobierno de Alberta, [*Production of Sweet Bell Peppers*](https://www.alberta.ca/production-of-sweet-bell-peppers), y AFCD de Hong Kong, [*Greenhouse News*](https://www.afcd.gov.hk/english/publications/publications_agr/files/greenhouse_news_aug02.pdf) |
  | OSU-G | Oregon State University Extension, [*Soil Temperature Conditions for Vegetable Seed Germination*](https://extension.oregonstate.edu/catalog/soil-temperature-conditions-vegetable-seed-germination) |
  | MSU-E* | Michigan State University Extension, [*Managing the Cuttings Environment*](https://www.canr.msu.edu/uploads/resources/pdfs/9_-_managing_the_cuttings_environment.pdf) y [*Improve Rooting*](https://www.canr.msu.edu/uploads/resources/pdfs/improve-rooting.pdf) |
  | WANG-S* | Wang y otros, 2020, [*AMB Express*](https://amb-express.springeropen.com/track/pdf/10.1186/s13568-020-0951-x): en gírgola el azul (430–470 nm) agranda el sombrero y el rojo (610–640 nm) lo frena un poco |
  | PD-S* | De Bonis y otros, 2025, [*Frontiers in Horticulture*](https://www.frontiersin.org/journals/horticulture/articles/10.3389/fhort.2025.1720226/full): más cosecha de setas con azul, rojo y azul o blanco que con rojo o a oscuras |
  | SHI-S* | Shiitake, costra parda y cosecha con luz azul: [PMC7100940](https://pmc.ncbi.nlm.nih.gov/articles/PMC7100940/), [PMC7267012](https://pmc.ncbi.nlm.nih.gov/articles/PMC7267012/) y [PMC11494199](https://pmc.ncbi.nlm.nih.gov/articles/PMC11494199/) |
  | MSU-L* | Knight y Runkle, Michigan State University, [*Light quality*](https://www.canr.msu.edu/floriculture/uploads/files/Light%20quality%20article,%20Knight%20and%20Runkle.pdf): el azul frena el estirado |
  | BSS-P*, WUR-P* | Pimiento: sin azul crece menos ([*Annals of Botany* 79:273](https://academic.oup.com/aob/article/79/3/273/2587590)) y con mucho azul frente al rojo cuaja menos ([Wageningen](https://edepot.wur.nl/662546)) |
  | PU-E | Purdue Extension, [HO-235](https://ag.purdue.edu/department/hla/extension/extension-publications-library/ext-pubs/ho-235-w.html) (flor de Pascua: de ahí solo salen las etapas) |
  | MT-E* | Montana State University Extension, [*Cloning at Home*](https://www.montana.edu/extension/lila_extn/winter2026/cloningathome.html) |
  | USU-S, CL-S | Utah State University Extension, [*Starting Vegetable Seeds Indoors*](https://extension.usu.edu/yardandgarden/research/starting-vegetable-seeds-indoors-seeding-culture-and-transplanting), y Clemson HGIC, [*Starting Seeds Indoors*](https://hgic.clemson.edu/factsheet/starting-seeds-indoors/) |
  | CU-S*, UMD-S* | Cornell Cooperative Extension, [*Indoor Vegetable Seed Starting*](https://blogs.cornell.edu/gblblog/files/2022/04/Factsheet-Indoor-Vegetable-Seed-Starting-2-pgs-2.pdf), y University of Maryland Extension, [*Care of Vegetable Seedlings*](https://extension.umd.edu/resource/care-vegetable-seedlings) |

  Sin fuente para el color de la luz en melena de león ni en el enraizado de esquejes: ahí es criterio nuestro.

  Estos perfiles no limitan el CO₂ y, salvo los esquejes bajo cúpula, no regulan la humedad: valen
  en una caja sin atomizadores ni sensor de CO₂. Llevan horario de luz y máximos que ventilan, así
  que piden un firmware con lazos apagables y máximos (0.33.0 o posterior): uno anterior rechaza
  sus consignas. Una especie propia que ya se llamaba como una de estas sigue siendo la que se
  encuentra por ese nombre, y se puede seguir editando.
  **Especies de clima delicado** (`ESPECIES_DELICADAS` en `src/lib/especies.ts`, `PERFILES_DELICADAS`
  en `src/lib/perfiles.ts` y sus recetas en `src/lib/recetas.ts`; la evaluación de qué puede y qué
  no puede la caja está en `docs/especies-delicadas.md`). Ocho, cada una con su ficha (ideal de día
  y de noche, humedad, luz diaria y lo que la daña), sus perfiles, su receta y sus tareas:

  | Especie | Tipo | Receta | Lo propio |
  |---|---|---|---|
  | Cordyceps (*C. militaris*) | seta | incubación a oscuras 10 días y fructificación | pide luz para fructificar (12 h) y no pasar de 24 °C; lleva su perfil de incubación, a 20 °C |
  | Orquídea mariposa (*Phalaenopsis*) | colección | crecimiento, inducción de la vara el 1 de octubre (35 días a 24/20 °C) y floración hasta el 1 de mayo | día y noche distintos; críticos de 10 y 35 °C (28 °C con la vara joven) |
  | *Masdevallia* | colección | una fase todo el año | noches de 14 °C: solo en una habitación fresca o con un aparato de frío |
  | *Nepenthes* de altura | colección | una fase todo el año | noches de 16 °C y más humedad de noche |
  | Culantrillo (*Adiantum*) | colección | una fase todo el año | humedad del 65 % y luz suave |
  | Venus atrapamoscas (*Dionaea muscipula*) | colección | crecimiento y, del 1 de noviembre al 1 de marzo, reposo **fuera de la caja** | la caja solo da la luz (14 h) y mide: ni temperatura ni humedad tienen cifra con fuente; el reposo, a 2–10 °C, no es una consigna (la caja no pide menos de 8 °C) |
  | Cactus de semilla | propagación | germinación tapada 21 días, destapado 5 y plántulas | 25 °C de día y 20 de noche, sin nebulizar |
  | Planta que sale de in vitro | propagación | tapada 10 días, destete 10 días y endurecida | baja la humedad del 94 al 69 % un paso al día (`aclimatar_dias`) y acaba por VPD (1,0 kPa) |

  Solo llevan cifras abiertas y comprobadas en su fuente; lo que ninguna dice se deja vacío en la
  ficha o va como «criterio nuestro» (las 12 h de luz donde la fuente no fija fotoperiodo, el brillo
  de cada color, los 3–7 días de destapado de los cactus), y el lazo sin cifra va apagado. No hay
  cifra con fuente para: la temperatura y la humedad de la *Dionaea* adulta, los límites críticos de
  las *Nepenthes*, la humedad del aire de los cactus, el CO₂ del Cordyceps, ni el pH o la
  conductividad del agua de ninguna. Ningún perfil enriquece con CO₂ ni lo regula. No vienen de
  serie, porque la evaluación dice que la caja no las mantiene: el enoki (pide 8–12 °C y poco CO₂ a
  la vez), los helechos membranosos y el pepino injertado; tampoco la ultra-altura de *Nepenthes*.
  La caja, por sí sola, calienta pero no enfría: la noche fresca de las orquídeas y las *Nepenthes*
  solo se cumple en una habitación que la dé o con un aparato de frío, que arranca al pasar de la
  temperatura máxima de la noche; «¿Puede esta caja con esta especie?» lo dice con lo que la caja
  ha conseguido. En una caja cuyo firmware no regula por VPD (anterior al 0.47.0) la planta
  endurecida se regula con su 69 % de humedad, y se avisa al aplicarlo; los perfiles con noche piden
  el ciclo de día y noche (0.27.0), y todos, lazos apagables y máximos (0.33.0), como los de plantas
  (`tests/especies-delicadas.test.ts`).
  **Fuentes de los valores de especies delicadas.** Las siglas de las fichas (campo «fuente» de cada
  fase) y de los comentarios de `perfiles.ts`. Todas abiertas y leídas en diciembre de 2026; las
  marcadas «aficionados» son la experiencia de cultivadores, no un ensayo:

  | Sigla | Fuente |
  |---|---|
  | AOS-P | American Orchid Society, [*Phalaenopsis Culture Sheet*](https://www.aos.org/orchids/culture-sheets/phalaenopsis.aspx): 24–29 °C de día, noches de más de 15,6, humedad del 50 al 80 % |
  | LRW-P | Lopez, Runkle, Wang, Blanchard y Hsu, 2007, [*Growing the Best Phalaenopsis, Part 3*](https://secure.aos.org/media/Content-Images/PDFs/GrowingtheBestPhalsPart_3.pdf), *Orchids* 76(3): daño por frío bajo 10 °C, inducción a menos de 26 °C durante 4–5 semanas, 28 °C o más malogran la vara joven, luz de 200–300 µmol |
  | AOS-L | Erik Runkle, 2008, [*Principles of Light*](https://aos.org/principles-of-light), *Orchids* 77(5): al menos 6 h de oscuridad |
  | TL-D | Torres y Lopez, 2010, [*Measuring Daily Light Integral in a Greenhouse*, HO-238-W](https://www.extension.purdue.edu/extmedia/ho/ho-238-w.pdf), Purdue Extension: luz diaria de *Phalaenopsis* y de los helechos (*Adiantum*), de 4 a 10 mol·m⁻²·día⁻¹ |
  | AOS-M | American Orchid Society, [hoja de cultivo de *Masdevallia*](https://ucanr.edu/media/253604) (alojada en UC ANR): noches de 13–15,5 °C, días de 18–24, no pasar de 26,5, humedad del 60 al 80 % |
  | JL-M | John J. Leathers, 2007, [*Masdevallia coccinea*](https://secure.aos.org/media/Content-Images/PDFs/Masd_coccinea.pdf), *Orchids*: sin reposo, no sobrevive a una helada (aficionados) |
  | ICPS-D | International Carnivorous Plant Society, [*Grow Dionaea muscipula*](https://species.carnivorousplants.org/Grow/Dionaea.php): 15 000–25 000 lux 14 h, agua de menos de 90 ppm, en interior el reposo no es imprescindible |
  | NCSU-D | NC State Extension, Plant Toolbox, [*Dionaea muscipula*](https://plants.ces.ncsu.edu/plants/dionaea-muscipula/) |
  | NCCE-D | N.C. Cooperative Extension, New Hanover County, 2026, [*Venus Flytrap Dormancy*](https://newhanover.ces.ncsu.edu/news/venus-flytrap-dormancy): reposo de al menos 10 semanas a 2–10 °C, de tres a cinco meses en la naturaleza |
  | NYBG-D | New York Botanical Garden, [*Do you have advice on growing and caring for a Venus flytrap?*](https://libanswers.nybg.org/faq/222875): ventana fría, a unos 10 °C y con luz |
  | NCSU-N | NC State Extension, Plant Toolbox, [*Nepenthes*](https://plants.ces.ncsu.edu/plants/nepenthes-spp/): 24–29 °C de día y noches de unos 16–17 |
  | RICE-N | Barry Rice, 2018, [*The Carnivorous Plant FAQ: Nepenthes*](http://www.sarracenia.com/faq/faq5428.html): noches unos 10 °C más frescas, humedad del 60 % o más (web personal de un autor reconocido) |
  | NECPS-N | Dave Schloat, New England Carnivorous Plant Society, [*Basic Cultivation of Highland Nepenthes*](https://www.necps.org/caresheets/highland-nepenthes): más humedad de noche que de día (aficionados) |
  | NCSU-A | NC State Extension, Plant Toolbox, [*Adiantum tenerum*](https://plants.ces.ncsu.edu/plants/adiantum-tenerum/): 15,5–24 °C, humedad del 50 al 70 % |
  | NYBG-A | New York Botanical Garden, [*Maidenhair fern (Adiantum ssp.)*](https://libguides.nybg.org/maidenhair): no menos de 10 °C, más del 60 % de humedad |
  | RHS-A | Royal Horticultural Society, [*Adiantum raddianum*](https://www.rhs.org.uk/plants/20650/adiantum-raddianum/details): poco riego en invierno |
  | UA-C | J. Kelly, 2009, [*How to Propagate Agaves and Cacti from Cuttings and Seed*, AZ1483](https://www.extension.arizona.edu/sites/default/files/2024-08/az1483.pdf), University of Arizona: noches de 18–21 °C, nacen en dos o tres semanas bajo plástico, que se quita a los pocos días |
  | BAR-C | Barrios y otros, 2020, [*Seed traits and germination in the Cactaceae family*](https://scielo.org.mx/j/bs/a/f6JCXXqcPVT9zBbYVnndKZF/?lang=en), *Botanical Sciences* 98(3): óptimo de germinación de 20 a 30 °C |
  | CU-D | Cornell University, [*Damping-off Disease*](https://greenhouse.cornell.edu/pests-diseases/disease-factsheets/damping-off-disease): el hongo del semillero |
  | DAV-V | Davarzani y otros, 2026, [*Enhancing Acclimatization of Micropropagated Pistachio…*](https://www.mdpi.com/2223-7747/15/3/460), *Plants* 15(3):460: 25 °C, diez días tapadas, y de 0,2 a 1,0 kPa (del 94 al 69 %) en otros diez |
  | ZD-V | Zein El Din y otros, 2020, [*Plants* 9(11):1440](https://pmc.ncbi.nlm.nih.gov/articles/PMC7693573): bajar la humedad y subir la luz gradualmente |
  | JS-V | Jácome Sarchi y otros, 2026, [*Acclimatization of In Vitro Potato Plantlets*](https://www.mdpi.com/2311-7524/12/5/597), *Horticulturae* 12(5):597: más del 95 % de humedad en el frasco |
  | PARK-C | H. J. Park, 2025, [*Influence of Culture Conditions on Bioactive Compounds in Cordyceps militaris*](https://pmc.ncbi.nlm.nih.gov/articles/PMC12523487), *Foods* 14(19):3408: micelio a oscuras a 19–21 °C; fructifica a 16–23 °C, con 70–95 % de humedad y 500–1000 lux 8–12 h; se frena a 27,5 °C |
  | CHAO-C | Chao y otros, 2019, [*Enhanced Production of Fruiting Body… of Cordyceps militaris with LED Light*](https://jast.modares.ac.ir/article_16278_a3c1e64ad2997b7947556ba8806f6e56.pdf), *J. Agr. Sci. Tech.* 21(2): 7–10 días a oscuras a 20 °C, primordios a los 5–7 de darles luz, maduran en 32–40 |
  | SUNG-C | Sung y otros, 2006, [*Mycobiology* 34(3):131](https://pmc.ncbi.nlm.nih.gov/articles/PMC3769561): 20 °C y 70–90 % de humedad |
  | SHAO-C | Shao y otros, 2026, [*J. Fungi* 12(2):118](https://www.mdpi.com/2309-608X/12/2/118): a 25 °C, un 10,6 % menos de cosecha |

  De `docs/especies-delicadas.md` no se han usado dos cifras que no se pudieron comprobar: el 80,9 %
  de germinación de cactus a 20–30 °C que atribuye a Barrios (no aparece en el texto leído) y lo de
  Rojas-Aréchiga y Vázquez-Yanes, que no se abrió.
  **Especies propias** (`src/lib/especies-propias.ts`, tablas `especies` y `especie_fases`): con
  la misma forma que las de serie (`Especie`) y juntas en el catálogo (`catalogoEspecies`), de
  cualquier tipo de cultivo. Llevan nombre (único, también frente a las de serie), nombre
  científico, tipo, notas y hasta 20 fases con el nombre que se quiera, cada una con sus días,
  temperatura y humedad orientativos y un perfil sugerido, todo opcional: son datos de
  consulta, no cambian ninguna caja. Se crean en el panel derecho (`?panel=nueva-especie`), se
  editan en su ficha (`?editar-especie=<id>`), y «Duplicar como propia» copia cualquiera, también
  las de serie, que no se editan. Borrar una la manda a la papelera sin preguntar. Su tipo no se
  cambia mientras tenga recetas. Sin recetas, su ficha ofrece crear una con sus fases ya puestas
  (`?panel=nueva-receta&especie=<clave>`). Su clave es `propia-<id>`; los cultivos siguen
  guardando la especie como texto, con su nombre.
  **Exportar e importar** (`src/lib/especies-archivo.ts`): `GET /especies/especies.json` da las
  propias, o las de `?especie=<id>` (repetible), con sesión y como adjunto. Lleva
  `formato: "setops-especies"`, `version` y `especies`, sin ids; los perfiles predefinidos van
  por id y los propios por nombre. La versión es la 4 si alguna especie pide agua de pocas sales
  (`notas.aguaPocasSales`) o alguna fase dice algo del agua (pH o conductividad), la 3 si lleva luz diaria u horas de
  luz, la 2 si lleva otros límites y la 1 si no lleva ninguno (así la lee también una web anterior);
  se importan las cuatro, y un archivo anterior a la 4 entra sin pedir esa agua. «Importar especies» (`?panel=importar-especies`) admite hasta
  512 KB y 200 especies y es todo o nada: las que ya están igual se omiten, las que chocan de
  nombre entran como copia, y un perfil propio que aquí no está deja su fase sin perfil y el
  mensaje lo nombra. Las copias de seguridad las incluyen, como toda la base. Tests en
  `tests/especies.test.ts` y `tests/especies-propias.test.ts`.
  **Compartir una especie completa** (`src/lib/especie-completa.ts`): un solo archivo con una especie
  propia, sus recetas con sus tareas y los perfiles propios que usan. «Compartir», en su ficha
  (`?panel=compartir-especie&especie=<clave>`), enseña todo lo que lleva y deja escribir unas fuentes o
  notas (`fuentes`, hasta 1000 caracteres; van en el archivo y no se guardan); lo descarga
  `GET /especies/especie.json?especie=<número>&fuentes=…`, que da `404` si no es propia y `422` si algo
  suyo no se podría importar. Lleva `formato: "setops-especie"` y `version: 1`, que cubre los tres trozos:
  si sube la versión de alguno de los archivos sueltos, sube también esta. No lleva ids, fechas, cajas,
  cultivos, red, fotos ni el consumo de insumos de las recetas. Un perfil de serie va por su id; uno
  propio, con `perfil: null` y su nombre en `perfil_nombre`. Se importa en el mismo «Importar
  especies», que distingue los dos formatos: primero la vista previa (es la importación de verdad,
  deshecha al acabar) y, al confirmar, todo o nada en una transacción. Lo que ya está igual, también
  como copia de una importación anterior, no se toca; lo que choca de nombre se renombra (por defecto)
  o se omite, y entonces lo demás del archivo usa lo de aquí; nada se sustituye. Cada trozo pasa por la
  validación de los archivos sueltos y además se rechazan más de 512 KB, el HTML, los caracteres de
  control y un perfil que no sea de serie ni venga en el archivo. El esquema, un ejemplo y cómo
  proponer una especie, en [`especies/`](../especies/README.md); `tests/especie-completa.test.ts` valida
  todo lo que haya allí. En el navegador, `tests/e2e/especie-completa.e2e.ts`.
  **Rango ideal y límite crítico** (`src/lib/limites-especie.ts`, migración 71): la consigna es lo
  que la caja intenta; el ideal, lo que la especie prefiere; el crítico, lo que la daña. La
  temperatura y la humedad de cada fase son su rango ideal, y una fase puede llevar además la
  temperatura ideal de noche, el VPD y el CO₂ ideales y, para cada una de esas cuatro magnitudes
  (salen de `magnitudes.ts`), el crítico mínimo, el máximo y los minutos que aguanta fuera, más la
  fuente de las cifras. También la luz diaria (DLI, mol·m⁻²·día⁻¹) y las horas de luz que pide
  (migración 75), solo con su rango ideal. Todo opcional: lo que no se sabe no se guarda (`NULL`, y la clave no está
  en `FaseEspecie`), y las de serie no llevan nada sin fuente citada. Se valida crítico mínimo ≤
  ideal ≤ crítico máximo, también con el ideal de noche, y el error sale en su campo
  (`EspecieInvalida.donde`). En el formulario van plegados en cada fase; la ficha los enseña en una
  tabla («Ideal», «La daña», «Aguanta»). Un perfil que una fase sugiere y cuya consigna ± banda
  (o el VPD que resulta, o el máximo de CO₂; también de noche) sale del crítico lo avisa al
  editarlo, al guardarlo y en la ficha de la especie (`avisosDePerfil`), sin impedir nada. No toca
  ninguna caja; un cultivo en curso que pasa del crítico de su fase da la alerta grave
  `limite_critico` (tabla de «Alertas»). Tests en `tests/limites-especie.test.ts` y
  `tests/e2e/limites-especie.e2e.ts`.
  **El agua** (`MAGNITUDES_AGUA`, migración 77): una fase puede decir además el pH y la conductividad
  (µS/cm) del agua con la que se riega o en la que vive, con su ideal, su crítico y su aguante, como
  las demás y con los topes de `magnitudes.ts`. No son clima: no entran en `MAGNITUDES_LIMITE`, así
  que ni el encaje, ni los compañeros de caja, ni las horas fuera de rango, ni el aviso del perfil
  las miran. Las de serie no llevan ninguna: no hay cifra abierta que valga para el depósito (las
  fuentes dan sólidos disueltos en ppm, el pH del sustrato o lo que abona un cultivador). En una
  caja con esa sonda **calibrada**, pasar del crítico el tiempo que aguanta da el aviso
  `agua_critica` (tabla de «Alertas»), que no es grave a propósito: la sonda mide el depósito y no
  la maceta, el agua cambia despacio y nada la corrige (`docs/especies-delicadas.md`, decisión 4).
  «Cómo va» del cultivo enseña lo que pide su fase y lo que mide la sonda
  (`src/lib/agua-especie.ts`, `agua-de-la-fase.tsx`); con la sonda sin calibrar dice que hay que
  calibrarla y no la compara, y sin sonda ofrece apuntar la medida hecha a mano en el diario, como
  una medida con nombre propio («pH del agua», «Conductividad del agua»: `?panel=anotar&anotar=medida&medida=ph`).
  Tests en `tests/agua-especie.test.ts`.
  **Tus resultados** (`src/lib/resultados-especie.ts`): la ficha de una especie con cultivos
  cerrados los lista (los 5 mejores) con su duración, el clima medio de cada fase, lo cosechado o
  lo que creció lo medido, el motivo y la valoración del cierre, y el enlace para crear una receta
  de cada uno. El orden es fijo y la página lo dice: primero los que no se estropearon
  (contaminación, plaga o espigado), después por eficiencia biológica, por lo pesado y por fecha.
  No se calcula ninguna correlación ni se dice que una variable cause el resultado: debajo va
  cuántos cultivos son y que son datos, no una conclusión. El clima de cada cultivo cerrado se
  guarda en memoria mientras no cambien sus fechas ni su diario. Tests en
  `tests/resultados-especie.test.ts`.
- **Avisos**: una estación que no ha respondido en los últimos 25 s aparece como
  **desconectada** (en menos de un minuto tras caerse) con el último error; un sensor con
  fallo (`fallos` de `/api/estado`) o sin lectura válida sale como aviso en la tarjeta y
  en el panel. Igual un actuador sin efecto (código `sin_efecto`, p. ej. atomizadores con
  el depósito vacío): aviso con su nombre, y en la tarjeta va resaltado y dice
  lo que le queda de bloqueo y por qué («Bloqueado 29 min: llegó a su tiempo máximo sin
  subir la humedad (¿depósito vacío?)»). Y el depósito sin agua de una caja con sensor de
  nivel (`fallos` con `deposito`/`sin_agua`): aviso «Depósito: El flotador no detecta
  agua…» arriba, los atomizadores resaltados con «Apagado: el flotador no
  detecta agua en el depósito; al rellenarlo vuelve solo en medio minuto», y desaparece
  solo cuando la estación vuelve a ver agua. Con sonda en el sustrato
  (`sensores.sustrato`), la tarjeta de estado añade siempre «Sustrato» y
  «Sustrato frente al aire» (cuánto se separa de la temperatura de control); con la sonda
  caída, una raya y «sonda sin lectura», nunca su último valor. La gráfica de temperatura
  la dibuja como segunda serie, en raya y punto, con una leyenda en texto («Aire (línea
  continua)», «Sustrato (raya y punto)»), su resumen y su columna en la tabla por horas;
  sin ningún dato de la sonda en el periodo la gráfica es la de siempre. Solo informa: la
  banda de consigna sigue siendo la del aire. Las respuestas de la estación se validan campo a campo
  (`src/lib/api-estacion/cliente.ts`): un campo que falta o no es del tipo esperado se
  trata como `respuesta_invalida` y sale en el aviso de la estación en vez de romper la
  página, y lo desconocido se ignora. Si no se puede guardar una lectura en el SQLite, la
  estación sigue apareciendo con su estado y el error sale como aviso grave.
- **Alertas**: lo que lleva un rato mal (sin conexión, sensor caído, fuera de consigna…)
  sale destacado en la tarjeta y en el panel y, si hay un canal configurado, se notifica
  por ntfy, webhook o Telegram. Ver «Alertas y notificaciones» más abajo.
- **Eventos** (al final del panel, y todos en `/estaciones/<id>/eventos`, de 50 en 50, en
  una tabla que se ordena por fecha o gravedad y se filtra por texto o gravedad):
  el registro de lo que ha pasado en cada estación, en la tabla `eventos`
  (`src/lib/eventos.ts`). El recolector anota los **cambios**, no el estado de cada
  sondeo: desconexión (con el mismo umbral de 25 s que el aviso) y reconexión, inicio y
  fin de cada fallo de sensor o de actuador sin efecto, reinicio de la estación (ver
  «Registro de arranques» justo debajo), actuador que
  llega a su `tiempo_maximo`, cambio de versión de firmware, otra estación (otra MAC)
  respondiendo en su dirección y los minutos recuperados del historial de la placa
  (`historial_recuperado`) y el resumen de un corte largo (`resumen_corte`). La web anota también el alta y cada cambio de consignas
  o de ajustes de la instalación con los valores anterior y nuevo, y cada calibración del
  CO₂ con su corrección (o como aviso si no se sabe si se aplicó). Lo que hace falta para detectar los cambios vive en
  memoria: tras reiniciar la web, el primer sondeo de cada estación sirve de referencia y
  no anota nada, así que no salen reconexiones ni fallos falsos (si la estación estaba
  caída, sí se anota su reconexión cuando vuelve). Las actualizaciones de firmware desde
  el panel se anotan con su resultado (ver «Actualizar el firmware»). Al quitar una estación se borran sus
  eventos con ella; la baja queda solo en el registro del servidor.

**Con muchas cajas** (`src/lib/turnos-sondeo.ts`): se sondean ocho a la vez como mucho
(`SONDEOS_A_LA_VEZ`), también las que se piden al abrir una página. Con más de ocho, los sondeos se
reparten por el primer 60 % de cada periodo, cada caja siempre a la misma altura; en la primera
vuelta van seguidos. Las que fallaron en su último sondeo ocupan como mucho cuatro turnos
(`SONDEOS_LENTOS_A_LA_VEZ`), para que las caídas no retrasen a las demás, y las alertas se evalúan
al acabar el periodo aunque queden caídas en la cola. Una página espera 4 s como mucho a una caja
de la que aún no se sabe nada, y la pinta «comprobando».

Para desactivar el sondeo periódico: `SETOPS_RECOLECTOR=no` (las páginas siguen
preguntando a las estaciones al abrirse, pero el histórico solo crece mientras alguien
tiene una página abierta y no se evalúan las alertas).

**Dos procesos sobre la misma base.** En un despliegue rodante (Coolify arranca el
contenedor nuevo y espera a que pase el healthcheck antes de parar el viejo) hay un rato
con dos webs sobre el mismo `setops.db`. Para no duplicar sondeos, lecturas, eventos ni
notificaciones, solo sondea el proceso que tiene el cerrojo de la tabla `lider`
(`src/lib/lider.ts`): lo renueva en cada vuelta y, si deja de hacerlo durante 30 s, lo
toma el otro en su siguiente vuelta (menos de un minuto). Al pararse, el proceso lo suelta
y el relevo es inmediato. El que no lo tiene sigue sirviendo sus páginas, preguntando a
las estaciones al abrirlas como con `SETOPS_RECOLECTOR=no`, pero sin escribir lecturas ni
eventos ni evaluar alertas. `/api/salud` dice `"recolector": "activo"` en el que sondea y
`"en espera"` en el otro.

### Explorador de gráficas

`/graficas` («Gráficas» en la barra lateral, grupo Estaciones) explora el histórico de
varias cajas a la vez. Se llega también desde el histórico de una estación («Abrir este
periodo en el explorador de gráficas», con su caja y su rango puestos) y desde
«Rendimiento y clima» de un cultivo («Ver las gráficas de todo el cultivo»).

- **Ajustes rápidos y «Configurar».** Bajo la cabecera, lo que más se cambia va a un toque:
  el tipo, el periodo, las cajas y las magnitudes (`SelectorSegmentado`; las cajas y las
  magnitudes con `elegidas`, que pone o quita cada una). Son enlaces, así que valen sin
  JavaScript, y quitan el acercamiento. La última caja o magnitud puesta no se puede quitar, ni
  pasar de 6 cajas (40 en «Comparar cajas»); en el mapa de calor y la distribución salen solo sus cuatro magnitudes, y en
  la actividad, ninguna. En líneas, las salidas van en su propia fila, con las añadidas de las
  cajas que se ven detrás de las de siempre. **A la vista queda solo lo que tiene datos** en
  alguna de esas cajas y en lo que se ve (y lo que ya está puesto en la dirección, siempre); lo
  demás va tras «Más magnitudes», agrupado por el motivo: sin su sensor, sin datos en el periodo
  o sin actividad guardada. El panel «Configurar» lo reparte igual. Lo decide
  `seriesDisponibles` (`src/lib/magnitudes-disponibles.ts`) con los puntos ya leídos, sin otra
  consulta del histórico; en el mapa de calor, la distribución y la actividad, que no los leen,
  con los resúmenes por hora. En el móvil van plegados tras «Cambiar lo que se ve». El resto (un
  cultivo, el rango libre, juntas o separadas, marcas, consigna, minuto a minuto, el color del
  mapa) está en el panel «Configurar» (`?panel=configurar`), que enseña solo lo que cuenta en
  el tipo marcado, en cuanto se marca y sin JavaScript (`:has()` en `paginas/graficas.css`), y
  deja «Ver» pegado abajo.
- **Elegir entre muchas cajas.** Con más de seis dadas de alta, en vez de un botón por caja hay uno
  solo, «6 de 30 cajas ▾» (`DesplegableCajas`, `desplegable-cajas.tsx`): abre las casillas
  agrupadas por zona, cada zona con «Elegir toda la zona» (hasta el máximo; si ya está entera, la
  quita), y con más de ocho un buscador por nombre. Son las mismas casillas del panel «Configurar»
  (`ListaCajasElegibles`), de un formulario GET: sin JavaScript queda la lista entera, sin buscador
  ni «Elegir toda la zona». Al marcar más de seis, líneas pasa a «Comparar cajas». Con seis cajas o
  menos nada cambia.
- **De qué cajas parte.** Sin elegir ninguna, y si no caben todas, de las que tienen una alerta
  activa (las graves primero); sin alertas, de las últimas elegidas en ese dispositivo (cookie
  `setops_graficas_cajas`); y si tampoco hay, de las primeras. La página dice cuál de las tres es
  (`cajasDePartida`). «Comparar cajas» parte de todas.
- **Qué se ve.** Una o varias estaciones (hasta 6, o 40 en «Comparar cajas»; sin marcar ninguna,
  las de partida) o **un
  cultivo**, que manda sobre las casillas: trae las cajas por las que ha pasado, cada una
  solo durante su estancia (`tramosCultivo`), así que un traslado se ve como el relevo de
  una línea por otra. Magnitudes: humedad, temperatura, CO₂, VPD, punto de rocío,
  temperatura del sustrato, la **actividad del micelio** (ppm/min; ver «Actividad del
  micelio» más abajo: es horaria, así que en puntos de menos de una hora cada uno lleva el
  valor de su hora, y la página explica qué es) y la actividad de cada salida (atomizadores,
  ventilador y calentador, en % del tiempo encendida). Sin elegir, humedad, temperatura y CO₂.
  Las **salidas añadidas** (atomizador C, luz…) de las cajas que se ven se eligen igual, una
  serie por salida: en la dirección, `m=salida:<id>` (`salida:atomizador_c`), con el título de
  `nombreSalida`, en %, de 0 a 100 y sin consigna (`magnitudDe`, `src/lib/explorador.ts`). Se
  ofrecen las que tienen actividad guardada en alguna de esas cajas, en cualquier momento
  (`salidasDeCajas`, con `salidasGuardadas`): así no se caen de la dirección al cambiar de
  periodo. La de una caja que no se ve, o un id que no existe, se ignora; una caja sin esa
  salida deja su línea vacía en la gráfica conjunta.
- **Cuándo.** Los rangos rápidos del histórico (24 h, 7, 30 y 90 días, 1 año), toda la
  vida del cultivo elegido o un rango libre entre dos fechas (días enteros de la zona de
  `SETOPS_TZ`, los dos incluidos, como en la exportación; como mucho 1830 días). **La
  resolución la elige el servidor** según lo que dura lo que se ve. **Por defecto, media y
  banda** (`resolucionBanda`): como mucho 300 puntos por caja (medias de 10 min en 24 h,
  horarias en 7 días, de 3 h en 30 y diarias en 90 días y un año) y, en humedad, temperatura,
  CO₂ y sustrato, el mínimo y el máximo de las lecturas de cada cubo como una banda tenue
  alrededor de la media. Los extremos se calculan en la consulta (`MIN`/`MAX` sobre las filas
  por minuto, o el menor de los mínimos y el mayor de los máximos de `lecturas_hora`:
  `leerHistoricoEntre(…, extremos)`), no en el navegador. Al acercar, el cubo baja solo, y de
  unas 5 h para abajo se ve minuto a minuto (sin banda: el mínimo y el máximo de un minuto son
  su lectura). **«Minuto a minuto»** (`detalle=si`) vuelve a la resolución más fina que cabe
  (`resolucionPara`), solo con líneas: una lectura por minuto hasta 2 días, medias de 10 min
  hasta 10 días y de 30 min hasta 31, de 3 h hasta 120 días y diarias a partir de ahí. Es más
  gruesa si la retención ya borró las lecturas por minuto de ese tramo (se leen los resúmenes
  por hora: medias horarias como muy fino, y la página lo dice) o si entre todas las cajas se
  pasaría de 6000 puntos por magnitud, que es el tope de lo que se manda al navegador.
- **Superponer.** Todas las cajas en la misma gráfica (una por magnitud) o una gráfica por
  caja, apiladas con el mismo eje de tiempo. Cada caja tiene siempre el mismo trazo
  (continuo, discontinuo, punteado…), el mismo marcador (círculos, cuadrados, triángulos…)
  y el mismo color en todas las gráficas, y la leyenda y el resumen lo dicen en texto: no
  depende solo del color. Detrás de todo, la franja de consigna de cada caja (banda en
  humedad y temperatura, máximo en CO₂), que se puede ocultar. Con varias cajas, cada objetivo y cada máximo dice de
  cuál es al final de su línea («máx. 75 %: caja2», `RotulosLimite`), y el que comparten se dibuja
  una vez con los nombres de todas (`agruparLimites`); enteros, también en «En cifras». Encima, las bandas mín–máx y
  después las medias, para que ninguna línea quede tapada. Con una gráfica por caja, las de una
  misma magnitud tienen **la misma escala** (abarcan lo de todas las cajas), para poder
  compararlas de un vistazo. El **cursor es común**: leer un instante en una gráfica (puntero,
  dedo o teclado) lo marca, a rayas y con su etiqueta, en todas las demás de la página.
- **Acercar.** Arrastrando sobre una gráfica se elige un tramo y la página pasa a
  enseñarlo, con la resolución que le toca (de un año en medias diarias a una hora minuto
  a minuto). Con teclado, y sin JavaScript, los botones «← Antes», «Acercar», «Alejar»,
  «Después →» y «Ver todo el periodo» son enlaces. Lo menos que se acerca son 10 minutos.
- **Marcas.** Las anotaciones del diario (notas, incidencias, cambios de fase y cosechas;
  las de la papelera no), los traslados y las alertas que saltaron en el periodo son
  líneas verticales, cada tipo con su forma arriba; al señalarlas se lee su texto, y
  debajo de las gráficas están todas en una lista. Las alertas a menos de 18 unidades del dibujo
  van juntas en una marca con su número, y al señalarla se leen todas (`juntarAlertas`; también
  en el histórico de una caja). Cada caja lleva las de los cultivos que
  estaban en ella en ese momento. Se dibujan como mucho 150 (si hay más, se quedan las
  fases y las cosechas antes que las alertas y las notas, y la página dice cuántas faltan)
  y se pueden ocultar.
- **Compartir y sacar.** Todo el estado va en la dirección, así que copiarla comparte lo
  que se ve: `e` (cajas, `e=1,2`), `c` (cultivo), `m` (magnitudes), `r` (`24h`, `7d`,
  `30d`, `90d`, `1a`, `cultivo` o `libre` con `desde` y `hasta` en `AAAA-MM-DD`), `tipo`
  (`cajas`, `calor`, `distribucion` o `actividad`; sin él, líneas, o `cajas` si lleva más de seis) y `color` (`consigna`, en el mapa de calor), `z`
  (tramo acercado, `desde-hasta` en segundos Unix), `modo=separadas`, `marcas=no`, `medidas=si`
  (con un cultivo, sus medidas bajo las del clima, en el mismo tiempo), `consigna=no` y `detalle=si` (minuto a minuto). Con un rango rápido la dirección dice «las últimas 24 h», no un día
  concreto; para fijar unas fechas, el rango libre. Lo que no vale se ignora (o se avisa)
  en vez de dar error. `GET /graficas/exportar.csv` con los mismos parámetros descarga lo
  que se ve: una fila por caja e instante, con `fecha_hora` (ISO 8601 con el desfase de la
  zona), `estacion` y una columna por magnitud (`humedad_pct`, `temperatura_c`, `co2_ppm`,
  `vpd_kpa`, `punto_rocio_c`, `sustrato_c`, `luz_lux`, `suelo_1_pct`, `suelo_2_pct`, `ph`, `ec_us_cm`, `atomizador_a_pct`…, y `salida_<id>_pct` por cada
  salida añadida elegida, vacía en la caja que no la tiene), a la resolución de la
  página (la cabecera `X-Setops-Resolucion` la dice). Cada gráfica se descarga además como
  **PNG o SVG** con «Descargar la imagen: PNG · SVG» debajo: la imagen lleva su título, su leyenda y
  los colores del tema que se está viendo. Esto último necesita JavaScript (se genera en
  el navegador); elegir, ver, acercar con los botones y el CSV, no.
- **Gráficas guardadas.** En «Configurar», «Guardar esta gráfica» con un nombre guarda lo que
  se ve (tabla `graficas_guardadas`, migración 47; `src/lib/graficas-guardadas.ts` y las
  acciones de `src/app/graficas/acciones.ts`, con sesión). Se guarda la consulta de
  `consultaExplorador` sin el acercamiento: un rango rápido queda relativo («7 días» son siempre
  los últimos siete), uno libre con sus fechas, y sin cajas marcadas siguen siendo las de partida. Al
  leerla pasa por `leerEstado`, así que una guardada con una versión anterior nunca rompe la
  página: lo que ya no se reconoce se ignora. Bajo la cabecera, la fila «Guardadas» lleva un
  enlace a cada una (por nombre, marcada la que se está viendo); sin ninguna no sale y la página
  queda como siempre. En el mismo panel se renombran y se borran (con el modal de confirmación:
  no hay papelera para esto). El nombre tiene de 1 a 60 caracteres y no se repite (sin mirar
  mayúsculas ni tildes en mayúscula); como mucho 50. La paleta de Ctrl+K ofrece «Abrir la
  gráfica «…»» de cada una. La demo trae dos de ejemplo y no deja guardar, renombrar ni borrar.

- **Tipo de gráfica.** Además de las líneas en el tiempo, lo mismo que se ha elegido (cajas
  o cultivo, y periodo) se puede ver comparando muchas cajas a la vez (`tipo=cajas`) y de dos
  maneras que enseñan lo que una línea esconde (`tipo=calor` y `tipo=distribucion`; para humedad, temperatura, CO₂ y VPD, que son las
  magnitudes con las que se decide). Se llega también desde el histórico de una estación y
  desde «Rendimiento y clima» de un cultivo, con un enlace a cada una.
  - **Comparar cajas** (`tipo=cajas`, `RejillaCajas` en `rejilla-cajas.tsx`). Más de seis líneas en
    una gráfica no se distinguen: aquí hay una rejilla por magnitud con una minigráfica por caja,
    hasta 40 (`MAX_CAJAS_REJILLA`), con el último valor, el mínimo y el máximo y la franja de
    consigna de fondo. **Todas las de una magnitud van a la misma escala**, que se dice encima, así
    que la caja que se sale se ve de un vistazo. El nombre abre esa caja sola, en líneas. Cada una
    lleva como mucho 170 puntos (`PUNTOS_REJILLA`) y no pinta marcas ni la banda mín–máx.
  - **Mapa de calor por día y hora.** Una fila por día y una columna por hora del reloj (en
    `SETOPS_TZ`); la celda es la media de esa hora, de los agregados horarios del histórico
    (`agregarHoras`). El día en que se adelanta el reloj tiene una hora que no existió (la
    celda lo dice) y el día en que se atrasa junta en una celda las dos horas repetidas.
    Dos modos de color (`color=valor`, por defecto, o `color=consigna`): el valor, en una
    escala de un solo tono en cinco pasos que va de lo más bajo a lo más alto del periodo
    (la misma en todas las cajas de esa magnitud, para compararlas), o dónde cayó la hora
    respecto a la consigna que había guardada: dentro, por encima o por debajo, y fuera de
    ella la celda lleva además una flecha (▲ o ▼), así que no depende solo del color. Las
    horas sin dato y las que no tienen consigna guardada tienen su propio aspecto y su
    texto. Cada celda dice su día, su hora y su valor al señalarla o al enfocarla (una sola
    parada de tabulador por mapa, y de celda en celda con las flechas); lleva leyenda, un
    resumen en texto (la hora más alta y la más baja de media, o las horas que más se
    salen de la consigna) y una tabla desplegable con las mismas medias en cifras. Como
    mucho 92 días: de un periodo más largo salen los últimos, y la página lo avisa.
  - **Distribución.** Un histograma por magnitud y caja del tiempo que pasó en cada
    intervalo de valores, con la franja de consigna marcada (si cambió en el periodo, la
    que más tiempo estuvo puesta, y se dice) y la mediana y los percentiles 5 y 95
    rotulados. En texto, el porcentaje del tiempo dentro, por encima y por debajo de la
    consigna, contado minuto a minuto contra la que había guardada en cada uno. Los
    histogramas de una misma magnitud comparten ejes. Con un cultivo hay **uno por fase**
    (sus tramos son los de la línea de vida), y cuando hay más de uno una tabla los compara.
    Lo que la retención ya borró se cuenta con los resúmenes por hora, y la gráfica lo
    dice. Cada histograma tiene su tabla desplegable.

  La escala de color (`--calor-1` a `--calor-5` en `estilos/variables.css`) cambia de
  luminosidad, no de tono, en claro y en oscuro; `tests/patrones.test.ts` comprueba el
  contraste entre pasos y con el texto que llevan encima. Las agregaciones están en
  `src/lib/patrones.ts` (sin base de datos) y la lectura en `src/lib/patrones-datos.ts`;
  el dibujo, en `componentes/mapa-calor.tsx` y `componentes/grafica-distribucion.tsx`.

- **Actividad de las salidas** (`tipo=actividad`; empieza en 30 días). Cuánto trabajó cada
  salida instalada de cada caja en lo visible (también las añadidas, detrás de las de siempre,
  con su función: agua las de humedad, energía según la potencia del PWM los ventiladores y la luz): tiempo encendida, número de encendidos, ciclo
  de trabajo (la parte del tiempo **con dato** en que estuvo encendida: los huecos no
  cuentan) y duración media de cada encendido, en total y **por día** (de medianoche a
  medianoche en `SETOPS_TZ`) en una gráfica de barras por salida, con su tabla. Con la
  potencia y el caudal de cada salida puestos («Placa y composición», `#consumo`), también la
  **energía** (kWh) y el **agua** (litros) estimadas por día y en el periodo, y con el precio
  del kWh de **Sistema → Agua y energía**, el coste. Con un cultivo, cada caja cuenta solo
  durante su estancia, y arriba va lo que le toca a él (ver «Por cultivo»). Se destaca la
  salida que **no paró en todo un día** (encendida al menos el 99 % de un día con 20 h de
  dato o más) y la que **no se encendió en todo el periodo** aunque su variable la pedía al
  menos media hora (humedad por debajo de su banda para los atomizadores, CO₂ por encima del
  máximo para el ventilador, temperatura por debajo de su banda para el calentador). Las
  salidas que en algún momento fueron por debajo del 100 % llevan además su **potencia media** (el
  brillo medio de una luz, también por día). Las cuentas, en `src/lib/actividad.ts` (sin base de
  datos), y la lectura en
  `src/lib/actividad-datos.ts`; el dibujo, en `componentes/actividad.tsx`.
  - **De dónde sale.** El histórico guarda por minuto la parte de los sondeos en que cada
    salida estaba encendida y, desde la migración 27, la **carga del ventilador**
    (`ventilador_carga`: esa parte por la potencia del PWM a la que giraba, de
    `actuadores.ventilador.potencia_pct`). Los encendidos se cuentan por minuto, como en las
    barras de las gráficas: dos dentro del mismo minuto o en minutos seguidos cuentan como
    uno, y uno que atraviesa un hueco, como dos. Lo que la retención ya borró sale de los
    resúmenes por hora: da el tiempo, pero no los encendidos (la tabla lo dice).
  - **Sin leer cada minuto.** Para no cargar meses de minutos (un año de una caja con salidas
    añadidas son millones de filas), las horas enteras del periodo salen de su resumen por
    hora, que guarda también lo que se contaba minuto a minuto (encendidos, minutos en que se
    pedía cada salida, minutos a plena potencia y con algún atomizador: migración 42,
    `src/lib/actividad-sql.ts`), y solo los bordes y lo que aún no está resumido se leen de
    los minutos, sumados en SQL por cuartos de hora. Da exactamente las mismas cifras que
    recorrer los minutos (`tests/actividad-sumada.test.ts`). Las horas que contienen una
    medianoche local (zonas de media hora) se leen de sus minutos, para que cada uno cuente en
    su día.
  - **Estimaciones.** Energía = potencia × tiempo encendida; el ventilador, × la potencia del
    PWM a la que giraba, proporcional (una cota por arriba: un ventilador gasta menos que eso
    a medio gas). Agua = caudal × tiempo encendido de cada atomizador y de la bomba de riego (la de rellenado no cuenta:
    solo la mueve de un depósito a otro). Todo lo estimado va con
    «≈» y con su dato de partida a la vista («a 24 W»); sin potencia ni caudal puestos solo se
    enseñan los tiempos, con un enlace para ponerlos. Cambiar los datos recalcula también
    hacia atrás.
  - **Por cultivo.** Lo que gastó una caja mientras un cultivo estaba en ella (sus
    estancias); si la compartía con otros cultivos, a partes iguales en cada rato, así que la
    suma de los cultivos nunca pasa de lo que gastó la caja.
  - **Depósito.** Con las horas de atomizador que aguanta el depósito (lo que se pone en
    Mantenimiento, `duracionDeposito`), dice cuántos días dura al ritmo del periodo; no lo
    vuelve a calcular.

Las gráficas son el mismo SVG propio del histórico, sin bibliotecas
(`componentes/grafica-explorador.tsx`, con `lienzo-explorador.tsx` para la lectura bajo el
puntero, el arrastre y la descarga), y cada una conserva su alternativa accesible: un
resumen en texto por caja y una tabla desplegable con la media de cada hora, cada día o
cada mes, según lo largo del tramo.

### Cómo añadir una magnitud

Todo lo que la web mide o calcula de una caja (humedad, temperatura, CO₂, VPD, punto de rocío,
sustrato, micelio, luz, humedad del suelo, pH y conductividad del agua, luz diaria, temperatura y humedad del segundo sensor de clima) tiene una entrada en `REGISTRO_MAGNITUDES` (`src/lib/magnitudes.ts`): nombre,
unidad, decimales, color, columna de la base, consigna, rango plausible, sensor del que depende y
cómo se llama en los CSV, en Prometheus, en `/api/v1` y en Home Assistant. De ahí salen el
histórico y sus resúmenes por hora, el explorador, las tarjetas, las condiciones de las reglas,
las alertas de consigna, las exportaciones y las integraciones: no hay que tocar esos módulos, y
`tests/magnitudes.test.ts` falla si alguno vuelve a llevar su lista escrita a mano. Para añadir una:

1. **Contrato y firmware**: el dato en `GET /api/estado`, con su capacidad si el sensor es
   opcional, en [`docs/api.md`](../docs/api.md), y sus tipos en `src/lib/api-estacion/tipos.ts`.
2. **Registro**: la entrada, al final. Con `csv.alFinal: true`: una columna nueva va detrás de las
   que había, para no mover las de quien lee el CSV por posición. `prometheus`, `api`,
   `homeAssistant`, `regla` o `tarjeta` a `null` si no sale ahí (sin métrica o sin valor en vivo,
   se apunta el motivo en `tests/magnitudes.test.ts`). `tarjeta` es solo para las que tienen consigna.
3. **Migración** (`src/lib/db/migraciones.ts`): la columna en `lecturas` y `<columna>_media`,
   `_min`, `_max` y `_n` en `lecturas_hora`; con consigna, también las suyas (`_media` y `_n`).
   Una magnitud calculada no lleva columna (`columna: null`) ni migración. La que no sale de cada
   lectura (el micelio, por horas; la luz diaria, por días) la añade su módulo a los puntos en
   `src/lib/explorador-datos.ts`, y si la hay se mira aparte en `src/lib/magnitudes-disponibles.ts`.
4. **Lo que es distinto en cada una**, que TypeScript pide por su clave: cómo se lee del estado
   (`medidasDe`, en el registro) o cómo se calcula (`CALCULADAS` en `src/lib/explorador.ts` y
   `valoresEnVivo` en `src/lib/api-v1.ts`; en las reglas, `clasificar` de `src/lib/reglas.ts`) y,
   con consigna, de qué campos sale (`LIMITES`, en el registro) y sus umbrales de tendencia y de
   escala (`src/lib/medida.ts`).
5. **Sensor nuevo**: su `id` en `SensorMagnitud` y si la caja lo lleva, en `LLEVA` de
   `src/lib/home-assistant.ts` y `equiposDeEstaciones` (`src/lib/integraciones.ts`). Si en
   `/api/v1` va en un grupo propio (como `sustrato`), el grupo en `sensoresOpcionalesDe`
   (`src/lib/api-v1.ts`) y en [`docs/api-web.md`](../docs/api-web.md).
6. **Color**: si lo tiene, `serie-<tono>` en `src/lib/paleta.ts`, `npm run paleta` y su clase de
   tono en `estilos/componentes/graficas.css`. Sin él (`color: null`), va en tinta.
7. **Simulador** (`simulador/`): que dé el dato, para la demo y las pruebas.
8. **Dónde se ve**: el explorador la ofrece sola. Una gráfica propia en «Histórico», el mapa de
   calor y la distribución (`MAGNITUDES_PATRON` en `src/lib/patrones.ts`) o una alerta que no sea
   de consigna se añaden a mano.
9. **Instantáneas**: `npx vitest run magnitudes-salidas -u` y mirar que el diff de
   `tests/instantaneas/magnitudes/` solo añada (la columna, la métrica, la entidad): lo que ya
   estaba es un contrato con quien lo lee.

Una magnitud no sale en una caja que no lleva su sensor (`llevaMagnitud`: la caja dice
`instalado: false`, o el grupo de un sensor opcional no viene en su estado), salvo en un periodo
con datos de cuando lo llevaba (`estacionConMagnitud`, `src/lib/co2-historico.ts`).

### Línea de vida de un cultivo

La pestaña «Rendimiento y clima» de un cultivo (`/cultivos/<id>/rendimiento`) empieza por su
**línea de vida** (sección `vida`, en Rendimiento y clima): toda su historia sobre un mismo eje de
tiempo, del inicio a hoy o al cierre, en bandas alineadas
(`src/lib/linea-de-vida.ts` y `src/app/componentes/linea-de-vida.tsx`).

- **Fases.** Un tramo por fase, con su nombre y sus días. Lo ya ocurrido sale de los cambios
  de fase de su receta (las programaciones con fase que ya han llegado; las canceladas, como
  las que se anulan al adelantar una fase a mano, no cuentan) y, antes de la primera o sin
  receta, de los cambios de fase anotados en el diario; el primer tramo es «Inicio» si nada
  lo nombra. La fase en curso lleva el borde grueso y su «día N de M»; las programadas que
  aún no han llegado van con trazo discontinuo, y el eje se alarga hasta ellas (y hasta la
  última tarea con fecha), con una raya en «hoy». Una fase cuyo perfil aún no se ha aplicado
  o no se pudo aplicar lo dice.
- **Cajas.** Una por estancia (`estanciasDe`), partida en tramos si mientras estuvo en ella
  pasó a mandar en las consignas o dejó de hacerlo. Si mandaba sale de la tabla `mandos`
  (migración 43, `mandosDe`): `src/lib/cultivos.ts` apunta el cambio, con su instante, al
  crear un cultivo, trasladarlo, cerrar o borrar otro de la caja y al hacerlo mandar. De las
  estancias anteriores a esa migración solo se sabe la última (la de ahora o la del cierre);
  las demás dicen que no se sabe.
- **Fotos**, justo bajo el eje: la miniatura de la primera foto de cada día, enlazada a su
  anotación, con cuántas hay si son más de una. Sin fotos, la banda no sale.
- **Cosechas, incidencias, notas y fotos.** Una marca por día y tipo, cada una con su
  símbolo; varias el mismo día se cuentan en la marca. Una anotación fechada hasta 30 días
  antes del inicio o después del cierre alarga el eje; más lejos, se queda fuera y se dice.
- **Clima.** Por día, una celda de humedad, otra de temperatura y otra de CO₂ con una barra
  tan alta como el porcentaje del día que esa magnitud estuvo en consigna
  (`estadisticasCultivo` de ese día, en la caja en la que estaba), y el tono por tramos (90 %
  o más, del 60 al 90, menos). Sin lecturas va rayada. El clima de los días ya pasados se
  guarda 10 minutos en memoria; se calculan como mucho los últimos 731 días.
- **Tareas** del cultivo, si las hay: hechas (✓), pendientes (○) y vencidas (!), en su día.
  Las pendientes sin fecha solo se cuentan.

Cada elemento es un enlace a su detalle: una anotación, a su sitio en el diario; una fase, a
la pestaña Fases; y una caja o un día del clima, al explorador de gráficas con ese cultivo y
esas fechas (`enlaceAGraficas({ cultivo, desde, hasta })`). En un cultivo de más de dos
semanas se puede **acercar** (×2, ×4… hasta dejar unas dos semanas a la vista) y desplazar
en horizontal, también con el teclado; las fechas del eje se espacian solas. En pantallas
estrechas el eje **baja en vertical**, con un renglón por día y una columna por banda: los
elementos traen su sitio en dos variables (`--i` y `--l`, en %) y la hoja de estilos las usa
a lo ancho o a lo alto. En el móvil todo lo que se toca mide 44 × 44 px sin pisarse: cada
renglón y cada columna de marcas (fotos, cosechas, incidencias, notas y tareas) miden eso, y
las fases y las cajas van en renglones enteros (`tramosEnRenglones`: al día más cercano, al
menos uno y sin montarse sobre el anterior, en `--ir` y `--lr`); como no cabe en 390 px, el
dibujo se desplaza en los dos sentidos con los nombres de las bandas y las fechas fijos. Nada
depende solo del color (trazo, símbolo y altura de la barra
dicen lo mismo). La alternativa accesible es la **tabla cronológica** de debajo, con un
renglón por día y los mismos enlaces; las celdas del clima del dibujo no reciben el foco
(son una por día y magnitud) porque están en la tabla. Con `compacta`, el componente se
pinta en pequeño y sin interacción, para el informe de cierre de un cultivo cuando exista.

### Actividad del micelio

El micelio respira: con la caja cerrada y el ventilador parado el CO₂ sube, y sube más
deprisa cuanto más activo está. La **velocidad de subida del CO₂ entre ventilaciones**
(ppm/min) es un indicador indirecto de la actividad del cultivo (cómo avanza la
colonización, cuándo arranca una oleada, cuándo se apaga) y sale de lo que ya guarda el
histórico. No cambia el control ni las alertas.

- **Cálculo** (`src/lib/micelio.ts`, sin base de datos). Un tramo es una racha de minutos
  con el ventilador a 0 (`lecturas.ventilador_on`) que empieza tras uno con él encendido. Se
  descarta lo de los 90 s siguientes al último minuto ventilado (con una lectura por minuto,
  la primera tras parar: el aire aún se mezcla y el SCD40 tarda unos 60 s en responder) y se
  ajusta una recta por mínimos cuadrados al CO₂ de, como mucho, la hora siguiente (después
  la fuga por las juntas aplana la curva). **No cuenta** un tramo con menos de 3 lecturas o
  2 minutos ajustados, con un hueco de más de 150 s o una lectura sin CO₂ dentro de lo ajustado, sin
  saber cuándo se paró el ventilador (al principio de la serie, tras un hueco o tras filas
  sin su dato), cuyo CO₂ no pasa de 470 ppm (aire de fuera, 420, más el error del SCD40) ni
  el que llega a 38 000 ppm (cerca de los 40 000 que mide el sensor): ahí el ajuste se corta
  antes y, si queda corto, se descarta. Cada tramo se apunta en la hora UTC en que acaba lo
  ajustado y por hora se guarda la **mediana** de sus pendientes. Si el CO₂ sube tan deprisa
  que el ventilador se enciende cada 2 o 3 minutos (lo que hace el simulador), no queda
  ningún tramo útil: la página lo dice con cuántos se descartaron.
- **Dónde se guarda.** Tabla `micelio_hora` (migración 28): por estación y hora, la mediana,
  los tramos útiles y los descartados; una hora con lecturas y sin tramos útiles va sin
  pendiente. La escribe `src/lib/micelio-datos.ts`: el recolector, al cerrar cada hora
  (`micelioAlCerrarHora`: desde la última hora guardada, que se rehace; con más de 48 horas
  pendientes, por lotes en segundo plano para no bloquear el sondeo), y el mantenimiento
  del histórico (`rellenarMicelio`), que al arrancar la calcula **hacia atrás** con todas
  las lecturas por minuto que haya y, con retención, siempre antes de borrarlas: la serie
  se queda aunque las filas por minuto ya no estén. Las series por día o por varias horas
  son la mediana de las horas ponderada por sus tramos, en días del reloj de `SETOPS_TZ`.
- **Dónde se ve.** En «Rendimiento y clima» de un cultivo (sección `micelio`, en los dos
  modos): la serie de toda su vida (días, o tramos de 3 h en un cultivo de una semana o
  menos), cada caja durante su estancia, con sus cambios de fase, cosechas y traslados
  marcados. En «Cómo va» del resumen de un cultivo en curso: la tendencia de su caja en una
  frase («Actividad en aumento», «estable» o «a la baja»: la mediana de los 3 últimos días
  frente a la de los 4 anteriores, con al menos 2 días con dato a cada lado; hay tendencia
  si cambia más del 15 % y de 0,2 ppm/min) y una minigráfica de los últimos 7 días en tramos
  de 6 h. Y como magnitud del explorador (`/graficas?m=micelio`). La base de `npm run sembrar` y el
  modo demo ya traen esa serie: el simulador sube el CO₂ lo bastante despacio para que haya tramos.
- **Lo que es y lo que no.** La pantalla lo explica junto a cada gráfica: depende del volumen
  y de lo estanca que sea la caja, de la temperatura y de cuánto sustrato hay; sirve para
  comparar un cultivo consigo mismo en el tiempo, no como medida absoluta ni para comparar
  cajas distintas sin más. Con **varios cultivos en una caja** el CO₂ es de todos: se
  atribuye a la caja y la página dice con qué cultivos la compartía.

### Centro de actividad

`/actividad` («Actividad» en la barra, bajo «Cultivo»; `src/lib/centro-actividad.ts`) junta
en una sola línea de tiempo lo que ha pasado en todas las cajas y cultivos, de lo más
reciente a lo más antiguo y agrupado por días: alertas que saltan y que se resuelven,
conexión perdida y recuperada, reinicios, cambios de consignas (a mano, por fase y por
ciclo), pausa y servicio, cambios de fase, anotaciones, cosechas e incidencias, tareas
creadas y hechas, traslados, inicio y cierre de cultivos, firmware, copias de seguridad,
canales de aviso que fallan o vuelven, disparos de reglas y el resto del registro de cada caja. Cada entrada lleva el icono y el
nombre de su tipo, qué pasó, dónde (cultivo y caja, enlazados) y la hora.

- **Sin copiar datos.** Es una consulta que une las tablas donde ya queda cada cosa
  (`eventos`, `alertas`, `anotaciones` y `tareas` sin las de la papelera, `cultivos`,
  `regla_disparos`) ordenada por fecha. Lo único que no dejaba rastro, las copias de
  seguridad (programadas, fallidas o descargadas desde `/sistema`) y la salud de los canales
  de aviso (el primer fallo de una racha, la recuperación, el aviso abandonado y el informe o
  el resumen diario que se dejan sin entregar), se apunta
  ahora en `sucesos_web` (`src/lib/sucesos-web.ts`, migración 37); un fallo de la copia
  programada o de un canal se apunta una vez, no en cada reintento. Lo que se apunta dos veces sale una: el traslado
  (que se anota en las dos cajas), el cambio de fase solo anotado y el firmware nuevo que
  ve el recolector tras actualizarlo desde la web.
- **Páginas por cursor** (`?antes=<fecha>_<clave>`): 50 entradas por página, a igual hora
  ordenadas por su clave, así que no hay saltos ni repeticiones y lo que llega mientras se
  lee no desplaza las páginas siguientes.
- **Lo repetido, junto** (`agruparRepetidas`, `src/lib/grupos-actividad.ts`): las entradas
  seguidas de la misma caja y la misma causa (`EntradaActividad.causa`: una alerta, los eventos
  que llevan a ella y su resolución) salen en una fila con cuántas veces y cuándo fue la última,
  que se despliega (`<details>`, sin JavaScript) para verlas todas. Otra causa, otra caja u otro
  día cortan el grupo. «Veces» no suma la alerta con sus eventos: es la mayor de las dos cuentas.
  Si un grupo se parte entre dos páginas, cada parte cuenta lo suyo y lo dice. Es solo
  presentación: ni la base ni el CSV ni `/api/v1` cambian.
- **Filtros en la URL**: tipo (`tipo=`, se puede repetir), «solo lo importante»
  (`importante=1`: alertas, incidencias y desconexiones), caja (`caja=<id>`), zona
  (`zona=<id>`, si hay zonas creadas), cultivo
  (`cultivo=<id>`), fechas (`desde=` y `hasta=`, días de `SETOPS_TZ`, incluidos) y texto
  (`q=`, todas las palabras, también en el nombre del cultivo o de la caja).
- **Novedades.** La cookie `setops_actividad` (del dispositivo, como el tema) guarda hasta
  cuándo se ha mirado; la escribe la página al entrar y cada minuto mientras sigue abierta.
  Junto a «Actividad», la barra cuenta lo importante posterior a eso (sin cookie, lo de las
  últimas 24 h) y deja de enseñarlo al abrir la página. La página separa «Nuevo desde tu
  última visita» (o «De las últimas 24 horas») del resto, con el mismo corte mientras dure la
  visita (refrescos y vueltas antes de 30 min). Ese título va en la tinta del texto, no en el
  color de los enlaces: lo nuevo se distingue por la marca lateral del acento. No es el contador de alertas activas de la cabecera, que sigue contando
  solo las que están activas y sin posponer (ver «Centro de alertas» en «Alertas y notificaciones»).
- **Arriba**, el resumen de las últimas 24 h: cuántas alertas y desconexiones, qué fases han
  cambiado y qué se ha cosechado. En el **panel de inicio**, el bloque «Lo último» enseña las
  cinco entradas importantes más recientes (un grupo de repetidas cuenta como una) que no se hayan marcado como vistas (sin las alertas que
  siguen activas, que salen en «Qué toca ahora»), con un enlace
  a la actividad. Cada una lleva «Marcar como visto» (en un grupo, marca todas las suyas) y el bloque «Marcar todo como visto»
  (formularios: funcionan sin JavaScript; en la demo no escriben): lo visto deja de salir ahí
  y entra la siguiente, pero en `/actividad` sigue saliendo todo. Lo visto es de la web, no
  del dispositivo, y se guarda en `ajustes_web` (clave `lo_ultimo_visto`,
  `src/lib/lo-ultimo-visto.ts`) como un corte (todo lo anterior a una entrada está visto) más
  una lista corta de entradas sueltas posteriores; al marcar se compacta (si todo lo de
  debajo de una suelta está visto, el corte sube hasta ella) y la lista no pasa de 200.
- **En vivo**: la página se refresca sola con la actualización en vivo; además de lo que ya
  avisaba, ahora avisan el inicio y el cierre de un cultivo, el disparo de una regla y las
  copias.

### Vista de pared

`/pared` (`src/app/pared/`, lógica en `src/lib/pared.ts`) es para dejarla abierta en una
tablet o un monitor junto a las cajas y leerla de lejos sin tocar nada. Se entra con
«Vista de pared», junto a la hora de los datos en el panel de inicio. Al lado, **«Enlace para una
pantalla»** (`?panel=pared`, `GeneradorPared`) prepara la dirección que se guarda en el dispositivo:
qué cajas (todas o una zona), la densidad y el tema, con «Abrir» y «Copiar el enlace». Con más de
cuatro cajas propone el mosaico (`UMBRAL_MOSAICO`).

- **Sin barra ni controles.** El layout la pinta sin la barra lateral ni la cabecera: el
  proxy (`src/proxy.ts`) le pasa la ruta en la cabecera interna `x-setops-ruta`, y como el
  layout solo se vuelve a pintar con una carga completa, el enlace del panel es un `<a>`
  normal. Solo queda el botón «Pantalla completa» (desaparece dentro de ella y donde el
  navegador no la deja pedir, como el Safari del iPhone: ahí sirve «Añadir a pantalla de
  inicio»).
- **Una columna por caja**, de todo el alto: el nombre y si responde, las tres medidas en
  cifras grandes con su estado frente a la consigna en palabra y forma además del color
  (● en consigna, ▼ por debajo, ▲ por encima), su indicador de franja y el objetivo (`Medida`
  en tamaño `enorme`), cada salida en su punto (`EstadoActuador`: icono, forma y nombre) y, abajo,
  el cultivo que manda con su fase, su día y el avance de la fase, y los nombres de los demás
  cultivos de la caja. Sin datos de ahora, «La caja no responde» en vez de cifras viejas.
- **Lo urgente arriba y grande**: caja sin respuesta, depósito sin agua y alertas graves
  primero (rojo y ■), luego caja fuera de servicio, en pausa de mantenimiento y las demás
  alertas (ámbar y ▲). La desconexión y el depósito vacío salen una vez aunque además haya su
  alerta. Sin nada, una franja discreta «Todo en orden · último dato a las 12:04».
- **Pie**: las tareas vencidas y las de hoy (como mucho cuatro, y cuántas más) y el próximo
  cambio de fase de las cajas que se ven.
- **Legible a tres metros**: letra de la escala `--letra-pared-texto`, `--letra-pared-titulo`
  y `--letra-pared-cifra` (y `--letra-pared-mosaico`, menor, en el mosaico) de `:root`, que crece con la ventana (más con el alto) y nunca baja
  del título de la escala normal; en su hoja (`paginas/pared.css`) no se usa otra
  (`tests/escalas.test.ts`). Colores de los tokens, en los dos temas.
- **Si no caben todas las cajas** (columnas de al menos 26 rem), enseña un grupo cada vez y
  pasa al siguiente cada 20 s, con el indicador «● ○ Cajas 1–2 de 4 · página 1 de 2». Con
  «reducir movimiento», el cambio es de golpe. Sin JavaScript van todas, una tras otra.
- **Mosaico, para muchas cajas** (`?densidad=mosaico`). Una tesela por caja con su estado, su
  nombre, las tres medidas (▲ ▼ si están fuera de consigna) y, en una línea, lo que le pasa. El
  número de columnas sale del hueco (`columnasMosaico`): a 1920 × 1080 y a 2560 × 1440 caben 40
  cajas de una vez, sin rotar (`tests/e2e/muchas-cajas.e2e.ts`). Las que piden algo van primero y
  destacadas: las graves en rojo, luego los avisos y las pausas en ámbar. Arriba, en vez de la lista
  de urgencias, una línea dice cuántas hay de cada y cuántas están sin nada pendiente (las «bien» del
  inicio: el estado es el mismo, `estadoDeCaja`; un mantenimiento vencido es un aviso) y, si alguna aún no ha
  dado su primer estado, cuántas van sin datos. Si aun así no caben, rotan solo las que están
  bien y las otras se quedan fijas en todas las páginas (`grupoConFijas`). En el móvil no rota: se
  desplaza. Sin el parámetro, columnas como siempre.
- **Siempre al día y encendida.** Se actualiza sola como el panel (en vivo o cada 5 s), sin
  botón de pausa (la guardada en el dispositivo no cuenta aquí). Si la web deja de
  responder lo dice en una franja roja de lado a lado y se recupera sola al volver. Pide al
  navegador que no apague la pantalla (Screen Wake Lock) y lo vuelve a pedir al volver a la
  pestaña; esa API solo existe con HTTPS o en el propio equipo (`localhost`), así que en
  `http://setops.local` no está y la vista dice cómo configurarlo en el dispositivo (Android:
  Ajustes › Pantalla › Tiempo de espera, o «Pantalla activa» mientras carga en las opciones
  de desarrollo; iPad: Ajustes › Pantalla y brillo › Bloqueo automático › Nunca). Cada minuto
  mueve todo unos píxeles (como mucho 3 en cada sentido) para no marcar la pantalla.
- **En la URL**, para guardar el enlace en el dispositivo: `?tema=claro` u `?tema=auto` (el
  del dispositivo; por defecto, oscuro) y `?cajas=1,3` (ids de las estaciones, en ese orden;
  los que no existen se ignoran), `?zona=<id>` (solo las de esa zona; `0`, las que no tienen; una
  que ya no existe se ignora; con `cajas`, las que cumplen las dos) y `?densidad=mosaico`. Por
  ejemplo `/pared?cajas=2,1&tema=claro` o `/pared?zona=3&densidad=mosaico`.
- **Sesión.** Es la de siempre: con `SETOPS_CLAVE` (ver «Contraseña de acceso», muy
  recomendable si la pantalla está donde pasa gente) se entra una vez en el dispositivo y la
  sesión dura 30 días; pasado ese plazo, o si cambia `SETOPS_CLAVE`, la vista acaba en
  `/entrar` y hay que volver a escribirla. Apúntalo para renovarla antes. No hay forma de
  entrar sin contraseña solo a esta vista.

### Alertas y notificaciones

Un **aviso** dice cómo está la estación ahora mismo; una **alerta** salta cuando algo lleva
mal más que su espera, para no avisar por un parpadeo. Las evalúa el motor de
`src/lib/alertas.ts` en cada vuelta del recolector (cada 10 s) y las guarda en la tabla
`alertas` del SQLite con su estado, **activa** o **resuelta**. Las activas salen en el
centro de alertas, en la tarjeta de la estación y arriba en su panel; el panel lista además
las últimas resueltas («Registro › Alertas»; sin ninguna, un estado vacío lo dice, cuenta las
activas si las hay y enlaza al centro de alertas). Se borran con la estación. Arriba del panel de la estación y en «Cómo
va» del cultivo (`AlertasActivas` con `marcar`), cada alerta nueva lleva «Marcar como vista»
(la acción del centro de alertas); las vistas que siguen activas van juntas en una línea
discreta, con el enlace al centro.

**El título de una alerta** se guarda como lo escribe su regla, en minúscula («toca rellenar el
depósito»), porque también va dentro de frases: lo que mandan los canales de aviso
(«caja1: toca rellenar el depósito») y la nota al callar una regla. Al pintarlo como título pasa
por `tituloAlerta` (`src/lib/titulo-alerta.ts`), que le pone la mayúscula inicial (salvo a «pH», que
no pasa a «PH»), y sale igual
en el centro de alertas (activas, pospuestas y resueltas), en los avisos del panel, en
«Mantenimiento», en «Qué toca ahora» y el estado de cada caja, en «Lo último» y `/actividad`
en la vista de pared y en el aviso que agrupa varias cajas. Ningún sitio la arregla por su cuenta.
Debajo del título, el mensaje pasa por `detalleAlerta` (el mismo archivo), que le quita lo que
repite del título y deja la cifra o el motivo («3 veces en 1 h: no consigue llegar a la
consigna»). Por los canales, el CSV y la API sale entero, como se guarda. Si una regla nueva
escribe un mensaje que empieza por decir su título, añádelo a `REPETICIONES`.

**Centro de alertas** (`/actividad/alertas`, la pestaña «Alertas» de Actividad;
`src/lib/centro-alertas.ts`). Todas las alertas de todas las cajas en un sitio; la insignia de
la barra lleva a él. Cada tarjeta lleva el tono de su gravedad mientras sigue en pie (nueva o
vista): la grave, el borde de peligro (`tarjeta-peligro`); la de aviso, el de aviso
(`tarjeta-aviso`); la pospuesta, ninguno (`varianteTarjetaAlerta`). El chip «Grave» o «Aviso»
dice lo mismo con palabras. Cada alerta tiene uno de cuatro estados:

| Estado | Qué es | Cuenta en la insignia y en «Qué toca ahora» |
|---|---|---|
| **Nueva** (`activa`) | La condición se cumple y nadie la ha marcado | Sí |
| **Vista** | Alguien pulsó «Marcar vista» (o «Marcar todas vistas»). Solo dice que ya se sabe: verla no la arregla | Sí |
| **Pospuesta** | Se pospuso y aún no ha llegado su hora (`pospuesta_hasta`) | No, hasta esa hora |
| **Resuelta** | La condición ha desaparecido. Lo decide el motor, nunca un botón | No |

- **Por caja**: las activas van en un grupo plegable por caja, primero las que tienen algo grave,
  con cuántas son («2 graves y 1 aviso, 3 sin ver») y **«Marcar vistas las de esta caja»**, que
  marca las que se ven en su grupo (con una sola sin ver, basta el «Marcar vista» de su tarjeta). Con más de tres cajas con alertas, solo salen abiertas las que
  tienen alguna grave. Se filtran por caja, zona y texto (ver «Zonas», el filtro común), también
  las pospuestas; con un filtro puesto no sale «Marcar todas vistas», que alcanzaría a las que no
  se ven.
- **Posponer**: 1 hora, hasta mañana o hasta un día (las dos últimas vuelven a las 8:00 de
  `SETOPS_TZ`; como mucho 90 días). Mientras dura, la alerta no cuenta en la insignia de la
  barra ni en «Qué toca ahora», ni sale en la tarjeta de su caja, en su panel, en la pared ni
  en «Cómo va» del cultivo. Al llegar la hora **vuelve sola** como nueva: «pospuesta» es solo
  una fecha en el futuro, no hay nada que ejecutar. Si lo que la causaba desaparece antes,
  **pasa a resuelta** como cualquier otra. «Reanudar» la devuelve antes de tiempo.
- **Posponer y los canales de aviso.** Posponer en la web calla el recordatorio de cada 6 h de
  una alerta de gravedad «aviso» mientras dure el plazo (al vencer, el recordatorio que
  tocaba sale entonces). Una alerta **grave se sigue recordando por el canal** aunque se
  posponga, salvo que se marque «Silenciar también los recordatorios por el canal de aviso»
  al posponerla (la casilla solo sale en las graves y con algún canal configurado). El aviso
  de que se ha resuelto sale siempre.
- **Mantenimiento.** Los avisos de mantenimiento («toca limpiar la caja») son alertas de la
  regla `mantenimiento` y salen aquí con **Apuntarlo** (lo apunta como hecho hoy, lo que
  resuelve la alerta y da por hecha su tarea) y **Crear tarea** (una por aviso; si ya la
  tiene, enlaza a Tareas). La nota y el repuesto del inventario siguen en «Mantenimiento» de
  la estación.
- **Resueltas**: el historial de las últimas 200 de todas las cajas en una tabla que se
  busca, se filtra por gravedad y se ordena, con lo que **duró** cada una (desde que empezó
  la condición hasta que desapareció).
- **No avisar más de esto en una caja** (`src/lib/alertas-calladas.ts`, tabla
  `alertas_calladas`). `SETOPS_ALERTA_*=no` apaga una regla en todas las cajas y pide
  reiniciar; esto la apaga solo en una: la caja del garaje con poca cobertura, la sonda que
  siempre marca de más. Cada alerta que se puede callar lleva «No avisar más de esto en
  caja1», con confirmación (el modal con JavaScript; sin él, un desplegable con «Sí, no avisar
  más»). El formulario solo lleva el `id` de la alerta: la caja y la regla salen de la base.
  Solo se callan las reglas que **nunca son graves**: `humedad`, `temperatura`, `co2`,
  `tiempo_maximo`, `reinicios_repetidos`, `sensor_congelado`, `sensores_discrepan`, `clima_discrepa`,
  `co2_no_baja`, `wifi_debil`, `sustrato_caliente`, `atomizadores_forzados`, `sin_hora`, `limite_cerca`,
  `luz_cortada`, `luz_no_medida`, `luz_inesperada`, `dli_fuera`, `suelo_seco`, `agua_fuera`, `agua_sin_calibrar`, `agua_critica`, `riego_tope` y `co2_tope`.
  **No se pueden callar** `desconectada`, `bomba_bloqueada`, `riego_bloqueado`, `co2_bloqueado`, `co2_peligroso`, `limite_critico`, `clima_en_desacuerdo` ni `reinicio` (graves),
  `fallo_sensor` (grave salvo en la sonda del sustrato, el sensor de luz, el segundo sensor de clima, las sondas de humedad del suelo, las de pH y conductividad del agua, el deshumidificador que no baja la humedad y el aparato de frío que no baja la temperatura, y se calla la regla entera) ni
  `mantenimiento` (se quita apuntándolo o con su recordatorio); el botón no sale en ellas y
  `callarRegla` las rechaza aunque el formulario venga manipulado. Y aunque alguien escriba
  la fila a mano en la base, el motor no la tiene en cuenta. Callar no resuelve la alerta a
  mano: en su siguiente vuelta (10 s) el motor quita de esa caja las condiciones de la regla
  y la da por evaluada (también con la caja sin responder), así que la alerta activa **pasa a
  resuelta** (con su aviso de resuelta por el canal) y no vuelve a saltar ahí; en las demás
  cajas sigue igual. En «Configuración» de la estación, **Alertas de esta caja** lista lo
  callado, desde cuándo y lo que decía la alerta entonces, con **Volver a avisar** (un
  formulario por regla): la regla se evalúa otra vez y **su espera empieza de cero** desde ese
  momento, también en las que traen su propio «desde» (`sin_hora`, `reinicios_repetidos`).
  «Diagnóstico» de la caja dice de qué no avisa. Lo callado se borra con la estación.
- Las acciones son formularios (funcionan sin JavaScript), piden sesión y en la demo no
  escriben. La API de lectura y las métricas siguen contando las pospuestas como activas y
  dicen hasta cuándo lo están en `pospuesta_hasta`; además las cuentan aparte
  (`resumen.alertas_pospuestas`, `pospuestas` y `setops_alertas_pospuestas`, en
  `docs/api-web.md`), para que un panel pueda restarlas y ver el número de la insignia.

| Regla | Salta cuando… | Se resuelve cuando… | Variable (por defecto) |
|---|---|---|---|
| Sin conexión | la estación lleva sin responder más de 5 min | vuelve a responder | `SETOPS_ALERTA_DESCONEXION_MIN` (5) |
| Fallo de sensor | un fallo de `fallos` de `/api/estado` lleva activo más de 5 min (cuenta lo que dice la estación en `desde_s`). Un máximo que ventilar no baja (`humedad_maxima`, `temperatura_maxima`) también, con gravedad «aviso» y el título «ventilar no baja la humedad» (o «la temperatura»). También los actuadores sin efecto (`sin_efecto`), con la clave del actuador, y el depósito sin agua (`sin_agua`, clave `deposito`, título «depósito sin agua»; no salta con la caja fuera de servicio) | el sensor vuelve a leer, el actuador vuelve a tener efecto o el depósito vuelve a tener agua. El fallo de la sonda del sustrato (`sensor: "sustrato"`) entra aquí con gravedad «aviso» y el título «fallo de la sonda del sustrato»: solo informa, la caja no se queda sin control | `SETOPS_ALERTA_SENSOR_MIN` (5) |
| Humedad o temperatura fuera de consigna | el valor de control lleva más de 30 min seguidos por debajo de objetivo − banda o por encima de objetivo + banda; con ese lazo sin regular, solo por encima de su máximo que ventila, si lo tiene | vuelve a la banda (o baja del máximo) | `SETOPS_ALERTA_CONSIGNA_MIN` (30) |
| CO₂ por encima del máximo | lleva más de 30 min seguidos por encima de `co2.maximo_ppm` | baja del máximo | `SETOPS_ALERTA_CONSIGNA_MIN` (30) |
| Límite crítico de la especie (`limite_critico`, clave `<magnitud>:<especie>:<fase>`) | la temperatura, la humedad, el VPD o el CO₂ pasan del crítico (mínimo o máximo) de la fase en curso de algún cultivo de la caja, mande o no, durante los minutos que esa fase aguanta; si no los dice, 15 min. **No mira la consigna ni si ese lazo regula**. Gravedad «grave»: dice qué cultivo, cuánto se mide y cuál es el límite. Los cultivos de la misma especie y fase van en una sola. En pausa de mantenimiento, sin conexión o sin lectura el tiempo no cuenta, pero lo que llevaba no se pierde. Con la caja fuera de servicio no salta. Sin límites en la especie (las de serie no los llevan) no hay nada que vigilar | vuelve dentro con 0,5 °C, 2 % de humedad, 0,05 kPa o 100 ppm de margen (menos si los dos límites están muy juntos); también si el cultivo se cierra, se traslada o cambia de fase, o la caja queda fuera de servicio | `SETOPS_ALERTA_CRITICO_MIN` (15; solo para las fases que no dicen cuánto aguantan; `no` apaga la regla entera) |
| Cerca del límite crítico (`limite_cerca`, clave `<magnitud>:<especie>:<fase>`) | la temperatura o la humedad aún están dentro del límite crítico, pero al ritmo que llevan lo pasan en menos de 90 min. Gravedad «aviso»: dice cuánto se mide, el ritmo por hora, el límite y el tiempo estimado. Sale de la última hora de lecturas por minuto (ver «Aviso anticipado», abajo), como mucho una vez por minuto; con menos del 90 % de esos minutos no hay veredicto. En pausa de mantenimiento, sin conexión o sin lectura ni salta ni se resuelve; con la caja fuera de servicio no salta | deja de acercarse, o le falta más de vez y media el plazo; también si el cultivo se cierra, se traslada o cambia de fase, o la caja queda fuera de servicio. Si acaba en `limite_critico`, esta la sustituye: se resuelve sin mandar otro mensaje | `SETOPS_ALERTA_ANTICIPADO_MIN` (90; mínimo 5; `no` la apaga) |
| *(consigna y límite crítico a la vez)* | mientras la crítica de una variable está activa, la de consigna de esa variable no manda mensajes: ni salta, ni se recuerda, ni avisa de que se ha resuelto. Si la de consigna ya había salido antes, la crítica sí llega | | |
| *(las tres de consigna)* | en pausa de mantenimiento (`pausa.activa`) no se evalúan: los 30 min empiezan de cero al terminar la pausa | una alerta ya activa no se resuelve durante la pausa | |
| *(caja fuera de servicio)* | con `fuera_de_servicio: true` en `/api/estado` no saltan las de humedad, temperatura y CO₂, ni la del límite crítico ni su aviso anticipado, ni la de actuador en tiempo máximo, ni la de actuador sin efecto: la caja no regula a propósito. Las de **sin conexión**, **fallo de sensor** y **reinicio** siguen: la placa sigue encendida y midiendo, y conviene saberlo antes de volver a usarla | las de clima y de actuadores que estuvieran activas se resuelven al ponerla fuera de servicio (no se repiten durante semanas); al reactivarla las esperas empiezan de cero | |
| Actuador en tiempo máximo | un mismo actuador llega a `tiempo_maximo` 3 veces en una hora (se cuentan sus eventos `tiempo_maximo` del registro). Vale para cualquier salida, también las añadidas, y el mensaje dice lo que preocupa según su función (lo que regula una variable no llega a la consigna; la luz o la recirculación no se apagan; la bomba no llena) | hay menos de 3 en la última hora | `SETOPS_ALERTA_TIEMPO_MAXIMO_VECES` (3) y `SETOPS_ALERTA_TIEMPO_MAXIMO_VENTANA_MIN` (60) |
| Reinicio por perro guardián o caída de tensión | `diagnostico.motivo_reinicio` es `perro_guardian` o `caida_tension` y la estación lleva menos de 30 min en marcha; sin espera | aguanta 30 min sin volver a reiniciarse | `SETOPS_ALERTA_REINICIO_MIN` (30) |
| Reinicios repetidos (`reinicios_repetidos`) | hay más de 3 eventos `reinicio` en las últimas 24 h (del registro de arranques de la placa o, con un firmware sin él, de la bajada de `uptime_s`); gravedad «aviso», sin espera. Sale de los eventos: se evalúa aunque la estación no responda o esté fuera de servicio | quedan 3 o menos en las últimas 24 h | `SETOPS_ALERTA_REINICIOS_VECES` (3; entero, desde 1) |
| Sensor congelado (`sensor_congelado`, clave `humedad` o `temperatura`) | la humedad o la temperatura de control repiten exactamente el mismo valor en todas las lecturas por minuto de los últimos 45 min y en ese tiempo ha estado encendido algún actuador de esa magnitud (un atomizador para la humedad, un calentador para la temperatura; también los añadidos de esa función) | una lectura distinta, o sin valor (eso ya es un fallo de sensor) | `SETOPS_ALERTA_CONGELADO_MIN` (45; mínimo 5) |
| Los sensores discrepan (`sensores_discrepan`) | la temperatura del SHT45 y la del SCD40 se llevan más de 3 °C durante 30 min seguidos. La humedad no se compara: el SCD40 mide mal por encima del 90 % | vuelven a estar a 3 °C o menos | `SETOPS_ALERTA_DISCREPANCIA_MIN` (30) |
| Los dos sensores de clima no coinciden (`clima_discrepa`, clave `humedad` o `temperatura`) | la caja lleva segundo sensor de temperatura y humedad (`sensores.clima_2`, firmware 0.48.0) declarado **en la caja** y, en al menos el 90 % de las lecturas por minuto de los últimos 30 min, el segundo y el principal se llevan más de lo que admite la exactitud de los dos modelos juntos, siempre hacia el mismo lado (`src/lib/contraste-clima.ts`). Humedad: exactitud del principal + la del segundo (SHT45 2, SHT31 2,5, BME280 3 puntos), y 3 puntos más con los dos por encima del 80 %, que es el desvío que la hoja de datos del SHT45 admite tras 60 h en humedad alta; un SHT45 con un SHT31 discrepan a partir de 4,5 puntos, o de 7,5 en la zona húmeda. Temperatura: exactitud de los dos (0,2, 0,3 y 1 °C) + 0,5 °C por no estar en el mismo punto. Un pico (la niebla que le da a uno, la puerta abierta) no llena la ventana y no avisa. Gravedad «aviso»: la caja sigue regulando con el principal, y el aviso no dice cuál de los dos miente. Con un sensor caído o sin lecturas suficientes de los dos no hay veredicto (ni salta ni se resuelve). El segundo sensor declarado fuera de la caja (`exterior`) no se compara | menos del 90 % de la ventana se pasa del umbral; también si la caja deja de llevar el segundo sensor o pasa a estar fuera | `SETOPS_ALERTA_CONTRASTE_MIN` (30; mínimo 5) |
| Sensores de clima en desacuerdo (`clima_en_desacuerdo`, clave `humedad` o `temperatura`) | lo mismo que la anterior, en una caja que además frena con los dos sensores la niebla y el calor (capacidad `desacuerdo_clima`, firmware 0.50.0: `/api/estado` trae el grupo `desacuerdo_clima`). En esas cajas **sustituye** a `clima_discrepa`, que no se emite. Salta con la misma ventana de la web o en cuanto la placa da el desacuerdo por sostenido (`en_desacuerdo`, 10 min seguidos), lo que llegue antes. Gravedad «grave»: dice las dos lecturas, la diferencia y el umbral, qué se está frenando ahora mismo (los atomizadores o los calentadores, por su nombre) y qué hacer (secarlos, contrastarlos con la prueba de la sal, corregir o cambiar el que miente). No se puede callar en una caja | la ventana deja de pasarse del umbral y la placa ya no lo da por sostenido; también si la caja deja de llevar el segundo sensor en la caja | la misma, `SETOPS_ALERTA_CONTRASTE_MIN` |
| El CO₂ no baja (`co2_no_baja`) | el ventilador (el más encendido de cada minuto entre el de siempre y los de renovación añadidos) ha estado encendido más del 80 % de los últimos 30 min y el CO₂ no ha bajado 50 ppm entre la primera lectura de ese tiempo y la última (filtro saturado o ventilador parado). Por debajo de 600 ppm no salta: cerca del aire de fuera no puede bajar más | el CO₂ baja 50 ppm o el ventilador descansa | `SETOPS_ALERTA_CO2_NO_BAJA_MIN` (30; mínimo 5) |
| Bomba de rellenado bloqueada (`bomba_bloqueada`) | el fallo `{"sensor": "rellenado", "codigo": "sin_efecto"}` de `/api/estado`: la bomba agotó su tiempo sin que el flotador dijera agua, pasó de sus llenados al día o se reinició llenando. Gravedad «grave», sin espera; el mensaje dice la causa y qué revisar. No sale además como fallo de sensor. Con la caja fuera de servicio no salta | se rearma (en «Configuración», «Luz, aire y bomba») | `SETOPS_ALERTA_BOMBA_MIN` (0) |
| Riego bloqueado (`riego_bloqueado`) | el fallo `{"sensor": "riego", "codigo": "sin_efecto"}`: dos riegos seguidos sin que suba la humedad del suelo, o la placa no entiende lo que tenía guardado. Gravedad «grave», sin espera; el mensaje dice la causa y qué mirar. Con la caja fuera de servicio no salta | se quita el bloqueo (en «Mantenimiento», «Riego») | `SETOPS_ALERTA_RIEGO_MIN` (0; `no` apaga esta y la siguiente) |
| Riego en su tope diario (`riego_tope`) | el fallo `{"sensor": "riego", "codigo": "tope_diario"}`: hoy no cabe otra dosis. Gravedad «aviso», sin espera. Con la caja fuera de servicio no salta | empieza el día siguiente, o se sube el tope | la misma |
| Válvula de CO₂ bloqueada (`co2_bloqueado`) | el fallo `sin_efecto` de la válvula de CO₂: cinco pulsos seguidos sin que suba el CO₂ (botella vacía o fuga), o la placa no puede leer o guardar lo dosificado. Gravedad «grave», sin espera; el mensaje dice la causa y qué mirar. Con la caja fuera de servicio no salta | se quita el bloqueo (en «Mantenimiento», «CO₂») | `SETOPS_ALERTA_CO2_VALVULA_MIN` (0; `no` apaga esta y la siguiente) |
| CO₂ en su tope diario (`co2_tope`) | el fallo `tope_diario` de la válvula de CO₂: hoy no cabe otro pulso. Gravedad «aviso», sin espera. Con la caja fuera de servicio no salta | empieza el día siguiente, o se sube el tope | la misma |
| Demasiado CO₂ (`co2_peligroso`) | el fallo `co2_peligroso`: la caja de una válvula de CO₂ ha pasado de 2000 ppm y el gas puede estar llenando la habitación («ventila la habitación»). Gravedad «grave», sin espera, también en pausa y fuera de servicio. **No se puede apagar, callar ni posponer**, y se recuerda cada 6 h como mucho aunque los recordatorios estén apagados | la caja baja de 1900 ppm | ninguna |
| Sin hora (`sin_hora`) | el fallo `{"sensor": "hora"}`: la placa lleva sin hora de pared desde que arrancó y tiene alguna luz montada, así que la luz está apagada. La web se la pone tras cada sondeo: si dura, falla el `PUT /api/hora` (token, zona). Gravedad «aviso». Con la caja fuera de servicio no salta | la placa tiene hora | `SETOPS_ALERTA_SIN_HORA_MIN` (15) |
| Luz apagada por temperatura (`luz_cortada`) | el fallo `{"sensor": "<id de la luz>", "codigo": "sobretemperatura"}`: la caja ha pasado de `luz.corte_c` dentro del horario de la luz y lleva 10 min así. Una por luz, gravedad «aviso»; no sale además como fallo de sensor. Con la caja fuera de servicio no salta | la luz vuelve (2 °C por debajo del corte) o acaba su horario | `SETOPS_ALERTA_LUZ_CORTADA_MIN` (10) |
| Sustrato caliente (`sustrato_caliente`) | la sonda del sustrato (`sensores.sustrato`, solo en las cajas que la llevan) pasa de 30 °C durante 30 min seguidos: el micelio se calienta al colonizar aunque el aire esté en consigna. Gravedad «aviso». Sin sonda o con la sonda caída no hay veredicto (ni salta ni se resuelve); con la caja fuera de servicio no salta y se resuelve lo activo | baja a 30 °C o menos | `SETOPS_ALERTA_SUSTRATO_C` (30) y `SETOPS_ALERTA_SUSTRATO_MIN` (30) |
| Luz encendida que no se mide (`luz_no_medida`) | en una caja con sensor de luz (`sensores.bh1750`), alguna luz lleva 15 min seguidos encendida y se miden menos de 100 lx: foco fundido, cable, relé o el sensor tapado. Gravedad «aviso». Con todas las encendidas por debajo del 20 % de brillo (amanece o atardece), con el sensor caído o en pausa no hay veredicto. De noche tampoco: sigue activa hasta que se vuelva a medir luz, en vez de saltar otra vez cada día. Si la luz está apagada por falta de hora o por temperatura, avisan `sin_hora` y `luz_cortada` | se mide luz con ella encendida; también si la caja deja de llevar el sensor o la luz, o queda fuera de servicio | `SETOPS_ALERTA_LUZ_MEDIDA_MIN` (15; `no` apaga esta y la siguiente) y `SETOPS_ALERTA_LUZ_LUX` (100; también es el umbral de las horas de luz del día) |
| Luz medida con la luz apagada (`luz_inesperada`) | la contraria: todas las luces de la caja llevan 15 min apagadas y se miden 100 lx o más: relé pegado o luz de fuera. Gravedad «aviso». En pausa de mantenimiento no cuenta (la caja está abierta). Si en la tuya entra luz de la habitación, sube el umbral o cállala en esa caja | se deja de medir luz con ellas apagadas, o por lo mismo que la anterior | las mismas |
| Luz diaria fuera de lo que pide la fase (`dli_fuera`) | los 3 últimos días cerrados, seguidos, la luz diaria estimada (DLI, ver «Luz diaria (DLI)») quedó por debajo o por encima del rango que la especie de un cultivo de la caja dice para su fase. Gravedad «aviso»; una por especie y fase, con los tres valores, de dónde salen y el rango. Hoy no cuenta, ni los días de antes de que el cultivo llegara a la caja o a la fase, ni un día incompleto (salvo que ya pase del máximo). Se mira también sin conexión | un día entero queda dentro del rango, el cultivo cambia de fase o se va, o la caja queda fuera de servicio; con un día sin datos sigue como estaba | `SETOPS_ALERTA_DLI_DIAS` (3 días; `no` la apaga) |
| Suelo seco (`suelo_seco`, clave la sonda) | la humedad del suelo de una sonda calibrada (`sensores.suelo_1` o `suelo_2`) lleva 30 min por debajo del 30 %: toca regar a mano o, si la caja tiene el riego encendido, mirar por qué no ha regado. Gravedad «aviso». Con la sonda en fallo no hay veredicto (ni salta ni se resuelve): eso es un `fallo_sensor` | sube 3 puntos por encima del umbral; también si la caja deja de llevar la sonda, se borra su calibración o queda fuera de servicio | `SETOPS_ALERTA_SUELO_PCT` (30) y `SETOPS_ALERTA_SUELO_MIN` (30) |
| Agua fuera de su franja (`agua_fuera`, clave `ph` o `ec`) | el pH o la conductividad del agua lleva 30 min fuera de la franja del perfil de la fase en curso; dice hacia dónde y que la caja no la corrige. Gravedad «aviso». Sin franja, no salta; con la sonda en fallo o sin calibrar no hay veredicto | vuelve a entrar en la franja con 0,1 de pH o 50 µS/cm de margen; también si el perfil deja de tener franja, la caja deja de llevar la sonda o queda fuera de servicio | `SETOPS_ALERTA_AGUA_MIN` (30) |
| Sonda del agua sin calibrar (`agua_sin_calibrar`, clave `ph` o `ec`) | la sonda dice que tiene 0 puntos de calibración durante 60 min. Gravedad «aviso» | se calibra, o la caja deja de llevarla | `SETOPS_ALERTA_AGUA_SIN_CALIBRAR_MIN` (60) |
| Agua fuera del límite crítico de la especie (`agua_critica`, clave `<ph o ec>:<especie>:<fase>`) | el pH o la conductividad pasan del crítico (mínimo o máximo) de la fase en curso de algún cultivo que está dentro de la caja, mande o no, durante los minutos que esa fase aguanta, o 60 si no lo dice. Dice el cultivo, lo que se mide y el límite, y que la caja no la corrige. Gravedad **«aviso»**, no grave como `limite_critico`: la sonda mide el agua del depósito y no la de la maceta, el agua cambia despacio, se corrige a mano y una sonda de pH deriva; así se puede callar en una caja. Solo con la sonda montada, sin fallo y calibrada: en fallo, o sin saber aún sus puntos, no hay veredicto (ni salta ni se resuelve, y ese rato no cuenta ni borra la espera); sin calibrar no avisa (lo dice `agua_sin_calibrar`). No depende de la franja del perfil. Al arrancar la web la espera se recupera de las lecturas guardadas, y en pausa se queda como estaba | vuelve dentro con 0,1 de pH o 50 µS/cm de margen; también si la caja deja de llevar la sonda, se queda sin calibrar, queda fuera de servicio, o el cultivo cambia de fase, sale de la caja o se cierra | `SETOPS_ALERTA_AGUA_CRITICA_MIN` (60; `no` la apaga también en las fases que dicen cuánto aguantan) |
| WiFi débil (`wifi_debil`) | `wifi_rssi_dbm` lleva 30 min seguidos por debajo de −80 dBm | vuelve a −80 dBm o más | `SETOPS_ALERTA_WIFI_MIN` (30) |
| Atomizadores forzados (`atomizadores_forzados`) | en las últimas 3 h los atomizadores (todos, también los añadidos: se suman sus minutos) han estado encendidos más del doble que la mediana de esas mismas 3 h en los 7 días anteriores con la misma consigna de humedad (`hr_objetivo_pct`): aviso temprano de depósito bajo o de fuga de humedad. Hacen falta al menos 3 días comparables y 10 min de atomizador en las 3 h | dejan de pasar del doble, o cambia la consigna | `SETOPS_ALERTA_ATOMIZADORES_VECES` (2; es el factor, no minutos, y tiene que ser mayor que 1) |
| Mantenimiento (`mantenimiento`, clave el tipo: `deposito`, `limpieza_deposito`, `filtro`, `discos`, `calibracion_co2`, `calibracion_ph`, `calibracion_ec`, `contraste_humedad` o `limpieza`) | el uso desde el último mantenimiento de ese tipo pasa su recordatorio (ver «Mantenimiento» en «Panel e histórico»); gravedad «aviso», sin espera. Sale de lo guardado y de la fecha, no del estado en vivo: se evalúa aunque la estación no responda o esté fuera de servicio, como mucho una vez por minuto y estación | se pulsa «Hecho hoy» en esa tarea (se resuelve al momento), o el recordatorio sube o se quita | `SETOPS_MANTENIMIENTO_FILTRO_H` (500), `SETOPS_MANTENIMIENTO_DISCOS_H` (3000), `SETOPS_MANTENIMIENTO_CALIBRACION_DIAS` (180), `SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS` (60), `SETOPS_MANTENIMIENTO_CONTRASTE_HUMEDAD_DIAS` (180), `SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS` (30); el depósito, por caja |
| *(las cinco anomalías)* | son de gravedad «aviso». Sensor congelado, CO₂ que no baja y atomizadores forzados leen las lecturas por minuto guardadas (tabla `lecturas`) y se evalúan como mucho **una vez por minuto** y estación, no en cada vuelta; sin lecturas en al menos el 90 % de los minutos de su ventana no hay veredicto (ni saltan ni se resuelven) | con la caja fuera de servicio esas tres se resuelven (dependen de un actuador); las de sensores que discrepan y WiFi débil siguen | |

Las esperas van en minutos y admiten decimales (`0` = sin espera); `no` apaga la regla en
todas las cajas (para una sola, «No avisar más de esto en una caja», arriba). Un
valor que no vale deja el de por defecto y un aviso en el registro del servidor. Detalles
que conviene saber:

- Con la estación caída no hay datos nuevos: las alertas de sensor, consigna, reinicio y
  anomalías que estuvieran activas siguen activas (no se dan por resueltas) y lo que
  estaba esperando empieza de cero cuando vuelve. Lo mismo si falta la lectura de ese valor.
- Los umbrales de las anomalías (3 °C, 80 % y 50 ppm, −80 dBm, 3 h y 7 días) son
  constantes de `src/lib/alertas.ts`: solo la ventana, la espera o el factor de cada una
  van por variable. Las tres que leen `lecturas` llevan su ventana en los datos y no
  vuelven a contar al reiniciar la web; una retención de menos de 8 días
  (`SETOPS_RETENCION_DIAS`) deja sin días con los que comparar a la de los atomizadores.
- Una alerta de consigna usa las consignas que el recolector lee de la estación cada
  minuto; un firmware sin `diagnostico` nunca da la de reinicio.
- La fase en curso de un cultivo se casa con las de su especie (`src/lib/limites-caja.ts`) por el
  nombre; si no coincide, por el perfil que lleva, si solo una fase lo sugiere; y si la especie
  tiene una sola fase, es esa. Si no se sabe en cuál está, su límite crítico **no se vigila**: pon
  a las fases de la especie el mismo nombre que a las de la receta. Tampoco se vigila mientras el
  cultivo pasa una fase fuera de la caja.
- Lo que aún está esperando vive en memoria: al reiniciar la web, las esperas de consigna
  y de desconexión vuelven a contar. La del límite crítico, que puede ser de horas, se recupera de
  las lecturas guardadas (hasta la última pausa, el último cambio de fase o un hueco de más de
  10 min). Las alertas ya activas se conservan y se resuelven
  solas si ya no se cumplen.
- Con `SETOPS_RECOLECTOR=no` no hay vueltas del recolector y no se evalúa ninguna.

**Aviso anticipado** (`limite_cerca`, `src/lib/aviso-anticipado.ts`). Con las lecturas por minuto de la
última hora estima hacia dónde va la temperatura o la humedad y cuánto falta para el límite crítico:

- El ritmo es la mediana de las pendientes entre cada dos lecturas de la última media hora: un pico no la
  mueve. Los tres tercios de la hora tienen que ir hacia el mismo lado, y lo recorrido, pasar de 0,5 °C
  o 2 % y del vaivén que hacen los actuadores.
- No cuenta lo que la caja hace a propósito: ir hacia su objetivo, ni llegar a donde empieza a corregir
  (el borde de la banda, el máximo que ventila) si lleva con qué.
- Si cada tramo recorre menos que el anterior y a ese paso se queda antes del límite, no avisa. Tampoco si
  frena con lo que la corrige trabajando.
- Un aviso ya dado se queda mientras se siga acercando, para no salir varias veces en la misma subida.
- No ve lo que pasa en menos de una hora (la puerta abierta, una pausa del compresor), ni mira las
  lecturas de antes de una pausa de mantenimiento o de un cambio de fase. Para eso está `limite_critico`.

Lo que da contra las cajas del simulador (`npx tsx scripts/ensayar-aviso-anticipado.ts`, alrededor de un
minuto; los ensayos, en `simulador/ensayo-aviso.ts`). Un acierto es un aviso tras el que se pasó del límite
en menos de vez y media el plazo; «veces que pasó» solo cuenta las que venían de una hora dentro. Si
tocas la regla, vuelve a pasarlo. Tests en `tests/aviso-anticipado.test.ts` y
`tests/aviso-anticipado-ensayo.test.ts`.

| Ensayo | Días | Avisos | Aciertos | Veces que pasó del límite | Avisadas antes | Antelación (min) |
|---|---|---|---|---|---|---|
| `sana-setas`: caja de setas sana, bien cerrada, con calentador y ciclo de día y noche fuera | 7 | 0 | 0 | 0 | 0 | — |
| `setas-aire-seco`: la misma con fugas: la niebla no puede con el aire de fuera y la humedad va de 45 a 92 % | 7 | 9 | 9 | 0 | 0 | — |
| `sana-juguete`: la caja de siempre del simulador | 7 | 0 | 0 | 0 | 0 | — |
| `armario-plantas`: armario de albahaca con un foco que calienta: calor y humedad altos de día, y el CO₂ por debajo del de fuera | 7 | 0 | 0 | 0 | 0 | — |
| `propagador`: esquejes bajo una cúpula: sin atomizadores, ventilador ni sensor de CO₂, la humedad la guarda la tapa | 7 | 0 | 0 | 0 | 0 | — |
| `microgreens`: bandejas de microgreens recién destapadas bajo una tira LED: crecen en pocos días y cada vez transpiran más | 7 | 0 | 0 | 0 | 0 | — |
| `verano-pasa`: verano caluroso, 22 a 34 °C fuera, sin aparato de frío; límite 30 °C | 7 | 7 | 7 | 7 | 7 | 83 a 95 |
| `verano-roza`: verano caluroso, 20 a 29,5 °C fuera: se queda a medio grado del límite de 30 °C | 7 | 5 | 0 | 0 | 0 | — |
| `verano-justo`: verano caluroso, 20 a 31,5 °C fuera: pasa del límite por poco | 7 | 7 | 7 | 7 | 7 | 102 a 107 |
| `verano-con-frio`: el verano de 20 a 31,5 °C con aparato de frío y máxima de 27 °C | 7 | 0 | 0 | 0 | 0 | — |
| `verano-frio-corto`: el verano de 22 a 34 °C con aparato de frío y máxima de 27 °C, que en cada pausa de 10 min del compresor deja subir la caja por encima del límite | 7 | 0 | 0 | 28 | 0 | — |
| `verano-ventila-primero`: el verano de 22 a 34 °C con aparato de frío y máxima de 27 °C, ventilando antes de enfriar: mete aire a 34 °C y pasa del límite a ratos | 7 | 7 | 7 | 7 | 0 | — |
| `invierno-sin-calefaccion`: invierno, 6 a 16 °C fuera, sin calentador; límite 10 °C | 7 | 7 | 7 | 7 | 7 | 81 a 96 |
| `deposito-que-se-vacia`: el depósito se acaba y la humedad cae | 2 | 0 | 0 | 0 | 0 | — |
| `puerta-abierta`: cada 20 min, puerta abierta 3 min | 2 | 0 | 0 | 0 | 0 | — |
| `wifi-inestable`: la caja deja de responder a ratos | 2 | 0 | 0 | 0 | 0 | — |
| `reinicios`: se reinicia cada 10 min | 2 | 0 | 0 | 0 | 0 | — |
| `sensor-intermitente`: lecturas sueltas fallidas | 2 | 0 | 0 | 0 | 0 | — |
| `cable-scl-suelto`: cada 10 min, 2 min sin sensores | 2 | 0 | 0 | 1 | 0 | — |
| `deshumidificador-lleno`: 99 % fuera y el deshumidificador lleno; límite 97 % | 2 | 0 | 0 | 1 | 0 | — |
| `exterior-caluroso`: 32 °C fuera, con aparato de frío | 2 | 0 | 0 | 0 | 0 | — |

**Notificaciones.** Cada alerta se notifica al activarse y al resolverse y, mientras siga
activa, se repite como mucho una vez cada 6 h (`SETOPS_ALERTA_REPETIR_H`, en horas; `no`
para no repetir). Las iguales de varias cajas salen juntas (abajo, «Avisos agrupados y tope
por hora»). Los canales son opcionales y están apagados si falta su variable; **sin
ninguno la web no hace ninguna petición saliente** y las alertas se siguen viendo en ella:

| Variable | Canal | Qué se envía |
|---|---|---|
| `SETOPS_NTFY_URL` | Tema de [ntfy](https://ntfy.sh/), con la dirección completa (`http://ntfy.lan/setops`) | `POST` con el texto en el cuerpo y las cabeceras `Title`, `Priority` (`high` si es grave, `low` en el informe semanal y en el resumen de la mañana) y `Tags` |
| `SETOPS_WEBHOOK_URL` | Webhook genérico | `POST` con JSON: `origen` (`"setops"`), `tipo` (`activada`, `recordatorio`, `resuelta`, `prueba`, `informe`, `tareas`, `regla`, `copia`, `tope` o `parada`), `gravedad` (`aviso` o `grave`), `titulo`, `mensaje`, `ts`, `alerta` (`id`, `regla`, `clave`, `estado`, `desde`, `activada_en`, `resuelta_en`) y `estacion` (`id`, `nombre`, `mac`, `direccion`); las fechas en ISO 8601. Un aviso de varias cajas lleva `alerta` y `estacion` a `null` y `grupo` (`regla`, `cajas`, `alertas`, cada una con los campos de `alerta` más su `estacion`, y `ruta`, la del centro de alertas); el de `tipo: "tope"`, los dos a `null` y `tope` (`avisos`, `por_hora` y `ruta`). `alerta` y `estacion` van también a `null` en la de prueba y `alerta` a `null` en el informe, que lleva además `informe` (`semana` como `2026-W48`, `desde`, `hasta` y `ruta`, la de su página en la web); el resumen de la mañana (`tipo: "tareas"`) lleva `alerta` y `estacion` a `null`, `tareas` (`dia` como `2026-12-01`, `vencidas`, `hoy` y `ruta`) y, opcional, `resumen` con las cuentas de sus otras secciones (`fases`, cambios de fase próximos; `cajas_fuera`, cajas fuera de consigna; `depositos`, agotados o para dos días o menos; `oleadas`, que pueden llegar o se retrasan; y `alertas`, las activas); el aviso de una regla lleva `alerta` a `null`, `estacion` (la caja, o la del cultivo) y `regla` (`id`, `nombre` y `ruta`); el de las copias de seguridad programadas lleva `alerta` y `estacion` a `null` y `copia` (`estado`: `fallida`, con `gravedad: "grave"` y el motivo en `error`, o `recuperada`, con `gravedad: "aviso"` y el `archivo` de la copia buena; y `ruta`, `/sistema#copia`); y el de una parada de la web (`tipo: "parada"`), los dos a `null` y `parada` (`desde` y `hasta`) |
| `SETOPS_TELEGRAM_TOKEN` y `SETOPS_TELEGRAM_CHAT` | Bot de Telegram (hacen falta las dos) | `sendMessage` al chat, con título y texto |

La web es local y no necesita ningún servicio en la nube: **ntfy.sh y Telegram son
servicios externos y opcionales**, y usarlos saca de tu red el nombre de la estación y el
texto de la alerta. La alternativa local es un **ntfy propio** (un contenedor en el mismo
servidor o en la LAN) o un **webhook** a algo tuyo (Home Assistant, Node-RED, un script).
En ntfy.sh los temas son públicos para quien adivine su nombre: usa uno largo y difícil.
Si el ntfy o el webhook piden usuario y contraseña, ponlos en la dirección
(`https://usuario:clave@host/tema`; con un token de ntfy, `https://:tk_…@host/tema`): se
mandan en la cabecera `Authorization`, no en la dirección.

**Avisos agrupados y tope por hora** (`src/lib/avisos-agrupados.ts`). Si cae el WiFi con treinta
cajas sale **un mensaje por canal**, «30 cajas sin conexión: caja1, caja2, caja3 y 27 más», con
el detalle de las diez primeras y el enlace al centro de alertas (con la «dirección de los QR»
de Sistema; sin ella, dice dónde está en la web).

| Variable (por defecto) | Qué hace |
|---|---|
| `SETOPS_ALERTA_AGRUPAR_S` (75) | Segundos que espera un aviso a otros iguales de otras cajas: el mismo tipo (se activa, se recuerda, se resuelve) y la misma alerta. Cuenta desde el primero del grupo. `0` junta solo lo que coincide en la misma vuelta (10 s), sin esperar; `no` manda uno por alerta |
| `SETOPS_ALERTA_TOPE_HORA` (20) | Mensajes de alertas por canal en una hora. `no` lo quita |

- **No esperan**: un fallo grave de sensor o de actuador (también el **depósito sin agua**), la
  **bomba de rellenado bloqueada**, el **sustrato caliente** y el **límite crítico** de un cultivo. Salen en la vuelta en que se
  activan, juntas si coinciden varias cajas. «Sin conexión» y los reinicios son graves pero sí
  esperan: es lo que un corte de red o de luz provoca en todas las cajas a la vez. Los
  recordatorios y las resoluciones esperan siempre.
- Una alerta sola sale con el texto de siempre, al acabar la ventana. Si se resuelve antes, sale
  solo su aviso de resuelta, que dice qué era y cuánto duró.
- Al alcanzar el **tope** sale un solo «Hay N avisos más» con la lista de lo que tocaba enviar;
  lo que llegue después queda pendiente y sale, agrupado, cuando vuelve a haber hueco. Lo que no
  espera a la ventana tampoco espera al tope (pero cuenta en él). El tope es solo de las
  alertas: ni el informe semanal, ni el resumen de la mañana, ni las reglas ni las copias.
- La espera y la cuenta de la hora están en la base (`alertas.aviso_desde` y la clave
  `alertas_envios_hora` de `ajustes_web`): reiniciar la web no las empieza de cero. Posponer,
  callar una regla en una caja y los reintentos funcionan igual con los grupos.

Un envío que falla (o que no responde en 5 s) se apunta en el registro del servidor, no
afecta a los demás canales ni al sondeo y se reintenta en la siguiente vuelta; si sigue
fallando, cada vez más espaciado (hasta cada 10 min), y a las 24 h ese aviso se abandona.
Los valores de estas variables (direcciones, token, chat) no se escriben nunca en el
registro: solo el nombre del canal y el código del error. El botón **Enviar notificación
de prueba** del apartado «Alertas» de **Sistema** (`/sistema`) manda un mensaje por cada canal
configurado y dice cuál ha ido bien.

Junto a ese botón, cada canal dice cómo entrega los avisos de las alertas
(`MotorAlertas.estadoCanales()`): «entrega bien (último envío hace…)», «sin envíos todavía» o,
con un aviso, «falla desde hace…: motivo», con los intentos seguidos y el último envío bueno.
En el centro de actividad (tipo «Canal de aviso», tabla `sucesos_web`) quedan el primer fallo
de cada racha (no cada reintento), la recuperación y cada aviso abandonado a las 24 h, con su
alerta y los canales que no lo recibieron; también, como «Envío abandonado», el informe
semanal o el resumen de la mañana que se quedan sin entregar al acabarse su plazo. Ese estado vive en la memoria del proceso que sondea
las estaciones, el único que envía: tras reiniciar empieza en «sin envíos todavía», y si el
proceso que pinta la página no es el que sondea (un despliegue rodante, o
`SETOPS_RECOLECTOR=no`) lo dice en vez de enseñarlo. La notificación de prueba no cuenta en él. Las variables se leen al arrancar: tras cambiarlas,
reinicia la web.

### Si es setops lo que se para

Las alertas las manda la web. Si se para ella, la Raspberry o el disco, no avisa nadie. Todo esto es
opcional y sin configurar nada no sale ninguna petición:

**Latido** (`src/lib/latido.ts`). Con `SETOPS_LATIDO_URL` (sin definir de fábrica), la web hace un `GET` a
esa dirección cada 2 minutos, y el programa que la recibe avisa cuando deja de llegar. Vale un
monitor *push* de [Uptime Kuma](https://github.com/louislam/uptime-kuma) en otro equipo de la LAN (con un
intervalo de 300 s), healthchecks (periodo de 5 min, propio o en internet) u otro. Ponlo en otro
equipo: en el mismo, se para a la vez.

- **Cuándo late.** Al acabar una vuelta del recolector, solo en el proceso que sondea, y si toda caja
  que responde tiene una lectura guardada en los últimos 3 minutos. Con el recolector parado, el disco
  lleno o la base rota deja de salir aunque la web responda. Una caja apagada no lo para: de eso ya
  avisa la web.
- **No manda datos**: ni cuerpo, ni parámetros, ni nada de la instalación. Con usuario y contraseña en
  la dirección, van en la cabecera `Authorization`.
- **La dirección es un secreto**: no sale en el registro del servidor, en el registro de errores ni en
  ninguna página. Si falla se reintenta cada 30 s, y «Alertas e informe» de Sistema dice el último envío
  bueno, si falla y por qué (`src/app/sistema/estado-latido.tsx`).
- En modo demo no se envía.

**Aviso al volver** (`src/lib/parada.ts`). Tras más de 10 minutos sin sondear, sale por los canales de
aviso «setops ha estado parado de 14:28 a 15:26 (58 min)», y queda en la actividad aunque no haya
canales. La hora de inicio es la última renovación del cerrojo del recolector o, si se paró en orden,
la de la parada. Se mira en cada vuelta: vale también para un equipo suspendido y para una
Raspberry sin reloj que corrige la hora después de arrancar. Sale al minuto de volver y, si la red
aún no está, se reintenta durante 24 h. Al restaurar una copia de la base, cuenta como parada el
tiempo desde que se hizo la copia.

**Home Assistant.** Por MQTT las entidades pasan a no disponibles, y **Integraciones** genera una
automatización que avisa: [docs/home-assistant.md](../docs/home-assistant.md), «Si es setops lo que se para».

Tests: `tests/latido.test.ts`, `tests/parada.test.ts`, `tests/mqtt-home-assistant.test.ts` y, de extremo a
extremo, `tests/e2e/parada-y-latido.e2e.ts`.

### Reglas

Las alertas de arriba son fijas; las **reglas** (`/reglas`, en «Mantenimiento y
configuración»; `src/lib/reglas.ts`, tablas `reglas`, `regla_estados` y `regla_disparos`,
migración 36) las define la persona: «cuando pase esto, haz esto». Se editan con un
formulario (cuándo, dónde y qué hace), sin lenguaje de programación.

- **Cuándo** (una condición por regla): una medida (humedad, temperatura, CO₂, VPD o
  temperatura del sustrato) por encima o por debajo de un valor, o fuera de consigna o por encima
  de su máximo (con la consigna de cada minuto; el VPD y el sustrato no tienen, y sin máximo no se
  cumple), **durante** un tiempo; una salida
  (atomizador A o B, ventilador, calentador, o por función: algún atomizador, algún ventilador
  de renovación, algún calentador, algún ventilador interior o el alumbrado, que cuentan también
  las salidas añadidas) encendida más de un tiempo (encendida al menos
  medio minuto de cada minuto) o sin encenderse en un periodo (hasta 7 días); un suceso (la caja
  deja de responder, se reinicia o se queda sin agua, que salen del registro de eventos; el
  cultivo entra en una fase, o se anota una cosecha o una incidencia, que salen del diario);
  un cultivo que lleva N días en una fase; o N días después del inicio del cultivo o de entrar
  en una fase. La fase se busca por parte de su nombre, sin tildes ni mayúsculas. O una **medida del
  cultivo** (peso, altura…) por debajo o por encima de un valor: el peso de la maceta o del bloque
  dice si toca regar o hidratar. Se mira al apuntarla, en su unidad o en otra que se convierta, y
  solo cuenta si es la más reciente de su ejemplar; cada ejemplar lleva su propio tiempo mínimo.
  Corregir una medida ya apuntada no vuelve a evaluarla.
- **Dónde**: una caja, un cultivo o todos. Una condición de caja con un cultivo de ámbito
  mira la caja en la que está; una de cultivo con una caja, sus cultivos en curso.
- **Qué hace** (una o varias): crear una tarea (con un texto, un tipo y un plazo en días),
  mandar un aviso por los canales de arriba (`tipo: "regla"`) y anotar una nota en el diario
  del cultivo (o de los cultivos en curso de la caja), con la etiqueta «regla». Los textos
  admiten `{caja}`, `{cultivo}`, `{valor}` y `{regla}`. **Una regla no puede encender ni
  apagar actuadores ni cambiar consignas**: el control vive en la caja y sus salvaguardas no se
  rodean desde la web. No hay acción de control ni se va a añadir.
- **No se repite**: las de medida y salida se disparan al cumplirse y no vuelven a hacerlo
  hasta que la condición deja de cumplirse con un **margen** (la medida vuelve al lado bueno al
  menos ese margen: 2 % de humedad, 0,5 °C, 100 ppm de CO₂, 0,05 kPa de VPD por defecto, y se
  cambia en el editor) y se vuelve a cumplir. Las demás, una vez por cada suceso, cada entrada
  en una fase o cada fecha. Además, un **tiempo mínimo entre disparos** para la misma caja o
  cultivo (60 min por defecto).
- Solo cuenta lo que pasa desde que se crea, se edita o se reanuda: una regla nueva no se
  dispara por los sucesos ni las fechas de antes. Una medida que ya lleva el tiempo pedido
  fuera sí, porque la condición se cumple ahora.
- Medidas y salidas salen de las lecturas por minuto guardadas, no del estado en vivo: hace
  falta dato en el 80 % de los minutos y una lectura de los últimos 3 min (con la caja caída
  no se disparan ni se rearman).
- Las evalúa el recolector tras su vuelta, **como mucho una vez por minuto** y solo en el
  proceso que tiene el cerrojo de `src/lib/lider.ts`. Con `SETOPS_RECOLECTOR=no` no se
  evalúan.
- **Registro**: cada disparo queda en la ficha de la regla (`/reglas/<id>`) con cuándo, en qué
  caja o cultivo, el valor y qué hizo cada acción. El aviso se prueba hasta **tres veces** por
  cada canal que falla (a los 30 s y al minuto, sin frenar la evaluación de la vuelta
  siguiente); si aun así no sale, o no hay canales, queda como «Falló» con el motivo. Mientras
  sale se lee «Enviándose…»; si la web se para a medias, una vuelta posterior (pasados diez
  minutos) lo cierra como fallido («Sin confirmar»). Se guardan los últimos 500 de cada regla.
- Se pueden **pausar**, **duplicar** (la copia queda en pausa) y **probar**: «Probar con los
  últimos 7 días» la evalúa contra el histórico con la misma lógica, con las cajas y los
  cultivos de ahora, sin crear ni mandar ni anotar nada (también desde el editor, sin
  guardarla). Borrar una regla se lleva su registro y pide confirmación; lo que ya creó se
  queda.
- Plantillas de partida en `/reglas`: «CO₂ alto media hora → aviso», «tercer día de
  incubación → tarea de revisar», «tercer día de germinación → tarea de revisar»,
  «cosecha anotada → tarea de rehidratar a los 2 días» y «la maceta o el bloque pesa poco →
  tarea de regar o hidratar».

### Informe semanal

`/informes` resume cada estación de lunes a domingo (en la zona de `SETOPS_TZ`): cobertura
de datos, media y extremos de humedad, temperatura y CO₂ con su tiempo en consigna, VPD
medio, horas de cada actuador (con sus encendidos y ciclo de trabajo, lo que destacar de la
actividad y, con el consumo puesto, el agua y la energía estimadas: ver «Actividad de las
salidas» en el explorador), las alertas que saltaron, reinicios, desconexiones y fallos
de sensor, y del cultivo que estaba en marcha, en qué día iba (o si se cerró) y lo
cosechado esa semana. Sale de las mismas cuentas que el clima de un cultivo
(`estadisticasIntervalo`, `src/lib/estadisticas.ts`). Por defecto enseña la última semana
completa; `?semana=AAAA-Www` (semana ISO, `2026-W48`) pide otra, con enlaces a la anterior y
a la siguiente. No está en la cabecera: se llega desde **Sistema** y desde el grupo
la subsección «Registro» de cada estación.

**Envío.** Si hay algún canal de notificación configurado, los **lunes a las 08:00** de
`SETOPS_TZ` la web manda por todos un mensaje de texto por estación con el resumen de la
semana anterior (`tipo: "informe"` en el webhook). Sale **una sola vez**: la última semana
enviada se guarda en la tabla `ajustes_web` (clave `informe_semanal_ultima`) y se apunta
antes de enviar con una sentencia condicional, bajo el cerrojo de la tabla `lider`, así que
ni un reinicio ni dos procesos de un despliegue rodante lo repiten. Si la web estaba
apagada el lunes, lo manda al arrancar mientras no hayan pasado dos días (hasta el
miércoles a las 08:00); después, esa semana se queda sin enviar y sigue en `/informes`.
Un canal que falla se reintenta dos veces (a los 30 s y al minuto); lo que aun así no sale
(qué estación por qué canal) se apunta en `ajustes_web` (clave `informe_semanal_pendiente`)
y se vuelve a probar en las vueltas siguientes del planificador, solo por ese canal y esa
estación, cada vez más espaciado (1, 2, 4, 8 y 16 min, luego cada media hora), hasta el
miércoles a las 08:00. Al acabarse el plazo se abandona y queda un suceso «Envío abandonado»
en la actividad con lo que no se entregó y por qué canal. Las escrituras de esa clave son
condicionales, así que dos procesos no reintentan el mismo envío
(`src/lib/envios-pendientes.ts`). `SETOPS_INFORME_SEMANAL=no` lo apaga;
sin canales no envía nada. Como con las alertas, **ntfy.sh y Telegram sacan de tu red** el
nombre de cada estación, sus medias y lo que se ha cosechado.

### Placa y composición de una estación

La subsección **«Placa y composición»** (`/estaciones/<id>/composicion`) junta lo que antes
eran la subsección «Composición» y la ficha de la placa de `/placas/<id>`, que ahora redirige
aquí (el navegador conserva el ancla: `#correccion`, `#consumo`, `#esquema` y `#salud` son las
mismas secciones; `/placas/<id>/esquema.svg` sigue respondiendo). Ya no hay pestaña «Placa».
Van en este orden: salidas, sensores y cambiar la composición, abiertas; y, **plegadas de
entrada con su resumen**, el esquema de conexión (justo debajo del formulario), los cambios, la
corrección del SHT45 y el consumo (desplegado todo, la página pasaba de 8000 px); «Chip, red y diagnóstico» (`#placa`) pasó a «Diagnóstico» y «Salud en el
último mes» (`#salud`) a «Registro». Todo en **una sola columna**: las tablas y el esquema
necesitan el ancho. Encima, los avisos de la placa, por qué falta su ficha si falta y los
enlaces a otras páginas («Armado» y el equipo en el inventario). A la izquierda, el índice
lateral de «Configuración» (desde 56rem de contenido), con las siete secciones; entre ese corte
y 80rem las tablas van en letra pequeña, para que quepan a su lado. Un enlace a una plegada (el
índice, el buscador) la abre, y al imprimir salen todas abiertas. La
placa se pregunta una sola vez por página (las mismas cachés de un minuto que «Instalación»).

En el móvil (hasta 56rem de contenido) cada sección es un panel de un acordeón
(`SeccionPlegable` con `soloEstrecho`), abiertas «Salidas» y «Sensores», y cada panel lleva
junto al título su resumen (`src/lib/resumen-secciones.ts`), sacado de la placa ya leída y de lo
que guarda la web, sin otra petición: «8 salidas · 2 encendidas», «SHT45 y SCD40 responden»,
«4 sin declarar» o «todo declarado» (conmutadores), «38 cables», «el último, 11 dic 2026»,
«sin corrección» o «+1,5 % · −0,3 °C» (corregido menos medido en el último estado) y «9 de 10
salidas con potencia». Un enlace a un ancla de dentro (`#correccion`, `#piezas`, el buscador)
abre su panel y lo que lo envuelva (`AbrirPlegada`), también en escritorio.

- **Salidas** (`#salidas`) y **Sensores** (`#sensores`), abiertas: las tablas de la placa
  (`src/app/placas/piezas.tsx`, abajo en «Placas») con, además, la **pieza** que la web sabe
  de cada una (`composicion_piezas`): la carga del catálogo (`src/lib/componentes/catalogo.ts`:
  atomizadores normal y por pulso, ventilador USB, ventilador de PC de 4 hilos, almohadilla
  calefactora, tiras LED de 5 y 12 V, ventilador interior, bomba de 5 V; con consumo típico,
  tensión, diodo, pines y notas de montaje sacadas de `docs/hardware.md`) y su modelo, y en
  «Conmutador» la pieza que la conmuta si está declarada. De los sensores, la pieza sale si
  alguna está apuntada. En el móvil las dos tablas van en fichas (`tabla-fichas`, como las
  tablas de datos): una por salida o sensor, con el título de cada columna delante, para que
  el estado y el motivo se vean sin desplazar la tabla. Cada ficha de salida deja a la vista
  su función, su pin y su estado con el motivo breve al lado, que despliega la frase entera (como en «Ahora»); la pieza, el conmutador, el nivel activo, el PWM y si está
  instalada (`data-secundario`) van tras su «Más datos».
- **Cambiar la composición** (`#piezas`; `seccion-composicion.tsx` y
  `formulario-composicion.tsx`). Los datos salen de `GET /api/composicion` y de la ficha de la
  placa; sin la capacidad `composicion`, lo dice y lo de arriba es lo que cuenta la ficha.
  El **formulario** (antes «Qué conmuta cada salida» en «Instalación»): una ficha por salida,
  en columnas cuando caben, plegada en su `<details>` (`Plegable`) con un resumen de lo que tiene
  («Luz · GPIO 16 · MOSFET · tira LED de 5 V»; lo sin declarar, con su chip «sin declarar»). Sale
  abierta la que está montada sin declarar qué la conmuta, tiene un error, cambios sin aplicar
  (chip «sin aplicar») o se va a quitar; las demás, plegadas. «Deshacer cambios» las devuelve a
  como salieron, y un error del servidor en una salida la abre y enfoca su campo. Plegar no
  cambia lo que se envía: un campo dentro de un `<details>` cerrado se manda igual, también sin
  JavaScript (`tests/composicion-plegada.test.ts` y los e2e de `formularios.e2e.ts` y
  `configuracion-estacion.e2e.ts`). Dentro, «Qué la conmuta» (la pieza
  que la conmuta (fija el `conmutador` y propone la polaridad), con la primera nota de la pieza a
  la vista y las demás tras «Cómo se conecta», plegado), la casilla de nivel bajo, la
  carga y su modelo y, con `composicion_pines`, su GPIO y el del pulso elegidos entre los
  libres que da `GET /api/placa` (`pines.libres_salida`); con `salidas_extra`, «Montada» y
  «Quitar esta salida» en las añadidas y un bloque **«Añadir una salida»** (id, función de las
  que dé la estación, GPIO, carga y conmutador), y los pines del flotador, la sonda y el bus
  I²C. Todo se valida antes de enviar con la copia de las reglas del firmware
  (`src/lib/api-estacion/composicion.ts`: tabla de pines de la DevKit, ids, 10 salidas y 4 con
  PWM) y se manda solo lo que cambia. Lo que cambia en la placa pide la casilla de
  confirmación y la contraseña de actualización y reinicia la estación; cambiar solo las
  piezas no.
  Con la capacidad `luz_regulable` (firmware 0.34.0), los ventiladores y las luces con un MOSFET
  activo a nivel alto llevan la casilla «Regular … por PWM», que cuenta cuántos de los 4 canales se
  usan (la quinta se rechaza diciendo cuáles lo piden; con un relé no se ofrece), y las luces, «Es
  un foco que calienta la caja».
  Con la capacidad `piezas_ausentes` (firmware 0.31.0), cada salida de siempre lleva la casilla
  «La caja lleva esta salida» y los sensores, «La caja lleva sensor de CO₂ (SCD40)». Lo que la
  caja declara no llevar no se enseña ni se reclama en el resto de la web: la regla está en
  `src/lib/piezas-caja.ts` (por su último estado) y `src/lib/piezas-estacion.ts` (sin él, por
  la última composición vista), y la del CO₂ de un periodo pasado en `src/lib/co2-historico.ts`
  (se calla solo si no hay datos de cuando lo llevaba). Una vista nueva que enseñe CO₂ o pida
  algo de una salida pasa por ahí (`tests/vistas-piezas-ausentes.test.ts`).
- **Cambios** (`#cambios`): cada
  elemento cambiado queda en `composicion_cambios` con lo de antes y lo de después, el origen
  (`web`, o `estacion` si la placa dice otra cosa que lo último visto, `composicion_vista`) y
  un evento `composicion` en la estación. Tras un cambio sale el enlace a probar cada salida
  cambiada; la prueba aceptada la marca `probado_en`.
- **Esquema de conexión** (`#esquema`, justo debajo de «Cambiar la composición»), **Corrección
  del SHT45** (`#correccion`) y **Consumo de las salidas** (`#consumo`), descritas en «Placas».
  **Chip, red y diagnóstico** (`#placa`) está en «Diagnóstico» y **Salud en el último mes**
  (`#salud`) en «Registro».
- Guardar la composición, o pintar esta subsección, pone al día el **equipo de la caja** en el
  inventario (`recalcularEquipo`, ver «Inventario de insumos»).

## Placas

La ficha de la **placa** junta lo que la web sabe del hardware de cada estación, que antes
estaba repartido entre «Ahora», «Instalación», «Probar las salidas» y «Cableado». Desde
diciembre de 2026 va junto con la composición en la subsección **«Placa y composición»** de
su estación (`/estaciones/<id>/composicion`, arriba en «Placa y composición de una
estación»); no tiene pestaña ni entrada propia en la barra.

- **`/placas`**: hasta diciembre de 2026, una tarjeta por estación; ahora redirige (308) a
  `/estaciones`.
- **`/placas/<id>`**: redirige (307) a `/estaciones/<id>/composicion`, conservando el ancla;
  da 404 si la estación no existe. `/placas/<id>/esquema.svg` sigue aquí (abajo).
- Sus bloques (con todo el detalle): **Chip, red y diagnóstico** (`#placa`, en la
  subsección «Diagnóstico»): lo de `GET /api/placa` (chip, red) y el diagnóstico de `/api/estado` (último reinicio, memoria libre y retraso del
  lazo) y los pines ocupados. **Sensores**: una fila por sensor
  (SHT45, SCD40, nivel del depósito, sonda del sustrato, si la placa lo ha encontrado, el de luz, las sondas de humedad del suelo que lleve y las del agua que haya encontrado) con si está configurado, si se ha
  detectado, su dirección I²C o su pin, su última lectura con la hora, su
  número de serie y sus fallos desde el arranque; debajo, las direcciones I²C que contestan
  y no son de ningún sensor, y la **corrección de calibración del SHT45**
  (`#correccion`, su propia sección, con la capacidad `correccion_sht45`): un formulario
  (`src/app/placas/correccion.tsx`, acción en `acciones.ts`, datos en
  `src/lib/correccion-sht45.ts`) para poner lo que se suma a su humedad (de −10 a 10 %) y a
  su temperatura (de −3 a 3 °C), que enseña lo medido, la corrección en uso, lo corregido
  y, con otras cajas, la diferencia media con cada una en los últimos 30 días (la de
  «Salud») como pista para elegirla. La estación regula con el valor corregido y el
  histórico lo guarda así; el cambio queda como evento `ajustes` de la estación, que es lo
  que explica un escalón en la gráfica. El **segundo sensor de temperatura y humedad**
  (`sensores.clima_2`, firmware 0.48.0) se declara en «Modelo de los sensores» del formulario de
  composición (modelo y «Dónde está»; el que compartiría dirección I²C con el principal da el
  error junto al campo y no se manda) y, si la caja lo lleva, tiene debajo su propia corrección
  («Corrección del segundo sensor», acción `cambiarCorreccionClima2`). Dentro de la caja solo informa: «Ahora»
  enseña lo que mide y cuánto se separa del principal (`MedidaClima2`). Fuera de la caja (firmware
  0.49.0, capacidad `aire_exterior`) la placa no ventila por un máximo que ese aire no bajaría: «Ahora»
  enseña bajo la humedad de fuera el agua que lleva el aire de cada lado, en g/m³, y si ventilar no
  secaría o no enfriaría (grupo `aire_exterior` del estado), y el ventilador parado por eso lo explica
  con las cifras («fuera hay 14 g/m³ de agua en el aire y dentro 12»; `fueraNoAyuda` en
  `src/lib/explicacion.ts`; en alerta si la caja no tiene deshumidificador o frío que la baje; tests en
  `tests/aire-exterior.test.ts`);
  «Histórico» lo dibuja junto al principal en la humedad y en «Temperatura: los dos sensores»;
  la regla `clima_discrepa` avisa si no coinciden de forma sostenida (tabla de «Alertas»;
  umbrales en `src/lib/contraste-clima.ts`, explicados en el glosario, «Segundo sensor de
  clima»); en una caja con `desacuerdo_clima` (firmware 0.50.0), que mientras no coincidan solo
  nebuliza y calienta si los dos lo piden, la alerta es la grave `clima_en_desacuerdo`, «Ahora» lo
  dice junto al segundo sensor («en desacuerdo, la niebla solo enciende si los dos la piden») y el
  atomizador o el calentador frenado lo explica (`frenadoPorDesacuerdo` en
  `src/lib/explicacion.ts`; tests en `tests/desacuerdo-clima.test.ts`), y el configurador de cableado lo dibuja (`mc2` y `sc2` en su URL). Una caja sin él,
  o con un firmware anterior, se ve como antes. Tests en `tests/clima-2.test.ts`,
  `tests/clima-2-formularios.test.ts`, `tests/contraste-clima.test.ts`,
  `tests/cableado-clima-2.test.ts` y `tests/e2e/clima-2.e2e.ts`. **Salidas**: una fila por actuador con su pin, qué la
  conmuta (columna «Conmutador», solo con la capacidad `composicion`; «sin declarar» en ámbar),
  si está instalada, qué hace ahora y por qué, su polaridad y su PWM; su nombre despliega
  su menú (modo manual y prueba). **Consumo de las salidas** (`#consumo`): la potencia de cada salida
  en vatios (el ventilador, a plena potencia) y el caudal de los atomizadores en ml/h (también
  de las salidas añadidas; caudal solo las de función `humedad`, y la de `riego`, en ml por minuto), que la
  web guarda (tabla `consumo_salidas`, migraciones 27, 39 y 64; la placa no los sabe) para estimar la
  energía y el agua en la actividad de la caja (ver «Actividad de las salidas» en el
  explorador); vacío, sin estimar. **Luz que da cada lámpara** (`#lamparas`, solo con alguna luz): lo
  que hace falta para estimar la luz diaria (abajo). **Esquema de conexión**: el cableado de esa estación, dibujado de
  su configuración (abajo). **Salud**: cómo ha ido en los últimos 30 días (más abajo).

**Luz diaria (DLI)** (`src/lib/dli.ts`, `src/lib/dli-datos.ts`). Los moles de luz útil que recibe la
planta en un día: el PPFD (µmol·m⁻²·s⁻¹) por el tiempo; 200 durante 12 h son 8,64 mol·m⁻²·día⁻¹. Es
siempre una **estimación**, y cada día dice de dónde sale:

- **Del sensor**: los lux del BH1750 (±20 %) por el factor de cada lámpara, que declara la persona
  (tabla `luz_lamparas`, migración 75): lo que marca un medidor PAR a unos lux o, sin medidor, un tipo
  con valor publicado (`FACTORES_PUBLICADOS`: fluorescente, halogenuros y sodio, de Apogee). Para LED
  blanco no hay ninguno y no se propone; con una luz roja o azul solo se admite lo medido.
- **Del horario**: lo que cada luz ha estado encendida de verdad, por su brillo, por el PPFD que la
  persona dice que da al 100 %. Se usa sin sensor o si al del sensor le faltan ratos.

Sin factor ni PPFD no hay cifra: se dice qué falta, con el enlace. **Varias lámparas y un sensor**: los
lux son la suma. Vale el factor de las encendidas si es el mismo; si no, se reparten según el PPFD al
100 % de cada una, y sin él ese rato no se calcula. Tampoco se calcula la luz medida con todas apagadas
(la de fuera). Un día al que le faltan más de 30 min es **incompleto**. No se guarda ningún DLI: se
calcula de las lecturas, así que cambiar el dato de una lámpara cambia también los días pasados; si la
lámpara se mueve o se cambia, los de antes quedan mal. Se ve en «Ahora» y en «Cómo va» del cultivo
(hoy, ayer y siete días), en el Histórico desde 7 días y en el explorador (`dli`), donde cada punto
lleva el total de su día y los incompletos van sin línea. Si la fase de un cultivo de la caja dice qué
DLI pide, se dice cuántas horas harían falta con la luz de ahora, 20 como mucho; el horario no se
toca. El aviso es `dli_fuera` («Alertas»). Tests en `tests/dli.test.ts` y `tests/e2e/luz-diaria.e2e.ts`.

**El esquema de cada estación** (`/estaciones/<id>/composicion#esquema`). Lo dibuja el mismo generador que
`/referencia/cableado` (`src/lib/cableado/`), pero no de una variante sino de la configuración de la
estación, que `src/lib/esquema-placa.ts` saca de su ficha: las salidas instaladas, cada una
en su pin y con lo que dice su `conmutador` (`montajeDe` en `datos.ts`): un MOSFET, un módulo
de relé (IN, VCC, GND, NO y COM, con la nota de «nivel alto = encendido» si es activo a nivel
alto, como el KY-019, o la de «nivel bajo» si no) o un SSR de continua (IN +, IN −, OUT + y
OUT −). Las salidas sin declarar, y todas con un firmware sin la capacidad `composicion`, se
dibujan con la regla de antes (activa a nivel bajo, un relé; si no, un MOSFET) y el bloque lo
dice en «Lo que el esquema supone»; el ventilador por PWM; los contactos de botón de los atomizadores por pulso; y el
flotador y la sonda del sustrato si los lleva. Lo que la caja no tiene no se dibuja.

- **Estado en vivo**: en el sitio del detalle de cada componente va una píldora con texto y
  símbolo, además del color: `✓ responde`, `✕ no responde`, `● encendido al 60 %`,
  `○ apagado`, `? sin datos`; el porqué de cada salida es el de la tabla «Salidas» y sale al
  señalarla. Un recuadro «Bus I²C» dice qué direcciones contestaron al último escaneo y
  cuál no es de ningún sensor. Con la estación desconectada el cableado sigue y el estado
  queda en `? sin datos`.
- **Dibujo y tabla enlazados** (`src/app/placas/esquema-enlazado.tsx`, el único JavaScript
  del bloque): señalar un cable o un componente resalta su fila en «Conexiones» (y los
  cables de ese componente), y señalar o enfocar una fila resalta su cable y lo que une; lo
  señalado se dice además en texto bajo el dibujo. Con el teclado: el marco del dibujo
  recibe el foco y las flechas recorren componentes y cables (Inicio y Fin, los extremos;
  Intro lleva a la fila; Escape lo suelta), y el código de cada fila es un enlace a su
  cable. El resaltado es más grosor, no solo otro color. Sin JavaScript se ven igual el
  dibujo y la tabla, y el enlace de la fila sigue marcando su cable (`:target`).
- **La tabla es la alternativa accesible del dibujo**: el SVG lleva `role="img"`, su título
  y una descripción que remite a ella, y no tiene nada enfocable dentro.
- **Discrepancias**, encima del dibujo, cuando lo configurado y lo detectado no cuadran: un
  sensor configurado que no responde, el bus I²C averiado, una dirección I²C que no es de
  ningún sensor, y una salida instalada en un pin que usa otra cosa o que solo es de
  entrada (GPIO 34–39). Cada una enlaza a su apartado de `docs/problemas.md` o
  `docs/hardware.md`, o a la tabla «Salidas», donde se prueba cada una desde su menú. Con la estación desconectada no sale
  ninguna: serían de datos viejos.
- **Descargar o imprimir**: `GET /placas/<id>/esquema.svg` da el SVG de esa caja (con
  `?descargar=1`, como archivo `esquema-<nombre>.svg`). Lleva el cableado, sin el estado, y
  sus colores de respaldo, así que se ve igual fuera de la web.
- Sin la ficha (firmware anterior al 0.19.0) se dibuja con lo que da el estado y se dice
  qué se supone (pines de fábrica, sin PWM); sin ficha ni estado no se dibuja nada
  inventado y se enlaza a `/referencia/cableado`.
- El nombre de la estación y lo que llega de la placa se escapan antes de entrar en el SVG
  (`escapar` en `svg.ts`). Tests: `tests/esquema-placa.test.ts`.

**Avisos** (en la tarjeta y en la ficha): la estación no responde, el bus I²C está averiado,
un sensor no responde, la señal WiFi es floja (por debajo de −70 dBm) y el firmware está
atrasado (hay uno más nuevo en `SETOPS_FIRMWARE_DIR`). No son alertas: ni se notifican ni
quedan en el registro.

**La salud de cada placa** (`/estaciones/<id>/composicion#salud`). Lo de arriba es cómo está ahora; este
bloque, cómo ha ido en los últimos 30 días, solo con lo que la web ya guarda
(`src/lib/salud.ts`; lo pinta `src/app/placas/salud.tsx`):

- **Sensores**: una fila por sensor (SHT45, SCD40 y la sonda del sustrato si ha dado algún
  dato) con el porcentaje de **lecturas válidas** (de las filas por minuto de `lecturas`,
  las que traían dato suyo: humedad o temperatura para el SHT45, CO₂ para el SCD40), los
  **fallos** y las **recuperaciones** (eventos `fallo_sensor_inicio` y `fallo_sensor_fin`
  del recolector), cuántos **huecos** hubo y el más largo. Un hueco es un rato de más de
  5 minutos sin ningún dato válido del sensor, vaya del último dato bueno al siguiente; el
  que llega hasta ahora se marca «sigue». Los tres más largos de cada
  sensor con su causa: el sensor no daba dato (con cuántas lecturas guardadas), o la web no
  recibió lecturas de la caja (apagada, sin red o la web parada). La fila **Bus I²C** cuenta
  los diagnósticos del bus (`sensor: "bus"`). Si la retención (`SETOPS_RETENCION_DIAS`) es
  de menos de 30 días, o la estación es nueva, el bloque dice desde cuándo hay lecturas.
- **Señal WiFi y reinicios**: la gráfica de siempre (`grafica.tsx`, con su tabla) con la
  media del RSSI de cada hora, y los **reinicios** de la placa como marcas (rombos),
  listados debajo con su motivo del registro de arranques (`src/lib/arranques.ts`). La
  señal por minuto se guarda desde la migración 5 (`lecturas.wifi_rssi_dbm`); la
  **migración 26** la resume en `lecturas_hora` (`wifi_rssi_dbm_media`, `_min`, `_max` y
  `_n`) y completa las horas ya resumidas con las lecturas por minuto que queden, así que
  la gráfica sobrevive a la retención. Si los datos empiezan dentro del periodo, lo dice
  («Hay datos de la señal desde el…»). Debajo, cuántas veces dejó de responder la estación
  (eventos `desconexion`; lo ve la web, así que puede ser su propia red) y cuánto sumaron.
- **Comparación entre cajas** (con dos o más estaciones): por cada otra caja, la diferencia
  media de humedad, temperatura y CO₂ en las horas de `lecturas_hora` en que **las dos
  estaban en consigna con el mismo objetivo** (objetivo ± banda; el CO₂, sin pasar del
  mismo máximo). Se marca «posible deriva» si hay al menos 24 horas comparables, la media
  pasa de 3 % de humedad, 1 °C o 200 ppm y el 80 % de las horas va hacia el mismo lado. Es
  un indicio, no un diagnóstico, y el texto lo dice: dos cajas distintas no miden lo mismo
  aunque sus sensores estén bien.

El cálculo se guarda un minuto por estación (`saludDeLaPlaca`), porque la ficha se refresca
cada 5 s y las lecturas llegan una vez por minuto.

**De dónde sale cada cosa.** El estado en vivo, del recolector (ninguna petición de más); la
ficha de la placa, de `src/lib/placa-en-cache.ts`, que la pide como mucho **una vez por
minuto y estación** aunque la página se refresque cada 5 s, y que conserva la última ficha
buena en memoria. Qué fila tiene cada sensor y cada salida y qué avisos salen lo calcula
`src/lib/placas.ts`; las piezas que lo pintan están en `src/app/placas/piezas.tsx`.

**Cuando falta algo, lo dice.** Con un firmware sin la capacidad `placa` (anterior al
0.19.0) no se le pide la ficha: se ve lo que dan su alta y su estado (identidad,
diagnóstico, lecturas y, con la capacidad `prueba`, el pin y la polaridad de cada salida) y
una nota con lo que falta y por qué. Con la estación desconectada se enseñan la última
ficha y el último estado que guardó la web, cada uno con su hora y marcados como no
actuales. Tras reiniciar la web, sin ficha ni estado, las tablas de «Salidas» y «Sensores»
salen de la última composición vista (`composicion_vista`, que se fecha cada vez que se lee la
de la placa; `conComposicionVista` en `src/lib/placas.ts`): las cuatro salidas de siempre y
las añadidas con su función, conmutador, polaridad, pines y si están montadas, y los pines de
los sensores, con el aviso «La placa no responde: esto es lo último que la web vio, el …» y
sin estado ni motivos. Una estación que la web nunca vio solo enseña lo de su alta, y también
se dice.

## Cómo empezar

La pestaña **Cómo empezar** de Referencia (`/referencia/empezar`; `/empezar` redirige, y es la
dirección que se cita fuera: el README del repositorio, la app de Home Assistant) es el
recorrido entero de quien llega a setops, en tres pasos: **la caja** (montarla con la guía de
abajo, grabar el firmware con el instalador del navegador y ponerle la WiFi en su portal),
**dónde se ven y se manejan las cajas** (tres tarjetas, cada una con qué necesitas y qué
consigues: en tu servidor con Docker, con las órdenes de `instalar.sh`; en Home Assistant como
app, con el enlace de my.home-assistant.io y la ruta a mano; y solo la caja, «Próximamente», que
cuenta lo que ya hace sin la web y lo que falta) y **después de instalar** (dar de alta la
estación, los primeros pasos del panel y la puesta en marcha de la guía). Sale igual en la demo
y en cada instalación: sirve también para añadir otra caja. Es texto y enlaces, sin
JavaScript (salvo el «Copiar» de las órdenes), y no carga nada de fuera: el enlace a
my.home-assistant.io se pulsa, no trae su imagen.

La portada de la demo lo cuenta en corto (su sección `#instalar`, «Cómo empezar») y la leyenda
de la demo lleva a la página. Los textos que comparten (los pasos, las tres formas, las
direcciones del instalador del firmware y de my.home-assistant.io y las órdenes de instalar)
están en `src/lib/empezar.ts`, para que no digan cosas distintas. Estilos en
`estilos/paginas/empezar.css`; el bloque de órdenes es `CopiarOrdenes` (en el catálogo, en
Botones).

## Guía de construcción

La pestaña **Construir** de Referencia (`/referencia/construir`; `/construir` redirige) lleva de
la caja vacía a la estación en marcha, en nueve pasos: material, herramientas, perforado de la
caja, entrada con filtro HEPA y salida pasiva con el tubo de 10 mm, depósito y atomizadores, sensores y
calentador, cableado, flasheo del firmware y puesta en marcha. El texto está en **MDX**, junto al
código (`src/app/referencia/construir/guia.mdx`), y se compila al construir la web con
`@next/mdx` (`next.config.ts`; las tablas de Markdown, con `remark-gfm`). Cómo se pintan los
títulos (con su ancla), los enlaces y las tablas de cualquier MDX está en `src/mdx-components.tsx`;
vitest compila los `.mdx` igual (`vitest.config.ts`).

El paso 1 elige la caja: la de setas, un propagador con cúpula, unas bandejas de microgreens o un
armario de plantas. Las tres de plantas son preajustes de `src/lib/cableado/datos.ts`
(`VARIANTES_PLANTAS`), y `VarianteCaja` pinta de cada una su lista de piezas, su esquema y su tabla de
cables; el resto de los pasos son los de la caja de setas, la más completa.

Lo que sale de datos no se escribe en el MDX: la lista de la electrónica, la tabla de pines, el
esquema de conexión, la tabla de cables y los pasos de cableado los pintan las piezas de
`src/app/referencia/construir/piezas.tsx` con el generador de Cableado (abajo), para la caja del
proyecto (preajuste `con-reles-ky019`). Así los pines de la guía son los de `src/lib/cableado/datos.ts`,
que `tests/cableado.test.ts` compara con el firmware. El plano de perforado es un SVG fijo de esa
misma hoja. Lo que ilustra un paso lleva la clase `lado-guia` (y `lado-amplio` si pide el ancho de
un esquema): desde el corte amplio flota a la derecha del texto; en pantallas más estrechas y al
imprimir va en su sitio, entre los párrafos. Si cambia `docs/hardware.md` (material, medidas, protecciones), repasa la guía en el
mismo PR.

## Cableado

La página **Cableado** (`/referencia/cableado`) muestra el esquema de conexión de una caja —ESP32,
sensores, un MOSFET por salida, cargas y la fuente de 5 V con su fusible y su
condensador— y la tabla de cables, en variantes que se eligen con `?variante=`:
`base` (sin calentador), `con-calentador`, `atomizador-por-pulso`, `sensor-deposito`
(la base más el flotador opcional del depósito en el GPIO 32) y `sonda-sustrato` (la base
más la sonda DS18B20 opcional del sustrato en el GPIO 4, con su resistencia de 4,7 kΩ). Es una propuesta a
confirmar con las piezas reales, como el resto de `docs/hardware.md`. Es la referencia
genérica: el esquema de cada estación tal como está montada está en la ficha de su placa
(arriba), y la página enlaza a las de las estaciones dadas de alta.

Todo sale de `src/lib/cableado/datos.ts`, donde los GPIO se escriben una sola vez. El
generador dibuja una **configuración** (`Configuracion`: salidas instaladas con su
polaridad y su PWM, opcionales y pines; `esquemaDe`, `esquemaSvgDe`, `tablaDe`) y cada
variante es una configuración concreta (`configuracionDe`), así que el dibujo no está
duplicado entre `/referencia/cableado` y las fichas.
`svg.ts` dibuja el esquema (SVG sin dependencias, con los colores de `estilos/variables.css`),
`tabla.ts` saca la tabla y `npm run esquemas` escribe los mismos esquemas en
`docs/esquemas/` (un SVG por variante, los de plantas incluidos, y `conexiones.md`), que se versionan. Tras cambiar los datos,
ejecuta `npm run esquemas` y sube el resultado: `tests/cableado.test.ts` falla si esos
archivos no están al día o si un GPIO no coincide con `firmware/include/config.h`.

## Simulador de estación

Para trabajar sin hardware, `npm run simulador` levanta estaciones falsas que sirven la
misma API que el firmware, con un lazo de control y unas salvaguardas que imitan las
reales, y se anuncian por mDNS:

```sh
npm run simulador                          # caja1 en el puerto 8081
npm run simulador -- --estaciones 2        # caja1 (8081) y caja2 (8082, sin calentador)
npm run simulador -- --fallo sht45         # con el SHT45 caído desde el arranque
npm run simulador -- --sin-agua            # depósito vacío: a los ~16 min, atomizadores en «sin efecto»
npm run simulador -- --sensor-deposito     # con flotador en el depósito: «f agua» lo vacía y a los 5 s salta «sin_agua»
npm run simulador -- --sin-deposito        # firmware sin sensor de nivel: sin el ajuste deposito_sensor
npm run simulador -- --sin-ventilador-pwm  # firmware sin potencia regulable del ventilador: sin el ajuste ventilador_potencia_pct
npm run simulador -- --reles --clave-ota clave-de-prueba  # ventilador y calentador activos a nivel bajo de fábrica; la polaridad se cambia en el panel con esa contraseña
npm run simulador -- --firmware-no-arranca panico  # el firmware que se le envía no arranca y vuelve al anterior (también perro_guardian y caida_tension)
npm run simulador -- --sin-polaridad       # firmware que fija la polaridad al compilar: sin el ajuste salidas_activas_bajo
npm run simulador -- --sonda-sustrato      # con sonda en el sustrato, unos 2,5 °C por encima del aire: «f calor» la sube 12 °C y «f sustrato» la suelta
npm run simulador -- --sin-rafagas         # firmware anterior a las ráfagas: sin humedad.rafaga_s ni reposo_s
npm run simulador -- --sin-nombre          # firmware anterior al 0.11.0: el nombre solo se cambia en el portal
npm run simulador -- --sin-placa           # firmware anterior al 0.19.0: sin GET /api/placa (la ficha de la placa)
npm run simulador -- --sin-correccion      # firmware anterior al 0.20.0: sin la corrección de calibración del SHT45
npm run simulador -- --sin-composicion     # firmware anterior al 0.21.0: sin /api/composicion; el panel ofrece la polaridad como antes
npm run simulador -- --sin-salidas-extra   # primera versión con composición: sin composicion_pines ni salidas_extra (pines fijos, cuatro salidas)
npm run simulador -- --sin-hora            # firmware sin hora de pared: sin las capacidades hora, luz, recirculacion ni rellenado
npm run simulador -- --sin-manual          # firmware anterior al 0.22.0: sin /api/manual (modo manual) ni el grupo nvs de la ficha
npm run simulador -- --sin-autoajuste      # firmware anterior al 0.23.0: sin el ajuste atomizadores_autoajuste ni el grupo autoajuste
npm run simulador -- --sin-diagnostico-red # firmware anterior al 0.26.0: la ficha sin las caídas de la WiFi, los fallos por tipo ni las recuperaciones del bus
npm run simulador -- --sin-ciclo           # firmware anterior al 0.27.0: sin el ciclo día y noche en la placa (la web escribe las consignas de cada tramo)
npm run simulador -- --sin-tramos          # firmware anterior al 0.52.0: el ciclo de la placa solo tiene día y noche (sin la capacidad tramos)
npm run simulador -- --sonda-sustrato --sin-correccion-sustrato  # firmware anterior al 0.28.0: sin la corrección de la sonda del sustrato
npm run simulador -- --sin-rafagas-caja    # firmware anterior al 0.29.0: la ráfaga y el reposo en las consignas (capacidad rafagas), no en los ajustes
npm run simulador -- --sin-cambiar-clave   # firmware anterior al 0.30.0: sin PUT /api/clave (cambiar o quitar la contraseña de actualización)
npm run simulador -- --sin-piezas-ausentes # firmware anterior al 0.31.0: los atomizadores, el ventilador y el SCD40 existen siempre
npm run simulador -- --sin-lazos-apagables # firmware anterior al 0.32.0: consignas sin «regular» y con los rangos de antes
npm run simulador -- --sin-maximos-clima   # firmware anterior al 0.33.0: consignas sin «maxima_pct» ni «maxima_c»
npm run simulador -- --sensor-luz --salida-extra luz_1:luz:13  # con sensor de luz BH1750: unos 12.000 lx con la luz al 100 %; «f foco» la funde, «f claridad» mete luz de fuera y «f luz» suelta el sensor
npm run simulador -- --sin-bh1750          # firmware anterior al 0.35.0: no conoce el sensor de luz
npm run simulador -- --clima-2 sht31:caja  # con segundo sensor de clima (sht31 o bme280; caja o exterior): «f clima2» lo suelta y «f desvio» lo hace leer 8 puntos de humedad de menos y 1,5 °C de más (alerta `clima_discrepa`)
npm run simulador -- --clima-2 sht31:caja --escenario sensor-deriva  # el segundo sensor deriva un punto de humedad cada 2 min hasta 10: a los 10 min de pasarse del umbral la caja queda «en desacuerdo» y frena la niebla (alerta grave `clima_en_desacuerdo`)
npm run simulador -- --sin-desacuerdo-clima  # firmware anterior al 0.50.0: con los dos sensores en desacuerdo solo avisa (`clima_discrepa`)
npm run simulador -- --sin-recirculacion-continua --salida-extra aire:recirculacion:16  # firmware anterior al 0.51.0: el ventilador interior solo va por ciclos
npm run simulador -- --sin-clima-2         # firmware anterior al 0.48.0: no conoce el segundo sensor de clima
npm run simulador -- --clima-2 bme280:exterior --exterior 65,30  # con el sensor fuera y un aire de fuera con más agua que el de la caja: por encima de la humedad máxima no ventila («exterior_no_ayuda»)
npm run simulador -- --escenario exterior-variable  # el aire de fuera cambia cada 20 min entre fresco y seco y caluroso y húmedo: solo ventila por sus máximos cuando ayuda
npm run simulador -- --sin-aire-exterior   # firmware anterior al 0.49.0: con el sensor fuera, ventila por sus máximos a ciegas
npm run simulador -- --sonda-suelo 34 --sonda-suelo 35  # con dos sondas de humedad del suelo (GPIO del ADC1); la tierra se seca unos 10 puntos al día, más deprisa con luz y con calor
npm run simulador -- --sonda-suelo 34 --suelo-sin-calibrar --clave-ota una-clave  # sin calibrar, para probar el asistente
npm run simulador -- --salida-extra bomba_riego:riego:16 --sonda-suelo 34 --bandeja 17 --clave-ota una-clave  # con bomba de riego y flotador de bandeja; se pone en marcha en «Configuración», y regar moja la tierra
npm run simulador -- --sin-riego           # firmware anterior al 0.37.0: no conoce el riego
npm run simulador -- --salida-extra deshumidificador:secado:16  # con deshumidificador: seca al pasar de la humedad máxima de las consignas; «f secado» le llena el depósito
npm run simulador -- --sin-secado          # firmware anterior al 0.39.0: no conoce el deshumidificador
npm run simulador -- --escenario exterior-caluroso  # con aparato de frío y 32 °C fuera; «f frio» lo avería
npm run simulador -- --salida-extra frio:frio:16  # lo mismo en tu caja: enfría al pasar de la temperatura máxima de las consignas
npm run simulador -- --sin-frio            # firmware anterior al 0.40.0: no conoce el aparato de frío
npm run simulador -- --escenario enriquecer-co2  # plantas con válvula de CO₂; «f botella» la vacía y «f fuga» deja la válvula sin cerrar
npm run simulador -- --salida-extra valvula_co2:co2:16  # lo mismo en tu caja: dosifica por debajo del CO₂ mínimo de las consignas, con luz
npm run simulador -- --sin-co2             # firmware anterior al 0.41.0: no conoce la válvula de CO₂
npm run simulador -- --sin-modelos-sensor  # firmware anterior al 0.38.0: no dice el modelo de los sensores
npm run simulador -- --sensor-clima bme280 # sensor de temperatura y humedad: sht45, sht31 o bme280
npm run simulador -- --sensor-co2 scd41    # sensor de CO₂: scd40 o scd41
npm run simulador -- --sin-suelo           # firmware anterior al 0.36.0: no conoce las sondas de humedad del suelo
npm run simulador -- --sondas-agua --sonda-sustrato --clave-ota una-clave  # con sondas de pH y de conductividad del agua: el pH sube despacio y la EC, según se evapora el agua
npm run simulador -- --agua-sin-calibrar --clave-ota una-clave  # las mismas, sin calibrar, para probar el asistente
npm run simulador -- --sin-ph-ec           # firmware anterior al 0.42.0: no conoce las sondas del agua
npm run simulador -- --sin-luz-apagada     # firmware anterior al 0.43.0: «siempre apagada» enciende la luz 1 min al día
npm run simulador -- --sin-luz-por-canal   # firmware anterior al 0.44.0: todas las luces siguen el mismo horario
npm run simulador -- --sin-recuperacion-red # firmware anterior al 0.45.0: la ficha no cuenta los reintentos de la WiFi
npm run simulador -- --sin-luces-a-mano    # firmware anterior al 0.46.0: las luces solo siguen su horario
npm run simulador -- --sin-humedad-vpd     # firmware anterior al 0.47.0: la humedad, solo por humedad relativa
npm run simulador -- --sin-luz-regulable   # firmware anterior al 0.34.0: la luz, todo o nada y sin corte por temperatura; una potencia para todos los ventiladores
npm run simulador -- --exterior 98,30      # aire de fuera al 98 % y 30 °C: ventilar no baja esos máximos («sin efecto»)
npm run simulador -- --sin-atomizadores    # la primera caja no lleva los dos atomizadores de siempre: sin niebla, ráfagas ni autoajuste
npm run simulador -- --sin-ventilador      # la primera caja no lleva el ventilador de siempre: no enciende nunca y su GPIO queda libre
npm run simulador -- --sin-scd40           # la primera caja no lleva sensor de CO₂: sin fallo scd40 ni lazo de CO₂; la renovación sigue
npm run simulador -- --sin-calentador --sin-atomizadores --sin-ventilador --sin-scd40  # un propagador: solo mide temperatura y humedad
npm run simulador -- --salida-extra atomizador_c:humedad:13  # la primera caja arranca con un tercer atomizador en el GPIO 13
npm run simulador -- --salida-extra luz_1:luz:13 --salida-extra aire:recirculacion:16  # con una luz con horario y un ventilador interior
npm run simulador -- --sensor-deposito --sin-agua --salida-extra bomba:rellenado:14    # con bomba de rellenado: llena el depósito en unos 10 s
npm run simulador -- --sensor-deposito --flotador-roto --salida-extra bomba:rellenado:14  # flotador roto: la bomba agota su tiempo y se bloquea
npm run simulador -- --sesgo-sht45 2.5,-0.4  # el SHT45 de la primera caja mide 2,5 % y −0,4 °C de más: para probar la corrección
npm run simulador -- --sonda-sustrato --sesgo-sustrato -4.3  # la sonda del sustrato de la primera caja mide 4,3 °C de menos
npm run simulador -- --sin-mdns            # sin anunciarse: alta a mano con 127.0.0.1:8081
npm run simulador -- --fabrica             # borra consignas y ajustes guardados y arranca con los de fábrica
npm run simulador -- --clave-ota otra-clave # contraseña de POST /api/ota (por defecto «simulador»)
npm run simulador -- --token               # las escrituras piden esa contraseña como token
npm run simulador -- --fuera-de-servicio   # la última estación arranca fuera de servicio
npm run simulador -- --fisica realista --ambiente ciclo --velocidad 60   # un día de clima en 24 minutos
npm run simulador -- --escenario wifi-inestable --semilla 7             # un fallo con guion, siempre igual
npm run simulador -- --escenario armario-plantas --velocidad 60        # una caja de plantas; también propagador, microgreens y terrario
npm run simulador -- --carga plantas --salida-extra luz_1:luz:13       # plantas en la caja de siempre, con una luz
npm run simulador -- --estaciones 50       # hasta 50 a la vez: caja1 (8081) … caja50 (8130)
npm run simulador -- --escenario muchas-cajas  # las 30 cajas de «Probar la web con muchas cajas», en 8101–8130
npm run simulador -- --ayuda
```

Como el firmware con su NVS, cada estación simulada guarda sus consignas y sus ajustes
de instalación (`/api/ajustes`) al cambiarlos (en `datos/simulador/<nombre>.json` y
`<nombre>.ajustes.json`, o en la carpeta de `--datos`) y los recupera al reiniciar el
simulador. Si hay ajustes guardados, mandan sobre `--sin-calentador`. Qué conmuta cada salida
(`/api/composicion`) va aparte, en `<nombre>.composicion.json`, como la clave `compos` del
firmware: sin ella, el primer arranque la deduce igual que el firmware 0.21.0 (lo activo a nivel
bajo, relé; el ventilador con potencia por debajo del 100 %, MOSFET; lo demás, sin declarar), y
el PWM del ventilador sigue al conmutador. Con las capacidades `composicion_pines` y
`salidas_extra` guarda también los pines y las salidas añadidas (formato `v: 2` del firmware), y
cada salida añadida sigue a las de siempre de su función con sus propias salvaguardas, sale en
el estado, la ficha, el historial y la prueba de salidas; una composición guardada que no vale
arranca con la de fábrica y el fallo `composicion`. Con la capacidad `piezas_ausentes`
(firmware 0.31.0; sin ella con `--sin-piezas-ausentes`) guarda además lo que la caja no lleva
(la lista `ausentes`: los atomizadores, el ventilador y `scd40`; el calentador sigue en los
ajustes) y hace lo que el firmware: lo no instalado va apagado con `no_instalado`, no admite
prueba ni modo manual (`409`), no da fallo y deja libre su pin; sin ningún atomizador no hay
ráfagas ni autoajuste; sin SCD40 no hay fallo `scd40` ni lazo de CO₂ y la renovación sigue.
Con la capacidad `lazos_apagables` (firmware 0.32.0; sin ella con `--sin-lazos-apagables`) no
enciende las salidas de un lazo con `regular: false` (`sin_regular`), y unas consignas guardadas
que un firmware anterior no entendería las lee como las dejó el 0.32.0 para él
(`simulador/lazos-apagables.ts`). Con `maximos_clima` (firmware 0.33.0; sin ella con
`--sin-maximos-clima`) ventila por encima de los máximos y deja de insistir si no bajan
(`simulador/maximos-clima.ts`). Con `humedad_vpd` (firmware 0.47.0; sin ella con `--sin-humedad-vpd`)
regula la humedad por VPD como la placa: la equivalente a la temperatura suavizada, recortada a los
rangos de siempre, y `humedad_objetivo` en el estado. El aire de fuera es el de `--ambiente` o el que se diga con
`--exterior HR,T`, y en el escenario `exterior-variable` cambia solo. Con `aire_exterior` (firmware 0.49.0; sin ella con
`--sin-aire-exterior`) y el segundo sensor fuera (`--clima-2 bme280:exterior`), no ventila por un máximo que ese aire no
bajaría, como la placa: humedad absoluta, margen e histéresis (`simulador/aire-exterior.ts`). Con `desacuerdo_clima` (firmware 0.50.0; sin ella con
`--sin-desacuerdo-clima`) y el segundo sensor en la caja, compara los dos como la placa (`simulador/desacuerdo-clima.ts`: umbral por modelos, 10 min
de espera, histéresis) y, en desacuerdo, la niebla y el calor solo encienden si los dos lo piden, con el motivo `sensores_en_desacuerdo` y sin contar
ese ciclo como `sin_efecto`. Con `recirculacion_continua` (firmware 0.51.0; sin ella con
`--sin-recirculacion-continua`) la recirculación puede no parar, sin tiempo máximo. Con `luz_regulable` y `potencia_propia` (firmware 0.34.0; sin ellas con
`--sin-luz-regulable`) la luz va con su brillo y su rampa y se corta por temperatura, cada ventilador
añadido gira a su potencia (`simulador/luz-regulable.ts`) y la luz encendida calienta la caja según su
brillo, bastante más si está declarada `calienta`. Con la física de juguete ventilar baja la humedad pero no la temperatura: para
ver enfriar, `--fisica realista`.
`--sin-atomizadores`, `--sin-ventilador` y `--sin-scd40` arrancan así la primera caja si no
tiene otra composición guardada. Con
`--sin-persistencia` arranca siempre con los de fábrica.
También atiende `POST /api/calibracion/co2` con las reglas del firmware: responde
`409 no_preparado` hasta que el SCD40 simulado lleva 3 minutos midiendo sin fallos (el
primer minuto tras arrancar, porque empieza con dos de historia) y, tras calibrar, deja
el CO₂ sin lectura hasta la siguiente medida.
Y la pausa de mantenimiento (`POST` y `DELETE /api/pausa`), como el firmware: todo
apagado con el motivo `pausa`, los bloqueos siguen contando y al terminar se hace entera
la renovación que quedó a medias.
Y el fuera de servicio (`GET` y `PUT /api/servicio`), como el firmware: todo apagado con
el motivo `fuera_de_servicio` hasta reactivarla, sin pausa mientras dure (la prueba de
salidas sí se admite, salvo con `--sin-prueba-fuera`, que imita un firmware anterior al 0.17.0), y
guardado como en la NVS (`<nombre>.servicio.json`, junto a consignas y ajustes), así que
sobrevive a reiniciar el simulador y a su `POST /api/ota`.
Y la prueba de salidas (`POST /api/prueba`), con los mismos límites y rechazos que el
firmware y siempre con la contraseña de `--clave-ota`; el estado lleva `prueba` y la
`salida` de cada actuador (los GPIO del firmware, activas a nivel alto).
Y el historial de lecturas (`GET /api/historial`, capacidad `historial`): una muestra por
minuto de las últimas 24 h, en memoria y con la misma paginación (`desde_s`, `limite` de
240 como mucho, `siguiente_s`) que el firmware; al «reiniciarse» tras una actualización
se vacía, como en la placa. La web rellena con esos datos los huecos de su histórico
(«Panel e histórico», «Huecos rellenados con el historial de la placa»): para probarlo,
para la web unos minutos con el simulador en marcha y vuelve a arrancarla.
Y el registro de arranques (`GET /api/registro`, capacidad `registro`, y
`diagnostico.arranques` en el estado): cada `reiniciar()` cierra el arranque en curso con
la duración que habría guardado la placa (en horas enteras, o la exacta si es un reinicio
pedido) y apunta uno nuevo, hasta 16; sobrevive a los reinicios simulados pero no a
reiniciar el simulador, que empieza en el arranque 1 por encendido. Escribe
`reinicio [motivo]` (y Enter) en su terminal para reiniciar las estaciones simuladas
(`perro_guardian` si no se dice).
Con `--token` anuncia `auth: "token"` y `PUT /api/consignas`, `PUT /api/ajustes`,
`PUT /api/servicio`, `POST /api/calibracion/co2` y `POST` y `DELETE /api/pausa` responden `401` sin `Authorization: Bearer` con la contraseña
de `--clave-ota` (por defecto `simulador`), como una placa con esa casilla marcada: en el
panel aparece «Token de la estación» y ahí se escribe.
Y `POST /api/ota`, con la contraseña `simulador` (otra con `--clave-ota CLAVE`, o
desactivada con `--clave-ota ""`): comprueba las cabeceras antes de leer el cuerpo como
el firmware, luego el MD5 y el byte `0xE9`, responde `200`, deja de responder unos
segundos y vuelve recién arrancado con la versión que lleva la imagen (la de
`esp_app_desc_t`; si no la lleva, la siguiente de parche), en la otra partición y a
prueba durante 60 s.

Sin más opciones, el clima de la caja sale de una física de juguete con el aire de fuera
fijo (17 °C, 55 %, 450 ppm), la de una caja bien cerrada que llega a su consigna con las ráfagas
de fábrica. En las dos físicas la niebla tarda unos segundos en llegar al sensor (al apagar los
atomizadores la humedad aún sube entre 3 y 7 puntos) y el lazo aplica el autoajuste de la ráfaga como
el firmware (`simulador/autoajuste.ts`): lo aprendido sale en el grupo `autoajuste` y se olvida al
reiniciar. Los tiempos máximos también cuentan como en el firmware: los tramos encendidos suman y
solo una pausa de seguridad completa apagado pone la cuenta a cero. Con la realista, que cambia casi
todo el aire en cada renovación, la niebla llega a menudo a su tiempo máximo y la humedad pasa más
rato por debajo de la banda. En las dos físicas el aire que mueve el ventilador escala con
el ajuste `ventilador_potencia_pct` (al 50 % renueva la mitad de deprisa), y
`potencia_pct` del estado dice esa potencia. Estas opciones la cambian; la API que sirve
es la misma:

| Opción | Qué hace |
| --- | --- |
| `--ambiente ciclo` | El aire de fuera sigue un ciclo diario: 15 °C y 65 % a las 3:00, 22 °C y 45 % a las 15:00. La hora es la del reloj de la simulación, que empieza a medianoche y no depende de la hora real |
| `--fisica realista` | El aire guarda humedad absoluta (gramos de agua), no un porcentaje: calentar baja la humedad relativa, ventilar acerca temperatura, humedad y CO₂ a los de fuera y lo que no cabe condensa (99,5 % como mucho). El depósito tiene 2000 ml si no se dice otro volumen |
| `--micelio bajo\|medio\|alto` | CO₂ que produce el micelio: 0,1, 0,22 (por defecto) o 0,5 ppm por segundo, es decir, unos 6, 13 o 30 ppm por minuto, lo que sube una caja de unos 60 l. Así la caja pasa varios minutos cerrada entre ventilaciones y salen tramos útiles para la actividad del micelio |
| `--carga setas\|plantas` | Lo que crece en la caja. Con `plantas` no hay micelio: transpiran (según el VPD: más con calor y con luz, nada con el aire saturado), gastan CO₂ con las luces de la caja encendidas, que puede quedar por debajo del de fuera, y lo producen a oscuras. La luz se pone con `--salida-extra` y cuenta con su brillo; sin hora en la placa no enciende, y la hora la pone la web. Son órdenes de magnitud para una caja de unos 100 l, no medidas |
| `--dias-plantas N` | Días que llevan las plantas al arrancar (25 si no se dice, la mitad de su tamaño). Crecen en S con el reloj de la simulación, y cuanto más grandes, más transpiran y más CO₂ mueven |
| `--cupula` | La caja va tapada: pierde diez veces menos aire por las juntas |
| `--deposito-ml ML` | Agua del depósito. Cada atomizador encendido gasta unos 250 ml por hora; al acabarse es como `--sin-agua`, y `r agua` en la terminal lo rellena. Sin esta opción el depósito no se acaba (salvo con `--fisica realista` y con el escenario `deposito-que-se-vacia`) |
| `--velocidad N` | N segundos simulados por cada segundo real (de 1 a 3600): con `--velocidad 30`, una salvaguarda de 30 minutos se ve en uno. Corren igual de deprisa el `uptime_s` y los tiempos de los actuadores; la web sigue fechando sus lecturas con la hora real, y los segundos sin responder tras una OTA son reales |
| `--semilla N` | Semilla del ruido de las medidas: con la misma, dos ejecuciones dan la misma serie (la estación número *k* usa N + *k* − 1). Sin ella, el ruido cambia cada vez |
| `--escenario NOMBRE` | Un guion de fallos (tabla siguiente) |

Los escenarios son deterministas: pasan en momentos fijos del reloj de la simulación, sin
azar, así que cada ejecución es igual. Lo que va pasando sale en la terminal con la hora
simulada. Combinan con las demás opciones (con `--velocidad` se llega antes al fallo).

| Escenario | Qué pasa | Qué se ve en la web |
| --- | --- | --- |
| `deposito-que-se-vacia` | El depósito arranca con 20 ml (u otro volumen con `--deposito-ml`) y se vacía en menos de una hora (un cuarto de hora con `--fisica realista`) | La humedad cae y, tras tres ciclos al máximo (media hora más, o algo más), los atomizadores quedan en «sin efecto» |
| `wifi-inestable` | Señal de unos −84 dBm y, cada 10 minutos, tres ratos sin responder: 15, 45 y 90 s (en los minutos 2, 5 y 8). El control sigue | La estación deja de contestar a ratos y vuelve sola |
| `reinicios` | Cada 10 minutos la placa se reinicia: `uptime_s` a cero, `motivo_reinicio: "perro_guardian"`, pausa y prueba perdidas y 5 s sin responder. Cada reinicio entra en su registro de arranques (`GET /api/registro`); a mano, `reinicio [motivo]` en la terminal | El motivo del reinicio en el diagnóstico, un evento «reinicio» cada vez con su número de arranque y, al cuarto en 24 h, la alerta de reinicios repetidos |
| `sensor-intermitente` | Fallan lecturas sueltas: dos seguidas del SHT45 cada minuto y dos del SCD40 cada dos. Nunca tres, que es lo que da un sensor por caído | Nada: `ok` sigue en `true` y `fallos` vacío; solo crece `edad_s` (hasta 2 s y 14 s) |
| `puerta-abierta` | Cada 20 minutos (la primera vez a los 10) la puerta queda abierta 3 minutos y el clima se va al de fuera. A mano: `f puerta` y `r puerta` en la terminal | Humedad y CO₂ caen de golpe y, con la puerta cerrada, vuelven a consigna |
| `cable-scl-suelto` | Cada 10 minutos (la primera vez al minuto 1) el cable SCL queda suelto 2 minutos: no contesta ningún sensor y la estación diagnostica el bus. A mano: `f bus` y `r bus` en la terminal, o `--bus CODIGO` para arrancar con cualquiera de los seis códigos | El aviso «Bus I²C: El SCL (GPIO22) no tiene nada conectado…» delante de los dos «no responde», y desaparece solo al volver el cable |
| `riego-sin-agua` | La caja lleva bomba de riego y sonda, la tierra arranca seca y la bomba no saca agua | Riega dos veces, con media hora de pausa, y a la hora se bloquea: alerta grave «Riego bloqueado», que se quita en «Mantenimiento» |
| `sonda-fuera-de-la-maceta` | Lo mismo, con agua pero con la sonda al aire: la tierra se moja y la sonda no se entera | Igual: dos riegos y bloqueo |
| `deshumidificador-lleno` | Fuera hay más humedad que la máxima (96 %) y el deshumidificador, con tiempos cortos, tiene el depósito lleno | Ventila, pasa a secar y, tras tres tiempos máximos sin bajar, la alerta «no consigue bajar la humedad». Con `r secado` lo vacías y se recupera |
| `exterior-caluroso` | Fuera hay 32 °C, más que la temperatura máxima (26 °C), y la caja lleva aparato de frío con compresor | Ventila un ciclo sin que baje, pasa a enfriar y vuelve bajo la máxima; entre dos arranques, 3 min parado. Con `f frio` se avería y acaba en la alerta «no consigue bajar la temperatura» |
| `exterior-variable` | La caja lleva el segundo sensor fuera y máximos de 96 % y 26 °C, y el aire de fuera pasa cada 20 min de fresco y seco (18 °C, 50 %) a caluroso y húmedo (31 °C, 99 %) | Con el aire caluroso pasa de sus máximos y no ventila por ellos («el aire de fuera no ayuda», con las cifras de dentro y de fuera); al refrescar, ventila hasta volver. La renovación y el CO₂ siguen igual. Con `f clima2` se suelta el sensor y ventila a ciegas |
| `sensor-deriva` | La caja lleva un segundo sensor de clima dentro, que va leyendo cada vez más humedad que el principal: 1 punto cada 2 min, hasta 10 | A los diez minutos de pasarse del umbral la caja queda «en desacuerdo» en la humedad: los atomizadores solo encienden si los dos sensores la piden (motivo `sensores_en_desacuerdo`), sin contar como `sin_efecto`, y la web lo dice con la alerta grave `clima_en_desacuerdo`; la temperatura y lo demás siguen igual |
| `enriquecer-co2` | Caja de plantas con luz de 4:00 a 0:00, válvula de CO₂ y un mínimo de 900 ppm | Baja del mínimo, da pulsos de 2 s con su pausa y vuelve a subir; no dosifica mientras ventila ni sin luz |
| `botella-vacia` | Lo mismo con la botella vacía | Cinco pulsos sin que suba y se bloquea: alerta grave «válvula de CO₂ bloqueada», que se quita en «Mantenimiento» |
| `fuga-co2` | Lo mismo, y a los 10 min la válvula deja de cerrar durante 5 min cada media hora | Pasa de 2000 ppm aunque ventile: alerta «demasiado CO₂: ventila la habitación» |

Y cuatro cajas de plantas ya montadas (`simulador/escenarios-plantas.ts`), con la física realista, el
ambiente en ciclo, un BH1750, sin atomizadores (menos el terrario) y con las consignas y el horario de luz de la fase en que
va su cultivo según la receta de serie. Arrancan a la hora local, así que la luz sigue su horario también
sin la web, y no guardan nada en `--datos`. Las demás opciones se suman o mandan sobre las suyas
(`--dias-plantas`, `--ambiente`, `--sin-ventilador`…):

| Escenario | Qué hay | Qué se ve en la web |
| --- | --- | --- |
| `armario-plantas` | Albahaca de 35 días bajo un foco que calienta, al 70 % | De día, unos grados más y la humedad cerca de su máximo, con el ventilador bajándola, y el CO₂ por debajo del de fuera; de noche, al revés |
| `propagador` | Esquejes de 6 días bajo una cúpula y una luz suave, sin ventilador ni SCD40 | La humedad, por encima del 80 % sin nebulizar |
| `microgreens` | Bandejas de 4 días, recién destapadas, bajo una tira LED | Crecen en pocos días y el ventilador trabaja cada vez más. Con `--dias-plantas 1`, tapadas y a oscuras |
| `terrario` | Dos especies de clima delicado: un culantrillo (*Adiantum*) de 120 días, con atomizadores y doce horas de luz suave, al 40 %, y una Venus atrapamoscas que pasa el reposo invernal fuera de la caja | La niebla sostiene la humedad cerca del 65 % a unos 20 °C. Sembrado, la carnívora sale en Cultivos como «fuera de la caja», con su vuelta programada para el 1 de marzo |

`npm run sembrar -- --escenario armario-plantas` (o cualquiera de los otros tres) deja en una base vacía
esa misma caja con su cultivo y su histórico; el terrario, además, con el cultivo que está fuera de
la caja, en la fase de reposo de su receta. En la demostración y en «muchas cajas», una caja con un
cultivo de plantas toma sola el escenario de su tipo (`opcionesDeCultivo`): en la demostración, `caja3` y `caja4`.

Con el simulador en marcha, arranca la web en otra terminal; en unos segundos aparecerán
las estaciones. Mientras corre, escribe `f sht45` o `f scd40` (y Enter) para hacer fallar
un sensor y `r sht45` / `r scd40` para recuperarlo; `f agua` / `r agua` vacían y rellenan
el depósito, `f puerta` / `r puerta` abren y cierran la puerta de la caja, `f bus` /
`r bus` sueltan y conectan el cable SCL de los sensores y, con `--sonda-sustrato`,
`f sustrato` / `r sustrato` sueltan y conectan la sonda y `f calor` / `r calor` ponen el
sustrato 12 °C por encima del aire (para ver la alerta `sustrato_caliente`) o lo
devuelven a 2,5 °C. Con `--sensor-luz`, `f luz` / `r luz` sueltan y conectan el sensor de luz,
`f foco` / `r foco` funden y cambian los focos (alerta `luz_no_medida`) y `f claridad` /
`r claridad` meten y quitan luz de fuera (de noche, alerta `luz_inesperada`). Con
`--sonda-suelo`, `f suelo` / `r suelo` sueltan y conectan las sondas, `regar` moja la tierra y
`suelo aire`, `suelo agua` y `suelo tierra` dicen dónde están, para calibrarlas. Con `--sondas-agua`,
`f ph` / `r ph` y `f ec` / `r ec` sueltan y conectan las del agua, y `agua nueva` la cambia. Con una bomba de
riego, `f riego` / `r riego` la dejan sin agua o se la devuelven y, con `--bandeja`, `f bandeja` /
`r bandeja` ponen agua en la bandeja o la vacían. `f secado` / `r secado` llenan y vacían el depósito
del deshumidificador, y `f frio` / `r frio` averían y arreglan el aparato de frío. Con una válvula de CO₂, `f botella` /
`r botella` vacían y llenan la botella, y `f fuga` / `r fuga` la dejan sin cerrar o la arreglan.

## Comprobaciones

```sh
npm run typecheck
npm run lint
npm test           # tests rápidos (tests/*.test.ts), sin red ni servidores
npm run build
npm run test:e2e   # pruebas de humo de extremo a extremo (más lentas)
npm run test:visual   # capturas comparadas con sus referencias (ver «Regresión visual»)
npm run sembrar -- --dias 60   # base con datos de demostración (ver «Probar la web con datos de ejemplo»)
npm run comprobar-version   # versiones alineadas (node ../scripts/comprobar-version.mjs)
npm run medir:escrituras   # lo que escribe la web en disco por hora, con 1 y con 30 cajas
npm run esquemas   # regenera docs/esquemas/ desde src/lib/cableado/datos.ts
npm run iconos     # regenera el icono (src/app/icon.svg, apple-icon.png, public/icono-*.png)
npm run capturas-portada   # regenera las capturas de la portada de la demo (public/portada/, ver «Modo demo»)
```

`npm test` corre los archivos en paralelo y cada uno tiene su propia base SQLite temporal en
`SETOPS_DB` (`tests/aislar-base.ts`): ninguno toca `datos/setops.db`. Las pruebas no dependen
del orden; para comprobarlo, `npx vitest run --sequence.shuffle`. Lo que reciba una conexión
hecha en la prueba (`abrirBaseDeDatos(":memory:")`) tiene que pasársela a todo lo que llame,
porque el valor por defecto de `src/lib` es la conexión compartida.

Sin código muerto: `tests/exportaciones-sin-uso.test.ts` recorre las exportaciones de valores de
`src/lib` y `src/app` y falla, con archivo, línea y nombre, con la que no usa nadie, ni otro
archivo de la web (`src`, `tests`, `scripts`, `simulador`, la configuración) ni el suyo. No
cuentan lo que Next lee por su nombre en `src/app` (`default`, `metadata`, `dynamic`, los
métodos de las rutas…) ni las excepciones apuntadas en el test con su motivo. Lo que solo usa
su propio test también es código muerto: se borra con el test.

`npm test` corre siempre en la zona `Europe/Madrid`: `vitest.config.ts` (y `tests/aislar-base.ts`
en cada archivo) ponen `TZ` y `SETOPS_TZ` antes de arrancar, así que da lo mismo en una máquina
en UTC o en Auckland (`TZ=UTC npm test`, `TZ=Pacific/Auckland npm test`). Un test que necesite
otra zona la pasa explícita a la función (`marcasX(desde, hasta, "America/Argentina/Buenos_Aires")`)
o con `vi.stubEnv("SETOPS_TZ", …)`; ninguno debe depender de la zona de la máquina.

**El navegador de las pruebas.** Las de `npm run test:e2e` y `npm run test:visual` que necesitan
Chromium (de Playwright, `npx playwright install chromium`) lo arrancan siempre con
`abrirNavegador(import.meta.url)` de `tests/e2e/navegador.ts`, nunca con `chromium.launch()`
directamente. Sin Chromium, por defecto esas pruebas se saltan, cada archivo lo avisa y al final
la ejecución dice cuántos archivos se han saltado y por qué (`tests/e2e/navegador-registro.ts`, el
`globalSetup` de las dos configuraciones): la batería sale en verde, pero sin haber medido lo del
navegador. En CI o antes de dar algo por probado, córrelas con `SETOPS_E2E_NAVEGADOR=obligatorio`
(`SETOPS_E2E_NAVEGADOR=obligatorio npm run test:e2e`): si Chromium no arranca, cada archivo con
navegador falla con el motivo y cómo instalarlo. Para probar con el motor de Safari,
`abrirNavegadorDispositivo` (el mismo archivo) arranca WebKit (`npx playwright install --with-deps
webkit`) y, si no arranca (en Fedora faltan bibliotecas que pide, como `libicu74`), lo avisa y
sigue con Chromium y el mismo perfil de dispositivo. En una máquina sin salida a internet que ya
tiene un Chromium, `SETOPS_E2E_CHROMIUM=/ruta/al/ejecutable` arranca ese en vez del de Playwright.
Por defecto Playwright arranca el *headless shell* (`chromium_headless_shell-*`), no el Chrome
completo (`chromium-*`), que hace además cosas de navegador, como ir atrás al deslizar el dedo:
para repetir lo mismo que por defecto, la ruta es la del *headless shell*.

**Los tests no miran el aspecto.** Prueban lo que la página enseña y hace, y buscan cada
pieza por su rol, su texto accesible (`aria-label`, el texto visible), su `id` o un atributo
`data-*` estable que diga qué es (`data-medidas`, `data-salida="ventilador"`,
`data-tono="aviso"`), nunca por una clase: las clases son de los estilos y cambian con el
diseño. Si una pieza no tiene gancho, se le añade un `data-*` en el componente, sin tocar
sus clases. Tampoco leen valores de CSS, salvo los que comprueban los tokens (que las
escalas y los colores salen de las variables de `:root`, el contraste de cada par de colores
en los dos temas): el aspecto lo protege la regresión visual (`npm run test:visual`, abajo).
`tests/tests-sin-clases.test.ts` falla si un test unitario o e2e vuelve a citar una clase
(`class=`, `className`, `classList` o un selector `.clase`).

`npm run test:e2e` (configuración en `vitest.e2e.config.ts`, tests en `tests/e2e/`) levanta
la web de verdad contra el simulador y la comprueba por HTTP, sin navegador: arranca dos
estaciones simuladas en puertos libres de `127.0.0.1` (`caja1` y `caja2`, esta con el SHT45
caído), las da de alta en una base SQLite temporal, compila la web si no hay compilación o
si `src/` es más nueva que ella y la sirve con `next start` (`SETOPS_DB` temporal,
`SETOPS_MDNS=no`). Comprueba que `GET /api/salud` da 200, que la portada lista las
estaciones conectadas, que el panel muestra humedad, CO₂ y temperatura y las cuatro gráficas,
que el fallo del SHT45 sale como aviso y que una estación inexistente da 404. Con las
secciones y subsecciones (arriba), comprueba que cada sección de una caja o de un cultivo
está en una sola subsección y que ninguna se queda vacía, las pestañas de la cabecera (con
la suya marcada y ← y → en la anterior y la siguiente), una sola entrada por estación en la
barra, y los paneles derechos que se abren por la URL (`?panel=anotar`, `?panel=nuevo`,
`?panel=configurar`). No necesita red exterior; al terminar cierra los procesos y borra los temporales. `npm test` no la ejecuta.

Además hay dos archivos que no usan el simulador en marcha, cada uno con su propia web:
`tests/e2e/demostracion.e2e.ts` siembra la base temporal con `sembrar()` (20 días, el mismo
código que `npm run sembrar`, con las estaciones en puertos cerrados) y comprueba `/cultivos`
y la página de un cultivo con su diario, el panel en 90 días y en 1 año (las cuatro gráficas
con datos de `lecturas_hora`), la exportación CSV (cabecera, columnas y una fila por minuto),
la caja ampliada (caja1: actividad, franjas, consumo, columnas del CSV y cambios de la
composición de sus salidas añadidas),
`GET /api/copia` (empieza por la firma `SQLite format 3`), la cookie de tema (`data-tema` en
`<html>`), `/referencia/cableado`, `GET /api/v1/estaciones` y los eventos sembrados.
`tests/e2e/recorridos.e2e.ts` siembra igual y recorre las pantallas de las olas 12 a 17 con
esos datos: la línea de vida del cultivo en su segunda vuelta, `/tareas` por urgencia,
`/inventario` con el insumo bajo mínimos en la lista de la compra, `/reglas` y los disparos
de una, `/actividad`, `/rendimiento`, el informe de cierre completo, el linaje, la galería
(y que cada foto se sirve), la búsqueda, la papelera y el calendario. Con navegador (se salta
sin Chromium), un cambio de fase en la receta con ramas: anota una cosecha en el cultivo de la
receta con oleadas y comprueba que sale por una rama, que se crean las tareas de la fase en la
que entra y que la regla «tras la cosecha» de ese cultivo se dispara en la siguiente vuelta
del motor. Nada depende de la hora ni de la zona de la máquina (pasa igual con `TZ=UTC`).
`tests/e2e/clave.e2e.ts` arranca la web con `SETOPS_CLAVE` y comprueba la página de entrada,
la redirección a `/entrar`, los 401 de la API, la copia y el CSV sin sesión, y que con una
cookie de sesión firmada (`crearValorSesion`) todo se abre.
`tests/e2e/accesibilidad.e2e.ts` es la **auditoría automática de accesibilidad**: recorre
todas las páginas de `tests/e2e/paginas.ts` (`pantallasAccesibilidad`: cada subsección una vez,
las fichas de una regla y un insumo, las etiquetas, y con su panel derecho abierto
`/cultivos?panel=nuevo`, `/cultivos/<id>?panel=anotar` y `/graficas?panel=configurar`; y
`/entrar` sin sesión) en los dos temas, y pasa por el HTML servido axe-core (dependencia de desarrollo, MPL-2.0; reglas de WCAG 2.2 A y AA y buenas prácticas)
sobre un DOM de jsdom (también de desarrollo) y unas reglas propias (`tests/e2e/auditoria.ts`:
`id` únicos, referencias por `id` que existen, un `h1`, títulos sin saltos y tablas con
cabeceras). Ninguna página se queda fuera sin decirlo: `tests/paginas-auditadas.test.ts` (en
`npm test`) recorre los `page.tsx` de `src/app` y exige que cada uno esté en las dos listas de
`paginas.ts` (esta y la del móvil) o en su exclusión con el motivo (`EXCLUIDAS_ACCESIBILIDAD`,
`EXCLUIDAS_MOVIL`), así que una página nueva hace fallar `npm test` hasta que se añade. No
necesita navegador, así que corre siempre; sin estilos, el contraste y el
tamaño de lo que se toca se miden aparte (abajo). Falla con cualquier fallo grave: lo que axe
da por serio o crítico, las reglas de la lista `REGLAS_EXIGIDAS` y las propias.
`tests/e2e/teclado.e2e.ts` usa el navegador (como el de abajo, se salta sin Chromium): los
atajos (van, no actúan en un campo, se apagan en `/sistema`), las flechas ← y → de las
pestañas (pasan de subsección, pero no en un campo de texto ni con el panel derecho abierto),
la hoja de `?`, que el foco entra y vuelve en la hoja, la paleta y el panel derecho, «Saltar al contenido», el foco
visible al tabular, el texto al 200 % sin desbordar, y axe-core sobre las páginas hidratadas
con estilos (aquí sí con contraste) en los dos temas y con los modales abiertos.
`tests/e2e/acciones-rapidas.e2e.ts` también usa **navegador**: Chromium por
`playwright-core` (dependencia de desarrollo; el navegador, con `npx playwright install
chromium`, y si no está el archivo se salta) en una ventana de móvil táctil de 390 × 844.
Recorre cada acción rápida de principio a fin contra el simulador (anotar con «Deshacer»,
foto, cosecha, tarea hecha, encender la luz y devolverla a su horario, pausar y reanudar, depósito), la hoja del botón, «Más», que todo
lo que se toca mida al menos 44 px, el teclado en pantalla y el botón sin JavaScript.
`tests/e2e/desbordes.e2e.ts` usa el mismo navegador y la misma ventana de 390 px sobre la
web en modo demo: recorre la portada de promoción, todas las rutas de la barra y, de cada
página, sus pestañas (y las fichas y paneles que no salen en ellas), y falla si en alguna
`document.documentElement.scrollWidth` pasa del ancho de la ventana, diciendo qué elementos
se salen de un padre que sí cabe. Lo ancho (una tabla, unas órdenes) se desplaza dentro de
su caja o pasa a fichas; una rejilla o una fila flexible que no deba crecer con su contenido
lleva `minmax(0, 1fr)` o `flex-wrap: wrap`. Además, «Placa y composición» y «Configuración»
de una caja se miden a 390, 1440 y 1920 px con todo desplegado, y ahí ni la etiqueta ni el
control de un campo pueden salirse de él.
`tests/e2e/desplazables.e2e.ts`, con la misma ventana y en los dos temas, pasa la regla
`scrollable-region-focusable` de axe-core (que jsdom no puede ver: no calcula el
desbordamiento) por el configurador de cableado, el «Armado» de una caja, las etiquetas, la
guía de construcción y cada sección del catálogo: lo que se desplaza dentro de su caja lleva
`tabIndex={0}`, `role="region"` y un `aria-label` propio, distinto del de la sección que lo
contiene.
`tests/e2e/movil.e2e.ts` usa la misma ventana sobre la demo en las páginas de la barra (y la
estación y el cultivo de la demo) y falla si algo de lo que se toca mide menos de 44 px de
alto o de ancho (salvo un enlace dentro de una frase o una casilla cuya etiqueta ya mide eso),
si la cabecera de la sección ocupa más de dos filas o si la página pasa de seis pantallas de
alto (salvo las listas paginables, como el calendario, que va por meses). Comprueba también
que el «⋯» de la cabecera abre sus acciones y, en una tablet táctil de 1024 px, que la zona
táctil sale por `pointer: coarse` aunque la pantalla sea ancha. Con `SETOPS_E2E_INFORME=1`
dice, de cada página, cuántos controles pequeños tiene y dónde están.
`tests/e2e/ahora-movil.e2e.ts` mira «Ahora» de la caja1 de la demo: a 390 px, que ningún texto
visible del dibujo de la caja mide menos de 11 px de pantalla ni pisa a otro, que el dibujo no se
toca y su pista remite a la lista, y que las ocho salidas, una línea cada una, miden menos de
500 px con el detalle abriéndose debajo; a 320 px, que el estado de «Ventilador interior» se lee
entero; en una tablet táctil de 1024 × 768, que el dibujo tampoco se toca y la lista abre los menús;
a 1440 px, que el dibujo es el de siempre (letra del atributo y piezas tocables). Con
`SETOPS_E2E_CAPTURAS=<carpeta>` deja las capturas del dibujo y de la lista en cada ancho.
`tests/e2e/cabecera-ancha.e2e.ts` mira la cabecera de una estación a 1440 y a 820 px: como mucho tres
filas, ningún enlace que repita una pestaña, las consignas a un clic y el «⋯» con el ratón, con el
teclado y sin JavaScript.
`tests/e2e/calendario-movil.e2e.ts` mira el calendario de la demo sin JavaScript: a 390 px, que el
mes en curso empieza en hoy, que los días pasados se despliegan y su resumen dice cuántas tareas
quedan vencidas, y que los títulos de las fases van a la izquierda; a 1440 px, que sigue la rejilla.
`tests/e2e/explicaciones-movil.e2e.ts` repite la medida de 44 px y la de desbordes en las mismas
páginas (el relleno apretado no baja la zona táctil), y toca cada «?» a la
vista (el de una sección, el de un bloque y el de un término): mide 44 × 44, abre su texto junto
a él y dentro de la pantalla y se cierra al tocar fuera. El motivo de la columna «Estado» de las
salidas, en Placa y composición, abre su frase sin descuadrar la ficha.
`tests/e2e/dispositivos.e2e.ts` usa los perfiles «iPhone 13» e «iPad (gen 7)» de Playwright
(`devices`), con WebKit o, si no arranca, con Chromium (lo dice al empezar): en el iPhone, el «⋯»
de la cabecera abre la hoja de acciones dentro de la pantalla, debajo del «⋯» y de la leyenda de
la demo y sin que nada la tape, arriba del todo y con la página desplazada, y se cierra al tocar
fuera, con Escape y con el propio «⋯»; en el iPad ese «⋯» no sale (sí el del menú) y las pestañas y acciones de la
cabecera miden 44 px. En los dos, las secciones plegadas (Rendimiento, Ayuda, «Equipo de las
cajas» de Inventario, «Filtros» del Calendario) se abren y se cierran al tocarlas, y un ancla
(`/referencia/ayuda#vpd`, el índice de la Ayuda, «Más en el glosario») despliega su sección y
lleva a ella. Si el título cortado con «…» se lee bien no lo mide: es de mirarlo.

### Regresión visual

`npm run test:visual` (configuración en `vitest.visual.config.ts`, todo en `tests/visual/`)
captura la web con Chromium de `playwright-core` y compara cada captura con su referencia,
guardada en el repositorio en `tests/visual/referencias/<plataforma>/`. Son 296: cada sección
del catálogo (`/referencia/componentes/<id>`, solo el contenido, sin la barra) en claro y en
oscuro a 1440 y a 390 px, y veintidós pantallas en claro a 390, 1440, 1920 y 2560 px (la portada
de promoción, Cómo empezar, inicio, Estaciones en tarjetas y en tabla, una estación en Ahora, Histórico, Diagnóstico,
Mantenimiento, Configuración, Placa y composición y Registro, un cultivo en Resumen y en Fotos,
Cultivos, Gráficas, Tareas, el Calendario en mes y en agenda, Actividad, el centro de alertas y
Sistema): las dos anchas son las de los anchos de página, el lateral del panel y los
formularios en columnas. Aparte,
`tests/visual/muchas-cajas.visual.ts` captura el escenario de 30 cajas («Probar la web con muchas
cajas») en claro a 390, 1440 y 2560 px: el inicio compacto y en tarjetas, la barra lateral,
`/estaciones` en tabla, `/cultivos`, el tablero por fase y la pared en mosaico, 21 más (unos
tres minutos; solas, `npm run test:visual -- muchas-cajas`). Lo común a las dos baterías está en
`tests/visual/captura.ts`. La de la demo tarda unos once minutos, más la compilación si hace falta; no entra en
`npm test` ni en `npm run test:e2e`, y es un paso aparte: no hay CI en el repositorio que lo
corra, así que se lanza a mano antes y después de tocar estilos o componentes. Sin Chromium
(`npx playwright install chromium`) se salta.

Para que dos ejecuciones salgan iguales píxel a píxel, la web corre en modo demo con 7 días
sembrados (la de muchas cajas, con su escenario sembrado y sus estaciones también congeladas, y
espera a que todas estén sondeadas) y:

- **la fecha parada** en el servidor (`tests/visual/reloj-fijo.mjs`, cargado con
  `NODE_OPTIONS=--import`: `Date.now()` y `new Date()` dan siempre el 12 de mayo de 2026 a
  las 10:30 en `Europe/Madrid`) y en el navegador (`context.clock.setFixedTime`);
- **las cajas simuladas congeladas** (`SETOPS_DEMO_CONGELADA=si`: sin el tic de cada segundo
  y sin ruido en las medidas);
- el navegador con movimiento reducido, animaciones apagadas, sin cursor de texto, escala de
  píxel 1, `es-ES` y la zona horaria fija; la ventana se agranda hasta el alto de la página
  antes de capturar, para que lo fijo (la barra lateral, la de abajo del móvil)
  salga una vez y en su sitio, y se espera a que las imágenes estén decodificadas. Agrandarla
  cambia lo que mide en `vh` (la letra de la pared, en «medida» y «fundamentos»), que a su vez
  cambia el alto: se repite hasta que la página cabe, y en cada paso se espera a que se asiente
  (sin transiciones en marcha y diez fotogramas con el mismo alto), no un tiempo fijo;
- **la letra sin subpíxel** (`--disable-lcd-text`): en Fedora, `10-sub-pixel-rgb-for-kde.conf`
  lo enciende solo si `XDG_CURRENT_DESKTOP` dice KDE, así que sin esto la batería daba otras
  capturas lanzada desde una terminal del escritorio que desde un servicio;
- **un contexto de navegador nuevo por captura**: compartido, lo que dejaba una página (lo
  visitado hace poco en la barra lateral, las imágenes ya escaladas) cambiaba la siguiente, y
  una captura salía distinta sola (`-t`) que con toda la batería;
- una visita a «Placa y composición» de cada caja antes de capturar: la primera apunta lo que
  ha cambiado en la placa desde la siembra, y según quién acabe antes la lista de «Cambios» lo
  enseña ya o en la visita siguiente;
- los puertos libres (`127.0.0.1:43797`), la versión de la web y la del firmware simulado se
  cambian en el texto por `127.0.0.1:3000`, `0.0.0` y `0.0.0-sim` antes de capturar, para que no
  fallen al publicar.

El render de la letra cambia entre máquinas (sistema, tipos instalados, versión de Chromium),
así que las referencias van **por plataforma**: el sistema de `/etc/os-release` y la versión
mayor de Chromium, por ejemplo `fedora-45-chromium-159`, o lo que diga
`SETOPS_VISUAL_PLATAFORMA`. Se comparan solo en la misma plataforma en que se generaron; en
otra, la batería falla diciendo que no hay referencias para ella. La versión que toca es la que
fija el `playwright-core` del lock (`browserVersion` de `chromium` en
`node_modules/playwright-core/browsers.json`; la 1.65.2 pide el build 1255, Chromium 159). Si falta
ese navegador, se instala (`PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright-core install chromium`):
no se renombra la carpeta a la versión que haya en la máquina.

**Umbral** (`tests/visual/comparar.ts`): un píxel cuenta como distinto si alguno de sus
canales se mueve más de 4 (de 255), y una captura falla con más de 8 píxeles distintos. En
la misma plataforma dos ejecuciones dan casi lo mismo: solo se mueve, de vez en cuando, el
antialias del borde de una foto escalada (de 1 a 8 píxeles); con más margen se colarían
cambios reales (mover 5 unidades el azul de `--musgo` cambia miles de píxeles en «Botones»).
Antes de capturar se espera a que cada imagen esté decodificada (`decode()`) y medio segundo
tras agrandar la ventana, para que las imágenes no salgan en blanco ni a medio escalar. Aun
así, de vez en cuando (una de cada treinta capturas, más o menos) Chromium pinta las esquinas
redondeadas de las fotos con unos píxeles distintos. Por eso una captura que no coincide se
repite en una página nueva hasta tres veces antes de fallar (un cambio de verdad sale igual
las tres), y al actualizar solo se guarda una captura que haya salido igual dos veces.

**Cuando falla**, deja en `tests/visual/resultados/` (fuera de git) tres imágenes por
captura: `<nombre>.actual.png`, `<nombre>.referencia.png` y `<nombre>.diferencias.png`, la
referencia en gris claro con los píxeles que cambian en rojo (y en magenta lo que sobra o
falta si cambia el tamaño). El mensaje de error dice cuántos píxeles y dónde está la imagen.

**Regenerar las referencias a propósito**, tras un cambio visual buscado o en una plataforma
nueva:

```sh
npm run test:visual -- --actualizar              # todas
npm run test:visual -- --actualizar -t botones   # solo las que casan con «botones»
```

Reescribe solo las que cambian más allá del umbral (las demás no se tocan, para no ensuciar
el diff), añade las que faltan y, si se corre la batería entera, borra las que ya no se
capturan. Mira las nuevas antes de hacer commit: son lo que la batería dará por bueno. Una
sección nueva del catálogo entra sola (sale de `SECCIONES_CATALOGO`); una pantalla nueva se
añade a `PANTALLAS` en `tests/visual/capturas.visual.ts`.

### Probar la web con muchas cajas

La web se pensó para 2–5 cajas. Para verla y medirla con muchas hay un escenario de **30
estaciones** (`simulador/muchas-cajas.ts`): cuatro salas (`incubacion-01`…, `fruct-a-01`…,
`fruct-b-01`… y `lab-01`…, cada una una zona de la web, menos `lab-04`, que queda sin zona), 59 cultivos de ocho especies en fases distintas, seis cajas con una
alerta (un sensor caído, sin agua, la puerta abierta y una **caída**, `fruct-a-06`), tres con el
depósito por rellenar, una **en pausa** (`incubacion-06`) y una fuera de servicio (`lab-02`). Un
solo comando lo siembra, lo simula y arranca la web:

```sh
npm run muchas-cajas                 # unos 15 s de siembra; la web, en http://127.0.0.1:3030/
npm run muchas-cajas -- --ayuda      # --puerto, --puerto-cajas, --horas, --base, --conservar, --compilada, --sin-web
```

Usa su propia base (`datos/muchas-cajas.db`, que borra y vuelve a sembrar en cada arranque salvo
con `--conservar`): la de siempre no se toca, y la demo pública sigue con sus cuatro cajas. Levanta
29 estaciones simuladas en `127.0.0.1:8101`–`8130` (la caída no se levanta), sin mDNS y sin
guardar nada en `datos/simulador`, y la web con `next dev` (`--compilada` para `next start`).
Ctrl+C lo para todo. Las dos mitades también van por separado: `SETOPS_DB=ruta npm run sembrar --
--escenario muchas-cajas [--horas N]` (solo en una base vacía; 24 h de lecturas por minuto de cada
caja, sus cultivos con la receta de serie de su especie, unas 110 tareas y las alertas activas que
daría el motor) y `npm run simulador -- --escenario muchas-cajas`.

`tests/e2e/muchas-cajas.e2e.ts` arranca ese escenario y recorre el inicio (`/`), `/estaciones`,
`/cultivos`, `/tareas`, `/graficas` y `/pared` a 390 y 1440 px: cargan sin error ni desborde
horizontal; prueba además el desplegable de cajas y la rejilla de `/graficas`, y que el mosaico de la
pared enseña 30 y 40 cajas a la vez a 1920 y 2560 px. `npm run medir:muchas-cajas` mide el tiempo de respuesta del servidor y las consultas
SQL de cada una (`tests/e2e/contar-sql.mjs`, que solo se carga para esa medición) y saca las
capturas; el resultado y los problemas que se ven están en
[`docs/interfaz/muchas-cajas.md`](../docs/interfaz/muchas-cajas.md), con la línea base, el estado
final y lo pendiente.

A partir de cuántas cajas cambia cada pantalla está en `src/lib/umbrales-cajas.ts` (con más de
ocho: barra recortada, inicio compacto, `/estaciones` en tabla, lecturas en vivo cada 30 s y la
retención recomendada). Cómo se ve cada una:

| Pantalla | Dónde se cuenta |
|---|---|
| Barra lateral y selector del móvil | «Con muchas cajas», en la navegación |
| Inicio | «Panel de inicio», «Con muchas cajas» |
| `/estaciones` | «Secciones y subsecciones» |
| `/cultivos`, `/flujo`, `/tareas` y alertas | «Zonas» y el apartado de cada página |
| `/graficas` | «Explorador de gráficas», «Elegir entre muchas cajas» |
| `/pared` | «Vista de pared», «Mosaico, para muchas cajas» |

### Probar la web con datos de ejemplo

Para ver gráficas de meses, cultivos con su diario o la exportación sin esperar a que se
llene el histórico, `npm run sembrar` llena la base con datos de demostración:

```sh
SETOPS_DB=datos/demo.db npm run sembrar -- --dias 60   # unos 12 s
SETOPS_DB=datos/demo.db npm run dev
```

Deja cuatro estaciones, con la MAC del simulador y sus direcciones (de `127.0.0.1:8081` a
`:8084`): `caja1` y `caja2` (sin calentador), de setas; `caja3`, un armario de albahaca, y `caja4`,
unas bandejas de microgreens de rabanito, las dos con su cultivo en curso, sus fases, su diario y sus
fotos (en `caja3` hay además una planta de colección, una orquídea mariposa con la receta de serie de
la *Phalaenopsis*, que va por fecha: lleva 200 días, no se cosecha y no manda en las consignas, que
son las de la albahaca), y con el histórico justo (7 días la de albahaca, los de su cultivo la de brotes); las lecturas por minuto de los últimos `--dias`
días (por defecto 60, como mucho 400), generadas avanzando la estación simulada segundo a
segundo dentro del propio script, sin HTTP; los resúmenes por hora de `lecturas_hora`; un
cultivo cerrado en caja1 con tres cosechas y otro en curso en caja2, con anotaciones de los
cuatro tipos; y eventos: el alta, un cambio de consignas, un corte de WiFi de 3 h (con su
hueco en el histórico) y un fallo pasajero del SCD40. caja1 es una **caja ampliada**: además
de las cuatro salidas de siempre lleva un tercer atomizador (`atomizador_c`, GPIO 13), un
ventilador interior (`ventilador_int`, 14), una tira LED con horario (`luz`, 16) y una
bomba de rellenado con su flotador (`bomba`, 17), con su pieza del catálogo, su consumo, su
actividad en `actividad_salidas` y dos cambios en el historial de su composición
(`SALIDAS_AMPLIADAS` en `scripts/sembrar.ts`). Las estaciones salen desconectadas; con
`npm run simulador -- --estaciones 2 --salida-extra atomizador_c:humedad:13
--salida-extra ventilador_int:recirculacion:14 --salida-extra luz:luz:16
--salida-extra bomba:rellenado:17 --sensor-deposito` en otra terminal pasan a conectadas.

Para las pantallas de las olas 12 a 17 deja además: una receta propia con oleadas
(«Gírgola por oleadas (demostración)»: incubación, fructificación, reposo y vuelta a
fructificar, con sus tareas por fase y su consumo de insumos) y un cultivo suyo en la segunda
vuelta de fructificación, con fotos en el diario; cultivos con linaje (del lote de un
proveedor, una división del cerrado y otro del mismo lote); tareas de varios tipos y
urgencias (vencidas, para hoy, próximas, hechas, de fase, de mantenimiento, de compra y de
reglas); un inventario con cinco insumos, sus movimientos y el grano por debajo del mínimo,
en la lista de la compra; tres reglas, dos con disparos en el histórico y una en pausa; el
consumo de las salidas de caja1; un mantenimiento hecho; alertas de caja2 para el centro de
alertas (el corte y el fallo del SCD40, resueltos, y su depósito de 1 h por rellenar, pospuesto
hasta mañana a las 8:00; la activa, el depósito de caja1, ya sembrada y sin ver, como la daría el motor en su primera vuelta, para que esté desde el arranque); y algo en la papelera (una tarea,
una anotación y un cambio de fase cancelado). Todo se fecha desde el final del histórico en
la zona de la web (`SETOPS_TZ`), así que las urgencias salen igual a cualquier hora. Lo de
demostración lleva «demostración» en el nombre: `--forzar` lo quita y lo vuelve a crear, sin
tocar lo demás.

Si la base ya tiene alguna estación, se niega y no escribe nada (sale con código 1), para no
mezclar datos de demostración con los reales. Con `--forzar` siembra igualmente: quita solo
las cuatro de demostración (las de la MAC del simulador, con todo su histórico) y las
vuelve a crear; las demás estaciones no se tocan. Mejor usarla con una base aparte en
`SETOPS_DB`, como arriba.

## Estructura

| Ruta | Qué hay |
|---|---|
| `src/app/` | Páginas y acciones de servidor |
| `src/lib/api-estacion/` | Cliente tipado de la API de la estación, tipos del contrato, validación de consignas y de la composición (`composicion.ts`, con `admitePwm`) y lectura del historial que guarda la estación (`historial.ts`) |
| `src/lib/componentes/catalogo.ts`, `src/lib/composicion-formulario.ts` | Catálogo de piezas (conmutadores, cargas y sensores; datos sin React) y la lógica del formulario de la subsección «Placa y composición» |
| `src/lib/composicion.ts`, `src/lib/api-estacion/salidas.ts` | Piezas montadas, historial de cambios y lo visto en la placa (migración 38); `salidasDe`, las salidas de una estación en su orden (las cuatro de siempre y las añadidas) |
| `src/lib/db/` | Conexión SQLite y migraciones |
| `src/lib/estaciones.ts` | Alta, listado y baja de estaciones |
| `src/lib/descubrimiento.ts` | Descubrimiento por mDNS |
| `src/lib/recolector.ts` | Sondeo de las estaciones, estado en vivo, desconexión y avisos |
| `src/lib/turnos-sondeo.ts` | Cuántas estaciones se sondean a la vez y su reparto por el periodo |
| `src/lib/historico.ts` | Lecturas por minuto y resúmenes por hora: guardarlos y leerlos agregados por rango, y la caché del panel |
| `src/lib/magnitudes.ts` | Registro único de magnitudes: nombre, unidad, color, columnas, consigna, sensor y nombres en los CSV, Prometheus, `/api/v1` y Home Assistant (ver «Cómo añadir una magnitud») |
| `src/lib/dli.ts`, `src/lib/dli-datos.ts`, `src/app/componentes/bloque-dli.tsx`, `src/app/componentes/formulario-lamparas.tsx`, `src/app/acciones-lamparas.ts` | Luz diaria (DLI) estimada: el cálculo, lo que da cada lámpara, el DLI de cada día y su serie, lo que se enseña y el formulario |
| `src/lib/ajustes-en-cache.ts` | Ajustes de la instalación del panel, guardados un minuto por estación para no pedirlos a la placa en cada refresco |
| `src/lib/clave-caja.ts`, `src/lib/api-estacion/clave.ts` | La contraseña de la caja: si la tiene (caché de un minuto de su `/api/info`), y cambiarla o quitarla con `PUT /api/clave` poniendo al día lo que la web guarda de ella |
| `src/lib/refresco.ts` | Qué dice el indicador de refresco: al día (en vivo o cada 5 s), en pausa o sin respuesta, con la hora de los datos |
| `src/lib/en-vivo.ts`, `src/lib/en-vivo-servidor.ts`, `src/app/api/eventos/` | Actualización en vivo: avisos del servidor por un flujo de eventos, con vuelta atrás al refresco periódico |
| `src/lib/resumen-corte.ts` | Resumen que se anota al volver de un corte de más de 30 min: cuánto duró, lo recuperado y el valor peor |
| `src/lib/relleno-historial.ts` | Relleno de los huecos del histórico con el historial que guarda la estación (`/api/historial`) |
| `src/lib/arranques.ts` | Eventos de los arranques de la placa que la web no había anotado (`/api/registro`) |
| `src/lib/mantenimiento-historico.ts` | Relleno de los resúmenes por hora al arrancar, retención (`SETOPS_RETENCION_DIAS`) y purga diaria de la papelera |
| `src/lib/tamano-base.ts` | Cuánto va a crecer la base y qué retención recomendar |
| `src/lib/glosario.ts`, `src/lib/primeros-pasos.ts`, `src/lib/novedades.ts`, `src/app/referencia/ayuda/`, `src/app/referencia/novedades/` | Ayuda: el glosario y «cómo se hace» (una sola fuente para el «?» y `/referencia/ayuda`), los primeros pasos de la portada y las novedades del CHANGELOG con su aviso tras actualizar |
| `src/lib/version-disponible.ts`, `src/lib/firmware-release.ts`, `src/lib/actualizacion-web.ts`, `src/app/sistema/seccion-version.tsx`, `src/app/sistema/acciones-version.ts`, `src/app/componentes/aviso-version.tsx`, `src/app/componentes/version-web.tsx` | Versiones nuevas: la comprobación diaria en GitHub (`SETOPS_BUSCAR_VERSIONES`), su aviso, la pestaña «Versión» de Sistema (`src/app/sistema/version/`), la descarga verificada del firmware de la release y la petición al actualizador con la copia previa |
| `../actualizador/`, `../instalacion/`, `../instalar.sh`, `../scripts/actualizar.sh`, `docker/restaurar.sh` | Actualizador (Node sin dependencias + Compose), instalación de referencia, instalador, actualización de un clon con Node, y la restauración de la copia dentro de la imagen (`setops-restaurar`) |
| `src/lib/papelera.ts`, `src/app/sistema/papelera/` | Papelera: lo borrado que se puede recuperar (tareas, anotaciones, cambios de fase cancelados y especies propias), recuperarlo, borrarlo del todo y purgarlo a los 30 días |
| `src/lib/aviso-temporal.ts`, `src/lib/aviso-servidor.ts` | El aviso temporal que deja una acción («Tarea borrada. Deshacer»): su cookie y cómo ponerlo |
| `src/lib/exportar.ts`, `src/app/estaciones/[id]/exportar.csv/` | Exportación del histórico a CSV |
| `src/lib/exportar-cultivos.ts`, `src/app/cultivos/cultivos.csv/`, `src/app/cultivos/anotaciones.csv/` | Exportación de los cultivos y su diario a CSV |
| `src/lib/inventario.ts`, `src/lib/inventario-formato.ts`, `src/lib/lista-compra.ts`, `src/app/inventario/`, `src/app/componentes/formularios-inventario.tsx`, `lista-compra.tsx` | Inventario de insumos: existencias por movimientos, tarea de compra, lista de la compra marcable con «Comprado», gasto de los cultivos y del mantenimiento, coste por cultivo (`inventario-formato.ts` y `lista-compra.ts`, sin base de datos: los usa también el navegador) |
| `src/lib/equipo.ts` | El equipo de las cajas en el inventario (migración 40): lo que monta cada estación (`equipo_montado`), sus filas de categoría `equipo` y su «en uso» |
| `src/lib/vistas.ts`, `src/lib/vistas-claves.ts`, `src/lib/vistas-estado.ts`, `src/lib/vista-activa.ts`, `src/app/acciones-vistas.ts`, `src/app/vistas/usar/`, `src/app/sistema/vistas/`, `src/app/componentes/controles-vista.tsx`, `src/app/componentes/selector-vista.tsx` | Vistas (migración 41): las vistas y lo que oculta cada una, sus claves por patrón de página, la vista de la petición, sus acciones, el cambio de vista por GET, «Gestionar vistas», las casillas de «Editar vista» y el desplegable de la barra |
| `src/lib/zonas.ts`, `src/app/acciones-zonas.ts`, `src/app/sistema/zonas.tsx`, `src/app/componentes/selector-zona.tsx`, `src/app/componentes/formulario-zona.tsx`, `src/lib/filtro-cajas.ts`, `src/app/componentes/filtro-cajas.tsx` | Zonas (ver «Zonas»): la sala o la estantería de cada caja, su gestión en «Sistema › Estaciones», la agrupación de las listas (`estacionesPorZona`) y el filtro común `?zona=<id>` con su selector, y la barra que filtra por caja, zona y texto las listas de muchas cajas |
| `src/lib/exportar-inventario.ts`, `src/app/inventario/insumos.csv/`, `src/app/inventario/movimientos.csv/` | Exportación del inventario a CSV |
| `src/lib/recetas-archivo.ts`, `src/app/recetas/[id]/receta.json/`, `src/app/recetas/importar-receta.tsx` | Exportar una receta como archivo JSON e importarla (validada y como propia) |
| `src/lib/receta-de-cultivo.ts`, `src/app/cultivos/[id]/receta/` | «Crear receta de este cultivo»: la propuesta por fase, las diferencias con la receta de origen y el guardado como receta y perfiles propios |
| `src/lib/resultados-especie.ts`, `src/app/recetas/ficha-especie.tsx` | «Tus resultados» de la ficha de una especie: sus cultivos cerrados, el mejor primero |
| `src/lib/copia.ts`, `src/app/api/copia/` | `GET /api/copia`: copia de seguridad de la base de datos; `GET /api/copia/<nombre>`: descarga de una copia automática |
| `src/lib/copias-programadas.ts` | Copias automáticas diarias con rotación (`SETOPS_COPIAS_DIR`), el último intento en `ajustes_web`, sus avisos por los canales y la descarga de cada una |
| `src/lib/eventos.ts` | Registro de eventos de cada estación: anotarlos y listarlos por páginas, con orden y filtro |
| `src/lib/lista-estaciones.ts` | «Estaciones» en tarjetas o en tabla (la forma de partida y la recordada) y las acciones de las cajas elegidas, con sus límites y sus enlaces |
| `src/lib/lotes.ts`, `src/lib/actualizar-todas.ts`, `src/lib/acciones-lote.ts`, `src/lib/acciones-caja.ts`, `src/app/estaciones/lote/`, `src/app/sistema/firmware/` | Acciones sobre varias cajas: la previsión, la ejecución y el despliegue escalonado; los nombres y enlaces de las acciones; aplicar consignas y pausar una caja (lo usan también sus páginas); la confirmación, el resultado y «Firmware de las cajas» |
| `src/lib/tabla.ts` | Estado de una tabla de datos en la URL: orden, filtro y página, y aplicarlos en memoria |
| `src/lib/busqueda.ts`, `src/lib/busqueda-formato.ts`, `src/app/buscar/`, `src/app/api/buscar/` | Búsqueda global (la paleta de Ctrl+K y `/buscar`): qué se busca y cómo, sin acentos ni mayúsculas; el resaltado y los extractos |
| `src/lib/ota.ts` | Actualizar el firmware desde el panel: comprobaciones, envío, espera a que vuelva y evento |
| `src/lib/firmware-fallido.ts`, `src/lib/versiones.ts` | La versión de un archivo de firmware, por qué no arrancó y si ya falló en esa caja; comparar versiones |
| `src/lib/alertas.ts` | Motor de alertas: reglas con su espera, tabla `alertas` y reparto de los avisos |
| `src/lib/limites-caja.ts` | Los límites críticos que valen ahora en una caja: la fase en curso de cada cultivo casada con la de su especie |
| `src/lib/companeros.ts`, `src/lib/companeros-caja.ts`, `src/app/componentes/convivencia.tsx` | Compañeros de caja: el cruce de los rangos de sus especies, las consignas propuestas y el aviso antes de un cambio de fase que perjudica a otro |
| `src/lib/encaje.ts`, `src/lib/encaje-cajas.ts`, `src/app/componentes/encaje-caja.tsx` | Si una caja puede con una especie, por lo que ha conseguido hasta ahora y lo que no puede por construcción |
| `src/lib/mantenimiento.ts` | Mantenimiento de cada caja: tabla `mantenimientos`, horas de uso desde el último y recordatorios |
| `src/lib/agua-pocas-sales.ts` | La casilla «Agua de pocas sales» de cada caja y el aviso de las especies que la piden |
| `src/lib/canales-alerta.ts` | Canales de notificación: ntfy, webhook y Telegram |
| `src/lib/latido.ts`, `src/app/sistema/estado-latido.tsx`, `src/lib/parada.ts` | Si es setops lo que se para: el latido saliente y su estado en Sistema, y el aviso al volver tras una parada |
| `src/lib/centro-actividad.ts`, `src/lib/grupos-actividad.ts`, `src/lib/sucesos-web.ts`, `src/app/actividad/`, `src/app/componentes/lista-actividad.tsx`, `src/app/componentes/marcar-actividad.tsx` | Centro de actividad: la unión ordenada de las fuentes con sus filtros y su cursor, las novedades desde la última visita, el resumen de 24 h, los sucesos de la web sin estación (copias), la página, las entradas (también «Lo último» del panel) y la cookie de lo visto |
| `src/lib/lo-ultimo-visto.ts`, `src/app/acciones-actividad.ts` | Lo visto de «Lo último» del panel: el corte y las entradas sueltas en `ajustes_web`, su compactación y las acciones de marcar |
| `src/lib/pared.ts`, `src/app/pared/`, `src/app/estilos/paginas/pared.css` | Vista de pared para una pantalla fija: parámetros de la URL, lo urgente, las dos densidades (columnas y mosaico), el enlace para una pantalla, la rotación entre grupos de cajas, el desplazamiento contra las marcas, la página sin barra y la parte de cliente (pantalla completa, Wake Lock) |
| `src/lib/acciones-rapidas.ts`, `src/app/rapido/`, `src/app/componentes/acciones-rapidas.tsx`, `boton-accion-rapida.tsx`, `navegacion-inferior.tsx` | Acciones rápidas del móvil: qué acciones hay y sobre qué, el cultivo o la caja que ya viene elegido (página de origen o último usado, cookie `setops_rapido`), la página de cada acción, la navegación de abajo con «Más» y el «+» con su hoja |
| `src/lib/reglas.ts`, `src/lib/reglas-formato.ts`, `src/lib/reglas-formulario.ts`, `src/app/reglas/` | Reglas de la persona: condiciones, ámbito y acciones (tarea, aviso, anotar; ninguna de control), el motor que las evalúa tras el recolector, el registro de disparos y el ensayo contra el histórico (`reglas-formato.ts`, sin base de datos: lo usa también el editor), el formulario y las páginas |
| `src/lib/tareas-receta.ts` | Tareas de las recetas: las plantillas de una fase se crean al entrar el cultivo en ella (al empezarlo, a mano o por el planificador), sin duplicarse, y las de la fase anterior que aún no tocan van a la papelera |
| `src/lib/tareas-sugeridas.ts` | Las tareas que suelen hacerse en cada clase de fase, con las palabras de cada tipo de cultivo: las llevan las recetas predefinidas y se proponen al escribir una receta para una especie |
| `src/lib/necesidades-receta.ts` | Lo que una receta pide y una caja no lleva (atomizadores, calentador, ventilador, sensor de CO₂, luz), en frases, para el asistente |
| `src/lib/calendario.ts`, `src/lib/ical.ts`, `src/lib/calendario-ics.ts`, `src/app/calendario/`, `src/app/api/v1/calendario.ics/` | Calendario: los eventos con fecha de cada fuente, por día de la zona (`calendario.ts`), la página con sus vistas, sus paneles y el arrastre de tareas, y el iCal con su acceso por token (`ical.ts`, `calendario-ics.ts`) |
| `src/lib/resumen-tareas.ts` | Resumen de la mañana por los canales de alerta: la hora elegida en `/sistema`, una vez al día y solo si hay algo que contar (tareas, cambios de fase, cajas fuera de consigna, depósitos, oleadas) |
| `src/lib/informes.ts`, `src/app/informes/` | Informe semanal: semanas ISO en la zona, el informe de cada estación, su texto y el planificador que lo envía los lunes |
| `src/lib/envios-pendientes.ts` | Lo que el informe semanal, el resumen diario y el aviso de parada no han entregado por un canal: se apunta en `ajustes_web`, se reintenta con espera creciente dentro de su plazo y, al acabarse, se abandona con un suceso en la actividad |
| `src/lib/grafica.ts` | Geometría de las gráficas (tramos, ejes) y punto más cercano al puntero |
| `src/lib/explorador.ts`, `src/lib/explorador-datos.ts`, `src/lib/magnitudes-disponibles.ts`, `src/lib/graficas-guardadas.ts`, `src/app/graficas/` | Explorador de gráficas: el estado en la dirección, la resolución por rango, el acercamiento, las marcas y el CSV de lo que se ve (`explorador.ts`, sin base de datos), la lectura de cajas, cultivos y marcas (`explorador-datos.ts`), qué magnitudes tienen datos (`magnitudes-disponibles.ts`), y las gráficas guardadas con sus acciones (`graficas-guardadas.ts`, `acciones.ts`) |
| `src/lib/patrones.ts`, `src/lib/patrones-datos.ts`, `src/app/graficas/patrones.tsx` | Mapa de calor por día y hora y distribución (los tipos `calor` y `distribucion` del explorador): las agregaciones por día y hora de la zona, la posición respecto a la consigna, los percentiles y los intervalos del histograma (`patrones.ts`, sin base de datos), y la lectura por cajas, cultivo y fases (`patrones-datos.ts`) |
| `src/lib/actividad.ts`, `src/lib/actividad-datos.ts`, `src/lib/actividad-sql.ts`, `src/app/componentes/actividad.tsx`, `src/app/graficas/actividad.tsx` | Actividad de las salidas, agua y energía (el bloque «Actividad» del histórico, el tipo `actividad` del explorador y el resumen del informe semanal): tiempos, encendidos, ciclo de trabajo, estimaciones, señales y reparto por cultivo (`actividad.ts`, sin base de datos), la lectura y el consumo guardado de cada salida y el precio del kWh (`actividad-datos.ts`), lo que se suma por horas y cuartos de hora en SQL (`actividad-sql.ts`), y el dibujo |
| `src/lib/micelio.ts`, `src/lib/micelio-datos.ts`, `src/app/componentes/micelio.tsx` | Actividad del micelio estimada por el CO₂: los tramos con el ventilador parado, su pendiente, las medianas y la tendencia (`micelio.ts`, sin base de datos), la tabla `micelio_hora` (cálculo al cerrar cada hora y relleno hacia atrás) y las series del cultivo, del explorador y de «Cómo va» (`micelio-datos.ts`), y el dibujo con su explicación |
| `src/lib/linea-de-vida.ts`, `src/lib/linea-de-vida-eje.ts`, `src/app/componentes/linea-de-vida.tsx`, `zoom-linea-de-vida.tsx` | Línea de vida de un cultivo: fases, cajas, hitos, clima por día y tareas colocados sobre un eje de días (`linea-de-vida.ts`), el paso de las fechas y los niveles de acercamiento (`linea-de-vida-eje.ts`, sin base de datos: lo usa también el navegador), el dibujo con su tabla cronológica y la capa cliente que lo acerca |
| `src/lib/tablero-rendimiento.ts`, `src/app/rendimiento/`, `src/app/componentes/tablero-rendimiento.tsx` | Tablero de rendimiento: filtros, fichas de cada cultivo, grupos, indicadores, curvas acumuladas, cosechas en el tiempo, clima de la fructificación y próxima oleada; la página, su CSV y sus gráficas |
| `src/lib/comparar.ts`, `src/app/cultivos/todos/` | Comparar de dos a cuatro cultivos (en «Todos»): ids pedidos, cifras de cada uno (también sus oleadas y su coste) y medias del clima por día de cultivo; `src/app/cultivos/comparar/` solo redirige |
| `src/lib/coste-cultivo.ts`, `src/lib/coste-cultivo-datos.ts` | Coste total y por kilo de un cultivo (insumos más energía estimada): la cuenta pura y sus datos, comunes al resumen, el informe, la comparación y `cultivos.csv` |
| `src/lib/portada.ts` | Resumen de la portada, estado de cada medida frente a su consigna y serie reducida de las minigráficas |
| `src/lib/psicrometria.ts` | VPD, punto de rocío y humedad absoluta calculados de la temperatura y la humedad |
| `src/lib/placas.ts`, `src/lib/placa-en-cache.ts`, `src/app/placas/` | La placa de cada estación (`GET /api/placa`, con caché de un minuto): las filas de sus sensores y sus salidas, sus avisos y los bloques que pinta «Placa y composición»; `/placas/<id>` redirige ahí y sirve `esquema.svg` |
| `src/lib/salud.ts` | Salud de una placa en los últimos 30 días: lecturas válidas, huecos, fallos y recuperaciones por sensor, señal WiFi por horas, reinicios y comparación entre cajas |
| `src/lib/cableado/`, `src/app/cableado/`, `scripts/esquemas.ts` | Esquemas de conexión de una caja: datos (componentes, bornes, conexiones y GPIO), generador del SVG y de la tabla, la página «Cableado» y el script que escribe `docs/esquemas/` |
| `src/lib/icono.ts`, `src/app/manifest.ts`, `scripts/iconos.ts` | Icono de la web (SVG y PNG, normales y enmascarables, dibujados sin dependencias) y manifiesto para instalarla |
| `src/lib/aplicacion.ts`, `src/app/abrir`, `src/app/sw.js`, `src/app/sin-conexion` | La web instalada: qué abre el icono, accesos directos, service worker y página sin conexión |
| `src/lib/consignas-formulario.ts` | Lectura, validación y mensajes del formulario de consignas |
| `src/lib/ajustes-formulario.ts` | Lectura, validación y mensajes de los ajustes de la instalación y de la calibración del CO₂ |
| `src/lib/perfiles.ts` | Perfiles de cultivo predefinidos y propios, con su variante de noche y su horario de luz |
| `src/lib/horario-luz.ts`, `src/lib/luz-caja.ts` | Horario de luz de un perfil: validación, textos y campos; y ponerlo en la caja y decir cómo la tiene |
| `src/lib/franja-agua.ts`, `src/lib/franja-caja.ts` | Franja de pH y de conductividad de un perfil: validación, textos y campos; y la que toca ahora en una caja |
| `src/lib/perfiles-archivo.ts`, `src/app/perfiles/perfiles.json/`, `src/app/perfiles/importar-perfiles.tsx` | Exportar los perfiles propios como paquete JSON e importarlo (validado, con vista previa y todo o nada) |
| `src/lib/ciclo.ts`, `src/app/componentes/ciclo-dia-noche.tsx` | Ciclo día y noche de consignas: tramo en vigor, revisión del planificador y el bloque del panel |
| `src/lib/aclimatacion.ts`, `src/lib/aclimatacion-pasos.ts`, `src/app/componentes/aclimatacion.tsx` | Aclimatación: los escalones entre dos perfiles, la revisión del planificador y el bloque «Aclimatando» del panel |
| `src/lib/especies.ts`, `src/app/recetas/ficha-especie.tsx`, `src/app/especies/` | Catálogo de especies de serie (fases con su perfil y sus días, receta de partida y notas de cada una), a qué especie va cada receta, la ficha que se pinta en «Especies y recetas» y la redirección de `/especies` |
| `src/lib/especies-propias.ts`, `src/lib/especies-archivo.ts`, `src/lib/limites-especie.ts`, `src/app/especies/especies.json/`, `src/app/recetas/formulario-especie.tsx` | Especies propias: crearlas, editarlas, duplicarlas y borrarlas, y exportarlas e importarlas como archivo JSON |
| `src/lib/especie-completa.ts`, `src/app/especies/especie.json/`, `src/app/especies/resumen-completa.ts`, `src/app/recetas/compartir-especie.tsx`, `src/app/recetas/especie-completa.tsx` | Compartir una especie con sus recetas y sus perfiles en un solo archivo, e importarla con vista previa |
| `src/lib/clase-fase.ts` | Clase de cada fase de receta (arranque, crecimiento, producción, reposo, final): la propuesta por sitio y tipo, y la deducción para archivos antiguos |
| `src/lib/tipo-cultivo.ts`, `src/app/componentes/chip-tipo.tsx` | Tipo de cultivo (seta, planta, brotes, propagación, colección): sus nombres, el vocabulario de cada uno y los módulos que le aplican, y el chip que lo enseña junto al nombre |
| `src/lib/medidas-cultivo.ts`, `src/lib/medidas-cultivo-datos.ts`, `src/app/componentes/campos-medida.tsx`, `src/app/componentes/grafica-medida.tsx` | Medidas de la planta o el bloque: unidades, series por ejemplar, ritmo y comparación por día de cultivo; sus consultas, sus campos y su gráfica |
| `src/lib/cosecha.ts` | Cuánto fue una cosecha: gramos y lo contado (unidades, manojos o bandejas), sus sumas por unidad y sus textos |
| `src/lib/cultivos.ts` | Cultivos (lotes), su diario, totales de cosecha, rendimiento por oleada, orden de los cerrados y marcas de las gráficas |
| `src/lib/estres-cultivo.ts`, `src/app/componentes/estres-cultivo.tsx` | Horas fuera de rango de un cultivo: tiempo y acumulado por medida y fase, y episodios con lo que pasaba en la caja |
| `src/lib/tiempo-en-rango.ts`, `src/lib/tiempo-en-rango-datos.ts` | Tiempo dentro, fuera y sin datos de un rango cualquiera, y sus episodios; la cuenta pura y su lectura del histórico de una caja |
| `src/lib/estadisticas.ts` | Estadísticas del clima de un intervalo y de las fases de un cultivo (tiempo en consigna, medias, horas de actuador) |
| `src/lib/programaciones.ts` | Cambios de fase programados y el planificador que los aplica |
| `src/lib/recetas.ts`, `src/app/recetas/` | Recetas de cultivo (fases con perfil y duración): predefinidas, propias, el alta de un cultivo con receta y su línea de tiempo; y la página «Especies y recetas», que las lista por especie y las edita |
| `src/lib/grafo-receta.ts`, `src/lib/editor-receta.ts` | El grafo de una receta sin base de datos (sirve también en el navegador): colocación por niveles, trazado de las flechas, validación del editor y vista previa del calendario; y las operaciones del editor visual sobre un borrador |
| `src/lib/lider.ts` | Cerrojo en la base para que, con dos procesos sobre el mismo SQLite, solo uno sondee |
| `src/app/cultivos/` | Lista y alta de cultivos, y la página de cada uno con su diario |
| `src/lib/fotos.ts`, `src/lib/fotos-formato.ts`, `src/app/componentes/campo-fotos.tsx`, `src/app/cultivos/fotos/[id]/` | Fotos de las anotaciones del diario: validación y guardado en la tabla `fotos`, reconocimiento del formato por el contenido, reducción y miniaturas en el navegador y la ruta que las sirve |
| `src/lib/camara.ts`, `camara-horario.ts`, `capturas.ts`, `capturas-cultivo.ts`, `foto-camara.ts`, `foto-con-luz.ts`, `timelapse.ts`, `src/app/acciones-camara.ts`, `src/app/componentes/vista-camara.tsx`, `visor-imagen.tsx`, `capturas-recientes.tsx`, `foto-camara.tsx`, `formulario-camara.tsx`, `formulario-timelapse.tsx` | La cámara de cada estación, sus fotos automáticas y los timelapses de un cultivo |
| `src/lib/diario.ts`, `src/lib/diario-filtro.ts`, `src/app/componentes/galeria-diario.tsx`, `comparar-fotos.tsx`, `filtro-diario.tsx`, `campo-etiquetas.tsx`, `src/app/cultivos/diario/` | Diario como algo que se busca y se mira: filtro en la URL y búsqueda, etiquetas, galería con visor y evolución, comparación de dos fotos, clima en el momento de cada foto y el diario de todos los cultivos |
| `src/lib/navegacion.ts`, `src/app/sistema/`, `src/app/referencia/`, `src/app/componentes/navegacion.tsx`, `migas.tsx` | La barra lateral: sus grupos, cuál es la actual y el orden propio arrastrable; las páginas de «Sistema» y de «Referencia» y las migas |
| `src/app/componentes/cabecera-seccion.tsx`, `teclas-pestanas.tsx`, `src/lib/secciones-web.ts` | La cabecera pegada de cada sección con las pestañas de sus subsecciones y las flechas ← → |
| `src/app/componentes/enlace.tsx`, `espera-navegacion.tsx`, `esqueleto.tsx`, `boton-conmutador.tsx` | Señales de espera: el `Link` propio, el esqueleto al navegar y el botón de los conmutadores |
| `src/lib/secciones-estacion.ts`, `src/lib/secciones-cultivo.ts` | Listas únicas de las subsecciones y secciones de una estación y de un cultivo: grupo, subsección, orden y pestañas |
| `src/app/estaciones/[id]/` | Panel de una estación con el histórico, el cambio de consignas y de ajustes, la calibración del CO₂, el mantenimiento (`acciones-mantenimiento.ts`), la actualización del firmware y los eventos (`eventos/`) |
| `src/instrumentation.ts` | Arranque: migraciones, recolector, planificador, mantenimiento del histórico y descubrimiento |
| `src/app/api/salud/` | `GET /api/salud` para el `HEALTHCHECK` |
| `src/lib/api-v1.ts`, `src/lib/api-v1-acceso.ts`, `src/lib/metricas.ts`, `src/app/api/v1/` | API de lectura para integraciones y métricas de Prometheus ([`docs/api-web.md`](../docs/api-web.md)): respuestas sacadas del recolector y de SQLite, y su acceso con `SETOPS_API_TOKEN` o la sesión |
| `src/lib/acceso.ts`, `acceso-servidor.ts` | Quien solo puede ver (usuarios de Home Assistant que no son administradores, [docs/home-assistant.md](../docs/home-assistant.md)): sin escribir, sin Sistema y sin la copia de la base |
| `src/lib/sesion.ts`, `src/proxy.ts`, `src/app/entrar/` | Contraseña de acceso opcional (`SETOPS_CLAVE`): cookie de sesión, límite de intentos, comprobación de cada petición y página de entrada |
| `Dockerfile`, `docker/`, `docker-compose.yml` | Imagen para un servidor y ejemplo de compose |
| `scripts/avisos-terceros.mjs`, `licencias/`, `LICENSE` | Avisos de licencias de terceros que lleva la imagen y copia de la licencia de la raíz |
| `simulador/` | Estación simulada (`npm run simulador`) |
| `scripts/sembrar.ts` | Datos de demostración en la base (`npm run sembrar`); también los siembra el modo demo al arrancar |
| `src/lib/demo.ts`, `src/lib/demo-arranque.ts`, `src/app/componentes/promocion.tsx`, `copiar-ordenes.tsx`, `src/lib/capturas-portada.ts`, `scripts/capturas-portada.ts`, `public/portada/`, `leyenda-demo.tsx`, `guarda-demo.tsx`, `src/app/inicio/`, `src/app/panel-inicio.tsx` | Modo demo (`SETOPS_DEMO`): variables, base propia, siembra y cajas simuladas al arrancar, reinicio diario, portada de promoción con sus capturas, leyenda fija, aviso de solo lectura y el panel en `/inicio` |
| `tests/` | Tests con Vitest |

Las llamadas a las estaciones salen siempre del servidor de Next, nunca del navegador:
la estación no envía cabeceras CORS.
