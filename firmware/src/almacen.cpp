#include "almacen.h"

#include <Preferences.h>
#include <esp_err.h>
#include <esp_timer.h>
#include <nvs.h>

#include "composicion.h"
#include "config.h"
#include "escritura.h"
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
// Marca de «contraseña de actualización quitada a propósito»: con ella, la OTA_CLAVE de
// secrets.h no se reinstala al arrancar. Clave propia: un firmware anterior no la lee.
const char* const CLAVE_OTA_QUITADA = "ota_quitada";
const char* const CLAVE_API_PROTEGIDA = "api_token";
const char* const CLAVE_REGISTRO = "arranques";
const char* const CLAVE_UPTIME = "uptime_s";
const char* const CLAVE_CAIDA_RED = "caida_red";
const char* const CLAVE_POLARIDAD = "sal_bajo";
// La composición (0.21.0): qué conmuta cada salida, sus pines, los de los sensores y las
// salidas añadidas. Clave propia: un firmware anterior no la lee.
const char* const CLAVE_COMPOSICION = "compos";
// Parámetros de las funciones sin consigna (luz, recirculación, rellenado). Clave propia.
const char* const CLAVE_FUNCIONES = "funciones";
// Las consignas exactas, de día y de noche, cuando las de siempre no las pueden decir sin que un
// firmware anterior al 0.32.0 las rechace enteras (consignas.h, consignas_para_anterior()).
// Claves propias: un firmware anterior no las lee.
const char* const CLAVE_CONSIGNAS_EXACTAS = "consig_exac";
const char* const CLAVE_NOCHE_EXACTAS = "noche_exac";
// Los tramos de más del ciclo de las consignas (0.51.0), con la huella del día y la noche con los
// que se guardaron (funciones.h, serializar_tramos()). Clave propia: un firmware anterior no la lee
// y encuentra en `funciones` un día y noche que vale.
const char* const CLAVE_TRAMOS = "tramos";
// La bomba de rellenado bloqueada (o a medio llenado): un reinicio no la vuelve a intentar.
const char* const CLAVE_RELLENADO = "rell_bloq";
// Los dos puntos de cada sonda de humedad del suelo. Clave propia: un firmware anterior no la lee.
const char* const CLAVE_CALIBRACION_SUELO = "suelo_cal";
// El bloqueo del riego, lo gastado hoy y el último. Clave propia: un firmware anterior no la lee.
const char* const CLAVE_RIEGO = "riego";
// El bloqueo de la válvula de CO2 y lo que lleva abierta hoy. Clave propia, igual.
const char* const CLAVE_CO2 = "co2";

// La polaridad con la que se compiló este binario (config.h y el entorno
// esp32dev-reles): solo vale mientras la placa no tenga ninguna guardada.
constexpr uint8_t POLARIDAD_DE_FABRICA =
    (SETOPS_ATOMIZADOR_A_ACTIVO_BAJO ? setops::SALIDA_ATOMIZADOR_A : 0) |
    (SETOPS_ATOMIZADOR_B_ACTIVO_BAJO ? setops::SALIDA_ATOMIZADOR_B : 0) |
    (SETOPS_VENTILADOR_ACTIVO_BAJO ? setops::SALIDA_VENTILADOR : 0) |
    (SETOPS_CALENTADOR_ACTIVO_BAJO ? setops::SALIDA_CALENTADOR : 0);

// Las escrituras van por la API de la NVS del ESP-IDF, con su propio manejador del mismo
// espacio, en vez de por Preferences: así se sabe el código del error (Preferences solo
// devuelve 0) y se puede contar en /api/placa y en los 500 de la API. Las lecturas siguen
// por Preferences: los dos manejadores ven el mismo almacenamiento.
nvs_handle_t manejador = 0;
bool manejador_abierto = false;

// El último fallo al escribir desde el arranque (GET /api/placa, grupo `nvs`).
bool hay_error = false;
std::string error_codigo;
std::string error_clave;
uint32_t error_desde_s = 0;

