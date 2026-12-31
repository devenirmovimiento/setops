#include "ajustes.h"

#include <algorithm>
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
const char* const CAMPO_AUTOAJUSTE = "atomizadores_autoajuste";
const char* const CAMPO_CORRECCION_HUMEDAD = "correccion_humedad_pct";
const char* const CAMPO_CORRECCION_TEMPERATURA = "correccion_temperatura_c";
const char* const CAMPO_CORRECCION_SUSTRATO = "correccion_sustrato_c";
const char* const CAMPO_CORRECCION_HUMEDAD_2 = "correccion_humedad_2_pct";
const char* const CAMPO_CORRECCION_TEMPERATURA_2 = "correccion_temperatura_2_c";
const char* const CAMPO_SONDA_EN = "sonda_sustrato_en";
const char* const SONDA_EN_SUSTRATO = "sustrato";
const char* const SONDA_EN_DEPOSITO = "deposito";
const char* const CAMPO_POLARIDAD = "salidas_activas_bajo";
const char* const CAMPO_RAFAGA = "atomizadores_rafaga_s";
const char* const CAMPO_REPOSO = "atomizadores_reposo_s";

bool asignar_entero(const char* campo, JsonVariantConst valor, int minimo, int maximo,
                    int& destino, std::vector<DetalleError>& errores) {
  if (!valor.is<double>() || valor.is<bool>()) {
    errores.push_back({campo, "debe ser un número entero"});
    return false;
  }
  double numero = valor.as<double>();
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
    errores.push_back({campo, "debe ser un número entero"});
    return false;
  }
  if (numero < minimo || numero > maximo) {
    errores.push_back(
        {campo, "debe estar entre " + std::to_string(minimo) + " y " + std::to_string(maximo)});
    return false;
  }
  destino = static_cast<int>(std::lround(numero));
  return true;
}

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

// El límite como texto: «10» o «2.5», sin ceros de más.
std::string texto_limite(double limite) {
  long decimas = std::lround(limite * 10.0);
  std::string texto = std::to_string(decimas / 10);
  if (decimas % 10 != 0) texto += "." + std::to_string(decimas % 10);
  return texto;
}

// Una corrección de calibración: un número con un decimal como mucho, entre -limite y
// +limite. No se redondea: lo que se guarda es exactamente lo que se pidió.
bool asignar_correccion(const char* campo, JsonVariantConst valor, double limite, double& destino,
                        std::vector<DetalleError>& errores) {
  if (!valor.is<double>() || valor.is<bool>()) {
    errores.push_back({campo, "debe ser un número"});
    return false;
  }
  double numero = valor.as<double>();
  if (!std::isfinite(numero)) {
    errores.push_back({campo, "debe ser un número"});
    return false;
  }
  if (numero < -limite || numero > limite) {
    errores.push_back(
        {campo, "debe estar entre -" + texto_limite(limite) + " y " + texto_limite(limite)});
    return false;
  }
  // ArduinoJson guarda como float los números que caben en uno («4.3» llega como
  // 4.30000019...): la tolerancia cubre ese error (hasta ~2e-6 en décimas con |x| <= 10) y
  // sigue rechazando de sobra un segundo decimal, que está a 0,1 décimas como poco.
  double decimas = numero * 10.0;
  if (std::fabs(decimas - std::round(decimas)) > 1e-3) {
    errores.push_back({campo, "debe tener un decimal como mucho"});
    return false;
  }
  // Sin ruido binario y sin un «-0» que luego saldría en el JSON.
  destino = std::round(decimas) / 10.0 + 0.0;
  if (destino == 0.0) destino = 0.0;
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
  a.atomizadores_autoajuste = true;
  a.atomizadores_rafaga_s = RAFAGA_DE_FABRICA_S;
  a.atomizadores_reposo_s = REPOSO_DE_FABRICA_S;
  a.ventilador_potencia_pct = VENTILADOR_POTENCIA_MAXIMA_PCT;
  a.correccion_humedad_pct = 0;
  a.correccion_temperatura_c = 0;
  a.correccion_sustrato_c = 0;
  a.correccion_humedad_2_pct = 0;
  a.correccion_temperatura_2_c = 0;
  a.sonda_en_deposito = false;
  a.salidas_activas_bajo = 0;
  return a;
}

