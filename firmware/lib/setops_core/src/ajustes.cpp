#include "ajustes.h"

#include <cmath>
#include <cstring>

namespace setops {

namespace {

const char* const CAMPO_CALENTADOR = "calentador_instalado";
const char* const CAMPO_ALTITUD = "altitud_m";
const char* const CAMPO_AUTOCALIBRACION = "co2_autocalibracion";
const char* const CAMPO_DEPOSITO = "deposito_sensor";
const char* const CAMPO_SUSTRATO = "sonda_sustrato";
const char* const CAMPO_POTENCIA = "ventilador_potencia_pct";
const char* const CAMPO_POLARIDAD = "salidas_activas_bajo";

bool asignar_booleano(const char* campo, JsonVariantConst valor, bool& destino,
                      std::vector<DetalleError>& errores) {
  // Solo true o false: ni 0/1, ni "true", ni null.
  if (!valor.is<bool>()) {
    errores.push_back({campo, "debe ser true o false"});
    return false;
  }
  destino = valor.as<bool>();
  return true;
}

bool asignar_altitud(JsonVariantConst valor, int& destino, std::vector<DetalleError>& errores) {
  if (!valor.is<double>() || valor.is<bool>()) {
    errores.push_back({CAMPO_ALTITUD, "debe ser un número entero"});
    return false;
  }
  double numero = valor.as<double>();
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
    errores.push_back({CAMPO_ALTITUD, "debe ser un número entero"});
    return false;
  }
  if (numero < ALTITUD_MINIMA_M || numero > ALTITUD_MAXIMA_M) {
    errores.push_back({CAMPO_ALTITUD, "debe estar entre " + std::to_string(ALTITUD_MINIMA_M) +
                                          " y " + std::to_string(ALTITUD_MAXIMA_M)});
    return false;
  }
  destino = static_cast<int>(std::lround(numero));
  return true;
}

bool asignar_potencia(JsonVariantConst valor, int& destino, std::vector<DetalleError>& errores) {
  if (!valor.is<double>() || valor.is<bool>()) {
    errores.push_back({CAMPO_POTENCIA, "debe ser un número entero"});
    return false;
  }
  double numero = valor.as<double>();
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
    errores.push_back({CAMPO_POTENCIA, "debe ser un número entero"});
    return false;
  }
  if (numero < VENTILADOR_POTENCIA_MINIMA_PCT || numero > VENTILADOR_POTENCIA_MAXIMA_PCT) {
    errores.push_back(
        {CAMPO_POTENCIA, "debe estar entre " + std::to_string(VENTILADOR_POTENCIA_MINIMA_PCT) +
                             " y " + std::to_string(VENTILADOR_POTENCIA_MAXIMA_PCT)});
    return false;
  }
  int entero = static_cast<int>(std::lround(numero));
  if (entero % VENTILADOR_POTENCIA_PASO_PCT != 0) {
    errores.push_back({CAMPO_POTENCIA, "debe ser múltiplo de " +
                                           std::to_string(VENTILADOR_POTENCIA_PASO_PCT)});
    return false;
  }
  destino = entero;
  return true;
}

}  // namespace

Ajustes ajustes_de_fabrica() {
  Ajustes a;
  a.calentador_instalado = true;
  a.altitud_m = 0;
  a.co2_autocalibracion = false;
  a.deposito_sensor = false;
  a.sonda_sustrato = false;
  a.ventilador_potencia_pct = VENTILADOR_POTENCIA_MAXIMA_PCT;
  a.salidas_activas_bajo = 0;
  return a;
}

bool combinar_ajustes(const Ajustes& actuales, JsonObjectConst cambios, Ajustes& resultado,
                      std::vector<DetalleError>& errores) {
  size_t antes = errores.size();
  Ajustes candidatos = actuales;

  for (JsonPairConst par : cambios) {
    const char* nombre = par.key().c_str();
    if (std::strcmp(nombre, CAMPO_CALENTADOR) == 0) {
      asignar_booleano(CAMPO_CALENTADOR, par.value(), candidatos.calentador_instalado, errores);
    } else if (std::strcmp(nombre, CAMPO_ALTITUD) == 0) {
      asignar_altitud(par.value(), candidatos.altitud_m, errores);
    } else if (std::strcmp(nombre, CAMPO_AUTOCALIBRACION) == 0) {
      asignar_booleano(CAMPO_AUTOCALIBRACION, par.value(), candidatos.co2_autocalibracion,
                       errores);
    } else if (std::strcmp(nombre, CAMPO_DEPOSITO) == 0) {
      asignar_booleano(CAMPO_DEPOSITO, par.value(), candidatos.deposito_sensor, errores);
    } else if (std::strcmp(nombre, CAMPO_SUSTRATO) == 0) {
      asignar_booleano(CAMPO_SUSTRATO, par.value(), candidatos.sonda_sustrato, errores);
    } else if (std::strcmp(nombre, CAMPO_POTENCIA) == 0) {
      asignar_potencia(par.value(), candidatos.ventilador_potencia_pct, errores);
    } else if (std::strcmp(nombre, CAMPO_POLARIDAD) == 0) {
      if (!polaridad_desde_json(par.value(), candidatos.salidas_activas_bajo)) {
        errores.push_back({CAMPO_POLARIDAD, MOTIVO_POLARIDAD_INVALIDA});
      }
    } else {
      errores.push_back({nombre, "campo desconocido"});
    }
  }

  if (errores.size() != antes) return false;
  resultado = candidatos;
  return true;
}

void ajustes_a_json(const Ajustes& ajustes, JsonObject destino, bool con_polaridad) {
  destino[CAMPO_CALENTADOR] = ajustes.calentador_instalado;
  destino[CAMPO_ALTITUD] = ajustes.altitud_m;
  destino[CAMPO_AUTOCALIBRACION] = ajustes.co2_autocalibracion;
  destino[CAMPO_DEPOSITO] = ajustes.deposito_sensor;
  destino[CAMPO_SUSTRATO] = ajustes.sonda_sustrato;
  destino[CAMPO_POTENCIA] = ajustes.ventilador_potencia_pct;
  if (con_polaridad) {
    polaridad_a_json(ajustes.salidas_activas_bajo, destino[CAMPO_POLARIDAD].to<JsonArray>());
  }
}

std::string serializar_ajustes(const Ajustes& ajustes, bool con_polaridad) {
  JsonDocument documento;
  ajustes_a_json(ajustes, documento.to<JsonObject>(), con_polaridad);
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool ajustes_desde_texto(const std::string& texto, const Ajustes& base, Ajustes& resultado) {
  JsonDocument documento;
  if (deserializeJson(documento, texto) != DeserializationError::Ok) return false;
  if (!documento.is<JsonObjectConst>()) return false;
  std::vector<DetalleError> errores;
  Ajustes leidos;
  if (!combinar_ajustes(base, documento.as<JsonObjectConst>(), leidos, errores)) return false;
  resultado = leidos;
  return true;
}

}  // namespace setops
