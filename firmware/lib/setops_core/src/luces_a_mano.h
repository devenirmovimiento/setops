// Luces a mano (`GET` y `PUT /api/luces` de docs/api.md): una persona enciende o apaga una luz
// durante el tiempo que necesite, para revisar el cultivo o fotografiarlo, y al terminar vuelve sola
// a su horario. Decisión del usuario del 2026-12-28, solo para las salidas de la función `luz`.
// Siempre acaba: como mucho a las 20 h, el tope que ya tiene la luz (LUZ_MAXIMA_S de control.h). Lo
// que sigue mandando lo aplica el lazo (decidir_luces()): el corte por temperatura y, en una luz que
// calienta, el SHT45 caído. Vive en RAM: un reinicio las devuelve todas a su horario.
// Lógica pura.
#pragma once

#include <stdint.h>

#include "funcion.h"
#include "manual.h"

namespace setops {

constexpr uint32_t LUZ_A_MANO_MINIMO_S = 10;
constexpr uint32_t LUZ_A_MANO_MAXIMO_S = 20 * 3600;
constexpr int LUZ_A_MANO_BRILLO_MINIMO_PCT = 1;
constexpr int LUZ_A_MANO_BRILLO_MAXIMO_PCT = 100;

// Lo pedido para una luz. `brillo_pct` solo cuenta encendida y si se regula por PWM.
struct LuzAMano {
  ModoManual modo = ModoManual::Auto;
  uint32_t desde_s = 0;
  uint32_t duracion_s = 0;
  int brillo_pct = LUZ_A_MANO_BRILLO_MAXIMO_PCT;

  // Segundos que le quedan; 0 si sigue su horario. Resta sin signo: aguanta el desbordamiento.
  uint32_t restante_s(uint32_t ahora_s) const;
  // Lo que vale ahora: `Auto` si se le acabó el tiempo.
  ModoManual modo_ahora(uint32_t ahora_s) const;
};

// Una por salida añadida, por su posición (la de `extras`); las que no son luces, siempre en `Auto`.
struct LucesAMano {
  LuzAMano luz[MAX_EXTRAS];

  bool alguna(uint32_t ahora_s) const;
  bool operator==(const LucesAMano& otras) const;
  bool operator!=(const LucesAMano& otras) const { return !(*this == otras); }
};

}  // namespace setops
