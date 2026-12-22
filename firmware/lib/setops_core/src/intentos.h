// Freno de los intentos fallidos de `PUT /api/clave` (docs/api.md): tras unos cuantos
// fallos seguidos la ruta deja de comparar contraseñas durante un rato, para que no se
// pueda probar un diccionario entero por la red local. Sin red ni reloj propio: quien lo usa
// le pasa los segundos desde el arranque.
#pragma once

#include <stdint.h>

namespace setops {

// Fallos seguidos que se admiten antes de frenar, y cuánto dura el freno.
constexpr uint32_t INTENTOS_CLAVE_MAXIMOS = 5;
constexpr uint32_t INTENTOS_CLAVE_ESPERA_S = 60;

class FrenoIntentos {
 public:
  // Segundos que quedan de freno; 0 si se puede intentar.
  uint32_t espera_s(uint32_t ahora_s) const {
    if (!frenado_) return 0;
    uint32_t pasados = ahora_s - desde_s_;
    return pasados >= INTENTOS_CLAVE_ESPERA_S ? 0 : INTENTOS_CLAVE_ESPERA_S - pasados;
  }

  // Un intento con la contraseña mala (o sin ella). Al llegar al máximo empieza el freno.
  void fallo(uint32_t ahora_s) {
    // Un freno ya cumplido no deja fallos a cuenta: se empieza otra tanda.
    if (frenado_ && espera_s(ahora_s) == 0) {
      frenado_ = false;
      fallos_ = 0;
    }
    fallos_++;
    if (fallos_ >= INTENTOS_CLAVE_MAXIMOS) {
      frenado_ = true;
      desde_s_ = ahora_s;
    }
  }

  // La contraseña era la buena: la cuenta vuelve a cero.
  void acierto() {
    frenado_ = false;
    fallos_ = 0;
  }

 private:
  uint32_t fallos_ = 0;
  bool frenado_ = false;
  uint32_t desde_s_ = 0;
};

}  // namespace setops
