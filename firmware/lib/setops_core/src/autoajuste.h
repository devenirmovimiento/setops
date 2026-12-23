// Autoajuste de la ráfaga de niebla (ajuste `atomizadores_autoajuste` de /api/ajustes, de
// fábrica activado; capacidad `autoajuste_rafaga`). Los atomizadores suben la humedad muy
// deprisa y la niebla tarda en llegar al SHT45: con la niebla seguida la caja se pasaba de la
// consigna 5–7 puntos después de apagarlos. Con el autoajuste cada ráfaga se calcula para
// llevar la humedad hasta el objetivo sin pasarse, y la caja aprende cuánto sube:
//
// - Al empezar una ráfaga: duración = (objetivo − humedad) × FRACCION_DEL_CAMINO / ganancia,
//   entre RAFAGA_AUTO_MINIMA_S y el ajuste `atomizadores_rafaga_s` (que pasa a ser el máximo).
// - Después, con los atomizadores apagados, se espera el reposo (ajuste `atomizadores_reposo_s`, o
//   REPOSO_AUTO_S si es 0) a que la niebla llegue al sensor, mirando la humedad más alta.
// - Al acabar: ganancia medida = lo que subió (máximo − humedad al empezar) / segundos de
//   niebla, y la ganancia pasa a la media con la anterior (PESO_MEDIDA). La primera medida
//   sustituye a la inicial, que es alta a propósito: sin saber nada, ráfagas cortas.
// - No se aprende de un ciclo en el que haya funcionado un ventilador de extracción (la
//   renovación del arranque coincide con la primera ráfaga): seca la caja mientras se mide y
//   la ganancia saldría de menos, con la ráfaga siguiente demasiado larga.
//
// Solo acorta la niebla: el tiempo máximo, la pausa de seguridad, `sin_efecto`, el SHT45
// caído y el depósito sin agua siguen igual (control.cpp). La ganancia vive en RAM: tras un
// reinicio se vuelve a aprender en unas pocas ráfagas, sin escribir en la flash.
// Lógica pura (sin Arduino). Contrato: docs/api.md.
#pragma once

#include <cstdint>

namespace setops {

// Puntos de HR por segundo de niebla que se suponen antes de medir ninguno: alto, para que
// la primera ráfaga sea corta.
constexpr double GANANCIA_INICIAL_PCT_S = 1.0;
constexpr double GANANCIA_MINIMA_PCT_S = 0.05;
constexpr double GANANCIA_MAXIMA_PCT_S = 5.0;
// Una medida no mueve la ganancia más que esto en un ciclo (una renovación de aire a mitad
// de la espera haría creer que los atomizadores no suben nada).
constexpr double CAMBIO_MAXIMO_POR_CICLO = 2.0;
constexpr double PESO_MEDIDA = 0.5;
// Se apunta un poco por debajo del objetivo: lo que falte lo pone la ráfaga siguiente.
constexpr double FRACCION_DEL_CAMINO = 0.8;
constexpr uint32_t RAFAGA_AUTO_MINIMA_S = 2;
// Espera tras la ráfaga si `atomizadores_reposo_s` es 0 (siempre menor que la pausa de seguridad).
constexpr uint32_t REPOSO_AUTO_S = 60;
// Con menos niebla que esto no se aprende: la medida sería sobre todo ruido.
constexpr uint32_t NIEBLA_MINIMA_PARA_APRENDER_S = 2;

class AutoajusteRafaga {
 public:
  // Empieza una ráfaga con la humedad `humedad`: abre un ciclo y devuelve cuánto debe durar.
  uint32_t empezar(double humedad, double objetivo, uint32_t maximo_s, uint32_t ahora_s);
  // En cada ciclo del lazo, antes de decidir: `atomizando` es lo que hicieron los
  // atomizadores desde la llamada anterior. Cuando llevan `reposo_s` apagados tras la
  // niebla, cierra el ciclo y aprende.
  void observar(double humedad, bool atomizando, uint32_t ahora_s, uint32_t reposo_s);
  // Algo ajeno a la ráfaga (pausa, SHT45 caído, modo manual, prueba, un ventilador de
  // extracción en marcha): el ciclo no cuenta.
  void cancelar() { abierto_ = false; }

  double ganancia_pct_s() const { return ganancia_; }
  // Lleva al menos una medida desde el arranque.
  bool aprendida() const { return ciclos_ > 0; }
  // Ciclos medidos desde el arranque.
  uint32_t ciclos() const { return ciclos_; }
  // La duración de la última ráfaga calculada (0 si aún ninguna).
  uint32_t rafaga_s() const { return rafaga_s_; }
  bool abierto() const { return abierto_; }

 private:
  double ganancia_ = GANANCIA_INICIAL_PCT_S;
  uint32_t ciclos_ = 0;
  uint32_t rafaga_s_ = 0;
  bool abierto_ = false;
  double inicio_pct_ = 0;
  double maximo_pct_ = 0;
  uint32_t niebla_s_ = 0;
  uint32_t ultimo_s_ = 0;
  uint32_t fin_niebla_s_ = 0;
};

}  // namespace setops
