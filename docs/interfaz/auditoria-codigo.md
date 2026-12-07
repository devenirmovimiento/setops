> Auditoría del 2026-12-07 sobre la web 0.4.0 (rutas relativas a `web/`). El plan que sale de aquí está en [roadmap.md](roadmap.md).

# Auditoría de código de la interfaz de setops (web 0.4.0)

Árbol analizado: `/home/loca/Documents/Code/setops-nav/web` (solo lectura; no se arrancó el servidor ni se tocó git).
Todas las cifras salen de grep o de scripts sobre el árbol (`/tmp/claude-1000/s/714253238460/scratchpad/auditoria/clases.py`, `reglas.py`, `tests.py`). Las rutas son relativas a `web/`. Los recuentos de patrones en TSX excluyen el catálogo (`src/app/sistema/componentes/`) salvo que se diga.

## 0. Resumen en una pantalla

- **La base es más sana de lo habitual**: 0 colores sueltos fuera de `variables.css`, 0 `style` con color, escalas de letra/espacio/radio forzadas por test, 4 `!important` (todos en `prefers-reduced-motion`), 2 selectores con `#id`, tema oscuro por `light-dark()`, sin librerías de UI ni de gráficas (4 dependencias: next, react, react-dom, bonjour-service).
- **El problema no es el desorden, es que el sistema de diseño se queda en el nivel de valores y no llega al de piezas**: 819 clases para 199 TSX, 1501 reglas, y los patrones visuales (caja de papel, aviso con borde de acento, píldora, lista sin viñetas, fila flexible) se redeclaran regla a regla en vez de componerse.
- **Los tokens tienen nombre de tono, no de función** (`--musgo` 110 usos, `--ambar` 51, `--rojo` 49): cambiar la identidad es cambiar valores con nombres que mienten, o renombrar 300+ referencias y los tests que citan los nombres.
- **Faltan tokens de todo lo que no son las tres escalas**: sombras, z-index (15 valores literales), pesos (3 valores, 101 usos), interlineados (11 valores), anchos de borde, anchos máximos (`44rem` 24 veces), columnas de rejilla (9 `minmax` distintos), tipografía (una sola `font-family`, del sistema).
- **No hay red visual**: ningún test de captura. Hay en cambio 499 literales `class=` en tests y 238 de las 819 clases citadas en ellos; 13 tests leen el CSS con expresiones regulares. Un rediseño rompe tests sin que ninguno diga si quedó bien.
- **Tres funciones-página de ~1000 líneas** (`PanelEstacion`, `DetalleCultivo`, catálogo) y **~10 gráficas SVG a mano** con ejes y márgenes copiados.

---

## 1. Sistema de diseño

### 1.1 Tamaño

- 78 hojas, **9749 líneas**, 1501 reglas, 4228 declaraciones, 819 clases distintas. `globals.css` (111 líneas) es solo índice.
- Mayores: `movil.css` 743 · `componentes/linea-de-vida.css` 379 · `paginas/calendario.css` 356 · `paginas/pared.css` 310 · `componentes/galeria.css` 305 · `paginas/recetas.css` 278 · `paginas/cableado.css` 275 · `paginas/cultivos.css` 272 · `componentes/tablas.css` 262 · `estructura/barra-lateral.css` 245 · `paginas/flujo.css` 233 · `base.css` 221.
- Reparto: 6 de estructura, 36 de componentes, 31 de páginas.

### 1.2 Tokens que hay (`src/app/estilos/variables.css`, 153 líneas, 88 propiedades)

| Familia | Tokens | Observación |
|---|---|---|
| Superficie y texto | `--fondo`, `--papel`, `--tinta`, `--suave`, `--borde`, `--borde-campo` | Solo dos niveles de superficie; no hay «elevada», «hundida» ni «hover». |
| Marca y estado | `--musgo`, `--musgo-claro`, `--sobre-musgo`, `--ambar(-claro)`, `--rojo(-claro)` | **Nombres de tono**. No existe `--acento`, `--aviso`, `--peligro`, `--exito`, ni un color «info/neutro». El verde hace a la vez de marca, de enlace, de foco y de «bien». |
| Series | `--serie-hr/co2/temp/vpd` | 4; el explorador necesita 6 y usa clases `serie-e0…5` (`paginas/graficas.css:75-95`). |
| Calor | `--calor-1…5` | bien |
| Cables / etiquetas | `--cable-*` (9), `--etiqueta-papel/tinta` | de dominio, bien aislados |
| Letra | `--letra-minima/pequena/base/titulo/grande` + 3 `--letra-pared-*` | Escala muy plana: 0.75 / 0.875 / 1 / 1.15 / 1.5 rem. `--letra-pequena` se usa **106** veces frente a 18 de `--letra-base`: la web entera está en 14 px. |
| Espacio | `--espacio-1…7` (0.125 → 2 rem) | Techo en 2 rem: no hay aire «de sección». |
| Radio | `--radio-pequeno` 6px (67 usos), `--radio` 10px (38), `--radio-pildora` (18) | bien |
| Movimiento | `--mov-rapido`, `--mov`, `--curva` | bien, 100 % de uso |
| Otros | `--alto-nav-inferior`, `--ancho-max-grafica`, `--ancho-max-esquema` | |

Tema oscuro: `@supports (color: light-dark())` (`variables.css:103-143`) + `:root[data-tema]`; `prefers-contrast: more` (`variables.css:148`). Sin `light-dark()` no hay tema oscuro (respaldo claro), aceptable.

### 1.3 Lo que NO tiene token (valores sueltos)

