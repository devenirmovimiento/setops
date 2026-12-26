// Sondas opcionales de humedad del suelo: hasta dos, capacitivas y analógicas, cada una en un
// pin del ADC1 (`sensores.suelo_1.pin` y `sensores.suelo_2.pin` de /api/composicion). No es la
// sonda `sustrato`, que mide temperatura. Son solo informativas: no entran en `EntradasControl`
// y ningún actuador las mira. Aquí viven el filtro de la ráfaga de muestras, la detección de una
// sonda suelta o con una lectura imposible, la calibración de dos puntos y el ritmo de medir sin
// bloquear. Lógica pura (sin Arduino): el ADC lo lee src/sondas_suelo.cpp.
//
// Una sonda capacitiva da más tensión cuanto más seco: al aire, su punto seco; en agua, el
// mojado. Cada una es distinta, así que sin calibrar no hay porcentaje.
#pragma once

#include <ArduinoJson.h>

#include <stdint.h>

#include <string>
#include <vector>

#include "consignas.h"  // DetalleError
#include "sensores.h"

namespace setops {

constexpr int MAX_SONDAS_SUELO = 2;

// Ids estables de la API: `sensores.<id>` en /api/estado, /api/placa y /api/composicion, y
// `sensor` en `fallos`.
constexpr const char* const IDS_SONDAS_SUELO[MAX_SONDAS_SUELO] = {"suelo_1", "suelo_2"};
// La posición de un id; -1 si no es el de una sonda de suelo.
int indice_sonda_suelo(const std::string& id);

namespace suelo {
// Muestras de cada medida, una por vuelta de loop() y separadas al menos MUESTRA_MS: la ráfaga
// dura más de tres periodos de la red (50 Hz), y el zumbido que recoge un cable al aire se ve
// como dispersión.
constexpr int MUESTRAS = 15;
constexpr uint32_t MUESTRA_MS = 5;
// Como la sonda del sustrato: tres medidas malas seguidas son 15 s, dentro de EDAD_MAXIMA_S.
constexpr uint32_t PERIODO_MS = 5000;
// Por debajo no hay sonda: sin alimentación o suelta, la resistencia de 1 MΩ a masa deja el pin
// a 0 V, que el ADC del ESP32 lee como unos 142 mV. Una sonda en agua no baja de 800 mV.
constexpr int MINIMA_MV = 300;
// Por encima, la señal está en corto con 3V3 (el ADC se satura hacia los 3100 mV).
constexpr int MAXIMA_MV = 3000;
// Diferencia máxima dentro de la ráfaga, sin contar las DESCARTADAS más altas y más bajas (los
// picos sueltos de la WiFi). Un pin al aire se mueve mucho más.
constexpr int DISPERSION_MAXIMA_MV = 300;
constexpr int DESCARTADAS = 2;
// Entre el punto seco y el mojado tiene que haber al menos esto: menos es una sonda que no se
// ha metido en el agua.
constexpr int SEPARACION_MINIMA_MV = 300;
// Cuánto puede salirse la lectura de los dos puntos, en tanto por ciento de su separación. Hasta
// ahí vale y se queda en 0 o 100 %; más allá es una lectura imposible.
constexpr int MARGEN_PCT = 25;
}  // namespace suelo

// La mediana de la ráfaga, en milivoltios. SinRespuesta si no hay sonda (por debajo de
// MINIMA_MV) o el pin está al aire (demasiada dispersión); FueraDeRango por encima de MAXIMA_MV.
// `mediana_mv` se rellena siempre.
CodigoFallo filtrar_suelo(const int muestras[suelo::MUESTRAS], int& mediana_mv);

// Los dos puntos de una sonda, en milivoltios. Sin calibrar, los dos a 0.
struct CalibracionSuelo {
  int seco_mv = 0;
  int mojado_mv = 0;

