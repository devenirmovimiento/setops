// Historial de lecturas de la estación para GET /api/historial (docs/api.md): una muestra
// por minuto de las últimas 24 h en un búfer circular en RAM, para que el histórico no
// dependa de que la web esté encendida. No va a la flash: un reinicio lo vacía.
// Lógica pura (sin Arduino), con tests nativos; src/main.cpp le da las muestras.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include <string>
#include <vector>

#include "funcion.h"

namespace setops {

// Cada cuánto se guarda una muestra y cuántas caben: 24 h.
constexpr uint32_t PERIODO_HISTORIAL_S = 60;
constexpr size_t CAPACIDAD_HISTORIAL = 1440;
// Muestras por respuesta de GET /api/historial, como mucho. Con la fila más larga posible
// (FILA_HISTORIAL_MAXIMA) el cuerpo no pasa de RESPUESTA_HISTORIAL_MAXIMA.
constexpr size_t LIMITE_HISTORIAL = 240;
// 56 con las cuatro salidas de siempre, 5 más («,0.55») por cada añadida y 13 («,-12.34,100.5»)
// del segundo sensor de clima.
constexpr size_t FILA_HISTORIAL_MAXIMA = 56 + 5 * MAX_EXTRAS + 13;
constexpr size_t RESPUESTA_HISTORIAL_MAXIMA = 512 + LIMITE_HISTORIAL * FILA_HISTORIAL_MAXIMA;

// Una muestra: lo que pasó en el minuto que termina en `uptime_s`. Temperatura, humedad
// y CO2 son la media de las lecturas válidas de ese minuto (las que usa el lazo: T y HR
// del SHT45, CO2 del SCD40); lo que no se pudo medir en todo el minuto no se tiene. De
// cada actuador, la fracción del minuto que estuvo encendido, de 0 a 1; las salidas añadidas
// van en `extras`, en el orden de la composición del arranque. `temperatura_2_c` y `humedad_2_pct`
// son la media del segundo sensor de clima (clima_2.h), ya corregida; sin él no se tienen nunca.
struct MuestraHistorial {
  uint32_t uptime_s = 0;
  bool hay_temperatura = false;
  double temperatura_c = 0;
  bool hay_humedad = false;
  double humedad_pct = 0;
  bool hay_co2 = false;
  int co2_ppm = 0;
  bool hay_clima_2 = false;
  double temperatura_2_c = 0;
  double humedad_2_pct = 0;
  double atomizador_a = 0;
  double atomizador_b = 0;
  double ventilador = 0;
  double calentador = 0;
  double extras[MAX_EXTRAS] = {};
};

// Búfer circular de CAPACIDAD_HISTORIAL muestras en memoria estática (sin `new`): cada
// una ocupa 24 bytes en enteros escalados (décimas de grado y de punto de humedad de los dos
// sensores de clima, ppm y tantos por ciento de cada una de las MAX_SALIDAS salidas), así que todo
// el historial son 33,8 KiB. Eran 20 bytes y 28,1 KiB hasta el 0.48.0: los 4 de más son del segundo
// sensor de clima, lo lleve la caja o no. Lleno, cada muestra nueva pisa la más vieja.
class Historial {
 public:
  // Guarda la muestra con la resolución del búfer. Una que no sea posterior a la última
  // guardada se ignora: el búfer va siempre en orden de `uptime_s`.
  void anadir(const MuestraHistorial& muestra);
  size_t tamano() const { return cuantas_; }
  // La muestra `i`, con 0 la más vieja; `i` tiene que ser menor que tamano().
  MuestraHistorial muestra(size_t i) const;
  // Índice de la primera muestra con `uptime_s` mayor o igual que `desde_s`; tamano() si
  // no hay ninguna.
  size_t primera_desde(uint32_t desde_s) const;

 private:
  struct Empaquetada {
    uint32_t uptime_s;
    int16_t temperatura_decimas;  // INT16_MIN = sin dato
    uint16_t humedad_decimas;     // UINT16_MAX = sin dato
    uint16_t co2_ppm;             // UINT16_MAX = sin dato
    int16_t temperatura_2_decimas;  // el segundo sensor de clima; INT16_MIN = sin dato
    uint16_t humedad_2_decimas;     // UINT16_MAX = sin dato
    // Atomizador A, atomizador B, ventilador, calentador y las añadidas.
    uint8_t encendido_pct[MAX_SALIDAS];
  };
  static_assert(sizeof(Empaquetada) <= 24, "cada muestra del historial cabe en 24 bytes");

