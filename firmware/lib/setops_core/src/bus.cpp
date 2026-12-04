#include "bus.h"

namespace setops {

namespace {

std::string linea(const char* nombre, int pin) {
  return std::string(nombre) + " (GPIO" + std::to_string(pin) + ")";
}

}  // namespace

EstadoLinea clasificar_linea(bool alta_con_subida, bool alta_con_bajada) {
  if (!alta_con_subida) return EstadoLinea::Baja;
  if (!alta_con_bajada) return EstadoLinea::SinSubida;
  return EstadoLinea::Bien;
}

const char* codigo_bus_de(const LineasBus& lineas) {
  const bool sda_baja = lineas.sda == EstadoLinea::Baja;
  const bool scl_baja = lineas.scl == EstadoLinea::Baja;
  if (sda_baja && scl_baja) return codigo_bus::BAJO;
  if (sda_baja) return codigo_bus::SDA_BAJO;
  if (scl_baja) return codigo_bus::SCL_BAJO;
  const bool sda_sin = lineas.sda == EstadoLinea::SinSubida;
  const bool scl_sin = lineas.scl == EstadoLinea::SinSubida;
  if (sda_sin && scl_sin) return codigo_bus::SIN_SUBIDA;
  if (sda_sin) return codigo_bus::SDA_SIN_SUBIDA;
  if (scl_sin) return codigo_bus::SCL_SIN_SUBIDA;
  return "";
}

std::string mensaje_bus(const LineasBus& lineas, int pin_sda, int pin_scl) {
  if (lineas.bien()) return "";
  const std::string sda = linea("SDA", pin_sda);
  const std::string scl = linea("SCL", pin_scl);
  const char* const sujeta =
      " a masa: busca un corto con GND o un sensor sin 3V3 que lo retiene";

  if (lineas.sda == EstadoLinea::Baja && lineas.scl == EstadoLinea::Baja) {
    return "El " + sda + " y el " + scl +
           " están sujetos a masa: busca un corto con GND o un sensor al que no le llega 3V3";
  }
  if (lineas.sda == EstadoLinea::SinSubida && lineas.scl == EstadoLinea::SinSubida) {
    return "Ni el " + sda + " ni el " + scl +
           " tienen nada conectado (sin resistencias de subida): revisa los cuatro cables "
           "de los sensores (3V3, GND, SDA y SCL)";
  }

  // Una sola línea mal, o cada una de una manera: primero la que está sujeta a masa.
  std::string texto;
  const bool sda_primero = lineas.sda == EstadoLinea::Baja || lineas.scl == EstadoLinea::Bien;
  for (int i = 0; i < 2; i++) {
    const bool es_sda = (i == 0) == sda_primero;
    const EstadoLinea estado = es_sda ? lineas.sda : lineas.scl;
    if (estado == EstadoLinea::Bien) continue;
    const std::string& nombre = es_sda ? sda : scl;
    const char* corto = es_sda ? "SDA" : "SCL";
    if (!texto.empty()) texto += ". ";
    if (estado == EstadoLinea::Baja) {
      texto += "El " + nombre + " está sujeto" + sujeta;
    } else {
      texto += "El " + nombre +
               " no tiene nada conectado (sin resistencia de subida): revisa el cable " + corto +
               " y la masa común";
    }
  }
  return texto;
}

void DiagnosticoBus::medido(const LineasBus& lineas, uint32_t ahora_s) {
  if (lineas.bien()) {
    responde();
    return;
  }
  if (!hay_fallo_) desde_s_ = ahora_s;
  hay_fallo_ = true;
  lineas_ = lineas;
}

bool DiagnosticoBus::fallo(LineasBus& lineas, uint32_t& desde_s) const {
  if (!hay_fallo_) return false;
  lineas = lineas_;
  desde_s = desde_s_;
  return true;
}

}  // namespace setops
