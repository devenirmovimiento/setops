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
