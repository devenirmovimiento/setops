# Cambios

Lo que cambia en cada versión del firmware y de la web, que se versionan por separado
(etiquetas `firmware-vX.Y.Z` y `web-vX.Y.Z`). Lo más nuevo, arriba. Cada cambio entra
en «Sin publicar»; al publicar, esa parte pasa a una sección `## Firmware X.Y.Z` o
`## Web X.Y.Z` (en el firmware, cada cambio de código sube además la versión: ver
[AGENTS.md](AGENTS.md)), que `scripts/publicar.sh` usa como notas de la versión. Cómo se
publica: [docs/publicar.md](docs/publicar.md). Cada entrada de una versión nueva del firmware
termina con lo que ocupa, tal como lo dice `pio run`: «Tamaño: N bytes de M (P %)».

## Sin publicar

## Web 0.43.0 — 2026-12-31

- (web) **El registro de errores ya no alarga la página.** En Sistema, «Registro de errores», el texto que se envía va en
  un bloque con tope de alto que se desplaza por dentro, también con el teclado. Se copia, se descarga y se imprime entero.
- (web) **La limpieza del depósito, también de un toque en el móvil y desde su tarea.** «Rellené el depósito», en las
  acciones rápidas, ofrece «Vacié y limpié el depósito» en las cajas con atomizadores. Ahí y al hacer la tarea de ese
  aviso, un segundo botón apunta también el relleno si la caja lleva la cuenta de su depósito.
- (web) El título «pH del agua fuera de su franja» ya no sale como «PH del agua…», ni en la web ni en el aviso que
  agrupa varias cajas.
- (web) Seguridad: la librería `ws` sube a la 8.23.4, que corrige dos fallos con los que se podía dejar un servidor sin
  responder.

## Firmware 0.52.0 — 2026-12-31

- (firmware 0.52.0 y web) **Más de dos tramos al día en las consignas.** El ciclo de las consignas ya no distingue solo
  día y noche: además de esos dos, admite hasta 4 tramos de más (seis momentos al día), cada uno con su hora de inicio y
  sus consignas completas, de 30 min como poco. Sirve para el destete de un injerto (abrir media hora, luego una, luego
  seis) o para una niebla más frecuente a mediodía. La placa cambia sola de tramo con su hora de pared, también al
  cruzar la medianoche y en los cambios de hora; **sin hora regula con las de día**, como siempre. Cada tramo se valida
  entero con los rangos y las reglas de las consignas de hoy: ningún límite cambia, y cambiar de tramo no pone a cero
  tiempos máximos, pausas ni bloqueos. Capacidad `tramos`: `ciclo.tramos` en `/api/funciones` y `ciclo.extra` en
  `GET /api/estado`; el día y la noche siguen con el mismo formato, y una caja sin tramos de más se comporta y se
  configura igual que antes. En la NVS van en su propia clave (`tramos`, 1,8 KiB como mucho): al volver a un firmware
  anterior queda un día y noche que vale. El cuerpo de una petición pasa de 2 a 4 KiB para que quepa el ciclo entero.
  En la web, un perfil propio puede llevar esos tramos («Más tramos al día» en su formulario), el día se ve en una barra
  de 24 h con su lista de horas, y las gráficas, las alertas de consigna, el tiempo en consigna y la aclimatación usan el
  tramo en vigor. Una caja con un firmware anterior recibe solo el día y la noche del perfil, y la web lo dice. Quien no
  use más de dos tramos no nota ningún cambio. El paquete de perfiles pasa a la versión 7 solo si alguno lleva tramos; el
  simulador los imita (`--sin-tramos` para una caja sin ellos). Migraciones 81 y 82.
  Tamaño: 1474160 bytes de 1966080 (75,0 %).

## Web 0.42.0 — 2026-12-31

- (web) **«Aplicar poco a poco» también al cambiar las consignas de una estación**, sin cultivo ni perfil. El
  formulario de consignas tiene «Aplicar poco a poco, en N días» (hasta 21, con un paso al día o cada pocas horas): la
  caja pasa por pasos de las consignas que tiene a las escritas, con las mismas reglas que la aclimatación de un cultivo
  (cambio a mano respetado hasta el paso siguiente, «Saltar al final», «Parar aquí», su barra en el calendario). El
  primer paso se pone al aplicar; lo que no va por pasos cambia entonces. En una caja que alterna consignas de día y de
  noche no se ofrece. Migración 80.
- (web) **Aclimatar también el brillo de la luz común.** Un perfil propio puede llevar ahora el brillo de la luz de la
  caja (de 5 a 100 %; vacío, no lo toca), no solo el de cada luz de color. Se pone con el horario, o solo, al cambiar de
  fase, a mano o por lotes, en las cajas cuyo firmware regula la luz. Al aclimatar, ese brillo pasa por pasos del que
  tenía la caja (o su perfil anterior) al nuevo, igual que las luces de color: antes, en una caja con una sola luz
  regulable, no cambiaba. Los perfiles de serie no lo llevan y los que ya había siguen igual. El paquete de perfiles pasa
  a la versión 6; los anteriores se importan igual. Migración 79.
- (web) **El agua de la niebla: recordar vaciar y limpiar el depósito, y saber si es de pocas sales.** Los
  atomizadores echan al aire lo que haya en el agua del depósito, minerales y microbios, y eso lo respira quien abre la
  caja. Las cajas con atomizadores tienen un mantenimiento nuevo, «Limpieza del depósito», distinto de rellenarlo y de
  limpiar la caja: avisa cada 3 días (el plazo de limpieza que la EPA da para un humidificador doméstico; se cambia o se
  apaga con `SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS`), con su alerta, su «Hecho hoy», su tarea y su sitio en el
  calendario, y explica plegado por qué importa y cómo se limpia, solo con lo que dicen la EPA y los CDC y sin prometer
  que limpiar quite el riesgo. Al apuntarla ofrece apuntar también el relleno, para no hacerlo dos veces. Cada caja
  tiene la casilla «Agua de pocas sales (destilada, de ósmosis o de lluvia)», que declara la persona («no se sabe» de
  fábrica), y una especie propia puede marcar que la pide: al elegir caja, al empezar o trasladar un cultivo suyo a una
  caja que no la declara, y en la página del cultivo mientras siga ahí, se avisa sin impedirlo. Exportar e importar
  especies llevan la marca (versión 4 del archivo) y los archivos anteriores se importan igual. Ninguna especie de
  serie la pide todavía. Con la actualización, toda caja con atomizadores avisará de la limpieza a los 3 días de su
  alta o de inmediato si es más antigua: es lo que se busca.
- (web) **pH y conductividad del agua por especie y fase.** Cada fase de una especie propia puede decir ahora qué agua
  pide: el pH y la conductividad (µS/cm) ideales, lo que la daña y cuánto aguanta fuera, con su fuente, como las demás
  variables. Van en el formulario de la especie (plegados, opcionales y sin JavaScript), en su ficha, en el
  `especies.json` (versión 4 solo si alguna fase lo dice; los de las versiones 1 a 3 se importan igual) y en el archivo
  de una especie completa (`especies/esquema.json`). En una caja con sonda de pH o de conductividad **calibrada**, si el
  agua pasa del crítico el tiempo que la fase aguanta (60 min si no lo dice; `SETOPS_ALERTA_AGUA_CRITICA_MIN`), salta el
  aviso `agua_critica` con el cultivo, lo que se mide y el límite. Es un aviso y no una alerta grave, a propósito: la
  sonda mide el agua del depósito, no la de la maceta, el agua cambia despacio y se corrige a mano; se puede callar en una
  caja. Con la sonda en fallo no hay veredicto, y sin calibrar no avisa de límites: dice que hay que calibrarla. «Cómo va»
  del cultivo enseña lo que pide su fase junto a lo que mide la sonda; sin sonda, ofrece apuntar la medida hecha a mano
  en el diario, como una medida más («pH del agua», «Conductividad del agua»). **No dosifica ni corrige nada.** Las
  especies de serie no llevan ninguna cifra de agua: las fuentes abiertas dan sólidos disueltos en ppm, el pH del
  sustrato o lo que abona un cultivador, no el pH o la conductividad del depósito. Migración 77.
- (web) **Especies de clima delicado, de serie.** Ocho fichas nuevas en «Especies y recetas», cada una con su ideal de
  día y de noche, lo que la daña, su luz diaria, sus perfiles, su receta y sus tareas: Cordyceps (*C. militaris*, la seta
  que pide luz para fructificar), orquídea mariposa (*Phalaenopsis*, con la inducción de la vara en otoño por fecha),
  *Masdevallia*, *Nepenthes* de altura, culantrillo (*Adiantum*), Venus atrapamoscas (crecimiento y, del 1 de noviembre
  al 1 de marzo, reposo **fuera de la caja**: la caja no pide menos de 8 °C), cactus de semilla y planta que sale de in
  vitro (diez días tapada, diez bajando la humedad un paso al día y endurecida por VPD). Solo llevan cifras abiertas y
  comprobadas en su fuente, con su sigla en la ficha y la lista en `web/README.md`, «Fuentes de los valores de especies
  delicadas»; lo que ninguna fuente dice se deja vacío y su lazo, apagado (la temperatura y la humedad de la Venus
  atrapamoscas adulta, la humedad de los cactus, el CO₂ de todas). No vienen de serie el enoki, los helechos membranosos
  ni el pepino injertado: la evaluación (`docs/especies-delicadas.md`) dice que la caja no los mantiene. Catorce perfiles
  nuevos, en su sección de «Perfiles» («Predefinidos de clima delicado»), con la noche de la fuente ya activada; no
  amplían ningún rango y en una caja cuyo firmware no regula por VPD la planta endurecida se regula por su humedad, con
  aviso. El simulador trae el escenario `terrario` (un culantrillo dentro y una Venus atrapamoscas en reposo invernal
  fuera de la caja; `npm run simulador -- --escenario terrario` y `npm run sembrar -- --escenario terrario`), y la
  demo, una orquídea de colección en `caja3`, junto a la albahaca. La portada, el README y la guía de construcción
  dicen para qué plantas de clima delicado sirve setops y a qué no llega. Una especie propia que ya se llamaba como una
  de las nuevas sigue siendo la que se encuentra por ese nombre.
- (web) **Los resúmenes de un perfil por VPD dicen su VPD.** Donde ponía «HR 75 ± 5 %» pone ahora «VPD 0,8 kPa (HR 75 %
  de reserva)»: en «Perfiles», las recetas, el ciclo día y noche, la aclimatación y sus eventos, y la línea del panel de
  consignas, que con VPD enseñaba la humedad equivalente del momento. En una caja cuyo firmware no regula por VPD, su
  ciclo y su aclimatación siguen diciendo la humedad, que es lo que se le pone.
- (web) **Compartir una especie completa en un solo archivo.** «Compartir», en la ficha de una especie propia, da un
  archivo con la especie, sus recetas con sus tareas y los perfiles tuyos que usan, con sitio para decir de dónde salen
  los valores. Antes de descargarlo enseña todo lo que lleva: no van tus cajas, cultivos, inventario, red ni fotos.
  «Importar especies» lo lee y, antes de guardar, dice qué se crea, qué ya tienes igual y qué choca, para guardarlo con
  otro nombre u omitirlo; entra entero o no entra, y repetirlo no duplica nada. Los archivos sueltos de especies, perfiles
  y recetas siguen valiendo. En el repositorio, la carpeta `especies/` lleva un ejemplo, el esquema del formato y cómo
  proponer la tuya.
- (web) **¿Puede esta caja con esta especie? Lo dice lo que la caja ha conseguido.** Al empezar un cultivo, «Dónde» ordena
  las cajas por lo bien que encajan con la especie y dice de cada variable si «llega», va «justo», «no llega» o «no se
  sabe», con el motivo: «sin aparato de frío no baja de la temperatura de la habitación: lo más frío que ha medido es
  21 °C». Sale de lo que cada caja ha medido en los últimos 30 días y en el mismo mes de otros años, y de lo que no puede
  por construcción (enfriar a 8 °C o menos, más del 98 % de humedad). Lo que nunca se le ha pedido es «no se sabe», no «no
  llega», y con menos de 3 días de datos se dice. Si no llega, dice qué ayudaría, con enlace a la guía. La ficha de cada
  especie lo enseña en «En tus cajas», con lo que ha medido cada una. Solo orienta: se puede elegir cualquiera con sitio.
- (web) **Horas fuera de rango: cuánto estrés ha pasado cada cultivo y cuándo.** Si la especie de un cultivo dice su
  rango ideal o su límite crítico, su Resumen enseña cuánto tiempo estuvo cada medida por debajo y por encima de cada
  uno, y lo acumulado (2 h a 3 °C de más son 6 °C·h), siguiendo sus cajas y sus fases. Debajo, los peores episodios:
  cuándo, cuánto duró, el valor peor, qué pasaba en la caja (un corte, un sensor caído, sin agua, un actuador sin
  efecto, una pausa…) y el enlace a la gráfica de ese rato. El informe lo reparte por fases y la comparación lo pone
  lado a lado. Lo que falta sale como «Sin datos», nunca como bien, y si ya solo quedan los resúmenes por hora se dice
  que es aproximado. Además, al volver a ver una caja tras más de 30 minutos sin lecturas, la web anota en su registro
  cuánto duró el corte, lo que recuperó del historial de la placa y el valor peor.

## Firmware 0.51.0 — 2026-12-31

- (firmware 0.51.0 y web) **Recirculación continua del aire interior.** El ventilador interior puede quedarse ahora
  siempre encendido, en vez de ir por ciclos: un aire que se mueve despacio y sin parar reparte mejor la humedad y deja
  menos hojas mojadas. Es `recirculacion.continua` en `/api/funciones`, `false` de fábrica, con el motivo `continua` y la
  capacidad `recirculacion_continua`; gira a su potencia si se regula por PWM. Con este modo la recirculación va sin
  tiempo máximo ni pausa de seguridad, y es la única: la extracción y todo lo demás siguen con los suyos. Se apaga
  igual en la pausa, fuera de servicio y al actualizar. El ciclo que tenía se conserva: es lo que sigue al quitarla y lo
  que sigue un firmware anterior si se vuelve a él. En la web, «Siempre encendida» en «Luz, aire y bomba», solo en las
  cajas que la tienen, con lo que cuesta: gasto, ruido y un sustrato que se seca antes. Sus horas no dan ningún aviso. El
  simulador hace lo mismo (`--sin-recirculacion-continua` para un firmware anterior). Sin probar en banco.
  Tamaño: 1463824 bytes de 1966080 (74,5 %).
- (firmware 0.50.0 y web) **Con dos sensores de clima que no coinciden, nebulizar y calentar solo si los dos lo piden.**
  Una caja con segundo sensor de temperatura y humedad dentro (`sensores.clima_2`, sitio `caja`) compara ahora los dos:
  si se separan más de lo que admite la exactitud de los dos modelos juntos durante 10 minutos seguidos y hacia el mismo
  lado, pasa a «sensores en desacuerdo» en esa variable, y vuelve sola cuando coinciden 2 minutos, con histéresis. Mientras
  dura, los atomizadores (humedad) y el calentador (temperatura) solo encienden si el principal lo pide como siempre **y**
  el segundo está por debajo del objetivo, y se apagan en cuanto cualquiera de los dos llega a su punto de apagado: no se
  sabe cuál miente, y lo prudente es no añadir niebla ni calor a ciegas. Solo quita encendidos: el segundo no sustituye al
  principal ni alarga ningún tiempo; ventilación, frío, deshumidificador, CO₂, riego y máximos siguen solo con el
  principal; la prueba de una salida y el modo manual no se frenan; el ciclo frenado no cuenta como `sin_efecto` ni
  bloquea nada, y con el segundo caído, con la lectura vieja, sin montar o fuera de la caja todo es como antes. Con el
  control por VPD se compara con la misma humedad objetivo. Motivo nuevo `sensores_en_desacuerdo`, grupo
  `desacuerdo_clima` en `GET /api/estado` y capacidad `desacuerdo_clima` (`docs/api.md`, «Sensores de clima en
  desacuerdo»). En la web, en esas cajas el aviso de que no coinciden pasa a ser la alerta **grave**
  `clima_en_desacuerdo`, con las dos lecturas, qué se está frenando y qué hacer, y no se puede callar; «Ahora» lo dice
  junto al segundo sensor y en el atomizador o el calentador frenado. El simulador hace lo mismo que la placa y trae el
  escenario `sensor-deriva` (y `--sin-desacuerdo-clima` para un firmware anterior). Sin probar con dos sensores reales.
  Tamaño: 1463520 bytes de 1966080 (74,4 %).
- (firmware 0.49.0 y web) **No ventilar por un máximo cuando el aire de fuera lo empeora.** Con el segundo sensor de
  clima declarado fuera de la caja (`sensores.clima_2` con `sitio: "exterior"`) y dando lecturas, antes de extraer
  por `humedad_alta` la placa compara la humedad **absoluta** de dentro y de fuera (gramos de agua por metro cúbico,
  no la relativa: un aire a 30 °C y 55 % lleva más agua que uno a 22 °C y 80 %), y antes de extraer por
  `temperatura_alta`, la temperatura. Ventilar ayuda si fuera hay al menos 0,5 g/m³ o 0,5 °C menos, y para volver a
  ayudar, 1 g/m³ o 1 °C menos. Si no ayuda, no ventila por ese máximo (motivo nuevo `exterior_no_ayuda`, sin contarlo
  como ciclos sin efecto) y, con deshumidificador o aparato de frío en `ventilar_primero`, pasa directamente a él con
  todas sus protecciones. **Solo quita encendidos por un máximo**: la extracción por CO₂, la renovación periódica y el
  techo de 1500 ppm del CO₂ para plantas no cambian, y sin sensor exterior, con él caído, saturado o con la lectura
  vieja, la caja hace exactamente lo de antes. Capacidad `aire_exterior` y grupo `aire_exterior` en `GET /api/estado`
  con lo comparado. En la web: el ventilador parado por eso lo explica con las cifras («fuera hay 14 g/m³ de agua en
  el aire y dentro 12»), «Ahora» enseña el agua del aire de fuera y si ventilar serviría, y la guía de construcción
  dice dónde poner el sensor (junto a la entrada de aire, a la sombra y lejos del aire que sale de la caja). El
  simulador decide igual y trae el escenario `exterior-variable`, con un aire de fuera que cambia, y
  `--sin-aire-exterior`. Sin probar todavía con sensores de verdad.
  Tamaño: 1460352 bytes de 1966080 (74,3 %).
- (firmware 0.48.0 y web) **Segundo sensor de clima, para ver que el principal miente.** Un segundo sensor de
  temperatura y humedad, opcional, en el mismo bus I²C: un SHT31 con ADDR a 3V3 (0x45) o un BME280 (0x76 o 0x77). Se
  declara en la composición (`sensores.clima_2`: `instalado`, `modelo` y `sitio`, `caja` o `exterior`; capacidad
  `clima_2`), y `PUT /api/composicion` rechaza el que compartiría dirección con el principal (dos SHT31, dos BME280).
  **Solo informa**: no entra en el lazo, no sustituye al principal si se cae y ninguna salida lo mira; con él caído,
  saturado o diciendo otra cosa, la caja decide exactamente lo mismo que sin él. `GET /api/estado`, `/api/placa` y
  `/api/historial` llevan su lectura, su edad y sus fallos (la muestra del historial pasa de 20 a 24 bytes), y tiene su
  propia corrección de calibración (`correccion_humedad_2_pct` y `correccion_temperatura_2_c`). En la web: se declara
  en «Placa y composición», se ve en «Ahora» (con cuánto se separa del principal) y en «Histórico», sale en el CSV, en
  Prometheus, en `/api/v1` y en Home Assistant, y el configurador de cableado lo dibuja. Con el segundo sensor dentro
  de la caja, la alerta nueva `clima_discrepa` avisa si los dos se llevan más de lo que admite la exactitud de sus
  modelos durante casi toda la última media hora (`SETOPS_ALERTA_CONTRASTE_MIN`), no por un pico; por encima del 80 %
  el umbral suma los 3 puntos que la hoja de datos del SHT45 admite de desvío tras 60 h en humedad alta. Su fallo es un
  aviso, no una alerta grave. Recordatorio de mantenimiento nuevo, en todas las cajas: contrastar el sensor de humedad
  con la prueba de la sal cada 180 días (`SETOPS_MANTENIMIENTO_CONTRASTE_HUMEDAD_DIAS`; pasos en `docs/hardware.md`).
  Una caja sin segundo sensor se ve y funciona como antes. El simulador lo imita (`--clima-2 sht31:caja`,
  `--sin-clima-2`). La base se actualiza sola al arrancar. Sin probar todavía con sensores de verdad. Qué hacer cuando
  discrepan (seguir, avisar o parar) no se decide aquí: hoy solo avisa.
  Tamaño: 1458656 bytes de 1966080 (74,2 %).

## Web 0.41.0 — 2026-12-30

- (web) **Un aviso antes de llegar al límite crítico, no cuando ya se ha pasado.** Si la temperatura o la humedad llevan una
  hora yéndose hacia el límite crítico de un cultivo de la caja y a ese ritmo lo pasan en menos de 90 minutos, la web lo
  dice con el tiempo estimado: «Temperatura 27,8 °C y subiendo 1,5 °C por hora; a este ritmo llega al límite crítico de
  «Orquídea 1» (30 °C en la fase «Crecimiento») en unos 1 h 25 min». Es un aviso, no una alerta grave. No salta por un
  pico, por el vaivén de los actuadores, por lo que la caja hace a propósito para llegar a su consigna, ni si ya frena y
  se quedaría antes del límite. Si acaba pasándolo, la alerta grave la sustituye. El plazo se cambia, o se apaga, con
  `SETOPS_ALERTA_ANTICIPADO_MIN`, y se puede callar en una caja. Solo avisa: no enciende ni apaga nada.
- (web) **Compañeros de caja: qué especies conviven y con qué consignas.** La web cruza los rangos de todos los cultivos
  de una caja, cada uno en su fase en curso: temperatura (también la de noche), humedad, VPD y CO₂. Al empezar un cultivo
  o trasladarlo dice «Conviven», «Conviven forzando…» (coinciden los límites críticos, no los ideales) o «No conviven»,
  con la variable y las cifras de cada especie. Si caben, propone unas consignas dentro de lo que comparten: se abren
  como un perfil nuevo, relleno y sin guardar, y ninguna caja cambia hasta que la persona lo aplica. Si un cambio de fase
  programado del cultivo que manda va a dejar a otro fuera de su límite crítico, «Qué toca ahora» y el calendario lo
  avisan desde 5 días antes. Si a una especie le faltan rangos se dice, y todo sigue como hasta ahora. Además, la
  alerta de límite crítico ya no cuenta los cultivos que pasan una fase fuera de la caja.
- (web) **Luz diaria (DLI): cuánta luz recibe la planta al día y cuánta necesita.** La web estima la DLI (mol·m⁻²·día⁻¹)
  de cada caja con luz. Con sensor BH1750, a partir de los lux y de lo que digas de cada lámpara en «Placa y
  composición», «Luz que da cada lámpara»: lo que marca un medidor PAR a esos lux, o su tipo si es fluorescente, de
  halogenuros o de sodio (para LED blanco no hay un valor publicado, y con luces rojas o azules los lux engañan: solo vale
  medirlo). Sin sensor, con las horas encendida y su brillo, solo si pones el PPFD que da al 100 %. Sin nada de eso no
  enseña ninguna cifra y dice qué falta. Es siempre una estimación: cada día dice si sale del sensor o del horario y si está
  incompleto. Se ve en «Ahora», en «Cómo va» del cultivo, en el Histórico y en las gráficas, también de los días ya
  guardados. Una especie propia puede decir por fase la DLI y las horas de luz que pide: la web calcula cuántas horas harían
  falta con la luz de ahora, sin pasar de 20, y avisa si la DLI queda fuera tres días seguidos
  (`SETOPS_ALERTA_DLI_DIAS`). Solo informa: no cambia el horario. El CSV del explorador gana la columna
  `dli_mol_m2_dia` si se pide. La base se actualiza sola al arrancar. Además, el límite crítico de una especie ya no
  vigila los cultivos que están fuera de la caja.
- (web) **Aclimatación: pasar de un perfil a otro poco a poco, en varios días.** Una fase de receta puede llevar
  «Aclimatar en N días» (hasta 21), y al programar un perfil a mano en un cultivo está «Aplicar poco a poco». En vez de
  saltar de golpe, la web pone consignas intermedias por pasos, uno al día o cada 12, 8, 6 o 4 horas: humedad (objetivo,
  banda y máxima), temperatura, CO₂ máximo y brillo de cada tipo de luz, de día y de noche. Los horarios, el riego y lo
  que es sí o no cambian al empezar. Cada paso se valida entero con las reglas de las consignas de esa caja. Va por
  estado: tras una parada de la web se pone directamente el paso de ese día, un cambio a mano se respeta hasta el paso
  siguiente (y se avisa), y en pausa o fuera de servicio no se escribe. La estación y el cultivo dicen «Aclimatando: día
  3 de 7» con las consignas de hoy y las del final, y se puede saltar al final o parar; el calendario marca sus días y
  hay un evento por paso. Con la web parada la caja sigue regulando, segura, con el último paso que recibió. No toca el
  firmware. Migración 74, que se aplica sola.
- (web) **Fases por época del año: reposo invernal y ciclos que se repiten.** Una receta puede pasar de fase al llegar
  un día y un mes («el 1 de noviembre»), en la hora de la instalación, y con un bucle se repite cada año sin límite. Una
  fase puede marcarse «fuera de la caja»: el cultivo sigue en curso y la web dice hasta cuándo («en reposo, fuera de la
  caja hasta el 1 de marzo»), pero no se le aplica ningún perfil, no manda en la caja ni cuenta en su clima, y hay una
  tarea el día de sacarlo y otra el de volver a meterlo. Sacarlo no apaga ni enciende nada: si la caja se queda vacía,
  sigue con sus consignas y la web lo avisa para que decidas. Al empezar un cultivo a mitad de temporada el asistente
  propone la fase que toca por la fecha y deja cambiarla, y «Mover el calendario» desplaza las fechas de una receta
  unos meses (hemisferio sur). El editor, el dibujo, la vista previa, el calendario, el iCal, la línea de vida y el
  archivo de receta (versión 5; las anteriores siguen valiendo) lo entienden. Migración 72, que se aplica sola.
- (web) **Una alerta grave cuando un cultivo se está dañando, no solo cuando la caja se aparta de la consigna.** Si la
  temperatura, la humedad, el VPD o el CO₂ pasan del límite crítico de la especie en la fase en curso durante los minutos
  que aguanta (15 si no se sabe; `SETOPS_ALERTA_CRITICO_MIN`), avisa y dice qué cultivo, cuánto se mide y cuál es el
  límite. Mira todos los cultivos de la caja, no solo el que manda, y avisa también con ese lazo apagado. Se resuelve al
  volver dentro con un margen. Mientras dura, la de consigna de esa variable no manda mensajes. La pausa de
  mantenimiento no cuenta, y fuera de servicio no avisa. Sin límites en la especie, todo sigue igual. Solo avisa: no
  enciende ni apaga nada.
- (web) **Colección: plantas que se mantienen años, sin cosecha ni final.** Tipo de cultivo nuevo para orquídeas,
  carnívoras, helechos y terrarios. Sus fases son adaptación, crecimiento, floración y reposo, y su receta puede acabar
  en una fase sin fecha de fin. No se le apuntan cosechas, y ninguna pantalla le enseña cosecha, tandas, rendimiento,
  eficiencia, coste por kilo ni próxima cosecha: su pestaña es «Evolución y clima», con sus medidas. En el diario se
  anotan la floración, el trasplante y la poda (notas con su etiqueta, con carril propio en la línea de vida), y
  «Dividir la planta» crea la planta nueva enlazada en el linaje de las dos. Se cierra con sus motivos (sale de la
  caja, regalada, muerta…) y trae sus tareas sugeridas por fase. Sin migración; los otros cuatro tipos no cambian.
- (web) **Lo que la especie prefiere y lo que la daña, por fase.** Una especie propia puede decir, en cada fase, su rango
  ideal y su límite crítico (mínimo y máximo) de temperatura, humedad, VPD y CO₂, los minutos que aguanta fuera del
  crítico, una temperatura ideal de noche distinta de la de día y de dónde salen las cifras. Todo es opcional y va
  plegado en el formulario; la temperatura y la humedad que ya tenía son su rango ideal. Un crítico que queda dentro
  del ideal no se guarda, y el error sale en su campo. La ficha de «Especies y recetas» lo enseña en una tabla, y un
  perfil sugerido por una fase avisa, sin impedir guardarlo, si su consigna ± banda sale del límite crítico. Las
  especies se exportan e importan con sus límites, y los archivos de antes siguen valiendo. Las de serie no llevan
  ninguno todavía: no hay fuente citada. Solo informa: no cambia lo que hace ninguna caja ni avisa por alertas. La
  base se actualiza sola al arrancar.
- (web) **Aprender del mejor cultivo: una receta con el clima que de verdad tuvo.** En un cultivo cerrado, o en uno en
  curso con varias fases, «Crear receta de este cultivo» propone por fase lo que duró y las consignas que más tiempo
  estuvieron puestas, con el clima medido al lado. Si lo medido se apartó de la consigna, se ven los dos y eliges; de
  fábrica, la consigna. Una fase con pocos datos lo dice. Antes de guardar se ve qué cambia, y cuánto, respecto a la
  receta de origen. Se guarda como una receta y unos perfiles propios nuevos: los de origen y los de serie no cambian.
  La ficha de cada especie tiene «Tus resultados»: sus cultivos cerrados con duración, clima medio por fase, cosecha o
  crecimiento y valoración, el mejor primero y con el orden dicho; no afirma que una variable cause el resultado.
- (web) **Que alguien avise si es setops lo que se para.** Todo opcional. Con `SETOPS_LATIDO_URL` (en la app de Home
  Assistant, «Dirección del latido»), la web hace una petición sin datos cada 2 minutos a Uptime Kuma, healthchecks u
  otro, solo mientras el recolector funciona y guarda las lecturas; Sistema dice cómo va. Al volver tras más de 10
  minutos parado, sale un aviso por los canales («setops ha estado parado de 14:28 a 15:26») y queda en la actividad.
  Por MQTT, las entidades pasan a no disponibles también si se para solo el recolector, si la base no se deja escribir o
  si llevan 15 minutos sin datos, e Integraciones genera una automatización que avisa.
- (web) **Escribe mucho menos en disco, para que no sufra la tarjeta SD.** Sincronizaciones con el disco por hora, sin
  tocar la web: de 960 a 10 con una caja y de 12.720 a 96 con treinta (casi todas, sus alertas y eventos); lo que el
  sistema lleva al disco baja de 52 a 6 MB y de 601 a 20 MB. Las lecturas de cada vuelta se guardan juntas y sin esperar
  al disco, y no se reescribe lo que no cambia. Lo que guardas tú (consignas, cultivos, diario, tareas) se confirma en el
  disco como siempre. A cambio, un corte de luz puede perder las últimas lecturas, normalmente medio minuto, que la web
  recupera del historial de la caja; la base no se estropea. Las copias programadas y la descarga ya no paran la web
  mientras se hacen. «Sistema» dice lo que tarda en guardar el disco y avisa si va muy lento. Se mide con
  `npm run medir:escrituras`.
- (web) **Medir la planta o la seta, no solo el aire.** El diario tiene un tipo nuevo, «Medida»: altura, número de
  hojas, diámetro, peso de la maceta o del bloque, u otra con el nombre que quieras, y de qué ejemplar. En el móvil, con
  el «+», basta el número: lo demás viene puesto de la última vez. En «Rendimiento y clima» cada medida tiene su gráfica
  sobre las fases del cultivo, con lo que cambia al día o a la semana; se puede ver junto al clima en Gráficas y comparar
  entre cultivos por día de cultivo. Una regla puede crear una tarea cuando el peso baja de un valor, para saber si toca
  regar o hidratar; ninguna regla enciende nada. Las medidas borradas van a la papelera, salen en `anotaciones.csv` y se
  leen en `GET /api/v1/cultivos/<id>/medidas`. La base se actualiza sola al arrancar.

## Firmware 0.47.0 — 2026-12-30

- (firmware 0.47.0 y web) **Regular la humedad por VPD, no solo por humedad relativa.** Modo opcional de la humedad
  (`humedad.modo: "vpd"` con `humedad.vpd_objetivo_kpa`, capacidad `humedad_vpd`): la placa traduce en cada ciclo el VPD
  pedido a una humedad relativa con la temperatura del SHT45 y regula con ella y con la banda de siempre. Con 0,8 kPa,
  un 61 % a 18 °C, un 70 % a 22 °C y un 78 % a 27 °C. Es solo otra forma de decir la humedad objetivo: se recorta a los
  rangos de siempre (nunca más del 98 %) y a la banda muerta bajo la humedad máxima, va suavizada (5 minutos) para que
  un salto de temperatura no haga conmutar la niebla, y no cambia ningún tiempo máximo, pausa ni salvaguarda; sin SHT45
  la niebla se apaga. `GET /api/estado` dice en `humedad_objetivo` con qué humedad regula y por qué. Vale por separado
  de noche. De fábrica, humedad relativa. Al volver a un firmware anterior la caja regula con la humedad relativa que
  tenía guardada. En la web, la casilla «Regular por VPD» sale en Consignas y en los perfiles solo si la caja lo sabe
  hacer; a una caja que no, un perfil por VPD le pone su humedad y la web lo dice. El campo avisa de que por debajo de
  0,3 kPa el VPD no es fiable y enseña a qué humedad equivale; es el VPD del aire, no el de la hoja. La franja, las
  alertas de consigna, el tiempo en consigna y el histórico usan la humedad con la que la caja regula de verdad. El
  simulador hace lo mismo (`--sin-humedad-vpd` imita un firmware anterior). La base se actualiza sola al arrancar.
  Tamaño: 1452640 bytes de 1966080 (73,9 %).

## Web 0.40.0 — 2026-12-30

- (web) **Una caja con un mantenimiento vencido cuenta como aviso en todas partes.** El inicio y Estaciones la daban por
  buena («En orden · 1 mantenimiento») y la pared en mosaico no; ahora las tres dicen «▲ 1 mantenimiento» y dan el mismo
  número de cajas sin nada pendiente. El mosaico cuenta además los avisos que ya salían en el inicio, y aparte las
  cajas que aún no han dado datos.
- (web) **Especies y recetas es una lista para elegir.** Las especies van en tarjetas agrupadas por tipo (setas, plantas,
  brotes y propagación), con su dibujo, su dificultad y cuántas recetas tienen, todas cerradas de entrada. Se buscan por
  nombre común o científico y se filtran por tipo, también sin JavaScript. Tus recetas llevan la insignia «Propia», van las
  primeras de su especie y tienen su enlace arriba. En cada receta queda a la vista «Empezar un cultivo»; crear otra a
  partir de ella, descargarla y borrarla van en el «⋯». Los enlaces de antes a una especie o a una receta siguen llegando.
- (web) **Rendimiento ya no dibuja comparaciones con un solo dato.** En «Por grupos», una gráfica sale solo si al menos
  dos grupos tienen esa cifra, y en ella van solo esos; si no sale ninguna, se dice cuándo saldrán. En la tabla, una
  columna sin ningún dato va con «—», y las especies salen con su nombre común.
- (web) **Una sola ayuda por bloque en consignas y perfiles.** «Humedad relativa», «Temperatura», «CO₂» y «Renovación de
  aire» llevan un único «?» junto al título, con cómo regulan y sus términos del glosario; ya no está la línea «Cómo
  regula». En Gráficas, Rendimiento, Especies y recetas, Sistema, el diario y Referencia, «Cómo funciona» va en un «?»
  junto al título de la página.
- (web) **La cabecera de una estación ya no repite las pestañas.** Se van los botones «Consignas», «Instalación» y
  «Mantenimiento»; las consignas se abren con «Cambiar consignas», bajo las medidas de «Ahora». «Editar vista» y
  «Pausar la actualización» pasan al «⋯» en todas las páginas y anchos, como en el móvil. El estado, la conexión y la
  hora de los datos siguen a la vista, y en pausa el botón de reanudar también.
- (web) **En el móvil, los botones del borde de abajo responden al primer toque.** Con un campo a medio escribir, la
  navegación de abajo volvía bajo el dedo y se tragaba el toque a «Encender» o «Aplicar a la estación».
- (web) **Una tarea vencida se ve igual en toda la web, y el rojo queda para lo grave.** Va en ámbar en el Panel, Tareas,
  el cultivo, el calendario, la pared, las acciones rápidas y el contador de la barra. En Tareas, la tarjeta es normal y
  el color va solo en la fecha («vencida hace 3 días»). En «Qué toca ahora», las filas de «Tareas vencidas» y «Para hoy»
  ya no repiten la insignia de su grupo.
- (web) **En el móvil, los enlaces de una frase ya no separan los renglones.** «Cultivo en curso: Shiitake · día 21…» o
  «caja2 · Cultivo · vencida hace 3 días» se leen con la misma distancia entre líneas, y dos enlaces seguidos no se
  pisan. Los que son la acción de su línea («Ver el diario», «Todas las tareas») siguen midiendo 44 px.
- (web) **Las barras de avance van con los colores de setops.** El avance de una fase (Panel, Cultivos, el resumen de un
  cultivo y la pared) sale en el color de acento, y el tiempo en consigna del Histórico, en el de su magnitud, en vez
  del verde y el gris del navegador.
- (web) **En Gráficas se elige entre lo que tiene datos, y cada límite dice de qué caja es.** A la vista quedan las
  magnitudes que alguna de las cajas elegidas mide en ese periodo, con las salidas en su propia fila; las demás, tras
  «Más magnitudes», con el motivo. Con varias cajas, cada objetivo y cada máximo lleva su cifra y el nombre de su caja
  al final de la línea, y el que comparten se dibuja una vez con todos los nombres. Las alertas muy seguidas se juntan
  en una marca con su número, que al señalarla las lista, también en el histórico de una caja.
- (web) **En el móvil, Estaciones cabe en la mitad.** Cada aviso ocupa una línea (qué pasa y desde cuándo), las tres
  medidas quedan alineadas y las salidas van resumidas («Encendido: calentador · 7 apagadas») y se despliegan al tocar.
  «Comparar cajas» sale plegada. Toda la cabecera de la tarjeta lleva a la caja, también en escritorio, donde lo
  demás no cambia.

## Web 0.39.0 — 2026-12-29

- (web) **En el móvil, el Panel empieza por cómo están las cajas.** Una línea por caja con su estado, humedad, CO₂ y
  temperatura, que lleva a su «Ahora»; lo que está fuera de consigna va marcado con ▼ o ▲ y una caja sin conexión no
  enseña cifras viejas. Con más de seis cajas salen las tres más urgentes y la cuenta de las demás («y 24 en
  orden»). «Qué toca ahora» enseña tres asuntos y «Ver los N». En escritorio no cambia nada.
- (web) **Las estaciones se ven en la barra lateral sin desplazarla.** El nombre de cada cultivo ocupa una línea (entero,
  al pasar el ratón y para el lector de pantalla) y «Vista» con «Gestionar vistas» baja al pie, junto al tema. Si
  no hay otra vista que elegir, queda solo el enlace.
- (web) **En el móvil, el calendario empieza en hoy.** Los días pasados del mes en curso van plegados arriba («29 días
  anteriores · 24 hechas, 4 vencidas»), igual que las fases terminadas, y lo vencido sin hacer se ve sin desplegar.
  Los títulos de las fases salen siempre a la izquierda.
