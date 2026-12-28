#include "red.h"

#include <DNSServer.h>
#include <ESPmDNS.h>
#include <WiFi.h>

#include "almacen.h"
#include "api.h"
#include "config.h"
#include "nombre.h"

#if __has_include("secrets.h")
#include "secrets.h"
#endif

namespace red {

namespace {

// Sin red durante este tiempo, se abre el portal.
const uint32_t ESPERA_ANTES_DEL_PORTAL_MS = 60000;
// Un portal abierto a mano se cierra solo.
const uint32_t PORTAL_MANUAL_MS = 5UL * 60UL * 1000UL;

DNSServer dns;
std::string nombre_estacion;
// Lo que anuncia el TXT de mDNS además del nombre, para volver a anunciarlo al renombrar.
std::string mac_estacion;
std::string auth_estacion;
String ssid;
String clave;
bool hay_credenciales = false;
bool portal = false;
bool portal_manual = false;
bool estaba_conectada = false;
bool mdns_listo = false;
uint32_t sin_red_desde_ms = 0;
uint32_t portal_desde_ms = 0;
// Caídas de la WiFi desde el arranque: solo las cuenta GET /api/placa.
setops::SeguimientoRed caidas;
// Cuándo reintentar, reiniciar la radio o pedir que se reinicie la placa.
setops::RecuperacionRed recuperar;
// El motivo de la última desconexión: lo apunta la tarea de eventos de la WiFi y lo recoge
// atender(), en la del bucle.
volatile uint8_t motivo_desconexion = 0;

void cargar_credenciales() {
  hay_credenciales = almacen::leer_wifi(ssid, clave);
#ifdef WIFI_SSID
  if (!hay_credenciales && strlen(WIFI_SSID) > 0) {
    ssid = WIFI_SSID;
#ifdef WIFI_CLAVE
    clave = WIFI_CLAVE;
#endif
    hay_credenciales = true;
  }
#endif
}

void conectar() {
  // Un intento anterior que no ha terminado hace que el ESP-IDF rechace el nuevo («sta is
  // connecting»), y así todos los siguientes: se corta antes.
  WiFi.STA.disconnect();
  const bool empieza = WiFi.STA.begin() &&
                       WiFi.STA.connect(ssid.c_str(), clave.length() > 0 ? clave.c_str() : nullptr);
  if (!empieza) recuperar.error(setops::ERROR_RED_NO_EMPIEZA);
}

void al_desconectar(arduino_event_id_t, arduino_event_info_t info) {
  const uint8_t motivo = info.wifi_sta_disconnected.reason;
  // Las que pide la propia placa para volver a intentarlo no son un fallo.
  if (motivo != WIFI_REASON_ASSOC_LEAVE) motivo_desconexion = motivo;
}

bool anunciar_mdns(const std::string& mac, const std::string& auth) {
  std::string host = "setops-" + nombre_estacion;
  if (!MDNS.begin(host.c_str())) {
    Serial.println("[red] No se pudo arrancar mDNS");
    return false;
  }
  MDNS.setInstanceName(nombre_estacion.c_str());
  MDNS.addService("_setops", "_tcp", 80);
  MDNS.addServiceTxt("_setops", "_tcp", "nombre", nombre_estacion.c_str());
  MDNS.addServiceTxt("_setops", "_tcp", "mac", mac.c_str());
  MDNS.addServiceTxt("_setops", "_tcp", "version", SETOPS_VERSION);
  MDNS.addServiceTxt("_setops", "_tcp", "api", String(setops::VERSION_API).c_str());
  MDNS.addServiceTxt("_setops", "_tcp", "ruta", "/api");
  MDNS.addServiceTxt("_setops", "_tcp", "auth", auth.c_str());
  MDNS.addServiceTxt("_setops", "_tcp", "capacidades", setops::capacidades_txt().c_str());
  mdns_listo = true;
  return true;
}

void cerrar_portal() {
  if (!portal) return;
  dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  portal = false;
  portal_manual = false;
  Serial.println("[red] Portal de configuración cerrado");
}

// Apaga la radio del todo y la vuelve a encender, como si la placa acabara de arrancar pero con el
// lazo en marcha. El portal, si estaba abierto, vuelve a abrirse.
void reiniciar_radio() {
  Serial.println("[red] Sigue sin red: se reinicia la WiFi");
  const bool reabrir = portal;
  if (portal) {
    dns.stop();
    portal = false;
  }
  if (mdns_listo) MDNS.end();
  mdns_listo = false;
  WiFi.mode(WIFI_OFF);
  WiFi.setHostname(("setops-" + nombre_estacion).c_str());
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  anunciar_mdns(mac_estacion, auth_estacion);
  if (reabrir) {
    // Abrirlo escanea las redes, y un intento a la vez lo estorbaría: conecta el siguiente reintento.
    abrir_portal(false);
  } else {
    conectar();
  }
}

}  // namespace

void iniciar(const std::string& nombre, const std::string& mac, const std::string& auth) {
  nombre_estacion = nombre;
  mac_estacion = mac;
  auth_estacion = auth;
  cargar_credenciales();

  WiFi.persistent(false);  // las credenciales viven en nuestro NVS, no en el del SDK
  // El nombre de host hay que fijarlo antes de arrancar la interfaz.
  WiFi.setHostname(("setops-" + nombre_estacion).c_str());
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  anunciar_mdns(mac, auth);

  WiFi.onEvent(al_desconectar, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  setops::CaidaRed guardada;
  if (almacen::leer_caida_red(guardada)) recuperar.restaurar(guardada);

  sin_red_desde_ms = millis();
  caidas.actualizar(false, sin_red_desde_ms);
  if (hay_credenciales) {
    Serial.printf("[red] Conectando a «%s»\n", ssid.c_str());
    conectar();
  } else {
    Serial.println("[red] No hay WiFi configurada");
    abrir_portal(false);
  }
}

void abrir_portal(bool manual) {
  if (portal) {
    portal_manual = portal_manual || manual;
    return;
  }
  portal = true;
  portal_manual = manual;
  portal_desde_ms = millis();

  // Con el punto de acceso abierto, los reintentos de conexión los hace atender():
  // la reconexión automática escanea sin parar y tira a quien esté usando el portal.
  WiFi.setAutoReconnect(false);
  WiFi.mode(WIFI_AP_STA);
  String nombre_ap = ssid_portal();
#ifdef PORTAL_CLAVE
  WiFi.softAP(nombre_ap.c_str(), PORTAL_CLAVE);
#else
  WiFi.softAP(nombre_ap.c_str());
#endif
  // DNS cautivo: cualquier nombre resuelve a la estación para que el móvil abra el portal.
  dns.setErrorReplyCode(DNSReplyCode::NoError);
  dns.start(53, "*", WiFi.softAPIP());
  WiFi.scanNetworks(true);
  Serial.printf("[red] Portal de configuración abierto: red «%s», http://%s/\n",
                nombre_ap.c_str(), WiFi.softAPIP().toString().c_str());
}

bool atender(uint32_t ahora_ms, bool puede_reiniciar) {
  bool ahora_conectada = conectada();
  if (motivo_desconexion != 0) {
    recuperar.error(motivo_desconexion);
    motivo_desconexion = 0;
  }
  caidas.actualizar(ahora_conectada, ahora_ms);
  if (ahora_conectada && !estaba_conectada) {
    Serial.printf("[red] Conectada: http://%s/api/info (setops-%s.local)\n",
                  WiFi.localIP().toString().c_str(), nombre_estacion.c_str());
  }
  if (!ahora_conectada && estaba_conectada) {
    Serial.println("[red] Se perdió la WiFi");
    sin_red_desde_ms = ahora_ms;
  }
  estaba_conectada = ahora_conectada;

  if (portal) {
    dns.processNextRequest();
    if (ahora_conectada && !portal_manual) {
      cerrar_portal();
    } else if (portal_manual && ahora_ms - portal_desde_ms >= PORTAL_MANUAL_MS) {
      // El portal manual caduca; si sigue sin haber red, queda como portal automático.
      if (ahora_conectada) {
        cerrar_portal();
      } else {
        portal_manual = false;
      }
    }
  } else if (!ahora_conectada &&
             (!hay_credenciales || ahora_ms - sin_red_desde_ms >= ESPERA_ANTES_DEL_PORTAL_MS)) {
    Serial.println("[red] Sin red: se abre el portal de configuración");
    // Sin WiFi configurada no es una caída: el portal es su estado normal.
    if (hay_credenciales) caidas.portal_abierto();
    abrir_portal(false);
  }

  setops::EntradaRed entrada;
  entrada.conectada = ahora_conectada;
  entrada.hay_credenciales = hay_credenciales;
  entrada.portal_manual = portal && portal_manual;
  entrada.clientes_portal = portal ? WiFi.softAPgetStationNum() : 0;
  entrada.puede_reiniciar = puede_reiniciar;
  entrada.ahora_ms = ahora_ms;
  const setops::AccionRed accion = recuperar.atender(entrada);
  if (accion == setops::AccionRed::Reintentar) conectar();
  if (accion == setops::AccionRed::ReiniciarRadio) reiniciar_radio();
  if (recuperar.toca_guardar() && !almacen::guardar_caida_red(recuperar.ultima())) {
    Serial.println("[nvs] No se pudo guardar la caída de la WiFi");
  }
  return accion == setops::AccionRed::ReiniciarPlaca;
}

bool cambiar_nombre(const std::string& nombre) {
  nombre_estacion = nombre;
  // Para el DHCP del router: solo cuenta la próxima vez que arranque la interfaz.
  WiFi.setHostname(("setops-" + nombre_estacion).c_str());
  // mDNS se para y vuelve a arrancar con el nombre nuevo; la WiFi no se toca.
  if (mdns_listo) MDNS.end();
  mdns_listo = false;
  bool anunciado = anunciar_mdns(mac_estacion, auth_estacion);
  Serial.printf("[red] Nombre nuevo: setops-%s.local%s\n", nombre_estacion.c_str(),
                anunciado ? "" : " (mDNS no ha arrancado; se reinicia para anunciarlo)");
  return anunciado;
}

void cambiar_auth(const std::string& auth) {
  if (auth == auth_estacion) return;
  auth_estacion = auth;
  // Con el servicio ya anunciado, volver a poner el registro TXT cambia su valor.
  if (mdns_listo) MDNS.addServiceTxt("_setops", "_tcp", "auth", auth.c_str());
}

// El estado que lleva la biblioteca no basta: con algunas desconexiones (AUTH_EXPIRE) se queda en
// «conectada», y entonces no se reintentaría nunca. Se mira también si hay enlace y dirección.
bool conectada() {
  return WiFi.status() == WL_CONNECTED && WiFi.STA.connected() && WiFi.STA.hasIP();
}

const setops::SeguimientoRed& seguimiento() { return caidas; }

const setops::RecuperacionRed& recuperacion() { return recuperar; }

int rssi_dbm() { return WiFi.RSSI(); }

std::string ip() { return WiFi.localIP().toString().c_str(); }

std::string ssid_conectada() { return WiFi.SSID().c_str(); }

int canal() { return WiFi.channel(); }

std::string nombre_mdns() {
  return mdns_listo ? "setops-" + nombre_estacion + ".local" : std::string();
}

bool portal_activo() { return portal; }

IPAddress ip_portal() { return WiFi.softAPIP(); }

String ssid_portal() { return String("setops-") + nombre_estacion.c_str(); }

String ssid_configurado() { return hay_credenciales ? ssid : String(); }

String opciones_de_redes() {
  String opciones;
  int16_t cuantas = WiFi.scanComplete();
  for (int16_t i = 0; i < cuantas && i < 20; i++) {
    String red_vista = WiFi.SSID(i);
    if (red_vista.length() == 0) continue;
    opciones += "<option value=\"";
    opciones += setops::escapar_html(red_vista.c_str()).c_str();
    opciones += "\">";
  }
  return opciones;
}

}  // namespace red
