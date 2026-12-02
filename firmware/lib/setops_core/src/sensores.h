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

// Una lectura es vieja, y el sensor deja de estar `ok`, pasados estos segundos. Es una
// salvaguarda: ningún otro ajuste de este archivo alarga ese plazo.
constexpr uint32_t EDAD_MAXIMA_S = 30;

// Fallos seguidos (sin una lectura válida entre medias) que hacen falta para dar un
// sensor por caído. Uno o dos sueltos (un CRC, un NACK por ruido en el bus) no cortan
// la niebla ni el calor: mientras tanto vale la última lectura válida, siempre que no
// supere EDAD_MAXIMA_S. La saturación no espera: cuenta desde el primer aviso.
constexpr uint8_t FALLOS_SEGUIDOS_PARA_CAIDO = 3;

// Lleva la cuenta de si un sensor está bien, desde cuándo falla y qué edad tiene su
// última lectura válida. Los tiempos son segundos desde el arranque.
class SeguimientoSensor {
 public:
  explicit SeguimientoSensor(uint32_t inicio_s = 0) : inicio_s_(inicio_s) {}

  // Una lectura válida borra el fallo y pone a cero la cuenta de fallos seguidos.
  void lectura_valida(uint32_t ahora_s);
  void fallo(uint32_t ahora_s, CodigoFallo codigo);

  // true si hay una lectura válida de no más de EDAD_MAXIMA_S y no hay fallo activo
  // (FALLOS_SEGUIDOS_PARA_CAIDO seguidos, o saturación).
  bool ok(uint32_t ahora_s) const;
  // Segundos desde la última lectura válida; false si nunca la hubo.
  bool edad_s(uint32_t ahora_s, uint32_t& edad) const;
  // Fallo activo, si lo hay: tras FALLOS_SEGUIDOS_PARA_CAIDO fallos seguidos o una
  // saturación. Un sensor que lleva más de EDAD_MAXIMA_S sin lectura válida también
  // cuenta como fallo aunque no se haya llegado a esa cuenta: con el código del último
  // fallo suelto si lo hubo, o SinRespuesta si nadie llamó a fallo().
  bool fallo_activo(uint32_t ahora_s, CodigoFallo& codigo, uint32_t& desde_s) const;
  // Fallos desde la última lectura válida.
  uint8_t fallos_seguidos() const { return fallos_seguidos_; }

 private:
  bool caido() const;

  uint32_t inicio_s_;
  bool tiene_valida_ = false;
  uint32_t ultima_valida_s_ = 0;
  CodigoFallo codigo_ = CodigoFallo::Ninguno;
  uint32_t fallo_desde_s_ = 0;
  uint8_t fallos_seguidos_ = 0;
  bool saturado_ = false;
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
