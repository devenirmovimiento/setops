#include "deposito.h"

namespace setops {

void NivelDeposito::actualizar(bool instalado, bool contacto_agua, uint32_t ahora_s) {
  if (!instalado) {
    *this = NivelDeposito();
    return;
  }
  const bool lectura_sin_agua = !contacto_agua;
  // El filtro corto, aparte del largo: solo cuenta el contacto seguido.
  if (!contacto_agua) {
    contacto_ = false;
    agua_confirmada_ = false;
  } else {
    if (!contacto_ || !instalado_) {
      contacto_ = true;
      contacto_desde_s_ = ahora_s;
    }
    agua_confirmada_ = ahora_s - contacto_desde_s_ >= DEPOSITO_AGUA_CONFIRMADA_S;
  }
  if (!instalado_) {
    instalado_ = true;
    sin_agua_ = lectura_sin_agua;
    sin_agua_desde_s_ = ahora_s;
    cambiando_ = false;
    veces_sin_agua_ = sin_agua_ ? 1 : 0;
    return;
  }
  if (lectura_sin_agua == sin_agua_) {
    // Un parpadeo que no llegó a durar lo suficiente: la cuenta empieza de cero.
    cambiando_ = false;
    return;
  }
  if (!cambiando_) {
    cambiando_ = true;
    cambio_desde_s_ = ahora_s;
  }
  // Resta sin signo, como GuardaTiempo: aguanta el desbordamiento del reloj.
  const uint32_t espera = sin_agua_ ? DEPOSITO_CON_AGUA_S : DEPOSITO_SIN_AGUA_S;
  if (ahora_s - cambio_desde_s_ < espera) return;
  sin_agua_ = lectura_sin_agua;
  cambiando_ = false;
  if (sin_agua_) {
    sin_agua_desde_s_ = cambio_desde_s_;
    if (veces_sin_agua_ < UINT32_MAX) veces_sin_agua_++;
  }
}

}  // namespace setops