| Qué | Evidencia |
|---|---|
| **Sombras** | 14 `box-shadow`, 9 valores distintos. La misma sombra `0 2px 6px color-mix(--tinta N%)` con N = 14, 14, 18, 24: `componentes/aviso-temporal.css:30`, `paginas/arrastres.css:20`, `componentes/ayuda.css:46`, `componentes/acciones-rapidas.css:31`. |
| **Velos de modal** | `color-mix(--tinta 45%)`, `35%`, `45%`: `componentes/confirmacion.css:18`, `estructura/panel-derecho.css:9`, `componentes/acciones-rapidas.css:56`. |
| **z-index** | 20 declaraciones, 15 valores literales (0, 1, 2, 3, 10, 20, 24, 25, 26, 30, 35, 36, 40, 41). Sin escala ni nombres de capa. |
| **Peso de letra** | `600` ×47, `700` ×37, `400` ×17, `normal` ×1. Sin criterio escrito de cuándo 600 y cuándo 700. |
| **Interlineado** | 11 valores: 0, 1, 1.2, 1.25, 1.3, 1.45, 1.5, 1.6, y 3 en rem. |
| **Versalitas** | 11 reglas con `text-transform: uppercase` y 3 `letter-spacing` distintos (0.04, 0.05, 0.06 em): `mensajes.css:56`, `paleta.css:64`, `vistas.css:11`, `barra-lateral.css:69`, `panel-estacion.css:17`, `calendario.css:84`, `informe-cultivo.css:8`, `cableado.css:152`, `eventos.css:33`. |
| **Anchos de borde** | 236 literales en px: `1px` ×124, `2px` ×45, `4px` ×23, `3px` ×12. Bordes de acento a 3 y a 4 px mezclados. |
| **Ancho de lectura** | `max-width: 44rem` ×24, `48rem` ×3, `60rem` ×2, `34rem` ×2, `32rem` ×2, `24rem` ×2, `18rem` ×2. |
| **Rejillas** | 9 `minmax(min(100%, Nrem), 1fr)` con N = 8, 9, 11, 20, 22, 24, 26, 34. |
| **Zona táctil** | `44px` ×18 literal (17 en `movil.css`, 1 en `paginas/cultivos.css:265`). |
| **Opacidad** | 0.18, 0.45, 0.6, 0.75, 0.8. |
| **Tipografía** | Una sola familia (`system-ui…`, `variables.css:98`) y una monoespaciada repetida 2 veces. No hay token `--fuente-*`. |
| `font-size` suelto | Solo 2 (`11px`, `13px`, texto de SVG; excepciones listadas en el test). |

Colores: **0** hex fuera de `variables.css` (los 2 que salen son el `@supports` de `paginas/pared.css:18`), 9 `color-mix()` (todos sobre variables), 0 `rgb()/hsl()`. En TSX: 20 `style={…}` (9 en `componentes/linea-de-vida.tsx`, todos posiciones calculadas) y 0 `var(--…)`. Hex en TS: 28, de ellos 18 en `src/lib/cableado/svg.ts` (respaldo de SVG exportado, fijado por `tests/cableado.test.ts:246`), 3 en `src/lib/icono.ts`, 2 en `src/app/layout.tsx:50` (`themeColor`), 1 en `manifest.ts`. **Un cambio de paleta toca esos 4 archivos además de `variables.css`.**

### 1.4 Reglas duplicadas o casi

Bloques de ≥3 declaraciones idénticas: **38 grupos, 102 reglas**. Los que más pesan:

| Patrón | Veces | Dónde |
|---|---|---|
| Lista sin viñetas en rejilla (`display:grid; gap:espacio-3; list-style:none; margin:0; padding:0`) | 7 idénticas; **58** reglas con `list-style: none` | `acciones-rapidas.css:78`, `tareas.css:5`, `buscar.css:7`, `como-va.css:31`, `inventario.css:51`, `papelera.css:3`, `rapido.css:87` |
| Fila flexible que envuelve | 5 idénticas a `.fila`; **74** reglas con `display:flex; flex-wrap:wrap; gap` | `botones.css:14`, `inventario.css:66`, `cabecera-seccion.css:63`, `cultivos.css:248`, `inventario.css:59` |
| Cabecera con extremos (`space-between`) | 4 + 2 | `galeria.css:111`, `barra-lateral.css:17`, `integraciones.css:21`, `reglas.css:33`, `navegacion.css:61`, `pared.css:162` |
| Pila (`display:grid; gap`) de ≤3 declaraciones | **87** reglas | por toda la web |
| **Caja de papel** (`background: papel; border: 1px solid borde; border-radius: radio`) | **26** reglas la redeclaran en vez de usar `.tarjeta` | `tarjetas.css:3` (la «oficial»), `graficas.css:10`, `eventos.css:3`, `tablas.css:126`, `linea-actividad.css:6`, `ciclo.css:4`, `confirmacion.css:7`, `asistente.css:88`, `como-va.css:11`, `cultivos.css:50`, `flujo.css:37`, `reglas.css:14`, `rendimiento.css:21` y `:134`, `promocion.css:42`, `cableado.css:9`, `rapido.css:95`… |
| **Aviso con borde de acento** (`border-left: 3-4px solid`) | **23** reglas | `.advertencia` (`mensajes.css:131`) y `.aviso-prueba` (`prueba.css:18`) son idénticas en sus 6 declaraciones; además `.no-disponible`, `.resultado`, `.aviso-nombre`, `.aviso-composicion`, `.errores-composicion`, `.aviso-version`, `.aviso-informe`, `.aviso-paso`, `.errores-configurador`, `.aviso-temporal`, `.alertas li`, `.confirmacion`… |
| **Píldora** | **18** reglas con `--radio-pildora` | `.insignia`, `.tipo-anotacion`, `.rangos a`, `.filtros-tareas a`, `.plantillas-regla a`, `.etiquetas-anotacion li`, `.contador-alertas`, `.insignia-nav`, `.nodo-flujo-paso`, `.casilla-vista`, `.cal-apuntar`… Las tres primeras de enlace son «chips de filtro» con tres implementaciones. |
| Leyenda de gráfica | 2 idénticas (8 decl.) | `linea-de-vida.css:262` = `patrones.css:112` |
| Trazo de serie | 2 idénticas | `graficas.css:127` = `paginas/graficas.css:62` |
| Rejilla de tarjetas | 2 idénticas | `paginas/cultivos.css:4` = `paginas/portada.css:3` |
| Aviso ámbar de lista | 2 idénticas | `actuadores.css:48` = `avisos.css:12` |

