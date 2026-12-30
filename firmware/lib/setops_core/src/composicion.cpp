#include "composicion.h"

#include <algorithm>
#include <cmath>

#include "polaridad.h"
#include "ventilador.h"

namespace setops {

namespace {

constexpr int VERSION_NVS = 2;
constexpr const char* CAMPO_SALIDAS = "salidas";
constexpr const char* CAMPO_SENSORES = "sensores";
constexpr const char* CAMPO_I2C = "i2c";
constexpr const char* CAMPO_CONMUTADORES = "conmutadores";
constexpr const char* CAMPO_FIJAS = "fijas";
constexpr const char* CAMPO_EXTRAS = "extras";
// Las añadidas de una función que un firmware anterior no conoce (funcion_en_nuevas()).
constexpr const char* CAMPO_NUEVAS = "extras_nuevas";
constexpr const char* CAMPO_SITIO = "sitio";
constexpr const char* CAMPO_CONMUTADOR = "conmutador";
constexpr const char* CAMPO_ACTIVO_BAJO = "activo_bajo";
constexpr const char* CAMPO_FUNCION = "funcion";
constexpr const char* CAMPO_PIN = "pin";
constexpr const char* CAMPO_PIN_PULSO = "pin_pulso";
constexpr const char* CAMPO_INSTALADA = "instalada";
constexpr const char* CAMPO_PIDE_PWM = "pide_pwm";
constexpr const char* CAMPO_CALIENTA = "calienta";
constexpr const char* CAMPO_APARATO = "aparato";
constexpr const char* CAMPO_INSTALADO = "instalado";
constexpr const char* CAMPO_AUSENTES = "ausentes";
constexpr const char* ID_SCD40 = "scd40";
constexpr const char* ID_SHT45 = "sht45";
constexpr const char* ID_BANDEJA = "bandeja";
constexpr const char* CAMPO_MODELO = "modelo";
// En la NVS, dentro de `sensores`.
constexpr const char* CAMPO_CLIMA = "clima";
// El segundo sensor de temperatura y humedad, en la API y en la NVS.
constexpr const char* ID_CLIMA_2 = "clima_2";
constexpr const char* CAMPO_SITIO_CLIMA = "sitio";
constexpr const char* MOTIVO_MODELO_CLIMA_2 = "debe ser sht31 o bme280";
constexpr const char* MOTIVO_CONMUTADOR = "debe ser sin_declarar, mosfet, rele o ssr";
constexpr const char* MOTIVO_ID =
    "debe empezar por una letra minúscula y seguir con 1 a 15 minúsculas, cifras o _, sin "
    "repetir el de otra salida ni usar un nombre de la API (sht45, scd40, bus, deposito, "
    "sustrato, bh1750, clima_2, suelo_1, suelo_2, bandeja, ph, ec, composicion, hora, rellenado, riego ni las columnas del historial)";

// Nombres que ya usa la API: sensores de `fallos` en /api/estado y columnas del historial.
const char* const IDS_PROHIBIDOS[] = {"sht45",      "scd40",         "bus",        "deposito",
                                      "sustrato",   "composicion",   "hora",       "rellenado",
                                      "uptime_s",   "temperatura_c", "humedad_pct", "co2_ppm",
                                      "bh1750",     "suelo_1",       "suelo_2",    "bandeja",
                                      "riego",      "ph",            "ec",         "clima_2"};

// Un número entero de JSON (no un booleano ni un decimal).
bool entero_json(JsonVariantConst valor, int& resultado) {
  if (valor.is<bool>() || !valor.is<double>()) return false;
  double numero = valor.as<double>();
  if (!std::isfinite(numero) || std::fabs(numero - std::round(numero)) > 1e-6) return false;
  if (numero < -1000 || numero > 1000) return false;
  resultado = static_cast<int>(std::lround(numero));
  return true;
}

void salida_fija(Composicion& c, int i, int pin, int pulso) {
  SalidaConfigurada& s = c.salidas[i];
  s = SalidaConfigurada();
  s.id = IDS_SALIDAS_FIJAS[i];
  s.funcion = FUNCIONES_FIJAS[i];
  s.pin = pin;
  s.pin_pulso = pulso;
}

// La migración de la decisión 3: no cambia ningún nivel de pin ni si el ventilador se regula.
void deducir_conmutadores(Composicion& c, uint8_t activas_bajo, int ventilador_potencia_pct) {
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    Conmutador& conmutador = c.salidas[i].conmutador;
    if (salida_activa_bajo(activas_bajo, ACTUADORES_FIJOS[i])) {
      conmutador = Conmutador::Rele;
    } else if (i == INDICE_VENTILADOR &&
               ventilador_potencia_pct < VENTILADOR_POTENCIA_MAXIMA_PCT) {
      conmutador = Conmutador::Mosfet;
    } else {
      conmutador = Conmutador::SinDeclarar;
    }
  }
}

// Una de las cuatro de siempre declarada no instalada: ni se configura ni reserva su pin.
bool fija_ausente(const Composicion& c, int i) {
  return i >= 0 && i < SALIDAS_FIJAS && !c.salidas[i].instalada;
}

// El pin guardado de una de las cuatro de siempre que no está instalada no lo usa nadie, pero
// sigue escrito en la NVS, y un firmware anterior (que las da todas por instaladas) lo
// conmutaría. Si otra cosa ha tomado ese GPIO, el guardado pasa a uno libre: así ese firmware
// lee una composición válida y mueve un pin sin nada conectado, en vez de invalidarla y volver
// a los pines de fábrica. Sin ninguno libre se queda como está (y ese firmware la invalida).
// Pierde también su `pin_pulso`.
void aparcar_ausentes(Composicion& c) {
  std::vector<UsoPin> usos = usos_pin(c);
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    if (!fija_ausente(c, i)) continue;
    SalidaConfigurada& s = c.salidas[i];
    s.pin_pulso = -1;
    bool ocupado = tipo_pin(s.pin) != TipoPin::Libre;
    for (const UsoPin& uso : usos) {
      if (uso.pin == s.pin) ocupado = true;
    }
    if (ocupado) {
      std::vector<int> libres = pines_libres(usos);
      if (!libres.empty()) s.pin = libres.front();
    }
    // Dos ausentes tampoco comparten el guardado.
    usos.push_back({std::string(CAMPO_SALIDAS) + "." + s.id + "." + CAMPO_PIN, s.pin});
  }
}

