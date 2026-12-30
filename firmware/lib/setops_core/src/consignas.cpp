#include "consignas.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

#include "co2.h"

namespace setops {

namespace {

// Descripción de un campo: dónde vive, su rango y su paso (tabla de docs/api.md).
struct Campo {
  const char* grupo;
  const char* nombre;
  double Consignas::* decimal;  // nullptr si el campo es entero
  int Consignas::* entero;
  double minimo;
  double maximo;
  double paso;
  // Puede no estar: null en el JSON y 0 en la estructura.
  bool opcional = false;
};

const Campo CAMPOS[] = {
    {"humedad", "objetivo_pct", &Consignas::humedad_objetivo_pct, nullptr,
     HUMEDAD_OBJETIVO_MINIMA_PCT, HUMEDAD_OBJETIVO_MAXIMA_PCT, 0.5},
    {"humedad", "banda_pct", &Consignas::humedad_banda_pct, nullptr, 1, 10, 0.5},
    {"humedad", "maxima_pct", &Consignas::humedad_maxima_pct, nullptr, 35, 99, 0.5, true},
    {"humedad", "vpd_objetivo_kpa", &Consignas::humedad_vpd_objetivo_kpa, nullptr,
     VPD_OBJETIVO_MINIMO_KPA, VPD_OBJETIVO_MAXIMO_KPA, 0.05, true},
    {"co2", "maximo_ppm", nullptr, &Consignas::co2_maximo_ppm, 400, 5000, 1},
    {"co2", "minimo_ppm", nullptr, &Consignas::co2_minimo_ppm, CO2_MINIMO_MENOR_PPM,
     CO2_MINIMO_MAYOR_PPM, 1, true},
    {"temperatura", "objetivo_c", &Consignas::temperatura_objetivo_c, nullptr, 5, 30, 0.1},
    {"temperatura", "banda_c", &Consignas::temperatura_banda_c, nullptr, 0.5, 5, 0.1},
    {"temperatura", "maxima_c", &Consignas::temperatura_maxima_c, nullptr, 8, 40, 0.1, true},
    {"renovacion", "periodo_s", nullptr, &Consignas::renovacion_periodo_s, 60, 86400, 1},
    {"renovacion", "duracion_s", nullptr, &Consignas::renovacion_duracion_s, 10, 600, 1},
    {"tiempos_maximos", "atomizadores_s", nullptr, &Consignas::max_atomizadores_s, 10, 600, 1},
    {"tiempos_maximos", "ventilador_s", nullptr, &Consignas::max_ventilador_s, 30, 3600, 1},
    {"tiempos_maximos", "calentador_s", nullptr, &Consignas::max_calentador_s, 60, 1800, 1},
    {"tiempos_maximos", "pausa_s", nullptr, &Consignas::max_pausa_s, 30, 1800, 1},
};

// `regular` de cada lazo: el grupo que se puede apagar.
struct Lazo {
  const char* grupo;
  bool Consignas::* regula;
};

const Lazo LAZOS[] = {
    {"humedad", &Consignas::regula_humedad},
    {"co2", &Consignas::regula_co2},
    {"temperatura", &Consignas::regula_temperatura},
    {"renovacion", &Consignas::regula_renovacion},
};
const char* const REGULAR = "regular";

// `humedad.modo`: cómo se dice la humedad objetivo (vpd.h).
const char* const GRUPO_HUMEDAD = "humedad";
const char* const MODO = "modo";
const char* const MODO_HUMEDAD = "humedad";
const char* const MODO_VPD = "vpd";
const char* const SECCION_VPD = "vpd";

bool es_de_vpd(const Campo& campo) {
  return campo.decimal == &Consignas::humedad_vpd_objetivo_kpa;
}

const Lazo* buscar_lazo(const char* grupo) {
  for (const Lazo& lazo : LAZOS) {
    if (std::strcmp(lazo.grupo, grupo) == 0) return &lazo;
  }
  return nullptr;
}

// Orden de los grupos en el JSON de salida.
const char* const GRUPOS[] = {"humedad", "co2", "temperatura", "renovacion",
                              "tiempos_maximos"};

const double EPSILON = 1e-6;

std::string ruta_de(const Campo& campo) {
  return std::string(campo.grupo) + "." + campo.nombre;
}

double valor_de(const Consignas& c, const Campo& campo) {
  return campo.decimal ? c.*(campo.decimal) : static_cast<double>(c.*(campo.entero));
}

bool existe_grupo(const char* grupo) {
  for (const char* g : GRUPOS) {
    if (std::strcmp(g, grupo) == 0) return true;
  }
  return false;
}

const Campo* buscar_campo(const char* grupo, const char* nombre) {
  for (const Campo& campo : CAMPOS) {
    if (std::strcmp(campo.grupo, grupo) == 0 && std::strcmp(campo.nombre, nombre) == 0) {
      return &campo;
    }
  }
  return nullptr;
}

// Redondea al paso del campo y limpia el ruido binario (un decimal como mucho; dos si el paso
// es más fino que una décima).
double redondear_al_paso(double valor, double paso) {
  double redondeado = std::round(valor / paso) * paso;
  double escala = paso < 0.1 - EPSILON ? 100.0 : 10.0;
  return std::round(redondeado * escala) / escala;
}

bool en_rango(const Campo& campo, double valor) {
  if (campo.opcional && valor == 0) return true;
  return valor >= campo.minimo - EPSILON && valor <= campo.maximo + EPSILON;
}

std::string motivo_rango(const Campo& campo) {
  return "debe estar entre " + formatear_numero(campo.minimo) + " y " +
         formatear_numero(campo.maximo);
}

// Valida y asigna un valor JSON a su campo. Devuelve false si añadió un error.
bool asignar(const Campo& campo, JsonVariantConst valor, Consignas& destino,
             std::vector<DetalleError>& errores) {
  if (campo.opcional && valor.isNull()) {
    if (campo.decimal) {
      destino.*(campo.decimal) = 0;
    } else {
      destino.*(campo.entero) = 0;
    }
    return true;
  }
  // Solo números: ni cadenas ("92"), ni booleanos, ni null.
  if (!valor.is<double>() || valor.is<bool>()) {
    errores.push_back({ruta_de(campo), campo.decimal ? "debe ser un número"
                                                    : "debe ser un número entero"});
    return false;
  }
  double numero = valor.as<double>();
  if (!std::isfinite(numero)) {
    errores.push_back({ruta_de(campo), "debe ser un número"});
    return false;
  }
  if (campo.decimal) {
    numero = redondear_al_paso(numero, campo.paso);
  } else if (std::fabs(numero - std::round(numero)) > EPSILON) {
    errores.push_back({ruta_de(campo), "debe ser un número entero"});
    return false;
  }
  if (!en_rango(campo, numero) || (campo.opcional && numero == 0)) {
    errores.push_back({ruta_de(campo), motivo_rango(campo)});
    return false;
  }
  if (campo.decimal) {
    destino.*(campo.decimal) = numero;
  } else {
    destino.*(campo.entero) = static_cast<int>(std::lround(numero));
  }
  return true;
}

bool grupo_con_error(const std::vector<DetalleError>& errores, const char* grupo) {
  std::string prefijo = std::string(grupo) + ".";
  for (const DetalleError& e : errores) {
    if (e.campo == grupo || e.campo.compare(0, prefijo.size(), prefijo) == 0) return true;
  }
  return false;
}

// Reglas entre campos. Solo se miran en los grupos cuyos campos ya valen por separado,
// para no repetir el mismo problema con dos mensajes.
void validar_reglas(const Consignas& c, std::vector<DetalleError>& errores, int reposo_caja_s) {
  bool humedad_mal = grupo_con_error(errores, "humedad");
  bool temperatura_mal = grupo_con_error(errores, "temperatura");
  bool renovacion_mal = grupo_con_error(errores, "renovacion");
  bool tiempos_mal = grupo_con_error(errores, "tiempos_maximos");

  if (!humedad_mal) {
    double alto = c.humedad_objetivo_pct + c.humedad_banda_pct;
    double bajo = c.humedad_objetivo_pct - c.humedad_banda_pct;
    if (alto > HUMEDAD_TECHO_BANDA_PCT + EPSILON) {
      errores.push_back({"humedad", "objetivo_pct + banda_pct debe ser como mucho 99 (es " +
                                        formatear_numero(alto) + ")"});
    }
    if (bajo < HUMEDAD_SUELO_BANDA_PCT - EPSILON) {
      errores.push_back({"humedad", "objetivo_pct − banda_pct debe ser como mínimo 20 (es " +
                                        formatear_numero(bajo) + ")"});
    }
    double minima = alto + HOLGURA_MAXIMO_HUMEDAD_PCT;
    if (c.regula_humedad && c.hay_humedad_maxima() && c.humedad_maxima_pct < minima - EPSILON) {
      errores.push_back({"humedad.maxima_pct",
                         "debe ser como mínimo objetivo_pct + banda_pct + 2 (" +
                             formatear_numero(minima) + ")"});
    }
    if (c.humedad_por_vpd && c.humedad_vpd_objetivo_kpa <= 0) {
      errores.push_back({"humedad.vpd_objetivo_kpa", "hace falta con modo vpd"});
    }
  }
  if (!tiempos_mal && reposo_caja_s >= 0) {
    pausa_admite_reposo(c, reposo_caja_s, "tiempos_maximos.pausa_s", errores);
  }
  if (!temperatura_mal) {
    double alto = c.temperatura_objetivo_c + c.temperatura_banda_c;
    if (alto > 32 + EPSILON) {
      errores.push_back({"temperatura", "objetivo_c + banda_c debe ser como mucho 32 (es " +
                                            formatear_numero(alto) + ")"});
    }
    double minima = alto + HOLGURA_MAXIMO_TEMPERATURA_C;
    if (c.regula_temperatura && c.hay_temperatura_maxima() &&
        c.temperatura_maxima_c < minima - EPSILON) {
      errores.push_back({"temperatura.maxima_c",
                         "debe ser como mínimo objetivo_c + banda_c + 1 (" +
                             formatear_numero(minima) + ")"});
    }
  }
  if (!grupo_con_error(errores, "co2") && c.co2_minimo_ppm > 0 &&
      c.co2_minimo_ppm + CO2_MARGEN_PPM > c.co2_maximo_ppm) {
    errores.push_back({"co2.minimo_ppm", "debe quedar al menos " + std::to_string(CO2_MARGEN_PPM) +
                                             " ppm por debajo de maximo_ppm (" +
                                             std::to_string(c.co2_maximo_ppm) + ")"});
  }
  if (!renovacion_mal) {
    if (c.renovacion_duracion_s >= c.renovacion_periodo_s) {
      errores.push_back({"renovacion", "duracion_s debe ser menor que periodo_s (" +
                                           std::to_string(c.renovacion_periodo_s) + ")"});
    }
    if (!tiempos_mal && c.renovacion_duracion_s > c.max_ventilador_s) {
      errores.push_back({"renovacion.duracion_s",
                         "debe ser como mucho tiempos_maximos.ventilador_s (" +
                             std::to_string(c.max_ventilador_s) + ")"});
    }
  }
}

}  // namespace

double humedad_de_vuelta(const Consignas& c) {
  double vuelta = c.humedad_maxima_pct - c.humedad_banda_pct;
  return c.regula_humedad ? std::max(vuelta, c.humedad_objetivo_pct) : vuelta;
}

double temperatura_de_vuelta(const Consignas& c) {
  double vuelta = c.temperatura_maxima_c - c.temperatura_banda_c;
  return c.regula_temperatura ? std::max(vuelta, c.temperatura_objetivo_c) : vuelta;
}

std::string formatear_numero(double valor) {
  char texto[32];
  std::snprintf(texto, sizeof(texto), "%.1f", valor);
  std::string resultado(texto);
  if (resultado.size() > 2 && resultado.compare(resultado.size() - 2, 2, ".0") == 0) {
    resultado.erase(resultado.size() - 2);
  }
  return resultado;
}

Consignas consignas_de_fabrica() {
  Consignas c;
  c.humedad_objetivo_pct = 90;
  c.humedad_banda_pct = 5;
  c.co2_maximo_ppm = 800;
  c.temperatura_objetivo_c = 21;
  c.temperatura_banda_c = 1.5;
  c.renovacion_periodo_s = 900;
  c.renovacion_duracion_s = 60;
  c.max_atomizadores_s = 120;
  c.max_ventilador_s = 900;
  c.max_calentador_s = 600;
  c.max_pausa_s = 300;
  return c;
}

bool validar_consignas(const Consignas& consignas, std::vector<DetalleError>& errores) {
  size_t antes = errores.size();
  for (const Campo& campo : CAMPOS) {
    if (!en_rango(campo, valor_de(consignas, campo))) {
      errores.push_back({ruta_de(campo), motivo_rango(campo)});
    }
  }
  validar_reglas(consignas, errores, -1);
  return errores.size() == antes;
}

bool pausa_admite_reposo(const Consignas& consignas, int reposo_caja_s, const std::string& campo,
                         std::vector<DetalleError>& errores) {
  if (reposo_caja_s < consignas.max_pausa_s) return true;
  errores.push_back({campo, "debe ser mayor que el reposo de la niebla de la caja "
                            "(atomizadores_reposo_s en /api/ajustes: " +
                                std::to_string(reposo_caja_s) + ")"});
  return false;
}

bool combinar_consignas(const Consignas& actuales, JsonObjectConst cambios,
                        Consignas& resultado, std::vector<DetalleError>& errores,
                        int reposo_caja_s) {
  size_t antes = errores.size();
  Consignas candidatas = actuales;

  for (JsonPairConst par_grupo : cambios) {
    const char* grupo = par_grupo.key().c_str();
    if (!existe_grupo(grupo)) {
      errores.push_back({grupo, "campo desconocido"});
      continue;
    }
    if (!par_grupo.value().is<JsonObjectConst>()) {
      errores.push_back({grupo, "debe ser un objeto"});
      continue;
    }
    const Lazo* lazo = buscar_lazo(grupo);
    for (JsonPairConst par_campo : par_grupo.value().as<JsonObjectConst>()) {
      if (lazo != nullptr && std::strcmp(par_campo.key().c_str(), REGULAR) == 0) {
        if (par_campo.value().is<bool>()) {
          candidatas.*(lazo->regula) = par_campo.value().as<bool>();
        } else {
          errores.push_back({std::string(grupo) + "." + REGULAR, "debe ser true o false"});
        }
        continue;
      }
      if (std::strcmp(grupo, GRUPO_HUMEDAD) == 0 &&
          std::strcmp(par_campo.key().c_str(), MODO) == 0) {
        const char* modo = par_campo.value().is<const char*>()
                               ? par_campo.value().as<const char*>()
                               : nullptr;
        if (modo != nullptr && std::strcmp(modo, MODO_VPD) == 0) {
          candidatas.humedad_por_vpd = true;
        } else if (modo != nullptr && std::strcmp(modo, MODO_HUMEDAD) == 0) {
          candidatas.humedad_por_vpd = false;
        } else {
          errores.push_back({"humedad.modo", "debe ser \"humedad\" o \"vpd\""});
        }
        continue;
      }
      const Campo* campo = buscar_campo(grupo, par_campo.key().c_str());
      if (campo == nullptr) {
        errores.push_back({std::string(grupo) + "." + par_campo.key().c_str(),
                           "campo desconocido"});
        continue;
      }
      asignar(*campo, par_campo.value(), candidatas, errores);
    }
  }

  validar_reglas(candidatas, errores, reposo_caja_s);
  if (errores.size() != antes) return false;
  resultado = candidatas;
  return true;
}

void consignas_a_json(const Consignas& consignas, JsonObject destino) {
  for (const char* grupo : GRUPOS) {
    JsonObject objeto = destino[grupo].to<JsonObject>();
    for (const Campo& campo : CAMPOS) {
      if (std::strcmp(campo.grupo, grupo) != 0) continue;
      if (campo.opcional && valor_de(consignas, campo) == 0) {
        objeto[campo.nombre] = nullptr;
      } else if (campo.decimal) {
        objeto[campo.nombre] = consignas.*(campo.decimal);
      } else {
        objeto[campo.nombre] = consignas.*(campo.entero);
      }
    }
    if (std::strcmp(grupo, GRUPO_HUMEDAD) == 0) {
      objeto[MODO] = consignas.humedad_por_vpd ? MODO_VPD : MODO_HUMEDAD;
    }
    const Lazo* lazo = buscar_lazo(grupo);
    if (lazo != nullptr) objeto[REGULAR] = consignas.*(lazo->regula);
  }
}

std::string serializar_consignas(const Consignas& consignas) {
  JsonDocument documento;
  consignas_a_json(consignas, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool mismas_consignas(const Consignas& a, const Consignas& b) {
  for (const Campo& campo : CAMPOS) {
    if (std::fabs(valor_de(a, campo) - valor_de(b, campo)) > EPSILON) return false;
  }
  for (const Lazo& lazo : LAZOS) {
    if (a.*(lazo.regula) != b.*(lazo.regula)) return false;
  }
  if (a.humedad_por_vpd != b.humedad_por_vpd) return false;
  return true;
}

Consignas consignas_para_anterior(const Consignas& consignas) {
  // Los rangos del 0.31.0, que ya no cambian: son los del firmware al que se vuelve.
  Consignas c = consignas;
  if (!c.regula_humedad) {
    c.humedad_objetivo_pct = 60;
    c.humedad_banda_pct = 10;
  } else {
    if (c.humedad_objetivo_pct < 60) c.humedad_objetivo_pct = 60;
    // Con objetivo >= 60 y banda <= 10, objetivo - banda >= 50 se cumple siempre.
  }
  if (!c.regula_temperatura) {
    c.temperatura_objetivo_c = 10;
    c.temperatura_banda_c = 5;
  } else if (c.temperatura_objetivo_c < 10) {
    c.temperatura_objetivo_c = 10;
  }
  if (!c.regula_co2) c.co2_maximo_ppm = 5000;
  if (!c.regula_renovacion) {
    c.renovacion_periodo_s = 7200;
    c.renovacion_duracion_s = 10;
  } else if (c.renovacion_periodo_s > 7200) {
    c.renovacion_periodo_s = 7200;
  }
  c.humedad_maxima_pct = c.temperatura_maxima_c = 0;
  c.co2_minimo_ppm = 0;
  // Sin modo `vpd`: regula con `humedad.objetivo_pct`, que se guarda y se valida siempre.
  c.humedad_por_vpd = false;
  c.humedad_vpd_objetivo_kpa = 0;
  c.regula_humedad = c.regula_co2 = c.regula_temperatura = c.regula_renovacion = true;
  return c;
}

std::string serializar_para_anterior(const Consignas& consignas) {
  JsonDocument documento;
  JsonObject raiz = documento.to<JsonObject>();
  consignas_a_json(consignas_para_anterior(consignas), raiz);
  quitar_nuevos(raiz);
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

static void quitar_opcionales(JsonObject consignas) {
  for (const Campo& campo : CAMPOS) {
    JsonObject grupo = consignas[campo.grupo];
    if (campo.opcional && !grupo.isNull()) grupo.remove(campo.nombre);
  }
  JsonObject humedad = consignas[GRUPO_HUMEDAD];
  if (!humedad.isNull()) humedad.remove(MODO);
}

void quitar_nuevos(JsonObject consignas) {
  quitar_opcionales(consignas);
  for (const Lazo& lazo : LAZOS) {
    JsonObject grupo = consignas[lazo.grupo];
    if (!grupo.isNull()) grupo.remove(REGULAR);
  }
}

namespace {

// FNV-1a de 32 bits de las consignas tal como las guarda la clave de siempre.
uint32_t huella(const Consignas& consignas) {
  uint32_t h = 2166136261u;
  for (char letra : serializar_para_anterior(consignas)) {
    h ^= static_cast<uint8_t>(letra);
    h *= 16777619u;
  }
  return h;
}

}  // namespace

std::string serializar_exactas(const Consignas& consignas) {
  if (mismas_consignas(consignas, consignas_para_anterior(consignas))) return "";
  JsonDocument documento;
  documento["huella"] = huella(consignas);
  JsonObject exactas = documento["consignas"].to<JsonObject>();
  consignas_a_json(consignas, exactas);
  quitar_opcionales(exactas);
  if (consignas.hay_humedad_maxima() || consignas.hay_temperatura_maxima()) {
    JsonObject maximos = documento["maximos"].to<JsonObject>();
    for (const Campo& campo : CAMPOS) {
      if (campo.opcional && campo.decimal && !es_de_vpd(campo) &&
          valor_de(consignas, campo) > 0) {
        maximos[campo.grupo][campo.nombre] = valor_de(consignas, campo);
      }
    }
  }
  if (consignas.co2_minimo_ppm > 0) {
    documento["minimos"]["co2"]["minimo_ppm"] = consignas.co2_minimo_ppm;
  }
  if (consignas.humedad_por_vpd || consignas.humedad_vpd_objetivo_kpa > 0) {
    JsonObject humedad = documento[SECCION_VPD][GRUPO_HUMEDAD].to<JsonObject>();
    humedad[MODO] = consignas.humedad_por_vpd ? MODO_VPD : MODO_HUMEDAD;
    if (consignas.humedad_vpd_objetivo_kpa > 0) {
      humedad["vpd_objetivo_kpa"] = consignas.humedad_vpd_objetivo_kpa;
    }
  }
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool aplicar_exactas(const std::string& texto, Consignas& leidas) {
  JsonDocument documento;
  if (texto.empty() || deserializeJson(documento, texto) != DeserializationError::Ok) return false;
  if (!documento["huella"].is<uint32_t>() || !documento["consignas"].is<JsonObjectConst>()) {
    return false;
  }
  if (documento["huella"].as<uint32_t>() != huella(leidas)) return false;
  std::vector<DetalleError> errores;
  Consignas exactas;
  if (!combinar_consignas(leidas, documento["consignas"].as<JsonObjectConst>(), exactas, errores)) {
    return false;
  }
  // Unos máximos que no valen (de otro firmware) no tiran lo demás.
  JsonObjectConst maximos = documento["maximos"];
  Consignas con_maximos;
  if (!maximos.isNull() && combinar_consignas(exactas, maximos, con_maximos, errores)) {
    exactas = con_maximos;
  }
  JsonObjectConst minimos = documento["minimos"];
  Consignas con_minimos;
  if (!minimos.isNull() && combinar_consignas(exactas, minimos, con_minimos, errores)) {
    exactas = con_minimos;
  }
  JsonObjectConst vpd = documento[SECCION_VPD];
  Consignas con_vpd;
  if (!vpd.isNull() && combinar_consignas(exactas, vpd, con_vpd, errores)) {
    exactas = con_vpd;
  }
  leidas = exactas;
  return true;
}

void apartar_rafaga_antigua(JsonObject consignas, RafagaAntigua& antigua) {
  antigua = RafagaAntigua();
  JsonObject humedad = consignas["humedad"];
  if (humedad.isNull()) return;
  JsonVariant rafaga = humedad["rafaga_s"];
  JsonVariant reposo = humedad["reposo_s"];
  // Los rangos de entonces: ráfaga de 5 a 600 s y reposo de 0 a 600 s, enteros.
  auto entero = [](JsonVariant v, int minimo, int maximo, int& destino) {
    if (v.isNull() || !v.is<double>() || v.is<bool>()) return false;
    double numero = v.as<double>();
    if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > EPSILON) return false;
    if (numero < minimo || numero > maximo) return false;
    destino = static_cast<int>(std::lround(numero));
    return true;
  };
  int rafaga_s = 0;
  int reposo_s = 0;
  if (entero(rafaga, 5, 600, rafaga_s) && entero(reposo, 0, 600, reposo_s)) {
    antigua.hay = true;
    antigua.rafaga_s = rafaga_s;
    antigua.reposo_s = reposo_s;
  }
  humedad.remove("rafaga_s");
  humedad.remove("reposo_s");
}

bool consignas_desde_texto(const std::string& texto, Consignas& resultado,
                           RafagaAntigua* antigua) {
  JsonDocument documento;
  if (deserializeJson(documento, texto) != DeserializationError::Ok) return false;
  if (!documento.is<JsonObject>()) return false;
  RafagaAntigua apartada;
  apartar_rafaga_antigua(documento.as<JsonObject>(), apartada);
  std::vector<DetalleError> errores;
  Consignas leidas;
  if (!combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(), leidas,
                          errores)) {
    return false;
  }
  resultado = leidas;
  if (antigua != nullptr) *antigua = apartada;
  return true;
}

}  // namespace setops
