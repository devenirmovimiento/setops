// Tramas I2C del SHT45 y del SCD40 (o SCD41) y seguimiento del estado de cada sensor.
// Lógica pura (sin Arduino): el bus lo maneja src/bus_sensores.cpp.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include <string>

namespace setops {

// Direcciones I2C de los dos sensores. Son fijas: ninguno deja cambiarla. El sensor de
// temperatura y humedad puede ser de otro modelo, con otras direcciones (clima.h).
constexpr uint8_t DIRECCION_I2C_SHT45 = 0x44;
constexpr uint8_t DIRECCION_I2C_SCD40 = 0x62;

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

// Corrección de calibración del SHT45 (ajustes `correccion_humedad_pct` y
// `correccion_temperatura_c` de /api/ajustes): lo que se suma a cada lectura válida. Dos
// SHT45 en la misma sala pueden diferir unas décimas, y con esto se igualan. Los límites
// son estrechos a propósito: es un ajuste fino, no una forma de tapar un sensor roto.
constexpr double CORRECCION_HUMEDAD_MAXIMA_PCT = 10.0;
constexpr double CORRECCION_TEMPERATURA_MAXIMA_C = 3.0;

struct CorreccionSht45 {
  double humedad_pct = 0;
  double temperatura_c = 0;
};

// La lectura con la corrección sumada, que es la que se publica y con la que se regula.
// La humedad se recorta a 0-100 %; todo va con un decimal. `al_limite` no cambia: la
// saturación se decide con lo que mide el sensor. Solo vale para una lectura ya dada por
// buena: si el sensor falla lo dice su SeguimientoSensor, que no ve la corrección, así
// que una corrección nunca convierte una lectura inválida en válida.
LecturaSht45 corregir_sht45(const LecturaSht45& medida, const CorreccionSht45& correccion);

// Respuesta de 6 bytes del SHT45 a una medida (T, CRC, HR, CRC).
// Devuelve Ninguno si vale; Crc o FueraDeRango si no (y no toca `lectura`).
CodigoFallo interpretar_sht45(const uint8_t trama[6], LecturaSht45& lectura);

// Respuesta de 9 bytes del SCD40 a read_measurement (CO2, T, HR, cada uno con CRC).
CodigoFallo interpretar_scd40(const uint8_t trama[9], LecturaScd40& lectura);

// Respuesta de 3 bytes a get_data_ready_status. Devuelve false si el CRC no cuadra.
bool interpretar_dato_listo_scd40(const uint8_t trama[3], bool& listo);

// Número de serie del SHT45 (hoja de datos del SHT4x, comando 0x89): 6 bytes, dos palabras
// con su CRC. Lo deja en `serie` como 8 cifras hexadecimales en mayúsculas. Devuelve false
// si un CRC no cuadra, y entonces no toca `serie`. Es para `GET /api/placa`.
constexpr uint8_t SHT45_LEER_SERIE = 0x89;
bool interpretar_serie_sht45(const uint8_t trama[6], std::string& serie);

// Número de serie del SCD40 (get_serial_number, sección 3.10.2 de su hoja de datos): 9
// bytes, tres palabras con su CRC. Lo deja como 12 cifras hexadecimales en mayúsculas.
bool interpretar_serie_scd40(const uint8_t trama[9], std::string& serie);

// Qué SCD4x es: el SCD41 y el SCD43 comparten dirección, comandos y tramas con el SCD40, así que
// el mismo código vale para los tres. Solo se enseña (`modelo` en /api/info y /api/placa).
// Desconocida: aún no se ha leído, no contestó a la pregunta o es otro.
enum class VarianteScd4x : uint8_t { Desconocida, Scd40, Scd41, Scd43 };
// "scd40", "scd41", "scd43"; nullptr si es desconocida.
const char* id_variante_scd4x(VarianteScd4x variante);
// Para los textos: "SCD41"... La desconocida, "SCD40".
const char* nombre_variante_scd4x(VarianteScd4x variante);
// Respuesta de 3 bytes a get_sensor_variant: la variante va en los 4 bits altos. Desconocida si
// el CRC no cuadra.
VarianteScd4x interpretar_variante_scd4x(const uint8_t trama[3]);

// --- Configuración y recalibración del SCD40 ---------------------------------------
//
// Códigos y tiempos de la hoja de datos del SCD4x de Sensirion (versión 1.7, abril de
// 2025), tabla 9 de la sección 3.5 «SCD4x Command Overview». Cada comando tiene además
// su apartado, que es el que se cita junto a cada constante. Las palabras son de 16 bits
// con el byte alto primero y cada una lleva detrás su CRC-8 (secciones 3.3 y 3.12).
namespace scd40 {
constexpr uint16_t EMPEZAR = 0x21B1;     // 3.6.1 start_periodic_measurement
constexpr uint16_t LEER = 0xEC05;        // 3.6.2 read_measurement (1 ms)
constexpr uint16_t PARAR = 0x3F86;       // 3.6.3 stop_periodic_measurement (500 ms)
constexpr uint16_t ALTITUD = 0x2427;     // 3.7.3 set_sensor_altitude (1 ms)
constexpr uint16_t RECALIBRAR = 0x362F;  // 3.8.1 perform_forced_recalibration (400 ms)
constexpr uint16_t AUTOCALIBRACION = 0x2416;  // 3.8.2 set_automatic_self_calibration_enabled (1 ms)
constexpr uint16_t DATO_LISTO = 0xE4B8;  // 3.9.2 get_data_ready_status (1 ms)
constexpr uint16_t SERIE = 0x3682;       // 3.10.2 get_serial_number (1 ms; solo en reposo)
// Estos dos, del driver oficial de Sensirion (embedded-i2c-scd4x, scd4x_i2c.h).
constexpr uint16_t VARIANTE = 0x202F;  // get_sensor_variant (1 ms; solo en reposo)
constexpr uint16_t PRESION = 0xE000;   // set_ambient_pressure (1 ms; también midiendo), en hPa

// Tiempo de ejecución de cada comando: hasta que pasa, el sensor no atiende otro.
constexpr uint32_t ESPERA_PARADA_MS = 500;         // 3.6.3
constexpr uint32_t ESPERA_AJUSTE_MS = 1;           // 3.7.3 y 3.8.2
constexpr uint32_t ESPERA_RECALIBRACION_MS = 400;  // 3.8.1

// La altitud y la autocalibración solo se aceptan en reposo (columna «During meas.» de
// la tabla 9) y viven en la RAM del sensor (3.10.1): se pierden si se queda sin
// corriente. Por eso se envían cada vez que se arranca la medida, y no se usa
// persist_settings, que gasta una EEPROM de 2000 escrituras.
constexpr int ALTITUD_MAXIMA_M = 3000;  // 3.7.3: de 0 a 3000 m

// 3.8.1, paso 1: antes de recalibrar, el sensor tiene que llevar al menos 3 minutos
// midiendo en el modo de trabajo y en aire de concentración constante.
constexpr uint32_t ESTABLE_TRAS_S = 180;
}  // namespace scd40

// Trama de 5 bytes de una escritura con argumento (secuencia «write» de la sección
// 3.4): el comando, la palabra y el CRC de la palabra.
constexpr size_t TRAMA_ESCRITURA_SCD40 = 5;
void codificar_escritura_scd40(uint16_t comando, uint16_t argumento,
                               uint8_t trama[TRAMA_ESCRITURA_SCD40]);

// set_sensor_altitude: metros sobre el nivel del mar, recortados a 0-3000.
void trama_altitud_scd40(int altitud_m, uint8_t trama[TRAMA_ESCRITURA_SCD40]);
// set_automatic_self_calibration_enabled: 1 la activa, 0 la apaga.
void trama_autocalibracion_scd40(bool activa, uint8_t trama[TRAMA_ESCRITURA_SCD40]);
// perform_forced_recalibration: la concentración real de CO2, en ppm.
void trama_recalibracion_scd40(int referencia_ppm, uint8_t trama[TRAMA_ESCRITURA_SCD40]);

// set_ambient_pressure: la presión real, en hPa, recortada a 700-1200. Manda sobre la altitud
// hasta que se vuelva a enviar la altitud o el sensor se reinicie.
void trama_presion_scd40(double presion_hpa, uint8_t trama[TRAMA_ESCRITURA_SCD40]);

// Cuándo se le dice al SCD4x la presión que mide un BME280 (clima.h): al arrancar la medida y
// cada vez que cambia CAMBIO_HPA o más. Sin presión se queda con la última o, si se vuelve a
// arrancar, con la altitud de los ajustes.
class PresionScd40 {
 public:
  static constexpr double CAMBIO_HPA = 1.0;
  bool pendiente(double presion_hpa) const;
  void enviada(double presion_hpa);
  // La medida se vuelve a arrancar: la configuración pone otra vez la altitud.
  void olvidar() { hay_enviada_ = false; }

