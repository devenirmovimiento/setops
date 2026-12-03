#include "servidor.h"

#include <Arduino.h>
#include <WebServer.h>

#include "actualizador.h"
#include "almacen.h"
#include "nombre.h"
#include "ota.h"
#include "red.h"

namespace servidor {

namespace {

WebServer web(80);
setops::Entorno* entorno_api = nullptr;
bool reiniciar = false;
uint32_t reiniciar_en_ms = 0;

void enviar(const setops::Respuesta& respuesta) {
  if (!respuesta.allow.empty()) web.sendHeader("Allow", respuesta.allow.c_str());
  if (!respuesta.autenticar.empty()) {
    web.sendHeader("WWW-Authenticate", respuesta.autenticar.c_str());
  }
  web.send(respuesta.codigo, setops::TIPO_JSON, respuesta.cuerpo.c_str());
}

// Atiende todo lo que cuelga de /api con la lógica de lib/setops_core. Lee el cuerpo
// en crudo y solo guarda hasta el máximo del contrato, para que una petición enorme
// no se lleve la memoria.
class ManejadorApi : public RequestHandler {
 public:
  bool canHandle(WebServer&, HTTPMethod, const String& uri) override {
    return setops::es_ruta_api(uri.c_str());
  }

  bool canRaw(WebServer&, const String& uri) override {
    return setops::es_ruta_api(uri.c_str());
  }

  void raw(WebServer&, const String&, HTTPRaw& trozo) override {
    if (trozo.status == RAW_START) {
      cuerpo_.clear();
      return;
    }
    if (trozo.status != RAW_WRITE) return;
    size_t libre = setops::CUERPO_MAXIMO + 1 - cuerpo_.size();
    size_t cuantos = trozo.currentSize < libre ? trozo.currentSize : libre;
    cuerpo_.append(reinterpret_cast<const char*>(trozo.buf), cuantos);
  }

  bool handle(WebServer& servidor_web, HTTPMethod metodo, const String& uri) override {
    setops::Peticion peticion;
    peticion.metodo = http_method_str(metodo);
    peticion.ruta = uri.c_str();
    peticion.tiene_tipo_contenido = servidor_web.hasHeader("Content-Type");
    peticion.tipo_contenido = servidor_web.header("Content-Type").c_str();
    int declarada = servidor_web.clientContentLength();
    peticion.longitud_cuerpo = declarada > 0 ? static_cast<size_t>(declarada) : 0;
    peticion.cuerpo.swap(cuerpo_);
    cuerpo_.clear();
    peticion.tiene_autorizacion = servidor_web.hasHeader("Authorization");
    peticion.autorizacion = servidor_web.header("Authorization").c_str();

    if (entorno_api == nullptr) {
      enviar(setops::respuesta_error(503, "ocupado",
                                     "La estación está arrancando; reintenta en unos segundos"));
    } else {
      enviar(setops::atender(peticion, *entorno_api));
    }
    return true;
  }

 private:
  std::string cuerpo_;
};

const char* texto_http(int codigo) {
  switch (codigo) {
    case 400: return "Bad Request";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 405: return "Method Not Allowed";
    case 413: return "Content Too Large";
    case 415: return "Unsupported Media Type";
    case 503: return "Service Unavailable";
    default:  return "Error";
  }
}

// `POST /api/ota`: el firmware llega como cuerpo binario y se escribe según llega, sin
// guardarlo en memoria. Mientras dura la subida el servidor no devuelve el control a
// loop(): el lazo está parado, y por eso la subida apaga antes todos los actuadores
// (lib/setops_core, ota.h). Va delante del manejador de la API, que no lo ve.
class ManejadorOta : public RequestHandler {
 public:
  bool canHandle(WebServer&, HTTPMethod, const String& uri) override { return uri == RUTA; }

  bool canRaw(WebServer&, const String& uri) override { return uri == RUTA; }

