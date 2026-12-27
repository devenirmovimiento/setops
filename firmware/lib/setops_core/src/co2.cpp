#include "co2.h"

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
uint32_t pulso_de(const ParamCo2& p) {
  return entre(p.pulso_s, CO2_PULSO_MINIMO_S, CO2_PULSO_MAXIMO_S);
}
uint32_t pausa_de(const ParamCo2& p) {
  return entre(p.pausa_s, CO2_PAUSA_MINIMA_S, CO2_PAUSA_MAXIMA_S);
}
uint32_t max_dia_de(const ParamCo2& p) { return entre(p.max_dia_s, 0, CO2_DIA_MAXIMO_S); }

bool sobre_techo(const EntradasCo2& e) { return e.sensor_ok && e.co2_ppm >= CO2_TECHO_PPM; }
bool dudosa(const EntradasCo2& e) { return e.autocalibracion || e.co2_ppm < CO2_DUDOSO_PPM; }

}  // namespace

bool operator==(const ParamCo2& a, const ParamCo2& b) {
  return a.pulso_s == b.pulso_s && a.pausa_s == b.pausa_s && a.max_dia_s == b.max_dia_s &&
         a.caudal_l_h == b.caudal_l_h;
}

const char* id_causa_co2(CausaCo2 causa) {
  switch (causa) {
    case CausaCo2::SinEfecto: return "sin_efecto";
    case CausaCo2::Ilegible: return "ilegible";
    case CausaCo2::Ninguna: break;
  }
  return nullptr;
}

bool operator==(const Co2Guardado& a, const Co2Guardado& b) {
  return a.causa == b.causa && a.segundos == b.segundos && a.dia == b.dia &&
         a.sin_subida == b.sin_subida;
}

