# Hoja de ruta

Lo que falta en setops, ordenado por olas, y lo que se ha descartado. Aprobada el
2026-12-03; olas 6 a 11 añadidas el 2026-12-03. Una casilla sin marcar es algo que
**todavía no existe** o no está comprobado.

**Cada tarea que cierre una parte de esta hoja de ruta la pone al día** en el mismo PR:
marca su casilla o, si cambia el alcance, corrige su línea.

## Punto de partida

El firmware 0.4.0 tiene lectura de sensores, lazo de control con salvaguardas (también la
de actuador sin efecto), API HTTP con ajustes, calibración del CO₂ y token opcional, y
actualización por WiFi. La web da de alta estaciones, muestra su estado, guarda el
histórico, cambia consignas con perfiles de cultivo y tiene imagen Docker y simulador.
El firmware se ha flasheado en una placa real, sin sensores ni actuadores cableados.

## Ola 1: errores que cuestan datos y cimientos

- [x] Pedir confirmación antes de quitar una estación y avisar de que se borra su histórico
- [x] Fijar las versiones de la plataforma y de las bibliotecas en PlatformIO
- [x] Comprobar firmware y web en cada PR (verificador propio `ci/propio`; GitHub Actions retirado el 2026-12-03)
- [x] Contrato: `mac` en `/api/estado` y capacidades en `/api/info`
- [x] Tolerar fallos sueltos de sensor y recuperar el bus I²C
- [x] Diagnóstico en `/api/estado`: motivo del reinicio, memoria y retraso del lazo

## Ola 2: identidad, histórico y acceso

- [x] Verificar la identidad de cada estación, refrescar nombre y versión y validar sus respuestas
- [x] Guardar en el histórico la actividad de los actuadores y los datos secundarios
- [x] Mostrar la actividad de los actuadores en las gráficas
- [x] Registro de eventos de cada estación
- [x] Exportar el histórico a CSV y descargar una copia de la base de datos
- [x] Pruebas de humo de extremo a extremo con el simulador
- [x] Contraseña opcional de acceso a la web

## Ola 3: alertas, ajustes y salvaguardas

- [x] Alertas por ntfy, webhook o Telegram, enviadas desde la web
- [x] Ajustes de instalación por API y desde el panel
- [x] Configurar el SCD40 (autocalibración, altitud) y recalibrarlo, también desde el panel
- [x] Salvaguarda de actuador sin efecto (atomizadores o calentador; p. ej. depósito vacío)
- [x] Accesibilidad del panel y de las gráficas

## Ola 4: cultivo y funciones avanzadas

- [x] Cultivos (lotes) y diario por estación
- [x] Cambio de fase programado (aplicar un perfil en una fecha)
- [x] Actualizar el firmware de una estación desde el panel
- [x] Token opcional para las escrituras de la API
- [x] Agregados horarios y retención configurable del histórico
- [ ] Nebulización por ráfagas con reposo

## Ola 5: publicación

- [ ] Decidir la licencia y la visibilidad del repositorio
- [x] Licencia, guía para contribuir y política de seguridad
- [x] Versión única y publicación automática de firmware e imagen al etiquetar
- [ ] Instalador del firmware desde el navegador

## Ola 6: lo que se ve y lo que se cablea

- [x] Tema oscuro automático con conmutador manual
- [x] Etapa de potencia, protecciones y presupuesto de corriente en hardware.md
- [x] Esquemas de conexión de las placas, generados y visibles en la web
- [x] El portal pide la contraseña de actualización actual antes de cambiarla
- [x] Medias de 90 días y 1 año por días de la zona horaria
- [x] Portada como panel general con minigráficas y cultivo en curso
- [x] Vista móvil, icono y manifiesto (sin service worker ni push)
- [x] Preparar el firmware 0.4.0

## Ola 7: entender el clima de la caja

- [x] Déficit de presión de vapor (VPD) y punto de rocío
- [x] Estadísticas del clima por cultivo y por fase
- [ ] Comparar cultivos lado a lado
- [ ] Alertas por anomalías
- [ ] Informe semanal