- (web) **«Placa y composición» se recorre con un índice y mide la mitad.** En escritorio lleva a la izquierda el mismo
  índice que «Configuración», con la sección a la vista marcada. El esquema, los cambios, la corrección y el consumo van
  plegados con su resumen, y un enlace o el buscador los abre. En la tabla de salidas, el motivo va junto al estado
  («humedad baja»), como en «Ahora», y al tocarlo sale la explicación entera.
- (web) **La contraseña que piden las luces a mano se ve al aparecer.** El campo ya no queda bajo la cabecera fija.

## Web 0.38.0 — 2026-12-29

- (web) **En Home Assistant, setops se puede compartir sin hacer administrador a nadie.** La app tiene una
  opción nueva, «Acceso de los usuarios que no son administradores»: ninguno (de fábrica, como hasta ahora),
  ver, para mirarlo todo sin cambiar nada y sin entrar en Sistema, o todo. Hace falta el Supervisor 2026.11 o
  posterior.
- (web) **El resumen de arriba del Panel se lee de un vistazo.** En vez de un párrafo de enlaces, una lista corta en
  dos grupos, «Qué hacer» (tareas y cambios de fase) y «Cómo han ido las cajas» (las que estuvieron fuera de
  consigna), con un icono, un enlace por línea y la cifra en negrita. Son cinco líneas como mucho, también con
  muchas cajas, y la última de cada grupo dice cuántos asuntos quedan fuera. Sin nada pendiente, una frase. El
  resumen de la mañana de los canales de aviso no cambia.
- (web) **Lo que se repite en la actividad ya no llena la pantalla.** En Actividad y en «Lo último» del Panel, los
  avisos seguidos de la misma causa y la misma caja salen en una fila («Calentador en tiempo máximo · caja3 ·
  6 veces, la última hace 23 min») que se despliega para ver cada uno con su hora, y «Marcar como visto» los marca
  todos. Las alertas dejan de decir dos veces lo mismo: debajo del título va solo la cifra o el motivo.
- (web) **En el móvil, los filtros ya no tapan la actividad.** En Actividad van plegados tras «Filtros», como en
  Tareas y Calendario, y se abren solos si hay algo filtrado; «Ver solo lo importante» sigue a la vista. Lo mismo
  en Rendimiento, el diario y las listas en tabla (inventario, eventos, alertas resueltas, tareas hechas…). En un
  monitor ancho se ven como antes.
- (web) **En el móvil, la marca de las pestañas que no caben ya no se pinta encima de un nombre.** El ▲, ✕ o ●
  del borde va sobre un hueco del color del fondo, y al entrar en una pestaña se ve además un trozo de la
  siguiente.
- (web) **El botón «+» del móvil ya no tapa nada.** Las acciones rápidas pasan a la barra de abajo, en medio de
  sus entradas, y desaparece el botón redondo que flotaba encima de los campos, los textos y las cifras. Siguen
  a un toque desde cualquier página, también con cambios sin aplicar.
- (web) **En el móvil, pausar la actualización ya no parece pausar la caja.** El botón redondo ⏸ junto al nombre
  desaparece: ahí queda solo el punto de en vivo y «Pausar la actualización» está en el menú «⋯». Con la
  actualización en pausa se ve junto al título, sin abrir nada: «Actualización en pausa · Reanudar».
- (web) **«Luces a mano» ocupa una línea mientras no se usa.** Va plegada con su resumen («Todas siguen su
  horario» o «Luz azul encendida, quedan 12 min») y se abre sola si hay alguna a mano. Con una sola luz, los
  botones están a la vista y el tiempo y el brillo, en «Opciones»; el brillo no sale si la luz no se regula.
  La contraseña de actualización se pide al pulsar, y solo si la web no la recuerda, sin perder lo elegido.
  También en el menú de cada salida.
- (web) **Si un firmware no arranca, la web dice cuál, por qué y no insiste.** Cuando la caja vuelve sola al
  anterior, el mensaje nombra la versión que ha fallado y el motivo (un error interno, se quedó colgado o una
  caída de tensión, y entonces apunta a la alimentación). Esa versión deja de ofrecerse a esa caja, tampoco
  sola ni con «Actualizar las N cajas», hasta que haya otra; «Intentarlo otra vez» queda como opción, junto a
  un botón que prepara el registro de errores de la caja. Subir la misma versión que ya tenía se dice aparte.
- (web) **«Encender la luz», en las acciones rápidas del móvil.** Delante de la caja, para revisar el cultivo o
  hacerle una foto: todas las luces 15 minutos con dos toques, o solo una, y «Volver a su horario» en la misma
  pantalla. Dice cuánto le queda a la que ya está encendida a mano y lleva a hacer la foto. Hace falta el
  firmware 0.46.1.
- (web) **La cámara puede encender una luz para la foto.** En Configuración › Cámara, «Encender una luz para la
  foto»: ninguna, como hasta ahora, o una de la caja con su brillo. Se enciende unos segundos en cada foto,
  automática o a mano, y vuelve a su horario, también si la web se corta a mitad. Si ya estaba a mano no se
  toca. Hace falta que la web recuerde la contraseña de actualización; si no puede encenderla, hace la foto
  igual y lo avisa una sola vez. De noche puede alterar el fotoperiodo: conviene limitar las horas.

## Firmware 0.46.1 — 2026-12-29

- (firmware 0.46.1) **Arreglado: el 0.46.0 no arrancaba.** La placa se reiniciaba con la primera consulta de la
  web, por falta de memoria de pila, y volvía sola al firmware anterior («se ha reiniciado pero sigue con el
  firmware…»). La tarea principal tiene ahora 16 KB de pila en vez de 8, cada petición gasta un tercio, y la
  compilación falla si una función vuelve a pasarse. Trae lo mismo que el 0.46.0: las luces a mano. No
  instales el 0.46.0.
  Tamaño: 1447040 bytes de 1966080 (73,6 %).

## Web 0.37.0 — 2026-12-28

- (web) **Encender cualquier luz el tiempo que haga falta**, para revisar el cultivo o fotografiarlo. En «Ahora»
  de la estación hay una tarjeta nueva, «Luces a mano»: se elige el tiempo, de 5 minutos a 20 horas, y el
  brillo, y se enciende o se apaga cada luz, o todas a la vez. Al terminar vuelven solas a su horario. También
  está en el menú de cada luz. Hace falta el firmware 0.46.0.

## Firmware 0.46.0 — 2026-12-28

- (firmware 0.46.0 y web) **Luces a mano.** `PUT /api/luces` enciende o apaga cualquier luz durante un tiempo,
  a cualquier hora y también con la caja en pausa o fuera de servicio, y después la luz vuelve sola a su
  horario. Como mucho son 20 h. La temperatura alta la sigue apagando, y a una luz que calienta, también el
  sensor caído. Pide la contraseña de actualización, y un reinicio la devuelve a su horario.
  Tamaño: 1447824 bytes de 1966080 (73,6 %).

## Web 0.36.0 — 2026-12-28

- (web) **Actualizar el firmware de todas las cajas con un solo botón.** Cuando hay uno nuevo, sale un aviso
  arriba con «Actualizar las N cajas»: lo descarga si hace falta y lo pone primero en una y, si arranca
  bien, en las demás. Está también en Sistema, en «Firmware de las cajas» y en «Versión». Si la web no
  tiene guardada la contraseña de actualización de alguna caja, la pide antes, una sola vez.

## Web 0.35.0 — 2026-12-28

- (web) **Luces de colores.** Al añadir una luz en «Placa y composición» se elige si es azul, roja, blanca
  cálida o blanca fría. Cada una sale con su color y su nombre en el dibujo de la caja, en la lista de
  salidas y en su actividad, donde queda registrado su uso como el de cualquier salida.
- (web) **Cada luz con su programación** (firmware 0.44.0 o posterior): en Configuración, «Luz, aire y bomba»,
  cada una sigue el horario común, lleva sus horas, su brillo y su amanecer, o queda siempre apagada.
- (web) **Los perfiles reparten el brillo entre las luces** (migración 68). Los de serie lo traen según el
  cultivo y la fase, y las recetas lo aplican en cada cambio de fase. Solo actúa en las cajas con luces de
  esos colores: si las tienes, revisa el brillo que pone cada perfil, que es un punto de partida.

## Firmware 0.45.0 — 2026-12-28

Incluye la 0.44.0, que no se publicó por separado.

- (firmware 0.45.0 y web) **La placa vuelve sola a la WiFi.** Había cajas que se quedaban sin red hasta
  desenchufarlas. Ahora, además de reintentar, apaga y enciende la WiFi entera a los 3 minutos y después cada
  5, y si pasa media hora se reinicia ella, solo cuando no hay nada calentando, mojando ni en manual. Un
  móvil conectado a la red de configuración ya no para los intentos. Corrige también dos casos en que
  dejaba de reintentar: un intento a medias que impedía los siguientes, y una desconexión que la placa no
  veía como tal. Sin probar aún en una placa con el router apagado: cuéntanos si te pasa.
- (firmware 0.45.0 y web) **Queda constancia de lo que hizo.** En la ficha de la placa y en el registro de
  errores: reintentos, veces que reinició la WiFi, último error, aparatos en la red de configuración y cómo
  volvió la última caída larga. Se conserva aunque se desenchufe la placa.
  Tamaño: 1443616 bytes de 1966080 (73,4 %).
- (firmware 0.44.0 y web) **Programación propia de cada luz.** Hasta ahora todas las luces de una caja
  compartían horario y brillo. Ahora cada una puede llevar sus horas, su brillo, su rampa, o quedarse
  apagada; las que no se toquen siguen como estaban. El corte por temperatura sigue siendo el mismo para
  todas. Si vuelves a un firmware anterior, todas siguen el horario común.
  Tamaño: 1427712 bytes de 1966080 (72,6 %).

## Web 0.34.0 — 2026-12-28

- (web) **Restablecer la instalación**, en Sistema › Ajustes: borra por partes lo que guarda la web, para
  empezar de nuevo tras las pruebas. Se elige entre el histórico, las fotos automáticas, los cultivos y
  tareas, los mantenimientos, el inventario, lo creado por uno mismo, los ajustes y la conexión con las
  cajas; se ve cuánto hay de cada cosa y se confirma escribiendo BORRAR. Antes guarda una copia de la base,
  que se descarga o se borra desde la misma página. Las cajas no se tocan. Las que se quitan no vuelven a
  darse de alta solas, y las que se quedan no devuelven el histórico de sus últimas 24 h.
- (web) **Registro de errores**, una pestaña nueva de Sistema: junta los fallos, las alertas y los reinicios
  de una caja, o de todas, en los días que se elijan, y los errores de la propia web, que ahora se guardan
  (migración 67). Se ve el texto exacto, se descarga y se abre un correo ya escrito a quien hace setops. La
  web no envía nada: lo manda la persona. Van tapadas las IP, las MAC, las direcciones y las contraseñas.
- (web) **La cámara de la caja se ve en grande en el Panel**, junto a sus cultivos, y se amplía al tocarla.
  Antes solo salía la portada del cultivo, en pequeño.

## Web 0.33.0 — 2026-12-28

- (web) **La imagen de la cámara se amplía dentro de la web.** Al tocarla ya no se abre otra pestaña: se
  ve a toda resolución en un visor, con «Tamaño real» para verla píxel a píxel y «Descargar». Las fotos
  automáticas del cultivo se abren igual y se pasan de una a otra.
- (web) **Hacer una foto ahora con la cámara de la caja.** El botón está bajo la imagen, en «Ahora» de la
  estación, y en la pestaña Fotos del cultivo. La foto queda en el diario del cultivo, con las hechas a
  mano; en el timelapse siguen yendo solo las automáticas.

## Web 0.32.0 — 2026-12-28

- (web) **Una cámara en cada estación.** En Configuración › Cámara se pone la dirección de la foto, y desde
  entonces lo que ve la cámara sale en «Ahora», a toda resolución si se toca. Vale una cámara USB
  enchufada a cualquier equipo Linux de la red, con el servidor listo para usar de `instalacion/camara`, o
  cualquier cámara que dé una foto por HTTP. Los pasos están en la propia sección y en Referencia ›
  Construir, «Cámara (opcional)».
- (web) **Fotos automáticas y timelapses.** La cámara puede hacer fotos sola mientras hay un cultivo en la
  caja: cada cuánto (de cada 15 minutos a una al día), la hora de la primera y hasta qué hora. Con ellas,
  la pestaña Fotos del cultivo crea su timelapse, a la velocidad y el tamaño que se elijan, y al cerrar el
  cultivo se crea solo el de todo el ciclo. Las fotos van en archivos junto a la base (`camara/`), no
  dentro: la copia de la base que se descarga no las lleva, la de Home Assistant sí. La imagen de Docker
  incluye ahora `ffmpeg` y ocupa unos 140 MB más; en una instalación con Node hay que tenerlo instalado.

## Web 0.31.0 — 2026-12-28

- (web) **Cuatro detalles de aspecto.** Las alertas dicen «Atomizador A sin efecto», con su letra (y «sonda
  de pH», con sus mayúsculas); en la tabla de «Estaciones» y en la pared en mosaico ya nada se sale de su
  sitio a 1440 px; y con un máximo de CO₂ alto, como el de incubar, una lectura normal ya no se pinta fuera
  de la escala.
- (web) **La demo ya no se da por caída mientras siembra.** Con 60 días de histórico tarda más de un minuto
  en responder, y la comprobación de salud de la imagen Docker solo esperaba unos 20 s antes de contar
  fallos. Ahora espera 300 s; a una web normal no la retrasa. La siembra tarda además un 13 % menos.
- (firmware 0.43.0 y web) **«Siempre apagada» ya apaga la luz del todo.** La placa exigía al menos un
  minuto de luz al día, así que un perfil de germinación o de incubación la encendía a las 12:00. Con el
  firmware nuevo no enciende ningún minuto, y se puede marcar también en «Luz, aire y bomba» sin perder
  las horas. Tras actualizar, vuelve a aplicar el perfil en las cajas que ya lo tuvieran. Con un firmware
  anterior sigue ese minuto al día, y la web lo dice. Tamaño: 1421984 bytes de 1966080 (72,3 %).
- (firmware 0.42.0 y web) **pH y conductividad del agua, para hidroponía.** Dos sondas opcionales, con los
  circuitos EZO de Atlas Scientific en el bus I²C: la placa las encuentra sola y, sin ellas, nada cambia ni
  da fallo. Solo informan: no hay ninguna salida que dosifique. La lectura se compensa con la sonda de
  temperatura si se dice que está en el agua («Dónde está la sonda», en los ajustes de la instalación; de
  fábrica, en el sustrato) y, si no, a 25 °C. La web las enseña en «Ahora», las guarda, las pinta y las
  exporta; las calibra paso a paso en «Mantenimiento», con la contraseña de actualización y un
  recordatorio cada 60 días; y avisa si el agua lleva 30 min fuera de la franja de pH o de conductividad
  del perfil (nueva y opcional; la traen los de lechuga, albahaca y pimiento) o si una sonda está sin
  calibrar. También en `/api/v1`, Prometheus, Home Assistant y el simulador (`--sondas-agua`). No van en el
  historial que guarda la placa: si la web está apagada, esos minutos quedan sin pH ni conductividad. Con un
  firmware anterior solo se pierden esas dos medidas. Sin probar aún con sondas reales. Tamaño: 1421664
  bytes de 1966080 (72,3 %).
- (web) **Deslizar el dedo entre pestañas ya no va también «atrás» en el navegador.** En un Chrome con
  pantalla táctil, el gesto hacia la derecha cambiaba de pestaña y a la vez volvía a la página anterior;
  en la primera pestaña, se salía de la página.
- (firmware 0.41.0 y web) **CO₂ para plantas, con techo fijo y cortes de seguridad.** Una salida nueva de
  función «CO₂», una por caja, para la electroválvula normalmente cerrada de una botella con regulador. Por
  debajo del «CO₂ mínimo» de las consignas (nuevo y opcional, de 600 a 1200 ppm, a 200 del máximo como poco)
  da pulsos cortos y espera a que el sensor lo note. El CO₂ es un gas asfixiante, así que los límites son
  fijos: 10 s por pulso, 2 min entre dos, 30 min de válvula abierta al día y nada por encima de 1500 ppm,
  donde además ventila. Solo dosifica con la luz encendida según su horario y sin ventilar; se queda cerrada
  sin sensor, con una lectura dudosa, sin hora, en pausa, fuera de servicio y al arrancar, y se bloquea hasta
  que una persona lo quite, con la contraseña de actualización, si 5 pulsos no suben el CO₂. Pide extracción
  instalada, no tiene modo manual y su prueba dura 2 s como mucho. La web hace aceptar un aviso de seguridad
  al activarlo, enseña los límites en «Luz, aire y bomba», explica en «Ahora» por qué está cerrada, estima el
  gas gastado, la añade en el configurador y avisa del bloqueo, del tope del día y, sin poder callarlo, de más
  de 2000 ppm en la caja («ventila la habitación»); `valvula_co2` en `/api/v1`, entidades nuevas en Home
  Assistant y escenarios `enriquecer-co2`, `botella-vacia` y `fuga-co2` en el simulador. Con un firmware
  anterior solo se pierde esa salida. Sin probar aún con gas. Tamaño: 1370395 bytes de 1966080 (69,7 %).
- (web) **El catálogo de componentes carga sin error.** Con la web compilada, la sección «Estado de una
  estación» daba el error #418 de React y el navegador tenía que volver a pintar la página.
- (firmware 0.40.0 y web) **Aparato de frío, con protección de compresor.** Una salida nueva de función
  «Frío», una por caja y siempre todo o nada, que enfría al pasar de la temperatura máxima de las consignas
  y para una banda por debajo. Se elige entre ventilar primero y enfriar si no baja (de fábrica), solo
  enfriar o las dos cosas a la vez. En «Placa y composición» se dice si lleva compresor (de fábrica, sí):
  entonces pasa siempre 3 min apagado antes de volver a arrancar, también tras un reinicio, y no para antes
  de 2 min salvo por seguridad. Como mucho 60 min seguidos y 10 de pausa, con 120 min de tope fijo. Nunca va
  a la vez que un calentador, no enfría a 8 °C o menos, se apaga si falla el SHT45, en pausa y fuera de
  servicio, y no tiene modo manual. Si enfría y la temperatura no baja, deja de insistir media hora y
  avisa. La web lo añade en «Placa y composición» y en el configurador, lo ajusta en «Luz, aire y bomba»,
  explica en «Ahora» por qué está parado, lo cuenta en la actividad y el consumo y avisa antes de la
  condensación, a 2 °C del punto de rocío; `frio` en `/api/v1`, entidad nueva en Home Assistant y escenario
  `exterior-caluroso` en el simulador. Con un firmware anterior solo se pierde esa salida. Sin probar aún
  con un aparato real. Tamaño: 1355399 bytes de 1966080 (68,9 %).
- (web) **Una caja recién dada de alta ya no sale como si le faltaran lecturas.** Con lecturas más
  nuevas que el periodo elegido, «Gráficas» las dibujaba por horas y avisaba de que la retención había
  borrado parte, y el CSV del histórico se llamaba «-incompleto». No faltaba nada.
- (firmware 0.39.0 y web) **Deshumidificador, para cuando ventilar no basta.** Una salida nueva de función
  «Secado», una por caja y siempre todo o nada, que seca al pasar de la humedad máxima de las consignas y
  para una banda por debajo. Se elige entre ventilar primero y secar si no baja (de fábrica), solo secar o
  las dos cosas a la vez. Como mucho 60 min seguidos y 10 de pausa, con 120 min de tope fijo, y siempre 3
  min apagado antes de volver a arrancar, por su compresor. Nunca va a la vez que un atomizador; se apaga
  si falla el SHT45, si la temperatura pasa de su máximo, en pausa y fuera de servicio, y no tiene modo
  manual. Si seca y la humedad no baja (depósito lleno), deja de insistir media hora y avisa. La web lo
  añade en «Placa y composición» y en el configurador, lo ajusta en «Luz, aire y bomba», explica en «Ahora»
  por qué está parado y lo cuenta en la actividad y el consumo; `secado` en `/api/v1`, entidad nueva en Home
  Assistant y escenario `deshumidificador-lleno` en el simulador. Con un firmware anterior solo se pierde esa
  salida: las consignas y lo demás de la composición siguen igual. Sin probar aún con un aparato real.
  Tamaño: 1381584 bytes de 1966080 (70,3 %).
- (web) **setops se presenta para setas y para plantas.** Lo dicen el README, la portada, «Cómo
  empezar», el manifiesto y la app de Home Assistant. Los formularios, los avisos y los errores de un
  cultivo hablan con las palabras de su tipo: en una planta, los ejemplos son de plantas y no sale
  «oleada» ni «sustrato». El glosario gana fotoperiodo, VPD para plantas y endurecimiento, y las reglas,
  una plantilla para revisar la germinación. La guía de construcción trae cuatro cajas, cada una con su
  lista de piezas y su esquema: la de setas, un propagador con cúpula, unas bandejas de microgreens y un
  armario de plantas; las tres nuevas son también preajustes del configurador de cableado. La demo y
  `npm run sembrar` tienen cuatro cajas: a las dos de setas se suman un armario de albahaca y unas
  bandejas de rabanito, con su diario y sus fotos (la siembra tarda algo más).
- (firmware 0.38.0 y web) **Sensores de otros modelos: SHT31, BME280 y SCD41.** El de temperatura y
  humedad puede ser un SHT31 o un BME280 en lugar del SHT45: se declara en «Placa y composición»,
  «Modelo de los sensores», porque el SHT31 comparte la dirección 0x44 con el SHT45. Sigue siendo
  obligatorio y con las mismas salvaguardas: si falla, o si el montado no es el declarado, se apagan la
  niebla y el calor. El SCD41 vale en lugar del SCD40 y la placa lo reconoce sola. La presión del BME280
  corrige el sensor de CO₂ en lugar de la altitud; el BME280 no se recomienda para setas, porque pierde
  precisión en humedad alta. `/api/info` y `/api/placa` dicen el modelo (capacidad `modelos_sensor`) y la
  web lo enseña en la ficha de la placa, el catálogo de piezas y el configurador de cableado. Sin probar
  aún con sensores reales. Con un firmware anterior, una caja con SHT31 o BME280 se queda sin niebla ni
  calor (`docs/api.md`). Tamaño: 1377568 bytes de 1966080 (70,1 %).
- (web) **El simulador sabe de plantas.** Con `--carga plantas` la caja simulada transpira (más con luz
  y calor), gasta CO₂ con la luz encendida, lo produce a oscuras y crece con los días. Tres cajas ya
  montadas, `--escenario armario-plantas`, `propagador` y `microgreens`, que también se siembran con
  `npm run sembrar -- --escenario`. Las cajas de setas se comportan igual que antes.
- (firmware 0.37.0 y web) **Riego por bomba, por la humedad del suelo o por horario.** Una salida
  nueva de función «Riego», una por caja, que viene apagada. Da una dosis fija al bajar la sonda de su
  umbral o a unas horas (hasta cuatro al día, también sin sonda). Topes fijos en el firmware: 120 s por
  dosis, 10 min de pausa como poco y 20 min de bomba al día como mucho, pruebas incluidas. Si dos riegos
  seguidos no suben la humedad se bloquea, también tras un reinicio, hasta que alguien lo quite en
  «Mantenimiento» con la contraseña de actualización. No riega con la sonda en fallo (por humedad), sin
  agua en el depósito, con agua en la bandeja (flotador opcional), en pausa ni fuera de servicio, y no
  tiene modo manual. La web lo añade en «Placa y composición» y en el configurador, lo ajusta en
  «Configuración», dice en «Ahora» por qué no riega, cuenta el agua (caudal en ml por minuto) y avisa del
  bloqueo (`riego_bloqueado`, grave) y del tope del día (`riego_tope`); `SETOPS_ALERTA_RIEGO_MIN`. Un perfil puede
  llevar su umbral de riego, que se pone en cada cambio de fase (paquete de perfiles, versión 3).
  Entidades nuevas en Home Assistant y `riego` y `bandeja` en `/api/v1`. Con un firmware anterior, una
  caja con salida de riego deja todas las salidas añadidas sin conectar (`docs/api.md`). Una salida añadida
  ya no puede llamarse `riego` ni `bandeja`. Tamaño: 1370608 bytes de 1966080 (69,7 %).
- (firmware 0.36.0 y web) **Humedad del suelo con sondas capacitivas, opcionales e informativas.**
  Hasta dos por caja, a 3,3 V y en pines del ADC1; por primera vez valen para algo los GPIO 34, 35,
  36 y 39. Su pin se elige en «Placa y composición» y el asistente de «Mantenimiento» las calibra
  con dos medidas, al aire y en agua (`PUT /api/calibracion/suelo`, con la contraseña de
  actualización). Una sonda suelta o con una lectura imposible sale como fallo de esa sonda y deja de
  dar porcentaje; ninguna salida la mira. La web enseña la humedad en «Ahora», la dibuja en
  «Histórico» y en el explorador y la saca en los CSV, `/api/v1`, Prometheus, Home Assistant y las
  reglas. Aviso nuevo, `suelo_seco`: menos del 30 % durante 30 min, para regar a mano; se ajusta con
  `SETOPS_ALERTA_SUELO_PCT` y `SETOPS_ALERTA_SUELO_MIN` y se puede callar en una caja. El historial
  de 24 h de la placa no la guarda. Una salida añadida ya no puede llamarse `suelo_1` ni `suelo_2`.
  Tamaño: 1347104 bytes de 1966080 (68,5 %).

## Firmware 0.43.1 — 2026-12-28

Incluye las versiones 0.36.0 a 0.43.0, que no se publicaron por separado.

- (firmware 0.43.1) **La placa no vuelve a guardar lo que no cambia.** Repetir en el portal la misma WiFi, la
  misma contraseña de actualización o la casilla del token ya no manda otra escritura a la memoria, ni
  tampoco el contador de tiempo encendida al arrancar si ya estaba a cero. Lo demás funciona igual.
  Tamaño: 1422320 bytes de 1966080 (72,3 %).
- (firmware 0.43.0 y web) **«Siempre apagada» ya apaga la luz del todo.** La placa exigía al menos un
  minuto de luz al día, así que un perfil de germinación o de incubación la encendía a las 12:00. Con el
  firmware nuevo no enciende ningún minuto, y se puede marcar también en «Luz, aire y bomba» sin perder
  las horas. Tras actualizar, vuelve a aplicar el perfil en las cajas que ya lo tuvieran. Con un firmware
  anterior sigue ese minuto al día, y la web lo dice. Tamaño: 1421984 bytes de 1966080 (72,3 %).
- (firmware 0.42.0 y web) **pH y conductividad del agua, para hidroponía.** Dos sondas opcionales, con los
  circuitos EZO de Atlas Scientific en el bus I²C: la placa las encuentra sola y, sin ellas, nada cambia ni
  da fallo. Solo informan: no hay ninguna salida que dosifique. La lectura se compensa con la sonda de
  temperatura si se dice que está en el agua («Dónde está la sonda», en los ajustes de la instalación; de
  fábrica, en el sustrato) y, si no, a 25 °C. La web las enseña en «Ahora», las guarda, las pinta y las
  exporta; las calibra paso a paso en «Mantenimiento», con la contraseña de actualización y un
  recordatorio cada 60 días; y avisa si el agua lleva 30 min fuera de la franja de pH o de conductividad
  del perfil (nueva y opcional; la traen los de lechuga, albahaca y pimiento) o si una sonda está sin
  calibrar. También en `/api/v1`, Prometheus, Home Assistant y el simulador (`--sondas-agua`). No van en el
  historial que guarda la placa: si la web está apagada, esos minutos quedan sin pH ni conductividad. Con un
  firmware anterior solo se pierden esas dos medidas. Sin probar aún con sondas reales. Tamaño: 1421664
  bytes de 1966080 (72,3 %).
- (firmware 0.41.0 y web) **CO₂ para plantas, con techo fijo y cortes de seguridad.** Una salida nueva de
  función «CO₂», una por caja, para la electroválvula normalmente cerrada de una botella con regulador. Por
  debajo del «CO₂ mínimo» de las consignas (nuevo y opcional, de 600 a 1200 ppm, a 200 del máximo como poco)
  da pulsos cortos y espera a que el sensor lo note. El CO₂ es un gas asfixiante, así que los límites son
  fijos: 10 s por pulso, 2 min entre dos, 30 min de válvula abierta al día y nada por encima de 1500 ppm,
  donde además ventila. Solo dosifica con la luz encendida según su horario y sin ventilar; se queda cerrada
  sin sensor, con una lectura dudosa, sin hora, en pausa, fuera de servicio y al arrancar, y se bloquea hasta
  que una persona lo quite, con la contraseña de actualización, si 5 pulsos no suben el CO₂. Pide extracción
  instalada, no tiene modo manual y su prueba dura 2 s como mucho. La web hace aceptar un aviso de seguridad
  al activarlo, enseña los límites en «Luz, aire y bomba», explica en «Ahora» por qué está cerrada, estima el
  gas gastado, la añade en el configurador y avisa del bloqueo, del tope del día y, sin poder callarlo, de más
  de 2000 ppm en la caja («ventila la habitación»); `valvula_co2` en `/api/v1`, entidades nuevas en Home
  Assistant y escenarios `enriquecer-co2`, `botella-vacia` y `fuga-co2` en el simulador. Con un firmware
  anterior solo se pierde esa salida. Sin probar aún con gas. Tamaño: 1370395 bytes de 1966080 (69,7 %).
- (firmware 0.40.0 y web) **Aparato de frío, con protección de compresor.** Una salida nueva de función
  «Frío», una por caja y siempre todo o nada, que enfría al pasar de la temperatura máxima de las consignas
  y para una banda por debajo. Se elige entre ventilar primero y enfriar si no baja (de fábrica), solo
  enfriar o las dos cosas a la vez. En «Placa y composición» se dice si lleva compresor (de fábrica, sí):
  entonces pasa siempre 3 min apagado antes de volver a arrancar, también tras un reinicio, y no para antes
  de 2 min salvo por seguridad. Como mucho 60 min seguidos y 10 de pausa, con 120 min de tope fijo. Nunca va
  a la vez que un calentador, no enfría a 8 °C o menos, se apaga si falla el SHT45, en pausa y fuera de
  servicio, y no tiene modo manual. Si enfría y la temperatura no baja, deja de insistir media hora y
  avisa. La web lo añade en «Placa y composición» y en el configurador, lo ajusta en «Luz, aire y bomba»,
  explica en «Ahora» por qué está parado, lo cuenta en la actividad y el consumo y avisa antes de la
  condensación, a 2 °C del punto de rocío; `frio` en `/api/v1`, entidad nueva en Home Assistant y escenario
  `exterior-caluroso` en el simulador. Con un firmware anterior solo se pierde esa salida. Sin probar aún
  con un aparato real. Tamaño: 1355399 bytes de 1966080 (68,9 %).
- (firmware 0.39.0 y web) **Deshumidificador, para cuando ventilar no basta.** Una salida nueva de función
  «Secado», una por caja y siempre todo o nada, que seca al pasar de la humedad máxima de las consignas y
  para una banda por debajo. Se elige entre ventilar primero y secar si no baja (de fábrica), solo secar o
  las dos cosas a la vez. Como mucho 60 min seguidos y 10 de pausa, con 120 min de tope fijo, y siempre 3
  min apagado antes de volver a arrancar, por su compresor. Nunca va a la vez que un atomizador; se apaga
  si falla el SHT45, si la temperatura pasa de su máximo, en pausa y fuera de servicio, y no tiene modo
  manual. Si seca y la humedad no baja (depósito lleno), deja de insistir media hora y avisa. La web lo
  añade en «Placa y composición» y en el configurador, lo ajusta en «Luz, aire y bomba», explica en «Ahora»
  por qué está parado y lo cuenta en la actividad y el consumo; `secado` en `/api/v1`, entidad nueva en Home
  Assistant y escenario `deshumidificador-lleno` en el simulador. Con un firmware anterior solo se pierde esa
  salida: las consignas y lo demás de la composición siguen igual. Sin probar aún con un aparato real.
  Tamaño: 1381584 bytes de 1966080 (70,3 %).
- (firmware 0.38.0 y web) **Sensores de otros modelos: SHT31, BME280 y SCD41.** El de temperatura y
  humedad puede ser un SHT31 o un BME280 en lugar del SHT45: se declara en «Placa y composición»,
  «Modelo de los sensores», porque el SHT31 comparte la dirección 0x44 con el SHT45. Sigue siendo
  obligatorio y con las mismas salvaguardas: si falla, o si el montado no es el declarado, se apagan la
  niebla y el calor. El SCD41 vale en lugar del SCD40 y la placa lo reconoce sola. La presión del BME280
  corrige el sensor de CO₂ en lugar de la altitud; el BME280 no se recomienda para setas, porque pierde
  precisión en humedad alta. `/api/info` y `/api/placa` dicen el modelo (capacidad `modelos_sensor`) y la
  web lo enseña en la ficha de la placa, el catálogo de piezas y el configurador de cableado. Sin probar
  aún con sensores reales. Con un firmware anterior, una caja con SHT31 o BME280 se queda sin niebla ni
  calor (`docs/api.md`). Tamaño: 1377568 bytes de 1966080 (70,1 %).
- (firmware 0.37.0 y web) **Riego por bomba, por la humedad del suelo o por horario.** Una salida
  nueva de función «Riego», una por caja, que viene apagada. Da una dosis fija al bajar la sonda de su
  umbral o a unas horas (hasta cuatro al día, también sin sonda). Topes fijos en el firmware: 120 s por
  dosis, 10 min de pausa como poco y 20 min de bomba al día como mucho, pruebas incluidas. Si dos riegos
  seguidos no suben la humedad se bloquea, también tras un reinicio, hasta que alguien lo quite en
  «Mantenimiento» con la contraseña de actualización. No riega con la sonda en fallo (por humedad), sin
  agua en el depósito, con agua en la bandeja (flotador opcional), en pausa ni fuera de servicio, y no
  tiene modo manual. La web lo añade en «Placa y composición» y en el configurador, lo ajusta en
  «Configuración», dice en «Ahora» por qué no riega, cuenta el agua (caudal en ml por minuto) y avisa del
  bloqueo (`riego_bloqueado`, grave) y del tope del día (`riego_tope`); `SETOPS_ALERTA_RIEGO_MIN`. Un perfil puede
  llevar su umbral de riego, que se pone en cada cambio de fase (paquete de perfiles, versión 3).
  Entidades nuevas en Home Assistant y `riego` y `bandeja` en `/api/v1`. Con un firmware anterior, una
  caja con salida de riego deja todas las salidas añadidas sin conectar (`docs/api.md`). Una salida añadida
  ya no puede llamarse `riego` ni `bandeja`. Tamaño: 1370608 bytes de 1966080 (69,7 %).
- (firmware 0.36.0 y web) **Humedad del suelo con sondas capacitivas, opcionales e informativas.**
  Hasta dos por caja, a 3,3 V y en pines del ADC1; por primera vez valen para algo los GPIO 34, 35,
  36 y 39. Su pin se elige en «Placa y composición» y el asistente de «Mantenimiento» las calibra
  con dos medidas, al aire y en agua (`PUT /api/calibracion/suelo`, con la contraseña de
  actualización). Una sonda suelta o con una lectura imposible sale como fallo de esa sonda y deja de
  dar porcentaje; ninguna salida la mira. La web enseña la humedad en «Ahora», la dibuja en
  «Histórico» y en el explorador y la saca en los CSV, `/api/v1`, Prometheus, Home Assistant y las
  reglas. Aviso nuevo, `suelo_seco`: menos del 30 % durante 30 min, para regar a mano; se ajusta con
  `SETOPS_ALERTA_SUELO_PCT` y `SETOPS_ALERTA_SUELO_MIN` y se puede callar en una caja. El historial
  de 24 h de la placa no la guarda. Una salida añadida ya no puede llamarse `suelo_1` ni `suelo_2`.
  Tamaño: 1347104 bytes de 1966080 (68,5 %).

## Web 0.30.0 — 2026-12-26

- (firmware 0.35.0 y web) **Sensor de luz BH1750, opcional e informativo.** Se conecta al mismo bus
  I²C que el SHT45 (0x23 o 0x5C) y la placa lo encuentra sola, sin ajustes: `sensores.bh1750.luz_lux`
  en `/api/estado`, su ficha en `/api/placa` y la capacidad `bh1750`. Ninguna salida lo mira; sin él
  no hay fallo, y si se suelta es solo un aviso. En las cajas que lo llevan la web enseña en «Ahora»
  la luz medida y las horas de luz reales de hoy y de ayer, la dibuja en «Histórico» y en el
  explorador y la saca en los CSV, `/api/v1`, Prometheus, Home Assistant y las reglas. Dos avisos
  nuevos, a los 15 min: la luz está encendida y no se mide (`luz_no_medida`) y se mide con todas
  apagadas (`luz_inesperada`); se ajustan con `SETOPS_ALERTA_LUZ_MEDIDA_MIN` y
  `SETOPS_ALERTA_LUZ_LUX` (100 lx) y se pueden callar en una caja. El historial de 24 h de la placa no
  guarda la luz: los minutos con la web parada se quedan sin ella. Una salida añadida ya no puede
  llamarse `bh1750`. Tamaño: 1326512 bytes de 1966080 (67,5 %).
- (web) **Gráficas y vista de pared con muchas cajas.** En «Gráficas», con más de seis cajas se eligen
  en un desplegable con buscador y grupos por zona («Elegir toda la zona»); sin elegir, se parte de
  las que tienen alertas o de las últimas elegidas. El tipo nuevo «Comparar cajas» pone una
  minigráfica por caja, hasta 40 y todas a la misma escala. La vista de pared admite `?zona=` y una
  densidad «mosaico» (`?densidad=mosaico`) que enseña unas 40 cajas a la vez en una pantalla de
  1920 × 1080, sin rotar y con las que piden algo primero. El enlace se prepara en el panel de
  inicio, en «Enlace para una pantalla». Con pocas cajas, todo sigue como estaba.
- (web) **El simulador cierra la conexión tras cada respuesta, como el firmware.** Antes la dejaba
  abierta y, al reiniciarlo en el mismo puerto, la primera petición de la web podía fallar.
- (web) **El simulador suma el tiempo encendido como el firmware.** Un apagado más corto que la pausa
  de seguridad ya no borra lo acumulado para el tiempo máximo de una salida: solo lo borra una pausa
  completa. El simulador puede enseñar más `tiempo_maximo` que antes, sobre todo con `--fisica realista`.
  Y en un móvil de 320 px el estado de un ventilador regulado («encendido al 100 %») ya no se sale de
  su fila en «Ahora».
- (web) **Brotes, plantas y propagación de serie.** Diez especies nuevas, cada una con su ficha, su
  dibujo y su receta por fases con horas de luz y tareas: microgreens (en general, de rábano, de
  guisante y de girasol), lechuga, albahaca, cilantro, guindilla, esquejes con cúpula y plantel de
  semillero. Los catorce perfiles nuevos llevan horario de luz, no limitan el CO₂ y, salvo los
  esquejes, no nebulizan, así que valen en una caja sin atomizadores ni sensor de CO₂; piden el
  firmware 0.33.0 o posterior. Son valores de partida de guías de extensión agraria, citadas en
  `web/README.md`. La ficha de una especie dice qué lazos no regula cada perfil y sus horas de luz.
  Si ya tenías una especie propia con uno de esos nombres, manda la tuya.
