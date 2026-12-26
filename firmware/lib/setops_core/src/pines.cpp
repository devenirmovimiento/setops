#include "pines.h"

#include <algorithm>
#include <iterator>

namespace setops {

namespace {

constexpr int PINES_LIBRES[] = {4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
constexpr int PINES_RESERVADOS[] = {0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 15};
constexpr int PINES_SOLO_ENTRADA[] = {34, 35, 36, 39};
constexpr int PINES_ADC1[] = {32, 33, 34, 35, 36, 39};

const char* motivo(TipoPin tipo) {
  switch (tipo) {
    case TipoPin::NoExiste: return "ese GPIO no está en la ESP32 DevKit de 38 pines";
    case TipoPin::Reservado:
      return "es un pin reservado de la placa (arranque, puerto serie o memoria flash): "
             "0, 1, 2, 3, 5, 6 a 11, 12 y 15 no se usan";
    case TipoPin::SoloEntrada:
      return "los GPIO 34 a 39 son solo de entrada y no tienen resistencias internas: no "
             "valen para una salida, el flotador, la sonda del sustrato ni el bus I2C (sí para una "
             "sonda de humedad del suelo)";
    case TipoPin::Libre: break;
  }
  return "no vale";
}

}  // namespace

TipoPin tipo_pin(int pin) {
  for (int libre : PINES_LIBRES) {
    if (pin == libre) return TipoPin::Libre;
  }
  for (int reservado : PINES_RESERVADOS) {
    if (pin == reservado) return TipoPin::Reservado;
  }
  for (int entrada : PINES_SOLO_ENTRADA) {
    if (pin == entrada) return TipoPin::SoloEntrada;
  }
  return TipoPin::NoExiste;
}

bool es_pin_adc1(int pin) {
  return std::find(std::begin(PINES_ADC1), std::end(PINES_ADC1), pin) != std::end(PINES_ADC1);
}

std::vector<int> pines_solo_entrada() {
  return std::vector<int>(std::begin(PINES_SOLO_ENTRADA), std::end(PINES_SOLO_ENTRADA));
}

bool validar_usos_pin(const std::vector<UsoPin>& usos, std::vector<DetalleError>& errores) {
  bool bien = true;
  for (size_t i = 0; i < usos.size(); i++) {
    TipoPin tipo = tipo_pin(usos[i].pin);
    if (usos[i].analogico) {
      if (!es_pin_adc1(usos[i].pin)) {
        errores.push_back({usos[i].campo,
                           "una sonda analógica va en un pin del ADC1: 32, 33, 34, 35, 36 o 39 (los "
                           "demás no miden con la WiFi encendida)"});
        bien = false;
        continue;
      }
    } else if (tipo != TipoPin::Libre) {
      errores.push_back({usos[i].campo, motivo(tipo)});
      bien = false;
      continue;
    }
    for (size_t j = 0; j < i; j++) {
      if (usos[j].pin == usos[i].pin) {
        errores.push_back({usos[i].campo, "el GPIO " + std::to_string(usos[i].pin) +
                                              " ya lo usa " + usos[j].campo});
        bien = false;
        break;
      }
    }
  }
  return bien;
}

std::vector<int> pines_libres(const std::vector<UsoPin>& usos) {
  std::vector<int> libres;
  for (int pin : PINES_LIBRES) {
    bool usado = false;
    for (const UsoPin& uso : usos) {
      if (uso.pin == pin) usado = true;
    }
    if (!usado) libres.push_back(pin);
  }
  return libres;
}

}  // namespace setops
