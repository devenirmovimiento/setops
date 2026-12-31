# Reglas para agentes

- Proyecto en español: textos de la interfaz, comentarios, commits y documentación.
- Monorepo: `firmware/` (PlatformIO, Arduino, ESP32 DevKit de 38 pines) y `web/`
  (Next.js, App Router, TypeScript). Cada uno con su propio README de arranque.
- El contrato entre ambos es la API HTTP del firmware, documentada en `docs/api.md`.
  Si cambias uno de los dos lados, actualiza ese documento y el otro lado en el mismo PR.
- Todo PR que toque `firmware/src`, `firmware/lib` o `firmware/include` sube
  `SETOPS_VERSION` (y `version` en `firmware/lib/setops_core/library.json`) y añade su
  entrada a `CHANGELOG.md`, con el tamaño del binario que dice `pio run`: dos firmwares
  distintos nunca dicen la misma versión. Se comprueba con `node scripts/comprobar-version.mjs --base origin/main`.
- La estación debe funcionar **sin la web**: el control vive en el ESP32. La web solo
  lee, guarda histórico y cambia consignas.
- Seguridad física: todo actuador que caliente o moje lleva un tiempo máximo encendido
  y se apaga si fallan los sensores. No quites esas salvaguardas. Única excepción,
  aprobada por el usuario: la prueba de salidas (`POST /api/prueba`) enciende un
  actuador sin mirar los sensores, pero solo unos segundos (5 como mucho lo que calienta
  o moja), uno cada vez, con la contraseña de actualización y contando para su tiempo
  máximo. Se admite también con la caja fuera de servicio (pedido por el usuario: es
  cuando se comprueba el cableado), no en pausa de mantenimiento. Segunda excepción,
  decidida por el usuario el 2026-12-09: el modo manual (`PUT /api/manual`) enciende una de
  las cuatro salidas de siempre **sin tiempo máximo** hasta que la persona la devuelva a
  `auto`, pero los atomizadores y el calentador siguen sin encender con el SHT45 caído, el
  calentador (también en la prueba) se apaga por encima de 35 °C (`sobretemperatura`), los
  atomizadores sin agua, nada en pausa de mantenimiento, con la contraseña de
  actualización y solo en RAM (un reinicio lo vuelve todo a `auto`). No amplíes esos
  límites ni añadas otra forma de encender a mano. Tercera, decidida por el usuario el 2026-12-28 y solo
  para la función `luz`: `PUT /api/luces` enciende o apaga una luz el tiempo pedido, 20 h como mucho, y
  vuelve sola a su horario; vale en pausa y fuera de servicio, con la contraseña de actualización, solo en
  RAM, y sin saltarse el corte por temperatura ni el SHT45 caído en la que `calienta`. La luz se apaga por encima de `luz.corte_c`, con
  35 °C de tope fijo, y la declarada `calienta`, también con el SHT45 caído: ese corte solo apaga.
  La recirculación (función `recirculacion`) puede ir siempre encendida con `recirculacion.continua`,
  `false` de fábrica (aprobado por el usuario el 2026-12-30): es la única función sin tiempo máximo ni
  pausa en automático, porque ni calienta ni moja. No extiendas esa excepción a ninguna otra salida.
  El riego (función `riego`, límites aprobados por el usuario el 2026-12-23) da dosis de 120 s como
  mucho, con 10 min de pausa como poco y 20 min de bomba al día como mucho, pruebas incluidas; se
  bloquea hasta que una persona lo quite, con la contraseña de actualización, si dos riegos seguidos
  no suben la humedad del suelo (sin sonda no se sabe, y la web lo avisa); no riega con la sonda en
  fallo (por humedad), sin agua, con agua en la bandeja, en pausa ni fuera de servicio, y no entra en
  el modo manual. Esos topes son fijos en el código: no los amplíes ni los hagas configurables por encima.
  El deshumidificador (función `secado`, aprobada por el usuario el 2026-12-23) seca 120 min seguidos como
  mucho y pasa siempre 3 min apagado antes de volver a arrancar, también en una prueba y tras un reinicio
  (su compresor); nunca va a la vez que un atomizador; se apaga con el SHT45 caído, por encima de la
  temperatura máxima (35 °C de tope fijo), en pausa y fuera de servicio; deja de insistir si no baja la
  humedad, y no entra en el modo manual.
  El aparato de frío (función `frio`, aprobada por el usuario el 2026-12-23) enfría 120 min seguidos como
  mucho y con 3 min de pausa como poco; con compresor (lo de fábrica) pasa siempre 3 min apagado antes de
  volver a arrancar, también en una prueba y tras un reinicio, y el lazo no lo para antes de 2 min salvo
  por una salvaguarda; nunca va a la vez que un calentador; no enfría a 8 °C o menos, diga lo que diga la
  consigna; se apaga con el SHT45 caído, en pausa y fuera de servicio; deja de insistir si no baja la
  temperatura, y no entra en el modo manual.
  El CO₂ para plantas (función `co2`, aprobada por el usuario el 2026-12-23) es un actuador con riesgo
  propio: el gas asfixia, no huele y el sensor de la caja no mide la habitación. La electroválvula,
  normalmente cerrada, da pulsos de 10 s como mucho, con 2 min de pausa como poco y 30 min de válvula
  abierta al día como mucho, pruebas incluidas. El CO₂ mínimo va de 600 a 1200 ppm y al menos 200 ppm por
  debajo del máximo; por encima de 1500 ppm no abre nunca y la extracción ventila; sin extracción
  instalada no se admite. Se queda cerrada sin SCD4x, con su lectura caída o dudosa, con la luz apagada,
  sin hora válida, mientras se extrae o se renueva, en pausa, fuera de servicio y al arrancar; se bloquea,
  también tras un reinicio, si 5 pulsos seguidos no suben el CO₂, y solo lo quita una persona con la
  contraseña de actualización; su prueba dura 2 s como mucho y no entra en el modo manual. La web exige
  aceptar el aviso de seguridad al activarlo, y su alerta de más de 2000 ppm ni se apaga ni se calla.
  Esos límites son fijos en el código: no los amplíes ni los hagas configurables por encima.
