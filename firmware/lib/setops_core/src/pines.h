// Los GPIO de la ESP32 DevKit de 38 pines y qué se puede conectar en cada uno. Con la
// composición configurable (`PUT /api/composicion`) los pines de las salidas, del flotador,
// de la sonda del sustrato y del bus I2C se eligen; esta tabla es la que dice cuáles valen.
// Lógica pura (sin Arduino). Contrato: docs/api.md, «/api/composicion» y «/api/placa».
#pragma once

#include <string>
#include <vector>

#include "consignas.h"  // DetalleError

namespace setops {

enum class TipoPin {
  // No está en la placa (20, 24, 28 a 31, 37 y 38, o fuera de 0 a 39).
  NoExiste,
  // Arranque (strapping: 0, 2, 5, 12 y 15), puerto serie del USB (1 y 3) o memoria flash
  // (6 a 11). Nada conectado en ellos.
  Reservado,
  // 34, 35, 36 y 39: solo de entrada y sin resistencias internas. No sirven para una salida,
  // ni para el flotador (necesita la resistencia a positivo), la sonda o el I2C.
  SoloEntrada,
  // Vale para cualquier cosa: 4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32 y 33.
  Libre,
};

TipoPin tipo_pin(int pin);

// Los de solo entrada que tiene la placa, en orden.
std::vector<int> pines_solo_entrada();

// Un pin que usa la composición: `campo` es la ruta de la API que lo pone (para el error).
struct UsoPin {
  std::string campo;
  int pin;
};

// Todos tienen que ser Libre y distintos entre sí. Apunta un error por cada uno que no lo
// sea, con su campo; true si no hay ninguno.
bool validar_usos_pin(const std::vector<UsoPin>& usos, std::vector<DetalleError>& errores);

// Los pines Libre que no están en `usos`, en orden.
std::vector<int> pines_libres(const std::vector<UsoPin>& usos);

}  // namespace setops
