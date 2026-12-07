// Hora de pared de la placa (`PUT /api/hora` de docs/api.md). La placa no tiene hora propia y
// la red de las estaciones no inicia conexiones (nada de NTP): se la pone la web en cada sondeo
// que lo necesite, con el desfase de su zona y el próximo cambio de hora, para que la placa siga
// el horario de verano sin base de zonas. Solo la usa el horario de la luz (funciones.h). Vive
// en RAM: un reinicio la pierde y la luz queda apagada (`sin_hora`) hasta el siguiente sondeo.
// Lógica pura (sin Arduino).
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <vector>

#include "consignas.h"  // DetalleError

namespace setops {

// 2026-01-01T00:00:00Z: una hora anterior es un reloj sin poner (el de la web o el nuestro).
constexpr int64_t HORA_EPOCH_MINIMO_S = 1767225600;
// 2100-01-01T00:00:00Z.
constexpr int64_t HORA_EPOCH_MAXIMO_S = 4102444800;
// Desfases que existen: de UTC−12 a UTC+14.
constexpr int DESFASE_MINIMO_MIN = -720;
constexpr int DESFASE_MAXIMO_MIN = 840;
// Un cambio de hora más lejos que esto no es «el próximo».
constexpr int64_t CAMBIO_HORA_MAXIMO_S = 400LL * 86400;

// El próximo cambio de hora de la zona: a partir de `epoch_s` (UTC) vale `desfase_min`.
struct CambioHora {
  bool hay = false;
  int64_t epoch_s = 0;
  int desfase_min = 0;
};

class RelojPared {
 public:
  // Pone la hora: `epoch_s` (UTC) es la de `ahora_s` del reloj de marcha.
  void poner(int64_t epoch_s, int desfase_min, const CambioHora& cambio, uint32_t ahora_s);

  bool valida() const { return hay_; }
  // Segundos desde que se puso; 0 sin hora.
  uint32_t edad_s(uint32_t ahora_s) const;
  // UTC; 0 sin hora.
  int64_t epoch_s(uint32_t ahora_s) const;
  // El desfase que vale ahora: el del cambio si ya ha pasado.
  int desfase_min(uint32_t ahora_s) const;
  // El cambio que aún no ha llegado; false si no hay (o ya pasó).
  bool cambio_pendiente(uint32_t ahora_s, CambioHora& cambio) const;
  // Minuto de la hora local (0 a 1439); -1 sin hora.
  int minuto_del_dia(uint32_t ahora_s) const;

 private:
  bool hay_ = false;
  int64_t epoch_base_s_ = 0;
  uint32_t ahora_base_s_ = 0;
  int desfase_min_ = 0;
  CambioHora cambio_;
};

// Lee el cuerpo de PUT /api/hora: `epoch_s` y `desfase_min` obligatorios, `cambio` opcional
// (objeto con los dos, o null) y ningún otro campo. Todo o nada.
bool leer_hora(JsonObjectConst cuerpo, int64_t& epoch_s, int& desfase_min, CambioHora& cambio,
               std::vector<DetalleError>& errores);

// El grupo `hora` de /api/estado y la respuesta de GET y PUT /api/hora:
// {"valida":...,"epoch_s":...,"desfase_min":...,"minuto_del_dia":...,"edad_s":...,"cambio":...}.
// Sin hora, todo null salvo `valida`.
void hora_a_json(const RelojPared& reloj, uint32_t ahora_s, JsonObject destino);

}  // namespace setops
