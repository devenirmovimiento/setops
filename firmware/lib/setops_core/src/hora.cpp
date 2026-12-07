#include "hora.h"

#include <cmath>
#include <cstring>
#include <string>

namespace setops {

void RelojPared::poner(int64_t epoch_s, int desfase_min, const CambioHora& cambio,
                       uint32_t ahora_s) {
  hay_ = true;
  epoch_base_s_ = epoch_s;
  ahora_base_s_ = ahora_s;
  desfase_min_ = desfase_min;
  cambio_ = cambio;
}

uint32_t RelojPared::edad_s(uint32_t ahora_s) const {
  // Resta sin signo, como GuardaTiempo: aguanta el desbordamiento del reloj de marcha.
  return hay_ ? ahora_s - ahora_base_s_ : 0;
}

int64_t RelojPared::epoch_s(uint32_t ahora_s) const {
  return hay_ ? epoch_base_s_ + static_cast<int64_t>(edad_s(ahora_s)) : 0;
}

int RelojPared::desfase_min(uint32_t ahora_s) const {
  if (!hay_) return 0;
  if (cambio_.hay && epoch_s(ahora_s) >= cambio_.epoch_s) return cambio_.desfase_min;
  return desfase_min_;
}

bool RelojPared::cambio_pendiente(uint32_t ahora_s, CambioHora& cambio) const {
  if (!hay_ || !cambio_.hay || epoch_s(ahora_s) >= cambio_.epoch_s) return false;
  cambio = cambio_;
  return true;
}

int RelojPared::minuto_del_dia(uint32_t ahora_s) const {
  if (!hay_) return -1;
  int64_t local = epoch_s(ahora_s) + static_cast<int64_t>(desfase_min(ahora_s)) * 60;
  int64_t segundo_del_dia = ((local % 86400) + 86400) % 86400;
  return static_cast<int>(segundo_del_dia / 60);
}

namespace {

// Un entero de JSON (ni booleano, ni decimal, ni texto) dentro de [minimo, maximo].
bool leer_entero64(JsonVariantConst valor, const std::string& campo, int64_t minimo,
                   int64_t maximo, int64_t& destino, std::vector<DetalleError>& errores) {
  double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
    errores.push_back({campo, "debe ser un número entero"});
    return false;
  }
  if (numero < static_cast<double>(minimo) || numero > static_cast<double>(maximo)) {
    errores.push_back({campo, "debe estar entre " + std::to_string(minimo) + " y " +
                                  std::to_string(maximo)});
    return false;
  }
  destino = static_cast<int64_t>(std::llround(numero));
  return true;
}

bool leer_desfase(JsonVariantConst valor, const std::string& campo, int& destino,
                  std::vector<DetalleError>& errores) {
  int64_t leido = 0;
  if (!leer_entero64(valor, campo, DESFASE_MINIMO_MIN, DESFASE_MAXIMO_MIN, leido, errores)) {
    return false;
  }
  destino = static_cast<int>(leido);
  return true;
}

}  // namespace

bool leer_hora(JsonObjectConst cuerpo, int64_t& epoch_s, int& desfase_min, CambioHora& cambio,
               std::vector<DetalleError>& errores) {
  size_t antes = errores.size();
  bool hay_epoch = false;
  bool hay_desfase = false;
  bool epoch_leido = false;
  JsonVariantConst valor_cambio;
  bool hay_cambio = false;
  cambio = CambioHora();
  for (JsonPairConst par : cuerpo) {
    const char* campo = par.key().c_str();
    if (std::strcmp(campo, "epoch_s") == 0) {
      hay_epoch = true;
      epoch_leido = leer_entero64(par.value(), campo, HORA_EPOCH_MINIMO_S, HORA_EPOCH_MAXIMO_S,
                                  epoch_s, errores);
    } else if (std::strcmp(campo, "desfase_min") == 0) {
      hay_desfase = true;
      leer_desfase(par.value(), campo, desfase_min, errores);
    } else if (std::strcmp(campo, "cambio") == 0) {
      hay_cambio = true;
      valor_cambio = par.value();
    } else {
      errores.push_back({campo, "campo desconocido"});
    }
  }
  if (!hay_epoch) errores.push_back({"epoch_s", "falta"});
  if (!hay_desfase) errores.push_back({"desfase_min", "falta"});
  if (hay_cambio && !valor_cambio.isNull()) {
    if (!valor_cambio.is<JsonObjectConst>()) {
      errores.push_back({"cambio", "debe ser un objeto con epoch_s y desfase_min, o null"});
    } else {
      bool cambio_epoch = false;
      bool cambio_desfase = false;
      int64_t epoch_cambio = 0;
      for (JsonPairConst par : valor_cambio.as<JsonObjectConst>()) {
        std::string campo = std::string("cambio.") + par.key().c_str();
        if (std::strcmp(par.key().c_str(), "epoch_s") == 0) {
          cambio_epoch = true;
          leer_entero64(par.value(), campo, HORA_EPOCH_MINIMO_S, HORA_EPOCH_MAXIMO_S,
                        epoch_cambio, errores);
        } else if (std::strcmp(par.key().c_str(), "desfase_min") == 0) {
          cambio_desfase = true;
          leer_desfase(par.value(), campo, cambio.desfase_min, errores);
        } else {
          errores.push_back({campo, "campo desconocido"});
        }
      }
      if (!cambio_epoch) errores.push_back({"cambio.epoch_s", "falta"});
      if (!cambio_desfase) errores.push_back({"cambio.desfase_min", "falta"});
      // Solo si todo lo demás vale: comparar con un epoch mal leído no dice nada.
      if (epoch_leido && errores.size() == antes) {
        if (epoch_cambio <= epoch_s) {
          errores.push_back({"cambio.epoch_s", "debe ser posterior a epoch_s"});
        } else if (epoch_cambio - epoch_s > CAMBIO_HORA_MAXIMO_S) {
          errores.push_back({"cambio.epoch_s", "debe estar a menos de 400 días de epoch_s"});
        }
      }
      cambio.hay = true;
      cambio.epoch_s = epoch_cambio;
    }
  }
  if (errores.size() != antes) {
    cambio = CambioHora();
    return false;
  }
  return true;
}

void hora_a_json(const RelojPared& reloj, uint32_t ahora_s, JsonObject destino) {
  bool valida = reloj.valida();
  destino["valida"] = valida;
  if (!valida) {
    destino["epoch_s"] = nullptr;
    destino["desfase_min"] = nullptr;
    destino["minuto_del_dia"] = nullptr;
    destino["edad_s"] = nullptr;
    destino["cambio"] = nullptr;
    return;
  }
  destino["epoch_s"] = reloj.epoch_s(ahora_s);
  destino["desfase_min"] = reloj.desfase_min(ahora_s);
  destino["minuto_del_dia"] = reloj.minuto_del_dia(ahora_s);
  destino["edad_s"] = reloj.edad_s(ahora_s);
  CambioHora cambio;
  if (reloj.cambio_pendiente(ahora_s, cambio)) {
    JsonObject objeto = destino["cambio"].to<JsonObject>();
    objeto["epoch_s"] = cambio.epoch_s;
    objeto["desfase_min"] = cambio.desfase_min;
  } else {
    destino["cambio"] = nullptr;
  }
}

}  // namespace setops