### 1.5 Clases muertas y huérfanas

- **Definidas y no usadas: 2 reales**. `.indice-estacion` (`estructura/navegacion.css:5` y `:10`, `movil.css:78`; ni `src` ni `tests` la citan) y `.lv` (`paginas/informe-cultivo.css:181`, dentro de `@media print`; el componente usa `lv-marco`, así que **la regla de no partir la línea de vida al imprimir no se aplica**). Las otras 12 que salían (`p2…p112`, `serie-e0…5`) se construyen con plantilla (`linea-de-vida.tsx:133`, `grafica-explorador.tsx:192`). Es decir: el CSS no tiene basura; no hay nada que «limpiar» para ganar.
- **Usadas en `className` y sin regla: 98** (de 807). Son ganchos para tests o para selectores compuestos (`formulario-*` ×12, `tabla-*` ×6, `pared-*` ×3…), y unas cuantas que parecen olvidos de estilo: `zona-peligro` (`cultivos/[id]/cultivo.tsx:1071`), `aviso-borrado` (`estaciones/[id]/quitar/page.tsx:80`), `confirmar-quitar`, `novedades-version`, `pie-foto`, `estado-cultivo`, `tarea-origen`, `tarea-tipo`. Conviene separar por convención los ganchos (`data-*`, ya hay 55 atributos `data-` distintos usados como estado en CSS) de las clases de aspecto.
- **Clases definidas en más de una hoja (sin contar móvil): 77**. `.meta` en 9 hojas, `.grafica` en 9, `.evento` en 6, `.campo` en 6, `.ayuda` en 6, `.titulo-seccion` en 5, `.insignia` en 4, `.tarjeta` en 4, `.no-disponible` en 4, `.boton-confirmar` en 3. Cada página retoca la pieza compartida desde su hoja: tocar `.grafica` o `.tarjeta` obliga a revisar esas hojas.
- **Botones retocados fuera de su hoja**: 41 selectores que mencionan `button` / `.boton` fuera de `botones.css` y `base.css`.

### 1.6 Especificidad y acoplamiento al HTML

- `!important`: 4, todos en `base.css:97-105` (reducir movimiento). `#id` en selectores: 2 (`enlaces-y-rangos.css:10` `#eventos .titulo-seccion…`, `formularios-estacion.css:97` `#nombre h3`).
- Selectores con ≥4 partes de clase/pseudo: 64. `:has()`: 32.
- **390 de 1501 reglas (26 %) son «clase + etiqueta descendiente»** (`.x li`, `.x h3`, `.x > div`, `.tarjeta-cabecera a`…). Es lo que hace frágil cambiar el marcado: el aspecto depende de qué etiqueta hay dentro.
- **Botones definidos por etiqueta**: `button` (`base.css:196`) es el botón primario; `a.boton` (`botones.css:49`) es otro botón con otro relleno (`espacio-2` frente a `espacio-3`) y otra letra (`--letra-pequena` frente a heredada); `button.secundario` y `a.boton.secundario, label.boton.secundario` (`botones.css:28`, `:59`) son reglas distintas con rellenos distintos; `button.pequeno` vive en `mensajes.css:26` y no existe `a.boton.pequeno` aunque se escribe `className="boton pequeno"` 7 veces y `"boton secundario pequeno"` 19. **Un enlace-botón y un botón al lado no miden lo mismo.** No hay ni un `button:hover` ni `a.boton:hover` en toda la web (22 reglas `:hover`, ninguna de botones): el botón primario no reacciona al ratón.
- Vocabulario de estado inconsistente: `-bien/-aviso/-grave/-neutro` (insignias), `.resultado-bien/-mal`, `button.peligro`, `.error`, `.grave`, `.fuera`, `.caducada`, `data-urgencia="vencida"`, `data-estado`, `data-gravedad`, `data-nivel`.

### 1.7 Media queries

- `max-width`: 14 bloques, todos en `movil.css` (11 de `40rem`, 1 de `30rem`, 1 de `55.99rem`); `min-width: 56rem` ×2 (`barra-lateral.css:175`, `vistas.css:37`); `print` ×5 (`inventario`, `informe-cultivo`, `cableado`, `galeria`, `etiquetas`); `hover: none` ×1; `prefers-reduced-motion` ×2; `prefers-contrast` ×1.
- **Solo tres cortes y sin token** (`40rem`, `56rem`/`55.99rem`, `30rem`); no hay tramo de tableta ni de monitor ancho aunque el contenido «ocupa todo el ancho».
- `movil.css` toca **105 clases de 39 hojas** (16 de `linea-de-vida`, 10 de `tablas`, 8 de `cultivos`, 7 de `barra-lateral`): es el archivo que todo cambio de componente obliga a abrir, y donde chocan dos ramas. La regla existe para ganar la cascada por orden; con `@layer` se podría devolver cada bloque a su hoja.
- No hay `@container`: tarjetas y gráficas se adaptan al ancho de la ventana, no al de su hueco (importa con el panel derecho abierto, de 320 a 1400 px, `panel-derecho-cliente.tsx:58`).

### 1.8 Hojas de página que en realidad son de componente

Clases de `paginas/*.css` usadas desde `src/app/componentes/` o desde más de una ruta: `cultivos.css` 31 de 38, `recetas.css` 23/38, `flujo.css` 18/23, `graficas.css` 15/35, `rendimiento.css` 15/25, `cableado.css` 13/27, `informe-cultivo.css` 10/24, `rapido.css` 9/12, `inicio.css` 8/14, `promocion.css` 7/7. (La cifra incluye apariciones textuales, es una cota alta, pero el orden es fiable.) La frontera «componentes/ = compartido, paginas/ = de una página» ya no es cierta.

