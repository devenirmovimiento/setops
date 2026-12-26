// El sensor de temperatura y humedad de la caja, que puede ser de tres modelos: SHT45, SHT31 o
// BME280. Se declara en la composición (`sensores.sht45.modelo`); aquí se le habla a cada uno y
// sale siempre la misma `LecturaSht45`, con los mismos códigos de fallo. Todo lo que cuelga de
// ella (SeguimientoSensor, saturación, corrección de calibración y las salvaguardas del lazo) no
// sabe qué modelo hay. Lógica pura (sin Arduino): el bus de verdad lo pone src/bus_sensores.cpp y
// los tests, uno simulado.
//
// Por qué se declara y no se adivina: el SHT31 y el SHT45 comparten la dirección 0x44 y ninguna de
// sus hojas de datos dice qué hacen con los comandos del otro. Peor: el 0x24 con el que empieza la
// medida del SHT31 enciende en el SHT45 su calentador interno. Por eso, antes de la primera medida,
// al declarado se le pide algo que solo sabe contestar él (el registro de estado del SHT31, el
// identificador del BME280). Con otro modelo montado no hay lectura: es un sensor que no
// responde, y la niebla y el calor quedan apagados.
#pragma once

#include <stddef.h>
#include <stdint.h>

#include <string>

#include "sensores.h"

namespace setops {

enum class ModeloClima : uint8_t { Sht45, Sht31, Bme280 };

// Ids estables de la API y de la NVS: "sht45", "sht31", "bme280".
const char* id_modelo_clima(ModeloClima modelo);
bool modelo_clima_desde_id(const std::string& id, ModeloClima& modelo);
// Para los textos: "SHT45", "SHT31", "BME280".
const char* nombre_modelo_clima(ModeloClima modelo);

// Las direcciones en las que puede estar. `segunda` es 0 si solo tiene una.
struct DireccionesClima {
  uint8_t primera;
  uint8_t segunda;
};
DireccionesClima direcciones_clima(ModeloClima modelo);
// "0x44", o "0x76 ni en 0x77": para «no responde en …».
std::string texto_direcciones_clima(ModeloClima modelo);

// Lo que el lector necesita del bus I2C.
class BusI2c {
 public:
  virtual ~BusI2c() = default;
  virtual bool escribir(uint8_t direccion, const uint8_t* datos, size_t cuantos) = 0;
  virtual bool leer(uint8_t direccion, uint8_t* destino, size_t cuantos) = 0;
  // Espera al menos esos milisegundos.
  virtual void esperar(uint32_t ms) = 0;
};

// Comandos de la hoja de datos del SHT3x-DIS de Sensirion.
namespace sht31 {
constexpr uint8_t DIRECCION_BAJA = 0x44;  // ADDR a masa
constexpr uint8_t DIRECCION_ALTA = 0x45;  // ADDR a 3V3
constexpr uint16_t MEDIR = 0x2400;   // una medida, repetibilidad alta, sin retener SCL
constexpr uint16_t ESTADO = 0xF32D;  // registro de estado: una palabra con su CRC
constexpr uint32_t CONVERSION_MS = 16;  // 15 ms como mucho
}  // namespace sht31

// Registros de la hoja de datos del BME280 de Bosch (BST-BME280-DS001, revisión 1.23).
namespace bme280 {
constexpr uint8_t DIRECCION_BAJA = 0x76;  // SDO a masa
constexpr uint8_t DIRECCION_ALTA = 0x77;  // SDO a 3V3
constexpr uint8_t REG_ID = 0xD0;
constexpr uint8_t ID = 0x60;  // el BMP280, que no mide humedad, da 0x58
constexpr uint8_t REG_CALIBRACION_1 = 0x88;  // T y P, y dig_H1 en el último byte
constexpr uint8_t REG_CALIBRACION_2 = 0xE1;  // el resto de la humedad
constexpr size_t BYTES_CALIBRACION_1 = 26;
constexpr size_t BYTES_CALIBRACION_2 = 7;
constexpr size_t BYTES_CALIBRACION = BYTES_CALIBRACION_1 + BYTES_CALIBRACION_2;
constexpr uint8_t REG_CTRL_HUM = 0xF2;
constexpr uint8_t REG_CTRL_MEAS = 0xF4;
constexpr uint8_t CTRL_HUM = 0x01;   // humedad ×1
constexpr uint8_t CTRL_MEAS = 0x25;  // temperatura ×1, presión ×1, una medida y a dormir
constexpr uint8_t MIDIENDO = 0x08;   // bit de `status` (0xF3)
constexpr uint32_t CONVERSION_MS = 11;  // 9,3 ms como mucho con ×1 en las tres (apéndice B)
// De ctrl_hum (0xF2) a hum_lsb (0xFE), de una vez.
constexpr size_t BYTES_MEDIDA = 13;

struct Calibracion {
  uint16_t t1 = 0;
  int16_t t2 = 0, t3 = 0;
  uint16_t p1 = 0;
  int16_t p2 = 0, p3 = 0, p4 = 0, p5 = 0, p6 = 0, p7 = 0, p8 = 0, p9 = 0;
  uint8_t h1 = 0;
  int16_t h2 = 0;
  uint8_t h3 = 0;
  int16_t h4 = 0, h5 = 0;
  int8_t h6 = 0;
};
Calibracion interpretar_calibracion(const uint8_t bytes[BYTES_CALIBRACION]);
}  // namespace bme280

// Respuesta de 6 bytes del SHT31 a una medida (T, CRC, HR, CRC). Como interpretar_sht45().
CodigoFallo interpretar_sht31(const uint8_t trama[6], LecturaSht45& lectura);

// Los registros de una medida del BME280 (BYTES_MEDIDA). SinRespuesta si no ha medido con lo
// pedido (sigue midiendo, o se reinició a media medida); FueraDeRango si un valor no puede
// ser. Solo toca `lectura` y `presion_hpa` si vale.
CodigoFallo interpretar_bme280(const uint8_t trama[bme280::BYTES_MEDIDA],
                               const bme280::Calibracion& calibracion, LecturaSht45& lectura,
                               double& presion_hpa);

class LectorClima {
 public:
  explicit LectorClima(ModeloClima modelo = ModeloClima::Sht45);