std::string serializar_co2(const Co2Guardado& g) {
  if (g == Co2Guardado()) return "";
  JsonDocument documento;
  documento["causa"] = static_cast<int>(g.causa);
  documento["seg"] = g.segundos;
  documento["dia"] = g.dia;
  documento["sin"] = g.sin_subida;
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

Co2Guardado co2_desde_texto(const std::string& texto) {
  Co2Guardado g;
  if (texto.empty()) return g;
  Co2Guardado ilegible;
  ilegible.causa = CausaCo2::Ilegible;
  JsonDocument d;
  if (deserializeJson(d, texto) || !d.is<JsonObjectConst>()) return ilegible;
  if (!d["causa"].is<int>() || !d["seg"].is<uint32_t>() || !d["dia"].is<int32_t>() ||
      !d["sin"].is<int>()) {
    return ilegible;
  }
  const int causa = d["causa"].as<int>();
  if (causa < 0 || causa > static_cast<int>(CausaCo2::Ilegible)) return ilegible;
  g.causa = static_cast<CausaCo2>(causa);
  g.segundos = d["seg"].as<uint32_t>();
  g.dia = d["dia"].as<int32_t>();
  g.sin_subida = d["sin"].as<int>();
  return g;
}

void DosificadorCo2::restaurar(const Co2Guardado& g, uint32_t ahora_s) {
  *this = DosificadorCo2();
  causa_ = g.causa;
  bloqueada_desde_s_ = ahora_s;
  fin_s_ = ahora_s;
  segundos_ = std::min<uint32_t>(g.segundos, CO2_DIA_S);
  dia_ = g.dia;
  ventana_desde_s_ = ahora_s;
  sin_subida_ = std::max(0, g.sin_subida);
  if (!bloqueada() && sin_subida_ >= CO2_PULSOS_SIN_SUBIDA) bloquear(CausaCo2::SinEfecto, ahora_s);
}

// Como el del riego: el tope es del día local, que solo avanza; sin hora (o si se corrigió hacia
// atrás), 24 h de reloj interno.
void DosificadorCo2::contar_dia(const EntradasCo2& e) {
  bool nuevo = false;
  if (e.hora_valida && dia_ == 0) {
    dia_ = e.dia;
  } else if (e.hora_valida && e.dia > dia_) {
    dia_ = e.dia;
    nuevo = true;
  } else if ((!e.hora_valida || e.dia < dia_) && e.ahora_s - ventana_desde_s_ >= CO2_DIA_S) {
    dia_ = e.hora_valida ? e.dia : 0;
    nuevo = true;
  }
  if (!nuevo) return;
  segundos_ = 0;
  ventana_desde_s_ = e.ahora_s;
}

// Si el último pulso hizo subir el CO2: basta con verlo en algún momento hasta el final de la pausa.
// Si mientras tanto se ventila, no se sabe: ese pulso ni cuenta ni perdona los anteriores.
void DosificadorCo2::evaluar(const EntradasCo2& e) {
  if (!evaluando_ || bloqueada()) return;
  if (e.sensor_ok && !dudosa(e) && e.co2_ppm - referencia_ppm_ >= CO2_SUBIDA_MINIMA_PPM) {
    evaluando_ = false;
    sin_subida_ = 0;
  } else if (e.ventilando) {
    olvidar_pulso();
  } else if (!dosificando_ && e.sensor_ok && espera_s(e.ahora_s, e.param) == 0) {
    evaluando_ = false;
    if (sin_subida_ >= CO2_PULSOS_SIN_SUBIDA) bloquear(CausaCo2::SinEfecto, e.ahora_s);
  }
}

void DosificadorCo2::olvidar_pulso() {
  if (!evaluando_) return;
  evaluando_ = false;
  sin_subida_ = std::max(0, sin_subida_ - 1);
}

bool DosificadorCo2::actualizar(const EntradasCo2& e) {
  const uint32_t ahora = e.ahora_s;
  contar_dia(e);
  evaluar(e);
  // Con el sensor caído el aviso se queda como estaba: no se ha visto bajar.
  if (e.sensor_ok) {
    if (e.co2_ppm > CO2_PELIGRO_PPM && !peligro_) {
      peligro_ = true;
      peligro_desde_s_ = ahora;
    } else if (e.co2_ppm <= CO2_PELIGRO_VUELTA_PPM) {
      peligro_ = false;
    }
  }
  const bool puede = !bloqueada() && e.permiso && e.minimo_ppm > 0 && e.sensor_ok && !dudosa(e) &&
                     !sobre_techo(e) && e.co2_ppm < std::min(e.minimo_ppm, CO2_MINIMO_MAYOR_PPM) &&
                     e.hora_valida && e.luz && e.hay_extraccion && !e.ventilando;
  if (dosificando_) {
    // Resta sin signo, como GuardaTiempo. Un ajuste más corto a medio pulso vale ya; uno más largo
    // no, porque lo guardado contaba con el de antes.
    if (ahora - inicio_s_ >= std::min(pulso_s_, pulso_de(e.param))) {
      cerrar(ahora);
      return false;
    }
    if (!puede || segundos_hoy(ahora) >= max_dia_de(e.param)) {
      // Un pulso cortado a medias no demuestra que falte el efecto.
      olvidar_pulso();
      cerrar(ahora);
      return false;
    }
    return true;
  }
  if (!puede || espera_s(ahora, e.param) > 0 || tope_alcanzado(e.param, ahora)) return false;
  dosificando_ = true;
  inicio_s_ = ahora;
  pulso_s_ = pulso_de(e.param);
  // Dado por malo hasta que se vea subir el CO2.
  evaluando_ = true;
  sin_subida_++;
  referencia_ppm_ = e.co2_ppm;
  return true;
}

void DosificadorCo2::cerrar(uint32_t ahora_s) {
  segundos_ += std::max<uint32_t>(1, ahora_s - inicio_s_);
  dosificando_ = false;
  fin_s_ = ahora_s;
}

void DosificadorCo2::cortada(uint32_t ahora_s) {
  if (!dosificando_) return;
  olvidar_pulso();
  cerrar(ahora_s);
}

bool DosificadorCo2::admite_prueba(const EntradasCo2& e) const {
  if (bloqueada() || sobre_techo(e) || e.ventilando) return false;
  // Quien la acota al milisegundo es PruebaSalidas; aquí, con segundos enteros, no pasa de uno más.
  if (probando_) return e.ahora_s - prueba_desde_s_ <= PRUEBA_MAXIMA_CO2_S;
  return espera_s(e.ahora_s, e.param) == 0 &&
         segundos_hoy(e.ahora_s) + PRUEBA_MAXIMA_CO2_S <= max_dia_de(e.param);
}

void DosificadorCo2::anotar_prueba(bool abierta, uint32_t ahora_s) {
  if (abierta && !probando_) {
    prueba_desde_s_ = ahora_s;
    // Lo que suba ahora es de la prueba: el pulso anterior se queda sin comprobar.
    olvidar_pulso();
  } else if (!abierta && probando_) {
    segundos_ += std::max<uint32_t>(1, ahora_s - prueba_desde_s_);
    fin_s_ = ahora_s;
  }
  probando_ = abierta;
}

void DosificadorCo2::bloquear(CausaCo2 causa, uint32_t ahora_s) {
  causa_ = causa;
  bloqueada_desde_s_ = ahora_s;
}

void DosificadorCo2::no_guardado(uint32_t ahora_s) {
  if (dosificando_) cerrar(ahora_s);
  anotar_prueba(false, ahora_s);
  if (!bloqueada()) bloquear(CausaCo2::Ilegible, ahora_s);
}

void DosificadorCo2::desbloquear() {
  causa_ = CausaCo2::Ninguna;
  sin_subida_ = 0;
  evaluando_ = false;
}

Co2Guardado DosificadorCo2::guardado() const {
  Co2Guardado g;
  g.causa = causa_;
  // Lo que está en marcha se cuenta entero desde el principio.
  g.segundos = segundos_ + (dosificando_ ? pulso_s_ : 0) + (probando_ ? PRUEBA_MAXIMA_CO2_S : 0);
  g.dia = g.segundos > 0 ? dia_ : 0;
  g.sin_subida = sin_subida_;
  return g;
}

const char* DosificadorCo2::motivo_cerrada(const EntradasCo2& e) const {
  if (bloqueada()) return motivo::SIN_EFECTO;
  if (sobre_techo(e)) return motivo::CO2_ALTO;
  if (e.minimo_ppm <= 0) return motivo::SIN_REGULAR;
  if (!e.sensor_ok) return motivo::FALLO_SENSOR;
  if (dudosa(e)) return motivo::LECTURA_DUDOSA;
  if (!e.hora_valida) return motivo::SIN_HORA;
  if (!e.luz) return motivo::SIN_LUZ;
  if (tope_alcanzado(e.param, e.ahora_s)) return motivo::TOPE_DIARIO;
  if (e.co2_ppm >= e.minimo_ppm) return motivo::EN_CONSIGNA;
  if (e.ventilando) return motivo::VENTILANDO;
  return e.hay_extraccion ? motivo::REPOSO : motivo::SIN_EXTRACCION;
}

uint32_t DosificadorCo2::abierta_s(uint32_t ahora_s) const {
  return dosificando_ ? ahora_s - inicio_s_ : probando_ ? ahora_s - prueba_desde_s_ : 0;
}

uint32_t DosificadorCo2::segundos_hoy(uint32_t ahora_s) const {
  return segundos_ + abierta_s(ahora_s);
}

bool DosificadorCo2::tope_alcanzado(const ParamCo2& param, uint32_t ahora_s) const {
  if (dosificando_ || probando_) return false;
  return segundos_hoy(ahora_s) + pulso_de(param) > max_dia_de(param);
}

uint32_t DosificadorCo2::espera_s(uint32_t ahora_s, const ParamCo2& param) const {
  if (dosificando_ || probando_) return 0;
  const uint32_t pasado = ahora_s - fin_s_;
  const uint32_t pausa = pausa_de(param);
  return pasado < pausa ? pausa - pasado : 0;
}

void co2_a_json(const DosificadorCo2& d, const ParamCo2& param, uint32_t ahora_s,
                JsonObject destino) {
  destino["estado"] = d.bloqueada() ? "bloqueado" : d.dosificando() ? "dosificando" : "reposo";
  const char* causa = id_causa_co2(d.causa());
  if (causa != nullptr) {
    destino["causa"] = causa;
  } else {
    destino["causa"] = nullptr;
  }
  destino["abierta_s"] = d.abierta_s(ahora_s);
  destino["segundos_hoy"] = d.segundos_hoy(ahora_s);
  destino["max_dia_s"] = param.max_dia_s;
  destino["tope_diario"] = d.tope_alcanzado(param, ahora_s);
  if (param.caudal_l_h > 0) {
    destino["litros_hoy"] =
        std::round(d.segundos_hoy(ahora_s) * static_cast<double>(param.caudal_l_h) / 360.0) / 10.0;
  } else {
    destino["litros_hoy"] = nullptr;
  }
  destino["espera_s"] = d.bloqueada() ? 0 : d.espera_s(ahora_s, param);
  destino["pulsos_sin_subida"] = d.pulsos_sin_subida();
  destino["peligro"] = d.peligro();
}

}  // namespace setops
