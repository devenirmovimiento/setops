// Lo que la estación guarda en NVS: consignas, nombre, WiFi y si lleva calentador.
#pragma once

#include <Arduino.h>

#include <string>

#include "consignas.h"

namespace almacen {

void iniciar();

// Consignas guardadas; las de fábrica si no hay ninguna o no valen.
setops::Consignas leer_consignas();
// Guarda y relee para comprobar. false si no quedaron escritas.
bool guardar_consignas(const setops::Consignas& consignas);

// Nombre guardado, o `por_defecto` si no hay o no es válido.
std::string leer_nombre(const std::string& por_defecto);
bool guardar_nombre(const std::string& nombre);

// Credenciales guardadas en el portal. false si no hay.
bool leer_wifi(String& ssid, String& clave);
bool guardar_wifi(const String& ssid, const String& clave);

// Si esta caja lleva calentador (solo hay uno para las dos). De fábrica, sí.
bool leer_calentador();
bool guardar_calentador(bool instalado);

}  // namespace almacen
