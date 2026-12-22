# Roadmap de la interfaz

Plan de mejora de la web (UX, UI, estilo, componentes y funciones nuevas) trazado el
2026-12-07 sobre la web 0.4.0, a partir de dos auditorías:

- [auditoria-visual.md](auditoria-visual.md): todas las páginas a 1440 y 390 px, en claro y
  oscuro. Diagnóstico, problemas por sección, inconsistencias y oportunidades.
- [auditoria-codigo.md](auditoria-codigo.md): tokens, hojas, componentes, gráficas, tests
  acoplados al aspecto y deuda que frena un rediseño.

Las tareas viven en Incubar (objetivo «Setops»), encadenadas con dependencias en este orden.

## Diagnóstico en cuatro frases

1. La base es sana (sin colores sueltos, escalas forzadas por test, buen tema oscuro), pero el
   sistema de diseño llega a los valores y no a las piezas: botones, campos, avisos, tarjetas
   y plegables se redeclaran a mano.
2. La web es correcta pero sosa: una sola fuente del sistema, escala tipográfica plana, el
   62 % del texto a 14 px o menos, un verde que hace de todo, ninguna imagen y demasiado texto
   explicativo.
3. Lo importante llega tarde: en el panel el clima en vivo aparece tras 1200 px, las alertas
   salen tres veces, y «Ahora» de una estación es una tabla de frases.
4. No hay red visual: ningún test de captura, y muchos tests fijan clases, así que rediseñar
   rompe tests sin que ninguno diga si quedó bien.

## Fases

### 0. Fallos (se arreglan ya)
- La demo en móvil enseña la primera pantalla vacía, y su leyenda tapa la vista de pared.
- Desbordes horizontales en móvil: promoción, mantenimiento de una estación, inicio.

### 1. Cimientos (no cambian un píxel; hacen seguro lo arriesgado)
- Catálogo partido por secciones, con fundamentos y las piezas que faltan.
- Regresión visual por capturas sobre el catálogo y las pantallas principales.
- Tests desacoplados del aspecto.
- Capa semántica de tokens (acento, estados, superficies, sombras, capas, pesos) y `@layer`.
- Primitivas: `Boton`, `Campo`, `Aviso`, `Tarjeta`, `Plegable`, `Chip` y utilidades de composición.
- `panel.tsx` y `cultivo.tsx` partidos por sección; CSS compartido fuera de `paginas/`;
  `movil.css` repartido.

### 2. Identidad
- Tres direcciones visuales como maquetas navegables, y **la persona elige** una.
- Aplicarla: tipografía servida en local, paleta, escala, radios, sombras y un color por magnitud.
- Contenedor único con dos anchos; formularios en dos columnas.
- Menos texto: explicaciones tras «?» por defecto y densidad cómoda o compacta.
- Ilustración de las especies y estados vacíos con acción; microinteracciones.
- Consistencia: fechas, «Borrar», selectores, filtros y títulos de página.

### 3. Pantallas
- Componentes de datos únicos: medida con indicador de franja y estado de actuador.
- Panel de inicio como cuadro de mandos, con una sola cola «Qué toca ahora».
- «Ahora» de la estación con la caja dibujada; Configuración y Sistema con índice lateral.
- Resumen del cultivo con foco, progreso de fase y fotos.
- Gráficas unificadas, y después suavizadas con banda mín–máx y cursor compartido.
- Calendario con fases como barras; móvil; portada de promoción; remate de accesibilidad.

### 4. Funciones nuevas
- Centro de alertas con posponer; resumen del día y cuentas atrás (depósito, próxima oleada).
- Galería y evolución en fotos; tablero de cultivos por fase; comparar cajas en vivo.
- Lista de la compra marcable; anotación en un toque con foto; web instalable como aplicación.