// Más salidas con PWM que canales: un error que dice cuáles son y cómo se arregla.
void validar_canales_pwm(const Composicion& c, uint8_t activas_bajo,
                         std::vector<DetalleError>& errores) {
  int cuantas = 0;
  std::string ids;
  for (int i = 0; i < c.cuantas; i++) {
    if (!salida_con_pwm(c, activas_bajo, i)) continue;
    if (cuantas++ > 0) ids += ", ";
    ids += c.salidas[i].id;
  }
  if (cuantas <= MAX_PWM) return;
  errores.push_back({CAMPO_SALIDAS, "como mucho " + std::to_string(MAX_PWM) +
                                        " salidas reguladas por PWM, y lo piden " +
                                        std::to_string(cuantas) + " (" + ids +
                                        "): pon pide_pwm a false en las que no haga falta regular"});
}

// `pide_pwm` de lo guardado, si está. false si no es un booleano.
bool leer_pide_pwm(JsonObjectConst datos, SalidaConfigurada& s) {
  JsonVariantConst valor = datos[CAMPO_PIDE_PWM];
  if (valor.isNull()) return true;
  if (!valor.is<bool>()) return false;
  s.pide_pwm = valor.as<bool>() ? 1 : 0;
  return true;
}

// Las funciones que se guardan aparte de `extras`. En `extras`, una función desconocida invalida
// la composición entera en un firmware anterior, que se queda sin ninguna salida añadida y con los
// pines de fábrica; una clave que no conoce, en cambio, la ignora: pierde solo esa salida. El riego
// (0.37.0) sigue en `extras`, donde ya está guardado.
bool funcion_en_nuevas(Funcion funcion) {
  return funcion == Funcion::Secado || funcion == Funcion::Frio || funcion == Funcion::Co2;
}

void extra_a_json(const SalidaConfigurada& s, JsonObject extra) {
  extra["id"] = s.id;
  extra["funcion"] = id_funcion(s.funcion);
  extra["conmutador"] = id_conmutador(s.conmutador);
  extra["activo_bajo"] = s.activo_bajo;
  extra["pin"] = s.pin;
  extra["pulso"] = s.pin_pulso;
  extra["instalada"] = s.instalada;
  if (pide_pwm(s) != pide_pwm_de_fabrica(s.funcion)) extra[CAMPO_PIDE_PWM] = pide_pwm(s);
  if (s.calienta) extra[CAMPO_CALIENTA] = true;
  if (s.funcion == Funcion::Frio) extra[CAMPO_APARATO] = s.compresor ? ID_COMPRESOR : ID_OTRO;
}

// Una salida añadida de lo guardado. false si falta algo o no vale.
bool leer_extra(JsonObjectConst extra, SalidaConfigurada& s) {
  if (!extra["id"].is<const char*>()) return false;
  s.id = extra["id"].as<const char*>();
  if (!extra["funcion"].is<const char*>() ||
      !funcion_desde_id(extra["funcion"].as<const char*>(), s.funcion)) {
    return false;
  }
  if (!extra["conmutador"].is<const char*>() ||
      !conmutador_desde_id(extra["conmutador"].as<const char*>(), s.conmutador)) {
    return false;
  }
  if (!extra["activo_bajo"].is<bool>() || !extra["instalada"].is<bool>()) return false;
  s.activo_bajo = extra["activo_bajo"].as<bool>();
  s.instalada = extra["instalada"].as<bool>();
  if (!entero_json(extra["pin"], s.pin)) return false;
  if (!extra["pulso"].isNull() && !entero_json(extra["pulso"], s.pin_pulso)) return false;
  if (s.pin_pulso < 0) s.pin_pulso = -1;
  if (!leer_pide_pwm(extra, s)) return false;
  if (!extra[CAMPO_CALIENTA].isNull()) {
    if (!extra[CAMPO_CALIENTA].is<bool>()) return false;
    s.calienta = extra[CAMPO_CALIENTA].as<bool>();
  }
  // Lo que no se entienda se trata como un compresor, que solo añade apagado y espera.
  s.compresor = !(extra[CAMPO_APARATO] == ID_OTRO);
  return true;
}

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

bool id_salida_valido(const std::string& id) {
  if (id.size() < 2 || id.size() > 16) return false;
  if (id[0] < 'a' || id[0] > 'z') return false;
  for (char c : id) {
    bool vale = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_';
    if (!vale) return false;
  }
  if (indice_salida(id) >= 0) return false;
  for (const char* prohibido : IDS_PROHIBIDOS) {
    if (id == prohibido) return false;
  }
  return true;
}

bool pide_pwm(const SalidaConfigurada& salida) {
  if (!funcion_regulable(salida.funcion)) return false;
  return salida.pide_pwm < 0 ? pide_pwm_de_fabrica(salida.funcion) : salida.pide_pwm != 0;
}

bool operator==(const SalidaConfigurada& a, const SalidaConfigurada& b) {
  return a.id == b.id && a.funcion == b.funcion && a.conmutador == b.conmutador &&
         a.activo_bajo == b.activo_bajo && a.pin == b.pin && a.pin_pulso == b.pin_pulso &&
         a.instalada == b.instalada && pide_pwm(a) == pide_pwm(b) && a.calienta == b.calienta &&
         a.compresor == b.compresor;
}

Composicion::Composicion() {
  PinesFabrica pines;
  salida_fija(*this, 0, pines.atomizador_a, pines.pulso_atomizador_a);
  salida_fija(*this, 1, pines.atomizador_b, pines.pulso_atomizador_b);
  salida_fija(*this, 2, pines.ventilador, -1);
  salida_fija(*this, 3, pines.calentador, -1);
  pin_deposito = pines.deposito;
  pin_sustrato = pines.sustrato;
  pin_sda = pines.sda;
  pin_scl = pines.scl;
}

bool operator==(const Composicion& a, const Composicion& b) {
  if (a.cuantas != b.cuantas || a.pin_deposito != b.pin_deposito ||
      a.pin_sustrato != b.pin_sustrato || a.pin_sda != b.pin_sda || a.pin_scl != b.pin_scl ||
      a.scd40_instalado != b.scd40_instalado || a.pin_bandeja != b.pin_bandeja ||
      a.modelo_clima != b.modelo_clima || a.clima_2 != b.clima_2) {
    return false;
  }
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    if (a.pin_suelo[i] != b.pin_suelo[i]) return false;
  }
  for (int i = 0; i < a.cuantas && i < MAX_SALIDAS; i++) {
    if (a.salidas[i] != b.salidas[i]) return false;
  }
  return true;
}

