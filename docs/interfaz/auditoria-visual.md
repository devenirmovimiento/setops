> Auditoría del 2026-12-07 sobre la web 0.4.0. Las rutas de capturas (`/tmp/…`) eran locales de quien la hizo y no están en el repositorio: para ver una pantalla, arranca la web en modo demo y captúrala. El plan que sale de aquí está en [roadmap.md](roadmap.md).

# Auditoría visual y de UX de la web de setops

Método: degradado a un solo contexto (soy un subagente y no puedo delegar la crítica en dos agentes aislados, como pide la skill `impeccable`). Web en modo demo (`SETOPS_DEMO=si`, puerto 3417, base en el scratchpad), 62 rutas × 1440 y 390 px × claro y oscuro = 248 capturas de página entera con `playwright-core`, más 10 capturas extra (2560 px, barra plegada, paleta, menú móvil). Detector mecánico de impeccable pasado sobre `src/app`. Servidor parado al acabar; no se ha tocado código ni git.

Advertencias sobre la evidencia:

- La compilación que había en `.next` (22:29) se declara **0.2.0** en `/api/salud`, la portada y Novedades, aunque `package.json` dice 0.4.0. La interfaz sí es la actual (tiene Vistas, «Editar vista» y «Especies y recetas» juntas); solo la cifra de versión es de antes del cambio de `package.json`. No recompilé para no tocar nada.
- En las capturas de página entera de escritorio la barra lateral se corta a 900 px: es artefacto de la captura (es `sticky` con `100vh`), no un fallo.
- Del tema oscuro miré 9 páginas (inicio, histórico, calendario, rendimiento del cultivo, estaciones, diario, composición, pared); el resto está capturado pero no revisado una a una.
- No pude probar estados que exigen escribir (errores de formulario, confirmaciones, «guardado»): la demo es de solo lectura.

Rutas de las capturas (todas bajo `/tmp/claude-1000/s/714253238460/scratchpad/auditoria/`):

- `completas/<pagina>__<1440|390>__<claro|oscuro>.png`: página entera.
- `trozos/<pagina>__1440__<tema>__NN.png`: escritorio en trozos de 1500 px de alto.
- `trozos/<pagina>__390__<tema>__mNN.png`: móvil, cuatro trozos de 1500 px por hoja, en orden de lectura de izquierda a derecha (sin los primeros 844 px, ver hallazgo M1).
- `hojas/`: montajes de dos páginas.
- `metricas.json`: alto, desbordes, tamaños de letra, controles pequeños, por página.

---

## 1. Diagnóstico global

### Identidad actual

- **Tipografía**: una sola familia, `system-ui` (21 318 nodos de texto) más `ui-monospace` para código (610). En esta máquina cae en DejaVu Sans, ancha y de aspecto técnico; en cada sistema se verá distinta. No hay tipografía de marca. La escala tiene 5 pasos (0,75 / 0,875 / 1 / 1,15 / 1,5 rem) y el salto entre `h2` (18,4 px) y `h1` (24 px) es de 1,3: los títulos de sección apenas se distinguen del cuerpo en negrita. El 62 % del texto medido va a 14 px o menos y hay tamaños fuera de escala (10 px, 10,5 px, 11 px en gráficas y etiquetas).
- **Color**: crema (`--fondo #f4f1ea`, `--papel #fffdf8`), tinta parda, un solo acento verde musgo (`#4d6b3c`), ámbar y rojo para estados, cuatro colores de serie. Es coherente y con contraste comprobado, pero el musgo hace de todo a la vez: botón principal, enlace, entrada activa de la barra, insignia «conectada», fila «encendido», pestaña activa. No queda ningún color reservado para «esto es lo importante».
- **Densidad y ritmo**: espaciado uniforme (casi todo a 0,5–1 rem), todas las tarjetas con el mismo radio de 10 px, borde de 1 px y sin sombra. Todo pesa igual, así que la página se lee como un documento largo y no como un panel.
- **Iconografía**: 14 iconos de trazo en la barra lateral, y casi ninguno dentro de las páginas. Las medidas (humedad, CO₂, temperatura), los actuadores y las especies no tienen icono ni ilustración. Las cajas y cultivos llevan siglas («CA», «CA», «SD», «GP»), y las dos cajas comparten «CA».
- **Movimiento**: 25 reglas de transición o animación en 9 638 líneas de CSS. Los datos «en vivo» cambian sin ninguna señal visible.

### Qué se percibe