### 5. Repaso de diciembre (web 0.10.0, 2026-12-10)
- Hecho: estado general de cada caja (✓ ▲ ✕ ‖ ○) en su cabecera, el inicio y la portada; marcas
  en las pestañas y alertas por caja en la barra; anillo en la medida fuera de consigna; tono en
  «Qué hacer con la caja»; medidas en una columna en el móvil; salidas ordenadas por función y
  en una línea; tiempo en consigna y ratos fuera de consigna en «Histórico»; la barra conserva
  la subsección; índice lateral en «Registro».
- Queda: nada de esta lista (el selector de caja y el índice de «Placa y composición» están en la
  sección 7).

### 6. Gráficas (web 0.11.0, 2026-12-10)
- Hecho: rótulos a 12 px en pantalla a cualquier ancho (antes, 5 px en el móvil); ajustes
  rápidos en `/graficas` (tipo, periodo, cajas y magnitudes a un toque); panel «Configurar» que
  enseña solo lo del tipo marcado, con «Ver» pegado abajo; bandas más tenues con varias cajas;
  descarga PNG/SVG en una línea discreta.
- Hecho en web 0.12.0 (2026-12-10): gráficas más altas en el móvil, con un segundo dibujo de
  360 × 270 para pantallas estrechas en líneas, comparar cajas, distribución y actividad.
- Hecho en web 0.16.0: el segundo dibujo también en el rendimiento (curvas, cosechas apiladas,
  nubes de clima y barras por oleada) y en comparar cultivos; la salud de la placa ya lo tenía
  (usa `Grafica`).
- Queda: nada de esta lista.

### 7. Uso diario, remate visual y funciones (trazado el 2026-12-10 sobre la web 0.12.0)
- Uso diario: el chip de estado general se abre con sus motivos y enlaces; selector de caja en la
  cabecera del móvil; editar tareas y anotaciones del diario; rango libre de `/graficas` sin marcar
  «Entre dos fechas»; «Estaciones» sin repetir cada caja; tendencia de cada medida; alertas en el
  título de la pestaña; índice en «Placa y composición» en pantallas amplias.
- Visual: segundo dibujo estrecho en rendimiento y comparar cultivos; alertas e incidencias como
  marcas en el «Histórico»; tiempo en consigna frente al periodo anterior; salidas en el mismo
  orden en la tabla de actividad.
- Funciones: gráficas guardadas; exportar e importar recetas; una serie por salida añadida en el
  explorador; reordenar la barra con el dedo.
- Hecho en web 0.19.0: exportar una receta («Descargar», JSON) e importarla («Importar una
  receta»), validada y guardada como propia.
- Hecho en web 0.13.0: editar una tarea pendiente desde «Editar» de su menú «⋯» (en `/tareas`,
  el cultivo y la estación) o desde su panel del calendario, en el panel derecho.
- Hecho en web 0.14.0: editar una anotación del diario desde «Editar» de su menú «⋯», en el
  panel derecho (un cambio de fase, solo texto y etiquetas).
- Hecho: añadir fotos a una anotación ya hecha desde su «Editar», hasta el máximo de cuatro.
- Hecho en web 0.15.0: «Estaciones» sin repetir cada caja; con cuatro o menos, la comparación va
  bajo las tarjetas con solo una fila de franjas en escala común y las gráficas.
- Hecho en web 0.16.0: tendencia de cada medida (↗ sube, ↘ baja, → estable) frente a media
  hora antes, en «Ahora», «Estaciones» y la tarjeta de cada caja.
- Hecho en web 0.17.0: alertas (▲) e incidencias (✕) como marcas en las gráficas del «Histórico»,
  con el tope de 150 del explorador.
- Hecho: rango libre de `/graficas` sin marcar «Entre dos fechas» (el formulario manda `r0`,
  `desde0` y `hasta0`, y la dirección se limpia al llegar).
- Hecho en web 0.19.0: una serie por salida añadida en el explorador (`m=salida:<id>`, en los
  ajustes rápidos, en «Configurar» y como columna del CSV).