Composicion composicion_de_fabrica(const PinesFabrica& pines) {
  Composicion c;
  salida_fija(c, 0, pines.atomizador_a, pines.pulso_atomizador_a);
  salida_fija(c, 1, pines.atomizador_b, pines.pulso_atomizador_b);
  salida_fija(c, 2, pines.ventilador, -1);
  salida_fija(c, 3, pines.calentador, -1);
  c.pin_deposito = pines.deposito;
  c.pin_sustrato = pines.sustrato;
  c.pin_sda = pines.sda;
  c.pin_scl = pines.scl;
  return c;
}

int indice_salida(const Composicion& composicion, const std::string& id) {
  for (int i = 0; i < composicion.cuantas && i < MAX_SALIDAS; i++) {
    if (composicion.salidas[i].id == id) return i;
  }
  return -1;
}

bool salida_activa_bajo(const Composicion& composicion, uint8_t activas_bajo, int i) {
  if (i < 0 || i >= composicion.cuantas) return false;
  if (i < SALIDAS_FIJAS) return salida_activa_bajo(activas_bajo, ACTUADORES_FIJOS[i]);
  return composicion.salidas[i].activo_bajo;
}

bool salida_con_pwm(const Composicion& composicion, uint8_t activas_bajo, int i) {
  if (i < 0 || i >= composicion.cuantas) return false;
  const SalidaConfigurada& s = composicion.salidas[i];
  if (fija_ausente(composicion, i)) return false;
  return pide_pwm(s) && admite_pwm(s.conmutador, salida_activa_bajo(composicion, activas_bajo, i));
}

std::vector<UsoPin> usos_pin(const Composicion& composicion) {
  std::vector<UsoPin> usos;
  for (int i = 0; i < composicion.cuantas && i < MAX_SALIDAS; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    // Una de las cuatro de siempre que no está instalada deja libre su pin.
    if (fija_ausente(composicion, i)) continue;
    std::string campo = std::string(CAMPO_SALIDAS) + "." + s.id + ".";
    usos.push_back({campo + CAMPO_PIN, s.pin});
    if (s.pin_pulso >= 0) usos.push_back({campo + CAMPO_PIN_PULSO, s.pin_pulso});
  }
  usos.push_back({"sensores.deposito.pin", composicion.pin_deposito});
  usos.push_back({"sensores.sustrato.pin", composicion.pin_sustrato});
  usos.push_back({"i2c.sda", composicion.pin_sda});
  usos.push_back({"i2c.scl", composicion.pin_scl});
  if (composicion.pin_bandeja >= 0) {
    usos.push_back({"sensores.bandeja.pin", composicion.pin_bandeja});
  }
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    if (composicion.pin_suelo[i] < 0) continue;
    usos.push_back({std::string(CAMPO_SENSORES) + "." + IDS_SONDAS_SUELO[i] + "." + CAMPO_PIN,
                    composicion.pin_suelo[i], true});
  }
  return usos;
}

bool validar_composicion(const Composicion& composicion, std::vector<DetalleError>& errores) {
  size_t antes = errores.size();
  if (composicion.cuantas < SALIDAS_FIJAS || composicion.cuantas > MAX_SALIDAS) {
    errores.push_back({CAMPO_SALIDAS, "debe haber entre " + std::to_string(SALIDAS_FIJAS) +
                                          " y " + std::to_string(MAX_SALIDAS) + " salidas"});
    return false;
  }
  for (int i = 0; i < composicion.cuantas; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    std::string campo = std::string(CAMPO_SALIDAS) + "." + s.id;
    if (i < SALIDAS_FIJAS) {
      if (s.id != IDS_SALIDAS_FIJAS[i] || s.funcion != FUNCIONES_FIJAS[i]) {
        errores.push_back({campo, "las cuatro salidas de siempre van primero y con su función"});
      }
    } else {
      if (!id_salida_valido(s.id)) errores.push_back({campo, MOTIVO_ID});
      for (int j = SALIDAS_FIJAS; j < i; j++) {
        if (composicion.salidas[j].id == s.id) errores.push_back({campo, "id repetido"});
      }
      if (!funcion_soportada(s.funcion)) {
        errores.push_back({campo + "." + CAMPO_FUNCION,
                           std::string("las salidas de ") + id_funcion(s.funcion) +
                               " llegan en una versión posterior del firmware"});
      }
    }
    if (s.pin_pulso >= 0 && s.funcion != Funcion::Humedad) {
      errores.push_back({campo + "." + CAMPO_PIN_PULSO, "solo lo llevan las salidas de humedad"});
    }
    if (s.calienta && s.funcion != Funcion::Luz) {
      errores.push_back({campo + "." + CAMPO_CALIENTA, "solo lo llevan las salidas de luz"});
    }
    // Una sola bomba de rellenado: hay un solo flotador y un solo depósito.
    if (i >= SALIDAS_FIJAS && s.funcion == Funcion::Rellenado) {
      for (int j = SALIDAS_FIJAS; j < i; j++) {
        if (composicion.salidas[j].funcion == Funcion::Rellenado) {
          errores.push_back({campo + "." + CAMPO_FUNCION,
                             "como mucho una salida de rellenado: hay un solo flotador"});
          break;
        }
      }
    }
    // Un solo riego: sus ajustes, su tope diario y su bloqueo son uno.
    if (i >= SALIDAS_FIJAS && s.funcion == Funcion::Riego) {
      for (int j = SALIDAS_FIJAS; j < i; j++) {
        if (composicion.salidas[j].funcion == Funcion::Riego) {
          errores.push_back({campo + "." + CAMPO_FUNCION, "como mucho una salida de riego"});
          break;
        }
      }
    }
    // Un solo deshumidificador: la humedad es una y sus ajustes también.
    if (i >= SALIDAS_FIJAS && s.funcion == Funcion::Secado) {
      for (int j = SALIDAS_FIJAS; j < i; j++) {
        if (composicion.salidas[j].funcion == Funcion::Secado) {
          errores.push_back({campo + "." + CAMPO_FUNCION, "como mucho una salida de secado"});
          break;
        }
      }
    }
    // Un solo aparato de frío, por lo mismo.
    if (i >= SALIDAS_FIJAS && s.funcion == Funcion::Frio) {
      for (int j = SALIDAS_FIJAS; j < i; j++) {
        if (composicion.salidas[j].funcion == Funcion::Frio) {
          errores.push_back({campo + "." + CAMPO_FUNCION, "como mucho una salida de frio"});
          break;
        }
      }
    }
    // Una sola válvula de CO2, y nunca sin extracción: es lo que baja el CO2 si se pasa.
    if (i >= SALIDAS_FIJAS && s.funcion == Funcion::Co2) {
      for (int j = SALIDAS_FIJAS; j < i; j++) {
        if (composicion.salidas[j].funcion == Funcion::Co2) {
          errores.push_back({campo + "." + CAMPO_FUNCION, "como mucho una salida de co2"});
          break;
        }
      }
      bool hay_extraccion = false;
      for (int j = 0; j < composicion.cuantas; j++) {
        hay_extraccion = hay_extraccion || (composicion.salidas[j].funcion == Funcion::Extraccion &&
                                            composicion.salidas[j].instalada);
      }
      if (s.instalada && !hay_extraccion) {
        errores.push_back({campo + "." + CAMPO_FUNCION,
                           "una salida de co2 necesita un ventilador de extracción instalado"});
      }
    }
    if (!s.compresor && s.funcion != Funcion::Frio) {
      errores.push_back({campo + "." + CAMPO_APARATO, "solo lo llevan las salidas de frio"});
    }
  }
  // El segundo sensor de clima va en el bus del principal: en la misma dirección contestarían los
  // dos a la vez y no valdría la lectura de ninguno, tampoco la que regula.
  if (composicion.clima_2.instalado) {
    const std::string campo = std::string(CAMPO_SENSORES) + "." + ID_CLIMA_2 + "." + CAMPO_MODELO;
    const ModeloClima segundo = composicion.clima_2.modelo;
    if (!modelo_vale_de_segundo(segundo)) {
      errores.push_back({campo, MOTIVO_MODELO_CLIMA_2});
    } else if (comparten_direccion(composicion.modelo_clima, segundo)) {
      errores.push_back(
          {campo, segundo == ModeloClima::Sht31
                      ? "compartiría dirección I2C con el sensor principal: un SHT31 puede contestar "
                        "en la 0x45, la del segundo. Pon de segundo un BME280"
                      : "compartiría dirección I2C con el sensor principal: los dos BME280 "
                        "contestan en la 0x76 o en la 0x77. Pon de segundo un SHT31 con ADDR a 3V3 "
                        "(0x45)"});
    }
  }
  validar_usos_pin(usos_pin(composicion), errores);
  return errores.size() == antes;
}

