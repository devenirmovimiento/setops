#include "autoajuste.h"

#include <algorithm>
#include <cmath>

namespace setops {

uint32_t AutoajusteRafaga::empezar(double humedad, double objetivo, uint32_t maximo_s,
                                   uint32_t ahora_s) {
  const double falta = std::max(0.0, objetivo - humedad);
  const double segundos = std::round(falta * FRACCION_DEL_CAMINO / ganancia_);
  const uint32_t minimo = std::min(RAFAGA_AUTO_MINIMA_S, maximo_s);
  rafaga_s_ = static_cast<uint32_t>(
      std::clamp(segundos, static_cast<double>(minimo), static_cast<double>(maximo_s)));
  abierto_ = true;
  inicio_pct_ = humedad;
  maximo_pct_ = humedad;
  niebla_s_ = 0;
  ultimo_s_ = ahora_s;
  fin_niebla_s_ = ahora_s;
  return rafaga_s_;
}

void AutoajusteRafaga::observar(double humedad, bool atomizando, uint32_t ahora_s,
                                uint32_t reposo_s) {
  if (!abierto_) return;
  // Resta sin signo, como GuardaTiempo: aguanta el desbordamiento del reloj.
  const uint32_t paso = ahora_s - ultimo_s_;
  ultimo_s_ = ahora_s;
  maximo_pct_ = std::max(maximo_pct_, humedad);
  if (atomizando) {
    niebla_s_ += paso;
    fin_niebla_s_ = ahora_s;
    return;
  }
  if (niebla_s_ == 0 || ahora_s - fin_niebla_s_ < reposo_s) return;

  // La niebla ya ha llegado al sensor: lo que subió, por segundo de niebla.
  abierto_ = false;
  if (niebla_s_ < NIEBLA_MINIMA_PARA_APRENDER_S) return;
  double medida = (maximo_pct_ - inicio_pct_) / static_cast<double>(niebla_s_);
  double nueva;
  if (ciclos_ == 0) {
    nueva = medida;
  } else {
    medida = std::clamp(medida, ganancia_ / CAMBIO_MAXIMO_POR_CICLO,
                        ganancia_ * CAMBIO_MAXIMO_POR_CICLO);
    nueva = (1.0 - PESO_MEDIDA) * ganancia_ + PESO_MEDIDA * medida;
  }
  ganancia_ = std::clamp(nueva, GANANCIA_MINIMA_PCT_S, GANANCIA_MAXIMA_PCT_S);
  ciclos_++;
}

}  // namespace setops
