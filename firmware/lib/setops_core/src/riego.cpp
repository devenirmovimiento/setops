#include "riego.h"

#include <algorithm>
#include <cmath>

#include "estado.h"  // motivo::
#include "funcion.h"

namespace setops {

namespace {

uint32_t entre(int valor, int minimo, int maximo) {
  return static_cast<uint32_t>(std::max(minimo, std::min(maximo, valor)));
}
// Los topes, otra vez: lo guardado o un llamador que no valide no los pasa.
uint32_t dosis_de(const ParamRiego& p) {
  return entre(p.dosis_s, RIEGO_DOSIS_MINIMA_S, RIEGO_DOSIS_MAXIMA_S);
}
uint32_t pausa_de(const ParamRiego& p) {
  return entre(p.pausa_s, RIEGO_PAUSA_MINIMA_S, RIEGO_PAUSA_MAXIMA_S);
}
uint32_t max_dia_de(const ParamRiego& p) { return entre(p.max_dia_s, 0, RIEGO_DIA_MAXIMO_S); }

constexpr int MINUTOS = 1440;

// La hora del horario que toca ahora mismo.
bool en_su_hora(const ParamRiego& p, int minuto) {
  if (minuto < 0 || minuto >= MINUTOS) return false;
  for (int i = 0; i < p.cuantas_horas && i < RIEGO_HORAS_MAXIMAS; i++) {
    const int pasados = ((minuto - p.horas_min[i]) % MINUTOS + MINUTOS) % MINUTOS;
    if (pasados < RIEGO_VENTANA_HORA_MIN) return true;
  }
  return false;
}

}  // namespace

const char* id_modo_riego(ModoRiego modo) {
  switch (modo) {
    case ModoRiego::Humedad: return "humedad";
    case ModoRiego::Horario: return "horario";
    case ModoRiego::Apagado: break;
  }
  return "apagado";
}

bool modo_riego_desde_id(const std::string& id, ModoRiego& modo) {
  for (ModoRiego m : {ModoRiego::Apagado, ModoRiego::Humedad, ModoRiego::Horario}) {
    if (id == id_modo_riego(m)) {
      modo = m;
      return true;
    }
  }
  return false;
}

bool operator==(const ParamRiego& a, const ParamRiego& b) {
  if (a.cuantas_horas != b.cuantas_horas) return false;
  for (int i = 0; i < a.cuantas_horas && i < RIEGO_HORAS_MAXIMAS; i++) {
    if (a.horas_min[i] != b.horas_min[i]) return false;
  }
  return a.modo == b.modo && a.sonda == b.sonda && a.umbral_pct == b.umbral_pct &&
         a.dosis_s == b.dosis_s && a.pausa_s == b.pausa_s && a.max_dia_s == b.max_dia_s;
}

int separacion_horas_min(const ParamRiego& param) {
  int menor = MINUTOS;
  const int n = std::min(param.cuantas_horas, RIEGO_HORAS_MAXIMAS);
  for (int i = 0; i < n; i++) {
    for (int j = 0; j < n; j++) {
      if (i == j) continue;
      menor = std::min(menor, ((param.horas_min[j] - param.horas_min[i]) % MINUTOS + MINUTOS) % MINUTOS);
    }
  }
  return menor;
}

const char* id_causa_riego(CausaRiego causa) {
  switch (causa) {
    case CausaRiego::SinEfecto: return "sin_efecto";
    case CausaRiego::Ilegible: return "ilegible";
    case CausaRiego::Ninguna: break;
  }
  return nullptr;
}

bool operator==(const RiegoGuardado& a, const RiegoGuardado& b) {
  return a.causa == b.causa && a.hubo == b.hubo && a.fin_utc_s == b.fin_utc_s &&
         a.segundos == b.segundos && a.dia == b.dia && a.sin_subida == b.sin_subida &&
         a.evaluando == b.evaluando && a.sonda == b.sonda && a.referencia_pct == b.referencia_pct;
}

std::string serializar_riego(const RiegoGuardado& g) {
  if (g == RiegoGuardado()) return "";
  JsonDocument documento;
  documento["causa"] = static_cast<int>(g.causa);
  documento["hubo"] = g.hubo;
  documento["fin"] = g.fin_utc_s;
  documento["seg"] = g.segundos;
  documento["dia"] = g.dia;
  documento["sin"] = g.sin_subida;
  if (g.evaluando) {
    documento["ref"] = g.referencia_pct;
    documento["sonda"] = g.sonda;
  }
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

RiegoGuardado riego_desde_texto(const std::string& texto) {
  RiegoGuardado g;
  if (texto.empty()) return g;
  RiegoGuardado ilegible;
  ilegible.causa = CausaRiego::Ilegible;
  ilegible.hubo = true;
  JsonDocument d;
  if (deserializeJson(d, texto) || !d.is<JsonObjectConst>()) return ilegible;
  if (!d["causa"].is<int>() || !d["hubo"].is<bool>() || !d["fin"].is<int64_t>() ||
      !d["seg"].is<uint32_t>() || !d["dia"].is<int32_t>() || !d["sin"].is<int>()) {
    return ilegible;
  }
  const int causa = d["causa"].as<int>();
  if (causa < 0 || causa > static_cast<int>(CausaRiego::Ilegible)) return ilegible;
  g.causa = static_cast<CausaRiego>(causa);
  g.hubo = d["hubo"].as<bool>();
  g.fin_utc_s = d["fin"].as<int64_t>();
  g.segundos = d["seg"].as<uint32_t>();
  g.dia = d["dia"].as<int32_t>();
  g.sin_subida = d["sin"].as<int>();
  if (!d["ref"].isNull()) {
    if (!d["ref"].is<double>() || !d["sonda"].is<int>()) return ilegible;
    g.evaluando = true;
    g.referencia_pct = d["ref"].as<double>();
    g.sonda = d["sonda"].as<int>();
  }
  return g;
}

void BombaRiego::restaurar(const RiegoGuardado& g, uint32_t ahora_s) {
  *this = BombaRiego();
  causa_ = g.causa;
  bloqueada_desde_s_ = ahora_s;
  hubo_ = g.hubo;
  fin_s_ = ahora_s;
  fin_utc_s_ = g.fin_utc_s;
  desde_arranque_ = g.hubo;
  segundos_ = std::min<uint32_t>(g.segundos, RIEGO_DIA_S);
  dia_ = g.dia;
  ventana_desde_s_ = ahora_s;
  sin_subida_ = std::max(0, g.sin_subida);
  evaluando_ = g.evaluando;
  sonda_ = g.sonda;
  referencia_pct_ = g.referencia_pct;
}

// El tope es del día local. El día solo avanza: un reloj que va y viene por la medianoche no
// regala otro tope. Sin hora (o si se corrigió hacia atrás), 24 h de reloj interno.
void BombaRiego::contar_dia(const EntradasRiego& e) {
  bool nuevo = false;
  if (e.hora_valida && dia_ == 0) {
    dia_ = e.dia;
  } else if (e.hora_valida && e.dia > dia_) {
    dia_ = e.dia;
    nuevo = true;
  } else if ((!e.hora_valida || e.dia < dia_) && e.ahora_s - ventana_desde_s_ >= RIEGO_DIA_S) {
    // Sin hora no se sabe en qué día queda: cuando la haya, se toma el que sea sin otro tope.
    dia_ = e.hora_valida ? e.dia : 0;
    nuevo = true;
  }
  if (!nuevo) return;
  segundos_ = 0;
  ventana_desde_s_ = e.ahora_s;
}

// La primera hora válida tras un reinicio dice cuánto hace de verdad del último riego.
void BombaRiego::situar_ultimo(const EntradasRiego& e) {
  if (!desde_arranque_ || !e.hora_valida || fin_utc_s_ <= 0 || e.utc_s < fin_utc_s_) return;
  const int64_t hace = e.utc_s - fin_utc_s_;
  desde_arranque_ = false;
  // Resta sin signo: `ahora - fin_s_` da `hace` aunque sea de antes del arranque.
  fin_s_ = e.ahora_s - static_cast<uint32_t>(std::min<int64_t>(hace, INT32_MAX));
  // Apagada más que la pausa: la tierra ha podido secarse sin que nadie lo viera.
  if (hace >= static_cast<int64_t>(pausa_de(e.param))) evaluando_ = false;
}

// Si el último riego hizo subir la humedad: basta con que lo haga en algún momento de la pausa.
void BombaRiego::evaluar(const EntradasRiego& e) {
  if (!evaluando_ || bloqueada()) return;
  if (e.param.sonda != sonda_) {
    evaluando_ = false;
    return;
  }
  if (!e.sonda_ok) return;
  if (e.humedad_pct - referencia_pct_ >= SUBIDA_MINIMA_SUELO_PCT) {
    evaluando_ = false;
    sin_subida_ = 0;
  } else if (!regando_ && espera_s(e.ahora_s, e.param) == 0) {
    evaluando_ = false;
    if (++sin_subida_ >= RIEGOS_SIN_SUBIDA) bloquear(CausaRiego::SinEfecto, e.ahora_s);
  }
}

bool BombaRiego::toca(const EntradasRiego& e) const {
  switch (e.param.modo) {
    case ModoRiego::Humedad: return e.sonda_ok && e.humedad_pct < e.param.umbral_pct;
    case ModoRiego::Horario: return e.hora_valida && en_su_hora(e.param, e.minuto_del_dia);
    case ModoRiego::Apagado: break;
  }
  return false;
}

bool BombaRiego::actualizar(const EntradasRiego& e) {
  const uint32_t ahora = e.ahora_s;
  contar_dia(e);
  situar_ultimo(e);
  evaluar(e);
  if (bloqueada()) {
    if (regando_) terminar(e, false);
    return false;
  }
  const bool puede = e.permiso && !e.sin_agua && !e.bandeja_con_agua &&
                     e.param.modo != ModoRiego::Apagado &&
                     (e.param.modo != ModoRiego::Humedad || e.sonda_ok);
  if (regando_) {
    // Resta sin signo, como GuardaTiempo. Un ajuste más corto a medio riego vale ya; uno más
    // largo no, porque lo guardado contaba con la dosis de antes.
    const uint32_t dosis = std::min(dosis_s_, dosis_de(e.param));
    if (ahora - inicio_s_ >= dosis) {
      terminar(e, true);
      return false;
    }
    if (!puede || segundos_hoy(ahora) >= max_dia_de(e.param)) {
      terminar(e, false);
      return false;
    }
    return true;
  }
  if (!puede || !toca(e) || espera_s(ahora, e.param) > 0 || tope_alcanzado(e.param, ahora)) {
    return false;
  }
  regando_ = true;
  inicio_s_ = ahora;
  dosis_s_ = dosis_de(e.param);
  hubo_ = true;
  desde_arranque_ = false;
  // Lo que valdrá si la placa se reinicia a medio riego.
  fin_utc_s_ = e.hora_valida ? e.utc_s + dosis_s_ : 0;
  // Con la tierra ya casi al 100 % no puede subir: ese riego no dice nada.
  evaluando_ = e.sonda_ok && e.humedad_pct + SUBIDA_MINIMA_SUELO_PCT <= 100.0;
  sonda_ = e.param.sonda;
  referencia_pct_ = evaluando_ ? std::round(e.humedad_pct * 10.0) / 10.0 : 0;
  return true;
}

void BombaRiego::terminar(const EntradasRiego& e, bool completa) {
  segundos_ += e.ahora_s - inicio_s_;
  regando_ = false;
  fin_s_ = e.ahora_s;
  if (e.hora_valida) fin_utc_s_ = e.utc_s;
  // Un riego cortado a medias no demuestra que falte el efecto.
  if (!completa) evaluando_ = false;
}

void BombaRiego::cortada(const EntradasRiego& e) {
  if (regando_) terminar(e, false);
}

bool BombaRiego::admite_prueba(const EntradasRiego& e) const {
  return !bloqueada() && !e.sin_agua && !e.bandeja_con_agua &&
         segundos_hoy(e.ahora_s) < max_dia_de(e.param);
}

void BombaRiego::anotar_prueba(bool encendida, uint32_t ahora_s) {
  if (encendida && !probando_) {
    prueba_desde_s_ = ahora_s;
  } else if (!encendida && probando_) {
    segundos_ += std::max<uint32_t>(1, ahora_s - prueba_desde_s_);
  }
  probando_ = encendida;
}

void BombaRiego::bloquear(CausaRiego causa, uint32_t ahora_s) {
  causa_ = causa;
  bloqueada_desde_s_ = ahora_s;
}

void BombaRiego::desbloquear() {
  causa_ = CausaRiego::Ninguna;
  sin_subida_ = 0;
  evaluando_ = false;
}

RiegoGuardado BombaRiego::guardado() const {
  RiegoGuardado g;
  g.causa = causa_;
  g.hubo = hubo_;
  g.fin_utc_s = fin_utc_s_;
  // Lo que está en marcha se cuenta entero desde el principio.
  g.segundos = segundos_ + (regando_ ? dosis_s_ : 0) + (probando_ ? PRUEBA_MAXIMA_OTROS_S : 0);
  g.dia = g.segundos > 0 ? dia_ : 0;
  g.sin_subida = sin_subida_;
  g.evaluando = evaluando_;
  g.sonda = evaluando_ ? sonda_ : 0;
  g.referencia_pct = evaluando_ ? referencia_pct_ : 0;
  return g;
}

const char* BombaRiego::motivo_apagada(const EntradasRiego& e) const {
  if (bloqueada()) return motivo::SIN_EFECTO;
  if (e.bandeja_con_agua) return motivo::BANDEJA_CON_AGUA;
  if (e.sin_agua) return motivo::SIN_AGUA;
  if (e.param.modo == ModoRiego::Apagado) return motivo::SIN_REGULAR;
  if (e.param.modo == ModoRiego::Humedad && !e.sonda_ok) return motivo::FALLO_SENSOR;
  if (e.param.modo == ModoRiego::Horario && !e.hora_valida) return motivo::SIN_HORA;
  if (tope_alcanzado(e.param, e.ahora_s)) return motivo::TOPE_DIARIO;
  if (toca(e)) return motivo::REPOSO;
  return e.param.modo == ModoRiego::Horario ? motivo::FUERA_DE_HORARIO : motivo::EN_CONSIGNA;
}

uint32_t BombaRiego::segundos_hoy(uint32_t ahora_s) const {
  return segundos_ + regando_s(ahora_s) + (probando_ ? ahora_s - prueba_desde_s_ : 0);
}

bool BombaRiego::tope_alcanzado(const ParamRiego& param, uint32_t ahora_s) const {
  if (regando_) return false;
  return segundos_hoy(ahora_s) + dosis_de(param) > max_dia_de(param);
}

uint32_t BombaRiego::espera_s(uint32_t ahora_s, const ParamRiego& param) const {
  if (!hubo_ || regando_) return 0;
  const uint32_t pasado = ahora_s - fin_s_;
  const uint32_t pausa = pausa_de(param);
  return pasado < pausa ? pausa - pasado : 0;
}

bool BombaRiego::ultimo_hace_s(uint32_t ahora_s, uint32_t& hace_s) const {
  if (!hubo_ || desde_arranque_) return false;
  hace_s = regando_ ? 0 : ahora_s - fin_s_;
  return true;
}

void riego_a_json(const BombaRiego& bomba, const ParamRiego& param, uint32_t ahora_s,
                  JsonObject destino) {
  destino["estado"] = bomba.bloqueada() ? "bloqueado" : bomba.regando() ? "regando" : "reposo";
  destino["modo"] = id_modo_riego(param.modo);
  const char* causa = id_causa_riego(bomba.causa());
  if (causa != nullptr) {
    destino["causa"] = causa;
  } else {
    destino["causa"] = nullptr;
  }
  destino["regando_s"] = bomba.regando_s(ahora_s);
  destino["segundos_hoy"] = bomba.segundos_hoy(ahora_s);
  destino["max_dia_s"] = param.max_dia_s;
  destino["tope_diario"] =
      param.modo != ModoRiego::Apagado && bomba.tope_alcanzado(param, ahora_s);
  destino["espera_s"] = bomba.bloqueada() ? 0 : bomba.espera_s(ahora_s, param);
  uint32_t hace = 0;
  if (bomba.ultimo_hace_s(ahora_s, hace)) {
    destino["ultimo_hace_s"] = hace;
  } else {
    destino["ultimo_hace_s"] = nullptr;
  }
  destino["riegos_sin_subida"] = bomba.riegos_sin_subida();
}

}  // namespace setops
