#include "ota.h"

#include <ArduinoJson.h>

#include <cctype>
#include <utility>

namespace setops {

namespace {

std::string minusculas(const std::string& texto) {
  std::string resultado;
  for (char c : texto) {
    resultado += static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  }
  return resultado;
}

// Tipo MIME sin parámetros ni espacios, en minúsculas.
std::string tipo_limpio(const std::string& tipo_contenido) {
  std::string tipo = tipo_contenido.substr(0, tipo_contenido.find(';'));
  std::string limpio;
  for (char c : minusculas(tipo)) {
    if (c != ' ' && c != '\t') limpio += c;
  }
  return limpio;
}

Respuesta cabecera_invalida(const char* cabecera, const char* motivo) {
  return respuesta_error(400, "cabecera_invalida",
                         "Falta una cabecera o no vale; no se ha escrito nada",
                         {{cabecera, motivo}});
}

}  // namespace

bool clave_ota_valida(const std::string& clave) {
  if (clave.size() < CLAVE_OTA_MINIMA || clave.size() > CLAVE_OTA_MAXIMA) return false;
  for (char c : clave) {
    if (c <= ' ' || c > '~') return false;
  }
  return true;
}

std::string clave_ota_vigente(const std::string& guardada, const std::string& fija, bool quitada) {
  if (clave_ota_valida(guardada)) return guardada;
  if (!quitada && clave_ota_valida(fija)) return fija;
  return "";
}

bool toca_guardar_clave_fija(const std::string& guardada, const std::string& fija, bool quitada) {
  return !clave_ota_valida(guardada) && !quitada && clave_ota_valida(fija);
}

bool iguales_tiempo_constante(const std::string& a, const std::string& b) {
  // Se recorre siempre la longitud de `b` (lo que envía el cliente): el tiempo no
  // depende de dónde está la primera diferencia.
  volatile unsigned char diferencia = a.size() == b.size() ? 0 : 1;
  for (size_t i = 0; i < b.size(); i++) {
    unsigned char de_a = a.empty() ? 0 : static_cast<unsigned char>(a[i % a.size()]);
    diferencia = diferencia | (de_a ^ static_cast<unsigned char>(b[i]));
  }
  return diferencia == 0;
}

bool token_bearer(const std::string& cabecera, std::string& token) {
  const std::string esquema = "bearer";
  if (cabecera.size() <= esquema.size()) return false;
  if (minusculas(cabecera.substr(0, esquema.size())) != esquema) return false;
  size_t inicio = esquema.size();
  if (cabecera[inicio] != ' ') return false;
  while (inicio < cabecera.size() && cabecera[inicio] == ' ') inicio++;
  size_t fin = cabecera.size();
  while (fin > inicio && (cabecera[fin - 1] == ' ' || cabecera[fin - 1] == '\t')) fin--;
  if (fin == inicio) return false;
  token = cabecera.substr(inicio, fin - inicio);
  return true;
}

bool md5_valido(const std::string& md5) {
  if (md5.size() != 32) return false;
  for (char c : md5) {
    if (!std::isxdigit(static_cast<unsigned char>(c))) return false;
  }
  return true;
}

ActualizacionOta::ActualizacionOta(EscritorOta& escritor, std::string clave,
                                   std::function<void()> apagar_actuadores,
                                   std::function<void()> alimentar_perro)
    : escritor_(escritor),
      clave_(std::move(clave)),
      apagar_actuadores_(std::move(apagar_actuadores)),
      alimentar_perro_(std::move(alimentar_perro)) {}

bool ActualizacionOta::empezar(const CabecerasOta& cabeceras, uint32_t ahora_ms) {
  // Una subida anterior que se quedó a medias (no debería: el servidor avisa del
  // corte) no puede dejar la escritura abierta.
  if (en_curso()) cortar();
  if (fase_ == Fase::Completa) {
    respuesta_ = respuesta_error(503, "ocupado",
                                 "La estación se está reiniciando con el firmware nuevo");
    return false;
  }
  fase_ = Fase::Reposo;
  recibidos_ = 0;
  esperados_ = 0;

  if (cabeceras.metodo != "POST") {
    respuesta_ = respuesta_error(405, "metodo_no_permitido", "Esta ruta solo admite POST");
    respuesta_.allow = "POST";
    return false;
  }
  if (!habilitado()) {
    respuesta_ = respuesta_error(
        403, "ota_desactivado",
        "La actualización por WiFi está desactivada: esta estación no tiene contraseña "
        "de actualización. Se fija en el portal de configuración");
    return false;
  }
  std::string token;
  bool hay_token = cabeceras.tiene_autorizacion && token_bearer(cabeceras.autorizacion, token);
  // Se compara aunque no haya token, para que los dos rechazos tarden lo mismo.
  bool coincide = iguales_tiempo_constante(clave_, token);
  if (!hay_token || !coincide) {
    respuesta_ = respuesta_error(401, "no_autorizado",
                                 "Falta la contraseña de actualización o no es correcta");
    respuesta_.autenticar = "Bearer";
    return false;
  }
  if (tipo_limpio(cabeceras.tipo_contenido) != TIPO_BINARIO) {
    respuesta_ = respuesta_error(
        415, "tipo_no_soportado",
        "El firmware se envía tal cual, con Content-Type: application/octet-stream");
    return false;
  }
  if (cabeceras.longitud <= 0) {
    respuesta_ = cabecera_invalida("Content-Length", "debe llevar el tamaño del firmware en bytes");
    return false;
  }
  if (!md5_valido(cabeceras.md5)) {
    respuesta_ = cabecera_invalida("X-MD5", "debe llevar el MD5 del firmware (32 dígitos hexadecimales)");
    return false;
  }
  size_t capacidad = escritor_.capacidad();
  if (capacidad == 0) {
    respuesta_ = respuesta_error(500, "error_interno",
                                 "Esta placa no tiene partición libre para actualizar");
    return false;
  }
  if (static_cast<unsigned long long>(cabeceras.longitud) > capacidad) {
    respuesta_ = respuesta_error(
        413, "cuerpo_demasiado_grande",
        "El firmware no cabe en la partición libre (" + std::to_string(capacidad) + " bytes)");
    return false;
  }
  if (escritor_.pendiente_de_confirmar()) {
    respuesta_ = respuesta_error(
        503, "ocupado",
        "El firmware en marcha se acaba de actualizar y aún no está confirmado; reintenta "
        "en un minuto");
    return false;
  }

  // A partir de aquí el bucle principal queda parado hasta que acabe la subida: nada
  // que caliente o moje puede quedarse encendido mientras tanto.
  if (apagar_actuadores_) apagar_actuadores_();
  if (alimentar_perro_) alimentar_perro_();
  md5_ = minusculas(cabeceras.md5);
  std::string error;
  if (!escritor_.iniciar(static_cast<size_t>(cabeceras.longitud), md5_, error)) {
    escritor_.abortar();
    respuesta_ = respuesta_error(500, "error_interno",
                                 "No se pudo empezar la actualización: " + error);
    return false;
  }
  esperados_ = static_cast<size_t>(cabeceras.longitud);
  desde_ms_ = ahora_ms;
  fase_ = Fase::Recibiendo;
  respuesta_ = Respuesta();
  return true;
}

void ActualizacionOta::fallar(const Respuesta& respuesta) {
  escritor_.abortar();
  respuesta_ = respuesta;
  fase_ = Fase::Descartando;
}

bool ActualizacionOta::recibir(const uint8_t* datos, size_t cuantos, uint32_t ahora_ms) {
  if (!en_curso()) return false;
  if (alimentar_perro_) alimentar_perro_();
  if (ahora_ms - desde_ms_ > OTA_TIEMPO_MAXIMO_MS) {
    cortar();
    return false;
  }
  size_t antes = recibidos_;
  recibidos_ += cuantos;
  if (fase_ == Fase::Descartando || cuantos == 0) return true;

  if (recibidos_ > esperados_) {
    fallar(respuesta_error(400, "cabecera_invalida",
                           "Han llegado más bytes de los que decía Content-Length",
                           {{"Content-Length", "no coincide con el cuerpo"}}));
    return true;
  }
  if (antes == 0 && datos[0] != OTA_BYTE_MAGICO) {
    fallar(respuesta_error(422, "firmware_invalido",
                           "El archivo no es un firmware de ESP32; sigue en uso el anterior"));
    return true;
  }
  std::string error;
  if (!escritor_.escribir(datos, cuantos, error)) {
    fallar(respuesta_error(500, "error_interno",
                           "Fallo al escribir el firmware (" + error +
                               "); sigue en uso el anterior"));
  }
  return true;
}

void ActualizacionOta::terminar() {
  if (fase_ == Fase::Descartando) {
    // La escritura ya se abortó y respuesta_ lleva el motivo.
    fase_ = Fase::Reposo;
    return;
  }
  if (fase_ != Fase::Recibiendo) return;
  if (alimentar_perro_) alimentar_perro_();
  if (recibidos_ != esperados_) {
    escritor_.abortar();
    fase_ = Fase::Reposo;
    respuesta_ = respuesta_error(400, "cabecera_invalida",
                                 "Han llegado menos bytes de los que decía Content-Length",
                                 {{"Content-Length", "no coincide con el cuerpo"}});
    return;
  }
  std::string error;
  if (!escritor_.terminar(error)) {
    escritor_.abortar();
    fase_ = Fase::Reposo;
    respuesta_ = respuesta_error(422, "firmware_invalido",
                                 "El firmware recibido no vale (" + error +
                                     "); sigue en uso el anterior");
    return;
  }
  if (alimentar_perro_) alimentar_perro_();
  JsonDocument documento;
  documento["ok"] = true;
  documento["bytes"] = recibidos_;
  documento["md5"] = md5_;
  documento["reinicio_s"] = OTA_REINICIO_MS / 1000;
  Respuesta respuesta;
  serializeJson(documento, respuesta.cuerpo);
  respuesta_ = respuesta;
  fase_ = Fase::Completa;
}

void ActualizacionOta::cortar() {
  if (fase_ == Fase::Recibiendo) escritor_.abortar();
  if (fase_ != Fase::Completa) fase_ = Fase::Reposo;
}

bool ConfirmacionArranque::toca_confirmar(uint32_t uptime_s) {
  if (!pendiente_ || uptime_s < OTA_CONFIRMACION_S) return false;
  pendiente_ = false;
  return true;
}

}  // namespace setops
