# Hoja de ruta

Lo que falta en setops, ordenado por olas, y lo que se ha descartado. Aprobada el
2026-12-03; olas 6 a 11 añadidas el 2026-12-03 y olas 12 a 17 el 2026-12-05. Una casilla sin marcar es algo que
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
- [x] Nebulización por ráfagas con reposo

## Ola 5: publicación

- [ ] Decidir la licencia y la visibilidad del repositorio
- [x] Licencia, guía para contribuir y política de seguridad
- [x] Versión única y publicación automática de firmware e imagen al etiquetar
- [x] Instalador del firmware desde el navegador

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
- [x] Comparar cultivos lado a lado
- [x] Alertas por anomalías
- [x] Informe semanal

## Ola 8: cultivo guiado

- [x] Recetas de cultivo con fases
- [x] Catálogo de especies
- [x] Cosechas por oleada y rendimiento
- [x] Fotos en el diario
- [x] Mantenimiento y recordatorios

## Ola 9: datos, integraciones y calidad

- [x] Copias de seguridad automáticas
- [x] API de lectura de la web (/api/v1) para integraciones
- [x] Métricas en formato Prometheus
- [x] Simulador más realista y con escenarios
- [x] Datos de demostración y pruebas de extremo a extremo de los flujos
- [x] Cabeceras de seguridad y páginas de error
- [x] Guía de solución de problemas

## Ola 10: firmware y hardware opcional

- [x] Pausa de mantenimiento
- [x] Prueba de salidas para la puesta en marcha (pendiente de decisión)
- [x] Historial de lecturas en la placa (/api/historial)
- [x] Rellenar los huecos del histórico con el historial de la placa
- [x] Registro persistente de arranques en la placa
- [x] Sensor opcional de nivel del depósito
- [x] Sonda opcional de temperatura del sustrato
- [x] Potencia del ventilador por PWM

## Ola 11: UX, UI y navegación

Añadida el 2026-12-03. La web se navegaba en dos modos: «Día a día», con lo necesario para
el uso diario, y «En profundidad», que añadía a la vista el resto. El 2026-12-07 los modos
se sustituyeron por subsecciones (abajo, «Secciones y subsecciones»).

- [x] Refresco fiable del panel: ajustes en caché y hora real de los datos
- [x] Confirmar antes de borrar anotaciones, recetas y perfiles
- [x] Cabecera con sección actual, página «Sistema», migas y títulos
- [x] Cada salida dice qué hace y por qué; cada medida, cómo va frente a su objetivo
- [x] Modo diario y modo profundidad: preferencia, conmutador y portada
- [x] Página de la estación en los dos modos, por grupos y con índice
- [x] Sistema visual: escalas de tipografía, espaciado y radios
- [x] Componentes compartidos: mensajes, secciones, insignias y ayudas
- [x] Cultivos y página de un cultivo en los dos modos
- [x] Formularios de consignas y de ajustes más claros
- [x] Estados de carga y de espera
- [x] Leer el valor de un instante en las gráficas
- [x] Cierre: e2e de los dos modos, textos y documentación por pantalla

## Ola 12: placas, sensores y conexión

Añadidas las olas 12 a 17 el 2026-12-05. Entre la ola 11 y estas se hicieron, fuera de la
hoja de ruta: la barra lateral, el panel de cultivos en marcha, varios cultivos por caja con
traslado, el panel derecho, el flujo de fases, las tareas, la actualización automática del
firmware y el modal de confirmación (ver [CHANGELOG.md](../CHANGELOG.md)).

- [x] Ficha de la placa en la API (`GET /api/placa`): chip, pines, bus I²C y sensores detectados
- [x] Sección «Placas»: cada placa con sus sensores y sus salidas
- [x] Diagrama de conexión de cada estación, generado de su configuración y con el estado en vivo
- [x] Salud de los sensores y de la señal WiFi a lo largo del tiempo
- [x] Corrección de calibración por sensor (humedad y temperatura)

## Ola 13: cimientos de la interfaz

