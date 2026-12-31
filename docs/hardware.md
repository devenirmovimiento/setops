# Hardware

Si algo no funciona, o para el mantenimiento periódico de la caja:
[solución de problemas](problemas.md).

## Lista de materiales (para dos cajas)

La de la caja de setas del proyecto, la más completa. Las de plantas llevan otras piezas: están
justo debajo, en «Variantes de caja».

| Pieza | Cantidad | Uso | Por caja |
|---|---|---|---|
| Caja de almacenaje 25,5 × 41,5 × 35 cm, 25 L | 2 | Recinto (cámara de fructificación) | 1 |
| ESP32 DevKit de 38 pines (CP2102) + placa de expansión | 2 | Controlador | 1 |
| SHT45 (temperatura y humedad, I²C 0x44; también vale un SHT31: «Otros modelos de sensor») | 2 | Humedad de referencia | 1 |
| SCD40 o SCD41 (CO₂ + T/HR, I²C 0x62) | 2 | CO₂ (una caja puede no llevarlo: «Asignación de pines») | 1 |
| Atomizador ultrasónico de 20 mm | 4 | Humidificación | 2 |
| Ventilador USB sin escobillas de 50 mm, 5 V | 2 | Meter aire por el HEPA / renovación | 1 |
| Calentador de tela USB de 5 V, de 5 almohadillas | 1 | Calefacción | 2 almohadillas (la quinta, de repuesto) |
| Filtro HEPA | 3 | En la entrada: filtrar el aire que mete el ventilador | 1 (+1 repuesto) |
| Interruptor de flotador (opcional; contacto libre de tensión, cuerpo de plástico) | 2 | Sensor de nivel del depósito: apaga los atomizadores sin agua | 1 |
| Sonda DS18B20 sumergible con cable (opcional) + resistencia de 4,7 kΩ | 2 | Temperatura del sustrato: solo informa | 1 |
| BH1750 (opcional; luz, I²C 0x23) | — | Luz que llega al cultivo: solo informa | 1 |
| SHT31 con ADDR a 3V3 (I²C 0x45) o BME280 (opcional; «Segundo sensor de temperatura y humedad») | — | Segundo sensor de clima, para ver que el principal miente: dentro de la caja, si no coinciden, frena la niebla y el calor | 1 |
| Sonda capacitiva de humedad del suelo v1.2 o v2.0 (opcional; analógica) + resistencia de 1 MΩ | — | Humedad de la tierra, para regar a mano o con la bomba | hasta 2 |
| Sonda de pH y sonda de conductividad K 1,0, cada una con su circuito EZO (Atlas Scientific) y su aislador, y soluciones de calibración (opcional; cultivo en agua) | — | pH y sales del agua: solo informan | 1 de cada |
| Bomba de 5 V sumergible con tubo, válvula antirretorno y bandeja (opcional; flotador de bandeja recomendado) | — | Riego de una maceta por humedad del suelo o por horario | 1 |
| Deshumidificador pequeño con interruptor mecánico, y un enchufe con relé (opcional) | — | Bajar la humedad cuando ventilar no basta | 1 |
| Aparato de frío que arranque solo al darle corriente, y un enchufe con contactor o relé para motores (opcional) | — | Bajar la temperatura cuando ventilar no basta | 1 |
| Botella de CO₂ con regulador y válvula de aguja, electroválvula de 12 V **normalmente cerrada**, antirretorno y detector de CO₂ de ambiente (opcional; solo plantas) | — | Enriquecer con CO₂ | 1 |
| Tubo de PVC de 10/13 mm, 5 m | 1 | Salida pasiva de aire | — |

El ventilador **mete** aire en la caja a través del filtro HEPA (sobrepresión: el aire sin
filtrar no entra por las rendijas) y el aire viejo sale por una salida pasiva en la pared
opuesta. Cómo se monta: la guía de construcción de la web, pasos 3 y 4.

El SHT45 y el SCD40 comparten el bus I²C (direcciones distintas). El SCD40 mide mal la
humedad por encima del ~90 %: la HR de control sale del SHT45, y la del SCD40 solo sirve
de contraste.

## Variantes de caja

Todas llevan el mismo ESP32 con el mismo firmware y un SHT45 (u otro de «Otros modelos de sensor»),
que es obligatorio. Lo que la caja no lleva se declara ausente en la placa («Asignación de pines»;
firmware 0.31.0). El recinto y el montaje de cada una están en el paso 1 de la guía de construcción
de la web (`/construir`).

| Pieza | Caja de setas | Propagador | Microgreens | Armario de plantas |
|---|---|---|---|---|
| SCD40 (CO₂) | Sí | No | No | Sí |
| Atomizadores | 2 | No: la humedad la guarda la cúpula | No | No |
| Ventilador (GPIO 27) | Mete aire por el HEPA | No: se abre la cúpula | Mete aire | Extracción, arriba |
| Calentador (GPIO 33) | 2 almohadillas | 2 almohadillas, bajo la bandeja | No | No |
| Luz (GPIO 13) | No | Tira LED de 5 V | Tira LED de 5 V | LED de 12 V |
| Sonda de humedad del suelo | No | No | No | 1 (GPIO 34) |
| Fuente de las cargas | 5 V | 5 V | 5 V | 5 V y 12 V |
| Firmware | Cualquiera | 0.31.0 | 0.31.0 | 0.36.0 |
| Esquema | [con relés KY-019](esquemas/con-reles-ky019.svg) | [propagador](esquemas/propagador.svg) | [microgreens](esquemas/microgreens.svg) | [armario](esquemas/armario-plantas.svg) |

La lista de la electrónica de cada una, con su fuente y su fusible, la da el configurador
(`/referencia/cableado?preajuste=propagador`, `microgreens` o `armario-plantas`), y desde ahí se le
añade o se le quita lo que haga falta: calentador, segunda sonda, bomba de riego… En el armario,
el ventilador USB de la lista vale para unos pocos vatios de luz: con más, calcula el caudal en
«Ventilar por humedad o por calor».