- Hecho: «(N)» de alertas pendientes al principio del título de la pestaña (`generateMetadata`
  del layout; nada sin sesión).
- Hecho en web 0.18.0: tiempo en consigna del «Histórico» frente al periodo anterior de la misma
  duración (▲ ▼ = y texto bajo la cifra; nada sin datos anteriores o con la retención).
- Hecho en web 0.17.0: gráficas guardadas en el explorador (fila «Guardadas» bajo la cabecera,
  guardar, renombrar y borrar en «Configurar», y en la paleta de Ctrl+K).
- Hecho: reordenar la barra con el dedo («Ordenar», al pie de la barra, pone «Subir» y
  «Bajar» de 44 px a cada entrada y cada grupo; mismo orden y misma cookie que el arrastre).
- Son 17 tareas en Incubar (objetivo «Setops»), con sus dependencias; cada una marca aquí lo suyo
  como hecho al cerrar. Lo que queda en las secciones 5 y 6 está entre ellas.

### 8. Fiabilidad, rendimiento y ampliaciones (trazado el 2026-12-11 sobre la web 0.19.0)

- Fiabilidad: los formularios no pierden lo escrito cuando el servidor rechaza algo; la salud
  de los canales de aviso en «Sistema»; el informe, el resumen y los avisos de las reglas se
  reintentan; las copias de seguridad avisan cuando fallan y se listan en «Sistema»; las
  pruebas con navegador y la zona horaria de los tests, explícitas.
- Hecho: la salud de los canales de aviso en «Sistema» (y en la actividad).
- Hecho: los formularios no pierden lo escrito cuando el servidor rechaza algo
  (`useAccionFormulario`; posponer una tarea y duplicar una receta avisan si fallan).
- Hecho: el informe, el resumen y los avisos de las reglas se reintentan.
- Rendimiento y pruebas: la barra, el layout y el «Histórico» más baratos (con índices
  nuevos); el diario de un cultivo por páginas; ninguna página fuera de la auditoría de
  accesibilidad ni del test de 44 px; fuera el código muerto.
- Hecho: el diario de un cultivo por páginas.
- Funciones: el resumen de la mañana completo por el canal; callar una regla de alerta en una
  caja; añadir fotos a una anotación ya hecha; oleadas y coste por kilo al comparar cultivos
  y en el tablero de rendimiento; «Placa y composición» con la última composición vista
  cuando la placa no responde.
- Son 15 tareas de web en Incubar (objetivo «Setops»), más 5 de firmware que se siguen en
  `docs/roadmap.md` (ola 18); cada una marca aquí lo suyo como hecho al cerrar.
- Hecho (comprobado el 2026-12-20 contra `CHANGELOG.md`): las copias de seguridad avisan
  cuando fallan y se listan en «Sistema»; fuera el código muerto; el resumen de la mañana
  completo por el canal; callar una regla de alerta en una caja; añadir fotos a una anotación
  ya hecha; oleadas y coste por kilo al comparar cultivos y en el tablero de rendimiento;
  «Placa y composición» con la última composición vista.

### 9. Jerarquía, descubribilidad y sistema de diseño (trazada el 2026-12-20 sobre la web 0.25.0)

Lo que queda tras las secciones anteriores no es que falte algo, sino que lo importante no
destaca y algunos ajustes no se encuentran: una caja con problemas se ve igual que una sana,
«Lo último» llama más que «Qué toca ahora», y el 2026-12-20 hubo que buscar a mano la casilla
de la sonda del sustrato, plegada dentro de «Instalación».

- Jerarquía: la portada destaca las cajas que piden atención; «Qué toca ahora» por grupos y
  «Lo último» más callado; «Ahora» dice cada problema una vez y avisa de los datos viejos; el
  contador de alertas con el tono de su gravedad.
- Usabilidad: el buscador encuentra los ajustes de cada estación; «Configuración» sin
  ajustes escondidos; las pestañas del móvil enseñan que hay más; «Aplicar a la estación»
  igual en todos los formularios y a la vista.