ComposicionArranque composicion_de_arranque(bool hay_guardada, const std::string& guardada,
                                            uint8_t activas_bajo, int ventilador_potencia_pct,
                                            const PinesFabrica& fabrica,
                                            bool calentador_instalado) {
  ComposicionArranque arranque;
  // Si hay calentador lo dicen los ajustes. Si con él instalado su pin choca con otro (lo
  // activó un firmware anterior, que no sabe que el pin se había dado a otra salida), la
  // composición no vale.
  if (hay_guardada &&
      composicion_desde_texto(guardada, arranque.composicion, fabrica, calentador_instalado)) {
    return arranque;
  }
  arranque.composicion = composicion_de_fabrica(fabrica);
  arranque.composicion.salidas[INDICE_CALENTADOR].instalada = calentador_instalado;
  deducir_conmutadores(arranque.composicion, activas_bajo, ventilador_potencia_pct);
  arranque.guardar = !hay_guardada;
  arranque.invalida = hay_guardada;
  return arranque;
}

std::string serializar_composicion(const Composicion& composicion) {
  JsonDocument documento;
  documento["v"] = VERSION_NVS;
  JsonObject conmutadores = documento[CAMPO_CONMUTADORES].to<JsonObject>();
  JsonObject fijas = documento[CAMPO_FIJAS].to<JsonObject>();
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    conmutadores[IDS_SALIDAS_FIJAS[i]] = id_conmutador(s.conmutador);
    JsonObject fija = fijas[IDS_SALIDAS_FIJAS[i]].to<JsonObject>();
    fija["pin"] = s.pin;
    fija["pulso"] = s.pin_pulso;
    if (pide_pwm(s) != pide_pwm_de_fabrica(s.funcion)) fija[CAMPO_PIDE_PWM] = pide_pwm(s);
  }
  JsonArray extras = documento[CAMPO_EXTRAS].to<JsonArray>();
  for (int i = SALIDAS_FIJAS; i < composicion.cuantas && i < MAX_SALIDAS; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    if (!funcion_en_nuevas(s.funcion)) {
      extra_a_json(s, extras.add<JsonObject>());
      continue;
    }
    // Con su sitio entre las añadidas: de él depende el orden de la API y del historial.
    JsonObject nueva = documento[CAMPO_NUEVAS].add<JsonObject>();
    nueva[CAMPO_SITIO] = i - SALIDAS_FIJAS;
    extra_a_json(s, nueva);
  }
  JsonObject sensores = documento[CAMPO_SENSORES].to<JsonObject>();
  sensores["deposito"] = composicion.pin_deposito;
  sensores["sustrato"] = composicion.pin_sustrato;
  sensores["sda"] = composicion.pin_sda;
  sensores["scl"] = composicion.pin_scl;
  if (composicion.pin_bandeja >= 0) sensores[ID_BANDEJA] = composicion.pin_bandeja;
  if (composicion.modelo_clima != ModeloClima::Sht45) {
    sensores[CAMPO_CLIMA] = id_modelo_clima(composicion.modelo_clima);
  }
  if (composicion.clima_2.instalado) {
    JsonObject segundo = sensores[ID_CLIMA_2].to<JsonObject>();
    segundo[CAMPO_MODELO] = id_modelo_clima(composicion.clima_2.modelo);
    segundo[CAMPO_SITIO_CLIMA] = id_sitio_clima(composicion.clima_2.sitio);
  }
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    if (composicion.pin_suelo[i] >= 0) sensores[IDS_SONDAS_SUELO[i]] = composicion.pin_suelo[i];
  }
  // Lo que la caja no lleva. Solo si hay algo: una composición con todo instalado se escribe
  // igual que antes del 0.31.0. El calentador no va aquí: lo dicen los ajustes.
  bool hay_ausentes = !composicion.scd40_instalado;
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    if (i != INDICE_CALENTADOR && !composicion.salidas[i].instalada) hay_ausentes = true;
  }
  if (hay_ausentes) {
    JsonArray ausentes = documento[CAMPO_AUSENTES].to<JsonArray>();
    for (int i = 0; i < SALIDAS_FIJAS; i++) {
      if (i != INDICE_CALENTADOR && !composicion.salidas[i].instalada) {
        ausentes.add(IDS_SALIDAS_FIJAS[i]);
      }
    }
    if (!composicion.scd40_instalado) ausentes.add(ID_SCD40);
  }
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool composicion_desde_texto(const std::string& texto, Composicion& resultado,
                             const PinesFabrica& fabrica, bool calentador_instalado) {
  JsonDocument documento;
  if (deserializeJson(documento, texto) || !documento.is<JsonObjectConst>()) return false;
  JsonVariantConst conmutadores = documento[CAMPO_CONMUTADORES];
  if (!conmutadores.is<JsonObjectConst>()) return false;
  Composicion leida = composicion_de_fabrica(fabrica);
  leida.salidas[INDICE_CALENTADOR].instalada = calentador_instalado;
  for (JsonPairConst par : conmutadores.as<JsonObjectConst>()) {
    int i = indice_salida(par.key().c_str());
    // Una salida de un firmware posterior: no es de las que este conoce.
    if (i < 0) continue;
    if (!par.value().is<const char*>()) return false;
    if (!conmutador_desde_id(par.value().as<const char*>(), leida.salidas[i].conmutador)) {
      return false;
    }
  }
  // Sin `fijas` (la del 0.21.0): los pines de fábrica.
  JsonVariantConst fijas = documento[CAMPO_FIJAS];
  if (!fijas.isNull()) {
    if (!fijas.is<JsonObjectConst>()) return false;
    for (JsonPairConst par : fijas.as<JsonObjectConst>()) {
      int i = indice_salida(par.key().c_str());
      if (i < 0) continue;
      if (!par.value().is<JsonObjectConst>()) return false;
      JsonObjectConst fija = par.value().as<JsonObjectConst>();
      if (!fija["pin"].isNull() && !entero_json(fija["pin"], leida.salidas[i].pin)) return false;
      if (!fija["pulso"].isNull() && !entero_json(fija["pulso"], leida.salidas[i].pin_pulso)) {
        return false;
      }
      if (leida.salidas[i].pin_pulso < 0) leida.salidas[i].pin_pulso = -1;
      if (!leer_pide_pwm(fija, leida.salidas[i])) return false;
    }
  }
  JsonVariantConst extras = documento[CAMPO_EXTRAS];
  if (!extras.isNull()) {
    if (!extras.is<JsonArrayConst>()) return false;
    for (JsonVariantConst valor : extras.as<JsonArrayConst>()) {
      SalidaConfigurada s;
      if (leida.cuantas >= MAX_SALIDAS || !valor.is<JsonObjectConst>()) return false;
      if (!leer_extra(valor.as<JsonObjectConst>(), s)) return false;
      leida.salidas[leida.cuantas++] = s;
    }
  }
  JsonVariantConst nuevas = documento[CAMPO_NUEVAS];
  if (!nuevas.isNull()) {
    if (!nuevas.is<JsonArrayConst>()) return false;
    for (JsonVariantConst valor : nuevas.as<JsonArrayConst>()) {
      if (!valor.is<JsonObjectConst>()) return false;
      JsonObjectConst nueva = valor.as<JsonObjectConst>();
      SalidaConfigurada s;
      // De una función que llegó después de este firmware: sin ella, su pin queda en alta
      // impedancia y lo demás sigue.
      if (nueva[CAMPO_FUNCION].is<const char*>() &&
          !funcion_desde_id(nueva[CAMPO_FUNCION].as<const char*>(), s.funcion)) {
        continue;
      }
      int sitio = 0;
      if (leida.cuantas >= MAX_SALIDAS || !leer_extra(nueva, s) ||
          !entero_json(nueva[CAMPO_SITIO], sitio) || sitio < 0) {
        return false;
      }
      const int i = std::min(SALIDAS_FIJAS + sitio, leida.cuantas);
      for (int j = leida.cuantas; j > i; j--) leida.salidas[j] = leida.salidas[j - 1];
      leida.salidas[i] = s;
      leida.cuantas++;
    }
  }
  JsonVariantConst sensores = documento[CAMPO_SENSORES];
  if (!sensores.isNull()) {
    if (!sensores.is<JsonObjectConst>()) return false;
    struct {
      const char* nombre;
      int* pin;
    } const campos[] = {{"deposito", &leida.pin_deposito},
                        {"sustrato", &leida.pin_sustrato},
                        {ID_BANDEJA, &leida.pin_bandeja},
                        {"sda", &leida.pin_sda},
                        {"scl", &leida.pin_scl}};
    for (const auto& campo : campos) {
      JsonVariantConst valor = sensores[campo.nombre];
      if (!valor.isNull() && !entero_json(valor, *campo.pin)) return false;
    }
    for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
      JsonVariantConst valor = sensores[IDS_SONDAS_SUELO[i]];
      if (!valor.isNull() && !entero_json(valor, leida.pin_suelo[i])) return false;
    }
    JsonVariantConst clima = sensores[CAMPO_CLIMA];
    if (!clima.isNull() &&
        (!clima.is<const char*>() ||
         !modelo_clima_desde_id(clima.as<const char*>(), leida.modelo_clima))) {
      return false;
    }
    // El segundo sensor: si no se entiende (un modelo de un firmware posterior), la caja sigue
    // como si no lo llevara. Solo informa.
    JsonObjectConst segundo = sensores[ID_CLIMA_2].as<JsonObjectConst>();
    if (!segundo.isNull()) {
      SegundoClima leido;
      const char* modelo = segundo[CAMPO_MODELO].as<const char*>();
      const char* sitio = segundo[CAMPO_SITIO_CLIMA].as<const char*>();
      if (modelo != nullptr && sitio != nullptr && modelo_clima_desde_id(modelo, leido.modelo) &&
          modelo_vale_de_segundo(leido.modelo) && sitio_clima_desde_id(sitio, leido.sitio) &&
          !comparten_direccion(leida.modelo_clima, leido.modelo)) {
        leido.instalado = true;
        leida.clima_2 = leido;
      }
    }
  }
  JsonVariantConst ausentes = documento[CAMPO_AUSENTES];
  if (!ausentes.isNull()) {
    if (!ausentes.is<JsonArrayConst>()) return false;
    for (JsonVariantConst valor : ausentes.as<JsonArrayConst>()) {
      if (!valor.is<const char*>()) return false;
      std::string id = valor.as<const char*>();
      int i = indice_salida(id);
      if (id == ID_SCD40) {
        leida.scd40_instalado = false;
      } else if (i >= 0 && i != INDICE_CALENTADOR) {
        leida.salidas[i].instalada = false;
      }
      // Lo demás es de un firmware posterior: no es de lo que este conoce.
    }
  }
  std::vector<DetalleError> errores;
  if (!validar_composicion(leida, errores)) return false;
  resultado = leida;
  return true;
}

