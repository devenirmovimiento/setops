#include "funciones.h"

#include <algorithm>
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
int* brillo(Funciones& f) { return &f.luz.brillo_pct; }
int* rampa(Funciones& f) { return &f.luz.rampa_min; }
int* corte(Funciones& f) { return &f.luz.corte_c; }
int* periodo(Funciones& f) { return &f.recirculacion.periodo_s; }
int* duracion(Funciones& f) { return &f.recirculacion.duracion_s; }
int* max_rellenado(Funciones& f) { return &f.rellenado.max_s; }
int* pausa_rellenado(Funciones& f) { return &f.rellenado.pausa_s; }
int* dia_max(Funciones& f) { return &f.rellenado.rellenados_dia_max; }
int* umbral_riego(Funciones& f) { return &f.riego.umbral_pct; }
int* dosis_riego(Funciones& f) { return &f.riego.dosis_s; }
int* pausa_riego(Funciones& f) { return &f.riego.pausa_s; }
int* max_dia_riego(Funciones& f) { return &f.riego.max_dia_s; }
int* max_secado(Funciones& f) { return &f.secado.max_s; }
int* pausa_secado(Funciones& f) { return &f.secado.pausa_s; }
int* max_frio(Funciones& f) { return &f.frio.max_s; }
int* pausa_frio(Funciones& f) { return &f.frio.pausa_s; }
int* pulso_co2(Funciones& f) { return &f.co2.pulso_s; }
int* pausa_co2(Funciones& f) { return &f.co2.pausa_s; }
int* max_dia_co2(Funciones& f) { return &f.co2.max_dia_s; }
int* caudal_co2(Funciones& f) { return &f.co2.caudal_l_h; }
int* dia_desde(Funciones& f) { return &f.ciclo.dia_desde_min; }
int* noche_desde(Funciones& f) { return &f.ciclo.noche_desde_min; }

const CampoEntero CAMPOS[] = {
    {"luz", "encender_min", 0, MINUTOS_DIA - 1, encender},
    {"luz", "apagar_min", 0, MINUTOS_DIA - 1, apagar},
    {"luz", "brillo_pct", LUZ_BRILLO_MINIMO_PCT, LUZ_BRILLO_MAXIMO_PCT, brillo},
    {"luz", "rampa_min", 0, LUZ_RAMPA_MAXIMA_MIN, rampa},
    {"luz", "corte_c", LUZ_CORTE_MINIMO_C, LUZ_CORTE_MAXIMO_C, corte},
    {"recirculacion", "periodo_s", 60, 86400, periodo},
    {"recirculacion", "duracion_s", 5, 3600, duracion},
    {"rellenado", "max_s", 5, 300, max_rellenado},
    {"rellenado", "pausa_s", 60, 86400, pausa_rellenado},
    {"rellenado", "rellenados_dia_max", 1, 48, dia_max},
    {"riego", "umbral_pct", RIEGO_UMBRAL_MINIMO_PCT, RIEGO_UMBRAL_MAXIMO_PCT, umbral_riego},
    {"riego", "dosis_s", RIEGO_DOSIS_MINIMA_S, RIEGO_DOSIS_MAXIMA_S, dosis_riego},
    {"riego", "pausa_s", RIEGO_PAUSA_MINIMA_S, RIEGO_PAUSA_MAXIMA_S, pausa_riego},
    {"riego", "max_dia_s", RIEGO_DIA_MINIMO_S, RIEGO_DIA_MAXIMO_S, max_dia_riego},
    {"secado", "max_s", SECADO_MAX_MINIMO_S, SECADO_MAX_MAXIMO_S, max_secado},
    {"secado", "pausa_s", SECADO_PAUSA_MINIMA_S, SECADO_PAUSA_MAXIMA_S, pausa_secado},
    {"frio", "max_s", FRIO_MAX_MINIMO_S, FRIO_MAX_MAXIMO_S, max_frio},
    {"frio", "pausa_s", FRIO_PAUSA_MINIMA_S, FRIO_PAUSA_MAXIMA_S, pausa_frio},
    {"co2", "pulso_s", CO2_PULSO_MINIMO_S, CO2_PULSO_MAXIMO_S, pulso_co2},
    {"co2", "pausa_s", CO2_PAUSA_MINIMA_S, CO2_PAUSA_MAXIMA_S, pausa_co2},
    {"co2", "max_dia_s", CO2_DIA_MINIMO_S, CO2_DIA_MAXIMO_S, max_dia_co2},
    {"co2", "caudal_l_h", 0, CO2_CAUDAL_MAXIMO_L_H, caudal_co2},
    {"ciclo", "dia_desde_min", 0, MINUTOS_DIA - 1, dia_desde},
    {"ciclo", "noche_desde_min", 0, MINUTOS_DIA - 1, noche_desde},
};

const char* const GRUPOS[] = {"luz", "recirculacion", "rellenado", "riego", "secado", "frio", "co2", "ciclo"};

// Aparte de los de arriba: sus campos son los ids de los ventiladores añadidos.
const char* const GRUPO_POTENCIAS = "potencias";

// Y este: sus campos son los ids de las luces, cada uno con su programación o `null`.
const char* const GRUPO_LUCES = "luces";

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

const char* const CAMPO_TRAMOS = "tramos";

std::string ruta_tramo(int indice) { return "ciclo.tramos." + std::to_string(indice); }

// Pasa a `errores` los de las consignas de un tramo de más, detrás de `ciclo.tramos.<i>.consignas.`.
void errores_de_tramo(int indice, const std::vector<DetalleError>& de_tramo,
                      std::vector<DetalleError>& errores) {
  const std::string prefijo = ruta_tramo(indice) + ".consignas";
  for (const DetalleError& e : de_tramo) {
    errores.push_back({e.campo.empty() ? prefijo : prefijo + "." + e.campo, e.motivo});
  }
}

