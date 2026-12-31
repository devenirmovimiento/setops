# Especies delicadas: qué le falta a setops

Evaluación del 2026-12-30 (firmware y web de `main` a esa fecha). Setops ya sirve para setas,
plantas, brotes y propagación. Este documento mira qué falta para **cualquier planta o seta que
pida un cuidado fino del ambiente**: qué necesitan, qué hace hoy la caja, qué precisión se puede
esperar de ella y en qué orden conviene cubrir lo que falta. Es la base de la serie «Especies
delicadas» de la [hoja de ruta](roadmap.md).

No cambia código, consignas ni límites. Lo que tocaría un límite de seguridad de `CLAUDE.md` o
añadiría un actuador está al final, en «Decisiones para la persona», sin implementar.

## Cómo leer las cifras

- **Cada cifra lleva su fuente** entre corchetes, con la lista al final. Las cifras en °F, fc o ppm
  de la fuente van convertidas (°C = (°F − 32)/1,8; 1 fc ≈ 10,76 lux).
- **«No encontrado»** quiere decir que no se ha dado con una fuente fiable y abierta para ese dato.
  No se ha rellenado de memoria. Antes de convertirlo en una consigna de serie (Delicadas 15) hay
  que buscarlo.
- **«Sin verificar»**: la cifra salió del resumen de un buscador y el documento no se pudo abrir.
  No vale como fuente hasta que alguien lo abra.
- **«Aficionados»**: la fuente es la experiencia de un cultivador o de una sociedad de aficionados,
  no un ensayo ni una extensión agraria. En orquídeas de bosque nuboso y en *Nepenthes* casi no
  hay otra cosa.
- Varias páginas se leyeron con un extractor que resume. Las cifras son las que devolvió como cita,
  pero **quien vaya a ponerlas en una ficha de serie debe abrir la fuente**.
- **Las fichas de serie (Delicadas 15)** llevan solo lo que se volvió a abrir y se comprobó; la lista,
  con sus siglas, está en `web/README.md`, «Fuentes de los valores de especies delicadas». De este
  documento no pasaron a ninguna ficha: el 80,9 % de germinación de cactus a 20–30 °C atribuido a
  [S2], que no aparece en el texto leído (sí su óptimo de 20–30 °C); [S1], que no se abrió, y lo de
  [O3], [O5], [O7], [O10], [C2], [H4]–[H6], [S8]–[S13] y [M5]–[M9], que no se reabrieron porque sus
  casos no van de serie o sus cifras no hacían falta. Dos matices al comprobar: [C1] dice que en
  interior, con luz fuerte todo el año, el reposo de la *Dionaea* no es imprescindible ([C4] sí lo
  pide), y [O9] da para *Masdevallia coccinea* una humedad del 40 al 70 %, por debajo del 60–80 % de [O8].
- El **VPD entre paréntesis y con «calc.»** está calculado aquí con la fórmula de Tetens que usa la
  web (`web/src/lib/psicrometria.ts`, la misma de la FAO [G1]) a partir de la temperatura y la
  humedad de la fuente. No es un dato de la fuente.
- Son valores de partida. Cambian con el clon, el sustrato y la caja, y nadie ha cultivado ninguna
  de estas especies en una caja de setops.

## 1. Especies representativas

Doce casos, cada uno exigente por un motivo distinto.

| # | Caso | Por qué es exigente |
|---|---|---|
| 1 | *Phalaenopsis* (orquídea epífita cálida) | La floración se induce con semanas por debajo de 26 °C; el frío la daña en horas |
| 2 | *Masdevallia* y *Dracula* (bosque nuboso) | Fresco todo el año, noche a 10–16 °C, aire húmedo en movimiento y agua casi sin sales |
| 3 | *Dionaea* y *Sarracenia* (carnívoras templadas) | Reposo invernal de meses cerca de 2–10 °C y agua de menos de 90 ppm |
| 4 | *Nepenthes* de altura | Bajada nocturna de unos 10 °C cada día, con humedad alta |
| 5 | Helechos membranosos y de terrario, musgos | Humedad cerca de la saturación; algunos no toleran secarse ni un día |
| 6 | Cactus de semilla | Germinación cálida y cerrada, y luego bajar la humedad sin que entre el hongo |
| 7 | Aclimatación de planta in vitro | Sale de más del 95 % de humedad sin estomas que cierren: hay que bajarla poco a poco |
| 8 | Injerto de hortalizas (cámara de cicatrización) | 90–100 % de humedad los 3 primeros días y destete por horas |
| 9 | Esquejes difíciles bajo niebla | VPD muy bajo, sustrato más caliente que el aire y luz que sube por fases |
| 10 | *Cordyceps militaris* | Necesita luz para fructificar y 16–23 °C estables |
| 11 | Enoki (*Flammulina*) | Choque frío y fructificación a 3–12 °C, con CO₂ alto a propósito |
| 12 | Varias especies en la misma caja | No es una especie: es lo que pasa en un terrario o un orquidario real (Delicadas 10) |

### 1. *Phalaenopsis*

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura de día | 24–29 °C; máximo recomendado 32–35 °C. En producción, 28 °C o más para que no espigue antes de tiempo | [O1] [O2] |
| Temperatura de noche | Por encima de 15,6 °C | [O1] |
| Humedad | 50–80 % (VPD 0,7–1,8 kPa a 27 °C, calc.) | [O1] |
| VPD | La AOS dice que no hay recomendaciones publicadas para orquídeas; su autora propone 0,5–1,2 kPa para las de hoja fina, con estrés por debajo de ~0,4 y por encima de ~1,5 kPa (aficionados) | [O3] |
| Luz | 10 800–16 100 lux (200–300 µmol·m⁻²·s⁻¹) en floración; evitar menos de 5 400 lux; quemadura por encima de ~16 100 lux con calor | [O2] [O4] |
| DLI | Mínimo 2, buena calidad 4, alta calidad 6–10 mol·m⁻²·d⁻¹ (leído de una gráfica en pasos de 2) | [G2] |
| Fotoperiodo | No decide la floración en la mayoría de híbridos; al menos 6 h de oscuridad | [O2] [O4] |
| CO₂ | Con 1 600 y 2 400 µmol·mol⁻¹ creció más deprisa que a 450, pero abortó más yemas florales (solo el resumen) | [O5] |
| Aire | Sin cifras. El aire en movimiento evita que las esporas de hongos se asienten con humedad alta | [O6] |
| Agua (pH, EC) | No encontrado | — |
| Estacionalidad | Induce la vara con 2–5 semanas por debajo de 26 °C, sobre todo de día (régimen clásico 25/20 °C); después, 17–26 °C | [O2] [O7] |
| Fuera de rango | Menos de 10 °C o un cambio brusco: daño por frío «en pocas horas». 32–35 °C: tolerable unas horas al día. 28 °C o más con la vara joven: keikis o aborto de yemas. Sin luz (≈430 lux): no espiga | [O2] |

### 2. *Masdevallia* y *Dracula*

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura de día | 18–24 °C; evitar más de 26,7 °C. *M. coccinea*: ideal 21 °C | [O8] [O9] |
| Temperatura de noche | 13–16 °C. *M. coccinea*: ideal 10 °C, con al menos ~5,6 °C de bajada. *Dracula* en invierno: 8–12 °C | [O8] [O9] [O10] |
| Humedad | *Masdevallia* 60–80 % (VPD 0,5–1,0 kPa a 21 °C, calc.). *Dracula*: nunca menos del 60 % salvo ratos cortos; ideal 70–85 % (0,3–0,6 kPa a 18 °C, calc.) | [O8] [O10] |
| Luz | 10 800–16 100 lux; hasta 26 900 lux si se mantiene fresco. *Dracula*: sin cifra | [O8] |
| DLI, fotoperiodo | No encontrado (un cultivador de *Dracula* da LED más de 12 h de octubre a marzo) | [O10] |
| CO₂ | No encontrado | — |
| Aire | «Importante, pero no seco ni cálido». Un cultivador de *Dracula* ventila a intervalos horarios día y noche. Sin cifras de velocidad ni de renovaciones | [O9] [O10] |
| Agua | «Baja en sólidos disueltos, imprescindible». *Dracula*: riego a ~80 µS/cm y abonado a 120–130 µS/cm; *M. coccinea*: abonado a 400–500 µS/cm lavando la maceta. pH: no encontrado | [O8] [O9] [O10] |
| Estacionalidad | *M. coccinea* no tiene reposo; algo menos de agua en invierno | [O9] |
| Fuera de rango | Con calor mantenido «crecen despacio y acaban muriendo», sin plazo cuantificado. *M. coccinea* aguanta días de más de 32 °C si no persisten | [O8] [O9] |

Casi todo es experiencia de cultivadores publicada por la AOS. No se ha encontrado un ensayo que
diga cuántos días por encima de 27 °C aguanta una *Dracula*: el límite crítico de Delicadas 2
tendrá que ser prudente y decir que es orientativo.