// Apunta el fallo, si lo hay. true si `err` es ESP_OK.
bool anotar(esp_err_t err, const char* clave) {
  if (err == ESP_OK) return true;
  hay_error = true;
  error_codigo = esp_err_to_name(err);
  error_clave = clave;
  error_desde_s = static_cast<uint32_t>(esp_timer_get_time() / 1000000LL);
  return false;
}

bool confirmar(esp_err_t err, const char* clave) {
  if (err == ESP_OK) err = nvs_commit(manejador);
  return anotar(err, clave);
}

bool escribir_u8(const char* clave, uint8_t valor) {
  if (!manejador_abierto) return anotar(ESP_ERR_NVS_INVALID_HANDLE, clave);
  return confirmar(nvs_set_u8(manejador, clave, valor), clave);
}

bool escribir_u32(const char* clave, uint32_t valor) {
  if (!manejador_abierto) return anotar(ESP_ERR_NVS_INVALID_HANDLE, clave);
  return confirmar(nvs_set_u32(manejador, clave, valor), clave);
}

bool escribir_str(const char* clave, const char* valor) {
  if (!manejador_abierto) return anotar(ESP_ERR_NVS_INVALID_HANDLE, clave);
  return confirmar(nvs_set_str(manejador, clave, valor), clave);
}

// Borra una clave. Que no exista no es un fallo.
bool borrar_clave(const char* clave) {
  if (!manejador_abierto) return anotar(ESP_ERR_NVS_INVALID_HANDLE, clave);
  esp_err_t err = nvs_erase_key(manejador, clave);
  if (err == ESP_ERR_NVS_NOT_FOUND) return true;
  return confirmar(err, clave);
}

// true si la clave ya guarda exactamente ese texto: no hace falta escribirlo.
bool igual_guardado(const char* clave, const std::string& texto) {
  bool hay = preferencias.isKey(clave);
  return setops::texto_ya_guardado(hay, hay ? preferencias.getString(clave, "").c_str() : "", texto);
}

// Escribe el texto solo si la clave no lo guarda ya.
bool escribir_str_si_cambia(const char* clave, const char* valor) {
  return igual_guardado(clave, valor) || escribir_str(clave, valor);
}

// Lo mismo con un número. El valor por defecto de la lectura es distinto del nuevo: si no se
// puede leer, no pasa por igual y se escribe.
bool escribir_u8_si_cambia(const char* clave, uint8_t valor) {
  uint8_t otro = static_cast<uint8_t>(~valor);
  if (setops::numero_ya_guardado(preferencias.isKey(clave), preferencias.getUChar(clave, otro),
                                 valor)) {
    return true;
  }
  return escribir_u8(clave, valor);
}

bool escribir_u32_si_cambia(const char* clave, uint32_t valor) {
  if (setops::numero_ya_guardado(preferencias.isKey(clave), preferencias.getUInt(clave, ~valor),
                                 valor)) {
    return true;
  }
  return escribir_u32(clave, valor);
}

std::string leer_texto(const char* clave) {
  return preferencias.isKey(clave) ? preferencias.getString(clave, "").c_str() : "";
}

// Deja la clave con ese texto, o sin nada si va vacío. true si quedó así.
bool poner_texto(const char* clave, const std::string& texto) {
  if (texto.empty()) {
    if (!preferencias.isKey(clave)) return true;
    return borrar_clave(clave) && !preferencias.isKey(clave);
  }
  if (igual_guardado(clave, texto)) return true;
  return escribir_str(clave, texto.c_str()) && leer_texto(clave) == texto;
}

// Guarda las exactas y las que entiende un firmware anterior. Las exactas van primero: si se va
// la luz entre las dos, su huella no cuadra con las otras y mandan las de siempre, que valen.
// Todo o nada: si las de siempre no quedan escritas, vuelven las exactas de antes.
bool guardar_con_exactas(const char* clave_exactas, const std::string& exactas, const char* clave,
                         const std::string& texto) {
  std::string antes = leer_texto(clave_exactas);
  if (poner_texto(clave_exactas, exactas) && poner_texto(clave, texto)) return true;
  poner_texto(clave_exactas, antes);
  return false;
}

}  // namespace

