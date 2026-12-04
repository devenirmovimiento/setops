// Diagnóstico de las líneas del bus I2C cuando no contesta ningún sensor: distingue una
// línea sujeta a masa de una sin resistencia de subida (cable suelto, sensor sin
// alimentar). Lógica pura (sin Arduino): la medida la hace src/bus_sensores.cpp.
#pragma once

#include <stdint.h>

#include <string>

namespace setops {

// Cómo está una línea (SDA o SCL) con el bus en reposo.
enum class EstadoLinea {
  Bien,       // sube sola: tiene su resistencia de subida
  Baja,       // lee 0 incluso con el pull-up interno: sujeta a masa
  SinSubida,  // el pull-up interno la sube, el pull-down la baja: no tiene nada detrás
};

// Clasifica una línea a partir de dos lecturas en reposo: una con el pull-up interno del
// ESP32 y otra con el pull-down interno (los dos de unos 45 kΩ). Una resistencia de
// subida externa (de 2,2 a 10 kΩ en los módulos) gana al pull-down y la línea lee alto;
// sin ella lee bajo. Si ni el pull-up consigue subirla, algo la sujeta a masa.
EstadoLinea clasificar_linea(bool alta_con_subida, bool alta_con_bajada);

struct LineasBus {
  EstadoLinea sda = EstadoLinea::Bien;
  EstadoLinea scl = EstadoLinea::Bien;

  bool bien() const { return sda == EstadoLinea::Bien && scl == EstadoLinea::Bien; }
  bool operator==(const LineasBus& otra) const { return sda == otra.sda && scl == otra.scl; }
  bool operator!=(const LineasBus& otra) const { return !(*this == otra); }
};

// Códigos de `fallos[].codigo` en /api/estado para el bus (`sensor: "bus"`). Estables:
// la web los compara.
namespace codigo_bus {
constexpr const char* SDA_BAJO = "bus_sda_bajo";
constexpr const char* SCL_BAJO = "bus_scl_bajo";
constexpr const char* BAJO = "bus_bajo";  // las dos líneas sujetas a masa
constexpr const char* SDA_SIN_SUBIDA = "bus_sda_sin_subida";
constexpr const char* SCL_SIN_SUBIDA = "bus_scl_sin_subida";
constexpr const char* SIN_SUBIDA = "bus_sin_subida";  // ninguna de las dos tiene subida
}  // namespace codigo_bus

// Código del fallo de bus; "" si las dos líneas están bien. Una línea sujeta a masa
// manda sobre una sin subida: es lo primero que hay que arreglar (el mensaje cuenta las dos).
const char* codigo_bus_de(const LineasBus& lineas);

// Texto para `fallos[].mensaje`: qué línea, en qué GPIO, y qué revisar. "" si están bien.
std::string mensaje_bus(const LineasBus& lineas, int pin_sda, int pin_scl);

// Lleva la cuenta del último diagnóstico del bus y de desde cuándo falla. Los tiempos
// son segundos desde el arranque.
class DiagnosticoBus {
 public:
  // Resultado de una medida de las líneas (se repite mientras nadie conteste). Si las
  // dos están bien, el fallo de bus desaparece: quien no contesta es el sensor.
  void medido(const LineasBus& lineas, uint32_t ahora_s);
  // Un sensor ha contestado con una trama íntegra: el bus funciona y el fallo desaparece.
  void responde() { hay_fallo_ = false; lineas_ = LineasBus(); }

  // Fallo activo, si lo hay: las líneas tal como se midieron y desde cuándo (la primera
  // medida mala de la racha, aunque después cambie de una línea a otra).
  bool fallo(LineasBus& lineas, uint32_t& desde_s) const;
  bool hay_fallo() const { return hay_fallo_; }
  const LineasBus& lineas() const { return lineas_; }

 private:
  bool hay_fallo_ = false;
  LineasBus lineas_;
  uint32_t desde_s_ = 0;
};

}  // namespace setops
