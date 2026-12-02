// Servidor HTTP del ESP32: la API de docs/api.md y las páginas del portal.
#pragma once

#include <stdint.h>

#include "api.h"

namespace servidor {

// `entorno` debe vivir mientras viva el servidor.
void iniciar(setops::Entorno* entorno);

// Se llama en cada vuelta de loop().
void atender();

// true cuando el portal ha guardado una configuración nueva o ha llegado un firmware
// por `POST /api/ota`, y toca reiniciar.
bool reinicio_pendiente(uint32_t ahora_ms);

}  // namespace servidor