int en_el_dia(int minutos) { return (minutos % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA; }

// Minutos entre dos inicios de tramo, por el camino corto del reloj.
int separacion_min(int a, int b) {
  const int d = en_el_dia(a - b);
  return std::min(d, MINUTOS_DIA - d);
}

void quitar_tramos(CicloDiaNoche& ciclo) {
  ciclo.cuantos_tramos = 0;
  for (TramoExtra& tramo : ciclo.tramos) tramo = TramoExtra();
}

// Por su hora de inicio. Los huecos sin usar quedan como de fábrica: no cuentan al comparar.
void ordenar_tramos(CicloDiaNoche& ciclo) {
  const int cuantos = std::max(0, std::min(ciclo.cuantos_tramos, MAX_TRAMOS_EXTRA));
  std::stable_sort(ciclo.tramos, ciclo.tramos + cuantos,
                   [](const TramoExtra& a, const TramoExtra& b) { return a.desde_min < b.desde_min; });
}

// `ciclo.tramos`: la lista entera, que sustituye a la que había. A las consignas de cada tramo,
// lo que les falte se toma de `base`. Con `estricto`, lo que no vale es un error (con el índice
// del tramo en la lista recibida); si no (la NVS), devuelve false y no toca el ciclo.
bool leer_tramos(CicloDiaNoche& ciclo, JsonVariantConst valor, const Consignas& base, bool estricto,
                 std::vector<DetalleError>& errores) {
  const std::string campo = std::string("ciclo.") + CAMPO_TRAMOS;
  if (!valor.is<JsonArrayConst>()) {
    if (estricto) errores.push_back({campo, "debe ser una lista"});
    return false;
  }
  JsonArrayConst lista = valor.as<JsonArrayConst>();
  if (lista.size() > static_cast<size_t>(MAX_TRAMOS_EXTRA)) {
    if (estricto) {
      errores.push_back({campo, "como mucho " + std::to_string(MAX_TRAMOS_EXTRA) +
                                    " tramos además del día y la noche"});
    }
    return false;
  }
  const size_t antes = errores.size();
  std::vector<DetalleError> propios;
  CicloDiaNoche nuevo = ciclo;
  quitar_tramos(nuevo);
  int indice = 0;
  for (JsonVariantConst elemento : lista) {
    const int i = indice++;
    TramoExtra& tramo = nuevo.tramos[i];
    tramo.consignas = base;
    if (!elemento.is<JsonObjectConst>()) {
      propios.push_back({ruta_tramo(i), "debe ser un objeto"});
      continue;
    }
    bool hay_desde = false;
    for (JsonPairConst dato : elemento.as<JsonObjectConst>()) {
      const char* nombre = dato.key().c_str();
      JsonVariantConst v = dato.value();
      if (std::strcmp(nombre, "desde_min") == 0) {
        double numero = v.is<double>() && !v.is<bool>() ? v.as<double>() : NAN;
        if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
          propios.push_back({ruta_tramo(i) + ".desde_min", "debe ser un número entero"});
        } else if (numero < 0 || numero > MINUTOS_DIA - 1) {
          propios.push_back({ruta_tramo(i) + ".desde_min",
                             "debe estar entre 0 y " + std::to_string(MINUTOS_DIA - 1)});
        } else {
          tramo.desde_min = static_cast<int>(std::lround(numero));
        }
        hay_desde = true;
      } else if (std::strcmp(nombre, "consignas") == 0) {
        std::vector<DetalleError> de_tramo;
        Consignas leidas;
        if (!v.is<JsonObjectConst>()) {
          propios.push_back({ruta_tramo(i) + ".consignas", "debe ser un objeto"});
        } else if (combinar_consignas(base, v.as<JsonObjectConst>(), leidas, de_tramo)) {
          tramo.consignas = leidas;
        } else {
          errores_de_tramo(i, de_tramo, propios);
        }
      } else if (estricto) {
        propios.push_back({ruta_tramo(i) + "." + nombre, "campo desconocido"});
      }
    }
    if (!hay_desde) propios.push_back({ruta_tramo(i) + ".desde_min", "falta"});
  }
  if (!propios.empty()) {
    if (estricto) errores.insert(errores.end(), propios.begin(), propios.end());
    return false;
  }
  nuevo.cuantos_tramos = indice;
  ciclo = nuevo;
  return errores.size() == antes;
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

PotenciaSalida* buscar_potencia(Funciones& f, const char* id) {
  for (int i = 0; i < f.cuantas_potencias && i < MAX_EXTRAS; i++) {
    if (std::strcmp(f.potencias[i].id, id) == 0) return &f.potencias[i];
  }
  return nullptr;
}

void poner_id(PotenciaSalida& potencia, const char* id) {
  std::strncpy(potencia.id, id, sizeof(potencia.id) - 1);
  potencia.id[sizeof(potencia.id) - 1] = '\0';
}

bool leer_potencia(JsonVariantConst valor, int& pct) {
  double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) return false;
  if (numero < VENTILADOR_POTENCIA_MINIMA_PCT || numero > VENTILADOR_POTENCIA_MAXIMA_PCT) return false;
  pct = static_cast<int>(std::lround(numero));
  return pct % VENTILADOR_POTENCIA_PASO_PCT == 0;
}

