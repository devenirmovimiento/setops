// Constantes de compilación de la estación. Los pines salen de docs/hardware.md:
// si cambias uno, cambia también ese documento.
#pragma once

#include <stdint.h>

#define SETOPS_VERSION "0.1.0"
#define SETOPS_HARDWARE "esp32-devkit-38"

// Bus I2C compartido por el SHT45 (0x44) y el SCD40 (0x62).
constexpr uint8_t PIN_I2C_SDA = 21;
constexpr uint8_t PIN_I2C_SCL = 22;

// Salidas de los actuadores (puerta de los MOSFET; nivel alto = encendido).
constexpr uint8_t PIN_ATOMIZADOR_A = 25;
constexpr uint8_t PIN_ATOMIZADOR_B = 26;
constexpr uint8_t PIN_VENTILADOR = 27;
constexpr uint8_t PIN_CALENTADOR = 33;

// Botón BOOT de la placa: mantenerlo pulsado abre el portal de configuración.
constexpr uint8_t PIN_BOTON_PORTAL = 0;