  void raw(WebServer& servidor_web, const String&, HTTPRaw& trozo) override {
    setops::ActualizacionOta& subida = actualizador::subida();
    switch (trozo.status) {
      case RAW_START:
        con_cuerpo_ = true;
        respondida_ = false;
        aceptada_ = subida.empezar(cabeceras(servidor_web), millis());
        if (aceptada_) {
          Serial.printf("[ota] Recibiendo firmware (%d bytes); actuadores apagados\n",
                        servidor_web.clientContentLength());
        } else {
          // Rechazada antes de escribir nada: se responde ya y se cierra, sin leer el
          // cuerpo, para que una subida sin permiso no pare el lazo de control.
          responder_y_cerrar(servidor_web, subida.respuesta());
        }
        break;
      case RAW_WRITE:
        if (!aceptada_) break;
        if (!subida.recibir(trozo.buf, trozo.currentSize, millis())) {
          Serial.println("[ota] La subida ha tardado demasiado: cortada");
          aceptada_ = false;
          servidor_web.client().stop();
        }
        break;
      case RAW_END:
        if (aceptada_) subida.terminar();
        break;
      case RAW_ABORTED:
        // La conexión se cayó a medias. No habrá handle(): el bucle principal sigue
        // con el firmware de siempre.
        if (aceptada_) {
          subida.cortar();
          Serial.println("[ota] Subida cortada; sigue el firmware anterior");
        }
        aceptada_ = false;
        con_cuerpo_ = false;
        break;
    }
  }

  bool handle(WebServer& servidor_web, HTTPMethod, const String&) override {
    setops::ActualizacionOta& subida = actualizador::subida();
    if (!con_cuerpo_) {
      // GET, o un formulario multipart: el servidor no ha pasado por raw(). Ninguna
      // de las dos se acepta; empezar() dice por qué.
      if (subida.empezar(cabeceras(servidor_web), millis())) {
        subida.cortar();
        enviar(setops::respuesta_error(400, "cabecera_invalida",
                                       "El firmware debe ir en el cuerpo de la petición"));
      } else {
        enviar(subida.respuesta());
      }
    } else if (!respondida_) {
      enviar(subida.respuesta());
    }
    con_cuerpo_ = false;
    aceptada_ = false;
    if (subida.reinicio_pendiente()) {
      Serial.println("[ota] Firmware recibido y validado");
      reiniciar = true;
      reiniciar_en_ms = millis() + 1500;
    } else if (!respondida_) {
      Serial.printf("[ota] Petición rechazada (%d)\n", subida.respuesta().codigo);
    }
    return true;
  }

 private:
  static constexpr const char* RUTA = "/api/ota";

  static setops::CabecerasOta cabeceras(WebServer& servidor_web) {
    setops::CabecerasOta c;
    c.metodo = http_method_str(servidor_web.method());
    c.tiene_autorizacion = servidor_web.hasHeader("Authorization");
    c.autorizacion = servidor_web.header("Authorization").c_str();
    c.tipo_contenido = servidor_web.header("Content-Type").c_str();
    int declarada = servidor_web.clientContentLength();
    c.longitud = declarada > 0 ? declarada : -1;
    c.md5 = servidor_web.header("X-MD5").c_str();
    return c;
  }

  // Escribe la respuesta a mano: en este punto el servidor aún no ha preparado la
  // suya (todavía está leyendo la petición).
  void responder_y_cerrar(WebServer& servidor_web, const setops::Respuesta& respuesta) {
    NetworkClient& cliente = servidor_web.client();
    String texto = "HTTP/1.1 " + String(respuesta.codigo) + " " + texto_http(respuesta.codigo) +
                   "\r\nContent-Type: " + setops::TIPO_JSON +
                   "\r\nContent-Length: " + String(respuesta.cuerpo.size()) +
                   "\r\nConnection: close\r\n";
    if (!respuesta.allow.empty()) texto += "Allow: " + String(respuesta.allow.c_str()) + "\r\n";
    if (!respuesta.autenticar.empty()) {
      texto += "WWW-Authenticate: " + String(respuesta.autenticar.c_str()) + "\r\n";
    }
    texto += "\r\n";
    texto += respuesta.cuerpo.c_str();
    cliente.print(texto);
    cliente.flush();
    cliente.stop();
    respondida_ = true;
  }

