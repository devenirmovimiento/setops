// Modo manual de las cuatro salidas de siempre (`GET` y `PUT /api/manual` de docs/api.md):
// una persona enciende o apaga una salida a mano y se queda así hasta que la devuelva a
// `auto`. Encendida a mano no tiene tiempo máximo (decisión del usuario del 2026-12-09); lo
// que sigue mandando lo aplica el lazo (control.cpp): sin SHT45 no encienden ni los
// atomizadores ni el calentador, sin agua no encienden los atomizadores y la pausa de
// mantenimiento lo apaga todo. Vive en RAM: un reinicio lo vuelve todo a `auto`.
// Lógica pura.
#pragma once

#include <stdint.h>

#include "funcion.h"

namespace setops {

enum class ModoManual : uint8_t {
  Auto = 0,  // decide el lazo
  Encendido,
  Apagado,
};

// «auto», «encendido» o «apagado».
const char* texto_modo_manual(ModoManual modo);
// El modo con ese texto; false si no es ninguno de los tres.
bool modo_manual_por_texto(const char* texto, ModoManual& modo);

// El modo de cada una de las cuatro salidas de siempre, por su posición en la composición
// (0 a SALIDAS_FIJAS - 1, como `indice_de()` de prueba.h).
struct ModosManuales {
  ModoManual modo[SALIDAS_FIJAS] = {ModoManual::Auto, ModoManual::Auto, ModoManual::Auto,
                                    ModoManual::Auto};

  // Auto fuera de las cuatro de siempre: las añadidas no tienen modo manual.
  ModoManual de(int indice) const {
    return indice >= 0 && indice < SALIDAS_FIJAS ? modo[indice] : ModoManual::Auto;
  }
  // true si alguna no está en `auto`.
  bool alguna() const;
  bool operator==(const ModosManuales& otros) const;
  bool operator!=(const ModosManuales& otros) const { return !(*this == otros); }
};

}  // namespace setops
