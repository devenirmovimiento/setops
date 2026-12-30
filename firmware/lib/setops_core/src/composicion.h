// Composición de la estación: qué salidas tiene, qué hace cada una (su función), qué la
// conmuta (un MOSFET, un relé, un relé de estado sólido…), en qué pin va, y en qué pines van
// el flotador, la sonda del sustrato, las de humedad del suelo y el bus I2C. Hasta el 0.20.0 todo eso era fijo y la
// placa solo sabía la polaridad, dando por hecho que «activa a nivel bajo» era un relé y lo
// demás un MOSFET; un relé activo a nivel alto (el KY-019) quedaba como MOSFET y podía recibir
// el PWM del ventilador. El tipo de conmutador decide si una salida se puede regular por PWM:
// solo un MOSFET activo a nivel alto. Lógica pura (sin Arduino). Contrato: docs/api.md,
// «/api/composicion».
//
// Se guarda en su propia clave de la NVS (`compos`), nunca dentro de `ajustes` ni `consignas`:
// un firmware anterior que vuelva tras una reversión leería un campo desconocido en los ajustes
// y caería a los de fábrica. La polaridad de las cuatro salidas de siempre sigue en su clave
// (`sal_bajo`, polaridad.h) y si hay calentador, en los ajustes (`calentador_instalado`): una
// sola fuente por dato. La de las salidas añadidas va aquí.
//
// Desde el 0.31.0 las cuatro de siempre y el SCD40 se pueden declarar no instalados: una
// salida no instalada no se configura ni se conmuta nunca, no cuenta como fallo y deja libre
// su pin; sin SCD40 no hay fallo de CO2 ni lazo de CO2. El sensor de temperatura y humedad es
// obligatorio, sea del modelo que sea (`modelo_clima`, desde el 0.38.0). Lo que falta
// se guarda en `ausentes` (los atomizadores, el ventilador y `scd40`); el calentador sigue en
// los ajustes, que un firmware anterior también obedece, y `salidas[3].instalada` es su copia.
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>
#include <vector>

#include "clima.h"      // ModeloClima
#include "consignas.h"  // DetalleError
#include "funcion.h"
#include "pines.h"
#include "prueba.h"  // Actuador
#include "suelo.h"   // MAX_SONDAS_SUELO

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

// Qué aparato mueve una salida de frío (`aparato`): con compresor, o cualquier otro.
constexpr const char* ID_COMPRESOR = "compresor";
constexpr const char* ID_OTRO = "otro";

const char* id_conmutador(Conmutador conmutador);
// false si el texto no es un id conocido.
bool conmutador_desde_id(const std::string& id, Conmutador& conmutador);

// Si una salida con ese conmutador y esa polaridad se puede regular por PWM.
constexpr bool admite_pwm(Conmutador conmutador, bool activo_bajo) {
  return conmutador == Conmutador::Mosfet && !activo_bajo;
}

// Las cuatro salidas de siempre, en el orden de la API: atomizador_a, atomizador_b,
// ventilador, calentador. Ocupan siempre las posiciones 0 a 3.
constexpr const char* const IDS_SALIDAS_FIJAS[SALIDAS_FIJAS] = {"atomizador_a", "atomizador_b",
                                                                "ventilador", "calentador"};
constexpr Actuador ACTUADORES_FIJOS[SALIDAS_FIJAS] = {Actuador::AtomizadorA, Actuador::AtomizadorB,
                                                      Actuador::Ventilador, Actuador::Calentador};
constexpr int INDICE_VENTILADOR = 2;
constexpr int INDICE_CALENTADOR = 3;

// La posición de un id de las cuatro de siempre; -1 si no es ninguna.
int indice_salida(const std::string& id);

// Si `id` vale para una salida añadida: `[a-z][a-z0-9_]{1,15}` y no es de las cuatro de
// siempre ni un nombre que ya usa la API (un sensor de `fallos` o una columna del historial).
bool id_salida_valido(const std::string& id);

