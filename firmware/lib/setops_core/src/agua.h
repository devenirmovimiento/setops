// Sondas opcionales de pH y de conductividad (EC) del agua, para cultivo en agua: placas I2C que
// dan el valor ya calculado y guardan ellas su calibración. No hay ajuste que las active: la
// placa las busca y, si contestan y son lo que tienen que ser, las da por instaladas hasta que se
// reinicie. Solo informan: no entran en `EntradasControl`, ningún actuador las mira y no hay
// dosificación de ninguna clase.
//
// Aquí viven el ritmo (una orden, esperar sin bloquear, recoger la respuesta en otra vuelta de
// loop()), el seguimiento y la cola de calibración. Cómo se habla con cada modelo está en su
// `ProtocoloAgua`: hoy, el de Atlas Scientific (ezo.h). Lógica pura (sin Arduino): el bus lo da
// src/bus_sensores.cpp. Contrato: docs/api.md, `sensores.ph` y «/api/calibracion/agua».
#pragma once

#include <ArduinoJson.h>
#include <stddef.h>
#include <stdint.h>

#include <string>
#include <vector>

#include "clima.h"      // BusI2c
#include "consignas.h"  // DetalleError
#include "sensores.h"

namespace setops {

enum class MagnitudAgua { Ph, Ec };
constexpr int SONDAS_AGUA = 2;
// Su id en la API, en el orden de MagnitudAgua.
constexpr const char* const IDS_SONDAS_AGUA[SONDAS_AGUA] = {"ph", "ec"};

namespace agua {
// Cada cuánto se mide: el agua de un depósito cambia despacio.
constexpr uint32_t PERIODO_MS = 30000;
// Tras un fallo se reintenta antes: tres seguidos (FALLOS_SEGUIDOS_PARA_CAIDO), 30 s.
constexpr uint32_t REINTENTO_MS = 10000;
constexpr uint32_t BUSCAR_MS = 60000;
// Pasado esto sin una lectura válida no vale, haya o no contado fallos. Es más que en los sensores
// del lazo (EDAD_MAXIMA_S) porque se mide cada 30 s y nada se decide con ella.
constexpr uint32_t EDAD_MAXIMA_AGUA_S = 120;
// Una placa que dice que sigue ocupada: cuánto se le da de más cada vez, y cuántas veces.
constexpr uint32_t OCUPADA_MS = 200;
constexpr uint8_t OCUPADA_VECES = 5;
// La temperatura a la que se refieren las lecturas sin una sonda en el agua, y a la que se calibra.
constexpr double REFERENCIA_C = 25.0;
// Una temperatura del agua fuera de aquí no se usa para compensar.
constexpr double AGUA_MINIMA_C = 0.0;
constexpr double AGUA_MAXIMA_C = 60.0;
constexpr double PH_MAXIMO = 14.0;
constexpr double EC_MAXIMA_US_CM = 500000.0;
// Solución patrón de EC que se admite, en µS/cm.
constexpr double PATRON_MINIMO_US_CM = 50.0;
constexpr double PATRON_MAXIMO_US_CM = 150000.0;
constexpr size_t RESPUESTA_MAXIMA = 40;
}  // namespace agua

// Los puntos de calibración. pH: el medio (7), que es el primero y borra los otros dos, el bajo (4)
// y el alto (10). EC: en seco, que va primero, y una solución patrón. Borrar olvida todos.
enum class PuntoAgua { Medio, Bajo, Alto, Seco, Patron, Borrar };
const char* id_punto_agua(PuntoAgua punto);

struct PeticionCalibracionAgua {
  MagnitudAgua sonda = MagnitudAgua::Ph;
  PuntoAgua punto = PuntoAgua::Medio;
  double valor = 0;  // solo con medio, bajo, alto y patron
};

// El cuerpo de POST /api/calibracion/agua: `sonda`, `punto` y `valor`. false y los errores si algo
// falta, sobra o no vale. En pH, `valor` se puede omitir: 7, 4 o 10.
bool leer_calibracion_agua(JsonObjectConst cuerpo, PeticionCalibracionAgua& peticion,
                           std::vector<DetalleError>& errores);

// Una orden y lo que hay que esperar antes de recoger la respuesta. Vacía: no hay tal orden.
struct OrdenAgua {
  std::string texto;
  uint32_t espera_ms = 0;
};

enum class RespuestaAgua { Bien, Rechazada, Ocupada, SinDatos };

// Cómo se habla con un modelo de placa. Otro modelo es otra clase como la de ezo.h.
class ProtocoloAgua {
 public:
  virtual ~ProtocoloAgua() = default;
  virtual const char* id() const = 0;
  virtual uint8_t direccion(MagnitudAgua sonda) const = 0;
  virtual OrdenAgua identificar() const = 0;
  virtual bool es(MagnitudAgua sonda, const std::string& respuesta) const = 0;
  virtual OrdenAgua compensar(double temperatura_c) const = 0;
  virtual OrdenAgua medir() const = 0;
  virtual OrdenAgua consultar_calibracion() const = 0;
  // `intento` 0, 1…: las formas de pedir lo mismo que admiten sus distintas versiones. Con el
  // texto vacío no quedan más.
  virtual OrdenAgua calibrar(const PeticionCalibracionAgua& peticion, int intento) const = 0;
  // Lo recibido, tal cual del bus, en su texto.
  virtual RespuestaAgua interpretar(const uint8_t* datos, size_t cuantos,
                                    std::string& texto) const = 0;
  virtual bool valor(MagnitudAgua sonda, const std::string& respuesta, double& valor) const = 0;
  virtual bool puntos(const std::string& respuesta, int& puntos) const = 0;
};

enum class ResultadoCalibracionAgua { Ninguno, Hecha, Rechazada, SinRespuesta };

// Una sonda del agua: búsqueda, ritmo, seguimiento y calibración.
class SondaAgua {
 public:
  SondaAgua(MagnitudAgua sonda, const ProtocoloAgua& protocolo)
      : sonda_(sonda), protocolo_(&protocolo) {}