  bool hecha() const { return seco_mv > 0 && mojado_mv > 0; }
  bool operator==(const CalibracionSuelo& otra) const {
    return seco_mv == otra.seco_mv && mojado_mv == otra.mojado_mv;
  }
  bool operator!=(const CalibracionSuelo& otra) const { return !(*this == otra); }
};

struct CalibracionesSuelo {
  CalibracionSuelo sondas[MAX_SONDAS_SUELO];

  bool operator==(const CalibracionesSuelo& otra) const {
    for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
      if (sondas[i] != otra.sondas[i]) return false;
    }
    return true;
  }
  bool operator!=(const CalibracionesSuelo& otra) const { return !(*this == otra); }
};

// Humedad en % con un decimal: 0 en el punto seco, 100 en el mojado. Solo con calibracion.hecha().
double humedad_suelo(int lectura_mv, const CalibracionSuelo& calibracion);
// La lectura se sale de los dos puntos más de MARGEN_PCT. Sin calibrar, nunca.
bool lectura_imposible(int lectura_mv, const CalibracionSuelo& calibracion);

// {"suelo_1":{"seco_mv":2750,"mojado_mv":1300},"suelo_2":null}: la respuesta de
// /api/calibracion/suelo y lo que se guarda en la NVS.
void calibraciones_a_json(const CalibracionesSuelo& calibraciones, JsonObject destino);
std::string serializar_calibraciones(const CalibracionesSuelo& calibraciones);
// Lee las de la NVS. false, sin tocar `resultado`, si no es un objeto; una sonda cuya calibración
// no vale se queda sin calibrar (sin porcentaje, nunca uno falso).
bool calibraciones_desde_texto(const std::string& texto, CalibracionesSuelo& resultado);
// Combina un PUT /api/calibracion/suelo: por sonda, los dos puntos juntos o null para borrarla.
// Todo o nada.
bool combinar_calibraciones(const CalibracionesSuelo& actuales, JsonObjectConst cambios,
                            CalibracionesSuelo& resultado, std::vector<DetalleError>& errores);

// Ritmo, filtro y seguimiento de una sonda. No decide nada sobre los actuadores.
class SondaSuelo {
 public:
  // Hay que llamarlo en cada vuelta de loop(). `instalada`: la composición del arranque le da un
  // pin; con false lo olvida todo menos la calibración. true = toca tomar una muestra ya y
  // pasarla a muestra().
  bool atender(bool instalada, uint32_t ahora_ms, uint32_t ahora_s);
  void muestra(int mv, uint32_t ahora_s);
  // Pone la calibración. Si cambia, la lectura anterior deja de valer y se mide otra vez ya.
  void calibrar(const CalibracionSuelo& calibracion, uint32_t ahora_s);

  bool instalada() const { return instalada_; }
  const CalibracionSuelo& calibracion() const { return calibracion_; }
  const SeguimientoSensor& seguimiento() const { return seguimiento_; }
  // La mediana de la última ráfaga, valga o no: es lo que se mira al calibrar y para saber qué
  // le pasa a una sonda que falla. false si aún no ha terminado ninguna.
  bool lectura_mv(int& mv) const;
  // La humedad de la última medida válida. false si la sonda no está bien o no está calibrada:
  // quien la use no tiene que mirar nada más.
  bool humedad_pct(uint32_t ahora_s, double& pct) const;

 private:
  bool instalada_ = false;
  CalibracionSuelo calibracion_;
  // Empieza una ráfaga en la vuelta siguiente, sin esperar al periodo.
  bool medir_ya_ = false;
  bool en_rafaga_ = false;
  uint32_t rafaga_ms_ = 0;
  uint32_t muestra_ms_ = 0;
  int cuantas_ = 0;
  int muestras_[suelo::MUESTRAS] = {0};
  bool hay_lectura_ = false;
  int lectura_mv_ = 0;
  int valida_mv_ = 0;
  SeguimientoSensor seguimiento_;
};

}  // namespace setops