// Una salida de la composición.
struct SalidaConfigurada {
  std::string id;
  Funcion funcion = Funcion::Humedad;
  Conmutador conmutador = Conmutador::SinDeclarar;
  // Solo las añadidas: la de las cuatro de siempre está en `sal_bajo` (polaridad.h).
  bool activo_bajo = false;
  int pin = -1;
  // Solo las de humedad: contacto en paralelo con el botón de una placa de atomizador que
  // pide pulsarlo tras recibir alimentación (atomizador.h). -1 = sin pulso.
  int pin_pulso = -1;
  // Si está montada. Una de las cuatro de siempre que no lo está no usa su pin (usos_pin() no
  // lo cuenta y src/salidas.cpp no lo configura): `pin` es solo el que tomaría al volver a
  // instalarla. El del calentador es copia del ajuste `calentador_instalado`. Una añadida no
  // instalada sigue reservando su pin (para liberarlo, se quita).
  bool instalada = true;
  // Pide uno de los MAX_PWM canales PWM: 1 sí, 0 no, -1 sin decir (lo de fábrica de su función).
  // Se lee con pide_pwm(). Solo cuenta en una función regulable (funcion.h) y con un conmutador
  // que lo admite (admite_pwm()): un relé no recibe PWM nunca, lo pida o no.
  int8_t pide_pwm = -1;
  // Solo las de luz: un foco que calienta la caja. Con el SHT45 caído se apaga (control.h).
  bool calienta = false;
  // Solo las de frío: lleva un compresor, con sus mínimos encendido y apagado (frio.h). De fábrica
  // sí: es lo que no estropea ningún aparato si la persona no lo ha dicho.
  bool compresor = true;
};

// Si la salida pide PWM, dicho por la persona o por lo de fábrica de su función.
bool pide_pwm(const SalidaConfigurada& salida);

bool operator==(const SalidaConfigurada& a, const SalidaConfigurada& b);
inline bool operator!=(const SalidaConfigurada& a, const SalidaConfigurada& b) {
  return !(a == b);
}

// Los pines con los que sale la placa de fábrica (firmware/include/config.h, docs/hardware.md).
// src/ los rellena desde config.h; los valores de aquí son los mismos, para los tests.
struct PinesFabrica {
  int atomizador_a = 25;
  int atomizador_b = 26;
  int ventilador = 27;
  int calentador = 33;
  // -1 = atomizadores sin pulso (lo de fábrica).
  int pulso_atomizador_a = -1;
  int pulso_atomizador_b = -1;
  int deposito = 32;
  int sustrato = 4;
  int sda = 21;
  int scl = 22;
};

struct Composicion {
  // La de fábrica con los pines de PinesFabrica.
  Composicion();

  // Cuántas salidas hay: SALIDAS_FIJAS más las añadidas, hasta MAX_SALIDAS.
  int cuantas = SALIDAS_FIJAS;
  // Las cuatro de siempre en 0 a 3 (id y función fijos), las añadidas detrás.
  SalidaConfigurada salidas[MAX_SALIDAS];
  int pin_deposito = 32;  // flotador del depósito (ajuste `deposito_sensor`)
  int pin_sustrato = 4;   // sonda DS18B20 (ajuste `sonda_sustrato`)
  // Sondas de humedad del suelo (suelo.h), en un pin del ADC1. -1 = la caja no la lleva.
  int pin_suelo[MAX_SONDAS_SUELO] = {-1, -1};
  // Flotador de la bandeja (riego.h): cierra a masa en seco y abre con agua, así que un cable
  // suelto se lee como agua y no se riega. -1 = la caja no lo lleva.
  int pin_bandeja = -1;
  int pin_sda = 21;
  int pin_scl = 22;
  // Si la caja lleva el SCD40. Sin él no se le habla, no da fallo y el lazo no mira el CO2.
  bool scd40_instalado = true;
  // Qué sensor de temperatura y humedad lleva (clima.h). No se puede declarar ausente.
  ModeloClima modelo_clima = ModeloClima::Sht45;
  // El segundo sensor de temperatura y humedad (clima_2.h), opcional y solo informativo: su
  // modelo y dónde está. Va en el mismo bus, en una dirección que el principal no use.
  SegundoClima clima_2;
};