// `potencias`: con `estricto` (la API), solo las de los ventiladores que ya tienen la suya
// (ajustar_potencias() les pone una a todos al arrancar). Al leer la NVS se crean, y una que no
// se entiende se ignora: vale la de fábrica.
void aplicar_potencias(Funciones& f, JsonVariantConst grupo, bool estricto,
                       std::vector<DetalleError>& errores) {
  if (!grupo.is<JsonObjectConst>()) {
    if (estricto) errores.push_back({GRUPO_POTENCIAS, "debe ser un objeto"});
    return;
  }
  if (!estricto) f.hay_potencias = true;
  for (JsonPairConst dato : grupo.as<JsonObjectConst>()) {
    const char* id = dato.key().c_str();
    int pct = 0;
    const bool vale = leer_potencia(dato.value(), pct);
    PotenciaSalida* potencia = buscar_potencia(f, id);
    if (!estricto) {
      if (!vale || !id_salida_valido(id)) continue;
      if (potencia == nullptr) {
        if (f.cuantas_potencias >= MAX_EXTRAS) continue;
        potencia = &f.potencias[f.cuantas_potencias++];
        poner_id(*potencia, id);
      }
      potencia->pct = pct;
    } else if (potencia == nullptr) {
      errores.push_back({ruta(GRUPO_POTENCIAS, id),
                         "no es un ventilador añadido de esta caja (el de siempre va en "
                         "ventilador_potencia_pct de /api/ajustes)"});
    } else if (!vale) {
      errores.push_back({ruta(GRUPO_POTENCIAS, id),
                         "debe ser un entero entre " +
                             std::to_string(VENTILADOR_POTENCIA_MINIMA_PCT) + " y " +
                             std::to_string(VENTILADOR_POTENCIA_MAXIMA_PCT) + ", múltiplo de " +
                             std::to_string(VENTILADOR_POTENCIA_PASO_PCT)});
    } else {
      potencia->pct = pct;
    }
  }
}

LuzSalida* buscar_luz(Funciones& f, const char* id) {
  for (int i = 0; i < f.cuantas_luces && i < MAX_EXTRAS; i++) {
    if (std::strcmp(f.luces[i].id, id) == 0) return &f.luces[i];
  }
  return nullptr;
}

void poner_id(LuzSalida& luz, const char* id) {
  std::strncpy(luz.id, id, sizeof(luz.id) - 1);
  luz.id[sizeof(luz.id) - 1] = '\0';
}

struct CampoLuz {
  const char* nombre;
  int minimo;
  int maximo;
  int HorarioLuz::*valor;
};

const CampoLuz CAMPOS_LUZ[] = {
    {"encender_min", 0, MINUTOS_DIA - 1, &HorarioLuz::encender_min},
    {"apagar_min", 0, MINUTOS_DIA - 1, &HorarioLuz::apagar_min},
    {"brillo_pct", LUZ_BRILLO_MINIMO_PCT, LUZ_BRILLO_MAXIMO_PCT, &HorarioLuz::brillo_pct},
    {"rampa_min", 0, LUZ_RAMPA_MAXIMA_MIN, &HorarioLuz::rampa_min},
};

const char* const MOTIVO_TRAMO_LUZ = "la luz debe estar encendida entre 1 min y 20 h al día";

bool tramo_luz_valido(const HorarioLuz& horario) {
  const int tramo = duracion_luz_min(horario);
  return tramo >= LUZ_TRAMO_MINIMO_MIN && tramo <= LUZ_TRAMO_MAXIMO_MIN;
}

// Los campos de la programación de una luz, sobre la que ya tiene en `horario`.
void aplicar_campos_luz(HorarioLuz& horario, JsonObjectConst campos, const std::string& base,
                        bool estricto, std::vector<DetalleError>& errores) {
  for (JsonPairConst dato : campos) {
    const char* nombre = dato.key().c_str();
    const std::string donde = base + "." + nombre;
    JsonVariantConst valor = dato.value();
    if (std::strcmp(nombre, "apagada") == 0) {
      if (valor.is<bool>()) {
        horario.apagada = valor.as<bool>();
      } else {
        errores.push_back({donde, "debe ser true o false"});
      }
      continue;
    }
    const CampoLuz* campo = nullptr;
    for (const CampoLuz& c : CAMPOS_LUZ) {
      if (std::strcmp(c.nombre, nombre) == 0) campo = &c;
    }
    if (campo == nullptr) {
      if (estricto) {
        errores.push_back({donde, std::strcmp(nombre, "corte_c") == 0
                                      ? "el corte por temperatura es común: va en luz.corte_c"
                                      : "campo desconocido"});
      }
      continue;
    }
    const double numero = valor.is<double>() && !valor.is<bool>() ? valor.as<double>() : NAN;
    if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) {
      errores.push_back({donde, "debe ser un número entero"});
    } else if (numero < campo->minimo || numero > campo->maximo) {
      errores.push_back({donde, "debe estar entre " + std::to_string(campo->minimo) + " y " +
                                    std::to_string(campo->maximo)});
    } else {
      horario.*(campo->valor) = static_cast<int>(std::lround(numero));
    }
  }
}

