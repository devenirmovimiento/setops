// Servidor HTTP del ESP32: la API de docs/api.md y las páginas del portal.
#pragma once

#include <stdint.h>

#include "api.h"

namespace servidor {

// `entorno` debe vivir mientras viva el servidor.
void iniciar(setops::Entorno* entorno);

// Se llama en cada vuelta de loop().
void atender();

// true cuando el portal ha guardado una configuración nueva, ha llegado un firmware
// por `POST /api/ota` o un nombre nuevo no se ha podido anunciar, y toca reiniciar.
bool reinicio_pendiente(uint32_t ahora_ms);

// Reinicia dentro de un momento, tras responder la petición en curso.
void programar_reinicio();

}  // namespace servidor
