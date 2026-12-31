// Dos sensores de clima que no coinciden (capacidad `desacuerdo_clima`).
//
// Con el segundo sensor de temperatura y humedad declarado con sitio `caja` (clima_2.h) la caja
// puede ver que uno de los dos miente, pero no cuál. Decisión de la persona (30-dic-2026,
// docs/especies-delicadas.md, decisión 8, opción c): seguir regulando con el principal, pero sin
// encender lo que moja o calienta si cualquiera de los dos lo desaconseja.
//
// Cada variable se compara por separado. Si la humedad (o la temperatura) de los dos se lleva más
// de lo que admiten juntos según su hoja de datos, hacia el mismo lado y durante ESPERA_S
// seguidos, esa variable pasa a «sensores en desacuerdo». Mientras dure, los atomizadores (o los
// calentadores) solo encienden si el principal lo pide como siempre **y** el segundo está por
// debajo del objetivo, y se apagan en cuanto cualquiera de los dos llega a su punto de apagado
// (motivo `sensores_en_desacuerdo`). Un desacuerdo de humedad no frena el calentador ni al revés.
//
// **Solo quita encendidos.** El segundo sensor no enciende nada, no sustituye al principal (con
// el principal caído todo se apaga como siempre) y no alarga ningún tiempo. La ventilación, el
// frío, el deshumidificador, el CO2, el riego y los máximos no lo miran. El modo manual y la prueba
// de salidas tampoco: los pide una persona. Sin segundo sensor, con él caído, saturado, con la
// lectura vieja o declarado fuera de la caja no hay comparación y el lazo hace exactamente lo de
// siempre. Vive en RAM: tras un reinicio hace falta otra vez la espera entera.
// Lógica pura (sin Arduino). Contrato: docs/api.md.
#pragma once

#include <stdint.h>

#include "clima.h"

namespace setops {

namespace desacuerdo {
// Lo que tiene que durar la diferencia, sin interrupción y hacia el mismo lado, para darla por
// sostenida: un pico (la puerta abierta, una ráfaga de niebla que llega antes a un sensor que al
// otro) no dura diez minutos.
constexpr uint32_t ESPERA_S = 600;
// Y lo que tienen que llevar coincidiendo otra vez para dejar de estar en desacuerdo.
constexpr uint32_t ESPERA_VUELTA_S = 120;
// Para volver a coincidir, la diferencia ha de bajar esto por debajo del umbral.
constexpr double HISTERESIS_HUMEDAD_PCT = 1.0;
constexpr double HISTERESIS_TEMPERATURA_C = 0.2;
// Por encima de esta humedad los sensores capacitivos se desvían con las horas de forma
// reversible (la hoja de datos del SHT45 admite hasta +3 % tras 60 h): con los dos ahí arriba, ese
// desvío se suma al umbral. Las mismas cifras que la web (web/src/lib/contraste-clima.ts).
constexpr double HUMEDAD_ALTA_PCT = 80.0;
constexpr double DERIVA_HUMEDAD_ALTA_PCT = 3.0;
// Dos sensores a pocos centímetros no están exactamente en el mismo aire.
constexpr double MARGEN_SITIO_C = 0.5;

// Exactitud de cada modelo según su hoja de datos (± puntos de humedad, ± °C).
double exactitud_humedad_pct(ModeloClima modelo);
double exactitud_temperatura_c(ModeloClima modelo);
// A partir de qué diferencia discrepan: la suma de las dos exactitudes, más la deriva con los dos
// por encima de HUMEDAD_ALTA_PCT (humedad) o más el margen del sitio (temperatura).
double umbral_humedad_pct(ModeloClima principal, ModeloClima segundo, double humedad_principal_pct,
                          double humedad_segundo_pct);
double umbral_temperatura_c(ModeloClima principal, ModeloClima segundo);
}  // namespace desacuerdo

// Si una variable de los dos sensores discrepa de forma sostenida. Entra tras ESPERA_S seguidos
// con la diferencia por encima del umbral y hacia el mismo lado (una lectura dentro del umbral, o
// hacia el otro lado, vuelve a empezar la cuenta); sale tras ESPERA_VUELTA_S seguidos con la
// diferencia en `umbral − histeresis` o menos.
class DetectorDesacuerdo {
 public:
  void comparar(double principal, double segundo, double umbral, double histeresis,
                uint32_t ahora_s);
  // Sin lecturas que comparar: como si no hubiera segundo sensor.
  void olvidar() { *this = DetectorDesacuerdo(); }
  bool en_desacuerdo() const { return en_desacuerdo_; }

 private:
  bool en_desacuerdo_ = false;
  // Hacia dónde se va el segundo mientras se cuenta: +1 por encima, −1 por debajo, 0 coinciden.
  int lado_ = 0;
  uint32_t desde_s_ = 0;
  bool coinciden_ = false;
  uint32_t coinciden_desde_s_ = 0;
};

// Lo que pediría el segundo sensor para una variable que hay que subir: pide por debajo del
// objetivo y deja de pedir al llegar al punto de apagado del principal. Entre medias se queda como
// estaba; recién creado u olvidado, no pide. Nunca enciende nada: solo sirve para negar.
class PeticionSegundo {
 public:
  void mirar(double valor, double objetivo, double apagado);
  void olvidar() { pide_ = false; }
  bool pide() const { return pide_; }

 private:
  bool pide_ = false;
};

// Una variable en el último ciclo del lazo. En `float` y con los dos bool juntos: va dos veces en
// cada Instantanea, que las peticiones llevan en la pila (README.md, «Pila»), y se publica con un
// decimal.
struct DesacuerdoVariable {
  // En desacuerdo sostenido.
  bool en_desacuerdo = false;
  // En este ciclo el principal pide y no se enciende porque el segundo no lo pide.
  bool frena = false;
  // Segundo − principal, y el umbral que se le ha aplicado.
  float diferencia = 0;
  float umbral = 0;
};

// Lo comparado en el último ciclo del lazo (el grupo `desacuerdo_clima` de GET /api/estado).
struct EstadoDesacuerdo {
  // Hay comparación: el principal y el segundo, en la caja, dan lecturas válidas. Sin ella lo
  // demás no vale y el lazo decide como siempre.
  bool hay = false;
  DesacuerdoVariable humedad;
  DesacuerdoVariable temperatura;
};

}  // namespace setops
