#include "almacen.h"

#include <Preferences.h>

#include "nombre.h"
#include "ota.h"

namespace almacen {

namespace {

Preferences preferencias;

const char* const ESPACIO = "setops";
const char* const CLAVE_CONSIGNAS = "consignas";
const char* const CLAVE_NOMBRE = "nombre";
const char* const CLAVE_WIFI_SSID = "wifi_ssid";
const char* const CLAVE_WIFI_CLAVE = "wifi_clave";
const char* const CLAVE_AJUSTES = "ajustes";
// Antes de /api/ajustes el portal guardaba aquí si había calentador. Solo se lee para
// migrarla a CLAVE_AJUSTES.
const char* const CLAVE_CALENTADOR_ANTIGUA = "calentador";
const char* const CLAVE_FUERA_DE_SERVICIO = "fuera_serv";
const char* const CLAVE_OTA = "ota_clave";
const char* const CLAVE_API_PROTEGIDA = "api_token";
const char* const CLAVE_REGISTRO = "arranques";
const char* const CLAVE_UPTIME = "uptime_s";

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
  if (preferencias.putString(CLAVE_NOMBRE, nombre.c_str()) != nombre.size()) return false;
  return preferencias.getString(CLAVE_NOMBRE, "") == nombre.c_str();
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

setops::Ajustes leer_ajustes() {
  setops::Ajustes ajustes = setops::ajustes_de_fabrica();
  if (preferencias.isKey(CLAVE_AJUSTES)) {
    String texto = preferencias.getString(CLAVE_AJUSTES, "");
    if (!setops::ajustes_desde_texto(texto.c_str(), ajustes, ajustes)) {
      Serial.println("[nvs] Los ajustes guardados no valen; se usan los de fábrica");
    }
    return ajustes;
  }
  if (preferencias.isKey(CLAVE_CALENTADOR_ANTIGUA)) {
    ajustes.calentador_instalado = preferencias.getBool(CLAVE_CALENTADOR_ANTIGUA, true);
    // Solo se borra la clave antigua si los ajustes quedaron escritos: si no, se migra
    // otra vez en el siguiente arranque.
    if (guardar_ajustes(ajustes)) {
      preferencias.remove(CLAVE_CALENTADOR_ANTIGUA);
      Serial.println("[nvs] Ajuste del calentador migrado a los ajustes de la instalación");
    }
  }
  return ajustes;
}

bool guardar_ajustes(const setops::Ajustes& ajustes) {
  std::string texto = setops::serializar_ajustes(ajustes);
  if (preferencias.putString(CLAVE_AJUSTES, texto.c_str()) != texto.size()) return false;
  return preferencias.getString(CLAVE_AJUSTES, "") == texto.c_str();
}

bool leer_calentador() { return leer_ajustes().calentador_instalado; }

bool guardar_calentador(bool instalado) {
  setops::Ajustes ajustes = leer_ajustes();
  ajustes.calentador_instalado = instalado;
  return guardar_ajustes(ajustes);
}

bool leer_fuera_de_servicio() { return preferencias.getBool(CLAVE_FUERA_DE_SERVICIO, false); }

bool guardar_fuera_de_servicio(bool fuera) {
  // Se escribe siempre el valor (no se borra la clave al volver a servicio): así releerlo
  // distingue «guardado» de «no se pudo escribir».
  if (preferencias.putBool(CLAVE_FUERA_DE_SERVICIO, fuera) != 1) return false;
  return preferencias.getBool(CLAVE_FUERA_DE_SERVICIO, !fuera) == fuera;
}

std::string leer_clave_ota() {
  if (!preferencias.isKey(CLAVE_OTA)) return "";
  std::string clave = preferencias.getString(CLAVE_OTA, "").c_str();
  return setops::clave_ota_valida(clave) ? clave : "";
}

bool guardar_clave_ota(const std::string& clave) {
  if (!setops::clave_ota_valida(clave)) return false;
  return preferencias.putString(CLAVE_OTA, clave.c_str()) == clave.size();
}

bool borrar_clave_ota() {
  return !preferencias.isKey(CLAVE_OTA) || preferencias.remove(CLAVE_OTA);
}

bool leer_api_protegida() { return preferencias.getBool(CLAVE_API_PROTEGIDA, false); }

bool guardar_api_protegida(bool protegida) {
  if (!protegida) {
    return !preferencias.isKey(CLAVE_API_PROTEGIDA) || preferencias.remove(CLAVE_API_PROTEGIDA);
  }
  return preferencias.putBool(CLAVE_API_PROTEGIDA, true) == 1;
}

setops::RegistroArranques leer_registro() {
  setops::RegistroArranques registro;
  if (!preferencias.isKey(CLAVE_REGISTRO)) return registro;
  String texto = preferencias.getString(CLAVE_REGISTRO, "");
  if (!registro.cargar(texto.c_str())) {
    Serial.println("[nvs] El registro de arranques guardado no vale; empieza vacío");
  }
  return registro;
}

bool guardar_registro(const setops::RegistroArranques& registro) {
  std::string texto = registro.serializar();
  if (preferencias.putString(CLAVE_REGISTRO, texto.c_str()) != texto.size()) return false;
  return preferencias.getString(CLAVE_REGISTRO, "") == texto.c_str();
}

bool leer_uptime(uint32_t& uptime_s) {
  if (!preferencias.isKey(CLAVE_UPTIME)) return false;
  uptime_s = preferencias.getUInt(CLAVE_UPTIME, 0);
  return true;
}

bool guardar_uptime(uint32_t uptime_s) {
  return preferencias.putUInt(CLAVE_UPTIME, uptime_s) == sizeof(uint32_t);
}

}  // namespace almacen
