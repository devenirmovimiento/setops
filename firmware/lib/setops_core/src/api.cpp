#include "api.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstring>

#include "nombre.h"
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

// Una `Instantanea` ocupa más de 2 KB de pila. Lo que lleva una va aparte de atender() y sin
// incrustar: si el compilador lo mete dentro, atender() reserva ese hueco en todas las peticiones,
// y así desbordó la pila el 0.46.0 (tools/pila_firmware.py lo vigila).
#define SIN_INCRUSTAR __attribute__((noinline))

Respuesta metodo_no_permitido(const char* allow, const char* mensaje) {
  Respuesta respuesta = respuesta_error(405, "metodo_no_permitido", mensaje);
  respuesta.allow = allow;
  return respuesta;
}

// 500 por no haber podido guardar en la NVS: con el código del ESP-IDF en `detalles`
// (`{"campo": "nvs", "motivo": "ESP_FAIL"}`) si quien guarda lo sabe.
Respuesta error_al_guardar(const Entorno& entorno, const std::string& mensaje) {
  std::vector<DetalleError> detalles;
  if (entorno.error_nvs) {
    std::string codigo = entorno.error_nvs();
    if (!codigo.empty()) detalles.push_back({"nvs", codigo});
  }
  return respuesta_error(500, "error_interno", mensaje, detalles);
}

SIN_INCRUSTAR Respuesta info(const Entorno& entorno) {
  JsonDocument documento;
  documento["nombre"] = entorno.identidad.nombre;
  documento["mac"] = entorno.identidad.mac;
  documento["version"] = entorno.identidad.version;
  documento["api"] = VERSION_API;
  documento["hardware"] = entorno.identidad.hardware;
  documento["auth"] = texto_auth(entorno.token);
  JsonArray capacidades = documento["capacidades"].to<JsonArray>();
  for (const char* nombre : CAPACIDADES) capacidades.add(nombre);
  if (entorno.instantanea) {
    // Los de la composición con la que arrancó. El del SCD4x lo dice él: null hasta que se lee,
    // o si la caja no lo lleva.
    const Instantanea foto = entorno.instantanea();
    JsonObject sensores = documento["sensores"].to<JsonObject>();
    sensores["sht45"]["modelo"] = id_modelo_clima(foto.modelo_clima);
    sensores["scd40"]["modelo"] =
        foto.scd40_instalado ? id_variante_scd4x(foto.variante_scd4x) : nullptr;
  }
  ota_a_json(entorno.ota, documento["ota"].to<JsonObject>());
  return {200, serializar(documento), ""};
}

