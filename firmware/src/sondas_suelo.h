// Sondas capacitivas de humedad del suelo en pines del ADC1 (los de la composición del arranque;
// de fábrica, ninguna). El filtro, la calibración y la detección de una sonda suelta están en
// lib/setops_core (suelo.h), con tests nativos. Solo informan: ningún actuador depende de ellas.
#pragma once

#include <stdint.h>

#include "suelo.h"

namespace sondas_suelo {

// Los pines de cada sonda (-1 = no la lleva). Se llama una vez en setup(), antes de atender().
void iniciar(const int pines[setops::MAX_SONDAS_SUELO]);

// Pone la calibración de cada una; la que cambia se mide otra vez en la vuelta siguiente.
void calibrar(const setops::CalibracionesSuelo& calibraciones, uint32_t ahora_s);

// Se llama en cada vuelta de loop(): toma como mucho una muestra por sonda, sin esperar.
void atender(uint32_t ahora_ms, uint32_t ahora_s);

const setops::SondaSuelo& sonda(int indice);

}  // namespace sondas_suelo
