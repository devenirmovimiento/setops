# Cambios de la app de Home Assistant

La app es la web de setops: lleva su número de versión, y lo que cambia en cada una está en
el [CHANGELOG de setops](https://github.com/devenirmovimiento/setops/blob/main/CHANGELOG.md),
en las secciones «Web». Aquí solo lo propio de la app.

## Sin publicar

## 0.43.0 — 2026-12-31

- Sin cambios propios de la app: más de dos tramos al día en los perfiles, la limpieza del depósito de un toque y una
  librería actualizada por seguridad.

## 0.42.0 — 2026-12-31

- Sin cambios propios de la app: especies de clima delicado de serie, horas fuera de rango, si una caja puede con una
  especie y el recordatorio de limpiar el depósito de la niebla.

## 0.41.0 — 2026-12-30

- Opción nueva, **Dirección del latido**: setops hace una petición cada 2 minutos a Uptime Kuma, healthchecks u otro
  mientras funciona, para que avise otro programa si se para. Vacía de fábrica.

## 0.40.0 — 2026-12-30

- Sin cambios propios de la app: Estaciones más corta en el móvil, gráficas que dicen de qué caja es cada límite,
  Especies y recetas con buscador y las tareas vencidas en ámbar en toda la web.

## 0.39.0 — 2026-12-29

- Sin cambios propios de la app: en el móvil, el Panel empieza por las cajas y el calendario por hoy; y las
  estaciones se ven en la barra lateral sin desplazarla.

## 0.38.0 — 2026-12-29

- Opción nueva, **Acceso de los usuarios que no son administradores**: ninguno (de fábrica), ver o todo. El
  icono de setops sale ahora en la barra lateral de todos los usuarios; sin acceso, la página se lo dice.
  Necesita el Supervisor 2026.11 o posterior.

## 0.37.0 — 2026-12-28

- Sin cambios propios de la app: encender cualquier luz a mano un tiempo (firmware 0.46.0 en la caja).

## 0.36.0 — 2026-12-28

- Sin cambios propios de la app: el firmware de todas las cajas se actualiza con un solo botón.

## 0.35.0 — 2026-12-28

- Sin cambios propios de la app: luces de colores, cada una con su programación (firmware 0.44.0 en la caja).

## 0.34.0 — 2026-12-28

- Sin cambios propios de la app: restablecer la instalación, registro de errores para enviar por correo y la
  cámara en grande en el Panel. La copia de antes de restablecer se guarda en los datos de la app, así que
  cuenta en sus copias de seguridad: bórrala desde la web cuando no la necesites.

## 0.33.0 — 2026-12-28

- Sin cambios propios de la app: la cámara se amplía dentro de la web y hace fotos al momento.

## 0.32.0 — 2026-12-28

- Las fotos automáticas y los timelapses de las cámaras van en los datos de la app (`/data/camara`), así
  que ocupan sitio en ella y en sus copias de seguridad. La app incluye ahora `ffmpeg` y ocupa unos 120 MB
  más.

## 0.31.0 — 2026-12-28

- La descripción de la app dice que setops es para setas y para plantas. Sin cambios de funcionamiento.

## 0.30.0 — 2026-12-26

- Sin cambios propios de la app: zonas y pantallas para muchas cajas, cultivos de plantas, brotes
  y propagación, horario de luz por fase y sensor de luz (firmware 0.35.0). Las migraciones de la
  base se aplican solas al arrancar.

## 0.29.0 — 2026-12-22

- Sin cambios propios de la app: la web aprovecha el ancho en pantallas grandes, exporta e
  importa perfiles de consignas y cambia o quita la contraseña de la caja (firmware 0.30.0).

## 0.28.0 — 2026-12-21

- Para limpia: al pararla o actualizarla, sale con 0 en menos de un segundo y el registro del
  Supervisor ya no dice «did not handle SIGTERM … exit code 143».

## 0.27.0 — 2026-12-21

- Sin cambios propios de la app: «Configuración» sin ajustes escondidos, «Qué toca ahora»
  separa lo urgente de lo rutinario, «Aplicar a la estación» siempre a la vista, avisos de
  datos viejos en «Ahora» y @bardioc/ui 0.11.4.

## 0.26.0 — 2026-12-20

- Sin cambios propios de la app: el buscador encuentra los ajustes, la portada destaca las
  cajas que piden atención, «Preparar para entregar» una estación y la corrección de
  calibración de la sonda del sustrato.

## 0.25.0 — 2026-12-16

- Una sola densidad, la compacta (ya no se elige), y el tema con un conmutador de iconos
  (claro, oscuro y el del sistema) al pie de la barra.

## 0.24.1 — 2026-12-16

- Sin cambios propios de la app: la portada de la demo enseña las instrucciones de instalación
  enteras.

## 0.24.0 — 2026-12-16

- Página «Cómo empezar» (Referencia): la caja, dónde verla (Docker, esta app o, más adelante,
  solo la caja) y qué hacer después. La documentación de la app recuerda que hace falta una
  caja con su firmware en la red.

## 0.23.0 — 2026-12-16

- Más componentes de la web sobre @bardioc/ui (tablas, campos con unidad, listas de datos,
  estados, selectores); sin cambios propios de la app.

## 0.22.1 — 2026-12-16

- Dentro de Home Assistant ya no se pide la contraseña propia de setops: vale la sesión de Home
  Assistant. El puerto directo la sigue pidiendo.

## 0.22.0 — 2026-12-16

- Opción `mqtt` (encendida): con el add-on Mosquitto, las cajas y los cultivos salen como
  dispositivos y entidades de Home Assistant, sin configurar nada (pide el broker al
  Supervisor: `services: mqtt:want`).
- Opción `puerto_web` (cerrada): abre la web también en un puerto propio, sin pasar por Home
  Assistant (para la LAN o un proxy inverso con dominio). Pide la contraseña propia de setops.
- Importar la base de una instalación de Docker: se deja en `/share/setops/importar.db` y se
  reinicia la app.

## 0.21.0 — 2026-12-14

- Primera versión de la app: la web en el panel de Home Assistant (ingress), con las opciones
  de zona horaria, días de lecturas por minuto, descubrimiento mDNS, contraseña propia,
  copias automáticas en `/share` y otras variables de setops. Imagen para amd64 y aarch64.