### 3. *Dionaea muscipula* y *Sarracenia*

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura en crecimiento | No encontrado para planta adulta. Germinación y plántulas: 20–25 °C | [C1] |
| Humedad | Sin cifra: «necesita humedad alta» | [C3] |
| Luz | *Dionaea* en interior: 15 000–25 000 lux de LED blanco unas 14 h. En exterior, 6 h o más de sol directo. *Sarracenia*: pleno sol | [C1] [C2] [C3] |
| DLI | No encontrado | — |
| CO₂, aire | No encontrado | — |
| Agua | Del grifo solo con menos de 90 ppm de sólidos disueltos; si no, destilada, de ósmosis o de lluvia. Suelo ácido, pH por debajo de 6,0. *Sarracenia*: macetas sobre 4–6 cm de agua | [C1] [C2] [C3] |
| Estacionalidad | *Dionaea*: reposo de al menos 10 semanas a 1,7–10 °C; suele durar 3–5 meses. Con luz, a unos 10 °C en una ventana fría. *Sarracenia*: sin cifra en la ICPS | [C4] [C5] [C2] |
| Fuera de rango | En reposo pleno *Dionaea* sobrevive congelada una semana y *Sarracenia* «unas semanas». Qué pasa si se salta el reposo, y en cuánto: no encontrado | [C1] [C2] |

### 4. *Nepenthes* de altura

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura de día | 24–29 °C. Las de más altura, no más de 27 °C (aficionados) | [C6] [C8] |
| Temperatura de noche | Unos 16–17 °C; aficionados: 7–15 °C, y las de más altura no deberían pasar de 7 °C | [C6] [C8] |
| Bajada nocturna | Necesaria, del orden de 10 °C (autor reconocido, web personal) | [C7] |
| Humedad | Al menos ~60 %, mejor cerca del 90 %. Aficionados: días de 70 % o más y noches de más del 80 % (VPD ≈0,3 kPa a 12 °C y 80 %, calc.) | [C7] [C8] |
| Luz, DLI, fotoperiodo | Sin cifras: «brillante y difusa» | [C7] |
| CO₂, aire | No encontrado | — |
| Agua | Destilada o de lluvia. Sin cifra propia; la ICPS da menos de 90 ppm para carnívoras | [C6] [C1] |
| Estacionalidad | No encontrado; ninguna fuente habla de reposo | — |
| Fuera de rango | Las de más altura «se marchitan y mueren muy rápido si no se mantienen frescas» (aficionados). Plazos: no encontrado | [C8] |

### 5. Helechos membranosos y de terrario, musgos

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura | *Adiantum*: 15,6–24 °C, sin bajar de 10 °C. Musgos: óptimo de la mayoría, 15–25 °C. Helechos membranosos: no encontrado como guía de cultivo | [H1] [H2] [H6] |
| Humedad | *Adiantum*: 50–70 % o más del 60 %. Helechos membranosos en su hábitat: en torno al 95 % a 20 °C (VPD ≈0,1 kPa) | [H1] [H2] [H4] |
| Luz | *Adiantum*: indirecta, sin sol; sin cifra. Helechos membranosos de sombra: se saturan con 51 µmol·m⁻²·s⁻¹ o menos; otros, con más de 100 | [H2] [H4] [H5] |
| DLI | Helechos: mínimo 2, buena calidad 4, alta 6–10 mol·m⁻²·d⁻¹ (gráfica) | [G2] |
| CO₂, aire | No encontrado («buena ventilación», sin cifra) | [H3] |
| Agua | *Adiantum*: depende de la especie (ácido en *A. tenerum*, neutro o alcalino en *A. raddianum*). EC: no encontrado | [H1] [H3] |
| Estacionalidad | *Adiantum*: riego escaso en invierno | [H3] |
| Fuera de rango | Los helechos membranosos más umbríos no se recuperan de 3 días en equilibrio con 85 % de humedad, y dos especies tienen tolerancia «prácticamente nula»: mueren en 24 h. Otros (*Hymenophyllum wilsonii*) aguantan 30 días secos | [H4] [H5] |

La tolerancia cambia de «muere en un día» a «aguanta un mes» dentro de la misma familia: el
límite crítico es de la especie, no del grupo.

### 6. Cactus de semilla

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura | Germinación favorable entre 17 y 34 °C, con óptimo frecuente a 25 °C. Por especie: *Astrophytum myriostigma* 15–25 °C, *Echinocactus grusonii* 25–35 °C. No germinan bien por debajo de 15 °C ni a 35 °C o más | [S1] [S2] |
| Temperatura de noche | 18–21 °C | [S3] |
| Humedad | Recipiente tapado con plástico; algo de condensación no perjudica. Cifra de humedad: no encontrado | [S3] |
| Luz | El 80,9 % de las especies estudiadas necesita luz para germinar: sembrar en superficie, en sitio luminoso sin sol directo. PPFD, DLI y fotoperiodo: no encontrado | [S2] [S3] |
| CO₂, aire | No encontrado; solo abrir el plástico poco a poco | [S3] |
| Agua | Riego por inmersión y luego niebla, sin encharcar. pH y EC: no encontrado | [S3] |
| Fases | Germina en 2–3 semanas; después se levanta el plástico por los lados y se quita «a los pocos días». Mantener la bolsa cerrada meses solo aparece en webs de aficionados (sin verificar) | [S3] |
| Fuera de rango | El exceso de agua lleva a perder plántulas por hongos (*Rhizoctonia*, *Pythium*), que llegan por el sustrato, las bandejas y las mosquitas. Plazos: no encontrado | [S3] [S4] |

### 7. Aclimatación de planta in vitro

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura | 25 °C constantes (pistacho) o 27 ± 2 °C (palmera datilera). Día y noche distintos: no encontrado | [S5] [S6] |
| Humedad de partida | In vitro, más del 95 % | [S7] |
| Cómo se baja | De 0,2 kPa de VPD (≈94 %) hacia 1,0 kPa (≈69 %), poco a poco, en unos 10 días; o 4 semanas bajo túnel bajando la humedad. Ritmo en puntos por día: no encontrado en fuente fiable | [S5] [S6] |
| Luz | 150 µmol·m⁻²·s⁻¹ en la aclimatación (pistacho); in vitro venían de 40. Rampa día a día y DLI: no encontrado | [S5] [S6] |
| CO₂, aire, agua | No encontrado | — |
| Duración | 30 días, o 4 semanas | [S5] [S6] |
| Fuera de rango | Los estomas no cierran y falta cera en la hoja: una hoja sin endurecer pierde el 60 % del agua en 240 min al aire. Mortalidad habitual del 50–70 % en esta fase | [S6] [S7] |

### 8. Injerto de hortalizas

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura | Tomate 25–30 °C; pepino 25–32 °C, sin pasar de 35 °C. De noche, por encima de 24 °C | [S8] [S9] |
| Humedad | Pepino: 100 %, con los 3 primeros días como los más críticos. Tomate: ≈95 %; en un ensayo, 90 % los 2–3 primeros días y 70 % los 7–8 siguientes dieron el 100 % de supervivencia (VPD ≈0,2 kPa a 28 °C y 95 %, calc.) | [S8] [S9] [S10] |
| Luz | Las fuentes discrepan: Purdue pide evitar la oscuridad total (200–400 µmol·m⁻²·s⁻¹, 14 h) y WSU tapa la cámara para que no entre luz | [S8] [S11] |
| CO₂ | No encontrado | — |
| Aire | Cámara cerrada; sin ventilación forzada | [S11] |
| Agua | No debe quedar agua en la unión: causa necrosis y fallo del injerto. pH y EC: no encontrado | [S12] |
| Fases | Unión vascular a los 5–8 días. Destete de WSU: días 1–2 cerrada; día 5 se abre 30 min; día 6, 1 h; día 7, 6–8 h; día 8 fuera | [S11] [S12] |
| Fuera de rango | La primera semana la púa no recibe agua del patrón: con humedad baja se marchita y «lo probable es que muera». Umbral en horas: no encontrado. Con demasiada humedad o demasiados días: raíces adventicias, edema y moho | [S11] [S12] |

### 9. Esquejes difíciles bajo niebla

Las cifras por fase son de poinsettia, que es el protocolo publicado más completo.

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura del aire | Callo: 24–28 °C de día y 21–23 °C de noche. Enraizado: 24–27 °C y 20–21 °C. Endurecimiento: 22–24 °C | [S13] |
| Temperatura del sustrato | Callo: 26–28 °C. Enraizado: 22–26 °C | [S13] |
| Humedad | 90–100 % en la fase de callo. El VPD de ≈0,3 kPa en propagación que da MSU está sin verificar | [S13] |
| Luz y DLI | Callo: hasta 200–250 µmol·m⁻²·s⁻¹, 4–5 mol·m⁻²·d⁻¹. Raíces: 5–6. Endurecimiento: 7–8 | [S13] |
| Fotoperiodo, CO₂ | No encontrado | — |
| Aire | Devolver la circulación de aire en el endurecimiento | [S13] |
| Niebla | Más frecuente de 10 a 18 h; de noche solo las 3–4 primeras noches | [S13] |
| Fases | Callo a los 7–10 días, raíces a los 10–14, endurecimiento a los 17–21 | [S13] |
| Fuera de rango | Con 1,3–2,1 mol·m⁻²·d⁻¹ el enraizado pasa de 30 días, frente a 13–16 con 4–11 | [G2] |