bool operator==(const Composicion& a, const Composicion& b);
inline bool operator!=(const Composicion& a, const Composicion& b) { return !(a == b); }

Composicion composicion_de_fabrica(const PinesFabrica& pines = PinesFabrica());

// La posición de la salida con ese id; -1 si no hay ninguna.
int indice_salida(const Composicion& composicion, const std::string& id);
// Si la salida `i` se activa con el pin a nivel bajo: la de las cuatro de siempre según la
// máscara `sal_bajo`, la añadida según la composición.
bool salida_activa_bajo(const Composicion& composicion, uint8_t activas_bajo, int i);
// Si la salida `i` se regula por PWM: lo pide y tiene un conmutador que lo admite. Como
// mucho MAX_PWM (validar_composicion); si con la polaridad hubiera más, las de detrás van
// todo o nada (src/salidas.cpp).
bool salida_con_pwm(const Composicion& composicion, uint8_t activas_bajo, int i);
// Los pines que usa la composición, con su campo de la API. Los de una de las cuatro de
// siempre que no está instalada no cuentan.
std::vector<UsoPin> usos_pin(const Composicion& composicion);

// Comprueba lo que no puede pasar nunca: las cuatro de siempre en su sitio, ids válidos y sin
// repetir, funciones que este firmware controla, pulso solo en las de humedad, pines válidos
// (pines.h) y sin repetir. Apunta los errores con su campo; true si no hay ninguno.
bool validar_composicion(const Composicion& composicion, std::vector<DetalleError>& errores);

// Con qué composición arranca la placa.
// - Sin ninguna guardada (primer arranque de un firmware con composición): la de fábrica, con
//   el conmutador de las cuatro de siempre deducido de lo que ya había sin cambiar ningún
//   nivel de pin ni lo que hace hoy el ventilador: lo activo a nivel bajo es un relé (hasta el
//   0.20.0 no podía ser otra cosa); el ventilador activo a nivel alto con la potencia por
//   debajo del 100 % era un MOSFET con PWM y sigue siéndolo; lo demás queda `sin_declarar`,
//   que no se regula (al 100 % el PWM y la salida digital dejan el mismo nivel fijo). `guardar`
//   pide dejarla escrita.
// - Con una guardada que se entiende (también la del 0.21.0 sin pines, que toma los de
//   fábrica): esa.
// - Con una guardada que no se entiende: la misma deducción, sin salidas añadidas (sus pines
//   se quedan en alta impedancia) e `invalida`, que /api/estado cuenta en `fallos`. No se
//   sobrescribe: la arregla un PUT /api/composicion.
struct ComposicionArranque {
  Composicion composicion;
  bool guardar = false;
  bool invalida = false;
};
ComposicionArranque composicion_de_arranque(bool hay_guardada, const std::string& guardada,
                                            uint8_t activas_bajo, int ventilador_potencia_pct,
                                            const PinesFabrica& fabrica = PinesFabrica(),
                                            bool calentador_instalado = true);

