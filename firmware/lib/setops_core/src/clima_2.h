// El segundo sensor de temperatura y humedad (`sensores.clima_2` de la composición): un SHT31 en
// la 0x45 o un BME280, en el bus de los demás. Sirve para contrastar al principal (sitio `caja`) o
// para medir el aire de fuera (sitio `exterior`).
//
// **Casi solo informa.** No sustituye al principal, y que se caiga, se sature o diga otra cosa que
// el principal no enciende nada. Lo único que hace con el lazo es, con sitio `exterior` y lectura
// válida, quitar la ventilación por un máximo que el aire de fuera no bajaría (aire_exterior.h,
// `EntradasControl::exterior_ok`) y, con sitio `caja`, quitar encendidos a la niebla y al calor
// cuando no coincide con el principal de forma sostenida y él no los pide (desacuerdo.h,
// `EntradasControl::segundo_ok`). Nunca enciende nada.
// Tampoco compensa el sensor de CO2 con su presión, ni cuenta para liberar el bus I2C.
//
// Aquí viven su ritmo, su seguimiento y su saturación; a cada modelo le habla el mismo
// `LectorClima` que al principal, fijado a las direcciones del segundo (clima.h). Lógica pura (sin
// Arduino): el bus de verdad lo pone src/bus_sensores.cpp y los tests, uno simulado.
#pragma once

#include <stdint.h>

#include "clima.h"
#include "sensores.h"

namespace setops {

namespace clima_2 {
// Cada cuánto se mide. Tres fallos seguidos (FALLOS_SEGUIDOS_PARA_CAIDO) son 15 s, dentro de
// EDAD_MAXIMA_S. Más despacio que el principal (2 s): cada medida bloquea unos 17 ms y de esta no
// depende nada.
constexpr uint32_t PERIODO_MS = 5000;
}  // namespace clima_2

class SensorClima2 {
 public:
  // Sin declarar: no se le habla nunca.
  SensorClima2() = default;
  SensorClima2(const SegundoClima& declarado, uint32_t ahora_s);

  // Hay que llamarlo en cada vuelta de loop(). Mide si toca: bloquea lo que el lector de su
  // modelo, y lo que tarde el bus en decir que no hay nadie si no contesta. `bus_bien` es false
  // con el bus I2C diagnosticado como mal: entonces no se toca y la última lectura caduca sola.
  // true si ha hablado con el bus.
  bool atender(BusI2c& bus, bool bus_bien, uint32_t ahora_ms, uint32_t ahora_s);

  bool instalado() const { return declarado_.instalado; }
  ModeloClima modelo() const { return declarado_.modelo; }
  SitioClima sitio() const { return declarado_.sitio; }
  // Donde contestó; mientras no se haya encontrado, la primera en la que se busca.
  uint8_t direccion() const { return lector_.direccion(); }
  const SeguimientoSensor& seguimiento() const { return seguimiento_; }
  // Última lectura válida, sin corregir. Solo vale mientras seguimiento().ok().
  const LecturaSht45& lectura() const { return lectura_; }
  // El aire de fuera para el lazo (aire_exterior.h): true, y la lectura ya corregida en `aire`, solo
  // si está declarado con sitio `exterior` y su lectura es válida y reciente (seguimiento().ok():
  // ni caído, ni saturado, ni con más de EDAD_MAXIMA_S). Si no, false y `aire` no se toca.
  bool aire_exterior(const CorreccionSht45& correccion, uint32_t ahora_s, LecturaSht45& aire) const;
  // El aire de la caja medido por segunda vez, para el lazo (desacuerdo.h): lo mismo, pero solo si
  // está declarado con sitio `caja`.
  bool aire_de_la_caja(const CorreccionSht45& correccion, uint32_t ahora_s,
                       LecturaSht45& aire) const;

 private:
  SegundoClima declarado_;
  LectorClima lector_;
  SeguimientoSensor seguimiento_;
  DetectorSaturacion saturacion_;
  LecturaSht45 lectura_;
  bool empezado_ = false;
  uint32_t ultima_ms_ = 0;
};

}  // namespace setops