- **Sosa y de plantilla, no anticuada.** Está limpia y es consistente en tokens, pero podría ser el panel de cualquier otro producto: nada en ella dice «setas», «humedad», «cultivo vivo». El detector cuenta 23 usos del borde lateral grueso de color como acento (tareas, avisos, mensajes, calendario, composición, mantenimiento…): es el único recurso de énfasis y se repite en todas partes.
- **Demasiado texto explicativo.** Casi cada sección abre con un párrafo que explica el funcionamiento interno: `sistema` tiene 1 019 palabras, `estacion-configuracion` 942, `cultivo-rendimiento` 1 166, `estacion-mantenimiento` 991. En «Actividad del micelio» hay 11 líneas de explicación para decir «aún no hay datos» (`trozos/cultivo-rendimiento__1440__claro__00.png`). La 0.4.0 permite ocultar explicaciones con las vistas, pero de fábrica salen todas.
- **Jerarquía plana.** En el panel de inicio, las 6 tareas, las 5 novedades y las cajas tienen el mismo tratamiento; el dato que más importa (cómo está el clima ahora) queda a 1 200 px de la parte de arriba en escritorio (`trozos/inicio__1440__claro__00.png`).
- **Ancho mal aprovechado.** Hay tres anchos máximos distintos conviviendo (`64rem`, `60rem`, sin tope). El resultado: textos y formularios en una columna de ~390–550 px con media pantalla vacía (Sistema, Configuración, Nueva regla, ficha de inventario: `hojas/d05.png`, `hojas/d08.png`, `hojas/d02.png`, `hojas/d03.png`), filas que se cortan a ~960 px dentro de tarjetas de 1 136 px («Lo último», Actividad, avisos de estación), y tablas que a la vez se quedan sin sitio y recortan su última columna («Placa y composición», «Por grupos» de Rendimiento). A 2560 px el panel estira las tareas en 6 columnas y deja «Lo último» ocupando un tercio de su tarjeta (`hojas/x-2560-a.png`).
- **Móvil**: la barra inferior de 5 entradas y el botón «+» están bien resueltos, y las tablas pasan a tarjetas. Pero las páginas son larguísimas (inicio 5 432 px, calendario 5 480, composición 7 826, rendimiento 11 051, novedades 42 310), las cabeceras de sección ocupan media pantalla con botones apilados, y hay desbordes horizontales reales (ver M2).
- **Estados vacíos**: todos son la misma caja de borde discontinuo con una frase gris (`hojas/d20.png`, `hojas/d03.png`, `hojas/d28.png`). Funcionan, pero no enseñan nada ni invitan a la acción; solo el de «Cultivo» en la estación lleva botón.
- **Tema oscuro**: es lo mejor resuelto del sistema. Paleta propia cálida (no un negro invertido), series recoloreadas, contraste correcto (`hojas/o01.png`, `hojas/o02.png`). Dos pegas: las fotos de ejemplo y las etiquetas QR son bloques claros sin transición, y la entrada activa de la barra pasa a verde claro con texto oscuro, que pesa mucho más que en claro.

### Puntuación heurística (Nielsen, 0–4)

| # | Heurística | Nota | Motivo |
|---|---|---|---|
| 1 | Visibilidad del estado | 3 | «En vivo · datos de las…» en cada página; pero los cambios de valor no se señalan |
| 2 | Lenguaje del mundo real | 3 | Vocabulario del cultivador bien elegido; se cuela jerga (`SETOPS_FIRMWARE_DIR`, GPIO) en páginas de uso diario |
| 3 | Control y libertad | 3 | Papelera, deshacer, pausar actualización |
| 4 | Consistencia | 2 | Tokens consistentes, patrones no (sección 3) |
| 5 | Prevención de errores | 3 | Rangos junto a cada campo, confirmaciones |
| 6 | Reconocer antes que recordar | 2 | Siglas repetidas, pocas pistas visuales, todo es texto |
| 7 | Flexibilidad y eficiencia | 3 | Paleta Ctrl+K, vistas, barra reordenable, acciones rápidas |
| 8 | Estética y minimalismo | 1 | Exceso de texto, jerarquía plana, sin carácter |
| 9 | Recuperación de errores | n/d | No se pudo probar en la demo |
| 10 | Ayuda y documentación | 3 | Glosario, «?» en línea; pero la ayuda invade las páginas |
| | **Total** | **23/36** | Funcionalmente sólida, visualmente sin resolver |

---

## 2. Problemas por sección

Prioridad: **A** alta, **M** media, **B** baja. Rutas de captura relativas a `/tmp/claude-1000/s/714253238460/scratchpad/auditoria/`.

### Transversales

