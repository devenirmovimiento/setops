#include "atomizador.h"

namespace setops {

SenalesAtomizador SecuenciaAtomizador::actualizar(bool encendido, uint32_t ahora_ms) {
  if (!encendido) {
    fase_ = Fase::Apagado;
    return {false, false};
  }
  if (fase_ == Fase::Apagado) {
    fase_ = por_pulso_ ? Fase::Esperando : Fase::Encendido;
    fase_desde_ms_ = ahora_ms;
  }
  if (fase_ == Fase::Esperando && ahora_ms - fase_desde_ms_ >= espera_ms_) {
    fase_ = Fase::Pulsando;
    fase_desde_ms_ = ahora_ms;
  }
  if (fase_ == Fase::Pulsando && ahora_ms - fase_desde_ms_ >= pulso_ms_) {
    fase_ = Fase::Encendido;
  }
  return {true, fase_ == Fase::Pulsando};
}

}  // namespace setops
