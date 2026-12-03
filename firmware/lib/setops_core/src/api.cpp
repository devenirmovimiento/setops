#include "api.h"

#include <cctype>

namespace setops {

namespace {

std::string serializar(const JsonDocument& documento) {
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

// `application/json`, con o sin parámetros (`; charset=utf-8`) y sin mirar mayúsculas.
bool es_json(const std::string& tipo_contenido) {
  std::string tipo = tipo_contenido.substr(0, tipo_contenido.find(';'));
  std::string limpio;
  for (char c : tipo) {
    if (c == ' ' || c == '\t') continue;
    limpio += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  }
  return limpio == "application/json";
}

Respuesta metodo_no_permitido(const char* allow, const char* mensaje) {
  Respuesta respuesta = respuesta_error(405, "metodo_no_permitido", mensaje);
  respuesta.allow = allow;
  return respuesta;
}

Respuesta info(const Entorno& entorno) {
  JsonDocument documento;
  documento["nombre"] = entorno.identidad.nombre;
  documento["mac"] = entorno.identidad.mac;
  documento["version"] = entorno.identidad.version;
  documento["api"] = VERSION_API;
  documento["hardware"] = entorno.identidad.hardware;
  documento["auth"] = "ninguna";
  JsonArray capacidades = documento["capacidades"].to<JsonArray>();
  for (const char* nombre : CAPACIDADES) capacidades.add(nombre);
  ota_a_json(entorno.ota, documento["ota"].to<JsonObject>());
  return {200, serializar(documento), ""};
}

// Comprobaciones comunes de un PUT con cuerpo JSON: tamaño, tipo y que sea un objeto.
// Devuelve false y rellena `error` si la petición no pasa.
bool leer_objeto_json(const Peticion& peticion, JsonDocument& documento, Respuesta& error) {
  if (peticion.longitud_cuerpo > CUERPO_MAXIMO || peticion.cuerpo.size() > CUERPO_MAXIMO) {
    error = respuesta_error(413, "cuerpo_demasiado_grande",
                            "El cuerpo de la petición no puede pasar de 2 KiB");
    return false;
  }
  if (!peticion.tiene_tipo_contenido || !es_json(peticion.tipo_contenido)) {
    error = respuesta_error(415, "tipo_no_soportado",
                            "La petición debe llevar Content-Type: application/json");
    return false;
  }
  DeserializationError resultado = deserializeJson(documento, peticion.cuerpo);
  if (resultado != DeserializationError::Ok || !documento.is<JsonObjectConst>()) {
    error = respuesta_error(400, "json_invalido", "El cuerpo debe ser un objeto JSON");
    return false;
  }
  return true;
}

Respuesta cambiar_consignas(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  Consignas nuevas;
  std::vector<DetalleError> errores;
  if (!combinar_consignas(*entorno.consignas, documento.as<JsonObjectConst>(), nuevas,
                          errores)) {
    return respuesta_error(422, "consigna_invalida",
                           "Hay consignas que no valen; no se ha cambiado nada", errores);
  }
  if (!entorno.guardar || !entorno.guardar(nuevas)) {
    return respuesta_error(500, "error_interno",
                           "No se pudieron guardar las consignas; siguen en uso las anteriores");
  }
  *entorno.consignas = nuevas;
  return {200, serializar_consignas(nuevas), ""};
}

Respuesta cambiar_ajustes(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  Ajustes nuevos;
  std::vector<DetalleError> errores;
  if (!combinar_ajustes(*entorno.ajustes, documento.as<JsonObjectConst>(), nuevos, errores)) {
    return respuesta_error(422, "ajuste_invalido",
                           "Hay ajustes que no valen; no se ha cambiado nada", errores);
  }
  if (!entorno.guardar_ajustes || !entorno.guardar_ajustes(nuevos)) {
    return respuesta_error(500, "error_interno",
                           "No se pudieron guardar los ajustes; siguen en uso los anteriores");
  }
  *entorno.ajustes = nuevos;
  return {200, serializar_ajustes(nuevos), ""};
}

}  // namespace

Respuesta respuesta_error(int codigo_http, const char* codigo, const std::string& mensaje,
                          const std::vector<DetalleError>& detalles) {
  JsonDocument documento;
  JsonObject error = documento["error"].to<JsonObject>();
  error["codigo"] = codigo;
  error["mensaje"] = mensaje;
  JsonArray lista = error["detalles"].to<JsonArray>();
  for (const DetalleError& detalle : detalles) {
    JsonObject objeto = lista.add<JsonObject>();
    objeto["campo"] = detalle.campo;
    objeto["motivo"] = detalle.motivo;
  }
  return {codigo_http, serializar(documento), ""};
}

std::string capacidades_txt() {
  std::string texto;
  for (const char* nombre : CAPACIDADES) {
    if (!texto.empty()) texto += ',';
    texto += nombre;
  }
  return texto;
}

bool es_ruta_api(const std::string& ruta) {
  return ruta == "/api" || ruta.compare(0, 5, "/api/") == 0;
}

Respuesta atender(const Peticion& peticion, Entorno& entorno) {
  const std::string& ruta = peticion.ruta;
  const std::string& metodo = peticion.metodo;

  if (ruta == "/api/info") {
    if (metodo != "GET") return metodo_no_permitido("GET", "Esta ruta solo admite GET");
    return info(entorno);
  }
  if (ruta == "/api/estado") {
    if (metodo != "GET") return metodo_no_permitido("GET", "Esta ruta solo admite GET");
    if (!entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return {200, serializar_estado(entorno.instantanea()), ""};
  }
  if (ruta == "/api/consignas") {
    if (entorno.consignas == nullptr) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return {200, serializar_consignas(*entorno.consignas), ""};
    if (metodo == "PUT") return cambiar_consignas(peticion, entorno);
    return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
  }
  if (ruta == "/api/ajustes") {
    if (entorno.ajustes == nullptr) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return {200, serializar_ajustes(*entorno.ajustes), ""};
    if (metodo == "PUT") return cambiar_ajustes(peticion, entorno);
    return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
  }
  return respuesta_error(404, "no_encontrado", "Esa ruta no existe");
}

}  // namespace setops