- **A · M1. En la demo, en móvil, la primera pantalla de todas las páginas está vacía.** La cabecera (`header.cabecera`) mide 788 px de alto y el contenido empieza en y = 844. Causa: `estilos/componentes/demo.css:49-50` (`height: calc(100vh - var(--alto-leyenda-demo))`) gana por especificidad al `height: auto` de `estilos/movil.css:273`. Medido también a 760 px de ancho; a 900 px ya no ocurre. Solo afecta al modo demo, que es justo el escaparate público. Capturas: `completas/vp-inicio-390.png`, `hojas/x-movil.png` (tercer panel: `/rapido?accion=cosecha` se ve en blanco).
- **A · M2. Desbordes horizontales en móvil.** La portada de promoción se pinta a 801 px de ancho en un móvil de 390 (el bloque `curl …` no parte y arrastra toda la página): `trozos/promo__390__claro__m00.png`. Mantenimiento de una estación se va a 489 px (fila «Nota + Hecho hoy» y el desplegable «Descontar del inventario»), y la tabla «Probar las salidas» pierde la columna de los botones, que es la única que importa: `trozos/estacion-mantenimiento__390__claro__m00.png`. Inicio se va a 396 px por la insignia «MANDA EN LAS CONSIGNAS».
- **A · Ancho de contenido incoherente.** Ver diagnóstico. Capturas: `hojas/d05.png`, `hojas/d08.png`, `hojas/x-2560-a.png`, `trozos/actividad__1440__claro__00.png` (las filas resaltadas en verde acaban a 960 px y dejan una franja blanca a la derecha dentro de la misma tarjeta).
- **M · Cabecera de sección sobrecargada.** «Editar vista» ocupa un botón en todas las páginas, junto a «Pausar la actualización» y los atajos. En móvil son 4 filas de botones antes del contenido: `trozos/estacion-ahora__390__claro__m00.png`.
- **M · Controles pequeños en móvil.** Con menos de 40 px en algún lado: actividad 119 de 135, rendimiento del cultivo 152 de 185, composición 65 de 156, inventario 63 de 149 (`metricas.json`). Los «?» de ayuda quedan como óvalos estirados: `trozos/inicio__390__claro__m00.png`.
- **M · Fechas en formato `mm/dd/yyyy` y horas «08:00 AM»** en una web en español: son los controles nativos con la configuración regional del navegador. Visible en casi todos los filtros (`trozos/actividad__1440__claro__00.png`, `hojas/d08.png`).
- **B · La leyenda de la demo tapa la cabecera de la vista de pared** («setops · En vivo» y «Pantalla completa» quedan debajo): `trozos/pared__1440__claro__00.png`.
- **B · Siglas repetidas**: `caja1` y `caja2` son las dos «CA» en la barra, también plegada (`completas/x-barra-plegada.png`).

### Panel de inicio (`/inicio`)

- **A · Orden de prioridades invertido.** Tareas → «Lo último» → cajas. El clima en vivo, que es lo que justifica abrir la web, aparece tras 1 200 px. `trozos/inicio__1440__claro__00.png`.
- **A · «Lo último» duplica las alertas.** Las 3 alertas activas salen en la insignia roja de la barra, otra vez en «Lo último» y una tercera vez en la franja ámbar de la tarjeta de cada caja. Dos de ellas tienen literalmente el mismo texto con distinta caja al final. Misma captura.
- **M · La tarjeta de la caja mezcla tres niveles** (medidas con minigráfica, tabla de actuadores con frases completas, tarjetas de cultivo) sin jerarquía; la columna izquierda queda con un hueco grande bajo los enlaces: `trozos/inicio__1440__claro__01.png`.
- **M · `caja1`, vacía pero conectada, no aparece** más que como una línea en «Cajas con sitio». El panel solo enseña cajas con cultivo.
- **B · Frase suelta** «Para trasladar un cultivo, arrástralo…» flotando entre dos secciones con 80 px de aire arriba y abajo.
- **Móvil**: 5 432 px; las medidas llegan en la tercera pantalla y media. `trozos/inicio__390__claro__m00.png`.

### Promoción (`/`)

- **A · No vende.** Titular en 24 px, seis tarjetas de texto idénticas, ni una imagen del producto, de una caja o de una seta. Lo único con vida es la tarjeta «caja1, ahora mismo». `trozos/promo__1440__claro__00.png`.
- **A · Desborde en móvil** (M2).

### Actividad (`/actividad`)

- **M · Filtros que ocupan 150 px** en dos filas con 6 controles antes de la lista; el resumen «Últimas 24 horas» es una tarjeta casi vacía. `trozos/actividad__1440__claro__00.png`.
- **M · Columna de tipo de 190 px** («Tarea creada», «Alerta») que empuja el texto; el icono y el tipo podrían ser una sola marca.
- **B · «De las últimas 24 horas» va en verde** como si fuera un enlace.

### Tareas (`/tareas`)

