#include "api.h"

#include <cctype>
#include <cmath>
#include <cstring>

#include "ota.h"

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
  documento["auth"] = texto_auth(entorno.token);
  JsonArray capacidades = documento["capacidades"].to<JsonArray>();
  for (const char* nombre : CAPACIDADES) capacidades.add(nombre);
  ota_a_json(entorno.ota, documento["ota"].to<JsonObject>());
  return {200, serializar(documento), ""};
}

// Comprobaciones comunes de una escritura con cuerpo JSON: tamaño, tipo y que sea un objeto.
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

// Lee `referencia_ppm` del cuerpo: obligatorio, entero y dentro de rango. Cualquier otro
// campo es un error, como en las consignas: una errata no pasa por buena.
bool leer_referencia_co2(JsonObjectConst cuerpo, int& referencia_ppm,
                         std::vector<DetalleError>& errores) {
  const char* const CAMPO = "referencia_ppm";
  bool vista = false;
  for (JsonPairConst par : cuerpo) {
    if (std::strcmp(par.key().c_str(), CAMPO) != 0) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
      continue;
    }
    vista = true;
    JsonVariantConst valor = par.value();
    double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
    if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
      errores.push_back({CAMPO, "debe ser un número entero"});
    } else if (numero < REFERENCIA_CO2_MINIMA_PPM || numero > REFERENCIA_CO2_MAXIMA_PPM) {
      errores.push_back({CAMPO, "debe estar entre " + std::to_string(REFERENCIA_CO2_MINIMA_PPM) +
                                    " y " + std::to_string(REFERENCIA_CO2_MAXIMA_PPM)});
    } else {
      referencia_ppm = static_cast<int>(std::lround(numero));
    }
  }
  if (!vista) errores.push_back({CAMPO, "falta"});
  return errores.empty();
}

Respuesta calibrar_co2(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  int referencia_ppm = 0;
  std::vector<DetalleError> errores;
  if (!leer_referencia_co2(documento.as<JsonObjectConst>(), referencia_ppm, errores)) {
    return respuesta_error(422, "calibracion_invalida",
                           "La referencia no vale; no se ha calibrado nada", errores);
  }
  if (!entorno.calibrar_co2) {
    return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
  }

  ResultadoCalibracionCo2 resultado = entorno.calibrar_co2(referencia_ppm);
  switch (resultado.estado) {
    case EstadoCalibracionCo2::Hecha: break;
    case EstadoCalibracionCo2::NoPreparado:
      return respuesta_error(409, "no_preparado",
                             "El SCD40 tiene que llevar al menos 3 minutos midiendo sin fallos; "
                             "no se ha calibrado nada");
    case EstadoCalibracionCo2::Rechazada:
      return respuesta_error(500, "calibracion_rechazada",
                             "El SCD40 ha rechazado la recalibración; sigue con la que tenía");
    case EstadoCalibracionCo2::FalloBus:
      return respuesta_error(500, "error_interno",
                             "El SCD40 no ha contestado a la recalibración; puede no haberse aplicado");
  }
  JsonDocument respuesta;
  respuesta["referencia_ppm"] = referencia_ppm;
  respuesta["correccion_ppm"] = resultado.correccion_ppm;
  return {200, serializar(respuesta), ""};
}

// Lee `duracion_s` del cuerpo: obligatorio, entero y dentro de rango. Cualquier otro campo
// es un error.
bool leer_duracion_pausa(JsonObjectConst cuerpo, uint32_t& duracion_s,
                         std::vector<DetalleError>& errores) {
  const char* const CAMPO = "duracion_s";
  bool vista = false;
  for (JsonPairConst par : cuerpo) {
    if (std::strcmp(par.key().c_str(), CAMPO) != 0) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
      continue;
    }
    vista = true;
    JsonVariantConst valor = par.value();
    double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
    if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
      errores.push_back({CAMPO, "debe ser un número entero"});
    } else if (numero < PAUSA_MINIMA_S || numero > PAUSA_MAXIMA_S) {
      errores.push_back({CAMPO, "debe estar entre " + std::to_string(PAUSA_MINIMA_S) + " y " +
                                    std::to_string(PAUSA_MAXIMA_S)});
    } else {
      duracion_s = static_cast<uint32_t>(std::lround(numero));
    }
  }
  if (!vista) errores.push_back({CAMPO, "falta"});
  return errores.empty();
}

Respuesta respuesta_pausa(const PausaMantenimiento& pausa, uint32_t ahora_s) {
  JsonDocument documento;
  pausa_a_json(pausa.activa(ahora_s), pausa.restante_s(ahora_s), documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

Respuesta pausar(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  uint32_t duracion_s = 0;
  std::vector<DetalleError> errores;
  if (!leer_duracion_pausa(documento.as<JsonObjectConst>(), duracion_s, errores)) {
    return respuesta_error(422, "pausa_invalida",
                           "La duración no vale; la pausa sigue como estaba", errores);
  }
  uint32_t ahora_s = entorno.reloj_s();
  entorno.pausa->empezar(ahora_s, duracion_s);
  return respuesta_pausa(*entorno.pausa, ahora_s);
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

bool es_escritura(const std::string& metodo, const std::string& ruta) {
  if (metodo == "PUT") return ruta == "/api/consignas" || ruta == "/api/ajustes";
  if (metodo == "POST") return ruta == "/api/calibracion/co2" || ruta == "/api/pausa";
  if (metodo == "DELETE") return ruta == "/api/pausa";
  return false;
}

std::string token_escrituras(bool proteccion_activada, const std::string& clave_ota) {
  return proteccion_activada ? clave_ota : std::string();
}

const char* texto_auth(const std::string& token) { return token.empty() ? "ninguna" : "token"; }

bool es_ruta_api(const std::string& ruta) {
  return ruta == "/api" || ruta.compare(0, 5, "/api/") == 0;
}

Respuesta atender(const Peticion& peticion, Entorno& entorno) {
  const std::string& ruta = peticion.ruta;
  const std::string& metodo = peticion.metodo;

  // Antes de mirar el cuerpo: sin el token no se dice ni siquiera si el cambio valdría.
  if (!entorno.token.empty() && es_escritura(metodo, ruta)) {
    std::string token;
    bool hay_token =
        peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, token);
    // Se compara aunque no haya token, para que los dos rechazos tarden lo mismo.
    bool coincide = iguales_tiempo_constante(entorno.token, token);
    if (!hay_token || !coincide) {
      Respuesta respuesta = respuesta_error(
          401, "no_autorizado", "Falta el token de la estación o no es correcto; no se ha cambiado nada");
      respuesta.autenticar = "Bearer";
      return respuesta;
    }
  }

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
  if (ruta == "/api/calibracion/co2") {
    if (metodo != "POST") return metodo_no_permitido("POST", "Esta ruta solo admite POST");
    return calibrar_co2(peticion, entorno);
  }
  if (ruta == "/api/pausa") {
    if (metodo != "POST" && metodo != "DELETE") {
      return metodo_no_permitido("POST, DELETE", "Esta ruta solo admite POST y DELETE");
    }
    if (entorno.pausa == nullptr || !entorno.reloj_s) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "POST") return pausar(peticion, entorno);
    // Sin pausa en curso no es un error: el resultado es el mismo.
    entorno.pausa->terminar();
    return respuesta_pausa(*entorno.pausa, entorno.reloj_s());
  }
  return respuesta_error(404, "no_encontrado", "Esa ruta no existe");
}

}  // namespace setops
