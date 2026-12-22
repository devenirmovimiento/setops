# Pantallas anchas: cómo se reparte el ancho

Pauta para toda pantalla nueva o que se rediseñe. La referencia es una ventana de 2560 px (un
monitor 4K con escala del 150 %), sin perder de vista 1920 px, el portátil (1440) y el móvil
(390). El detalle de cada página está en [`web/README.md`](../../web/README.md), «Estilos».

La regla de fondo: **el ancho que sobra se usa para poner cosas una al lado de otra, no para
estirar cada cosa**. Un párrafo, un campo o una columna de tabla no miden más por tener más
pantalla.

## Los dos anchos de página

| Ancho | Para qué |
|---|---|
| `--ancho-datos` (160rem, todo el ancho útil) | El de casi todas las páginas: paneles, listas, gráficas, tablas, ajustes y herramientas |
| `--ancho-lectura` (42rem, unos 70 caracteres) | Páginas de texto o de una sola acción (Ayuda, Novedades, la guía de construcción, una acción rápida, quitar una estación, entrar) |

Una página pide el de lectura con `ancho="lectura"` en su `CabeceraSeccion` o con
`data-ancho-pagina="lectura"` en su raíz. Ninguna hoja de página pone su propio `max-width` de
página.

Dentro de una página de datos, `--ancho-lectura` es además el tope del texto corrido (`main p`),
de los avisos y de un formulario de una sola columna. Única excepción: el resumen «Hoy:» del
panel, que es una fila de enlaces.

## Qué rejilla usar

| Contenido | Clase | Columnas |
|---|---|---|
| Varias gráficas | `.graficas` (`componentes/graficas.css`) | Flex, cada una pide `--min-grafica` (34rem; 38rem en `/graficas`): tres o cuatro por fila a 2560, dos a 1920, una en portátil y móvil. La que queda sola se estira hasta `--ancho-max-grafica` (80rem) |
| Grupos de un formulario, secciones de ajustes, cajas de un informe | `.rejilla-secciones` | 36rem como poco: tres a 2560, dos a 1920, una en portátil y móvil |
| Dos bloques de un formulario largo | `.dos-columnas` | Dos desde que el contenido pasa de 56rem |
| Tarjetas | `.rejilla` o `.rejilla-ancha` | Tantas como quepan de 16rem o de 26rem |
| Lo principal y lo secundario | `@container contenido (width > 80rem)` en la hoja de la página | Lo secundario (filtros, resumen, ficha) va a un lado |

- Lo que no se parte (una tabla grande, un plegable grande, unas notas) lleva `.ancho-completo`.
- Las rejillas se leen por filas, en el orden del teclado: sin `dense` ni `order`.
- Con menos cajas que columnas, cada una conserva su ancho (`auto-fill`, no `auto-fit`).
- Una tabla (`.tabla-datos`, `.tabla-caja`, `.tabla-placa`) mide desde 80rem lo que piden sus
  datos, nunca menos que el ancho de lectura: ninguna columna queda a cientos de píxeles de la
  anterior.
- En una fila de lista, lo que la identifica y su dato van juntos (la hora delante de lo que
  pasó, el estado junto a la salida), no en los dos extremos de la pantalla.
- Se pregunta al hueco (`@container contenido`), no a la ventana, y con los cortes de
  `variables.css`. Los tamaños máximos de gráficas y esquemas se ponen al ancho, nunca al alto.

## Cómo comprobarlo

`npm run test:visual` (en `web/`) captura las pantallas principales a 390, 1440, 1920 y 2560 px.
Una página que no esté en la batería se mira a mano a 2560×1440.

## Antes y después (2560 px)

La demo, antes del trabajo de pantallas anchas y con él aplicado.

| Pantalla | Antes | Después |
|---|---|---|
| `/graficas` | [antes](capturas/anchas-graficas-2560-antes.jpg) | [después](capturas/anchas-graficas-2560-despues.jpg) |
| `/estaciones/<id>` | [antes](capturas/anchas-estacion-ahora-2560-antes.jpg) | [después](capturas/anchas-estacion-ahora-2560-despues.jpg) |
| `/estaciones/<id>/configuracion` | [antes](capturas/anchas-estacion-configuracion-2560-antes.jpg) | [después](capturas/anchas-estacion-configuracion-2560-despues.jpg) |
| `/sistema` | [antes](capturas/anchas-sistema-2560-antes.jpg) | [después](capturas/anchas-sistema-2560-despues.jpg) |
| `/recetas` | [antes](capturas/anchas-recetas-2560-antes.jpg) | [después](capturas/anchas-recetas-2560-despues.jpg) |