### 10. *Cordyceps militaris*

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura | Incubación a 19–21 °C, a oscuras. Fructificación a 16–23 °C, con óptimo a 20 °C. Día y noche distintos: no encontrado | [M1] |
| Humedad | 70–95 % en fructificación (VPD 0,1–0,7 kPa a 20 °C, calc.); protocolos de 70–90 % y 80–90 % | [M1] [M3] [M4] |
| Luz | Imprescindible para fructificar: 500–1 000 lux, 8–12 h al día. En un ensayo, 1 000 lux con 16 h dio los primordios más rápidos; otro protocolo usa luz continua | [M1] [M2] [M3] |
| CO₂ | Cifra en ppm para la fructificación: no encontrado en fuente primaria | — |
| Agua y sustrato | pH del sustrato sólido: no encontrado | — |
| Fases | Unos 50–60 días en total | [M1] [M3] |
| Fuera de rango | A 25 °C el rendimiento baja un 10,6 % y el color se apaga. El micelio se frena a 27,5 °C y se para a 30 °C. Sin ciclos de luz no hay inducción | [M4] [M1] |

### 11. Enoki (*Flammulina velutipes*, *F. filiformis*)

| Variable | Requisito | Fuente |
|---|---|---|
| Temperatura | Incubación a 18–20 °C. Inducción a 10–12 °C durante 10–14 días. Fructificación a 3–8 °C en la industria; otros protocolos, 8–12 °C. Las cepas comerciales piden 15 °C o menos | [M5] [M7] [M9] |
| Humedad | 90–92 % en la inducción; 80–90 % en fructificación (VPD ≈0,1–0,2 kPa a 8 °C, calc.) | [M6] [M7] [M8] |
| Luz | Incubación a oscuras; unos 300 lux, 8 h al día, o 12 h, en fructificación | [M6] [M8] |
| CO₂ | Alto a propósito: con 10 000 ppm el sombrero queda a menos de la mitad que con 1 000 ppm. Consigna industrial en ppm: no encontrado | [M6] |
| Agua y sustrato | Sustrato al 65–70 % de humedad. pH: no encontrado | [M8] [M9] |
| Fases | 42–45 días en total | [M7] |
| Fuera de rango | Una cepa sensible se retrasa claramente a 18 °C. Efecto cuantificado sobre el rendimiento: no encontrado | [M9] |

### 12. Varias especies en la misma caja

No tiene cifras propias: una caja tiene un solo clima. Con las tablas de arriba se ve qué puede
convivir (una *Phalaenopsis* y un helecho de terrario se solapan entre 18 y 24 °C y 60–70 %) y qué
no (una *Dracula* con una *Phalaenopsis* en inducción no comparten ni la noche). La web hace ese
cruce con los rangos y límites de las fichas, y propone consignas dentro de él
(`web/src/lib/companeros.ts`, `web/README.md`, «Compañeros de caja»). Sin rangos en la ficha de
alguna no se puede saber, y lo dice.

### Qué pide el conjunto

Juntando las doce tablas, lo que una especie delicada pide y una gírgola no:

1. **Dos temperaturas al día de verdad**, con noches 5–10 °C más frías (casos 2 y 4).
2. **Frío por debajo de 8 °C** (enoki a 3–8 °C, reposo de *Dionaea* a 2–10 °C).
3. **Calor por encima de 30 °C** en algún caso (pepino injertado hasta 32 °C, algunos cactus).
4. **Humedad cerca de la saturación** (95–100 %: casos 5, 8 y 9) y, en otros, **VPD** más que
   humedad relativa (casos 1, 2 y 7).
5. **Cambios graduales** de humedad y de luz durante días (casos 6, 7, 8 y 9), y aperturas de
   minutos u horas dentro del día (caso 8).
6. **Cantidad de luz al día** (DLI), no solo horario (casos 1, 5 y 9).
7. **Estaciones**: semanas de inducción, meses de reposo, y vuelta a empezar cada año (casos 1 y 3).
8. **Agua de pocas sales** y saber cuántas lleva (casos 2, 3 y 4).
9. **Un límite que no se puede pasar ni unas horas** (frío en *Phalaenopsis*, sequedad en un
   helecho membranoso o en un injerto), distinto del rango ideal.
10. **Plantas que no se cosechan ni se acaban** (casos 1 a 5).

## 2. Lo que hacen hoy el firmware y la web

**Cubierto**: se puede hacer hoy. **A medias**: se puede aproximar, con un límite que se nombra.
**No cubierto**: no hay forma.

### Rangos y topes vigentes

| Qué | Valor | Dónde |
|---|---|---|
| Temperatura objetivo | 5 a 30 °C, y `objetivo + banda` como mucho 32 °C | `docs/api.md`, «Rangos válidos» |
| Banda de temperatura | 0,5 a 5 °C | `docs/api.md`, «Rangos válidos» |
| Temperatura máxima (ventila o enfría) | 8 a 40 °C, y al menos `objetivo + banda + 1` | `docs/api.md`, «Rangos válidos» y «Máximos que ventilan» |
| Suelo del aparato de frío | No enfría a 8 °C o menos, fijo | `FRIO_SUELO_C` en `firmware/lib/setops_core/src/frio.h`; `CLAUDE.md` |
| Techo del calor a mano y de la luz | 35 °C, fijo | `firmware/lib/setops_core/src/control.h`; `CLAUDE.md` |
| Humedad objetivo | 30 a 98 %, y `objetivo + banda` como mucho 99 % | `docs/api.md`, «Rangos válidos» |
| Banda de humedad | 1 a 10 puntos | `docs/api.md`, «Rangos válidos» |
| Humedad máxima (ventila o seca) | 35 a 99 % | `docs/api.md`, «Rangos válidos» |
| CO₂ máximo (ventila) | 400 a 5 000 ppm, histéresis fija de 100 ppm | `docs/api.md`, «`GET /api/consignas`» |
| CO₂ mínimo (dosifica) | 600 a 1 200 ppm; nunca abre por encima de 1 500 ppm | `docs/api.md`, «Rangos válidos»; `CLAUDE.md` |
| Tramos al día | Dos: día y noche | `docs/api.md`, «Ciclo día y noche de las consignas (grupo `ciclo`)» |
| Luz | Tramo de 1 min a 20 h; brillo del 5 al 100 %; rampa de 0 a 120 min | `docs/api.md`, «`GET /api/funciones`» |
| Riego | Una bomba y una maceta o bandeja por caja; 120 s por dosis, 20 min al día | `docs/hardware.md`, «Riego con una bomba»; `CLAUDE.md` |
| Sensor de control | Un solo sensor de temperatura y humedad (SHT45, o SHT31 o BME280 en su lugar) | `docs/hardware.md`, «Sensores» y «Otros modelos de sensor» |

### Requisito a requisito