  // Una medida entera. Bloquea unos 10 ms con el SHT45, 17 con el SHT31 y 15 con el BME280 (30
  // la primera vez, por su calibración). Ninguno: `lectura` vale. Si no, no la toca.
  CodigoFallo medir(BusI2c& bus, LecturaSht45& lectura);

  ModeloClima modelo() const { return modelo_; }
  // Donde contestó; mientras no se haya encontrado, su primera dirección.
  uint8_t direccion() const { return direccion_; }
  // Presión de la última medida válida del BME280. false con los otros modelos, o si la última
  // medida falló.
  bool presion_hpa(double& hpa) const;

 private:
  bool localizar(BusI2c& bus);
  bool es_el_declarado(BusI2c& bus, uint8_t direccion) const;
  CodigoFallo medir_localizado(BusI2c& bus, LecturaSht45& lectura);
  CodigoFallo medir_sensirion(BusI2c& bus, LecturaSht45& lectura);
  CodigoFallo medir_bme280(BusI2c& bus, LecturaSht45& lectura);

  ModeloClima modelo_;
  uint8_t direccion_;
  bool localizado_ = false;
  // Fallos sin respuesta seguidos: al llegar a FALLOS_SEGUIDOS_PARA_CAIDO se vuelve a buscar, por
  // si lo han cambiado por otro (otra dirección, otra calibración).
  uint8_t sin_respuesta_ = 0;
  bool hay_calibracion_ = false;
  bme280::Calibracion calibracion_;
  bool hay_presion_ = false;
  double presion_hpa_ = 0;
};

}  // namespace setops
