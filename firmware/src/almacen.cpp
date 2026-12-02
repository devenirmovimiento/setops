#include "almacen.h"

#include <Preferences.h>

#include "nombre.h"

namespace almacen {

namespace {

Preferences preferencias;

const char* const ESPACIO = "setops";
const char* const CLAVE_CONSIGNAS = "consignas";
const char* const CLAVE_NOMBRE = "nombre";
const char* const CLAVE_WIFI_SSID = "wifi_ssid";
const char* const CLAVE_WIFI_CLAVE = "wifi_clave";
const char* const CLAVE_CALENTADOR = "calentador";

}  // namespace

void iniciar() {
  if (!preferencias.begin(ESPACIO, false)) {
    Serial.println("[nvs] No se pudo abrir el almacenamiento; se usan valores de fábrica");
  }
}

setops::Consignas leer_consignas() {
  setops::Consignas consignas = setops::consignas_de_fabrica();
  if (!preferencias.isKey(CLAVE_CONSIGNAS)) return consignas;
  String texto = preferencias.getString(CLAVE_CONSIGNAS, "");
  if (!setops::consignas_desde_texto(texto.c_str(), consignas)) {
    Serial.println("[nvs] Las consignas guardadas no valen; se usan las de fábrica");
  }
  return consignas;
}

bool guardar_consignas(const setops::Consignas& consignas) {
  std::string texto = setops::serializar_consignas(consignas);
  if (preferencias.putString(CLAVE_CONSIGNAS, texto.c_str()) != texto.size()) return false;
  return preferencias.getString(CLAVE_CONSIGNAS, "") == texto.c_str();
}

std::string leer_nombre(const std::string& por_defecto) {
  if (!preferencias.isKey(CLAVE_NOMBRE)) return por_defecto;
  std::string nombre = preferencias.getString(CLAVE_NOMBRE, "").c_str();
  return setops::nombre_valido(nombre) ? nombre : por_defecto;
}

bool guardar_nombre(const std::string& nombre) {
  if (!setops::nombre_valido(nombre)) return false;
  return preferencias.putString(CLAVE_NOMBRE, nombre.c_str()) == nombre.size();
}

bool leer_wifi(String& ssid, String& clave) {
  if (!preferencias.isKey(CLAVE_WIFI_SSID)) return false;
  ssid = preferencias.getString(CLAVE_WIFI_SSID, "");
  clave = preferencias.isKey(CLAVE_WIFI_CLAVE) ? preferencias.getString(CLAVE_WIFI_CLAVE, "")
                                               : String();
  return ssid.length() > 0;
}

bool guardar_wifi(const String& ssid, const String& clave) {
  if (preferencias.putString(CLAVE_WIFI_SSID, ssid) != ssid.length()) return false;
  if (clave.length() == 0) {
    // Red abierta: no se guarda una clave vacía, se borra la que hubiera.
    if (preferencias.isKey(CLAVE_WIFI_CLAVE)) preferencias.remove(CLAVE_WIFI_CLAVE);
    return true;
  }
  return preferencias.putString(CLAVE_WIFI_CLAVE, clave) == clave.length();
}

bool leer_calentador() { return preferencias.getBool(CLAVE_CALENTADOR, true); }

bool guardar_calentador(bool instalado) {
  return preferencias.putBool(CLAVE_CALENTADOR, instalado) == 1;
}

}  // namespace almacen