- (firmware 0.34.0 y web) **Brillo de la luz con amanecer gradual, corte por temperatura y una
  potencia por ventilador.** Una luz con MOSFET puede ir a un brillo fijo y encenderse y apagarse
  poco a poco; con un relé sigue siendo todo o nada, nunca recibe PWM. **Toda luz se apaga si la caja
  pasa de una temperatura** (35 °C de fábrica y como tope fijo) y vuelve sola 2 °C por debajo; la que
  se declara «foco que calienta» se apaga también si falla el SHT45. Cada ventilador añadido tiene su
  potencia, que empieza en la que había para todos, y la recirculación también se puede regular. La
  placa regula 4 salidas como mucho: en «Placa y composición» se elige cuáles, y si se piden más dice
  cuáles sobran. La web lo ajusta en «Configuración», dice en «Ahora» el brillo y por qué se ha
  apagado, avisa si el corte dura (`luz_cortada`, `SETOPS_ALERTA_LUZ_CORTADA_MIN`, 10 min) y enseña el
  brillo medio por día en la actividad. Con un firmware anterior se conservan la composición y los
  horarios, pero la luz va al 100 % y ninguna temperatura la apaga. El simulador lo imita
  (`--sin-luz-regulable` para un firmware anterior) y su luz calienta la caja.
- (web) **El aviso de falta de luz del asistente mira el horario del perfil.** Al empezar un cultivo
  en una caja sin salida de luz, una fase cuyo perfil la enciende avisa siempre, y una «siempre
  apagada» ya no avisa. Si el perfil no lleva horario, lo decide como antes el papel de la fase
  según el tipo de cultivo.
- (web) **El fotoperiodo cambia con la fase del cultivo.** Un perfil propio puede llevar un horario
  de luz (encender y apagar, de 1 min a 20 h, o «siempre apagada») que se pone en la caja con sus
  consignas: a mano, por lotes o en un cambio de fase, también los de una receta. Las recetas dicen
  las horas de luz de cada fase, y «Ahora» y el resumen del cultivo, «luz 18 h (06:00–00:00)» y
  cuánto falta para el cambio. En una caja sin salida de luz se avisa y se aplica lo demás; un
  perfil sin horario, como todos los de serie, no toca la luz. La placa no admite cero minutos de
  luz: «siempre apagada» la enciende uno al día, a las 12:00. La migración 60 se aplica sola. El
  archivo de perfiles pasa a la versión 2 y el de receta a la 4; los anteriores se siguen
  importando, pero una web anterior no lee los nuevos.
- (firmware 0.33.0 y web) **Máximos de humedad y de temperatura que ventilan.** Dos consignas
  nuevas y opcionales, también de noche y en los perfiles: por encima del máximo la extracción (y
  la recirculación, si la hay) enciende hasta bajar una banda, con su tiempo máximo y su pausa de
  siempre. Mientras ventila por humedad no nebuliza y mientras ventila por calor no calienta; el
  máximo va siempre un poco por encima de objetivo + banda. Si tras tres ciclos la medida no baja
  (el aire de fuera no es más seco o más fresco), deja de insistir media hora y lo avisa. La web
  dice en «Ahora» por qué ventila, dibuja el máximo en la franja y en las gráficas, lo admite en
  las reglas («por encima de su máximo») y lo añade al CSV en dos columnas al final. De fábrica no
  hay máximos: nada cambia hasta que se ponen. Al volver al 0.32.0 se conservan las demás
  consignas. La migración 59 se aplica sola. El simulador lo imita, con el aire de fuera a elegir
  (`--exterior 98,30`).
- (web) **El asistente para empezar un cultivo se adapta a lo que cultivas.** Empieza por el tipo
  (setas, plantas, brotes o propagación) y de él salen las especies, las recetas y lo que pregunta
  «Con qué»: sustrato, peso e inóculo; medio, número de plantas y si son de semilla, esqueje o
  trasplante; gramos de semilla por bandeja y bandejas; o planta madre y esquejes. Si la receta pide
  algo que la caja no lleva (calor sin calentador, luz sin salida de luz), lo dice y deja seguir. De
  una planta comprada se guarda si era semilla, esqueje o plantón. Al escribir una receta para una
  especie se proponen las tareas de cada fase con las palabras de su tipo. `cultivos.csv` añade
  `semilla_g` al final. La migración 58 se aplica sola.
- (web) **Una caja sin sonda del sustrato ya no sale con su línea vacía en «Gráficas».** Como con
  el CO₂: si la caja no lleva el sensor y no hay datos de cuando lo llevara, no aparece en esa
  gráfica, y si no lo lleva ninguna, lo dice. Por dentro, todas las magnitudes salen ahora de un
  registro único (`web/src/lib/magnitudes.ts`), para que añadir un sensor no obligue a tocar veinte
  archivos; los CSV, las métricas, `/api/v1` y las entidades de Home Assistant son los mismos.
- (web) **Cosecha, origen, cierre e inventario también para plantas.** Una cosecha se anota en
  gramos, en unidades, manojos o bandejas, o las dos cosas, y el rendimiento suma cada unidad por
  su lado. La eficiencia biológica queda solo en setas; en plantas y brotes sale lo cosechado por día
  y, si se dice cuántas plantas o bandejas son, por cada una. El origen admite semilla, esqueje y
  trasplante; el cierre, plaga, espigado y trasplantado; y el inventario, semillas, nutrientes y
  macetas y bandejas. Una cosecha nueva ya no se puede anotar sin peso ni cantidad. `/api/v1` añade
  `cosechado_por_unidad` y `ejemplares`, y los CSV, columnas al final, sin quitar nada de lo que
  había. La migración 57 conserva todos los datos y se aplica sola.
- (web) **Cada fase de una receta dice qué papel tiene, se llame como se llame.** Arranque,
  crecimiento, producción, reposo o final: se elige en el editor de recetas (con una propuesta por
  su sitio y el tipo de cultivo) y de ahí salen la columna del tablero por fase, la cuenta de la
  próxima cosecha en el inicio y el clima de fructificación de «Rendimiento», que antes se
  adivinaban por el nombre. Una receta «Germinación → Vegetativo → Cosecha» cae ya en sus
  columnas, que se titulan con las palabras del tipo de cultivo (o con unas genéricas si hay
  varios tipos). En «Rendimiento», un cultivo sin receta cuenta desde la fase de su primera
  cosecha. La migración 56 rellena las recetas que ya había y se aplica sola. El archivo de receta
  pasa a la versión 3; los anteriores se siguen importando, pero una web anterior no lee los nuevos.
- (web) **Especies propias, de cualquier tipo de cultivo.** En «Especies y recetas» se crean,
  editan, duplican (también las de serie) y borran, con las fases que haga falta, sus días,
  temperatura y humedad orientativos y un perfil sugerido; lo borrado se recupera de la papelera.
  Se exportan e importan en JSON y van en la copia de seguridad. Cada receta guarda ya su especie
  en vez de deducirla del perfil: las que había la conservan (migración 55, se aplica sola). Al
  empezar un cultivo se ven solo las especies del tipo elegido, y «Otra» se guarda como tuya.
- (web) **Más ligera con muchas cajas.** Con 30, el inicio hace 32 consultas a la base en vez de 324
  y responde en 70 ms en vez de 107; el número ya no crece con las cajas, tampoco en `/estaciones`,
  `/cultivos` y la vista de pared. Se sondean ocho cajas a la vez como mucho, repartidas por el
  periodo, y las caídas no retrasan a las demás. Con más de ocho, el inicio y «Estaciones» recogen
  las lecturas nuevas cada 30 s (las alertas y las desconexiones, a los 5 s de siempre). Y sin
  `SETOPS_RETENCION_DIAS`, «Sistema» avisa de cuánto va a crecer la base y recomienda una retención,
  sin borrar nada. La migración 54 añade tres índices y se aplica sola.
- (web) **Avisos agrupados: una caída general es un mensaje, no treinta.** Las alertas iguales de
  varias cajas se juntan durante 75 s (`SETOPS_ALERTA_AGRUPAR_S`) y salen en un solo mensaje por
  canal, «12 cajas sin conexión: A, B, C y 9 más», con enlace al centro de alertas; lo mismo al
  recordarlas y al resolverse. Un fallo grave de sensor o actuador, el depósito sin agua, la bomba
  bloqueada y el sustrato caliente no esperan. Cada canal manda como mucho 20 mensajes de alertas
  por hora (`SETOPS_ALERTA_TOPE_HORA`) y, al llegar, uno que dice «Hay N avisos más». El webhook
  lleva `grupo` en los de varias cajas (con `alerta` y `estacion` a `null`) y el tipo nuevo `tope`.
- (web) **Acciones sobre varias cajas a la vez: aplicar un perfil, pausar y actualizar el
  firmware.** Desde las cajas marcadas en la tabla de «Estaciones» o desde el «⋯» de una zona. Antes
  se ve qué cambiará en cada caja y después cómo ha ido en cada una; si una falla o no responde, las
  demás siguen y se pueden reintentar solo las que fallaron. El firmware se actualiza primero en una
  caja y, si arranca bien, en las demás: se ve en «Sistema › Firmware de las cajas», con la versión
  de todas. Cada caja sigue pidiendo su contraseña de actualización. El modo manual y la prueba de
  salidas siguen siendo de una en una.
- (web) **«Estaciones» en tabla: ordenar, buscar, filtrar y elegir qué comparar.** Un conmutador
  cambia entre tarjetas y tabla y se recuerda en cada dispositivo; con más de ocho cajas la tabla
  es la de partida. Se ordena por cualquier columna (estado, zona, medidas, cultivos, alertas,
  firmware, última lectura), se busca por nombre y se filtra por estado y por zona. Marcando filas,
  una barra lleva a comparar de dos a cuatro cajas o a ver hasta seis en las gráficas. En el móvil
  cada caja es una ficha compacta. Y «Añadir una estación» está siempre en la cabecera.
- (firmware y web) **Consignas para plantas y lazos que se pueden apagar (firmware 0.32.0).** La
  humedad objetivo baja hasta el 30 % (antes, 60 %), la temperatura objetivo hasta 5 °C y la
  renovación puede ser de hasta una vez al día; los techos de temperatura no suben. Y cada lazo se
  apaga por separado desde las consignas, de día y de noche: «No regular la humedad», «No regular
  la temperatura», «Sin límite de CO₂» y «Sin renovación periódica» (`regular`, capacidad
  `lazos_apagables`). Su salida no enciende por ese lazo (motivo `sin_regular`), y tiempos máximos,
  pausas y demás salvaguardas siguen igual. La web trata esa medida como informativa: sin franja,
  sin alerta por fuera de consigna y fuera del «tiempo en consigna». Los perfiles lo guardan
  (migración 53, se aplica sola) y viaja en su archivo. Con un firmware anterior la web enseña los
  rangos de antes y no ofrece las casillas. Los valores de fábrica no cambian. Al volver a un
  firmware anterior la caja no pierde sus consignas, pero **un lazo apagado se vuelve a encender**,
  con el valor que menos lo mueve: está en [docs/api.md](docs/api.md), «Volver a un firmware
  anterior al 0.32.0». De paso se arregla que, tras aplicar unos ajustes, sus casillas se vieran
  como antes del cambio y el siguiente envío lo deshiciera.
- (firmware y web) **Declarar lo que la caja no lleva: atomizadores, ventilador, calentador o
  sensor de CO₂ (firmware 0.31.0).** Un propagador de esquejes o una bandeja de brotes puede no
  tener niebla ni SCD40, y hasta ahora esa caja vivía con un fallo permanente y, de fábrica,
  intentaba nebulizar hacia el 90 %. En «Placa y composición» cada salida de siempre y el SCD40
  tienen su casilla «La caja lleva…» (`PUT /api/composicion`, capacidad `piezas_ausentes`; pide
  la contraseña y reinicia). Una salida no instalada no se conmuta nunca, tampoco a mano ni en
  una prueba, no da fallo y deja libre su GPIO. Sin SCD40 no hay fallo ni control de CO₂, y la
  renovación periódica sigue si hay ventilador. El SHT45 sigue siendo obligatorio y las
  salvaguardas de lo que sí está instalado no cambian. Una composición guardada por un firmware
  anterior se lee igual, con todo instalado; qué pasa al volver a uno anterior está en
  [docs/api.md](docs/api.md), «Piezas que la caja no lleva». La web deja de enseñar y de reclamar
  lo que la caja no tiene: medidas, dibujo, alertas, mantenimiento, gráficas, informes y
  entidades de Home Assistant (el CO₂ de cuando lo llevaba se sigue viendo en el histórico). El
  configurador de cableado y las instrucciones de armado también lo tienen en cuenta.
- (web) **Tipo de cultivo: seta, planta, brotes o propagación.** Cada cultivo y cada receta
  dice qué es, y la web habla según eso: una planta da «cortes» sobre un «medio de cultivo»
  desde «semilla», no «oleadas» sobre un «sustrato» con «inóculo», y lo que es solo de las setas
  (la actividad del micelio y la eficiencia biológica) no se le enseña. El tipo se elige al
  empezar el cultivo, antes de la especie, se corrige en los ajustes de su ficha y sale como
  chip junto al nombre en cuanto hay algún cultivo que no es una seta; con solo setas la web se
  ve igual que antes. Todo lo que ya había queda como seta (migración 52, se aplica sola).
  `GET /api/v1/cultivos` y la exportación a CSV (`cultivos.csv`, `rendimiento.csv`, columna
  `tipo` al final) llevan el tipo, y el archivo de una receta pasa a la versión 2 (la 1 se sigue
  importando, como seta).
- (web) **El inicio aguanta 30 cajas.** «Qué toca ahora» pasa arriba del todo y enseña lo más
  urgente (seis cosas como mucho; el resto, contado, con enlaces a Tareas y a las alertas). Las
  cajas van por gravedad —con incidencia, con aviso, sin conexión, en pausa y las que van bien— y
  agrupadas por zona, cada zona con su resumen. Con más de cuatro cajas, una franja arriba dice
  cuántas hay en cada estado y cada cifra filtra la lista, y un conmutador elige entre «Tarjetas»
  (las de siempre) y «Compacta», una fila por caja con su estado, sus tres medidas con franja y
  tendencia, sus cultivos con su fase y lo que le pasa; con más de ocho cajas la compacta es la
  de partida, y la elección se recuerda en cada dispositivo. En «Tarjetas» con muchas cajas, las
  que van bien quedan en fila. El resumen «Hoy» y «Primeros pasos» ya no nombran las 30 cajas una
  a una. Con cuatro cajas o menos solo cambia el orden: lo urgente va antes que las cajas (el
  aviso «N cosas piden atención» del móvil sobra y se quita).
- (web) **La barra lateral aguanta 30 cajas.** Con zonas, las cajas van agrupadas por zona y
  cada grupo se pliega (plegado dice cuántas alertas tiene dentro). Con más de ocho cajas la barra
  enseña solo las que tienen alertas, las que fijes con su chincheta y la que tienes abierta; las
  demás quedan tras «Todas las cajas (N)», y un campo encima de la lista las filtra por nombre.
  Lo fijado y lo plegado se recuerdan en cada dispositivo, y el orden propio sigue valiendo dentro
  de cada zona. En el móvil, el ▾ para cambiar de caja agrupa por zona, pone primero las que
  tienen alertas y trae un buscador. Con ocho cajas o menos y sin zonas, la barra es la de antes.
- (web) **Zonas: agrupar las cajas por sala o estantería.** En «Sistema › Estaciones» se crean,
  se renombran, se ordenan y se borran zonas (borrar una deja sus cajas sin zona) y se dice en
  cuál está cada caja; también en «Nombre», en la «Configuración» de la caja. Con alguna zona,
  «Estaciones» lleva un selector («Todas», cada zona, «Sin zona») que filtra con
  `/estaciones?zona=<id>`. Sin zonas creadas la web es la de antes. La zona sale en
  `GET /api/v1/estaciones` (`zona`) y, con MQTT, como área sugerida del dispositivo en Home
  Assistant. El escenario de 30 cajas trae sus cuatro zonas.
- (web) **Un escenario de 30 cajas para ver y medir la web con muchas.** `npm run muchas-cajas`
  siembra, simula y arranca la web con 30 estaciones en cuatro salas, 59 cultivos en fases
  distintas, alertas, una caída y una en pausa, en su propia base (la demo sigue con dos cajas);
  también `npm run sembrar -- --escenario muchas-cajas` y `npm run simulador -- --escenario
  muchas-cajas`, y el simulador admite hasta 50 con `--estaciones`. Una prueba de extremo a extremo
  recorre las pantallas principales con las 30, y `docs/interfaz/muchas-cajas.md` deja medidos los
  tiempos, las consultas SQL y los problemas de partida.
- (web) **El motivo de cada salida se lee entero en una tarjeta estrecha.** En una página ancha con
  la lista de salidas en un hueco de unos 370 px, el motivo se partía palabra a palabra: ahora va
  debajo del nombre. Donde hay sitio sigue en una línea.
- (web) **La demo imita el firmware 0.30.0.** Las cajas simuladas del modo demo llevan la ráfaga y el
  reposo de la niebla en «Ajustes de la instalación» (30 s cada 90, de fábrica) y no en las consignas,
  y enseñan «Contraseña de la caja». El simulador lo imita ya de fábrica también desde los tests.
- (web) **Las medidas de la vista de pared no se montan en un hueco estrecho.** Cuando el estado o
  el objetivo no caben junto al nombre o la cifra (una columna estrecha en una pantalla alta), bajan
  a su propia línea. Se veía en el ejemplo de «Medida» del catálogo a 390 px.
- (web) **En una tablet, el dibujo de la caja ya no abre el menú de la salida vecina.** Las piezas
  del dibujo de «Ahora» quedan demasiado juntas para el dedo (los tres atomizadores se pisaban),
  así que en cualquier pantalla táctil, como ya pasaba en el móvil, el dibujo no se toca y su
  pista remite a la lista de salidas, que abre el mismo menú. Con ratón no cambia.
- (web) **Una gráfica sola llena el ancho en un monitor grande.** La actividad del micelio de un
  cultivo, la señal WiFi del registro de una caja y «Gráficas» con una sola gráfica se quedaban en
  1280 px, con casi media fila vacía a 2560 px. Ahora usan un dibujo panorámico, el doble de ancho y
  de alto parecido, con los rótulos al tamaño de siempre y la misma lectura y zoom.
- (web) **El simulador ajusta la ráfaga de niebla como el firmware.** El lazo simulado calcula cada
  ráfaga y aprende cuánto sube la humedad (el grupo `autoajuste` del estado ya no son valores
  fijos), y la niebla tarda unos segundos en llegar al sensor. La caja de juguete pierde menos
  humedad: con las ráfagas de fábrica (30 s cada 90) llega al 90 % sin avisos de tiempo máximo ni
  «sin efecto». La demo, que ahora gasta menos niebla, lleva depósitos más pequeños (4 h y 1 h), y
  el escenario `deposito-que-se-vacia` arranca con 20 ml.
- (web) **La guía de construcción, con los esquemas al lado del texto en pantallas anchas.** El
  plano de la caja, los pines, el esquema de conexión y la tabla de cables van a la derecha del
  paso que los explica; el texto conserva su ancho de lectura. En el portátil, en el móvil y al
  imprimir, la guía queda como estaba.

## Firmware 0.35.0 — 2026-12-26

Incluye las versiones 0.30.1 a 0.34.0, que no se publicaron por separado.

- (firmware 0.35.0 y web) **Sensor de luz BH1750, opcional e informativo.** Se conecta al mismo bus
  I²C que el SHT45 (0x23 o 0x5C) y la placa lo encuentra sola, sin ajustes: `sensores.bh1750.luz_lux`
  en `/api/estado`, su ficha en `/api/placa` y la capacidad `bh1750`. Ninguna salida lo mira; sin él
  no hay fallo, y si se suelta es solo un aviso. En las cajas que lo llevan la web enseña en «Ahora»
  la luz medida y las horas de luz reales de hoy y de ayer, la dibuja en «Histórico» y en el
  explorador y la saca en los CSV, `/api/v1`, Prometheus, Home Assistant y las reglas. Dos avisos
  nuevos, a los 15 min: la luz está encendida y no se mide (`luz_no_medida`) y se mide con todas
  apagadas (`luz_inesperada`); se ajustan con `SETOPS_ALERTA_LUZ_MEDIDA_MIN` y
  `SETOPS_ALERTA_LUZ_LUX` (100 lx) y se pueden callar en una caja. El historial de 24 h de la placa no
  guarda la luz: los minutos con la web parada se quedan sin ella. Una salida añadida ya no puede
  llamarse `bh1750`. Tamaño: 1326512 bytes de 1966080 (67,5 %).
- (firmware 0.34.0 y web) **Brillo de la luz con amanecer gradual, corte por temperatura y una
  potencia por ventilador.** Una luz con MOSFET puede ir a un brillo fijo y encenderse y apagarse
  poco a poco; con un relé sigue siendo todo o nada, nunca recibe PWM. **Toda luz se apaga si la caja
  pasa de una temperatura** (35 °C de fábrica y como tope fijo) y vuelve sola 2 °C por debajo; la que
  se declara «foco que calienta» se apaga también si falla el SHT45. Cada ventilador añadido tiene su
  potencia, que empieza en la que había para todos, y la recirculación también se puede regular. La
  placa regula 4 salidas como mucho: en «Placa y composición» se elige cuáles, y si se piden más dice
  cuáles sobran. La web lo ajusta en «Configuración», dice en «Ahora» el brillo y por qué se ha
  apagado, avisa si el corte dura (`luz_cortada`, `SETOPS_ALERTA_LUZ_CORTADA_MIN`, 10 min) y enseña el
  brillo medio por día en la actividad. Con un firmware anterior se conservan la composición y los
  horarios, pero la luz va al 100 % y ninguna temperatura la apaga. El simulador lo imita
  (`--sin-luz-regulable` para un firmware anterior) y su luz calienta la caja.
- (firmware 0.33.0) **La compilación vigila que el firmware quepa.** `pio run` dice siempre cuánto
  ocupa el binario en su partición de aplicación, avisa pasado el 80 % y falla pasado el 90 %. No
  cambia nada en la placa. Tamaño: 1 318 512 bytes de 1 966 080 (67,1 %).
- (firmware 0.33.0 y web) **Máximos de humedad y de temperatura que ventilan.** Dos consignas
  nuevas y opcionales, también de noche y en los perfiles: por encima del máximo la extracción (y
  la recirculación, si la hay) enciende hasta bajar una banda, con su tiempo máximo y su pausa de
  siempre. Mientras ventila por humedad no nebuliza y mientras ventila por calor no calienta; el
  máximo va siempre un poco por encima de objetivo + banda. Si tras tres ciclos la medida no baja
  (el aire de fuera no es más seco o más fresco), deja de insistir media hora y lo avisa. La web
  dice en «Ahora» por qué ventila, dibuja el máximo en la franja y en las gráficas, lo admite en
  las reglas («por encima de su máximo») y lo añade al CSV en dos columnas al final. De fábrica no
  hay máximos: nada cambia hasta que se ponen. Al volver al 0.32.0 se conservan las demás
  consignas. La migración 59 se aplica sola. El simulador lo imita, con el aire de fuera a elegir
  (`--exterior 98,30`).
- (firmware y web) **Consignas para plantas y lazos que se pueden apagar (firmware 0.32.0).** La
  humedad objetivo baja hasta el 30 % (antes, 60 %), la temperatura objetivo hasta 5 °C y la
  renovación puede ser de hasta una vez al día; los techos de temperatura no suben. Y cada lazo se
  apaga por separado desde las consignas, de día y de noche: «No regular la humedad», «No regular
  la temperatura», «Sin límite de CO₂» y «Sin renovación periódica» (`regular`, capacidad
  `lazos_apagables`). Su salida no enciende por ese lazo (motivo `sin_regular`), y tiempos máximos,
  pausas y demás salvaguardas siguen igual. La web trata esa medida como informativa: sin franja,
  sin alerta por fuera de consigna y fuera del «tiempo en consigna». Los perfiles lo guardan
  (migración 53, se aplica sola) y viaja en su archivo. Con un firmware anterior la web enseña los
  rangos de antes y no ofrece las casillas. Los valores de fábrica no cambian. Al volver a un
  firmware anterior la caja no pierde sus consignas, pero **un lazo apagado se vuelve a encender**,
  con el valor que menos lo mueve: está en [docs/api.md](docs/api.md), «Volver a un firmware
  anterior al 0.32.0». De paso se arregla que, tras aplicar unos ajustes, sus casillas se vieran
  como antes del cambio y el siguiente envío lo deshiciera.
- (firmware y web) **Declarar lo que la caja no lleva: atomizadores, ventilador, calentador o
  sensor de CO₂ (firmware 0.31.0).** Un propagador de esquejes o una bandeja de brotes puede no
  tener niebla ni SCD40, y hasta ahora esa caja vivía con un fallo permanente y, de fábrica,
  intentaba nebulizar hacia el 90 %. En «Placa y composición» cada salida de siempre y el SCD40
  tienen su casilla «La caja lleva…» (`PUT /api/composicion`, capacidad `piezas_ausentes`; pide
  la contraseña y reinicia). Una salida no instalada no se conmuta nunca, tampoco a mano ni en
  una prueba, no da fallo y deja libre su GPIO. Sin SCD40 no hay fallo ni control de CO₂, y la
  renovación periódica sigue si hay ventilador. El SHT45 sigue siendo obligatorio y las
  salvaguardas de lo que sí está instalado no cambian. Una composición guardada por un firmware
  anterior se lee igual, con todo instalado; qué pasa al volver a uno anterior está en
  [docs/api.md](docs/api.md), «Piezas que la caja no lleva». La web deja de enseñar y de reclamar
  lo que la caja no tiene: medidas, dibujo, alertas, mantenimiento, gráficas, informes y
  entidades de Home Assistant (el CO₂ de cuando lo llevaba se sigue viendo en el histórico). El
  configurador de cableado y las instrucciones de armado también lo tienen en cuenta.
- (firmware 0.30.1) **El autoajuste de la ráfaga no aprende con el ventilador en marcha.** La
  renovación de aire del arranque coincidía con la primera ráfaga de niebla: el ventilador secaba
  la caja mientras se medía, la subida salía casi nula y, como la primera medida sustituye a la
  inicial, la ganancia caía al mínimo y la ráfaga siguiente iba al máximo, con la humedad por
  encima de la consigna. Ahora un ciclo en el que haya funcionado un ventilador de extracción
  (renovación, CO₂, a mano o en prueba) no cuenta, como ya pasaba con la pausa o el modo manual.
  Las salvaguardas no cambian. El simulador de la web hace lo mismo.

## Web 0.29.0 — 2026-12-22

- (web) **Listas y tarjetas en rejilla en pantallas anchas.** En un monitor ancho (2560 px):
  en «Especies y recetas» las especies son una rejilla de fichas (nombre, nombre científico,
  recetas, dificultad y temperatura de fructificación) y la que se abre ocupa la fila, con su
  ficha a un lado y sus recetas al otro; en «Actividad» la hora va delante de lo que pasó, no a
  1900 px, y el resumen de 24 h y los filtros pasan a un lateral; en «Perfiles», con dos
  perfiles propios o menos, «Tus perfiles» va al lado de «Predefinidos»; en el panel, el resumen
  «Hoy:» usa el ancho y «Qué toca ahora» reparte sus grupos en dos columnas; en «Placa y
  composición» la tabla de salidas va junto al dibujo de la caja y los avisos, en fila; y las
  tablas (cultivos en curso, arranques, salidas, sensores, salud) miden lo que piden sus datos en
  vez de separar las columnas por toda la página. No cambia lo que se ve ni lo que se puede
  hacer, y sigue yendo sin JavaScript; el portátil y el móvil quedan como estaban, salvo la hora
  de «Actividad», que va delante también en el portátil, y el dato de dificultad y temperatura
  junto al nombre de cada especie.
- (web) **Formularios y ajustes en varias columnas en pantallas anchas.** A 2560 px muchas páginas
  de ajustes eran una columna estrecha con el 60–70 % de la pantalla vacío. Ahora, cuando caben
  (columnas de 36rem como poco: tres a 2560 px, dos a 1920), van lado a lado: en «Configuración»
  de una caja, los grupos de consignas (humedad, CO₂, temperatura y renovación), la luz, el aire y
  la bomba, la instalación con la calibración del CO₂, las alertas calladas y las secciones cortas
  (plazas, alertas, nombre, contraseña, entregar y quitar); los ajustes de `/sistema`; en
  `/inventario`, los insumos junto al equipo de las cajas, con cada tabla a la medida de sus
  datos, y en la ficha de un insumo, apuntar junto a los movimientos; los ajustes de un cultivo, y
  las cajas del informe semanal. Los campos no se estiran (un número sigue siendo un campo corto,
  y el desplegable de perfiles ya no mide 2000 px) ni el texto corrido. El índice lateral marca
  la sección a la que se salta aunque sea corta o comparta fila con otras. En el portátil y en el
  móvil todo sigue en una columna; lo único que cambia ahí es que la luz, el aire y la bomba ya
  no llevan una raya entre ellos. Funciona sin JavaScript.
- (web) **Exportar e importar un paquete de perfiles de consignas entre instalaciones.** En
  «Perfiles», «Exportar» baja un `perfiles.json` con todos los perfiles propios, con los que se
  marquen o con uno solo (nombre, descripción, consignas y variante de noche; sin ids de la
  base), e «Importar» lo trae en otra web: antes de guardar enseña qué perfiles trae y qué
  pasará con cada uno (nuevo; igual a uno que ya hay, que se omite; mismo nombre con otros
  valores, a elegir entre guardarlo como «… (copia)», por defecto, o sustituir el que hay; con el
  nombre de un predefinido, como copia). Todo o nada: un archivo roto, de otro formato o versión,
  o con un valor fuera de rango no guarda ninguno y dice cuál y por qué. Funciona sin JavaScript
  y la demo avisa de que allí no se importa. Al importar una receta a la que le falta un perfil
  propio, el error enlaza ahora a importar antes ese paquete. Formato en `web/README.md`.
- (web) **En el resumen de un cultivo, lo que cambia cada día va antes que la ficha.** Arriba
  quedan el aviso de contaminación de los hermanos, la cabecera (especie, caja, fase, lo
  siguiente y la foto) y los tres números (día, cosechado y eficiencia); después «Cómo va» y
  «Tareas», y detrás la sección nueva «Ficha» (`#ficha`): «Insumos y coste» con las notas y
  «Origen y linaje», cada uno en un plegable con su resumen en el título («Insumos y coste ·
  1,95 · 13,00 por kg»; «Origen y linaje · lote externo, 1 hermano»), abiertos en escritorio y
  cerrados en pantallas estrechas. No se quita ningún dato: todo sigue en el HTML, se abre sin
  JavaScript y un enlace a `#coste` o a `#linaje` abre su plegable. A 390 px, «Cómo va»
  empieza antes de los 900 px (antes, pasados los 1 500). En las vistas, la ficha tiene su
  propia casilla. Un cultivo cerrado conserva arriba «Ver el informe de cierre».
- (web) **«Ahora» y «Diagnóstico» de la caja aprovechan el ancho, y cada salida va junto a su
  estado.** En un monitor ancho (2560 px), la lista de salidas ocupaba todo el ancho con el
  nombre a la izquierda y «apagado» a unos 1900 px: ahora va en columnas de celdas compactas
  (icono, nombre, motivo y estado juntos), tantas como quepan, en «Ahora», en «Diagnóstico» y en
  las tarjetas de `/estaciones`. «Ahora» pone en fila el dibujo de la caja, su estado (pausa,
  depósito, control manual, luz, cultivo) y las salidas, y lleva «Pausar la caja», «Servicio»,
  el diario y «Cultivo» a un lateral en vez de dejarlos debajo con media pantalla vacía. Las
  teselas del sustrato van en la fila de humedad, CO₂ y temperatura, del mismo ancho, cuando
  caben (en «Diagnóstico», también el VPD y el punto de rocío si hay sitio). En `/estaciones`,
  las tarjetas de las cajas se reparten el ancho (hasta 72rem cada una) en vez de quedarse en
  unos 460 px. No cambia lo que se ve ni lo que se puede hacer; en el portátil las salidas pasan
  a dos columnas y lo demás sigue igual, y en el móvil no cambia nada.
- (web) **La contraseña de la caja se cambia o se quita desde «Configuración».** La estación
  tiene una sección «Contraseña de la caja» que dice si la caja tiene contraseña de
  actualización y si protege también los cambios. Con el firmware 0.30.0 (`cambiar_clave`) se
  cambia ahí (la actual, la nueva y repetirla; si la web ya la guarda, la actual se puede dejar
  vacía) y se quita tras confirmar lo que deja de funcionar: la actualización por WiFi y
  «Actualizar sola», la prueba de salidas, el modo manual y la protección de los cambios. Al
  cambiarla, la web guarda la nueva donde tenía la anterior, así que sigue actualizando la caja
  y probando sus salidas; al quitarla, olvida la guardada y apaga «Actualizar sola». Los
  errores de la caja salen en su campo (la actual no es, demasiados intentos, la nueva no
  vale). Con un firmware anterior explica que hace falta actualizarlo, y sin contraseña en la
  caja, cómo ponerla en el portal. La contraseña no se pinta en ninguna página ni sale en los
  registros. Funciona sin JavaScript, y «Preparar para entregar» enlaza a la sección.
- (web) **Las gráficas llenan el ancho en pantallas grandes.** A 2560 px cada gráfica se cortaba a
  1024 px e iban una por fila, con dos tercios de pantalla vacíos. Ahora `/graficas`, «Comparar
  cajas», el informe de un cultivo y las demás rejillas de gráficas ponen tres por fila a 2560 px
  y dos a 1920, y la que se queda sola en la última fila se estira en vez de dejar el hueco; en
  `/rendimiento`, las curvas de cosecha van junto a las cosechas en el tiempo. En el histórico de
  una caja, con cuatro gráficas ya no quedan tres y el VPD solo: van las cuatro en fila o de dos
  en dos. Una gráfica sola (una magnitud, la actividad del micelio de un cultivo, la señal wifi)
  llega hasta 1280 px en vez de 1024. Los rótulos siguen a 12 px a cualquier ancho, y leer una
  gráfica sigue marcando el instante en las demás y arrastrar, acercando. En portátil y móvil,
  una por fila como antes.
- (web) **En pantallas anchas la página usa todo el ancho.** A 2560 px (un monitor 4K con escala
  del 150 %) la columna de datos se cortaba a 1920 px y dejaba unos 370 px vacíos a la derecha en
  todas las páginas, con «Editar vista» en medio de la cabecera: ahora llega al borde (el tope de
  `--ancho-datos` pasa de 120rem a 160rem) y, en una ventana aún más ancha (3440, 3840 px), la
  columna va centrada en lo que deja la barra en vez de dejar el hueco a un lado. El texto corrido
  sigue sin pasar del ancho de lectura y la portada de promoción, sin barra, se queda como estaba.
  Las páginas que son una herramienta dejan el ancho de lectura y reparten lo suyo en columnas
  cuando caben: `/buscar` pone un grupo de resultados por columna, `/rapido` sus acciones en
  rejilla, el editor de reglas el «Cuando…» junto al «…haz esto», «Preparar para entregar» las
  comprobaciones a un lado y la ficha al otro, `/sistema/vistas` el alta junto a la lista y
  `/cultivos/etiquetas` la hoja junto a lo que se elige. En el móvil y hasta 1440 px, como antes.
- (web) **«Tareas»: «Mañana» a la vista, la fase una sola vez y sin fila para el «⋯».** En
  `/tareas`, en la estación y en el cultivo, cada pendiente lleva «Mañana» junto al «⋯», en la
  fila del título (posponer una semana, editar y borrar siguen en el menú). La línea de datos
  empieza por el cultivo o la caja, como en la portada, y no repite la fase que ya dice el
  detalle de una tarea de receta. A 390 px, `/tareas` de la demo mide unos 360 px menos.
- (web) **«Ahora» en el móvil: el dibujo de la caja se lee y las salidas van en una línea.** En
  estrecho, los rótulos del dibujo de la caja ya no encogen con él: miden 12 px de pantalla (antes,
  unos 9 a 390 px y 8 a 320), con la misma técnica que las gráficas (`--unidades-por-px`); el de
  la luz pasa a su derecha y «Depósito» bajo el vaso para no pisar a sus vecinos. Sus piezas
  quedaban a unos 30 px unas de otras (los tres atomizadores), sin sitio para 44 px de zona
  táctil cada una, así que en estrecho el dibujo deja de ser tocable y su pista dice «Toca una
  salida en la lista de abajo», que abre el mismo menú; en escritorio no cambia. La lista de
  salidas va en una línea por salida también en estrecho (icono, nombre con su menú, motivo
  recortado con «…» y estado): las ocho de una caja pasan de unos 830 px a unos 420 a 390 px; el
  detalle se sigue abriendo debajo, a lo ancho. El catálogo enseña los dos en un hueco de móvil.

## Firmware 0.30.0 — 2026-12-22

- (firmware 0.30.0) **La contraseña de actualización se cambia o se quita por la API, sin el
  portal.** `PUT /api/clave` (capacidad `cambiar_clave`) con la contraseña actual en
  `Authorization: Bearer` y `{"nueva": "..."}` la cambia (mismas reglas que el portal: de 8 a
  64 caracteres sin espacios ni tildes) y con `{"nueva": null}` la quita. La nueva vale desde
  la siguiente petición y, si el token de las escrituras estaba activado, pasa a ser el token.
  Quitarla desactiva la actualización por WiFi (`ota.habilitado: false`), apaga la protección
  de las escrituras (`auth: "ninguna"`) y deja sin prueba de salidas ni modo manual; lo que
  estuviera encendido a mano vuelve al control automático. **Quitada, no vuelve sola**: queda
  una marca en la NVS (`ota_quitada`) y un binario con `OTA_CLAVE` en `secrets.h` ya no la
  reinstala al arrancar; el portal puede volver a poner una, y ahora también quitar la de
  `secrets.h`. Sin contraseña en la estación la ruta responde `403` (ponerla sigue siendo
  cosa del portal), y tras 5 intentos seguidos con una contraseña mala, `429` durante 60 s.
  La contraseña no sale en ninguna respuesta ni por el puerto serie. El simulador lo imita
  (`--sin-cambiar-clave` para un firmware anterior).

## Web 0.28.0 — 2026-12-21

- (web) **La ráfaga y el reposo de la niebla se editan en «Ajustes de la instalación», no en las
  consignas.** Con un firmware con `rafagas_caja` (0.29.0), «Ráfaga de niebla» y «Reposo tras la
  ráfaga» salen una sola vez para la caja, junto al autoajuste de la ráfaga, con su ayuda (valen de
  día y de noche; con el autoajuste la ráfaga es el máximo), y se guardan con `PUT /api/ajustes`;
  el formulario de consignas ya no los enseña. Con un firmware anterior, todo como antes. Un reposo
  que no cabe en la pausa de seguridad sale en su campo, en un solo mensaje para el día y la
  noche, diciendo dónde se cambia la pausa; y una pausa que no pasa del reposo de la caja sale en
  la pausa, diciendo dónde se cambia el reposo. Los errores con los que la estación rechaza un
  cambio de consignas o de ajustes se ven ahora también en su campo mientras siga con lo que se
  envió. Trasladar un cultivo ya no se lleva la ráfaga y el reposo de la caja de origen, y las
  frases de «Ahora» citan los de los ajustes.
