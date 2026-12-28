#include "recuperacion_red.h"

#include <stdio.h>

#include "placa.h"

namespace setops {

namespace {

void sumar(uint32_t& cuenta) {
  if (cuenta < UINT32_MAX) cuenta++;
}

void avanzar(uint32_t& reloj_ms, uint32_t pasado_ms) {
  reloj_ms = reloj_ms > UINT32_MAX - pasado_ms ? UINT32_MAX : reloj_ms + pasado_ms;
}

bool permite_reinicio(const EstadoActuador& estado, bool puede_ir) {
  if (!estado.instalado) return true;
  return (puede_ir || !estado.encendido) && estado.bloqueo_restante_s == 0;
}

}  // namespace

const char* id_paso_red(PasoRed paso) {
  switch (paso) {
    case PasoRed::Reintento:
      return "reintento";
    case PasoRed::Radio:
      return "reinicio_radio";
    case PasoRed::Placa:
      return "reinicio_placa";
    case PasoRed::Arranque:
      return "arranque";
    case PasoRed::Ninguno:
      break;
  }
  return nullptr;
}

const char* clase_error_red(uint8_t codigo) {
  switch (codigo) {
    case 201:  // NO_AP_FOUND y sus variantes por seguridad o por señal
    case 210:
    case 211:
    case 212:
      return "red_no_vista";
    case 15:   // 4WAY_HANDSHAKE_TIMEOUT
    case 202:  // AUTH_FAIL
    case 204:  // HANDSHAKE_TIMEOUT
      return "clave_rechazada";
    case 200:  // BEACON_TIMEOUT
      return "senal_perdida";
    case 2:    // AUTH_EXPIRE
    case 3:    // AUTH_LEAVE
    case 4:    // ASSOC_EXPIRE
    case 5:    // ASSOC_TOOMANY
    case 6:    // NOT_AUTHED
    case 7:    // NOT_ASSOCED
    case 203:  // ASSOC_FAIL
    case 205:  // CONNECTION_FAIL
      return "router_rechaza";
    case ERROR_RED_NO_EMPIEZA:
      return "no_empieza";
    default:
      return "otro";
  }
}

std::string CaidaRed::serializar() const {
  char texto[96];
  snprintf(texto, sizeof texto, "1;%lu;%lu;%lu;%lu;%u;%u;%u;%u",
           static_cast<unsigned long>(reintentos), static_cast<unsigned long>(reinicios_radio),
           static_cast<unsigned long>(reinicios_placa), static_cast<unsigned long>(sin_red_s),
           static_cast<unsigned>(ultimo_error), static_cast<unsigned>(clientes_portal),
           static_cast<unsigned>(resuelta_con), reinicio_propio ? 1U : 0U);
  return texto;
}

bool CaidaRed::cargar(const char* texto) {
  if (texto == nullptr) return false;
  unsigned long n[4];
  unsigned m[4];
  int fin = 0;
  if (sscanf(texto, "1;%lu;%lu;%lu;%lu;%u;%u;%u;%u%n", &n[0], &n[1], &n[2], &n[3], &m[0], &m[1],
             &m[2], &m[3], &fin) != 8 ||
      texto[fin] != '\0' || m[0] > 255 || m[1] > 255 ||
      m[2] > static_cast<unsigned>(PasoRed::Arranque) || m[3] > 1) {
    return false;
  }
  reintentos = static_cast<uint32_t>(n[0]);
  reinicios_radio = static_cast<uint32_t>(n[1]);
  reinicios_placa = static_cast<uint32_t>(n[2]);
  sin_red_s = static_cast<uint32_t>(n[3]);
  ultimo_error = static_cast<uint8_t>(m[0]);
  clientes_portal = static_cast<uint8_t>(m[1]);
  resuelta_con = static_cast<PasoRed>(m[2]);
  reinicio_propio = m[3] == 1;
  return true;
}

uint32_t espera_reinicio_placa_ms(uint32_t veces) {
  uint32_t espera = REINICIO_PLACA_MS;
  for (uint32_t i = 0; i < veces && espera < REINICIO_PLACA_MAXIMO_MS; i++) espera *= 2;
  return espera < REINICIO_PLACA_MAXIMO_MS ? espera : REINICIO_PLACA_MAXIMO_MS;
}

bool reinicio_seguro(const SalidasControl& salidas) {
  if (!permite_reinicio(salidas.atomizador_a, false) ||
      !permite_reinicio(salidas.atomizador_b, false) ||
      !permite_reinicio(salidas.ventilador, true) ||
      !permite_reinicio(salidas.calentador, false)) {
    return false;
  }
  for (int i = 0; i < salidas.cuantas_extras && i < MAX_EXTRAS; i++) {
    const ActuadorExtra& extra = salidas.extras[i];
    const bool puede_ir = extra.funcion == Funcion::Luz || extra.funcion == Funcion::Extraccion ||
                          extra.funcion == Funcion::Recirculacion;
    if (!permite_reinicio(extra.estado, puede_ir)) return false;
  }
  return true;
}

void RecuperacionRed::restaurar(const CaidaRed& guardada) {
  hay_ultima_ = true;
  ultima_ = guardada;
  if (guardada.resuelta_con != PasoRed::Ninguno) return;
  abierta_ = true;
  actual_ = guardada;
  actual_.reinicio_propio = false;
  if (guardada.reinicio_propio) paso_ = PasoRed::Placa;
}

void RecuperacionRed::empezar_ultima() {
  hay_ultima_ = true;
  abierta_ = true;
  ultima_ = actual_;
  desde_guardado_ms_ = 0;
  guardar_ = true;
}

void RecuperacionRed::error(uint8_t codigo) {
  ultimo_error_ = codigo;
  actual_.ultimo_error = codigo;
  if (abierta_) ultima_ = actual_;
}

bool RecuperacionRed::toca_guardar() {
  const bool toca = guardar_;
  guardar_ = false;
  return toca;
}

AccionRed RecuperacionRed::atender(const EntradaRed& e) {
  const uint32_t pasado_ms = iniciada_ ? e.ahora_ms - anterior_ms_ : 0;
  iniciada_ = true;
  anterior_ms_ = e.ahora_ms;
  clientes_ = e.clientes_portal;

  if (e.conectada) {
    if (abierta_) {
      actual_.resuelta_con = paso_;
      ultima_ = actual_;
      abierta_ = false;
      guardar_ = true;
    }
    actual_ = CaidaRed();
    // Lo que se pierda desde ahora, si vuelve solo, será por la reconexión de siempre.
    paso_ = PasoRed::Reintento;
    sin_red_ms_ = 0;
    desde_intento_ms_ = desde_radio_ms_ = resto_ms_ = 0;
    return AccionRed::Nada;
  }
  if (!e.hay_credenciales) return AccionRed::Nada;

  sin_red_ms_ += pasado_ms;
  avanzar(desde_intento_ms_, pasado_ms);
  avanzar(desde_radio_ms_, pasado_ms);
  avanzar(desde_guardado_ms_, pasado_ms);
  resto_ms_ += pasado_ms;
  actual_.sin_red_s += resto_ms_ / 1000;
  resto_ms_ %= 1000;
  if (e.clientes_portal > actual_.clientes_portal) actual_.clientes_portal = e.clientes_portal;

  if (!abierta_ && sin_red_ms_ >= REINICIO_RADIO_MS) empezar_ultima();
  if (abierta_) {
    ultima_ = actual_;
    if (desde_guardado_ms_ >= GUARDAR_CAIDA_MS) {
      desde_guardado_ms_ = 0;
      guardar_ = true;
    }
  }

  // Con el portal abierto a mano alguien está cambiando la WiFi: se cierra solo a los 5 min.
  if (!e.portal_manual) {
    if (e.puede_reiniciar && sin_red_ms_ >= espera_reinicio_placa_ms(actual_.reinicios_placa)) {
      sumar(actual_.reinicios_placa);
      actual_.reinicio_propio = true;
      ultima_ = actual_;
      guardar_ = true;
      // El reinicio tarda un momento en llegar: que no se pida dos veces.
      sin_red_ms_ = 0;
      return AccionRed::ReiniciarPlaca;
    }
    const uint32_t espera_radio = e.clientes_portal > 0 ? REINICIO_RADIO_CON_CLIENTES_MS
                                  : actual_.reinicios_radio == 0 || desde_radio_ms_ == sin_red_ms_
                                      ? REINICIO_RADIO_MS
                                      : REPETIR_REINICIO_RADIO_MS;
    if (desde_radio_ms_ >= espera_radio) {
      desde_radio_ms_ = desde_intento_ms_ = 0;
      sumar(actual_.reinicios_radio);
      sumar(reinicios_radio_);
      paso_ = PasoRed::Radio;
      if (abierta_) ultima_ = actual_;
      return AccionRed::ReiniciarRadio;
    }
  }
  const uint32_t espera_intento =
      e.clientes_portal > 0 ? REINTENTO_RED_CON_CLIENTES_MS : REINTENTO_RED_MS;
  if (desde_intento_ms_ >= espera_intento && !(e.portal_manual && e.clientes_portal > 0)) {
    desde_intento_ms_ = 0;
    sumar(actual_.reintentos);
    sumar(reintentos_);
    // El primer intento tras reiniciar la radio lo da por bueno a ella, no a este.
    if (paso_ != PasoRed::Radio || desde_radio_ms_ >= 2 * REINTENTO_RED_MS) {
      paso_ = PasoRed::Reintento;
    }
    if (abierta_) ultima_ = actual_;
    return AccionRed::Reintentar;
  }
  return AccionRed::Nada;
}

void RecuperacionRed::rellenar(RedPlaca& red) const {
  red.hay_recuperacion = true;
  red.reintentos = reintentos_;
  red.reinicios_radio = reinicios_radio_;
  red.clientes_portal = clientes_;
  red.ultimo_error = ultimo_error_;
  red.hay_ultima_larga = hay_ultima_;
  red.ultima_larga = ultima_;
}

}  // namespace setops