 private:
  bool hay_enviada_ = false;
  double enviada_hpa_ = 0;
};

enum class RespuestaRecalibracion { Aceptada, Rechazada, Crc };

// Respuesta de 3 bytes a perform_forced_recalibration (3.8.1): 0xFFFF si el sensor la
// rechaza; si no, la corrección aplicada es la palabra menos 0x8000, en ppm (negativa
// si el sensor medía de más). Solo toca `correccion_ppm` si es Aceptada.
RespuestaRecalibracion interpretar_recalibracion_scd40(const uint8_t trama[3],
                                                       int& correccion_ppm);

// Lo que /api/ajustes pide al SCD40.
struct ConfigScd40 {
  int altitud_m = 0;
  bool autocalibracion = false;

  bool operator==(const ConfigScd40& otra) const {
    return altitud_m == otra.altitud_m && autocalibracion == otra.autocalibracion;
  }
  bool operator!=(const ConfigScd40& otra) const { return !(*this == otra); }
};

// Decide cuándo hay que (re)configurar el SCD40: compara lo que piden los ajustes con
// lo último que el sensor aceptó. Como el sensor solo se deja configurar en reposo,
// «pendiente» quiere decir «hay que parar la medida, configurar y volver a arrancar».
class ConfiguracionScd40 {
 public:
  // Lo que piden los ajustes ahora. Se puede llamar en cada vuelta.
  void desear(const ConfigScd40& config) { deseada_ = config; }
  const ConfigScd40& deseada() const { return deseada_; }

