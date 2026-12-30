#include "vpd.h"

#include <algorithm>
#include <cmath>

namespace setops {

double presion_saturacion_kpa(double temperatura_c) {
  return 0.61078 * std::exp((17.27 * temperatura_c) / (temperatura_c + 237.3));
}

double humedad_para_vpd(double vpd_kpa, double temperatura_c) {
  double saturacion = presion_saturacion_kpa(temperatura_c);
  if (!(saturacion > 0)) return 0;
  double humedad = 100.0 * (1.0 - vpd_kpa / saturacion);
  return std::min(100.0, std::max(0.0, humedad));
}

double vpd_de(double temperatura_c, double humedad_pct) {
  return presion_saturacion_kpa(temperatura_c) * (1.0 - humedad_pct / 100.0);
}

void TemperaturaSuavizada::anotar(double temperatura_c, uint32_t ahora_s) {
  if (!std::isfinite(temperatura_c)) return;
  if (!hay_) {
    hay_ = true;
    valor_ = temperatura_c;
    desde_s_ = ahora_s;
    return;
  }
  uint32_t pasado_s = ahora_s - desde_s_;
  if (pasado_s == 0) return;
  desde_s_ = ahora_s;
  double peso = 1.0 - std::exp(-static_cast<double>(pasado_s) / VPD_SUAVIZADO_S);
  valor_ += (temperatura_c - valor_) * peso;
}

LimitesObjetivo limites_objetivo_humedad(const Consignas& c) {
  LimitesObjetivo limites;
  limites.minimo_pct =
      std::max(HUMEDAD_OBJETIVO_MINIMA_PCT, HUMEDAD_SUELO_BANDA_PCT + c.humedad_banda_pct);
  limites.maximo_pct =
      std::min(HUMEDAD_OBJETIVO_MAXIMA_PCT, HUMEDAD_TECHO_BANDA_PCT - c.humedad_banda_pct);
  limites.por_maxima = false;
  if (c.hay_humedad_maxima()) {
    double bajo_maxima = c.humedad_maxima_pct - c.humedad_banda_pct - HOLGURA_MAXIMO_HUMEDAD_PCT;
    if (bajo_maxima < limites.maximo_pct) {
      limites.maximo_pct = bajo_maxima;
      limites.por_maxima = true;
    }
  }
  // Con unas consignas válidas no pasa; si pasara, manda el máximo: se pide menos, no más.
  if (limites.minimo_pct > limites.maximo_pct) limites.minimo_pct = limites.maximo_pct;
  return limites;
}

ObjetivoHumedad objetivo_humedad(const Consignas& c, bool hay_temperatura, double temperatura_c) {
  ObjetivoHumedad objetivo;
  objetivo.por_vpd = c.humedad_por_vpd;
  if (c.humedad_por_vpd) {
    objetivo.vpd_objetivo_kpa = c.humedad_vpd_objetivo_kpa;
    objetivo.hay_temperatura = hay_temperatura;
    if (hay_temperatura) objetivo.temperatura_c = temperatura_c;
  }
  if (!c.regula_humedad) {
    objetivo.motivo = motivo_objetivo::SIN_REGULAR;
    return objetivo;
  }
  if (!c.humedad_por_vpd) {
    objetivo.hay = true;
    objetivo.objetivo_pct = c.humedad_objetivo_pct;
    objetivo.motivo = motivo_objetivo::CONSIGNA;
    return objetivo;
  }
  if (!hay_temperatura) {
    objetivo.motivo = motivo_objetivo::FALLO_SENSOR;
    return objetivo;
  }
  const LimitesObjetivo limites = limites_objetivo_humedad(c);
  double humedad =
      std::round(humedad_para_vpd(c.humedad_vpd_objetivo_kpa, temperatura_c) * 10.0) / 10.0;
  objetivo.hay = true;
  if (humedad > limites.maximo_pct) {
    objetivo.objetivo_pct = limites.maximo_pct;
    objetivo.motivo =
        limites.por_maxima ? motivo_objetivo::HUMEDAD_MAXIMA : motivo_objetivo::LIMITE_MAXIMO;
  } else if (humedad < limites.minimo_pct) {
    objetivo.objetivo_pct = limites.minimo_pct;
    objetivo.motivo = motivo_objetivo::LIMITE_MINIMO;
  } else {
    objetivo.objetivo_pct = humedad;
    objetivo.motivo = motivo_objetivo::VPD;
  }
  return objetivo;
}

}  // namespace setops
