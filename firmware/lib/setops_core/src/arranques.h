// Registro de arranques de la placa (GET /api/registro, docs/api.md): un contador de
// arranques y un anillo con los últimos 16, cada uno con su número, el motivo y cuánto
// estuvo encendida la placa. Lógica pura, con tests nativos: src/almacen.cpp guarda el
// texto de serializar() en la NVS y src/main.cpp lo alimenta al arrancar.
//
// La duración sale del último `uptime_s` que la placa guardó en la NVS: lo guarda una vez
// por hora en marcha normal (y el momento exacto antes de un reinicio pedido), así que es
// un mínimo que puede quedarse corto hasta en una hora.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include <string>

namespace setops {

struct Arranque {
  uint32_t n = 0;          // número de arranque, desde 1
  std::string motivo;      // cadena de `motivo_reinicio` (diagnostico.h)
  bool cerrado = false;    // false: el arranque en curso, o uno que nunca se cerró
  uint32_t duracion_s = 0; // cuánto estuvo encendida (si cerrado)
};

class RegistroArranques {
 public:
  static constexpr size_t CAPACIDAD = 16;
  // Largo máximo de un motivo guardado (los de motivo_reinicio son más cortos).
  static constexpr size_t MOTIVO_MAXIMO = 24;

  // Lee el texto guardado en la NVS. Si no vale (corrupto, de otra versión o con
  // números imposibles), deja el registro vacío y con el contador a cero, y devuelve false.
  bool cargar(const char* texto);
  // El texto que se guarda en la NVS. Vuelve a dar el mismo registro con cargar().
  std::string serializar() const;

  // Un arranque nuevo: cierra el anterior, si seguía abierto, con `duracion_anterior_s`
  // (el último uptime guardado; con `hay_duracion` false se queda sin duración) y añade
  // el nuevo con el número siguiente y ese motivo. Pasados 16, se olvida el más viejo.
  void arrancar(const char* motivo, bool hay_duracion, uint32_t duracion_anterior_s);

  // Arranques contados desde que hay registro (el número del último).
  uint32_t arranques() const { return arranques_; }
  size_t cantidad() const { return cantidad_; }
  // El i-ésimo guardado, del más viejo (0) al más nuevo (cantidad() - 1).
  const Arranque& arranque(size_t i) const { return lista_[(inicio_ + i) % CAPACIDAD]; }

 private:
  void vaciar();
  void anadir(const Arranque& arranque);

  uint32_t arranques_ = 0;
  Arranque lista_[CAPACIDAD];
  size_t inicio_ = 0;
  size_t cantidad_ = 0;
};

// Cuerpo de GET /api/registro: {"arranques":N,"reinicios":[{"n","motivo","duracion_s"}]},
// del más viejo al más nuevo; `duracion_s` es null en el arranque en curso (o en uno que
// no se pudo cerrar).
std::string serializar_registro(const RegistroArranques& registro);

}  // namespace setops
