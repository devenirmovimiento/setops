// Nombre de la estación (mDNS y API) y utilidades de texto del portal.
#pragma once

#include <stdint.h>

#include <string>

namespace setops {

// De 1 a 24 caracteres [a-z0-9-], sin guion al principio ni al final (docs/api.md).
// La misma regla en el portal y en PUT /api/nombre, siempre tras normalizar_nombre().
bool nombre_valido(const std::string& nombre);

// Motivo de `detalles` cuando un nombre no vale (PUT /api/nombre). La web lo repite.
constexpr const char* MOTIVO_NOMBRE_INVALIDO =
    "de 1 a 24 letras minúsculas, números o guiones, sin guion al principio ni al final";

// Quita espacios de los extremos y pasa a minúsculas lo que escriba la persona.
std::string normalizar_nombre(const std::string& nombre);

// Nombre de fábrica: los 4 últimos dígitos hexadecimales de la MAC, en minúsculas.
std::string nombre_por_defecto(const uint8_t mac[6]);

// MAC en mayúsculas separada por dos puntos.
std::string formatear_mac(const uint8_t mac[6]);

// Escapa texto para meterlo en HTML (contenido o atributo entre comillas dobles).
std::string escapar_html(const std::string& texto);

}  // namespace setops
