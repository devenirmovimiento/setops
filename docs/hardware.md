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