  bool con_cuerpo_ = false;  // esta petición ha pasado por raw()
  bool aceptada_ = false;    // la subida está en marcha
  bool respondida_ = false;  // ya se respondió desde raw()
};

const char* const CABECERA_HTML =
    "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\">"
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
    "<title>setops</title><style>"
    "body{font-family:system-ui,sans-serif;max-width:28rem;margin:2rem auto;padding:0 1rem;"
    "line-height:1.4}label{display:block;margin-top:1rem;font-weight:600}"
    "input[type=text],input[type=password]{width:100%;box-sizing:border-box;padding:.6rem;"
    "font-size:1rem}small{color:#555}button{margin-top:1.5rem;padding:.7rem 1.2rem;"
    "font-size:1rem}.error{color:#a00;font-weight:600}"
    "</style></head><body>";

String html(const String& texto) { return setops::escapar_html(texto.c_str()).c_str(); }

void pagina_portal(const String& error) {
  String nombre = entorno_api ? entorno_api->identidad.nombre.c_str() : "";
  String ssid = red::ssid_configurado();
  String pagina = CABECERA_HTML;
  pagina += "<h1>Estación setops</h1>";
  if (error.length() > 0) pagina += "<p class=\"error\">" + html(error) + "</p>";
  pagina += "<form method=\"post\" action=\"/guardar\">"
            "<label for=\"ssid\">Red WiFi</label>"
            "<input type=\"text\" id=\"ssid\" name=\"ssid\" maxlength=\"32\" list=\"redes\" "
            "autocapitalize=\"none\" value=\"" + html(ssid) + "\">"
            "<datalist id=\"redes\">" + red::opciones_de_redes() + "</datalist>"
            "<label for=\"clave\">Contraseña de la WiFi</label>"
            "<input type=\"password\" id=\"clave\" name=\"clave\" maxlength=\"63\">"
            "<small>";
  pagina += ssid.length() > 0
                ? "Déjala vacía para conservar la que ya está guardada."
                : "Déjala vacía si la red es abierta.";
  pagina += "</small>"
            "<label for=\"nombre\">Nombre de la estación</label>"
            "<input type=\"text\" id=\"nombre\" name=\"nombre\" maxlength=\"24\" "
            "autocapitalize=\"none\" value=\"" + html(nombre) + "\">"
            "<small>De 1 a 24 letras minúsculas, números o guiones. La estación se verá "
            "en la red como setops-&lt;nombre&gt;.local.</small>"
            "<label><input type=\"checkbox\" name=\"calentador\" value=\"1\"";
  if (almacen::leer_calentador()) pagina += " checked";
  bool hay_clave_ota = !almacen::leer_clave_ota().empty();
  pagina += "> Esta caja lleva calentador</label>"
            "<label for=\"ota\">Contraseña para actualizar el firmware por WiFi</label>"
            "<input type=\"password\" id=\"ota\" name=\"ota\" maxlength=\"64\" "
            "autocomplete=\"new-password\">"
            "<small>De 8 a 64 caracteres, sin espacios. ";
  pagina += hay_clave_ota ? "Déjala vacía para conservar la que ya está guardada."
                          : "Sin contraseña no se puede actualizar por WiFi.";
  pagina += "</small>";
  if (hay_clave_ota) {
    pagina += "<label><input type=\"checkbox\" name=\"ota_quitar\" value=\"1\"> Quitar la "
              "contraseña y desactivar la actualización por WiFi</label>";
  }
  pagina += "<label><input type=\"checkbox\" name=\"api_protegida\" value=\"1\"";
  if (almacen::leer_api_protegida()) pagina += " checked";
  pagina += "> Pedir esta contraseña también para cambiar consignas, ajustes y calibrar "
            "el CO₂</label>"
            "<small>La web la pedirá como «token de la estación». Las lecturas siguen "
            "abiertas. Sin HTTPS viaja en claro por la red local.</small>";
  pagina += ""
            "<button type=\"submit\">Guardar y reiniciar</button></form></body></html>";
  web.send(error.length() > 0 ? 400 : 200, "text/html; charset=utf-8", pagina);
}

void guardar_portal() {
  String ssid = web.arg("ssid");
  ssid.trim();
  String clave = web.arg("clave");
  std::string nombre = setops::normalizar_nombre(web.arg("nombre").c_str());
  bool calentador = web.hasArg("calentador");
  std::string clave_ota = web.arg("ota").c_str();
  bool quitar_ota = web.hasArg("ota_quitar");
  bool api_protegida = web.hasArg("api_protegida");
  String ssid_actual = red::ssid_configurado();

  if (!setops::nombre_valido(nombre)) {
    return pagina_portal("El nombre debe tener de 1 a 24 letras minúsculas, números o "
                         "guiones, sin guion al principio ni al final.");
  }
  if (ssid.length() == 0 || ssid.length() > 32) {
    return pagina_portal("Escribe el nombre de la red WiFi (32 caracteres como mucho).");
  }
  if (clave.length() > 0 && (clave.length() < 8 || clave.length() > 63)) {
    return pagina_portal("La contraseña de la WiFi debe tener entre 8 y 63 caracteres.");
  }

  if (!quitar_ota && !clave_ota.empty() && !setops::clave_ota_valida(clave_ota)) {
    return pagina_portal("La contraseña de actualización debe tener de 8 a 64 caracteres, "
                         "sin espacios ni tildes.");
  }

  // El token de la API es la contraseña de actualización: sin una no hay qué pedir, y
  // decir que sí dejaría la API abierta creyendo que está protegida.
  bool clave_guardada = !almacen::leer_clave_ota().empty();
  // Contraseña de secrets.h: el portal no la quita.
  bool clave_fija = entorno_api != nullptr && entorno_api->ota.habilitado && !clave_guardada;
  bool habra_clave_ota = clave_fija || (!quitar_ota && (!clave_ota.empty() || clave_guardada));
  if (api_protegida && !habra_clave_ota) {
    return pagina_portal("Para proteger los cambios hace falta una contraseña de "
                         "actualización: escríbela o desmarca esa casilla.");
  }

  // Misma red y sin contraseña nueva: se conserva la guardada.
  bool cambia_wifi = !(ssid == ssid_actual && clave.length() == 0);
  bool guardado = almacen::guardar_nombre(nombre) && almacen::guardar_calentador(calentador);
  if (guardado && cambia_wifi) guardado = almacen::guardar_wifi(ssid, clave);
  if (guardado && quitar_ota) {
    guardado = almacen::borrar_clave_ota();
  } else if (guardado && !clave_ota.empty()) {
    guardado = almacen::guardar_clave_ota(clave_ota);
  }
  if (guardado) guardado = almacen::guardar_api_protegida(api_protegida);
  if (!guardado) {
    return pagina_portal("No se pudo guardar la configuración. Inténtalo otra vez.");
  }

  String pagina = CABECERA_HTML;
  pagina += "<h1>Guardado</h1><p>La estación se reinicia y se conecta a «" + html(ssid) +
            "». Cuando esté en la red responderá en <strong>setops-" + html(nombre.c_str()) +
            ".local</strong>.</p><p>Si no consigue conectarse, esta red de configuración "
            "volverá a aparecer en un minuto.</p></body></html>";
  web.send(200, "text/html; charset=utf-8", pagina);
  reiniciar = true;
  reiniciar_en_ms = millis() + 1500;
}

// Todo lo que no es /api. Solo existe mientras el portal está abierto; el resto del
// tiempo es un 404 de la API.
void fuera_de_la_api() {
  if (!red::portal_activo()) {
    return enviar(setops::respuesta_error(404, "no_encontrado", "Esa ruta no existe"));
  }
  if (web.uri() == "/" && web.method() == HTTP_GET) return pagina_portal("");
  if (web.uri() == "/guardar" && web.method() == HTTP_POST) return guardar_portal();
  // Portal cautivo: las comprobaciones de conexión del móvil acaban en la página.
  web.sendHeader("Location", "http://" + red::ip_portal().toString() + "/");
  web.send(302, "text/plain", "");
}

ManejadorOta manejador_ota;
ManejadorApi manejador_api;

}  // namespace

void iniciar(setops::Entorno* entorno) {
  entorno_api = entorno;
  static const char* cabeceras[] = {"Content-Type", "Authorization", "X-MD5"};
  web.collectHeaders(cabeceras, 3);
  // El orden importa: el primero que acepta la ruta se la queda.
  web.addHandler(&manejador_ota);
  web.addHandler(&manejador_api);
  web.onNotFound(fuera_de_la_api);
  web.begin();
}

void atender() { web.handleClient(); }

bool reinicio_pendiente(uint32_t ahora_ms) {
  return reiniciar && static_cast<int32_t>(ahora_ms - reiniciar_en_ms) >= 0;
}

}  // namespace servidor