namespace {

// Lee un pin de la API: un entero de 0 a 39 (si vale para lo que se quiere lo dice
// validar_composicion()). `admite_null` para `pin_pulso`, donde null es «sin pulso».
bool leer_pin(JsonVariantConst valor, const std::string& ruta, bool admite_null, int& pin,
              std::vector<DetalleError>& errores) {
  if (admite_null && valor.isNull()) {
    pin = -1;
    return true;
  }
  int leido = -1;
  if (!entero_json(valor, leido) || leido < 0 || leido > 39) {
    errores.push_back({ruta, admite_null ? "debe ser un GPIO (0 a 39) o null"
                                         : "debe ser un GPIO (0 a 39)"});
    return false;
  }
  pin = leido;
  return true;
}

void leer_bool(JsonVariantConst valor, const std::string& ruta, bool& destino,
               std::vector<DetalleError>& errores) {
  if (!valor.is<bool>()) {
    errores.push_back({ruta, "debe ser true o false"});
    return;
  }
  destino = valor.as<bool>();
}

// Los datos de una salida, existente o nueva. `fija` para las cuatro de siempre.
void combinar_salida(SalidaConfigurada& s, int indice, bool nueva, JsonObjectConst datos,
                     const std::string& campo, uint8_t& mascara,
                     std::vector<DetalleError>& errores) {
  bool fija = indice < SALIDAS_FIJAS;
  bool hay_funcion = false;
  bool hay_pin = false;
  bool hay_aparato = false;
  for (JsonPairConst dato : datos) {
    std::string nombre = dato.key().c_str();
    std::string ruta = campo + "." + nombre;
    JsonVariantConst valor = dato.value();
    if (nombre == CAMPO_CONMUTADOR) {
      if (!valor.is<const char*>() || !conmutador_desde_id(valor.as<const char*>(), s.conmutador)) {
        errores.push_back({ruta, MOTIVO_CONMUTADOR});
      }
    } else if (nombre == CAMPO_ACTIVO_BAJO) {
      bool bajo = false;
      size_t antes = errores.size();
      leer_bool(valor, ruta, bajo, errores);
      if (errores.size() != antes) continue;
      if (fija) {
        uint8_t bit = bit_salida(ACTUADORES_FIJOS[indice]);
        mascara = bajo ? (mascara | bit) : (mascara & ~bit);
      } else {
        s.activo_bajo = bajo;
      }
    } else if (nombre == CAMPO_PIN) {
      hay_pin = true;
      leer_pin(valor, ruta, false, s.pin, errores);
    } else if (nombre == CAMPO_PIN_PULSO) {
      leer_pin(valor, ruta, true, s.pin_pulso, errores);
    } else if (nombre == CAMPO_FUNCION) {
      hay_funcion = true;
      Funcion funcion = Funcion::Humedad;
      if (!valor.is<const char*>() || !funcion_desde_id(valor.as<const char*>(), funcion)) {
        errores.push_back(
            {ruta, "debe ser humedad, extraccion, calor, luz, recirculacion, rellenado, riego, secado, frio o co2"});
      } else if (!nueva && funcion != s.funcion) {
        errores.push_back({ruta, "la función de una salida no cambia: quítala y crea otra"});
      } else if (!funcion_soportada(funcion)) {
        errores.push_back({ruta, std::string("las salidas de ") + id_funcion(funcion) +
                                     " llegan en una versión posterior del firmware"});
      } else {
        s.funcion = funcion;
      }
    } else if (nombre == CAMPO_INSTALADA) {
      leer_bool(valor, ruta, s.instalada, errores);
    } else if (nombre == CAMPO_PIDE_PWM) {
      bool pide = false;
      leer_bool(valor, ruta, pide, errores);
      s.pide_pwm = pide ? 1 : 0;
    } else if (nombre == CAMPO_CALIENTA) {
      leer_bool(valor, ruta, s.calienta, errores);
    } else if (nombre == CAMPO_APARATO) {
      hay_aparato = true;
      if (valor == ID_COMPRESOR) {
        s.compresor = true;
      } else if (valor == ID_OTRO) {
        s.compresor = false;
      } else {
        errores.push_back({ruta, "debe ser compresor u otro"});
      }
    } else {
      errores.push_back({ruta, "campo desconocido"});
    }
  }
  if (nueva && !hay_funcion) errores.push_back({campo + "." + CAMPO_FUNCION, "falta"});
  if (nueva && !hay_pin) errores.push_back({campo + "." + CAMPO_PIN, "falta"});
  // Al final: en una salida nueva, `funcion` puede venir detrás.
  if (s.pide_pwm == 1 && !funcion_regulable(s.funcion)) {
    errores.push_back({campo + "." + CAMPO_PIDE_PWM,
                       "solo se regulan las salidas de extracción, recirculación y luz"});
  }
  // `otro` en una salida que no es de frío lo rechaza validar_composicion().
  if (hay_aparato && s.compresor && s.funcion != Funcion::Frio) {
    errores.push_back({campo + "." + CAMPO_APARATO, "solo lo llevan las salidas de frio"});
  }
}

void combinar_sensores(Composicion& c, JsonVariantConst sensores, std::vector<DetalleError>& errores) {
  if (!sensores.is<JsonObjectConst>()) {
    errores.push_back({CAMPO_SENSORES, "debe ser un objeto"});
    return;
  }
  for (JsonPairConst par : sensores.as<JsonObjectConst>()) {
    std::string nombre = par.key().c_str();
    std::string campo = std::string(CAMPO_SENSORES) + "." + nombre;
    if (nombre == ID_SCD40) {
      // El SCD40 no tiene pin propio (va en el bus I2C): solo si la caja lo lleva.
      if (!par.value().is<JsonObjectConst>()) {
        errores.push_back({campo, "debe ser un objeto"});
        continue;
      }
      for (JsonPairConst dato : par.value().as<JsonObjectConst>()) {
        std::string ruta = campo + "." + dato.key().c_str();
        if (std::string(dato.key().c_str()) == CAMPO_INSTALADO) {
          leer_bool(dato.value(), ruta, c.scd40_instalado, errores);
        } else {
          errores.push_back({ruta, "campo desconocido"});
        }
      }
      continue;
    }
    if (nombre == ID_SHT45) {
      // El de temperatura y humedad es obligatorio: solo se dice de qué modelo es.
      if (!par.value().is<JsonObjectConst>()) {
        errores.push_back({campo, "debe ser un objeto"});
        continue;
      }
      for (JsonPairConst dato : par.value().as<JsonObjectConst>()) {
        std::string ruta = campo + "." + dato.key().c_str();
        if (std::string(dato.key().c_str()) != CAMPO_MODELO) {
          errores.push_back({ruta, "campo desconocido"});
        } else if (!dato.value().is<const char*>() ||
                   !modelo_clima_desde_id(dato.value().as<const char*>(), c.modelo_clima)) {
          errores.push_back({ruta, "debe ser sht45, sht31 o bme280"});
        }
      }
      continue;
    }
    if (nombre == ID_CLIMA_2) {
      // El segundo de temperatura y humedad: si la caja lo lleva, su modelo y dónde está. Que el
      // modelo valga y no comparta dirección con el principal lo mira validar_composicion().
      if (!par.value().is<JsonObjectConst>()) {
        errores.push_back({campo, "debe ser un objeto"});
        continue;
      }
      for (JsonPairConst dato : par.value().as<JsonObjectConst>()) {
        const std::string clave = dato.key().c_str();
        const std::string ruta = campo + "." + clave;
        const char* texto = dato.value().as<const char*>();
        if (clave == CAMPO_INSTALADO) {
          leer_bool(dato.value(), ruta, c.clima_2.instalado, errores);
        } else if (clave == CAMPO_MODELO) {
          if (texto == nullptr || !modelo_clima_desde_id(texto, c.clima_2.modelo) ||
              !modelo_vale_de_segundo(c.clima_2.modelo)) {
            errores.push_back({ruta, MOTIVO_MODELO_CLIMA_2});
          }
        } else if (clave == CAMPO_SITIO_CLIMA) {
          if (texto == nullptr || !sitio_clima_desde_id(texto, c.clima_2.sitio)) {
            errores.push_back({ruta, "debe ser caja o exterior"});
          }
        } else {
          errores.push_back({ruta, "campo desconocido"});
        }
      }
      continue;
    }
    // Las de humedad del suelo y el flotador de la bandeja no tienen ajuste: con pin, la caja lo
    // lleva; con null, no.
    const int suelo = indice_sonda_suelo(nombre);
    int* pin = suelo >= 0             ? &c.pin_suelo[suelo]
               : nombre == ID_BANDEJA ? &c.pin_bandeja
               : nombre == "deposito" ? &c.pin_deposito
               : nombre == "sustrato" ? &c.pin_sustrato
                                      : nullptr;
    if (pin == nullptr) {
      errores.push_back({campo, "sensor desconocido: deposito, sustrato, sht45, clima_2, scd40, bandeja, suelo_1 o suelo_2"});
      continue;
    }
    if (!par.value().is<JsonObjectConst>()) {
      errores.push_back({campo, "debe ser un objeto"});
      continue;
    }
    for (JsonPairConst dato : par.value().as<JsonObjectConst>()) {
      std::string ruta = campo + "." + dato.key().c_str();
      if (std::string(dato.key().c_str()) == CAMPO_PIN) {
        leer_pin(dato.value(), ruta, suelo >= 0 || nombre == ID_BANDEJA, *pin, errores);
      } else {
        errores.push_back({ruta, "campo desconocido"});
      }
    }
  }
}

void combinar_i2c(Composicion& c, JsonVariantConst i2c, std::vector<DetalleError>& errores) {
  if (!i2c.is<JsonObjectConst>()) {
    errores.push_back({CAMPO_I2C, "debe ser un objeto"});
    return;
  }
  for (JsonPairConst par : i2c.as<JsonObjectConst>()) {
    std::string nombre = par.key().c_str();
    std::string ruta = std::string(CAMPO_I2C) + "." + nombre;
    if (nombre == "sda") {
      leer_pin(par.value(), ruta, false, c.pin_sda, errores);
    } else if (nombre == "scl") {
      leer_pin(par.value(), ruta, false, c.pin_scl, errores);
    } else {
      errores.push_back({ruta, "campo desconocido"});
    }
  }
}

}  // namespace