bool iniciar() {
  bool abierta = preferencias.begin(ESPACIO, false);
  manejador_abierto = nvs_open(ESPACIO, NVS_READWRITE, &manejador) == ESP_OK;
  return abierta && manejador_abierto;
}

std::string codigo_ultimo_error() { return hay_error ? error_codigo : std::string(); }

setops::NvsPlaca ficha_nvs() {
  setops::NvsPlaca ficha;
  nvs_stats_t estadisticas;
  if (nvs_get_stats(nullptr, &estadisticas) == ESP_OK) {
    ficha.hay_estadisticas = true;
    ficha.entradas_usadas = estadisticas.used_entries;
    ficha.entradas_libres = estadisticas.free_entries;
    ficha.entradas_total = estadisticas.total_entries;
  }
  ficha.hay_error = hay_error;
  ficha.error_codigo = error_codigo;
  ficha.error_clave = error_clave;
  ficha.error_desde_s = error_desde_s;
  return ficha;
}

uint8_t leer_polaridad() {
  bool hay = preferencias.isKey(CLAVE_POLARIDAD);
  // 0xFF no vale como máscara: si la lectura falla, se trata como «no hay».
  unsigned guardada = hay ? preferencias.getUChar(CLAVE_POLARIDAD, 0xFF) : 0xFF;
  setops::PolaridadArranque arranque =
      setops::polaridad_de_arranque(hay, guardada, POLARIDAD_DE_FABRICA);
  // Si no queda escrita se intenta otra vez en la siguiente lectura.
  if (arranque.guardar) escribir_u8(CLAVE_POLARIDAD, arranque.activas_bajo);
  return arranque.activas_bajo;
}

