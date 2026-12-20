// Sonda opcional de temperatura del sustrato: una DS18B20 en un bus de un hilo (ajuste
// `sonda_sustrato` de /api/ajustes). El micelio genera calor al colonizar y el aire de la
// caja no lo muestra. Es solo informativa: no entra en `EntradasControl` y ningún actuador
// la mira. Aquí viven el filtro de las lecturas imposibles y el ritmo de pedir y leer sin
// bloquear. Lógica pura (sin Arduino): el bus lo maneja src/sonda_sustrato.cpp.
#pragma once

#include <stdint.h>

#include <string>

#include "sensores.h"

namespace setops {

namespace sustrato {
// Lo que devuelve la biblioteca cuando la sonda no contesta o el CRC no cuadra.
constexpr double DESCONECTADA_C = -127.0;
// Valor con el que la DS18B20 arranca: si se lee, es que no ha llegado a convertir (se
// reinició por un bajón de tensión o un cable flojo), no que el sustrato esté a 85 °C.
constexpr double ARRANQUE_C = 85.0;
// Rango de medida de la DS18B20 según su hoja de datos.
constexpr double MINIMA_C = -55.0;
constexpr double MAXIMA_C = 125.0;
// Una conversión a 12 bits tarda hasta 750 ms: se pide y se lee en una vuelta posterior.
constexpr uint32_t CONVERSION_MS = 800;
// Cada cuánto se pide una medida. El sustrato cambia despacio; con este ritmo, tres
// fallos seguidos (FALLOS_SEGUIDOS_PARA_CAIDO) son 15 s, dentro de EDAD_MAXIMA_S.
constexpr uint32_t PERIODO_MS = 5000;
// Límite de la corrección de calibración (ajuste `correccion_sustrato_c` de /api/ajustes).
// Más ancho que el del SHT45: hay DS18B20 no originales que se desvían varios grados con
// una diferencia fija, y eso es lo que se corrige.
constexpr double CORRECCION_MAXIMA_C = 10.0;
}  // namespace sustrato

// Filtra una lectura de la sonda, en °C tal como la da la biblioteca. Devuelve Ninguno y
// deja el valor en `temperatura_c` si vale; SinRespuesta (−127 °C o un valor que no es un
// número) o FueraDeRango (los 85 °C de arranque o algo fuera del rango de la sonda) si no,
// y entonces no toca `temperatura_c`.
CodigoFallo interpretar_sustrato(double bruta_c, double& temperatura_c);

// El código ROM de 8 bytes de una sonda de un hilo (familia, 6 de serie y CRC) como 16
// cifras hexadecimales en mayúsculas, en el orden en que la sonda lo da: es su número de
// serie en `GET /api/placa`.
// La lectura válida de la sonda con la corrección de calibración sumada, que es la que se
// publica en `sensores.sustrato.temperatura_c`. Se redondea a cuatro decimales (la sonda
// da dieciseisavos y la corrección décimas, así que no se pierde nada y no sale ruido
// binario en el JSON); con la corrección a 0 devuelve la medida tal cual. Ningún
// actuador la mira.
double corregir_sustrato(double medida_c, double correccion_c);

std::string serie_un_hilo(const uint8_t rom[8]);

// Lo que le toca hacer al bus en esta vuelta de loop().
enum class AccionSustrato { Nada, Pedir, Leer };

// Ritmo de la sonda y seguimiento de su estado. No decide nada sobre los actuadores.
class SondaSustrato {
 public:
  // Hay que llamarlo en cada vuelta de loop(). `instalada` es el ajuste `sonda_sustrato`:
  // con false lo olvida todo y no pide nada (el pin ni se toca). Devuelve Pedir cuando hay
  // que lanzar una conversión y Leer cuando ya se puede recoger: tras Leer hay que llamar
  // a lectura() con lo que diga la sonda.
  AccionSustrato atender(bool instalada, uint32_t ahora_ms, uint32_t ahora_s);
  // El valor recogido tras un Leer, sin filtrar (DESCONECTADA_C si no hay sonda).
  void lectura(double bruta_c, uint32_t ahora_s);

  bool instalada() const { return instalada_; }
  const SeguimientoSensor& seguimiento() const { return seguimiento_; }
  // Última lectura válida. Solo vale mientras seguimiento().ok().
  double temperatura_c() const { return temperatura_c_; }

 private:
  bool instalada_ = false;
  // Hay una conversión pedida en `pedida_ms_` y aún sin recoger.
  bool esperando_ = false;
  uint32_t pedida_ms_ = 0;
  SeguimientoSensor seguimiento_;
  double temperatura_c_ = 0;
};

}  // namespace setops
