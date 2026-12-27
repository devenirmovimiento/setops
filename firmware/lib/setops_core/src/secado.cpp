#include "secado.h"

namespace setops {

const char* id_orden_secado(OrdenSecado orden) {
  switch (orden) {
    case OrdenSecado::SoloSecar: return "solo_secar";
    case OrdenSecado::ALaVez: return "a_la_vez";
    case OrdenSecado::VentilarPrimero:
    default: return "ventilar_primero";
  }
}

bool orden_secado_desde_id(const std::string& id, OrdenSecado& orden) {
  for (OrdenSecado posible :
       {OrdenSecado::VentilarPrimero, OrdenSecado::SoloSecar, OrdenSecado::ALaVez}) {
    if (id == id_orden_secado(posible)) {
      orden = posible;
      return true;
    }
  }
  return false;
}

bool operator==(const ParamSecado& a, const ParamSecado& b) {
  return a.orden == b.orden && a.max_s == b.max_s && a.pausa_s == b.pausa_s;
}

}  // namespace setops
