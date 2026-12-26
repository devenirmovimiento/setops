#include "sondas_suelo.h"

#include <Arduino.h>

namespace sondas_suelo {

namespace {

int pines_sonda[setops::MAX_SONDAS_SUELO] = {-1, -1};
setops::SondaSuelo sondas[setops::MAX_SONDAS_SUELO];

}  // namespace

void iniciar(const int pines[setops::MAX_SONDAS_SUELO]) {
  for (int i = 0; i < setops::MAX_SONDAS_SUELO; i++) {
    pines_sonda[i] = pines[i];
  }
}

void calibrar(const setops::CalibracionesSuelo& calibraciones, uint32_t ahora_s) {
  for (int i = 0; i < setops::MAX_SONDAS_SUELO; i++) {
    sondas[i].calibrar(calibraciones.sondas[i], ahora_s);
  }
}

void atender(uint32_t ahora_ms, uint32_t ahora_s) {
  for (int i = 0; i < setops::MAX_SONDAS_SUELO; i++) {
    const int pin = pines_sonda[i];
    if (!sondas[i].atender(pin >= 0, ahora_ms, ahora_s)) continue;
    // La primera lectura tras cambiar de canal arrastra carga del anterior: se tira.
    analogRead(static_cast<uint8_t>(pin));
    // Con la atenuación de fábrica del núcleo (11 dB): hasta unos 3,1 V, y la señal de una sonda
    // a 3,3 V no pasa de 3 V. En milivoltios, con la calibración de fábrica del ADC de cada chip (eFuse).
    sondas[i].muestra(static_cast<int>(analogReadMilliVolts(static_cast<uint8_t>(pin))), ahora_s);
  }
}

const setops::SondaSuelo& sonda(int indice) { return sondas[indice]; }

}  // namespace sondas_suelo
