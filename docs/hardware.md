# Hardware

## Lista de materiales (para dos cajas)

| Pieza | Cantidad | Uso | Por caja |
|---|---|---|---|
| Caja de almacenaje 25,5 × 41,5 × 35 cm, 25 L | 2 | Cámara de fructificación | 1 |
| ESP32 DevKit de 38 pines (CP2102) + placa de expansión | 2 | Controlador | 1 |
| SHT45 (temperatura y humedad, I²C 0x44) | 2 | Humedad de referencia | 1 |
| SCD40 (CO₂ + T/HR, I²C 0x62) | 2 | CO₂ | 1 |
| Atomizador ultrasónico de 20 mm | 4 | Humidificación | 2 |
| Ventilador USB sin escobillas de 50 mm, 5 V | 2 | Extracción / renovación | 1 |
| Calentador de tela USB de 5 V | 1 | Calefacción | **solo una caja** |
| Filtro HEPA | 3 | Filtrar el aire que entra | 1 (+1 repuesto) |
| Tubo de PVC de 10/13 mm, 5 m | 1 | Entrada y salida de aire | — |

El SHT45 y el SCD40 comparten el bus I²C (direcciones distintas). El SCD40 mide mal la
humedad por encima del ~90 %: la HR de control sale del SHT45, y la del SCD40 solo sirve
de contraste.

## Altitud y calibración del CO₂

El SCD40 necesita dos cosas de quien lo instala; las dos se hacen por la API
([api.md](api.md)), sin abrir la caja ni reflashear, o desde el panel de la estación en
la web, sección «Ajustes de la instalación».

**Altitud.** El sensor mide el CO₂ por presión parcial: sin saber a qué altitud está,
da de menos (del orden de un 1 % menos por cada 100 m). Pon `altitud_m` en
`PUT /api/ajustes` al instalar la caja y cada vez que cambie de sitio. El firmware se la
envía al sensor en cada arranque de la medida; `sensores.scd40.configurado` en
`/api/estado` dice si la aceptó.

**Autocalibración (`co2_autocalibracion`).** De fábrica el SCD40 trae la autocalibración
**activa**: da por hecho que al menos una vez por semana respira aire libre de 400 ppm y
toma como 400 la lectura más baja que ve. Dentro de una cámara de fructificación eso no
pasa nunca (el micelio mantiene el CO₂ alto), así que el sensor iría bajando sus
lecturas semana a semana y el ventilador extraería cada vez menos. Por eso setops la
**apaga** de fábrica. Actívala solo si la caja se abre y ventila a fondo, varios minutos,
al menos una vez por semana.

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
      MOSFET de canal N de nivel lógico (módulos con AO3400 o IRLZ44N, o un módulo de
      4 canales tipo «MOSFET trigger switch»), unos 4 por caja: atomizadores, ventilador
      y calentador.
- [ ] **Placa de los atomizadores**: los discos de 20 mm necesitan su placa de
      excitación (a ~108 kHz). Comprobar si viene incluida y si arranca **encendida** al
      recibir alimentación o pide pulsar un botón. Si pide botón, el firmware lo
      simula (`ATOMIZADOR_POR_PULSO` en `firmware/include/config.h`): sigue cortando la
      alimentación para apagar y, medio segundo después de darla, cierra 200 ms un
      contacto en paralelo con el botón (transistor u optoacoplador en un segundo GPIO
      por atomizador). Así el estado real siempre se conoce. Solo vale si la placa
      arranca apagada y un pulso la deja nebulizando de forma continua.
- [ ] **Fuente de 5 V** de al menos 4 A por caja (dos atomizadores, ventilador,
      calentador y ESP32), con masa común con el ESP32.
- [ ] **Calentador**: solo hay uno. Medir su consumo (los de tela USB suelen tirar de
      1,5–2 A) y decidir qué caja lo lleva.
- [ ] **Depósito de agua** para los atomizadores (bandeja con flotador o recipiente
      dentro de la caja).
- [ ] **Condensación**: el SHT45 cerca del 100 % se satura. Colocarlo lejos de la niebla
      y protegido; el firmware puede usar su calentador interno para recuperarlo.

## Asignación de pines (propuesta, a confirmar con la placa de expansión)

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
| Botón BOOT de la placa (abre el portal de configuración) | 0 |

Las salidas de los actuadores son activas a nivel alto (puerta de un MOSFET de canal N)
y el firmware las pone a nivel bajo nada más arrancar. Mientras el ESP32 se reinicia los
pines quedan al aire: cada puerta necesita una resistencia a masa (10 kΩ; muchos módulos
ya la traen) para que la carga siga apagada. El ventilador se conmuta todo o nada, sin
PWM. Los pines están en
`firmware/include/config.h`: si cambias uno, cambia los dos sitios.