- [x] Estilos partidos en hojas por bloque y catálogo de componentes
- [x] Tabla reutilizable: ordenar, filtrar y paginar
- [x] Paleta de comandos y búsqueda global
- [x] Deshacer para lo reversible, y papelera

## Ola 14: gráficos y análisis

- [x] Explorador de gráficas: varias cajas, rango libre, zoom y marcas
- [x] Línea de vida de un cultivo
- [x] Mapa de calor por día y hora, y distribuciones
- [x] Actividad de los actuadores, agua y energía
- [x] Actividad del micelio estimada por el CO₂
- [x] Tablero de rendimiento y cosechas

## Ola 15: cultivo y operación

- [x] Tareas: plantillas por fase, avisos y API
- [x] Inventario de insumos y lista de la compra
- [x] Calendario, con exportación iCal
- [x] Recetas con ramas, bucles y condiciones de paso
- [x] Editor visual de recetas y flujo con ramas
- [x] Trazabilidad: genealogía de lotes y etiquetas con QR
- [x] Diario: galería, comparación de fotos y búsqueda
- [x] Asistente para empezar un cultivo e informe de cierre

## Ola 16: control e integraciones

- [x] Ciclo día y noche de consignas
- [x] Reglas: cuando pasa algo, crear una tarea, avisar o anotar
- [x] Actualización en vivo sin recargar (SSE)
- [x] API de lectura ampliada y generador de configuración para Home Assistant

## Ola 17: experiencia

- [x] Centro de actividad
- [x] Vista de pared para una pantalla fija
- [x] Acciones rápidas en el móvil
- [x] Ayuda contextual, primer uso y estados vacíos
- [x] Accesibilidad: auditoría automática y atajos de teclado
- [x] Cierre: pruebas de extremo a extremo de lo nuevo y documentación por pantalla

## Ola 18: fiabilidad y lo que la placa hace sola

Añadida el 2026-12-11. Cada casilla es una tarea en Incubar (objetivo «Setops»).

- [x] Techo de temperatura para el calentador en modo manual (solo apaga; el valor lo aprueba el usuario)
- [x] Salud de los canales de aviso en «Sistema», y el informe, el resumen y las reglas que se reintentan
- [x] Las copias de seguridad avisan cuando fallan o se atrasan, y se listan y descargan en «Sistema»
- [x] Callar una regla de alerta en una caja
- [x] Diagnóstico de la placa: caídas de WiFi, fallos de sensor por tipo y recuperaciones del bus
- [x] La NVS no se reescribe con lo que no cambia
- [x] (Conservar la hora tras un reinicio, el ciclo día y noche en la placa y la composición con la placa
  sin responder están en «Composición de las estaciones»)

## Muchas cajas

Añadida el 2026-12-26: la web, pensada para 2 a 5 cajas, aguanta 30. Estado, umbrales y lo que
queda en [interfaz/muchas-cajas.md](interfaz/muchas-cajas.md).

- [x] Escala 1 — Escenario de 30 cajas para la siembra, el simulador y las pruebas, con su línea base
- [x] Escala 2 — Zonas para agrupar las cajas por sala o estantería
- [x] Escala 3 — Barra lateral con zonas plegables, fijadas, filtro y tope
- [x] Escala 4 — Inicio con lo urgente arriba, cajas por gravedad y zona, y vista compacta
- [x] Escala 5 — `/estaciones` en tabla, para ordenar, filtrar y comparar
- [x] Escala 6 — Filtro por caja y zona en Cultivos, el tablero por fase, Tareas y las alertas
- [x] Escala 7 — Acciones sobre varias cajas: perfil, pausa y firmware escalonado
- [x] Escala 8 — Avisos agrupados y tope de mensajes por hora
- [x] Escala 9 — Consultas agregadas, sondeo con tope y retención recomendada
- [x] Escala 10 — Gráficas por zona y en rejilla, y vista de pared en mosaico
- [x] Escala 11 — Umbrales en un solo módulo y regresión visual del escenario

## Más allá de las setas