- (web) **Página «Perfiles» para crear, editar, duplicar y borrar los perfiles de consignas.**
  Nueva subsección de Cultivos, `/perfiles` (enlazada también desde el formulario de consignas
  de cada caja): los perfiles propios y los predefinidos con sus valores, su noche y en qué
  recetas y cultivos en curso se usa cada uno. «Nuevo perfil» crea uno desde cero, con
  descripción y variante de noche, sin pasar por una caja; un propio se edita por su id, también
  el nombre, sin crear otro; los predefinidos no se editan y se duplican como propios con
  «(copia)» en el nombre. Un perfil que usa una receta o un cultivo en curso no se deja borrar
  (tampoco desde la caja) y se dice quién lo usa. Al editar uno que un cultivo tiene en su fase
  actual, la página avisa de que su caja lo recibe en el siguiente cambio de fase o de día a
  noche. Los propios guardan descripción (migración 50, se aplica sola). La demo trae un perfil
  propio en la fase de reposo de su receta de oleadas.
- (web) **«Mantenimiento» dibuja cuánto falta, y el aviso del firmware solo sale cuando se va a
  actualizar.** Cada tarjeta lleva una barra del uso hasta su recordatorio (lejos, «pronto»
  desde el 80 % y «toca ya»), dice primero lo que falta («Faltan 481 h») y en pequeño el uso
  desde la última vez y el aviso; las vencidas van primero y después las más avanzadas. En
  «Firmware», el aviso ámbar de «Mientras se actualiza, la caja no regula» va junto al botón de
  la versión pendiente y dentro de «Subir un archivo de firmware a mano», no cuando no hay nada
  que actualizar. Componente nuevo `BarraProgreso`, en el catálogo.
- (web) **Las alertas se pintan con el tono de su gravedad y se titulan igual en todas partes.**
  En el centro de alertas, una alerta grave que sigue en pie lleva el borde rojo de peligro (antes,
  el ámbar), una de aviso el ámbar (antes, ninguno) y una pospuesta ninguno; el chip de gravedad
  sigue. El título se enseña con mayúscula inicial («Toca rellenar el depósito») en el centro de
  alertas, los avisos del panel, «Mantenimiento», «Qué toca ahora», «Lo último», `/actividad` y la
  vista de pared, con una sola función (`tituloAlerta`); lo guardado y lo que mandan los canales
  de aviso no cambian. «Registro › Alertas» de una caja sin alertas resueltas ya no es un título
  sin nada debajo: lo dice, cuenta las activas si las hay y enlaza al centro de alertas. En
  `/actividad`, el título de lo nuevo va en el color del texto, con una marca lateral, y no en el
  de los enlaces.
- (web) **En «Histórico», las alertas y notas del periodo se listan una vez, no bajo cada gráfica.**
  La misma línea «Alerta: toca rellenar el depósito, 21 dic, 13:00» salía cuatro veces; ahora va
  una sola, bajo las gráficas, con el título «Alertas y diario del periodo» y el aviso de las
  omitidas. Las líneas verticales y el texto alternativo de cada gráfica siguen igual. En
  «Marcas del periodo» de `/graficas` ya no sale «Alerta: Alerta: …» ni «Nota: Nota …».
- (web) **«Cambiar la composición» pliega las salidas que no se están tocando.** Cada salida va
  en un desplegable con su resumen («Luz · GPIO 16 · MOSFET · tira LED de 5 V», o «Atomizador A ·
  GPIO 25 · sin declarar» con su chip). Salen abiertas las que están sin declarar, con un error,
  con cambios sin aplicar o para quitar; las demás, plegadas, y «Deshacer cambios» las devuelve a
  como estaban. Un error del servidor en una salida plegada la abre y le da el foco. Las notas de
  cada pieza, salvo la primera, van tras «Cómo se conecta». Lo que se envía no cambia: también
  sin JavaScript, con las salidas plegadas.
- (web) **«Placa y composición», en acordeón en el móvil y con resumen en cada sección.** A 390 px
  la página medía unos 21 000 px; ahora cada sección es un panel con su valor junto al título
  («8 salidas · 2 encendidas», «SHT45 y SCD40 responden», «4 sin declarar», «38 cables», «el
  último, 11 dic 2026», «sin corrección», «9 de 10 salidas con potencia»), abiertas «Salidas» y
  «Sensores», sin preguntar más a la placa. Un enlace a `#correccion` o a otra ancla abre su
  panel, y los atajos «Más abajo:» ya no salen en el móvil. Cada ficha de salida enseña función,
  pin y estado, y lo demás tras «Más datos». En escritorio, igual que antes.
- (web) **En el móvil, la portada dice qué pide atención y qué está encendido.** El aviso de
  encima de las cajas ya no se corta en «caja1: t…»: dice entero lo primero que pide atención y
  después su caja («Depósito sin agua en caja4»), las dos cosas más graves, «y N más» y «Ver qué
  toca» al final. Y en cada tesela, donde las salidas eran iconos con el nombre escondido, una
  línea: lo parado por una salvaguarda o a mano primero, «Encendido: calentador, luz» y «1
  apagada». En escritorio no cambia nada.
- (web) **Las casillas no encogen y su «?» va junto a la etiqueta.** En «Configuración › Instalación»
  las casillas salían de tres tamaños según la ayuda que tuvieran al lado, y la «?» de
  «Autocalibración del sensor de CO₂» y de «Ajustar la ráfaga de niebla sola» quedaba sola bajo
  su etiqueta. Ahora la casilla mide siempre lo mismo (también en el móvil), etiqueta y «?» van en
  la misma línea con la ayuda debajo, y la «?» de «Altitud» (`Campo` con `trasEtiqueta`) también
  junto a su etiqueta. El catálogo enseña una casilla con ayuda larga y «?».
- (web) **Los avisos de mantenimiento de «Ahora» se apuntan en un toque y respetan lo pospuesto.**
  El aviso de un mantenimiento vencido dice «Toca rellenar el depósito» en negrita, el detalle
  debajo y lleva «Hecho hoy» (funciona sin JavaScript), «Crear tarea» y «Con nota o repuesto»;
  antes había que seguir «Apuntarlo» hasta la subpágina «Mantenimiento». Con su alerta pospuesta
  en el centro de alertas, ya no sale en ámbar: una línea dice hasta cuándo, la pestaña
  «Mantenimiento» va sin marca y la fila «Depósito» dice «Pospuesto hasta…»; vuelve al vencer.
- (web) **«En orden» solo cuando no hay nada pendiente.** Una caja sin alertas ni avisos pero con
  un mantenimiento vencido (sin posponer) ya no dice «✓ En orden» junto a «Alerta: toca rellenar
  el depósito»: el chip dice «En orden · 1 mantenimiento» y se abre con el motivo y su
  «Apuntarlo», en «Estaciones», la cabecera de la estación y la tesela del inicio. No sube de
  nivel (la tesela no se tiñe por un depósito por rellenar) y, con avisos o graves, el chip sigue
  como antes. En el móvil se pinta en corto («✓ 1 mant.») sin partir la fila del título.
- (web) **La app de Home Assistant para limpia.** Al pararla o actualizarla, el Supervisor ya no
  anota «did not handle SIGTERM … exit code 143»: la parada la hace el arranque, no Next, que
  salía siempre con 143. Corta los flujos de avisos de las páginas abiertas, espera a las
  peticiones en curso, cierra la base y sale con 0 en menos de un segundo (10 s como mucho, y
  también con 0, si algo no acaba).

## Firmware 0.29.0 — 2026-12-21

- (firmware 0.29.0) **La ráfaga y el reposo de la niebla pasan a ser ajustes de la caja, y de fábrica
  la niebla va por ráfagas.** `atomizadores_rafaga_s` (5–600 s, de fábrica 30) y
  `atomizadores_reposo_s` (0–600 s, de fábrica 90; con 0, niebla seguida) van en `/api/ajustes`,
  se guardan en la NVS y valen igual con las consignas de día y con las de noche; ya no están en
  `/api/consignas` ni en `ciclo.noche` (un `PUT` con ellos da `422` de campo desconocido). La
  capacidad nueva `rafagas_caja` sustituye a `rafagas`, que deja de anunciarse para que una web
  anterior no los mande en las consignas. Antes, de fábrica, la niebla era seguida y la caja se
  pasaba nebulizando: con el autoajuste (de fábrica activado) los 30 s son el tope de cada
  ráfaga y los 90 s dan tiempo a que la niebla llegue al SHT45. Al actualizar, una caja cuyas
  consignas de día tenían `reposo_s` mayor que 0 conserva su ráfaga y su reposo; una con la
  niebla seguida queda en 30 y 90; los de la noche se descartan. El reposo sigue siendo menor
  que la pausa de seguridad, ahora la de día y la de noche: `PUT /api/ajustes` lo rechaza en
  `atomizadores_reposo_s`, y `PUT /api/consignas` o el ciclo de noche, en
  `tiempos_maximos.pausa_s`; si la migración dejara un reposo que no cabe, se recorta a la pausa
  menor menos 1. El simulador de la web imita este firmware (`--sin-rafagas-caja`, el anterior);
  la web los ofrece desde la 0.28.0.

## Web 0.27.0 — 2026-12-21

- (web) **El contador de alertas de la barra lleva el tono de su gravedad, y «Sistema» cuenta lo
  mismo que la barra.** Rojo solo si alguna alerta pendiente es grave; con solo avisos (un
  recordatorio de mantenimiento), ámbar, como la insignia de cada caja. «Sistema» dice «Hay 1
  alerta activa y 1 pospuesta.» en vez de sumar las pospuestas.
- (web) **Las pestañas del móvil enseñan que hay más y traen la activa a la vista.** Cuando la fila
  de pestañas de una cabecera no cabe (siete en una estación a 390 px), el borde por el que sigue
  se desvanece y, si por ahí queda fuera una pestaña con marca, enseña la forma de la más grave
  (▲, ✕, ●). La pestaña de la página se centra al cargar y al pasar de una a otra, sin mover la
  página en vertical. Sin JavaScript, la fila se desplaza como antes.
- (web) **«Aplicar a la estación» igual en todos los formularios y siempre a la vista.** Las
  consignas, la luz, el aire y la bomba, los ajustes de la instalación, la polaridad y la
  composición terminan en la misma barra: el botón se desactiva sin cambios o con errores (sin
  JavaScript se envía igual), dice cuántos cambios hay sin aplicar y, mientras los haya, se
  queda pegada abajo, encima de la navegación del móvil y también en el panel derecho. Salir
  de la página con cambios a medias pide confirmación.
- (web) **«Ahora» de una estación dice cada problema una vez y avisa cuando los datos son
  viejos.** Con la caja sin responder, la tarjeta de «Ahora» y la de «Diagnóstico» llevan un
  aviso con la hora de sus medidas («Estas medidas son de las 08:12 (hace 3 h): la caja no
  responde.») y las cifras se atenúan: tinta secundaria, sin el color de su magnitud ni el
  anillo de fuera de consigna. Un problema que ya sale como aviso arriba (el depósito por
  rellenar, sin agua o con la bomba bloqueada) conserva en «Qué hacer con la caja» su icono,
  su texto y su enlace, pero sin el fondo tintado; la pausa y lo que está a mano, que solo
  salen ahí, siguen con su tono.
- (web) **@bardioc/ui 0.11.4.** Sin cambios a la vista (los tokens son idénticos). El catálogo
  «Bardioc en setops» y el README apuntan lo que se decide no usar de esa versión (`Tile`,
  `FacetedFilter`, el `details` de `StatusLabel`, `CopyButton`, `AlertDialog` y `Sonner`) y por qué.
- (web) **«Qué toca ahora» separa lo urgente de lo rutinario.** La cola de la portada va en
  grupos con su rótulo: «Urgente», «Las cajas», «Tareas vencidas» y «Para hoy» (los vacíos no
  salen, y con uno solo no hay rótulo). Lo grave lleva el fondo y el borde del peligro, no solo
  su marca. «Lo último» deja de competir: sin la raya de color a la izquierda y con el tipo
  («Alerta», «Incidencia») en el tono del texto secundario; `/actividad` no cambia.
- (web) **«Configuración» de una estación, sin ajustes escondidos.** «Instalación» ya no va
  plegada: en escritorio se ve abierta como las demás, con su entrada en el índice lateral, y
  en el móvil es un panel más del acordeón. Cada panel del acordeón lleva junto al título su
  valor actual («HR 90 % · CO₂ 800 ppm · 21 °C», «luz de 08:00 a 20:00», «2 plazas», «con
  calentador · flotador · sin sonda del sustrato», «avisa de todo»…), sacado de lo que la web
  ya sabe, sin preguntar más a la placa. En «Placa y composición › Sensores», el flotador del
  depósito o la sonda del sustrato sin configurar enlazan a «Activarlo en Instalación».

## Web 0.26.0 — 2026-12-20

- (web) **El buscador encuentra los ajustes.** La paleta (Ctrl+K) y `/buscar` tienen un grupo
  nuevo, «Ajustes», por encima de «Páginas»: cada sección de ajustes o acciones de cada estación
  por sus palabras clave («sonda», «sustrato», «calentador», «altitud» o «calibrar» dan
  «Instalación de caja1»; «calibrar», también la corrección del SHT45; «luz», «Luz, aire y
  bomba») y los grupos de Ajustes de «Sistema» («copia» da «Copia de seguridad»). Lleva al ancla
  de la sección, que llega abierta aunque vaya plegada, también en el móvil. Solo ofrece las
  secciones que la caja tiene («Token», solo donde lo pide o hay uno guardado), no busca en
  ningún valor de la estación y no pregunta nada a la placa.
- (web) **La portada destaca las cajas que piden atención.** La tesela de una caja con algo
  grave lleva el borde del peligro (variante nueva `peligro` de `Tarjeta`), la de una con
  avisos el del aviso y la de una que no responde va hundida, con el borde discontinuo; en
  esas, el estado general se lee al tamaño del texto. En el móvil, si en «Qué toca ahora» hay
  algo grave o un aviso que no es una tarea, un aviso encima de las cajas dice cuántas cosas
  piden atención y lleva a la cola. El catálogo enseña la tesela en cada nivel.
- (web) **«Preparar para entregar» una estación.** En Configuración › Zona de peligro, junto a
  «Quitar esta estación», lleva a `/estaciones/<id>/entregar` (funciona sin JavaScript): el
  repaso de la guía de traspaso comprobado en vivo contra la placa, con hecho o falta en cada
  paso y el botón que lo arregla. El firmware publicado en las **dos** particiones (primera
  pasada, esperar a que se confirme y segunda pasada con el mismo binario, que la web reconoce
  porque la placa vuelve en la otra partición: evento `firmware_web` con `resultado:
  "reinstalada"`), en servicio, todas las salidas en automático, los sensores sin fallos y la
  contraseña de actualización, que la web no lee ni cambia: dice si la caja tiene una, explica
  cómo cambiarla o quitarla en el portal y la persona la marca a mano (evento `entrega_clave`).
  Lleva la ficha de entrega para imprimir (nombre de red, MAC, firmware, composición, ajustes,
  consignas y el enlace a `docs/traspaso.md`) y termina con el CSV y «Quitar esta estación»,
  con el aviso de que la app de Home Assistant la vuelve a encontrar por mDNS si sigue enchufada.
- (firmware 0.28.0 y web) **Corrección de calibración de la sonda del sustrato.** Ajuste
  nuevo `correccion_sustrato_c` en `/api/ajustes` (de −10 a 10 °C, un decimal como mucho, 0
  de fábrica, guardado en la NVS) y capacidad `correccion_sustrato`: se suma a cada lectura
  válida de la DS18B20 antes de publicarla en `sensores.sustrato.temperatura_c`, y lo medido
  sin corregir va aparte en `sensores.sustrato.medido`. Hay DS18B20 no originales con un
  desfase fijo de varios grados (la de la Estación 1 medía 4,3 °C de menos que el SHT45). No
  cambia ninguna decisión de control: la sonda sigue solo informando. En la web, el campo
  «Corrección de la sonda del sustrato» en Configuración › Instalación, solo con la sonda
  marcada y un firmware que lo admita, con cómo calibrarla junto al SHT45 y lo que mide ahora
  sin corregir; el cambio queda como evento de la estación. El simulador lo imita
  (`--sesgo-sustrato`, `--sin-correccion-sustrato`). De paso, el firmware deja de rechazar
  correcciones como `4.3` o `9.7` (las del SHT45 también): ArduinoJson las guarda como
  `float` y la comprobación del decimal era demasiado estricta para ese error.

## Firmware 0.28.0 — 2026-12-20

- (firmware 0.28.0 y web) **Corrección de calibración de la sonda del sustrato.** Ajuste
  nuevo `correccion_sustrato_c` en `/api/ajustes` (de −10 a 10 °C, un decimal como mucho, 0
  de fábrica, guardado en la NVS) y capacidad `correccion_sustrato`: se suma a cada lectura
  válida de la DS18B20 antes de publicarla en `sensores.sustrato.temperatura_c`, y lo medido
  sin corregir va aparte en `sensores.sustrato.medido`. Hay DS18B20 no originales con un
  desfase fijo de varios grados (la de la Estación 1 medía 4,3 °C de menos que el SHT45). No
  cambia ninguna decisión de control: la sonda sigue solo informando. En la web, el campo
  «Corrección de la sonda del sustrato» en Configuración › Instalación, solo con la sonda
  marcada y un firmware que lo admita, con cómo calibrarla junto al SHT45 y lo que mide ahora
  sin corregir; el cambio queda como evento de la estación. El simulador lo imita
  (`--sesgo-sustrato`, `--sin-correccion-sustrato`). De paso, el firmware deja de rechazar
  correcciones como `4.3` o `9.7` (las del SHT45 también): ArduinoJson las guarda como
  `float` y la comprobación del decimal era demasiado estricta para ese error.

## Web 0.25.0 — 2026-12-16

- (web) **El tema, con iconos, y una sola densidad.** Al pie de la barra lateral (y en «Más», en
  el móvil), el tema se elige con tres botones de icono en una pastilla: sol (claro), luna
  (oscuro) y pantalla (el del sistema), cada uno con su nombre para el lector de pantalla y al
  pasar el ratón, y 44 px en pantallas táctiles; sigue funcionando sin JavaScript. Desaparece
  «Cómoda / Compacta»: la web es siempre como era la compacta (sus espacios e interlineados son
  ya los de base en `variables.css`), y una cookie `setops_densidad` que quedara ya no se lee.

## Web 0.24.1 — 2026-12-16

- (web) **La portada de la demo, con las instrucciones de instalación enteras.** «Cómo empezar»
  enseña ahí mismo los tres pasos de la caja (montarla, el firmware desde el navegador y la
  WiFi) y, en una tarjeta por forma, qué necesitas, qué consigues y cómo se instala: Docker con
  las órdenes de `instalar.sh` para copiar, Home Assistant con el enlace que añade el repositorio
  y los pasos de la tienda, y «Solo la caja», próximamente. Son las mismas piezas que la página
  «Cómo empezar» (`componentes/como-empezar.tsx`), así que las dos no pueden decir cosas
  distintas. En el móvil, lo de cada paso va a todo el ancho bajo su título.

## Web 0.24.0 — 2026-12-16

- (web) **«Cómo empezar», el recorrido entero en una página.** Nueva pestaña de Referencia
  (`/referencia/empezar`; `/empezar` lleva a ella), en la demo y en cada instalación: la caja
  (montarla con la guía, grabar el firmware con el instalador del navegador y ponerle la WiFi),
  dónde se ven y se manejan las cajas, en tres tarjetas con qué necesitas y qué consigues (en tu
  servidor con Docker, con las órdenes de `instalar.sh`; en Home Assistant como app, con el
  enlace para añadir el repositorio; y solo la caja, «Próximamente», con lo que ya hace sin la
  web y lo que falta) y lo de después (el alta de la estación, los primeros pasos y la puesta en
  marcha). La portada de la demo lo cuenta en corto en «Cómo empezar», que nombra también Home
  Assistant, y su leyenda «Instalar setops» lleva a la página. La guía de construcción, la ayuda
  y la app de Home Assistant remiten a ella, y el glosario explica «Estación y caja».
- (web) **`instalar.sh` pregunta si quieres las cajas en Home Assistant por MQTT.** Con la
  dirección, el usuario y la contraseña del broker (sin eco, como la de la web), las deja en el
  `.env` y la instalación de referencia se las pasa a la web: sirve con Home Assistant Container
  o Core, o en otro equipo. `.env.ejemplo` explica las `SETOPS_MQTT_*`, y `--si` las toma del
  entorno.

## Web 0.23.0 — 2026-12-16

- (web) **Más componentes de @bardioc/ui por debajo de los de la web.** Con la misma API en
  español y el mismo HTML, que sigue funcionando sin JavaScript: la tabla de datos (`Tabla`,
  `TablaDatos`) es su `Table` y su paginación su `Pagination` (con el enlace de la web, que no
  recarga la página); los campos con unidad son su `InputGroup`, con la unidad **dentro del borde
  del campo**, como en Home Assistant, y leída con él (`aria-describedby`), también en los que se
  escribían a mano (`ConUnidad`: la compra de una tarea, la lista sugerida del inventario, «cada 7
  días»); las listas de datos de un cultivo, una regla, un insumo, la integración MQTT y una placa
  son `ListaDatos` y `Dato`, sobre su `DescriptionList`; las teclas, `Tecla`, sobre su `Kbd` (con
  fondo hundido); y el estado vacío, sobre el `Empty` de shadcn, sin meter ningún título. Las
  páginas de la tabla tienen ahora el aspecto de botones fantasma y el tamaño elegido, su borde.
- (web) **Selectores, conmutadores y estados, también sobre @bardioc/ui.** Las opciones de los
  selectores (periodo, tipo, vista, zoom…) son botones de Bardioc en su `ButtonGroup`, siguen
  siendo enlaces y el lector sigue contando cuántas hay; los conmutadores (tema, densidad,
  atajos, el modo a mano de una salida…) van en el mismo grupo, y el pulsado que se envía enseña
  su `Spinner` girando. El estado de una caja, el de cada salida en su fila y la conexión en la
  pared son su `StatusLabel`, con la forma de siempre (✓ ▲ ✕ ‖ ○ ● ◆) en el color de su tono y
  sin fondo; el punto que late en «conectada» es su `StatusDot`. El esqueleto de la página que
  llega es su `Skeleton`, quieto como antes. En el catálogo, cada sección dice qué componente de
  Bardioc lleva debajo, y una nueva, «Bardioc en setops», tiene la tabla entera y lo que se
  queda nativo con su porqué. Un test nuevo (`tests/a-mano.test.ts`) no deja escribir a mano
  tablas, teclas, listas de datos ni estados vacíos fuera de su componente.
- (web) **El «Histórico» de una caja, más corto en el móvil.** La actividad de las salidas (una
  tarjeta por salida) va plegada en pantallas estrechas, con «Actividad» como título; con sitio
  se ve abierta como siempre, y un enlace a `#actividad` la abre. A 390 px la página baja de
  7,1 a 4,3 pantallas en la demo y sale de `SIN_TOPE_DE_ALTO` (`tests/e2e/paginas.ts`).
- (web) **La línea de vida de un cultivo se toca con el dedo en el móvil.** En «Rendimiento y
  clima», a 390 px, cada foto, cosecha, nota, tarea, fase y caja mide al menos 44 × 44 px sin
  pisarse: un renglón de 44 px por día, columnas de 44 px para las marcas y las fases y las
  cajas en días enteros. El dibujo se desplaza dentro de su caja con los nombres de las bandas
  y las fechas fijos. La página vuelve a medirse en `tests/e2e/movil.e2e.ts`.

## Web 0.22.1 — 2026-12-16

- (web) **La app de Home Assistant no pide la contraseña de setops dentro de Home Assistant.**
  Con una contraseña puesta (para entrar sin Home Assistant, por el puerto directo), el panel
  la pedía también a quien ya había entrado en Home Assistant. Ahora la app da la sesión de
  setops a todo lo que llega por ingress; el puerto directo la sigue pidiendo.
- (web) **En la demo, el aviso «En la demo no se puede modificar nada» sale encima de los
  modales.** Al enviar un formulario de un modal (el «Anotar» en un toque del panel), el aviso
  se pinta dentro del modal como `popover`: se lee entero a 390 y a 1280 px y su `aria-live`
  no queda en la parte inerte. Lo comprueba un e2e nuevo en `tests/e2e/demo.e2e.ts`.

## Web 0.22.0 — 2026-12-16

- (web) **Las cajas y los cultivos, entidades de Home Assistant por MQTT.** Con
  `SETOPS_MQTT_URL` (y `SETOPS_MQTT_USUARIO`, `SETOPS_MQTT_CLAVE`, `SETOPS_MQTT_PREFIJO`) la web
  publica por MQTT discovery las mismas entidades que el paquete `rest` de
  `/sistema/integraciones`, con los mismos `unique_id` y `entity_id` (un panel hecho con el
  paquete sigue valiendo): un dispositivo por caja y uno general «SetOps», con el JSON de
  `/api/v1` como estado y disponibilidad con LWT. Lo publica el proceso que sondea, tras cada
  vuelta del recolector; al quitar una caja borra lo suyo. En la app de Home Assistant se
  configura solo con el add-on Mosquitto (opción `mqtt`). `/sistema/integraciones` dice si está
  conectado y cuántas entidades publica. El paquete `rest` queda para quien no tenga MQTT.
- (web) **La app de Home Assistant se abre también sin Home Assistant.** Opción `puerto_web`
  (cerrada por defecto): la misma web en `http://<ip>:<puerto>`, para la LAN o detrás de un
  proxy inverso con dominio propio, sin el filtro de IP del Supervisor y sin pasar las cabeceras
  de Home Assistant. Sin contraseña de setops arranca, pero lo avisa en el registro.
- (web) **Pasar una instalación de Docker a la app de Home Assistant.** Una base dejada en
  `/share/setops/importar.db` se pone en lugar de la de la app al arrancar; la anterior queda
  como `setops.db.antes-<fecha>` y el archivo pasa a `importar.db.importada-<fecha>`. Si no es
  una base SQLite, o se copió con la web en marcha, no toca nada y lo dice.
- (web) **Una foto de la demo de verdad grande.** La de «Primeras setas» del cultivo en curso
  se siembra a 1600 × 1200 y sin miniatura del navegador, así que sus `?tam=media` y
  `?tam=miniatura` los genera el servidor con sharp en JPEG: desde fuera se ve si sharp carga
  en la imagen Docker.
- (web) **La demo arranca ya con la alerta activa del depósito de caja1.** La siembra la deja
  puesta, como la daría el motor en su primera vuelta, en vez de esperar a que el recolector
  la cree unos segundos después de arrancar. Así `npm run test:visual` filtrado (`-t inicio`)
  y la batería entera ven lo mismo y comparten referencias.
- (web) **La API cuenta aparte las alertas pospuestas.** `GET /api/v1/estaciones` añade
  `resumen.alertas_pospuestas`; `GET /api/v1/alertas` y `GET /api/v1/resumen`, `pospuestas` en
  su resumen de alertas; y `/api/v1/metricas`, `setops_alertas_pospuestas`. Las pospuestas
  siguen contando como activas donde contaban: un panel que quiera el número de la insignia
  de la web las resta.
- (web) **En el móvil, la hoja del «⋯» de la cabecera sale justo debajo del «⋯».** Antes, con
  la página arriba del todo (la barra de la marca, y en la demo su leyenda, bajan la cabecera),
  la hoja de acciones tapaba el propio «⋯» y no se podía cerrar con él. Lo comprueba un e2e
  nuevo con los perfiles «iPhone 13» e «iPad (gen 7)» de Playwright, con WebKit si arranca
  (`tests/e2e/dispositivos.e2e.ts`): el «⋯», las secciones plegadas y sus anclas.
- (web) **«Deshacer» al marcar una tarea hecha.** Sale el aviso temporal «Hecha: «…».» con
  «Deshacer», en `/tareas`, en el panel, en su cultivo o su caja y en la acción rápida: la
  reabre y, si se repite, quita la siguiente que se acaba de crear, salvo que alguien la haya
  cambiado (entonces la reabre sin quitarla y lo dice). La de un aviso de mantenimiento sale
  sin «Deshacer»: reabrirla no quitaría el mantenimiento apuntado.
- (web) **El «?» de las explicaciones en el móvil, y la densidad compacta sin zonas táctiles
  de menos de 44 px.** Tocar fuera del «?» y de su texto cierra la explicación, como la de un
  término. Con las explicaciones plegadas, la del Histórico de una caja sale bajo su título,
  junto al «?», y no al final de la página. Con la densidad compacta, los desplegables y el
  «⋯» de las tareas y anotaciones vuelven a medir 44 px de alto en el móvil. Lo comprueba un
  e2e nuevo a 390 px y táctil (`tests/e2e/explicaciones-movil.e2e.ts`).

## Firmware 0.27.1 — 2026-12-16

- (firmware 0.27.1) **El portal pide la contraseña de `secrets.h` antes de guardar otra que la
  sustituya.** Sin ninguna en la placa y con `OTA_CLAVE` en `secrets.h`, cambiar la contraseña
  de actualización, la casilla del token o la polaridad de una salida desde el portal pide
  escribir la actual, como con una guardada. Antes se podía guardar otra sin saberla y, como
  la de la placa manda, subir cualquier firmware.

## Web 0.21.0 — 2026-12-14

- (web) **«Placa y composición» y «Configuración» de una caja ya no se desplazan de lado.** En
  pantallas anchas, los campos con unidad (consumo de las salidas, variante de noche) pedían
  más ancho que su columna.
- (web) **El ventilador de la caja mete aire a través del HEPA (sobrepresión); no lo extrae.**
  La guía de construcción, el plano de perforado y la documentación ponen el filtro en la
  entrada y una salida pasiva en la pared de enfrente, y la web deja de llamar «de extracción»
  al ventilador: ahora es «de renovación», y la función se muestra como «Renovación de aire
  (ventilador)». En la API sigue siendo `extraccion`.
- (web) **La web se ve como Home Assistant.** Para que la web y la app de Home Assistant sean
  la misma cosa, toma el tema por defecto de su panel: fondo gris claro (negro en oscuro),
  tarjetas blancas de 12 px de radio, su azul como color de acción (un poco más oscuro en claro
  para pasar AA), sus verde, ámbar, rojo y azul de estado, la letra Roboto (sale IBM Plex Sans;
  IBM Plex Mono se queda para el código) con sus pasos de 12, 14, 16, 24 y 28 px, títulos de
  página más contenidos, botones e insignias en pastilla y la entrada activa de la barra con
  el fondo tintado, como la suya. El icono de la seta no cambia. Los colores siguen saliendo
  de `src/lib/paleta.ts`, con el contraste AA comprobado en los dos temas.
- (web) **@bardioc/ui como galería de componentes.** `Boton` y `BotonEnlace` son su `Button`,
  `Chip` su `Badge` y los campos de texto de `Campo` su `Input` y su `Textarea`, con la misma
  API en español y el mismo HTML de siempre, que sigue funcionando sin JavaScript. Su CSS va ya
  compilado (sin Tailwind en la web), con sus capas intercaladas con las nuestras y sus tokens
  atados a los de la web (`estilos/bardioc.css`), así que siguen el tema claro, el oscuro y «más
  contraste». Se quedan nativos, a propósito, el `<select>`, las casillas y los radios (los suyos
  necesitan JavaScript), los plegables, el modal de confirmación, `Aviso` y `Tarjeta`. Detalle
  en `web/README.md`, «Componentes de Bardioc». La imagen lleva los avisos de licencia de sus
  dependencias.
- (web) **setops como app de Home Assistant.** El repositorio es además un repositorio de apps
  de Home Assistant (`repository.yaml` y `home-assistant/setops/`): en HA OS o Supervised se
  añade `https://github.com/devenirmovimiento/setops` en **Ajustes › Apps › Repositorios**, se
  instala **setops** y la web sale en la barra lateral (ingress), con sus opciones de zona
  horaria, días de lecturas por minuto, descubrimiento mDNS, contraseña propia, copias en
  `/share` y otras variables. Usa la imagen nueva `ghcr.io/devenirmovimiento/setops-ha`, para
  amd64 y aarch64, publicada con la web y con su mismo número. Detalle en
  [docs/home-assistant.md](docs/home-assistant.md).
- (web) **La web funciona bajo una ruta base.** Compilada con `SETOPS_RUTA_BASE` (como
  `/setops`), todas sus direcciones van debajo: también los `<a>`, formularios, imágenes,
  descargas CSV, `fetch`, el flujo de avisos, el manifiesto y las letras, que ahora Next sirve
  desde `/_next/static/`. `tests/ruta-base.test.ts` falla si se vuelve a escribir una
  dirección sin `conRutaBase()` donde Next no la pone solo. Sin esa variable, nada cambia.
- (web) **La imagen se construye para arm64 sin emular.** La compilación corre en la
  arquitectura de la máquina y la imagen final solo copia (con el sharp de su arquitectura),
  así que `scripts/publicar.sh` publica `setops-web` y `setops-ha` para amd64 y arm64 sin QEMU.
  El usuario de la imagen sigue siendo `setops` (uid 100, gid 101).

## Web 0.20.0 — 2026-12-14

Recoge también las 0.13.0 a 0.17.0, que tienen sección propia más abajo pero no llegaron a
publicarse, y las 0.18.0 y 0.19.0, que solo existieron en `main`.

- (web) **Con la capacidad `ciclo`, el horario del ciclo día y noche lo lleva la placa.** La
  web deja de mandar `PUT /api/consignas` en cada tramo: mantiene en la placa las consignas de
  día y el ciclo del perfil, y lo apaga cuando el ciclo se para o el perfil pierde su noche,
  dejando la caja con las consignas que tenía. Los cambios de fase, los cambios a mano (que se
  respetan hasta el siguiente tramo) y «Volver al ciclo ya» funcionan igual; lo que se lee y
  se cambia como consignas de la caja son las del tramo en vigor. El panel dice quién lleva el
  horario. Con un firmware anterior, todo sigue como estaba. El simulador lleva el grupo y
  tiene `--sin-ciclo` para imitar un firmware anterior.
- (web) **La demo y el simulador, con ids de salida que acepta la placa.** El ventilador
  interior de la caja ampliada pasa de `ventilador_interior` (19 letras) a `ventilador_int`,
  dentro de las 16 que admite la composición: ya sale en su sitio en «Placa y composición»,
  con su conmutador, y su consumo cuenta en la actividad del Histórico. El simulador rechaza
  un `--salida-extra` con un id que la placa no aceptaría, y el explorador de gráficas vuelve
  a admitir solo ids de 16 letras como mucho.
- (web) **Fuera el código muerto, y un test que no lo deje volver.** Sin cambio visible. Se
  borran las exportaciones que no usaba nadie (`olvidarConsumoDeReceta`, `hayCultivosEnCurso`,
  `valorHora`, `materialesTexto`, `aplicaMascara`, `salidasAnadidas`, `sensoresDe`,
  `composicionDe` y `composicionDeEstacion`, `mismosValores`, `piezasDeValores`, `esRolPieza`,
  `ELEMENTOS_SENSOR`, `esTipoCalendario`, `MOTIVOS_DESCARTE`, `leerMiniatura` y la reexportación
  de `EJEMPLOS_TAREA` en `tareas.ts`) y la tarjeta de la antigua lista `/placas`
  (`TarjetaPlaca`, viva solo por su test), con `resumenSensores` y `resumenSalidas`, que solo
  usaba ella. `tests/exportaciones-sin-uso.test.ts`
  recorre las exportaciones de `src/lib` y `src/app` y falla, diciendo archivo, línea y
  nombre, con la que no usa nadie: ni otro archivo de la web ni el suyo. Al quitar una
  estación, el recolector olvida también su pausa por actualización, su registro de
  arranques, sus fallos de lectura del registro y su último intento de poner la hora.
- (firmware, web) **Diagnóstico de la placa: caídas de la WiFi, fallos por tipo y recuperaciones
  del bus (firmware 0.26.0).** Ante un hueco en el histórico no se sabía si la placa había
  perdido la WiFi o se había colgado. `GET /api/placa` cuenta ahora, desde el arranque y en RAM,
  las caídas de la WiFi (`red.caidas`), lo que duró la última (`red.ultima_caida_s`), el tiempo
  total sin red (`red.sin_red_s`) y las veces que el portal se abrió solo por falta de red
  (`red.portales_sin_red`); los fallos de cada sensor repartidos por código
  (`sensores.<id>.fallos_por_tipo`: sin respuesta, CRC, fuera de rango y saturado, sin quitar el
  total) y las veces que se ha liberado el bus I²C (`i2c.recuperaciones`). Son campos opcionales
  con la capacidad nueva `diagnostico_red`; solo informan y no tocan el lazo de control. La web
  los enseña en «Diagnóstico» de la estación («Chip, red y diagnóstico»), con qué revisar según
  el tipo de fallo (sin respuesta: cable suelto o alimentación; CRC: ruido o cable largo); con
  un firmware anterior la página queda como estaba. El simulador los cuenta igual (escenario
  `wifi-inestable`) e imita un firmware anterior con `--sin-diagnostico-red`.
- (web) **Rendimiento: coste por kilo y cerrados por contaminación.** «Por grupos» de
  `/rendimiento` compara además el coste por kilo medio de los cerrados con coste y cosechas
  pesadas (solo insumos, con la misma cuenta que el informe del cultivo, leídos de una vez
  para todos) y el porcentaje de cerrados con el motivo «contaminado», en la tabla y en las
  barras, con «poco para comparar» por debajo de tres cultivos. La tabla de cada cultivo
  lleva su coste de insumos por kilo y el motivo del cierre, y `rendimiento.csv` añade al
  final `coste_insumos_por_kg` y `cierre_motivo`. La ayuda ya no promete ver si «se
  contaminan más» con «Con incidencias».
- (web) **Comparar cultivos: las oleadas y el coste, lado a lado.** La tabla de comparar
  (`/cultivos/todos?ids=…`) tiene ahora una fila por oleada con sus gramos y el día de cultivo
  de su primera cosecha, los días entre oleadas, el coste (insumos más la energía estimada si
  hay precio del kWh) y el coste por kilo; debajo, barras de lo cosechado agrupadas por
  oleada, una por cultivo, con su dibujo estrecho en el móvil y su tabla. El resumen y el
  informe del cultivo dicen también el coste total y por kilo, con la misma cuenta que la
  comparación: sin cosechas pesadas o sin precios, «sin dato» y no un cero; con algún gasto
  sin precio, «(incompleto)». `cultivos.csv` lleva al final `coste_insumos`, `coste_energia`,
  `coste_total`, `coste_incompleto` y `coste_por_kg`.
- (web) **«Placa y composición» con la placa sin responder: la última composición vista.** Tras
  reiniciar la web con la estación caída, «Salidas» solo enseñaba las cuatro de siempre, sin
  pines: la ficha de la placa vive en memoria y la composición se lee en vivo. Ahora las tablas
  de «Salidas» y «Sensores» salen de lo último que la web vio de su composición (ya guardado en
  la base): las de siempre y las añadidas con su función, conmutador, polaridad, pines y si están
  montadas, con el aviso «La placa no responde: esto es lo último que la web vio, el …», sin
  estado ni motivos. Cuando vuelve, la tabla es la de siempre; una estación que nunca se vio
  sigue diciendo que no hay datos. Sin migración.