// `luces`: con `estricto` (la API), solo las de las luces de la caja (ajustar_luces() les pone su
// elemento al arrancar); `null` la devuelve a la programación común y un objeto parcial cambia la
// suya, que parte de la común si no tenía. Al leer la NVS se crean, y una que no se entiende se
// ignora: esa luz sigue la común.
void aplicar_luces(Funciones& f, JsonVariantConst grupo, bool estricto,
                   std::vector<DetalleError>& errores) {
  if (!grupo.is<JsonObjectConst>()) {
    if (estricto) errores.push_back({GRUPO_LUCES, "debe ser un objeto"});
    return;
  }
  for (JsonPairConst dato : grupo.as<JsonObjectConst>()) {
    const char* id = dato.key().c_str();
    const std::string donde = ruta(GRUPO_LUCES, id);
    LuzSalida* luz = buscar_luz(f, id);
    if (luz == nullptr && estricto) {
      errores.push_back({donde, "no es una luz de esta caja"});
      continue;
    }
    if (dato.value().isNull()) {
      if (luz != nullptr) {
        luz->propia = false;
        luz->horario = HorarioLuz();
      }
      continue;
    }
    if (!dato.value().is<JsonObjectConst>()) {
      if (estricto) errores.push_back({donde, "debe ser un objeto o null"});
      continue;
    }
    HorarioLuz horario = luz != nullptr && luz->propia ? luz->horario : f.luz;
    // La que estrena la suya no hereda `luz.apagada`: si se le da programación, es para encenderla.
    if (luz == nullptr || !luz->propia) horario.apagada = false;
    horario.corte_c = LUZ_CORTE_MAXIMO_C;
    std::vector<DetalleError> suyos;
    aplicar_campos_luz(horario, dato.value().as<JsonObjectConst>(), donde, estricto, suyos);
    if (suyos.empty() && !tramo_luz_valido(horario)) {
      suyos.push_back({donde + ".apagar_min", MOTIVO_TRAMO_LUZ});
    }
    if (!suyos.empty()) {
      if (estricto) errores.insert(errores.end(), suyos.begin(), suyos.end());
      continue;
    }
    if (luz == nullptr) {
      if (!id_salida_valido(id) || f.cuantas_luces >= MAX_EXTRAS) continue;
      luz = &f.luces[f.cuantas_luces++];
      poner_id(*luz, id);
    }
    luz->propia = true;
    luz->horario = horario;
  }
}

// Los campos del riego que no son un número. false si `nombre` no es ninguno de ellos.
bool aplicar_riego(ParamRiego& riego, const char* nombre, JsonVariantConst valor,
                   std::vector<DetalleError>& errores) {
  const std::string campo = ruta("riego", nombre);
  const char* texto = valor.is<const char*>() ? valor.as<const char*>() : "";
  if (std::strcmp(nombre, "modo") == 0) {
    if (!modo_riego_desde_id(texto, riego.modo)) {
      errores.push_back({campo, "debe ser apagado, humedad u horario"});
    }
    return true;
  }
  if (std::strcmp(nombre, "sonda") == 0) {
    const int sonda = indice_sonda_suelo(texto);
    if (sonda < 0) {
      errores.push_back({campo, "debe ser suelo_1 o suelo_2"});
    } else {
      riego.sonda = sonda;
    }
    return true;
  }
  if (std::strcmp(nombre, "horas_min") != 0) return false;
  JsonArrayConst horas = valor.as<JsonArrayConst>();
  bool vale = valor.is<JsonArrayConst>() && horas.size() <= static_cast<size_t>(RIEGO_HORAS_MAXIMAS);
  int leidas[RIEGO_HORAS_MAXIMAS] = {0, 0, 0, 0};
  int cuantas = 0;
  if (vale) {
    for (JsonVariantConst hora : horas) {
      if (!hora.is<int>() || hora.as<int>() < 0 || hora.as<int>() >= MINUTOS_DIA) {
        vale = false;
        break;
      }
      leidas[cuantas++] = hora.as<int>();
    }
  }
  if (!vale) {
    errores.push_back({campo, "debe ser una lista de hasta " + std::to_string(RIEGO_HORAS_MAXIMAS) +
                                  " minutos del día (0 a 1439)"});
    return true;
  }
  std::sort(leidas, leidas + cuantas);
  std::copy(leidas, leidas + RIEGO_HORAS_MAXIMAS, riego.horas_min);
  riego.cuantas_horas = cuantas;
  return true;
}

