# Tres direcciones visuales para la web (registro)

Roadmap de la interfaz, fase 2 (identidad). Paso 2.1: tres identidades posibles, bien distintas,
para que la persona eligiera una, a partir de la [auditoría visual](../auditoria-visual.md)
(«Diagnóstico global» y «Oportunidades › Dirección de marca»). Paso 2.2: la elección. Paso 2.3:
aplicarla a toda la web. **Este documento es ya solo el registro**: las maquetas, su página de
muestra (`/sistema/componentes/direcciones`) y las letras de las direcciones no elegidas se
retiraron al aplicar la elegida; las capturas de abajo se quedan para comparar.

> [!note] Sustituida el 2026-12-14
> Al hacer la app de Home Assistant, la persona decidió que la web se vea como el panel de Home
> Assistant (su tema, su letra Roboto y sus radios) y usar @bardioc/ui como galería de
> componentes, para que la web suelta y la app sean la misma cosa. Lo de abajo es el registro de
> la identidad anterior. Cómo queda ahora: `web/README.md`, «Estilos» › «Identidad» y
> «Componentes de Bardioc».

## La decisión (paso 2.2, 2026-12-08)

**Cuaderno de campo, con la letra del instrumento de laboratorio.** Aplicada en el paso 2.3
(cómo queda, en `web/README.md`, «Estilos» › «Identidad»):

- Del cuaderno, todo menos la letra: los colores en claro y en oscuro (crema y pardo; oscuro
  «invernadero de noche»), el musgo solo para la acción y «en consigna», los enlaces en sepia, un
  color por magnitud (humedad azul, CO₂ ocre, temperatura teja, VPD violeta), la escala, los
  radios de 3 y 6 px, las sombras suaves de papel, la densidad holgada.
- La letra del laboratorio: IBM Plex Sans en títulos (seminegra), cifras y texto, e IBM Plex Mono
  en los datos y en las cifras de las medidas. Fraunces, Source Sans 3, Instrument Serif y Archivo
  no se usan.
- Del laboratorio, además: los rótulos de las medidas y los metadatos en versalitas pequeñas
  espaciadas (aplicado en el 2.3) y la densidad compacta como ajuste opcional (paso 2.5).
- De la editorial: el titular grande del panel de inicio («Todo en su sitio salvo…», paso 3.2,
  «Panel de inicio como cuadro de mandos») y la portada de promoción en negro y crema a tamaño de
  cartel, en Plex Sans y sin la serif editorial (paso 3.10).

Lo que se aplicó además del juego de tokens, por lo que la maqueta no alcanzaba: la banda y el
objetivo de las gráficas usan `--consigna` (el musgo de «en consigna») y no el acento; la línea de
vida pinta cada fila de clima con su magnitud; y lo que antes tomaba prestados los colores de las
magnitudes para otra cosa (las cajas del explorador, los cultivos al comparar, las especies
apiladas, los tipos de evento del calendario) tiene sus propios `--categoria-1…4`.

## Cómo se veían (ya retirado)

- En la web: **`/sistema/componentes/direcciones`** (enlazada desde el catálogo de componentes).
  El selector de arriba cambia de dirección (`?direccion=cuaderno`, `laboratorio`, `editorial`;
  «La de hoy» es la web tal cual, para comparar). El tema claro u oscuro se cambia como siempre,
  en la barra lateral. Cada dirección se ve en:
  1. una **maqueta del panel de inicio como cuadro de mandos** (estática, con datos fijos): una
     tesela por caja con sus tres medidas dentro de su franja de consigna, el progreso de la fase y
     las salidas; y una sola cola «Qué toca ahora» con alertas y tareas juntas;
  2. seis pantallas de muestra hechas con **los componentes de verdad**: panel de inicio, «Ahora»
     de una estación, resumen de un cultivo, una gráfica, un formulario (cambiar consignas) y una
     tabla.
- Cada dirección es solo un juego de tokens de la capa semántica (`web/src/lib/direcciones.ts`):
  letra, colores en claro y en oscuro, escala, radios, sombras y densidad. Se aplica con
  `data-direccion="<id>"` en `<html>`, sin tocar ninguna página: en la de muestra lo pone un
  componente al entrar y lo quita al salir, y por eso también cambian la barra lateral y la
  cabecera.
- Las letras se sirven desde el repositorio (`web/public/fuentes/<familia>/`, subconjunto latino en
  WOFF2, sacadas de los paquetes de Fontsource) con su licencia al lado (`OFL.txt`): todas son
  **SIL Open Font License 1.1**. Sin red, como el resto de la web. Pesan entre 15 y 67 kB cada
  archivo (312 kB las seis familias) y solo se descargan en la página de muestra.

## Las tres

