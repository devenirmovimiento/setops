#include "funciones.h"

#include <cmath>
#include <cstring>

namespace setops {

namespace {

// Un campo entero de un grupo, con su rango.
struct CampoEntero {
  const char* grupo;
  const char* nombre;
  int minimo;
  int maximo;
  int* (*puntero)(Funciones&);
};

int* encender(Funciones& f) { return &f.luz.encender_min; }
int* apagar(Funciones& f) { return &f.luz.apagar_min; }
int* periodo(Funciones& f) { return &f.recirculacion.periodo_s; }
int* duracion(Funciones& f) { return &f.recirculacion.duracion_s; }
int* max_rellenado(Funciones& f) { return &f.rellenado.max_s; }
int* pausa_rellenado(Funciones& f) { return &f.rellenado.pausa_s; }
int* dia_max(Funciones& f) { return &f.rellenado.rellenados_dia_max; }
int* dia_desde(Funciones& f) { return &f.ciclo.dia_desde_min; }
int* noche_desde(Funciones& f) { return &f.ciclo.noche_desde_min; }

const CampoEntero CAMPOS[] = {
    {"luz", "encender_min", 0, MINUTOS_DIA - 1, encender},
    {"luz", "apagar_min", 0, MINUTOS_DIA - 1, apagar},
    {"recirculacion", "periodo_s", 60, 86400, periodo},
    {"recirculacion", "duracion_s", 5, 3600, duracion},
    {"rellenado", "max_s", 5, 300, max_rellenado},
    {"rellenado", "pausa_s", 60, 86400, pausa_rellenado},
    {"rellenado", "rellenados_dia_max", 1, 48, dia_max},
    {"ciclo", "dia_desde_min", 0, MINUTOS_DIA - 1, dia_desde},
    {"ciclo", "noche_desde_min", 0, MINUTOS_DIA - 1, noche_desde},
};

const char* const GRUPOS[] = {"luz", "recirculacion", "rellenado", "ciclo"};

const char* const PREFIJO_NOCHE = "ciclo.noche";

// Pasa a `errores` los de unas consignas de noche, con su campo detrás de `ciclo.noche.`.
void errores_de_noche(const std::vector<DetalleError>& de_noche,
                      std::vector<DetalleError>& errores) {
  for (const DetalleError& e : de_noche) {
    errores.push_back({e.campo.empty() ? std::string(PREFIJO_NOCHE)
                                       : std::string(PREFIJO_NOCHE) + "." + e.campo,
                       e.motivo});
  }
}

bool mismas_consignas(const Consignas& a, const Consignas& b) {
  return a.humedad_objetivo_pct == b.humedad_objetivo_pct &&
         a.humedad_banda_pct == b.humedad_banda_pct && a.co2_maximo_ppm == b.co2_maximo_ppm &&
         a.temperatura_objetivo_c == b.temperatura_objetivo_c &&
         a.temperatura_banda_c == b.temperatura_banda_c &&
         a.renovacion_periodo_s == b.renovacion_periodo_s &&
         a.renovacion_duracion_s == b.renovacion_duracion_s &&
         a.max_atomizadores_s == b.max_atomizadores_s && a.max_ventilador_s == b.max_ventilador_s &&
         a.max_calentador_s == b.max_calentador_s && a.max_pausa_s == b.max_pausa_s;
}

bool es_grupo(const char* grupo) {
  for (const char* g : GRUPOS) {
    if (std::strcmp(g, grupo) == 0) return true;
  }
  return false;
}

const CampoEntero* buscar(const char* grupo, const char* nombre) {
  for (const CampoEntero& campo : CAMPOS) {
    if (std::strcmp(campo.grupo, grupo) == 0 && std::strcmp(campo.nombre, nombre) == 0) {
      return &campo;
    }
  }
  return nullptr;
}

std::string ruta(const char* grupo, const char* nombre) {
  return std::string(grupo) + "." + nombre;
}

// Aplica `cambios` sobre `f`. Con `estricto`, lo desconocido es un error; si no, se ignora.
void aplicar(Funciones& f, JsonObjectConst cambios, bool estricto,
             std::vector<DetalleError>& errores) {
  // Solo al leer la NVS: unas consignas de noche que no se entienden (de otro firmware) dejan
  // el ciclo como de fábrica, apagado, sin tirar los demás grupos.
  bool noche_ilegible = false;
  for (JsonPairConst grupo : cambios) {
    const char* nombre_grupo = grupo.key().c_str();
    if (!es_grupo(nombre_grupo)) {
      if (estricto) errores.push_back({nombre_grupo, "grupo desconocido"});
      continue;
    }
    if (!grupo.value().is<JsonObjectConst>()) {
      errores.push_back({nombre_grupo, "debe ser un objeto"});
      continue;
    }
    for (JsonPairConst dato : grupo.value().as<JsonObjectConst>()) {
      const char* nombre = dato.key().c_str();
      JsonVariantConst valor = dato.value();
      if (std::strcmp(nombre_grupo, "recirculacion") == 0 &&
          std::strcmp(nombre, "con_niebla") == 0) {
        if (valor.is<bool>()) {
          f.recirculacion.con_niebla = valor.as<bool>();
        } else {
          errores.push_back({ruta(nombre_grupo, nombre), "debe ser true o false"});
        }
        continue;
      }
      if (std::strcmp(nombre_grupo, "ciclo") == 0 && std::strcmp(nombre, "activo") == 0) {
        if (valor.is<bool>()) {
          f.ciclo.activo = valor.as<bool>();
        } else {
          errores.push_back({ruta(nombre_grupo, nombre), "debe ser true o false"});
        }
        continue;
      }
      if (std::strcmp(nombre_grupo, "ciclo") == 0 && std::strcmp(nombre, "noche") == 0) {
        // Parcial sobre las de noche que hay, con los rangos y las reglas de las consignas.
        std::vector<DetalleError> de_noche;
        Consignas noche;
        if (!valor.is<JsonObjectConst>()) {
          if (estricto) errores.push_back({PREFIJO_NOCHE, "debe ser un objeto"});
          else noche_ilegible = true;
        } else if (combinar_consignas(f.ciclo.noche, valor.as<JsonObjectConst>(), noche,
                                      de_noche)) {
          f.ciclo.noche = noche;
        } else if (estricto) {
          errores_de_noche(de_noche, errores);
        } else {
          noche_ilegible = true;
        }
        continue;
      }
      const CampoEntero* campo = buscar(nombre_grupo, nombre);
      if (campo == nullptr) {
        if (estricto) errores.push_back({ruta(nombre_grupo, nombre), "campo desconocido"});
        continue;
      }
      double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
      if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
        errores.push_back({ruta(nombre_grupo, nombre), "debe ser un número entero"});
      } else if (numero < campo->minimo || numero > campo->maximo) {
        errores.push_back({ruta(nombre_grupo, nombre),
                           "debe estar entre " + std::to_string(campo->minimo) + " y " +
                               std::to_string(campo->maximo)});
      } else {
        *campo->puntero(f) = static_cast<int>(std::lround(numero));
      }
    }
  }
  if (noche_ilegible) f.ciclo = CicloDiaNoche();
}

}  // namespace

