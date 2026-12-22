// Actualización del firmware por WiFi en la placa: escribe con `Update` en la partición
// OTA libre y confirma el firmware nuevo cuando lleva un rato funcionando. Las reglas
// (contraseña, cabeceras, fases) están en lib/setops_core (ota.h).
#pragma once

#include <stdint.h>

#include <string>

#include "estado.h"
#include "ota.h"

namespace actualizador {

// Mira si el firmware en marcha está a prueba y prepara la subida. `clave` vacía deja
// el OTA desactivado.
void iniciar(const std::string& clave);

// PUT /api/clave: la contraseña nueva vale desde la siguiente subida; vacía desactiva el OTA.
void cambiar_clave(const std::string& clave);

// La subida en curso (o en reposo). Vive siempre.
setops::ActualizacionOta& subida();

// Se llama en cada vuelta de loop(): confirma el firmware nuevo cuando el bucle lleva
// OTA_CONFIRMACION_S dando vueltas.
void atender(uint32_t uptime_s);

// Lo que cuentan /api/info y /api/estado.
setops::InfoOta info();

}  // namespace actualizador