---

## 2. Componentes

### 2.1 Inventario

- `src/app/componentes/`: **118 archivos** (116 `.tsx` + 2 ganchos). 55 rutas (`page.tsx`), ninguna cliente. 26 archivos de componentes locales junto a páginas (6451 líneas).
- **71 archivos con `"use client"`** de 199 TSX; 19 con `"use server"`. Los de servidor son la mayoría de lo visual (gráficas, tablas, tarjetas); los cliente son formularios (28 archivos con `useActionState`, 78 usos), arrastres, paleta, panel derecho, lecturas de gráfica.
- `compartidos.tsx` (297 líneas) lleva `MensajeResultado`, `Ayuda`, `Vacio`, `NoDisponible`, `Seccion`, `Insignia`; no es cliente (sin hooks), sirve en los dos lados.

### 2.2 Archivos más largos (top 20, líneas)

| Líneas | Archivo | Nota |
|---|---|---|
| 1927 | `src/app/sistema/componentes/page.tsx` | catálogo: 4 funciones, una de ~1700 líneas |
| 1182 | `src/app/estaciones/[id]/panel.tsx` | `PanelEstacion` es **una función** desde la línea 168 hasta el final (~1000 líneas) |
| 1114 | `src/app/cultivos/[id]/cultivo.tsx` | `DetalleCultivo`, una función desde la 140 (~975 líneas) |
| 821 | `src/app/componentes/formularios-cultivo.tsx` | 13 componentes en un archivo cliente |
| 627 | `src/app/rendimiento/page.tsx` | |
| 627 | `src/app/placas/piezas.tsx` | 13 componentes |
| 591 | `src/app/cultivos/nuevo/page.tsx` | asistente, 5 pasos en una página |
| 563 | `src/app/componentes/formulario-composicion.tsx` | |
| 543 | `src/app/componentes/editor-receta.tsx` | |
| 506 | `src/app/graficas/page.tsx` | |
| 489 | `src/app/componentes/formularios-instalacion.tsx` | |
| 488 | `src/app/panel-inicio.tsx` | |
| 470 | `src/app/componentes/linea-de-vida.tsx` | |
| 459 | `src/app/componentes/formularios-inventario.tsx` | |
| 450 | `src/app/componentes/actividad.tsx` | |
| 441 | `src/app/componentes/formulario-consignas.tsx` | |
| 436 | `src/app/componentes/grafica.tsx` | |
| 428 | `src/app/componentes/tablero-rendimiento.tsx` | 4 gráficas distintas dentro |
| 422 | `src/app/recetas/page.tsx` | |
| 419 | `src/app/calendario/page.tsx` | |

### 2.3 Patrones a mano frente a componente (sin el catálogo)

| Patrón | Con componente | A mano | Comentario |
|---|---|---|---|
| Sección | `<Seccion>` 138 en 43 archivos | `<section>` **43 en 26 archivos** | Ver 2.4 |
| Plegable | `<SeccionPlegable>` 2 | `<details>` **45 en 30 archivos**, con ~28 clases distintas (`inventario-nuevo`, `editar-cultivo`, `nueva-tarea`, `mas-campos`, `otra-clave`, `subir-firmware`, `perfiles-propios`…) | No hay un «Plegable» genérico; 9 son `details.tabla-grafica` (la tabla alternativa de cada gráfica, copiada). |
| Tabla | `<Tabla>`/`<TablaDatos>` 10 en 7 | `<table>` **34 en 25 archivos**; 15 sin clase ni atributo; 19 envoltorios `tabla-desplazable` puestos a mano en 16 archivos | El README lo admite («el resto siguen como estaban»). |
| Campo de formulario | — (no existe `Campo`) | `className="campo"` **160 en 33 archivos**; 252 `<label>`, 315 `<input>`, 75 `<select>`, 6 `<textarea>`; ayuda de campo `<small className="ayuda">` 101 en 32; `className="error"` 21 en 14; `aria-describedby` 90; `aria-invalid` solo **12** | El cableado etiqueta–campo–ayuda–error–id se escribe a mano cada vez. Hay dos `Campo` locales (`formularios-funciones.tsx:51`, `cableado/formulario.tsx:12` `Pin`) que prueban la necesidad. Con 21 errores y 12 `aria-invalid`, hay campos con error visible sin marcar como inválidos. |
| Botón | `BotonConfirmar` 10, `BotonConmutador` 4 | `<button>` **162 en 82 archivos**; `className="boton…"` 86 en 39 con 6 combinaciones (`boton` 26, `boton secundario` 24, `boton secundario pequeno` 19, `boton pequeno` 7, `boton discreto pequeno` 1, + `boton-editar-vista`) | No hay componente `Boton` ni estado «enviando» común (`aria-busy` 7 usos). |
| Tarjeta | — (no existe `Tarjeta`) | `className="tarjeta…"` 11 en 11 archivos, `tarjeta-cabecera` 14 en 11, y **26 reglas CSS** que rehacen la caja | |
| Insignia | `<Insignia>` 27 en 21 | `className="insignia…"` 4 en 4 | casi resuelto |
| Estado vacío | `<Vacio>` 58 en 34 | `className="vacio…"` 9 en 5 | casi resuelto |
| No disponible | `<NoDisponible>` 50 en 19 | 4 en 4 | casi resuelto |
| Aviso / advertencia | `MensajeResultado` 52 en 28 | `advertencia` 2, `avisos` 8, más las **23 clases** de aviso con borde de acento (1.4) | No hay un `Aviso` con `tono`; cada pantalla tiene su `aviso-*`. |
| Cabecera de página | `<CabeceraSeccion>` 34 en 34 | `<h1>` 12 en 10 archivos | portada, pared, error, entrar, etiquetas, informe… |
| Títulos | (dentro de `Seccion`) | `<h2>` 31 en 17, `<h3>` 61 en 31 | Los `h3` de subbloque no tienen pieza. |
| Lista de definición | — | `<dl>` 22 en 14 (ficha, datos del informe, medidas) | patrón «dato + etiqueta» sin componente; `Medida` (`clima-cultivo.tsx`) cubre solo las medidas |
| Fila / acciones | — | `className="fila"` 67 en 39, `className="acciones…"` 28 en 20, `className="meta"` **281 en 80** | `.meta` es la clase más usada de la web y está retocada en 9 hojas |
| Modal | `useModal` 4 | `<dialog>` 12 en 5 | bien encaminado |
| Panel derecho | `<PanelDerecho>` 9 en 8 | — | resuelto |
| Enlace | `Link` (de `componentes/enlace`) 300 en 81 | `<a>` 70 en 33 | revisar cuáles deberían ser `Link` |

