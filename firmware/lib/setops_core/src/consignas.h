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
  // Cada lazo se puede apagar («no regular»): su salida no enciende por él (motivo
  // `sin_regular`), aunque sus valores se guardan y se validan igual para cuando se vuelva a
  // encender. Solo añade apagado: las salvaguardas, la prueba y el modo manual no cambian.
  bool regula_humedad = true;
  bool regula_co2 = true;
  bool regula_temperatura = true;
  bool regula_renovacion = true;
  // Máximos opcionales (`humedad.maxima_pct` y `temperatura.maxima_c`): 0 es «sin máximo»
  // (null en el JSON). Por encima la caja baja la medida, ventilando, secando o enfriando (control.h). No
  // dependen de `regular`, que solo apaga lo que sube la variable: una caja sin niebla puede
  // tener máximo de humedad.
  double humedad_maxima_pct = 0;
  double temperatura_maxima_c = 0;
  // CO2 mínimo opcional (`co2.minimo_ppm`): por debajo, la válvula de CO2 dosifica (co2.h). 0 es
  // «sin enriquecer» (null en el JSON). Tampoco depende de `regular`.
  int co2_minimo_ppm = 0;
  // Regular la humedad por VPD (`humedad.modo: "vpd"` y `humedad.vpd_objetivo_kpa`, vpd.h): la
  // placa traduce el VPD a una humedad objetivo dentro de los rangos de siempre. De fábrica, por
  // humedad relativa. `humedad_vpd_objetivo_kpa` a 0 es «sin poner» (null en el JSON); con el modo
  // `vpd` hace falta. `humedad_objetivo_pct` se guarda y se valida igual: es con la que regula un
  // firmware anterior.
  bool humedad_por_vpd = false;
  double humedad_vpd_objetivo_kpa = 0;

  bool hay_humedad_maxima() const { return humedad_maxima_pct > 0; }
  bool hay_temperatura_maxima() const { return temperatura_maxima_c > 0; }
};

// Rangos de `humedad.objetivo_pct` y de objetivo ± banda. Los mismos para la humedad equivalente a
// un VPD (vpd.h): el modo `vpd` nunca pide una humedad que no se pudiera poner a mano.
constexpr double HUMEDAD_OBJETIVO_MINIMA_PCT = 30;
constexpr double HUMEDAD_OBJETIVO_MAXIMA_PCT = 98;
constexpr double HUMEDAD_SUELO_BANDA_PCT = 20;
constexpr double HUMEDAD_TECHO_BANDA_PCT = 99;
// Rango de `humedad.vpd_objetivo_kpa`, de 0,05 en 0,05.
constexpr double VPD_OBJETIVO_MINIMO_KPA = 0.1;
constexpr double VPD_OBJETIVO_MAXIMO_KPA = 3.0;

// Banda muerta entre lo más alto a lo que sube el lazo (objetivo + banda) y el máximo: el lazo que
// sube y el que baja no se pelean. Se exige con el lazo que sube encendido (`regular`).
constexpr double HOLGURA_MAXIMO_HUMEDAD_PCT = 2.0;
constexpr double HOLGURA_MAXIMO_TEMPERATURA_C = 1.0;

// Hasta dónde se baja al pasar del máximo: una banda por debajo de él, pero nunca del objetivo si
// su lazo regula (por debajo de él, el que sube volvería a trabajar).
double humedad_de_vuelta(const Consignas& consignas);
double temperatura_de_vuelta(const Consignas& consignas);

bool mismas_consignas(const Consignas& a, const Consignas& b);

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

// --- Lo que un firmware anterior al 0.32.0 no entiende ---
//
// Un firmware anterior rechaza enteras unas consignas guardadas con un campo que no conoce
// (`regular`) o fuera de sus rangos (humedad del 50 %), y volvería a las de fábrica (90 % de
// humedad). Por eso se guardan dos veces: en la clave de siempre, unas que ese firmware
// entiende (consignas_para_anterior()), y las exactas en una clave propia que él no lee
// (serializar_exactas()), atadas a las primeras con su huella. Si al leer la huella no
// cuadra es que un firmware anterior cambió las consignas después: mandan las suyas.

// Las consignas más parecidas que entiende un firmware anterior: lo que se sale de sus rangos
// se lleva al más cercano, y un lazo apagado, a lo que menos hace actuar a su salida (humedad
// 60 ± 10 %, temperatura 10 ± 5 °C, CO2 5000 ppm, renovación de 10 s cada 7200 s). Unas que
// ya entendía salen iguales.
Consignas consignas_para_anterior(const Consignas& consignas);

// El texto de la clave de siempre: consignas_para_anterior() sin los campos `regular`.
std::string serializar_para_anterior(const Consignas& consignas);
// Quita de unas consignas en JSON lo que ese firmware no conoce: `regular`, los máximos, el CO2
// mínimo y el modo `vpd` con su objetivo.
void quitar_nuevos(JsonObject consignas);

// El texto de la clave propia, o vacío si no hace falta (las de siempre ya lo dicen todo). Los
// máximos de humedad y temperatura (0.33.0) van aparte, en `maximos`, y el CO2 mínimo (0.41.0), por lo
// mismo, en `minimos`: el 0.32.0 lee `consignas` de
// esta clave, rechazaría un campo desconocido en ellas y perdería los lazos apagados. El modo
// `vpd` y su objetivo (0.47.0), en `vpd`: del 0.33.0 al 0.46.1 leen `maximos` y `minimos` enteros
// y un campo que no conocen ahí dentro les haría perder los demás.
std::string serializar_exactas(const Consignas& consignas);

// `leidas` son las de la clave de siempre y `texto` el de la clave propia. Si se escribieron
// juntas, pone en `leidas` las exactas y devuelve true; si no, no toca nada.
bool aplicar_exactas(const std::string& texto, Consignas& leidas);

// Lo mismo sobre un objeto JSON ya leído (las consignas de noche de /api/funciones en la NVS):
// quita de `consignas` `humedad.rafaga_s` y `humedad.reposo_s` y los devuelve en `antigua`.
void apartar_rafaga_antigua(JsonObject consignas, RafagaAntigua& antigua);

// Número con un decimal como mucho y sin ceros de relleno ("21.5", "90").
std::string formatear_numero(double valor);

}  // namespace setops
