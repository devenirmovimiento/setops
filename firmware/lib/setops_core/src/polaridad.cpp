#include "polaridad.h"

namespace setops {

namespace {

const Actuador SALIDAS[] = {Actuador::AtomizadorA, Actuador::AtomizadorB, Actuador::Ventilador,
                            Actuador::Calentador};

}  // namespace

uint8_t bit_salida(Actuador actuador) {
  switch (actuador) {
    case Actuador::AtomizadorA: return SALIDA_ATOMIZADOR_A;
    case Actuador::AtomizadorB: return SALIDA_ATOMIZADOR_B;
    case Actuador::Ventilador: return SALIDA_VENTILADOR;
    case Actuador::Calentador: return SALIDA_CALENTADOR;
    default: return 0;
  }
}

bool salida_activa_bajo(uint8_t activas_bajo, Actuador actuador) {
  return (activas_bajo & bit_salida(actuador)) != 0;
}

PolaridadArranque polaridad_de_arranque(bool hay_guardada, unsigned guardada, uint8_t de_fabrica) {
  PolaridadArranque arranque;
  if (hay_guardada && polaridad_valida(guardada)) {
    arranque.activas_bajo = static_cast<uint8_t>(guardada);
    arranque.guardar = false;
    return arranque;
  }
  arranque.activas_bajo = de_fabrica & SALIDAS_TODAS;
  arranque.guardar = true;
  return arranque;
}

void polaridad_a_json(uint8_t activas_bajo, JsonArray destino) {
  for (Actuador salida : SALIDAS) {
    if (salida_activa_bajo(activas_bajo, salida)) destino.add(id_actuador(salida));
  }
}

std::string texto_polaridad(uint8_t activas_bajo) {
  std::string texto;
  for (Actuador salida : SALIDAS) {
    if (!salida_activa_bajo(activas_bajo, salida)) continue;
    if (!texto.empty()) texto += ", ";
    texto += id_actuador(salida);
  }
  return texto.empty() ? "ninguna" : texto;
}

bool polaridad_desde_json(JsonVariantConst valor, uint8_t& activas_bajo) {
  if (!valor.is<JsonArrayConst>()) return false;
  uint8_t leidas = 0;
  for (JsonVariantConst elemento : valor.as<JsonArrayConst>()) {
    if (!elemento.is<const char*>()) return false;
    uint8_t bit = bit_salida(actuador_por_id(elemento.as<const char*>()));
    if (bit == 0 || (leidas & bit) != 0) return false;
    leidas |= bit;
  }
  activas_bajo = leidas;
  return true;
}

}  // namespace setops