| Requisito | Estado | Qué hay y qué falta | Dónde |
|---|---|---|---|
| Temperatura de día entre 15 y 30 °C | Cubierto | Consigna con banda desde 0,5 °C | `docs/api.md`, «Rangos válidos» |
| Noche más fría que el día | A medias | Hay consignas de noche en la placa. Pero la caja solo baja la temperatura ventilando o con el aparato de frío, y este enciende por la **temperatura máxima**, no por la consigna: una noche a 12 °C con la habitación a 20 °C depende de ese aparato y de un máximo de noche bien puesto | `docs/api.md`, «Ciclo día y noche…» y «Máximos que ventilan»; `docs/hardware.md`, «Aparato de frío» |
| Frío por debajo de 8 °C | No cubierto | El aparato de frío para a 8 °C. Calentar hasta 5 °C sí se puede, si la habitación está más fría | `frio.h`; `docs/api.md`, «Rangos válidos» |
| Calor por encima de 30 °C | A medias | Objetivo 30 °C como mucho; con la banda, el calentador para a 32 °C | `docs/api.md`, «Rangos válidos» |
| Humedad del 30 al 98 % | Cubierto | Consigna con banda desde 1 punto, ráfagas y autoajuste | `docs/api.md`, «`GET /api/consignas`» |
| Humedad del 99–100 % | A medias | La consigna no pasa del 98 % y el sensor se satura (apartado 3). Una cámara cerrada llega sola, pero la caja no puede medirlo | `docs/api.md`, «Rangos válidos»; `docs/hardware.md`, «Otros modelos de sensor» |
| Bajar la humedad a propósito | Cubierto | Máximo de humedad que ventila, y deshumidificador | `docs/api.md`, «Máximos que ventilan»; `docs/hardware.md`, «Deshumidificador» |
| VPD como objetivo | Cubierto | Desde el firmware 0.47.0. La web lo calcula, lo guarda, lo dibuja y admite reglas sobre él. Con `humedad.modo: "vpd"` el lazo traduce el VPD pedido a una humedad relativa con la temperatura de cada momento, dentro de los rangos de siempre; de fábrica sigue por humedad relativa | `web/src/lib/psicrometria.ts`, `web/src/lib/magnitudes.ts`, `web/src/lib/reglas.ts` |
| Cambio gradual durante días | Cubierto | Una fase de receta, o un perfil programado a mano, se puede aclimatar en hasta 21 días: la web pone un paso al día (o cada pocas horas) de humedad, temperatura, CO₂ máximo y brillo de las luces. Son escalones, no una rampa, y necesitan la web encendida para avanzar | `web/src/lib/aclimatacion.ts`, `web/README.md`, «Aclimatación» |
| Más de dos tramos al día | No cubierto | Solo día y noche. La apertura de 30 min o de 1 h del destete de un injerto no se puede programar | `docs/api.md`, «Ciclo día y noche…» |
| Fotoperiodo y oscuridad | Cubierto | Horario por fase en perfiles y recetas, y luz «siempre apagada» | `docs/api.md`, «`GET /api/funciones`»; `web/src/lib/horario-luz.ts` |
| Luz más de 20 h | No cubierto | El tramo no pasa de 20 h | `docs/api.md`, «`GET /api/funciones`» |
| Intensidad de luz | A medias | Brillo por PWM y rampa, también por color. El BH1750 mide lux y solo informa: nada regula por lo medido | `docs/api.md`, «`GET /api/funciones`»; `docs/hardware.md`, «Sensor de luz BH1750»; `web/src/lib/luz-medida.ts` |
| Luz diaria (DLI) | Cubierto | La web la estima con los lux y un factor por lámpara que declara la persona, o con el horario si dice el PPFD al 100 %; compara con el rango de la fase y avisa a los tres días. Solo informa | `web/src/lib/dli.ts`, `web/src/lib/dli-datos.ts` |
| CO₂ por debajo de un máximo | Cubierto | Ventila por encima del máximo | `docs/api.md`, «`GET /api/consignas`» |
| CO₂ alto a propósito | A medias | Se sube el máximo hasta 5 000 ppm y se alarga la renovación, pero no hay un mínimo que mantener sin dosificar, y el SCD40 solo garantiza su exactitud hasta 2 000 ppm (apartado 3) | `docs/api.md`, «Rangos válidos» |
| Enriquecer con CO₂ | Cubierto | Con los límites fijos de `CLAUDE.md` | `docs/api.md`, «`GET /api/funciones`»; `docs/hardware.md`, «CO₂ para plantas» |
| Renovar el aire | Cubierto | Renovación periódica y por CO₂ | `docs/api.md`, «`GET /api/consignas`» |
| Aire en movimiento sin renovar | A medias | Recirculación por ciclos (periodo desde 60 s) y potencia del 30 al 100 %. No hay «siempre encendida» | `docs/api.md`, «`GET /api/funciones`» |
| Saber si ventilar ayuda | No cubierto | La caja no mide el aire de fuera: si ventilar no baja la medida, deja de insistir 30 min | `docs/api.md`, «Máximos que ventilan» |
| Regar una maceta | Cubierto | Por humedad del suelo o por horario | `docs/hardware.md`, «Riego con una bomba» |
| Regar varias macetas distintas | No cubierto | Una bomba por caja. «Varias bombas o varios depósitos» sigue sin marcar en la hoja de ruta | `docs/roadmap.md`, «Composición de las estaciones» |
| pH y sales del agua | A medias | Sondas EZO que informan, franja por perfil y alerta. La especie dice por fase su pH y su conductividad ideales y críticos, y pasar del crítico da un aviso (Delicadas 19). No hay sonda para el agua de la niebla ni corrección | `docs/hardware.md`, «Sondas de pH y de conductividad»; `web/src/lib/franja-agua.ts`; `web/src/lib/limites-especie.ts` |
| Agua de pocas sales | A medias | La guía de construcción recomienda destilada u osmotizada para la niebla. Nada lo comprueba. No se ha mirado si la sonda de conductividad K 1,0 resuelve bien aguas de menos de 100 µS/cm | `web/src/app/referencia/construir/guia.mdx` |
| Temperatura del sustrato | A medias | Sonda DS18B20 que informa y avisa. El calentador regula por el aire: no hay calor de fondo | `docs/hardware.md`, «Sonda de temperatura del sustrato» |
| Fases por días | Cubierto | Recetas con fases, ramas, hitos y vueltas | `web/src/lib/recetas.ts`, `web/src/lib/transiciones.ts` |
| Fases por época del año | No cubierto | Las fases se cuentan en días desde que empiezan, no por fecha, y no hay ciclo anual | `web/src/lib/programaciones.ts` |
| Planta sin cosecha ni final | A medias | Un cultivo puede seguir abierto, pero todo está pensado para acabar: motivos de cierre, cosecha, informe | `web/src/lib/cierre-cultivo.ts` |
| Rangos por especie | A medias | Cada fase de una especie lleva días, temperatura y humedad orientativos. No lleva noche, VPD, luz, CO₂, agua ni límites críticos | `web/src/lib/especies.ts` |
| Varias especies en una caja | Cubierto | La web dice si conviven según los rangos de sus fases, propone consignas comunes como un perfil por revisar y avisa 5 días antes de un cambio de fase que perjudique a un compañero. Solo vale lo que valgan las fichas | `web/src/lib/companeros.ts`, `web/src/lib/companeros-caja.ts` |
| Alerta por salirse | A medias | Avisa a los 30 min fuera de la **consigna** (con el lazo apagado, solo por encima del máximo) y, si la especie tiene límite crítico en esa fase, con una alerta grave al pasar de él lo que aguanta, regule o no la caja (Delicadas 3). Una regla de la persona puede vigilar un valor fijo | `web/src/lib/alertas.ts`, `web/src/lib/reglas.ts`; `docs/api.md`, «Lazos que se pueden apagar» |
| Cuánto estrés lleva un cultivo | Cubierto | Horas y acumulado fuera del ideal y del crítico de su especie, por medida y fase, con los episodios y lo que pasaba en la caja. Solo vale lo que valgan las fichas, y lo que falta es «sin datos» | `web/src/lib/estres-cultivo.ts`, `web/src/lib/tiempo-en-rango.ts` |
| Detectar que el sensor miente | A medias | Sensor congelado; temperatura del SHT45 frente a la del SCD40 (más de 3 °C durante 30 min); comparación con otras cajas; corrección fija de calibración. La **humedad no se contrasta con nada** | `web/src/lib/alertas.ts`, `web/src/lib/salud.ts`, `web/src/lib/correccion-sht45.ts` |
| Seguir sin la web | Cubierto | El control y el ciclo día y noche viven en la placa | `CLAUDE.md`; `docs/api.md`, «Ciclo día y noche…» |
| Fallar hacia lo seguro | Cubierto, con un coste | Sin sensor no hay niebla ni calor. Es lo correcto para la casa, pero para un injerto o un helecho membranoso unas horas sin niebla son la pérdida del cultivo: hace falta saberlo enseguida (Delicadas 3 y 13) | `docs/api.md`, «Comportamiento ante fallos (salvaguardas)» |

## 3. La precisión que se puede alcanzar

### Sensores, según su hoja de datos

| Sensor | Exactitud | Deriva | Lo que importa aquí | Fuente |
|---|---|---|---|---|
| SHT45 | Humedad ±1,0 % típica; hasta ~±2 % como máximo al 90 % y ~±3 % al 100 % (de la gráfica). Temperatura ±0,1 °C típica | Menos de 0,2 % de humedad y de 0,03 °C al año | Rango recomendado: 20–80 %. Fuera, la señal se desvía un tiempo: «+3 % tras 60 h por encima del 80 %». Histéresis ±0,8 % | [D1] |
| SHT31 | Humedad ±2 % típica; ~±2,5 % como máximo al 90 % y ~±3,5 % al 100 % (gráfica). Temperatura ±0,2 °C | Menos de 0,25 % de humedad al año | El mismo desvío de +3 % tras 60 h por encima del 80 % | [D2] |
| BME280 | Humedad ±3 % entre el 20 y el 80 %. Temperatura ±0,5 °C | 0,5 % de humedad al año | Solo sin condensación. Su temperatura suele quedar por encima de la del aire, por autocalentamiento | [D3] |
| SCD40 | CO₂ ±(50 ppm + 5 % de la lectura), entre 400 y 2 000 ppm | Con autocalibración, ±(5 ppm + 0,5 %) al año | Su humedad (±6 a ±9 %) y su temperatura (±0,8 a ±1,5 °C) no valen para regular | [D4] |
| SCD41 | ±(50 ppm + 2,5 %) hasta 1 000 ppm; ±(50 + 3 %) hasta 2 000; ±(40 + 5 %) hasta 5 000 | La misma | La autocalibración supone ver aire de 400 ppm al menos una vez por semana; sin eso corrige mal | [D4] |
| BH1750 | Entre 0,96 y 1,44 veces el valor real a 1 000 lux (típico 1,2); la hoja lo resume como ±20 % | No la da | Mide lux con la curva del ojo, no la luz que usa la planta. De lux a µmol: 0,0185 con sol y 0,0135 con fluorescente; para LED blanco, no encontrado, depende del espectro | [D5] [D6] |