## Ola 8: cultivo guiado

- [x] Recetas de cultivo con fases
- [ ] Catálogo de especies
- [ ] Cosechas por oleada y rendimiento
- [ ] Fotos en el diario
- [ ] Mantenimiento y recordatorios

## Ola 9: datos, integraciones y calidad

- [ ] Copias de seguridad automáticas
- [x] API de lectura de la web (/api/v1) para integraciones
- [ ] Métricas en formato Prometheus
- [x] Simulador más realista y con escenarios
- [ ] Datos de demostración y pruebas de extremo a extremo de los flujos
- [x] Cabeceras de seguridad y páginas de error
- [x] Guía de solución de problemas

## Ola 10: firmware y hardware opcional

- [x] Pausa de mantenimiento
- [x] Prueba de salidas para la puesta en marcha (pendiente de decisión)
- [ ] Historial de lecturas en la placa (/api/historial)
- [ ] Rellenar los huecos del histórico con el historial de la placa
- [ ] Registro persistente de arranques en la placa
- [ ] Sensor opcional de nivel del depósito
- [ ] Sonda opcional de temperatura del sustrato
- [ ] Potencia del ventilador por PWM

## Ola 11: UX, UI y navegación

Añadida el 2026-12-03. La web se navega en dos modos: «Día a día», con lo necesario para
el uso diario, y «En profundidad», que añade a la vista el resto.

- [x] Refresco fiable del panel: ajustes en caché y hora real de los datos
- [ ] Confirmar antes de borrar anotaciones, recetas y perfiles
- [x] Cabecera con sección actual, página «Sistema», migas y títulos
- [ ] Cada salida dice qué hace y por qué; cada medida, cómo va frente a su objetivo
- [ ] Modo diario y modo profundidad: preferencia, conmutador y portada
- [ ] Página de la estación en los dos modos, por grupos y con índice
- [ ] Sistema visual: escalas de tipografía, espaciado y radios
- [ ] Componentes compartidos: mensajes, secciones, insignias y ayudas
- [ ] Cultivos y página de un cultivo en los dos modos
- [ ] Formularios de consignas y de ajustes más claros
- [ ] Estados de carga y de espera
- [ ] Leer el valor de un instante en las gráficas
- [ ] Cierre: e2e de los dos modos, textos y documentación por pantalla

## Fuera de las olas

- [ ] Guía de construcción de una estación dentro de la web

## Depende de pruebas físicas

Necesita material, una placa o una caja montada; no se puede dar por hecho solo con tests
o con el simulador.

- [ ] Inventariar el hardware y comprar lo que falta (ver [hardware.md](hardware.md))
- [ ] Probar en una placa real el portal, mDNS, la API y el fallo de sensor
- [ ] Probar en banco el lazo de control, las salvaguardas y el perro guardián
- [ ] Probar la actualización por WiFi en una placa real
- [ ] Probar en banco los fallos sueltos de sensor, el diagnóstico y el actuador sin efecto
- [ ] Montar la primera caja y probarla 48 h
- [ ] Poner la altitud y calibrar al aire libre el SCD40 de cada caja

## Despliegue

Depende del servidor donde corra la web, no del código.

- [ ] Comprobar `docker build` y el contenedor en una máquina con Docker
- [ ] Desplegar la web en un servidor, accesible solo por la red privada
- [ ] Definir `SETOPS_TZ` en el despliegue
- [ ] Elegir y configurar el canal de alertas

## Descartado

| Qué | Por qué |
|---|---|
| MQTT y cualquier flujo iniciado por la placa | La red de las estaciones no puede iniciar conexiones: siempre es la web la que llama |
| Control PID | Los actuadores son todo o nada y el proceso es lento: basta la histéresis |
| Control de luz | No hay hardware para ello |
| Notificaciones push del navegador | Exigen HTTPS y la web se sirve por HTTP en la red privada |
| Internacionalización (i18n) | El proyecto es en español |
