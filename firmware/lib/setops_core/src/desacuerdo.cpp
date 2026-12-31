#include "desacuerdo.h"

#include <algorithm>
#include <cmath>

namespace setops {

namespace desacuerdo {

double exactitud_humedad_pct(ModeloClima modelo) {
  switch (modelo) {
    case ModeloClima::Sht45: return 2.0;
    case ModeloClima::Sht31: return 2.5;
    case ModeloClima::Bme280: return 3.0;
  }
  return 3.0;
}

double exactitud_temperatura_c(ModeloClima modelo) {
  switch (modelo) {
    case ModeloClima::Sht45: return 0.2;
    case ModeloClima::Sht31: return 0.3;
    case ModeloClima::Bme280: return 1.0;
  }
  return 1.0;
}

double umbral_humedad_pct(ModeloClima principal, ModeloClima segundo, double humedad_principal_pct,
                          double humedad_segundo_pct) {
  const double suma = exactitud_humedad_pct(principal) + exactitud_humedad_pct(segundo);
  const bool alta = std::min(humedad_principal_pct, humedad_segundo_pct) > HUMEDAD_ALTA_PCT;
  return alta ? suma + DERIVA_HUMEDAD_ALTA_PCT : suma;
}

double umbral_temperatura_c(ModeloClima principal, ModeloClima segundo) {
  return exactitud_temperatura_c(principal) + exactitud_temperatura_c(segundo) + MARGEN_SITIO_C;
}

}  // namespace desacuerdo

void DetectorDesacuerdo::comparar(double principal, double segundo, double umbral,
                                  double histeresis, uint32_t ahora_s) {
  const double diferencia = segundo - principal;
  if (!en_desacuerdo_) {
    const int lado = diferencia > umbral ? 1 : diferencia < -umbral ? -1 : 0;
    if (lado != lado_) {
      lado_ = lado;
      desde_s_ = ahora_s;
    }
    // Resta sin signo, como GuardaTiempo: aguanta el desbordamiento del reloj.
    if (lado_ != 0 && ahora_s - desde_s_ >= desacuerdo::ESPERA_S) {
      en_desacuerdo_ = true;
      coinciden_ = false;
    }
    return;
  }
  if (std::fabs(diferencia) > umbral - histeresis) {
    coinciden_ = false;
    return;
  }
  if (!coinciden_) {
    coinciden_ = true;
    coinciden_desde_s_ = ahora_s;
  }
  if (ahora_s - coinciden_desde_s_ >= desacuerdo::ESPERA_VUELTA_S) olvidar();
}

void PeticionSegundo::mirar(double valor, double objetivo, double apagado) {
  if (valor >= apagado) {
    pide_ = false;
  } else if (valor < objetivo) {
    pide_ = true;
  }
}

}  // namespace setops
