#include "bh1750.h"

#include <cmath>

namespace setops {

double lux_bh1750(const uint8_t trama[2]) {
  const int cuentas = (trama[0] << 8) | trama[1];
  return std::round(cuentas / bh1750::CUENTAS_POR_LUX * 10.0) / 10.0;
}

AccionBh1750 SensorBh1750::atender(bool bus_bien, uint32_t ahora_ms) {
  if (!bus_bien) {
    esperando_ = false;
    return AccionBh1750::Nada;
  }
  // Resta sin signo: aguanta el desbordamiento de millis() a los 49 días.
  const uint32_t pasado_ms = ahora_ms - ultima_ms_;
  if (!instalado()) {
    if (empezado_ && pasado_ms < bh1750::BUSCAR_MS) return AccionBh1750::Nada;
    empezado_ = true;
    ultima_ms_ = ahora_ms;
    return AccionBh1750::Buscar;
  }
  if (esperando_) {
    if (pasado_ms < bh1750::CONVERSION_MS) return AccionBh1750::Nada;
    esperando_ = false;
    return AccionBh1750::Leer;
  }
  if (empezado_ && pasado_ms < bh1750::PERIODO_MS) return AccionBh1750::Nada;
  empezado_ = true;
  esperando_ = true;
  ultima_ms_ = ahora_ms;
  return AccionBh1750::Pedir;
}

void SensorBh1750::encontrado(uint8_t direccion, uint32_t ahora_s) {
  if (instalado()) return;
  direccion_ = direccion;
  seguimiento_ = SeguimientoSensor(ahora_s);
  // La primera medida se pide en la vuelta siguiente, sin esperar al periodo.
  empezado_ = false;
}

void SensorBh1750::lectura(const uint8_t trama[2], uint32_t ahora_s) {
  if (!instalado()) return;
  lux_ = lux_bh1750(trama);
  seguimiento_.lectura_valida(ahora_s);
}

void SensorBh1750::sin_respuesta(uint32_t ahora_s) {
  if (!instalado()) return;
  // Si falló al pedirla, no hay medida que recoger.
  esperando_ = false;
  seguimiento_.fallo(ahora_s, CodigoFallo::SinRespuesta);
}

}  // namespace setops