bool operator==(const Funciones& a, const Funciones& b) {
  return a.luz.encender_min == b.luz.encender_min && a.luz.apagar_min == b.luz.apagar_min &&
         a.recirculacion.periodo_s == b.recirculacion.periodo_s &&
         a.recirculacion.duracion_s == b.recirculacion.duracion_s &&
         a.recirculacion.con_niebla == b.recirculacion.con_niebla &&
         a.rellenado.max_s == b.rellenado.max_s && a.rellenado.pausa_s == b.rellenado.pausa_s &&
         a.rellenado.rellenados_dia_max == b.rellenado.rellenados_dia_max &&
         a.ciclo.activo == b.ciclo.activo && a.ciclo.dia_desde_min == b.ciclo.dia_desde_min &&
         a.ciclo.noche_desde_min == b.ciclo.noche_desde_min &&
         mismas_consignas(a.ciclo.noche, b.ciclo.noche);
}

const char* texto_tramo(Tramo tramo) { return tramo == Tramo::Noche ? "noche" : "dia"; }

Tramo tramo_en_vigor(const CicloDiaNoche& ciclo, bool hora_valida, int minuto_del_dia) {
  if (!ciclo.activo || !hora_valida) return Tramo::Dia;
  if (minuto_del_dia < 0 || minuto_del_dia >= MINUTOS_DIA) return Tramo::Dia;
  // Un ciclo que no vale (no pasa por la API, que lo valida) no saca a la caja de las de día.
  if (ciclo.dia_desde_min == ciclo.noche_desde_min) return Tramo::Dia;
  int noche_min =
      ((ciclo.dia_desde_min - ciclo.noche_desde_min) % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA;
  int desde_noche =
      ((minuto_del_dia - ciclo.noche_desde_min) % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA;
  return desde_noche < noche_min ? Tramo::Noche : Tramo::Dia;
}

const Consignas& consignas_en_vigor(const Consignas& dia, const CicloDiaNoche& ciclo,
                                    bool hora_valida, int minuto_del_dia) {
  return tramo_en_vigor(ciclo, hora_valida, minuto_del_dia) == Tramo::Noche ? ciclo.noche : dia;
}

Funciones funciones_de_fabrica() { return Funciones(); }

int duracion_luz_min(const HorarioLuz& horario) {
  return ((horario.apagar_min - horario.encender_min) % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA;
}

bool luz_dentro(const HorarioLuz& horario, int minuto_del_dia) {
  if (minuto_del_dia < 0 || minuto_del_dia >= MINUTOS_DIA) return false;
  int desde_encender =
      ((minuto_del_dia - horario.encender_min) % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA;
  return desde_encender < duracion_luz_min(horario);
}

bool validar_funciones(const Funciones& funciones, const Consignas* consignas,
                       std::vector<DetalleError>& errores, int reposo_caja_s) {
  size_t antes = errores.size();
  Funciones copia = funciones;
  for (const CampoEntero& campo : CAMPOS) {
    int valor = *campo.puntero(copia);
    if (valor < campo.minimo || valor > campo.maximo) {
      errores.push_back({ruta(campo.grupo, campo.nombre),
                         "debe estar entre " + std::to_string(campo.minimo) + " y " +
                             std::to_string(campo.maximo)});
    }
  }
  if (errores.size() != antes) return false;
  int tramo = duracion_luz_min(funciones.luz);
  if (tramo < LUZ_TRAMO_MINIMO_MIN || tramo > LUZ_TRAMO_MAXIMO_MIN) {
    errores.push_back({"luz.apagar_min", "la luz debe estar encendida entre 1 min y 20 h al día"});
  }
  if (funciones.recirculacion.duracion_s >= funciones.recirculacion.periodo_s) {
    errores.push_back({"recirculacion.duracion_s", "debe ser menor que periodo_s"});
  }
  if (consignas != nullptr && funciones.recirculacion.duracion_s > consignas->max_ventilador_s) {
    errores.push_back({"recirculacion.duracion_s",
                       "no puede pasar de tiempos_maximos.ventilador_s (" +
                           std::to_string(consignas->max_ventilador_s) + ")"});
  }
  if (funciones.ciclo.dia_desde_min == funciones.ciclo.noche_desde_min) {
    errores.push_back({"ciclo.noche_desde_min", "debe ser distinto de dia_desde_min"});
  }
  std::vector<DetalleError> de_noche;
  if (!validar_consignas(funciones.ciclo.noche, de_noche)) {
    errores_de_noche(de_noche, errores);
  } else if (reposo_caja_s >= 0) {
    pausa_admite_reposo(funciones.ciclo.noche, reposo_caja_s,
                        std::string(PREFIJO_NOCHE) + ".tiempos_maximos.pausa_s", errores);
  }
  return errores.size() == antes;
}

bool combinar_funciones(const Funciones& actuales, JsonObjectConst cambios,
                        const Consignas& consignas, Funciones& resultado,
                        std::vector<DetalleError>& errores, int reposo_caja_s) {
  size_t antes = errores.size();
  Funciones nuevas = actuales;
  aplicar(nuevas, cambios, true, errores);
  if (errores.size() != antes) return false;
  if (!validar_funciones(nuevas, &consignas, errores, reposo_caja_s)) return false;
  resultado = nuevas;
  return true;
}

void funciones_a_json(const Funciones& funciones, JsonObject destino) {
  JsonObject luz = destino["luz"].to<JsonObject>();
  luz["encender_min"] = funciones.luz.encender_min;
  luz["apagar_min"] = funciones.luz.apagar_min;
  JsonObject recirculacion = destino["recirculacion"].to<JsonObject>();
  recirculacion["periodo_s"] = funciones.recirculacion.periodo_s;
  recirculacion["duracion_s"] = funciones.recirculacion.duracion_s;
  recirculacion["con_niebla"] = funciones.recirculacion.con_niebla;
  JsonObject rellenado = destino["rellenado"].to<JsonObject>();
  rellenado["max_s"] = funciones.rellenado.max_s;
  rellenado["pausa_s"] = funciones.rellenado.pausa_s;
  rellenado["rellenados_dia_max"] = funciones.rellenado.rellenados_dia_max;
  JsonObject ciclo = destino["ciclo"].to<JsonObject>();
  ciclo["activo"] = funciones.ciclo.activo;
  ciclo["dia_desde_min"] = funciones.ciclo.dia_desde_min;
  ciclo["noche_desde_min"] = funciones.ciclo.noche_desde_min;
  consignas_a_json(funciones.ciclo.noche, ciclo["noche"].to<JsonObject>());
}

std::string serializar_funciones(const Funciones& funciones) {
  JsonDocument documento;
  funciones_a_json(funciones, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool funciones_desde_texto(const std::string& texto, Funciones& resultado) {
  JsonDocument documento;
  if (deserializeJson(documento, texto) || !documento.is<JsonObjectConst>()) return false;
  // Un firmware anterior al 0.29.0 guardaba la ráfaga y el reposo también en las de noche.
  JsonObject noche = documento["ciclo"]["noche"];
  if (!noche.isNull()) {
    RafagaAntigua descartada;
    apartar_rafaga_antigua(noche, descartada);
  }
  std::vector<DetalleError> errores;
  Funciones leidas = funciones_de_fabrica();
  aplicar(leidas, documento.as<JsonObjectConst>(), false, errores);
  if (!errores.empty() || !validar_funciones(leidas, nullptr, errores)) return false;
  resultado = leidas;
  return true;
}

}  // namespace setops