bool combinar_ajustes(const Ajustes& actuales, JsonObjectConst cambios, Ajustes& resultado,
                      std::vector<DetalleError>& errores, const Consignas* dia,
                      const Consignas* noche, int pausa_tramos_s) {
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
    } else if (std::strcmp(nombre, CAMPO_AUTOAJUSTE) == 0) {
      asignar_booleano(CAMPO_AUTOAJUSTE, par.value(), candidatos.atomizadores_autoajuste,
                       errores);
    } else if (std::strcmp(nombre, CAMPO_RAFAGA) == 0) {
      asignar_entero(CAMPO_RAFAGA, par.value(), RAFAGA_MINIMA_S, RAFAGA_MAXIMA_S,
                     candidatos.atomizadores_rafaga_s, errores);
    } else if (std::strcmp(nombre, CAMPO_REPOSO) == 0) {
      asignar_entero(CAMPO_REPOSO, par.value(), REPOSO_MINIMO_S, REPOSO_MAXIMO_S,
                     candidatos.atomizadores_reposo_s, errores);
    } else if (std::strcmp(nombre, CAMPO_POTENCIA) == 0) {
      asignar_potencia(par.value(), candidatos.ventilador_potencia_pct, errores);
    } else if (std::strcmp(nombre, CAMPO_CORRECCION_HUMEDAD) == 0) {
      asignar_correccion(CAMPO_CORRECCION_HUMEDAD, par.value(), CORRECCION_HUMEDAD_MAXIMA_PCT,
                         candidatos.correccion_humedad_pct, errores);
    } else if (std::strcmp(nombre, CAMPO_CORRECCION_TEMPERATURA) == 0) {
      asignar_correccion(CAMPO_CORRECCION_TEMPERATURA, par.value(),
                         CORRECCION_TEMPERATURA_MAXIMA_C, candidatos.correccion_temperatura_c,
                         errores);
    } else if (std::strcmp(nombre, CAMPO_CORRECCION_SUSTRATO) == 0) {
      asignar_correccion(CAMPO_CORRECCION_SUSTRATO, par.value(), sustrato::CORRECCION_MAXIMA_C,
                         candidatos.correccion_sustrato_c, errores);
    } else if (std::strcmp(nombre, CAMPO_CORRECCION_HUMEDAD_2) == 0) {
      asignar_correccion(CAMPO_CORRECCION_HUMEDAD_2, par.value(), CORRECCION_HUMEDAD_MAXIMA_PCT,
                         candidatos.correccion_humedad_2_pct, errores);
    } else if (std::strcmp(nombre, CAMPO_CORRECCION_TEMPERATURA_2) == 0) {
      asignar_correccion(CAMPO_CORRECCION_TEMPERATURA_2, par.value(),
                         CORRECCION_TEMPERATURA_MAXIMA_C, candidatos.correccion_temperatura_2_c,
                         errores);
    } else if (std::strcmp(nombre, CAMPO_SONDA_EN) == 0) {
      const char* donde = par.value().as<const char*>();
      const bool deposito = donde != nullptr && std::strcmp(donde, SONDA_EN_DEPOSITO) == 0;
      if (deposito || (donde != nullptr && std::strcmp(donde, SONDA_EN_SUSTRATO) == 0)) {
        candidatos.sonda_en_deposito = deposito;
      } else {
        errores.push_back({CAMPO_SONDA_EN, "debe ser sustrato o deposito"});
      }
    } else if (std::strcmp(nombre, CAMPO_POLARIDAD) == 0) {
      if (!polaridad_desde_json(par.value(), candidatos.salidas_activas_bajo)) {
        errores.push_back({CAMPO_POLARIDAD, MOTIVO_POLARIDAD_INVALIDA});
      }
    } else {
      errores.push_back({nombre, "campo desconocido"});
    }
  }

  if (errores.size() != antes) return false;
  // El reposo, más corto que la pausa de seguridad de día y de noche (consignas.h,
  // pausa_admite_reposo()). Se mira siempre, cambie o no el reposo en este PUT.
  for (const Consignas* consignas : {dia, noche}) {
    if (consignas == nullptr) continue;
    if (candidatos.atomizadores_reposo_s >= consignas->max_pausa_s) {
      errores.push_back(
          {CAMPO_REPOSO,
           std::string("debe ser menor que tiempos_maximos.pausa_s de las consignas de ") +
               (consignas == dia ? "día" : "noche") + " (" +
               std::to_string(consignas->max_pausa_s) + ")"});
    }
  }
  if (pausa_tramos_s >= 0 && candidatos.atomizadores_reposo_s >= pausa_tramos_s) {
    errores.push_back({CAMPO_REPOSO,
                       "debe ser menor que tiempos_maximos.pausa_s de las consignas de cada tramo "
                       "del ciclo (" + std::to_string(pausa_tramos_s) + ")"});
  }
  if (errores.size() != antes) return false;
  resultado = candidatos;
  return true;
}

