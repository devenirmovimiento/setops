#include "almacen.h"

#include <Preferences.h>

#include "composicion.h"
#include "config.h"
#include "nombre.h"
#include "ota.h"
#include "polaridad.h"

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
const char* const CLAVE_POLARIDAD = "sal_bajo";
// La composición (0.21.0): qué conmuta cada salida, sus pines, los de los sensores y las
// salidas añadidas. Clave propia: un firmware anterior no la lee.
const char* const CLAVE_COMPOSICION = "compos";
// Parámetros de las funciones sin consigna (luz, recirculación, rellenado). Clave propia.
const char* const CLAVE_FUNCIONES = "funciones";
// La bomba de rellenado bloqueada (o a medio llenado): un reinicio no la vuelve a intentar.
const char* const CLAVE_RELLENADO = "rell_bloq";

// La polaridad con la que se compiló este binario (config.h y el entorno
// esp32dev-reles): solo vale mientras la placa no tenga ninguna guardada.
constexpr uint8_t POLARIDAD_DE_FABRICA =
    (SETOPS_ATOMIZADOR_A_ACTIVO_BAJO ? setops::SALIDA_ATOMIZADOR_A : 0) |
    (SETOPS_ATOMIZADOR_B_ACTIVO_BAJO ? setops::SALIDA_ATOMIZADOR_B : 0) |
    (SETOPS_VENTILADOR_ACTIVO_BAJO ? setops::SALIDA_VENTILADOR : 0) |
    (SETOPS_CALENTADOR_ACTIVO_BAJO ? setops::SALIDA_CALENTADOR : 0);

}  // namespace

bool iniciar() { return preferencias.begin(ESPACIO, false); }

uint8_t leer_polaridad() {
  bool hay = preferencias.isKey(CLAVE_POLARIDAD);
  // 0xFF no vale como máscara: si la lectura falla, se trata como «no hay».
  unsigned guardada = hay ? preferencias.getUChar(CLAVE_POLARIDAD, 0xFF) : 0xFF;
  setops::PolaridadArranque arranque =
      setops::polaridad_de_arranque(hay, guardada, POLARIDAD_DE_FABRICA);
  // Si no queda escrita se intenta otra vez en la siguiente lectura.
  if (arranque.guardar) preferencias.putUChar(CLAVE_POLARIDAD, arranque.activas_bajo);
  return arranque.activas_bajo;
}

bool guardar_polaridad(uint8_t activas_bajo) {
  if (!setops::polaridad_valida(activas_bajo)) return false;
  if (preferencias.isKey(CLAVE_POLARIDAD) &&
      preferencias.getUChar(CLAVE_POLARIDAD, 0xFF) == activas_bajo) {
    return true;
  }
  if (preferencias.putUChar(CLAVE_POLARIDAD, activas_bajo) != 1) return false;
  return preferencias.getUChar(CLAVE_POLARIDAD, 0xFF) == activas_bajo;
}

setops::PinesFabrica pines_de_fabrica() {
  setops::PinesFabrica pines;
  pines.atomizador_a = PIN_ATOMIZADOR_A;
  pines.atomizador_b = PIN_ATOMIZADOR_B;
  pines.ventilador = PIN_VENTILADOR;
  pines.calentador = PIN_CALENTADOR;
  pines.pulso_atomizador_a = ATOMIZADOR_POR_PULSO_DE_FABRICA ? PIN_BOTON_ATOMIZADOR_A : -1;
  pines.pulso_atomizador_b = ATOMIZADOR_POR_PULSO_DE_FABRICA ? PIN_BOTON_ATOMIZADOR_B : -1;
  pines.deposito = PIN_NIVEL_DEPOSITO;
  pines.sustrato = PIN_SONDA_SUSTRATO;
  pines.sda = PIN_I2C_SDA;
  pines.scl = PIN_I2C_SCL;
  return pines;
}