- **M · Cada tarjeta lleva tres enlaces (`+1 día`, `+1 semana`, `Borrar`) pegados y subrayados**, con «Borrar» a 4 px de «+1 semana» y sin distinción de peligro. En móvil ocupan una fila propia por tarea. `trozos/tareas__1440__claro__00.png`, `trozos/tareas__390__claro__m00.png`.
- **M · El formulario «Apuntar una tarea» compite con la lista** a la misma altura y con el mismo peso; en móvil queda al final de 4 174 px (aunque el «+» lo resuelve).
- **B · En móvil la casilla redonda se deforma en óvalo** (32 × 44 px).

### Calendario (`/calendario`)

- **M · Celdas muy cargadas**: cada evento es una mini tarjeta con borde lateral, icono en línea propia y texto a tres o cuatro líneas; las tareas hechas van tachadas pero ocupan lo mismo. Los días vacíos miden 120 px y los llenos 400. `trozos/calendario__1440__claro__00.png`.
- **M · La franja de fase** («Reposo · Gírgola por…») se repite truncada en cada día en vez de ser una barra continua que cruce la semana.
- **B · Filtros en dos filas** con «Cultivo» y «Filtrar» descolgados.
- **Móvil**: bien convertido en agenda, pero «Apuntar una tarea este día» se repite bajo cada día. `trozos/calendario__390__claro__m00.png`.

### Cultivos (lista, todos, diario, flujo, recetas, etiquetas)

- **M · «En curso» es una tabla** con dos filas y dos tercios de pantalla vacíos; es la sección donde más pegaría una tarjeta visual por cultivo (fase, día, progreso). `trozos/cultivos__1440__claro__00.png`.
- **M · Título de página inconsistente entre pestañas hermanas**: «Cultivos», «Cultivos», «Diario de todos los cultivos», «Flujo de fases», «Especies y recetas», «Etiquetas con QR». La cabecera salta al cambiar de pestaña. `hojas/d12.png`, `hojas/d07.png`, `hojas/d06.png`.
- **M · Especies y recetas**: 4 337 px, 32 desplegables, 57 botones. La ficha de especie (tabla, perfiles, notas) va en una columna de 390 px y debajo los diagramas a todo el ancho. El diagrama de flujo es bueno pero se repite casi idéntico por receta. `hojas/d06.png`.
- **M · Flujo de fases**: el nodo con un cultivo dentro crece y descoloca las flechas; las etiquetas de las aristas («Terminar: al cosechar / Terminar ya: a mano») se pisan. `hojas/d07.png`.
- **B · Diario**: las fotos de ejemplo son miniaturas de 66 px en una lista de texto; el diario podría ser mucho más visual. `hojas/d12.png`.
- **B · Etiquetas**: la vista previa A4 ocupa 1 400 px casi en blanco. `hojas/d15.png`.

### Un cultivo (resumen, diario, fases, rendimiento y clima, ajustes, informe)

- **A · Resumen sin foco.** Arriba, tres líneas de metadatos grises, una frase en negrita, tres cifras sin relieve, un párrafo de insumos, el linaje y tres botones; el estado en vivo llega a los 700 px. No hay ninguna imagen del cultivo aunque tenga fotos. `trozos/cultivo-resumen__1440__claro__00.png`.
- **A · Los nombres de fase se vuelven ilegibles** porque arrastran la nota interna: «Fructificación: Fructificación de gírgola (Pleurotus) (programado, sin cambiar las consignas: en la caja manda «Shiitake de demostración»)». En la tabla «Clima por fase» eso da celdas de 14 líneas en una columna de 80 px. `hojas/d27.png`, `hojas/d14.png`.
- **M · Línea de vida**: es la mejor pieza de visualización de la web, pero las tres filas de consigna (humedad en marrón, temperatura en rojo, CO₂ en verde macizo) son bloques saturados que se comen todo lo demás, y el color significa «porcentaje en consigna», no la magnitud, cosa que solo se entiende leyendo la leyenda. `trozos/cultivo-rendimiento__1440__claro__00.png`. En móvil gira a vertical y funciona. `trozos/cultivo-rendimiento__390__claro__m00.png`.
- **M · Gráfica de una sola barra** («Gramos por oleada», una barra de 640 g) dentro de una tarjeta. `hojas/d27.png`.
- **M · Ajustes**: «Hacer que mande este cultivo» es un botón a todo el ancho de la columna, distinto de todos los demás botones de la web. `hojas/d14.png`.
- **B · Fases**: tres botones apilados con su explicación entre paréntesis al lado. `hojas/d13.png`.

### Asistente de alta (`/cultivos/nuevo`) y panel derecho