### 2.4 Las `<section>` a mano (43 en 26 archivos)

Se agrupan en: páginas de error (`error.tsx:12`, `global-error.tsx:27`, `not-found.tsx:16`); pantallas sin barra (`entrar/page.tsx:19`, `cultivos/nuevo/page.tsx:105`, tres `pantalla-etiquetas`, `estaciones/[id]/quitar/page.tsx:59`, `composicion/armado/page.tsx:51`); **el informe de cierre, 8 `bloque-informe`** (`cultivos/[id]/informe/page.tsx:92-362`); bloques repetidos por dato (`flujo/page.tsx:71,89,107` carriles; `pared/page.tsx:146,182`; `buscar/page.tsx:60`; `galeria-diario.tsx:100`; `lista-actividad.tsx:203`; `sistema/novedades/page.tsx:48`; `panel-inicio.tsx:237`; `calendario/page.tsx:190,339`); la promoción (`componentes/promocion.tsx:60,103,119`); y **secciones con título que sí deberían ser `Seccion`** según la propia norma del README: `cultivos/todos/page.tsx:115` (`#comparar`) y `:140` (`#exportar`), `graficas/page.tsx:231`, `graficas/patrones.tsx:19`, `graficas/actividad.tsx:20`, `informes/page.tsx:202,206`. Falta una pieza para «bloque repetido con título» (carril, día, grupo, versión): hoy son 10 marcados distintos.

### 2.5 Variantes de lo mismo con otro nombre

- **Chip de filtro**: `.rangos a`, `.filtros-tareas a`, `.plantillas-regla a`, `.tipo-anotacion`, `.cal-modos`.
- **Aviso**: `.advertencia` = `.aviso-prueba`; `.aviso-nombre`, `.aviso-composicion`, `.aviso-informe`, `.aviso-paso`, `.aviso-version`, `.aviso-union`, `.aviso-hermanos`, `.aviso-borrado` (sin regla), `.nota-servicio` (sin regla), `.nota-perfil`.
- **Lista de errores**: `.resultado ul`, `.errores-composicion`, `.errores-configurador`.
- **Leyenda**: `.lv-leyenda` = `.leyenda-calor`; `.leyenda-comparar`, `leyenda-serie` (sin regla), `.muestra-trazo` (SVG de 36×10 copiado 4 veces: `grafica.tsx:363,369`, `comparar-cultivos.tsx:137`, `tablero-rendimiento.tsx:134`).
- **Rejilla de tarjetas**: `.cultivos` = `.estaciones`; más las de 20/22/24/26/34 rem.
- **Cabecera con acciones**: `.tarjeta-cabecera`, `.titulo-seccion`, `.titulo-regla`, `.integracion-cabecera`, `.pared-caja-cabecera`, `.nodo-flujo-cabecera`, `.cabecera-panel`, `.visor-barra`.
- **Formularios**: 12 clases `formulario-*` sin regla y 4 con regla idéntica (`display:grid; gap; max-width:44rem`: `formularios-estacion.css:43,69,104`, `recetas.css:204`), más `.alta`.
- **Insignia de navegación** duplicada: `.insignia-nav` e `.icono-nav` definidas en `barra-lateral.css` y `acciones-rapidas.css`; `.contador-alertas` en `navegacion.css` y `barra-lateral.css`.

---

## 3. Catálogo (`/sistema/componentes`)

34 secciones (`src/app/sistema/componentes/secciones.ts`); la página importa 38 de los 118 módulos de `componentes/`. `tests/catalogo.test.ts` solo exige los de `compartidos.tsx`.

**Compartidos que faltan** (usados en ≥3 archivos y con 0 apariciones en el catálogo):

| Usos | Componente | Archivo |
|---|---|---|
| 6 | `EstadoConexion` | `avisos.tsx` |
| 6 | `AutoRefresco` | `auto-refresco.tsx` |
| 5 | `TarjetaEstado` | `tarjeta-estado.tsx` (la tarjeta principal de la web) |
| 5 / 4 / 3 | `Medida`, `EnConsigna`, `Actuador` | `clima-cultivo.tsx` |
| 4 | `InsigniaCultivo` (y `ListaCultivos`, 10 archivos la importan) | `lista-cultivos.tsx` |
| 4 / 4 | `Avisos`, `AlertasActivas` | `avisos.tsx`, `alertas.tsx` (el catálogo enseña «Avisos y alertas» con marcado propio, no con el componente) |
| 3 | `SeccionConsignas`, `InsigniaFueraDeServicio`, `IconoNav`, `FormularioTarea`, `DialogoConfirmar`, `BotonImprimirInforme`, `BotonConmutador`, `OpcionesImpresion` | |

También ausentes y reutilizables: `ListaEventos`, `CompararCultivos`, `RendimientoCultivo` y las 4 gráficas de `tablero-rendimiento.tsx`, `CampoFotos`, `Migas` (0 importaciones: posible código muerto, `componentes/migas.tsx`), `Esqueleto`, `ConmutadorTema`, `ContadorAlertas`, `NavegacionInferior`/`AccionesRapidas`, `PrimerosPasos`, `TarjetaPortada`.