// Aplica `cambios` sobre `f`. Con `estricto`, lo desconocido es un error; si no, se ignora.
// `dia` son las consignas de día: lo que le falte a un tramo de más de `ciclo.tramos`.
void aplicar(Funciones& f, JsonObjectConst cambios, bool estricto,
             std::vector<DetalleError>& errores, const Consignas& dia) {
  // Solo al leer la NVS: unas consignas de noche que no se entienden (de otro firmware) dejan
  // el ciclo como de fábrica, apagado, sin tirar los demás grupos.
  bool noche_ilegible = false;
  for (JsonPairConst grupo : cambios) {
    const char* nombre_grupo = grupo.key().c_str();
    if (std::strcmp(nombre_grupo, GRUPO_POTENCIAS) == 0) {
      aplicar_potencias(f, grupo.value(), estricto, errores);
      continue;
    }
    // Las luces, al final: la que estrena programación parte de la común ya cambiada.
    if (std::strcmp(nombre_grupo, GRUPO_LUCES) == 0) continue;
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
      if (std::strcmp(nombre_grupo, "recirculacion") == 0 && std::strcmp(nombre, "continua") == 0) {
        if (valor.is<bool>()) {
          f.recirculacion.continua = valor.as<bool>();
        } else {
          errores.push_back({ruta(nombre_grupo, nombre), "debe ser true o false"});
        }
        continue;
      }
      if (std::strcmp(nombre_grupo, "luz") == 0 && std::strcmp(nombre, "apagada") == 0) {
        if (valor.is<bool>()) {
          f.luz.apagada = valor.as<bool>();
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
      if (std::strcmp(nombre_grupo, "ciclo") == 0 && std::strcmp(nombre, CAMPO_TRAMOS) == 0) {
        // Solo al leer la NVS: unos tramos que no se entienden se quitan; el día y la noche siguen.
        if (!leer_tramos(f.ciclo, valor, dia, estricto, errores) && !estricto) quitar_tramos(f.ciclo);
        continue;
      }
      if (std::strcmp(nombre_grupo, "riego") == 0 &&
          aplicar_riego(f.riego, nombre, valor, errores)) {
        continue;
      }
      if (std::strcmp(nombre_grupo, "secado") == 0 && std::strcmp(nombre, "orden") == 0) {
        if (!valor.is<const char*>() ||
            !orden_secado_desde_id(valor.as<const char*>(), f.secado.orden)) {
          errores.push_back({ruta(nombre_grupo, nombre),
                             "debe ser ventilar_primero, solo_secar o a_la_vez"});
        }
        continue;
      }
      if (std::strcmp(nombre_grupo, "frio") == 0 && std::strcmp(nombre, "orden") == 0) {
        if (!valor.is<const char*>() ||
            !orden_frio_desde_id(valor.as<const char*>(), f.frio.orden)) {
          errores.push_back({ruta(nombre_grupo, nombre),
                             "debe ser ventilar_primero, solo_enfriar o a_la_vez"});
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
  for (JsonPairConst grupo : cambios) {
    if (std::strcmp(grupo.key().c_str(), GRUPO_LUCES) == 0) {
      aplicar_luces(f, grupo.value(), estricto, errores);
    }
  }
}

bool mismo_horario(const HorarioLuz& a, const HorarioLuz& b) {
  return a.encender_min == b.encender_min && a.apagar_min == b.apagar_min &&
         a.brillo_pct == b.brillo_pct && a.rampa_min == b.rampa_min && a.corte_c == b.corte_c &&
         a.apagada == b.apagada;
}

bool mismos_tramos(const CicloDiaNoche& a, const CicloDiaNoche& b) {
  if (a.cuantos_tramos != b.cuantos_tramos) return false;
  for (int i = 0; i < a.cuantos_tramos && i < MAX_TRAMOS_EXTRA; i++) {
    if (a.tramos[i].desde_min != b.tramos[i].desde_min ||
        !mismas_consignas(a.tramos[i].consignas, b.tramos[i].consignas)) {
      return false;
    }
  }
  return true;
}

void tramos_a_json(const CicloDiaNoche& ciclo, JsonArray destino) {
  for (int i = 0; i < ciclo.cuantos_tramos && i < MAX_TRAMOS_EXTRA; i++) {
    JsonObject tramo = destino.add<JsonObject>();
    tramo["desde_min"] = ciclo.tramos[i].desde_min;
    consignas_a_json(ciclo.tramos[i].consignas, tramo["consignas"].to<JsonObject>());
  }
}

// FNV-1a de 32 bits del día y la noche tal como van en la clave de siempre.
uint32_t huella_del_ciclo(const CicloDiaNoche& ciclo) {
  const std::string texto = std::string(ciclo.activo ? "1" : "0") + "|" +
                            std::to_string(ciclo.dia_desde_min) + "|" +
                            std::to_string(ciclo.noche_desde_min) + "|" +
                            serializar_para_anterior(ciclo.noche);
  uint32_t h = 2166136261u;
  for (char letra : texto) {
    h ^= static_cast<uint8_t>(letra);
    h *= 16777619u;
  }
  return h;
}

}  // namespace

bool operator==(const Funciones& a, const Funciones& b) {
  if (a.cuantas_potencias != b.cuantas_potencias) return false;
  for (int i = 0; i < a.cuantas_potencias && i < MAX_EXTRAS; i++) {
    if (std::strcmp(a.potencias[i].id, b.potencias[i].id) != 0 ||
        a.potencias[i].pct != b.potencias[i].pct) {
      return false;
    }
  }
  if (a.cuantas_luces != b.cuantas_luces) return false;
  for (int i = 0; i < a.cuantas_luces && i < MAX_EXTRAS; i++) {
    if (std::strcmp(a.luces[i].id, b.luces[i].id) != 0 || a.luces[i].propia != b.luces[i].propia ||
        !mismo_horario(a.luces[i].horario, b.luces[i].horario)) {
      return false;
    }
  }
  return mismo_horario(a.luz, b.luz) &&
         a.recirculacion.periodo_s == b.recirculacion.periodo_s &&
         a.recirculacion.duracion_s == b.recirculacion.duracion_s &&
         a.recirculacion.con_niebla == b.recirculacion.con_niebla &&
         a.recirculacion.continua == b.recirculacion.continua &&
         a.rellenado.max_s == b.rellenado.max_s && a.rellenado.pausa_s == b.rellenado.pausa_s &&
         a.rellenado.rellenados_dia_max == b.rellenado.rellenados_dia_max &&
         a.riego == b.riego && a.secado == b.secado && a.frio == b.frio &&
         a.co2 == b.co2 &&
         a.ciclo.activo == b.ciclo.activo && a.ciclo.dia_desde_min == b.ciclo.dia_desde_min &&
         a.ciclo.noche_desde_min == b.ciclo.noche_desde_min &&
         mismas_consignas(a.ciclo.noche, b.ciclo.noche) && mismos_tramos(a.ciclo, b.ciclo);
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

int tramo_extra_en_vigor(const CicloDiaNoche& ciclo, bool hora_valida, int minuto_del_dia) {
  if (!ciclo.activo || !hora_valida || ciclo.cuantos_tramos <= 0) return -1;
  if (minuto_del_dia < 0 || minuto_del_dia >= MINUTOS_DIA) return -1;
  if (ciclo.dia_desde_min == ciclo.noche_desde_min) return -1;
  // Rige el tramo que empezó el último: el de inicio más cercano hacia atrás. Con el mismo
  // inicio (no pasa la validación), ganan el día y la noche.
  int mejor = std::min(en_el_dia(minuto_del_dia - ciclo.dia_desde_min),
                       en_el_dia(minuto_del_dia - ciclo.noche_desde_min));
  int indice = -1;
  for (int i = 0; i < ciclo.cuantos_tramos && i < MAX_TRAMOS_EXTRA; i++) {
    const int hace = en_el_dia(minuto_del_dia - ciclo.tramos[i].desde_min);
    if (hace < mejor) {
      mejor = hace;
      indice = i;
    }
  }
  return indice;
}

int pausa_minima_s(const Consignas& dia, const CicloDiaNoche& ciclo) {
  int minima = std::min(dia.max_pausa_s, ciclo.noche.max_pausa_s);
  for (int i = 0; i < ciclo.cuantos_tramos && i < MAX_TRAMOS_EXTRA; i++) {
    minima = std::min(minima, ciclo.tramos[i].consignas.max_pausa_s);
  }
  return minima;
}

const Consignas& consignas_en_vigor(const Consignas& dia, const CicloDiaNoche& ciclo,
                                    bool hora_valida, int minuto_del_dia) {
  const int extra = tramo_extra_en_vigor(ciclo, hora_valida, minuto_del_dia);
  if (extra >= 0) return ciclo.tramos[extra].consignas;
  return tramo_en_vigor(ciclo, hora_valida, minuto_del_dia) == Tramo::Noche ? ciclo.noche : dia;
}

Funciones funciones_de_fabrica() { return Funciones(); }

int duracion_luz_min(const HorarioLuz& horario) {
  return ((horario.apagar_min - horario.encender_min) % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA;
}

bool luz_dentro(const HorarioLuz& horario, int minuto_del_dia) {
  if (horario.apagada || minuto_del_dia < 0 || minuto_del_dia >= MINUTOS_DIA) return false;
  int desde_encender =
      ((minuto_del_dia - horario.encender_min) % MINUTOS_DIA + MINUTOS_DIA) % MINUTOS_DIA;
  return desde_encender < duracion_luz_min(horario);
}

int brillo_luz_pct(const HorarioLuz& horario, int segundo_del_dia) {
  if (segundo_del_dia < 0 || !luz_dentro(horario, segundo_del_dia / 60)) return 0;
  constexpr int DIA_S = MINUTOS_DIA * 60;
  const int tramo_s = duracion_luz_min(horario) * 60;
  const int pasado_s = ((segundo_del_dia - horario.encender_min * 60) % DIA_S + DIA_S) % DIA_S;
  const int rampa_s = std::min(horario.rampa_min * 60, tramo_s / 2);
  // Lo que falta para el extremo más cercano del tramo.
  const int al_borde_s = std::min(pasado_s, tramo_s - pasado_s);
  if (rampa_s <= 0 || al_borde_s >= rampa_s) return horario.brillo_pct;
  return std::max(1, (horario.brillo_pct * al_borde_s + rampa_s / 2) / rampa_s);
}

HorarioLuz horario_de_luz(const Funciones& funciones, const std::string& id) {
  for (int i = 0; i < funciones.cuantas_luces && i < MAX_EXTRAS; i++) {
    const LuzSalida& luz = funciones.luces[i];
    if (!luz.propia || id != luz.id) continue;
    HorarioLuz horario = luz.horario;
    horario.corte_c = funciones.luz.corte_c;
    return horario;
  }
  return funciones.luz;
}

bool ajustar_luces(const Composicion& composicion, Funciones& funciones) {
  LuzSalida nuevas[MAX_EXTRAS];
  int cuantas = 0;
  int propias = 0;
  for (int i = SALIDAS_FIJAS; i < composicion.cuantas && i < MAX_SALIDAS; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    if (s.funcion != Funcion::Luz) continue;
    LuzSalida& luz = nuevas[cuantas++];
    const LuzSalida* antes = buscar_luz(funciones, s.id.c_str());
    if (antes != nullptr) luz = *antes;
    poner_id(luz, s.id.c_str());
    if (luz.propia) propias++;
  }
  int propias_antes = 0;
  for (int i = 0; i < funciones.cuantas_luces && i < MAX_EXTRAS; i++) {
    if (funciones.luces[i].propia) propias_antes++;
  }
  for (int i = 0; i < MAX_EXTRAS; i++) funciones.luces[i] = nuevas[i];
  funciones.cuantas_luces = cuantas;
  return propias != propias_antes;
}

int potencia_de(const Funciones& funciones, const std::string& id) {
  for (int i = 0; i < funciones.cuantas_potencias && i < MAX_EXTRAS; i++) {
    if (id == funciones.potencias[i].id) {
      return potencia_ventilador_valida(funciones.potencias[i].pct);
    }
  }
  return VENTILADOR_POTENCIA_MAXIMA_PCT;
}

bool ajustar_potencias(const Composicion& composicion, int heredada_pct, Funciones& funciones) {
  Funciones nuevas = funciones;
  nuevas.cuantas_potencias = 0;
  for (PotenciaSalida& potencia : nuevas.potencias) potencia = PotenciaSalida();
  for (int i = SALIDAS_FIJAS; i < composicion.cuantas && i < MAX_SALIDAS; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    if (s.funcion != Funcion::Extraccion && s.funcion != Funcion::Recirculacion) continue;
    const PotenciaSalida* antes = buscar_potencia(funciones, s.id.c_str());
    PotenciaSalida& potencia = nuevas.potencias[nuevas.cuantas_potencias++];
    poner_id(potencia, s.id.c_str());
    potencia.pct = antes != nullptr          ? antes->pct
                   : funciones.hay_potencias ? VENTILADOR_POTENCIA_MAXIMA_PCT
                                             : potencia_ventilador_valida(heredada_pct);
  }
  nuevas.hay_potencias = true;
  if (funciones.hay_potencias && nuevas == funciones) return false;
  funciones = nuevas;
  return true;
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
  // Las de `luces` ya vienen validadas una a una (aplicar_luces()).
  if (!tramo_luz_valido(funciones.luz)) errores.push_back({"luz.apagar_min", MOTIVO_TRAMO_LUZ});
  if (funciones.recirculacion.duracion_s >= funciones.recirculacion.periodo_s) {
    errores.push_back({"recirculacion.duracion_s", "debe ser menor que periodo_s"});
  }
  if (consignas != nullptr && funciones.recirculacion.duracion_s > consignas->max_ventilador_s) {
    errores.push_back({"recirculacion.duracion_s",
                       "no puede pasar de tiempos_maximos.ventilador_s (" +
                           std::to_string(consignas->max_ventilador_s) + ")"});
  }
  const ParamRiego& riego = funciones.riego;
  if (riego.max_dia_s < riego.dosis_s) {
    errores.push_back({"riego.max_dia_s", "no puede ser menor que dosis_s"});
  }
  if (riego.modo == ModoRiego::Horario && riego.cuantas_horas == 0) {
    errores.push_back({"riego.horas_min", "el riego por horario necesita al menos una hora"});
  }
  if (separacion_horas_min(riego) * 60 < riego.pausa_s && riego.cuantas_horas > 1) {
    errores.push_back({"riego.horas_min", "entre dos horas tiene que pasar al menos pausa_s"});
  }
  if (funciones.co2.max_dia_s < funciones.co2.pulso_s) {
    errores.push_back({"co2.max_dia_s", "no puede ser menor que pulso_s"});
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
  // Los tramos de más: cada uno con unas consignas que valen enteras y, con alguno, ningún
  // tramo del día (tampoco el día ni la noche) de menos de TRAMO_MINIMO_MIN.
  const CicloDiaNoche& ciclo = funciones.ciclo;
  if (ciclo.cuantos_tramos < 0 || ciclo.cuantos_tramos > MAX_TRAMOS_EXTRA) {
    errores.push_back({std::string("ciclo.") + CAMPO_TRAMOS,
                       "como mucho " + std::to_string(MAX_TRAMOS_EXTRA) +
                           " tramos además del día y la noche"});
    return false;
  }
  const std::string motivo_corto =
      "cada tramo debe durar al menos " + std::to_string(TRAMO_MINIMO_MIN) +
      " min: su inicio debe estar a esa distancia del de los demás";
  if (ciclo.cuantos_tramos > 0 &&
      separacion_min(ciclo.dia_desde_min, ciclo.noche_desde_min) < TRAMO_MINIMO_MIN &&
      ciclo.dia_desde_min != ciclo.noche_desde_min) {
    errores.push_back({"ciclo.noche_desde_min", motivo_corto});
  }
  for (int i = 0; i < ciclo.cuantos_tramos; i++) {
    const TramoExtra& tramo = ciclo.tramos[i];
    if (tramo.desde_min < 0 || tramo.desde_min >= MINUTOS_DIA) {
      errores.push_back({ruta_tramo(i) + ".desde_min",
                         "debe estar entre 0 y " + std::to_string(MINUTOS_DIA - 1)});
      continue;
    }
    bool cerca = separacion_min(tramo.desde_min, ciclo.dia_desde_min) < TRAMO_MINIMO_MIN ||
                 separacion_min(tramo.desde_min, ciclo.noche_desde_min) < TRAMO_MINIMO_MIN;
    for (int j = 0; j < i && !cerca; j++) {
      cerca = separacion_min(tramo.desde_min, ciclo.tramos[j].desde_min) < TRAMO_MINIMO_MIN;
    }
    if (cerca) errores.push_back({ruta_tramo(i) + ".desde_min", motivo_corto});
    std::vector<DetalleError> de_tramo;
    if (!validar_consignas(tramo.consignas, de_tramo)) {
      errores_de_tramo(i, de_tramo, errores);
    } else if (reposo_caja_s >= 0) {
      pausa_admite_reposo(tramo.consignas, reposo_caja_s,
                          ruta_tramo(i) + ".consignas.tiempos_maximos.pausa_s", errores);
    }
  }
  return errores.size() == antes;
}

bool combinar_funciones(const Funciones& actuales, JsonObjectConst cambios,
                        const Consignas& consignas, Funciones& resultado,
                        std::vector<DetalleError>& errores, int reposo_caja_s) {
  size_t antes = errores.size();
  Funciones nuevas = actuales;
  aplicar(nuevas, cambios, true, errores, consignas);
  if (errores.size() != antes) return false;
  if (!validar_funciones(nuevas, &consignas, errores, reposo_caja_s)) return false;
  // Ya validados, con los errores en el orden en que llegaron: se guardan por su hora.
  ordenar_tramos(nuevas.ciclo);
  resultado = nuevas;
  return true;
}

void funciones_a_json(const Funciones& funciones, JsonObject destino) {
  JsonObject luz = destino["luz"].to<JsonObject>();
  luz["encender_min"] = funciones.luz.encender_min;
  luz["apagar_min"] = funciones.luz.apagar_min;
  luz["brillo_pct"] = funciones.luz.brillo_pct;
  luz["rampa_min"] = funciones.luz.rampa_min;
  luz["corte_c"] = funciones.luz.corte_c;
  luz["apagada"] = funciones.luz.apagada;
  JsonObject recirculacion = destino["recirculacion"].to<JsonObject>();
  recirculacion["periodo_s"] = funciones.recirculacion.periodo_s;
  recirculacion["duracion_s"] = funciones.recirculacion.duracion_s;
  recirculacion["con_niebla"] = funciones.recirculacion.con_niebla;
  recirculacion["continua"] = funciones.recirculacion.continua;
  JsonObject rellenado = destino["rellenado"].to<JsonObject>();
  rellenado["max_s"] = funciones.rellenado.max_s;
  rellenado["pausa_s"] = funciones.rellenado.pausa_s;
  rellenado["rellenados_dia_max"] = funciones.rellenado.rellenados_dia_max;
  JsonObject riego = destino["riego"].to<JsonObject>();
  riego["modo"] = id_modo_riego(funciones.riego.modo);
  riego["sonda"] = IDS_SONDAS_SUELO[funciones.riego.sonda == 1 ? 1 : 0];
  riego["umbral_pct"] = funciones.riego.umbral_pct;
  riego["dosis_s"] = funciones.riego.dosis_s;
  riego["pausa_s"] = funciones.riego.pausa_s;
  riego["max_dia_s"] = funciones.riego.max_dia_s;
  JsonArray horas = riego["horas_min"].to<JsonArray>();
  for (int i = 0; i < funciones.riego.cuantas_horas && i < RIEGO_HORAS_MAXIMAS; i++) {
    horas.add(funciones.riego.horas_min[i]);
  }
  JsonObject secado = destino["secado"].to<JsonObject>();
  secado["orden"] = id_orden_secado(funciones.secado.orden);
  secado["max_s"] = funciones.secado.max_s;
  secado["pausa_s"] = funciones.secado.pausa_s;
  JsonObject frio = destino["frio"].to<JsonObject>();
  frio["orden"] = id_orden_frio(funciones.frio.orden);
  frio["max_s"] = funciones.frio.max_s;
  frio["pausa_s"] = funciones.frio.pausa_s;
  JsonObject co2 = destino["co2"].to<JsonObject>();
  co2["pulso_s"] = funciones.co2.pulso_s;
  co2["pausa_s"] = funciones.co2.pausa_s;
  co2["max_dia_s"] = funciones.co2.max_dia_s;
  co2["caudal_l_h"] = funciones.co2.caudal_l_h;
  JsonObject ciclo = destino["ciclo"].to<JsonObject>();
  ciclo["activo"] = funciones.ciclo.activo;
  ciclo["dia_desde_min"] = funciones.ciclo.dia_desde_min;
  ciclo["noche_desde_min"] = funciones.ciclo.noche_desde_min;
  consignas_a_json(funciones.ciclo.noche, ciclo["noche"].to<JsonObject>());
  tramos_a_json(funciones.ciclo, ciclo[CAMPO_TRAMOS].to<JsonArray>());
  JsonObject potencias = destino[GRUPO_POTENCIAS].to<JsonObject>();
  for (int i = 0; i < funciones.cuantas_potencias && i < MAX_EXTRAS; i++) {
    potencias[funciones.potencias[i].id] = funciones.potencias[i].pct;
  }
  JsonObject luces = destino[GRUPO_LUCES].to<JsonObject>();
  for (int i = 0; i < funciones.cuantas_luces && i < MAX_EXTRAS; i++) {
    const LuzSalida& s = funciones.luces[i];
    if (!s.propia) {
      luces[s.id] = nullptr;
      continue;
    }
    JsonObject propia = luces[s.id].to<JsonObject>();
    for (const CampoLuz& campo : CAMPOS_LUZ) propia[campo.nombre] = s.horario.*(campo.valor);
    propia["apagada"] = s.horario.apagada;
  }
}

std::string serializar_funciones(const Funciones& funciones) {
  JsonDocument documento;
  funciones_a_json(funciones, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

std::string serializar_funciones_para_anterior(const Funciones& funciones) {
  Funciones copia = funciones;
  copia.ciclo.noche = consignas_para_anterior(funciones.ciclo.noche);
  JsonDocument documento;
  funciones_a_json(copia, documento.to<JsonObject>());
  quitar_nuevos(documento["ciclo"]["noche"]);
  // Los tramos de más van en su clave (serializar_tramos()).
  documento["ciclo"].as<JsonObject>().remove(CAMPO_TRAMOS);
  // Sin repartir todavía (ajustar_potencias()): que se note al volver a leerlo.
  if (!funciones.hay_potencias) documento.remove(GRUPO_POTENCIAS);
  // Solo las que tienen la suya: las demás se vuelven a poner al arrancar (ajustar_luces()).
  JsonObject luces = documento[GRUPO_LUCES];
  bool alguna = false;
  for (int i = 0; i < funciones.cuantas_luces && i < MAX_EXTRAS; i++) {
    if (funciones.luces[i].propia) alguna = true;
    else luces.remove(funciones.luces[i].id);
  }
  if (!alguna) documento.remove(GRUPO_LUCES);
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
  aplicar(leidas, documento.as<JsonObjectConst>(), false, errores, consignas_de_fabrica());
  if (!errores.empty()) return false;
  if (!validar_funciones(leidas, nullptr, errores)) {
    // Unos tramos de más que no valen con este día y noche no tiran lo demás.
    if (leidas.ciclo.cuantos_tramos == 0) return false;
    quitar_tramos(leidas.ciclo);
    errores.clear();
    if (!validar_funciones(leidas, nullptr, errores)) return false;
  }
  ordenar_tramos(leidas.ciclo);
  resultado = leidas;
  return true;
}

std::string serializar_tramos(const Funciones& funciones) {
  if (funciones.ciclo.cuantos_tramos <= 0) return "";
  JsonDocument documento;
  documento["huella"] = huella_del_ciclo(funciones.ciclo);
  tramos_a_json(funciones.ciclo, documento[CAMPO_TRAMOS].to<JsonArray>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool aplicar_tramos(const std::string& texto, Funciones& leidas) {
  JsonDocument documento;
  if (texto.empty() || deserializeJson(documento, texto) != DeserializationError::Ok) return false;
  if (!documento["huella"].is<uint32_t>() ||
      documento["huella"].as<uint32_t>() != huella_del_ciclo(leidas.ciclo)) {
    return false;
  }
  Funciones con_tramos = leidas;
  std::vector<DetalleError> errores;
  if (!leer_tramos(con_tramos.ciclo, documento[CAMPO_TRAMOS], consignas_de_fabrica(), false,
                   errores) ||
      !validar_funciones(con_tramos, nullptr, errores)) {
    return false;
  }
  ordenar_tramos(con_tramos.ciclo);
  leidas = con_tramos;
  return true;
}

}  // namespace setops
