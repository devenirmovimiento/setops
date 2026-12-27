#include "frio.h"

namespace setops {

const char* id_orden_frio(OrdenFrio orden) {
  switch (orden) {
    case OrdenFrio::SoloEnfriar: return "solo_enfriar";
    case OrdenFrio::ALaVez: return "a_la_vez";
    case OrdenFrio::VentilarPrimero:
    default: return "ventilar_primero";
  }
}

bool orden_frio_desde_id(const std::string& id, OrdenFrio& orden) {
  for (OrdenFrio posible : {OrdenFrio::VentilarPrimero, OrdenFrio::SoloEnfriar, OrdenFrio::ALaVez}) {
    if (id == id_orden_frio(posible)) {
      orden = posible;
      return true;
    }
  }
  return false;
}

bool operator==(const ParamFrio& a, const ParamFrio& b) {
  return a.orden == b.orden && a.max_s == b.max_s && a.pausa_s == b.pausa_s;
}

}  // namespace setops
