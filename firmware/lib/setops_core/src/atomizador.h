// Señales de un atomizador. Hay placas de excitación que nebulizan en cuanto reciben
// alimentación y otras que además piden pulsar su botón (docs/hardware.md). En los dos
// casos apagar es cortar la alimentación, así que el estado real siempre se conoce y
// las salvaguardas del lazo valen igual. Lógica pura, con tests nativos.
#pragma once

#include <stdint.h>

namespace setops {

struct SenalesAtomizador {
  bool alimentacion = false;  // MOSFET que alimenta la placa
  bool boton = false;         // contacto en paralelo con el botón de la placa
};

class SecuenciaAtomizador {
 public:
  // `por_pulso`: tras dar alimentación, espera `espera_ms` a que la placa arranque y
  // pulsa su botón durante `pulso_ms`. Sin él, `boton` nunca se activa.
  explicit SecuenciaAtomizador(bool por_pulso = false, uint32_t espera_ms = 500,
                               uint32_t pulso_ms = 200)
      : por_pulso_(por_pulso), espera_ms_(espera_ms), pulso_ms_(pulso_ms) {}

  SenalesAtomizador actualizar(bool encendido, uint32_t ahora_ms);

 private:
  enum class Fase { Apagado, Esperando, Pulsando, Encendido };

  bool por_pulso_;
  uint32_t espera_ms_;
  uint32_t pulso_ms_;
  Fase fase_ = Fase::Apagado;
  uint32_t fase_desde_ms_ = 0;
};

}  // namespace setops
