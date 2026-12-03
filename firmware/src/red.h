// WiFi, mDNS y el punto de acceso del portal de configuración.
#pragma once

#include <Arduino.h>

#include <string>

namespace red {

// Arranca la WiFi con lo guardado en NVS o, si no hay, con secrets.h. No bloquea:
// la estación sigue midiendo aunque no haya red.
// `auth` es lo que anuncia el TXT de mDNS: "ninguna" o "token" (setops::texto_auth).
void iniciar(const std::string& nombre, const std::string& mac, const std::string& auth);

// Se llama en cada vuelta de loop().
void atender(uint32_t ahora_ms);

bool conectada();
int rssi_dbm();

// El portal se abre solo si no hay red configurada o no se consigue conectar, y a
// mano con el botón BOOT (`manual`), que lo deja abierto aunque haya conexión.
void abrir_portal(bool manual);
bool portal_activo();
IPAddress ip_portal();
String ssid_portal();
String ssid_configurado();

// Redes vistas en el último escaneo, como <option> ya escapadas para un <datalist>.
String opciones_de_redes();

}  // namespace red