- **M · El asistente deja el 60 % de la pantalla vacío** y el catálogo de especies es una frase corrida en gris en vez de opciones que elegir. `hojas/d15.png`.
- **M · Dos formas de empezar un cultivo en la misma cabecera** («Paso a paso» y «Empezar un cultivo»), y el panel rápido abre con un párrafo que explica el otro. `trozos/cultivos-panel-nuevo__1440__claro__00.png`.
- **B · Panel derecho**: bien resuelto (velo, ancho, cierre). Su borde izquierdo verde de 4 px es otro borde lateral más.

### Estaciones (lista y una estación)

- **A · «Ahora» es una tabla de frases.** Tres cifras y ocho filas «Atomizador A · apagado · Parado: la humedad está en su franja (85–95 %)». Es la pantalla del aparato y no hay ni un indicador gráfico: ni posición del valor dentro de su franja, ni estado de cada salida de un vistazo, ni la caja dibujada. Además aquí las medidas no llevan minigráfica y en el panel de inicio sí. `trozos/estacion-ahora__1440__claro__00.png`.
- **A · Configuración**: 4 419 px en una columna de 390 px, 8 grupos, ayudas de tres líneas bajo cada campo y un «Aplicar a la estación» por bloque. Es la página que más se beneficiaría de dos columnas o de pestañas internas. `hojas/d08.png`.
- **M · Histórico**: cuatro gráficas pequeñas con ejes a 10 px y las franjas de actividad con etiquetas cortadas («ent. INTE», «Atom. A»); debajo, la tabla «Actividad» sin tarjeta y con cabeceras a 16 px en negrita, distinta de todas las demás tablas. `trozos/estacion-historico__1440__claro__00.png`.
- **M · Placa y composición**: la tabla de salidas recorta su última columna («Estado y mo…», «Nebulizando de…») a 1440 px. Insignia «SIN DECLARAR» repetida cuatro veces. `hojas/d09.png`.
- **M · Mantenimiento**: tres columnas de naturaleza distinta (recordatorios, tareas, prueba de salidas, firmware) con cinco avisos ámbar; cuesta saber qué hay que hacer hoy. `hojas/d10.png`.
- **B · Diagnóstico** repite las mismas medidas y actuadores de «Ahora» con otro tamaño. `hojas/d11.png`.
- **B · Registro**: muro de texto de «Alertas» (tres párrafos) dentro de una página de registro. `hojas/d11.png`.
- **B · Lista de estaciones**: las dos tarjetas tienen alturas muy distintas porque una tiene 8 salidas y otra 3. `hojas/d07.png`.

### Gráficas (`/graficas`)

- **M · Con dos cajas la gráfica es ilegible**: dos series de un punto por minuto, ambas con marcadores, se pisan en una masa azul y roja; la de CO₂ es un bloque macizo. Hace falta suavizado o banda mín–máx por defecto. `trozos/graficas__1440__claro__00.png`, `hojas/d28.png`.
- **M · Botones «Descargar PNG / SVG» grandes bajo cada gráfica** y dos líneas de resumen en texto: ruido repetido tres veces.
- **M · Tope de 64 rem**: deja 110 px vacíos a la derecha mientras la cabecera llega al borde.
- **B · Navegación del periodo en píldoras de borde discontinuo**, un estilo que no existe en ningún otro sitio.

### Reglas

- **M · Las tarjetas de regla son lo más parecido a un buen componente** («Cuando… → hace…»), pero el editor vuelve a la columna estrecha con `fieldset` «Cuando…» / «…haz esto». `hojas/d01.png`, `hojas/d02.png`.
- **B · «Borrar…» como enlace subrayado** junto a tres botones.

### Inventario

- **M · Cuatro bloques con cuatro tratamientos**: lista de la compra (viñetas), formulario, tabla de insumos, tabla de equipo. La lista de la compra, que es lo accionable, es una viñeta de texto. `hojas/d02.png`.
- **M · En móvil cada pieza de equipo es una tarjeta de 200 px** con cinco pares clave-valor casi todos «0 unidades / sin precio»: 6 385 px de página. `hojas/m-inventario.png`.

### Informes y rendimiento

- **M · Informe semanal**: listas de definición grises sin tarjeta ni gráfico; las horas de cada actuador salen dos veces (como fila y dentro de «Actividad»). `hojas/d03.png`.
- **M · Rendimiento**: es la única página con fichas de cifra grande (bien), pero los gráficos de barras «por grupos» tienen etiquetas truncadas a 10 px («Pleurotus ost…», «Lentinula edo…») y casi todo «sin datos». Párrafo de 9 líneas antes de la primera tabla. `hojas/d04.png`.

### Sistema y sus pestañas

