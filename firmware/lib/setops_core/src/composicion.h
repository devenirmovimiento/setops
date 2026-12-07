// Composición de la estación: qué conmuta cada salida (un MOSFET, un relé, un relé de estado
// sólido…), aparte de su polaridad. Hasta el 0.20.0 la placa solo sabía la polaridad y daba
// por hecho que «activa a nivel bajo» era un relé y lo demás un MOSFET; un relé activo a
// nivel alto (el KY-019) quedaba como MOSFET y podía recibir el PWM del ventilador. El tipo
// de conmutador decide si una salida se puede regular por PWM: solo un MOSFET activo a nivel
// alto. Lógica pura (sin Arduino). Contrato: docs/api.md, «/api/composicion».
//
// Se guarda en su propia clave de la NVS (`compos`), nunca dentro de `ajustes`: un firmware
// anterior que vuelva tras una reversión leería un campo desconocido en los ajustes y caería
// a los de fábrica. La polaridad sigue en su clave (`sal_bajo`, polaridad.h).
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>
#include <vector>

#include "consignas.h"  // DetalleError
#include "prueba.h"     // Actuador

namespace setops {

enum class Conmutador : uint8_t {
  // La persona no ha dicho qué hay montado. No se regula por PWM: va todo o nada.
  SinDeclarar,
  // MOSFET de canal N de nivel lógico (o un módulo con él). El único que admite PWM, y solo
  // activo a nivel alto.
  Mosfet,
  // Módulo de relé electromecánico (KY-019, relés de un canal…), activo a nivel alto o bajo.
  // Nunca PWM: no conmuta a 25 kHz.
  Rele,
  // Relé de estado sólido. Tampoco PWM: los de alterna conmutan en el paso por cero y los de
  // continua baratos no siguen 25 kHz.
  Ssr,
};

// Ids estables de la API y de la NVS.
constexpr const char* ID_SIN_DECLARAR = "sin_declarar";
constexpr const char* ID_MOSFET = "mosfet";
constexpr const char* ID_RELE = "rele";
constexpr const char* ID_SSR = "ssr";

const char* id_conmutador(Conmutador conmutador);
// false si el texto no es un id conocido.
bool conmutador_desde_id(const std::string& id, Conmutador& conmutador);

// Si una salida con ese conmutador y esa polaridad se puede regular por PWM.
constexpr bool admite_pwm(Conmutador conmutador, bool activo_bajo) {
  return conmutador == Conmutador::Mosfet && !activo_bajo;
}

// Las cuatro salidas de siempre, en el orden de la API: atomizador_a, atomizador_b,
// ventilador, calentador.
constexpr int SALIDAS_FIJAS = 4;
constexpr const char* const IDS_SALIDAS_FIJAS[SALIDAS_FIJAS] = {"atomizador_a", "atomizador_b",
                                                                "ventilador", "calentador"};
constexpr Actuador ACTUADORES_FIJOS[SALIDAS_FIJAS] = {Actuador::AtomizadorA, Actuador::AtomizadorB,
                                                      Actuador::Ventilador, Actuador::Calentador};
constexpr int INDICE_VENTILADOR = 2;

// La posición de un id de salida en IDS_SALIDAS_FIJAS; -1 si no es ninguna.
int indice_salida(const std::string& id);

struct Composicion {
  Conmutador conmutador[SALIDAS_FIJAS] = {Conmutador::SinDeclarar, Conmutador::SinDeclarar,
                                          Conmutador::SinDeclarar, Conmutador::SinDeclarar};
};

bool operator==(const Composicion& a, const Composicion& b);
inline bool operator!=(const Composicion& a, const Composicion& b) { return !(a == b); }

// Con qué composición arranca la placa. Si hay una guardada y se entiende, es esa. Si no
// (primer arranque de un firmware con composición, o la guardada no vale), se deduce de lo
// que ya había sin cambiar ningún nivel de pin ni lo que hace hoy el ventilador:
// - lo activo a nivel bajo es un relé (hasta ahora no podía ser otra cosa);
// - el ventilador activo a nivel alto con la potencia por debajo del 100 % era un MOSFET con
//   PWM, y sigue siéndolo;
// - lo demás queda `sin_declarar`, que no se regula: al 100 % el PWM y la salida digital
//   dejan el mismo nivel fijo en el pin.
// `guardar` pide dejarla escrita.
struct ComposicionArranque {
  Composicion composicion;
  bool guardar = false;
};
ComposicionArranque composicion_de_arranque(bool hay_guardada, const std::string& guardada,
                                            uint8_t activas_bajo, int ventilador_potencia_pct);

// Para la NVS: {"v":1,"conmutadores":{"atomizador_a":"rele",...}}.
std::string serializar_composicion(const Composicion& composicion);
// Lee la de la NVS. Tolerante con lo que no conoce (claves o salidas de un firmware
// posterior se ignoran); false, sin tocar `resultado`, si el texto no es un objeto o un
// conmutador conocido trae un valor que no lo es.
bool composicion_desde_texto(const std::string& texto, Composicion& resultado);

// Combina un PUT /api/composicion (`{"salidas":{"<id>":{"conmutador":"rele","activo_bajo":false}}}`,
// parcial) con lo actual. Todo o nada: true y rellena `composicion` y `activas_bajo` solo si
// no hay ningún error. Rechaza ids de salida y campos desconocidos.
bool combinar_composicion(const Composicion& actual, uint8_t activas_bajo_actual,
                          JsonObjectConst cambios, Composicion& composicion,
                          uint8_t& activas_bajo, std::vector<DetalleError>& errores);

// Lo que GET /api/composicion cuenta de cada salida además de lo guardado.
struct SalidaComposicion {
  int pin = -1;
  bool instalada = true;
  // Se regula por PWM ahora mismo (lo que se configuró al arrancar).
  bool pwm = false;
};

// `salidas`: SALIDAS_FIJAS elementos, en el orden de IDS_SALIDAS_FIJAS.
void composicion_a_json(const Composicion& composicion, uint8_t activas_bajo,
                        const SalidaComposicion* salidas, JsonObject destino);

}  // namespace setops
