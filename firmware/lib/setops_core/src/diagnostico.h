// Diagnóstico de la estación para `diagnostico` en /api/estado (docs/api.md): por qué se
// reinició la placa, cuánta memoria queda, cuánto se retrasa el lazo de control y cuántas
// veces ha arrancado.
// Lógica pura, con tests nativos; src/main.cpp le pasa los datos del ESP32.
#pragma once

#include <stdint.h>

namespace setops {

// Mismos valores numéricos que `esp_reset_reason_t` del ESP-IDF (esp_system.h).
// src/main.cpp comprueba al compilar que coinciden.
namespace causa_reinicio {
constexpr int DESCONOCIDA = 0;    // ESP_RST_UNKNOWN
constexpr int ENCENDIDO = 1;      // ESP_RST_POWERON
constexpr int PIN_EXTERNO = 2;    // ESP_RST_EXT
constexpr int SOFTWARE = 3;       // ESP_RST_SW
constexpr int PANICO = 4;         // ESP_RST_PANIC
constexpr int PERRO_INT = 5;      // ESP_RST_INT_WDT
constexpr int PERRO_TAREA = 6;    // ESP_RST_TASK_WDT
constexpr int PERRO_OTRO = 7;     // ESP_RST_WDT
constexpr int SUENO_PROFUNDO = 8; // ESP_RST_DEEPSLEEP
constexpr int CAIDA_TENSION = 9;  // ESP_RST_BROWNOUT
constexpr int SDIO = 10;          // ESP_RST_SDIO
constexpr int USB = 11;           // ESP_RST_USB
constexpr int JTAG = 12;          // ESP_RST_JTAG
constexpr int EFUSE = 13;         // ESP_RST_EFUSE
constexpr int PICO_TENSION = 14;  // ESP_RST_PWR_GLITCH
constexpr int CPU_BLOQUEADA = 15; // ESP_RST_CPU_LOCKUP
}  // namespace causa_reinicio

// Cadenas de `diagnostico.motivo_reinicio`. Estables: la web las compara.
namespace motivo_reinicio {
constexpr const char* ENCENDIDO = "encendido";
constexpr const char* PERRO_GUARDIAN = "perro_guardian";
constexpr const char* CAIDA_TENSION = "caida_tension";
constexpr const char* REINICIO_PEDIDO = "reinicio_pedido";
constexpr const char* PANICO = "panico";
constexpr const char* OTRO = "otro";
}  // namespace motivo_reinicio

// Traduce `esp_reset_reason()` (como entero) a una cadena de `motivo_reinicio`.
const char* texto_motivo_reinicio(int causa);

// El mayor valor registrado aproximadamente en los últimos 60 s: entre 60 y 65 s, en
// cubetas de 5 s para no guardar cada muestra. Sirve para `ciclo_maximo_ms`.
class MaximoVentana {
 public:
  static constexpr uint32_t CUBETA_MS = 5000;
  static constexpr uint32_t VENTANA_MS = 60000;
  static constexpr uint32_t CUBETAS = VENTANA_MS / CUBETA_MS + 1;

  void registrar(uint32_t ahora_ms, uint32_t valor);
  // false si no hay ninguna muestra en la ventana.
  bool maximo(uint32_t ahora_ms, uint32_t& valor) const;

 private:
  struct Cubeta {
    bool usada = false;
    uint32_t numero = 0;  // ahora_ms / CUBETA_MS al abrirla
    uint32_t maximo = 0;
  };
  Cubeta cubetas_[CUBETAS];
};

struct Diagnostico {
  const char* motivo_reinicio = motivo_reinicio::OTRO;
  uint32_t memoria_libre_bytes = 0;
  uint32_t memoria_minima_bytes = 0;  // la menor desde el arranque
  bool hay_ciclo = false;             // false: aún no hay medida (null en el JSON)
  uint32_t ciclo_maximo_ms = 0;
  uint32_t arranques = 0;  // arranques contados en la NVS, este incluido (arranques.h)
};

}  // namespace setops