Añadida el 2026-12-27: setops pasa a servir para cualquier vegetal con clima controlado y a
escalar a decenas de cajas (arriba, «Muchas cajas»). Aquí y en las cuatro secciones siguientes,
cada casilla es una tarea en Incubar (objetivo «Setops»).

- [x] Vegetal 1 — Tipo de cultivo (seta, planta, brotes, propagación) que decide vocabulario y módulos
- [x] Vegetal 2 — Especies propias como datos y especie explícita en cada receta
- [x] Vegetal 3 — Clase explícita en cada fase de receta, en vez de adivinarla por el nombre
- [x] Vegetal 4 — Cosecha por unidades, y origen, cierre e insumos también para plantas
- [x] Vegetal 5 — Registro único de magnitudes para histórico, gráficas, alertas e integraciones
- [x] Vegetal 6 — El asistente para empezar un cultivo se adapta al tipo
- [x] Vegetal 7 — Especies, perfiles y recetas de serie para brotes, plantas y propagación
- [x] Vegetal 8 — Simulador de cajas de plantas que transpiran, gastan CO₂ con luz y crecen
- [x] Vegetal 9 — Textos, portada, guía de construcción y demo: setops para setas y plantas

## Clima

- [x] Clima 1 — Atomizadores, ventilador, calentador y SCD40 que se pueden declarar no instalados
- [x] Clima 2 — Rangos de consignas para plantas y lazos que se pueden apagar
- [x] Clima 3 — Máximos de humedad y de temperatura que ventilan
- [x] Clima 4 — Firmware y web: deshumidificador para cuando ventilar no basta
- [x] Clima 5 — Firmware y web: salida de frío con protección de compresor
- [x] Clima 6 — Firmware y web: enriquecer CO₂ para plantas, con techo fijo y cortes de seguridad

## Luz

- [x] Luz 1 — Horario de luz por fase en perfiles y recetas
- [x] Luz 2 — Brillo y rampa por PWM, corte por temperatura y potencia propia por ventilador

## Sensores

- [x] Sensores 1 — Sensor de luz BH1750, informativo
- [x] Sensores 2 — Humedad del suelo con sondas capacitivas, informativa
- [x] Sensores 3 — Otros modelos: SHT31, BME280 y SCD41
- [x] Sensores 4 — Firmware y web: pH y conductividad del agua para hidroponía (informativos)

## Riego

Límites aprobados el 2026-12-23. De fábrica: 30 s por riego, 30 min de pausa y 10 min de bomba al
día. Topes fijos en el firmware: 120 s por riego, 10 min de pausa como poco y 20 min al día como
mucho. Se bloquea tras 2 riegos seguidos sin efecto, y el flotador de bandeja es opcional.

- [x] Riego 2 — Riego por bomba, por la humedad del suelo o por horario
- [ ] Riego 3 — Probar el riego en banco con agua: máximos, tope diario y bloqueo

## Especies delicadas

Añadida el 2026-12-30: lo que falta para cualquier planta o seta que pida un cuidado fino del
ambiente. La evaluación, con las fuentes de cada cifra, el orden recomendado y las decisiones de la
persona (2026-12-30), en [especies-delicadas.md](especies-delicadas.md).

