// Firmware de la estación setops. Esta versión lee los sensores, guarda las consignas
// y sirve la API de docs/api.md. El lazo de control todavía no está: los actuadores se
// quedan apagados y la API los cuenta con motivo `sin_control`.
#include <Arduino.h>

#include <esp_mac.h>
#include <esp_timer.h>

#include "almacen.h"
#include "api.h"
#include "bus_sensores.h"
#include "config.h"
#include "nombre.h"
#include "red.h"
#include "servidor.h"

namespace {

// Tiempo que hay que mantener pulsado BOOT para abrir el portal.
const uint32_t PULSACION_PORTAL_MS = 3000;

setops::Consignas consignas;
setops::Entorno entorno;
bool calentador_instalado = true;
uint32_t boton_desde_ms = 0;
bool boton_pulsado = false;

// Segundos desde el arranque. No usa millis(), que se desborda a los 49 días.
uint32_t uptime_s() { return static_cast<uint32_t>(esp_timer_get_time() / 1000000LL); }

// Los actuadores no se conmutan en esta versión: salidas a nivel bajo (apagado), que
// es también como deben quedar ante cualquier duda.
void actuadores_a_estado_seguro() {
  const uint8_t pines[] = {PIN_ATOMIZADOR_A, PIN_ATOMIZADOR_B, PIN_VENTILADOR, PIN_CALENTADOR};
  for (uint8_t pin : pines) {
    digitalWrite(pin, LOW);
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
}

setops::Instantanea instantanea() {
  setops::Instantanea foto;
  foto.nombre = entorno.identidad.nombre;
  foto.version = entorno.identidad.version;
  foto.uptime_s = uptime_s();
  foto.wifi_conectada = red::conectada();
  foto.wifi_rssi_dbm = foto.wifi_conectada ? red::rssi_dbm() : 0;
  foto.sht45 = bus_sensores::seguimiento_sht45();
  foto.lectura_sht45 = bus_sensores::lectura_sht45();
  foto.scd40 = bus_sensores::seguimiento_scd40();
  foto.lectura_scd40 = bus_sensores::lectura_scd40();
  foto.atomizador_a = setops::actuador_sin_control(true);
  foto.atomizador_b = setops::actuador_sin_control(true);
  foto.ventilador = setops::actuador_sin_control(true);
  foto.ventilador_potencia_pct = 0;
  foto.calentador = setops::actuador_sin_control(calentador_instalado);
  return foto;
}

void atender_boton(uint32_t ahora_ms) {
  bool pulsado = digitalRead(PIN_BOTON_PORTAL) == LOW;
  if (!pulsado) {
    boton_pulsado = false;
    return;
  }
  if (!boton_pulsado) {
    boton_pulsado = true;
    boton_desde_ms = ahora_ms;
    return;
  }
  if (ahora_ms - boton_desde_ms >= PULSACION_PORTAL_MS && !red::portal_activo()) {
    Serial.println("[portal] Abierto con el botón BOOT");
    red::abrir_portal(true);
  }
}

}  // namespace

void setup() {
  actuadores_a_estado_seguro();
  pinMode(PIN_BOTON_PORTAL, INPUT_PULLUP);

  Serial.begin(115200);
  Serial.println();
  Serial.println("[setops] Firmware " SETOPS_VERSION);

  almacen::iniciar();
  consignas = almacen::leer_consignas();
  calentador_instalado = almacen::leer_calentador();

  uint8_t mac[6] = {0};
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  entorno.identidad.mac = setops::formatear_mac(mac);
  entorno.identidad.nombre = almacen::leer_nombre(setops::nombre_por_defecto(mac));
  entorno.identidad.version = SETOPS_VERSION;
  entorno.identidad.hardware = SETOPS_HARDWARE;
  entorno.consignas = &consignas;
  entorno.guardar = almacen::guardar_consignas;
  entorno.instantanea = instantanea;
  Serial.printf("[setops] Estación «%s», MAC %s\n", entorno.identidad.nombre.c_str(),
                entorno.identidad.mac.c_str());

  bus_sensores::iniciar(uptime_s());
  red::iniciar(entorno.identidad.nombre, entorno.identidad.mac);
  servidor::iniciar(&entorno);
}

void loop() {
  uint32_t ahora_ms = millis();
  bus_sensores::atender(ahora_ms, uptime_s());
  red::atender(ahora_ms);
  servidor::atender();
  atender_boton(ahora_ms);

  if (servidor::reinicio_pendiente(ahora_ms)) {
    Serial.println("[setops] Configuración nueva: reiniciando");
    actuadores_a_estado_seguro();
    delay(100);
    ESP.restart();
  }
  delay(2);
}
