// Sensor opcional de luz BH1750 en el bus I2C de los otros sensores. No hay ajuste que lo
// active: la placa lo busca en sus dos direcciones y, si contesta, lo da por instalado hasta
// que se reinicie. Es solo informativo: no entra en `EntradasControl` y ningún actuador lo
// mira. Aquí viven la conversión a lux y el ritmo de buscar, pedir y leer sin bloquear.
// Lógica pura (sin Arduino): el bus lo maneja src/bus_sensores.cpp.
#pragma once

#include <stdint.h>

#include "sensores.h"

namespace setops {

// Códigos y tiempos de la hoja de datos del BH1750FVI de ROHM.
namespace bh1750 {
// Con el pin ADDR al aire o a masa, y con ADDR a 3V3. Ninguna choca con el SHT45 (0x44) ni
// con el SCD40 (0x62).
constexpr uint8_t DIRECCION_BAJA = 0x23;
constexpr uint8_t DIRECCION_ALTA = 0x5C;
constexpr uint8_t ENCENDER = 0x01;  // «Power On»
// «One Time H-Resolution Mode»: una medida de 1 lux de resolución y vuelve a dormirse. Se
// pide cada vez: en el modo continuo, un sensor que se reinicia por un cable flojo se queda
// dormido y contestaría siempre lo mismo.
constexpr uint8_t MEDIR = 0x20;
constexpr uint32_t CONVERSION_MS = 200;  // 180 ms como mucho
// Tres fallos seguidos (FALLOS_SEGUIDOS_PARA_CAIDO) son 15 s, dentro de EDAD_MAXIMA_S.
constexpr uint32_t PERIODO_MS = 5000;
// Cada cuánto se vuelve a buscar mientras no aparece ninguno: dos direcciones que no
// contestan cuestan menos de 1 ms.
constexpr uint32_t BUSCAR_MS = 60000;
constexpr double CUENTAS_POR_LUX = 1.2;
}  // namespace bh1750

// Los dos bytes de una medida, en lux con un decimal (de 0 a 54612,5; ahí se queda el sensor
// si hay más luz). Esa trama no lleva CRC: no hay forma de saber si llegó corrupta.
double lux_bh1750(const uint8_t trama[2]);

// Lo que le toca hacer al bus en esta vuelta de loop().
enum class AccionBh1750 { Nada, Buscar, Pedir, Leer };

// Búsqueda, ritmo y seguimiento del sensor. No decide nada sobre los actuadores.
class SensorBh1750 {
 public:
  // Hay que llamarlo en cada vuelta de loop(). `bus_bien` es false con el bus I2C
  // diagnosticado como mal: entonces no se toca (cada intento agotaría su espera) y la
  // última lectura caduca sola. Devuelve Buscar (y hay que llamar a encontrado() si contesta
  // alguna dirección), Pedir (lanzar una medida; si no contesta, sin_respuesta()) o Leer
  // (recogerla: lectura() o sin_respuesta()).
  AccionBh1750 atender(bool bus_bien, uint32_t ahora_ms);
  void encontrado(uint8_t direccion, uint32_t ahora_s);
  void lectura(const uint8_t trama[2], uint32_t ahora_s);
  void sin_respuesta(uint32_t ahora_s);

  // Ha contestado alguna vez desde el arranque.
  bool instalado() const { return direccion_ != 0; }
  uint8_t direccion() const { return direccion_; }
  const SeguimientoSensor& seguimiento() const { return seguimiento_; }
  // Última lectura válida. Solo vale mientras seguimiento().ok().
  double lux() const { return lux_; }

 private:
  uint8_t direccion_ = 0;
  // La última búsqueda o petición; sin `empezado_` no ha habido ninguna.
  bool empezado_ = false;
  uint32_t ultima_ms_ = 0;
  // Hay una medida pedida y aún sin recoger.
  bool esperando_ = false;
  SeguimientoSensor seguimiento_;
  double lux_ = 0;
};

}  // namespace setops