- [x] Delicadas 1 — Evaluación: qué le falta a la web y a la caja para servir a cualquier especie de clima delicado
- [x] Delicadas 2 — Límites por especie: rango ideal y límite crítico de cada variable en cada fase
- [x] Delicadas 3 — Alertas graves por límite crítico de la especie, también con el lazo apagado
- [x] Delicadas 4 — Cultivos permanentes: plantas de colección sin cosecha ni final
- [x] Delicadas 5 — Fases por época del año: reposo invernal y ciclos que se repiten
- [x] Delicadas 6 — Firmware y web: regular la humedad por VPD, no solo por humedad relativa
- [x] Delicadas 7 — Aclimatación: pasar de un perfil a otro poco a poco, en varios días
- [x] Delicadas 8 — Luz diaria (DLI): cuánta luz recibe la planta al día y cuánta necesita
- [x] Delicadas 9 — ¿Puede esta caja con esta especie? Comprobarlo con lo que la caja ha conseguido
- [x] Delicadas 10 — Compañeros de caja: qué especies pueden convivir y con qué consignas
- [x] Delicadas 11 — Aviso anticipado: decir que una variable se va del límite antes de que llegue
- [x] Delicadas 12 — Horas fuera de rango: cuánto estrés ha pasado cada cultivo y cuándo
- [x] Delicadas 13 — Firmware y web: segundo sensor de clima para detectar que el principal miente
- [x] Delicadas 14 — Firmware y web: no ventilar por un máximo cuando el aire de fuera lo empeora
- [x] Delicadas 15 — Especies delicadas de serie: fichas, perfiles, recetas y simulador
- [ ] Delicadas 16 — Firmware y web: con dos sensores que no coinciden, nebulizar y calentar solo si los dos lo piden
- [ ] Delicadas 17 — Firmware y web: dos bombas de riego por caja con el tope diario compartido (después de Riego 3)
- [x] Delicadas 18 — Agua de la niebla: recordar vaciar y limpiar el depósito, y saber si es de pocas sales
- [x] Delicadas 19 — pH y conductividad del agua por especie y fase, con aviso si se salen
- [x] Delicadas 20 — Firmware y web: recirculación continua del aire interior
- [x] Delicadas 21 — Firmware y web: más de dos tramos al día en las consignas

## Secciones y subsecciones

Añadida el 2026-12-07.

- [x] Cabecera de sección reutilizable, pegada arriba, con las pestañas de sus subsecciones y ← →
- [x] Sin conmutador de modo: lo del día a día primero y la profundidad en subsecciones
- [x] Una sola entrada por estación en la barra; su mantenimiento y su configuración, subsecciones (con «Diagnóstico» y la ficha de la placa)
- [x] Estructura propuesta de la barra y orden propio arrastrable por dispositivo
- [x] «Empezar un cultivo», «Anotar» y la configuración de las gráficas, en el panel derecho
- [x] Estado general de la caja en todas sus subsecciones, con marcas en las pestañas y alertas por caja en la barra (web 0.10.0)
- [x] Cambiar de caja en la barra conservando la subsección (web 0.10.0)
- [x] Arrastrar para reordenar la barra también con el dedo (hoy, ratón y teclado)
- [x] Un selector de caja en la cabecera del móvil (hoy, cambiar de caja pasa por la barra)

## Composición de las estaciones

Añadida el 2026-12-07. Cada estación se arma con las piezas que haya y crece con el tiempo.

- [x] Qué conmuta cada salida (MOSFET, relé, SSR), aparte de su polaridad; un relé nunca recibe PWM
- [x] Pines de cada salida y sensor guardados en la placa, sin recompilar
- [x] Varias salidas por función (atomizadores, ventiladores, calentadores), cada una con sus salvaguardas
- [x] Luz con horario (la hora la pone la web), recirculación interior y bomba de rellenado con enclavamiento
- [x] Subsección «Composición» con historial de cambios y catálogo de piezas
- [x] Instrucciones de armado por estación y configurador en `/cableado`, con el preajuste KY-019
- [x] Histórico, actividad y alertas de las salidas añadidas
- [x] Conservar la hora tras un reinicio por software (hoy la luz espera a que la web la ponga)
- [x] Potencia propia por ventilador y brillo de la luz por PWM
- [x] Sensores de otros modelos (SHT31, SCD41, BME280)
- [x] Llevar a la placa el cambio de consignas del ciclo día y noche
- [ ] Varias bombas o varios depósitos
- [x] Una serie por salida añadida en el explorador de gráficas (hoy, solo su bloque de actividad)
- [x] La tabla de «Composición» con las salidas añadidas cuando la placa no responde
- [ ] Comprobar en las cajas reales el GPIO 14 al arrancar y el umbral del KY-019 con 3,3 V

## Fuera de las olas