- **A · Ajustes es un documento, no una página de ajustes**: 3 670 px, 17 secciones, 1 019 palabras, variables de entorno en monoespaciada por todas partes y solo 5 controles reales. `hojas/d05.png`.
- **M · Ocho pestañas mezclan cosas de naturaleza distinta**: ajustes, integraciones, papelera, vistas, cableado (una herramienta de montaje), novedades, ayuda y el catálogo de componentes (para quien programa).
- **M · Novedades**: 14 016 px de un único párrafo-lista por versión, 10 164 palabras, sin subtítulos. En móvil, 42 310 px. `hojas/d18.png`.
- **B · Vistas, Papelera, Integraciones**: correctas; son las más claras del grupo. `hojas/d16.png`, `hojas/d17.png`.
- **B · Modo «Editar vista»**: funcional, pero añade píldoras «Sección / Datos» a cada bloque y casillas a cada entrada de la barra con un marco discontinuo; visualmente ruidoso. `hojas/d22.png`.

### Búsqueda, pared, acciones rápidas, 404

- **B · Buscar**: resultados como enlaces subrayados con una línea gris; los grupos no llevan contador. La paleta Ctrl+K está mejor resuelta que la página. `hojas/d20.png`, `completas/x-paleta.png`.
- **Vista de pared**: es la pantalla con más carácter de toda la web (cifras enormes, estado con forma y color). Es la prueba de que el sistema admite otra escala. `trozos/pared__1440__claro__00.png`.
- **B · Acciones rápidas** en escritorio: seis filas a 530 px de ancho en una pantalla vacía. `hojas/d21.png`.
- **B · 404**: correcta y sobria; única página con enlace «← Portada», resto de migas ya retiradas. `hojas/d22.png`.

---

## 3. Inconsistencias entre páginas

| Concepto | Formas en que se pinta | Dónde |
|---|---|---|
| **Medida en vivo** | Tesela con minigráfica (inicio, lista de estaciones, resumen del cultivo); tesela sin minigráfica («Ahora» y Diagnóstico de la estación); cifra gigante con estado a la derecha (pared) | `trozos/inicio__1440__claro__00.png`, `trozos/estacion-ahora__1440__claro__00.png`, `trozos/pared__1440__claro__00.png` |
| **Estado de un actuador** | Fila de texto «apagado/encendido» con frase; insignia «ENCENDIDA/APAGADA» (composición); lista en una frase «Encendido: A, B» (pared); «activado: su LED, encendido» (prueba) | `hojas/d09.png`, `hojas/d10.png` |
| **Aviso o alerta** | Franja ámbar sin borde con enlaces (estación, inicio); caja ámbar con borde izquierdo y título (lista de estaciones); fila de tabla con icono (actividad, «Lo último»); caja con borde completo ámbar (pared); tarjeta con contorno ámbar (mantenimiento) | `hojas/d07.png`, `hojas/d10.png` |
| **Tarjeta** | Con borde y fondo papel; con fondo gris sin borde (cultivo dentro de la caja); con borde izquierdo de color (tareas, cultivos en la estación); con borde discontinuo (vacíos, nodos previstos, modo edición) | `trozos/inicio__1440__claro__01.png`, `hojas/d29.png` |
| **Tabla** | En tarjeta con cabecera pequeña y ordenable (cultivos, inventario); sin tarjeta y cabecera a 16 px negrita (actividad del histórico); lista de definición gris (informes); rejilla de tres columnas sin cabecera (actuadores) | `trozos/cultivos__1440__claro__00.png`, `trozos/estacion-historico__1440__claro__00.png`, `hojas/d03.png` |
| **Acción secundaria** | Botón con borde; botón pequeño; enlace subrayado verde; enlace subrayado gris; `summary` con triángulo. «Borrar» aparece en al menos tres de ellas | `trozos/tareas__1440__claro__00.png`, `hojas/d01.png`, `hojas/d13.png` |
| **Botón principal** | Tres alturas distintas (pequeño de cabecera, normal, grande de «Pausar 10 min» y «Apuntar la tarea»); y uno a todo el ancho en Ajustes del cultivo | `trozos/estacion-ahora__1440__claro__00.png`, `hojas/d14.png` |
| **Selector de opción** | Píldoras rellenas (filtros de tareas, periodo del histórico, Mes/Semana/Agenda); píldoras de borde discontinuo (zoom de gráficas); enlaces subrayados («Por especie / Por receta»); pestañas subrayadas (cabecera) | `trozos/tareas__1440__claro__00.png`, `trozos/graficas__1440__claro__00.png`, `hojas/d04.png` |
| **Filtros** | Fila con «Filtrar» pequeño (actividad, inventario); «Filtrar» grande descolgado (calendario); «Buscar» (diario); `fieldset` con leyenda (calendario) | `trozos/actividad__1440__claro__00.png`, `trozos/calendario__1440__claro__00.png` |
| **Cabecera de sección** | Con pestañas y sin descripción; sin pestañas y con descripción; con «En vivo» y botón dentro del título; el `h1` cambia o no al cambiar de pestaña según la sección | `hojas/d12.png`, `hojas/d05.png` |
| **Texto de ayuda** | Párrafo gris de 16 px bajo el título; nota gris de 14 px; nota de 12 px bajo el campo; botón «?»; `summary`. A veces los cinco en la misma página | `hojas/d08.png` |
| **Fechas** | «7/12/26, 23:12», «6 dic 2026, 19:00», «17 nov 2026», «2026-12-07», «Lunes, 7 de diciembre», «7 dic, 23:12» | actividad, diario, cultivos, novedades, calendario, gráficas |
| **Insignia** | Píldora en versalitas con borde (estados); contador redondo (barra); «INFO / AVISO» (eventos); «Cambio de fase / Cosecha» en versalitas sin píldora (diario) | `hojas/d11.png`, `hojas/d12.png` |

