// Diagnóstico de las líneas del bus I2C cuando no contesta ningún sensor: distingue una
// línea sujeta a masa de una sin resistencia de subida (cable suelto, sensor sin
// alimentar). Lógica pura (sin Arduino): la medida la hace src/bus_sensores.cpp.
#pragma once

#include <stdint.h>

#include <string>
#include <vector>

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
  void responde() {
    hay_fallo_ = false;
    lineas_ = LineasBus();
  }

  // Fallo activo, si lo hay: las líneas tal como se midieron y desde cuándo (la primera
  // medida mala de la racha, aunque después cambie de una línea a otra).
  bool fallo(LineasBus& lineas, uint32_t& desde_s) const;
  bool hay_fallo() const { return hay_fallo_; }
  const LineasBus& lineas() const { return lineas_; }

  // Se ha liberado el bus (los 9 pulsos de SCL de recuperar_bus, en src/bus_sensores.cpp)
  // porque los dos sensores fallaban a la vez. Solo cuenta, para `GET /api/placa`
  // (`i2c.recuperaciones`): ni responde() ni medido() la borran, y nada decide con ella.
  void recuperado() {
    if (recuperaciones_ < UINT32_MAX) recuperaciones_++;
  }
  // Veces que se ha liberado el bus desde el arranque.
  uint32_t recuperaciones() const { return recuperaciones_; }

 private:
  bool hay_fallo_ = false;
  LineasBus lineas_;
  uint32_t desde_s_ = 0;
  uint32_t recuperaciones_ = 0;
};

// --- Escaneo del bus para `GET /api/placa` ------------------------------------------
//
// Qué direcciones contestan. Lo hace src/bus_sensores.cpp al pedirse la ficha de la placa,
// fuera del lazo de control, y como mucho una vez cada PERIODO_ESCANEO_I2C_S: entre medias
// se sirve el último. Aquí solo se guarda el resultado y se decide cuándo toca.
constexpr uint32_t PERIODO_ESCANEO_I2C_S = 60;
// Direcciones de 7 bits que no están reservadas por la especificación I2C.
constexpr uint8_t I2C_PRIMERA_DIRECCION = 0x08;
constexpr uint8_t I2C_ULTIMA_DIRECCION = 0x77;

// "0x44": una dirección I2C de 7 bits como la escribe la API.
std::string texto_direccion_i2c(uint8_t direccion);

class EscaneoI2c {
 public:
  // true si no se ha escaneado nunca o el último tiene ya PERIODO_ESCANEO_I2C_S.
  bool toca(uint32_t ahora_s) const;
  // Empieza un escaneo: olvida el anterior. Hasta terminar() cuenta como incompleto.
  void empezar(uint32_t ahora_s);
  // Esa dirección ha contestado. Las que están fuera del rango se ignoran.
  void responde(uint8_t direccion);
  // `completo` es false si no se pudo recorrer el bus entero (bus con una línea mal, o
  // cortado por un error o por tardar demasiado): que falte una dirección no dice nada.
  void terminar(bool completo) { completo_ = completo; }

  bool hecho() const { return hecho_; }
  bool completo() const { return hecho_ && completo_; }
  // Segundos desde el último escaneo. Solo vale con hecho().
  uint32_t edad_s(uint32_t ahora_s) const { return ahora_s - hecho_s_; }
  bool respondio(uint8_t direccion) const;
  // Las que contestaron, de menor a mayor.
  std::vector<uint8_t> direcciones() const;

 private:
  bool hecho_ = false;
  bool completo_ = false;
  uint32_t hecho_s_ = 0;
  uint8_t mapa_[16] = {0};  // un bit por dirección de 7 bits
};

}  // namespace setops
