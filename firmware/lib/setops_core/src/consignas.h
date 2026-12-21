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
  // La ráfaga y el reposo de la niebla ya no son consignas: dependen de cómo reparte la
  // niebla cada caja, no del cultivo ni del tramo del día. Son los ajustes
  // `atomizadores_rafaga_s` y `atomizadores_reposo_s` (ajustes.h), iguales de día y de noche.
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
// `reposo_caja_s` (el ajuste `atomizadores_reposo_s`; negativo = no se mira) añade la regla
// `tiempos_maximos.pausa_s` > reposo de la caja, con el error en `tiempos_maximos.pausa_s`.
bool combinar_consignas(const Consignas& actuales, JsonObjectConst cambios,
                        Consignas& resultado, std::vector<DetalleError>& errores,
                        int reposo_caja_s = -1);

// La regla entre las consignas y el reposo de la niebla de la caja: el reposo tiene que ser
// más corto que la pausa de seguridad (así nunca pone a cero la cuenta del tiempo máximo,
// las ráfagas suman hasta agotarlo y `sin_efecto` sigue contando ciclos de `atomizadores_s`
// de niebla). Si no se cumple, añade el error en `campo` (la ruta de `pausa_s`).
bool pausa_admite_reposo(const Consignas& consignas, int reposo_caja_s, const std::string& campo,
                         std::vector<DetalleError>& errores);

// La ráfaga y el reposo que guardaba en sus consignas un firmware anterior al 0.29.0
// (`humedad.rafaga_s` y `humedad.reposo_s`). `hay` solo si venían los dos y valían.
struct RafagaAntigua {
  bool hay = false;
  int rafaga_s = 0;
  int reposo_s = 0;
};

// Valida unas consignas completas (rangos y reglas entre campos).
bool validar_consignas(const Consignas& consignas, std::vector<DetalleError>& errores);

void consignas_a_json(const Consignas& consignas, JsonObject destino);
std::string serializar_consignas(const Consignas& consignas);

// Lee unas consignas completas guardadas como JSON (NVS). Lo que falte se toma de
// fábrica. Devuelve false, sin tocar `resultado`, si el texto no vale. `humedad.rafaga_s` y
// `humedad.reposo_s` (de un firmware anterior) no hacen que no valga: se apartan y, si
// `antigua` no es nullptr, se devuelven ahí para migrarlas a los ajustes.
bool consignas_desde_texto(const std::string& texto, Consignas& resultado,
                           RafagaAntigua* antigua = nullptr);

// Lo mismo sobre un objeto JSON ya leído (las consignas de noche de /api/funciones en la NVS):
// quita de `consignas` `humedad.rafaga_s` y `humedad.reposo_s` y los devuelve en `antigua`.
void apartar_rafaga_antigua(JsonObject consignas, RafagaAntigua& antigua);

// Número con un decimal como mucho y sin ceros de relleno ("21.5", "90").
std::string formatear_numero(double valor);

}  // namespace setops