Ninguno de estos modelos se ha probado todavía con un sensor de verdad en una caja de setops, salvo
el SHT45 y el SCD40 del montaje de fábrica (`docs/hardware.md`, «Otros modelos de sensor»).

### Qué significa eso en una caja húmeda

- **Por encima del 80 % el SHT45 trabaja fuera de su rango recomendado**, que es justo donde viven
  las setas, los helechos, los injertos y los esquejes. Al ±1,5 % típico de esa zona se suma un
  desvío de hasta +3 % tras días de humedad alta. El sensor lee de más: la caja cree que hay 95 %
  y hay 92 %. El firmware ya usa el calentador interno del SHT45 para secarlo cuando se queda
  clavado en el 100 % (`firmware/src/bus_sensores.cpp`), pero no corrige ese desvío lento.
- **El error en humedad se multiplica en VPD cuando el aire está casi saturado.** A 20 °C y 95 %,
  el VPD es 0,12 kPa y un error de ±1,5 puntos lo mueve ±0,035 kPa: un 30 % (calc.). A 20 °C y
  70 %, el mismo error es un 5 %. Regular por VPD (Delicadas 6) es fiable de ~0,3 kPa para
  arriba; por debajo, la caja no distingue 0,10 de 0,15 kPa.
- **Del 98 al 100 % no se puede medir**: es la diferencia entre aire muy húmedo y hojas mojadas, y
  cae dentro del error del sensor.

### Reparto dentro de la caja

No hay medidas de gradientes en una caja de setops, ni se han encontrado publicadas para cajas de
este tamaño. Lo que sí hay:

- Las guías de investigación en ambiente controlado dan por hecho un gradiente vertical de
  temperatura en casi todas las cámaras y piden medir a la altura de las hojas, cerca del centro
  [D7].
- La caja tiene **un solo punto de medida**. Los atomizadores echan niebla por un lado, el
  calentador calienta por otro y la luz calienta arriba. El propio firmware lo reconoce: el
  autoajuste de la ráfaga existe porque la niebla tarda en llegar al sensor (`docs/api.md`,
  «`GET /api/consignas`»).
- La hoja mide distinto que el aire: bajo una lámpara puede estar varios grados por encima, y el
  VPD que cuenta para la planta es el de la hoja. La caja no lo mide.

Consecuencia: la cifra de la caja vale para el punto donde está el sensor. Una especie cuyo margen
sea más estrecho que la diferencia entre dos esquinas no se puede garantizar con un sensor.

### Lo que oscila un control todo o nada

Todas las salidas de clima son todo o nada con histéresis: encienden en `objetivo − banda` y apagan
en `objetivo + banda` (la niebla, con autoajuste, en `objetivo`).

- **Mínimo teórico**: banda de 1 punto de humedad y de 0,5 °C. La medida oscila como poco eso, más
  lo que siga subiendo después de apagar.
- **Referencia publicada**: los controles todo o nada antiguos de cámaras de cultivo dan hasta 5 °C
  a cada lado de la consigna, y un solo ciclo de calor o de frío de 1–3 min mueve la humedad
  relativa un 10–20 % [D7]. Un aparato de frío con compresor, que no puede parar antes de 2 min ni
  volver a arrancar antes de 3 (`CLAUDE.md`), está en ese caso.
- **En una caja de setops**: no medido. Las cajas reales aún no tienen todos los sensores y
  actuadores cableados (`docs/roadmap.md`, «Punto de partida» y «Depende de pruebas físicas»). La
  web ya lo mide en cada caja: es lo que enseña «En tus cajas», en la ficha de cada especie.

### Para qué especies no basta

| Caso | ¿Basta? | Por qué |
|---|---|---|
| *Phalaenopsis* | Sí | Márgenes de varios grados y de 30 puntos de humedad. Lo difícil es la inducción, no la precisión |
| *Adiantum*, musgos | Sí | 50–70 % cae en la zona buena del sensor |
| *Cordyceps* | Sí, con reservas | 16–23 °C y 70–95 % son anchos. La luz en lux se mide con un ±20 % |
| Cactus de semilla | Sí | El riesgo es el hongo, no el control |
| *Masdevallia*, *Dracula* | A medias | La precisión basta; lo que falta es enfriar de noche y no pasar de 27 °C en verano |
| *Nepenthes* de altura | A medias | Lo mismo: la bajada nocturna depende del aparato de frío, que oscila mucho. Las de más altura piden noches por debajo de 8 °C: no |
| Aclimatación in vitro | A medias | El rango 70–95 % se mide bien de 70 a 85 %; el arranque al 94 % cae en la zona mala |
| Esquejes bajo niebla | A medias | 90–100 % queda al borde de lo medible, y no hay calor de fondo |
| Injerto (pepino, 100 %) | No, como control | Una cámara cerrada llega al 100 % sola; la caja solo puede vigilar que no baje del 95 % |
| Helechos membranosos | No | Viven a ≈0,1 kPa: por debajo de lo que el sensor distingue. Y algunos mueren en un día de fallo |
| Enoki | No | Fructifica a 3–8 °C y el frío para a 8 °C |
| Reposo de *Dionaea* | No, en la caja | Pide 2–10 °C durante meses. Es más sencillo fuera de la caja (apartado 5) |

## 4. Lo que falta, por orden

Ordenado por lo que desbloquea frente a lo que cuesta y arriesga. «Solo web» no toca el control:
riesgo bajo. «Firmware» cambia lo que enciende una salida y pide versión, tests nativos y
`docs/api.md`.

| Orden | Tarea | Qué desbloquea | Coste y riesgo |
|---|---|---|---|
| 1 | Delicadas 2 — Límites por especie | Es la base de 3, 9, 10, 11, 12 y 15. Sin ella las demás no tienen contra qué comparar | Solo web. Medio: migración y fichas |
| 2 | Delicadas 3 — Alertas por límite crítico | Todas las especies. Es lo que evita perder un cultivo en una noche, también con el lazo apagado | Solo web. Bajo |
| 3 | Delicadas 13 — Segundo sensor de clima | Todo lo que vive por encima del 80 %: hoy la humedad no se contrasta con nada | Firmware y hardware. Medio-alto |
| 4 | Delicadas 7 — Aclimatación gradual | Casos 6, 7, 8 y 9 enteros | Solo web si son escalones. Bajo-medio |
| 5 | Delicadas 4 — Cultivos permanentes | Casos 1 a 5: ninguno se cosecha | Solo web. Medio |
| 6 | Delicadas 12 — Horas fuera de rango | Todas. Convierte «cuánto aguanta» en un dato del cultivo | Solo web. Bajo |
| 7 | Delicadas 5 — Fases por época del año | Casos 1 y 3 (inducción y reposo) | Solo web. Medio |
| 8 | Delicadas 6 — Control por VPD | Casos 1, 2, 4 y 7 | Firmware. Medio-alto: cambia cuándo nebuliza |
| 9 | Delicadas 8 — Luz diaria (DLI) | Casos 1, 5, 9 y 10 | Solo web, con un factor por lámpara. Medio |
| 10 | Delicadas 9 — ¿Puede esta caja? | Todas: contesta antes de comprar la planta | Solo web. Medio; aprovecha lo de 12 |
| 11 | Delicadas 14 — Aire de fuera | Casos 2 y 4 en verano | Firmware y un sensor más. Medio |
| 12 | Delicadas 11 — Aviso anticipado | Todas, pero 3 ya cubre lo grave | Solo web. Bajo-medio |
| 13 | Delicadas 10 — Compañeros de caja | Caso 12 | Solo web. Bajo |
| 14 | Delicadas 15 — Especies de serie | Entrega todo lo anterior a quien no va a leer esto | Solo web. Medio; va la última |

### Revisión de las tareas 2 a 15

Ninguna sobra. Cambios que conviene hacer en su enunciado:

- **Delicadas 2**. Además del rango ideal y del límite crítico, cada variable necesita: valor de
  día y de noche, **cuánto tiempo** se tolera fuera (horas, días o «no se sabe») y **la fuente** de
  cada cifra, con sitio para «no encontrado». Variables: temperatura, humedad o VPD, luz (lux y
  DLI), fotoperiodo, CO₂ y agua (pH y conductividad). Las tablas del apartado 1 son el ejemplo de
  lo que tiene que caber.
- **Delicadas 3**. El límite crítico debe poder llevar su propia espera, más corta que los 30 min de
  la consigna: «menos de 10 °C» en *Phalaenopsis* daña en horas. Y la alerta tiene que saltar
  también cuando la caja apaga la niebla por un sensor caído.
- **Delicadas 4**. Sin cambios.
- **Delicadas 5**. Añadir la **fase fuera de la caja**: el reposo de una carnívora se hace mejor en
  una ventana fría o en una nevera, y la web tiene que poder decir «esta planta está en reposo,
  fuera, hasta marzo» sin regular nada. Evita tener que bajar de 8 °C.
- **Delicadas 6**. Acotarla: el objetivo de VPD se convierte en la placa en una humedad objetivo con
  la temperatura medida, y esa humedad queda **dentro de los rangos de siempre**, con las mismas
  salvaguardas. Decir en la interfaz que por debajo de ~0,3 kPa no es fiable (apartado 3).
- **Delicadas 7**. Hacerla por **escalones** (un cambio de consigna al día, o cada pocas horas), que
  la web ya sabe programar, y no como una rampa continua en la placa. Con la web parada la caja se
  queda en el último escalón, que es un estado seguro. Debe incluir la luz (brillo), no solo la
  humedad.
- **Delicadas 8**. El BH1750 mide lux con ±20 % y no hay factor publicado de lux a µmol para LED
  blanco: la tarea necesita que la persona declare **un factor por lámpara** (o lo mida con un
  medidor prestado) y que el DLI se enseñe como estimación. Sin BH1750, estimarlo del horario y el
  brillo no vale: no se sabe lo que da el foco. Hecha así; sin BH1750 se estima solo si la persona
  pone el PPFD de la lámpara al 100 %.
- **Delicadas 9**. Hacerla **después de la 12**: las dos calculan lo mismo (tiempo dentro y fuera de
  un rango) y conviene un solo módulo. Debe mirar también lo que la caja no puede por construcción
  (menos de 8 °C, más de 98 %, sin aparato de frío).
- **Delicadas 10**. Sin cambios; prioridad baja.
- **Delicadas 11**. Sin cambios; prioridad baja. No debe avisar por la oscilación normal del todo o
  nada.
- **Delicadas 12**. Contar por separado el tiempo fuera del rango ideal y fuera del límite crítico, y
  no contar los huecos sin datos como «dentro».
- **Delicadas 13**. Subirla de prioridad y decidir antes qué hace la caja cuando los dos sensores no
  coinciden (apartado 5, decisión 8). Hay que resolver las direcciones I²C: el SHT45 y el SHT31
  comparten la 0x44 (`docs/hardware.md`, «Otros modelos de sensor»). Debería incluir un
  recordatorio de mantenimiento para contrastar el sensor de humedad, como el que ya hay para
  calibrar el CO₂.
- **Delicadas 14**. Comparte hardware con la 13 (otro sensor de temperatura y humedad, esta vez
  fuera): hacerla después y con el mismo diseño de bus.
- **Delicadas 15**. La última. Solo con las cifras que tengan fuente: las marcadas «no encontrado» o
  «sin verificar» en el apartado 1 hay que buscarlas o dejar el campo vacío. Las especies para las
  que la caja «no basta» (enoki, helechos membranosos, pepino injertado) no deberían ir de serie
  sin un aviso claro, o no ir.

### Lo que falta y no está en la serie