  const Empaquetada& en(size_t i) const { return datos_[(inicio_ + i) % CAPACIDAD_HISTORIAL]; }

  Empaquetada datos_[CAPACIDAD_HISTORIAL] = {};
  size_t inicio_ = 0;   // posición de la más vieja
  size_t cuantas_ = 0;
};

// El cuerpo de GET /api/historial: hasta `limite` muestras (nunca más de
// LIMITE_HISTORIAL) desde la primera con `uptime_s >= desde_s`, en orden, como filas
// `[uptime_s, temperatura_c, humedad_pct, co2_ppm, atomizador_a, atomizador_b,
// ventilador, calentador, <extras...>]`, y `siguiente_s` con el `uptime_s` de la primera que
// no cupo (o `null`). `extras` son los ids de las salidas añadidas, en su orden (como mucho
// MAX_EXTRAS): una columna más por cada una. Con `con_clima_2` (la caja lleva el segundo sensor de
// clima) van al final `clima_2_temperatura_c` y `clima_2_humedad_pct`, con `null` en el minuto sin
// lecturas suyas; esos nombres no valen de id de salida, así que una web anterior los ignora.
// `uptime_s` es el de la estación ahora. Se
// escribe a mano, sin JsonDocument, para que la respuesta ocupe solo su texto.
std::string serializar_historial(const Historial& historial, uint32_t uptime_s, uint32_t desde_s,
                                 size_t limite,
                                 const std::vector<std::string>& extras = {},
                                 bool con_clima_2 = false);

// Lo que el lazo ve en un ciclo, para ir haciendo la muestra del minuto.
struct ObservacionHistorial {
  bool sht45_ok = false;
  double temperatura_c = 0;
  double humedad_pct = 0;
  bool scd40_ok = false;
  int co2_ppm = 0;
  // El segundo sensor de clima, con su corrección; false si la caja no lo lleva.
  bool clima_2_ok = false;
  double temperatura_2_c = 0;
  double humedad_2_pct = 0;
  bool atomizador_a = false;
  bool atomizador_b = false;
  bool ventilador = false;
  bool calentador = false;
  bool extras[MAX_EXTRAS] = {};
};

// Junta las observaciones de cada minuto del reloj de la estación (0-60 s, 60-120 s...) y
// entrega su muestra cuando el minuto acaba. Un actuador cuenta como encendido desde la
// observación que lo ve encendido hasta la siguiente.
class MinutoHistorial {
 public:
  // Hay que llamarlo en cada ciclo del lazo, con los milisegundos desde el arranque.
  // Devuelve true y rellena `cerrada` cuando esta observación ya es de otro minuto: es
  // la muestra del minuto anterior, con `uptime_s` en su final. Si entre dos llamadas
  // pasan varios minutos (el lazo estuvo parado), los de en medio se quedan sin muestra.
  bool observar(uint64_t ahora_ms, const ObservacionHistorial& observacion,
                MuestraHistorial& cerrada);

 private:
  void sumar_encendido(uint64_t milisegundos);
  void empezar(uint64_t minuto);

  bool hay_ = false;       // ya hubo una primera observación
  uint64_t minuto_ = 0;    // ahora_ms / 60000 del minuto en curso
  uint64_t anterior_ms_ = 0;
  ObservacionHistorial anterior_;
  uint32_t observado_ms_ = 0;
  uint32_t encendido_ms_[MAX_SALIDAS] = {};
  double suma_temperatura_ = 0;
  double suma_humedad_ = 0;
  uint32_t lecturas_sht45_ = 0;
  double suma_co2_ = 0;
  uint32_t lecturas_scd40_ = 0;
  double suma_temperatura_2_ = 0;
  double suma_humedad_2_ = 0;
  uint32_t lecturas_clima_2_ = 0;
};

}  // namespace setops