- (web) **Añadir fotos a una anotación ya hecha.** «Editar» de una anotación del diario (también
  de un cambio de fase) enseña el campo de fotos y dice cuántas caben todavía: quien apunta la
  cosecha y hace la foto después ya no tiene que crear otra anotación. Las fotos se reducen y
  llevan su miniatura como al anotar, y sin JavaScript también se pueden añadir. Pasar de cuatro
  da un error que dice cuántas caben y no se guarda nada, ni el texto; lo escrito sigue en el
  formulario. Las que ya tenía se siguen borrando una a una.
- (web) **Callar una regla de alerta en una sola caja.** Hasta ahora una regla solo se apagaba
  para todas las cajas, con `SETOPS_ALERTA_*=no` y reiniciando. En el centro de alertas, cada
  alerta que no es grave lleva «No avisar más de esto en caja1», con confirmación: la alerta
  se resuelve sola en la vuelta siguiente y no vuelve a saltar en esa caja; en las demás sigue
  igual. Se callan las de humedad, temperatura y CO₂ fuera de consigna, tiempo máximo,
  reinicios repetidos, sensor congelado, sensores que discrepan, CO₂ que no baja, WiFi débil,
  sustrato caliente, atomizadores forzados y sin hora; nunca las de sin conexión, fallo de
  sensor, bomba bloqueada, reinicio por perro guardián o caída de tensión, ni las de
  mantenimiento. En «Configuración» de la estación, «Alertas de esta caja» enseña lo callado,
  desde cuándo y «Volver a avisar», que la devuelve con la espera empezando de cero, y
  «Diagnóstico» dice de qué no avisa la caja. Migración 49 (tabla `alertas_calladas`), que se
  aplica sola. La API de lectura y las métricas no cambian.
- (web) **El resumen de cada mañana, completo.** El resumen diario por ntfy, el webhook o
  Telegram solo traía las tareas vencidas y las de hoy, y no salía sin ninguna. Ahora es el
  «Resumen de la mañana» (`/sistema`, «Alertas», la misma hora de antes): además de las
  tareas, los cambios de fase de los próximos días, las cajas que han estado fuera de consigna
  («caja2 estuvo fría 3 h esta noche»), los depósitos agotados o para dos días o menos y las
  oleadas que ya pueden llegar o se retrasan, cada sección solo si tiene algo; las alertas
  activas solo se cuentan. El título lo resume («2 tareas, caja2 fría 3 h, depósito de caja1
  para 1 día») y sale si hay cualquiera de esas cosas; un día sin nada, no. En el webhook sigue
  siendo `tipo: "tareas"` con el mismo objeto `tareas`, y lleva además `resumen` con las
  cuentas.
- (web) **Ninguna página se queda fuera de la auditoría de accesibilidad ni de la medida en el
  móvil.** Las dos listas de páginas se escribían a mano y se habían quedado cortas; ahora viven
  en `tests/e2e/paginas.ts` y `npm test` falla si un `page.tsx` no está en ellas ni excluido con
  su motivo. Con las páginas que faltaban medidas a 390 px, pasan a tener 44 px de zona táctil en
  el móvil los resultados de «Buscar», el nombre en el tablero de fases, las etiquetas del
  diario, «Comparar» en las fotos y en la tabla de cultivos, los enlaces del esquema de la placa
  y del armado, «Cancelar» al quitar una caja, «Ver el informe de la última semana», la casilla
  «Usarla en este navegador» de las vistas y los índices de la guía de construcción y del
  catálogo.
- (web) **El diario de un cultivo, por páginas.** La pestaña Diario pintaba todas las
  anotaciones, cada una con su menú, sus fotos y su formulario. Ahora enseña las 50 más
  recientes y un enlace «Ver anteriores» a las siguientes, que funciona sin JavaScript y
  conserva la búsqueda o el filtro que haya. Los enlaces a una anotación concreta (desde
  /buscar, el diario de todos los cultivos, la galería, la línea de vida o el calendario) llevan
  `?anotacion=<id>` y abren la página que la contiene, por antigua que sea; un marcador antiguo
  con solo `#anotacion-<id>` se recarga pidiéndola. Las demás subpáginas del cultivo ya no leen
  todo el diario ni sus fotos: «Cómo va» lee las tres últimas, «Ajustes» las cuenta y
  «Rendimiento» las lee solo para el clima. El informe, el CSV y el rendimiento dan lo mismo.
- (web) **Las pruebas que dependen del entorno lo dicen.** Sin Chromium, `npm run test:e2e` y
  `npm run test:visual` ya no salen en verde en silencio: al final dicen cuántos archivos han
  saltado sus pruebas con navegador y por qué, y con `SETOPS_E2E_NAVEGADOR=obligatorio` fallan con
  el motivo y cómo instalarlo. `npm test` corre siempre en la zona `Europe/Madrid`, así que da lo
  mismo en cualquier máquina.
- (web) **Las copias de seguridad avisan cuando fallan o se atrasan, y se descargan desde
  «Sistema».** Una copia automática que fallaba (carpeta sin permisos, disco lleno) solo dejaba
  un suceso y una línea en «Sistema». Ahora el primer fallo de cada racha y la vuelta a
  funcionar llegan por ntfy, el webhook o Telegram (tipo nuevo `copia`), sin repetirse cada
  minuto ni tras un reinicio; el inicio lo dice en «Qué toca ahora» (grave si el último intento
  falló, aviso si la última copia tiene más de dos días), sin contar en ninguna caja, y el
  resultado del último intento se guarda en la base, así que «Sistema» lo enseña aunque lo pinte
  otro proceso. «Sistema» lista las copias de la carpeta con su fecha y su tamaño, y cada una se
  descarga con sesión (`GET /api/copia/<nombre>`, solo nombres de copia; en la demo, no). De
  paso, `GET /api/salud` sin sesión ya no lleva el texto de los errores, que podía traer rutas
  del servidor: solo `ok: false`.
- (web) **Cada página y cada refresco cuestan menos.** La barra lateral ya no carga todos los
  cultivos con sus totales de cosecha para enseñar los que están en curso, el contador de
  novedades de «Actividad» usa índices en vez de recorrer las alertas y el diario (migración
  48, se aplica sola al arrancar), y el «Histórico» de una caja no vuelve a calcular cada 5 s
  sus marcas, el tiempo en consigna ni las salidas con actividad: lo hace una vez por cubo del
  periodo o en cuanto se anota algo o salta una alerta. La pasada diaria del histórico termina
  con un `PRAGMA optimize`. No cambia nada a la vista.
- (web) **El informe semanal, el resumen diario y los avisos de las reglas no se pierden por
  un fallo pasajero.** Si un canal (ntfy, el webhook o Telegram) seguía caído tras los tres
  intentos del momento, el informe o el resumen se daban por perdidos. Ahora lo que no ha salido
  se reintenta en las vueltas siguientes, solo por ese canal, cada vez más espaciado: el informe
  hasta el miércoles a las 08:00 y el resumen hasta el final del día. Si el plazo se acaba,
  queda en la actividad un «Envío abandonado» que dice qué no se entregó y por qué canal. El
  aviso de una regla se prueba ahora tres veces por canal (antes, una) y, si la web se para
  mientras sale, su disparo deja de quedarse en «Enviándose…» para siempre: se cierra como
  fallido. Sin migración; nada se manda dos veces aunque haya dos procesos de la web.
- (web) **Pasar de subsección deslizando el dedo.** En un móvil o una tablet, deslizar hacia la
  izquierda lleva a la subsección siguiente de la sección (de «En curso» a «Todos» en Cultivos,
  de «Ahora» a la siguiente en una estación…) y hacia la derecha a la anterior, como ← y → con
  el teclado. Desplazar la página, tocar, ampliar con dos dedos y el gesto de volver desde el
  borde siguen como siempre, y no cambia de página si el dedo empieza en algo que ya se mueve de
  lado: una tabla ancha, la fila de pestañas, una gráfica que se lee con el dedo, la galería o lo
  que se arrastra.
- (web) **Los formularios no pierden lo escrito cuando el servidor rechaza algo.** Hasta ahora, un
  peso mal escrito al anotar una cosecha se llevaba por delante el comentario, la fecha y las fotos
  elegidas, y lo mismo pasaba al dar de alta un cultivo, una tarea o un insumo, al guardar o probar
  una regla y en el resto de formularios: el navegador los vaciaba al llegar la respuesta, fuera
  buena o mala. Ahora, con un error, todo se queda como estaba y el mensaje sale a la vista; tras
  un envío correcto el formulario se vacía como siempre. «Probar con los últimos 7 días» de una
  regla tampoco borra ya lo que se lleva escrito. Sin JavaScript se envía igual que antes. De
  paso, posponer una tarea con unos días que no valen y duplicar una receta que ya no existe
  enseñan un aviso de error en vez de no hacer nada.
- (web) **La salud de los canales de aviso, a la vista en «Sistema».** Si ntfy, el webhook o
  Telegram dejaban de entregar, solo lo decía el registro del servidor. Ahora el apartado
  «Alertas e informe» dice de cada canal si entrega bien (y cuándo fue el último envío), si aún
  no ha enviado nada o, con un aviso, desde cuándo falla y por qué. El centro de actividad apunta
  (tipo «Canal de aviso») el primer fallo de cada racha, la vuelta a entregar y cada aviso que se
  abandona a las 24 h. Solo el nombre del canal y el motivo: nunca su dirección ni su token. Si
  el proceso que pinta la página no es el que envía, lo dice.
- (web) **Reordenar la barra también con el dedo.** El arrastre de la barra lateral no funciona
  en las pantallas táctiles: ahora «Ordenar», al pie de la barra (en el móvil, tras «Más»), pone
  a cada entrada y a cada grupo sus botones «Subir» y «Bajar», de 44 px. Se guarda en el mismo
  orden de este dispositivo que el arrastre, y «Restablecer el orden» sigue volviendo al de
  fábrica. El ratón y el teclado (Alt+Mayús+↑/↓) siguen igual.
- (web) **Exportar e importar recetas como archivo JSON.** Cada receta de `/recetas` lleva
  «Descargar» (`GET /recetas/<id>/receta.json`, con sesión): nombre, descripción, especie, fases
  con sus tareas y el nombre de su perfil, transiciones y el consumo habitual de insumos por nombre
  y unidad. «Importar una receta», en la cabecera, sube ese archivo y lo guarda como receta propia
  (si el nombre ya existe, como «… (copia)»), con la misma validación que una escrita a mano. Un
  archivo roto, de otra versión del formato o de más de 64 KB da un error claro y no guarda nada;
  solo se leen los campos conocidos. Los perfiles propios se buscan por nombre, y los insumos que no
  están en el inventario quedan sin enlazar y se dice cuáles.
- (web) **Una serie por salida añadida en el explorador de gráficas.** En `/graficas`, las salidas
  añadidas de las cajas que se ven (el atomizador C, la luz…) se eligen como las cuatro de siempre,
  en los ajustes rápidos y en «Configurar»: su actividad sale en % del tiempo encendida, de 0 a 100
  y sin consigna, y es una columna más del CSV (`salida_<id>_pct`). En la dirección van como
  `m=salida:<id>`; la de una caja que no se ve se ignora, y una caja sin esa salida deja su línea
  (y su columna) vacía. Los enlaces de antes abren lo mismo.
- (web) **Las salidas, en el mismo orden en la tabla de actividad.** En «Histórico», los informes y
  el explorador, las salidas añadidas salen por función como en «Ahora» y el inicio: el atomizador C
  junto a A y B, y no detrás del calentador. El CSV no cambia.
- (web) **Las alertas pendientes, en el título de la pestaña.** Con sesión (o en una web sin
  contraseña) y alertas pendientes, la pestaña pasa a «(2) Cultivos · setops»: se ve con la web en
  segundo plano. Cuenta lo mismo que el contador de la barra, se pone al día con el refresco en
  vivo, y no sale en `/entrar`, en la vista de pared ni en la portada de la demo.
- (web) **Los pasos de la guía de construcción, a la vista al llegar desde el índice.** En
  `/referencia/construir` el título del paso al que lleva el índice quedaba escondido bajo la
  cabecera pegada de «Referencia»; lo mismo pasaba con la tarea, la anotación o la tarjeta a la que
  lleva un resultado de la búsqueda. Ahora se quedan justo debajo de la cabecera.
- (web) **La demo enseña el centro de alertas completo.** `npm run sembrar` y el modo demo dejan en
  caja2 dos alertas resueltas (el corte de WiFi y el fallo pasajero del SCD40, del registro de
  eventos) y la de rellenar su depósito pospuesta hasta mañana, así que `/actividad/alertas` sale
  con activas, pospuestas y resueltas. `/actividad/alertas` entra en las capturas de
  `npm run test:visual`.
- (web) **El panel derecho sale animado aunque la página tarde.** Al cerrarlo («Cerrar», el velo o
  Escape) el panel se va por la derecha y el velo se apaga antes de navegar, en vez de con una
  transición de vista que se perdía cuando la página sin panel tardaba más de unos 150 ms (en el
  catálogo de componentes, por ejemplo). Lo comprueba `tests/e2e/movimiento.e2e.ts` en el
  catálogo entero.
- (web) **«Cambiar consignas» más corto en el móvil.** En el móvil y en el panel derecho cada
  consigna va en una fila: la etiqueta con su rango debajo a la izquierda y la cifra con su unidad
  a la derecha; la explicación larga de la ráfaga y el reposo sigue debajo, a todo el ancho.
  «Perfiles propios» (guardar el formulario como perfil, la variante de noche y la lista) va
  plegado, con cuántos hay en el resumen, y se abre solo al guardar. El grupo «Consignas» abierto
  de la configuración de una estación pasa de unos 2 400 px a menos de 1 700 a 390 px de ancho,
  sin quitar ningún campo.
- (web) **Las tablas, esquemas y hojas de etiquetas que se desplazan de lado, alcanzables con el
  teclado.** En el móvil, el esquema y las tablas de `/referencia/cableado` y del «Armado» de una
  caja, la vista previa de las etiquetas y las tablas de ejemplo del catálogo se desplazaban sin
  poder llegar a ellas con el tabulador; ahora reciben el foco y tienen nombre. Lo comprueba
  `tests/e2e/desplazables.e2e.ts` con axe-core en Chromium a 390 px.
- (web) **Una sola forma de tabla.** La de lo que trabajó cada salida (en el «Histórico» y en el
  explorador de gráficas) y el informe semanal de cada estación pasan a la tabla común de
  `TablaDatos`: la misma caja de papel, la misma cabecera pequeña en gris y la misma letra que
  las de cultivos o eventos, y en el móvil cada fila en ficha. El informe deja la lista gris de
  términos por una tabla de dos columnas, «Dato» y «Esa semana».
- (web) **Los enlaces de acción en la cabecera de una tarjeta, con color de enlace.** El color del
  texto y el subrayado solo al pasar son ya solo para el título enlazado de la tarjeta; los
  enlaces de la derecha («Ver toda la actividad», «Calendario» o las tareas pendientes en el panel,
  «Dejar de comparar» en las fotos) se ven como enlaces, igual que en la cabecera de una sección.
  En una tarjeta que es entera un enlace, esos enlaces ya no cubren la tarjeta y quedan por encima.
- (web) **El tiempo en consigna del «Histórico» frente al periodo anterior.** Bajo el porcentaje
  de cada magnitud sale la diferencia con el periodo anterior de la misma duración, con forma y
  texto y sin color de aviso: «▲ 3 puntos más que las 24 h anteriores», «▼ 1 punto menos que los
  7 días anteriores» o «= igual que los 30 días anteriores». Si el periodo anterior no tiene
  datos o lo recorta la retención, no sale nada. El periodo anterior se guarda en caché por cubo
  del rango: el refresco de cada 5 s no lo vuelve a consultar.
- (web) **Gráficas guardadas en el explorador.** En «Configurar» de `/graficas`, «Guardar esta
  gráfica» con un nombre guarda las cajas o el cultivo, las magnitudes, el periodo y cómo se ve;
  bajo la cabecera, la fila «Guardadas» lleva a cada una, y en el mismo panel se renombran y se
  borran (con confirmación). Un periodo rápido queda relativo («7 días») y uno entre dos fechas,
  con sus fechas; el tramo acercado no se guarda. Un nombre repetido da un error claro. También
  salen en la paleta de Ctrl+K. Sin ninguna guardada, la página queda como antes. Migración 47
  (tabla `graficas_guardadas`), que se aplica sola al arrancar.
- (web) **Gráficas del rendimiento y de comparar cultivos más altas en el móvil.** Las curvas de
  cosecha acumulada, las cosechas apiladas por semana o mes, las nubes de clima y rendimiento, las
  barras por oleada de un cultivo y las gráficas de comparar cultivos llevan, como las del
  histórico, un segundo dibujo de 360 × 270 para pantallas estrechas, con menos marcas en el eje
  de días: a 390 px el área de dibujo pasa de una tira de 100 a 150 px a unos 200. En pantallas
  anchas no cambia nada.
- (web) **Índice lateral en «Placa y composición» en pantallas amplias.** Desde 80 rem de
  contenido (1920 px y más) la página lleva a la izquierda el índice «Secciones de la placa», que
  marca la sección a la vista, y se ocultan los atajos «Más abajo:». Por debajo (1440 px, móvil)
  queda como antes, porque su tabla de salidas no cabe con el índice al lado. `ConIndice` gana la
  variante `ancho`.
- (web) **Rango libre de `/graficas` sin marcar «Entre dos fechas».** Poner «desde» y «hasta» y
  pulsar «Ver» enseña ese tramo aunque estuviera marcado «24 h» u otro periodo, también sin
  JavaScript; con JavaScript, cambiar una fecha marca además el radio. Si se cambia el radio, gana
  el radio. El formulario manda con qué se pintó (`r0`, `desde0`, `hasta0`) y la dirección se
  limpia al llegar; los enlaces compartidos antiguos abren lo mismo.

## Firmware 0.27.0 — 2026-12-14

Recoge también lo de las 0.24.0 a 0.26.1, que no llegaron a publicarse.

- (firmware) **El ciclo día y noche de las consignas, en la placa (firmware 0.27.0).** Hasta
  ahora lo hacía la web, escribiendo las consignas de cada tramo: con la web parada la caja se
  quedaba con las últimas que recibió. Ahora `/api/funciones` tiene un grupo `ciclo` (si está
  activo, a qué minuto empiezan el día y la noche y unas consignas de noche completas, que se
  validan enteras con los rangos y las reglas de siempre) y el lazo regula de noche con ellas
  y de día con las de `/api/consignas`, con la hora de pared de la placa. **Sin hora regula con
  las de día**, y `/api/estado` lo dice en su grupo `ciclo` nuevo (`activo`, `tramo`,
  `sin_hora`). Capacidad `ciclo`. De fábrica está apagado y nada cambia. Las salvaguardas son
  las mismas en los dos tramos.
- (firmware) **No escribir en la NVS lo que no cambia (firmware 0.26.1).** Guardar las
  funciones, las consignas, el nombre o los ajustes con lo mismo que ya había ya no escribe en la
  flash (como la composición y el rellenado), y si cambia se sigue releyendo lo escrito. Al
  guardar una red WiFi abierta, si no se puede borrar la clave de la red anterior ahora falla en
  vez de decir que se guardó. La comparación está en `escritura.cpp` con su test.
- (firmware, web) **Diagnóstico de la placa: caídas de la WiFi, fallos por tipo y recuperaciones
  del bus (firmware 0.26.0).** Ante un hueco en el histórico no se sabía si la placa había
  perdido la WiFi o se había colgado. `GET /api/placa` cuenta ahora, desde el arranque y en RAM,
  las caídas de la WiFi (`red.caidas`), lo que duró la última (`red.ultima_caida_s`), el tiempo
  total sin red (`red.sin_red_s`) y las veces que el portal se abrió solo por falta de red
  (`red.portales_sin_red`); los fallos de cada sensor repartidos por código
  (`sensores.<id>.fallos_por_tipo`: sin respuesta, CRC, fuera de rango y saturado, sin quitar el
  total) y las veces que se ha liberado el bus I²C (`i2c.recuperaciones`). Son campos opcionales
  con la capacidad nueva `diagnostico_red`; solo informan y no tocan el lazo de control. La web
  los enseña en «Diagnóstico» de la estación («Chip, red y diagnóstico»), con qué revisar según
  el tipo de fallo (sin respuesta: cable suelto o alimentación; CRC: ruido o cable largo); con
  un firmware anterior la página queda como estaba. El simulador los cuenta igual (escenario
  `wifi-inestable`) e imita un firmware anterior con `--sin-diagnostico-red`.
- (firmware) **La hora sobrevive a un reinicio por software (0.25.0).** La hora de pared que
  pone la web vivía solo en RAM: tras una actualización por WiFi, un cambio de composición o de
  nombre, un pánico o el perro guardián, la luz quedaba apagada con `sin_hora` hasta el
  siguiente sondeo. Ahora la placa guarda una copia en su memoria RTC (con número mágico y CRC,
  cada 5 s, tras cada `PUT /api/hora` y justo antes de reiniciarse) y al arrancar la restaura
  sumando lo que avanzó el reloj RTC; no la usa si no cuadra, si el reloj va hacia atrás o si
  pasaron más de 15 min. Tras un encendido o una caída de tensión sigue sin hora, como antes.
  `GET /api/hora` y el grupo `hora` de `/api/estado` dicen de dónde sale con `origen` (`web` o
  `restaurada`); la web y el simulador lo aceptan y siguen valiendo con firmwares anteriores.
- 0.24.0 (firmware). **Techo de temperatura para el calentador a mano y en la prueba.** Encendido
  en modo manual (`PUT /api/manual`) no tenía tiempo máximo ni límite de temperatura: ahora, con
  el SHT45 por encima de 35 °C, el calentador (y en una prueba de salida, también los calentadores
  añadidos) se apaga con el motivo nuevo `sobretemperatura` y vuelve a encender lo pedido solo al
  bajar de 34 °C. Solo apaga: el manual sigue sin tiempo máximo, con contraseña y en RAM, y en
  automático nada cambia (las consignas llegan como mucho a 32 °C). Los atomizadores y el
  ventilador no lo tienen. La web (y su simulador) explica el motivo en «Ahora».

## Web 0.17.0 — 2026-12-10, nunca publicada (incluida en la 0.20.0)

- (web) **Alertas e incidencias como marcas en el «Histórico».** Las gráficas de una caja marcan,
  además de los cambios de fase (▼) y las cosechas (●), las alertas que saltaron en el periodo
  (▲, con su título) y las incidencias del diario (✕) de los cultivos que estaban en la caja en
  ese momento, sin las de la papelera; cada tipo con su forma en lo alto de la línea y su viñeta
  en la lista de debajo. Como en el explorador, se dibujan como mucho 150: si hay más, se quedan
  las fases, las cosechas y las incidencias antes que las alertas, y las más recientes, y la
  sección dice cuántas faltan.

## Web 0.16.0 — 2026-12-10, nunca publicada (incluida en la 0.20.0)

- (web) **Tendencia de cada medida.** Junto al estado de la humedad, el CO₂ y la temperatura sale
  hacia dónde va, en flecha y palabra: «↗ sube», «↘ baja» o «→ estable». Compara la media de
  los últimos 10 minutos con la de los 10 minutos de media hora antes, con la serie que ya
  pintaba la minigráfica (sin consultas nuevas), y solo dice que sube o baja si se ha movido al
  menos 0,3 °C, 2 % o 30 ppm en esa media hora, para que no parpadee. El ritmo por hora va en
  el texto emergente y para el lector de pantalla. Sin histórico suficiente (o con un hueco) no
  sale nada. En la tarjeta de una caja va solo la flecha, para que la tesela no gane una línea.

## Web 0.15.0 — 2026-12-10, nunca publicada (incluida en la 0.20.0)

- (web) **«Estaciones» enseña cada caja una sola vez.** Con cuatro cajas o menos, la rejilla de
  tarjetas va primero y «Comparar cajas», debajo, ya no repite la columna de cada caja con sus
  medidas y salidas: solo una fila compacta por caja con sus tres franjas en la escala común (sin
  cifras; cada franja dice su valor al lector de pantalla) y las gráficas superpuestas de la
  última hora. La página mide bastante menos. Con más de cuatro cajas no cambia nada, y el
  enlace `/estaciones?cajas=…#comparar` sigue llevando a la comparación.

## Web 0.14.0 — 2026-12-10, nunca publicada (incluida en la 0.20.0)

- (web) **Editar una anotación del diario.** «Editar» en el menú «⋯» de cada anotación abre el
  panel derecho con el formulario de anotar, relleno y sin el campo de fotos: se corrigen el
  texto, la fecha y hora, el peso y la oleada (en las cosechas) y las etiquetas sin borrarla y
  rehacerla. Las fotos, el tipo y su ancla (`#anotacion-<id>`) se quedan; el rendimiento, las
  marcas de las gráficas y la búsqueda del diario salen ya con lo corregido. Un cambio de fase
  solo deja cambiar el texto y las etiquetas, porque su fecha ordena las fases.
- (web) **Cambiar de caja desde la cabecera del móvil.** Con más de una estación, junto al nombre
  de la caja sale un ▾ que abre las demás: cada una lleva a la misma subsección (del «Histórico»
  de una al de la otra) y dice cuántas alertas pendientes tiene. Antes había que abrir «Más» y
  buscarla en la barra. Funciona sin JavaScript, se toca en 44 px y sale mientras no hay barra
  lateral; con una sola caja no aparece. Para que el nombre quepa, en el móvil «conectada» se
  queda en su punto (el lector de pantalla sigue leyendo la palabra).

## Web 0.13.0 — 2026-12-10, nunca publicada (incluida en la 0.20.0)

- (web) **Editar una tarea.** «Editar» en el menú «⋯» de una tarea pendiente (en `/tareas`, en
  su cultivo y en su caja) y «Editar la tarea» en su panel del calendario abren el panel derecho
  con el mismo formulario de apuntarla, relleno: se cambian el título, el tipo, el detalle, la
  fecha, la repetición, el cultivo y la estación sin borrarla y apuntarla de nuevo. Las que nacen
  de una receta, de un aviso de mantenimiento o de un insumo solo cambian título, detalle y
  fecha, y siguen ligadas a su origen. Las hechas y las de la papelera no se editan.
- (web) **El estado general de la caja se abre.** El chip de la cabecera de la estación (en
  todas sus subsecciones) y el de cada caja en «Estaciones», con avisos o algo grave, en pausa o
  fuera de servicio, se toca y abre la lista de motivos: qué pasa, la frase que lo explica y a
  dónde ir («Ir a la caja», «Ver su placa»). Antes los motivos solo salían al pasar el ratón, y
  con el dedo no se veían. Se abre sin JavaScript y con el teclado; Escape o tocar fuera lo
  cierran. «En orden» sigue siendo un chip, y la tesela del inicio no cambia.

## Web 0.12.0 — 2026-12-10

- (web) **Gráficas más altas en el móvil.** Las de líneas del «Histórico» y del explorador, las
  de «Comparar cajas», las distribuciones y las barras de la actividad llevan un segundo dibujo
  para pantallas estrechas, de 360 de ancho y más alto: el área pasa de unos 80 px de alto a
  unos 200, con menos fechas en el eje para que quepan. El CSS enseña uno u otro según el ancho.
- (web) **Arreglo:** el mapa de distribuciones con varias cajas ensanchaba la página en el móvil
  (la tabla de comparación empujaba la columna); ahora la tabla se desplaza en su sitio.

## Web 0.11.0 — 2026-12-10

- (web) **Rótulos de las gráficas legibles a cualquier ancho.** La letra de los ejes ya no
  encoge con el SVG: sale a 12 px en pantalla. En el móvil los rótulos pasaban de unos 5 px a
  ser legibles, y en las dos columnas del «Histórico», de 8 px a 12.
- (web) **Gráficas: ajustes rápidos.** En `/graficas`, bajo la cabecera, el tipo, el periodo,
  las cajas y las magnitudes se cambian a un toque, sin abrir «Configurar» (en el móvil,
  plegados tras «Cambiar lo que se ve»). El selector de varias es una forma nueva de
  `SelectorSegmentado` (`elegidas`), en el catálogo.
- (web) **Panel «Configurar» más corto.** Enseña solo lo que cuenta en el tipo marcado (el modo,
  las marcas y el detalle en las líneas; el color en el mapa de calor; cuatro magnitudes en el
  mapa y la distribución; ninguna en la actividad), al momento y sin JavaScript; «Ver» queda
  pegado abajo, y con un cultivo elegido las casillas de las cajas se apagan.
- (web) **Gráficas del explorador más limpias.** Con varias cajas en la misma gráfica, sus
  bandas mín–máx son más tenues para que manden las líneas; la descarga es una línea discreta,
  «Descargar la imagen: PNG · SVG», en vez de dos botones grandes en cada gráfica.

## Web 0.10.0 — 2026-12-10

- (web) **Estado general de la caja.** Una píldora con forma (✓ en orden, ▲ avisos, ✕ grave,
  ‖ parada, ○ sin datos) en la cabecera de todas las subsecciones de una estación, en su tesela
  del inicio y en la portada, calculada sobre lo mismo que «Qué toca».
- (web) **Marcas en las pestañas y alertas por caja en la barra.** «Ahora» se marca con avisos o
  algo grave, «Mantenimiento» con tareas vencidas o un firmware nuevo, y cada caja lleva en la
  barra cuántas alertas pendientes tiene.
- (web) **Lo que va mal, a la vista.** La medida fuera de consigna lleva un anillo de aviso (y
  sin datos, uno discontinuo); la marca de la franja se desliza a su sitio; las filas de «Qué
  hacer con la caja» que piden atención (pausa, depósito, control manual) van con su tono e icono.
- (web) **«Ahora» en el móvil y la lista de salidas.** Las tres medidas, una por fila en
  pantallas estrechas; las salidas, ordenadas por función (el atomizador C junto a A y B) y, con
  sitio, cada una en una sola línea.
- (web) **«Histórico».** Encima de las gráficas, el tiempo que cada magnitud estuvo en consigna
  en el periodo, con su media y sus extremos; en las gráficas, los ratos fuera de consigna
  resaltados con un trazo de aviso. El formulario del CSV usa los campos de siempre.
- (web) **Navegación.** Al cambiar de caja en la barra se queda en la misma subsección
  (Histórico, Configuración…); «Registro» lleva índice lateral.

## Web 0.9.0 — 2026-12-10

- (web) **Autoajuste de la ráfaga.** En los ajustes de la instalación, la casilla «Ajustar la
  ráfaga de niebla sola» (con firmware 0.23.0 o posterior) y lo que la caja ha aprendido: cuánto
  sube la humedad por segundo de niebla y cuánto duró la última ráfaga.

## Firmware 0.23.0 — 2026-12-10

- 0.23.0 (firmware). **Autoajuste de la ráfaga de niebla** (capacidad `autoajuste_rafaga`,
  ajuste `atomizadores_autoajuste`, **de fábrica activado**). Los atomizadores suben la humedad
  muy deprisa y la niebla tarda en llegar al SHT45: en la .80 se pasaba de la consigna 5–7
  puntos después de apagarlos. Ahora cada ráfaga se calcula para llegar al objetivo sin pasarse
  (`(objetivo − humedad) × 0,8 / ganancia`, entre 2 s y `humedad.rafaga_s`, que pasa a ser el
  máximo), tras cada una se espera el reposo (`reposo_s`, o 60 s si es 0) y los atomizadores
  dejan de pedir al llegar al objetivo, no a objetivo + banda. Al acabar cada reposo la caja
  mide cuánto subió por segundo de niebla y lo promedia con lo anterior. Lo aprendido sale en
  el grupo `autoajuste` de `GET /api/estado` y vive en RAM (se reaprende tras un reinicio sin
  escribir en la flash). Solo acorta la niebla: tiempo máximo, pausa de seguridad,
  `sin_efecto`, SHT45 caído y depósito sin agua siguen igual. Con el ajuste a `false`, ráfagas
  fijas como antes.

## Web 0.8.1 — 2026-12-10

- (web) **El menú de cada salida se abre también desde el dibujo de la caja.** En «Ahora», tocar
  el icono de un atomizador, del ventilador, del calentador o de cualquier salida añadida
  despliega su modo manual y sus pruebas, como su nombre en la lista. El motivo sigue saliendo
  al pasar por encima.
- (web) **Marcar las alertas como vistas desde la estación** (y desde «Cómo va» del cultivo).
  Cada alerta nueva lleva su «Marcar como vista»; las vistas que siguen activas dejan de ocupar
  un bloque cada una y van juntas en una línea, con el enlace al centro de alertas. Verla no la
  resuelve: sigue contando hasta que la condición desaparece.

## Web 0.8.0 — 2026-12-10

- (web) **Cada salida despliega su menú.** Al tocar el nombre de un atomizador, del
  ventilador o del calentador (también de las salidas añadidas) en «Ahora» o en la tabla
  «Salidas» de «Placa y composición», se abre un desplegable con su modo manual (Auto,
  Encendido, Apagado) y sus dos pruebas (encender 5 s y parpadear 3 veces), con lo que no se
  puede ahora y por qué. Desaparecen las secciones «Control manual» y «Probar las salidas».
- (web) **«Placa y composición», toda desplegada** y con el esquema de conexión justo debajo de
  «Cambiar la composición». «Chip, red y diagnóstico» pasa a «Diagnóstico» y «Salud en el
  último mes» a «Registro».

## Web 0.7.0 — 2026-12-09

- (web) **Control manual de las salidas** en la página de cada estación (sección «Control
  manual», tras «Servicio»): Auto / Encendido / Apagado para los dos atomizadores, el
  ventilador y el calentador, con lo que hace de verdad cada salida y por qué. Avisa de que
  encendido a mano no se apaga solo por tiempo y de que un reinicio lo vuelve todo a
  automático. Pide la contraseña de actualización, como la prueba de salidas, y puede
  recordarla. Si algo está en manual se ve con una insignia «Manual» en la cabecera de la
  estación, en la portada y en el inicio, y cada cambio queda en la actividad (también la vuelta
  a automático tras un reinicio). Necesita el firmware 0.22.0.
- (web) **Los errores al guardar dicen qué le pasa a la memoria de la placa.** Si la estación
  devuelve el código de la NVS, el mensaje lo traduce (memoria llena, o la flash no aceptó la
  escritura, que suele ser la alimentación). En «Placa y composición», la memoria NVS de cada
  placa: entradas usadas y libres y el último error.
- (web) La prueba de una salida en modo manual explica que hay que devolverla a «Auto».
- (web) El simulador imita el modo manual y el grupo `nvs` (`--sin-manual` para un firmware
  anterior).

## Firmware 0.22.0 — 2026-12-09

- 0.22.0 (firmware). **Modo manual de las salidas** (`GET` y `PUT /api/manual`, capacidad
  `manual`). Cada una de las cuatro salidas de siempre (los dos atomizadores, el ventilador y
  el calentador) se puede poner en `encendido` o `apagado` a mano, y se queda así hasta
  devolverla a `auto`. **Encendida a mano no tiene tiempo máximo** (decisión del usuario). Lo
  que sigue mandando: sin lectura del SHT45 no encienden ni los atomizadores ni el calentador,
  sin agua (flotador) no encienden los atomizadores y la pausa de mantenimiento lo apaga todo.
  Manda sobre «fuera de servicio», sobre los bloqueos por `tiempo_maximo` y `sin_efecto` y
  sobre la prueba de salidas, que responde `409 manual` con esa salida en manual. Al volver a
  `auto` la salida empieza desde apagado, con su tiempo máximo entero. Pide siempre la
  contraseña de actualización y vive en RAM: un reinicio lo vuelve todo a `auto`. Nuevo motivo
  `manual` y grupo `manual` en `GET /api/estado`.
- 0.22.0 (firmware). **Qué le pasa a la NVS cuando no se puede guardar** (capacidad `nvs`).
  Las escrituras van por la API de la NVS del ESP-IDF y se apunta el último fallo. Los
  `500 error_interno` por no poder guardar (servicio, consignas, ajustes, composición, nombre,
  funciones, rearme de la bomba) llevan el código en `detalles`
  (`{"campo": "nvs", "motivo": "ESP_FAIL"}`), y `GET /api/placa` trae un grupo `nvs` con las
  entradas usadas y libres de la partición y el último error (código, clave y hace cuánto).
  Motivo: el 2026-12-09 una placa dejó de guardar en la caja (alimentación floja) y la web solo
  decía «No se pudo guardar el cambio».

## Firmware 0.21.1 — 2026-12-09

- (firmware) **Instalador del firmware desde el navegador.** Página estática en `docs/instalar/`, servida
  con GitHub Pages, que escribe la imagen completa de la última versión publicada en una placa
  nueva con ESP Web Tools (Web Serial; Chrome o Edge de escritorio), sin PlatformIO ni
  descargas. Explica los requisitos (cable de datos, controlador del CP2102), qué hacer si no
  conecta (BOOT) y el portal `setops-<nombre>` de después. `scripts/publicar.sh` la pone al día
  al publicar un firmware. Enlazada desde el README del firmware y la guía de construcción.
- 0.21.1 (firmware). **El reinicio tras una actualización por WiFi espera lo que dice.** El
  firmware decía `reinicio_s: 2` tras un `POST /api/ota` pero se reiniciaba a los 1,5 s; ahora
  espera los 2 s que dice (`OTA_REINICIO_MS`).

## Web 0.6.0 — 2026-12-09

- (web) **Guía de construcción de una estación.** Nueva pestaña «Construir» en Referencia
  (`/construir`): de la caja vacía a la estación en marcha, en nueve pasos. Material y
  herramientas, perforado de la caja con su plano (entrada con el ventilador y el filtro HEPA,
  salida con el tubo de 10 mm y paso de cables), depósito y atomizadores, sensores y calentador,
  cableado con el esquema, la tabla de pines y la de cables, flasheo del firmware y puesta en
  marcha hasta la prueba de 48 horas. El texto está en MDX junto al código; la lista de la
  electrónica, los pines, el esquema y los pasos de cableado salen del mismo generador que
  Cableado, así que no pueden decir otros pines que el firmware.
- (web) **Instalable como aplicación.** Por HTTPS o en `localhost`, la web se instala con su
  icono (normal y enmascarable) y sus accesos directos a Panel, Anotar y Tareas. Al tocar el
  icono abre el panel o las acciones rápidas, según se elija en Ajustes → «Como aplicación».
  Sin conexión enseña una página propia («no llego a la web; es local: comprueba que estás en
  la red de casa») y nunca datos viejos: el service worker solo guarda esa página. Por HTTP en
  la red de casa el navegador no ofrece instalarla; el README explica qué hace falta.
- (web) **Anotar en un toque desde el panel.** «Anotar» en la tarjeta de cada cultivo de la
  tesela de su caja abre la anotación mínima en un modal, sin pasar por el panel derecho: una
  foto (en el móvil el toque abre la cámara directamente), el peso cosechado si lo hay y una
  línea de texto, y «Anotar» la guarda. Con peso se apunta como cosecha y sin él como nota. La
  confirmación queda junto al botón con «Deshacer», que la manda a la papelera; «Más campos»
  lleva al formulario entero, que sigue siendo lo que abre el enlace sin JavaScript.
- (web) **Comparar cajas en vivo.** En Estaciones (`/estaciones#comparar`), de dos a cuatro cajas
  lado a lado con las mismas escalas: sus medidas con la franja en una escala común (la misma
  cifra cae en el mismo sitio en todas), su objetivo de consigna y sus salidas, y debajo la
  última hora de humedad, CO₂ y temperatura de todas superpuesta, una línea por caja. Con
  pocas cajas es la portada de Estaciones; con más de cuatro, se eligen. En el móvil, apiladas.