- Sistema de diseño: @bardioc/ui 0.11.4 (lo nuevo de esa versión casi no encaja con una web
  que funciona sin JavaScript: `Tile`, `FacetedFilter` y el `details` de `StatusLabel` se
  apuntan como no usados); `ListaDatos` sobre el `DescriptionList` horizontal; todas las
  casillas con `CampoCasilla`; un solo botón «Copiar».
- Son 13 tareas en Incubar (objetivo «Setops»), con sus dependencias; cada una marca aquí lo
  suyo como hecho al cerrar. Para no chocar en los PNG, ninguna actualiza las referencias de
  `test:visual`: la última de la lista las regenera todas.
- Hecho: la portada destaca las cajas que piden atención.
- Hecho: «Qué toca ahora» por grupos (urgente, las cajas, tareas vencidas, para hoy) y «Lo último» más callado.
- Hecho: «Ahora» dice cada problema una vez (el color, en el aviso de arriba) y avisa de cuándo son las medidas de una caja que no responde, con las cifras atenuadas.
- Hecho: «Configuración» de una estación sin ajustes escondidos.
- Hecho: el buscador y la paleta encuentran los ajustes de cada estación y los grupos de «Sistema».
- Hecho: @bardioc/ui 0.11.4, con lo que no se usa de esa versión apuntado en el catálogo y en el README.
- Hecho: «Aplicar a la estación» igual en todos los formularios que cambian la placa (`BarraAplicar`), pegada abajo mientras hay cambios sin aplicar y con aviso al salir de la página.
- Hecho: las pestañas del móvil enseñan que hay más (degradado y marca en el borde) y traen la activa a la vista.
- Hecho: todas las casillas con `CampoCasilla`, y `tests/a-mano.test.ts` no deja escribirlas a mano.
- Hecho: un solo botón «Copiar» (`BotonCopiar`), que es el único que toca el portapapeles.
- Hecho: el contador de alertas lleva el tono de su gravedad y «Sistema» cuenta lo mismo que la barra.
- Hecho: `ListaDatos` en columnas es el `DescriptionList` horizontal de Bardioc, sin rejilla ni apilado a mano.

### 10. Lo importante de un vistazo y el uso en el móvil (trazada el 2026-12-21 sobre la web 0.27.0)

La ronda anterior ordenó la portada y la configuración. Al usarla a diario quedan
contradicciones («En orden» junto a una alerta, lo pospuesto en ámbar), páginas que en el
móvil miden veinte pantallas y sitios donde hay que leer para saber cuánto falta.

- Estado y acciones: «En orden» solo sin nada pendiente; los avisos de mantenimiento de
  «Ahora» se apuntan en un toque y respetan lo pospuesto; las alertas con el tono de su
  gravedad y un mismo título en todas partes.
- Móvil: la portada dice qué pide atención y qué está encendido; «Placa y composición» en
  acordeón; el dibujo de la caja legible y las salidas en una línea; el resumen de un cultivo
  con lo diario primero.
- Menos ruido: las casillas no encogen; las salidas de «Cambiar la composición» plegadas; las
  marcas del «Histórico» una vez; «Mantenimiento» con barra de progreso y sin el aviso fijo
  del firmware; «Tareas» con «Mañana» a la vista.
- Son 13 tareas en Incubar (objetivo «Setops»); cada una marca aquí lo suyo como hecho al
  cerrar, con una línea «Hecho: …» al final de esta sección.
- Hecho: los avisos de mantenimiento de «Ahora» se apuntan con «Hecho hoy» y lo pospuesto no sale en ámbar.

Reglas comunes de las tareas de esta sección (además de las de «Reglas para todas las
tareas», que mandan salvo en lo de las capturas):

- Lee antes `CLAUDE.md`, `web/AGENTS.md` (esta versión de Next difiere de la habitual:
  consulta `web/node_modules/next/dist/docs/`) y `web/README.md` («Estilos»).