| | Cuaderno de campo | Instrumento de laboratorio | Editorial de alto contraste |
|---|---|---|---|
| **Idea** | El crema y el pardo de hoy llevados a un cuaderno de micología | La caja como aparato de medida | Una revista de setas |
| **Títulos y cifras** | Fraunces (serif variable, con tamaño óptico), seminegra | IBM Plex Sans, seminegra | Instrument Serif (estrecha, de una grosura), redonda |
| **Texto y datos** | Source Sans 3, cifras tabulares | IBM Plex Sans; datos en IBM Plex Mono | Archivo, cifras tabulares |
| **Fondo / papel (claro)** | `#efe7d6` / `#fbf6ea`, crema tostado | `#e9edf0` / `#fbfcfd`, gris pizarra | `#f7f5f0` / `#ffffff`, blanco |
| **Fondo / papel (oscuro)** | `#15120e` / `#1f1b15`, «invernadero de noche» | `#0a0e11` / `#11181d`, panel de instrumento | `#0b0b0b` / `#141414`, negro |
| **Acento** | Musgo `#435a2e` (solo acción y «en consigna»); enlaces en sepia `#7d3c17` | Cian de señal `#086a85` / `#45d1e1` | Bermellón `#bf3510` / `#ff7043`; enlaces en negro subrayado |
| **Un color por magnitud** | Humedad azul, CO₂ ocre, temperatura teja, VPD violeta | Humedad cian, CO₂ oliva, temperatura naranja, VPD violeta | Humedad azul, CO₂ gris, temperatura bermellón, VPD violeta |
| **Escala de letra** | 13 · 15 · 17 · 24 · 40 px | 12 · 13 · 15 · 17 · 24 px | 12 · 14 · 16 · 30 · 52 px |
| **Radios** | 3 y 6 px | 2 y 3 px | 0 |
| **Sombras** | Suaves, de papel apoyado | Ninguna: filetes de 1 px, como un panel | Ninguna; la de más arriba es un marco negro de 2 px |
| **Densidad** | Holgada (+15 %) | Compacta (−20 %) | Muy holgada (hasta +50 % en los pasos grandes) |
| **Rótulos** | En redonda, como una nota | En versalitas espaciadas | En versalitas muy espaciadas |

En pantallas estrechas (hasta 40rem), el cuaderno y la editorial bajan sus dos tamaños más grandes
para que quepan tres cifras en fila (en la editorial, con 52 px, la tarjeta de una caja ensanchaba la
página de un móvil de 390 a 473 px).

### Cuaderno de campo (la propuesta de la auditoría)

![Cuaderno de campo, claro, 1440 px](cuaderno-claro-1440.jpg)

- **A favor.** Es la única que dice «setas» sin un dibujo: papel, tinta parda, serif con
  carácter, y sigue siendo la web que ya existe (el oscuro cálido, que la auditoría señala como lo
  mejor resuelto, gana todavía más). La serif da jerarquía de verdad a títulos y cifras (`h1` a
  40 px, cifras de medida a 32), y el musgo deja de hacer de todo: queda para acción y «en
  consigna», los enlaces pasan a sepia y cada magnitud tiene su color también fuera de las gráficas.
  Source Sans es muy legible a 15–17 px y tiene cifras tabulares.
- **En contra.** Es la menos arriesgada de las tres: alguien podría verla como «lo de hoy, más
  bonito». La serif en cifras grandes ocupa más ancho que una sans (`1 450 ppm` aprieta la tesela
  de CO₂ a 1440 px). Las sombras suaves y el crema oscurecido piden cuidar los avisos ámbar, que se
  parecen al fondo (contraste del borde de un campo sobre el aviso: 3,35:1, el más justo).
- **Capturas.** [claro 1440](cuaderno-claro-1440.jpg) · [oscuro 1440](cuaderno-oscuro-1440.jpg) ·
  [claro 390](cuaderno-claro-390.jpg) · [oscuro 390](cuaderno-oscuro-390.jpg)

### Instrumento de laboratorio

![Instrumento de laboratorio, oscuro, 1440 px](laboratorio-oscuro-1440.jpg)

- **A favor.** La más densa y la más «aparato»: entra el doble en pantalla (la página de muestra
  mide 4 081 px frente a 5 219 del cuaderno), las cifras en monoespaciada no bailan al cambiar
  cada segundo y el cian de señal sobre pizarra se lee muy bien de lejos; es la más cercana a la
  vista de pared y a una pantalla en el cuarto de cultivo. El oscuro es su estado natural.
- **En contra.** Pierde todo lo orgánico: podría ser el panel de un servidor, que es justo la
  crítica de la auditoría («podría ser el panel de cualquier otro producto»). La letra pequeña
  (13 px las ayudas, 15 el texto) y las versalitas cansan en las páginas largas de texto (Sistema,
  Novedades). La monoespaciada ensancha las frases de los actuadores.
- **Capturas.** [claro 1440](laboratorio-claro-1440.jpg) · [oscuro 1440](laboratorio-oscuro-1440.jpg) ·
  [claro 390](laboratorio-claro-390.jpg) · [oscuro 390](laboratorio-oscuro-390.jpg)

