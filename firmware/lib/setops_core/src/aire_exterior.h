// El aire de fuera, para no ventilar por un máximo cuando no ayuda (capacidad `aire_exterior`).
//
// Con el segundo sensor de temperatura y humedad declarado con sitio `exterior` (clima_2.h) la caja
// sabe qué aire metería al ventilar. Antes de extraer por `humedad_alta` compara la humedad
// **absoluta** de dentro y de fuera (g/m³: la relativa no vale, porque depende de la temperatura de
// cada lado), y antes de extraer por `temperatura_alta`, la temperatura. Si el aire de fuera no es
// al menos un margen más seco, o más fresco, ventilar por ese máximo no sirve y no se hace (motivo
// `exterior_no_ayuda`).
//
// **Solo quita encendidos por un máximo.** La extracción por CO2, la renovación periódica y el
// techo del CO2 para plantas no lo miran nunca. Sin sensor exterior, con él caído o saturado, con su
// lectura vieja o sin lecturas del principal no hay comparación y el lazo hace exactamente lo de
// siempre: ventilar a ciegas y dejar de insistir tras CICLOS_SIN_EFECTO ciclos (control.h).
// Lógica pura (sin Arduino). Contrato: docs/api.md.
#pragma once

namespace setops {

namespace aire_exterior {
// Ventilar ayuda si el aire de fuera es al menos este margen más seco (o más fresco) que el de
// dentro: con menos diferencia no baja nada que se note y cabe en el error de dos sensores
// (±2 % de humedad relativa a 25 °C son unos ±0,5 g/m³).
constexpr double MARGEN_HUMEDAD_G_M3 = 0.5;
constexpr double MARGEN_TEMPERATURA_C = 0.5;
// Y para volver a ventilar tiene que serlo este tanto más: sin ello, el ventilador entraría y
// saldría con cada décima.
constexpr double HISTERESIS_HUMEDAD_G_M3 = 0.5;
constexpr double HISTERESIS_TEMPERATURA_C = 0.5;
}  // namespace aire_exterior

// Gramos de vapor de agua por metro cúbico de aire a esa temperatura y esa humedad relativa
// (presión de saturación de Tetens, vpd.h, y gas ideal). La humedad se recorta a 0-100 %.
double humedad_absoluta_g_m3(double temperatura_c, double humedad_pct);

// Si ventilar baja una medida, con histéresis: deja de ayudar cuando `fuera` pasa de
// `dentro − margen` y vuelve a ayudar cuando baja a `dentro − margen − histeresis`. Entre medias se
// queda como estaba; recién creado u olvidado, ayuda (lo de siempre).
class ComparadorExterior {
 public:
  void comparar(double dentro, double fuera, double margen, double histeresis);
  // Sin lecturas con las que comparar: como si no hubiera sensor.
  void olvidar() { no_ayuda_ = false; }
  bool no_ayuda() const { return no_ayuda_; }

 private:
  bool no_ayuda_ = false;
};

// Lo comparado en el último ciclo del lazo (el grupo `aire_exterior` de GET /api/estado).
struct EstadoExterior {
  // Hay comparación: el sensor exterior y el principal dan lecturas válidas. Sin ella lo demás no
  // vale y el lazo ventila como siempre.
  bool hay = false;
  double humedad_absoluta_g_m3 = 0;
  double interior_humedad_absoluta_g_m3 = 0;
  // Ventilar bajaría la humedad, o la temperatura, de la caja.
  bool ventilar_seca = true;
  bool ventilar_enfria = true;
};

}  // namespace setops
