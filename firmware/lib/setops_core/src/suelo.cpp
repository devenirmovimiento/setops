#include "suelo.h"

#include <algorithm>
#include <cmath>

namespace setops {

namespace {

constexpr const char* CAMPO_SECO = "seco_mv";
constexpr const char* CAMPO_MOJADO = "mojado_mv";

bool calibracion_valida(const CalibracionSuelo& c) {
  return c.mojado_mv >= suelo::MINIMA_MV && c.seco_mv <= suelo::MAXIMA_MV &&
         c.seco_mv - c.mojado_mv >= suelo::SEPARACION_MINIMA_MV;
}

// Un entero de JSON dentro de lo que puede medir una sonda.
bool leer_mv(JsonVariantConst valor, int& mv) {
  if (valor.is<bool>() || !valor.is<double>()) return false;
  const double numero = valor.as<double>();
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) return false;
  if (numero < suelo::MINIMA_MV || numero > suelo::MAXIMA_MV) return false;
  mv = static_cast<int>(std::lround(numero));
  return true;
}

}  // namespace

int indice_sonda_suelo(const std::string& id) {
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    if (id == IDS_SONDAS_SUELO[i]) return i;
  }
  return -1;
}

CodigoFallo filtrar_suelo(const int muestras[suelo::MUESTRAS], int& mediana_mv) {
  int orden[suelo::MUESTRAS];
  std::copy(muestras, muestras + suelo::MUESTRAS, orden);
  std::sort(orden, orden + suelo::MUESTRAS);
  mediana_mv = orden[suelo::MUESTRAS / 2];
  const int dispersion =
      orden[suelo::MUESTRAS - 1 - suelo::DESCARTADAS] - orden[suelo::DESCARTADAS];
  if (mediana_mv < suelo::MINIMA_MV || dispersion > suelo::DISPERSION_MAXIMA_MV) {
    return CodigoFallo::SinRespuesta;
  }
  if (mediana_mv > suelo::MAXIMA_MV) return CodigoFallo::FueraDeRango;
  return CodigoFallo::Ninguno;
}

double humedad_suelo(int lectura_mv, const CalibracionSuelo& calibracion) {
  const double separacion = calibracion.seco_mv - calibracion.mojado_mv;
  if (separacion <= 0) return 0;
  const double pct = (calibracion.seco_mv - lectura_mv) / separacion * 100.0;
  // El + 0.0 quita el signo de un −0.
  return std::round(std::min(100.0, std::max(0.0, pct)) * 10.0) / 10.0 + 0.0;
}

bool lectura_imposible(int lectura_mv, const CalibracionSuelo& calibracion) {
  if (!calibracion.hecha()) return false;
  const int margen =
      (calibracion.seco_mv - calibracion.mojado_mv) * suelo::MARGEN_PCT / 100;
  return lectura_mv > calibracion.seco_mv + margen || lectura_mv < calibracion.mojado_mv - margen;
}

void calibraciones_a_json(const CalibracionesSuelo& calibraciones, JsonObject destino) {
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    const CalibracionSuelo& c = calibraciones.sondas[i];
    if (!c.hecha()) {
      destino[IDS_SONDAS_SUELO[i]] = nullptr;
      continue;
    }
    JsonObject puntos = destino[IDS_SONDAS_SUELO[i]].to<JsonObject>();
    puntos[CAMPO_SECO] = c.seco_mv;
    puntos[CAMPO_MOJADO] = c.mojado_mv;
  }
}