// Comprobaciones comunes de una escritura con cuerpo JSON: tamaño, tipo y que sea un objeto.
// Devuelve false y rellena `error` si la petición no pasa.
bool leer_objeto_json(const Peticion& peticion, JsonDocument& documento, Respuesta& error) {
  if (peticion.longitud_cuerpo > CUERPO_MAXIMO || peticion.cuerpo.size() > CUERPO_MAXIMO) {
    error = respuesta_error(413, "cuerpo_demasiado_grande",
                            "El cuerpo de la petición no puede pasar de 4 KiB");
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
  // La pausa de seguridad no puede bajar hasta el reposo de la niebla de la caja.
  int reposo_caja_s = entorno.ajustes != nullptr ? entorno.ajustes->atomizadores_reposo_s : -1;
  if (!combinar_consignas(*entorno.consignas, documento.as<JsonObjectConst>(), nuevas, errores,
                          reposo_caja_s)) {
    return respuesta_error(422, "consigna_invalida",
                           "Hay consignas que no valen; no se ha cambiado nada", errores);
  }
  if (!entorno.guardar || !entorno.guardar(nuevas)) {
    return error_al_guardar(entorno,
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
  // El reposo de la niebla, más corto que la pausa de seguridad de día y de noche.
  const Consignas* noche = entorno.funciones != nullptr ? &entorno.funciones->ciclo.noche : nullptr;
  // Y que la de cada tramo de más del ciclo.
  int pausa_tramos_s = -1;
  if (entorno.funciones != nullptr && entorno.funciones->ciclo.cuantos_tramos > 0) {
    const CicloDiaNoche& ciclo = entorno.funciones->ciclo;
    pausa_tramos_s = ciclo.tramos[0].consignas.max_pausa_s;
    for (int i = 1; i < ciclo.cuantos_tramos && i < MAX_TRAMOS_EXTRA; i++) {
      pausa_tramos_s = std::min(pausa_tramos_s, ciclo.tramos[i].consignas.max_pausa_s);
    }
  }
  if (!combinar_ajustes(*entorno.ajustes, documento.as<JsonObjectConst>(), nuevos, errores,
                        entorno.consignas, noche, pausa_tramos_s)) {
    return respuesta_error(422, "ajuste_invalido",
                           "Hay ajustes que no valen; no se ha cambiado nada", errores);
  }
  // El pin de un calentador no instalado queda libre y puede haberlo tomado otra salida:
  // volver a instalarlo con ese pin ocupado mandaría dos cosas por el mismo GPIO.
  if (nuevos.calentador_instalado && !entorno.ajustes->calentador_instalado &&
      entorno.composicion != nullptr) {
    Composicion con_calentador = *entorno.composicion;
    con_calentador.salidas[INDICE_CALENTADOR].instalada = true;
    std::vector<DetalleError> choques;
    if (!validar_composicion(con_calentador, choques)) {
      errores.push_back({"calentador_instalado",
                         "el GPIO " + std::to_string(con_calentador.salidas[INDICE_CALENTADOR].pin) +
                             " del calentador ya lo usa otra cosa: instálalo con otro pin en "
                             "/api/composicion (salidas.calentador)"});
      return respuesta_error(422, "ajuste_invalido",
                             "Hay ajustes que no valen; no se ha cambiado nada", errores);
    }
  }
  // Cambiar la polaridad de una salida la deja encendida cuando el lazo la quiere apagada
  // si no coincide con lo que hay montado, y ahí no llega ningún tiempo máximo: pide
  // siempre la contraseña de actualización, como la prueba de salidas y la actualización
  // por WiFi, esté o no activado el token. Repetir la que ya hay no la pide.
  if (nuevos.salidas_activas_bajo != entorno.ajustes->salidas_activas_bajo) {
    if (entorno.clave_actualizacion.empty()) {
      return respuesta_error(403, "polaridad_protegida",
                             "Esta estación no tiene contraseña de actualización: ponle una en "
                             "el portal para poder cambiar la polaridad de sus salidas (o "
                             "cámbiala en el propio portal). No se ha cambiado nada");
    }
    std::string clave;
    bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
    // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
    bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
    if (!hay_clave || !coincide) {
      Respuesta respuesta = respuesta_error(
          401, "no_autorizado",
          "Cambiar la polaridad de las salidas pide la contraseña de actualización: falta o "
          "no es correcta; no se ha cambiado nada");
      respuesta.autenticar = "Bearer";
      return respuesta;
    }
  }
  if (!entorno.guardar_ajustes || !entorno.guardar_ajustes(nuevos)) {
    return error_al_guardar(entorno,
                           "No se pudieron guardar los ajustes; siguen en uso los anteriores");
  }
  *entorno.ajustes = nuevos;
  return {200, serializar_ajustes(nuevos), ""};
}

// La composición guardada, con el calentador como digan los ajustes (su única fuente).
Composicion composicion_vigente(const Entorno& entorno) {
  Composicion vigente = *entorno.composicion;
  vigente.salidas[INDICE_CALENTADOR].instalada = entorno.ajustes->calentador_instalado;
  return vigente;
}

Respuesta respuesta_composicion(const Entorno& entorno, bool reinicio) {
  const Composicion vigente = composicion_vigente(entorno);
  SalidaComposicion salidas[MAX_SALIDAS];
  if (entorno.salidas_composicion) entorno.salidas_composicion(vigente, salidas);
  JsonDocument documento;
  JsonObject raiz = documento.to<JsonObject>();
  composicion_a_json(vigente, entorno.ajustes->salidas_activas_bajo, salidas, raiz);
  if (reinicio) raiz["reinicio"] = true;
  std::string texto;
  serializeJson(documento, texto);
  return {200, texto, ""};
}

// Cambiar qué conmuta una salida o su polaridad decide qué nivel lleva su pin y si se le
// aplica PWM: lo mal declarado puede dejar una carga encendida sin que la cubra el tiempo
// máximo o mandar 25 kHz a un relé. Pide siempre la contraseña de actualización, como la
// polaridad en /api/ajustes, y se aplica reiniciando. Repetir lo que ya hay no la pide.
Respuesta cambiar_composicion(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;
  const Composicion actual = composicion_vigente(entorno);
  Composicion nueva;
  uint8_t activas_bajo = 0;
  std::vector<DetalleError> errores;
  if (!combinar_composicion(actual, entorno.ajustes->salidas_activas_bajo,
                            documento.as<JsonObjectConst>(), nueva, activas_bajo, errores)) {
    return respuesta_error(422, "composicion_invalida",
                           "Hay datos de la composición que no valen; no se ha cambiado nada",
                           errores);
  }
  // La bomba de rellenado se para con el flotador: sin él no se monta (y si luego se quita el
  // ajuste, no enciende y lo dice en `fallos`).
  if (!entorno.ajustes->deposito_sensor) {
    for (int i = SALIDAS_FIJAS; i < nueva.cuantas; i++) {
      const SalidaConfigurada& s = nueva.salidas[i];
      if (s.funcion != Funcion::Rellenado || !s.instalada) continue;
      // Una que ya estaba montada no se rechaza: el PUT no la toca.
      int antes = indice_salida(*entorno.composicion, s.id);
      if (antes >= 0 && entorno.composicion->salidas[antes].funcion == Funcion::Rellenado &&
          entorno.composicion->salidas[antes].instalada) {
        continue;
      }
      errores.push_back({"salidas." + s.id + ".funcion",
                         "la bomba de rellenado necesita el flotador del depósito: activa "
                         "deposito_sensor en /api/ajustes"});
    }
    if (!errores.empty()) {
      return respuesta_error(422, "composicion_invalida",
                             "Hay datos de la composición que no valen; no se ha cambiado nada",
                             errores);
    }
  }
  if (nueva == actual && activas_bajo == entorno.ajustes->salidas_activas_bajo &&
      !entorno.composicion_invalida) {
    return respuesta_composicion(entorno, false);
  }
  if (entorno.clave_actualizacion.empty()) {
    return respuesta_error(403, "composicion_protegida",
                           "Esta estación no tiene contraseña de actualización: ponle una en el "
                           "portal para poder cambiar qué conmuta cada salida. No se ha cambiado "
                           "nada");
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    Respuesta respuesta = respuesta_error(
        401, "no_autorizado",
        "Cambiar la composición pide la contraseña de actualización: falta o no es correcta; no "
        "se ha cambiado nada");
    respuesta.autenticar = "Bearer";
    return respuesta;
  }
  // Si hay calentador se guarda en los ajustes (los obedece también un firmware anterior).
  // Quitarlo va antes que la composición y ponerlo, después: si algo falla a medias, el
  // calentador queda sin instalar, nunca instalado con un pin que ya es de otra salida.
  const bool calentador = nueva.salidas[INDICE_CALENTADOR].instalada;
  auto guardar_calentador = [&]() {
    if (calentador == entorno.ajustes->calentador_instalado) return true;
    Ajustes con_calentador = *entorno.ajustes;
    con_calentador.calentador_instalado = calentador;
    if (!entorno.guardar_ajustes || !entorno.guardar_ajustes(con_calentador)) return false;
    entorno.ajustes->calentador_instalado = calentador;
    return true;
  };
  if (!calentador && !guardar_calentador()) {
    return error_al_guardar(entorno, "No se pudo guardar la composición; sigue la anterior");
  }
  if (!entorno.guardar_composicion || !entorno.guardar_composicion(nueva, activas_bajo)) {
    return error_al_guardar(entorno,
                           "No se pudo guardar la composición; sigue la anterior");
  }
  *entorno.composicion = nueva;
  entorno.ajustes->salidas_activas_bajo = activas_bajo;
  entorno.composicion_invalida = false;
  if (calentador && !guardar_calentador()) {
    return error_al_guardar(entorno,
                           "La composición se ha guardado, pero no que la caja lleva calentador: "
                           "sigue sin instalar");
  }
  return respuesta_composicion(entorno, true);
}

Respuesta respuesta_hora(const Entorno& entorno) {
  JsonDocument documento;
  hora_a_json(*entorno.hora, entorno.reloj_s(), documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

// PUT /api/hora. La pone la web (la red de las estaciones no inicia conexiones): no se guarda
// en la NVS; vive en RAM con su copia en la memoria RTC, que solo sobrevive a un reinicio por
// software, un pánico o el perro guardián (hora.h).
Respuesta cambiar_hora(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;
  int64_t epoch_s = 0;
  int desfase_min = 0;
  CambioHora cambio;
  std::vector<DetalleError> errores;
  if (!leer_hora(documento.as<JsonObjectConst>(), epoch_s, desfase_min, cambio, errores)) {
    return respuesta_error(422, "hora_invalida", "La hora no vale; la placa sigue con la que tenía",
                           errores);
  }
  entorno.hora->poner(epoch_s, desfase_min, cambio, entorno.reloj_s());
  if (entorno.hora_puesta) entorno.hora_puesta();
  return respuesta_hora(entorno);
}

// PUT /api/funciones: parcial, todo o nada, primero se guarda y luego se usa. Sin reinicio.
Respuesta cambiar_funciones(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;
  Funciones nuevas;
  std::vector<DetalleError> errores;
  int reposo_caja_s = entorno.ajustes != nullptr ? entorno.ajustes->atomizadores_reposo_s : -1;
  if (!combinar_funciones(*entorno.funciones, documento.as<JsonObjectConst>(), *entorno.consignas,
                          nuevas, errores, reposo_caja_s)) {
    return respuesta_error(422, "funcion_invalida",
                           "Hay parámetros que no valen; no se ha cambiado nada", errores);
  }
  if (nuevas != *entorno.funciones) {
    if (!entorno.guardar_funciones || !entorno.guardar_funciones(nuevas)) {
      return error_al_guardar(entorno,
                             "No se pudieron guardar los parámetros; siguen los anteriores");
    }
    *entorno.funciones = nuevas;
  }
  return {200, serializar_funciones(*entorno.funciones), ""};
}

Respuesta respuesta_rellenado(const Instantanea& foto) {
  JsonDocument documento;
  rellenado_a_json(foto.rellenado, foto.uptime_s, foto.rellenado_pausa_s,
                   documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

// POST /api/rellenado/rearmar: una persona ha mirado el depósito y deja que la bomba vuelva a
// llenar. Sin cuerpo (o con `{}`). Rearmar una que no está bloqueada no es un error.
SIN_INCRUSTAR Respuesta rearmar_rellenado(const Peticion& peticion, Entorno& entorno) {
  if (!peticion.cuerpo.empty()) {
    JsonDocument documento;
    Respuesta error;
    if (!leer_objeto_json(peticion, documento, error)) return error;
    std::vector<DetalleError> errores;
    for (JsonPairConst par : documento.as<JsonObjectConst>()) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
    }
    if (!errores.empty()) {
      return respuesta_error(422, "rearme_invalido", "El rearme no lleva datos; no se ha cambiado nada",
                             errores);
    }
  }
  Instantanea foto = entorno.instantanea();
  if (!foto.hay_rellenado) {
    return respuesta_error(409, "sin_rellenado",
                           "Esta caja no tiene bomba de rellenado montada");
  }
  if (foto.rellenado.bloqueada()) {
    if (!entorno.rearmar_rellenado || !entorno.rearmar_rellenado()) {
      return error_al_guardar(entorno,
                             "No se pudo guardar el rearme; la bomba sigue bloqueada");
    }
    foto = entorno.instantanea();
  }
  return respuesta_rellenado(foto);
}

// Lo común de quitar un bloqueo (riego y CO2): pide siempre la contraseña de actualización, antes de
// mirar el cuerpo (vacío o `{}`). false con la respuesta en `error`.
bool admite_desbloqueo(const Peticion& peticion, Entorno& entorno, const char* codigo_sin_clave,
                       const std::string& que, Respuesta& error) {
  if (entorno.clave_actualizacion.empty()) {
    error = respuesta_error(403, codigo_sin_clave,
                            "Esta estación no tiene contraseña de actualización: ponle una en el "
                            "portal para poder quitar el bloqueo del " + que);
    return false;
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    error = respuesta_error(401, "no_autorizado",
                            "Falta la contraseña de actualización o no es correcta; el " + que +
                                " sigue como estaba");
    error.autenticar = "Bearer";
    return false;
  }
  if (peticion.cuerpo.empty()) return true;
  JsonDocument documento;
  if (!leer_objeto_json(peticion, documento, error)) return false;
  std::vector<DetalleError> errores;
  for (JsonPairConst par : documento.as<JsonObjectConst>()) {
    errores.push_back({par.key().c_str(), "campo desconocido"});
  }
  if (errores.empty()) return true;
  error = respuesta_error(422, "desbloqueo_invalido",
                          "Quitar el bloqueo no lleva datos; no se ha cambiado nada", errores);
  return false;
}

// POST /api/riego/desbloquear: una persona ha mirado la maceta, el tubo y el agua. Sin bloqueo no es
// un error.
SIN_INCRUSTAR Respuesta desbloquear_riego(const Peticion& peticion, Entorno& entorno) {
  Respuesta error;
  if (!admite_desbloqueo(peticion, entorno, "riego_protegido", "riego", error)) return error;
  Instantanea foto = entorno.instantanea();
  if (!foto.hay_riego) {
    return respuesta_error(409, "sin_riego", "Esta caja no tiene riego montado");
  }
  if (foto.riego.bloqueada()) {
    if (!entorno.desbloquear_riego || !entorno.desbloquear_riego()) {
      return error_al_guardar(entorno, "No se pudo guardar; el riego sigue bloqueado");
    }
    foto = entorno.instantanea();
  }
  JsonDocument documento;
  riego_a_json(foto.riego, foto.riego_param, foto.uptime_s, documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

// POST /api/co2/desbloquear: una persona ha mirado la botella, el regulador y el tubo.
SIN_INCRUSTAR Respuesta desbloquear_co2(const Peticion& peticion, Entorno& entorno) {
  Respuesta error;
  if (!admite_desbloqueo(peticion, entorno, "co2_protegido", "CO₂", error)) return error;
  Instantanea foto = entorno.instantanea();
  if (!foto.hay_co2) {
    return respuesta_error(409, "sin_co2", "Esta caja no tiene válvula de CO₂ montada");
  }
  if (foto.co2.bloqueada()) {
    if (!entorno.desbloquear_co2 || !entorno.desbloquear_co2()) {
      return error_al_guardar(entorno, "No se pudo guardar; la válvula de CO₂ sigue bloqueada");
    }
    foto = entorno.instantanea();
  }
  JsonDocument documento;
  co2_a_json(foto.co2, foto.co2_param, foto.uptime_s, documento.to<JsonObject>());
  return {200, serializar(documento), ""};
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

SIN_INCRUSTAR Respuesta calibrar_co2(const Peticion& peticion, Entorno& entorno) {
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
  if (entorno.instantanea && !entorno.instantanea().scd40_instalado) {
    return respuesta_error(409, "no_instalado",
                           "Esta caja no lleva SCD40; no se ha calibrado nada");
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

Respuesta respuesta_calibracion_suelo(const CalibracionesSuelo& calibraciones) {
  return {200, serializar_calibraciones(calibraciones), ""};
}

// PUT /api/calibracion/suelo. Pide siempre la contraseña de actualización, antes de mirar el
// cuerpo: una calibración falsa da por mojada una tierra seca, y al revés.
SIN_INCRUSTAR Respuesta calibrar_suelo(const Peticion& peticion, Entorno& entorno) {
  if (entorno.clave_actualizacion.empty()) {
    return respuesta_error(403, "calibracion_protegida",
                           "Esta estación no tiene contraseña de actualización: ponle una en el "
                           "portal para poder calibrar sus sondas de humedad del suelo");
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    Respuesta respuesta = respuesta_error(
        401, "no_autorizado",
        "Falta la contraseña de actualización o no es correcta; no se ha calibrado nada");
    respuesta.autenticar = "Bearer";
    return respuesta;
  }
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  CalibracionesSuelo nuevas;
  std::vector<DetalleError> errores;
  if (!combinar_calibraciones(*entorno.calibraciones_suelo, documento.as<JsonObjectConst>(), nuevas,
                              errores)) {
    return respuesta_error(422, "calibracion_invalida",
                           "La calibración no vale; no se ha cambiado nada", errores);
  }
  const Instantanea foto = entorno.instantanea();
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    // Borrar la de una sonda que ya no está sí se puede.
    if (nuevas.sondas[i].hecha() && nuevas.sondas[i] != entorno.calibraciones_suelo->sondas[i] &&
        !foto.suelo[i].instalada()) {
      return respuesta_error(409, "no_instalado",
                             std::string("Esta caja no lleva la sonda ") + IDS_SONDAS_SUELO[i] +
                                 "; no se ha calibrado nada");
    }
  }
  if (nuevas != *entorno.calibraciones_suelo) {
    if (!entorno.guardar_calibraciones_suelo || !entorno.guardar_calibraciones_suelo(nuevas)) {
      return error_al_guardar(entorno, "No se pudo guardar la calibración; sigue la anterior");
    }
    *entorno.calibraciones_suelo = nuevas;
  }
  return respuesta_calibracion_suelo(nuevas);
}

Respuesta respuesta_calibracion_agua(int codigo, const FotoAgua fotos[SONDAS_AGUA]) {
  JsonDocument documento;
  calibracion_agua_a_json(fotos, documento.to<JsonObject>());
  return {codigo, serializar(documento), ""};
}

// POST /api/calibracion/agua. Pide siempre la contraseña de actualización, como la del suelo. La
// calibración tarda unos segundos y la hace loop(): se contesta 202 y el resultado sale en el GET.
SIN_INCRUSTAR Respuesta calibrar_agua(const Peticion& peticion, Entorno& entorno) {
  if (entorno.clave_actualizacion.empty()) {
    return respuesta_error(403, "calibracion_protegida",
                           "Esta estación no tiene contraseña de actualización: ponle una en el "
                           "portal para poder calibrar sus sondas de pH y de conductividad");
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    Respuesta respuesta = respuesta_error(
        401, "no_autorizado",
        "Falta la contraseña de actualización o no es correcta; no se ha calibrado nada");
    respuesta.autenticar = "Bearer";
    return respuesta;
  }
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  PeticionCalibracionAgua pedida;
  std::vector<DetalleError> errores;
  if (!leer_calibracion_agua(documento.as<JsonObjectConst>(), pedida, errores)) {
    return respuesta_error(422, "calibracion_invalida",
                           "La calibración no vale; no se ha calibrado nada", errores);
  }
  const Instantanea foto = entorno.instantanea();
  const int indice = static_cast<int>(pedida.sonda);
  const FotoAgua& sonda = foto.agua[indice];
  if (!sonda.instalada) {
    return respuesta_error(409, "no_instalado",
                           std::string("Esta caja no lleva la sonda ") + IDS_SONDAS_AGUA[indice] +
                               "; no se ha calibrado nada");
  }
  if (sonda.calibrando) {
    return respuesta_error(409, "no_preparado",
                           "Esa sonda ya se está calibrando; espera unos segundos");
  }
  // El punto medio va primero: ponerlo borra los otros dos.
  if ((pedida.punto == PuntoAgua::Bajo || pedida.punto == PuntoAgua::Alto) && sonda.hay_puntos &&
      sonda.puntos == 0) {
    return respuesta_error(409, "falta_punto_medio",
                           "Calibra primero el punto medio (pH 7); no se ha calibrado nada");
  }
  if (!entorno.calibrar_agua(pedida)) {
    return respuesta_error(409, "no_preparado",
                           "La sonda no está midiendo bien; no se ha calibrado nada");
  }
  return respuesta_calibracion_agua(202, entorno.instantanea().agua);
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
  if (entorno.fuera_de_servicio != nullptr && *entorno.fuera_de_servicio) {
    return respuesta_error(409, "fuera_de_servicio",
                           "La caja está fuera de servicio: ya está todo apagado, sin límite "
                           "de tiempo");
  }
  uint32_t ahora_s = entorno.reloj_s();
  entorno.pausa->empezar(ahora_s, duracion_s);
  // Quien pausa va a abrir la caja: una prueba de salida a medias se corta ya.
  if (entorno.prueba != nullptr && entorno.reloj_ms) entorno.prueba->cortar(entorno.reloj_ms());
  return respuesta_pausa(*entorno.pausa, ahora_s);
}

// Lee `fuera_de_servicio` del cuerpo: obligatorio y booleano de verdad (ni 0 ni "true").
// Cualquier otro campo es un error.
bool leer_fuera_de_servicio(JsonObjectConst cuerpo, bool& fuera,
                            std::vector<DetalleError>& errores) {
  const char* const CAMPO = "fuera_de_servicio";
  bool visto = false;
  for (JsonPairConst par : cuerpo) {
    if (std::strcmp(par.key().c_str(), CAMPO) != 0) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
      continue;
    }
    visto = true;
    if (par.value().is<bool>()) {
      fuera = par.value().as<bool>();
    } else {
      errores.push_back({CAMPO, "debe ser true o false"});
    }
  }
  if (!visto) errores.push_back({CAMPO, "falta"});
  return errores.empty();
}

Respuesta respuesta_servicio(bool fuera) {
  JsonDocument documento;
  servicio_a_json(fuera, documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

// PUT /api/servicio. Primero se guarda y solo después se aplica: si la NVS falla, la caja
// sigue como estaba y lo dice, en vez de quedar apagada hasta el siguiente reinicio (o
// regulando hasta el siguiente reinicio) sin que nadie lo sepa.
Respuesta cambiar_servicio(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  bool fuera = false;
  std::vector<DetalleError> errores;
  if (!leer_fuera_de_servicio(documento.as<JsonObjectConst>(), fuera, errores)) {
    return respuesta_error(422, "servicio_invalido",
                           "La petición no vale; la caja sigue como estaba", errores);
  }
  // Pedir lo que ya hay no es un error ni gasta una escritura en la NVS.
  if (fuera == *entorno.fuera_de_servicio) return respuesta_servicio(fuera);
  if (!entorno.guardar_fuera_de_servicio || !entorno.guardar_fuera_de_servicio(fuera)) {
    return error_al_guardar(entorno,
                           "No se pudo guardar el cambio; la caja sigue como estaba");
  }
  *entorno.fuera_de_servicio = fuera;
  if (fuera) {
    // Lo que hubiera a medias se acaba: al reactivarla no vuelve una pausa vieja ni
    // sigue una prueba.
    if (entorno.pausa != nullptr) entorno.pausa->terminar();
    if (entorno.prueba != nullptr && entorno.reloj_ms) entorno.prueba->cortar(entorno.reloj_ms());
  }
  return respuesta_servicio(fuera);
}

// Lee `nombre` del cuerpo de PUT /api/nombre: obligatorio, texto y, tras quitarle los
// espacios de los extremos y pasarlo a minúsculas como hace el portal, válido según
// nombre_valido(). Cualquier otro campo es un error.
bool leer_nombre(JsonObjectConst cuerpo, std::string& nombre, std::vector<DetalleError>& errores) {
  const char* const CAMPO = "nombre";
  bool visto = false;
  for (JsonPairConst par : cuerpo) {
    if (std::strcmp(par.key().c_str(), CAMPO) != 0) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
      continue;
    }
    visto = true;
    if (!par.value().is<const char*>()) {
      errores.push_back({CAMPO, "debe ser un texto"});
      continue;
    }
    std::string normalizado = normalizar_nombre(par.value().as<const char*>());
    if (!nombre_valido(normalizado)) {
      errores.push_back({CAMPO, MOTIVO_NOMBRE_INVALIDO});
    } else {
      nombre = normalizado;
    }
  }
  if (!visto) errores.push_back({CAMPO, "falta"});
  return errores.empty();
}

Respuesta respuesta_nombre(const std::string& nombre, bool reinicio) {
  JsonDocument documento;
  documento["nombre"] = nombre;
  documento["host"] = "setops-" + nombre + ".local";
  documento["reinicio"] = reinicio;
  return {200, serializar(documento), ""};
}

// PUT /api/nombre. Como el fuera de servicio: primero se guarda y solo después se usa,
// para que el nombre que se anuncia y el que vuelve tras un reinicio no difieran.
Respuesta cambiar_nombre(const Peticion& peticion, Entorno& entorno) {
  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  std::string nombre;
  std::vector<DetalleError> errores;
  if (!leer_nombre(documento.as<JsonObjectConst>(), nombre, errores)) {
    return respuesta_error(422, "nombre_invalido",
                           "El nombre no vale; la estación sigue con el que tenía", errores);
  }
  // Pedir el que ya tiene no es un error ni gasta una escritura en la NVS.
  if (nombre == entorno.identidad.nombre) return respuesta_nombre(nombre, false);
  if (!entorno.guardar_nombre || !entorno.guardar_nombre(nombre)) {
    return error_al_guardar(entorno,
                           "No se pudo guardar el nombre; la estación sigue con el que tenía");
  }
  entorno.identidad.nombre = nombre;
  bool anunciado = !entorno.anunciar_nombre || entorno.anunciar_nombre(nombre);
  return respuesta_nombre(nombre, !anunciado);
}

// Lee `nueva` del cuerpo de PUT /api/clave: obligatoria; un texto que valga como contraseña
// de actualización (clave_ota_valida) o `null` para quitarla, que deja `nueva` vacía.
// Cualquier otro campo es un error.
bool leer_clave_nueva(JsonObjectConst cuerpo, std::string& nueva,
                      std::vector<DetalleError>& errores) {
  const char* const CAMPO = "nueva";
  bool visto = false;
  for (JsonPairConst par : cuerpo) {
    if (std::strcmp(par.key().c_str(), CAMPO) != 0) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
      continue;
    }
    visto = true;
    if (par.value().isNull()) {
      nueva.clear();
    } else if (!par.value().is<const char*>()) {
      errores.push_back({CAMPO, "debe ser un texto, o null para quitar la contraseña"});
    } else if (!clave_ota_valida(par.value().as<const char*>())) {
      errores.push_back({CAMPO, "debe tener de 8 a 64 caracteres, sin espacios ni tildes"});
    } else {
      nueva = par.value().as<const char*>();
    }
  }
  if (!visto) errores.push_back({CAMPO, "falta"});
  return errores.empty();
}

// Nunca lleva la contraseña: solo si hay una y lo que eso cambia en /api/info.
Respuesta respuesta_clave(const Entorno& entorno) {
  JsonDocument documento;
  documento["clave"] = !entorno.clave_actualizacion.empty();
  documento["auth"] = texto_auth(entorno.token);
  documento["ota"]["habilitado"] = entorno.ota.habilitado;
  return {200, serializar(documento), ""};
}

// PUT /api/clave. Pide siempre la contraseña de actualización en vigor, antes de mirar el
// cuerpo, y frena los intentos fallidos: es la llave de todo lo demás (firmware, prueba de
// salidas, modo manual, polaridad y, con la casilla del portal, el token).
Respuesta cambiar_clave(const Peticion& peticion, Entorno& entorno) {
  if (entorno.clave_actualizacion.empty()) {
    return respuesta_error(403, "clave_desactivada",
                           "Esta estación no tiene contraseña de actualización: no hay nada "
                           "que cambiar por aquí. Se pone en el portal de configuración");
  }
  uint32_t ahora_s = entorno.reloj_s();
  uint32_t espera_s = entorno.freno_clave.espera_s(ahora_s);
  if (espera_s > 0) {
    // Ni siquiera se compara: con el freno puesto, acertar tampoco vale.
    Respuesta respuesta = respuesta_error(
        429, "demasiados_intentos",
        "Demasiados intentos con una contraseña que no es; no se ha cambiado nada. "
        "Reintenta en " + std::to_string(espera_s) + " s");
    respuesta.reintentar_s = espera_s;
    return respuesta;
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    entorno.freno_clave.fallo(ahora_s);
    Respuesta respuesta = respuesta_error(
        401, "no_autorizado",
        "Falta la contraseña de actualización actual o no es correcta; no se ha cambiado nada");
    respuesta.autenticar = "Bearer";
    return respuesta;
  }
  entorno.freno_clave.acierto();

  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  std::string nueva;
  std::vector<DetalleError> errores;
  if (!leer_clave_nueva(documento.as<JsonObjectConst>(), nueva, errores)) {
    return respuesta_error(422, "clave_invalida",
                           "La petición no vale; la contraseña sigue siendo la que era", errores);
  }
  // Pedir la que ya tiene no es un error ni gasta una escritura en la NVS.
  if (nueva == entorno.clave_actualizacion) return respuesta_clave(entorno);
  if (!entorno.guardar_clave || !entorno.guardar_clave(nueva)) {
    return error_al_guardar(
        entorno, "No se pudo guardar el cambio; la contraseña sigue siendo la que era");
  }
  // Desde la siguiente petición vale la nueva. El token de las escrituras es esa misma
  // contraseña: si estaba activado pasa a ser la nueva, y sin contraseña se apaga.
  if (!entorno.token.empty()) entorno.token = nueva;
  entorno.clave_actualizacion = nueva;
  entorno.ota.habilitado = !nueva.empty();
  if (nueva.empty()) {
    // Sin contraseña ya no se puede volver a `auto` por PUT /api/manual ni cortar una prueba
    // con otra: nada que se haya encendido a mano puede quedarse así. Todo vuelve al lazo,
    // como tras el reinicio con el que el portal la quita.
    if (entorno.manual != nullptr) *entorno.manual = ModosManuales();
    if (entorno.luces_a_mano != nullptr) *entorno.luces_a_mano = LucesAMano();
    if (entorno.prueba != nullptr && entorno.reloj_ms) entorno.prueba->cortar(entorno.reloj_ms());
  }
  return respuesta_clave(entorno);
}

// Un entero dentro de [minimo, maximo]; si no, apunta el motivo en `errores`.
bool leer_entero(JsonVariantConst valor, const char* campo, uint32_t minimo, uint32_t maximo,
                 uint32_t& destino, std::vector<DetalleError>& errores) {
  double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
    errores.push_back({campo, "debe ser un número entero"});
    return false;
  }
  if (numero < minimo || numero > maximo) {
    errores.push_back(
        {campo, "debe estar entre " + std::to_string(minimo) + " y " + std::to_string(maximo)});
    return false;
  }
  destino = static_cast<uint32_t>(std::lround(numero));
  return true;
}

// Una salida de la estación tal como la ve /api/estado: las cuatro de siempre y las añadidas
// de la composición del arranque.
struct SalidaProbada {
  Actuador actuador = Actuador::Ninguno;
  Funcion funcion = Funcion::Humedad;
  const char* id = nullptr;
  const EstadoActuador* estado = nullptr;
  bool calienta = false;  // una luz declarada como que calienta
};

bool buscar_salida(const Instantanea& foto, const char* id, SalidaProbada& salida) {
  if (id == nullptr) return false;
  Actuador fija = actuador_por_id(id);
  if (fija != Actuador::Ninguno) {
    const EstadoActuador* estados[SALIDAS_FIJAS] = {&foto.atomizador_a, &foto.atomizador_b,
                                                    &foto.ventilador, &foto.calentador};
    salida.actuador = fija;
    salida.funcion = FUNCIONES_FIJAS[indice_de(fija)];
    salida.id = id_actuador(fija);
    salida.estado = estados[indice_de(fija)];
    return true;
  }
  for (int i = 0; i < foto.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = foto.extras[i];
    if (extra.id == nullptr || std::strcmp(extra.id, id) != 0) continue;
    salida.actuador = actuador_de_indice(SALIDAS_FIJAS + i);
    salida.funcion = extra.funcion;
    salida.id = extra.id;
    salida.estado = &extra.estado;
    salida.calienta = extra.calienta;
    return true;
  }
  return false;
}

// Lee el cuerpo de POST /api/prueba: `actuador` y `duracion_s` obligatorios,
// `repeticiones` opcional (1 si falta) y ningún otro campo. `actuador` es el id de una de
// las salidas de `foto`.
bool leer_prueba(JsonObjectConst cuerpo, const Instantanea& foto, SalidaProbada& salida,
                 uint32_t& duracion_s, uint32_t& repeticiones, std::vector<DetalleError>& errores) {
  bool hay_actuador = false;
  bool hay_salida = false;
  bool hay_duracion = false;
  bool duracion_leida = false;
  bool repeticiones_leidas = true;
  JsonVariantConst valor_duracion;
  repeticiones = 1;
  for (JsonPairConst par : cuerpo) {
    const char* campo = par.key().c_str();
    if (std::strcmp(campo, "actuador") == 0) {
      hay_actuador = true;
      if (par.value().is<const char*>()) {
        hay_salida = buscar_salida(foto, par.value().as<const char*>(), salida);
      }
      if (!hay_salida) {
        std::string ids = "atomizador_a, atomizador_b, ventilador";
        for (int i = 0; i < foto.cuantas_extras && i < MAX_EXTRAS; i++) {
          if (foto.extras[i].id != nullptr) ids += std::string(", ") + foto.extras[i].id;
        }
        errores.push_back({"actuador", "debe ser " + ids + " o calentador"});
      }
    } else if (std::strcmp(campo, "duracion_s") == 0) {
      hay_duracion = true;
      valor_duracion = par.value();
    } else if (std::strcmp(campo, "repeticiones") == 0) {
      repeticiones_leidas = leer_entero(par.value(), "repeticiones", 1,
                                        PRUEBA_REPETICIONES_MAXIMAS, repeticiones, errores);
    } else {
      errores.push_back({campo, "campo desconocido"});
    }
  }
  if (!hay_actuador) errores.push_back({"actuador", "falta"});
  if (!hay_duracion) {
    errores.push_back({"duracion_s", "falta"});
  } else {
    // Sin saber el actuador, el rango más ancho: el entero se comprueba igual.
    uint32_t maximo_s = hay_salida ? prueba_maxima_funcion_s(salida.funcion, salida.calienta)
                                   : PRUEBA_MAXIMA_VENTILADOR_S;
    duracion_leida = leer_entero(valor_duracion, "duracion_s", 1, maximo_s, duracion_s, errores);
  }
  if (hay_salida && repeticiones_leidas && salida.funcion == Funcion::Secado && repeticiones != 1) {
    errores.push_back({"repeticiones", "un deshumidificador se prueba de una sola vez: su compresor "
                                       "necesita " +
                                           std::to_string(SECADO_REPOSO_COMPRESOR_S) +
                                           " s apagado antes de volver a arrancar"});
  } else if (hay_salida && repeticiones_leidas && salida.funcion == Funcion::Frio &&
             repeticiones != 1) {
    errores.push_back({"repeticiones", "un aparato de frío se prueba de una sola vez: un compresor "
                                       "necesita " +
                                           std::to_string(FRIO_REPOSO_COMPRESOR_S) +
                                           " s apagado antes de volver a arrancar"});
  } else if (hay_salida && repeticiones_leidas && salida.funcion == Funcion::Co2 &&
             repeticiones != 1) {
    errores.push_back({"repeticiones", "la válvula de CO₂ se prueba de una sola vez: entre dos "
                                       "aperturas pasan al menos " +
                                           std::to_string(CO2_PAUSA_MINIMA_S) + " s"});
  } else if (hay_salida && duracion_leida && repeticiones_leidas &&
      !prueba_valida(salida.funcion, duracion_s, repeticiones, salida.calienta)) {
    errores.push_back(
        {"repeticiones", "duracion_s por repeticiones no puede pasar de " +
                             std::to_string(prueba_maxima_funcion_s(salida.funcion, salida.calienta))});
  }
  return errores.empty();
}

// POST /api/prueba. Pide siempre la contraseña de actualización, antes de mirar el
// cuerpo: es lo único que enciende un actuador sin que lo decida el lazo.
SIN_INCRUSTAR Respuesta probar_salida(const Peticion& peticion, Entorno& entorno) {
  if (entorno.clave_actualizacion.empty()) {
    return respuesta_error(403, "prueba_desactivada",
                           "Esta estación no tiene contraseña de actualización: ponle una en "
                           "el portal para poder probar sus salidas");
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    Respuesta respuesta = respuesta_error(
        401, "no_autorizado",
        "Falta la contraseña de actualización o no es correcta; no se ha encendido nada");
    respuesta.autenticar = "Bearer";
    return respuesta;
  }

  JsonDocument documento;
  Respuesta error;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  // Fuera de servicio sí se puede probar (capacidad `prueba_fuera_de_servicio`): es cuando
  // se comprueba el cableado de una caja montada y sin usar.
  Instantanea foto = entorno.instantanea();
  SalidaProbada salida;
  uint32_t duracion_s = 0;
  uint32_t repeticiones = 1;
  std::vector<DetalleError> errores;
  if (!leer_prueba(documento.as<JsonObjectConst>(), foto, salida, duracion_s, repeticiones,
                   errores)) {
    return respuesta_error(422, "prueba_invalida",
                           "La prueba no vale; no se ha encendido nada", errores);
  }

  // El sensor de nivel manda también sobre la prueba: un atomizador no se enciende en seco
  // ni unos segundos. Sin sensor (o para probar el cableado sin agua), se desactiva el
  // ajuste `deposito_sensor`.
  if (foto.deposito_instalado && foto.deposito_sin_agua &&
      (salida.funcion == Funcion::Humedad || salida.funcion == Funcion::Riego)) {
    return respuesta_error(409, "sin_agua",
                           "El flotador no detecta agua en el depósito; no se ha encendido nada");
  }
  // La bomba de rellenado bloqueada no se prueba: primero hay que mirar el depósito y rearmarla.
  if (salida.funcion == Funcion::Rellenado && foto.hay_rellenado && foto.rellenado.bloqueada()) {
    return respuesta_error(409, "rellenado_bloqueado",
                           "La bomba de rellenado está bloqueada; revisa el depósito y rearmala "
                           "antes de probarla. No se ha encendido nada");
  }
  // El riego: ni bloqueado, ni con agua en la bandeja, ni pasando de su tope diario, al que suma.
  if (salida.funcion == Funcion::Riego && foto.hay_riego) {
    if (foto.riego.bloqueada()) {
      return respuesta_error(409, "riego_bloqueado",
                             "El riego está bloqueado; revisa el agua, el tubo y la sonda y quita "
                             "el bloqueo antes de probarlo. No se ha encendido nada");
    }
    if (foto.bandeja_instalada && foto.bandeja_con_agua) {
      return respuesta_error(409, "bandeja_con_agua",
                             "Hay agua en la bandeja; vacíala antes de probar. No se ha encendido "
                             "nada");
    }
    if (foto.riego.segundos_hoy(foto.uptime_s) + duracion_s * repeticiones >
        static_cast<uint32_t>(foto.riego_param.max_dia_s)) {
      return respuesta_error(409, "tope_diario",
                             "La prueba no cabe en el tope de riego de hoy. No se ha encendido nada");
    }
  }
  // El deshumidificador no se enciende contra la niebla (tampoco lo haría el lazo).
  if (salida.funcion == Funcion::Secado) {
    bool niebla = foto.atomizador_a.encendido || foto.atomizador_b.encendido;
    for (int i = 0; i < foto.cuantas_extras && i < MAX_EXTRAS; i++) {
      niebla = niebla ||
               (foto.extras[i].funcion == Funcion::Humedad && foto.extras[i].estado.encendido);
    }
    if (niebla) {
      return respuesta_error(409, "con_niebla",
                             "Hay un atomizador encendido; espera a que termine para probar el "
                             "deshumidificador. No se ha encendido nada");
    }
  }
  // El frío no se enciende contra un calentador (tampoco lo haría el lazo).
  if (salida.funcion == Funcion::Frio) {
    bool calor = foto.calentador.encendido;
    for (int i = 0; i < foto.cuantas_extras && i < MAX_EXTRAS; i++) {
      calor = calor ||
              (foto.extras[i].funcion == Funcion::Calor && foto.extras[i].estado.encendido);
    }
    if (calor) {
      return respuesta_error(409, "con_calor",
                             "Hay un calentador encendido; espera a que termine para probar el "
                             "aparato de frío. No se ha encendido nada");
    }
  }
  // La válvula de CO2: ni bloqueada, ni por encima de su techo, ni mientras se extrae, ni pasando de
  // su tope diario, al que suma. La pausa entre aperturas la dice `bloqueado`.
  if (salida.funcion == Funcion::Co2 && foto.hay_co2) {
    if (foto.co2.bloqueada()) {
      return respuesta_error(409, "co2_bloqueado",
                             "La válvula de CO₂ está bloqueada; ventila la habitación, revisa la "
                             "botella y el tubo y quita el bloqueo antes de probarla. No se ha abierto "
                             "nada");
    }
    if (foto.scd40_instalado && foto.scd40.ok(foto.uptime_s) &&
        foto.lectura_scd40.co2_ppm >= CO2_TECHO_PPM) {
      return respuesta_error(409, "co2_alto",
                             "Hay demasiado CO₂ en la caja; ventila antes de probar la válvula. No se ha "
                             "abierto nada");
    }
    if (foto.co2_ventila) {
      return respuesta_error(409, "ventilando",
                             "Se está extrayendo aire; espera a que termine para probar la válvula de "
                             "CO₂. No se ha abierto nada");
    }
    if (foto.co2.dosificando()) {
      return respuesta_error(409, "bloqueado",
                             "La válvula de CO₂ está dosificando; espera a que pase su pausa");
    }
    if (foto.co2.segundos_hoy(foto.uptime_s) + PRUEBA_MAXIMA_CO2_S >
        static_cast<uint32_t>(foto.co2_param.max_dia_s)) {
      return respuesta_error(409, "tope_diario",
                             "La prueba no cabe en el tope de CO₂ de hoy. No se ha abierto nada");
    }
  }
  // Una luz a mano, igual: primero se devuelve a su horario.
  const int extra = indice_de(salida.actuador) - SALIDAS_FIJAS;
  if (entorno.luces_a_mano != nullptr && entorno.reloj_s && salida.funcion == Funcion::Luz &&
      extra >= 0 && extra < MAX_EXTRAS &&
      entorno.luces_a_mano->luz[extra].modo_ahora(entorno.reloj_s()) != ModoManual::Auto) {
    return respuesta_error(409, "manual",
                           "Esa luz está a mano; devuélvela a automático antes de probarla. No se "
                           "ha encendido nada");
  }
  // Una salida en manual hace lo que pidió la persona: la prueba no la tocaría.
  if (entorno.manual != nullptr &&
      entorno.manual->de(indice_de(salida.actuador)) != ModoManual::Auto) {
    return respuesta_error(409, "manual",
                           "Esa salida está en modo manual; devuélvela a automático antes de "
                           "probarla. No se ha encendido nada");
  }
  uint64_t ahora_ms = entorno.reloj_ms();
  switch (entorno.prueba->pedir(salida.actuador, salida.funcion, duracion_s, repeticiones,
                                ahora_ms, *salida.estado, foto.pausa_activa, salida.calienta)) {
    case ResultadoPrueba::Aceptada: break;
    case ResultadoPrueba::Invalida:
      return respuesta_error(422, "prueba_invalida", "La prueba no vale; no se ha encendido nada");
    case ResultadoPrueba::EnCurso:
      return respuesta_error(409, "prueba_en_curso",
                             "Ya hay una prueba en marcha; espera a que termine");
    case ResultadoPrueba::NoInstalado:
      return respuesta_error(409, "no_instalado", "Esta caja no lleva ese actuador");
    case ResultadoPrueba::EnPausa:
      return respuesta_error(409, "en_pausa",
                             "La caja está en pausa de mantenimiento; reanúdala antes de probar");
    case ResultadoPrueba::Bloqueado:
      return respuesta_error(
          409, "bloqueado",
          "Ese actuador está en pausa de seguridad; faltan " +
              std::to_string(salida.estado->bloqueo_restante_s) + " s");
    case ResultadoPrueba::Espera:
      return respuesta_error(
          409, "espera",
          "Hay que esperar entre dos pruebas del mismo actuador; faltan " +
              std::to_string(entorno.prueba->espera_restante_s(salida.actuador, ahora_ms)) + " s");
  }
  JsonDocument respuesta;
  prueba_a_json(salida.id, entorno.prueba->restante_s(ahora_ms), respuesta.to<JsonObject>());
  return {200, serializar(respuesta), ""};
}

// Lee el cuerpo de PUT /api/manual: al menos una de las cuatro salidas de siempre, cada una
// con `auto`, `encendido` o `apagado`, y ningún otro campo. Parte de `modos` (los de ahora)
// y deja en él los pedidos.
bool leer_manual(JsonObjectConst cuerpo, ModosManuales& modos, std::vector<DetalleError>& errores) {
  bool alguno = false;
  for (JsonPairConst par : cuerpo) {
    const char* campo = par.key().c_str();
    Actuador actuador = actuador_por_id(campo);
    if (!es_fija(actuador)) {
      errores.push_back({campo, "campo desconocido"});
      continue;
    }
    alguno = true;
    ModoManual modo = ModoManual::Auto;
    if (!par.value().is<const char*>() ||
        !modo_manual_por_texto(par.value().as<const char*>(), modo)) {
      errores.push_back({campo, "debe ser auto, encendido o apagado"});
      continue;
    }
    modos.modo[indice_de(actuador)] = modo;
  }
  if (!alguno && errores.empty()) {
    errores.push_back({"atomizador_a, atomizador_b, ventilador, calentador", "falta al menos uno"});
  }
  return errores.empty();
}

Respuesta respuesta_manual(const ModosManuales& modos) {
  JsonDocument documento;
  manual_a_json(modos, documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

// La contraseña de actualización que piden PUT /api/manual y PUT /api/luces; si no, `rechazo`.
bool autorizado_a_mano(const Peticion& peticion, const Entorno& entorno, Respuesta& rechazo) {
  if (entorno.clave_actualizacion.empty()) {
    rechazo = respuesta_error(403, "manual_desactivado",
                           "Esta estación no tiene contraseña de actualización: ponle una en "
                           "el portal para poder manejar sus salidas a mano");
    return false;
  }
  std::string clave;
  bool hay_clave = peticion.tiene_autorizacion && token_bearer(peticion.autorizacion, clave);
  // Se compara aunque no haya clave, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(entorno.clave_actualizacion, clave);
  if (!hay_clave || !coincide) {
    rechazo = respuesta_error(
        401, "no_autorizado",
        "Falta la contraseña de actualización o no es correcta; no se ha cambiado nada");
    rechazo.autenticar = "Bearer";
    return false;
  }
  return true;
}

// PUT /api/manual. Pide siempre la contraseña de actualización, antes de mirar el cuerpo,
// como la prueba de salidas: enciende actuadores sin que lo decida el lazo y sin tiempo
// máximo. No toca la NVS: vive en RAM.
SIN_INCRUSTAR Respuesta cambiar_manual(const Peticion& peticion, Entorno& entorno) {
  Respuesta error;
  if (!autorizado_a_mano(peticion, entorno, error)) return error;

  JsonDocument documento;
  if (!leer_objeto_json(peticion, documento, error)) return error;

  ModosManuales nuevos = *entorno.manual;
  std::vector<DetalleError> errores;
  if (!leer_manual(documento.as<JsonObjectConst>(), nuevos, errores)) {
    return respuesta_error(422, "manual_invalido",
                           "La petición no vale; no se ha cambiado nada", errores);
  }
  Instantanea foto = entorno.instantanea();
  if (nuevos.de(indice_de(Actuador::Calentador)) == ModoManual::Encendido &&
      !foto.calentador.instalado) {
    return respuesta_error(409, "no_instalado",
                           "Esta caja no lleva calentador; no se ha cambiado nada");
  }
  const EstadoActuador* otras[] = {&foto.atomizador_a, &foto.atomizador_b, &foto.ventilador};
  const Actuador actuadores[] = {Actuador::AtomizadorA, Actuador::AtomizadorB,
                                 Actuador::Ventilador};
  for (int i = 0; i < 3; i++) {
    if (nuevos.de(indice_de(actuadores[i])) == ModoManual::Encendido && !otras[i]->instalado) {
      return respuesta_error(409, "no_instalado",
                             "Esta caja no lleva esa salida; no se ha cambiado nada");
    }
  }
  *entorno.manual = nuevos;
  return respuesta_manual(nuevos);
}

// Lee el cuerpo de PUT /api/luces sobre `luces` (las de ahora): al menos una luz de la caja, cada
// una con `modo` y, si no es `auto`, `duracion_s` y `brillo_pct` (este, solo encendida) opcionales.
bool leer_luces(JsonObjectConst cuerpo, const Instantanea& foto, uint32_t ahora_s,
                LucesAMano& luces, std::vector<DetalleError>& errores) {
  bool alguna = false;
  for (JsonPairConst par : cuerpo) {
    alguna = true;
    const std::string id = par.key().c_str();
    SalidaProbada salida;
    if (!buscar_salida(foto, id.c_str(), salida) || salida.funcion != Funcion::Luz ||
        !salida.estado->instalado) {
      errores.push_back({id, "no es una luz de esta caja"});
      continue;
    }
    if (!par.value().is<JsonObjectConst>()) {
      errores.push_back({id, "debe ser un objeto con su modo"});
      continue;
    }
    const size_t antes = errores.size();
    LuzAMano nueva;
    nueva.desde_s = ahora_s;
    nueva.duracion_s = LUZ_A_MANO_MAXIMO_S;
    const JsonObjectConst campos = par.value().as<JsonObjectConst>();
    const JsonVariantConst modo = campos["modo"];
    if (!modo.is<const char*>() || !modo_manual_por_texto(modo.as<const char*>(), nueva.modo)) {
      errores.push_back({id + ".modo", "debe ser auto, encendido o apagado"});
      continue;
    }
    for (JsonPairConst campo : campos) {
      const std::string nombre = campo.key().c_str();
      const std::string donde = id + "." + nombre;
      uint32_t valor = 0;
      if (nombre == "modo") continue;
      if (nombre == "duracion_s" && nueva.modo != ModoManual::Auto) {
        if (leer_entero(campo.value(), donde.c_str(), LUZ_A_MANO_MINIMO_S, LUZ_A_MANO_MAXIMO_S,
                        valor, errores)) {
          nueva.duracion_s = valor;
        }
      } else if (nombre == "brillo_pct" && nueva.modo == ModoManual::Encendido) {
        if (leer_entero(campo.value(), donde.c_str(), LUZ_A_MANO_BRILLO_MINIMO_PCT,
                        LUZ_A_MANO_BRILLO_MAXIMO_PCT, valor, errores)) {
          nueva.brillo_pct = static_cast<int>(valor);
        }
      } else if (nombre == "duracion_s" || nombre == "brillo_pct") {
        errores.push_back({donde, std::string("no va con el modo ") + texto_modo_manual(nueva.modo)});
      } else {
        errores.push_back({donde, "campo desconocido"});
      }
    }
    if (errores.size() != antes) continue;
    luces.luz[indice_de(salida.actuador) - SALIDAS_FIJAS] =
        nueva.modo == ModoManual::Auto ? LuzAMano() : nueva;
  }
  if (!alguna) errores.push_back({"", "falta al menos una luz"});
  return errores.empty();
}

SIN_INCRUSTAR Respuesta respuesta_estado(const Entorno& entorno) {
  return {200, serializar_estado(entorno.instantanea()), ""};
}

SIN_INCRUSTAR Respuesta respuesta_agua(const Entorno& entorno) {
  return respuesta_calibracion_agua(200, entorno.instantanea().agua);
}

// Las luces como quedan ahora, también si acaban de cambiar.
Respuesta respuesta_luces(Instantanea& foto, const Entorno& entorno) {
  foto.luces_a_mano = *entorno.luces_a_mano;
  JsonDocument documento;
  luces_a_mano_a_json(foto, documento.to<JsonObject>());
  return {200, serializar(documento), ""};
}

SIN_INCRUSTAR Respuesta leer_luces_a_mano(const Entorno& entorno) {
  Instantanea foto = entorno.instantanea();
  return respuesta_luces(foto, entorno);
}

// PUT /api/luces. Pide siempre la contraseña de actualización, como PUT /api/manual. Vive en RAM.
SIN_INCRUSTAR Respuesta cambiar_luces(const Peticion& peticion, Entorno& entorno) {
  Respuesta error;
  if (!autorizado_a_mano(peticion, entorno, error)) return error;
  JsonDocument documento;
  if (!leer_objeto_json(peticion, documento, error)) return error;
  Instantanea foto = entorno.instantanea();
  LucesAMano nuevas = *entorno.luces_a_mano;
  std::vector<DetalleError> errores;
  if (!leer_luces(documento.as<JsonObjectConst>(), foto, entorno.reloj_s(), nuevas, errores)) {
    return respuesta_error(422, "luces_invalidas", "La petición no vale; no se ha cambiado nada",
                           errores);
  }
  *entorno.luces_a_mano = nuevas;
  return respuesta_luces(foto, entorno);
}

// Un parámetro de la consulta que tiene que ser un entero sin signo de 32 bits escrito
// solo con cifras (ni signo, ni decimales, ni vacío). Si no, apunta el motivo.
bool leer_parametro_entero(const Parametro& parametro, uint32_t& destino,
                           std::vector<DetalleError>& errores) {
  const std::string& valor = parametro.valor;
  bool vale = !valor.empty() && valor.size() <= 10;
  uint64_t numero = 0;
  for (size_t i = 0; vale && i < valor.size(); i++) {
    if (valor[i] < '0' || valor[i] > '9') {
      vale = false;
    } else {
      numero = numero * 10 + static_cast<uint64_t>(valor[i] - '0');
    }
  }
  if (!vale || numero > UINT32_MAX) {
    errores.push_back({parametro.nombre, "debe ser un número entero entre 0 y 4294967295"});
    return false;
  }
  destino = static_cast<uint32_t>(numero);
  return true;
}

// GET /api/historial?desde_s=<uptime>&limite=<n>. Los dos parámetros son opcionales: sin
// `desde_s`, desde la muestra más vieja; sin `limite`, LIMITE_HISTORIAL. Un `limite` mayor
// se recorta; los parámetros que no se conocen se ignoran.
Respuesta historial(const Peticion& peticion, const Entorno& entorno) {
  uint32_t desde_s = 0;
  uint32_t limite = LIMITE_HISTORIAL;
  std::vector<DetalleError> errores;
  for (const Parametro& parametro : peticion.consulta) {
    if (parametro.nombre == "desde_s") {
      leer_parametro_entero(parametro, desde_s, errores);
    } else if (parametro.nombre == "limite") {
      if (leer_parametro_entero(parametro, limite, errores) && limite == 0) {
        errores.push_back({"limite", "debe ser al menos 1"});
      }
    }
  }
  if (!errores.empty()) {
    return respuesta_error(422, "historial_invalido",
                           "Hay parámetros de la consulta que no valen", errores);
  }
  if (limite > LIMITE_HISTORIAL) limite = LIMITE_HISTORIAL;
  return {200,
          serializar_historial(*entorno.historial, entorno.reloj_s(), desde_s, limite,
                               entorno.columnas_extra, entorno.historial_clima_2),
          ""};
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
    size_t largo = texto.size() + (texto.empty() ? 0 : 1) + std::strlen(nombre);
    // Una cadena de un registro TXT no pasa de 255 bytes con su clave: las que no caben se
    // quedan fuera (la lista completa está siempre en /api/info).
    if (largo > TXT_CAPACIDADES_MAXIMO) break;
    if (!texto.empty()) texto += ',';
    texto += nombre;
  }
  return texto;
}

bool es_escritura(const std::string& metodo, const std::string& ruta) {
  if (metodo == "PUT") {
    return ruta == "/api/consignas" || ruta == "/api/ajustes" || ruta == "/api/servicio" ||
           ruta == "/api/nombre" || ruta == "/api/hora" || ruta == "/api/funciones";
  }
  if (metodo == "POST") {
    return ruta == "/api/calibracion/co2" || ruta == "/api/pausa" ||
           ruta == "/api/rellenado/rearmar";
  }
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
    return respuesta_estado(entorno);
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
  if (ruta == "/api/composicion") {
    if (entorno.composicion == nullptr || entorno.ajustes == nullptr) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return respuesta_composicion(entorno, false);
    if (metodo == "PUT") return cambiar_composicion(peticion, entorno);
    return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
  }
  if (ruta == "/api/hora") {
    if (entorno.hora == nullptr || !entorno.reloj_s) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return respuesta_hora(entorno);
    if (metodo == "PUT") return cambiar_hora(peticion, entorno);
    return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
  }
  if (ruta == "/api/funciones") {
    if (entorno.funciones == nullptr || entorno.consignas == nullptr) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return {200, serializar_funciones(*entorno.funciones), ""};
    if (metodo == "PUT") return cambiar_funciones(peticion, entorno);
    return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
  }
  if (ruta == "/api/rellenado/rearmar") {
    if (metodo != "POST") return metodo_no_permitido("POST", "Esta ruta solo admite POST");
    if (!entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return rearmar_rellenado(peticion, entorno);
  }
  if (ruta == "/api/riego/desbloquear") {
    if (metodo != "POST") return metodo_no_permitido("POST", "Esta ruta solo admite POST");
    if (!entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return desbloquear_riego(peticion, entorno);
  }
  if (ruta == "/api/co2/desbloquear") {
    if (metodo != "POST") return metodo_no_permitido("POST", "Esta ruta solo admite POST");
    if (!entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return desbloquear_co2(peticion, entorno);
  }
  if (ruta == "/api/calibracion/co2") {
    if (metodo != "POST") return metodo_no_permitido("POST", "Esta ruta solo admite POST");
    return calibrar_co2(peticion, entorno);
  }
  if (ruta == "/api/calibracion/suelo") {
    if (metodo != "GET" && metodo != "PUT") {
      return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
    }
    if (entorno.calibraciones_suelo == nullptr || !entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return respuesta_calibracion_suelo(*entorno.calibraciones_suelo);
    return calibrar_suelo(peticion, entorno);
  }
  if (ruta == "/api/calibracion/agua") {
    if (metodo != "GET" && metodo != "POST") {
      return metodo_no_permitido("GET, POST", "Esta ruta solo admite GET y POST");
    }
    if (!entorno.calibrar_agua || !entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return respuesta_agua(entorno);
    return calibrar_agua(peticion, entorno);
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
  if (ruta == "/api/servicio") {
    if (entorno.fuera_de_servicio == nullptr) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return respuesta_servicio(*entorno.fuera_de_servicio);
    if (metodo == "PUT") return cambiar_servicio(peticion, entorno);
    return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
  }
  if (ruta == "/api/nombre") {
    if (metodo != "PUT") return metodo_no_permitido("PUT", "Esta ruta solo admite PUT");
    return cambiar_nombre(peticion, entorno);
  }
  if (ruta == "/api/clave") {
    if (metodo != "PUT") return metodo_no_permitido("PUT", "Esta ruta solo admite PUT");
    if (!entorno.reloj_s) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return cambiar_clave(peticion, entorno);
  }
  if (ruta == "/api/prueba") {
    if (metodo != "POST") return metodo_no_permitido("POST", "Esta ruta solo admite POST");
    if (entorno.prueba == nullptr || !entorno.reloj_ms || !entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return probar_salida(peticion, entorno);
  }
  if (ruta == "/api/manual") {
    if (metodo != "GET" && metodo != "PUT") {
      return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
    }
    if (entorno.manual == nullptr || !entorno.instantanea) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return respuesta_manual(*entorno.manual);
    return cambiar_manual(peticion, entorno);
  }
  if (ruta == "/api/luces") {
    if (metodo != "GET" && metodo != "PUT") {
      return metodo_no_permitido("GET, PUT", "Esta ruta solo admite GET y PUT");
    }
    if (entorno.luces_a_mano == nullptr || !entorno.instantanea || !entorno.reloj_s) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    if (metodo == "GET") return leer_luces_a_mano(entorno);
    return cambiar_luces(peticion, entorno);
  }
  if (ruta == "/api/historial") {
    if (metodo != "GET") return metodo_no_permitido("GET", "Esta ruta solo admite GET");
    if (entorno.historial == nullptr || !entorno.reloj_s) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return historial(peticion, entorno);
  }
  if (ruta == "/api/placa") {
    if (metodo != "GET") return metodo_no_permitido("GET", "Esta ruta solo admite GET");
    if (!entorno.placa) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return {200, serializar_placa(entorno.placa()), ""};
  }
  if (ruta == "/api/registro") {
    if (metodo != "GET") return metodo_no_permitido("GET", "Esta ruta solo admite GET");
    if (entorno.registro == nullptr) {
      return respuesta_error(503, "ocupado", "La estación está arrancando; reintenta en unos segundos");
    }
    return {200, serializar_registro(*entorno.registro), ""};
  }
  return respuesta_error(404, "no_encontrado", "Esa ruta no existe");
}

}  // namespace setops
