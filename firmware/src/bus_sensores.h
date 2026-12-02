// Lectura del SHT45 y del SCD40 por I2C. La interpretación de las tramas y el
// seguimiento de fallos están en lib/setops_core (sensores.h), con tests nativos.
#pragma once

#include <stdint.h>

#include "sensores.h"

namespace bus_sensores {

void iniciar(uint32_t ahora_s);

// Se llama en cada vuelta de loop(); lee cuando toca, sin bloquear más de ~10 ms.
void atender(uint32_t ahora_ms, uint32_t ahora_s);

const setops::SeguimientoSensor& seguimiento_sht45();
const setops::LecturaSht45& lectura_sht45();
const setops::SeguimientoSensor& seguimiento_scd40();
const setops::LecturaScd40& lectura_scd40();

}  // namespace bus_sensores