bool guardar_polaridad(uint8_t activas_bajo) {
  if (!setops::polaridad_valida(activas_bajo)) return false;
  if (preferencias.isKey(CLAVE_POLARIDAD) &&
      preferencias.getUChar(CLAVE_POLARIDAD, 0xFF) == activas_bajo) {
    return true;
  }
  if (!escribir_u8(CLAVE_POLARIDAD, activas_bajo)) return false;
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

setops::ComposicionArranque leer_composicion(uint8_t activas_bajo, int ventilador_potencia_pct,
                                             bool calentador_instalado) {
  bool hay = preferencias.isKey(CLAVE_COMPOSICION);
  std::string guardada = hay ? preferencias.getString(CLAVE_COMPOSICION, "").c_str() : "";
  setops::ComposicionArranque arranque = setops::composicion_de_arranque(
      hay, guardada, activas_bajo, ventilador_potencia_pct, pines_de_fabrica(),
      calentador_instalado);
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
  if (!escribir_str(CLAVE_COMPOSICION, texto.c_str())) return false;
  return preferencias.getString(CLAVE_COMPOSICION, "") == texto.c_str();
}

setops::Funciones leer_funciones() {
  setops::Funciones funciones = setops::funciones_de_fabrica();
  if (!preferencias.isKey(CLAVE_FUNCIONES)) return funciones;
  String texto = preferencias.getString(CLAVE_FUNCIONES, "");
  if (!setops::funciones_desde_texto(texto.c_str(), funciones)) {
    Serial.println("[nvs] Los parámetros de las funciones guardados no valen; se usan los de fábrica");
    return funciones;
  }
  // Los tramos de más, antes que las de noche exactas: su huella es la del día y la noche de la
  // clave de siempre.
  setops::aplicar_tramos(leer_texto(CLAVE_TRAMOS), funciones);
  setops::aplicar_exactas(leer_texto(CLAVE_NOCHE_EXACTAS), funciones.ciclo.noche);
  return funciones;
}

// Los tramos van primero, como las exactas: si se va la luz antes de escribir `funciones`, su
// huella no cuadra con el ciclo guardado y manda el día y noche de siempre, que vale. Todo o nada.
bool guardar_funciones(const setops::Funciones& funciones) {
  std::string tramos_antes = leer_texto(CLAVE_TRAMOS);
  if (poner_texto(CLAVE_TRAMOS, setops::serializar_tramos(funciones)) &&
      guardar_con_exactas(CLAVE_NOCHE_EXACTAS, setops::serializar_exactas(funciones.ciclo.noche),
                          CLAVE_FUNCIONES, setops::serializar_funciones_para_anterior(funciones))) {
    return true;
  }
  poner_texto(CLAVE_TRAMOS, tramos_antes);
  return false;
}

setops::CalibracionesSuelo leer_calibraciones_suelo() {
  setops::CalibracionesSuelo calibraciones;
  std::string texto = leer_texto(CLAVE_CALIBRACION_SUELO);
  if (!texto.empty() && !setops::calibraciones_desde_texto(texto, calibraciones)) {
    Serial.println("[nvs] La calibración de las sondas del suelo guardada no vale; sin calibrar");
  }
  return calibraciones;
}

bool guardar_calibraciones_suelo(const setops::CalibracionesSuelo& calibraciones) {
  return poner_texto(CLAVE_CALIBRACION_SUELO, setops::serializar_calibraciones(calibraciones));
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
  if (!escribir_u8(CLAVE_RELLENADO, valor)) return false;
  return preferencias.getUChar(CLAVE_RELLENADO, 0xFF) == valor;
}

setops::RiegoGuardado leer_riego() {
  if (!preferencias.isKey(CLAVE_RIEGO)) return setops::RiegoGuardado();
  // Una clave que está y no se puede leer no es «nada guardado»: el riego queda bloqueado.
  std::string texto = leer_texto(CLAVE_RIEGO);
  return setops::riego_desde_texto(texto.empty() ? "ilegible" : texto);
}

bool guardar_riego(const setops::RiegoGuardado& guardado) {
  return poner_texto(CLAVE_RIEGO, setops::serializar_riego(guardado));
}

setops::Co2Guardado leer_co2() {
  if (!preferencias.isKey(CLAVE_CO2)) return setops::Co2Guardado();
  // Una clave que está y no se puede leer no es «nada guardado»: la válvula queda bloqueada.
  std::string texto = leer_texto(CLAVE_CO2);
  return setops::co2_desde_texto(texto.empty() ? "ilegible" : texto);
}

bool guardar_co2(const setops::Co2Guardado& guardado) {
  return poner_texto(CLAVE_CO2, setops::serializar_co2(guardado));
}

setops::Consignas leer_consignas(setops::RafagaAntigua* antigua) {
  setops::Consignas consignas = setops::consignas_de_fabrica();
  if (!preferencias.isKey(CLAVE_CONSIGNAS)) return consignas;
  String texto = preferencias.getString(CLAVE_CONSIGNAS, "");
  if (!setops::consignas_desde_texto(texto.c_str(), consignas, antigua)) {
    Serial.println("[nvs] Las consignas guardadas no valen; se usan las de fábrica");
    return consignas;
  }
  setops::aplicar_exactas(leer_texto(CLAVE_CONSIGNAS_EXACTAS), consignas);
  return consignas;
}

bool guardar_consignas(const setops::Consignas& consignas) {
  return guardar_con_exactas(CLAVE_CONSIGNAS_EXACTAS, setops::serializar_exactas(consignas),
                             CLAVE_CONSIGNAS, setops::serializar_para_anterior(consignas));
}

std::string leer_nombre(const std::string& por_defecto) {
  if (!preferencias.isKey(CLAVE_NOMBRE)) return por_defecto;
  std::string nombre = preferencias.getString(CLAVE_NOMBRE, "").c_str();
  return setops::nombre_valido(nombre) ? nombre : por_defecto;
}

bool guardar_nombre(const std::string& nombre) {
  if (!setops::nombre_valido(nombre)) return false;
  if (igual_guardado(CLAVE_NOMBRE, nombre)) return true;
  if (!escribir_str(CLAVE_NOMBRE, nombre.c_str())) return false;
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
  if (!escribir_str_si_cambia(CLAVE_WIFI_SSID, ssid.c_str())) return false;
  if (clave.length() == 0) {
    // Red abierta: no se guarda una clave vacía, se borra la que hubiera.
    return borrar_clave(CLAVE_WIFI_CLAVE);
  }
  return escribir_str_si_cambia(CLAVE_WIFI_CLAVE, clave.c_str());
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
  if (igual_guardado(CLAVE_AJUSTES, texto)) return true;
  if (escribir_str(CLAVE_AJUSTES, texto.c_str()) &&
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
  // Se guarda el valor también al volver a servicio (no se borra la clave): así releerlo
  // distingue «guardado» de «no se pudo escribir».
  if (!escribir_u8_si_cambia(CLAVE_FUERA_DE_SERVICIO, fuera ? 1 : 0)) return false;
  return preferencias.getBool(CLAVE_FUERA_DE_SERVICIO, !fuera) == fuera;
}

std::string leer_clave_ota() {
  if (!preferencias.isKey(CLAVE_OTA)) return "";
  std::string clave = preferencias.getString(CLAVE_OTA, "").c_str();
  return setops::clave_ota_valida(clave) ? clave : "";
}

bool guardar_clave_ota(const std::string& clave) {
  if (!setops::clave_ota_valida(clave)) return false;
  if (!escribir_str_si_cambia(CLAVE_OTA, clave.c_str())) return false;
  if (leer_clave_ota() != clave) return false;
  // Con una guardada la marca ya no pinta nada (la guardada manda): si no se pudiera borrar,
  // no cambia qué contraseña vale.
  if (preferencias.isKey(CLAVE_OTA_QUITADA)) borrar_clave(CLAVE_OTA_QUITADA);
  return true;
}

bool quitar_clave_ota() {
  // La marca va antes: sola no cambia nada (con una contraseña guardada no se mira), y así
  // nunca hay un momento sin la guardada y sin la marca en el que la de secrets.h volvería.
  if (!clave_ota_quitada() && !escribir_u8(CLAVE_OTA_QUITADA, 1)) return false;
  if (!clave_ota_quitada()) return false;
  if (preferencias.isKey(CLAVE_OTA) && !borrar_clave(CLAVE_OTA)) return false;
  return !preferencias.isKey(CLAVE_OTA);
}

bool clave_ota_quitada() { return preferencias.getUChar(CLAVE_OTA_QUITADA, 0) == 1; }

bool leer_api_protegida() { return preferencias.getBool(CLAVE_API_PROTEGIDA, false); }

bool guardar_api_protegida(bool protegida) {
  if (!protegida) {
    return !preferencias.isKey(CLAVE_API_PROTEGIDA) || preferencias.remove(CLAVE_API_PROTEGIDA);
  }
  return escribir_u8_si_cambia(CLAVE_API_PROTEGIDA, 1);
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
  if (!escribir_str(CLAVE_REGISTRO, texto.c_str())) return false;
  return preferencias.getString(CLAVE_REGISTRO, "") == texto.c_str();
}

bool leer_caida_red(setops::CaidaRed& caida) {
  if (!preferencias.isKey(CLAVE_CAIDA_RED)) return false;
  return caida.cargar(preferencias.getString(CLAVE_CAIDA_RED, "").c_str());
}

bool guardar_caida_red(const setops::CaidaRed& caida) {
  return escribir_str_si_cambia(CLAVE_CAIDA_RED, caida.serializar().c_str());
}

bool leer_uptime(uint32_t& uptime_s) {
  if (!preferencias.isKey(CLAVE_UPTIME)) return false;
  uptime_s = preferencias.getUInt(CLAVE_UPTIME, 0);
  return true;
}

bool guardar_uptime(uint32_t uptime_s) {
  return escribir_u32_si_cambia(CLAVE_UPTIME, uptime_s);
}

}  // namespace almacen