// Para la NVS: {"v":2,"conmutadores":{"atomizador_a":"rele",...},"fijas":{"atomizador_a":
// {"pin":25,"pulso":-1},...},"extras":[{"id":...,"funcion":...,"conmutador":...,
// "activo_bajo":...,"pin":...,"pulso":...,"instalada":...}],"sensores":{"deposito":32,
// "sustrato":4,"sda":21,"scl":22,"suelo_1":34},"ausentes":["atomizador_a","scd40"]}. `conmutadores` es la
// forma del 0.21.0 sin pines; `ausentes` (0.31.0) solo va si falta algo, y un firmware
// anterior no lo lee: da todo por instalado. `pide_pwm` (en `fijas.ventilador` y en `extras`) y
// `calienta` (en `extras`), del 0.34.0, solo van si no son lo de fábrica; un firmware anterior
// tampoco los lee: regula la extracción y la luz va todo o nada, solo por su horario.
// `sensores.suelo_1` y `suelo_2` (0.36.0) solo van si la caja lleva esa sonda, y `bandeja`
// (0.37.0), si lleva ese flotador. Una salida de `riego` (0.37.0) invalida la composición en un
// firmware anterior: las añadidas quedan sin configurar, en alta impedancia. `sensores.clima`
// (0.38.0) es el modelo del sensor de temperatura y humedad y solo va si no es el SHT45; un
// firmware anterior no lo lee, le habla como a un SHT45 y lo da por caído: nada moja ni calienta.
// `extras_nuevas` (0.39.0) solo va si hay alguna añadida de una función posterior al 0.38.0 (hoy,
// `secado` y, desde el 0.40.0, `frio`, con su `aparato`): como en `extras`, con su `sitio` entre las añadidas. Un firmware anterior no la lee y
// conserva todo lo demás; el pin de esa salida queda sin configurar, en alta impedancia.
// `sensores.clima_2` (0.48.0, `{"modelo":"sht31","sitio":"caja"}`) solo va si la caja lleva el
// segundo sensor; un firmware anterior no lo lee y no le habla. Uno que no se entienda (un modelo de
// un firmware posterior) se da por no instalado: de él no depende nada.
std::string serializar_composicion(const Composicion& composicion);
// Lee la de la NVS. Tolerante con lo que no conoce de nivel superior (claves de un firmware
// posterior se ignoran) y con lo que falta (los pines que no estén, los de `fabrica`); false,
// sin tocar `resultado`, si no es un objeto, un dato conocido trae un valor que no vale o el
// resultado no pasa validar_composicion() (una salida añadida de una función que este firmware
// no controla, por ejemplo).
// `calentador_instalado` es el ajuste: la composición guardada no lo dice.
bool composicion_desde_texto(const std::string& texto, Composicion& resultado,
                             const PinesFabrica& fabrica = PinesFabrica(),
                             bool calentador_instalado = true);

// Combina un PUT /api/composicion con lo actual (docs/api.md): parcial por id de salida; una
// salida con un id nuevo se crea (con `funcion` y `pin`), una añadida con `null` se quita; y
// `sensores` e `i2c` cambian sus pines; `instalada` vale para cualquier salida y
// `sensores.scd40.instalado` para el SCD40, `sensores.sht45.modelo` para el de temperatura y
// humedad y `sensores.clima_2` (`instalado`, `modelo`, `sitio`) para el segundo. Todo o nada: true y rellena `composicion` y
// `activas_bajo` solo si no hay ningún error. Rechaza campos desconocidos, funciones que este
// firmware aún no controla, más de MAX_SALIDAS salidas o de MAX_PWM con PWM, y lo que no pase
// validar_composicion().
bool combinar_composicion(const Composicion& actual, uint8_t activas_bajo_actual,
                          JsonObjectConst cambios, Composicion& composicion,
                          uint8_t& activas_bajo, std::vector<DetalleError>& errores);

// Lo que GET /api/composicion cuenta de cada salida además de lo guardado.
struct SalidaComposicion {
  // Se regula por PWM ahora mismo (lo que se configuró al arrancar).
  bool pwm = false;
};

// `salidas`: composicion.cuantas elementos, en el orden de la composición.
void composicion_a_json(const Composicion& composicion, uint8_t activas_bajo,
                        const SalidaComposicion* salidas, JsonObject destino);

}  // namespace setops
