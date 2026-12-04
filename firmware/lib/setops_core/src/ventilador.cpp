#include "ventilador.h"

namespace setops {

int potencia_ventilador_valida(int potencia_pct) {
  if (potencia_pct < VENTILADOR_POTENCIA_MINIMA_PCT) return VENTILADOR_POTENCIA_MINIMA_PCT;
  if (potencia_pct > VENTILADOR_POTENCIA_MAXIMA_PCT) return VENTILADOR_POTENCIA_MAXIMA_PCT;
  return potencia_pct;
}

int ciclo_ventilador_pct(bool encendido, uint32_t encendido_hace_ms, int potencia_pct) {
  if (!encendido) return 0;
  if (encendido_hace_ms < VENTILADOR_ARRANQUE_MS) return 100;
  return potencia_ventilador_valida(potencia_pct);
}

uint32_t cuentas_pwm(int ciclo_pct, uint8_t bits) {
  const uint32_t maximo = 1UL << bits;
  if (ciclo_pct <= 0) return 0;
  if (ciclo_pct >= 100) return maximo;
  return (maximo * static_cast<uint32_t>(ciclo_pct) + 50) / 100;
}

int ArranqueVentilador::actualizar(bool encendido, uint32_t ahora_ms, int potencia_pct) {
  if (!encendido) {
    encendido_ = false;
    arrancado_ = false;
    return 0;
  }
  if (!encendido_) {
    encendido_ = true;
    desde_ms_ = ahora_ms;
  }
  if (!arrancado_ && ahora_ms - desde_ms_ >= VENTILADOR_ARRANQUE_MS) arrancado_ = true;
  return ciclo_ventilador_pct(true, arrancado_ ? VENTILADOR_ARRANQUE_MS : 0, potencia_pct);
}

}  // namespace setops
