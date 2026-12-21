#include "actualizador.h"

#include <Arduino.h>
#include <Update.h>

#include <esp_ota_ops.h>
#include <esp_task_wdt.h>

#include <memory>

#include "salidas.h"

// El core de Arduino confirmaría el firmware nada más arrancar. Con esto la
// confirmación queda en nuestras manos (actualizador::atender): si el firmware nuevo
// se cuelga o se reinicia antes, el cargador de arranque vuelve al anterior.
extern "C" bool verifyRollbackLater() { return true; }

namespace actualizador {

namespace {

bool firmware_a_prueba() {
  esp_ota_img_states_t estado = ESP_OTA_IMG_UNDEFINED;
  const esp_partition_t* en_marcha = esp_ota_get_running_partition();
  return en_marcha != nullptr && esp_ota_get_state_partition(en_marcha, &estado) == ESP_OK &&
         estado == ESP_OTA_IMG_PENDING_VERIFY;
}

class EscritorFlash : public setops::EscritorOta {
 public:
  size_t capacidad() const override {
    const esp_partition_t* libre = esp_ota_get_next_update_partition(nullptr);
    return libre != nullptr ? libre->size : 0;
  }

  bool pendiente_de_confirmar() const override { return firmware_a_prueba(); }

  bool iniciar(size_t tamano, const std::string& md5, std::string& error) override {
    if (Update.isRunning()) Update.abort();
    if (!Update.begin(tamano, U_FLASH) || !Update.setMD5(md5.c_str())) {
      error = Update.errorString();
      return false;
    }
    return true;
  }

  bool escribir(const uint8_t* datos, size_t cuantos, std::string& error) override {
    if (Update.write(const_cast<uint8_t*>(datos), cuantos) != cuantos) {
      error = Update.errorString();
      return false;
    }
    return true;
  }

  // Update.end() compara el MD5, valida la imagen y la deja como partición de arranque.
  bool terminar(std::string& error) override {
    if (!Update.end(false)) {
      error = Update.errorString();
      return false;
    }
    return true;
  }

  void abortar() override {
    if (Update.isRunning()) Update.abort();
  }
};

EscritorFlash escritor;
std::unique_ptr<setops::ActualizacionOta> actualizacion;
setops::ConfirmacionArranque confirmacion;
bool confirmado = true;

// El bucle principal está parado mientras llega el firmware: hay que alimentar al
// perro guardián a mano. Si la subida se atasca, el servidor la corta a los 5 s sin
// datos y la propia subida tiene tiempo máximo (OTA_TIEMPO_MAXIMO_MS).
void alimentar_perro() { esp_task_wdt_reset(); }

}  // namespace

void iniciar(const std::string& clave) {
  confirmado = !firmware_a_prueba();
  confirmacion = setops::ConfirmacionArranque(!confirmado);
  actualizacion.reset(
      new setops::ActualizacionOta(escritor, clave, salidas::apagar_todo, alimentar_perro));
  if (!confirmado) {
    Serial.printf("[ota] Firmware nuevo a prueba: se confirma a los %u s\n",
                  static_cast<unsigned>(setops::OTA_CONFIRMACION_S));
  }
  Serial.println(clave.empty() ? "[ota] Actualización por WiFi desactivada (sin contraseña)"
                               : "[ota] Actualización por WiFi habilitada");
}

void cambiar_clave(const std::string& clave) {
  if (actualizacion) actualizacion->cambiar_clave(clave);
  Serial.println(clave.empty() ? "[ota] Contraseña quitada: actualización por WiFi desactivada"
                               : "[ota] Contraseña de actualización cambiada");
}

setops::ActualizacionOta& subida() { return *actualizacion; }

void atender(uint32_t uptime_s) {
  if (!confirmacion.toca_confirmar(uptime_s)) return;
  if (esp_ota_mark_app_valid_cancel_rollback() == ESP_OK) {
    confirmado = true;
    Serial.println("[ota] Firmware nuevo confirmado");
  } else {
    Serial.println("[ota] No se pudo confirmar el firmware nuevo");
  }
}

setops::InfoOta info() {
  setops::InfoOta resultado;
  resultado.habilitado = actualizacion && actualizacion->habilitado();
  const esp_partition_t* en_marcha = esp_ota_get_running_partition();
  if (en_marcha != nullptr) resultado.particion = en_marcha->label;
  resultado.confirmado = confirmado;
  return resultado;
}

}  // namespace actualizador