  // true si el sensor no tiene lo deseado, o no se sabe qué tiene.
  bool pendiente() const { return !hay_aplicada_ || aplicada_ != deseada_; }
  // true si el sensor aceptó justo lo que piden los ajustes (`configurado` en /api/estado).
  bool aplicada() const { return !pendiente(); }

  // El sensor ha aceptado `config` (la que se envió, que puede no ser ya la deseada).
  void aceptada(const ConfigScd40& config);
  // Ya no se sabe qué tiene el sensor: falló al configurarlo o se va a rearrancar la
  // medida (puede haberse quedado sin corriente y haber vuelto a sus valores de fábrica).
  void olvidar() { hay_aplicada_ = false; }

 private:
  ConfigScd40 deseada_;
  ConfigScd40 aplicada_;
  bool hay_aplicada_ = false;
};

// Lleva la cuenta de cuánto tiempo seguido lleva el SCD40 midiendo sin fallos, que es
// lo que hace falta para recalibrarlo (scd40::ESTABLE_TRAS_S).
class EstabilidadScd40 {
 public:
  // La medida periódica acaba de arrancar.
  void arranca(uint32_t ahora_s);
  // Cualquier fallo de lectura (bus, CRC, fuera de rango) vuelve a empezar la cuenta.
  void fallo(uint32_t ahora_s);
  // La medida se ha parado (reconfiguración, recalibración o sensor que no contesta).
  void parada() { midiendo_ = false; }

  bool midiendo() const { return midiendo_; }
  // Segundos seguidos midiendo sin fallos; 0 si no está midiendo.
  uint32_t estable_s(uint32_t ahora_s) const;
  bool preparado(uint32_t ahora_s) const { return midiendo_ && estable_s(ahora_s) >= scd40::ESTABLE_TRAS_S; }

 private:
  bool midiendo_ = false;
  uint32_t desde_s_ = 0;
};

// Resultado de una recalibración forzada, tal como lo necesita POST /api/calibracion/co2.
enum class EstadoCalibracionCo2 {
  Hecha,        // el sensor la aceptó; `correccion_ppm` vale
  NoPreparado,  // no lleva scd40::ESTABLE_TRAS_S midiendo sin fallos: ni se intentó
  Rechazada,    // el sensor contestó que no (0xFFFF)
  FalloBus,     // el sensor no contestó o la respuesta llegó corrupta
};

struct ResultadoCalibracionCo2 {
  EstadoCalibracionCo2 estado = EstadoCalibracionCo2::NoPreparado;
  int correccion_ppm = 0;
};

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
  // `edad_maxima_s` distinta de EDAD_MAXIMA_S, solo en los sensores que se miden despacio y con los
  // que no se decide nada (agua.h): nunca en uno del lazo.
  explicit SeguimientoSensor(uint32_t inicio_s = 0, uint32_t edad_maxima_s = EDAD_MAXIMA_S)
      : inicio_s_(inicio_s), edad_maxima_s_(edad_maxima_s) {}

  // Una lectura válida borra el fallo y pone a cero la cuenta de fallos seguidos.
  void lectura_valida(uint32_t ahora_s);
  void fallo(uint32_t ahora_s, CodigoFallo codigo);
  // Descarta la última lectura sin que sea un fallo: el sensor queda como recién
  // arrancado (ni `ok` ni fallo activo hasta EDAD_MAXIMA_S). Para cuando la lectura
  // guardada deja de valer por algo que ha hecho el firmware, como recalibrar.
  void invalidar(uint32_t ahora_s);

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
  // Lecturas fallidas desde que existe este seguimiento (el arranque de la placa, o el
  // momento en que se activó un sensor opcional), tengan o no fallo activo. Solo informa
  // (`GET /api/placa`): nada decide con ella. invalidar() no la borra.
  uint32_t fallos_totales() const { return fallos_totales_; }
  // La misma cuenta, desglosada por código: las cuatro suman fallos_totales(). Dice qué
  // revisar (sin respuesta: cable suelto o alimentación; CRC: ruido o cable largo). Con
  // Ninguno devuelve 0. También solo informa, e invalidar() tampoco la borra.
  uint32_t fallos_de(CodigoFallo codigo) const;

 private:
  bool caido() const;

  uint32_t inicio_s_;
  uint32_t edad_maxima_s_;
  bool tiene_valida_ = false;
  uint32_t ultima_valida_s_ = 0;
  CodigoFallo codigo_ = CodigoFallo::Ninguno;
  uint32_t fallo_desde_s_ = 0;
  uint8_t fallos_seguidos_ = 0;
  bool saturado_ = false;
  uint32_t fallos_totales_ = 0;
  // Por código, en el orden de CodigoFallo sin Ninguno.
  uint32_t fallos_por_codigo_[4] = {0, 0, 0, 0};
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