  // En cada vuelta de loop(): como mucho una transacción corta en el bus, sin esperas. Con
  // `bus_bien` a false (diagnosticado como mal) no se toca. `hay_temperatura`: la sonda de
  // temperatura está en el agua y va bien.
  void atender(BusI2c& bus, bool bus_bien, bool hay_temperatura, double temperatura_c,
               uint32_t ahora_ms, uint32_t ahora_s);

  // Deja pedida una calibración, que se hace en las vueltas siguientes (unos 3 s). false si ya hay
  // otra o la sonda no está bien.
  bool calibrar(const PeticionCalibracionAgua& peticion, uint32_t ahora_s);
  bool calibrando() const { return hay_calibracion_; }
  ResultadoCalibracionAgua ultimo_resultado() const { return resultado_; }
  PuntoAgua ultimo_punto() const { return ultimo_punto_; }

  bool instalada() const { return instalada_; }
  const char* modelo() const { return protocolo_->id(); }
  uint8_t direccion() const { return protocolo_->direccion(sonda_); }
  const SeguimientoSensor& seguimiento() const { return seguimiento_; }
  // Última lectura válida. Solo vale mientras seguimiento().ok().
  double valor() const { return valor_; }
  // La temperatura con la que se compensó; false si fue la de referencia, por no haber otra.
  bool compensacion_c(double& temperatura_c) const;
  // Cuántos puntos dice la placa que tiene calibrados; false mientras no lo ha dicho.
  bool puntos(int& puntos) const;

 private:
  enum class Paso { Reposo, Identificar, Compensar, Medir, Consultar, CompensarCal, Calibrar };

  bool enviar(BusI2c& bus, const OrdenAgua& orden, Paso paso, uint32_t ahora_ms);
  void reposar(uint32_t espera_ms, uint32_t ahora_ms);
  void fallar(CodigoFallo codigo, uint32_t ahora_ms, uint32_t ahora_s);
  void terminar_calibracion(ResultadoCalibracionAgua resultado, uint32_t ahora_ms);
  void recogida(BusI2c& bus, RespuestaAgua respuesta, const std::string& texto, uint32_t ahora_ms,
                uint32_t ahora_s);

  MagnitudAgua sonda_;
  const ProtocoloAgua* protocolo_;
  bool instalada_ = false;
  Paso paso_ = Paso::Reposo;
  // Desde cuándo y cuánto hay que esperar para lo siguiente: recoger, o empezar otra vuelta.
  uint32_t desde_ms_ = 0;
  uint32_t espera_ms_ = 0;
  uint8_t ocupada_ = 0;
  SeguimientoSensor seguimiento_{0, agua::EDAD_MAXIMA_AGUA_S};
  double valor_ = 0;
  // La temperatura mandada en esta vuelta y la de la última lectura válida.
  bool compensa_ = false;
  double compensa_c_ = agua::REFERENCIA_C;
  bool compensada_ = false;
  double compensada_c_ = agua::REFERENCIA_C;
  bool hay_puntos_ = false;
  int puntos_ = 0;
  bool hay_calibracion_ = false;
  int intento_ = 0;
  PeticionCalibracionAgua calibracion_;
  ResultadoCalibracionAgua resultado_ = ResultadoCalibracionAgua::Ninguno;
  PuntoAgua ultimo_punto_ = PuntoAgua::Medio;
};

// Lo que se cuenta de una sonda en /api/estado y /api/calibracion/agua.
struct FotoAgua {
  bool instalada = false;
  uint8_t direccion = 0;
  SeguimientoSensor seguimiento{0, agua::EDAD_MAXIMA_AGUA_S};
  double valor = 0;
  bool compensada = false;
  double compensacion_c = 0;
  bool hay_puntos = false;
  int puntos = 0;
  bool calibrando = false;
  ResultadoCalibracionAgua resultado = ResultadoCalibracionAgua::Ninguno;
  PuntoAgua punto = PuntoAgua::Medio;
};
FotoAgua foto_agua(const SondaAgua& sonda);

// GET /api/calibracion/agua: las dos, `null` la que la caja no lleva.
void calibracion_agua_a_json(const FotoAgua fotos[SONDAS_AGUA], JsonObject destino);

}  // namespace setops
