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

std::string texto_direccion_i2c(uint8_t direccion) {
  static const char CIFRAS[] = "0123456789ABCDEF";
  std::string texto = "0x";
  texto += CIFRAS[(direccion >> 4) & 0x0F];
  texto += CIFRAS[direccion & 0x0F];
  return texto;
}

bool EscaneoI2c::toca(uint32_t ahora_s) const {
  // Resta sin signo: aguanta el desbordamiento del reloj.
  return !hecho_ || ahora_s - hecho_s_ >= PERIODO_ESCANEO_I2C_S;
}

void EscaneoI2c::empezar(uint32_t ahora_s) {
  hecho_ = true;
  completo_ = false;
  hecho_s_ = ahora_s;
  for (uint8_t& byte : mapa_) byte = 0;
}

void EscaneoI2c::responde(uint8_t direccion) {
  if (direccion < I2C_PRIMERA_DIRECCION || direccion > I2C_ULTIMA_DIRECCION) return;
  mapa_[direccion / 8] |= static_cast<uint8_t>(1u << (direccion % 8));
}

bool EscaneoI2c::respondio(uint8_t direccion) const {
  if (direccion > I2C_ULTIMA_DIRECCION) return false;
  return (mapa_[direccion / 8] & (1u << (direccion % 8))) != 0;
}

std::vector<uint8_t> EscaneoI2c::direcciones() const {
  std::vector<uint8_t> lista;
  for (uint8_t d = I2C_PRIMERA_DIRECCION; d <= I2C_ULTIMA_DIRECCION; d++) {
    if (respondio(d)) lista.push_back(d);
  }
  return lista;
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
