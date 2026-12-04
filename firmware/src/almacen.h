// Lo que la estación guarda en NVS: consignas, ajustes de la instalación (si lleva
// calentador, altitud, autocalibración del CO2), si la caja está fuera de servicio,
// nombre, WiFi, la contraseña de actualización y si esa contraseña protege también las
// escrituras de la API.
#pragma once

#include <Arduino.h>

#include <string>

#include "ajustes.h"
#include "consignas.h"

namespace almacen {

void iniciar();

// Consignas guardadas; las de fábrica si no hay ninguna o no valen.
setops::Consignas leer_consignas();
// Guarda y relee para comprobar. false si no quedaron escritas.
bool guardar_consignas(const setops::Consignas& consignas);

// Nombre guardado, o `por_defecto` si no hay o no es válido.
std::string leer_nombre(const std::string& por_defecto);
// Guarda y relee para comprobar. false si no vale o no quedó escrito.
bool guardar_nombre(const std::string& nombre);

// Credenciales guardadas en el portal. false si no hay.
bool leer_wifi(String& ssid, String& clave);
bool guardar_wifi(const String& ssid, const String& clave);

// Ajustes guardados; los de fábrica si no hay o no valen. La primera vez que se leen
// tras actualizar desde un firmware sin ajustes, se migra el valor de la clave antigua
// `calentador` (la del portal) y se borra esa clave.
setops::Ajustes leer_ajustes();
// Guarda y relee para comprobar. false si no quedaron escritos.
bool guardar_ajustes(const setops::Ajustes& ajustes);

// Si esta caja lleva calentador (solo hay uno para las dos). Atajos sobre los ajustes,
// para el portal: cambiarlo conserva los demás ajustes.
bool leer_calentador();
bool guardar_calentador(bool instalado);

// Si la caja está fuera de servicio (PUT /api/servicio y el portal): no regula nada hasta
// que se reactive. En servicio de fábrica. Vive en la NVS, que ni un reinicio ni una
// actualización por WiFi tocan.
bool leer_fuera_de_servicio();
// Guarda y relee para comprobar. false si no quedó escrito.
bool guardar_fuera_de_servicio(bool fuera);

// Contraseña de la actualización por WiFi (POST /api/ota). Vacía si no hay o no vale.
std::string leer_clave_ota();
bool guardar_clave_ota(const std::string& clave);
bool borrar_clave_ota();

// Si la contraseña de actualización protege también las escrituras de la API (el token
// de docs/api.md). Apagado de fábrica; sin contraseña no tiene efecto.
bool leer_api_protegida();
bool guardar_api_protegida(bool protegida);

}  // namespace almacen
