#include "sustrato.h"

#include <cmath>

namespace setops {

CodigoFallo interpretar_sustrato(double bruta_c, double& temperatura_c) {
  if (!std::isfinite(bruta_c) || bruta_c <= sustrato::DESCONECTADA_C) {
    return CodigoFallo::SinRespuesta;
  }
  // La sonda da múltiplos exactos de 1/16 °C: 85 justo es el valor de arranque.
  if (bruta_c == sustrato::ARRANQUE_C) return CodigoFallo::FueraDeRango;
  if (bruta_c < sustrato::MINIMA_C || bruta_c > sustrato::MAXIMA_C) {
    return CodigoFallo::FueraDeRango;
  }
  temperatura_c = bruta_c;
  return CodigoFallo::Ninguno;
}

double corregir_sustrato(double medida_c, double correccion_c) {
  if (correccion_c == 0.0) return medida_c;
  return std::round((medida_c + correccion_c) * 10000.0) / 10000.0 + 0.0;
}

std::string serie_un_hilo(const uint8_t rom[8]) {
  static const char CIFRAS[] = "0123456789ABCDEF";
  std::string texto;
  for (int i = 0; i < 8; i++) {
    texto += CIFRAS[rom[i] >> 4];
    texto += CIFRAS[rom[i] & 0x0F];
  }
  return texto;
}

AccionSustrato SondaSustrato::atender(bool instalada, uint32_t ahora_ms, uint32_t ahora_s) {
  if (!instalada) {
    if (instalada_) *this = SondaSustrato();
    return AccionSustrato::Nada;
  }
  if (!instalada_) {
    // Recién activada (o recién arrancada la placa): ni `ok` ni fallo hasta que lea.
    instalada_ = true;
    seguimiento_ = SeguimientoSensor(ahora_s);
    esperando_ = true;
    pedida_ms_ = ahora_ms;
    return AccionSustrato::Pedir;
  }
  // Restas sin signo: aguantan el desbordamiento de millis() a los 49 días.
  const uint32_t pasado_ms = ahora_ms - pedida_ms_;
  if (esperando_) {
    if (pasado_ms < sustrato::CONVERSION_MS) return AccionSustrato::Nada;
    esperando_ = false;
    return AccionSustrato::Leer;
  }
  if (pasado_ms < sustrato::PERIODO_MS) return AccionSustrato::Nada;
  esperando_ = true;
  pedida_ms_ = ahora_ms;
  return AccionSustrato::Pedir;
}

void SondaSustrato::lectura(double bruta_c, uint32_t ahora_s) {
  if (!instalada_) return;
  double valida = 0;
  CodigoFallo codigo = interpretar_sustrato(bruta_c, valida);
  if (codigo == CodigoFallo::Ninguno) {
    temperatura_c_ = valida;
    seguimiento_.lectura_valida(ahora_s);
  } else {
    seguimiento_.fallo(ahora_s, codigo);
  }
}

}  // namespace setops