int reposo_maximo_s(const Consignas& dia, const Consignas& noche) {
  return std::min(dia.max_pausa_s, noche.max_pausa_s) - 1;
}

bool ajustar_reposo_a_pausas(const Consignas& dia, const Consignas& noche, Ajustes& ajustes) {
  const int maximo = reposo_maximo_s(dia, noche);
  if (ajustes.atomizadores_reposo_s <= maximo) return false;
  ajustes.atomizadores_reposo_s = std::max(REPOSO_MINIMO_S, maximo);
  return true;
}

bool ajustar_reposo_a_pausa(int pausa_minima_s, Ajustes& ajustes) {
  const int maximo = pausa_minima_s - 1;
  if (ajustes.atomizadores_reposo_s <= maximo) return false;
  ajustes.atomizadores_reposo_s = std::max(REPOSO_MINIMO_S, maximo);
  return true;
}

bool migrar_rafaga(const RafagaAntigua& dia_antigua, const Consignas& dia, const Consignas& noche,
                   Ajustes& ajustes) {
  bool cambia = false;
  if (dia_antigua.hay && dia_antigua.reposo_s > 0) {
    cambia = ajustes.atomizadores_rafaga_s != dia_antigua.rafaga_s ||
             ajustes.atomizadores_reposo_s != dia_antigua.reposo_s;
    ajustes.atomizadores_rafaga_s = dia_antigua.rafaga_s;
    ajustes.atomizadores_reposo_s = dia_antigua.reposo_s;
  }
  return ajustar_reposo_a_pausas(dia, noche, ajustes) || cambia;
}

CorreccionSht45 correccion_sht45(const Ajustes& ajustes) {
  CorreccionSht45 correccion;
  correccion.humedad_pct = ajustes.correccion_humedad_pct;
  correccion.temperatura_c = ajustes.correccion_temperatura_c;
  return correccion;
}

CorreccionSht45 correccion_clima_2(const Ajustes& ajustes) {
  CorreccionSht45 correccion;
  correccion.humedad_pct = ajustes.correccion_humedad_2_pct;
  correccion.temperatura_c = ajustes.correccion_temperatura_2_c;
  return correccion;
}

void ajustes_a_json(const Ajustes& ajustes, JsonObject destino, bool con_polaridad) {
  destino[CAMPO_CALENTADOR] = ajustes.calentador_instalado;
  destino[CAMPO_ALTITUD] = ajustes.altitud_m;
  destino[CAMPO_AUTOCALIBRACION] = ajustes.co2_autocalibracion;
  destino[CAMPO_DEPOSITO] = ajustes.deposito_sensor;
  destino[CAMPO_SUSTRATO] = ajustes.sonda_sustrato;
  destino[CAMPO_POTENCIA] = ajustes.ventilador_potencia_pct;
  destino[CAMPO_AUTOAJUSTE] = ajustes.atomizadores_autoajuste;
  destino[CAMPO_RAFAGA] = ajustes.atomizadores_rafaga_s;
  destino[CAMPO_REPOSO] = ajustes.atomizadores_reposo_s;
  destino[CAMPO_CORRECCION_HUMEDAD] = ajustes.correccion_humedad_pct;
  destino[CAMPO_CORRECCION_TEMPERATURA] = ajustes.correccion_temperatura_c;
  destino[CAMPO_CORRECCION_SUSTRATO] = ajustes.correccion_sustrato_c;
  // Sin polaridad es el texto de la NVS: ahí solo va si no es la de fábrica (ajustes.h).
  if (con_polaridad || ajustes.correccion_humedad_2_pct != 0 ||
      ajustes.correccion_temperatura_2_c != 0) {
    destino[CAMPO_CORRECCION_HUMEDAD_2] = ajustes.correccion_humedad_2_pct;
    destino[CAMPO_CORRECCION_TEMPERATURA_2] = ajustes.correccion_temperatura_2_c;
  }
  destino[CAMPO_SONDA_EN] = ajustes.sonda_en_deposito ? SONDA_EN_DEPOSITO : SONDA_EN_SUSTRATO;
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
