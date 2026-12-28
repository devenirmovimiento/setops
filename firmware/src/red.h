// WiFi, mDNS y el punto de acceso del portal de configuración.
#pragma once

#include <Arduino.h>

#include <string>

#include "placa.h"

namespace red {

// Arranca la WiFi con lo guardado en NVS o, si no hay, con secrets.h. No bloquea:
// la estación sigue midiendo aunque no haya red.
// `auth` es lo que anuncia el TXT de mDNS: "ninguna" o "token" (setops::texto_auth).
void iniciar(const std::string& nombre, const std::string& mac, const std::string& auth);

// Cambia el nombre en marcha (PUT /api/nombre): vuelve a anunciar mDNS como
// setops-<nombre>.local sin tocar la WiFi. false si mDNS no ha vuelto a arrancar.
bool cambiar_nombre(const std::string& nombre);

// Cambia en marcha lo que el TXT de mDNS dice de `auth` (PUT /api/clave quita la contraseña
// y con ella el token).
void cambiar_auth(const std::string& auth);

// Se llama en cada vuelta de loop().
// `puede_reiniciar`: reiniciar la placa ahora no corta nada. Devuelve true si, tras mucho rato sin
// red, hay que reiniciarla; lo hace quien llama.
bool atender(uint32_t ahora_ms, bool puede_reiniciar);

bool conectada();
// Las caídas de la WiFi desde el arranque, para GET /api/placa (placa.h).
const setops::SeguimientoRed& seguimiento();
// Lo que ha hecho la placa para volver a la WiFi, también para GET /api/placa.
const setops::RecuperacionRed& recuperacion();
int rssi_dbm();
// Para GET /api/placa; solo valen con conectada(). Nunca la contraseña.
std::string ip();
std::string ssid_conectada();
int canal();
// "setops-<nombre>.local", o vacío si mDNS no ha arrancado.
std::string nombre_mdns();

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
