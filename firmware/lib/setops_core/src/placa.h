// La ficha de la placa para `GET /api/placa` (docs/api.md): el chip, la red, el bus I2C
// con las direcciones que contestan, cada sensor, cada salida y los pines que no se
// pueden usar para otra cosa. Solo informa: nada del lazo de control la mira.
// Lógica pura, con tests nativos; src/main.cpp la rellena con los datos del ESP32.
#pragma once

#include <stdint.h>

#include <ArduinoJson.h>

#include <string>
#include <vector>

#include "bus.h"

namespace setops {

struct ChipPlaca {
  std::string modelo;  // "ESP32-D0WD-V3"
  // Revisión del silicio como la da el ESP-IDF: mayor × 100 + menor (301 = v3.1).
  int revision = 0;
  int nucleos = 0;
  int frecuencia_mhz = 0;
  uint32_t flash_bytes = 0;
  std::string particion;  // partición de aplicación en marcha; vacía = no se sabe
  std::string sdk;        // versión del ESP-IDF
};

// Nunca la contraseña de la WiFi.
struct RedPlaca {
  bool conectada = false;
  // Lo que sigue, salvo `mdns`, solo vale con `conectada`.
  std::string ip;
  std::string ssid;
  int canal = 0;
  int rssi_dbm = 0;
  // "setops-<nombre>.local"; vacío si mDNS no ha arrancado.
  std::string mdns;
};

// Cadenas de `sensores.<id>.conexion`. Estables: la web las compara.
namespace conexion_sensor {
constexpr const char* I2C = "i2c";          // lleva `direccion`
constexpr const char* DIGITAL = "digital";  // un contacto en un GPIO; lleva `pin`
constexpr const char* UN_HILO = "un_hilo";  // bus de un hilo (1-Wire); lleva `pin`
}  // namespace conexion_sensor

enum class Deteccion { NoSeSabe, No, Si };

struct SensorPlaca {
  // La caja lo lleva. El SHT45 y el SCD40, siempre; los opcionales, según su ajuste.
  bool instalado = true;
  // Para los de I2C lo decide la ficha con el escaneo y `responde`; este campo es el de
  // los demás (la sonda de un hilo). NoSeSabe sale como `null`.
  Deteccion detectado = Deteccion::NoSeSabe;
  // Sensor de I2C que está dando lecturas válidas ahora mismo: cuenta como detectado
  // aunque no contestara al escaneo (pudo pillarlo a media medida).
  bool responde = false;
  std::string serie;   // vacía = el sensor no la da o aún no se ha leído
  uint32_t fallos = 0;  // desde el arranque (o desde que se activó su ajuste)
};

struct SalidaPlaca {
  int pin = -1;
  bool instalado = true;
  bool activo_bajo = false;
  bool pwm = false;
  int canal = -1;  // canal del periférico LEDC; solo con `pwm`
  // Qué la conmuta (composicion.h, `id_conmutador`); solo con la capacidad `composicion`.
  const char* conmutador = nullptr;
  // Su función (funcion.h, `id_funcion`); con nullptr no sale.
  const char* funcion = nullptr;
};

// Una salida añadida, con su id.
struct SalidaPlacaExtra {
  std::string id;
  SalidaPlaca salida;
};

// Cadenas de `pines_reservados[].uso`. Estables: la web las compara.
namespace uso_pin {
constexpr const char* BOTON_BOOT = "boton_boot";  // abre el portal; además, pin de arranque
constexpr const char* LED = "led";                // LED de la placa; además, pin de arranque
constexpr const char* FLASH = "flash";            // van a la memoria flash: nada conectado
constexpr const char* SERIE_TX = "serie_tx";      // puerto serie del USB
constexpr const char* SERIE_RX = "serie_rx";
// Contacto en paralelo con el botón de una placa de atomizador (`pin_pulso` de la
// composición). El de un atomizador añadido es "boton_<id>".
constexpr const char* BOTON_ATOMIZADOR_A = "boton_atomizador_a";
constexpr const char* BOTON_ATOMIZADOR_B = "boton_atomizador_b";
constexpr const char* PREFIJO_BOTON = "boton_";
}  // namespace uso_pin

struct PinReservado {
  int pin;
  std::string uso;
};

// La NVS (grupo `nvs`, capacidad `nvs`): entradas de toda la partición según
// `nvs_get_stats` y el último fallo al escribir desde el arranque.
struct NvsPlaca {
  bool hay_estadisticas = false;  // sin ellas, las tres cuentas salen como null
  uint32_t entradas_usadas = 0;
  uint32_t entradas_libres = 0;
  uint32_t entradas_total = 0;
  bool hay_error = false;  // sin él, `ultimo_error` es null
  std::string error_codigo;  // `ESP_FAIL`...
  std::string error_clave;   // la clave que no se pudo escribir
  uint32_t error_desde_s = 0;  // segundos desde el arranque, del reloj de `ahora_s`
};

struct FichaPlaca {
  ChipPlaca chip;
  RedPlaca red;

  int i2c_pin_sda = -1;
  int i2c_pin_scl = -1;
  uint32_t i2c_frecuencia_hz = 0;
  EscaneoI2c escaneo;
  // Segundos desde el arranque, del mismo reloj que el escaneo: para su `edad_s`.
  uint32_t ahora_s = 0;

  SensorPlaca sht45;
  SensorPlaca scd40;
  SensorPlaca deposito;
  int deposito_pin = -1;
  SensorPlaca sustrato;
  int sustrato_pin = -1;

  SalidaPlaca atomizador_a;
  SalidaPlaca atomizador_b;
  SalidaPlaca ventilador;
  SalidaPlaca calentador;
  // Las añadidas, detrás de las cuatro de siempre y en el orden de la composición.
  std::vector<SalidaPlacaExtra> extras;

  // Pines que no son de un sensor ni de una salida y tampoco están libres. Salen ordenados
  // por número de pin, estén como estén aquí.
  std::vector<PinReservado> reservados;

  // El grupo `pines` (capacidad `composicion_pines`): los GPIO que valen para una salida y no
  // usa nadie, y los que solo son de entrada. Sin `hay_pines` no sale.
  bool hay_pines = false;
  std::vector<int> libres_salida;
  std::vector<int> solo_entrada;

  // El grupo `nvs`. Sin `hay_nvs` no sale.
  bool hay_nvs = false;
  NvsPlaca nvs;
};

void placa_a_json(const FichaPlaca& ficha, JsonObject destino);
std::string serializar_placa(const FichaPlaca& ficha);

}  // namespace setops
