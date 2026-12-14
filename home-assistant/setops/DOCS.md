# setops

La web de las estaciones de cultivo de setas [setops](https://github.com/devenirmovimiento/setops),
dentro de Home Assistant: el panel de cada caja en vivo, su histórico, los cultivos, las
tareas y las consignas, en la barra lateral. Es la misma web que se instala con Docker, sin
cuenta ni servicios en la nube: los datos se quedan en Home Assistant.

Las estaciones funcionan solas aunque la app esté parada: el control vive en cada caja.

## Instalar

1. En Home Assistant, **Ajustes › Apps › Instalar app**, menú **⋮ › Repositorios**, añade
   `https://github.com/devenirmovimiento/setops` y cierra.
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
| Contraseña propia de setops | vacía | Home Assistant ya pide su sesión para abrir el panel. Con ella, setops pide además la suya (abajo) |
| Carpeta de las copias automáticas | vacía | Una carpeta dentro de `/share` (`/share/setops/copias`) en la que setops deja una copia de su base cada día y guarda las 14 últimas |
| Otras variables de setops | ninguna | Una por línea, `SETOPS_NOMBRE=valor`, para lo que no tiene opción: los avisos por ntfy, Telegram o webhook (`SETOPS_NTFY_URL`, `SETOPS_TELEGRAM_TOKEN`…), la hora de las copias, el informe semanal… Están en el [README de la web](https://github.com/devenirmovimiento/setops/blob/main/web/README.md) |

Los cambios de opciones se aplican al reiniciar la app.

## Acceso y contraseña

El panel solo se abre con una sesión de Home Assistant: setops no escucha en ningún puerto
de la red, solo atiende lo que le pasa Home Assistant. Por defecto la entrada es solo para
administradores de Home Assistant.

La contraseña propia de setops es opcional y se suma a la sesión de Home Assistant: sirve si
quieres que un administrador de Home Assistant tenga que saber además la de setops. Su sesión
dura 30 días en cada navegador.

## Datos, copias y actualizaciones

- La base de datos (SQLite) va en los datos de la app. Las copias de seguridad de Home
  Assistant la incluyen; para que salga entera, la app se para mientras se hace la copia
  (unos segundos; las cajas siguen funcionando y solo falta ese rato en el histórico).
- Desde **Sistema** se descarga una copia de la base cuando quieras.
- Home Assistant avisa de las versiones nuevas de la app y la actualiza; la web no pregunta a
  GitHub por las suyas. Al arrancar, la versión nueva aplica sola sus cambios en la base.
- El firmware de las estaciones: **Sistema › Versión** baja el de la última versión publicada
  cuando lo pides, y desde ahí se actualizan las cajas por WiFi.

## Por qué pide estos permisos

- **Red del sistema** (`host_network`): para encontrar las estaciones por mDNS, que no cruza
  la red interna de Home Assistant. setops solo acepta en su puerto las peticiones que llegan
  de Home Assistant (la dirección del Supervisor, 172.30.32.2); las demás reciben un 403.
- **API del Supervisor** (`hassio_api`, el rol básico): solo para saber, al arrancar, la ruta y
  el puerto por los que Home Assistant le pasa el panel.
- **Carpeta compartida** (`/share`): solo si pones la carpeta de las copias automáticas.

## Límites

- La API de lectura (`/api/v1`, Prometheus) y el calendario en iCal de setops no se pueden
  usar desde fuera: el panel solo se abre con una sesión de Home Assistant en el navegador.
  El paquete de sensores de **Sistema › Integraciones** es para una instalación de setops con
  Docker en otra máquina.
- Las etiquetas con QR llevan la dirección del panel: abren setops en un móvil con la sesión
  de Home Assistant iniciada en ese navegador.
- La web instalada como aplicación (PWA) y su página sin conexión no están dentro de Home
  Assistant: usa la aplicación de Home Assistant.
- No hay paso automático desde una instalación de setops con Docker: una copia de esa base
  no se puede cargar todavía en la app.

## Ayuda

Problemas y propuestas: [issues de setops](https://github.com/devenirmovimiento/setops/issues).
Cómo funciona la app por dentro: [docs/home-assistant.md](https://github.com/devenirmovimiento/setops/blob/main/docs/home-assistant.md).

Licencia: MIT (el código) y CC BY-SA 4.0 (la documentación).
