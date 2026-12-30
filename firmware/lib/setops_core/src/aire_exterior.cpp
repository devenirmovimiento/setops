#include "aire_exterior.h"

#include <algorithm>

#include "vpd.h"

namespace setops {

double humedad_absoluta_g_m3(double temperatura_c, double humedad_pct) {
  const double humedad = std::min(100.0, std::max(0.0, humedad_pct));
  // Presión parcial del vapor en Pa, y gas ideal con la constante del vapor de agua
  // (461,5 J/(kg·K)): 1000 g/kg / 461,5 = 2,1668 g·K/J. La misma cuenta que la web
  // (web/src/lib/psicrometria.ts).
  const double vapor_pa = presion_saturacion_kpa(temperatura_c) * 1000.0 * humedad / 100.0;
  return 2.1668 * vapor_pa / (temperatura_c + 273.15);
}

void ComparadorExterior::comparar(double dentro, double fuera, double margen, double histeresis) {
  if (fuera > dentro - margen) {
    no_ayuda_ = true;
  } else if (fuera <= dentro - margen - histeresis) {
    no_ayuda_ = false;
  }
}

}  // namespace setops
