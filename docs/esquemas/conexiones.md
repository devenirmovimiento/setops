# Conexiones de una caja

<!-- Archivo generado: no lo edites a mano. La fuente es web/src/lib/cableado/datos.ts
     y se regenera con `npm run esquemas` desde web/. -->

> **Propuesta a confirmar con la placa de expansión y los módulos reales antes de cablear: es el cableado propuesto, no uno probado.** El detalle de la etapa de potencia está en
> [hardware.md](../hardware.md), «Etapa de potencia y alimentación».

Archivo **generado** desde `web/src/lib/cableado/datos.ts`. Para cambiarlo, edita esos datos
y ejecuta `npm run esquemas` en `web/`: un test falla si lo versionado no coincide.

Son esquemas de conexión, no de posición: cada borne del ESP32 va por su GPIO; confirma la
posición con la serigrafía de tu placa. El código de la columna «Cable» es el que lleva
cada cable en el esquema.

## Base

Dos sensores, dos atomizadores y el ventilador. La caja no lleva calentador.

![Esquema de conexión: caja base, sin calentador](base.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 25 | MOSFET atomizador A · G | G-A (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador A · D | Placa atomizador A · − | D-A (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador A · S | Borna GND | S-A (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador A · +5 V | 5V-A (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador A · disco | Disco A · 1 | DA-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador A · disco | Disco A · 2 | DA-2 (gris) |  |
| ESP32 DevKit · GPIO 26 | MOSFET atomizador B · G | G-B (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador B · D | Placa atomizador B · − | D-B (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador B · S | Borna GND | S-B (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador B · +5 V | 5V-B (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador B · disco | Disco B · 1 | DB-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador B · disco | Disco B · 2 | DB-2 (gris) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Con calentador

La caja base más el calentador de dos almohadillas, con su MOSFET en el GPIO 33.

![Esquema de conexión: caja con calentador](con-calentador.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 25 | MOSFET atomizador A · G | G-A (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador A · D | Placa atomizador A · − | D-A (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador A · S | Borna GND | S-A (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador A · +5 V | 5V-A (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador A · disco | Disco A · 1 | DA-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador A · disco | Disco A · 2 | DA-2 (gris) |  |
| ESP32 DevKit · GPIO 26 | MOSFET atomizador B · G | G-B (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador B · D | Placa atomizador B · − | D-B (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador B · S | Borna GND | S-B (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador B · +5 V | 5V-B (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador B · disco | Disco B · 1 | DB-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador B · disco | Disco B · 2 | DB-2 (gris) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| ESP32 DevKit · GPIO 33 | MOSFET calentador · G | G-C (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET calentador · D | Calentador · − | D-C (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET calentador · S | Borna GND | S-C (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Calentador · + | 5V-C (rojo) | Sin el mando de niveles, si lo trae. Es la carga que más consume: cable grueso y corto. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Atomizador por pulso

La caja base más un contacto en paralelo con el botón de cada placa de atomizador (GPIO 18 y 19), para las placas que no nebulizan al recibir alimentación (ATOMIZADOR_POR_PULSO en config.h). Si la caja lleva calentador, se añade igual que en la variante «con calentador».

![Esquema de conexión: placas de atomizador que piden pulsar su botón](atomizador-por-pulso.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 18 | Contacto del botón A · entrada | P-A (verde) | Nivel alto = botón pulsado. Con la resistencia en serie que pida el optoacoplador o el transistor. |
| Contacto del botón A · GND | Borna GND | GND-PA (negro) |  |
| ESP32 DevKit · GPIO 25 | MOSFET atomizador A · G | G-A (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador A · D | Placa atomizador A · − | D-A (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador A · S | Borna GND | S-A (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador A · +5 V | 5V-A (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador A · disco | Disco A · 1 | DA-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador A · disco | Disco A · 2 | DA-2 (gris) |  |
| Contacto del botón A · contacto | Placa atomizador A · botón | BA-1 (marrón) | En paralelo con el botón de la placa: el firmware lo cierra 200 ms, medio segundo después de alimentarla. |
| Contacto del botón A · contacto | Placa atomizador A · botón | BA-2 (marrón) |  |
| ESP32 DevKit · GPIO 19 | Contacto del botón B · entrada | P-B (verde) | Nivel alto = botón pulsado. Con la resistencia en serie que pida el optoacoplador o el transistor. |
| Contacto del botón B · GND | Borna GND | GND-PB (negro) |  |
| ESP32 DevKit · GPIO 26 | MOSFET atomizador B · G | G-B (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador B · D | Placa atomizador B · − | D-B (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador B · S | Borna GND | S-B (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador B · +5 V | 5V-B (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador B · disco | Disco B · 1 | DB-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador B · disco | Disco B · 2 | DB-2 (gris) |  |
| Contacto del botón B · contacto | Placa atomizador B · botón | BB-1 (marrón) | En paralelo con el botón de la placa: el firmware lo cierra 200 ms, medio segundo después de alimentarla. |
| Contacto del botón B · contacto | Placa atomizador B · botón | BB-2 (marrón) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Con sensor de nivel

La caja base más un interruptor de flotador en el depósito, entre el GPIO 32 y masa, que cierra cuando hay agua: sin agua los atomizadores se apagan (ajuste «deposito_sensor»). Es opcional y se añade igual a las otras variantes.

![Esquema de conexión: depósito con sensor de nivel (flotador)](sensor-deposito.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 25 | MOSFET atomizador A · G | G-A (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador A · D | Placa atomizador A · − | D-A (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador A · S | Borna GND | S-A (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador A · +5 V | 5V-A (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador A · disco | Disco A · 1 | DA-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador A · disco | Disco A · 2 | DA-2 (gris) |  |
| ESP32 DevKit · GPIO 26 | MOSFET atomizador B · G | G-B (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador B · D | Placa atomizador B · − | D-B (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador B · S | Borna GND | S-B (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador B · +5 V | 5V-B (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador B · disco | Disco B · 1 | DB-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador B · disco | Disco B · 2 | DB-2 (gris) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| ESP32 DevKit · GPIO 32 | Flotador · 1 | NIV (marrón) | Entrada con la resistencia interna a positivo: sin resistencias externas. El flotador tiene que cerrar CON agua; si cierra al bajar, dale la vuelta en su vástago. Un cable suelto se lee como «sin agua». |
| ESP32 DevKit · GND | Flotador · 2 | GND-N (negro) | A un GND del ESP32. Los dos cables del flotador son iguales: no tiene polaridad. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Con sonda del sustrato

La caja base más una sonda DS18B20 clavada en el sustrato: datos en el GPIO 4, alimentada a 3,3 V y con una resistencia de 4,7 kΩ entre datos y 3,3 V. Solo informa, no interviene en el control (ajuste «sonda_sustrato»). Es opcional y se añade igual a las otras variantes.

![Esquema de conexión: sonda de temperatura del sustrato (DS18B20)](sonda-sustrato.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 25 | MOSFET atomizador A · G | G-A (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador A · D | Placa atomizador A · − | D-A (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador A · S | Borna GND | S-A (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador A · +5 V | 5V-A (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador A · disco | Disco A · 1 | DA-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador A · disco | Disco A · 2 | DA-2 (gris) |  |
| ESP32 DevKit · GPIO 26 | MOSFET atomizador B · G | G-B (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET atomizador B · D | Placa atomizador B · − | D-B (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET atomizador B · S | Borna GND | S-B (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Placa atomizador B · +5 V | 5V-B (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador B · disco | Disco B · 1 | DB-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador B · disco | Disco B · 2 | DB-2 (gris) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| ESP32 DevKit · 3V3 | Sonda DS18B20 · VDD (3,3 V) | 3V3-S (naranja) | A 3,3 V, nunca a 5 V: el hilo de datos entra directo en el ESP32. En las sondas sumergibles suele ser el cable rojo; confírmalo con la hoja de la tuya. |
| ESP32 DevKit · GPIO 4 | Sonda DS18B20 · DQ (datos) | DQ (amarillo) | Bus de un hilo. En las sondas sumergibles suele ser el cable amarillo (a veces blanco o azul). Sin la resistencia de 4,7 kΩ la sonda no contesta. |
| ESP32 DevKit · GND | Sonda DS18B20 · GND | GND-S (negro) | A un GND del ESP32. Con solo dos cables («modo parásito») no funciona: hacen falta los tres. |
| ESP32 DevKit · 3V3 | Resistencia · 1 | R-3V3 (naranja) | Una pata de la resistencia de 4,7 kΩ a 3,3 V. No tiene polaridad. |
| ESP32 DevKit · GPIO 4 | Resistencia · 2 | R-DQ (amarillo) | La otra pata, al hilo de datos, cerca del ESP32. Algunos módulos con bornera ya la traen: entonces sobra. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Con relés KY-019

La caja con calentador, pero con un módulo de relé KY-019 en cada salida en lugar de un MOSFET, como las cajas del proyecto: S al GPIO (nivel alto = encendido), + al 5V de la placa, − a masa y la carga entre COM y NO. Un relé no se regula por PWM: el ventilador y la luz van siempre al 100 %.

![Esquema de conexión: caja con calentador y relés KY-019 en las cuatro salidas](con-reles-ky019.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 25 | Relé atomizador A · S | IN-A (verde) | Nivel alto = encendido, como el KY-019 (borne S). Un módulo de 5 V suele conmutar con los 3,3 V del ESP32, pero no todos: compruébalo con «Probar las salidas». Un relé nunca va por PWM. |
| ESP32 DevKit · 5V | Relé atomizador A · + | VCC-A (rojo) | El módulo de relé se alimenta del 5V de la placa (la bobina gasta 60–80 mA), no de un GPIO. |
| ESP32 DevKit · GND | Relé atomizador A · − | GND-RA (negro) |  |
| Relé atomizador A · NO | Placa atomizador A · − | NO-A (violeta) | La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia. |
| Relé atomizador A · COM | Borna GND | COM-A (negro) | COM del relé a la masa común: corta el lado de masa de la carga, igual que un MOSFET. |
| Borna +5 V | Placa atomizador A · +5 V | 5V-A (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador A · disco | Disco A · 1 | DA-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador A · disco | Disco A · 2 | DA-2 (gris) |  |
| ESP32 DevKit · GPIO 26 | Relé atomizador B · S | IN-B (verde) | Nivel alto = encendido, como el KY-019 (borne S). Un módulo de 5 V suele conmutar con los 3,3 V del ESP32, pero no todos: compruébalo con «Probar las salidas». Un relé nunca va por PWM. |
| ESP32 DevKit · 5V | Relé atomizador B · + | VCC-B (rojo) | El módulo de relé se alimenta del 5V de la placa (la bobina gasta 60–80 mA), no de un GPIO. |
| ESP32 DevKit · GND | Relé atomizador B · − | GND-RB (negro) |  |
| Relé atomizador B · NO | Placa atomizador B · − | NO-B (violeta) | La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia. |
| Relé atomizador B · COM | Borna GND | COM-B (negro) | COM del relé a la masa común: corta el lado de masa de la carga, igual que un MOSFET. |
| Borna +5 V | Placa atomizador B · +5 V | 5V-B (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Placa atomizador B · disco | Disco B · 1 | DB-1 (gris) | Los dos cables del disco, a su placa. |
| Placa atomizador B · disco | Disco B · 2 | DB-2 (gris) |  |
| ESP32 DevKit · GPIO 27 | Relé ventilador · S | IN-V (verde) | Nivel alto = encendido, como el KY-019 (borne S). Un módulo de 5 V suele conmutar con los 3,3 V del ESP32, pero no todos: compruébalo con «Probar las salidas». Un relé nunca va por PWM. |
| ESP32 DevKit · 5V | Relé ventilador · + | VCC-V (rojo) | El módulo de relé se alimenta del 5V de la placa (la bobina gasta 60–80 mA), no de un GPIO. |
| ESP32 DevKit · GND | Relé ventilador · − | GND-RV (negro) |  |
| Relé ventilador · NO | Ventilador · − | NO-V (violeta) | La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia. |
| Relé ventilador · COM | Borna GND | COM-V (negro) | COM del relé a la masa común: corta el lado de masa de la carga, igual que un MOSFET. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el borne NO del relé. |
| ESP32 DevKit · GPIO 33 | Relé calentador · S | IN-C (verde) | Nivel alto = encendido, como el KY-019 (borne S). Un módulo de 5 V suele conmutar con los 3,3 V del ESP32, pero no todos: compruébalo con «Probar las salidas». Un relé nunca va por PWM. |
| ESP32 DevKit · 5V | Relé calentador · + | VCC-C (rojo) | El módulo de relé se alimenta del 5V de la placa (la bobina gasta 60–80 mA), no de un GPIO. |
| ESP32 DevKit · GND | Relé calentador · − | GND-RC (negro) |  |
| Relé calentador · NO | Calentador · − | NO-C (violeta) | La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia. |
| Relé calentador · COM | Borna GND | COM-C (negro) | COM del relé a la masa común: corta el lado de masa de la carga, igual que un MOSFET. |
| Borna +5 V | Calentador · + | 5V-C (rojo) | Sin el mando de niveles, si lo trae. Es la carga que más consume: cable grueso y corto. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Propagador

Una bandeja con cúpula: la humedad la guarda la tapa, así que no lleva atomizadores, ventilador ni sensor de CO₂. Un SHT45 dentro de la cúpula, el calentador bajo la bandeja (GPIO 33) y una tira LED de 5 V con horario (GPIO 13). Necesita el firmware 0.31.0 para declarar lo que no lleva.

![Esquema de conexión: propagador con cúpula, para esquejes y plantel](propagador.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · GPIO 33 | MOSFET calentador · G | G-C (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET calentador · D | Calentador · − | D-C (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET calentador · S | Borna GND | S-C (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Calentador · + | 5V-C (rojo) | Sin el mando de niveles, si lo trae. Es la carga que más consume: cable grueso y corto. |
| ESP32 DevKit · GPIO 13 | MOSFET luz · G | G-L1 (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET luz · D | Tira LED · − | D-L1 (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET luz · S | Borna GND | S-L1 (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Tira LED · + | 5V-L1 (rojo) | Al + de la tira. Mide lo que gasta la tuya (unos 60 mA cada 10 cm) antes de sumarla a la fuente. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Bandejas de microgreens

Bandejas de brotes bajo luz: el ventilador (GPIO 27) renueva el aire para que no salga moho y una tira LED de 5 V con horario (GPIO 13) hace el día. Sin atomizadores, calentador ni sensor de CO₂. Necesita el firmware 0.31.0 para declarar lo que no lleva.

![Esquema de conexión: bandejas de microgreens](microgreens.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| ESP32 DevKit · GPIO 13 | MOSFET luz · G | G-L1 (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET luz · D | Tira LED · − | D-L1 (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET luz · S | Borna GND | S-L1 (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Tira LED · + | 5V-L1 (rojo) | Al + de la tira. Mide lo que gasta la tuya (unos 60 mA cada 10 cm) antes de sumarla a la fuente. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |

## Armario de plantas

Un armario con macetas: luz de 12 V con horario y brillo regulable (GPIO 13), extracción (GPIO 27) que también baja el calor y la humedad, SHT45, SCD40 y una sonda de humedad del suelo (GPIO 34). Sin atomizadores ni calentador. Necesita el firmware 0.36.0; la bomba de riego se añade en el configurador (0.37.0).

![Esquema de conexión: armario de plantas con luz y extracción](armario-plantas.svg)

| De | A | Cable | Nota |
|---|---|---|---|
| ESP32 DevKit · 3V3 | SHT45 · VIN (3,3 V) | 3V3-1 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SHT45 · GND | GND-1 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SHT45 · SDA | SDA-1 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SHT45 · SCL | SCL-1 (amarillo) |  |
| ESP32 DevKit · 3V3 | SCD40 · VIN (3,3 V) | 3V3-2 (naranja) | A 3,3 V, nunca a 5 V. |
| ESP32 DevKit · GND | SCD40 · GND | GND-2 (negro) |  |
| ESP32 DevKit · GPIO 21 · SDA | SCD40 · SDA | SDA-2 (azul) | Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas. |
| ESP32 DevKit · GPIO 22 · SCL | SCD40 · SCL | SCL-2 (amarillo) |  |
| ESP32 DevKit · GPIO 27 | MOSFET ventilador · G | G-V (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET ventilador · D | Ventilador · − | D-V (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET ventilador · S | Borna GND | S-V (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +5 V | Ventilador · + | 5V-V (rojo) | Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar. |
| Diodo · cátodo (raya) | Ventilador · + | DI-K (rojo) | Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V. |
| Diodo · ánodo | Ventilador · − | DI-A (violeta) | El ánodo al «−» del ventilador, que es el drenador del MOSFET. |
| ESP32 DevKit · GPIO 13 | MOSFET luz · G | G-L1 (verde) | 100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae. |
| MOSFET luz · D | Tira LED · − | D-L1 (violeta) | El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND. |
| MOSFET luz · S | Borna GND | S-L1 (negro) | Fuente (S) del MOSFET a la masa común. |
| Borna +12 V | Tira LED · + | 12V-L1 (rojo) | De la borna de +12 V al + de la tira. |
| ESP32 DevKit · 3V3 | Humedad del suelo 1 · VCC (3,3 V) | 3V3-H1 (naranja) | A 3,3 V, nunca a 5 V: su salida analógica entra directa en el ESP32. |
| ESP32 DevKit · GPIO 34 (ADC1) | Humedad del suelo 1 · AOUT (señal) | AO-1 (amarillo) | Señal analógica: solo vale un pin del ADC1 (32 a 36 y 39). Cable corto, lejos de los de las cargas. |
| ESP32 DevKit · GND | Humedad del suelo 1 · GND | GND-H1 (negro) | A un GND del ESP32. |
| ESP32 DevKit · GPIO 34 (ADC1) | Resistencia · 1 | R-AO1 (amarillo) | Una pata de la resistencia de 1 MΩ a la señal, junto al ESP32. No tiene polaridad. |
| ESP32 DevKit · GND | Resistencia · 2 | R-GH1 (negro) | La otra pata, a GND. Sin ella, un cable de señal suelto flota y puede leerse como una humedad cualquiera. |
| Fuente de 5 V · +5 V | Fusible · entra | 5V-F (rojo) | El fusible, justo después de la fuente. |
| Fusible · sale | Borna +5 V | 5V-E (rojo) |  |
| Borna +5 V | Condensador · + | C+ (rojo) | Electrolítico, junto a las bornas: respeta la polaridad. |
| Borna GND | Condensador · − | C− (negro) |  |
| Fuente de 5 V · GND | Borna GND | GND-F (negro) |  |
| ESP32 DevKit · GND | Borna GND | GND-E (negro) | Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan. |
| Fuente de 12 V · +12 V | Fusible 12 V · entra | 12V-F (rojo) | El fusible, justo después de la fuente de 12 V. Nada de 12 V toca el ESP32 ni la borna de +5 V. |
| Fusible 12 V · sale | Borna +12 V | 12V-E (rojo) |  |
| Fuente de 12 V · GND | Borna GND | GND-F12 (negro) | La masa de la fuente de 12 V, a la misma borna GND: masa común con el ESP32 y la fuente de 5 V. |
