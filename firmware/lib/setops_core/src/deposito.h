// Sensor opcional de nivel del depósito: un interruptor de flotador que cierra a masa
// cuando hay agua (ajuste `deposito_sensor` de /api/ajustes). Aquí vive el antirrebote: el
// agua se mueve al rellenar y al nebulizar, y el flotador parpadea. Lógica pura (sin
// Arduino). Quien apaga los atomizadores es el lazo (`EntradasControl::sin_agua`).
#pragma once

#include <stdint.h>

namespace setops {

// Segundos seguidos sin agua para dar el depósito por vacío: corto, porque los discos de
// los atomizadores se estropean trabajando en seco.
constexpr uint32_t DEPOSITO_SIN_AGUA_S = 5;
// Segundos seguidos con agua para volver a nebulizar: largo, para que el vaivén del agua al
// rellenar no encienda y apague los atomizadores.
constexpr uint32_t DEPOSITO_CON_AGUA_S = 30;
// Segundos seguidos de contacto con agua para que la bomba de rellenado pare (rellenado.h):
// corto, porque cada segundo de más es agua de más; lo bastante para que una salpicadura al
// caer el chorro no la pare a medias.
constexpr uint32_t DEPOSITO_AGUA_CONFIRMADA_S = 2;

// Solo puede negar el permiso de nebulizar. Un cable roto o un flotador desconectado se
// leen como contacto abierto, es decir, «sin agua»: falla hacia lo seguro.
class NivelDeposito {
 public:
  // Hay que llamarlo en cada ciclo del lazo. `instalado` es el ajuste `deposito_sensor` y
  // `contacto_agua`, la lectura del pin en ese momento (true = flotador cerrado a masa).
  // La primera lectura tras el arranque o tras activar el sensor se toma tal cual: sin
  // agua no se espera a nada para apagar. Con `instalado` a false lo olvida todo.
  void actualizar(bool instalado, bool contacto_agua, uint32_t ahora_s);

  bool instalado() const { return instalado_; }
  // Depósito vacío, ya filtrado. Siempre false sin sensor: nada cambia en el lazo.
  bool sin_agua() const { return instalado_ && sin_agua_; }
  // Desde cuándo falta el agua (la primera lectura sin agua de la racha). Solo vale con
  // sin_agua().
  uint32_t sin_agua_desde_s() const { return sin_agua_desde_s_; }
  // Cuántas veces ha dado el depósito por vacío desde que se activó el sensor (o desde el
  // arranque). Solo informa (`GET /api/placa`).
  uint32_t veces_sin_agua() const { return veces_sin_agua_; }
  // El flotador lleva DEPOSITO_AGUA_CONFIRMADA_S seguidos cerrado (con agua), sin el filtro
  // largo de sin_agua(): lo que para la bomba de rellenado. Siempre false sin sensor.
  bool agua_confirmada() const { return instalado_ && agua_confirmada_; }

 private:
  bool instalado_ = false;
  bool sin_agua_ = false;
  // La lectura lleva la contraria al estado filtrado desde `cambio_desde_s_`.
  bool cambiando_ = false;
  uint32_t cambio_desde_s_ = 0;
  uint32_t sin_agua_desde_s_ = 0;
  uint32_t veces_sin_agua_ = 0;
  // Filtro corto: contacto con agua seguido desde `contacto_desde_s_`.
  bool contacto_ = false;
  uint32_t contacto_desde_s_ = 0;
  bool agua_confirmada_ = false;
};

}  // namespace setops