Estado de cada fila tras la tarea «Interfaz 2.8» (diciembre de 2026):

- **Cerradas**: **Fechas** (todas salen de `web/src/lib/fechas.ts`, con `<time datetime>`;
  `tests/fechas.test.ts` lo vigila), **Selector de opción** (`SelectorSegmentado`), **Filtros**
  (`BarraFiltros`, siempre «Filtrar»), **Acción secundaria** y «Borrar» (`Boton` en sus
  variantes; acciones de tarjeta tras «⋯» con `MenuAcciones` y un solo «Borrar»), **Cabecera de
  sección** (el `<h1>` no cambia al cambiar de pestaña y el `<title>` es «Pestaña · Sección»),
  **Insignia** (el tipo de anotación del diario también es un `Chip`), **Aviso** y **Tarjeta**
  (primitivas `Aviso` y `Tarjeta`) y **Botón principal** (`Boton`, con dos tamaños). Tras la
  3.1, también **Medida en vivo** (`Medida`, con indicador de franja, en tres tamaños) y
  **Estado de un actuador** (`EstadoActuador`, en fila y en punto). Después, también **Tabla**:
  la actividad del histórico (y del explorador) y el informe semanal de cada estación son la
  `Tabla` común de `TablaDatos` (`tabla.tsx`), con su caja, su cabecera pequeña y su letra; la
  rejilla de tres columnas de los actuadores ya no es una tabla sino la lista de
  `EstadoActuador` (una salida por fila, con su estado), y se queda así.
- **En otras tareas del roadmap**: **Texto de ayuda** (2.5) y las alertas como centro propio (4.1).

---

## 4. Oportunidades

### Dirección de marca (arriesgada pero viable)

1. **«Cuaderno de campo micológico»**: llevar el crema y el pardo que ya existen hacia algo con autoría. Una serif con carácter para títulos y cifras (Fraunces, Newsreader o similar, servidas en local, que la web no tiene red) y una sans de datos con cifras tabulares para lecturas y tablas. Escala con contraste real: `h1` a 2–2,5 rem, cifras de medida a 2,5–3 rem como ya hace la pared.
2. **Un color por magnitud como sistema**: ya existen `--serie-hr`, `--serie-co2`, `--serie-temp`, `--serie-vpd`. Usarlos siempre que aparezca esa magnitud (tesela, gráfica, fila de la línea de vida, icono), y dejar el musgo solo para acción y «en consigna». Hoy la línea de vida pinta la humedad en marrón y el CO₂ en verde, contradiciendo las gráficas.
3. **Ilustración propia**: un juego pequeño de dibujos a línea de las especies del catálogo (gírgola, shiitake, melena de león, reishi…) para tarjetas de cultivo, recetas, estados vacíos y la portada. Sustituye además a las siglas «SD / GP / CA».
4. **Modo «invernadero» en oscuro** como tema estrella: el oscuro ya es el mejor; darle protagonismo en la portada y en la pared.

### Panel de inicio como cuadro de mandos

- Franja superior con una **tesela por caja**: tres diales o barras de franja (valor actual marcado dentro de su banda de consigna), puntos de estado de las salidas y la fase del cultivo con su progreso. Todo lo que hoy dice la tabla de frases, de un vistazo.
- **«Qué toca ahora»** fusionando tareas vencidas y alertas activas en una sola cola priorizada, sin triplicar las alertas.
- Rejilla que a partir de ~1600 px pone actividad reciente en un lateral en vez de estirar tarjetas.
- La vista de pared demuestra el tono; el panel debería quedar a medio camino entre ella y lo actual.

### Visualización de datos