- Una clase, una hoja; solo tokens de la capa semántica; nada de colores, pesos ni medidas
  sueltas; los cortes de anchura, solo los de `variables.css`.
- Enlaces internos con el `Enlace` de la web (`@/app/componentes/enlace`): la web corre
  también bajo una ruta base en Home Assistant.
- Tiene que seguir funcionando sin JavaScript y en modo demo (que no escribe nada; los
  botones nuevos que escriben pasan por la guarda de la demo como los demás).
- No quites información ni funciones: reordena, agrupa, pliega o dibuja.
- No toques `firmware/` ni `docs/api.md`. No subas la versión de la web.
- No actualices ni crees referencias de `test:visual` (`web/tests/visual/referencias/`): si
  puedes, corre `npm run test:visual` y lista en el PR qué capturas cambian. La última tarea
  de la sección las regenera todas, para no chocar en los PNG.
- Docs: entrada `(web)` en «Sin publicar» de `CHANGELOG.md`, `web/README.md` donde describa
  lo que cambias, y tu línea «Hecho: …» aquí.

- Hecho: «En orden» solo sin nada pendiente; con un mantenimiento vencido, «En orden · 1
  mantenimiento», que se abre con su «Apuntarlo» (en el móvil, «✓ 1 mant.»).
- Hecho: en el móvil, el aviso de atención dice entero qué pasa y en qué caja, y la tesela nombra lo encendido.
- Hecho: las casillas no encogen y su «?» va junto a la etiqueta (`CampoCasilla` y `Campo` con `trasEtiqueta`).
- Hecho: «Cambiar la composición» pliega las salidas que no se están tocando, con su resumen.
- Hecho: en «Perfiles», exportar e importar un paquete de perfiles propios (`perfiles.json`), con vista previa de lo que pasará con cada uno.
- Hecho: «Placa y composición» en acordeón en el móvil, con el resumen de cada sección y «Más datos» en cada ficha de salida.
- Hecho: en «Histórico», las alertas y notas del periodo se listan una vez bajo las gráficas (`sinListaMarcas` en `Grafica`), y `/graficas` ya no repite el tipo.
- Hecho: las alertas con el tono de su gravedad en el centro de alertas y un mismo título en todas partes (`tituloAlerta`); «Registro › Alertas» sin resueltas con su estado vacío; el título de lo nuevo de `/actividad` sin el color de los enlaces.
- Hecho: «Mantenimiento» con una barra de progreso por tarjeta (`BarraProgreso`), las vencidas primero, y el aviso del firmware solo junto a lo que actualiza.
- Hecho: en el móvil, el dibujo de la caja con los rótulos a 12 px y remitiendo a la lista, y las salidas en una línea.
- Hecho: en «Tareas», «Mañana» a la vista y con el «⋯» en la fila del título, el dueño delante en la línea de datos y la fase dicha una vez.
- Hecho: en el resumen de un cultivo, «Cómo va» y «Tareas» antes que la ficha (`#ficha`: insumos, coste, notas y linaje en plegables con su resumen, cerrados en el móvil).
- Hecho: las referencias de `test:visual` al día, con Diagnóstico, Mantenimiento y Registro de una
  estación y Actividad entre las pantallas.
- Queda: nada de esta lista.

## Reglas para todas las tareas

- Cada cambio de aspecto pasa por las capturas de regresión (fase 1) y actualiza sus líneas
  base a propósito, en el mismo PR.
- Todo componente nuevo se enseña en el catálogo (`/referencia/componentes`).
- Nada de quitar información o funciones: reordenar, agrupar, plegar o dibujar.
- La web sigue siendo local: fuentes e ilustraciones se sirven desde el repositorio.
- Se mantiene lo que ya está bien: tema oscuro, vista de pared, línea de vida, paleta Ctrl+K,
  funcionar sin JavaScript, vistas, accesibilidad comprobada por test.
