#include "luces_a_mano.h"

namespace setops {

uint32_t LuzAMano::restante_s(uint32_t ahora_s) const {
  if (modo == ModoManual::Auto) return 0;
  const uint32_t pasado = ahora_s - desde_s;
  return pasado < duracion_s ? duracion_s - pasado : 0;
}

ModoManual LuzAMano::modo_ahora(uint32_t ahora_s) const {
  return restante_s(ahora_s) > 0 ? modo : ModoManual::Auto;
}

bool LucesAMano::alguna(uint32_t ahora_s) const {
  for (const LuzAMano& l : luz) {
    if (l.modo_ahora(ahora_s) != ModoManual::Auto) return true;
  }
  return false;
}

bool LucesAMano::operator==(const LucesAMano& otras) const {
  for (int i = 0; i < MAX_EXTRAS; i++) {
    const LuzAMano& a = luz[i];
    const LuzAMano& b = otras.luz[i];
    if (a.modo != b.modo || a.desde_s != b.desde_s || a.duracion_s != b.duracion_s ||
        a.brillo_pct != b.brillo_pct) {
      return false;
    }
  }
  return true;
}

}  // namespace setops
