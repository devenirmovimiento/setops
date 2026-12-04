// Consignas de la estación: valores de fábrica, validación y JSON.
// Lógica pura (sin Arduino) para poder probarla en el PC. Contrato: docs/api.md.
#pragma once

#include <ArduinoJson.h>

#include <string>
#include <vector>

namespace setops {

struct Consignas {
  double humedad_objetivo_pct;
  double humedad_banda_pct;
  // Nebulización por ráfagas: segundos de niebla y segundos de reposo antes de volver
  // a medir y decidir. Con reposo 0 (de fábrica) no hay ráfagas: niebla seguida.
  int humedad_rafaga_s;
  int humedad_reposo_s;
  int co2_maximo_ppm;
  double temperatura_objetivo_c;
  double temperatura_banda_c;
  int renovacion_periodo_s;
  int renovacion_duracion_s;
  int max_atomizadores_s;
  int max_ventilador_s;
  int max_calentador_s;
  int max_pausa_s;
};

// Un error de validación, tal como va en `error.detalles` de la API.
struct DetalleError {
  std::string campo;
  std::string motivo;
};

// Valores de fábrica: fructificación de gírgola (Pleurotus).
Consignas consignas_de_fabrica();

// Combina `cambios` (parcial) con `actuales` y valida el resultado completo.
// Todo o nada: devuelve true y rellena `resultado` solo si no hay ningún error.
bool combinar_consignas(const Consignas& actuales, JsonObjectConst cambios,
                        Consignas& resultado, std::vector<DetalleError>& errores);

// Valida unas consignas completas (rangos y reglas entre campos).
bool validar_consignas(const Consignas& consignas, std::vector<DetalleError>& errores);

void consignas_a_json(const Consignas& consignas, JsonObject destino);
std::string serializar_consignas(const Consignas& consignas);

// Lee unas consignas completas guardadas como JSON (NVS). Lo que falte se toma de
// fábrica. Devuelve false, sin tocar `resultado`, si el texto no vale.
bool consignas_desde_texto(const std::string& texto, Consignas& resultado);

// Número con un decimal como mucho y sin ceros de relleno ("21.5", "90").
std::string formatear_numero(double valor);

}  // namespace setops