- (web) **Tablero de cultivos por fase.** «Flujo de fases» (`/flujo`) abre ahora en un tablero:
  una columna por fase (incubación, fructificación, reposo y cosechado) con una tarjeta por
  cultivo en curso, con su dibujo, su caja, su fase y su avance. Se cambia de fase arrastrando
  la tarjeta a otra columna o, sin ratón y sin JavaScript, con su «Pasar a…»; pasa a la fase de
  su receta que cae en esa columna, con la misma confirmación y las mismas consecuencias que el
  cambio de fase de siempre. El flujo de cada receta con sus flechas sigue en «Por receta».
- (web) **Fotos del cultivo.** Cada cultivo tiene una pestaña «Fotos» (`/cultivos/<id>/fotos`)
  con la galería por fases a buen tamaño, la comparación de dos fotos (lado a lado o con
  deslizador) y el pase por días con la fecha, la fase y el clima de la caja de cada foto.
  «Portada» elige la foto que sale en la tarjeta del cultivo en el panel de inicio, en la
  cabecera de su resumen y en su informe de cierre (sin elegir, la más reciente). «Hacer una
  foto» abre la cámara del móvil y guarda la foto en el diario en un toque. Cada foto se sirve
  también en miniatura y en tamaño medio (`?tam=`), que genera el servidor la primera vez con
  `sharp`. Funciona sin JavaScript. Migración 46.
- (web) **Resumen del día y cuentas atrás en el panel.** Arriba del panel, una frase con lo de
  hoy y un enlace por cosa: las tareas, los cambios de fase de la semana, las cajas que
  estuvieron fuera de consigna en las últimas 24 h («caja2 estuvo fría 3 h esta noche») y las
  alertas activas. En la tesela de cada caja, las horas de atomizador que le quedan al depósito
  y cuántos días son al ritmo de estos días, con su margen; en cada cultivo, en cuántos días
  llega la próxima oleada. Sin datos suficientes, dice que no hay estimación en vez de dar un
  número.
- (web) **Centro de alertas con estados y «posponer».** Las alertas de todas las cajas están en
  un sitio, `/actividad/alertas` (la pestaña «Alertas» de Actividad; la insignia de la barra
  lleva ahí), cada una como nueva, vista, pospuesta o resuelta. Posponer (1 hora, hasta mañana
  o hasta un día) la saca de la insignia, de «Qué toca ahora» y de las tarjetas de las cajas
  hasta esa hora; al llegar vuelve sola, y si lo que la causaba desaparece antes pasa a
  resuelta. En los canales de aviso, posponer calla los recordatorios de las de gravedad
  «aviso»; una grave se sigue recordando salvo que se pida al posponerla. Los avisos de
  mantenimiento salen ahí con «Apuntarlo» y «Crear tarea», y abajo queda el historial de las
  resueltas con lo que duró cada una. La API de lectura añade `pospuesta_hasta` a cada alerta.
  Migración 45.
- (web) **Foco y alto contraste.** El anillo de foco se distingue sobre cualquier botón: sobre
  el principal y el de borrar lleva además una línea interior del color de su texto. Con los
  colores forzados del sistema (el alto contraste de Windows), las gráficas, el botón
  principal, el selector de periodo y las pestañas siguen leyéndose. Lo que solo se decía al
  pasar el ratón (el motivo de una salida, la nota de una fase, el detalle de una barra del
  calendario, el tipo de una marca) llega también al teclado y al lector de pantalla. La
  impresión del informe de cierre ya no parte la línea de vida entre dos páginas.
- (web) **Portada de la demo nueva.** Titular grande, la primera caja en vivo con sus tres
  medidas y su humedad de las últimas 24 h, capturas reales de la web en el tema de quien mira
  (se regeneran con `npm run capturas-portada`), cuatro mensajes con las ilustraciones en vez
  de seis tarjetas iguales y las órdenes para instalar en un bloque que no desborda en el móvil,
  con botón «Copiar».
- (web) **El móvil, más cómodo: cabeceras de dos filas, zonas táctiles de 44 px y páginas más
  cortas.** En el móvil, la cabecera de cada sección es la fila del título (con su estado y un
  «⋯» que abre los botones y «Editar vista») y la de las pestañas, que se desplazan; el resumen
  de la página va justo debajo, sin quedarse pegado. Todo lo que se toca mide al menos 44 px de
  alto y de ancho, también en una tablet ancha (`pointer: coarse`): enlaces de tablas y
  tarjetas, el «?», la casilla de una tarea, el «⋯» de las acciones, las casillas. Las páginas
  largas salen con lo que menos se mira plegado (Rendimiento, Ayuda, el equipo de Inventario y
  los filtros del calendario) y Novedades, plegada por versión. Una prueba de extremo a extremo
  lo vigila en las páginas principales.
- (web) **Gráficas legibles con varias cajas.** En `/graficas`, cada caja es por defecto su
  media con una banda tenue del mínimo al máximo de sus lecturas (medias de 10 minutos en 24 h,
  horarias en 7 días…), calculadas en la consulta: la página pesa menos de la mitad y sale en la
  mitad de tiempo. Al acercar se llega solo al minuto a minuto, y «Minuto a minuto» lo pide
  siempre. Leer un instante en una gráfica lo marca en todas las de la página (también en el
  histórico de una estación), con una gráfica por caja todas tienen la misma escala, y las
  franjas de las salidas bajo el histórico llevan su nombre entero.
- (web) **Calendario con las fases como barras continuas.** En el mes y la semana, la fase de
  cada cultivo es una barra que cruza los días (con la ilustración de su especie y un color por
  cultivo) en vez de una franja repetida y cortada en cada día; los cambios de fase y la
  próxima oleada estimada son hitos con un rombo, y tareas y demás, puntos de una línea con su
  detalle al pasar por encima o al enfocarlos. En la agenda (la del móvil), las fases son
  tramos sobre la pista del periodo y el «+» para apuntar una tarea va junto a la fecha de
  cada día. El iCal no cambia.
- (web) **Gráficas con un marco común y lectura con el puntero, el dedo o el teclado en todas.**
  Las once gráficas (histórico, explorador, distribución, barras por día, comparación de
  cultivos, oleadas, las cuatro del tablero de rendimiento y la minigráfica) se dibujan con las
  mismas piezas y los mismos márgenes, y en todas se lee el valor bajo el puntero o el dedo; con
  el teclado, Tab llega a la gráfica y las flechas pasan de un punto a otro, con la lectura dicha
  al lector de pantalla. Siguen pintándose en el servidor, con su resumen y su tabla, y sin
  JavaScript se ven igual.
- (web) **Resumen del cultivo con foco.** Arriba, una cabecera con la ilustración de su especie,
  la fase con su anillo de avance («día 3 de ~7»), lo siguiente que toca y su última foto. Los
  nombres de fase ya no arrastran la nota del planificador («Fructificación: … (programado, sin
  cambiar las consignas: …)»): en todas partes, solo «Fructificación», y lo demás queda en el
  diario. «Clima del cultivo» lleva cada magnitud con su color y la fase en dos renglones como
  mucho; la línea de vida enseña las fotos del diario en miniatura sobre el eje, y las listas de
  cultivos, el avance de la fase.
- (web) **«Ahora» de una estación con la caja dibujada.** Las medidas llevan su minigráfica de
  la última hora, y debajo va un esquema de la caja generado de su composición (las salidas que
  tiene y de qué función, sus sensores y el depósito): cada salida en su sitio, iluminada o
  animada según su estado real y con su motivo al tocarla o enfocarla; al lado, la pausa, el
  depósito, la luz y el cultivo en curso con un enlace a donde se hace cada cosa. Lo que dice el
  dibujo está también en texto (su pie y la lista de salidas), sin JavaScript. El mismo esquema,
  en estático, encabeza las salidas de «Placa y composición». No añade ninguna forma de encender
  una salida.
- (web) **Panel de inicio como cuadro de mandos.** Arriba, una tesela por caja (también las
  vacías) con sus tres medidas y su indicador de franja, los puntos de sus salidas, sus cultivos
  con su fase y su avance, sus plazas libres y su conexión: a 1440 y a 390 px se ven todas en la
  primera pantalla. Debajo, una sola cola «Qué toca ahora» con las tareas vencidas y de hoy y lo
  que pasa en las cajas, priorizada, con cada alerta una sola vez y sus acciones sin JavaScript
  (hacer, pasar a mañana, apuntar, ir). Después, «Lo próximo» (cambios de fase, cosechas
  esperadas y tareas de los próximos días) y «Lo último», sin las alertas que siguen activas;
  desde unos 1600 px, en un lateral. Cada bloque se oculta con las vistas.
- (web) **Configuración y Sistema con índice lateral, y un grupo «Referencia».** Sistema ›
  Ajustes y la Configuración de una estación llevan un índice fijo a la izquierda en escritorio,
  con un enlace a cada grupo y el que se está viendo marcado; en el móvil, cada grupo es un
  acordeón (el primero, abierto). Ajustes enseña cada grupo con su estado y sus controles, y lo
  que solo se cambia al desplegar (las variables de entorno, sin el valor de lo secreto) va en una
  tabla plegada, «Solo desde el despliegue». Sistema queda en Ajustes, Vistas, Integraciones,
  Versión (pestaña nueva, `/sistema/version`) y Papelera; la ayuda, las novedades, el cableado y
  el catálogo de componentes pasan a **Referencia** (`/referencia/…`), con su entrada en la barra.
  Las direcciones de antes (`/sistema/ayuda`, `/sistema/novedades`, `/cableado`,
  `/sistema/componentes/…` y anclas como `/sistema#version`) llevan a su sitio nuevo, y lo que
  una vista ocultaba allí lo sigue ocultando.
- (web) **Una sola forma de medida y de salida, con indicador de franja.** Toda lectura en vivo
  (tarjeta de una caja, «Ahora» y «Diagnóstico» de la estación, el cultivo, la vista de pared) es
  `Medida`: el valor con el color de su magnitud, su estado en palabra y forma (● ▼ ▲ y ○ sin
  datos) y un indicador de franja con la banda de la consigna, el objetivo, los límites y la marca
  del valor, con su texto alternativo; compacta, normal o enorme. Toda salida es `EstadoActuador`:
  el icono de su función, encendido, apagado, pausado o en prueba con su forma, y el motivo breve
  que despliega la frase entera; en fila o en punto compacto (la pared, la placa y la prueba de
  salidas, donde sustituye a la insignia y al texto suelto). Los dos, con todos sus estados, en el
  catálogo.
- (web) **Microinteracciones.** Una lectura en vivo que cambia destella un momento con el
  color de su magnitud (en la tarjeta de la caja y en `/pared`), y el punto de «conectada» late
  mientras lo está. Al marcar una tarea hecha, la casilla se rellena y dibuja la marca, y la
  tarjeta se pliega mientras las de debajo suben a su sitio. El panel derecho sale por su borde
  al cerrarse y, al pasar de pestaña (con el ratón o con ← y →), la página se funde con la
  siguiente: transiciones de vista, solo donde el navegador las tiene; si no, de golpe. El
  esqueleto de una página que tarda tiene la forma de lo que llega (pestañas y tarjetas con sus
  teselas). Todo con tokens de duración y curva (`--mov-destello`, `--mov-pulso`,
  `--curva-salida`, nuevos) y nada con «reducir movimiento», tampoco las transiciones de vista.
- (web) **Ilustraciones de las especies y estados vacíos con acción.** Un dibujo a línea propio
  por especie del catálogo (gírgola, gírgola de verano, rosa y amarilla, cardo, shiitake, melena
  de león, reishi y seta de chopo), uno genérico, el de la caja y tres escenas (sin cultivos, sin
  datos, todo en orden), con el color del texto en los dos temas. Salen en las tarjetas de los
  cultivos, en la lista de cultivos, en «Especies y recetas» y en la barra lateral, donde los
  cultivos ya no llevan siglas y cada caja lleva una cajita con su número, distinto en cada una
  («caja A» y «caja B» ya no comparten «CA»). El paso «Qué» del alta de un cultivo elige la
  especie entre tarjetas ilustradas, con «Otra» para escribirla. Todos los estados vacíos son
  `EstadoVacio`: con su dibujo y, cuando hay algo que hacer, su acción (las reglas enseñan sus
  plantillas, las fotos «Anotar con una foto», los movimientos del inventario «Apuntar un
  movimiento», la vista de pared «Dar de alta una estación»).
- (web) **Menos texto: las explicaciones, tras su «?», y densidad cómoda o compacta.** En la
  vista «Por defecto» la explicación de cada sección sale plegada tras el «?» de su título, que
  la abre en su sitio (sin JavaScript); en «Todo», abiertas. Cada vista lo guarda y se cambia en
  Sistema › Vistas. La migración 44 deja plegada «Por defecto» solo si nadie le había ocultado
  nada: una vista ya editada sigue como estaba. Las páginas con más texto (Integraciones,
  Sistema, Rendimiento, Actividad, Recetas, Mantenimiento, Configuración, Histórico, Placa y
  composición y el rendimiento de un cultivo) se quedan en la mitad de palabras o menos: cada
  bloque dice qué es en una frase, y el cómo se lee va tras un «?» (`Explicacion`); las variables
  de entorno, en «Detalles técnicos». Junto al tema, la **densidad** (cookie
  `setops_densidad`, por dispositivo) aprieta los espacios y el interlineado solo con tokens.
- (web) **Dos anchos de página y formularios en dos columnas.** La columna de cada página es
  una de dos: la de datos (todo el ancho útil, con tope de 1920 px en una pantalla muy ancha) o
  la de lectura (unos 70 caracteres: Ayuda, Novedades, Buscar, Acciones rápidas, quitar una
  estación, error), y ninguna página pone ya su propio ancho máximo; el texto corrido no pasa
  del de lectura en ninguna. Configuración de una estación, Sistema y el paso «Con qué» del alta
  de un cultivo van en dos columnas en escritorio (Configuración pasa de 4 870 a 3 000 px de alto
  a 1920). Desde unos 1600 px, el panel de inicio pone las tareas y lo último en un lateral junto
  a las cajas. Las filas de «Lo último» y de la actividad ya no se cortan a 960 px, los títulos
  de columna largos parten en dos líneas (la tabla «Por grupos» de Rendimiento y la de salidas
  de «Placa y composición» caben a 1440) y las secciones de una estación no bajan de 40rem
  (a 2560, «Probar las salidas» no pierde la columna de los botones). `npm run test:visual`
  captura también las pantallas a 1920 y a 2560 px.
- (web) **La identidad nueva: cuaderno de campo con letra IBM Plex.** Crema y pardo en claro y
  «invernadero de noche» en oscuro; IBM Plex Sans en títulos y texto e IBM Plex Mono en las
  cifras y los datos, servidas desde la propia web (licencia OFL). Escala con más contraste
  (títulos de página a 40 px, la cifra de cada medida a 32 en su tesela), radios de 3 y 6 px,
  sombras suaves y más aire, con dos pasos más de espacio por arriba. El musgo queda para la
  acción y «en consigna» (banda y objetivo de las gráficas); los enlaces y el foco pasan a sepia,
  la información a azul y la marca es el icono de la seta con «setops» en tinta. **Un color por
  magnitud** en toda la web: humedad azul, CO₂ ocre, temperatura teja y VPD violeta en la tesela
  (la cifra y su muestra, con el rótulo en versalitas), la pared, las gráficas y las filas de
  clima de la línea de vida, que dejan de usar verde, ámbar y rojo (ahora se leen por el alto y
  el relleno); las cajas del explorador, los cultivos al comparar, las especies apiladas y los
  tipos de evento del calendario tienen colores propios de categoría. El icono, el favicon y el
  manifiesto toman los colores nuevos. Se retiran las tres maquetas de
  `/sistema/componentes/direcciones` y sus letras; `docs/interfaz/direcciones/` queda como
  registro de la decisión.
- **Lista de la compra marcable en el móvil.** En Inventario y en la acción rápida nueva
  «Lista de la compra», cada insumo bajo su mínimo lleva lo que falta, una casilla grande para
  marcarlo «en el carro» (se recuerda en el dispositivo) y «Comprado», que pide cuánto y lo
  pagado y apunta la entrada (con lo pagado, pone al día su precio). La lista se comparte con
  la hoja del móvil o se copia como texto.
- (web) **Lo de pantallas estrechas, con cada pieza, y según el hueco que tiene.** `movil.css`
  desaparece: cada regla de pantallas estrechas vive en la hoja de su componente. Lo que se
  adapta a su hueco (tablas en fichas, la línea de vida, el flujo de fases, las tareas, la
  actividad…) pregunta al contenedor `contenido` (`main` y el cuerpo del panel derecho) y no a
  la ventana: con el panel derecho abierto, lo de dentro se pone en estrecho aunque la pantalla
  sea ancha. Lo que comparten varias páginas sale de `paginas/` a `componentes/`, y cada clase
  tiene sus reglas en una sola hoja (`tests/reparto-estilos.test.ts`). A 1440 y a 390 px se ve
  igual que antes.
- **Un concepto, una forma: fechas, selectores, filtros, acciones de tarjeta y títulos.** Todas
  las fechas salen de un solo módulo (`src/lib/fechas.ts`): «7 dic 2026» para un día, «7 dic
  2026, 23:12» para un suceso y «hace 3 h» para lo reciente de «Lo último», en vez de seis
  formatos (Novedades ya no dice «2026-12-07»). Elegir periodo, tipo, vista o paso del zoom es
  siempre un `SelectorSegmentado`, y filtrar una lista, una `BarraFiltros` con «Filtrar» y
  «Quitar los filtros» (el diario deja «Buscar» por «Filtrar»). Las acciones de una tarea o una
  anotación van tras un «⋯» (`MenuAcciones`), y «Borrar» se ve igual en toda la web. En
  Cultivos y en Sistema el título de la página ya no cambia al cambiar de pestaña, y el de la
  pestaña del navegador es «Pestaña · Sección». En el catálogo, sección nueva «Selectores,
  filtros, acciones de tarjeta y fechas».

## Web 0.5.0 — 2026-12-08

- **La imagen de la web vuelve a compilar.** `scripts/capturas-direcciones.ts` importa de
  `tests/`, que no entra en la imagen, y `next build` fallaba en la comprobación de tipos: los
  dos últimos despliegues de atlas se cayeron así. El script queda fuera de la imagen y un test
  falla si algo que entra en ella vuelve a importar de `tests/`.

- **Avisos, tarjetas, plegables y chips con sus primitivas.** Todo aviso es un `Aviso` (cuatro
  tonos: información, éxito, aviso y peligro; en línea o en bloque con título y acciones), toda
  caja de papel una `Tarjeta` (cabecera, acciones, pie y variante enlace), todo `<details>` un
  `Plegable` (`SeccionPlegable` es uno de sus usos) y todo estado en píldora un `Chip`, con un
  solo vocabulario de tonos en los dos (`data-tono`). Utilidades de composición (`pila`, `fila`,
  `rejilla`, `lista-limpia` y los huecos de la escala) en vez de repetir reglas. Lo que se ve:
  los avisos y resultados llevan icono, fondo y borde completo del tono en vez de un borde
  lateral grueso, y las tareas vencidas, el mantenimiento pendiente y lo urgente de la pared
  también pierden ese borde lateral. Las hojas bajan de 1555 a 1485 reglas y ya no repiten
  bloques idénticos (había 39 grupos); un test lo vigila. En el catálogo, secciones nuevas
  «Plegables» y «Composición».
- **Tres direcciones visuales para elegir la identidad de la web.** En
  `/sistema/componentes/direcciones`, «cuaderno de campo», «instrumento de laboratorio» y
  «editorial de alto contraste», cada una un juego de tokens (letra servida desde la propia web,
  colores en claro y en oscuro, escala, radios, sombras y densidad) que se aplica con un atributo
  en `<html>`, con una maqueta del panel de inicio como cuadro de mandos y seis pantallas de
  muestra. Contraste AA comprobado. Capturas, pros y contras y recomendación en
  `docs/interfaz/direcciones/`. El aspecto de la web no cambia.
- **Botones y campos con sus primitivas.** Todo botón es `Boton` o `BotonEnlace` (variantes
  primario, secundario, discreto, peligro y plano; tamaños normal y pequeño; icono; ocupado), y
  todo campo `Campo`, `CampoCasilla` o `GrupoOpciones`: un test falla si vuelve un `<button>`,
  un `className="boton…"` o un `className="campo"` a mano. Lo que se ve: los botones tienen
  hover; un enlace con aspecto de botón mide lo mismo que un botón de su variante (los
  enlaces-botón pequeños son algo más bajos y los normales, más grandes); cada error de campo
  marca `aria-invalid` y se lee con el campo; y «Dejar de comparar» de las fotos sale discreto,
  como pedía su código.
- **Capa semántica de tokens y `@layer` en los estilos.** Los colores tienen una sola fuente,
  `web/src/lib/paleta.ts`, de la que salen `variables.css` (`npm run paleta`), el icono, la
  barra del navegador, el manifiesto y los esquemas SVG. Sobre la paleta, una capa semántica
  (acento, enlace, foco, éxito, aviso, peligro, información, superficies, texto, bordes,
  sombras, capas, familias, pesos, interlineados, grosores, toque mínimo y anchos de lectura y
  de datos) que es lo único que usan las hojas, y la cascada ordenada en capas (`@layer`
  variables, base, componentes, páginas y móvil). Se ven en «Fundamentos» del catálogo. Las
  páginas no cambian.
- **Pequeñas incoherencias de la API.** Las rutas de `/api/v1` responden `405` a `OPTIONS`
  (Next daba `204`), el `401` con que el proxy corta esas rutas es el mismo que el de las rutas
  (con `WWW-Authenticate` y, en el calendario, el mensaje de lo que falta), y
  `/graficas/exportar.csv` comprueba la sesión por su cuenta, como las demás exportaciones.
- **Regresión visual por capturas.** `npm run test:visual` (en `web/`) captura cada sección
  del catálogo de componentes en claro y oscuro a 1440 y 390 px, y nueve pantallas de la demo
  (inicio, una estación en Ahora, Configuración y Placa y composición, un cultivo, Cultivos,
  Gráficas, Tareas y Sistema), y las compara con referencias guardadas en el repositorio; si
  algo cambia, deja la imagen de diferencias. Corre con la fecha parada y las cajas de la demo
  congeladas (nueva `SETOPS_DEMO_CONGELADA`), y las referencias se regeneran a propósito con
  `npm run test:visual -- --actualizar`. Las páginas no cambian.
- **La demostración enseña la actividad del micelio.** El simulador subía el CO₂ de 24 a
  180 ppm por minuto y el ventilador se encendía cada 1-3 minutos, así que ningún tramo con
  él parado servía y la base de `npm run sembrar` y el modo demo solo enseñaban el estado
  vacío. Ahora el micelio produce de 6 a 30 ppm por minuto (`--micelio bajo|medio|alto`), lo
  de una caja de unos 60 l, y sale la gráfica en «Rendimiento y clima» de cada cultivo.
- **Catálogo de componentes por secciones, con «Fundamentos».** Cada sección de
  `/sistema/componentes` vive en su archivo y tiene su propia dirección
  (`/sistema/componentes/<id>`). Nueva sección «Fundamentos» con todos los colores en claro y
  oscuro, la escala de letra, los espacios, los radios y las sombras, y nuevos ejemplos con
  datos fijos de la tarjeta de estado de una estación, avisos y alertas activas, insignias de
  conexión, cultivo y fuera de servicio, el clima de un cultivo, «Cambiar consignas», el
  formulario de tarea, los iconos de la barra, el modal de confirmación, el conmutador y las
  opciones de impresión de etiquetas. Las páginas no cambian.
- **La línea de vida dice si el cultivo mandaba en cada caja por la que pasó.** Hasta ahora
  solo se sabía de la caja en la que está (o en la que estaba al cerrarse); ahora se guarda
  por estancia, con sus cambios (migración 43), y la banda «Cajas» y su tabla se parten en
  tramos cuando pasa a mandar o deja de hacerlo. Las estancias de antes siguen diciendo que
  no se sabe.
- **Nada desborda en horizontal en el móvil.** A 390 px la portada de promoción se pintaba a
  801 px (el bloque de las órdenes para instalar no se desplazaba dentro), Mantenimiento de una
  estación a 489 px (el desplegable «Descontar del inventario» ensanchaba la tarjeta) y el panel
  a 396 px (la insignia «Manda en las consignas»); ahora caben, y la insignia baja de línea si no
  hay sitio. En «Probar las salidas», en el móvil, cada salida es una ficha con «Encender 5 s» y
  «Parpadear 3 veces» a la vista, en vez de una tabla con los botones fuera de la pantalla. Lo
  comprueba `tests/e2e/desbordes.e2e.ts`, que recorre todas las páginas de la barra y sus
  subsecciones a 390 px.
- **Registro de una estación: arranques y alertas resueltas en tablas de datos.** Los
  arranques de la placa se ordenan por número, motivo o duración y se filtran por motivo; las
  alertas resueltas pasan de las 10 últimas a las 200 últimas, 10 por página, con búsqueda,
  filtro por gravedad, orden por cualquier columna y cuánto duró cada una. Todo va en la URL
  (`arranques-…` y `alertas-…`) y funciona sin JavaScript.

## Web 0.4.1 — 2026-12-08

- **La actividad de las salidas, sin leer cada minuto.** Con un año de histórico, el informe de
  un cultivo de 6 meses, la actividad de dos cajas a 90 días en Gráficas y el primer histórico
  de un año de una estación tardaban de 3 a 11 s; ahora, menos de 1 s. Las horas enteras salen
  de su resumen por hora, que guarda también los encendidos, los minutos en que se pedía cada
  salida, a plena potencia y con algún atomizador (migración 42, que lo rellena en las horas ya
  resumidas), y los bordes, de los minutos sumados en SQL: las cifras son exactamente las
  mismas. También las horas de uso del mantenimiento, las salidas añadidas guardadas del
  histórico y el clima de un cultivo dejan de recorrer todos sus minutos.
- **La demo en el móvil ya no empieza con la pantalla vacía.** Por debajo de 56 rem de ancho la
  cabecera de la demo se estiraba a casi toda la altura de la ventana (788 px en un móvil de
  390) y el contenido empezaba fuera de la primera pantalla; ahora es la fila de arriba de
  siempre. En la vista de pared de la demo, la leyenda ya no tapa la barra de arriba («setops»,
  la hora de los datos y «Pantalla completa»): la pared empieza debajo de ella. Lo comprueba
  `tests/e2e/demo.e2e.ts` con el navegador a 390 y 760 px.

## Web 0.4.0 — 2026-12-07

- **Vistas: qué partes de la web se ven.** Cada sección y subsección lleva «Editar vista» en su
  cabecera: en ese modo (`?editar-vista=1`, funciona sin JavaScript) cada sección enseña sus
  casillas «Sección», «Datos» y «Explicación», cada pestaña y cada entrada de la barra la suya, y
  lo oculto sale rayado para poder volver a enseñarlo; fuera de él, lo oculto no se pinta (ni se
  calcula). Lo que se oculta vale por patrón de página: quitar la explicación de «Plazas» en la
  configuración de una estación la quita en todas. Hay dos vistas de fábrica, «Todo» (lo enseña
  todo y no se edita) y «Por defecto» (la que se usa si el navegador no ha elegido otra), y se
  pueden crear, renombrar, duplicar y borrar más en Sistema › Vistas (`/sistema/vistas`). Las
  vistas son de la web (migración 41, tablas `vistas` y `vistas_ocultos`) y se ven desde
  cualquier dispositivo; cada navegador recuerda la suya (cookie `setops_vista_activa`) y se
  cambia con el desplegable de la barra lateral, que en la demo también funciona (es un GET).
  Las secciones de todas las páginas pasan por el componente compartido `Seccion`, con su
  explicación (`ayuda`) aparte de sus datos.
- **Especies y recetas, en una sola página.** Las pestañas «Recetas» y «Especies» de Cultivos
  se juntan en «Especies y recetas» (`/recetas`): cada especie, plegada, con su ficha y debajo
  sus recetas (la predefinida y las propias que usan su perfil de fructificación), cada una con
  «Empezar un cultivo» y «Crear una receta a partir de esta». Un índice arriba dice cuántas
  recetas tiene cada especie; se abren solas las que tienen recetas propias. Las propias con
  perfiles propios van en «Recetas sin especie», y «Nueva receta» sigue en el panel derecho.
  `/especies` redirige a `/recetas`, y sus anclas (`/especies#girgola`) llevan a la especie.
- **Sin migas de pan.** Las páginas ya no llevan la línea «Cultivos › Gírgola otoño» encima de
  la cabecera: dónde estás lo dicen la barra, la cabecera con su pestaña marcada y el título de
  la pestaña del navegador (el de una acción rápida dice ahora cuál es).
- **«Configuración» y «Placa y composición» de una estación, más claras.** Sin migas también en
  sus subsecciones; sus páginas de eventos, quitar, etiqueta y armado llevan la cabecera de la
  estación con la pestaña de la que cuelgan marcada. Configuración va en una columna, de lo que
  más se toca a lo que se pone una vez (consignas; luz, aire y bomba; plazas; instalación,
  ahora plegada; nombre y token), y en el móvil ya no se sale de la pantalla por el desplegable
  de perfiles. Placa y composición va a todo el ancho: la tabla de salidas ya no se corta ni
  estira las filas, el esquema se ve entero, en el móvil salidas y sensores van en fichas, y el
  formulario pone una ficha por salida, titulada y en columnas, con «Qué la conmuta». El
  supuesto del esquema ya no manda a «Configuración → Instalación» a declarar los conmutadores.

## Web 0.3.0 — 2026-12-07

- **«Lo último» se puede marcar como visto.** En el panel de inicio, cada entrada lleva
  «Marcar como visto» y la sección «Marcar todo como visto»: lo visto deja de salir y entra lo
  siguiente. Se guarda en la base (es de la web, no del navegador); en `/actividad` todo sigue
  saliendo.
- **Gráficos de tamaño razonable en pantallas anchas.** Las gráficas y el esquema de conexión
  crecían con el ancho de la página (en un monitor de 2560 px, el esquema medía más de 2 m de
  alto en pantalla): ahora tienen un ancho máximo (`--ancho-max-grafica`,
  `--ancho-max-esquema`), sin deformarse; la impresión y el móvil no cambian.
- **Web: barra lateral más corta.** Flujo de fases, Recetas y Especies pasan a ser pestañas
  de Cultivos (con sus direcciones de siempre); «Comparar» se une a «Todos» (con dos a cuatro
  cultivos marcados, la comparación sale en la misma página, y `/cultivos/comparar` redirige
  allí); una receta nueva se crea en el panel derecho de Recetas; la lista `/placas` se quita
  (la placa se mira desde su estación; la dirección redirige a Estaciones), y «Todas» las
  estaciones solo sale en la barra sin ninguna o con cinco o más. El orden propio de la barra
  guardado en el navegador descarta solo las entradas que ya no existen.
- **Web: «Placa y composición».** La ficha de la placa (`/placas/<id>`) y la subsección
  «Composición» de cada estación son ahora una sola subsección, `/estaciones/<id>/composicion`:
  arriba las salidas y los sensores con su pieza, su pin, su conmutador y su estado; debajo,
  plegados, cambiar la composición, sus cambios, la corrección del SHT45, el consumo, el
  esquema de conexión, el chip y la red y la salud de 30 días. Ya no hay pestaña «Placa»;
  `/placas/<id>` (con sus anclas) redirige allí y `/placas/<id>/esquema.svg` sigue igual.
- **Web: el equipo de las cajas, solo en el inventario.** Una categoría nueva, **Equipo**, con
  una fila por pieza que monta alguna caja (la placa, el SHT45, el SCD40, el flotador y la
  sonda si los lleva y las piezas del catálogo declaradas en su composición), que la web crea y
  pone al día sola al cambiar la composición o dar de alta o quitar una estación. Cada una
  dice cuántas hay en uso y en qué cajas; lo que se apunta son los repuestos y su precio, y
  solo entra en la lista de la compra si se le pone un mínimo. Migración 40.

## Web 0.2.0 — 2026-12-07

Primera versión publicada de la web (la 0.1.0 nunca se publicó).

- **Instalar y actualizar**: `instalar.sh` deja la web funcionando con Docker Compose
  (`instalacion/docker-compose.yml` y `.env.ejemplo`, en cada GitHub Release de la web)
  preguntando lo justo. Una vez al día la web pregunta a la API pública de GitHub si hay una
  versión nueva (sin enviar ningún dato; `SETOPS_BUSCAR_VERSIONES=no` lo apaga), avisa
  arriba y en `/sistema#version` enseña sus novedades. Con el **actualizador** (contenedor
  opcional, sin puertos, con token) un botón la instala: copia de la base, imagen nueva,
  comprobación de salud y, si no arranca, vuelta sola a la anterior con la copia; también
  «Volver a la versión anterior». Baja además el firmware de la release, comprobado con
  `SHA256SUMS`, a `SETOPS_FIRMWARE_DIR` para que las estaciones se actualicen. Sin Docker,
  `scripts/actualizar.sh`. `/api/salud` dice la versión. Imágenes para amd64 y arm64.
- **Modo demo** (`SETOPS_DEMO`): la misma imagen sirve una demo pública con datos de
  ejemplo y dos estaciones simuladas dentro del proceso, en una base propia desechable que
  se resiembra cada madrugada (ignora `SETOPS_DB` y `DATABASE_URL`). La portada es una
  página de promoción (qué hace, vistas en vivo, cómo instalarlo) y el panel pasa a
  `/inicio`; se entra sin contraseña, una leyenda fija dice en todas las páginas que es una
  demo y no se puede modificar nada: el servidor rechaza toda petición que no sea GET o HEAD
  y `/api/copia`, y los botones lo avisan. Demo en https://setops.devenirmovimiento.es.
- Corregido: la subsección «Composición» de una estación daba «Algo ha fallado» en cuanto
  tenía una pieza guardada.

- **Composición de las estaciones** (con el firmware 0.21.0): cada estación se arma con las
  piezas que haya y crece con el tiempo.
  - **Qué conmuta cada salida**: formulario con las piezas del catálogo (MOSFET, relé
    KY-019 activo a nivel alto, relé activo a nivel bajo, SSR), columna «Conmutador» en la
    ficha de la placa y esquema que dibuja lo que hay de verdad. «Potencia del ventilador»
    se desactiva si el ventilador va en un relé.
  - **Subsección «Composición»** de cada estación: salidas y sensores con su pieza, su
    función, su pin (de los libres que da la placa) y su conmutador; añadir y quitar
    salidas (atomizadores, ventiladores, calentadores, luz, ventilador interior, bomba);
    historial de cambios con enlace a probar cada salida cambiada (migración 38). Catálogo
    de conmutadores, cargas y sensores con consumo, tensión, diodo y notas de montaje.
  - **Armado**: `/cableado` pasa a ser un configurador (piezas por salida, salidas
    añadidas, sensores, validación de pines) con lista de materiales, presupuesto de
    corriente con la fuente y el fusible recomendados, esquema, tabla de cables y pasos de
    montaje, para imprimir; «Partir de mi estación», y «Armado» en la subsección
    «Composición». Preajuste y esquema «Con relés KY-019», el de las cajas del proyecto.
  - **Hora, luz, recirculación y bomba**: el recolector pone la hora a las placas (con el
    próximo cambio de horario de `SETOPS_TZ`); sección «Luz, aire y bomba» en
    «Configuración» con el horario de la luz, la recirculación, los límites de la bomba y
    «Rearmar la bomba»; alertas `bomba_bloqueada` y `sin_hora` (`SETOPS_ALERTA_BOMBA_MIN`,
    `SETOPS_ALERTA_SIN_HORA_MIN`). Una bomba no se monta sin flotador.
  - **Salidas añadidas en todas partes**: prueba de salidas con el máximo de cada función,
    estado, explicación de cada motivo, integraciones y Home Assistant; su actividad, su
    consumo y su histórico (migración 39), y las alertas y el mantenimiento por función.
  - Simulador: `/api/composicion`, `/api/hora`, `/api/funciones` y
    `/api/rellenado/rearmar`, con `--sin-composicion`, `--sin-salidas-extra`, `--sin-hora`,
    `--salida-extra` y `--flotador-roto`.
- Navegación por secciones y subsecciones, sin el conmutador «Día a día / En profundidad»:
  cada sección enseña primero lo necesario para el día a día y lleva lo demás a sus
  subsecciones. Todas las secciones usan una cabecera reutilizable (`CabeceraSeccion`) que
  se queda pegada arriba, con las pestañas de sus subsecciones; con las flechas ← y → se
  pasa a la anterior o a la siguiente. Cada estación tiene una sola entrada en la barra
  lateral, y lo que antes estaba en «Estaciones» y en «Mantenimiento y configuración» son
  subsecciones suyas: Ahora, Histórico, Diagnóstico (nueva: dirección, MAC, firmware, VPD,
  punto de rocío y diagnóstico de la placa), Mantenimiento, Configuración (con las plazas),
  Registro y la ficha de su Placa. Un cultivo: Resumen, Diario, Fases, Rendimiento y clima y
  Ajustes (con «Caja y traslado»). Cultivos: En curso y Todos (`/cultivos/todos`, con los
  cerrados, comparar y el CSV), Diario, Comparar y Etiquetas. La barra lateral propone una
  estructura nueva (Día a día, Cultivos, Estaciones y Gestión) y cada dispositivo la puede
  reordenar arrastrando entradas y grupos, o con Alt+Mayús+↑/↓, con «Restablecer el orden»
  para volver a la de fábrica (cookie `setops_orden_nav`). «Empezar un cultivo», «Anotar» y
  la configuración del explorador de gráficas pasan al panel derecho, que solo se abre
  cuando hace falta. Se van la cookie `setops_vista`, el parámetro `?vista=` y el atajo `M`.
- Cierre de las olas 12 a 17: los datos de demostración (`npm run sembrar`) llenan las
  pantallas nuevas (receta con oleadas y un cultivo en su segunda vuelta, linaje, fotos,
  tareas de todos los tipos y urgencias, inventario con algo bajo mínimos, reglas con
  disparos y papelera), un recorrido de extremo a extremo por cada flujo nuevo con esos datos
  (`tests/e2e/recorridos.e2e.ts`), y `docs/api.md`, `docs/api-web.md`, `docs/hardware.md`,
  `docs/problemas.md` y `web/README.md` al día con lo que de verdad responden el firmware y la
  web y con la ficha y el esquema de cada placa.
- Accesibilidad: auditoría automática en `npm run test:e2e` (axe-core y reglas propias sobre
  el HTML de más de cuarenta pantallas, en los dos temas y los dos modos, y en el navegador
  con estilos y con los modales abiertos). Atajos de teclado (`G` y otra tecla para ir a
  las secciones, `B` buscar, `N` anotar, `T` apuntar una tarea, `M` cambiar de modo, `P`
  plegar la barra, `?` la hoja con todos), que no actúan en los campos y se apagan en
  Sistema. El foco vuelve a su sitio al cerrar la búsqueda, una confirmación o la hoja de
  atajos, y entra en el panel derecho al abrirlo. «Trasladar» se ve en cada cultivo del
  panel también con ratón y teclado, «más contraste» del sistema oscurece el texto
  secundario y los bordes, y una declaración de accesibilidad en la ayuda.