- [x] Idea: llevar el horario del ciclo día y noche a la placa, para que siga cambiando de tramo con la web parada (hoy vive en la web)
- [x] Guía de construcción de una estación dentro de la web
- [x] Vigilancia del tamaño del firmware: la compilación avisa pasado el 80 % de su partición y falla pasado el 90 %

## Depende de pruebas físicas

Necesita material, una placa o una caja montada; no se puede dar por hecho solo con tests
o con el simulador. La lista completa de comprobaciones está en la tarea
cmy82uv655p091qoxq97pfdr3 de Incubar.

- [ ] Inventariar el hardware y comprar lo que falta (ver [hardware.md](hardware.md))
- [ ] Probar en una placa real el portal, mDNS, la API y el fallo de sensor
- [ ] Probar en banco el lazo de control, las salvaguardas y el perro guardián
- [ ] Probar la actualización por WiFi en una placa real
- [ ] Probar en banco los fallos sueltos de sensor, el diagnóstico y el actuador sin efecto
- [ ] Montar la primera caja y probarla 48 h
- [ ] Poner la altitud y calibrar al aire libre el SCD40 de cada caja
- [ ] Comprobar en una placa el techo del calentador en manual y la hora restaurada tras un reinicio por software
- [ ] Probar en banco un ciclo de más de dos tramos: que la placa cambie sola de consignas a cada hora, también cruzando la medianoche y sin la web, que un cambio de tramo no reinicie un tiempo máximo ni una pausa en curso, y que volver al firmware 0.51.0 deje el día y la noche (Delicadas 21)
- [ ] Probar en banco el riego con agua: máximos, tope diario y bloqueo (Riego 3)
- [ ] Probar en banco el enriquecimiento de CO₂ con gas (Clima 6)
- [ ] Probar en banco el modo VPD: que la humedad objetivo siga a la temperatura sin que la niebla conmute de más (Delicadas 6)
- [ ] Probar en banco el segundo sensor de clima (SHT31 en la 0x45 y BME280) y hacer la prueba de la sal (Delicadas 13)
- [ ] Probar en banco el sensor exterior: que con fuera más húmedo en términos absolutos, o más caliente, no ventile por ese máximo, que lo haga al cambiar el aire y que con el sensor desenchufado ventile como antes (Delicadas 14)
- [ ] Probar en banco el desacuerdo de los dos sensores de clima: que con uno separado a propósito la niebla y el calor solo enciendan si los dos lo piden, que vuelva sola al coincidir y que dos sensores sanos al 95 % no entren en desacuerdo (Delicadas 16)
- [ ] Probar en banco la recirculación continua: 24 h sin parar ni calentarse, a su potencia más baja, y que se apague en pausa y fuera de servicio (Delicadas 20)
- [ ] Calibrar las sondas de humedad del suelo, de pH y de conductividad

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
| Notificaciones push del navegador | Exigen HTTPS y la web se sirve por HTTP en la red privada |
| Internacionalización (i18n) | El proyecto es en español |
| Cuentas de usuario y permisos | La web es local y de una sola persona: basta la contraseña de acceso |
| Encender actuadores por reglas de la web | El control vive en la placa: las reglas solo crean tareas, avisan o anotan. A mano solo se enciende con la prueba de salidas (unos segundos) y, desde el 2026-12-09, con el modo manual de las cuatro salidas de siempre, con sus salvaguardas |
| Dosificar ácido, base o abono | Una sobredosis mata el cultivo en horas y no se deshace, y ninguna especie evaluada lo necesita (decidido el 2026-12-30) |
| Frío por debajo de 8 °C | Se hielan el agua y los tubos, y la niebla condensa en todo (decidido el 2026-12-30) |
| Consigna por encima de 30 °C | Calentaría una caja de plástico cerrada cerca del techo de 35 °C, y los rangos con fuente ya caben (decidido el 2026-12-30) |
| Más de 20 h de luz al día | Una lámpara que no se apaga calienta sin descanso, y hay protocolos con menos horas (decidido el 2026-12-30) |
| Calor de fondo regulado por la sonda del sustrato | Sería un lazo que calienta gobernado por una sonda que hoy solo informa (decidido el 2026-12-30) |
