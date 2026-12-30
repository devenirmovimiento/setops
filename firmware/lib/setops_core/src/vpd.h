// Regular la humedad por VPD (capacidad `humedad_vpd`): con `humedad.modo: "vpd"`, la consigna
// es el déficit de presión de vapor del aire (`humedad.vpd_objetivo_kpa`) y la placa lo traduce
// en cada ciclo, con la temperatura del SHT45, a la humedad relativa equivalente. Con la misma
// humedad el VPD cambia mucho con la temperatura: un 70 % va bien de noche y seca de día.
//
// El VPD es solo otra forma de decir la humedad objetivo. La humedad equivalente se recorta a los
// rangos de siempre de `humedad.objetivo_pct` (30 a 98 %, objetivo ± banda entre 20 y 99 %) y,
// con `humedad.maxima_pct`, a máxima − banda − 2: nunca pide más de lo que se podría pedir a mano.
// El lazo regula con ella y con la banda de siempre, y todo lo demás sigue igual: tiempos
// máximos, pausas, ráfagas, `sin_efecto`, `sin_agua` y el apagado sin SHT45 (control.cpp). No
// enciende nada por sí mismo ni alarga nada.
//
// Es el VPD del aire, calculado con la temperatura del aire: la hoja suele estar a otra
// temperatura y la caja no la mide. Por debajo de unos 0,3 kPa el error del sensor de humedad
// pesa demasiado y el valor no es fiable (docs/especies-delicadas.md, apartado 3).
// Lógica pura (sin Arduino). Contrato: docs/api.md.
#pragma once

#include <cstdint>

#include "consignas.h"

namespace setops {

// La temperatura con la que se traduce se suaviza (filtro de primer orden con esta constante de
// tiempo): un cambio brusco, como abrir la puerta o el calentador encendiendo y apagando, no
// mueve de golpe el objetivo ni hace oscilar la niebla. Un cambio de consigna sí vale al momento.
constexpr uint32_t VPD_SUAVIZADO_S = 300;

// Presión de vapor de saturación en kPa (Tetens, la misma fórmula que la web).
double presion_saturacion_kpa(double temperatura_c);
// La humedad relativa (%) que da ese VPD a esa temperatura, sin recortar: puede salir de 0 a 100.
double humedad_para_vpd(double vpd_kpa, double temperatura_c);
// El VPD (kPa) de una temperatura y una humedad.
double vpd_de(double temperatura_c, double humedad_pct);

// Temperatura suavizada para la traducción. Sin lecturas se olvida: al volver el sensor empieza
// en la primera lectura, sin arrastrar la de antes del fallo.
class TemperaturaSuavizada {
 public:
  void anotar(double temperatura_c, uint32_t ahora_s);
  void olvidar() { hay_ = false; }
  bool hay() const { return hay_; }
  double valor() const { return valor_; }

 private:
  bool hay_ = false;
  double valor_ = 0;
  uint32_t desde_s_ = 0;
};

// De dónde sale la humedad objetivo con la que regula el lazo (`humedad_objetivo.motivo` de
// GET /api/estado).
namespace motivo_objetivo {
// Modo `humedad`: es `humedad.objetivo_pct`, tal cual.
constexpr const char* CONSIGNA = "consigna";
// Modo `vpd`: la equivalente al VPD objetivo, sin recortar.
constexpr const char* VPD = "vpd";
// Modo `vpd`: la equivalente quedaba por debajo o por encima del rango y se recortó.
constexpr const char* LIMITE_MINIMO = "limite_minimo";
constexpr const char* LIMITE_MAXIMO = "limite_maximo";
// Modo `vpd`: recortada por `humedad.maxima_pct` (máxima − banda − 2).
constexpr const char* HUMEDAD_MAXIMA = "humedad_maxima";
// Modo `vpd` sin lecturas del SHT45: no hay objetivo, y la niebla está apagada.
constexpr const char* FALLO_SENSOR = "fallo_sensor";
// El lazo de la humedad está apagado (`humedad.regular: false`): no hay objetivo.
constexpr const char* SIN_REGULAR = "sin_regular";
}  // namespace motivo_objetivo

// La humedad objetivo en vigor y por qué (el grupo `humedad_objetivo` de GET /api/estado).
struct ObjetivoHumedad {
  bool por_vpd = false;
  // Hay objetivo: `objetivo_pct` vale. Sin él, el lazo de la humedad no pide nada.
  bool hay = false;
  double objetivo_pct = 0;
  const char* motivo = motivo_objetivo::SIN_REGULAR;
  // Solo en modo `vpd`: el VPD pedido y, si hay lecturas, la temperatura (suavizada) usada.
  double vpd_objetivo_kpa = 0;
  bool hay_temperatura = false;
  double temperatura_c = 0;
};

// Entre qué humedades puede quedar la equivalente con esas consignas (banda y máximo).
struct LimitesObjetivo {
  double minimo_pct;
  double maximo_pct;
  // El máximo lo pone `humedad.maxima_pct`, no el rango.
  bool por_maxima;
};
LimitesObjetivo limites_objetivo_humedad(const Consignas& consignas);

// El objetivo con esas consignas (las del tramo en vigor). `hay_temperatura` es false sin
// lecturas del SHT45. La humedad equivalente va con un decimal.
ObjetivoHumedad objetivo_humedad(const Consignas& consignas, bool hay_temperatura,
                                 double temperatura_c);

}  // namespace setops