- Ayuda contextual, primer uso y estados vacíos: en la portada, con la web recién
  instalada, los primeros pasos (dar de alta una estación, comprobar sus sensores, altitud y
  calibración del CO₂, empezar un cultivo, canal de alertas, copias y contraseña), cada uno
  hecho o pendiente según los datos y con su botón; se descartan y desaparecen solos al
  terminar. Botón «?» junto a los términos (VPD, punto de rocío, banda, ráfagas, «manda en la
  caja», eficiencia biológica, oleada, autocalibración del CO₂, pausa y fuera de servicio…)
  que despliega su definición sin ratón ni JavaScript; glosario y «cómo se hace» en
  `/sistema/ayuda`, de la misma fuente (`src/lib/glosario.ts`), con enlace a
  `docs/problemas.md`. Las pantallas vacías dicen para qué sirven y ofrecen la primera acción,
  y distinguen «todavía» de «con este filtro» y de «no se puede ahora». Novedades de la
  versión instalada en `/sistema/novedades` y un aviso discreto tras actualizar
  (`scripts/publicar.sh` mete `CHANGELOG.md` en la imagen). Textos unificados (fase y no
  «paso», «sus consignas» y no «el perfil», «la estación no responde»; errores que dicen
  qué hacer) y apartado «Contraseña de acceso» en `/sistema`.
- Acciones rápidas en el móvil: un botón fijo abajo abre una hoja con anotar, foto (abre la
  cámara), cosecha (peso y oleada con teclado numérico), tarea hecha, pausar la caja y
  «Rellené el depósito»; cada una en una sola pantalla (`/rapido`, que es también lo que abre
  el botón sin JavaScript), eligiendo antes el cultivo o la caja si hay varios (el último
  usado primero, o el de la página de la que se viene) y con confirmación y «Deshacer».
  Navegación inferior en el móvil (Panel, Tareas, Cultivos, Estaciones y «Más», que sustituye
  al «Menú» de arriba); en pantallas táctiles, «Trasladar» en cada cultivo del panel y el «+»
  del calendario a la vista.
- Vista de pared (`/pared`, enlazada desde el panel de inicio) para dejarla abierta en una
  tablet o un monitor junto a las cajas: sin barra lateral, una columna por caja con las
  tres medidas en cifras grandes y su estado en palabra y forma, lo encendido y el cultivo
  que manda con su fase, día y avance; lo urgente arriba (caja sin respuesta, depósito sin
  agua, alertas, pausa y fuera de servicio) o «Todo en orden» con la hora del último dato;
  tareas de hoy y próximo cambio de fase abajo. Rota entre grupos si no caben las cajas,
  pide que no se apague la pantalla (Wake Lock), dice en grande si pierde la web y se mueve
  unos píxeles cada minuto. `?tema=` y `?cajas=` en la URL; oscuro por defecto.
- Centro de actividad (`/actividad`, «Actividad» en la barra): una línea de tiempo de todas
  las cajas y cultivos (alertas, conexión, reinicios, consignas a mano, por fase y por
  ciclo, pausa y servicio, fases, diario, tareas, traslados, inicio y cierre de cultivos,
  firmware, copias de seguridad y reglas), por días y con páginas por cursor, sacada de las
  tablas que ya había sin copiar nada. Filtros en la URL (tipo, solo lo importante, caja,
  cultivo, fechas y texto), resumen de las últimas 24 h, «Nuevo desde tu última visita» con
  su marca en la barra y el bloque «Lo último» en el panel. Las copias de seguridad quedan
  apuntadas en una tabla nueva, `sucesos_web` (migración 37).
- Integraciones (`/sistema/integraciones`): estado de la API de lectura (si hay
  `SETOPS_API_TOKEN`, sin enseñarlo) y generador del paquete de Home Assistant con sensores
  `rest` de cada estación dada de alta (medidas con su `device_class` y unidad, cada salida
  instalada como sensor binario, conexión, cultivo y fase, alertas y tareas), con el token
  como `!secret` e identificadores sacados de la MAC; también el `scrape_config` de
  Prometheus y una tarjeta de Lovelace de ejemplo, con «Copiar» y «Descargar». La API de
  lectura suma `GET /api/v1/cultivos`, `/api/v1/alertas` y `/api/v1/resumen`, y el detalle de
  una estación trae la fase de sus cultivos, el próximo cambio y los sensores opcionales
  (`sustrato`, `deposito`).
- Actualización en vivo sin recargar: las pantallas con datos en vivo (portada, estaciones,
  ficha de una estación y de su placa, «Cómo va» de un cultivo) se refrescan cuando el
  servidor avisa por un flujo de eventos (`GET /api/eventos`, solo con sesión) de una
  lectura nueva, un cambio de conexión, una alerta o un cambio hecho desde otra pestaña, y
  no piden nada si no lo hay. Si el flujo no se puede abrir o se corta, vuelven al refresco
  cada 5 s y reintentan con espera creciente; el indicador dice «En vivo» o «Se actualiza
  cada 5 s», y la pausa funciona igual.
- Reglas (`/reglas`): «cuando pase esto, haz esto», definidas por la persona con un
  formulario. Condición: una medida por encima o por debajo de un valor, o fuera de consigna,
  durante un tiempo; una salida encendida más de un tiempo o sin encenderse; un suceso (caja
  sin respuesta, reinicio, sin agua, entrada en una fase, cosecha, incidencia); N días en una
  fase; o N días desde el inicio del cultivo o de una fase. Ámbito: una caja, un cultivo o
  todos. Acciones: crear una tarea, mandar un aviso por los canales o anotar en el diario;
  ninguna enciende, apaga ni cambia consignas. No se repiten hasta que la condición deja de
  cumplirse con un margen, más un tiempo mínimo entre disparos; cada disparo queda en su
  registro. Se pausan, se duplican y se prueban contra los últimos 7 días sin ejecutar nada,
  con tres plantillas de partida. Las evalúa el recolector una vez por minuto, solo en el
  proceso que tiene el cerrojo. Migración 36.
- Ciclo día y noche de consignas: un perfil propio puede llevar una variante de noche con sus
  horas (en `SETOPS_TZ`), y el planificador pone a cada hora la que toca en la caja cuyo
  cultivo manda, por estado (se recupera tras reiniciar la web y no repite escrituras) y con un
  evento por cambio de tramo. Un cambio de fase a media noche aplica la noche del perfil nuevo;
  un cambio a mano no se pisa hasta el siguiente tramo, con «Volver al ciclo ya» en el panel;
  con la caja en pausa o fuera de servicio espera, y se para si su cultivo deja de mandar, se
  cierra o se traslada. El panel y «Cómo va» dicen qué tramo está en vigor y enseñan los dos
  juegos; la franja de consigna de las gráficas va en escalones. Los predefinidos de
  fructificación traen una noche prudente desactivada. Límite: el horario vive en la web; con
  la web parada, la caja se queda con las últimas consignas que recibió. Migración 35.
- Asistente para empezar un cultivo e informe de cierre: `/cultivos/nuevo` da de alta un
  cultivo paso a paso (qué, cómo, dónde, con qué y resumen), con el nombre propuesto, las
  recetas recomendadas para la especie y su calendario, las cajas con plazas libres y si sus
  consignas casan, el gasto de insumos y, antes de crear nada, los cambios de fase, las
  tareas y las consignas que se van a programar; funciona sin JavaScript y «Atrás» no pierde
  nada. El formulario de siempre queda como «Alta rápida». Al cerrar un cultivo se dice el
  motivo y una valoración, y se abre su informe de cierre (`/cultivos/<id>/informe`, también
  desde Comparar y Rendimiento): ficha, cosechas por oleada y eficiencia, clima por fase con
  gráficas, línea de vida, incidencias, notas y fotos, consumos y coste, listo para imprimir
  o guardar como PDF. Migración 34.
- Diario con galería, comparación de fotos y búsqueda: la pestaña Diario de un cultivo
  tiene una galería de sus fotos por fecha y por fase, con su día de cultivo, y un visor a
  pantalla completa (flechas, Escape, deslizar en el móvil) que enseña la anotación y el
  clima de la caja en ese momento; «Ver la evolución» las pasa solas. Dos fotos se
  comparan lado a lado o con un deslizador (`?comparar=a,b`). Las fotos nuevas llevan
  miniatura, hecha en el navegador al subirlas. Las anotaciones admiten etiquetas libres
  con autocompletado, que también cumplen la marca de un hito de receta. El diario se
  busca por tipo, texto, fechas, etiqueta y «solo con fotos», también el de todos los
  cultivos a la vez en `/cultivos/diario`. Migración 33.
- Trazabilidad: un cultivo puede decir de dónde sale (de otro cultivo, inoculado o como
  división, o de un lote externo con proveedor, referencia y fecha), sin ciclos, y su
  resumen enseña la ascendencia y la descendencia con enlaces. Un cultivo contaminado
  avisa de sus hermanos y ofrece crearles una tarea de revisión. `/rendimiento` y
  Comparar agrupan por linaje o por lote de origen. Etiquetas imprimibles con QR para
  cada cultivo y cada estación (`/cultivos/<id>/etiqueta`, `/estaciones/<id>/etiqueta` y
  la hoja `/cultivos/etiquetas`), en adhesivas A4 comunes o papel para recortar; el QR lo
  genera la propia web, con la dirección de la página o la fijada en `/sistema`, y abre el
  cultivo con Anotar, Hacer una foto y Apuntar una cosecha delante (migración 32).
- Editor visual de recetas y flujo con ramas: `/flujo` y la pestaña Fases dibujan el grafo
  de cada receta (fases por niveles, de arriba abajo en el móvil, y flechas con su
  condición; las vueltas, como arcos discontinuos con ↺). Al arrastrar un cultivo se
  destacan las fases a las que lleva la suya, y soltarlo en otra avisa de que se salta el
  flujo; las salidas a mano tienen su botón en cada tarjeta. En `/recetas`, las propias se
  editan sobre el dibujo (añadir, renombrar, mover y quitar fases, unirlas y elegir cada
  condición), con los errores y avisos a la vista y «Deshacer»; el formulario, que
  funciona sin JavaScript, edita también las transiciones. Las predefinidas se pueden
  duplicar para adaptarlas, y cada receta enseña la vista previa de su calendario.
- Recetas con ramas, bucles y condiciones de paso: una receta es un grafo de fases con
  transiciones por días, a mano o al anotar un hito (una cosecha, o una anotación de un
  tipo o con una marca como «primordios»); una fase puede tener varias salidas y volver a
  una anterior con un máximo de vueltas. El planificador programa solo el camino por días
  y lo demás se resuelve al anotar o al pulsar; el cultivo guarda su fase y su vuelta
  («Fructificación, 2.ª vuelta»). Nueva predefinida «Gírgola por oleadas». Las recetas y
  los cultivos que ya había siguen igual (migración 31).
- Calendario (`/calendario`, en «Cultivo»): todo lo que tiene fecha, junto, cada tipo con
  su icono, su nombre y su color: cambios de fase programados y, de fondo, la fase de cada
  cultivo; tareas con fecha (vencidas destacadas) y las próximas repeticiones previstas;
  cosechas y la próxima oleada estimada; mantenimiento previsto, e inicio y cierre de
  cultivos. Vistas de mes y de semana (desde el lunes) y agenda en lista (la del móvil),
  con la fecha, la vista y los filtros por tipo, caja y cultivo en la URL. Pulsar un día
  apunta una tarea en él, y una tarea se cambia de día arrastrándola o con «Mover a». Los
  mismos eventos en iCal para suscribirse desde otro calendario
  (`GET /api/v1/calendario.ics`, solo con `SETOPS_API_TOKEN`, que admite en `?token=`), con
  la dirección para copiar en `/sistema`.
- Inventario de insumos y lista de la compra (`/inventario`): cada insumo con su unidad,
  mínimo, precio orientativo y notas, partiendo de una lista sugerida; las existencias salen
  de las entradas, salidas y ajustes apuntados. Al bajar de su mínimo se crea una tarea de
  compra (una mientras siga pendiente), que al hacerla apunta lo comprado; la lista de lo
  que falta se copia o se imprime. El alta de un cultivo descuenta lo que gasta (con el
  consumo habitual de la receta y el peso del sustrato propuestos), el mantenimiento del
  filtro y de los discos ofrece descontar el repuesto y el resumen del cultivo enseña su
  coste en insumos, sumado a la energía si hay precio del kWh. Exportación a CSV.
  Migración 30.
- Tareas que se crean solas y avisan: cada fase de una receta puede llevar tareas
  plantilla (título, tipo, día desde el inicio de la fase y repetición) que se crean al
  entrar el cultivo en ella, al empezarlo, a mano o por el planificador, sin duplicarse; al
  salir de la fase, las que aún no tocaban van a la papelera. Las recetas predefinidas traen
  las suyas (revisar la contaminación los días 3 y 7 de incubación, abrir la bolsa al
  fructificar…). Un aviso de mantenimiento vencido ofrece «Crear tarea» (una por aviso) y
  hacerla ofrece apuntar el mantenimiento. Resumen diario de las vencidas y las de hoy por
  los canales de alerta, a la hora elegida en `/sistema`; contador de vencidas y para hoy
  junto a «Tareas» en la barra lateral, y `GET /api/v1/tareas`. Migración 29.
- Tablero de rendimiento y cosechas (`/rendimiento`, «Rendimiento» en la barra lateral):
  indicadores del mes y del año, eficiencia, gramos por oleada, oleadas, días hasta la
  primera cosecha e incidencias por especie, receta o caja (sin media cuando un grupo
  tiene pocos cultivos), tabla de cada cultivo con su CSV, curvas de cosecha acumulada,
  cosechas por semana o por mes apiladas por especie, eficiencia frente al tiempo en
  consigna durante la fructificación (descriptiva) y una estimación explicada de la
  próxima oleada. Filtros por fechas, especie y caja en la URL.
- Actividad del micelio estimada por el CO₂: la velocidad a la que sube el CO₂ de la caja
  con el ventilador parado (ppm/min), un indicador indirecto de lo activo que está el
  cultivo. Por cada tramo entre ventilaciones se ajusta una recta, sin los primeros minutos
  tras ventilar y descartando los tramos cortos, con huecos, cerca del aire de fuera o del
  máximo del sensor; por hora se guarda la mediana (tabla `micelio_hora`, migración 28), al
  cerrar cada hora y hacia atrás con el histórico que haya, antes de que la retención lo
  borre. Se ve en «Rendimiento y clima» de un cultivo (toda su vida, con fases, cosechas y
  traslados marcados), en su «Cómo va» (la tendencia de los últimos días en una frase, con
  su minigráfica) y como magnitud del explorador de gráficas. La pantalla explica que sirve
  para comparar un cultivo consigo mismo, no como medida absoluta, y que con varios
  cultivos en una caja es la actividad de la caja. No cambia el control ni las alertas.
- Actividad de los actuadores, agua y energía: cuánto trabaja cada salida (tiempo
  encendida, encendidos, ciclo de trabajo y duración media), por día en barras y en total,
  como bloque «Actividad» del histórico de cada estación (en profundidad), como tipo de
  gráfica del explorador (`/graficas?tipo=actividad`) y resumida en el informe semanal. Con
  la potencia de cada salida y el caudal de los atomizadores, que se ponen en la ficha de la
  placa (`/placas/<id>#consumo`), estima la energía y el agua por día, por periodo y por
  cultivo (lo de cada caja, a partes iguales entre los cultivos que la compartían), y con el
  precio del kWh de Sistema, el coste; todo marcado como estimación y con su dato de partida.
  El ventilador con PWM cuenta según la potencia a la que giraba (columna nueva
  `ventilador_carga`). Dice cuántos días dura el depósito al ritmo del periodo y destaca la
  salida que no paró en todo un día o que no se encendió cuando su variable la pedía.
  Migración 27.
- Mapa de calor por día y hora y distribución, dos tipos de gráfica nuevos en el explorador
  (`/graficas`), enlazados desde el histórico de cada estación y desde «Rendimiento y clima»
  de un cultivo. El mapa pone un día por fila y una hora por columna, con la media de esa
  hora de humedad, temperatura, CO₂ o VPD, coloreada por su valor o por dónde cae respecto
  a la consigna que había (dentro, por encima o por debajo): se ve, por ejemplo, que la
  caja se seca siempre a media tarde. La distribución es un histograma de cada magnitud con
  la franja de consigna, la mediana, los percentiles 5 y 95 y el porcentaje del tiempo
  dentro, por encima y por debajo; en un cultivo, uno por fase, con los mismos ejes. La
  escala es de un solo tono y se lee en claro, en oscuro y con daltonismo; cada celda dice
  su valor al señalarla o enfocarla, y las dos gráficas tienen leyenda y tabla.
- Línea de vida de un cultivo, en su pestaña «Rendimiento y clima»: toda su historia sobre
  un mismo eje de tiempo, del inicio a hoy o al cierre, en bandas alineadas. Las fases (las
  programadas que aún no han llegado, con trazo discontinuo), las cajas por las que pasó,
  las cosechas, incidencias, notas y fotos del diario, cuánto de cada día estuvo la humedad,
  la temperatura y el CO₂ en consigna, y sus tareas. Cada elemento lleva a su detalle (la
  anotación en el diario, la pestaña Fases, o el explorador de gráficas con ese cultivo y
  esas fechas); un cultivo largo se acerca y se desplaza, en el móvil se lee en vertical, y
  debajo va la misma historia en una tabla cronológica.
- Explorador de gráficas (`/graficas`, «Gráficas» en la barra lateral): varias estaciones
  en la misma gráfica (o una gráfica por caja con el mismo eje de tiempo), o un cultivo
  entero con sus estancias en cada caja; humedad, temperatura, CO₂, VPD, punto de rocío,
  temperatura del sustrato y la actividad de cada salida; rangos rápidos o entre dos
  fechas, con la resolución (lecturas, medias horarias o diarias) elegida por el servidor
  y un tope de puntos. Se acerca arrastrando sobre la gráfica o con botones que también
  valen con teclado y sin JavaScript; las anotaciones del diario, los cambios de fase, los
  traslados y las alertas salen como marcas con su texto; todo el estado va en la
  dirección, y lo que se ve se exporta a CSV y cada gráfica a PNG o SVG. Enlazado desde el
  histórico de cada estación y desde «Rendimiento y clima» de cada cultivo.
- Corrección de calibración del SHT45 desde la ficha de la placa (`/placas/<id>`, al final
  del bloque «Sensores», con un firmware 0.20.0 o posterior): un formulario para poner lo
  que se suma a la humedad y a la temperatura, que enseña lo que mide el sensor, la
  corrección en uso, lo que publica ya corregido y, mientras se escribe, lo que daría con
  el valor nuevo. Con dos o más cajas da como pista la diferencia media con cada una en los
  últimos 30 días (la del bloque «Salud»), y avisa de que lo fiable es contrastar los dos
  sensores en el mismo aire. El cambio queda en los eventos de la estación con el valor
  anterior y el nuevo: el histórico guarda el valor corregido, y ese evento explica el
  escalón en la gráfica. Con un firmware anterior, la ficha dice por qué no hay formulario.
  El simulador la reproduce (`--sin-correccion` imita un firmware sin ella y
  `--sesgo-sht45` un sensor que mide de más).
- Salud de cada placa a lo largo del tiempo: la ficha de `/placas/<id>` gana el bloque
  «Salud», con los últimos 30 días. Por sensor (SHT45, SCD40 y la sonda del sustrato si la
  hay), el porcentaje de lecturas válidas, los fallos y las recuperaciones que vio el
  recolector, cuántos huecos de más de 5 minutos hubo y el más largo (en profundidad, los
  tres más largos con su causa: el sensor no daba dato, o la web no recibió lecturas de la
  caja); aparte, los fallos y recuperaciones del bus I²C. La señal WiFi va en una gráfica
  (media de cada hora, con su tabla), con los reinicios de la placa marcados y listados con
  su motivo, y las veces que la estación dejó de responder. Con dos o más cajas, compara
  sus lecturas en las horas en que las dos estaban en consigna con el mismo objetivo y
  señala, como indicio y no como diagnóstico, una diferencia sostenida de humedad,
  temperatura o CO₂. La señal por minuto ya se guardaba; la migración 26 la añade a los
  resúmenes por hora (y completa los que ya había con las lecturas que queden), para que
  la gráfica no dependa de la retención.
- Deshacer y papelera: borrar una tarea o una anotación del diario, o cancelar un cambio
  de fase, ya no pregunta. Sale abajo un aviso («Tarea borrada. Deshacer») durante 8
  segundos, que se puede cerrar y que los lectores de pantalla anuncian, y lo borrado va a
  la papelera (`/sistema/papelera`, enlazada desde «Sistema»), de donde se recupera durante
  30 días o se borra del todo; después se borra solo, en el mantenimiento diario. Mientras
  está en la papelera no cuenta en ninguna lista, total, gráfica, búsqueda ni exportación,
  y las fotos de una anotación se conservan hasta que se borra de verdad. Un cambio de fase
  recuperado vuelve a quedar pendiente (si su cultivo sigue en curso y su hora no pasó
  hace más de 24 h). Lo que no se puede deshacer (borrar un cultivo, quitar una estación,
  una foto suelta, borrar del todo) sigue pidiendo confirmación. Funciona sin JavaScript.
  El aviso es un componente nuevo del catálogo (`AvisoTemporal`). Migración 25
  (`borrada_en` en tareas, anotaciones y programaciones), que se aplica sola.
- Paleta de comandos y búsqueda global: Ctrl+K (⌘K en Mac) o «Buscar», arriba de la barra
  lateral, abren un buscador que encuentra cultivos (en curso y cerrados), estaciones,
  tareas, recetas, especies, anotaciones del diario (por su texto) y las páginas de la web
  por su nombre, y ofrece las acciones frecuentes: empezar un cultivo, apuntar una tarea,
  anotar en un cultivo en curso y abrir las consignas de una caja. No distingue mayúsculas
  ni acentos, agrupa los resultados por tipo con lo buscado resaltado y se maneja entero
  con el teclado (flechas, Intro y Escape; combobox con lista para los lectores de
  pantalla). La búsqueda se resuelve en el servidor y solo con sesión; `/buscar?q=…` da lo
  mismo como página, sin JavaScript. Las tareas pendientes, las recetas y las anotaciones
  tienen ahora su ancla, y la fila a la que se llega queda marcada.
- Esquema de conexión de cada estación, en su ficha de «Placas» (`/placas/<id>#esquema`):
  se dibuja de su configuración real (qué salidas tiene instaladas, su pin, un MOSFET o un
  relé según su polaridad, el ventilador por PWM, el flotador del depósito y la sonda del
  sustrato), no por variante; lo que la caja no tiene no sale. Encima va el estado en vivo
  (cada sensor, si responde; cada salida, encendida o apagada y por qué; el bus I²C, con
  las direcciones que contestan), siempre con texto y símbolo además del color. El dibujo y
  la tabla de conexiones están enlazados: señalar o enfocar un cable, un sensor o una
  salida resalta su fila, y al revés, también con el teclado. Si lo configurado y lo
  detectado no cuadran (un sensor que no responde, una dirección I²C desconocida, una
  salida en un pin que usa otra cosa), lo dice encima del dibujo con dónde mirar. El SVG se
  puede descargar o abrir solo para imprimirlo (`/placas/<id>/esquema.svg`). `/cableado`
  sigue como referencia genérica y enlaza a las fichas. El generador de
  `src/lib/cableado/` dibuja ahora cualquier configuración; las variantes son casos suyos
  y `docs/esquemas/` no cambia.
- Tabla de datos reutilizable (`Tabla` y `TablaDatos`): ordena por columna (con
  `aria-sort`), filtra por texto y por el valor de una columna, pagina con tamaño de página
  elegible y lleva columna de acciones y estado vacío. El orden, el filtro y la página van
  en la URL y los resuelve el servidor, así que funciona sin JavaScript y el enlace se
  puede compartir; en el móvil cada fila es una ficha. La usan ya la lista de cultivos (los
  cerrados se buscan, se filtran por estación y se paginan; `?orden=eficiencia` sigue
  valiendo), los eventos de una estación (orden por fecha o gravedad, filtro por gravedad y
  texto, 25, 50 o 100 por página) y las tareas hechas de `/tareas`, que ya no son solo las
  20 últimas. Está en el catálogo de componentes.
- Sección «Placas» (`/placas` y `/placas/<id>`, en la barra lateral bajo «Mantenimiento y
  configuración»): el hardware de cada estación en un solo sitio. La lista da de cada placa
  el chip, la IP, el firmware, el tiempo encendida, la señal WiFi con palabras, cuántos
  sensores responden y cuántas salidas tiene; la ficha, tres bloques: la placa (chip, red y
  diagnóstico), sus sensores (configurado, detectado, dirección I²C o pin, serie, última
  lectura con su hora y fallos, más las direcciones I²C desconocidas) y sus salidas (pin,
  polaridad, PWM, instalada, estado y motivo, con el enlace a «Probar las salidas»). Avisa
  de un sensor sin respuesta, de la señal floja y del firmware atrasado. Con la estación
  desconectada o con un firmware sin la capacidad `placa` enseña lo que la web ya sabe y
  dice qué falta y por qué. La ficha se pide a la placa como mucho una vez por minuto.
- Cliente de la ficha de la placa (`ClienteEstacion.placa()`, `GET /api/placa`), con su
  validación, y el simulador la responde igual que el firmware (`--sin-placa` imita uno
  anterior al 0.19.0). Todavía sin pantalla: es la base de la sección «Placas».
- Los estilos, partidos en hojas: `globals.css` es ahora el índice que importa las de
  `src/app/estilos/` (variables, base, estructura, una por familia de componentes, una por
  página y la de móvil, al final) en el mismo orden de antes; ningún estilo cambia. Página
  nueva «Catálogo de componentes» (`/sistema/componentes`, enlazada desde «Sistema»): cada
  pieza compartida de la interfaz con sus variantes y datos de ejemplo.
- «Probar las salidas» ya no pide la contraseña de actualización si la web la tiene
  guardada; si no, se escribe una vez y la web la recuerda.
- Modal de confirmación reutilizable (`dialogo-confirmar.tsx`: `DialogoConfirmar`,
  `useConfirmacion` y `BotonConfirmar`): lo usan los borrados y los arrastres, en lugar del
  `confirm` del navegador. Sin JavaScript, `BotonConfirmar` sigue siendo un desplegable.
- Tareas (`/tareas`): lo que hay que hacer en los cultivos, el mantenimiento de las cajas,
  las compras y la preparación de sustrato. Con fecha, repetición cada N días, posponer, y
  ligadas a un cultivo o a una estación; se ven también en el panel de inicio, en el
  cultivo y en el mantenimiento de la caja. Migración 24.
- Anotar en el diario: el formulario enseña solo los campos del tipo elegido y, tras anotar
  una cosecha, vuelve entero a «Nota» (antes el peso y la oleada seguían a la vista).
- Animaciones cortas donde explican un cambio: el panel derecho, los resultados de las
  acciones, lo que se despliega, la barra lateral al plegarse y los arrastres. Respetan
  «reducir movimiento».
- Las fases como un flujo. Página nueva «Flujo de fases» (`/flujo`): cada receta dibujada
  como sus pasos, con los cultivos en curso colocados en el paso en el que están. Un cultivo
  cambia de fase arrastrándolo a otro paso (o con «Pasar a la fase…» en su pestaña Fases, que
  dibuja también su receta): se cancelan sus cambios de fase pendientes y se reprograman
  desde ese paso, hacia delante o hacia atrás, también a otra receta.
- El Resumen de un cultivo empieza por «Cómo va»: el clima de su caja ahora, su fase con el
  avance, cuánto de las últimas 24 h ha estado en consigna y lo último anotado.
- Con menos de cinco cultivos en curso, cada uno tiene su entrada en la barra lateral.
- El panel derecho cambia de ancho arrastrando su borde y lo recuerda en el navegador.
- Actualizar el firmware de una estación con un clic o sola. Con `SETOPS_FIRMWARE_DIR`, la
  web ofrece el `setops-firmware-X.Y.Z.bin` más nuevo de esa carpeta a las estaciones que
  tienen una versión anterior: aviso arriba en sus páginas y botón «Actualizar a la X.Y.Z»
  en «Firmware». La web puede recordar la contraseña de actualización de cada estación
  (migración 23) y, si se marca «Actualizar sola», las actualiza ella cuando hay versión
  nueva, de una en una y sin tocar una caja en pausa o con una prueba en marcha.
  `SETOPS_OTA_AUTO=no` lo apaga. Subir un archivo a mano sigue estando.
- La página de un cultivo se reparte en cinco subpáginas con pestañas: Resumen
  (`/cultivos/<id>`, con la anotación rápida y su caja), Diario (`/diario`), Fases
  (`/fases`), Rendimiento y clima (`/rendimiento`) y Ajustes (`/ajustes`: cerrar, editar y
  borrar). Los enlaces antiguos con ancla llevan a la subpágina nueva.
- Borrar un cultivo (Ajustes, en profundidad, con confirmación): para limpiar los de
  prueba. Se va con su diario, sus fotos y sus cambios de fase; las lecturas de la caja no
  se tocan.
- Probar las salidas con la caja fuera de servicio, si su firmware es el 0.17.0 o posterior
  (capacidad `prueba_fuera_de_servicio`); con uno anterior los botones siguen desactivados y
  se dice por qué.
- Trasladar un cultivo arrastrándolo: en el panel de inicio, un cultivo se arrastra a otra
  caja con plazas libres; pide confirmación y hace lo mismo que el formulario de traslado.
- Nombre libre para las estaciones: en la web una estación puede llamarse como se quiera
  (mayúsculas, espacios, acentos y símbolos, hasta 60 caracteres), sin tocar la placa, que
  conserva su nombre de red (`setops-<nombre>.local`). Se pone en «Nombre», en la
  configuración de la estación (migración 22). La API de lectura añade `nombre_red`.
- Barra lateral con iconos y plegable: cada entrada lleva su icono (las estaciones, sus
  siglas) y la barra se pliega a solo iconos con el botón ««»; se recuerda en una cookie.
- Barra lateral, panel de cultivos y todo el ancho. La navegación pasa de la cabecera a una
  **barra lateral** a la izquierda con tres grupos: «Cultivo» (Panel, Cultivos, Recetas y
  Especies), «Estaciones» (todas y cada una: cómo está y su histórico) y «Mantenimiento y
  configuración» (el mantenimiento, la configuración y el registro de cada caja, Informes y
  Sistema); en el móvil se pliega tras «Menú». El contenido ocupa **todo el ancho** de la
  pantalla: los bloques, las gráficas y las secciones se reparten en columnas en un monitor
  grande. La portada (`/`) es ahora el **panel de los cultivos en marcha**: un bloque por
  caja con cultivo (su clima y cada cultivo con su día, su fase y su avance, lo siguiente,
  la cosecha y la última anotación), los próximos cambios de fase y las cajas con sitio; la
  lista de estaciones pasa a `/estaciones`. Las pestañas de una estación son solo las de su
  mitad («Ahora | Histórico» o «Mantenimiento | Configuración | Registro»), y Mantenimiento
  sale también en día a día. Nuevo **panel derecho** reutilizable (`?panel=`): las consignas
  de una caja se cambian sin salir del panel de inicio, de la estación o de la página de un
  cultivo, y desde la estación se abren también la instalación y el mantenimiento.
- El panel de una estación se reparte en cinco subpáginas con una lista lateral para pasar
  de una a otra: Ahora (`/estaciones/<id>`), Histórico (`/historico`), Configuración
  (`/configuracion`), Mantenimiento (`/mantenimiento`) y Registro (`/registro`). Antes era
  una sola página con todas las secciones seguidas. La lista es una columna en pantallas
  anchas y botones sobre el contenido en el móvil; marca la subpágina abierta y lista sus
  secciones. Cada subpágina solo carga lo suyo, las migas y el título dicen cuál es, y los
  enlaces antiguos con ancla (`/estaciones/<id>#consignas`) llevan a la subpágina nueva.
- Varios cultivos por caja y traslados. Una estación admite varios cultivos en curso a la
  vez, hasta sus plazas (2 por defecto, de 1 a 8, en «Cultivo» de su panel en profundidad).
  Solo uno manda en las consignas: sus cambios de fase programados aplican su perfil; los
  de los demás solo se anotan en su diario. Un cultivo en curso se puede trasladar a otra
  caja desde la sección nueva «Caja» de su página: conserva su diario y su clima, que sale
  de cada caja mientras estuvo en ella (tabla `estancias`, migración 21), y si va a mandar
  en la caja nueva se lleva las consignas de la de origen. La portada y el
  panel listan todos los de la caja; la API de lectura añade `cultivos` y
  `resumen.cultivos_en_curso` y deja en `cultivo` el que manda.
- Gráficas del histórico: al pasar el ratón o tocarlas, una línea vertical y una etiqueta
  con la hora y el valor del punto más cercano (y el de la segunda serie, si la hay). Es
  una capa cliente sobre el SVG del servidor: sin JavaScript la gráfica no cambia, y el
  resumen en texto y la tabla por horas siguen siendo la alternativa accesible.
- Polaridad de las salidas (firmware 0.16.0, capacidad `polaridad`): bloque «Polaridad de
  las salidas» en los ajustes de la instalación, con una casilla por salida, el aviso de
  que con un relé activo a nivel bajo la carga va al borne NO, una casilla de confirmación
  y la contraseña de actualización (no se guarda). Al guardar, la estación se reinicia. No
  sale con un firmware que la fija al compilar. El simulador guarda el ajuste, pide la
  contraseña y se «reinicia» al cambiarlo; `--reles` arranca con ventilador y calentador
  activos a nivel bajo y `--sin-polaridad` imita un firmware sin el ajuste.
- Textos: los nombres de variables de entorno solo salen en Sistema, que ahora dice también
  la retención de las lecturas y las variables de los recordatorios de mantenimiento; el
  panel y el informe remiten a ella. Sistema ya no manda a quitar una estación desde la
  portada (está en su panel, en profundidad) y la portada dice «el firmware de cada
  estación».
- Potencia del ventilador (firmware 0.15.0, capacidad `ventilador_pwm`): desplegable
  «Potencia del ventilador» en los ajustes de la instalación, de 30 a 100 % en pasos de 5,
  que no sale con un firmware anterior y avisa de que por debajo de cierta potencia el
  ventilador puede no girar. El simulador guarda el ajuste, dice la potencia real en
  `potencia_pct` y el aire que mueve el ventilador escala con ella, en las dos físicas;
  `--sin-ventilador-pwm` imita un firmware sin él.
- Fotos en el diario de cultivo: una anotación puede llevar hasta cuatro (JPEG, PNG o WebP).
  El navegador las reduce a 1600 px y JPEG de calidad 0,8 antes de enviarlas (sin
  JavaScript va el original); el servidor reconoce el tipo por el contenido del archivo y
  rechaza lo que no sea imagen, más de 1,5 MB por foto y la quinta. Se guardan dentro de
  SQLite (tabla `fotos`, migración 20), así que van en la copia de `GET /api/copia` y
  engordan `setops.db`, y se borran con su anotación, su cultivo o su estación. Salen como
  miniaturas en el diario, en los dos modos, con enlace a la foto entera
  (`GET /cultivos/fotos/<id>`, con sesión, `nosniff` y caché privada) y «Borrar…» en dos
  pasos por foto. La página de quitar una estación cuenta las fotos que se borrarán.
- Cosechas por oleada y rendimiento del cultivo: al anotar una cosecha se elige la oleada
  (por defecto la última, o empezar la siguiente), guardada en `anotaciones.oleada`
  (migración 19; las cosechas anteriores quedan «sin oleada»). La sección «Rendimiento» de
  la página del cultivo da en día a día el total y la última oleada, y en profundidad los
  días hasta la primera cosecha (desde el inicio y desde el último cambio de fase), entre
  oleadas y los gramos por día, con una tabla y un gráfico de barras por oleada. Los
  cultivos cerrados de `/cultivos` se pueden ordenar por eficiencia (`?orden=eficiencia`) y
  `anotaciones.csv` trae la columna `oleada`.
- Sonda de temperatura del sustrato (firmware 0.14.0, capacidad `sustrato`): casilla «Hay
  una sonda de temperatura en el sustrato (DS18B20)» en los ajustes de la instalación,
  que no sale con un firmware anterior. La tarjeta de estado enseña «Sustrato» y
  «Sustrato frente al aire» en los dos modos, y la gráfica de temperatura la dibuja como
  segunda serie (raya y punto, con leyenda en texto, resumen y columna en la tabla por
  horas). Se guarda en `lecturas.sustrato_c` y se resume por horas en
  `lecturas_hora.sustrato_c_*` (migración 18), y sale en el CSV como última columna.
  Alerta nueva `sustrato_caliente`: más de 30 °C durante 30 min
  (`SETOPS_ALERTA_SUSTRATO_C`, `SETOPS_ALERTA_SUSTRATO_MIN`); el fallo de la sonda es un
  aviso, no una alerta grave. El simulador la reproduce con `--sonda-sustrato`
  (`f sustrato`, `f calor`). La página Cableado y `docs/esquemas/` traen la variante «Con
  sonda del sustrato».
- Métricas para Prometheus en `GET /api/v1/metricas` (texto 0.0.4): humedad, temperatura,
  CO₂, VPD, conexión, actuadores, alertas, WiFi, tiempo en marcha y antigüedad del dato de
  cada estación, con el mismo acceso que el resto de `/api/v1`. Un valor desconocido no se
  emite. Ejemplo de `scrape_config` en [docs/api-web.md](docs/api-web.md).
- Sensor de nivel del depósito (firmware 0.13.0, capacidad `deposito`): casilla «El
  depósito lleva sensor de nivel (flotador)» en los ajustes de la instalación (en
  profundidad), que no sale con un firmware anterior. Con el depósito sin agua, aviso
  arriba en el panel y en la portada («Depósito: El flotador no detecta agua…»), los
  atomizadores resaltados con su explicación, alerta «depósito sin agua» (que no salta
  con la caja fuera de servicio) y eventos de inicio y de «vuelve a tener agua». El
  simulador lo reproduce con `--sensor-deposito` sobre el agua que ya simulaba
  (`--sin-agua`, `f agua` / `r agua`) y `--sin-deposito` imita un firmware sin él. La
  página Cableado y `docs/esquemas/` traen la variante «Con sensor de nivel».
- Registro de arranques de la placa: con un firmware con la capacidad `registro`, el
  recolector lee `GET /api/registro` en el primer sondeo y cada vez que cambia
  `diagnostico.arranques`, y anota un evento `reinicio` por cada arranque que no hubiera
  visto, con su número, su motivo y lo que duró el anterior; los que pasaron con la web
  apagada se anotan al volver (columna nueva `ultimo_arranque` en `estaciones`, migración
  17). Sección «Arranques» en el panel en profundidad, en el grupo Registro, y alerta
  nueva `reinicios_repetidos` con más de 3 arranques en 24 h
  (`SETOPS_ALERTA_REINICIOS_VECES`). El simulador guarda y sirve el registro, y acepta
  `reinicio [motivo]` en su terminal.
- Mantenimiento de cada caja: sección «Mantenimiento» en el panel (en profundidad) con el
  depósito, el filtro HEPA, los discos de los atomizadores, la calibración del CO₂ y la
  limpieza, cada uno con la última vez, el uso desde entonces (horas de atomizador o de
  ventilador sacadas del histórico, o días) y un botón «Hecho hoy» con nota opcional que
  deja un evento. Al pasar un recordatorio (filtro 500 h, discos 3 000 h, calibración
  180 días y limpieza 30 días, cada uno con su variable `SETOPS_MANTENIMIENTO_*`; el
  depósito, con lo que aguanta el de cada caja) sale un aviso arriba en los dos modos y una
  alerta `mantenimiento` que se notifica por los canales y se resuelve al apuntarlo.
