// Constantes de compilación de la estación. Los pines salen de docs/hardware.md:
// si cambias uno, cambia también ese documento. Son los de fábrica: la composición guardada
// en la placa (`PUT /api/composicion`, clave `compos` de la NVS) puede moverlos, y entonces
// manda lo guardado (src/almacen.cpp, pines_de_fabrica()).
#pragma once

#include <stdint.h>

#define SETOPS_VERSION "0.50.0"
#define SETOPS_HARDWARE "esp32-devkit-38"

// Bus I2C compartido por el SHT45 (0x44; o un SHT31 o un BME280), el SCD40 (0x62) y, si está, el BH1750 (0x23 o 0x5C)
// y las placas EZO de pH (0x63) y de EC (0x64).
constexpr uint8_t PIN_I2C_SDA = 21;
constexpr uint8_t PIN_I2C_SCL = 22;
constexpr uint32_t I2C_FRECUENCIA_HZ = 100000;

// Salidas de los actuadores (puerta de los MOSFET; nivel alto = encendido, salvo las
// que el ajuste `salidas_activas_bajo` marque como activas a nivel bajo).
constexpr uint8_t PIN_ATOMIZADOR_A = 25;
constexpr uint8_t PIN_ATOMIZADOR_B = 26;
constexpr uint8_t PIN_VENTILADOR = 27;
constexpr uint8_t PIN_CALENTADOR = 33;

// PWM de los ventiladores y las luces (periférico LEDC): 25 kHz, por encima de lo que se oye y sin
// parpadeo, y 10 bits (a 25 kHz el reloj de 80 MHz da para 11 como mucho). La potencia del
// ventilador de siempre es el ajuste `ventilador_potencia_pct`; la de los añadidos y el brillo de
// la luz van en `/api/funciones`. Con la salida activa a nivel bajo (un relé) no hay
// PWM: un relé no conmuta a esa frecuencia y el ventilador va siempre al 100 %.
constexpr uint32_t VENTILADOR_PWM_HZ = 25000;
constexpr uint8_t VENTILADOR_PWM_BITS = 10;
// Canal del periférico LEDC del ventilador de siempre. Los ventiladores añadidos y las luces que
// se regulan toman los siguientes, hasta MAX_PWM (lib/setops_core/src/funcion.h);
// `GET /api/placa` los cuenta.
constexpr uint8_t VENTILADOR_PWM_CANAL = 0;

// Polaridad de fábrica de cada salida: 1 = se activa con el pin a nivel bajo (módulos de
// relé que cierran con la entrada a masa y no traen puente H/L; la carga va al borne NO).
// Solo cuenta la primera vez que la placa arranca con un firmware que guarda la polaridad
// (0.16.0 o posterior): ese arranque la escribe en la NVS y desde entonces manda lo
// guardado (ajuste `salidas_activas_bajo`, portal o PUT /api/ajustes), con cualquier
// binario. El entorno esp32dev-reles de platformio.ini las pone a 1 para el ventilador y
// el calentador.
#ifndef SETOPS_ATOMIZADOR_A_ACTIVO_BAJO
#define SETOPS_ATOMIZADOR_A_ACTIVO_BAJO 0
#endif
#ifndef SETOPS_ATOMIZADOR_B_ACTIVO_BAJO
#define SETOPS_ATOMIZADOR_B_ACTIVO_BAJO 0
#endif
#ifndef SETOPS_VENTILADOR_ACTIVO_BAJO
#define SETOPS_VENTILADOR_ACTIVO_BAJO 0
#endif
#ifndef SETOPS_CALENTADOR_ACTIVO_BAJO
#define SETOPS_CALENTADOR_ACTIVO_BAJO 0
#endif

// Sensor opcional de nivel del depósito (ajuste `deposito_sensor`): interruptor de
// flotador entre este pin y masa, que cierra cuando hay agua. Entrada con la resistencia
// interna a positivo: el cable roto o el flotador sin conectar se leen a nivel alto, que
// es «sin agua». Con el ajuste apagado el pin no se mira.
constexpr uint8_t PIN_NIVEL_DEPOSITO = 32;

// Sonda opcional de temperatura del sustrato (ajuste `sonda_sustrato`): el hilo de datos
// de una DS18B20, con una resistencia de 4,7 kΩ entre este pin y 3,3 V. Solo informa: no
// interviene en el control. Con el ajuste apagado el pin no se usa.
constexpr uint8_t PIN_SONDA_SUSTRATO = 4;

// Placas de atomizador que no nebulizan al recibir alimentación y piden pulsar su
// botón: tras alimentar la placa el firmware le da un pulso por otro pin (contacto en
// paralelo con el botón; nivel alto = pulsado). Apagar sigue siendo cortar la
// alimentación. Es `pin_pulso` de cada salida de humedad en la composición (`PUT
// /api/composicion`); esto es solo lo de fábrica: con `true`, los atomizadores A y B salen
// con el pulso en estos pines; con `false` (lo normal), sin pulso y estos pines libres.
constexpr bool ATOMIZADOR_POR_PULSO_DE_FABRICA = false;
constexpr uint8_t PIN_BOTON_ATOMIZADOR_A = 18;
constexpr uint8_t PIN_BOTON_ATOMIZADOR_B = 19;
constexpr uint32_t ATOMIZADOR_ESPERA_MS = 500;  // de la alimentación al pulso
constexpr uint32_t ATOMIZADOR_PULSO_MS = 200;

// Si el bucle principal se queda colgado este tiempo, el perro guardián reinicia la
// placa, y al arrancar todas las salidas quedan apagadas.
constexpr uint32_t PERRO_GUARDIAN_MS = 30000;

// Botón BOOT de la placa: mantenerlo pulsado abre el portal de configuración.
constexpr uint8_t PIN_BOTON_PORTAL = 0;

// Pines que el firmware no usa pero tampoco están libres; `GET /api/placa` los da en
// `pines_reservados` junto con el botón BOOT para que nadie cablee nada en ellos.
// LED de la placa en las DevKit que lo traen; además es un pin de arranque (strapping).
constexpr uint8_t PIN_LED_PLACA = 2;
// Puerto serie del USB (registro por el monitor serie y flasheo).
constexpr uint8_t PIN_SERIE_TX = 1;
constexpr uint8_t PIN_SERIE_RX = 3;
// CLK, SD0, SD1, SD2, SD3 y CMD: van a la memoria flash (docs/hardware.md).
constexpr uint8_t PIN_FLASH_PRIMERO = 6;
constexpr uint8_t PIN_FLASH_ULTIMO = 11;