### Editorial de alto contraste

![Editorial de alto contraste, claro, 1440 px](editorial-claro-1440.jpg)

- **A favor.** La de más personalidad y la que mejor vendería en la portada de promoción: titulares
  enormes en serif estrecha, negro sobre blanco y un solo color. El contraste es el más alto de las
  tres (texto sobre papel 19,7:1 en claro) y los controles llevan borde negro de 1 px, muy claros.
- **En contra.** Es la que más choca con una herramienta de uso diario: el bermellón es a la vez
  acento y color de la temperatura, y la banda de consigna de las gráficas (que hoy sale del
  acento) se tiñe de rojo, que se lee como alarma. Instrument Serif solo tiene una grosura y su «1»
  se parece a una «l» («caja1» se lee «cajal» en los títulos). Las versalitas tan espaciadas se
  salen de su columna en las teselas estrechas («TEMPERATURA»). Pide más aire: la página de muestra
  es la más larga (5 768 px).
- **Capturas.** [claro 1440](editorial-claro-1440.jpg) · [oscuro 1440](editorial-oscuro-1440.jpg) ·
  [claro 390](editorial-claro-390.jpg) · [oscuro 390](editorial-oscuro-390.jpg)

Para comparar, la web de hoy en la misma página: [claro 1440](hoy-claro-1440.jpg) ·
[oscuro 1440](hoy-oscuro-1440.jpg).

## Contraste AA

Comprobado de dos formas, en claro y en oscuro:

1. **En los tokens** (`web/tests/direcciones.test.ts`, retirado con las maquetas; la identidad
   aplicada la comprueba hoy `web/tests/accesibilidad.test.ts`): 32 pares de texto sobre su
   fondo (texto, secundario, acento, enlace, los cuatro estados sobre papel, fondo y su fondo
   propio, texto sobre el botón principal…) llegan a 4,5:1, y 9 de elementos gráficos (borde de los
   campos, anillo de foco, las cuatro series) a 3:1; las series siguen en 3:1 al 75 % de opacidad.
   Los mínimos:

   | Dirección | Texto, el par más justo | Gráficos, el más justo |
   |---|---|---|
   | Cuaderno, claro | 5,17 (ámbar sobre aviso) | 3,35 (borde de campo sobre aviso) |
   | Cuaderno, oscuro | 5,32 (secundario sobre acento claro) | 3,55 (borde de campo sobre aviso) |
   | Laboratorio, claro | 5,03 (acento sobre su fondo) | 3,36 (borde de campo sobre aviso) |
   | Laboratorio, oscuro | 5,26 (secundario sobre acento claro) | 3,54 (borde de campo sobre aviso) |
   | Editorial, claro | 4,62 (acento sobre su fondo) | 5,16 (foco sobre el fondo) |
   | Editorial, oscuro | 5,89 (acento sobre su fondo) | 6,71 (foco sobre papel) |

2. **En la página pintada**: el script de las capturas pasa la regla `color-contrast` de axe-core
   (WCAG AA) sobre la página entera, a 1440 y a 390 px. Cero fallos en las doce capturas de las
   direcciones y en las dos de la web de hoy, y ninguna página se sale de lo ancho de la ventana.

Con «más contraste» en el sistema, cada dirección hace lo mismo que la web de hoy: el texto
secundario pasa a ser el principal y los bordes finos, los de los campos.

## Recomendación

**El cuaderno de campo, con dos cosas de las otras dos.** Es la única que resuelve lo que la
auditoría echa en falta (que diga «setas», jerarquía, un color por magnitud, el musgo solo para
actuar) sin romper con lo que ya funciona (el oscuro cálido, el vocabulario de cultivador), y es la
que mejor aguanta las páginas de mucho texto. De las otras:

- del **laboratorio**, los rótulos de las medidas y los metadatos en versalitas pequeñas
  espaciadas y la densidad compacta como opción (paso 2.5, «densidad cómoda o compacta»): el
  cuaderno holgado por defecto, el compacto para la pared y para quien lo pida;
- de la **editorial**, el titular grande del panel («Todo en su sitio salvo…») y la portada de
  promoción en negro y crema, con la serif a tamaño de cartel.

Lo que habría que vigilar al aplicarla (paso 2.3): que la banda de consigna de las gráficas use el
color de «en consigna» y no el del acento (con un acento que no sea verde se lee como alarma), que
las cifras de cuatro dígitos con unidad quepan en la tesela, y el fondo de los avisos frente al
crema del fondo de la página.

## Las capturas

Las catorce capturas de esta carpeta (las tres direcciones en claro y oscuro a 1440 y 390 px, y la
web de antes a 1440) se hicieron con `web/scripts/capturas-direcciones.ts`, retirado con la página
de muestra: no se pueden rehacer y no hace falta. El aspecto actual de la web lo guardan las
referencias de la regresión visual (`web/tests/visual/referencias/`).