- Informe semanal de cada estación (`/informes?semana=AAAA-Www`, por defecto la última
  semana completa, de lunes a domingo en la zona de `SETOPS_TZ`): tiempo en consigna,
  medias y extremos, VPD, horas de cada actuador, alertas, reinicios, desconexiones y del
  cultivo en curso el día y lo cosechado esa semana. Se enlaza desde Sistema y desde el grupo
  Registro del panel en profundidad. Los lunes a las 08:00 sale además por los canales de
  notificación configurados, un mensaje por estación con `tipo: "informe"`, una sola vez
  (tabla nueva `ajustes_web` y cerrojo de `lider`), y si la web estaba apagada, al arrancar
  dentro de los dos días siguientes. `SETOPS_INFORME_SEMANAL=no` lo apaga.
- Copias de seguridad automáticas de la base de datos, apagadas por defecto: con
  `SETOPS_COPIAS_DIR` la web hace una al día (`SETOPS_COPIAS_HORA`, por defecto 03:30 en
  `SETOPS_TZ`) con `VACUUM INTO`, comprueba su integridad, la guarda como
  `setops-copia-AAAA-MM-DD-HHMM.db` y deja las `SETOPS_COPIAS_GUARDAR` más recientes (14 por
  defecto), sin tocar otros archivos de la carpeta. Si la web estaba apagada a la hora, copia
  al arrancar si la última tiene más de 24 h; con dos procesos, copia solo uno. «Sistema» y
  `GET /api/salud` (`copia`) dicen cuándo fue la última y si falló.
- Cinco alertas nuevas por anomalías, todas de gravedad «aviso» y cada una con su variable
  (`no` la apaga): **sensor congelado** (la humedad o la temperatura repiten el mismo
  valor 45 min con un actuador de esa magnitud encendido, `SETOPS_ALERTA_CONGELADO_MIN`),
  **sensores que discrepan** (más de 3 °C entre el SHT45 y el SCD40 durante 30 min,
  `SETOPS_ALERTA_DISCREPANCIA_MIN`), **CO₂ que no baja** (ventilador encendido más del
  80 % de 30 min sin que baje 50 ppm, `SETOPS_ALERTA_CO2_NO_BAJA_MIN`), **WiFi débil**
  (menos de −80 dBm durante 30 min, `SETOPS_ALERTA_WIFI_MIN`) y **atomizadores forzados**
  (en 3 h, más del doble que la mediana de esas 3 h en los 7 días anteriores con la misma
  consigna, `SETOPS_ALERTA_ATOMIZADORES_VECES`). Las que leen el histórico se evalúan
  como mucho una vez por minuto y estación, y sin lecturas suficientes no saltan.
- La web rellena los huecos de su histórico con el historial que guarda la estación
  (`GET /api/historial`, firmware con la capacidad `historial`): al arrancar y tras cada
  reconexión pide las muestras por minuto de las últimas 24 h y guarda en `lecturas` los
  minutos que le falten, con la columna nueva `origen = 'placa'` y sin consignas. Solo
  recupera lo posterior al último reinicio de la placa, nunca pisa ni duplica una
  lectura, recalcula los resúmenes por hora afectados y anota el evento
  `historial_recuperado`. El CSV exporta la columna `origen`.
- `npm run sembrar -- --dias 60` (`scripts/sembrar.ts`) llena la base de `SETOPS_DB` con
  datos de demostración: dos estaciones con la MAC del simulador, sus lecturas por minuto y
  por hora generadas con la estación simulada, un cultivo cerrado con cosechas, otro en curso,
  anotaciones y eventos. Se niega si la base ya tiene estaciones, salvo con `--forzar`. Las
  pruebas de extremo a extremo cubren ahora, sobre una base sembrada, los cultivos y su
  diario, el panel en 90 días y 1 año, la exportación CSV, la copia de seguridad, la cookie
  de tema, `/cableado`, `/api/v1/estaciones` y la contraseña de acceso (`SETOPS_CLAVE`).
- Catálogo de especies (`/especies`, pestaña «Especies» de la subnavegación de
  Cultivos): fichas de gírgola, gírgola de verano, seta de cardo, gírgola rosa, gírgola
  amarilla, shiitake, melena de león, reishi y seta de chopo con sus perfiles, su receta
  de partida, días y temperaturas orientativos de cada fase y notas de cultivo; todas
  avisan de que son valores de partida a ajustar, y las que piden menos de 15 °C, de que
  solo van en una habitación fresca. Seis perfiles y seis recetas predefinidos nuevos.
  El campo «Especie» del alta de un cultivo sugiere el catálogo y propone su receta.
- Comparar de dos a cuatro cultivos lado a lado en `/cultivos/comparar` (pestaña
  «Comparar» de Cultivos): tabla con duración, días hasta la primera cosecha, lo
  cosechado, la eficiencia y el clima de todo el cultivo, y una gráfica por magnitud con
  una línea por cultivo en días desde su inicio (medias diarias de `lecturas_hora`),
  distinguidas por el trazo y con su tabla. En `/cultivos`, casillas y un botón
  «Comparar» que funcionan sin JavaScript.
- Cambiar el nombre de una estación desde su panel (sección «Nombre de la estación»), con
  un firmware que anuncie la capacidad `nombre` (0.11.0): valida con el mismo criterio
  que la placa, avisa si otra estación dada de alta ya se llama así, apunta el nombre en
  la base al momento (y la dirección, si estaba dada de alta por su `.local`) y anota un
  evento. Con un firmware anterior explica cómo cambiarlo en el portal de la placa. El
  simulador implementa `PUT /api/nombre` (`--sin-nombre` imita un firmware sin él).
- Diagnóstico del bus I²C: los códigos `bus_…` de `fallos` salen en los avisos del panel
  y de la portada como «Bus I²C: …», delante de los «no responde» de los sensores, con
  su alerta («fallo del bus I²C de los sensores») y sus eventos de inicio y de vuelta. El
  simulador lo reproduce con `--bus CODIGO`, con `f bus` / `r bus` en la terminal y con
  el escenario `cable-scl-suelto`.
- Navegación: la cabecera marca la sección actual entre «Estaciones · Cultivos · Sistema»
  y muestra cuántas alertas hay activas; el lema y el conmutador de tema pasan a un pie
  de página. Nueva página «Sistema» (`/sistema`) con el alta y la búsqueda de
  estaciones, los canales de alerta y su prueba, la copia de seguridad y el enlace a
  Cableado, que salen de la portada (allí el alta solo aparece mientras no hay ninguna
  estación). Migas con todos los niveles, subnavegación «Cultivos | Recetas» y un título
  propio en la pestaña de cada página.
- Refresco fiable del panel: los ajustes de la instalación ya no se piden a la placa en
  cada refresco de 5 s, sino que se guardan un minuto por estación (se releen al
  cambiarlos desde la web; desde el portal de la placa tardan hasta un minuto en verse).
  La hora del indicador de refresco es la de los datos del servidor y, si la web deja de
  responder tres intervalos, lo dice en ámbar; con la pestaña oculta no se refresca.
- Interruptor «En servicio / Fuera de servicio» en el panel de cada estación (sección
  «Servicio»), si su firmware anuncia la capacidad `fuera_de_servicio`: en dos pasos, con
  confirmación. La cabecera del panel y la tarjeta de la portada llevan la etiqueta
  «Fuera de servicio», el resumen de la portada las cuenta, los actuadores salen con el
  motivo «fuera de servicio» y queda un evento al cambiarlo (también si se cambia en el
  portal de la placa). Mientras dura no saltan las alertas de humedad, temperatura, CO₂
  ni de actuadores, y las que hubiera activas se resuelven; las de conexión, fallo de
  sensor y reinicio siguen. El simulador implementa `/api/servicio` y lo guarda entre
  arranques (`--fuera-de-servicio` para empezar así).
- Documentación: guía de [solución de problemas y mantenimiento](docs/problemas.md) de
  una caja, enlazada desde el README, `docs/hardware.md` y `web/README.md`.
- Nebulización por ráfagas en el formulario de consignas: con un firmware que las trae
  (0.8.0, capacidad `rafagas`), el grupo de humedad lleva «Ráfaga de niebla» y «Reposo
  tras la ráfaga», con sus rangos, la regla «el reposo, menor que la pausa de seguridad»
  y el motivo «reposo entre ráfagas» en la tarjeta. Con un firmware anterior esos campos
  ni se muestran ni se envían. Los perfiles, las recetas y los cambios de fase no los
  guardan ni los cambian: son de cada caja. El simulador hace las ráfagas y, con
  `--sin-rafagas`, imita un firmware que no las tiene.
- Simulador más realista, sin cambiar lo que hace por defecto: `--ambiente ciclo` (el aire
  de fuera va de 15 °C y 65 % de madrugada a 22 °C y 45 % por la tarde), `--fisica
  realista` (el aire guarda humedad absoluta: calentar baja la humedad relativa y
  ventilar acerca temperatura, humedad y CO₂ a los de fuera), `--micelio bajo|medio|alto`
  (cuánto CO₂ produce), `--deposito-ml` (el depósito se gasta al atomizar), `--velocidad N`
  (N segundos simulados por segundo real), `--semilla N` (ruido reproducible) y
  `--escenario` con cinco guiones de fallo deterministas: `deposito-que-se-vacia`,
  `wifi-inestable`, `reinicios`, `sensor-intermitente` y `puerta-abierta`. La API que
  sirve no cambia.
- Cabeceras de seguridad en todas las respuestas (`X-Content-Type-Options`,
  `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` y una
  `Content-Security-Policy` que solo permite lo de la propia web; sin HSTS, porque se sirve
  por HTTP), páginas propias en español de «no encontrado» (404) y de error, con
  «Reintentar» y un enlace a la portada y sin mensajes internos, y metadatos para que los
  buscadores no la indexen.
- API de lectura para integraciones como Home Assistant: `GET /api/v1/estaciones`,
  `/api/v1/estaciones/<id>` (valores de control, VPD, punto de rocío, actuadores con su
  motivo, consignas, avisos, alertas activas, cultivo en curso y antigüedad del dato) y
  `/api/v1/estaciones/<id>/historico?rango=…`. Salen de la memoria del recolector y de
  SQLite, sin preguntar a las estaciones; solo `GET` y sin caché. Con `SETOPS_CLAVE` piden
  la sesión o el token de la variable nueva `SETOPS_API_TOKEN` (`Authorization: Bearer`),
  que no abre nada más. Documentada en `docs/api-web.md`.
- El cliente de la API de la estación sabe leer `GET /api/historial` (capacidad
  `historial`): tipos, validación campo a campo de cada página y `historial()` en
  `ClienteEstacion`. El simulador guarda y sirve su historial como el firmware. Todavía
  no se usa para rellenar los huecos del histórico.
- Icono (una seta) y manifiesto para añadir la web a la pantalla de inicio del móvil,
  libres de sesión con `SETOPS_CLAVE`; sin service worker ni push. Vista móvil repasada a
  360 px: el panel de una estación ya no se ensancha con el desplegable de perfiles y, en
  pantallas de hasta 40rem, botones, campos, enlaces de la cabecera y casillas miden al
  menos 44 px de alto.
- Sección «Probar las salidas» en el panel de cada estación, si su firmware anuncia la
  capacidad `prueba`: una tabla con el pin de cada salida, a qué nivel se activa, el
  nivel que el firmware pone ahora y si el relé debería estar activado, con los botones
  «Encender 5 s» y «Parpadear 3 veces», una advertencia y qué significa cada resultado.
  Pide la contraseña de actualización en cada envío y no la guarda; cada prueba deja un
  evento. El simulador implementa `POST /api/prueba`.
- Bloque «Pausar la caja» en el panel de cada estación, si su firmware anuncia la
  capacidad `pausa`: 10, 20 o 30 minutos y «Reanudar». La tarjeta dice que está en pausa
  y lo que queda, los actuadores salen con el motivo «en pausa», queda un evento al
  pausar y otro al reanudar (también si se acaba sola) y las alertas de humedad,
  temperatura y CO₂ no cuentan ese tiempo. El simulador implementa la pausa.
- La portada es un panel general: una línea arriba con cuántas estaciones hay, cuántas
  conectadas, cuántas alertas activas y cuántos cultivos en curso; en cada tarjeta, una
  minigráfica de las últimas 24 h junto a la humedad, el CO₂ y la temperatura (con su
  rango en texto para los lectores de pantalla), si cada medida está «en consigna»,
  «por debajo» o «por encima», y el cultivo en curso con su día, lo cosechado y el
  enlace a su página. Sale de la caché del histórico y de lo que ya lee el recolector:
  ninguna petición nueva a las placas.
- Las gráficas de 90 días y 1 año promedian por días y tramos de 3 h de la zona de
  `SETOPS_TZ`, de medianoche a medianoche locales, en vez de en UTC. Los días de cambio
  de hora (23 o 25 h) son un solo punto. Con `SETOPS_TZ=UTC` todo sale como antes.
- La imagen Docker lleva la licencia de setops y los avisos de licencias de sus paquetes
  de npm en `/app/LICENSE` y `/app/AVISOS-DE-TERCEROS.txt`, generados al compilar.
- Recetas de cultivo (`/recetas`, enlazada desde «Cultivos»): listas ordenadas de fases
  con un perfil y una duración de 1 a 120 días. Tres predefinidas (gírgola, melena de
  león y shiitake) y las propias, con alta, edición y borrado. Al empezar un cultivo con
  una receta quedan programados los cambios de perfil de cada fase (el primero al
  momento y los siguientes a las 09:00 de su día), que aplica el planificador de
  siempre; la página del cultivo dice en qué fase y día va y cuándo es la siguiente.
- Sección «Clima del cultivo» en la página de cada cultivo: una tabla con una fila por
  fase (los tramos entre cambios de fase del diario) y otra del total, con media, mínimo
  y máximo de humedad, temperatura y CO₂, tiempo en consigna, VPD medio, cobertura, horas
  de cada actuador y desconexiones, reinicios y fallos de sensor. Donde la retención ya
  borró las lecturas por minuto, las medias salen de los resúmenes por hora y el tiempo
  en consigna se da como no disponible.
- Déficit de presión de vapor (VPD) y punto de rocío: en la tarjeta del panel, como
  medidas secundarias, y en una cuarta gráfica del histórico. Se calculan al leer, de la
  temperatura y la humedad (sin columnas nuevas). Nuevo aviso «Riesgo de condensación»
  cuando el punto de rocío queda a menos de 1 °C de la temperatura.
- Página «Cableado» (`/cableado`): esquema de conexión de una caja (ESP32, sensores,
  MOSFET, cargas, fuente con fusible y condensador) con su tabla de cables, en tres
  variantes: base, con calentador y atomizador por pulso. Se genera de
  `src/lib/cableado/datos.ts`, igual que `docs/esquemas/` (`npm run esquemas`); los tests
  comprueban que los GPIO coinciden con `firmware/include/config.h` y que los archivos
  versionados están al día. Es una propuesta a confirmar con las piezas reales.
- Tema oscuro: sigue al sistema por defecto y se puede fijar con el conmutador «Auto /
  Claro / Oscuro» de la cabecera, que funciona sin JavaScript y se recuerda en la cookie
  `setops_tema`. Las gráficas cambian de colores con el tema y el contraste de los dos
  se comprueba en los tests.
- Histórico de 90 días y 1 año, sacado de una tabla nueva de resúmenes por hora
  (`lecturas_hora`: media, mínimo y máximo) que el recolector rellena al cerrar cada hora
  y la web completa por lotes al arrancar. Retención opcional de las lecturas por minuto
  con `SETOPS_RETENCION_DIAS` (sin ella no se borra nada); el CSV avisa si el rango pedido
  ya no está completo. El panel no recalcula el histórico en cada refresco de 5 s.
- Token opcional de las escrituras: si la estación anuncia `auth: "token"`, el panel pide
  su token (la contraseña de actualización), lo comprueba, lo guarda y lo manda en cada
  cambio de consignas, de ajustes y en la calibración del CO₂; sin él, esos cambios
  fallan con un mensaje que dice qué hacer. Simulador con `--token`.
- Sección «Ajustes de la instalación» en el panel de cada estación: si lleva calentador,
  altitud y autocalibración del CO₂ (`PUT /api/ajustes`), y «Calibrar el sensor de CO₂»
  (`POST /api/calibracion/co2`) con confirmación y los errores de la estación
  traducidos. Cada cambio y cada calibración quedan en el registro de eventos; con un
  firmware sin esas capacidades, la sección dice que hay que actualizarlo.

## Firmware 0.21.0 — 2026-12-07

- 0.21.0. **Composición de la estación**: la placa sabe qué conmuta cada salida y la estación
  se puede ampliar sin recompilar.
  - **Relés y PWM**: cada salida declara su conmutador (`sin_declarar`, `mosfet`, `rele` o
    `ssr`), aparte de su polaridad, en `GET` y `PUT /api/composicion` (capacidad
    `composicion`; con la contraseña de actualización y reiniciando, como la polaridad). Solo
    un MOSFET activo a nivel alto se regula por PWM: un relé activo a nivel alto (KY-019) ya
    no puede recibir los 25 kHz del ventilador, que hasta ahora le llegaban si se bajaba su
    potencia del 100 %. En el primer arranque la composición se deduce sin cambiar ningún
    nivel de pin: lo activo a nivel bajo es un relé, el ventilador con la potencia por debajo
    del 100 % un MOSFET y lo demás queda sin declarar. Se guarda en su propia clave de la NVS
    (`compos`): un firmware anterior la ignora.
  - **Pines y salidas añadidas** (`composicion_pines`, `salidas_extra`): el pin de cada salida,
    del flotador, de la sonda y del bus I²C se cambia por la API, validado contra la DevKit de
    38 pines; hasta 10 salidas (4 con PWM) de las funciones humedad, extracción, calor, luz,
    recirculación y rellenado, cada una con su tiempo máximo, su pausa de seguridad, su
    vigilancia de «sin efecto», su prueba y las demás salvaguardas de las de siempre. Las
    cuatro de siempre siguen con sus ids. `ATOMIZADOR_POR_PULSO` pasa a ser un ajuste por
    salida (`pin_pulso`). `actuadores.<id>.funcion` en `/api/estado`, y `pines` con los
    libres en `/api/placa`. El TXT de mDNS recorta `capacidades` para no pasar de 255 bytes:
    la lista completa está en `/api/info`.
  - **Hora y luz** (`hora`, `luz`): la web pone la hora a la placa (`PUT /api/hora`, con el
    próximo cambio de horario; la red de las estaciones no inicia conexiones), y la luz sigue
    un horario guardado en la placa (`GET` y `PUT /api/funciones`), también con la web
    parada. Sin hora queda apagada (motivo `sin_hora`); sigue encendida en la pausa de
    mantenimiento y se apaga fuera de servicio; como mucho 20 h seguidas.
  - **Recirculación** (`recirculacion`): un ventilador interior que mueve el aire un rato
    cada cierto tiempo o mientras nebulizan los atomizadores, con el tiempo máximo del
    ventilador.
  - **Bomba de rellenado** (`rellenado`): rellena el depósito de los atomizadores cuando el
    flotador dice que no hay agua; para con 2 s seguidos de agua, al agotar su tiempo máximo o
    al perder el permiso, y respeta una pausa entre llenados. Si agota el tiempo sin que el
    flotador diga agua, pasa de los llenados permitidos en un día o la placa se reinicia a
    medio llenado, queda **bloqueada hasta que una persona la rearme**
    (`POST /api/rellenado/rearmar`), también tras reiniciar. Sin flotador no enciende nunca.
- 0.20.0. Corrección de calibración del SHT45: dos ajustes nuevos en `/api/ajustes`,
  `correccion_humedad_pct` (de −10 a 10 %) y `correccion_temperatura_c` (de −3 a 3 °C), con
  un decimal y 0 de fábrica, guardados en la NVS, y la capacidad `correccion_sht45`. Lo que
  se pone se suma a cada lectura del sensor: `/api/estado` y `/api/historial` dan el valor
  corregido (la humedad, recortada a 0–100 %) y el lazo regula con él, desde el siguiente
  ciclo y sin reiniciar. Lo medido sin corregir va aparte, en `sensores.sht45.medido`. Sirve
  para igualar dos sensores que difieren unas décimas. Las salvaguardas no cambian: que el
  sensor falle o se sature se decide con lo que mide, así que una corrección no convierte
  una lectura inválida en válida ni mantiene encendido nada con el sensor caído. No toca el
  SCD40. Al actualizar, las dos quedan en 0.
- 0.19.0. Ficha de la placa: `GET /api/placa` (solo lectura, sin token) y capacidad
  `placa`. La placa se describe a sí misma: chip (modelo, revisión, núcleos, frecuencia,
  flash, partición en marcha y versión del SDK), red (IP, nombre mDNS, SSID, canal y RSSI;
  nunca la contraseña), bus I²C (pines, frecuencia y las direcciones que contestan en un
  escaneo), cada sensor (si la caja lo lleva, si se detecta, su dirección o su pin, su
  número de serie y sus fallos desde el arranque), cada salida (pin, instalada, polaridad,
  PWM y canal) y los pines reservados (botón BOOT, LED, puerto serie y flash). El escaneo
  del bus se hace al pedir la ficha, como mucho una vez por minuto y fuera del lazo de
  control; con el bus averiado no se intenta. El firmware lee ahora el número de serie del
  SHT45 y del SCD40 (este, en reposo, al arrancar su medida). El lazo de control y las
  salvaguardas no cambian.
- 0.18.0. La contraseña de actualización de `secrets.h` (`OTA_CLAVE`) se guarda en la
  memoria de la placa en el primer arranque, si no tiene ninguna: una placa flasheada por
  USB con ella queda lista para actualizarse por WiFi con cualquier binario posterior,
  también uno compilado sin `secrets.h`. La que se pone en el portal sigue mandando.
- 0.17.0. La prueba de salidas (`POST /api/prueba`) se admite también con la caja fuera de
  servicio, que es cuando se comprueba el cableado de una caja montada y sin usar: enciende
  solo su salida, con sus mismos límites y el motivo `prueba`; las demás siguen apagadas con
  `fuera_de_servicio` y la caja no deja de estarlo. La pausa de mantenimiento sigue ganando
  a la prueba. Capacidad nueva `prueba_fuera_de_servicio`.
- 0.16.0. La polaridad de cada salida (MOSFET o relé activo a nivel bajo) pasa a ser un
  ajuste de la instalación guardado en la placa, y deja de depender del binario:
  `salidas_activas_bajo` en `/api/ajustes` (lista de `atomizador_a`, `atomizador_b`,
  `ventilador` y `calentador`; de fábrica vacía) y capacidad `polaridad`. Vive en su
  propia clave de la NVS y es lo primero que lee `setup()`, antes de configurar los pines,
  que arrancan ya apagados con su nivel. Las macros `SETOPS_*_ACTIVO_BAJO` quedan como
  valor de fábrica: el primer arranque de un firmware con el ajuste las guarda y desde
  entonces una actualización con cualquier binario conserva la polaridad. El entorno
  `esp32dev-reles` se mantiene solo como ese valor de fábrica: **una placa que ya lo
  llevaba tiene que dar su primer salto a 0.16.0 con el binario de ese entorno**; después
  vale el normal. Se cambia en el portal («Salidas que se activan a nivel bajo») y con
  `PUT /api/ajustes`; en los dos casos pide la contraseña de actualización (`401`, o
  `403 polaridad_protegida` por la API si la estación no tiene ninguna; el portal sin
  contraseña guardada no pide nada) y la placa se reinicia para aplicarla, sin cambiar
  los pines en marcha. `actuadores.<id>.salida.activo_bajo` de `/api/estado` dice la que
  usan los pines. Con el ventilador activo a nivel bajo sigue sin haber PWM.
- 0.15.0. Potencia del ventilador regulable por PWM, como ajuste de la instalación:
  `ventilador_potencia_pct` en `/api/ajustes` (entero de 30 a 100 en pasos de 5; de
  fábrica 100, que es el todo o nada de siempre; `422` fuera del rango o con otro paso).
  El control no cambia (histéresis, renovación y tiempos máximos son los mismos, sin PID):
  solo a qué potencia gira cuando el lazo lo enciende, también en la prueba de salidas.
  La salida del GPIO 27 pasa a PWM de 25 kHz y 10 bits con el periférico LEDC; en cada
  encendido va medio segundo al 100 % para arrancar el motor y luego a la potencia del
  ajuste, y arranca y queda a 0 en `apagar_todo()`. El ciclo de trabajo vive en
  `lib/setops_core` (`ventilador.h`, tests nativos `test_ventilador`).
  `actuadores.ventilador.potencia_pct` de `/api/estado` dice la potencia real. Capacidad
  nueva `ventilador_pwm`. Con el ventilador en relé (`esp32dev-reles`) no hay PWM: gira
  al 100 %. `docs/hardware.md`: el diodo del ventilador pasa a ser un Schottky 1N5819 y
  los módulos MOSFET con optoacoplador no siguen los 25 kHz.
- 0.14.0. Sonda opcional de temperatura del sustrato, **solo informativa**: una DS18B20
  con el hilo de datos en el GPIO 4 (`PIN_SONDA_SUSTRATO`) y una resistencia de 4,7 kΩ a
  3,3 V. Con el ajuste nuevo `sonda_sustrato` de `/api/ajustes` (de fábrica `false`),
  `/api/estado` añade `sensores.sustrato: { "ok", "temperatura_c", "edad_s" }` y, si la
  sonda falla, un fallo `sustrato` que no toca ningún actuador; con el ajuste apagado el
  estado es el de antes. Capacidad nueva `sustrato`. La conversión (750 ms) se pide y se
  recoge en otra vuelta del bucle, sin bloquearlo, y las lecturas imposibles (−127 °C y
  los 85 °C de arranque) se descartan en `lib/setops_core` (`sustrato.h`, tests nativos
  `test_sustrato`). Bibliotecas nuevas, fijadas: OneWire 2.3.8 y DallasTemperature 4.0.6.
  Cableado en `docs/hardware.md`, «Sonda de temperatura del sustrato».
- 0.13.0. Sensor opcional de nivel del depósito: un interruptor de flotador entre el
  GPIO 32 (`PIN_NIVEL_DEPOSITO`, entrada con la resistencia interna a positivo) y masa,
  que cierra cuando hay agua. Con el ajuste nuevo `deposito_sensor` de `/api/ajustes` (de
  fábrica `false`), a los 5 s seguidos sin agua los atomizadores se apagan con el motivo
  nuevo `sin_agua` y `fallos` lleva `{"sensor": "deposito", "codigo": "sin_agua"}`;
  vuelven a los 30 s seguidos con agua. Un cable roto se lee «sin agua». `/api/estado`
  añade `sensores.deposito: {"instalado", "ok"}` y `POST /api/prueba` no enciende un
  atomizador sin agua (`409 sin_agua`). Solo añade apagado: tiempos máximos, pausas y
  `sin_efecto` siguen igual, y con el ajuste apagado nada cambia. Capacidad nueva
  `deposito`.
- 0.12.0. Registro persistente de los últimos arranques: la placa guarda en la NVS un
  contador de arranques y los últimos 16, cada uno con su motivo y cuánto estuvo
  encendida, y los sirve en `GET /api/registro` (sin autenticación); `/api/estado` añade
  `diagnostico.arranques`. La duración sale del `uptime_s` que guarda una vez por hora (y
  justo antes de un reinicio pedido): en marcha normal no escribe en la flash más de una
  vez por hora. Un registro corrupto empieza vacío. Capacidad nueva `registro`.
- 0.11.0. Cambiar el nombre de la estación sin el portal: `PUT /api/nombre` con
  `{"nombre": "caja-norte"}`, con las mismas reglas que el portal (se recortan espacios y
  se pasan a minúsculas A-Z; de 1 a 24 caracteres `[a-z0-9-]` sin guion en los extremos;
  si no, `422 nombre_invalido`). Lo guarda en la NVS, lo relee y vuelve a anunciar mDNS
  como `setops-<nombre>.local` sin reiniciarse ni perder la WiFi; si mDNS no arranca, se
  reinicia sola y la respuesta lo dice con `reinicio: true`. Con `auth: "token"` pide el
  token. Capacidad nueva `nombre`.
- 0.10.0. Diagnóstico del bus I²C cuando no contesta ningún sensor: al sumar los dos 3
  fallos de bus seguidos, además de intentar liberarlo, la estación mide SDA y SCL en
  reposo con el pull-up y con el pull-down internos (2 ms) y distingue una línea sujeta
  a masa de una sin resistencia de subida (cable suelto, sensor sin alimentar). Lo
  publica en `fallos` de `/api/estado` con `sensor: "bus"`, delante de los dos
  `sin_respuesta`, con uno de seis códigos (`bus_sda_bajo`, `bus_scl_bajo`, `bus_bajo`,
  `bus_sda_sin_subida`, `bus_scl_sin_subida`, `bus_sin_subida`) y un mensaje que nombra
  la línea y su GPIO («El SCL (GPIO22) no tiene nada conectado…»). Se vuelve a medir
  cada medio minuto y desaparece solo cuando un sensor contesta, sin reiniciar. También
  por el puerto serie. `docs/hardware.md` gana la sección «Los sensores no aparecen».
- 0.9.0. Historial de lecturas en la placa: una muestra por minuto de las últimas 24 h
  (1 440) en un búfer circular en RAM —22,5 KiB de memoria estática, nada en la flash—,
  con la media de temperatura, humedad y CO₂ del minuto (nulo lo que no se pudo medir)
  y la fracción del minuto que estuvo encendido cada actuador. `GET
  /api/historial?desde_s=<uptime>&limite=<n>` lo sirve en filas compactas, como mucho
  240 por respuesta, con `siguiente_s` para la página siguiente; `422
  historial_invalido` si un parámetro no vale. Un reinicio lo vacía. Capacidad nueva
  `historial`. Las respuestas de la API se envían sin copiarlas antes en memoria.
- 0.8.0. Nebulización por ráfagas con reposo: dos consignas nuevas en `humedad`,
  `rafaga_s` (de 5 a 600, de fábrica 120) y `reposo_s` (de 0 a 600, de fábrica 0). Con
  `reposo_s` mayor que 0 los atomizadores nebulizan `rafaga_s`, se apagan `reposo_s` con
  el motivo nuevo `reposo` y solo entonces se vuelve a mirar la humedad, para que la
  niebla se reparta antes de decidir. Con los valores de fábrica no cambia nada. El
  reposo tiene que ser menor que `tiempos_maximos.pausa_s`: así las ráfagas suman hasta
  el tiempo máximo, después va la pausa de seguridad entera y `sin_efecto` cuenta igual
  que antes. Unas consignas guardadas por un firmware anterior toman los dos valores de
  fábrica. Capacidad nueva `rafagas`.
- 0.7.0. Modo fuera de servicio para una caja montada pero sin usar: `PUT /api/servicio`
  con `{"fuera_de_servicio": true}` apaga atomizadores, ventilador y calentador con el
  motivo nuevo `fuera_de_servicio` y el lazo no regula nada hasta reactivarla con
  `false`; `GET /api/servicio` lo lee y `/api/estado` lleva `fuera_de_servicio`. Se
  guarda en NVS y se lee antes del primer ciclo del lazo: sobrevive a reinicios y a
  actualizaciones por WiFi sin encender nada, ni la renovación del arranque. Los sensores
  siguen midiendo. Solo añade apagado (tiempos máximos, pausas de seguridad y
  `sin_efecto` siguen contando) y al reactivarla se decide desde apagado con las
  consignas vigentes. Termina la pausa y corta la prueba, que mientras dure responden
  `409 fuera_de_servicio`. También en el portal (casilla «Dejar la caja fuera de
  servicio»). Con `auth: "token"`, `PUT` pide el token. Capacidad nueva
  `fuera_de_servicio`.
- 0.6.0. Prueba de salidas para comprobar el cableado: `POST /api/prueba` con
  `{"actuador": "ventilador", "duracion_s": N}` enciende esa salida N segundos (hasta 10
  el ventilador y 5 los atomizadores y el calentador) y la apaga sola; con
  `"repeticiones"` (hasta 3) parpadea. No mira los sensores, así que va acotada: una a
  la vez, 60 s de espera para repetir la misma, no con el actuador bloqueado, no
  instalado ni con la caja en pausa, el tiempo cuenta para el tiempo máximo y pide
  siempre la contraseña de actualización (`403` si la estación no tiene). `/api/estado`
  lleva `prueba` y, en cada actuador, `salida` (pin, `activo_bajo` y nivel). Motivo y
  capacidad nuevos `prueba`.
- 0.5.0. Pausa de mantenimiento para abrir la caja: `POST /api/pausa` con
  `{"duracion_s": N}` (de 60 a 1800) apaga atomizadores, ventilador y calentador con el
  motivo nuevo `pausa` y `DELETE /api/pausa` la termina; `/api/estado` lleva
  `pausa: {"activa", "restante_s"}`. Vive en RAM (un reinicio la termina) y solo añade
  apagado: tiempos máximos, pausas de seguridad y `sin_efecto` siguen contando. Al acabar
  se decide desde apagado y la renovación pendiente se hace entera. Con `auth: "token"`
  pide el token. Capacidad nueva `pausa`.

## Firmware 0.4.0 — 2026-12-03

- El portal de configuración pide la «Contraseña de actualización actual» antes de
  cambiar o quitar una contraseña de actualización guardada, o de cambiar la casilla del
  token; sin ella o si no coincide no guarda nada de esa petición. La WiFi, el nombre y
  el calentador se siguen cambiando sin ella. Las reglas del formulario pasan a
  `lib/setops_core` (`portal.*`) con tests nativos.
- Documentación: sección «Etapa de potencia y alimentación» en `docs/hardware.md`
  (cableado de cada salida, qué MOSFET usar, protecciones, alimentación, sensores,
  presupuesto de corriente y lista de la compra por caja), como propuesta a confirmar
  con el material comprado; las dos cajas llevan calentador.
- Token opcional de las escrituras, apagado de fábrica: una casilla del portal hace que
  `PUT /api/consignas`, `PUT /api/ajustes` y `POST /api/calibracion/co2` pidan la
  contraseña de actualización como `Authorization: Bearer` (`401` sin ella). Los `GET`
  siguen abiertos y `/api/info` y mDNS anuncian `auth: "token"`.
- Salvaguarda de actuador sin efecto: si los atomizadores (o el calentador) agotan su
  tiempo máximo 3 veces seguidas sin subir la humedad 2 puntos (o la temperatura
  0,5 °C), quedan bloqueados 30 minutos con el motivo nuevo `sin_efecto` y la estación lo
  cuenta en `fallos`; después reintentan un ciclo. Evita que los discos trabajen en seco
  con el depósito vacío. La web lo muestra como aviso con el nombre del actuador y el
  simulador lo reproduce con `--sin-agua`.
- El SCD40 recibe la altitud y el estado de la autocalibración de `/api/ajustes` (antes
  medía con los de fábrica del sensor: altitud 0 y autocalibración activa), y
  `POST /api/calibracion/co2` lo recalibra con una concentración conocida. Capacidad
  nueva `calibracion_co2` y `sensores.scd40.configurado` en `/api/estado`.
- `GET` y `PUT /api/ajustes`: si la caja lleva calentador, su altitud y la
  autocalibración del CO₂, guardados en NVS y aplicados sin reiniciar. Capacidad nueva
  `ajustes`.
- `/api/estado` lleva `diagnostico` (motivo del último reinicio, memoria libre y mínima y
  mayor retraso del lazo en el último minuto). Capacidad nueva `diagnostico`.
- Un sensor solo se da por caído tras 3 fallos seguidos o cuando su última lectura
  válida es demasiado vieja; la saturación sigue siendo inmediata.
- Si los dos sensores fallan seguidos, se libera el bus I²C (9 pulsos de SCL) y se
  vuelve a arrancar.
- `/api/estado` lleva la `mac` de la estación, y `/api/info` y el TXT de mDNS anuncian
  las capacidades del firmware (`consignas`, `ota`). Cambio aditivo: `api` sigue en 1.
- Versiones fijadas: plataforma `platformio/espressif32` 9.0.0 y ArduinoJson `~7.4.3`.

## Firmware 0.3.0 — 2026-12-03

- Actualización por WiFi: `POST /api/ota` recibe el firmware y lo escribe en la
  partición libre comprobando tamaño, MD5 e imagen. Con contraseña propia (portal u
  `OTA_CLAVE` en `secrets.h`); sin ella responde 403.
- Antes de escribir apaga todos los actuadores; si la subida falla, sigue con el
  firmware anterior sin reiniciar.
- Vuelta atrás: el firmware nuevo queda a prueba 60 s y, si se reinicia antes, el
  cargador vuelve al anterior.
- Tabla de particiones `min_spiffs.csv` (dos aplicaciones de 1,9 MB). **Las placas con
  un firmware anterior necesitan un último flasheo por USB**; no pierden la WiFi ni las
  consignas.
- `ota.habilitado`, `ota.particion` y `ota.confirmado` en `/api/info` y `/api/estado`.
- `firmware/tools/ota.sh` compila y sube leyendo la contraseña de `SETOPS_OTA_CLAVE`.

## Web 0.1.0 — nunca publicada

- Alta de estaciones por IP o nombre `.local`, identificadas por MAC, y descubrimiento
  por mDNS.
- SQLite con migraciones que se aplican solas al arrancar.
- Recolector en el servidor: sondea cada estación cada 10 s y guarda una lectura por
  minuto.
- Panel por estación con lecturas en tiempo real, actuadores con su motivo, avisos de
  desconexión y de fallo de sensor, y gráficas de HR, CO₂ y temperatura en 24 h, 7 y
  30 días.
- Edición de consignas con validación y perfiles de cultivo (predefinidos y propios).
- Actualización del firmware desde el panel: la web sube el `.bin` a la estación con
  `POST /api/ota`, espera a que vuelva, comprueba la versión y lo anota en los eventos.
  La contraseña se pide en cada envío y no se guarda.
- Cambio de fase programado: en un cultivo se programa un perfil para una fecha y hora
  (en `SETOPS_TZ`); el planificador del servidor lo aplica a su estación sin tocar los
  tiempos máximos, lo apunta en el diario y en los eventos, y reintenta durante 24 h si
  la estación no responde.
- Horas de las gráficas en la zona de `SETOPS_TZ`.
- Imagen Docker (`web/Dockerfile`) con usuario sin privilegios, volumen `/data` y
  `HEALTHCHECK` contra `/api/salud`.
- Simulador de estación (`npm run simulador`) que guarda sus consignas como la NVS.

## Firmware 0.2.0 — 2026-12-02

- Lazo de control: atomizadores y calentador por histéresis sobre el SHT45, ventilador
  por CO₂ con renovación periódica.
- Salvaguardas: tiempo máximo acumulado por actuador, apagado si falla el sensor,
  estado seguro al arrancar y perro guardián.
- La decisión de cada actuador y su motivo salen en `/api/estado`.
- Opción de compilación para atomizadores que piden pulso de botón.
- Tests nativos de la lógica de control (`pio test -e native`).

## Firmware 0.1.0 — 2026-12-02

- Proyecto PlatformIO (Arduino, `esp32dev`) con un entorno `native` para tests.
- Lectura del SHT45 y el SCD40 por I²C con CRC; un sensor caído sale como `ok: false`
  y valores `null`, nunca como ceros.
- API HTTP de [docs/api.md](docs/api.md) (`info`, `estado`, `consignas`) con las
  consignas en NVS.
- WiFi por portal de configuración (o `secrets.h`), nombre de la estación en NVS y
  anuncio por mDNS.
- Actuadores configurados y apagados (`sin_control`): el control llega en la 0.2.0.