std::string serializar_calibraciones(const CalibracionesSuelo& calibraciones) {
  JsonDocument documento;
  calibraciones_a_json(calibraciones, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool calibraciones_desde_texto(const std::string& texto, CalibracionesSuelo& resultado) {
  JsonDocument documento;
  if (deserializeJson(documento, texto) || !documento.is<JsonObjectConst>()) return false;
  CalibracionesSuelo leidas;
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    JsonVariantConst puntos = documento[IDS_SONDAS_SUELO[i]];
    CalibracionSuelo c;
    if (leer_mv(puntos[CAMPO_SECO], c.seco_mv) && leer_mv(puntos[CAMPO_MOJADO], c.mojado_mv) &&
        calibracion_valida(c)) {
      leidas.sondas[i] = c;
    }
  }
  resultado = leidas;
  return true;
}

bool combinar_calibraciones(const CalibracionesSuelo& actuales, JsonObjectConst cambios,
                            CalibracionesSuelo& resultado, std::vector<DetalleError>& errores) {
  const size_t antes = errores.size();
  CalibracionesSuelo nuevas = actuales;
  bool alguna = false;
  for (JsonPairConst par : cambios) {
    const std::string id = par.key().c_str();
    const int i = indice_sonda_suelo(id);
    if (i < 0) {
      errores.push_back({id, "sonda desconocida: suelo_1 o suelo_2"});
      continue;
    }
    alguna = true;
    if (par.value().isNull()) {
      nuevas.sondas[i] = CalibracionSuelo();
      continue;
    }
    if (!par.value().is<JsonObjectConst>()) {
      errores.push_back({id, "debe ser un objeto con seco_mv y mojado_mv, o null para borrarla"});
      continue;
    }
    CalibracionSuelo c;
    bool hay_seco = false;
    bool hay_mojado = false;
    const size_t antes_sonda = errores.size();
    for (JsonPairConst dato : par.value().as<JsonObjectConst>()) {
      const std::string nombre = dato.key().c_str();
      const std::string ruta = id + "." + nombre;
      const bool es_seco = nombre == CAMPO_SECO;
      if (!es_seco && nombre != CAMPO_MOJADO) {
        errores.push_back({ruta, "campo desconocido"});
        continue;
      }
      (es_seco ? hay_seco : hay_mojado) = true;
      if (!leer_mv(dato.value(), es_seco ? c.seco_mv : c.mojado_mv)) {
        errores.push_back({ruta, "debe ser un número entero entre " +
                                     std::to_string(suelo::MINIMA_MV) + " y " +
                                     std::to_string(suelo::MAXIMA_MV)});
      }
    }
    if (!hay_seco) errores.push_back({id + "." + CAMPO_SECO, "falta"});
    if (!hay_mojado) errores.push_back({id + "." + CAMPO_MOJADO, "falta"});
    if (errores.size() != antes_sonda) continue;
    if (!calibracion_valida(c)) {
      errores.push_back({id, "el punto seco tiene que pasar del mojado en al menos " +
                                 std::to_string(suelo::SEPARACION_MINIMA_MV) + " mV"});
      continue;
    }
    nuevas.sondas[i] = c;
  }
  if (!alguna && errores.size() == antes) {
    errores.push_back({IDS_SONDAS_SUELO[0], "falta: suelo_1 o suelo_2"});
  }
  if (errores.size() != antes) return false;
  resultado = nuevas;
  return true;
}

bool SondaSuelo::atender(bool instalada, uint32_t ahora_ms, uint32_t ahora_s) {
  if (!instalada) {
    if (instalada_) {
      const CalibracionSuelo calibracion = calibracion_;
      *this = SondaSuelo();
      calibracion_ = calibracion;
    }
    return false;
  }
  if (!instalada_) {
    // Recién arrancada la placa: ni `ok` ni fallo hasta que mida.
    instalada_ = true;
    seguimiento_ = SeguimientoSensor(ahora_s);
    medir_ya_ = true;
  }
  // Restas sin signo: aguantan el desbordamiento de millis() a los 49 días.
  if (en_rafaga_) {
    if (ahora_ms - muestra_ms_ < suelo::MUESTRA_MS) return false;
    muestra_ms_ = ahora_ms;
    return true;
  }
  if (!medir_ya_ && ahora_ms - rafaga_ms_ < suelo::PERIODO_MS) return false;
  medir_ya_ = false;
  en_rafaga_ = true;
  cuantas_ = 0;
  rafaga_ms_ = ahora_ms;
  muestra_ms_ = ahora_ms;
  return true;
}

void SondaSuelo::muestra(int mv, uint32_t ahora_s) {
  if (!en_rafaga_) return;
  muestras_[cuantas_++] = mv;
  if (cuantas_ < suelo::MUESTRAS) return;
  en_rafaga_ = false;
  CodigoFallo codigo = filtrar_suelo(muestras_, lectura_mv_);
  hay_lectura_ = true;
  if (codigo == CodigoFallo::Ninguno && lectura_imposible(lectura_mv_, calibracion_)) {
    codigo = CodigoFallo::FueraDeRango;
  }
  if (codigo != CodigoFallo::Ninguno) {
    seguimiento_.fallo(ahora_s, codigo);
    return;
  }
  valida_mv_ = lectura_mv_;
  seguimiento_.lectura_valida(ahora_s);
}

void SondaSuelo::calibrar(const CalibracionSuelo& calibracion, uint32_t ahora_s) {
  if (calibracion == calibracion_) return;
  calibracion_ = calibracion;
  if (!instalada_) return;
  seguimiento_.invalidar(ahora_s);
  en_rafaga_ = false;
  medir_ya_ = true;
}

bool SondaSuelo::lectura_mv(int& mv) const {
  if (!hay_lectura_) return false;
  mv = lectura_mv_;
  return true;
}

bool SondaSuelo::humedad_pct(uint32_t ahora_s, double& pct) const {
  if (!instalada_ || !calibracion_.hecha() || !seguimiento_.ok(ahora_s)) return false;
  pct = humedad_suelo(valida_mv_, calibracion_);
  return true;
}

}  // namespace setops