- **Indicador de franja** (valor, objetivo y banda) como componente único para toda medida en vivo.
- **Gráficas**: banda mín–máx con media suavizada por defecto y el minuto a minuto solo al acercar; cursor compartido entre las gráficas apiladas; tramos de actuador como franjas bajo el eje con etiquetas enteras.
- **Línea de vida**: filas de consigna como mapa de calor tenue con el color de cada magnitud; fotos del diario como miniaturas sobre el eje.
- **Calendario**: fases como barras continuas que cruzan los días (tipo Gantt), eventos como puntos compactos con detalle al pasar o tocar.
- **Fase del cultivo como anillo o barra de progreso** («día 3 de ~7») en tarjetas y en la cabecera del cultivo.
- **La caja dibujada**: un esquema de la estación con sus salidas iluminadas según su estado, para «Ahora» y para la composición (ya hay SVG de cableado de los que partir).

### Estructura y densidad

- **Densidad configurable** (cómoda / compacta) como preferencia de dispositivo, junto al tema. Y que la vista «Por defecto» venga con las explicaciones plegadas tras un «?», no desplegadas.
- **Un solo contenedor** con dos anchos nombrados (lectura ~70 caracteres, datos a todo el ancho) y formularios en dos columnas en escritorio.
- **Configuración y Sistema con navegación interna** (índice lateral fijo) en vez de una columna de 4 000 px; sacar Cableado, Novedades, Ayuda y Componentes de las pestañas de Sistema a un grupo «Referencia».
- **Una barra de acciones por tarjeta** (menú «⋯» con posponer y borrar) en lugar de tres enlaces subrayados.
- Unificar en componentes únicos: aviso, tesela de medida, estado de actuador, filtro, selector segmentado y formato de fecha (sección 3).

### Microinteracciones

- Destello breve del valor cuando cambia una lectura en vivo, y pulso en el punto «conectada».
- Completar una tarea con animación de la casilla y la tarjeta plegándose, con «Deshacer» en el aviso temporal.
- Transición del panel derecho y de las pestañas con View Transitions; esqueletos con la forma real de las teselas.
- Todo bajo `prefers-reduced-motion`, que ya se respeta.

### Estados vacíos y primera vez

- Estado vacío con dibujo, una frase y **un botón** (hoy solo el de «Cultivo» en la estación lo lleva). Ejemplos: sin cultivos, sin reglas (ya hay plantillas: enseñarlas ahí), sin fotos, sin movimientos.
- Recorrido de primera vez: dar de alta una caja → elegir especie → empezar cultivo, con el asistente actual como base y el catálogo como tarjetas ilustradas elegibles.

### Funciones que la interfaz pide

1. **Galería y evolución en fotos** del cultivo en primer plano (comparador antes/después, pase de diapositivas por días). Las fotos existen pero viven como miniaturas de 66 px.
2. **Centro de alertas** único con estados (activa, vista, pospuesta, resuelta) y «posponer», en vez de tres apariciones de la misma alerta.
3. **Comparar cajas en vivo** lado a lado (mismas escalas), no solo en el explorador de gráficas.
4. **Tablero de cultivos por fase** (columnas incubación / fructificación / reposo, arrastrando para cambiar de fase): el flujo de fases ya lo insinúa.
5. **Resumen del día** arriba del panel («hoy: 2 tareas, shiitake cambia de fase el jueves, caja2 fría 3 h esta noche»).
6. **Predicción visible**: próxima oleada estimada y fecha de agotamiento del depósito como cuenta atrás en la tarjeta de la caja (los datos ya se calculan y hoy están en una frase del histórico).
7. **Lista de la compra como lista marcable** en el móvil, con cantidades y «comprado».
8. **Anotación en un toque desde la tarjeta** con foto (cámara) y peso, sin pasar por el panel.
9. **Instalable como aplicación** con icono propio y pantalla de inicio en el panel o en acciones rápidas (ya hay `icono-192/512.png`).
10. **Portada de promoción con capturas reales** y un vídeo corto o gráfica viva a tamaño grande.

### Orden sugerido para el roadmap

1. Arreglar M1 y M2 (demo en móvil y desbordes): son fallos, no gusto.
2. Contenedor y anchos; fusión de alertas y orden del panel de inicio.
3. Tipografía, escala y color por magnitud (cambia la percepción de toda la web con poco código, porque todo pasa por `variables.css`).
4. Componentes únicos: tesela de medida con franja, estado de actuador, aviso, selector, filtros.
5. Rediseño de «Ahora» de la estación y del resumen del cultivo con esos componentes.
6. Gráficas suavizadas y calendario con barras de fase.
7. Ilustración, estados vacíos, microinteracciones.
8. Funciones nuevas (galería, centro de alertas, tablero por fase).
