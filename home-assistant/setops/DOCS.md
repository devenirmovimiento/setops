# setops

La web de las cajas de cultivo de setas y plantas [setops](https://github.com/devenirmovimiento/setops),
dentro de Home Assistant: el panel de cada caja en vivo, su histórico, los cultivos, las
tareas y las consignas, en la barra lateral. Es la misma web que se instala con Docker, sin
cuenta ni servicios en la nube: los datos se quedan en Home Assistant.

Las estaciones funcionan solas aunque la app esté parada: el control vive en cada caja.

**Antes, la caja.** Hace falta al menos una caja de setops con su firmware y conectada a la
misma red que Home Assistant: cómo montarla está en la
[guía de construcción](https://setops.devenirmovimiento.es/referencia/construir), y el firmware
se graba desde el navegador con el
[instalador](https://devenirmovimiento.github.io/setops/instalar/). El recorrido entero, en
[Cómo empezar](https://setops.devenirmovimiento.es/empezar).

## Instalar

1. En Home Assistant, **Ajustes › Apps › Instalar app**, menú **⋮ › Repositorios**, añade
   `https://github.com/devenirmovimiento/setops` y cierra. O, con un clic,
   [añade el repositorio a tu Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fdevenirmovimiento%2Fsetops).
2. Busca **setops** en la tienda, ábrelo e **Instalar**. Baja una imagen ya hecha (amd64 o
   aarch64, como una Raspberry Pi 4 o 5 de 64 bits): no compila nada en tu equipo.
3. En **Configuración**, pon lo que necesites (abajo) y **Iniciar**.
4. Activa **Mostrar en la barra lateral** si no lo está: sale **setops** con el icono de un
   brote. La primera vez tarda unos segundos en abrir: crea la base de datos.

Luego da de alta las estaciones en **Estaciones** (las encuentra solas en la red local si
**Encontrar las estaciones en la red** está encendido) y sigue con «Primeros pasos».

## Opciones

| Opción | Por defecto | Qué hace |
|---|---|---|
| Zona horaria | la de Home Assistant | Nombre IANA (`Europe/Madrid`) de las horas de las gráficas y de las tareas |
| Días de lecturas por minuto | `0` (todo) | Cuántos días se guardan las lecturas de cada minuto; los resúmenes por hora se guardan siempre |
| Encontrar las estaciones en la red | encendido | Busca las cajas por mDNS (`setops-<nombre>.local`). Apagado, se dan de alta a mano con su IP |
| Acceso de los usuarios que no son administradores | `ninguno` | Qué pueden hacer los demás usuarios de Home Assistant: `ninguno`, `ver` o `todo` (abajo) |
| Contraseña propia de setops | vacía | Para entrar sin Home Assistant (abajo). Dentro de Home Assistant no se pide: ya vale su sesión |
| Carpeta de las copias automáticas | vacía | Una carpeta dentro de `/share` (`/share/setops/copias`) en la que setops deja una copia de su base cada día y guarda las 14 últimas |
| Dirección del latido | vacía | Una dirección a la que setops hace una petición cada 2 minutos mientras funciona, para que avise otro programa si se para (abajo, «Si es setops lo que se para») |
| Entidades por MQTT | encendido | Con el add-on Mosquitto, las cajas y los cultivos salen como dispositivos y entidades de Home Assistant (abajo). Apagado, sin MQTT |
| Puerto para entrar sin Home Assistant | `0` (cerrado) | Abre la web también en `http://<ip-de-home-assistant>:<puerto>`, sin la sesión de Home Assistant (abajo). Pon entonces una contraseña propia |
| Otras variables de setops | ninguna | Una por línea, `SETOPS_NOMBRE=valor`, para lo que no tiene opción: los avisos por ntfy, Telegram o webhook (`SETOPS_NTFY_URL`, `SETOPS_TELEGRAM_TOKEN`…), la hora de las copias, el informe semanal… Están en el [README de la web](https://github.com/devenirmovimiento/setops/blob/main/web/README.md) |

Los cambios de opciones se aplican al reiniciar la app.

## Acceso y contraseña

El panel solo se abre con una sesión de Home Assistant: sin el puerto directo, setops no
escucha en ningún puerto de la red, solo atiende lo que le pasa Home Assistant.

### Compartir setops con otros usuarios de Home Assistant

No hace falta hacer administrador a nadie. En **Configuración › Acceso de los usuarios que no son
administradores**, elige y reinicia la app:

- **ninguno** (de fábrica): solo entran los administradores. Los demás ven el icono en su barra
  lateral, pero al abrirlo se les dice que no tienen acceso; cada uno puede quitarlo de su barra.
- **ver**: ven las cajas, los cultivos, las tareas, las gráficas y las cámaras, sin poder cambiar
  nada. No abren Sistema ni descargan la base de datos.
- **todo**: lo mismo que un administrador: consignas, luces, firmware y borrar datos incluidos.

La opción vale para todos los usuarios que no son administradores, también el de una tableta de
pared. Hace falta el Supervisor 2026.11 o posterior, que se actualiza solo.

### Contraseña propia

La contraseña propia de setops es opcional y **no se pide dentro de Home Assistant**: quien abre
el panel ya ha entrado en Home Assistant, así que la app le da la sesión de setops sin
preguntar. Sirve para la entrada sin Home Assistant (abajo), donde es lo único que protege la
web; allí la sesión dura 30 días en cada navegador.

### Entrar sin Home Assistant (puerto directo)

Con **Puerto para entrar sin Home Assistant** (por ejemplo `3000`), setops abre además ese
puerto en el equipo de Home Assistant: `http://<ip>:3000` abre la web sin pasar por Home
Assistant, desde cualquier equipo de la red. Es la misma web: lo que cambies por un lado se ve
por el otro. Las direcciones llevan la ruta del panel
(`http://<ip>:3000/api/hassio_ingress/<…>/setops/tareas`): es normal.

Aquí no hay sesión de Home Assistant delante: **pon una contraseña propia de setops**. Sin ella
la app arranca, pero cualquiera que llegue al puerto ve y cambia las cajas (lo avisa en el
registro de la app). Con el puerto abierto también se pueden usar la API de lectura (`/api/v1`,
con `SETOPS_API_TOKEN` en **Otras variables**), Prometheus y el calendario.

Para publicarla con tu dominio, un proxy inverso en otro equipo (Traefik, Coolify, Caddy,
nginx…) apunta a `http://<ip-de-home-assistant>:3000`, con HTTPS en el proxy y pasando
`Host` y `X-Forwarded-Proto` (lo hacen solos). Si es para internet, la contraseña no es
opcional.

## Las cajas y los cultivos en Home Assistant (MQTT)

Con el add-on **Mosquitto broker** instalado y la integración **MQTT** de Home Assistant
configurada, setops publica sus entidades solo (MQTT discovery), sin nada que copiar: en
**Ajustes › Dispositivos** sale un dispositivo por caja (temperatura, humedad, CO₂, VPD, punto
de rocío, sustrato y depósito si los lleva, cada salida, la conexión, el cultivo, su fase, el
día y el próximo cambio de fase) y uno **SetOps** con lo general (cajas conectadas, cultivos en
curso, tareas, alertas y el próximo cambio de fase). Se ponen al día cada 10 s, y quedan como
no disponibles con la app parada, o si setops deja de vigilar las cajas. Al quitar una caja en setops, su dispositivo desaparece.

La app pide el broker a Home Assistant al arrancar: no hay que poner usuario ni contraseña.
Para usar otro broker, ponlo en **Otras variables** (`SETOPS_MQTT_URL=mqtt://192.168.1.10:1883`,
`SETOPS_MQTT_USUARIO`, `SETOPS_MQTT_CLAVE`, y `SETOPS_MQTT_PREFIJO` si el prefijo de
descubrimiento no es `homeassistant`). **Sistema › Integraciones** dice si está conectado y
cuántas entidades publica.

Las entidades tienen el mismo nombre y el mismo `entity_id` que las del paquete de sensores
`rest` de **Sistema › Integraciones** (`sensor.<caja>_temperatura`…), así que un panel hecho con
ese paquete sigue valiendo. Si lo tenías, pásate así:

1. Quita el paquete (`packages/setops.yaml`) y reinicia Home Assistant.
2. En **Ajustes › Dispositivos y servicios › Entidades**, busca `setops`, selecciona las que salen como «ya no las
   proporciona la integración» y elimínalas: si no, las nuevas no pueden tomar su `entity_id` y
   salen con `_2`.
3. Reinicia la app setops. (Si ya salieron con `_2`, borra esas también y vuelve a
   reiniciarla.)

Usa una cosa o la otra, no las dos, y una sola instalación de setops con MQTT por broker.

## Si es setops lo que se para

Las alertas las manda setops: si se para él, no avisa nadie. Dos formas de enterarse, que se pueden
usar a la vez:

- **Desde Home Assistant**: **Sistema › Integraciones** genera la automatización
  `setops_parado.yaml`, que avisa cuando las entidades de setops llevan 10 minutos sin estar
  disponibles. No sirve si se para el equipo entero, porque Home Assistant va en él.
- **Desde otro equipo**: pon en **Dirección del latido** la de un monitor *push* de Uptime Kuma
  (con un intervalo de 300 segundos) o la de healthchecks (periodo de 5 minutos). setops la visita cada
  2 minutos mientras funciona, sin mandar datos, y el monitor avisa si deja de hacerlo. Trátala
  como una contraseña. **Sistema**, en las alertas, dice cómo va.

Además, si tienes un canal de aviso, al volver tras más de 10 minutos parado setops lo cuenta: «setops ha
estado parado de 14:28 a 15:26».

## Pasar una instalación de Docker a la app

La app puede empezar con la base de otra instalación de setops (todas sus cajas, cultivos,
histórico, tareas y ajustes):

1. Saca una copia entera de la base de la instalación de Docker: con la web parada
   (`docker compose stop`), copia `setops.db` de su volumen; o, sin pararla, con
   `sqlite3 setops.db ".backup importar.db"`, o con **Sistema › Descargar una copia de la base de
   datos** en su web. No copies el archivo con la web en marcha: le faltaría lo último (si al
   lado hay un `setops.db-wal`, está en marcha).
2. Déjala en la carpeta compartida de Home Assistant como **`/share/setops/importar.db`** (crea
   la carpeta `setops` si no está; con el add-on Samba, *File editor* o por SSH).
3. Reinicia la app setops. Al arrancar la pone en lugar de la suya, deja la que tenía como
   `setops.db.antes-<fecha>` en sus datos (por si hay que volver) y renombra la tuya a
   `importar.db.importada-<fecha>` para no repetirlo. Si la versión de la app es más nueva, pone
   al día la base sola. El registro de la app dice lo que ha hecho; si el archivo no es una base
   SQLite, o se copió con la web en marcha, lo dice y no toca nada.
   Si en **Sistema** tenías puesta la «Dirección de la web en los QR», cámbiala por la nueva
   (o déjala vacía).
4. Apaga la web de Docker: dos setops con las mismas cajas duplicarían los avisos y, con MQTT,
   publicarían las mismas entidades.

## Datos, copias y actualizaciones

- La base de datos (SQLite) va en los datos de la app. Las copias de seguridad de Home
  Assistant la incluyen; para que salga entera, la app se para mientras se hace la copia
  (unos segundos; las cajas siguen funcionando y solo falta ese rato en el histórico).
- Si conectas una cámara, sus fotos automáticas y los timelapses van también en los datos de la app y
  en las copias de Home Assistant: una foto 4K cada hora son entre 0,5 y 1,5 GB al mes. Con menos de
  1 GB libre deja de guardarlas.
- Desde **Sistema** se descarga una copia de la base cuando quieras (sin las fotos de la cámara).
- Home Assistant avisa de las versiones nuevas de la app y la actualiza; la web no pregunta a
  GitHub por las suyas. Al arrancar, la versión nueva aplica sola sus cambios en la base.
- El firmware de las estaciones: **Sistema › Versión** baja el de la última versión publicada
  cuando lo pides, y desde ahí se actualizan las cajas por WiFi.

## Por qué pide estos permisos

- **Red del sistema** (`host_network`): para encontrar las estaciones por mDNS, que no cruza
  la red interna de Home Assistant. setops solo acepta en su puerto las peticiones que llegan
  de Home Assistant (la dirección del Supervisor, 172.30.32.2); las demás reciben un 403. El
  puerto directo, si lo abres, es aparte y lo atiende para todos (con la contraseña de setops).
- **API del Supervisor** (`hassio_api`, el rol básico): solo para saber, al arrancar, la ruta y
  el puerto por los que Home Assistant le pasa el panel.
- **Carpeta compartida** (`/share`): para la carpeta de las copias automáticas, si la pones, y
  para importar la base de otra instalación (`/share/setops/importar.db`).
- **Servicio MQTT** (`services: mqtt:want`): para pedir a Home Assistant los datos del broker de
  Mosquitto, si lo hay. Sin él la app va igual, sin entidades por MQTT.

## Límites

- Sin el puerto directo, la API de lectura (`/api/v1`, Prometheus) y el calendario en iCal de
  setops no se pueden usar desde fuera: el panel solo se abre con una sesión de Home Assistant
  en el navegador. Para tener las cajas en Home Assistant, MQTT (arriba); el paquete de
  sensores `rest` de **Sistema › Integraciones** es para quien no tenga MQTT y abra el puerto
  directo, o para una instalación de setops con Docker en otra máquina.
- Las etiquetas con QR llevan la dirección del panel: abren setops en un móvil con la sesión
  de Home Assistant iniciada en ese navegador.
- La web instalada como aplicación (PWA) y su página sin conexión no están dentro de Home
  Assistant: usa la aplicación de Home Assistant.

## Ayuda

Problemas y propuestas: [issues de setops](https://github.com/devenirmovimiento/setops/issues).
Cómo funciona la app por dentro: [docs/home-assistant.md](https://github.com/devenirmovimiento/setops/blob/main/docs/home-assistant.md).

Licencia: MIT (el código) y CC BY-SA 4.0 (la documentación).