setops::ComposicionArranque leer_composicion(uint8_t activas_bajo, int ventilador_potencia_pct) {
  bool hay = preferencias.isKey(CLAVE_COMPOSICION);
  std::string guardada = hay ? preferencias.getString(CLAVE_COMPOSICION, "").c_str() : "";
  setops::ComposicionArranque arranque = setops::composicion_de_arranque(
      hay, guardada, activas_bajo, ventilador_potencia_pct, pines_de_fabrica());
  // Si no queda escrita se deduce otra vez, igual, en el siguiente arranque.
  if (arranque.guardar) guardar_composicion(arranque.composicion);
  return arranque;
}

bool guardar_composicion(const setops::Composicion& composicion) {
  std::string texto = setops::serializar_composicion(composicion);
  if (preferencias.isKey(CLAVE_COMPOSICION) &&
      preferencias.getString(CLAVE_COMPOSICION, "") == texto.c_str()) {
    return true;
  }
  if (preferencias.putString(CLAVE_COMPOSICION, texto.c_str()) != texto.size()) return false;
  return preferencias.getString(CLAVE_COMPOSICION, "") == texto.c_str();
}

setops::Funciones leer_funciones() {
  setops::Funciones funciones = setops::funciones_de_fabrica();
  if (!preferencias.isKey(CLAVE_FUNCIONES)) return funciones;
  String texto = preferencias.getString(CLAVE_FUNCIONES, "");
  if (!setops::funciones_desde_texto(texto.c_str(), funciones)) {
    Serial.println("[nvs] Los parámetros de las funciones guardados no valen; se usan los de fábrica");
  }
  return funciones;
}

bool guardar_funciones(const setops::Funciones& funciones) {
  std::string texto = setops::serializar_funciones(funciones);
  if (preferencias.putString(CLAVE_FUNCIONES, texto.c_str()) != texto.size()) return false;
  return preferencias.getString(CLAVE_FUNCIONES, "") == texto.c_str();
}

uint8_t leer_rellenado() {
  if (!preferencias.isKey(CLAVE_RELLENADO)) return 0;
  // Si la lectura falla, un valor que no es ninguno de los conocidos: la bomba queda bloqueada.
  return preferencias.getUChar(CLAVE_RELLENADO, 0xFF);
}

bool guardar_rellenado(uint8_t valor) {
  if (preferencias.isKey(CLAVE_RELLENADO) && preferencias.getUChar(CLAVE_RELLENADO, 0xFF) == valor) {
    return true;
  }
  if (valor == 0 && !preferencias.isKey(CLAVE_RELLENADO)) return true;
  if (preferencias.putUChar(CLAVE_RELLENADO, valor) != 1) return false;
  return preferencias.getUChar(CLAVE_RELLENADO, 0xFF) == valor;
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
    // La polaridad no sale de ese texto: unos ajustes que no valen no la cambian.
    ajustes.salidas_activas_bajo = leer_polaridad();
    return ajustes;
  }
  ajustes.salidas_activas_bajo = leer_polaridad();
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
  uint8_t polaridad_anterior = leer_polaridad();
  if (!guardar_polaridad(ajustes.salidas_activas_bajo)) return false;
  // Sin la polaridad, que tiene su clave: un firmware anterior sigue entendiendo el texto.
  std::string texto = setops::serializar_ajustes(ajustes, false);
  if (preferencias.putString(CLAVE_AJUSTES, texto.c_str()) == texto.size() &&
      preferencias.getString(CLAVE_AJUSTES, "") == texto.c_str()) {
    return true;
  }
  // Todo o nada: quien pidió el cambio va a leer que no se guardó.
  guardar_polaridad(polaridad_anterior);
  return false;
}

bool leer_calentador() { return leer_ajustes().calentador_instalado; }

bool guardar_instalacion(bool calentador_instalado, uint8_t salidas_activas_bajo) {
  setops::Ajustes ajustes = leer_ajustes();
  ajustes.calentador_instalado = calentador_instalado;
  ajustes.salidas_activas_bajo = salidas_activas_bajo;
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