Al escribir la evaluación, estos puntos no tenían tarea. Con las decisiones del 2026-12-30
(apartado 5), los que se hacen ya están en la [hoja de ruta](roadmap.md#especies-delicadas).

- **Más de dos tramos al día** (Delicadas 21). El destete de un injerto (abrir 30 min, 1 h, 6–8 h) y
  la niebla «más frecuente de 10 a 18 h» no caben en día y noche. Se puede cubrir en parte con los
  escalones de Delicadas 7. Como tarea propia es de firmware (más tramos en el grupo `ciclo`) y solo
  merece la pena si alguien va a injertar: prioridad baja.
- **Deriva del sensor con humedad alta** (Delicadas 13, ya hecha). El desvío de +3 % tras 60 h por
  encima del 80 % afecta a todas las cajas de setas de hoy, no solo a las especies delicadas. Qué
  hace la caja cuando los dos sensores no coinciden es Delicadas 16.
- **Recirculación continua** (Delicadas 20). Bastaría con admitir que la recirculación no pare; es un
  cambio pequeño de firmware que no calienta ni moja. Prioridad baja.
- **Varias bombas** (Delicadas 17): dos como mucho, con el tope diario repartido (apartado 5,
  decisión 3).
- **Calor de fondo**, **frío por debajo de 8 °C**, **más de 30 °C**, **más de 20 h de luz** y
  **dosificar**: rechazados, sin tarea (apartado 5 y «Descartado» de la hoja de ruta).

## 5. Decisiones para la persona

Las nueve se decidieron el 2026-12-30: cada una lleva su respuesta debajo de las opciones y el
riesgo que se sopesaron. Lo aprobado y sin hacer tiene su tarea en la
[hoja de ruta](roadmap.md#especies-delicadas); el VPD (9) ya está hecho. Lo rechazado no se implementa sin una decisión nueva: amplía un límite
de `CLAUDE.md` o añade algo que calienta, enfría o moja.

### 1. Enfriar por debajo de 8 °C

- **Para qué**: enoki (3–8 °C), reposo de *Dionaea* (2–10 °C), noches de las *Nepenthes* de más
  altura.
- **Opciones**: (a) dejar el suelo en 8 °C; (b) bajarlo a 4 °C; (c) bajarlo a 2 °C.
- **Riesgo**: cerca de 0 °C se hiela el agua del depósito, de los tubos y del desagüe del aparato;
  el evaporador hace escarcha; la niebla ultrasónica a esa temperatura condensa en todo. El sensor
  tiene ±0,1 °C, pero el reparto dentro de la caja no se conoce: con el sensor a 2 °C puede haber
  una esquina helada.
- **Recomendación**: (a), no ampliarlo. El reposo se resuelve con la «fase fuera de la caja» de
  Delicadas 5. El enoki se queda sin cubrir: es la única especie de la lista que lo necesita de
  verdad, y una nevera con su propio termostato lo hace mejor que la caja.

Decidido el 2026-12-30: no. El suelo se queda en 8 °C.

### 2. Consigna de temperatura por encima de 30 °C

- **Para qué**: pepino injertado (hasta 32 °C), algunos cactus (25–35 °C).
- **Opciones**: (a) dejar 30 °C, que con la banda llega a 32 °C; (b) subir el objetivo a 32 °C.
- **Riesgo**: es un actuador que calienta, en una caja de plástico cerrada y a 3 °C del techo de
  35 °C.
- **Recomendación**: (a). Los rangos con fuente (tomate 25–30 °C, pepino 25–32 °C, cactus con
  óptimo a 25 °C) caben ya.

Decidido el 2026-12-30: no. La consigna sigue llegando hasta 30 °C.

### 3. Más de una bomba de riego

- **Para qué**: macetas con necesidades distintas en la misma caja (caso 12), o un depósito de
  agua de lluvia y otro con abono.
- **Opciones**: (a) seguir con una; (b) dos bombas, cada una con su sonda y con los mismos topes
  fijos **por bomba**; (c) lo mismo, con el tope diario repartido entre las dos.
- **Riesgo**: se duplica lo que puede inundar. Con (b), el agua al día que la caja puede echar pasa
  de 20 a 40 min de bomba.
- **Recomendación**: (c), y solo después de «Riego 3» (la prueba en banco, sin marcar en la hoja de
  ruta): no tiene sentido multiplicar algo que aún no se ha probado con agua.

Decidido el 2026-12-30: sí, dos bombas como mucho, con el tope diario de hoy repartido entre las dos
(opción c), y solo después de «Riego 3» (la prueba en banco). Es Delicadas 17.

### 4. Dosificar ácido, base o abono

- **Para qué**: mantener el pH y la conductividad en hidroponía, o abonar orquídeas a 120 µS/cm.
- **Opciones**: (a) seguir solo informando; (b) una bomba dosificadora con topes.
- **Riesgo**: una sobredosis de ácido o de abono mata el cultivo en horas y no se deshace; las
  sondas de pH derivan y necesitan calibración; hay productos corrosivos junto a la electrónica.
- **Recomendación**: (a). Ninguna de las especies de este documento lo necesita: piden agua limpia,
  no corregida.

Decidido el 2026-12-30: no. El pH y la conductividad siguen solo informando.

### 5. Agua de la niebla: exigir osmotizada o destilada

- **Para qué**: los atomizadores ultrasónicos echan al aire los minerales y los microbios del
  depósito; el «polvo blanco» es eso [G4]. Las hojas de una *Dracula* o de una carnívora reciben
  esas sales. Y el depósito de una cámara a 25–30 °C está en el rango de 25–45 °C en el que crece
  *Legionella* [G5].
- **Opciones**: (a) dejarlo como recomendación en la guía de construcción; (b) añadir un
  recordatorio de mantenimiento para vaciar y limpiar el depósito, y una casilla «agua de pocas
  sales» en la ficha de la caja que las especies delicadas piden; (c) medir la conductividad del
  depósito con una sonda.
- **Riesgo**: no añade actuadores. El riesgo es el de hoy, que nadie avisa. Es de salud de las
  personas, no solo del cultivo.
- **Recomendación**: (b). La EPA pide vaciar y rellenar a diario y limpiar cada tres días un
  humidificador doméstico [G4]; la caja debería al menos recordarlo. No cambia ningún límite.

Decidido el 2026-12-30: sí (opción b): recordatorio de vaciar y limpiar el depósito y casilla «agua
de pocas sales». Es Delicadas 18.

### 6. Luz más de 20 h al día

- **Para qué**: un protocolo de *Cordyceps* usa luz continua [M3].
- **Opciones**: (a) dejar 20 h; (b) admitir 24 h.
- **Riesgo**: una lámpara que no se apaga nunca calienta sin descanso; el corte por temperatura
  seguiría valiendo.
- **Recomendación**: (a). Hay protocolos con fuente a 8–12 h y a 16 h [M1] [M2].

Decidido el 2026-12-30: no. Se queda en 20 h como mucho.

### 7. Calor de fondo regulado por la sonda del sustrato

- **Para qué**: esquejes (sustrato a 26–28 °C con el aire más fresco) y semilleros.
- **Opciones**: (a) seguir regulando por el aire; (b) una manta bajo la bandeja regulada por la
  DS18B20.
- **Riesgo**: es un lazo nuevo que calienta, gobernado por una sonda que hoy solo informa y cuyo
  fallo no apaga nada. Una manta bajo sustrato seco y una sonda fuera de sitio es un riesgo de
  sobrecalentamiento.
- **Recomendación**: (a) por ahora. Si se quiere, tarea propia, con tiempo máximo, apagado si falla
  la sonda **y** si falla el sensor de aire, y techo fijo.

Decidido el 2026-12-30: no. Se sigue regulando por el aire.

### 8. Qué hace la caja cuando dos sensores no coinciden (Delicadas 13)

- **Para qué**: con un segundo sensor, hay que decidir a cuál se cree.
- **Opciones**: (a) apagar lo que calienta y lo que moja, como si no hubiera sensor; (b) seguir con
  el principal y avisar; (c) seguir, pero sin encender nada que cualquiera de los dos desaconseje:
  nebulizar solo si los dos dicen que falta humedad, calentar solo si los dos dicen que hace frío.
- **Riesgo**: (a) es lo más seguro para la casa y lo peor para un injerto. (b) deja mandar al
  sensor que quizá miente. (c) nunca enciende más de lo que encendería hoy.
- **Recomendación**: (c), con alerta grave. No amplía ningún límite: solo quita encendidos.

Decidido el 2026-12-30: opción (c): nebulizar y calentar solo si los dos sensores dicen que hace
falta, con alerta grave. Es Delicadas 16.

### 9. Regular por VPD (Delicadas 6)

No amplía un límite si se hace como se propone en el apartado 4: la placa traduce el VPD a una
humedad objetivo dentro de los rangos de siempre. La decisión es confirmar ese alcance. Lo que **no**
se recomienda es dejar que el VPD pida una humedad por encima del 98 % ni que alargue un tiempo
máximo.

Decidido el 2026-12-30: confirmado el alcance: el VPD se traduce a una humedad objetivo dentro de
los rangos de siempre. Hecho en Delicadas 6.

## Fuentes

Las que llevan «solo el resumen» no se leyeron enteras. Las que llevan «aficionados» no son
institucionales.

### Orquídeas

- [O1] American Orchid Society, *Phalaenopsis Culture Sheet*. <https://www.aos.org/orchids/culture-sheets/phalaenopsis.aspx>
- [O2] Lopez, Runkle, Wang, Blanchard y Hsu (2007), «Growing the Best Phalaenopsis, Part 3: Temperature and Light Requirements, Height, Insect and Disease Control», *Orchids* 76(3):182–187. Autores de Michigan State y Texas A&M. <https://secure.aos.org/media/Content-Images/PDFs/GrowingtheBestPhalsPart_3.pdf>
- [O3] Sue Bottom (2025), «Humidity and Vapor Pressure Deficit», *Orchids*, AOS. Aficionados. <https://www.aos.org/orchids/articles/humidity-and-vapor-pressure-deficit>
- [O4] Erik Runkle (2008), «Principles of Light», *Orchids* 77(5), AOS. <https://aos.org/principles-of-light>
- [O5] Kim, Cho, Park y Kim (2017), «Effect of CO2 Enrichment on Growth and Flowering of Phalaenopsis», *The Horticulture Journal* 86(3):389–394. Solo el resumen. <https://www.jstage.jst.go.jp/article/hortj/86/3/86_OKD-027/_article>
- [O6] American Orchid Society, *Air Movement*. <https://www.aos.org/air-movement>
- [O7] E. S. Runkle (2010), «Environmental and Hormonal Regulation of Flowering in Phalaenopsis Orchids: A Mini Review», *Acta Horticulturae* 878:263–267. Solo el resumen. <https://ishs.org/ishs-article/878_32/>
- [O8] American Orchid Society, hoja de cultivo de *Masdevallia*, alojada en UC Agriculture and Natural Resources. <https://ucanr.edu/media/253604>
- [O9] John J. Leathers (2007), «Masdevallia coccinea», *Orchids*, pp. 752–755, AOS. Aficionados. <https://secure.aos.org/media/Content-Images/PDFs/Masd_coccinea.pdf>
- [O10] Wolf Wanninger (2023), «Growing Draculas», *Orchids*, AOS. Aficionados. <https://www.aos.org/orchids/articles/growing-draculas>

### Carnívoras

- [C1] International Carnivorous Plant Society, *Grow Dionaea muscipula (Venus flytrap)*. <https://species.carnivorousplants.org/Grow/Dionaea.php>
- [C2] International Carnivorous Plant Society, *Grow Sarracenia (North American Pitcher Plant)*. <https://species.carnivorousplants.org/Grow/Sarracenia.php>
- [C3] NC State Extension, Plant Toolbox, *Dionaea muscipula*. <https://plants.ces.ncsu.edu/plants/dionaea-muscipula/>
- [C4] N.C. Cooperative Extension, New Hanover County (2026), «Venus Flytrap Dormancy». <https://newhanover.ces.ncsu.edu/news/venus-flytrap-dormancy>
- [C5] New York Botanical Garden, Mertz Library, «Do you have advice on growing and caring for a Venus flytrap?». <https://libanswers.nybg.org/faq/222875>
- [C6] NC State Extension, Plant Toolbox, *Nepenthes*. <https://plants.ces.ncsu.edu/plants/nepenthes-spp/>
- [C7] Barry Rice (2018), *The Carnivorous Plant FAQ: Nepenthes*. Web personal de un autor reconocido. <http://www.sarracenia.com/faq/faq5428.html>
- [C8] Dave Schloat, «Basic Cultivation of Highland Nepenthes», New England Carnivorous Plant Society. Aficionados. <https://www.necps.org/caresheets/highland-nepenthes>

### Helechos y musgos

- [H1] NC State Extension, Plant Toolbox, *Adiantum tenerum*. <https://plants.ces.ncsu.edu/plants/adiantum-tenerum/>
- [H2] New York Botanical Garden, Mertz Library, *Maidenhair fern (Adiantum ssp.)*. <https://libguides.nybg.org/maidenhair>
- [H3] Royal Horticultural Society, *Adiantum raddianum*. <https://www.rhs.org.uk/plants/20650/adiantum-raddianum/details>
- [H4] M. C. F. Proctor (2012), «Light and desiccation responses of some Hymenophyllaceae (filmy ferns) from Trinidad, Venezuela and New Zealand», *Annals of Botany* 109(5):1019–1026. <https://pmc.ncbi.nlm.nih.gov/articles/PMC3310494>
- [H5] M. C. F. Proctor (2003), «Comparative Ecophysiological Measurements on the Light Responses, Water Relations and Desiccation Tolerance of the Filmy Ferns *Hymenophyllum wilsonii* and *H. tunbrigense*», *Annals of Botany* 91(6):717–727. <https://pmc.ncbi.nlm.nih.gov/articles/PMC4242359>
- [H6] Varela, Real, Branquinho, do Paço y Cruz de Carvalho (2021), «Optimising Artificial Moss Growth for Environmental Studies in the Mediterranean Area», *Plants* 10(11):2523. Musgos mediterráneos, no de terrario. <https://www.mdpi.com/2223-7747/10/11/2523/html>

### Semilla, aclimatación, injerto y esquejes

- [S1] Rojas-Aréchiga y Vázquez-Yanes (2000), «Cactus seed germination: a review», *Journal of Arid Environments* 44:85–104. Leído en una copia alojada fuera de la revista. <https://opuntiads.com/records/seed-germination-cactaceae.pdf>
- [S2] Barrios et al. (2020), «Seed traits and germination in the Cactaceae family: a review across the Americas», *Botanical Sciences* 98(3). <https://scielo.org.mx/j/bs/a/f6JCXXqcPVT9zBbYVnndKZF/?lang=en>
- [S3] J. Kelly (2009), «How to Propagate Agaves and Cacti from Cuttings and Seed», AZ1483, University of Arizona Cooperative Extension. <https://www.extension.arizona.edu/sites/default/files/2024-08/az1483.pdf>
- [S4] Cornell University, Greenhouse Horticulture, «Damping-off Disease». <https://greenhouse.cornell.edu/pests-diseases/disease-factsheets/damping-off-disease>
- [S5] Davarzani et al. (2026), «Enhancing Acclimatization of Micropropagated Pistachio Through Optimization of Light Spectrum and Vapor Pressure Deficit», *Plants* 15(3):460. <https://www.mdpi.com/2223-7747/15/3/460>
- [S6] Zein El Din et al. (2020), «Influence of Polyethylene Glycol on Leaf Anatomy, Stomatal Behavior, Water Loss… of Date Palm Plantlets Grown In Vitro and Ex Vitro», *Plants* 9(11):1440. <https://pmc.ncbi.nlm.nih.gov/articles/PMC7693573>
- [S7] Jácome Sarchi et al. (2026), «Acclimatization of In Vitro Potato Plantlets: A Systematic Review», *Horticulturae* 12(5):597. <https://www.mdpi.com/2311-7524/12/5/597>
- [S8] W. Guan (2019), «How to Splice Graft Cucumber Plants», HO-328-W, Purdue Extension. <https://www.extension.purdue.edu/extmedia/HO/HO-328-W.PDF>
- [S9] Ohio State University, Vegetable Production Systems Laboratory (2015), «Major Factors in Preparing Grafted Vegetable Plants Successfully». Entrada del blog del laboratorio. <https://u.osu.edu/vegprolab/?p=1154>
- [S10] Meyer et al. (2017), «Leaf removal reduces scion adventitious root formation and plant growth of grafted tomato», *Scientia Horticulturae* 214:147–157. Cita a Vu et al. (2013) para el régimen de 90 y 70 %. <https://projects.sare.org/media/pdf/2/0/1/2017-Meyer-Scientia-Hort-Adv-Roots.pdf>
- [S11] Johnson et al. (2011, rev. 2016), «Vegetable Grafting: The Healing Chamber», FS051E, Washington State University Extension. <https://s3.wp.wsu.edu/uploads/sites/2723/2021/06/FS051E.pdf>
- [S12] Johnson, Kreider y Miles (2011), «Vegetable Grafting: Eggplants and Tomatoes», FS052E, WSU Extension. <https://wpcdn.web.wsu.edu/wp-extension/uploads/sites/2056/2023/05/Vegetable-Grafting.pdf>
- [S13] R. G. Lopez, «Poinsettia Propagation», HO-235-W, Purdue Extension. <https://ag.purdue.edu/department/hla/extension/extension-publications-library/ext-pubs/ho-235-w.html>

### Setas

- [M1] H. J. Park (2025), «Influence of Culture Conditions on Bioactive Compounds in Cordyceps militaris: A Comprehensive Review», *Foods* 14(19):3408. <https://pmc.ncbi.nlm.nih.gov/articles/PMC12523487>
- [M2] Chao et al. (2019), «Enhanced Production of Fruiting Body and Bioactive Ingredients of Cordyceps militaris with LED Light Illumination Optimization», *J. Agr. Sci. Tech.* 21(2):451–462. <https://jast.modares.ac.ir/article_16278_a3c1e64ad2997b7947556ba8806f6e56.pdf>
- [M3] Sung et al. (2006), «Selection of Superior Strains of Cordyceps militaris with Enhanced Fruiting Body Productivity», *Mycobiology* 34(3):131–137. <https://pmc.ncbi.nlm.nih.gov/articles/PMC3769561>
- [M4] Shao et al. (2026), «Molecular Mechanisms of Temperature-Regulated Cordycepin Biosynthesis in Cordyceps militaris», *J. Fungi* 12(2):118. <https://www.mdpi.com/2309-608X/12/2/118>
- [M5] Penn State, Department of Plant Pathology and Environmental Microbiology, «Production Technology» (Specialty Mushrooms). <https://plantpath.psu.edu/about/facilities/mushroom/resources/specialty-mushrooms/production-technology>
- [M6] Lee et al. (2025), «High Carbon Dioxide Concentration Inhibits Pileus Growth of Flammulina velutipes by Downregulating Cyclin Gene Expression», *J. Fungi* 11(8):551. <https://pmc.ncbi.nlm.nih.gov/articles/PMC12387923/>
- [M7] Han et al. (2024), «Effects of Different Carbon and Nitrogen Ratios on Yield, Nutritional Value, and Amino Acid Contents of Flammulina velutipes», *Life* 14(5):598. <https://www.mdpi.com/2075-1729/14/5/598>
- [M8] Xie et al. (2017), «Biodegradation of ramie stalk by Flammulina velutipes: mushroom production and substrate utilization», *AMB Express* 7:171. <https://pmc.ncbi.nlm.nih.gov/articles/PMC5595706>
- [M9] Liu et al. (2020), «Transcriptome data reveal conserved patterns of fruiting body development and response to heat stress in the mushroom-forming fungus Flammulina filiformis», *PLoS One* 15(10):e0239890. <https://pmc.ncbi.nlm.nih.gov/articles/PMC7567395>

### Sensores y control

- [D1] Sensirion, *Datasheet SHT4x*, v7.3. <https://sensirion.com/media/documents/33FD6951/6A7C10A0/HT_DS_Datasheet_SHT4x_V7.3.pdf>
- [D2] Sensirion, *Datasheet SHT3x-DIS*, v7.1. <https://sensirion.com/file/datasheet_sht3x_digital>
- [D3] Bosch Sensortec, *BME280 Data sheet*, rev. 1.23. <https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf>
- [D4] Sensirion, *SCD4x Datasheet*, v1.7. <https://sensirion.com/media/documents/48C4B7FB/67FE0194/CD_DS_SCD4x_Datasheet_D1.pdf>
- [D5] ROHM, *BH1750FVI Technical Note*, rev. D (2011). Leída en una copia alojada por un distribuidor. <https://www.wemos.cc/en/latest/_static/files/bh1750fvi-tr.pdf>
- [D6] Apogee Instruments, «Conversion – PPFD to Lux». <https://www.apogeeinstruments.com/conversion-ppfd-to-lux/>
- [D7] ASA, CSSA y SSSA, «Crop Science Controlled Environment Research Guidelines». <https://sciencesocieties.org/publications/journals/author-resources/cs-instructions/controlled-environment-research>

### Generales

- [G1] Allen et al., *FAO Irrigation and Drainage Paper 56*, capítulo 3, «Meteorological data». <https://www.fao.org/4/x0490e/x0490e07.htm>
- [G2] Torres y Lopez (2010), «Measuring Daily Light Integral in a Greenhouse», HO-238-W, Purdue Extension. <https://www.extension.purdue.edu/extmedia/ho/ho-238-w.pdf>
- [G4] U.S. EPA, «Use and Care of Home Humidifiers». <https://www.epa.gov/indoor-air-quality-iaq/use-and-care-home-humidifiers>
- [G5] CDC (2026), «Controlling Legionella in Other Devices». <https://www.cdc.gov/control-legionella/php/toolkit/other-devices-module.html>

### Buscadas y no abiertas

No aportan ninguna cifra de este documento. Quien las consiga puede cerrar varios «no encontrado»:

- Michigan State University Extension: las notas de E. Runkle sobre VPD en propagación, «Improve
  rooting» y requisitos de DLI (los rangos de VPD por etapa: propagación ≈0,3 kPa, 0,3–0,7 bajo,
  0,7–1,5 moderado, más de 1,5 alto).
- British Cactus and Succulent Society y RHS, guías de siembra de cactus.
- UC Davis Botanical Conservatory (*Sarracenia*) y Clemson HGIC (*Nepenthes*, carnívoras en
  terrario).
- Lopez y Runkle (2008) en *HortScience*, sobre DLI en propagación.
- Stamets, *Growing Gourmet and Medicinal Mushrooms*, parámetros de enoki: no hay copia abierta que
  citar con página.
