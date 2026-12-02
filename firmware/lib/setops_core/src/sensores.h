// Tramas I2C del SHT45 y del SCD40 y seguimiento del estado de cada sensor.
// Lógica pura (sin Arduino): el bus lo maneja src/sensores.cpp.
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace setops {

// CRC-8 de Sensirion (polinomio 0x31, inicio 0xFF), el de los dos sensores.
uint8_t crc8_sensirion(const uint8_t* datos, size_t longitud);

// Códigos de fallo de `fallos[].codigo` en /api/estado.
enum class CodigoFallo { Ninguno, SinRespuesta, Crc, FueraDeRango, Saturado };

const char* texto_codigo(CodigoFallo codigo);

struct LecturaSht45 {
  double temperatura_c = 0;
  double humedad_pct = 0;
  // La HR sin recortar llegó al 100 %: el sensor puede estar mojado.
  bool al_limite = false;
};

struct LecturaScd40 {
  int co2_ppm = 0;
  double temperatura_c = 0;
  double humedad_pct = 0;
};

// Respuesta de 6 bytes del SHT45 a una medida (T, CRC, HR, CRC).
// Devuelve Ninguno si vale; Crc o FueraDeRango si no (y no toca `lectura`).
CodigoFallo interpretar_sht45(const uint8_t trama[6], LecturaSht45& lectura);

// Respuesta de 9 bytes del SCD40 a read_measurement (CO2, T, HR, cada uno con CRC).
CodigoFallo interpretar_scd40(const uint8_t trama[9], LecturaScd40& lectura);

// Respuesta de 3 bytes a get_data_ready_status. Devuelve false si el CRC no cuadra.
bool interpretar_dato_listo_scd40(const uint8_t trama[3], bool& listo);

// Una lectura es vieja, y el sensor deja de estar `ok`, pasados estos segundos.
constexpr uint32_t EDAD_MAXIMA_S = 30;

// Lleva la cuenta de si un sensor está bien, desde cuándo falla y qué edad tiene su
// última lectura válida. Los tiempos son segundos desde el arranque.
class SeguimientoSensor {
 public:
  explicit SeguimientoSensor(uint32_t inicio_s = 0) : inicio_s_(inicio_s) {}

  void lectura_valida(uint32_t ahora_s);
  void fallo(uint32_t ahora_s, CodigoFallo codigo);

  // true si la última lectura fue buena y no tiene más de EDAD_MAXIMA_S.
  bool ok(uint32_t ahora_s) const;
  // Segundos desde la última lectura válida; false si nunca la hubo.
  bool edad_s(uint32_t ahora_s, uint32_t& edad) const;
  // Fallo activo, si lo hay. Un sensor que lleva más de EDAD_MAXIMA_S callado cuenta
  // como SinRespuesta aunque nadie haya llamado a fallo().
  bool fallo_activo(uint32_t ahora_s, CodigoFallo& codigo, uint32_t& desde_s) const;

 private:
  uint32_t inicio_s_;
  bool tiene_valida_ = false;
  uint32_t ultima_valida_s_ = 0;
  CodigoFallo codigo_ = CodigoFallo::Ninguno;
  uint32_t fallo_desde_s_ = 0;
};

// El SHT45 se da por saturado (condensación) si pasa este tiempo seguido al 100 %.
constexpr uint32_t SATURACION_TRAS_S = 60;

class DetectorSaturacion {
 public:
  // Se llama con cada lectura válida. Devuelve true si el sensor está saturado.
  bool actualizar(bool al_limite, uint32_t ahora_s);
  void reiniciar() { al_limite_ = false; }

 private:
  bool al_limite_ = false;
  uint32_t desde_s_ = 0;
};

}  // namespace setops
