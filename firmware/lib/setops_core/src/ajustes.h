// Ajustes de la instalación: lo que describe la caja y no el cultivo (si lleva
// calentador, a qué altitud está, si el SCD40 se autocalibra y si el depósito lleva
// sensor de nivel). Valores de fábrica,
// validación y JSON. Lógica pura (sin Arduino). Contrato: docs/api.md, «/api/ajustes».
#pragma once

#include <ArduinoJson.h>

#include <string>
#include <vector>

#include "consignas.h"  // DetalleError

namespace setops {

constexpr int ALTITUD_MINIMA_M = 0;
constexpr int ALTITUD_MAXIMA_M = 3000;

struct Ajustes {
  bool calentador_instalado;
  int altitud_m;
  // La autocalibración del SCD40 supone aire de ~400 ppm una vez por semana, que en una
  // cámara cerrada no ocurre: de fábrica, apagada.
  bool co2_autocalibracion;
  // El depósito lleva un interruptor de flotador (deposito.h): sin agua, los atomizadores
  // no encienden. De fábrica, sin él: una caja sin flotador se leería siempre «sin agua».
  bool deposito_sensor;
};

// De fábrica: con calentador (como el portal hasta ahora), a nivel del mar, sin
// autocalibración del CO2 y sin sensor de nivel en el depósito.
Ajustes ajustes_de_fabrica();

// Combina `cambios` (parcial) con `actuales` y valida el resultado. Todo o nada:
// devuelve true y rellena `resultado` solo si no hay ningún error.
bool combinar_ajustes(const Ajustes& actuales, JsonObjectConst cambios, Ajustes& resultado,
                      std::vector<DetalleError>& errores);

void ajustes_a_json(const Ajustes& ajustes, JsonObject destino);
std::string serializar_ajustes(const Ajustes& ajustes);

// Lee unos ajustes guardados como JSON (NVS). Lo que falte se toma de `base`. Devuelve
// false, sin tocar `resultado`, si el texto no vale.
bool ajustes_desde_texto(const std::string& texto, const Ajustes& base, Ajustes& resultado);

}  // namespace setops
