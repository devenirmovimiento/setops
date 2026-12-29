# La web con muchas cajas: línea base

Medición del 2026-12-24 sobre la web 0.29.0 (rama de «Escala 1»), antes de tocar la interfaz.
La web está pensada para 2–5 cajas; aquí se la mira con **30**. Es la referencia de las tareas
«Escala» (objetivo «Setops» en Incubar): cada una debería poder decir qué fila de estas tablas
mejora y cuál de los problemas de abajo cierra.

Las tareas «Escala» 1 a 11 están hechas: [«Estado final»](#estado-final) dice cómo queda cada
pantalla, qué se decidió y qué falta. Lo que va de «El escenario» a «Problemas que se ven» es la
foto de partida y no se actualiza.

## Estado final

Medido el 2026-12-26 con el mismo escenario y la misma máquina (`npm run medir:muchas-cajas
-- --sin-capturas`), la web compilada.

| Página | Mediana | HTML | Consultas SQL | Alto a 1440 px | Alto a 390 px |
|---|---:|---:|---:|---:|---:|
| `/` | 70 ms | 610 kB | 32 | 4311 px (4,8 pantallas) | 10.335 px (12,2) |
| `/estaciones` | 47 ms | 525 kB | 18 | 2388 px (2,7) | 6978 px (8,3) |
| `/cultivos` | 32 ms | 232 kB | 19 | 1897 px (2,1) | 7694 px (9,1) |
| `/tareas` | 56 ms | 724 kB | 19 | 6682 px (7,4) | 10.707 px (12,7) |
| `/graficas` | 445 ms | 1827 kB | 73 | 2690 px (3,0) | 2867 px (3,4) |
| `/pared` (columnas) | 50 ms | 550 kB | 8 | 900 px (1,0) | 844 px (1,0) |

La barra lateral mide 1018 px en una ventana de 900, con 26 enlaces. Ninguna página desborda en
horizontal.

| Pantalla | Con muchas cajas |
|---|---|
| Barra lateral y selector del móvil | por zona; solo las cajas con alertas, fijadas y la abierta, con filtro por nombre |
| Inicio | franja de estados, «Qué toca ahora» arriba y con tope, cajas por zona y gravedad, vista compacta o tarjetas |
| `/estaciones` | tabla que se ordena, busca, filtra y pagina, con acciones sobre varias cajas |
| `/cultivos`, `/flujo`, `/tareas`, alertas | filtro por caja y zona; páginas o topes |
| `/graficas` | desplegable de cajas por zona y «Comparar cajas» en rejilla |
| `/pared` | mosaico sin rotación |
| Avisos y servidor | alertas iguales agrupadas, sondeo con tope, consultas que no crecen con las cajas |

La regresión visual guarda el escenario a 390, 1440 y 2560 px (`web/tests/visual/muchas-cajas.visual.ts`):
el inicio compacto y en tarjetas, la barra, `/estaciones` en tabla, `/cultivos`, el tablero y la
pared en mosaico.

### Los umbrales

Todos los que dependen del número de cajas están en `web/src/lib/umbrales-cajas.ts`, y
`web/tests/umbrales-cajas.test.ts` falla si se declara uno fuera o se compara el número de cajas
con un número suelto.

| Con más de | Qué cambia | Nombre |
|---|---|---|
| 3 cajas con alertas | en el centro de alertas solo parten abiertos los grupos con algo grave | `GRUPOS_ALERTAS_ABIERTOS` |
| 4 cajas | franja de resumen en el inicio; el enlace de pared propone el mosaico | `UMBRAL_RESUMEN`, `UMBRAL_MOSAICO` |
| 6 cajas | las gráficas las eligen en un desplegable y las comparan en rejilla | `CAJAS_SUPERPUESTAS` |
| 6 cajas | en el móvil, la tira que abre el inicio enseña solo las tres primeras que piden atención y cuenta las demás | `UMBRAL_TIRA` |
| 8 cajas | barra recortada y buscadores, inicio compacto, `/estaciones` en tabla, lecturas en vivo cada 30 s, «Sistema» recomienda retención | `UMBRAL_CAJAS_BARRA`, `UMBRAL_COMPACTA`, `UMBRAL_TABLA`, `CAJAS_LECTURAS_AGRUPADAS`, `CAJAS_SIN_RETENCION` |

Además, la barra lleva «Todas» desde 5 estaciones, o sin ninguna (`ESTACIONES_SIN_TODAS`). Los topes de cuánto
se enseña de una vez (filas por página, tarjetas por columna, cajas en una comparación) no son
umbrales y siguen con lo suyo.

### Decisiones

- **Ocho es «muchas».** Todo lo que pinta las cajas una a una se compacta a la vez, para que
  ninguna pantalla vaya por un lado.
- **La forma elegida manda sobre el umbral** y se recuerda en cada dispositivo (inicio y
  `/estaciones`). Filtrar por zona no cambia de forma: cuentan las cajas dadas de alta.
- **Lo grave nunca se esconde**: las cajas con alertas salen en la barra, arriba en la cola del
  inicio y primero en el mosaico, y las tareas vencidas y de hoy no se paginan.
- **Un mantenimiento vencido es un aviso** (decidido el 2026-12-29), no «bien», en el inicio,
  `/estaciones` y la pared: las tres toman el estado de cada caja del mismo sitio (`estadoDeCaja`,
  `web/src/lib/estado-general.ts`) y dan el mismo número de cajas sin nada pendiente. En el
  escenario, 19 (6 con algo grave o sin conexión, 3 con aviso y 2 paradas). En pausa o fuera de servicio, manda eso.
- **Con ocho cajas o menos casi nada cambia**: las instalaciones pequeñas conservan las tarjetas.

### Pendiente

- `/graficas` sigue siendo la página más lenta y pesada.
- `/tareas` aún son 7 pantallas a 1440 px: las vencidas y las de hoy salen todas.
- En `/cultivos` a 1440 px los nombres de caja largos parten de línea por el guion.

## El escenario

`simulador/muchas-cajas.ts` define 30 cajas en cuatro salas (`incubacion-01`…`08`,
`fruct-a-01`…`10`, `fruct-b-01`…`08` y `lab-01`…`04`) con 59 cultivos de ocho especies, cada
uno con la receta de serie de su especie y empezado hace entre 1 y 90 días, así que unos
incuban y otros fructifican (24 con una cosecha apuntada). Lo que les pasa:

| Caja | Qué le pasa | Qué se ve |
|---|---|---|
| `fruct-a-06` | caída desde hace 6 h (el simulador no la levanta) | alerta grave «sin conexión», sin lecturas desde entonces |
| `incubacion-06` | en pausa de mantenimiento | todo apagado con el motivo `pausa` |
| `lab-02` | fuera de servicio, sin cultivos | no regula ni avisa |
| `incubacion-03` | el SCD40 no responde desde hace 3 h | alerta grave de fallo de sensor |
| `fruct-b-07` | el SHT45 no responde desde hace 3 h | alerta grave; atomizadores y calentador apagados |
| `fruct-a-03` | depósito vacío, sin flotador | los dos atomizadores «sin efecto» |
| `fruct-b-04` | depósito vacío, con flotador | «depósito sin agua» |
| `fruct-a-08` | puerta abierta desde hace 2 h | humedad fuera de consigna y atomizadores «sin efecto» |
| `incubacion-04`, `fruct-a-02`, `fruct-b-05` | toca rellenar el depósito | aviso de mantenimiento vencido |
| `lab-04` | recién montada, sin cultivos | caja vacía |

Además hay unas 110 tareas pendientes: las de las fases de las recetas y 14 manuales (3
vencidas, 5 para hoy y 6 futuras). Cada sala es una zona de la web («Escala 2»), en este orden:
«Sala de incubación», «Fructificación A (gírgolas)», «Fructificación B (shiitake y melena)» y
«Laboratorio»; `lab-04`, recién montada, queda sin zona. Las medidas de abajo son de antes de
que hubiera zonas.

```sh
npm run muchas-cajas          # siembra, simula y arranca la web en http://127.0.0.1:3030
npm run medir:muchas-cajas    # repite esta medición y las capturas
npm run test:e2e -- tests/e2e/muchas-cajas.e2e.ts
```

Detalle en [`web/README.md`](../../web/README.md), «Probar la web con muchas cajas».

## Tiempo de respuesta del servidor

`next start` (web compilada) con las 30 cajas, 24 h de lecturas por minuto de cada una (42 840
filas en `lecturas`; la caída, 18 h) y 29 estaciones simuladas contestando al sondeo. Cada
página se pide nueve veces seguidas desde la misma máquina: la primera y, de las ocho
siguientes, la mediana y el máximo, hasta recibir el HTML entero.

Máquina: 12th Gen Intel(R) Core(TM) i9-12900H (20 hilos), Node v22.23.4.

| Página | Primera petición | Mediana | Máximo | HTML |
|---|---:|---:|---:|---:|
| `/` | 494 ms | 145 ms | 192 ms | 1148 kB |
| `/estaciones` | 658 ms | 466 ms | 481 ms | 2119 kB |
| `/cultivos` | 50 ms | 43 ms | 53 ms | 390 kB |
| `/tareas` | 111 ms | 77 ms | 81 ms | 1136 kB |
| `/graficas` | 571 ms | 499 ms | 549 ms | 1851 kB |
| `/pared` | 64 ms | 58 ms | 67 ms | 550 kB |

Los tiempos dependen de la máquina: valen para comparar antes y después en la misma. Con las
dos cajas de la demo ninguna de estas páginas pasa de unas decenas de milisegundos. El inicio es
`/`: sin modo demo el panel es la portada (`/inicio` solo redirige a ella).

En una de seis pasadas `/graficas` respondió en 146 ms con 734 kB en vez de los 1,85 MB de las
demás. Era un fallo, ya corregido: las cajas eran las mismas, pero con medias de una hora en vez
de 10 minutos y el aviso de que la retención había borrado lecturas, que no era cierto. Pasaba si la
página se pedía en el minuto siguiente al final del histórico sembrado (la hora a la que empieza
la siembra): las últimas 24 h empezaban entonces antes de la primera lectura, y `rangoRecortado` (`web/src/lib/historico.ts`) tomaba el
resumen de la hora de esa lectura por una hora ya borrada. Fuera del escenario le pasaba a cualquier
caja que empezó a medir dentro del tramo pedido, y su CSV salía como «-incompleto». Ahora
`/graficas` pesa lo mismo en los dos casos.

## Consultas SQL por carga

Contadas en el proceso de la web con `web/tests/e2e/contar-sql.mjs` (envuelve `node:sqlite`): el
mínimo de cinco cargas, para dejar fuera las del sondeo de fondo.

| Página | Consultas SQL por carga | Consultas distintas |
|---|---:|---:|
| `/` | 529 | 26 |
| `/estaciones` | 45 | 11 |
| `/cultivos` | 133 | 13 |
| `/tareas` | 18 | 13 |
| `/graficas` | 65 | 21 |
| `/pared` | 90 | 7 |

**El inicio hace 529 consultas por carga**, y casi todas son la misma repetida por cultivo o por
caja (N+1):

| Veces | Consulta |
|---:|---|
| 118 | `SELECT * FROM programaciones WHERE cultivo_id = ? AND borrada_en IS NULL ORDER BY (estado = 'pendiente') DESC, cuando, id` |
| 118 | `SELECT id, nombre, descripcion FROM recetas ORDER BY nombre COLLATE NOCASE, id` |
| 59 | `SELECT f.id, f.anotacion_id, f.ancho, f.alto, a.ts, a.texto FROM cultivos c JOIN fotos f ON f.id = c.foto_portada JOIN anotaciones a ON a.id = f.anota…` |
| 59 | `SELECT f.id, f.anotacion_id, f.ancho, f.alto, a.ts, a.texto FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id WHERE a.cultivo_id = ? AND a.borr…` |
| 30 | `SELECT 1 FROM lecturas WHERE estacion_id = ? AND humedad_pct IS NOT NULL AND co2_ppm IS NOT NULL LIMIT 1` |
| 30 | `SELECT 1 WHERE EXISTS (SELECT 1 FROM mantenimientos WHERE estacion_id = ?1 AND tipo = 'calibracion_co2') OR EXISTS (SELECT 1 FROM eventos WHERE estaci…` |
| 30 | `SELECT c.*, e.nombre AS estacion_nombre, COALESCE((SELECT SUM(peso_g) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'cosecha' AND a.borrad…` |
| 30 | `SELECT COALESCE(SUM(CASE WHEN temperatura_c < t_objetivo_c - t_banda_c THEN 1 ELSE 0 END), 0) AS t0, COALESCE(SUM(CASE WHEN ts >= :noche_desde AND ts …` |
| 30 | `SELECT (SELECT COALESCE(MAX(id), 0) FROM mantenimientos WHERE estacion_id = ?) AS m, (SELECT COALESCE(MAX(id), 0) FROM eventos WHERE estacion_id = ? A…` |
| 4 | `SELECT * FROM alertas WHERE estado = 'activa' ORDER BY activada_en, id` |
| 3 | `SELECT valor FROM ajustes_web WHERE clave = ?` |
| 2 | `SELECT * FROM estaciones ORDER BY nombre, id` |

## Tamaño de las páginas en el navegador

Chromium a 390 × 844 (móvil, táctil) y a 1440 × 900. «Pantallas» es el alto del documento entre
el de la ventana: lo que hay que desplazarse para llegar al final.

| Página | Ancho | Alto del documento | Pantallas | Elementos | Desborde horizontal |
|---|---:|---:|---:|---:|---|
| `/` | 390 px | 29.934 px | 35.5 | 5509 | no |
| `/estaciones` | 390 px | 25.516 px | 30.2 | 6335 | no |
| `/cultivos` | 390 px | 16.562 px | 19.6 | 1768 | no |
| `/tareas` | 390 px | 17.392 px | 20.6 | 4672 | no |
| `/graficas` | 390 px | 2827 px | 3.3 | 2828 | no |
| `/pared` | 390 px | 844 px | 1.0 | 2776 | no |
| `/` | 1440 px | 14.650 px | 16.3 | 5509 | no |
| barra lateral | 1440 px | 2155 px (se ven 900) | 2.4 | 47 enlaces | |
| `/estaciones` | 1440 px | 9845 px | 10.9 | 6335 | no |
| `/cultivos` | 1440 px | 3830 px | 4.3 | 1768 | no |
| `/tareas` | 1440 px | 10.810 px | 12.0 | 4672 | no |
| `/graficas` | 1440 px | 2780 px | 3.1 | 2828 | no |
| `/pared` | 1440 px | 900 px | 1.0 | 2776 | no |

Ninguna desborda en horizontal, ni a 390 ni a 1440 px.

## Capturas de partida

Las tres primeras pantallas de cada página (el alto entero está en la tabla de arriba). Las del
inicio, las de la barra y las de `/estaciones` son las de antes de «Escala 3», «Escala 4» y
«Escala 5» (el después, más abajo). En las
del móvil, la navegación de abajo y el botón «+» salen a media imagen: van fijos a la ventana y la
captura junta tres pantallas.

| | 390 px | 1440 px |
|---|---|---|
| Inicio | ![Inicio a 390 px](capturas/muchas-cajas-inicio-antes-390.jpg) | ![Inicio a 1440 px](capturas/muchas-cajas-inicio-antes-1440.jpg) |
| Barra lateral | ![Barra a 390 px, tras «Más»](capturas/muchas-cajas-barra-antes-390.jpg) | ![Barra a 1440 px](capturas/muchas-cajas-barra-antes-1440.jpg) |
| `/estaciones` | ![Estaciones a 390 px](capturas/muchas-cajas-estaciones-antes-390.jpg) | ![Estaciones a 1440 px](capturas/muchas-cajas-estaciones-antes-1440.jpg) |

## Problemas que se ven

Los de la web de partida; entre paréntesis, la tarea «Escala» a la que apuntaba cada uno.

### Barra lateral

Arreglados en «Escala 3»: ver [«La barra lateral, antes y después»](#la-barra-lateral-antes-y-después).

1. **Un enlace por caja, sin agrupar ni filtrar.** La barra mide 2155 px en una ventana de 900:
   de las 30 cajas se ven siete, y «Sistema», «Referencia» y el cambio de tema quedan dos
   pantallas más abajo. En el móvil, tras «Más», pasa lo mismo: caben tres cajas (Escala 3).
2. **Orden alfabético.** `fruct-a-01` va antes que `incubacion-01`; la caída (`fruct-a-06`) es
   una más de la lista, con una insignia «1» igual que la de un aviso de mantenimiento. No hay
   forma de agrupar por sala (Escala 2 y 3).

### Inicio

Del 3 al 6, arreglados en «Escala 4»: ver [«El inicio, antes y después»](#el-inicio-antes-y-después).

3. **16 pantallas a 1440 px y 35 en el móvil.** Una tarjeta completa por caja (medidas, salidas,
   depósito y cada cultivo con sus acciones), a dos columnas en 1440 px. Para ver la caja caída
   hay que bajar tres pantallas; no hay vista compacta (Escala 4).
4. **Lo urgente no va arriba.** Las tarjetas salen por nombre, no por gravedad: la caída es la
   sexta, la del SHT45 caído la decimoséptima (Escala 4).
5. **El resumen «Hoy» es un párrafo de 40 líneas.** Lleva una frase por caja («fruct-a-01 estuvo
   fría 14 h en las últimas 24 h y seca 2 h 30 min…»), 28 seguidas, antes de las alertas activas,
   que quedan al final del párrafo. (Que casi todas hayan estado «frías» es del escenario: las
   cajas sin calentador siguen al aire de fuera del simulador; con cajas de verdad serían menos,
   pero la forma no escala igual.) (Escala 4)
6. **«Primeros pasos» enumera las 30 cajas** en «Poner su altitud y calibrar el CO₂», nombre a
   nombre (Escala 4 y 7: es un trabajo por lotes).
7. **529 consultas SQL por carga**, casi todas repetidas por cultivo o por caja, y 1,1 MB de HTML
   que se vuelve a pedir con cada refresco en vivo. Arreglado en «Escala 9»: ver [«El rendimiento,
   antes y después»](#el-rendimiento-antes-y-después).

### `/estaciones`

Arreglados en «Escala 5»: ver [«Estaciones, antes y después»](#estaciones-antes-y-después).

8. **11 pantallas a 1440 px y 30 en el móvil**, con la misma tarjeta grande por caja: no se puede
   ordenar, filtrar por estado ni elegir cuáles comparar (Escala 5).
9. **La página más lenta y pesada**: unos 450 ms y 2,1 MB de HTML, con tres gráficas pequeñas en
   línea por caja (Escala 5; sus consultas, en «Escala 9»).
10. **El resumen de cabecera no separa lo grave**: «30 estaciones, 29 conectadas, 1 fuera de
    servicio · 12 alertas activas» no dice cuáles; hay que recorrer la página (Escala 5).

### Cultivos, tareas, gráficas y pared

El 11 y el 12, arreglados en «Escala 6»: ver [«Filtrar por caja y zona»](#filtrar-por-caja-y-zona).
El 13 y el 14, arreglados en «Escala 10»: ver [«Gráficas y pared, antes y
después»](#gráficas-y-pared-antes-y-después).

11. **`/cultivos`: 59 cultivos en una lista de 20 pantallas en el móvil**, sin filtro por caja ni
    por sala, y 133 consultas por carga (Escala 6; las consultas, arregladas en «Escala 9»).
12. **`/tareas`: 12 pantallas a 1440 px y 1,1 MB de HTML** para unas 110 tareas, sin filtro por
    caja (Escala 6).
13. **`/graficas` tarda entre 420 y 510 ms según la pasada y pesa 1,9 MB** con las 30 cajas elegibles a la vez; no se
    puede elegir por sala (Escala 10).
14. **`/pared` cabe en una pantalla, pero con 30 cajas cada una queda diminuta**; no hay densidad
    ni elección por sala (Escala 10).

### Avisos

15. **Una alerta por caja y por salida.** La caja con la puerta abierta da tres (la humedad y un
    «sin efecto» por atomizador), y una caída general del WiFi serían 30 mensajes (Escala 8).
    Los mensajes, arreglados en «Escala 8»: las alertas iguales salen juntas, una por canal
    (`web/README.md`, «Avisos agrupados y tope por hora»).
16. **La misma avería sale dos veces en la tarjeta de la caja**: la alerta («Atomizador a sin
    efecto») y, debajo, el fallo que la causa con casi el mismo texto; en `fruct-a-03` son cuatro
    recuadros antes de las medidas, que en el móvil ocupan media pantalla (Escala 4 y 8). En el
    inicio ya no: las tarjetas solo dicen cuántas alertas hay.

## La barra lateral, antes y después

«Escala 3» (2026-12-24), con el mismo escenario y la web compilada. Las cajas de la barra van
agrupadas por zona, cada grupo plegable; con más de ocho (`UMBRAL_CAJAS_BARRA`) solo salen las
que tienen alertas, las fijadas y la abierta, bajo un campo que filtra por nombre entre las 30;
el resto queda tras «Todas las cajas (30)». Detalle en [`web/README.md`](../../web/README.md),
«Con muchas cajas».

| A 1440 × 900 | Antes | Después |
|---|---:|---:|
| Alto de la barra | 2155 px (2,4 pantallas) | 1018 px (1,1) |
| Enlaces | 47 | 26 |
| Cajas a la vista sin desplazar nada | 7 de 30, por orden alfabético | 4 de las 9 que tienen alertas; las otras 5, desplazando su lista |
| Final de «Referencia», la última sección | a unos 2000 px: dos pantallas más abajo | a 891 px: se ve sin desplazar |
| Llegar a una caja sin alertas | desplazar la barra hasta dar con ella | escribir parte del nombre en el filtro, o fijarla |

Lo único que queda bajo el pliegue a 900 px de alto es el pie (el tema, «Salir» y el lema) y
«Ordenar», como ya pasaba con cinco cajas. La lista de cajas ocupa lo que dejan libre las demás
secciones (169 px a 900 de alto, unas cuatro filas como poco; más en una ventana más alta) y
tiene su propio desplazamiento; plegando una zona caben las demás.

| | Antes | Después |
|---|---|---|
| 1440 px, claro | ![Antes](capturas/muchas-cajas-barra-antes-1440.jpg) | ![Después](capturas/muchas-cajas-barra-1440.jpg) |
| 1440 px, oscuro | | ![Después, en oscuro](capturas/muchas-cajas-barra-oscuro-1440.jpg) |
| 1440 px, dos zonas plegadas | | ![Con dos zonas plegadas](capturas/muchas-cajas-barra-plegadas-1440.jpg) |
| 390 px, tras «Más» | ![Antes](capturas/muchas-cajas-barra-antes-390.jpg) | ![Después](capturas/muchas-cajas-barra-390.jpg) ![Después, en oscuro](capturas/muchas-cajas-barra-oscuro-390.jpg) |
| 390 px, selector de caja | una lista plana de 29 cajas, sin buscador | ![Selector](capturas/muchas-cajas-selector-390.jpg) ![Selector, en oscuro](capturas/muchas-cajas-selector-oscuro-390.jpg) |

En el móvil la captura de «después» está desplazada hasta «Estaciones»; la de «antes», también
tras «Más», enseña el principio de la barra. El selector de caja del móvil (el ▾ junto al nombre
de la caja) agrupa por zona, pone primero las que tienen alertas y busca por nombre.

`npm run medir:muchas-cajas` vuelve a hacer `muchas-cajas-barra-390.jpg` y `-1440.jpg` con la
barra de ahora; las de partida se guardan aparte, en `muchas-cajas-barra-antes-*.jpg`, que ya no
se regeneran.

## El inicio, antes y después

«Escala 4» (2026-12-25), con el mismo escenario y la web compilada. «Qué toca ahora» va arriba
del todo con seis cosas como mucho; encima, una franja dice cuántas cajas hay en cada estado y
cada cifra filtra la lista; las cajas van agrupadas por zona y, dentro, por gravedad, y con más
de ocho se pintan en la vista compacta (una fila por caja), que se puede cambiar por las
tarjetas y se recuerda en cada dispositivo. Detalle en [`web/README.md`](../../web/README.md),
«Panel de inicio» («Con muchas cajas»).

| `/` | Antes | Después (compacta) |
|---|---:|---:|
| Alto a 1440 px | 14.650 px (16,3 pantallas) | 4254 px (4,7) |
| Alto a 390 px | 29.934 px (35,5 pantallas) | 10.173 px (12,1) |
| Elementos | 5509 | 2849 |
| HTML | 1148 kB | 578 kB |
| Mediana de respuesta | 145 ms | 105 ms |
| Consultas SQL por carga | 529 | 323 |
| Resumen de estados | no había | a 250 px del borde (1440) y a 163 px (390): se ve sin desplazarse |
| Principio de «Qué toca ahora» | debajo de las 30 tarjetas | a 310 px (1440) y a 284 px (390) |
| Final de «Qué toca ahora» a 1440 px | sin tope: unas 60 filas | a 848 px: entera en la primera pantalla |
| La caja caída (`fruct-a-06`) | la sexta tarjeta, tres pantallas más abajo | la tercera fila de la cola, y «○ 1 sin conexión» en la franja |
| Resumen «Hoy» a 1440 px | unas 40 líneas, una frase por caja | 4 líneas: dos cajas nombradas y «otras 28 cajas estuvieron fuera de consigna» |

Las consultas bajan porque la fila compacta no pinta lo que la tarjeta (el depósito, la foto de
portada, las oleadas) y la línea de tiempo de cada cultivo se calcula una vez; a cambio, cada
fila lee tres cuartos de hora de lecturas para la flecha de su tendencia (29 consultas). El resto
del N+1 se quitó en «Escala 9». «Primeros pasos», mientras salga (una instalación nueva), va
entre la cola y las cajas y nombra tres cajas y «27 más» en vez de las 30. En el móvil la cola
entera no cabe en una pantalla (cada cosa grave ocupa unas cinco líneas): se ven la franja y las
dos primeras, y cada caja en compacto mide unos 200 px porque cada chip de cultivo es una zona
táctil de 44 px.

En «Tarjetas», con más de ocho cajas, las que van bien siguen en fila debajo de las tarjetas de
su zona (8 tarjetas y 22 filas en el escenario: 5909 px a 1440, frente a los 14.650 de antes);
filtrando por «bien» salen todas en tarjeta.

| | Antes | Después |
|---|---|---|
| 1440 px, claro | ![Antes](capturas/muchas-cajas-inicio-antes-1440.jpg) | ![Después](capturas/muchas-cajas-inicio-1440.jpg) |
| 1440 px, oscuro | | ![Después, en oscuro](capturas/muchas-cajas-inicio-oscuro-1440.jpg) |
| 1440 px, «Tarjetas» | | ![Tarjetas, con las que van bien en fila](capturas/muchas-cajas-inicio-tarjetas-1440.jpg) |
| 2560 px | | ![Después, a 2560 px](capturas/muchas-cajas-inicio-2560.jpg) |
| 390 px | ![Antes](capturas/muchas-cajas-inicio-antes-390.jpg) | ![Después](capturas/muchas-cajas-inicio-390.jpg) ![Después, en oscuro](capturas/muchas-cajas-inicio-oscuro-390.jpg) |

`npm run medir:muchas-cajas` vuelve a hacer `muchas-cajas-inicio-390.jpg` y `-1440.jpg` con el
inicio de ahora; las de partida se guardan aparte, en `muchas-cajas-inicio-antes-*.jpg`.

## Estaciones, antes y después

«Escala 5» (2026-12-25), con el mismo escenario y la web compilada. Con más de ocho cajas,
`/estaciones` parte en tabla: una fila por caja, por gravedad, que se ordena por cualquier columna,
se busca por nombre, se filtra por estado y por zona y se pagina. Marcando filas se comparan hasta
cuatro cajas o se ven hasta seis en las gráficas. Las tarjetas siguen a un clic, y la elección se
recuerda. Detalle en [`web/README.md`](../../web/README.md),
«Secciones y subsecciones».

| `/estaciones` | Antes | Después (tabla) |
|---|---:|---:|
| Alto a 1440 px | 9845 px (10,9 pantallas) | 2388 px (2,7) |
| Alto a 390 px | 25.516 px (30,2 pantallas) | 6978 px (8,3) |
| Elementos | 6335 | 2641 |
| HTML | 2119 kB | 525 kB |
| Mediana de respuesta | 466 ms | 78 ms |
| Consultas SQL por carga | 45 | 48 |

Baja sobre todo porque la tabla no lee ni dibuja las 24 h de cada caja, y la comparación solo sale
cuando se pide. A 1440 px caben todas las columnas; en un hueco menor, la tabla se desplaza dentro
de su caja, y hasta 40rem cada caja es una ficha.

| | Antes | Después |
|---|---|---|
| 1440 px | ![Antes](capturas/muchas-cajas-estaciones-antes-1440.jpg) | ![Después](capturas/muchas-cajas-estaciones-1440.jpg) |
| 390 px | ![Antes](capturas/muchas-cajas-estaciones-antes-390.jpg) | ![Después](capturas/muchas-cajas-estaciones-390.jpg) |

## El rendimiento, antes y después

«Escala 9» (2026-12-26), con el mismo escenario, la web compilada y la misma máquina (12th Gen
Intel(R) Core(TM) i9-12900H, 20 hilos, Node v22.23.4). El «antes» se volvió a medir ese día sobre
`main`, ya con las Escalas 3 a 8 dentro: por eso no coincide con la línea base de arriba.

| Página | Mediana, antes | Mediana, después | Consultas, antes | Consultas, después |
|---|---:|---:|---:|---:|
| `/` | 107 ms | 70 ms | 324 | 32 |
| `/estaciones` | 61 ms | 44 ms | 48 | 18 |
| `/cultivos` | 38 ms | 22 ms | 136 | 19 |
| `/tareas` | 65 ms | 51 ms | 20 | 19 |
| `/pared` | 70 ms | 50 ms | 90 | 7 |

La primera petición del inicio, con las cachés vacías, baja de 338 a 271 ms. El HTML pesa lo mismo
(609 kB). `/graficas` no se ha tocado en esta tarea y sus dos pasadas no se pueden comparar: en la
de antes respondió con 736 kB (149 ms) y en la de después con 1853 kB (433 ms), los dos tamaños
entre los que ya saltaba en la línea base.

**Consultas.** Cada dato se lee para todas las cajas o cultivos a la vez, no uno a uno: el número de
consultas no depende de cuántos haya. `web/tests/consultas-inicio.test.ts` pinta el inicio (en sus
dos densidades), `/estaciones` (en sus dos formas), `/pared`, `/cultivos` y el marco de la página con
30 cajas y con 10, y falla si alguna consulta se repite más con 30. También comprueba con
`EXPLAIN QUERY PLAN` que el inicio no recorre entera ninguna tabla que crece con el tiempo. La
migración 54 añade los tres índices que faltaban: calibraciones en `eventos`, cosechas en
`anotaciones` y cultivos abiertos. Lo que estuvo fuera de consigna en 24 h sigue saliendo de las
lecturas por minuto, porque hay que contar minutos, pero en una sola consulta y guardado cinco minutos.

**Sondeo.** Como mucho ocho cajas a la vez, repartidas por los seis primeros segundos de cada periodo
de diez. Las que fallaron en su último sondeo ocupan como mucho cuatro de esos turnos, así que las
que contestan no esperan a que venzan los 3 s de las caídas (`web/tests/turnos-sondeo.test.ts`, con
10 y con 30 caídas). Con las 30 caídas a la vez, dar la vuelta a todas lleva unos 23 s, y una que
vuelve puede tardar eso en notarse.

**Refresco en vivo.** Con más de ocho cajas, el inicio y `/estaciones` juntan las lecturas nuevas y
se piden por ellas cada 30 s en vez de cada 5: seis veces menos. Una alerta, una caja que se cae, una
tarea o un cambio de fase siguen entrando a los 5 s como mucho. El indicador lo dice: «En vivo
(lecturas cada 30 s)». Lo que se vuelve a pedir sigue siendo la página entera.

**Tamaño de la base.** Una lectura por minuto ocupa unos 175 bytes con su índice: unos 90 MB por caja
y año, 2,6 GB al año con 30. Con más de ocho cajas y sin `SETOPS_RETENCION_DIAS`, «Sistema» dice
cuánto ocupa, cuánto va a crecer y qué retención poner (con 30, 90 días: 0,6 GB). No borra nada por
su cuenta.

## Filtrar por caja y zona

«Escala 6» (2026-12-26). `/cultivos`, el tablero por fase (`/flujo`), `/tareas` y las alertas activas
llevan la misma barra (texto, caja y zona) con lo elegido en la dirección; `/actividad` y
`/calendario` ganan la zona. Sin zonas creadas, ese campo no sale. Además, para que las listas no
crezcan con las cajas:

| Página | Qué se acorta |
|---|---|
| `/cultivos` | 25 cultivos en curso por página |
| `/flujo` | 8 tarjetas por columna, con «ver N más» y el total en la cabecera |
| `/tareas` | las próximas y sin fecha, de 20 en 20; las vencidas y las de hoy salen siempre |
| `/actividad/alertas` | un grupo plegable por caja; con más de tres cajas solo parten abiertos los que tienen algo grave |

Detalle en [`web/README.md`](../../web/README.md).

## Gráficas y pared, antes y después

«Escala 10» (2026-12-26), con el mismo escenario y la web compilada, a 1920 × 1080 y a 2560 × 1440.
El «antes» de la pared es la densidad «columnas», que sigue siendo la de partida.

| `/graficas` | Antes | Después |
|---|---|---|
| Elegir cajas | 30 botones seguidos, por nombre | un desplegable con buscador y las casillas por zona, con «Elegir toda la zona» |
| Sin elegir | las seis primeras por nombre | las que tienen alertas; si no hay, las últimas elegidas |
| Más de seis cajas | no se podía | «Comparar cajas»: una minigráfica por caja, hasta 40, a la misma escala |

«UX 19» (2026-12-29): elegir solo entre las magnitudes con datos no añade una consulta lenta. En líneas y en
«Comparar cajas» se sabe por los puntos que la página ya ha leído, y solo la actividad del micelio se pregunta aparte
(por clave, una fila como mucho por caja y tramo). Con este escenario y en la misma máquina, `/graficas` pasa de
403 a 397 ms de mediana y de 1826 a 1632 kB.

| `/pared` con 30 cajas | Columnas | Mosaico |
|---|---:|---:|
| Cajas a la vez a 1920 px | 4, bajo 14 urgencias que llenan la pantalla | 30 (7 columnas) |
| Cajas a la vez a 2560 px | 6 | 30 (7 columnas) |
| Tiempo en verlas todas a 1920 px | 8 páginas, 160 s | sin rotar |
| Con 40 cajas | | 40 a la vez, a 1920 y a 2560 px (8 columnas) |
| HTML | 564 kB | 90 kB |
| Mediana de respuesta | 56 ms | 17 ms |

En el mosaico las cajas con algo grave van primero y en rojo; las de aviso o en pausa, después y en
ámbar. `/pared?zona=` deja solo una sala. El enlace se prepara en el panel de inicio, en «Enlace para
una pantalla». Detalle en [`web/README.md`](../../web/README.md), «Explorador de gráficas» y «Vista de
pared».

| | Antes | Después |
|---|---|---|
| Pared, 1920 px | ![Columnas](capturas/muchas-cajas-pared-columnas-1920.jpg) | ![Mosaico](capturas/muchas-cajas-pared-mosaico-1920.jpg) |
| Pared, 2560 px | | ![Mosaico a 2560 px](capturas/muchas-cajas-pared-mosaico-2560.jpg) |
| Gráficas, elegir cajas | | ![El desplegable](capturas/muchas-cajas-graficas-elegir-1920.jpg) ![El desplegable a 390 px](capturas/muchas-cajas-graficas-elegir-390.jpg) |
| Gráficas, «Comparar cajas» | | ![La rejilla](capturas/muchas-cajas-graficas-rejilla-1920.jpg) |

Estas capturas no las rehace `npm run medir:muchas-cajas`.

## Cómo repetirla

`npm run medir:muchas-cajas` (en `web/`) siembra el escenario en una base temporal, levanta
las estaciones y la web compilada, y saca por la salida las cuatro tablas de este documento;
las capturas van a `docs/interfaz/capturas/muchas-cajas-*.jpg` (`--capturas DIR` para otra
carpeta, `--sin-capturas` para no tocarlas). Necesita el Chromium de Playwright para las
alturas y las capturas; sin él, da solo tiempos y consultas.

Las capturas que se comparan píxel a píxel son otras, las de la regresión visual:
`npm run test:visual -- muchas-cajas` (`web/README.md`, «Regresión visual»).