bool combinar_composicion(const Composicion& actual, uint8_t activas_bajo_actual,
                          JsonObjectConst cambios, Composicion& composicion,
                          uint8_t& activas_bajo, std::vector<DetalleError>& errores) {
  Composicion nueva = actual;
  uint8_t mascara = activas_bajo_actual;
  size_t antes = errores.size();
  bool hay_algo = false;
  for (JsonPairConst par : cambios) {
    std::string nombre = par.key().c_str();
    if (nombre == CAMPO_SALIDAS || nombre == CAMPO_SENSORES || nombre == CAMPO_I2C) {
      hay_algo = true;
    } else {
      errores.push_back({nombre, "campo desconocido"});
    }
  }
  if (!hay_algo) {
    errores.push_back({CAMPO_SALIDAS, "falta: un objeto con lo que cambia (salidas, sensores o i2c)"});
  }

  JsonVariantConst salidas = cambios[CAMPO_SALIDAS];
  if (!salidas.isNull() && !salidas.is<JsonObjectConst>()) {
    errores.push_back({CAMPO_SALIDAS, "debe ser un objeto"});
  } else if (!salidas.isNull()) {
    for (JsonPairConst par : salidas.as<JsonObjectConst>()) {
      std::string id = par.key().c_str();
      std::string campo = std::string(CAMPO_SALIDAS) + "." + id;
      int i = indice_salida(nueva, id);
      if (par.value().isNull()) {
        // Quitar una añadida; las cuatro de siempre no se quitan.
        if (i < 0) {
          errores.push_back({campo, "salida desconocida"});
        } else if (i < SALIDAS_FIJAS) {
          errores.push_back({campo, "las cuatro salidas de siempre no se quitan"});
        } else {
          for (int j = i; j + 1 < nueva.cuantas; j++) nueva.salidas[j] = nueva.salidas[j + 1];
          nueva.cuantas--;
          nueva.salidas[nueva.cuantas] = SalidaConfigurada();
        }
        continue;
      }
      if (!par.value().is<JsonObjectConst>()) {
        errores.push_back({campo, "debe ser un objeto, o null para quitar una salida añadida"});
        continue;
      }
      bool es_nueva = i < 0;
      if (es_nueva) {
        if (!id_salida_valido(id)) {
          errores.push_back(
              {campo, std::string("salida desconocida; el id de una salida nueva ") + MOTIVO_ID});
          continue;
        }
        if (nueva.cuantas >= MAX_SALIDAS) {
          errores.push_back({campo, "no caben más salidas: como mucho " +
                                        std::to_string(MAX_SALIDAS)});
          continue;
        }
        i = nueva.cuantas++;
        nueva.salidas[i] = SalidaConfigurada();
        nueva.salidas[i].id = id;
      }
      combinar_salida(nueva.salidas[i], i, es_nueva, par.value().as<JsonObjectConst>(), campo,
                      mascara, errores);
    }
  }
  if (!cambios[CAMPO_SENSORES].isNull()) combinar_sensores(nueva, cambios[CAMPO_SENSORES], errores);
  if (!cambios[CAMPO_I2C].isNull()) combinar_i2c(nueva, cambios[CAMPO_I2C], errores);

  // Lo de conjunto solo si cada dato vale: si no, saldrían errores repetidos o engañosos.
  if (errores.size() == antes) {
    aparcar_ausentes(nueva);
    validar_composicion(nueva, errores);
    validar_canales_pwm(nueva, mascara, errores);
  }
  if (errores.size() != antes) return false;
  composicion = nueva;
  activas_bajo = mascara;
  return true;
}

