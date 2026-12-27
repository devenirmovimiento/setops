// Las placas EZO de Atlas Scientific (pH y EC) en modo I2C: órdenes en ASCII sin fin de línea, y una
// respuesta que empieza por un byte de resultado y sigue en ASCII hasta un nulo. Salen de fábrica en
// modo serie: hay que pasarlas a I2C (docs/hardware.md, «Sondas de pH y de conductividad»).
#pragma once

#include "agua.h"

namespace setops {

namespace ezo {
constexpr uint8_t DIRECCION_PH = 0x63;
constexpr uint8_t DIRECCION_EC = 0x64;
// Byte de resultado.
constexpr uint8_t BIEN = 1;
constexpr uint8_t RECHAZADA = 2;
constexpr uint8_t OCUPADA = 254;
constexpr uint8_t SIN_DATOS = 255;
// Lo que tarda cada orden, con margen sobre la más lenta de las versiones de la hoja de datos:
// 300 ms las cortas, 1 s una medida y 1,3 s una calibración (1,6 s en alguna).
constexpr uint32_t ESPERA_CORTA_MS = 350;
constexpr uint32_t ESPERA_MEDIDA_MS = 1100;
constexpr uint32_t ESPERA_CALIBRACION_MS = 1700;
}  // namespace ezo

class ProtocoloEzo : public ProtocoloAgua {
 public:
  const char* id() const override { return "ezo"; }
  uint8_t direccion(MagnitudAgua sonda) const override;
  OrdenAgua identificar() const override;
  bool es(MagnitudAgua sonda, const std::string& respuesta) const override;
  OrdenAgua compensar(double temperatura_c) const override;
  OrdenAgua medir() const override;
  OrdenAgua consultar_calibracion() const override;
  OrdenAgua calibrar(const PeticionCalibracionAgua& peticion, int intento) const override;
  RespuestaAgua interpretar(const uint8_t* datos, size_t cuantos, std::string& texto) const override;
  bool valor(MagnitudAgua sonda, const std::string& respuesta, double& valor) const override;
  bool puntos(const std::string& respuesta, int& puntos) const override;
};

}  // namespace setops
