#include "composicion.h"

#include "polaridad.h"
#include "ventilador.h"

namespace setops {

namespace {

constexpr int VERSION_NVS = 1;
constexpr const char* CAMPO_SALIDAS = "salidas";
constexpr const char* CAMPO_CONMUTADORES = "conmutadores";
constexpr const char* CAMPO_CONMUTADOR = "conmutador";
constexpr const char* CAMPO_ACTIVO_BAJO = "activo_bajo";
constexpr const char* MOTIVO_CONMUTADOR =
    "debe ser sin_declarar, mosfet, rele o ssr";

}  // namespace

const char* id_conmutador(Conmutador conmutador) {
  switch (conmutador) {
    case Conmutador::Mosfet: return ID_MOSFET;
    case Conmutador::Rele: return ID_RELE;
    case Conmutador::Ssr: return ID_SSR;
    case Conmutador::SinDeclarar:
    default: return ID_SIN_DECLARAR;
  }
}

bool conmutador_desde_id(const std::string& id, Conmutador& conmutador) {
  if (id == ID_SIN_DECLARAR) conmutador = Conmutador::SinDeclarar;
  else if (id == ID_MOSFET) conmutador = Conmutador::Mosfet;
  else if (id == ID_RELE) conmutador = Conmutador::Rele;
  else if (id == ID_SSR) conmutador = Conmutador::Ssr;
  else return false;
  return true;
}

int indice_salida(const std::string& id) {
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    if (id == IDS_SALIDAS_FIJAS[i]) return i;
  }
  return -1;
}

bool operator==(const Composicion& a, const Composicion& b) {
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    if (a.conmutador[i] != b.conmutador[i]) return false;
  }
  return true;
}

ComposicionArranque composicion_de_arranque(bool hay_guardada, const std::string& guardada,
                                            uint8_t activas_bajo, int ventilador_potencia_pct) {
  ComposicionArranque arranque;
  if (hay_guardada && composicion_desde_texto(guardada, arranque.composicion)) {
    arranque.guardar = false;
    return arranque;
  }
  Composicion deducida;
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    if (salida_activa_bajo(activas_bajo, ACTUADORES_FIJOS[i])) {
      deducida.conmutador[i] = Conmutador::Rele;
    } else if (i == INDICE_VENTILADOR && ventilador_potencia_pct < VENTILADOR_POTENCIA_MAXIMA_PCT) {
      deducida.conmutador[i] = Conmutador::Mosfet;
    } else {
      deducida.conmutador[i] = Conmutador::SinDeclarar;
    }
  }
  arranque.composicion = deducida;
  arranque.guardar = true;
  return arranque;
}

std::string serializar_composicion(const Composicion& composicion) {
  JsonDocument documento;
  documento["v"] = VERSION_NVS;
  JsonObject conmutadores = documento[CAMPO_CONMUTADORES].to<JsonObject>();
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    conmutadores[IDS_SALIDAS_FIJAS[i]] = id_conmutador(composicion.conmutador[i]);
  }
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool composicion_desde_texto(const std::string& texto, Composicion& resultado) {
  JsonDocument documento;
  if (deserializeJson(documento, texto) || !documento.is<JsonObjectConst>()) return false;
  JsonVariantConst conmutadores = documento[CAMPO_CONMUTADORES];
  if (!conmutadores.is<JsonObjectConst>()) return false;
  Composicion leida;
  for (JsonPairConst par : conmutadores.as<JsonObjectConst>()) {
    int i = indice_salida(par.key().c_str());
    // Una salida de un firmware posterior: no es de las que este conoce.
    if (i < 0) continue;
    if (!par.value().is<const char*>()) return false;
    if (!conmutador_desde_id(par.value().as<const char*>(), leida.conmutador[i])) return false;
  }
  resultado = leida;
  return true;
}

bool combinar_composicion(const Composicion& actual, uint8_t activas_bajo_actual,
                          JsonObjectConst cambios, Composicion& composicion,
                          uint8_t& activas_bajo, std::vector<DetalleError>& errores) {
  Composicion nueva = actual;
  uint8_t mascara = activas_bajo_actual;
  for (JsonPairConst par : cambios) {
    if (std::string(par.key().c_str()) != CAMPO_SALIDAS) {
      errores.push_back({par.key().c_str(), "campo desconocido"});
    }
  }
  JsonVariantConst salidas = cambios[CAMPO_SALIDAS];
  if (salidas.isNull()) {
    errores.push_back({CAMPO_SALIDAS, "falta: un objeto con las salidas que cambian"});
  } else if (!salidas.is<JsonObjectConst>()) {
    errores.push_back({CAMPO_SALIDAS, "debe ser un objeto"});
  } else {
    for (JsonPairConst par : salidas.as<JsonObjectConst>()) {
      std::string id = par.key().c_str();
      std::string campo = std::string(CAMPO_SALIDAS) + "." + id;
      int i = indice_salida(id);
      if (i < 0) {
        errores.push_back({campo, "salida desconocida"});
        continue;
      }
      if (!par.value().is<JsonObjectConst>()) {
        errores.push_back({campo, "debe ser un objeto"});
        continue;
      }
      for (JsonPairConst dato : par.value().as<JsonObjectConst>()) {
        std::string nombre = dato.key().c_str();
        std::string ruta = campo + "." + nombre;
        if (nombre == CAMPO_CONMUTADOR) {
          if (!dato.value().is<const char*>() ||
              !conmutador_desde_id(dato.value().as<const char*>(), nueva.conmutador[i])) {
            errores.push_back({ruta, MOTIVO_CONMUTADOR});
          }
        } else if (nombre == CAMPO_ACTIVO_BAJO) {
          if (!dato.value().is<bool>()) {
            errores.push_back({ruta, "debe ser true o false"});
          } else {
            uint8_t bit = bit_salida(ACTUADORES_FIJOS[i]);
            mascara = dato.value().as<bool>() ? (mascara | bit) : (mascara & ~bit);
          }
        } else {
          errores.push_back({ruta, "campo desconocido"});
        }
      }
    }
  }
  if (!errores.empty()) return false;
  composicion = nueva;
  activas_bajo = mascara;
  return true;
}

void composicion_a_json(const Composicion& composicion, uint8_t activas_bajo,
                        const SalidaComposicion* salidas, JsonObject destino) {
  JsonObject objeto = destino[CAMPO_SALIDAS].to<JsonObject>();
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    JsonObject salida = objeto[IDS_SALIDAS_FIJAS[i]].to<JsonObject>();
    bool bajo = salida_activa_bajo(activas_bajo, ACTUADORES_FIJOS[i]);
    salida[CAMPO_CONMUTADOR] = id_conmutador(composicion.conmutador[i]);
    salida[CAMPO_ACTIVO_BAJO] = bajo;
    salida["admite_pwm"] = admite_pwm(composicion.conmutador[i], bajo);
    salida["pwm"] = salidas[i].pwm;
    salida["pin"] = salidas[i].pin;
    salida["instalada"] = salidas[i].instalada;
  }
}

}  // namespace setops