void composicion_a_json(const Composicion& composicion, uint8_t activas_bajo,
                        const SalidaComposicion* salidas, JsonObject destino) {
  JsonObject objeto = destino[CAMPO_SALIDAS].to<JsonObject>();
  for (int i = 0; i < composicion.cuantas && i < MAX_SALIDAS; i++) {
    const SalidaConfigurada& s = composicion.salidas[i];
    JsonObject salida = objeto[s.id].to<JsonObject>();
    bool bajo = salida_activa_bajo(composicion, activas_bajo, i);
    salida[CAMPO_CONMUTADOR] = id_conmutador(s.conmutador);
    salida[CAMPO_ACTIVO_BAJO] = bajo;
    salida["admite_pwm"] = admite_pwm(s.conmutador, bajo);
    salida["pwm"] = salidas[i].pwm;
    salida[CAMPO_PIN] = s.pin;
    salida[CAMPO_INSTALADA] = s.instalada;
    salida[CAMPO_FUNCION] = id_funcion(s.funcion);
    salida["fija"] = i < SALIDAS_FIJAS;
    if (s.funcion == Funcion::Humedad) {
      if (s.pin_pulso >= 0) {
        salida[CAMPO_PIN_PULSO] = s.pin_pulso;
      } else {
        salida[CAMPO_PIN_PULSO] = nullptr;
      }
    }
    if (funcion_regulable(s.funcion)) salida[CAMPO_PIDE_PWM] = pide_pwm(s);
    if (s.funcion == Funcion::Luz) salida[CAMPO_CALIENTA] = s.calienta;
    if (s.funcion == Funcion::Frio) salida[CAMPO_APARATO] = s.compresor ? ID_COMPRESOR : ID_OTRO;
  }
  JsonObject sensores = destino[CAMPO_SENSORES].to<JsonObject>();
  sensores["deposito"].to<JsonObject>()[CAMPO_PIN] = composicion.pin_deposito;
  sensores["sustrato"].to<JsonObject>()[CAMPO_PIN] = composicion.pin_sustrato;
  sensores[ID_SHT45].to<JsonObject>()[CAMPO_MODELO] = id_modelo_clima(composicion.modelo_clima);
  sensores[ID_SCD40].to<JsonObject>()[CAMPO_INSTALADO] = composicion.scd40_instalado;
  JsonObject segundo = sensores[ID_CLIMA_2].to<JsonObject>();
  segundo[CAMPO_INSTALADO] = composicion.clima_2.instalado;
  segundo[CAMPO_MODELO] = id_modelo_clima(composicion.clima_2.modelo);
  segundo[CAMPO_SITIO_CLIMA] = id_sitio_clima(composicion.clima_2.sitio);
  for (int i = 0; i < MAX_SONDAS_SUELO; i++) {
    JsonObject sonda = sensores[IDS_SONDAS_SUELO[i]].to<JsonObject>();
    if (composicion.pin_suelo[i] >= 0) {
      sonda[CAMPO_PIN] = composicion.pin_suelo[i];
    } else {
      sonda[CAMPO_PIN] = nullptr;
    }
  }
  JsonObject bandeja = sensores[ID_BANDEJA].to<JsonObject>();
  if (composicion.pin_bandeja >= 0) {
    bandeja[CAMPO_PIN] = composicion.pin_bandeja;
  } else {
    bandeja[CAMPO_PIN] = nullptr;
  }
  JsonObject i2c = destino[CAMPO_I2C].to<JsonObject>();
  i2c["sda"] = composicion.pin_sda;
  i2c["scl"] = composicion.pin_scl;
  JsonObject limites = destino["limites"].to<JsonObject>();
  limites["salidas"] = MAX_SALIDAS;
  limites["pwm"] = MAX_PWM;
  JsonArray funciones = destino["funciones"].to<JsonArray>();
  const Funcion todas[] = {Funcion::Humedad, Funcion::Extraccion, Funcion::Calor,
                           Funcion::Luz, Funcion::Recirculacion, Funcion::Rellenado,
                           Funcion::Riego, Funcion::Secado, Funcion::Frio, Funcion::Co2};
  for (Funcion funcion : todas) {
    if (funcion_soportada(funcion)) funciones.add(id_funcion(funcion));
  }
}

}  // namespace setops
