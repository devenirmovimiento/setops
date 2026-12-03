// Fotografía de la estación y su JSON para /api/estado (docs/api.md).
#pragma once

#include <ArduinoJson.h>

#include <string>

#include "diagnostico.h"
#include "sensores.h"

namespace setops {

// Motivos de `actuadores.<id>.motivo`.
namespace motivo {
constexpr const char* EN_CONSIGNA = "en_consigna";
constexpr const char* BAJO_CONSIGNA = "bajo_consigna";
constexpr const char* RENOVACION = "renovacion";
constexpr const char* CO2_ALTO = "co2_alto";
constexpr const char* TIEMPO_MAXIMO = "tiempo_maximo";
constexpr const char* SIN_EFECTO = "sin_efecto";
constexpr const char* PAUSA = "pausa";  // pausa de mantenimiento (POST /api/pausa)
constexpr const char* FALLO_SENSOR = "fallo_sensor";
constexpr const char* NO_INSTALADO = "no_instalado";
constexpr const char* SIN_CONTROL = "sin_control";
}  // namespace motivo

struct EstadoActuador {
  bool instalado = true;
  bool encendido = false;
  const char* motivo = motivo::SIN_CONTROL;
  uint32_t encendido_s = 0;
  uint32_t bloqueo_restante_s = 0;
  // Agotó varias veces su tiempo máximo sin mover su variable (control.h). Sale en
  // `fallos` de /api/estado desde `sin_efecto_desde_s` hasta que vuelva a tener efecto.
  bool sin_efecto = false;
  uint32_t sin_efecto_desde_s = 0;
};

// Lo que /api/info y /api/estado cuentan de la actualización por WiFi (`POST /api/ota`).
// Nunca la contraseña.
struct InfoOta {
  bool habilitado = false;  // hay contraseña de actualización
  std::string particion;    // partición de aplicación en marcha: "app0" o "app1"
  // false mientras un firmware recién llegado por OTA está a prueba: si se reinicia
  // antes de confirmarse, vuelve el anterior.
  bool confirmado = true;
};

struct Instantanea {
  std::string nombre;
  std::string mac;  // como en /api/info: mayúsculas separada por `:`
  std::string version;
  uint32_t uptime_s = 0;
  bool wifi_conectada = false;
  int wifi_rssi_dbm = 0;

  SeguimientoSensor sht45;
  LecturaSht45 lectura_sht45;
  SeguimientoSensor scd40;
  LecturaScd40 lectura_scd40;
  // El SCD40 aceptó la altitud y la autocalibración de los ajustes en uso.
  bool scd40_configurado = false;

  EstadoActuador atomizador_a;
  EstadoActuador atomizador_b;
  EstadoActuador ventilador;
  int ventilador_potencia_pct = 0;
  EstadoActuador calentador;

  InfoOta ota;
  Diagnostico diagnostico;

  // Pausa de mantenimiento en curso y lo que le queda (control.h).
  bool pausa_activa = false;
  uint32_t pausa_restante_s = 0;
};

// Actuador apagado sin lazo de control (como en la versión 0.1.0), o porque la caja
// no lleva esa pieza.
EstadoActuador actuador_sin_control(bool instalado);

void ota_a_json(const InfoOta& ota, JsonObject destino);
// `{"activa": ..., "restante_s": ...}`: el grupo `pausa` de /api/estado y la respuesta de
// POST y DELETE /api/pausa. Sin pausa, `restante_s` es 0.
void pausa_a_json(bool activa, uint32_t restante_s, JsonObject destino);
void diagnostico_a_json(const Diagnostico& diagnostico, JsonObject destino);
void estado_a_json(const Instantanea& estado, JsonObject destino);
std::string serializar_estado(const Instantanea& estado);

}  // namespace setops