- La web es local y sin cuenta: nada de servicios en la nube. Su única salida a internet es
  la comprobación diaria de versiones en la API pública de GitHub (apagable con
  `SETOPS_BUSCAR_VERSIONES=no`) y la descarga del firmware de una release cuando la persona
  la pide. Lo demás, solo si la persona lo configura: las estaciones de la LAN, sus cámaras (la
  web les pide las fotos por HTTP), los canales de aviso que ponga, un broker MQTT de la LAN para las entidades de Home Assistant
  (`SETOPS_MQTT_URL`) y un latido sin datos a la dirección que ponga (`SETOPS_LATIDO_URL`, un secreto: ni en registros
  ni en páginas). El modo demo (`SETOPS_DEMO`) no escribe nada: toda petición que no sea
  GET/HEAD se rechaza en `web/src/proxy.ts`. Base de datos SQLite, y las
  migraciones se aplican solas al arrancar (`prisma migrate deploy` o equivalente), sin
  pasos manuales.
- Una migración que ya está en `main` no cambia nunca de número ni de contenido: la web
  desplegada la habrá aplicado. Si al juntar `main` en tu rama los números chocan, la tuya
  pasa al siguiente libre, detrás de las de `main`; jamás muevas una de `main`. (El
  2026-12-04 se renumeró una ya aplicada y los despliegues fallaron hasta el #88.)
- Borrado blando: las tareas, las anotaciones del diario, los cambios de fase cancelados y
  las especies propias no se borran desde la web, se marcan con `borrada_en` y van a la papelera
  (`web/src/lib/papelera.ts`). Toda consulta nueva sobre `tareas`, `anotaciones`,
  `programaciones` o `especies` lleva `borrada_en IS NULL`, salvo las de la propia papelera. Lo que se
  puede recuperar se borra sin preguntar y con el aviso de «Deshacer» (`ponerAviso`); lo
  irreversible, con el modal de confirmación.
- Estilos de la web: `web/src/app/globals.css` es solo el índice; las reglas van en las hojas
  de `web/src/app/estilos/` (una por familia de componentes en `componentes/`, una por
  página en `paginas/`; lo que usa más de una página va en `componentes/`). Una clase, una
  hoja: lo que pinta una clase, también en pantallas estrechas (`@container contenido` o
  `@media`, con los cortes de `variables.css`) y al imprimir, va en la hoja de esa clase
  (`tests/reparto-estilos.test.ts`). Un componente reutilizable nuevo se enseña en el
  catálogo (`/referencia/componentes`). Detalle en `web/README.md`, «Estilos».
- Sin hardware en el sandbox: el firmware tiene que compilar (`pio run`) y su lógica de
  control tiene tests nativos (`pio test -e native`). La web, `npm run build` y tests.
- Hardware, cableado y materiales: `docs/hardware.md`. Mantenlo al día, y con él la guía de
  construcción de la web (`web/src/app/referencia/construir/guia.mdx`).
