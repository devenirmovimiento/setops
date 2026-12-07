#include "rellenado.h"

namespace setops {

void BombaRellenado::restaurar(uint8_t guardado) {
  *this = BombaRellenado();
  if (guardado == 0) return;
  CausaBloqueo causa = CausaBloqueo::Reinicio;
  if (guardado == static_cast<uint8_t>(CausaBloqueo::SinNivel)) causa = CausaBloqueo::SinNivel;
  if (guardado == static_cast<uint8_t>(CausaBloqueo::LimiteDiario)) {
    causa = CausaBloqueo::LimiteDiario;
  }
  bloquear(causa, 0);
}

void BombaRellenado::bloquear(CausaBloqueo causa, uint32_t ahora_s) {
  estado_ = EstadoRellenado::Bloqueado;
  causa_ = causa;
  bloqueada_desde_s_ = ahora_s;
  hubo_fin_ = true;
  fin_s_ = ahora_s;
}

void BombaRellenado::terminar(uint32_t ahora_s) {
  estado_ = EstadoRellenado::Reposo;
  hubo_fin_ = true;
  fin_s_ = ahora_s;
}

bool BombaRellenado::actualizar(const EntradasRellenado& e) {
  const uint32_t ahora = e.ahora_s;
  if (estado_ == EstadoRellenado::Bloqueado) return false;
  if (estado_ == EstadoRellenado::Llenando) {
    if (!e.permiso || !e.sensor || e.agua_confirmada) {
      terminar(ahora);
      return false;
    }
    // Resta sin signo, como GuardaTiempo: aguanta el desbordamiento del reloj.
    if (ahora - inicio_s_ >= e.max_s) {
      bloquear(CausaBloqueo::SinNivel, ahora);
      return false;
    }
    return true;
  }
  if (!e.permiso || !e.sensor || !e.sin_agua) return false;
  if (espera_s(ahora, e.pausa_s) > 0) return false;
  uint32_t tope = e.dia_max > static_cast<uint32_t>(RELLENADOS_DIA_TOPE)
                      ? static_cast<uint32_t>(RELLENADOS_DIA_TOPE)
                      : e.dia_max;
  if (static_cast<uint32_t>(llenados_24h(ahora)) >= tope) {
    bloquear(CausaBloqueo::LimiteDiario, ahora);
    return false;
  }
  // Se apunta el inicio: el más viejo sale si ya no cabe (está fuera de la ventana por el tope).
  if (cuantos_ == RELLENADOS_DIA_TOPE) {
    for (int i = 1; i < RELLENADOS_DIA_TOPE; i++) inicios_[i - 1] = inicios_[i];
    cuantos_--;
  }
  inicios_[cuantos_++] = ahora;
  estado_ = EstadoRellenado::Llenando;
  inicio_s_ = ahora;
  return true;
}

void BombaRellenado::cortada_por_tiempo(uint32_t ahora_s) {
  if (estado_ == EstadoRellenado::Llenando) bloquear(CausaBloqueo::SinNivel, ahora_s);
}

void BombaRellenado::rearmar() {
  estado_ = EstadoRellenado::Reposo;
  causa_ = CausaBloqueo::Ninguna;
  cuantos_ = 0;
  // La espera entre llenados sigue contando desde el bloqueo: rearmar no la acorta.
}

uint8_t BombaRellenado::guardado() const {
  switch (estado_) {
    case EstadoRellenado::Reposo: return 0;
    case EstadoRellenado::Llenando: return RELLENADO_GUARDADO_LLENANDO;
    case EstadoRellenado::Bloqueado: return static_cast<uint8_t>(causa_);
  }
  return 0;
}

uint32_t BombaRellenado::llenando_s(uint32_t ahora_s) const {
  return estado_ == EstadoRellenado::Llenando ? ahora_s - inicio_s_ : 0;
}

int BombaRellenado::llenados_24h(uint32_t ahora_s) const {
  int n = 0;
  for (int i = 0; i < cuantos_; i++) {
    if (ahora_s - inicios_[i] < RELLENADO_VENTANA_S) n++;
  }
  return n;
}

uint32_t BombaRellenado::espera_s(uint32_t ahora_s, uint32_t pausa_s) const {
  if (!hubo_fin_ || estado_ == EstadoRellenado::Llenando) return 0;
  uint32_t pasado = ahora_s - fin_s_;
  return pasado < pausa_s ? pausa_s - pasado : 0;
}

const char* id_estado_rellenado(EstadoRellenado estado) {
  switch (estado) {
    case EstadoRellenado::Reposo: return "reposo";
    case EstadoRellenado::Llenando: return "llenando";
    case EstadoRellenado::Bloqueado: return "bloqueada";
  }
  return "reposo";
}

const char* id_causa_bloqueo(CausaBloqueo causa) {
  switch (causa) {
    case CausaBloqueo::Ninguna: return nullptr;
    case CausaBloqueo::SinNivel: return "sin_nivel";
    case CausaBloqueo::LimiteDiario: return "limite_diario";
    case CausaBloqueo::Reinicio: return "reinicio";
  }
  return nullptr;
}

void rellenado_a_json(const BombaRellenado& bomba, uint32_t ahora_s, uint32_t pausa_s,
                      JsonObject destino) {
  destino["estado"] = id_estado_rellenado(bomba.estado());
  const char* causa = bomba.bloqueada() ? id_causa_bloqueo(bomba.causa()) : nullptr;
  if (causa != nullptr) {
    destino["causa"] = causa;
  } else {
    destino["causa"] = nullptr;
  }
  destino["llenando_s"] = bomba.llenando_s(ahora_s);
  destino["llenados_24h"] = bomba.llenados_24h(ahora_s);
  destino["espera_s"] = bomba.bloqueada() ? 0 : bomba.espera_s(ahora_s, pausa_s);
}

}  // namespace setops
