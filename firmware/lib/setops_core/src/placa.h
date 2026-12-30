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
#include "clima.h"
#include "agua.h"
#include "recuperacion_red.h"
#include "suelo.h"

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

  // Las caídas de la WiFi desde el arranque (SeguimientoRed; capacidad `diagnostico_red`).
  // Sin `hay_caidas` no salen. Valen con o sin `conectada`.
  bool hay_caidas = false;
  uint32_t caidas = 0;
  bool hubo_caida = false;      // sin ella, `ultima_caida_s` es null
  uint32_t ultima_caida_s = 0;
  uint32_t sin_red_s = 0;
  uint32_t portales_sin_red = 0;

  // Lo que ha hecho la placa para volver a la WiFi (RecuperacionRed; capacidad
  // `recuperacion_red`), desde el arranque, y la última caída larga, que sobrevive a un reinicio.
  bool hay_recuperacion = false;
  uint32_t reintentos = 0;
  uint32_t reinicios_radio = 0;
  uint8_t clientes_portal = 0;  // ahora
  uint8_t ultimo_error = 0;
  bool hay_ultima_larga = false;
  CaidaRed ultima_larga;
};

// Lleva la cuenta de las veces que se ha perdido la WiFi desde el arranque, para que la web
// distinga un hueco en el histórico porque la placa se quedó sin red de uno porque se colgó
// o se reinició. Vive en RAM: un reinicio la pone a cero. Solo informa (`GET /api/placa`):
// nada del lazo de control la mira. Lógica pura; src/red.cpp la llama en cada vuelta.
class SeguimientoRed {
 public:
  // En cada vuelta de loop(), con si hay conexión y los milisegundos desde el arranque
  // (los de millis(): aguanta su desbordamiento). La primera llamada solo fija el punto de
  // partida.
  void actualizar(bool conectada, uint32_t ahora_ms);
  // Se ha abierto el portal de configuración solo, por llevar demasiado sin red (no el del
  // botón BOOT ni el de una placa sin WiFi configurada).
  void portal_abierto() {
    if (portales_ < UINT32_MAX) portales_++;
  }

  // Veces que se ha pasado de tener conexión a no tenerla. El tiempo que tarda en conectar
  // al arrancar no es una caída.
  uint32_t caidas() const { return caidas_; }
  // Lo que duró la última caída; si sigue caída, lo que lleva. false si no ha habido ninguna.
  bool ultima_caida_s(uint32_t& segundos) const;
  // Segundos sin conexión desde el arranque: las caídas y lo que tardó en conectar la
  // primera vez (todo el rato, si el router estaba apagado).
  uint32_t sin_red_s() const { return a_segundos(sin_red_ms_); }
  uint32_t portales_sin_red() const { return portales_; }

  // Copia las cuentas a la ficha y las marca para que salgan.
  void rellenar(RedPlaca& red) const;

 private:
  static uint32_t a_segundos(uint64_t ms);

  bool iniciado_ = false;
  bool conectada_ = false;
  uint32_t anterior_ms_ = 0;
  uint32_t caidas_ = 0;
  bool hubo_caida_ = false;
  bool en_caida_ = false;
  uint64_t ultima_caida_ms_ = 0;
  uint64_t sin_red_ms_ = 0;
  uint32_t portales_ = 0;
};

// Cadenas de `sensores.<id>.conexion`. Estables: la web las compara.
namespace conexion_sensor {
constexpr const char* I2C = "i2c";          // lleva `direccion`
constexpr const char* DIGITAL = "digital";  // un contacto en un GPIO; lleva `pin`
constexpr const char* UN_HILO = "un_hilo";  // bus de un hilo (1-Wire); lleva `pin`
constexpr const char* ANALOGICA = "analogica";  // una tensión en un pin del ADC1; lleva `pin`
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
  // `fallos` desglosado por código (`fallos_por_tipo`, capacidad `diagnostico_red`): solo
  // los sensores que llevan un SeguimientoSensor (el depósito no: sus `fallos` son las
  // veces que se quedó sin agua). Sin `hay_fallos_por_tipo` no sale.
  bool hay_fallos_por_tipo = false;
  uint32_t fallos_sin_respuesta = 0;
  uint32_t fallos_crc = 0;
  uint32_t fallos_fuera_de_rango = 0;
  uint32_t fallos_saturado = 0;
};

// Un sensor que la caja no lleva.
inline SensorPlaca sensor_ausente() {
  SensorPlaca sensor;
  sensor.instalado = false;
  return sensor;
}

class SeguimientoSensor;
// Copia a la ficha los fallos del seguimiento, el total y el desglose.
void rellenar_fallos(const SeguimientoSensor& seguimiento, SensorPlaca& sensor);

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
  // Veces que se ha liberado el bus desde el arranque (DiagnosticoBus::recuperaciones;
  // capacidad `diagnostico_red`). Sin `hay_recuperaciones` no sale.
  bool hay_recuperaciones = false;
  uint32_t i2c_recuperaciones = 0;
  EscaneoI2c escaneo;
  // Segundos desde el arranque, del mismo reloj que el escaneo: para su `edad_s`.
  uint32_t ahora_s = 0;

  SensorPlaca sht45;
  // Su modelo, donde contesta y, si mide presión (el BME280), la última.
  ModeloClima modelo_clima = ModeloClima::Sht45;
  uint8_t sht45_direccion = DIRECCION_I2C_SHT45;
  bool hay_presion = false;
  double presion_hpa = 0;
  SensorPlaca scd40;
  VarianteScd4x variante_scd4x = VarianteScd4x::Desconocida;
  SensorPlaca deposito;
  int deposito_pin = -1;
  SensorPlaca sustrato;
  int sustrato_pin = -1;
  // El sensor de luz (bh1750.h). Sin `bh1750.instalado` no sale: se detecta solo.
  SensorPlaca bh1750 = sensor_ausente();
  uint8_t bh1750_direccion = 0;
  // El segundo sensor de temperatura y humedad (clima_2.h). Sin `clima_2.instalado` no sale.
  SensorPlaca clima_2 = sensor_ausente();
  ModeloClima clima_2_modelo = ModeloClima::Sht31;
  SitioClima clima_2_sitio = SitioClima::Caja;
  uint8_t clima_2_direccion = 0;
  // Las sondas de humedad del suelo (suelo.h). Sin `instalado` no salen.
  SensorPlaca suelo[MAX_SONDAS_SUELO] = {sensor_ausente(), sensor_ausente()};
  int suelo_pin[MAX_SONDAS_SUELO] = {-1, -1};

  // Las sondas de pH y de conductividad del agua (agua.h). Sin `instalado` no salen.
  SensorPlaca agua[SONDAS_AGUA] = {sensor_ausente(), sensor_ausente()};
  uint8_t agua_direccion[SONDAS_AGUA] = {0, 0};
  const char* agua_modelo[SONDAS_AGUA] = {nullptr, nullptr};

  // El flotador de la bandeja. Sin `instalado` no sale.
  SensorPlaca bandeja = sensor_ausente();
  int bandeja_pin = -1;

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