**Y no hay página de fundamentos**: el catálogo no enseña los tokens (colores de los dos temas, escala de letra, espaciado, radios, sombras, movimiento) ni la tipografía. Para un rediseño es lo primero que se mira.

El catálogo son 1927 líneas en un `page.tsx`; partirlo por sección (un archivo por entrada de `secciones.ts`) es condición para que sirva de banco de pruebas visual.

---

## 4. Gráficas y visualización

- **Sin librería**: todo es SVG escrito a mano en componentes de servidor, más CSS para barras y rejillas. Lógica común en `src/lib/grafica.ts` (349 líneas: `escalaY`, `marcasX`, `tramos`, `caminoEscalones`, `resumenSerie`, `valoresPorHora`, `posicionarMarcas`, `puntoMasCercano`).
- **Implementaciones distintas: 11 gráficas SVG + 4 visualizaciones en HTML/CSS + 2 esquemas.**
  1. `Grafica` — serie temporal con banda de consigna (`grafica.tsx:250`, viewBox 720×220)
  2. `GraficaExplorador` — varias cajas (`grafica-explorador.tsx:170`, 720×210+)
  3. `GraficaDistribucion` — histograma (`grafica-distribucion.tsx:87`, 720×220)
  4. Comparación de cultivos (`comparar-cultivos.tsx:200`, 720×220)
  5. Barras de actividad (`actividad.tsx:110`, 720×180)
  6. Barras de oleadas (`rendimiento-cultivo.tsx:45`, 320×140)
  7-10. `tablero-rendimiento.tsx`: barras por grupo (`:97`, ancho 340), curvas acumuladas (`:175`, 720×260), barras apiladas (`:283`), nube de puntos (`:384`, 280×200)
  11. `Minigrafica` (`minigrafica.tsx:65`, 100×24)
  - HTML/CSS: `MapaCalor` (tabla), `LineaDeVidaCultivo` (rejilla CSS, 9 `style`), `CicloDiaNoche`, `micelio.tsx`
  - Esquemas: `src/lib/cableado/svg.ts` (cadena SVG, 741+ líneas) y `flechas-flujo.tsx` (flechas medidas en cliente)
- **Qué se repite**: 7 archivos declaran sus propios `ANCHO`/`ALTO`/`M` con márgenes casi iguales (`M.izq` = 44, 48, 52, 52, 52, 56); cada uno pinta su eje (23 `className="eje…"`, 15 `className="rejilla…"`) y su `<figure>` + `<figcaption>` + `<details className="tabla-grafica">` (9 copias) a mano; `const linea = (ps) => …` duplicada en `grafica.tsx:163` y `grafica-explorador.tsx:128`; el trazo de serie duplicado en CSS (1.4); la lectura con el puntero tiene dos implementaciones cliente (`lectura-grafica.tsx`, `lienzo-explorador.tsx`) y solo la tienen 2 de las 11 gráficas; `fontSize` del SVG: 11 en una (`rendimiento-cultivo.tsx:45`), 12 en otra (`tablero-rendimiento.tsx:97`), por CSS en el resto.
- **Qué unificar**: (a) un `MarcoGrafica` (figure, título, resumen en texto, leyenda, tabla alternativa, descarga); (b) primitivas `EjeY`, `EjeX`, `Rejilla`, `Banda`, `Serie`, `Barras`, `Leyenda` con una geometría común (`{ancho, alto, margenes}` → funciones `x()`/`y()`) en `lib/grafica.ts`; (c) una sola lectura con puntero para todas; (d) paleta categórica única (`--serie-1…8`) en vez de 4 `--serie-*` de magnitud + 6 `serie-eN` + `--color-evento` + `--marca` locales. No hace falta librería: con las primitivas, las 11 quedan en un tercio del código y heredan el estilo nuevo de una vez.

---

## 5. Accesibilidad e interacción (código)

**Bien resuelto**
- Foco: `:focus-visible { outline: 3px solid var(--musgo); outline-offset: 2px }` global (`base.css:13`); el único `outline: none` es `main:focus` (`base.css:19`). Enlace «Saltar al contenido» (`base.css:35`).
- `prefers-reduced-motion` global (`base.css:97`) y en galería; todas las transiciones usan `--mov*`.
- Tema: sigue al sistema con `color-scheme` + `light-dark()`, conmutable por cookie sin JS (`src/lib/tema.ts`); `prefers-contrast: more` (`variables.css:148`). Contraste de los dos temas comprobado por test (`tests/accesibilidad.test.ts:412-470`) y por axe en e2e (`tests/e2e/accesibilidad.e2e.ts`).
- Regiones vivas: `role="status"` 25, `role="alert"` 12, `aria-current` 23, `aria-pressed` 11. Modales con `<dialog>` nativo.
- Atajos: sistema completo y declarativo (`src/lib/atajos.ts`, `componentes/atajos-teclado.tsx`, hoja con `?`, secuencias tipo `G T`, apagables por cookie), flechas entre pestañas (`teclas-pestanas.tsx`).

**Huecos**
- **Zona táctil solo en móvil**: los 44 px están en `movil.css` (17) y uno en `cultivos.css:265`. En escritorio táctil o tableta (>40 rem) `a.boton` mide ~29 px de alto (`espacio-2` + letra pequeña) y `button.pequeno` menos. No hay `@media (pointer: coarse)`; solo un `hover: none` (`movil.css:392`).
- **Sin estado `:hover` ni `:active` de color en botones** (solo `translateY(1px)`, `base.css:65`); el foco es el único estado visible.
- **`aria-invalid` en 12 sitios frente a 21 mensajes de error de campo** y 160 campos: no hay pieza que lo garantice.
- `forced-colors`: 1 sola mención (`patrones.css:47`); insignias, bandas y series dependen del color de fondo.
- Foco del mismo color que la marca y que el botón primario: sobre un botón musgo el anillo se distingue solo por el `outline-offset`.
- `tabIndex` 41 usos y `onKeyDown` 5: revisar que lo enfocable a mano (celdas del mapa de calor, tramos de la línea de vida) tenga acción de teclado.
- `title=` 23: información solo al pasar el ratón.
- `aria-expanded` 1: los plegables se apoyan en `<details>` (correcto), pero el menú y el desplegable de vistas merecen revisión.