La **caja hidropónica** es el armario con un depósito de agua con nutrientes en vez de macetas: sin
sonda de humedad del suelo y con las [sondas de pH y de
conductividad](#sondas-de-ph-y-de-conductividad-opcionales) y la DS18B20 dentro del agua. Pide el
firmware 0.42.0. Parte del esquema del armario; las sondas del agua no salen en él, porque van al bus
I²C de los demás sensores.

## Altitud y calibración del CO₂

El SCD40 necesita dos cosas de quien lo instala; las dos se hacen por la API
([api.md](api.md)), sin abrir la caja ni reflashear, o desde el panel de la estación en
la web, sección «Ajustes de la instalación».

**Altitud.** El sensor mide el CO₂ por presión parcial: sin saber a qué altitud está,
da de menos (del orden de un 1 % menos por cada 100 m). Pon `altitud_m` en
`PUT /api/ajustes` al instalar la caja y cada vez que cambie de sitio. El firmware se la
envía al sensor en cada arranque de la medida; `sensores.scd40.configurado` en
`/api/estado` dice si la aceptó. En una caja con un BME280 («Otros modelos de sensor») la altitud
solo cuenta hasta su primera medida: después el sensor de CO₂ se corrige con la presión de verdad.

**Autocalibración (`co2_autocalibracion`).** De fábrica el SCD40 trae la autocalibración
**activa**: da por hecho que al menos una vez por semana respira aire libre de 400 ppm y
toma como 400 la lectura más baja que ve. Dentro de una cámara de fructificación eso no
pasa nunca (el micelio mantiene el CO₂ alto), así que el sensor iría bajando sus
lecturas semana a semana y el ventilador ventilaría cada vez menos. Por eso setops la
**apaga** de fábrica. Actívala solo si la caja se abre y ventila a fondo, varios minutos,
al menos una vez por semana. Con una válvula de CO₂ («CO₂ para plantas», más abajo), nunca: el sensor
mediría de menos y la caja dosificaría de más, así que con ella activada la válvula no se abre.

**Calibrar (recalibración forzada).** Con la autocalibración apagada el sensor deriva
despacio y hay que corregirlo a mano con `POST /api/calibracion/co2`. Cuándo:

- al estrenar el sensor o la caja, y después de cambiar `altitud_m`;
- unas dos veces al año, o entre cultivos;
- si al aire libre marca claramente otra cosa que 400–450 ppm, o si las dos cajas, una
  junto a otra y abiertas, se llevan más de 100 ppm.

Cómo:

1. Pon primero la `altitud_m` correcta: la calibración se hace con ella.
2. Lleva la caja (o solo el sensor, con la estación encendida) al **aire libre** o junto
   a una ventana abierta de par en par, lejos de personas, mascotas, cocinas y coches.
   No respires hacia el sensor.
3. Espera **al menos 5 minutos** con la estación encendida y sin moverla. El sensor
   exige 3 minutos seguidos midiendo sin fallos; antes, la estación responde
   `409 no_preparado`.
4. Envía la referencia: lo que marque un medidor de CO₂ de confianza puesto al lado o,
   si no lo tienes, `425` (el aire libre ronda los 420–430 ppm). Vale cualquier entero
   entre 400 y 2000.

   ```sh
   curl -X POST http://setops-caja1.local/api/calibracion/co2 \
     -H 'Content-Type: application/json' -d '{"referencia_ppm": 425}'
   ```

5. La respuesta trae `correccion_ppm`: lo que se ha movido la medida. Unas decenas de
   ppm es lo normal; varios cientos quiere decir que el sensor estaba muy desviado o
   que el aire no era el que creías: ventila mejor y repite.

La corrección queda guardada dentro del sensor. Durante unos segundos tras calibrar el
SCD40 no da datos y el ventilador hace solo la renovación mínima. No calibres dentro de
la cámara en marcha ni en una habitación cerrada con gente: le estarías diciendo que
1000 ppm son 420.

## Lo que falta o hay que comprobar

- [ ] **Etapa de potencia**: el ESP32 no puede alimentar ninguna carga. Hacen falta
      MOSFET de canal N de nivel lógico (AO3400, D4184 o módulos tipo «MOSFET trigger
      switch»), 4 por caja: dos atomizadores, ventilador y calentador. Cableado,
      protecciones y qué MOSFET evitar, en «Etapa de potencia y alimentación».
- [ ] **Placa de los atomizadores**: los discos de 20 mm necesitan su placa de
      excitación (a ~108 kHz). Comprobar si viene incluida y si arranca **encendida** al
      recibir alimentación o pide pulsar un botón. Si pide botón, el firmware lo
      simula (`ATOMIZADOR_POR_PULSO` en `firmware/include/config.h`): sigue cortando la
      alimentación para apagar y, medio segundo después de darla, cierra 200 ms un
      contacto en paralelo con el botón (transistor u optoacoplador en un segundo GPIO
      por atomizador). Así el estado real siempre se conoce. Solo vale si la placa
      arranca apagada y un pulso la deja nebulizando de forma continua. Cada disco trae
      su placa con un interruptor; la prueba: con el interruptor en ON, desenchufar y
      volver a enchufar. Si nebuliza sin tocar nada, el interruptor se queda fijo en ON
      y basta el MOSFET; si hay que pulsarlo otra vez, es un pulsador y hace falta
      `ATOMIZADOR_POR_PULSO`.
- [ ] **Fuente de 5 V** para las cargas de al menos 3 A por caja (mejor 4 A, para
      tener margen): dos atomizadores, ventilador y calentador. El ESP32 va aparte, por
      su USB y con su propio cargador, con masa común con la fuente de las cargas.
- [ ] **Calentador**: el de tela USB trae 5 almohadillas en un solo USB (casi seguro en
      paralelo). Se desarma y van **2 almohadillas por caja**, así que las dos cajas
      llevan calentador. Si trae mando de niveles, se quita y las almohadillas van
      directas al MOSFET. Falta medir el consumo de cada almohadilla (cómo, en
      «Presupuesto de corriente»).
- [ ] **Depósito de agua** para los atomizadores (bandeja con flotador o recipiente
      dentro de la caja). Opcional: un interruptor de flotador en el GPIO 32 para que los
      atomizadores no trabajen en seco (ver «Sensor de nivel del depósito»). Falta montarlo
      y comprobar en la caja el sentido del contacto y los tiempos.
- [ ] **Otros modelos de sensor**: probar en una caja un SHT31, un BME280 y un SCD41 («Otros
      modelos de sensor»): que la ficha de la placa dice el modelo y su dirección, que miden y que
      al soltar el de temperatura y humedad se apagan la niebla y el calor.
- [ ] **Segundo sensor de temperatura y humedad**: probar en banco un SHT31 en la 0x45 y un
      BME280 junto al SHT45 («Segundo sensor de temperatura y humedad»): que la ficha de la placa
      dice su modelo y su dirección, que el bus aguanta tres placas con sus resistencias, que al
      soltarlo sale su aviso y **la caja sigue regulando igual**, y cuánto se separan de verdad
      dos sensores sanos en una caja húmeda. Y hacer una vez la prueba de la sal («Contrastar el
      sensor de humedad») para saber cuánto tarda en estabilizarse.
- [ ] **Sensores de clima en desacuerdo** (firmware 0.50.0): con los dos sensores en la caja,
      separar uno a propósito (una bolsa con un paño húmedo sobre el segundo, o calentarlo con la
      mano) y comprobar que a los 10 minutos la caja dice «sensores en desacuerdo», que la niebla o
      el calor dejan de encender si uno de los dos no lo pide, que vuelve sola al coincidir y que
      dos sensores sanos en una caja al 95 % no entran en desacuerdo por su cuenta.
- [ ] **Recirculación continua** (firmware 0.51.0): dejar el ventilador interior siempre encendido
      24 h y comprobar que no para, que ni él ni su MOSFET se calientan, que arranca y sigue girando a
      la potencia más baja que se vaya a usar, que se apaga en la pausa y fuera de servicio, y cuánto
      antes se seca el sustrato.
- [ ] **Condensación**: el SHT45 cerca del 100 % se satura. Colocarlo lejos de la niebla
      y protegido; el firmware puede usar su calentador interno para recuperarlo. Si aun
      así la niebla lo satura, ajustar la nebulización por ráfagas con reposo (los ajustes
      `atomizadores_rafaga_s` y `atomizadores_reposo_s` de la caja, de fábrica 30 y 90 s
      desde el firmware 0.29.0; ver `docs/api.md`): falta probarla en una caja real y anotar
      con qué valores mejora.

## Etapa de potencia y alimentación

> **Propuesta a confirmar con el material comprado.** Lo que sigue es el cableado
> propuesto, no uno probado. Los consumos son valores típicos **a medir**, y el módulo
> MOSFET y la placa de los atomizadores hay que confirmarlos con las piezas en la mano
> antes de cerrar la caja.

### Qué conmuta cada salida

Cada salida se puede montar con lo que se tenga a mano, y la placa tiene que saberlo
(firmware 0.21.0, subsección «Composición» de la estación en la web, o
`PUT /api/composicion`): el conmutador decide si la salida se puede regular por PWM.

| Conmutador | Ejemplo | Polaridad | PWM | Cómo se cablea |
|---|---|---|---|---|
| MOSFET de nivel lógico | AO3400, módulo D4184 | Activo a nivel alto | Sí (el único) | En el lado de masa, como abajo |
| Relé activo a nivel alto | **KY-019** (bornes S, + y −) | Activo a nivel alto | **Nunca** | S al GPIO, + al 5V de la placa, − a masa; la carga entre COM y **NO** |
| Relé activo a nivel bajo | Módulos de un canal sin puente H/L | Activo a nivel bajo | **Nunca** | IN al GPIO, VCC al 5V, GND a masa; la carga entre COM y **NO** |
| Relé de estado sólido | SSR de continua | Activo a nivel alto | **Nunca** | IN+ al GPIO, IN− a masa; la carga por OUT |

Las cajas de este proyecto llevan **KY-019** en las cuatro salidas, con la entrada a los
3,3 V del ESP32 y la bobina a 5 V: así conmutan. Un relé no sigue el PWM de 25 kHz del
ventilador: con un relé, el ventilador gira siempre al 100 % aunque la potencia esté más
baja, y la web no deja cambiarla. Hasta el firmware 0.20.0 la placa no sabía distinguir un
relé activo a nivel alto de un MOSFET y le habría mandado el PWM si se bajaba la potencia;
al actualizar, las salidas quedan «sin declarar» (todo o nada, sin PWM) hasta que se dice
qué hay montado.

La web genera, para la composición de cada estación, la lista de materiales, el esquema y
los pasos de montaje (subsección «Composición» → «Armado», y `/referencia/cableado` para elegir
piezas antes de tener estación). La guía de construcción de la web (`/construir`) junta todo esto
con el perforado de la caja, el montaje del depósito, el flasheo y la puesta en marcha; su texto
está en `web/src/app/referencia/construir/guia.mdx` y se repasa al cambiar este documento.

### Cada salida

Con MOSFET, las salidas (atomizadores, ventilador y calentador) se cablean
igual, con el MOSFET de canal N **en el lado de masa** (el «−» de la carga):

```
GPIO ──[100–220 Ω]──┬── puerta (G)
                    │
                 [10 kΩ]
                    │
GND ────────────────┴── fuente (S)

+5 V ── carga (+) ── carga (−) ── drenador (D)
```

- Resistencia en serie de 100–220 Ω entre el GPIO y la puerta: limita el pico de
  corriente al cargar la puerta.
- 10 kΩ entre puerta y masa: mantiene la carga apagada mientras el ESP32 arranca y sus
  pines quedan al aire.
- La fuente del MOSFET a masa; la carga entre +5 V y el drenador.

Los módulos MOSFET comerciales suelen traer ya las dos resistencias (y a veces un LED):
compruébalo en el módulo antes de añadirlas.

Las cargas son USB. Para no cortar sus cables, usa **conectores USB-A hembra con
bornera**: el +5 V del conector a la línea de +5 V, y el − (GND del conector) al
drenador del MOSFET. Las líneas de datos del conector quedan sin conectar.

### Qué MOSFET

El ESP32 da 3,3 V en la puerta, así que el MOSFET tiene que conducir del todo con esa
tensión:

- Preferible uno especificado con **2,5 V en la puerta** (la hoja de datos da su
  resistencia de conducción a V<sub>GS</sub> = 2,5 V): **AO3400** o similar.
- Valen también los módulos con **D4184** o los vendidos como «MOSFET trigger switch»,
  muy usados a 3,3 V; aun así, mide la caída como se explica abajo.
- El **IRLZ44N** se especifica con 4–5 V de puerta: con los 3,3 V del ESP32 la hoja de
  datos no garantiza que conduzca del todo. Si se usa, mide con el calentador encendido
  la caída entre drenador y fuente (unas decenas de mV es lo normal; varios cientos
  quiere decir que no conduce bien) y que el MOSFET no se calienta.
- **Evita los módulos IRF520 «para Arduino»**: piden 10 V de puerta y a 3,3 V apenas
  conducen.

### Protecciones

- **Diodo en antiparalelo con el ventilador**, con el cátodo (la raya) a +5 V y el ánodo
  al drenador: el motor es una carga inductiva y, al cortarlo, el pico de tensión puede
  romper el MOSFET. Que sea un **Schottky 1N5819**: con el ventilador regulado por PWM
  (ver «Potencia del ventilador» más abajo) el diodo conduce en cada ciclo, 25 000 veces
  por segundo, y un 1N4007 es demasiado lento para eso (solo vale con el ajuste al
  100 %, que no conmuta). El calentador es resistivo y no lo necesita.
- **Fusible de 4 A** (o polifusible equivalente) en la entrada de 5 V de las cargas,
  justo después de la fuente.
- **Condensador electrolítico de 470–1000 µF** (1000 µF recomendado, de 10 V o más)
  junto a las borneras de 5 V de cada caja, respetando la polaridad: absorbe los picos
  de arranque de los atomizadores y del ventilador.
- **Masa común** entre la fuente de las cargas y el ESP32: sin ella la puerta no tiene
  referencia y los MOSFET no conmutan.

### Alimentación del ESP32

La propuesta es separar las dos alimentaciones:

- el **ESP32 por su USB**, con un cargador propio;
- las **cargas con una fuente de 5 V aparte** (al menos 3 A por caja, mejor 4 A), con
  su GND unido al GND del ESP32.

Así los arranques de los atomizadores no hunden la tensión de la placa ni la
reinician.

Si se prefiere una sola fuente, el ESP32 puede alimentarse de los mismos 5 V por el pin
`5V`/`VIN` (entonces la fuente debe ser de 4 A). En ese caso **no conectes a la vez el
USB y el pin `5V`/`VIN`** (por ejemplo, para flashear con la caja encendida) sin
comprobar antes que la placa lleva un diodo entre el USB y ese pin: sin él, una fuente
alimenta a la otra y se puede dañar el puerto USB del ordenador.

### Sensores

- SHT45 y SCD40 a **3,3 V** (pin `3V3` del ESP32), nunca a 5 V.
- Bus I²C en **SDA 21** y **SCL 22**, compartido por los dos.
- El bus necesita resistencias de polarización a 3,3 V en SDA y SCL; las placas de
  sensor suelen traerlas. Con dos placas que las traen el bus sigue funcionando; si
  ninguna las trae, añade 4,7 kΩ de cada línea a 3,3 V.
- Cable corto, orientativamente menos de 50 cm, y lejos de los cables de las cargas.
- El SCD40 tiene picos de consumo de hasta unos 175 mA a 3,3 V durante la medida, según
  su hoja de datos: alimenta los sensores desde el pin `3V3`, no desde un GPIO.

#### Otros modelos de sensor

Desde el firmware 0.38.0 (capacidad `modelos_sensor`). Se cablean igual, a los mismos cuatro hilos.
La corrección de calibración y las salvaguardas son las mismas con todos: sin lecturas del sensor de
temperatura y humedad no hay niebla ni calor.

| Modelo | En lugar de | Dirección I²C | Para setas | Cómo lo sabe la placa |
|---|---|---|---|---|
| SHT45 | — | 0x44 | Sí, el recomendado | De fábrica |
| SHT31 | SHT45 | 0x44 (0x45 con ADDR a 3V3) | Sí | Se declara |
| BME280 | SHT45 | 0x76 o 0x77, según SDO | **No** | Se declara |
| SCD41 | SCD40 | 0x62 | Sí | Lo identifica sola |

- **El de temperatura y humedad se declara** en «Placa y composición», «Modelo de los sensores»
  (`sensores.sht45.modelo` de `/api/composicion`), y la placa se reinicia. No se adivina porque el
  SHT31 y el SHT45 usan la misma dirección y sus hojas de datos no dicen qué hacen con las órdenes
  del otro; además, el primer byte de la orden de medir del SHT31 es, en un SHT45, la de encender su
  calentador interno. Antes de medir, la placa pide al declarado algo que solo sabe contestar él. Si
  hay otro montado, sale como `sin_respuesta`, con la niebla y el calor apagados.
- **SHT31**: cerca del 100 % también se satura. La placa no usa su calentador interno: tarda más que
  un SHT45 en recuperarse, así que protégelo bien de las gotas.
- **BME280: no recomendado para setas.** Su hoja de datos da un error de ±3 % de humedad relativa,
  y solo entre el 20 y el 80 % y sin condensación; una caja de setas trabaja al 85–95 %. Sirve para
  plantas o para una caja seca. Tampoco lleva CRC en sus lecturas: la placa las lee dos veces y
  descarta las que no coinciden. El **BMP280**, que se vende casi con el mismo nombre, no mide la
  humedad: la placa lo rechaza como si no hubiera sensor.
- **La presión del BME280** corrige el sensor de CO₂ en lugar de la altitud de los ajustes. Pon la
  altitud igualmente: es la que vale si el BME280 no llega a medir.
- **SCD41**: se usa como un SCD40, con la misma configuración y calibración, y se declara igual que
  él («La caja lleva sensor de CO₂»).

Sin probar todavía con sensores de verdad: los tres modelos están comprobados solo con respuestas
simuladas.

#### Segundo sensor de temperatura y humedad (opcional)

Desde el firmware 0.48.0 (capacidad `clima_2`). Un sensor de humedad no avisa cuando empieza a
mentir: sigue dando cifras verosímiles. Por encima del 80 %, que es donde trabaja una caja de setas,
de helechos o de esquejes, el SHT45 está fuera de su rango recomendado y su hoja de datos admite un
desvío de hasta +3 % tras 60 h seguidas ahí: lee de más, la caja cree que hay 95 % y hay 92 %
(`docs/especies-delicadas.md`, apartado 3). Con un solo sensor eso no se ve. Con dos, sí: si dejan
de coincidir, uno de los dos miente.

**Dentro de la caja, nunca enciende nada; solo puede frenar.** La caja regula siempre con el
principal, y el segundo no lo sustituye si se cae: si el principal se cae, la niebla y el calor se
apagan igual que sin segundo sensor. Hasta el firmware 0.49.0 el segundo solo informaba. Desde el
0.50.0, si los dos dejan de coincidir durante 10 minutos seguidos (más que la suma de lo que puede
errar cada modelo: entre un SHT45 y un SHT31, 4,5 puntos de humedad, 7,5 con los dos por encima
del 80 %, y 1 °C), la caja pasa a «sensores en desacuerdo» y, mientras dure,
los atomizadores y el calentador solo encienden si **los dos** lo piden, cada variable por su lado:
no se sabe cuál miente, y añadir niebla o calor a ciegas es lo que estropea un cultivo. Ventilación,
frío, deshumidificador, CO₂, riego y máximos siguen solo con el principal. Con el segundo caído, con
la lectura vieja o sin montar, todo es como antes. La web lo dice con una alerta grave, con las dos
lecturas; lo que toca es contrastarlos («Contrastar el sensor de humedad») y cambiar o corregir el
que miente (`docs/api.md`, «Sensores de clima en desacuerdo»).

**Fuera de la caja hace una cosa más** (firmware 0.49.0): antes de ventilar porque la humedad o la
temperatura pasan de su máximo, la caja mira si el aire de fuera es más seco (en gramos de agua por
metro cúbico, no en tanto por ciento) o más fresco. Si no lo es, no ventila por ese máximo, lo dice
(«el aire de fuera no ayuda») y, si lleva deshumidificador o aparato de frío, pasa directamente a
él. Solo quita esa ventilación: la renovación del aire y la extracción por CO₂ siguen igual, y con
el sensor caído la caja ventila a ciegas como sin él (`docs/api.md`, «Aire de fuera»).

Los dos van en el mismo bus, así que no pueden compartir dirección. Lo que vale:

| Principal | Segundo | Dirección del segundo | Vale |
|---|---|---|---|
| SHT45 (0x44) | SHT31 | 0x45, con ADDR a 3V3 | Sí, lo recomendado |
| SHT45 (0x44) | BME280 | 0x76 o 0x77, según SDO | Sí; para setas, mala referencia |
| SHT31 (0x44 o 0x45) | BME280 | 0x76 o 0x77 | Sí |
| BME280 (0x76 o 0x77) | SHT31 | 0x45, con ADDR a 3V3 | Sí |
| SHT31 | SHT31 | — | No: la placa lo rechaza |
| BME280 | BME280 | — | No: la placa lo rechaza |
| Cualquiera | SHT45 | — | No: solo tiene la 0x44 |

- **Cableado**: en paralelo con los otros, a los mismos cuatro hilos (3V3, GND, SDA en el 21 y SCL
  en el 22). No gasta ningún pin.
- **El SHT31 de segundo lleva su pin ADDR unido a 3V3**: así contesta en la 0x45, la única
  dirección en la que la placa lo busca. Con ADDR al aire o a masa se queda en la 0x44, encima del
  principal: los dos contestarían a la vez y ninguno mediría bien. Muchas placas traen un puente
  de soldadura para esto.
- **Resistencias de polarización**: con tres placas en el bus (cuatro con el BH1750), cada una con
  sus resistencias, el conjunto queda más fuerte de lo habitual. Con placas de 10 kΩ sigue dentro de
  lo que el bus admite; si las tres traen 4,7 kΩ o menos y aparecen fallos `crc` o `sin_respuesta`
  que antes no había, quita las de una (suelen ir con un puente). Sin medir todavía en una caja.
- **Cable**: el de todo el bus cuenta junto. Orientativamente menos de 50 cm entre la placa y el
  sensor más lejano, y lejos de los cables de las cargas. Un sensor fuera de la caja (`exterior`)
  alarga el bus: si con él empiezan los fallos `crc`, acórtalo.
- **Dónde ponerlo**: para contrastar al principal, **junto a él** (a pocos centímetros, a la misma
  altura y con la misma protección contra las gotas); dos sensores en esquinas distintas de una
  caja húmeda no coinciden aunque los dos digan la verdad. Para medir el aire de fuera, fuera de la
  caja y **junto a la entrada de aire**, que es el aire que la caja va a meter al ventilar:
  - **A la sombra**: ni sol directo ni debajo de un foco. Al sol marca varios grados de más y la
    caja dejaría de ventilar por temperatura cuando sí serviría.
  - **Lejos del aire que sale de la caja** (la salida pasiva y cualquier rendija): ese aire es el de
    dentro, húmedo y caliente, y el sensor diría que fuera está igual que dentro; la caja no
    ventilaría nunca por sus máximos. Al otro lado de la caja, o a más de 30 cm de la salida.
  - Lejos también de lo que calienta o moja por su cuenta: la fuente de alimentación, un
    humidificador de la habitación, una ventana.
  - Donde no le caigan gotas: mojado se clava en el 100 % y deja de valer (`saturado`), y la caja
    vuelve a ventilar a ciegas hasta que se seque.
- **Se declara**, como el modelo del principal: en la web, «Placa y composición» → «Modelo de los
  sensores» → «Segundo sensor de temperatura y humedad», con su modelo y «Dónde está» (en la caja
  o fuera); o con `sensores.clima_2` de `PUT /api/composicion` (`instalado`, `modelo` y `sitio`).
  Pide la contraseña y la placa se reinicia. Sin declararlo no se le habla nunca.
- **Tiene su propia corrección de calibración** (`correccion_humedad_2_pct`, ±10 puntos, y
  `correccion_temperatura_2_c`, ±3 °C, en los ajustes), aparte de la del principal.
- **La web compara los dos** cuando el segundo está en la caja y avisa si se separan de forma
  sostenida; un momento de diferencia al nebulizar no cuenta. El aviso dice que no coinciden, no
  cuál de los dos miente: eso lo dice la prueba de la sal de aquí abajo.
- **Un BME280 de segundo** da ±3 % de humedad y solo entre el 20 y el 80 %: junto a un SHT45 al
  90 % la diferencia entre los dos puede ser toda suya. Sirve para plantas, para una caja seca o
  para el aire de fuera. Su presión no se usa: la del CO₂ sigue saliendo de la altitud o del
  BME280 principal.

Sin probar todavía con sensores de verdad: comprobado solo con respuestas simuladas.

#### Contrastar el sensor de humedad

Un sensor que lleva semanas por encima del 80 % lee de más (hasta +3 % tras 60 h, según la hoja
de datos del SHT45 y del SHT31), y eso no se arregla solo. Conviene contrastarlo **cada 6 meses o
entre cultivos**, y siempre que el segundo sensor y el principal dejen de coincidir; la web lo
recuerda en «Mantenimiento». Hace falta sal de mesa, un recipiente hermético pequeño y una noche.

La prueba de la sal: una sal a medio disolver, en un recipiente cerrado, deja el aire a una
humedad fija que solo depende de qué sal es y, muy poco, de la temperatura.

| Sal | Humedad del aire a 25 °C |
|---|---|
| Sal de mesa (cloruro de sodio, NaCl) | 75,3 % |
| Cloruro de potasio (KCl) | 84,3 % |
| Sulfato de potasio (K₂SO₄) | 97,3 % |

1. Si el sensor viene de una caja húmeda, déjalo antes **unas horas en aire seco**, el de una
   habitación: recién sacado arrastra el desvío de la humedad alta y la prueba mediría eso.
2. Pon un par de cucharadas de sal en un tapón o un platito y añade agua gota a gota hasta que
   quede como **arena mojada**: húmeda, con sal sin disolver y sin charco. Si se disuelve toda, la
   prueba no vale.
3. Mete el platito y el sensor en el recipiente, **sin que el sensor toque la sal ni el agua** y
   sin mojarlo, con el cable saliendo por la tapa lo más sellado que puedas (masilla o cinta).
4. Ciérralo y déjalo **de 8 a 12 horas** a temperatura estable, lejos del sol y de un radiador.
5. Lee la humedad **medida** (sin corregir) del sensor en la web. Con sal de mesa tiene que
   decir 75,3 %.
6. La diferencia va a su corrección, que admite ±10 puntos: si mide 78,1 %, la corrección es
   −2,8. La del principal es `correccion_humedad_pct`; la del segundo, `correccion_humedad_2_pct`.
   Si la diferencia pasa de 5 puntos, repite la prueba antes de creértela, y si se confirma,
   cambia el sensor.

La sal de mesa contrasta el sensor al 75 %, no al 90 % en que trabaja la caja. El cloruro de
potasio (84,3 %) queda más cerca; el sulfato de potasio (97,3 %) cae en la zona en la que ningún
sensor de estos mide bien. Dos puntos, mejor que uno: si el error es distinto en cada uno, la
corrección, que es una sola cifra, pon la del punto más cercano a tu consigna.

Sin hacer todavía en una caja de setops: los tiempos son los habituales de esta prueba, no medidos.

### Sensor de nivel del depósito (opcional)

Sin él, el depósito vacío se nota tarde: los atomizadores trabajan en seco tres ciclos
enteros hasta que salta `sin_efecto`, y los discos se estropean así. Con un **interruptor
de flotador** en el depósito, se apagan a los 5 s de quedarse sin agua.

- **Qué flotador**: uno de contacto libre de tensión (un reed y un imán en la boya), de
  plástico, de los que se montan en vertical en la pared o el fondo del depósito. Son dos
  cables sin polaridad.
- **Cableado**: un cable al **GPIO 32** y el otro a un **GND** del ESP32. Nada más: la
  entrada usa la resistencia interna a positivo del ESP32 (por eso no vale un GPIO del 34
  al 39, que no la tienen). No lo conectes a los 5 V de las cargas.
- **Sentido**: el contacto tiene que estar **cerrado cuando hay agua** (pin a masa) y
  abierto cuando falta. Casi todos se invierten dando la vuelta a la boya en su vástago.
  Así un cable roto o suelto se lee como «sin agua» y los atomizadores se quedan
  apagados: falla hacia lo seguro. Con un polímetro en continuidad entre los dos cables:
  pita con la boya arriba y deja de pitar al bajarla.
- **Altura**: que abra cuando todavía quedan unos milímetros de agua sobre los discos.
- **Activarlo**: en el panel de la estación, «Ajustes de la instalación», casilla «El
  depósito lleva sensor de nivel» (`deposito_sensor` en `/api/ajustes`). De fábrica va
  apagado: una caja sin flotador se leería siempre «sin agua».
- **Tiempos**: 5 s seguidos sin agua para apagar y 30 s seguidos con agua para volver
  (el agua se mueve al rellenar). Están fijos en el firmware
  (`firmware/lib/setops_core/src/deposito.h`); `sin_efecto` sigue funcionando igual por
  si el flotador se queda pegado arriba.

### Luz con horario (opcional)

Una tira LED o una lámpara en una salida de función «luz» (firmware 0.21.0). Se enciende y
se apaga a las horas guardadas en la placa (subsección «Configuración» de la estación), así
que sigue su horario aunque la web esté parada; la hora se la pone la web en cada sondeo,
porque la red de las estaciones no puede salir a buscarla. Tras un corte de luz, la placa
no sabe la hora hasta que la web vuelve a ponérsela, y mientras tanto la luz queda
**apagada**. Sigue encendida en la pausa de mantenimiento (quien abre la caja necesita ver)
y se apaga con la caja fuera de servicio; como mucho 20 h seguidas. Una tira de 12 V va con
su propia fuente y la masa común, en una salida con MOSFET o relé.

**Regular el brillo** (firmware 0.34.0). Con un MOSFET, y marcando «Regular el brillo por PWM» en
«Placa y composición», la luz va al brillo que se elija y puede amanecer y atardecer poco a poco.
**Con un relé va siempre todo o nada**: la placa no le manda PWM nunca. La etapa de potencia:

- **Tira LED de tensión constante** (5, 12 o 24 V, de las que llevan sus resistencias): se regula
  troceando su alimentación. El MOSFET de nivel lógico va en el lado de masa, como los demás: `+` de
  la tira a su fuente, `−` al drenador, surtidor a la masa común con el ESP32. Que aguante la
  tensión de la fuente con margen (30 V o más para una de 12 V; 55 V o más para una de 24 V) y la
  corriente de toda la tira; una resistencia de puerta de 100–220 Ω y 10 kΩ de puerta a masa.
- **El PWM es de 25 kHz**, el mismo de los ventiladores. Un módulo con **optoacoplador** (PC817 o
  similar) no lo sigue: vale para encender y apagar, no para regular.
- **Foco o panel con driver de corriente constante**: no trocees su alimentación. Solo se regula
  por la entrada de regulación del propio driver, y muchas admiten de 100 Hz a 1 kHz, no 25 kHz, o
  piden 0–10 V. Si la hoja de datos no dice que admite 25 kHz, déjalo sin regular, en una salida
  todo o nada.
- **Lámparas de 230 V**: ni PWM ni montaje casero; como mucho, un relé cerrado y homologado.
- **Cuatro canales PWM** para toda la caja, entre ventiladores y luces. Si no llegan, la web dice
  cuáles lo piden y se desmarca la que no haga falta regular.

**Varias luces de colores** (firmware 0.44.0). Azul (460 nm), roja (620–660 nm), blanca cálida (3000 K) y
blanca fría (6500 K), cada una en su salida, con su horario y su brillo:

- **Un MOSFET por color**, de canal N y nivel lógico, montado como arriba: 100–220 Ω en la puerta y 10 kΩ de
  puerta a masa en cada uno, para que ninguna encienda mientras la placa arranca. El `+` de todas las tiras
  va a la fuente y cada `−`, a su drenador.
- **Pines**: cualquiera libre de 13, 16, 17, 18, 19 y 23. El 14 y el 12 no: cambian de estado al arrancar.
- **Los cuatro canales PWM** se los llevan ellas si las cuatro se regulan: el ventilador tiene que ir
  entonces por relé, o una de ellas todo o nada.
- **La fuente**, para la suma de las cuatro a la vez, con su fusible y la masa común con el ESP32. Si las
  tiras son de tensiones distintas, una fuente para cada tensión, todas con la masa común.
- **En la web**, «Placa y composición», «Añadir una salida»: función «Luz» y su color, que pone el id
  (`luz_azul`, `luz_roja`, `luz_calida`, `luz_fria`). Dalas de alta con ellas ya cableadas y prueba cada una.
- El azul intenso daña la vista: no lo mires de frente y apágalo para trabajar dentro.

**Una luz calienta.** Por encima de la temperatura de corte (35 °C como mucho, y se puede bajar)
se apagan todas las luces y vuelven 2 °C por debajo. Si es un foco que calienta la caja, marca «Es un
foco que calienta la caja»: así se apaga también cuando falla el SHT45. Pon el driver y la fuente
fuera de la caja, y el sensor donde no le dé la luz directa.

### Ventilar por humedad o por calor: qué extracción hace falta

Con un máximo de humedad o de temperatura en las consignas ([api.md](api.md), «Máximos que
ventilan»; firmware 0.33.0) la caja enciende la extracción para bajarlos. No hace falta montar
nada nuevo, es el ventilador de siempre (GPIO 27) y los añadidos de función «extracción», pero lo
que consigue depende del aire de fuera y del caudal **real**, con el filtro y la salida puestos:

- **Ventilar no enfría por debajo de la temperatura de la habitación ni seca por debajo de su
  humedad.** Para secar más hace falta un [deshumidificador](#deshumidificador-opcional); para enfriar, un [aparato de frío](#aparato-de-frío-opcional). La caja no mide el aire
  de fuera: si tras tres ciclos la medida no baja, deja de insistir media hora y avisa.
- **Por calor**, el caudal sale de los vatios que hay dentro (luz, ventiladores, bombas) y de
  cuántos grados se admiten sobre la habitación: `m³/h = W / (0,33 × °C de diferencia)`. Una luz
  de 10 W con 3 °C de margen pide unos 10 m³/h; una de 30 W, unos 30. Lo que pierden las paredes
  de la caja va a favor.
- **Por humedad** basta mucho menos: unas pocas renovaciones por hora con la habitación al 50 %
  ya la bajan.
- El ventilador USB de 50 mm con el HEPA y el tubo de salida de 13 mm está pensado para renovar el
  aire de una caja de 25 L: sirve para el máximo de humedad, y para el de temperatura solo si lo
  que calienta dentro son unos pocos vatios. Si el caudal se queda corto, lo primero es la salida:
  un segundo tubo igual o uno más ancho. Después, un ventilador mayor en otra salida de función
  «extracción» (o en la misma, si su MOSFET y la fuente dan esa corriente), con su filtro si mete
  aire. El caudal que anuncia un ventilador es sin filtro ni tubo; con ellos queda en una fracción.
- Con la extracción a potencia reducida («Potencia del ventilador») el caudal baja también cuando
  enciende por un máximo.

### Deshumidificador (opcional)

Para cuando el aire de la habitación es tan húmedo que ventilar no baja la humedad de su máximo. Uno por
caja, en una salida añadida de función «Secado», con el firmware 0.39.0 o posterior. Enciende al pasar de
la **humedad máxima** de las consignas: sin ella, no enciende nunca.

- **La placa solo da la orden: nunca lo alimenta.** Un deshumidificador pide de 20 a 300 W; ni el
  ESP32, ni su placa de expansión, ni la fuente de 5 V de las cargas valen para eso. Lleva **su
  propia alimentación**, y el GPIO mueve solo la entrada de un relé.
- **De red (230 V)**: con un **enchufe con relé ya hecho y cerrado**, con marcado CE y entrada aislada que
  admita 3,3 V, de corriente igual o mayor que la del aparato (un compresor pide varias veces la suya al
  arrancar). No montes 230 V con un relé suelto en una placa abierta, y menos junto al agua. Lejos de
  la niebla, y detrás de un diferencial.
- **De 12 V (Peltier)**: con su fuente de 12 V y un relé (KY-019) o un MOSFET que aguante su corriente
  en el cable de 12 V, con las masas unidas solo si es un MOSFET. Seca muy poco, unos cientos de
  mililitros al día en el mejor caso: vale para una caja pequeña.
- **Siempre todo o nada.** No admite PWM, tampoco con un MOSFET. Con un relé, al borne **NO**: si la
  placa se queda sin corriente, el aparato se para.
- **Interruptor mecánico**: tiene que arrancar solo al darle corriente. Casi todos los que llevan botón
  electrónico o pantalla se quedan apagados tras un corte. Compruébalo en un enchufe antes de comprarlo, y
  si trae higrostato propio, ponlo al mínimo o en continuo: manda la caja.
- **Depósito o desagüe**: al llenarse, el aparato se para solo y la caja no lo ve. Si puedes, ponle el tubo
  de desagüe a un cubo más bajo. Si seca tres veces su tiempo máximo sin bajar 2 puntos, la caja deja
  de insistir media hora y avisa: «no consigue bajar la humedad».
- **Calienta**: devuelve a la caja todo lo que consume y algo más. Se apaga al pasar la temperatura máxima
  de las consignas y, siempre, a 35 °C. Si cabe fuera, mejor con dos tubos que dentro.
- **Dónde**: lejos del SHT45 y sin soplarle encima, o la caja creerá que ya está seca.
- **Con el ventilador**, en «Configuración», «Luz, aire y bomba»: primero ventilar y secar si no baja (de
  fábrica), solo secar (si el aire de fuera es siempre más húmedo) o las dos a la vez.

| Límite | De fábrica | Tope fijo en el firmware |
|---|---|---|
| Tiempo seguido secando | 60 min | 120 min como mucho |
| Pausa al agotarlo | 10 min | 3 min como poco |
| Apagado antes de volver a arrancar (compresor) | 3 min | 3 min, no se cambia |

Nunca va a la vez que un atomizador, y se apaga si falla el SHT45. No tiene modo manual; su prueba son 5
segundos, de una sola vez. El detalle, en [api.md](api.md), «Deshumidificador»; si no seca,
[problemas.md](problemas.md).

> **Sin probar con un aparato todavía.** La primera vez, quédate delante un par de ciclos: que arranca
> solo, que para, y que respeta los 3 minutos.

### Aparato de frío (opcional)

Para cuando fuera hace tanto calor que ventilar no baja la temperatura de su máximo. Uno por caja, en una
salida añadida de función «Frío», con el firmware 0.40.0 o posterior. Enciende al pasar de la **temperatura
máxima** de las consignas: sin ella, no enciende nunca. Valen una nevera o un enfriador con su conducto, un
aire portátil o una célula Peltier.

- **La placa solo da la orden: nunca lo alimenta.** Lleva **su propia alimentación**, y el GPIO mueve solo la
  entrada de control de un relé. Ni un pin, ni la placa de expansión, ni la fuente de 5 V de las cargas.
- **Un compresor es una carga inductiva.** Al arrancar pide de 5 a 8 veces su corriente, y al cortarlo
  salta un arco en el contacto. Un módulo de relé de los pequeños (KY-019, «10 A») lo dice para
  resistencias: con un compresor se acaba **soldando y no apaga**. Hace falta un **contactor**, o un enchufe
  con relé ya hecho y cerrado, que diga la potencia que admite **con motores** (categoría AC-3, o «HP»), con
  marcado CE y entrada aislada que admita 3,3 V. Un relé de estado sólido, solo si es para motores y con su
  disipador.
- **De red (230 V)**, detrás de un diferencial, lejos de la niebla y sin cables de red sueltos en la caja de
  la electrónica.
- **Peltier de 12 V**: con su fuente de 12 V y un MOSFET o un relé que aguante su corriente (de 4 a 6 A), con
  cable grueso y las masas unidas solo si es un MOSFET. Enfría poco: vale para una caja pequeña y bien aislada.
- **Dile a la placa qué es**, en «Placa y composición» → «Tipo de aparato». **Con compresor** es lo de
  fábrica: 3 min apagado antes de volver a arrancar y 2 min encendido como poco. **Sin compresor** (Peltier,
  evaporativo), sin esos mínimos. Ante la duda, con compresor.
- **Siempre todo o nada.** No admite PWM, tampoco con un MOSFET. Con un relé, al borne **NO**: si la placa se
  queda sin corriente, el aparato se para.
- **Tiene que arrancar solo** al darle corriente, y con su propio termostato al mínimo: si no, corta él antes
  que la caja y sale «no consigue bajar la temperatura».
- **El calor, fuera.** El lado caliente (la rejilla de atrás, el tubo de un aire portátil, el disipador de una
  Peltier) no puede quedar dentro de la caja: calentaría más de lo que enfría.
- **Condensa agua**, y mucha en una caja a 90 % de humedad: ponle un desagüe a un cubo más bajo y que no
  gotee sobre la electrónica, los conectores ni el cultivo. También seca el aire: los atomizadores
  trabajarán más. La web avisa cuando la caja está a menos de 2 °C de su punto de rocío. Un enfriador
  evaporativo hace lo contrario: humedece.
- **Dónde**: sin soplarle encima al SHT45, o la caja creerá que ya está fría.
- **Con el ventilador**, en «Configuración», «Luz, aire y bomba»: primero ventilar y enfriar si no baja (de
  fábrica), solo enfriar (si fuera hace casi siempre más calor que dentro) o las dos a la vez.

| Límite | De fábrica | Tope fijo en el firmware |
|---|---|---|
| Tiempo seguido enfriando | 60 min | 120 min como mucho |
| Pausa al agotarlo | 10 min | 3 min como poco |
| Apagado antes de volver a arrancar (con compresor) | 3 min | 3 min, no se cambia |
| Encendido antes de parar (con compresor) | 2 min | 2 min, no se cambia |
| Temperatura a la que deja de enfriar | — | 8 °C, no se cambia |

Nunca va a la vez que un calentador, y se apaga si falla el SHT45. Esas salvaguardas, la pausa y lo que
hagas a mano cortan también los 2 min encendido. No tiene modo manual; su prueba son 5 segundos, de una
sola vez: no la repitas sin necesidad, que un compresor sufre con arranques tan cortos. Quitar la corriente
a la placa también lo para en seco. El detalle, en [api.md](api.md), «Aparato de frío»; si no enfría,
[problemas.md](problemas.md).

> **Sin probar con un aparato todavía.** La primera vez, quédate delante un par de ciclos: que arranca
> solo, que el relé lo corta de verdad, que respeta los 3 minutos y por dónde cae el agua.

### CO₂ para plantas (opcional)

> **El CO₂ es un gas asfixiante, no huele y pesa más que el aire. El sensor de la caja no mide la
> habitación.** Un kilo de CO₂ son más de 500 litros de gas: una botella de 2 kg que se vacíe en un cuarto
> cerrado de 25 m³ lo deja al 4 %, una concentración peligrosa en minutos. Solo en una **habitación
> ventilada**, con la botella **fuera del dormitorio**, y **nunca en un sótano** u otro sitio sin
> ventilación. Pon un **detector de CO₂ de ambiente** con alarma, a baja altura (uno de monóxido, CO, no
> vale). Si salta, o si te mareas o te duele la cabeza: sal, ventila y no vuelvas a entrar a cerrar la botella
> hasta que esté ventilado.

Con mucha luz, unas plantas en una caja cerrada gastan el CO₂ del aire y dejan de crecer. Antes de comprar una
botella, **ventila más**: el aire de fuera ya trae unas 420 ppm. Esto es para cuando eso no basta. Uno por
caja, en una salida añadida de función «CO₂», con el firmware 0.41.0 o posterior y con un ventilador de
extracción instalado. No es para setas: a ellas les sobra.

En este orden, de la botella a la caja:

1. **Botella** de pie y sujeta, para que no caiga. Tumbada saca líquido, que hiela y rompe lo que pilla.
2. **Regulador** con manómetros y **válvula de aguja** o caudalímetro: es lo que deja el caudal pequeño. Sin
   él, un pulso de un segundo mete litros. Los de soldadura o acuario valen si bajan a unos pocos litros por
   hora.
3. **Electroválvula normalmente cerrada** (NC) de 12 V, para gas y para la presión de salida del regulador.
   Sin corriente **no pasa gas**: es lo que la cierra si la placa se apaga o se reinicia. Una normalmente
   abierta vaciaría la botella; compruébalo soplando antes de montarla.
4. **Válvula antirretorno**, con la flecha hacia la caja: que no vuelva humedad a la electroválvula ni al
   regulador.
5. **Tubo** hasta la caja, con la boca arriba y cerca del ventilador interior si lo hay (el CO₂ baja), y lejos
   del SCD4x: si le sopla encima, verá miles de ppm que no hay.

**Cuánto caudal.** Un litro de CO₂ sube un metro cúbico unas 1000 ppm; en una caja de 100 litros bastan
**0,1 litros**. A 20 L/h salen unos 5,6 ml por segundo: un pulso de 2 s sube esa caja unas 110 ppm. Empieza con
la aguja casi cerrada. Un pulso tiene que subir al menos 50 ppm, o la placa creerá que no llega gas, y no
debería pasar de unas 200, que es el margen hasta el CO₂ máximo.

**Conexión.** La bobina, a sus 12 V y nunca a un pin ni a los 5 V de la placa:

- con un **módulo de relé**, por el borne **NO**: sin corriente en la placa, abierto y la válvula cerrada;
- o con un **MOSFET** de canal N de nivel lógico (o su módulo), **activo a nivel alto**, con la resistencia de
  10 kΩ de la puerta a masa de siempre, que lo deja apagado mientras la placa arranca, y un **diodo** en
  paralelo con la bobina (la raya, al +).

Siempre todo o nada, sin PWM. Pon una llave a mano en la botella y **ciérrala** al terminar el cultivo, al irte
unos días o al cambiar el firmware por uno anterior al 0.41.0, que no conoce la válvula.

**Fugas.** Agua jabonosa en cada unión, con la botella abierta: si hace burbujas, se escapa. Repítelo al
cambiar la botella. Una fuga antes de la electroválvula no la ve nadie más que el detector de ambiente.

| Límite | De fábrica | Tope fijo en el firmware |
|---|---|---|
| CO₂ mínimo (consigna) | sin poner: no dosifica | de 600 a 1200 ppm, y 200 por debajo del máximo |
| CO₂ a partir del que no abre nunca y ventila | — | 1500 ppm, no se cambia |
| Pulso | 2 s | 10 s como mucho |
| Pausa entre pulsos | 3 min | 2 min como poco |
| Válvula abierta al día | 10 min | 30 min como mucho |
| Pulsos seguidos sin subir el CO₂ antes de bloquearse | — | 5, no se cambia |
| Prueba de la salida | — | 2 s, de una sola vez |

Solo dosifica con la luz encendida según su horario y sin ventilar, y se queda cerrada si falla el SCD4x, si
su lectura es dudosa, sin hora, en pausa, fuera de servicio y al arrancar. No tiene modo manual. Con más de
2000 ppm en la caja sale una alerta que no se puede callar. Ninguna de estas salvaguardas cierra una
electroválvula atascada ni una fuga: para eso están la llave de la botella, la ventilación y el detector. El
detalle, en [api.md](api.md), «CO₂ para plantas»; si se bloquea, [problemas.md](problemas.md).

> **Sin probar con gas todavía.** La primera vez, con la ventana abierta y delante: que cada pulso sube el CO₂,
> que nada abre por encima del techo y que, con la botella cerrada, se bloquea a los cinco pulsos.

### Ventilador interior de recirculación (opcional)

Un segundo ventilador **dentro** de la caja, que mueve el aire sin renovarlo: reparte la
niebla y evita que se estratifique la humedad. Va en una salida de función
«recirculación»: gira unos segundos cada cierto tiempo y, si se marca, mientras nebulizan
los atomizadores. No depende de ningún sensor; usa el tiempo máximo del ventilador. Lleva
su diodo en antiparalelo, como el de renovación.

Desde el firmware 0.51.0 también puede ir **siempre encendido** («Siempre encendida», en
«Configuración» → «Luz, aire y bomba»): un aire que se mueve despacio y sin parar reparte mejor la
humedad y deja menos hojas mojadas. A cambio gasta y suena todo el día y seca antes el sustrato.
Pon un ventilador pensado para marcha continua y, si va con un MOSFET, regúlalo por PWM y bájale la
potencia. Solo este ventilador puede ir sin parar: el de renovación sigue con su tiempo máximo.

### Bomba de rellenado (opcional)

Una bomba de 5 V que rellena el depósito de los atomizadores desde un depósito grande
cuando el flotador dice que no hay agua. **Es lo único de la estación que puede inundar**,
así que va con más salvaguardas que el resto:

- **Necesita el sensor de nivel** del depósito (arriba): sin él no enciende nunca.
- Para con 2 s seguidos de agua en el flotador, al agotar su tiempo máximo de llenado (de
  fábrica 30 s) o si la caja se pausa o sale de servicio, y deja una pausa entre llenados.
- Si agota el tiempo sin que el flotador diga «agua», si pasa del número de llenados
  permitidos en un día o si la placa se reinicia a medio llenado, **queda bloqueada hasta
  que una persona la rearme** desde la web, también tras reiniciar. Un flotador roto se lee
  «sin agua», que para la bomba es el lado peligroso: el bloqueo es lo que lo cubre.
- Recomendado: un **rebosadero** en el depósito de los atomizadores (un tubo que lleve el
  exceso al depósito grande o fuera de la caja) y un **segundo flotador** de seguridad en
  serie con la alimentación de la bomba, más alto que el primero, que la corte por hardware
  si el agua sube de más.
- La bomba es una carga inductiva: diodo en antiparalelo, como el ventilador.

### Riego con una bomba (opcional)

Una bomba de 5 V, o una electroválvula, que riega **una** maceta o bandeja cuando la tierra se seca
(con una sonda de humedad del suelo, abajo) o a unas horas fijas (también sin sonda). Una por caja,
con el firmware 0.37.0 o posterior. **Puede inundar**: móntala como si fuera a fallar.

- **Qué bomba**: una pequeña sumergible o peristáltica de 5 V, de las de 100 a 1000 ml por minuto.
  Va en una salida añadida de función «Riego», con un MOSFET o un relé, y es una carga
  inductiva: **diodo en antiparalelo**, como el ventilador. Suma su corriente a la de la fuente
  («Presupuesto de corriente»); al arrancar pide bastante más.
- **Resistencia a masa en la puerta del MOSFET** (10 kΩ), la misma de las demás salidas: mientras la
  placa arranca, o con un firmware que no conoce el riego, el pin queda al aire y la bomba tiene que
  seguir parada. Con un relé, la carga al borne **NO**. Evita el GPIO 14, que se mueve al arrancar.
- **El depósito, más bajo que la maceta.** Si el agua queda más alta que la salida del tubo, al
  parar la bomba **sigue saliendo sola por sifón** hasta vaciarlo, y ninguna salvaguarda de la placa
  puede evitarlo. Aunque quede más bajo, pon un **corte de sifón**: la salida del tubo al aire, unos
  centímetros por encima de la tierra y nunca hundida en ella, o un agujerito de 1–2 mm en el tubo
  en su punto más alto, dentro del depósito o encima de él para que gotee ahí.
- **Válvula antirretorno** en el tubo, junto a la bomba y con la flecha hacia la maceta: el tubo no se
  vacía entre dos riegos, así que la dosis es siempre la misma, y no vuelve agua sucia al depósito.
  No corta el sifón: el agua va en su sentido.
- **Bandeja** debajo de la maceta, sin desagüe a otra cosa eléctrica, en la que quepa **al menos la
  dosis entera** de un riego, y mejor dos. La electrónica y la fuente, siempre más altas que ella.
- **Flotador de la bandeja (opcional, muy recomendado)**: un interruptor de flotador como el del
  depósito, entre un GPIO libre de los que valen para salida y un **GND** (usa la resistencia interna,
  por eso no vale del 34 al 39). Va **al revés que el del depósito**: **cerrado con la bandeja seca** y
  abierto con agua, para que un cable roto se lea como agua y no riegue. Casi todos se invierten
  dando la vuelta a la boya; con el polímetro en continuidad, pita en seco. Ponlo lo más bajo que
  puedas. Su GPIO se elige en «Placa y composición», «Pines de los sensores». Con agua no riega
  hasta que se vacíe (5 s de agua para parar, 30 s en seco para volver). Sin él el riego funciona,
  pero **nada se entera si la maceta rebosa**, y la web lo avisa.
- **Flotador del depósito**: si la bomba bebe del depósito de los atomizadores, su sensor de nivel
  también la para sin agua. Si bebe de otro, en seco solo la para el bloqueo de abajo.
- **Mide el caudal antes de elegir la dosis**: con la salida del tubo en un vaso, pruébala 5 s desde
  su menú y multiplica por 12 los mililitros para tenerlo en ml por minuto. Con 600 ml/min, la dosis
  de fábrica (30 s) son 300 ml. Ponlo también en «Placa y composición», «Consumo», y la web cuenta el
  agua regada.
- **Ajustarlo**: viene **apagado**. En «Configuración», «Luz, aire y bomba»: cuándo riega, umbral,
  dosis, pausa, tope del día y horas.

| Límite | De fábrica | Tope fijo en el firmware |
|---|---|---|
| Dosis de cada riego | 30 s | 120 s como mucho |
| Pausa entre dos riegos | 30 min | 10 min como poco |
| Bomba al día, pruebas incluidas | 10 min | 20 min como mucho |

Si tras **dos riegos seguidos** la humedad no sube 3 puntos (no hay agua, el tubo se ha soltado, la
sonda no está en esa maceta), **se bloquea hasta que alguien lo quite** en «Mantenimiento», con la
contraseña de actualización; un reinicio no lo quita. Sin sonda, el riego por horario no puede
saberlo. No tiene modo manual. El detalle, en [api.md](api.md), «Riego»; si se bloquea,
[problemas.md](problemas.md).

> **Sin probar con agua todavía.** Antes de dejarla sola, haz un día entero con la maceta dentro de un
> barreño y mira que para, que no gotea después y que la bandeja aguanta.

### Sonda de temperatura del sustrato (opcional)

El micelio genera calor al colonizar: el centro de un bloque puede ir varios grados por
encima del aire de la caja, y el SHT45 no lo ve. Una **sonda DS18B20** clavada en el
sustrato lo enseña en el panel, lo guarda en el histórico y avisa si se pasa de
temperatura. **Solo informa**: el calentador y el resto de salidas siguen gobernándose
con la temperatura del aire, y si la sonda falla no se apaga ni se bloquea nada.

- **Qué sonda**: una DS18B20 «sumergible», encapsulada en una vaina de acero con su cable
  (1 m suele bastar). Tres cables. La DS18B20 suelta, en TO-92, vale igual pero hay que
  protegerla de la humedad.
- **Cableado**: alimentación a **3V3** (nunca a 5 V: el hilo de datos entra directo en el
  ESP32), masa a un **GND** del ESP32 y datos al **GPIO 4**. Y una **resistencia de
  4,7 kΩ entre datos y 3,3 V**, cerca del ESP32: sin ella la sonda no contesta. Algunos
  módulos adaptadores con bornera ya la traen; entonces no pongas otra. En las sondas
  sumergibles lo habitual es rojo = alimentación, negro = masa y amarillo (a veces blanco
  o azul) = datos, pero confírmalo con la hoja de la tuya. Con solo dos cables («modo
  parásito») no funciona. Una sola sonda por caja: si hay varias en el bus, se lee la
  primera que contesta.
- **Dónde clavarla**: en el centro del bloque o de la bolsa, que es donde más calor se
  acumula, con la vaina entera dentro del sustrato. Límpiala con alcohol antes de
  clavarla y sella el agujero de la bolsa con cinta microporosa: es una vía de entrada
  para contaminaciones.
- **Activarla**: en el panel de la estación, «Ajustes de la instalación», casilla «Hay
  una sonda de temperatura en el sustrato (DS18B20)» (`sonda_sustrato` en
  `/api/ajustes`). De fábrica va apagada: una caja sin sonda daría siempre fallo.
- **Lo que hace el firmware**: pide una medida cada 5 s sin parar el lazo de control (la
  conversión tarda unos 750 ms y se recoge en una vuelta posterior) y descarta las
  lecturas imposibles: −127 °C (no contesta) y los 85 °C con los que la sonda arranca sin
  haber medido, que suelen delatar un cable flojo o una alimentación justa
  (`firmware/lib/setops_core/src/sustrato.h`). Precisión de la sonda: ±0,5 °C entre −10 y
  85 °C según su hoja de datos; compárala con un termómetro al montarla.
- **Calibrarla**: hay DS18B20 no originales que miden varios grados de menos (o de más),
  siempre con la misma diferencia. Antes de clavarla, déjala pegada al SHT45 unos minutos,
  hasta que las dos lecturas se estabilicen, y pon la diferencia (lo que marca el SHT45
  menos lo que marca la sonda; con una que mide 4,3 °C de menos, `+4,3`) en «Corrección de
  la sonda del sustrato», en los mismos ajustes (`correccion_sustrato_c`, de −10 a 10 °C,
  firmware 0.28.0 o posterior). Se suma a cada lectura; el panel enseña también lo medido
  sin corregir. No cambia nada del control.
- **En el agua, para hidroponía**: la misma sonda, dentro del depósito, compensa por temperatura las
  [sondas de pH y de conductividad](#sondas-de-ph-y-de-conductividad-opcionales). Se dice en los
  mismos ajustes, «Dónde está la sonda» → en el agua del depósito (`sonda_sustrato_en`, firmware
  0.42.0 o posterior).
- **La alerta**: la web avisa («sustrato demasiado caliente») si pasa de 30 °C durante
  30 min (`SETOPS_ALERTA_SUSTRATO_C` y `SETOPS_ALERTA_SUSTRATO_MIN`, en `web/README.md`).

### Sensor de luz BH1750 (opcional)

Para plantas, brotes y esquejes: dice si el foco da luz de verdad (no solo si su relé está
encendido) y cuánta llega. Se enseña en el panel con las horas de luz reales del día, se guarda
en el histórico y avisa si no cuadra con el horario. **Solo informa**: ninguna salida lo mira, y
si falla no se apaga ni se bloquea nada. Con el firmware 0.35.0 o posterior.

- **Cableado**: va en el mismo bus I²C que el SHT45 y el SCD40, en paralelo con ellos: VCC a
  **3V3**, GND a **GND**, SDA al **GPIO 21** y SCL al **GPIO 22** (o los del bus de esa caja, si
  los has cambiado). El pin **ADDR**, al aire o a GND: dirección **0x23**. Con ADDR a 3V3 es
  0x5C, que también vale. Ninguna choca con las de los otros dos. Uno por caja.
- **No hay que activarlo**: la placa lo busca al arrancar y cada minuto. Si lo quitas para
  siempre, reinicia la placa; hasta entonces lo da por caído y avisa.
- **Dónde ponerlo**: a la altura de las hojas, con el sensor mirando hacia el foco y donde nada le
  haga sombra. No pegado al foco: mide hasta 54 612 lx y ahí se queda. Lejos del chorro de los
  atomizadores: el módulo no es estanco y las gotas sobre el sensor tapan la luz. Si hay niebla,
  ponlo tras una ventana transparente (una bolsita o una tapa de plástico fino, con los cables
  hacia abajo) y ten en cuenta que marcará algo menos.
- **El cable alarga el bus**: vale lo mismo que para los otros sensores, corto y separado del de
  las cargas. Un sensor de luz suelto no hace nada a los demás, pero si pone en corto SDA o SCL
  se quedan sin contestar los tres («Los sensores no aparecen»).
- **Los lux no son PAR**: miden la luz como la ve el ojo, no la que aprovecha la planta. Sirven
  para comparar la misma lámpara de un día a otro o de un sitio a otro de la caja, no lámparas de
  distinto color. Para saber la luz diaria de la planta (DLI), pide prestado un medidor PAR, ponlo
  junto al sensor y apunta en la web a cuántos µmol·m⁻²·s⁻¹ equivalen esos lux con cada lámpara
  («Placa y composición», «Luz que da cada lámpara»). Sin medidor solo se puede elegir el tipo en
  fluorescentes, halogenuros y sodio, que tienen un valor publicado; para LED blanco no lo hay, y con
  luces rojas o azules hay que medir. Aun así es una estimación: el sensor tiene un ±20 %.
- **Las alertas**: la web avisa si una luz lleva 15 min encendida y no se mide luz (foco fundido,
  cable, relé) y si se mide con todas apagadas (relé pegado, luz de fuera). «Hay luz» es a partir
  de 100 lx: si en tu caja entra más con todo apagado, sube `SETOPS_ALERTA_LUZ_LUX`
  (`web/README.md`).

### Sondas de humedad del suelo (opcionales)

Para macetas y bandejas con tierra: dicen cuándo toca regar. Hasta **dos por caja**. Se enseñan en
el panel, se guardan en el histórico y avisan con el suelo seco. **Solo informan**, salvo que la
caja lleve [riego](#riego-con-una-bomba-opcional): entonces riega con una de ellas, y si falla no riega. Con el firmware 0.36.0 o posterior. No son la
sonda del sustrato, que mide temperatura.

- **Qué sonda**: **capacitiva**, de las que se venden como «Capacitive Soil Moisture Sensor» v1.2 o
  v2.0 (una lengüeta de circuito impreso negra, con tres cables: VCC, GND y AOUT). **Nunca una
  resistiva** (las de dos púas de metal al aire): pasa corriente por la tierra, el metal se corroe
  en unas semanas, deja cobre en la maceta y la lectura se va. La capacitiva no tiene metal en
  contacto con la tierra.
- **Alimentación a 3V3**, nunca a 5 V: su salida analógica entra directa en el ESP32. Con cualquiera
  de las dos versiones; si compras otra, comprueba que admite 3,3 V.
- **Cableado**: VCC a **3V3**, GND a un **GND** del ESP32 y AOUT a un pin del ADC1. Y una
  **resistencia de 1 MΩ entre la señal y GND**, junto al ESP32. Hace falta: sin ella, con el cable
  suelto, el pin queda al aire y puede marcar una humedad cualquiera; con ella se lee 0 V y la
  sonda sale en fallo. Cable corto (menos de un metro) y separado del de las cargas.
- **Qué pines**: el **GPIO 34** y el **35**, que no sirven para otra cosa. También valen el 36 y el
  39 (en muchas placas rotulados VP y VN) y, si están libres, el 32 y el 33 (de fábrica, el flotador
  y el calentador). Los demás no: son del ADC2, que no mide con la WiFi encendida.
- **Activarlas**: en la estación, «Placa y composición», «Pines de los sensores», elige el GPIO de
  cada una. La placa se reinicia. «No la lleva» la quita.
- **Calibrarlas** es obligatorio: cada sonda da su propia tensión y sin calibrar no hay porcentaje.
  En «Mantenimiento» → «Humedad del suelo», el asistente pide dos medidas: la sonda **al aire**,
  limpia y seca (0 %), y la sonda **en un vaso de agua hasta la línea marcada** (100 %). Pide la
  contraseña de actualización. **Al cambiar una sonda por otra, vuelve a calibrar.**
- **Protege la electrónica**: la parte de arriba, con los componentes y el conector, no es estanca.
  Déjala fuera de la tierra, y con niebla o riego séllala con barniz de placas, silicona neutra o
  funda termorretráctil. Los cantos de la lengüeta también absorben agua: una mano de barniz alarga
  su vida. Calibra después de sellarla.
- **Dónde clavarla**: hasta la línea, a la altura de las raíces, con la tierra bien pegada a las dos
  caras y lejos del borde. Un hueco de aire marca más seco de lo que está.
- **El porcentaje es relativo**: 0 es el aire y 100 el agua, no el agua que hay en la tierra. Una
  tierra recién regada y escurrida no llega a 100. Mira cuánto marca cuando toca regar y pon ahí la
  alerta.
- **Los fallos**: `sin_respuesta` es un cable suelto o sin alimentación; `fuera_de_rango`, la señal
  en corto con 3V3 o una lectura muy lejos de sus dos puntos (otra sonda sin calibrar, o agua en la
  electrónica). La sonda se da por caída a los 15 s, deja de dar porcentaje y la web avisa.
- **La alerta**: la web avisa («suelo seco: toca regar») si baja del 30 % durante 30 min
  (`SETOPS_ALERTA_SUELO_PCT` y `SETOPS_ALERTA_SUELO_MIN`, en `web/README.md`).

### Sondas de pH y de conductividad (opcionales)

Para cultivo en agua (hidroponía): el **pH** dice si la planta puede tomar los nutrientes y la
**conductividad** (EC), cuántas sales lleva el agua. Se enseñan en el panel, se guardan en el
histórico y avisan si salen de la franja del perfil. **Solo informan**: la caja no corrige el agua, no
hay ninguna bomba de ácido, base o abono, y si fallan no se apaga ni se bloquea nada. Una de cada por
caja; se puede poner solo una. Con el firmware 0.42.0 o posterior.

- **Qué comprar**: los circuitos **EZO-pH** y **EZO-EC** de Atlas Scientific, cada uno con su sonda; la
  de conductividad, de **K 1,0**, que cubre las soluciones de cultivo. El circuito da el valor ya
  calculado y guarda su calibración. Los módulos analógicos baratos de pH (salida Po, 5 V) **no
  valen**: el firmware no los lee.
- **Un aislador en cada una, no es opcional en la práctica.** El circuito de pH mide milésimas de
  voltio a través del agua, y el agua conduce: la corriente que se fuga de una bomba, de una
  electroválvula o de la otra sonda entra por la sonda y la lectura salta o se va varias décimas. El
  aislador separa la alimentación y los datos de cada circuito, y corta ese camino. Lo más cómodo es la
  placa portadora aislada del mismo fabricante. Para saber si te falta: mete la sonda sola en un vaso
  con la misma agua; si ahí está quieta y en el depósito no, es eso.
- **Pásalos a I²C antes de montarlos**: vienen de fábrica en modo serie (LED verde) y así la placa no los
  encuentra. Sin corriente, une el pin **TX** con el **PGND** (el de la derecha de los dos de la sonda);
  da corriente y espera a que el LED pase de verde a **azul**; quita la corriente y el puente. No cambies
  la dirección: **0x63** el de pH y **0x64** el de conductividad.
- **Cableado**: al bus I²C de los demás sensores, en paralelo: VCC a **3V3**, GND a **GND**, SDA al
  **GPIO 21** y SCL al **GPIO 22** (o los del bus de esa caja). Con aislador, esos cuatro cables van a
  su lado del ESP32; comprueba en su hoja que admite 3,3 V. El circuito, el conector BNC y el
  aislador, **secos y por encima del agua**, en la caja de la electrónica: una gota en el BNC basta
  para falsear el pH. Los cables, con una curva hacia abajo antes de entrar, para que el agua no los siga.
- **No hay que activarlas**: la placa las busca al arrancar y cada minuto, y salen en «Ahora». Si quitas
  una para siempre, reinicia la placa; hasta entonces la da por caída y avisa.
- **La temperatura cambia la lectura**, sobre todo la de conductividad (cerca de un 2 % por grado). Con
  la [DS18B20](#sonda-de-temperatura-del-sustrato-opcional) dentro del depósito y «Dónde está la sonda»
  en el agua, la placa le pasa la temperatura al circuito antes de cada medida. Sin ella se cuenta con
  25 °C, y el panel lo dice.
- **Dónde ponerlas**: con la punta siempre cubierta, en agua que se mueva un poco, lejos del chorro de
  burbujas y separadas entre sí. La de pH, con la punta hacia abajo.
- **Calibrarlas** es obligatorio al estrenarlas y después cada par de meses. En «Mantenimiento» → «pH y
  conductividad del agua», el asistente lleva paso a paso y pide la contraseña de actualización:
  - **pH**: primero la solución de **7**, que borra lo anterior, y luego la de **4**. La de **10**, solo si
    tu agua pasa de 7.
  - **Conductividad**: primero **seca y al aire**, y luego en el patrón de **1413 µS/cm**.
  - Aclara la sonda con agua destilada entre una y otra, espera a que la lectura no cambie, y tira la
    solución usada: no la devuelvas a la botella. Con las soluciones cerca de 25 °C.
  - El fabricante habla de recalibrar más o menos una vez al año; los **60 días** del recordatorio de la
    web son un criterio nuestro, más prudente, y se cambian con `SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS`.
- **Cuidado y almacenamiento**: la ampolla de la sonda de **pH** no puede secarse. Fuera del agua se guarda
  con su capuchón lleno de **solución de almacenamiento (KCl 3 M)**, nunca en agua destilada, que la
  estropea. No frotes la ampolla: aclárala y sécala a toques. Es una pieza de desgaste, así que cuenta con cambiarla. La de
  **conductividad** se aclara y se guarda **seca**. Si se cubren de algas o de costra, límpialas y vuelve
  a calibrar.
- **Las alertas**: la web avisa si el pH o la conductividad llevan 30 min fuera de la franja del perfil
  en uso (`SETOPS_ALERTA_AGUA_MIN`) y si una sonda está sin calibrar. Un perfil sin franja no avisa.

### Cámara (opcional)

Para ver la caja desde la web y hacer timelapses. **No se conecta al ESP32**, que no puede con una cámara
USB: va en un equipo Linux de la red (mini PC, Raspberry Pi, el propio servidor) y la web le pide las fotos
por HTTP. Si se cae, la caja sigue igual.

- **Qué comprar**: una cámara USB (UVC) que dé **MJPEG** a la resolución que se quiera. Probada: una UGREEN
  4K, a 3840 × 2160.
- **Dónde**: fija y fuera de la niebla, detrás de la pared transparente o delante de la tapa. El cable USB,
  corto o con un alargador activo.
- **El servidor**: `instalacion/camara/` lleva un `docker-compose.yml` con µStreamer, que pasa el JPEG de la
  cámara sin recodificar. Copia `.env.ejemplo` a `.env`, pon `CAMARA_DISPOSITIVO` (la ruta de
  `/dev/v4l/by-id/`, que no cambia al reiniciar), `CAMARA_RESOLUCION` y `CAMARA_ESCUCHA` (la IP del equipo en
  la red; de fábrica solo escucha en la propia máquina), y `docker compose up -d --build`. La foto queda en
  `http://<equipo>:8095/snapshot`.
- **En la web**: Configuración › Cámara de la estación. Ahí se programan también las fotos automáticas y, si se quiere, la luz de la caja que se enciende para hacerlas.
- **Sin contraseña**: quien llegue a ese puerto ve la cámara. Solo en la LAN o en una VPN, nunca a internet.
- **Otras**: vale cualquier dirección HTTP que devuelva una foto (cámara IP, ESP32-CAM, go2rtc para RTSP).

Paso a paso, en la guía de construcción de la web (`/referencia/construir#camara-opcional`).


### Los sensores no aparecen

Si en el panel salen los dos sensores como «no responde» (`sin_respuesta` en 0x44 y en
0x62), casi nunca están rotos los dos: es el cableado. Desde el firmware 0.10.0 la
estación mide las dos líneas del bus y lo dice en el mismo panel, medio minuto después,
con un aviso «Bus I²C» delante de los otros dos (códigos y detalle en `docs/api.md`,
«Diagnóstico del bus I²C»). Al corregir el cable el aviso se va solo, sin reiniciar. La
ficha de la placa en la web (`/placas/<id>#sensores`) dice qué direcciones I²C contestan,
y su esquema (`/placas/<id>#esquema`) en qué pines va cada cable de esa caja.

| El aviso dice | Qué pasa | Qué revisar |
|---|---|---|
| «El SCL (GPIO22) no tiene nada conectado» (o el SDA, GPIO21) | Esa línea no llega a ningún sensor | Ese cable: suelto, roto o pinchado en el pin de al lado |
| «Ni el SDA ni el SCL tienen nada conectado» | No hay ningún sensor al otro lado | Los cuatro cables, y sobre todo el **GND**: con la masa en un pin que no es GND tampoco hay bus |
| «… está sujeto a masa» | La línea está a 0 V | Un corto con GND, o un sensor al que no le llega **3V3**: sin alimentar, sus resistencias tiran de SDA y SCL hacia abajo |
| Solo los dos «no responde», sin aviso del bus | Las líneas están bien | La dirección (0x44 y 0x62), el sensor en sí o un cable demasiado largo |

Tres errores de cableado en la placa de 38 pines, los tres vistos al montar la primera
caja:

- **El GND, en un pin GND de verdad.** La placa tiene tres: uno en la esquina, junto al
  GPIO23; otro entre el GPIO21 y el GPIO19; y otro entre el GPIO12 y el GPIO13. Usa uno
  de esos. Hay clones cuya serigrafía pone «GND» en el pin que está junto al `5V`, que en
  la placa original es `CMD` (uno de los de la flash, abajo): no lo uses. Si dudas, mide
  continuidad con el multímetro entre el pin y la carcasa metálica del conector USB.
- **Nada en `CMD`, `CLK`, `SD0`, `SD1`, `SD2` ni `SD3` (GPIO 6 a 11).** Son los seis
  pines del extremo de la placa donde está el USB, tres a cada lado, y van a la memoria
  flash de la que arranca el ESP32. Con cualquier cosa conectada ahí la placa no lee su
  propio programa y se queda en bucle de arranque: por el puerto serie repite
  `csum err` y `ets_main.c` sin llegar nunca a `[setops] Firmware`. No se ha roto nada:
  quita el cable y vuelve a arrancar.
- **`TX0` y `RX0` están entre el 22 y el 21.** En la tira, de la esquina hacia el USB,
  el orden es `GND`, `23`, `22`, `TX0`, `RX0`, `21`: el SCL y el SDA no son vecinos, y
  contar «el pin de al lado» lleva el SDA a `TX0` o a `RX0`, que son el puerto serie del
  USB. Lee la serigrafía de cada pin antes de pinchar.

Para comprobarlo sin la web: `curl http://<ip>/api/estado` y mira `fallos`, o el puerto
serie, donde sale la misma frase tras `[sensores] bus I2C:`. La medida reconoce
resistencias de subida de los valores habituales (de 2,2 a 10 kΩ); con unas mucho más
débiles una línea sana podría salir como «sin resistencia de subida».

### Presupuesto de corriente

Valores típicos por caja, **a medir** con las piezas compradas:

| Carga | Corriente (5 V) | Notas |
|---|---|---|
| Atomizador A | ≈ 0,3–0,5 A | con su placa de excitación |
| Atomizador B | ≈ 0,3–0,5 A | |
| Ventilador de 50 mm | ≈ 0,1–0,2 A | |
| Calentador (2 almohadillas) | ≈ 1–2 A | sin medir; en paralelo, se suman |
| **Total de las cargas** | **≈ 3 A** | fuente de las cargas: ≥ 3 A, mejor 4 A |
| ESP32 y sensores | picos de ≈ 0,5 A | por su USB; si va por `VIN`, el total sube a ≈ 3,5 A |

Con todo encendido a la vez el total queda cerca de 3 A (3,5 A con el ESP32 en la misma
fuente), dentro de lo que da una fuente de 4 A y por debajo del fusible.

Cómo medir el consumo:

- **Con un medidor USB** entre la fuente y cada carga: da la corriente directamente.
- **Por la resistencia**, para el calentador: con la carga desconectada, mide con el
  multímetro la resistencia R de cada almohadilla entre sus dos cables; la corriente es
  I = 5 V / R (por ejemplo, 5 Ω son 1 A). Dos almohadillas en paralelo suman sus
  corrientes.

### Lista de la compra por caja

La lista de materiales de una caja con otras piezas (relés en vez de MOSFET, más
atomizadores, luz, bomba…) la genera la web en el configurador `/referencia/cableado`. La de abajo es la
de la caja base.


Lo que añade esta sección, además de las piezas de la lista de materiales:

| Pieza | Cantidad por caja |
|---|---|
| MOSFET de nivel lógico (AO3400, D4184) o módulo equivalente | 4 |
| Resistencia de 100–220 Ω (si el módulo no la trae) | 4 |
| Resistencia de 10 kΩ (si el módulo no la trae) | 4 |
| Diodo Schottky 1N5819 (un 1N4007 solo vale con el ventilador al 100 %) | 1 |
| Fusible de 4 A con portafusibles, o polifusible | 1 |
| Condensador electrolítico de 1000 µF, 10 V o más | 1 |
| Conector USB-A hembra con bornera | 4 |
| Bornas de tornillo para +5 V y GND | 2–3 |
| Fuente de 5 V para las cargas, ≥ 3 A (mejor 4 A) | 1 |
| Cargador USB para el ESP32 | 1 |
| Interruptor de flotador con dos cables (opcional, sensor de nivel del depósito) | 1 |
| Sonda DS18B20 sumergible con cable (opcional, temperatura del sustrato) | 1 |
| Resistencia de 4,7 kΩ (con la sonda DS18B20, si su módulo no la trae) | 1 |
| Módulo BH1750 (opcional, sensor de luz) | 1 |
| Sonda capacitiva de humedad del suelo v1.2 o v2.0 (opcional) | hasta 2 |
| Resistencia de 1 MΩ (una por sonda de humedad del suelo) | hasta 2 |
| Circuito EZO-pH con su sonda de pH de conector BNC (opcional, cultivo en agua) | 1 |
| Circuito EZO-EC con su sonda de conductividad K 1,0 (opcional, cultivo en agua) | 1 |
| Placa portadora con aislamiento para circuitos EZO (una por circuito) | hasta 2 |
| Soluciones de pH 7 y pH 4 (y 10, opcional), y patrón de 1413 µS/cm | 1 de cada |
| Solución de almacenamiento para la sonda de pH (KCl 3 M) | 1 |
| Bomba de riego de 5 V con su tubo, diodo 1N5819 y MOSFET o relé (opcional) | 1 |
| Válvula antirretorno del diámetro del tubo (con la bomba de riego) | 1 |
| Bandeja en la que quepa una dosis entera (con la bomba de riego) | 1 |
| Interruptor de flotador para la bandeja (opcional, muy recomendado con la bomba de riego) | 1 |
| Deshumidificador con interruptor mecánico, con su propia alimentación (opcional) | 1 |
| Enchufe con relé, de entrada aislada a 3,3 V (con el deshumidificador de red) | 1 |
| Aparato de frío que arranque solo, con su propia alimentación (opcional) | 1 |
| Contactor o enchufe con relé **para motores**, de entrada aislada a 3,3 V (con un compresor) | 1 |
| Electroválvula para CO₂ de 12 V, normalmente cerrada, con su fuente (opcional; solo plantas) | 1 |
| Botella de CO₂ con regulador, manómetros y válvula de aguja (con la electroválvula) | 1 |
| Válvula antirretorno y tubo para CO₂ (con la electroválvula) | 1 |
| Detector de CO₂ de ambiente con alarma (con la electroválvula, muy recomendado) | 1 |

## Asignación de pines (la de fábrica; se cambia en la placa sin recompilar)

Desde el firmware 0.21.0 estos son los pines **de fábrica**: el de cada salida, del
flotador, de la sonda y del bus I²C se cambia en la subsección «Composición» de la estación
(o con `PUT /api/composicion`) y se guarda en la placa. Valen para salida los GPIO 4, 13,
14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32 y 33; nunca 0, 1, 2, 3, 5, 6–11, 12 y 15
(arranque, puerto serie, LED y memoria flash), y 34–39 solo son de entrada: valen únicamente para las sondas de humedad del suelo. El 14 emite una
señal al arrancar: mejor no poner en él algo que caliente o moje. Cambiar un pin reinicia
la placa; volver después a un firmware anterior al 0.21.0 devuelve los pines de fábrica, y
lo conectado en otros quedaría sin control.

**Piezas que la caja no lleva.** Desde el firmware 0.31.0 (capacidad `piezas_ausentes`) cada
atomizador, el ventilador, el calentador y el SCD40 se pueden declarar no instalados en
«Placa y composición» (o con `PUT /api/composicion`): un propagador de esquejes o una bandeja
de brotes puede no tener niebla ni sensor de CO₂. Una salida no instalada no se conmuta nunca,
no da fallo y **su GPIO queda libre** para otra; el pin ni siquiera se configura al arrancar.
Sin SCD40 no hay control por CO₂ y la renovación periódica sigue si hay ventilador; los dos
pines del bus I²C se reservan siempre, porque el SHT45 es obligatorio. Desconecta lo que
declares ausente antes de dar su pin a otra cosa: lo que siga cableado ahí se movería con la
salida nueva. Antes de volver a un firmware anterior al 0.31.0 lee «Piezas que la caja no
lleva» en [api.md](api.md): ese firmware las da por montadas y vuelve a mover sus pines.
De fábrica la consigna de humedad es del 90 % (para setas): con los atomizadores declarados
ausentes la caja no nebuliza nunca, y con ellos montados se puede bajar hasta el 30 % o apagar
ese lazo desde las consignas ([api.md](api.md), «Lazos que se pueden apagar»; firmware 0.32.0).

| Señal | GPIO |
|---|---|
| I²C SDA | 21 |
| I²C SCL | 22 |
| Atomizador A | 25 |
| Atomizador B | 26 |
| Ventilador | 27 |
| Calentador | 33 |
| Botón del atomizador A (solo con `ATOMIZADOR_POR_PULSO`) | 18 |
| Botón del atomizador B (solo con `ATOMIZADOR_POR_PULSO`) | 19 |
| Sensor de nivel del depósito (opcional, entrada; solo con el ajuste `deposito_sensor`) | 32 |
| Sonda de temperatura del sustrato (opcional, bus de un hilo con 4,7 kΩ a 3,3 V; solo con el ajuste `sonda_sustrato`) | 4 |
| Sondas de humedad del suelo (opcionales, entrada analógica; de fábrica, ninguna) | 34 y 35 recomendados; también 36, 39, 32 y 33 |
| Relé del deshumidificador (opcional; de fábrica, ninguno) | cualquiera libre de los que valen para salida: 13, 16, 17, 18, 19 o 23 |
| Relé o contactor del aparato de frío (opcional; de fábrica, ninguno) | cualquiera libre de los que valen para salida: 13, 16, 17, 18, 19 o 23 |
| Relé o MOSFET de la electroválvula de CO₂ (opcional; de fábrica, ninguno) | cualquiera libre de los que valen para salida: 13, 16, 17, 18, 19 o 23 |
| Bomba de riego y flotador de su bandeja (opcionales; de fábrica, ninguno) | cualquiera libre de los que valen para salida: 13, 16, 17, 18, 19 o 23 |
| Botón BOOT de la placa (abre el portal de configuración) | 0 |
| Sin usar, pero no libres: puerto serie del USB (1 y 3), LED de la placa (2) y memoria flash (6 a 11) | 1, 2, 3, 6–11 |

La placa cuenta ella misma esta asignación en `GET /api/placa`
([api.md](api.md)): los pines del bus, de cada sensor y de cada salida, y en
`pines_reservados` el botón BOOT y los de la última fila, que no se pueden ofrecer para
otra cosa.

Las salidas de los actuadores son activas a nivel alto (puerta de un MOSFET de canal N)
y el firmware las pone a nivel bajo nada más arrancar. Mientras el ESP32 se reinicia los
pines quedan al aire: cada puerta necesita una resistencia a masa (10 kΩ; muchos módulos
ya la traen) para que la carga siga apagada (cableado completo en «Etapa de potencia y
alimentación»).

**Potencia del ventilador.** La salida del ventilador (GPIO 27) es un PWM de 25 kHz y 10
bits (periférico LEDC; `VENTILADOR_PWM_HZ` y `VENTILADOR_PWM_BITS` en
`firmware/include/config.h`), por encima de lo que se oye. A qué potencia gira lo dice el
ajuste `ventilador_potencia_pct` de la instalación (de 30 a 100 % en pasos de 5; en el
panel, «Potencia del ventilador»). Los ventiladores añadidos tienen cada uno la suya, en «Luz,
aire y bomba» de «Configuración» (firmware 0.34.0). De fábrica va al 100 %, que no conmuta: la salida
queda fija a nivel alto, como una digital. Al encender va siempre medio segundo al 100 %
para arrancar el motor y después baja a la potencia del ajuste. Qué mirar en el montaje:

- El ventilador USB de dos hilos se regula troceando su alimentación, y no todos lo
  llevan bien: por debajo de cierta potencia puede no girar, girar a tirones o zumbar.
  **Falta comprobar con el ventilador real a qué potencia mínima arranca y si hace
  ruido**; se prueba cambiando el ajuste y lanzando la prueba de salidas, que gira a esa
  potencia.
- El módulo MOSFET tiene que seguir los 25 kHz. Los que llevan **optoacoplador** en la
  entrada (un PC817 o similar) no pasan de unos pocos kHz: con ellos deja el ajuste al
  100 %. Un MOSFET directo con su resistencia de puerta de 100–220 Ω va de sobra.
- El diodo en antiparalelo, Schottky (ver «Protecciones»).
- Con el ventilador en un relé (de cualquier polaridad, también el KY-019), un SSR o «sin
  declarar» no hay PWM: la potencia se guarda, pero gira siempre al 100 % y así lo dice
  `/api/estado`. **Un relé nunca se regula por PWM.**

**Relés en vez de MOSFET, y su polaridad.** Cómo se activa cada salida es un ajuste de
la instalación guardado en la placa, `salidas_activas_bajo` (firmware 0.16.0, capacidad
`polaridad`), no algo que se decida al compilar:

- **Lo normal, sin tocar nada**: un MOSFET y la mayoría de los módulos de relé se activan
  con la entrada a **nivel alto**. Es el valor de fábrica (ninguna salida marcada). Los
  relés de las dos cajas de este proyecto (KY-019) son así. La polaridad no dice si hay un
  relé o un MOSFET: eso es el conmutador («Qué conmuta cada salida», arriba).
- **Relés activos a nivel bajo**: muchos módulos de un canal cierran con la entrada a
  masa y no traen puente H/L para cambiarlo. Con ellos se marca esa salida como activa a
  nivel bajo, y la carga va al borne **NO** (normalmente abierto), entre COM y NO.

No uses el borne NC para corregir la polaridad: mientras la placa arranca, se reinicia,
se cuelga o se queda sin alimentación, la entrada del módulo queda al aire, el relé
vuelve al reposo y una carga en NC quedaría encendida sin control. Con un calentador eso
es peligroso. El relé se alimenta del 5V de la placa (la bobina gasta 60–80 mA, más de lo
que da un GPIO), pero la carga, del 5V de su propia fuente con la masa común.

Dónde se cambia:

- En la web, panel de la estación → «Ajustes de la instalación» → **«Polaridad de las
  salidas»**: una casilla por salida, la casilla de confirmación y la contraseña de
  actualización.
- En el portal de configuración (botón **BOOT** 3 s), «Salidas que se activan a nivel
  bajo». Si la estación ya tiene contraseña de actualización, pide la actual.
- Con `PUT /api/ajustes` ([api.md](api.md), «Polaridad de las salidas»).

En los tres casos la estación **se reinicia** para aplicarla: apaga todo, reinicia y
arranca con la polaridad nueva puesta en los pines antes que cualquier otra cosa. Cámbiala
con el calentador y los atomizadores **desconectados**: si lo marcado no coincide con lo
montado, esa salida queda encendida cuando el control la quiere apagada, y el tiempo
máximo no la corta porque el firmware la da por apagada. Después comprueba cada salida
con la prueba de salidas (abajo) antes de conectar lo que calienta o moja.

La polaridad vive en la memoria de la placa (NVS) y **no depende del binario**: una
actualización por WiFi o por USB la conserva, sea cual sea el entorno con el que se
compiló. El entorno `esp32dev-reles` (`pio run -e esp32dev-reles -t upload`) se mantiene,
pero ya solo cambia el **valor de fábrica** (ventilador y calentador activos a nivel
bajo), que cuenta únicamente la primera vez que la placa arranca con un firmware que
guarda la polaridad; para otras salidas, añade su `-DSETOPS_<SALIDA>_ACTIVO_BAJO=1` a ese
entorno. Sirve para dos cosas:

- Flashear por USB una placa nueva que lleva relés activos a nivel bajo sin tener que
  pasar por el portal (una placa que ya arrancó alguna vez con 0.16.0 o posterior no
  cambia de polaridad por flashearlo: se cambia con el ajuste, o borrando la flash).
- **Actualizar una placa que ya llevaba `esp32dev-reles` con un firmware anterior al
  0.16.0**: su primera actualización tiene que ser con el binario de `esp32dev-reles`
  (`tools/ota.sh` con ese entorno, o por USB). Ese arranque guarda la polaridad y desde
  entonces vale el binario normal, también el de las versiones publicadas. Con el binario
  normal en ese primer salto, la placa guardaría «todas a nivel alto» y las cargas en
  relés activos a nivel bajo quedarían encendidas: si ha pasado, corrígelo en el portal
  con las cargas desconectadas. Hoy no hay ninguna placa de este proyecto en ese caso.

Con el ventilador activo a nivel bajo no hay PWM (un relé no conmuta a 25 kHz): gira
siempre al 100 %.

Los pines están en
`firmware/include/config.h`: si cambias uno, cambia los dos sitios (y los datos de los
esquemas, abajo).

### Comprobar cada salida recién cableada

Con la placa flasheada y en la WiFi no hace falta ningún programa de prueba: el panel de
la estación en la web lo hace: en «Placa y composición», toca el nombre de la salida en la
tabla «Salidas» y, en su menú, **«Encender 5 s»** o **«Parpadear 3 veces»** (`POST /api/prueba`
de [api.md](api.md)); se apaga sola. No necesita los sensores, así que vale antes de conectarlos.

1. La estación tiene que tener **contraseña de actualización** (portal de configuración,
   botón BOOT 3 s): la prueba la pide en cada envío. Sin ella responde que no se puede.
2. Conecta **una carga cada vez**, con la caja a la vista. Los atomizadores, con agua: en
   seco el disco se estropea, aunque sean 5 s. El calentador, sin nada encima.
3. En la tabla de la sección, mira el **pin** de esa salida, a qué nivel **se activa** y
   el **nivel ahora** (el pin de cada salida y por dónde va su cable están también en la
   ficha de la placa: `/placas/<id>#salidas` y su esquema, `/placas/<id>#esquema`). Con un polímetro entre ese GPIO y masa tienes que leer lo mismo
   (alto ≈ 3,3 V, bajo ≈ 0 V) antes de pulsar nada.
4. Pulsa **«Parpadear 3 veces»** y mira el LED del módulo (relé o MOSFET) y la carga.
   «Encender 5 s» da tiempo a medir la tensión en la carga.

| Lo que ves | Qué revisar |
|---|---|
| El LED del módulo cambia y la carga también | Esa salida está bien |
| El LED no cambia | El módulo no recibe la señal o le falta alimentación: el cable del GPIO a la entrada (IN o puerta), la masa común y la tensión del módulo. Un relé de 5 V alimentado a 3,3 V puede no llegar a conmutar, y uno alimentado a 5 V puede no ver como «alto» los 3,3 V del ESP32 |
| El LED cambia pero la carga no | El lado de potencia: con relé, la carga entre **COM y NO** (no en NC) y su alimentación; con MOSFET, la carga entre +5 V y el drenador |
| Va al revés: encendida en reposo y se apaga en la prueba | La polaridad no coincide con el módulo: desconecta la carga y cambia esa salida en «Polaridad de las salidas» (ajustes de la instalación o portal) en vez de pasar la carga a NC |
| La web dice que no se puede | La salida está en pausa de seguridad, la caja en pausa de mantenimiento (o fuera de servicio con un firmware anterior al 0.17.0), hay otra prueba en marcha o hace menos de 1 min de la anterior de esa salida |

La prueba dura como mucho 5 s (10 s el ventilador) y cuenta para el tiempo máximo del
actuador, así que no sirve para dejar nada encendido. Queda apuntada en los eventos de
la estación.

### Esquemas de conexión

> **Propuesta a confirmar**, igual que la tabla de pines: contrasta el esquema con la
> placa de expansión y los módulos reales antes de cablear.

![Esquema de conexión de la caja base, sin calentador](esquemas/base.svg)

Es un esquema de **conexión**, no de posición: cada borne del ESP32 va por su GPIO;
confirma la posición con la serigrafía de tu placa. Dos cables solo están unidos donde
hay un punto, y cada uno lleva un código que lo identifica en la tabla de conexiones.

- **Las cajas de este proyecto**, con relés KY-019 en las cuatro salidas y calentador:
  [esquemas/con-reles-ky019.svg](esquemas/con-reles-ky019.svg).
- Caja con calentador: [esquemas/con-calentador.svg](esquemas/con-calentador.svg).
- Placas de atomizador que piden pulsar su botón (`ATOMIZADOR_POR_PULSO`, GPIO 18 y 19):
  [esquemas/atomizador-por-pulso.svg](esquemas/atomizador-por-pulso.svg).
- Depósito con sensor de nivel (interruptor de flotador en el GPIO 32):
  [esquemas/sensor-deposito.svg](esquemas/sensor-deposito.svg).
- Sonda de temperatura del sustrato (DS18B20 en el GPIO 4, con su resistencia de 4,7 kΩ):
  [esquemas/sonda-sustrato.svg](esquemas/sonda-sustrato.svg).
- Cajas de plantas («Variantes de caja», arriba): [propagador](esquemas/propagador.svg),
  [bandejas de microgreens](esquemas/microgreens.svg) y
  [armario de plantas](esquemas/armario-plantas.svg).
- Tabla de conexiones de todas las variantes (de, a, cable y nota):
  [esquemas/conexiones.md](esquemas/conexiones.md).

Esos esquemas son la referencia genérica, por variantes. Para **otra combinación de
piezas**, la web tiene un **configurador** en `/referencia/cableado`: se elige por salida la carga, qué
la conmuta (MOSFET, KY-019, relé activo a nivel bajo, SSR) y el pin, se añaden salidas
(un tercer atomizador, una luz, un ventilador interior, una bomba) y sensores, y da la
**lista de materiales**, el presupuesto de corriente con la fuente y el fusible
recomendados, el esquema, la tabla de cables y los **pasos de montaje**, para imprimir. El
de una estación que ya existe está en su subsección «Composición» → «Armado»
(`/estaciones/<id>/composicion/armado`).

El de **cada caja tal como está
montada** lo dibuja la web en la ficha de su placa (**Placas** → la estación → «Esquema de
conexión»: `/placas/<id>#esquema`, y el SVG suelto en `/placas/<id>/esquema.svg`), con el mismo generador y a partir de lo que la placa dice de sí misma: solo
las salidas y los sensores que tiene, cada salida en su pin y con lo que la conmuta según
su composición (un MOSFET, un módulo de relé con la carga entre COM y NO y alimentado del
5V de la placa, o un SSR; una salida «sin declarar» se dibuja como antes: relé si es activa a
nivel bajo, MOSFET si no, y lo avisa). Encima enseña qué responde y qué está
encendido, avisa si lo configurado y lo detectado no cuadran, y se puede descargar o
imprimir para tenerlo junto a la caja.

Los archivos de `docs/esquemas/` son **generados**: no los edites a mano. Salen de
`web/src/lib/cableado/datos.ts` (componentes, bornes, conexiones y los números de GPIO) y
se regeneran con

```sh
cd web && npm run esquemas
```

Un test de la web (`tests/cableado.test.ts`) falla si lo versionado no coincide con lo que
produce el generador, o si un GPIO de esos datos deja de coincidir con
`firmware/include/config.h`. La web muestra los mismos esquemas, con los pines por defecto,
en su página «Cableado» (`/referencia/cableado`), que enlaza a la ficha de cada estación dada de alta.