---

## 6. Deuda que frena un rediseño

1. **Sin red visual.** 0 tests de captura (`toMatchSnapshot`/`screenshot`: ninguno). Playwright ya está (`playwright-core`, 9 e2e, 1204 líneas en `web.e2e.ts`) y existe un catálogo con datos fijos: falta solo hacer la foto.
2. **Tests acoplados a clases y a texto de CSS.** 499 literales `class=` en tests; 238 de 819 clases citadas; 61 de 151 archivos de test. Los más atados: `tests/e2e/web.e2e.ts` (42 clases), `accesibilidad.test.ts` (33), `catalogo.test.ts` (27), `tabla.test.ts` (26), `patrones.test.ts` (23). Clases más fijadas: `panel-derecho` (36 citas), `grafica` (27), `solo-lector` (16), `navegacion` (15), `insignia` (15), `pestanas` (13), `migas` (12), `boton-confirmar` (11). 77 tests pintan con `renderToStaticMarkup` y comparan cadenas.
3. **13 tests leen el CSS con regex**, algunos fijando propiedad y valor: `tests/busqueda.test.ts:508-510` (`.paleta-opcion[aria-selected] … border-left-color: var(--musgo)`, `.resaltado … font-weight: 700`), `tests/patrones.test.ts:781-784`, `tests/tabla.test.ts:351-355`, `tests/boton-confirmar.test.ts:58`, `tests/catalogo.test.ts:201` (exige `\n.clase {` literal), `tests/cableado.test.ts:250`, `tests/esquema-placa.test.ts:354`, `tests/icono.test.ts:115`. Y `tests/escalas.test.ts` (264 líneas) fija el número de pasos de cada escala («5 de letra, 7 de espacio, 3 radios», `:112`) y la regla «móvil solo en `movil.css`» (`:249`): **ampliar la escala o mover las media queries a sus hojas exige cambiar el test primero.**
4. **Tokens con nombre de tono** (1.2): `--musgo` 110, `--ambar` 51+29, `--rojo` 49+14 usos; citados además en tests e `icono.ts`/`layout.tsx`/`manifest.ts`.
5. **Aspecto atado a etiquetas**: botón = `button` (cualquier `<button>` nuevo sale primario; 41 hojas lo corrigen), caja = `fieldset`, enlace = `summary`, y 390 reglas con descendiente por etiqueta.
6. **`movil.css` monolítico** (743 líneas, 105 clases de 39 hojas) y sin `@layer`: el orden de importación es el único mecanismo de prioridad.
7. **Tres funciones-página de ~1000 líneas** (`panel.tsx`, `cultivo.tsx`, catálogo): cualquier cambio de maquetación es un diff enorme y de conflicto seguro.
8. **Piezas que no existen como componente** (`Boton`, `Campo`, `Tarjeta`, `Aviso`, `Plegable`, `Chip`, `Lista`, `Pila`/`Fila`): el aspecto vive en 160 + 162 + 45 + 34 sitios de marcado.
9. **CSS de página que es de componente** (1.8) y 77 clases retocadas desde varias hojas.
10. **Colores fuera del CSS**: `src/lib/cableado/svg.ts` (18), `src/lib/icono.ts` (3), `layout.tsx:50`, `manifest.ts`.

---

## 7. Hallazgos priorizados

### Alto
| # | Hallazgo | Evidencia |
|---|---|---|
| A1 | No hay regresión visual; los tests fijan clases y texto de CSS | 0 capturas; 499 `class=` en tests; 238/819 clases; 13 tests con regex sobre CSS (`busqueda.test.ts:508`, `patrones.test.ts:781`, `escalas.test.ts:112,249`) |
| A2 | Tokens por tono y sin capa semántica | `--musgo` 110 usos haciendo de marca, enlace, foco y «bien»; sin `--acento/--exito/--aviso/--peligro` |
| A3 | Faltan tokens de sombra, capa, peso, interlineado, borde, ancho y rejilla | 9 sombras, 15 z-index, 11 interlineados, `44rem` ×24, 9 `minmax` |
| A4 | Botones definidos por etiqueta, con dos geometrías y sin hover | `base.css:196` frente a `botones.css:49,59`; `button.pequeno` en `mensajes.css:26`; 0 `:hover` de botón; 162 `<button>` + 86 `className="boton…"` |
| A5 | No existen `Campo`, `Tarjeta`, `Aviso`, `Plegable` | 160 `.campo` a mano; 26 reglas de caja; 23 de aviso; 45 `<details>` frente a 2 `SeccionPlegable` |
| A6 | Tres funciones-página de ~1000 líneas | `panel.tsx:168`, `cultivo.tsx:140`, `sistema/componentes/page.tsx` (1927) |

### Medio
| # | Hallazgo | Evidencia |
|---|---|---|
| M1 | 11 gráficas SVG con ejes, márgenes y marco copiados | 7 archivos con `ANCHO/ALTO/M`; 9 `details.tabla-grafica`; `linea` duplicada (`grafica.tsx:163`, `grafica-explorador.tsx:128`) |
| M2 | 34 `<table>` a mano frente a 10 `Tabla` | 15 sin clase; 19 `tabla-desplazable` manuales |
| M3 | `movil.css` monolítico, sin `@layer` ni `@container` | 743 líneas, 105 clases de 39 hojas; test `escalas.test.ts:249` |
| M4 | Escala tipográfica plana y web en 14 px | `--letra-pequena` 106 usos frente a 18 de `--letra-base`; 5 pasos entre 0.75 y 1.5 rem; una sola familia |
| M5 | Utilidades de composición redeclaradas | 87 pilas, 74 filas, 58 listas sin viñeta; 38 grupos de bloques idénticos (102 reglas) |
| M6 | Catálogo incompleto y sin fundamentos | 38 de 118 módulos; faltan `TarjetaEstado`, `EstadoConexion`, `Medida`, `Avisos`, `AlertasActivas`…; sin página de tokens |
| M7 | Hojas `paginas/` con estilos de componentes compartidos; 77 clases en varias hojas | `cultivos.css` 31/38, `recetas.css` 23/38, `flujo.css` 18/23; `.meta` y `.grafica` en 9 hojas |
| M8 | Accesibilidad de formularios y táctil | `aria-invalid` 12 frente a 21 errores; 44 px solo bajo 40 rem; sin `pointer: coarse` |
| M9 | 7 secciones con título fuera de `Seccion` y 8 bloques del informe | `cultivos/todos/page.tsx:115,140`, `graficas/page.tsx:231`, `informes/page.tsx:202,206`, `informe/page.tsx:92-362` |

### Bajo
| # | Hallazgo | Evidencia |
|---|---|---|
| B1 | Regla de impresión que no se aplica | `.informe-cultivo .lv` (`informe-cultivo.css:181`); la clase real es `lv-marco` |
| B2 | Clase muerta | `.indice-estacion` (`navegacion.css:5,10`, `movil.css:78`) |
| B3 | Componente sin importadores | `componentes/migas.tsx` (0 importaciones) |
| B4 | 98 clases en `className` sin regla, mezcla de ganchos y olvidos | `zona-peligro` (`cultivo.tsx:1071`), `aviso-borrado`, `confirmar-quitar`, `novedades-version` |
| B5 | 2 selectores con `#id`; vocabulario de estado disperso | `enlaces-y-rangos.css:10`, `formularios-estacion.css:97`; `bien/mal/grave/peligro/error/fuera/vencida` |
| B6 | Colores fuera del CSS | `cableado/svg.ts` (18), `icono.ts` (3), `layout.tsx:50`, `manifest.ts` |

---

## 8. Orden de trabajo propuesto

Cada paso abarata los siguientes. Los pasos 1 a 3 no cambian un píxel y son los que hacen seguro lo «arriesgado».

1. **Red visual sobre el catálogo** (A1). Partir `sistema/componentes/page.tsx` en un archivo por sección y añadir capturas Playwright por sección × tema (claro/oscuro) × ancho (móvil/escritorio), más 6-8 pantallas reales en modo demo. Añadir al catálogo una sección **Fundamentos** (tokens) y las piezas que faltan (M6). A partir de aquí cada cambio se ve.
2. **Desacoplar los tests del aspecto** (A1). Pasar los selectores de tests de clases a `data-*`/roles (empezando por las 8 clases más citadas), y sustituir los regex sobre CSS por comprobaciones de token o de captura. Reescribir `escalas.test.ts` para que valide «solo tokens» sin fijar el número de pasos ni la regla de `movil.css`.
3. **Capa semántica de tokens** (A2, A3). Añadir `--acento`, `--exito`, `--aviso`, `--peligro`, `--info`, `--superficie-1/2/3`, `--foco`, `--sombra-1/2/3`, `--velo`, `--capa-*`, `--peso-*`, `--interlinea-*`, `--borde-fino/medio/acento`, `--ancho-lectura`, `--col-min-*`, `--toque-min`, `--fuente-texto/-titulos/-mono`, `--serie-1…8`; al principio como alias de los actuales, y migrar las ~400 referencias con búsqueda y reemplazo por contexto. Llevar ahí los colores de `icono.ts`, `layout.tsx` y `manifest.ts`. Introducir `@layer` (base, estructura, componentes, páginas) para dejar de depender del orden.
4. **Primitivas** (A4, A5, M5). `Boton` (variante × tamaño, `<button>` o enlace con la misma geometría, hover/activo/ocupado), `Campo` (etiqueta, ayuda, error, `aria-invalid`, ids), `Tarjeta` (+cabecera), `Aviso` (tono), `Plegable`, `Chip`, y utilidades `Pila`/`Fila`/`Rejilla`/`Lista`. Quitar el aspecto de `button`, `fieldset` y `summary` desnudos. Migrar por familias con la red del paso 1: primero botones (248 sitios), luego campos (160), avisos (23 clases), cajas (26 reglas), plegables (45).
5. **Partir las páginas grandes** (A6, M9) en un componente por sección de `SECCIONES_ESTACION` / `SECCIONES_CULTIVO`, y pasar a `Seccion` las 7 que faltan y los bloques del informe. Mover a `componentes/*.css` lo que `paginas/*.css` tiene de compartido (M7) y devolver cada bloque de `movil.css` a su hoja (M3), con `@container` donde la pieza vive en huecos de ancho variable.
6. **Gráficas** (M1) y **tablas** (M2): `MarcoGrafica` + primitivas de eje/serie/leyenda y lectura con puntero común; migrar las 34 tablas a `Tabla` o a una `TablaSimple` con el envoltorio desplazable incluido.
7. **Cambio de identidad**: con todo lo anterior, tipografía, paleta, densidad (subir la base de 14 a 16 px, M4), radios, sombras y estados se cambian en `variables.css` y en ~8 primitivas, y las capturas dicen qué se movió.
8. **Remate**: táctil con `pointer: coarse` y `--toque-min` (M8), `forced-colors`, y limpieza de B1-B6.

Atajo si se quiere ver un cambio visual pronto: tras los pasos 1 y 3 ya se puede cambiar paleta, tipografía y sombras con riesgo acotado; lo que no se podrá tocar bien hasta el paso 4 son botones, campos y avisos.
