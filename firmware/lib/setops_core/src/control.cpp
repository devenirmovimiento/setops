#include "control.h"

#include <algorithm>

namespace setops {

namespace {

uint32_t segundos(int valor) { return valor > 0 ? static_cast<uint32_t>(valor) : 0; }

EstadoActuador apagado(bool instalado, const char* motivo) {
  EstadoActuador estado;
  estado.instalado = instalado;
  estado.encendido = false;
  estado.motivo = motivo;
  return estado;
}

EstadoActuador foto(const GuardaTiempo& guarda, uint32_t ahora_s, const char* motivo) {
  EstadoActuador estado;
  estado.instalado = true;
  estado.encendido = guarda.encendido();
  estado.motivo = motivo;
  estado.encendido_s = guarda.encendido_s(ahora_s);
  estado.bloqueo_restante_s = guarda.bloqueo_restante_s(ahora_s);
  return estado;
}

// Quién manda en un actuador durante un ciclo: el lazo, una prueba de salida o la persona
// (modo manual).
enum class Mando { Lazo, PruebaEncendida, PruebaApagada, ManualEncendido, ManualApagado };

bool es_manual(Mando mando) {
  return mando == Mando::ManualEncendido || mando == Mando::ManualApagado;
}

Mando mando_de(const EntradasControl& entradas, Actuador actuador) {
  // La pausa de mantenimiento gana a todo: hay alguien con la caja abierta. Fuera de
  // servicio no: la caja está montada pero sin usar, que es justo cuando se comprueba el
  // cableado. El modo manual gana a la prueba (la API no deja probar una salida en manual).
  // La prueba enciende solo su salida, con sus mismos límites; el lazo sigue sin regular
  // nada y las demás siguen apagadas.
  if (entradas.en_pausa) return Mando::Lazo;
  switch (entradas.manual.de(indice_de(actuador))) {
    case ModoManual::Encendido: return Mando::ManualEncendido;
    case ModoManual::Apagado: return Mando::ManualApagado;
    case ModoManual::Auto: break;
  }
  if (entradas.prueba != actuador) return Mando::Lazo;
  return entradas.prueba_encendida ? Mando::PruebaEncendida : Mando::PruebaApagada;
}

// Una salida en modo manual que depende de un sensor (atomizadores y calentador): encendida
// si lo pide la persona, el sensor da lecturas, hay agua y (las de calor) no pasa del techo de
// temperatura; sin tiempo máximo y sin apuntar nada en el vigilante de efecto.
EstadoActuador decidir_manual(GuardaTiempo& guarda, const VigilanteEfecto& efecto, Mando mando,
                              bool sensor_ok, bool sin_agua, bool sobre_techo, uint32_t ahora_s) {
  const bool pide = mando == Mando::ManualEncendido;
  const bool encendido = pide && sensor_ok && !sin_agua && !sobre_techo;
  guarda.manual(encendido, ahora_s);
  const char* motivo = encendido   ? motivo::MANUAL
                       : !pide     ? motivo::MANUAL
                       : sin_agua  ? motivo::SIN_AGUA
                       : !sensor_ok ? motivo::FALLO_SENSOR
                                    : motivo::SOBRETEMPERATURA;
  EstadoActuador estado = foto(guarda, ahora_s, motivo);
  estado.sin_efecto = efecto.sin_efecto();
  estado.sin_efecto_desde_s = efecto.sin_efecto_desde_s();
  return estado;
}

// Atomizadores y calentador: actúan por histéresis sobre un sensor y se apagan si
// ese sensor falla. El bloqueo por tiempo máximo manda sobre lo demás, y el vigilante
// de efecto solo puede añadir apagado: nunca enciende ni acorta una pausa. Lo mismo la
// pausa de mantenimiento (`en_pausa`): no se pide nada, y los bloqueos y la cuenta de
// ciclos sin efecto siguen como estaban (la caja abierta no demuestra que el actuador
// tenga efecto, así que tampoco pone esa cuenta a cero).
// Con una prueba de salida (`mando`) no se miran ni el sensor ni la consigna, pero los dos
// bloqueos siguen mandando y el tiempo encendido cuenta para el máximo. La prueba no dice
// nada del efecto (puede ir sin sensor): el vigilante ni toma referencia ni cuenta ciclos.
// `motivo_parada` es el motivo de esa parada pedida por la persona (`pausa` o
// `fuera_de_servicio`), o nullptr si no hay ninguna.
// `en_reposo` (solo los atomizadores, entre dos ráfagas) también añade solo apagado: sigue
// haciendo falta (`pide`), así que ni es «en consigna» ni toca la cuenta del vigilante.
// `sin_agua` (solo los atomizadores, con el sensor de nivel del depósito) es otro apagado
// más, también para la prueba de salidas: no se pide nada y el vigilante se queda como
// estaba, porque un depósito vacío no dice nada del efecto del atomizador.
// `regula` es false con el lazo apagado en las consignas: quien llama ya no pide nada y aquí
// solo cambia el motivo del reposo (`sin_regular`, también si el sensor falla).
// `sobre_techo` (solo las salidas de calor) es el techo de temperatura del manual y de la
// prueba (TEMPERATURA_TECHO_MANUAL_C): apaga lo que pide la persona, nunca lo del lazo.
// `frenado` (desacuerdo.h): los dos sensores de clima no coinciden en esta variable y el segundo no
// pide. Otro apagado más, solo para lo que pide el lazo (ni la prueba ni el manual lo miran): sigue
// haciendo falta según el principal (`pide`), así que no es «en consigna», y el ciclo en curso deja
// de contar para `sin_efecto` (VigilanteEfecto::dudoso()).
EstadoActuador decidir_por_sensor(GuardaTiempo& guarda, VigilanteEfecto& efecto, bool sensor_ok,
                                  bool regula, bool pide, const char* motivo_parada, bool en_reposo,
                                  bool sin_agua, bool sobre_techo, bool frenado, Mando mando,
                                  double valor,
                                  double subida_minima, uint32_t ahora_s, uint32_t maximo_s,
                                  uint32_t pausa_s) {
  const bool en_pausa = motivo_parada != nullptr;
  bool permitido = efecto.permite(ahora_s);
  if (es_manual(mando)) {
    return decidir_manual(guarda, efecto, mando, sensor_ok, sin_agua, sobre_techo, ahora_s);
  }
  bool estaba_bloqueado = guarda.bloqueado();
  bool en_prueba = mando != Mando::Lazo;
  const bool prueba_sobre_techo = mando == Mando::PruebaEncendida && sobre_techo;
  bool pedido = !sin_agua && (en_prueba ? mando == Mando::PruebaEncendida && !sobre_techo
                                        : sensor_ok && pide && !en_pausa && !en_reposo &&
                                              !frenado);
  bool encendido = guarda.actualizar(pedido && permitido, ahora_s, maximo_s, pausa_s);
  if (en_prueba) {
    // Nada que apuntar en el vigilante.
  } else if (encendido) {
    efecto.encendido(valor);
  } else if (!estaba_bloqueado && guarda.bloqueado()) {
    // Solo se agota el máximo con el actuador pedido, es decir, con el sensor bien.
    efecto.agotado(valor, ahora_s, subida_minima);
  } else if (sensor_ok && pide && frenado && !en_pausa) {
    efecto.dudoso();
  } else if (sensor_ok && !pide && !en_pausa) {
    efecto.en_consigna();
  }
  const char* motivo = encendido ? (en_prueba ? motivo::PRUEBA : motivo::BAJO_CONSIGNA)
                       : en_pausa           ? motivo_parada
                       : sin_agua           ? motivo::SIN_AGUA
                       : prueba_sobre_techo ? motivo::SOBRETEMPERATURA
                       : efecto.bloqueado() ? motivo::SIN_EFECTO
                       : guarda.bloqueado() ? motivo::TIEMPO_MAXIMO
                       : en_prueba          ? motivo::PRUEBA
                       : !regula            ? motivo::SIN_REGULAR
                       : !sensor_ok         ? motivo::FALLO_SENSOR
                       : pide && frenado    ? motivo::SENSORES_EN_DESACUERDO
                       : pide && en_reposo  ? motivo::REPOSO
                                            : motivo::EN_CONSIGNA;
  EstadoActuador estado = foto(guarda, ahora_s, motivo);
  // Lo que falta para poder encender: el mayor de los dos bloqueos.
  uint32_t resto = efecto.bloqueo_restante_s(ahora_s);
  if (resto > estado.bloqueo_restante_s) estado.bloqueo_restante_s = resto;
  estado.sin_efecto = efecto.sin_efecto();
  estado.sin_efecto_desde_s = efecto.sin_efecto_desde_s();
  return estado;
}

// Histéresis de una variable que hay que subir: pide por debajo de objetivo − banda
// y deja de pedir al llegar a objetivo + banda.
void histeresis(bool& pide, double valor, double objetivo, double banda) {
  if (valor < objetivo - banda) {
    pide = true;
  } else if (valor >= objetivo + banda) {
    pide = false;
  }
}

// Con el autoajuste de la ráfaga la humedad deja de pedirse al llegar al objetivo: la niebla
// que ya va camino del sensor pone el resto.
void histeresis_hasta_objetivo(bool& pide, double valor, double objetivo, double banda) {
  if (valor < objetivo - banda) {
    pide = true;
  } else if (valor >= objetivo) {
    pide = false;
  }
}

// El atomizador nebuliza porque lo decide el lazo (no a mano ni por una prueba).
bool nebuliza_por_el_lazo(const EstadoActuador& a) {
  return a.encendido && a.motivo != motivo::MANUAL && a.motivo != motivo::PRUEBA;
}

bool nebuliza_por_otro(const EstadoActuador& a) {
  return a.encendido && (a.motivo == motivo::MANUAL || a.motivo == motivo::PRUEBA);
}

}  // namespace

bool GuardaTiempo::actualizar(bool pedido, uint32_t ahora_s, uint32_t maximo_s,
                              uint32_t pausa_s) {
  pausa_s_ = pausa_s;
  if (bloqueado_) {
    if (ahora_s - apagado_desde_s_ < pausa_s) return false;
    bloqueado_ = false;
    acumulado_s_ = 0;
  }
  if (manual_) {
    // Vuelve del modo manual: desde apagado, con el tiempo a cero y sin bloqueo.
    manual_ = false;
    encendido_ = false;
    acumulado_s_ = 0;
    apagado_desde_s_ = ahora_s;
  }
  if (!pedido) {
    apagar(ahora_s);
    return false;
  }
  if (!encendido_) {
    // Solo una pausa completa apagado pone el contador a cero.
    if (ahora_s - apagado_desde_s_ >= pausa_s) acumulado_s_ = 0;
    encendido_ = true;
    tramo_desde_s_ = ahora_s;
  }
  if (acumulado_s_ + (ahora_s - tramo_desde_s_) >= maximo_s) {
    apagar(ahora_s);
    bloqueado_ = true;
    return false;
  }
  return true;
}

void GuardaTiempo::manual(bool encendido, uint32_t ahora_s) {
  manual_ = true;
  bloqueado_ = false;
  acumulado_s_ = 0;
  if (encendido && !encendido_) {
    encendido_ = true;
    tramo_desde_s_ = ahora_s;
  } else if (!encendido && encendido_) {
    encendido_ = false;
    apagado_desde_s_ = ahora_s;
  }
}

void GuardaTiempo::apagar(uint32_t ahora_s) {
  if (!encendido_) return;
  acumulado_s_ += ahora_s - tramo_desde_s_;
  encendido_ = false;
  apagado_desde_s_ = ahora_s;
}

uint32_t GuardaTiempo::encendido_s(uint32_t ahora_s) const {
  return encendido_ ? ahora_s - tramo_desde_s_ : 0;
}

uint32_t GuardaTiempo::bloqueo_restante_s(uint32_t ahora_s) const {
  if (!bloqueado_) return 0;
  uint32_t pasado = ahora_s - apagado_desde_s_;
  return pasado < pausa_s_ ? pausa_s_ - pasado : 0;
}

void PausaMantenimiento::empezar(uint32_t ahora_s, uint32_t duracion_s) {
  if (duracion_s <= restante_s(ahora_s)) return;
  hay_ = true;
  desde_s_ = ahora_s;
  duracion_s_ = duracion_s;
}

void PausaMantenimiento::terminar() { hay_ = false; }

uint32_t PausaMantenimiento::restante_s(uint32_t ahora_s) const {
  if (!hay_) return 0;
  // Con la resta sin signo aguanta el desbordamiento del reloj, como GuardaTiempo.
  uint32_t pasado = ahora_s - desde_s_;
  return pasado < duracion_s_ ? duracion_s_ - pasado : 0;
}

void Rafagas::preparar(bool activas, uint32_t ahora_s, uint32_t reposo_s) {
  if (!activas) {
    en_rafaga_ = false;
    en_reposo_ = false;
    return;
  }
  // Resta sin signo, como GuardaTiempo: aguanta el desbordamiento del reloj. Si bajan
  // `reposo_s` a mitad de un reposo, vale el valor nuevo.
  if (en_reposo_ && ahora_s - desde_s_ >= reposo_s) en_reposo_ = false;
}

void Rafagas::decidir(bool pide, uint32_t ahora_s, uint32_t rafaga_s, uint32_t reposo_s) {
  if (reposo_s == 0 || !pide) {
    // Sin ráfagas, o la humedad ya llegó: no hay nada que esperar.
    en_rafaga_ = false;
    en_reposo_ = false;
    return;
  }
  if (en_reposo_) return;
  if (!en_rafaga_) {
    en_rafaga_ = true;
    desde_s_ = ahora_s;
  } else if (ahora_s - desde_s_ >= rafaga_s) {
    en_rafaga_ = false;
    en_reposo_ = true;
    desde_s_ = ahora_s;
  }
}

void Rafagas::atomizando(bool alguno_encendido) {
  if (!alguno_encendido) en_rafaga_ = false;
}

bool VigilanteEfecto::permite(uint32_t ahora_s) {
  if (bloqueado_ && ahora_s - bloqueo_desde_s_ >= BLOQUEO_SIN_EFECTO_S) {
    // Un ciclo de prueba, con referencia nueva: si no sube, otro bloqueo largo.
    bloqueado_ = false;
    ciclos_ = CICLOS_SIN_EFECTO - 1;
    hay_referencia_ = false;
  }
  return !bloqueado_;
}

void VigilanteEfecto::encendido(double valor) {
  if (hay_referencia_) return;
  hay_referencia_ = true;
  referencia_ = valor;
}

void VigilanteEfecto::agotado(double valor, uint32_t ahora_s, double subida_minima) {
  if (dudoso_) {
    // Un ciclo con un encendido quitado por el desacuerdo de los sensores no demuestra nada.
    dudoso_ = false;
    hay_referencia_ = false;
    return;
  }
  if (hay_referencia_ && valor - referencia_ >= subida_minima) {
    reiniciar();
    return;
  }
  if (++ciclos_ < CICLOS_SIN_EFECTO) return;
  bloqueado_ = true;
  bloqueo_desde_s_ = ahora_s;
  if (!sin_efecto_) {
    sin_efecto_ = true;
    sin_efecto_desde_s_ = ahora_s;
  }
}

void VigilanteEfecto::en_consigna() {
  if (!bloqueado_) reiniciar();
}

void VigilanteEfecto::dudoso() {
  dudoso_ = true;
  hay_referencia_ = false;
}

void VigilanteEfecto::reiniciar() { *this = VigilanteEfecto(); }

uint32_t VigilanteEfecto::bloqueo_restante_s(uint32_t ahora_s) const {
  if (!bloqueado_) return 0;
  uint32_t pasado = ahora_s - bloqueo_desde_s_;
  return pasado < BLOQUEO_SIN_EFECTO_S ? BLOQUEO_SIN_EFECTO_S - pasado : 0;
}

void VigilanteMaximo::decidir(bool hay, bool mide, double valor, double maximo, double vuelta,
                              uint32_t ahora_s) {
  if (!hay) {
    *this = VigilanteMaximo();
    return;
  }
  efecto_.permite(ahora_s);  // termina el bloqueo que ya haya cumplido
  if (!mide) {
    // No demuestra nada: la cuenta sin efecto se queda como estaba.
    alta_ = false;
    return;
  }
  if (valor > maximo) {
    alta_ = true;
  } else if (valor <= vuelta) {
    alta_ = false;
  }
  if (!alta_) {
    acumulado_s_ = 0;
    bajando_ = false;
    efecto_.en_consigna();
  }
}

void VigilanteMaximo::anotar(bool bajando, double valor, uint32_t ahora_s, uint32_t ciclo_s,
                             double bajada_minima) {
  if (bajando_) acumulado_s_ += ahora_s - tramo_desde_s_;
  tramo_desde_s_ = ahora_s;
  bajando_ = bajando && pide();
  if (bajando_) efecto_.encendido(-valor);
  if (pide() && acumulado_s_ > 0 && acumulado_s_ >= ciclo_s) {
    acumulado_s_ = 0;
    efecto_.agotado(-valor, ahora_s, bajada_minima);
    if (efecto_.bloqueado()) bajando_ = false;
  }
}

EstadoMaximo VigilanteMaximo::estado() const {
  EstadoMaximo estado;
  estado.sin_efecto = efecto_.sin_efecto();
  estado.sin_efecto_desde_s = efecto_.sin_efecto_desde_s();
  return estado;
}

void volcar_actuadores(const SalidasControl& salidas, Instantanea& foto) {
  foto.atomizador_a = salidas.atomizador_a;
  foto.atomizador_b = salidas.atomizador_b;
  foto.ventilador = salidas.ventilador;
  foto.ventilador_potencia_pct = salidas.ventilador_potencia_pct;
  foto.calentador = salidas.calentador;
  foto.cuantas_extras = salidas.cuantas_extras;
  for (int i = 0; i < MAX_EXTRAS; i++) foto.extras[i] = salidas.extras[i];
  foto.humedad_maxima = salidas.humedad_maxima;
  foto.temperatura_maxima = salidas.temperatura_maxima;
  foto.humedad_objetivo = salidas.humedad_objetivo;
  foto.aire_exterior = salidas.aire_exterior;
  foto.desacuerdo_clima = salidas.desacuerdo_clima;
}

LazoControl::LazoControl() {
  // Hasta el primer ciclo no hay lecturas: todo apagado.
  salidas_.atomizador_a = apagado(true, motivo::FALLO_SENSOR);
  salidas_.atomizador_b = apagado(true, motivo::FALLO_SENSOR);
  salidas_.ventilador = apagado(true, motivo::FALLO_SENSOR);
  salidas_.calentador = apagado(true, motivo::FALLO_SENSOR);
}

void LazoControl::configurar_extras(const ConfigExtraLazo* extras, int cuantas) {
  if (cuantas < 0) cuantas = 0;
  if (cuantas > MAX_EXTRAS) cuantas = MAX_EXTRAS;
  cuantas_extras_ = cuantas;
  salidas_.cuantas_extras = cuantas;
  for (int i = 0; i < MAX_EXTRAS; i++) {
    config_extras_[i] = i < cuantas ? extras[i] : ConfigExtraLazo();
    guarda_extras_[i] = GuardaTiempo();
    efecto_extras_[i] = VigilanteEfecto();
    ActuadorExtra& extra = salidas_.extras[i];
    extra = ActuadorExtra();
    if (i >= cuantas) continue;
    extra.id = config_extras_[i].id.c_str();
    extra.funcion = config_extras_[i].funcion;
    extra.calienta = config_extras_[i].calienta;
    extra.estado = apagado(config_extras_[i].instalada, config_extras_[i].instalada
                                                            ? motivo::FALLO_SENSOR
                                                            : motivo::NO_INSTALADO);
  }
}

void LazoControl::sin_instalar(int i, uint32_t ahora_s, uint32_t maximo_s, uint32_t pausa_s) {
  efecto_extras_[i].reiniciar();
  guarda_extras_[i].actualizar(false, ahora_s, maximo_s, pausa_s);
  salidas_.extras[i].estado = apagado(false, motivo::NO_INSTALADO);
  salidas_.extras[i].potencia_pct = 0;
}

int LazoControl::potencia_extra(int i, const EntradasControl& entradas) const {
  if (!salidas_.extras[i].estado.encendido) return 0;
  return config_extras_[i].regulable ? potencia_de(entradas.funciones, config_extras_[i].id)
                                     : VENTILADOR_POTENCIA_MAXIMA_PCT;
}

const SalidasControl& LazoControl::actualizar(const EntradasControl& entradas,
                                              const Consignas& consignas_dia) {
  // Con el ciclo día y noche, las del tramo en vigor; sin hora de pared, las de día. Todo lo
  // demás (tiempos máximos, pausas, vigilantes) sigue igual con las que toquen.
  // Una copia: en modo `vpd` su `humedad_objetivo_pct` pasa a ser la humedad equivalente.
  Consignas consignas = consignas_en_vigor(consignas_dia, entradas.funciones.ciclo,
                                           entradas.hora_valida, entradas.minuto_del_dia);
  const uint32_t ahora = entradas.ahora_s;
  // Humedad por VPD (vpd.h): la humedad objetivo de este ciclo sale del VPD pedido y de la
  // temperatura del SHT45, suavizada. A partir de aquí es una consigna de humedad como otra, ya
  // dentro de sus rangos: la histéresis, las ráfagas, el autoajuste, el máximo y todas las
  // salvaguardas la tratan igual. Sin lecturas no hay objetivo, y la niebla está apagada por
  // `fallo_sensor` como siempre.
  if (entradas.sht45_ok) {
    temperatura_vpd_.anotar(entradas.temperatura_c, ahora);
  } else {
    temperatura_vpd_.olvidar();
  }
  salidas_.humedad_objetivo =
      objetivo_humedad(consignas, temperatura_vpd_.hay(), temperatura_vpd_.valor());
  if (salidas_.humedad_objetivo.hay) {
    consignas.humedad_objetivo_pct = salidas_.humedad_objetivo.objetivo_pct;
  }
  // Los ids apuntan a la configuración de este lazo (también si se copió de otro).
  for (int i = 0; i < cuantas_extras_; i++) salidas_.extras[i].id = config_extras_[i].id.c_str();
  const uint32_t pausa = segundos(consignas.max_pausa_s);
  // Fuera de servicio es, para el lazo, una pausa sin final y con otro motivo.
  const bool en_pausa = entradas.en_pausa || entradas.fuera_de_servicio;
  const char* motivo_parada = entradas.fuera_de_servicio ? motivo::FUERA_DE_SERVICIO
                              : entradas.en_pausa        ? motivo::PAUSA
                                                         : nullptr;

  // Humedad y temperatura salen del SHT45. Sin él no se pide nada, y al volver se
  // decide de nuevo desde apagado. Igual durante la pausa de mantenimiento.
  // Entre dos ráfagas de niebla la humedad no se mira: se espera a que la niebla se
  // reparta y se decide al acabar el reposo. Con `reposo_s` a 0 nunca hay reposo.
  // La ráfaga y el reposo son de la caja (ajustes), iguales de día y de noche.
  const uint32_t rafaga = segundos(entradas.atomizadores_rafaga_s);
  const bool autoajuste = entradas.autoajuste_rafaga;
  // Con el autoajuste siempre hay reposo: si `reposo_s` es 0, REPOSO_AUTO_S. Y siempre por
  // debajo de la pausa de seguridad de las consignas en vigor (la misma regla que validan
  // /api/ajustes, /api/consignas y el ciclo de noche).
  const uint32_t reposo_maximo = pausa > 1 ? pausa - 1 : 0;
  const uint32_t reposo =
      std::min<uint32_t>(autoajuste && entradas.atomizadores_reposo_s <= 0
                             ? REPOSO_AUTO_S
                             : segundos(entradas.atomizadores_reposo_s),
                         reposo_maximo);
  // Sin ningún atomizador instalado no hay nada que nebulice: ni ráfagas ni autoajuste.
  bool hay_humedad = entradas.atomizador_a_instalado || entradas.atomizador_b_instalado;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion == Funcion::Humedad && config_extras_[i].instalada) {
      hay_humedad = true;
    }
  }
  // Con el lazo de la humedad apagado, tampoco: nada nebuliza por él.
  hay_humedad = hay_humedad && consignas.regula_humedad;
  const bool scd40_ok = entradas.scd40_instalado && entradas.scd40_ok;
  const bool con_ajuste =
      autoajuste && entradas.sht45_ok && !en_pausa && reposo > 0 && hay_humedad;
  if (con_ajuste) {
    // Lo que hicieron los atomizadores desde el ciclo anterior. Encendidos a mano o por una
    // prueba, la medida no vale.
    bool por_otro =
        nebuliza_por_otro(salidas_.atomizador_a) || nebuliza_por_otro(salidas_.atomizador_b);
    bool por_el_lazo =
        nebuliza_por_el_lazo(salidas_.atomizador_a) || nebuliza_por_el_lazo(salidas_.atomizador_b);
    for (int i = 0; i < cuantas_extras_; i++) {
      if (config_extras_[i].funcion != Funcion::Humedad) continue;
      por_otro = por_otro || nebuliza_por_otro(salidas_.extras[i].estado);
      por_el_lazo = por_el_lazo || nebuliza_por_el_lazo(salidas_.extras[i].estado);
    }
    // Con un ventilador de extracción en marcha (la renovación del arranque y las periódicas,
    // el CO2, a mano o en prueba) la caja se seca mientras se mide y la subida sale de menos:
    // de ese ciclo tampoco se aprende. La ráfaga en curso sigue con su duración.
    bool extrayendo = salidas_.ventilador.encendido;
    for (int i = 0; i < cuantas_extras_; i++) {
      if (config_extras_[i].funcion != Funcion::Extraccion) continue;
      extrayendo = extrayendo || salidas_.extras[i].estado.encendido;
    }
    // El deshumidificador también seca, y el frío condensa (o moja, si es evaporativo).
    for (int i = 0; i < cuantas_extras_; i++) {
      if (config_extras_[i].funcion != Funcion::Secado && config_extras_[i].funcion != Funcion::Frio) {
        continue;
      }
      extrayendo = extrayendo || salidas_.extras[i].estado.encendido;
    }
    if (por_otro || extrayendo) {
      autoajuste_.cancelar();
    } else {
      autoajuste_.observar(entradas.humedad_pct, por_el_lazo, ahora, reposo);
    }
  } else {
    autoajuste_.cancelar();
  }
  rafagas_.preparar(entradas.sht45_ok && !en_pausa && reposo > 0 && hay_humedad, ahora, reposo);
  if (entradas.sht45_ok && !en_pausa) {
    if (!hay_humedad) {
      pide_humedad_ = false;
    } else if (!rafagas_.en_reposo()) {
      if (autoajuste) {
        histeresis_hasta_objetivo(pide_humedad_, entradas.humedad_pct,
                                  consignas.humedad_objetivo_pct, consignas.humedad_banda_pct);
      } else {
        histeresis(pide_humedad_, entradas.humedad_pct, consignas.humedad_objetivo_pct,
                   consignas.humedad_banda_pct);
      }
    }
    if (consignas.regula_temperatura) {
      histeresis(pide_calor_, entradas.temperatura_c, consignas.temperatura_objetivo_c,
                 consignas.temperatura_banda_c);
    } else {
      pide_calor_ = false;
    }
  } else {
    pide_humedad_ = false;
    pide_calor_ = false;
  }

  // Máximos de humedad y de temperatura: por encima, la extracción ventila (más abajo). Sin pelea
  // entre lazos: hasta que la medida vuelve, lo que la sube no pide nada, tampoco a mitad de un
  // reposo de la niebla (que no la mira) ni si el ciclo día y noche cambia las consignas.
  const bool mide_clima = entradas.sht45_ok && !en_pausa;
  maximo_humedad_.decidir(consignas.hay_humedad_maxima(), mide_clima, entradas.humedad_pct,
                          consignas.humedad_maxima_pct, humedad_de_vuelta(consignas), ahora);
  maximo_temperatura_.decidir(consignas.hay_temperatura_maxima(), mide_clima,
                              entradas.temperatura_c, consignas.temperatura_maxima_c,
                              temperatura_de_vuelta(consignas), ahora);
  if (maximo_humedad_.alta()) pide_humedad_ = false;
  if (maximo_temperatura_.alta()) pide_calor_ = false;
  // El aire de fuera (aire_exterior.h): con lectura exterior válida, si ventilar bajaría cada medida.
  // Solo lo miran los dos máximos, más abajo. Sin ella, o sin el SHT45, no hay comparación: lo de
  // siempre.
  EstadoExterior exterior;
  exterior.hay = entradas.exterior_ok && entradas.sht45_ok;
  if (exterior.hay) {
    exterior.humedad_absoluta_g_m3 =
        humedad_absoluta_g_m3(entradas.exterior_temperatura_c, entradas.exterior_humedad_pct);
    exterior.interior_humedad_absoluta_g_m3 =
        humedad_absoluta_g_m3(entradas.temperatura_c, entradas.humedad_pct);
    exterior_humedad_.comparar(exterior.interior_humedad_absoluta_g_m3,
                               exterior.humedad_absoluta_g_m3,
                               aire_exterior::MARGEN_HUMEDAD_G_M3,
                               aire_exterior::HISTERESIS_HUMEDAD_G_M3);
    exterior_temperatura_.comparar(entradas.temperatura_c, entradas.exterior_temperatura_c,
                                   aire_exterior::MARGEN_TEMPERATURA_C,
                                   aire_exterior::HISTERESIS_TEMPERATURA_C);
  } else {
    exterior_humedad_.olvidar();
    exterior_temperatura_.olvidar();
  }
  fuera_no_seca_ = exterior_humedad_.no_ayuda();
  fuera_no_enfria_ = exterior_temperatura_.no_ayuda();
  exterior.ventilar_seca = !fuera_no_seca_;
  exterior.ventilar_enfria = !fuera_no_enfria_;
  salidas_.aire_exterior = exterior;
  // Suelo fijo del frío. Sin lecturas se queda como estaba: el lazo ya no enfría.
  if (entradas.sht45_ok) {
    if (entradas.temperatura_c <= FRIO_SUELO_C) {
      bajo_suelo_frio_ = true;
    } else if (entradas.temperatura_c > FRIO_SUELO_C + HISTERESIS_SUELO_FRIO_C) {
      bajo_suelo_frio_ = false;
    }
  }
  // El calentador espera a que el compresor del frío cumpla su mínimo encendido (un cambio de
  // consignas puede pedir calor justo después de enfriar). A mano o en prueba no espera: se apaga
  // el frío.
  if (mide_clima && !bajo_suelo_frio_ && frio_en_minimo(ahora)) pide_calor_ = false;

  // Los dos sensores de clima de la caja (desacuerdo.h). Con lectura válida de los dos se compara
  // cada variable por su lado; en desacuerdo sostenido, lo que la sube solo enciende si además el
  // segundo está por debajo del objetivo (el mismo del principal, también en modo `vpd`), y se
  // apaga en cuanto el segundo llega al punto de apagado. Solo quita encendidos a lo que pide el
  // lazo: `pide_humedad_` y `pide_calor_` siguen siendo los del principal. Sin el segundo, o sin el
  // principal, no hay comparación: lo de siempre.
  EstadoDesacuerdo desacuerdo;
  desacuerdo.hay = entradas.segundo_ok && entradas.sht45_ok;
  if (desacuerdo.hay) {
    const double umbral_humedad =
        desacuerdo::umbral_humedad_pct(entradas.modelo_clima, entradas.segundo_modelo,
                                       entradas.humedad_pct, entradas.segundo_humedad_pct);
    const double umbral_temperatura =
        desacuerdo::umbral_temperatura_c(entradas.modelo_clima, entradas.segundo_modelo);
    desacuerdo_humedad_.comparar(entradas.humedad_pct, entradas.segundo_humedad_pct,
                                 umbral_humedad, desacuerdo::HISTERESIS_HUMEDAD_PCT, ahora);
    desacuerdo_temperatura_.comparar(entradas.temperatura_c, entradas.segundo_temperatura_c,
                                     umbral_temperatura, desacuerdo::HISTERESIS_TEMPERATURA_C,
                                     ahora);
    desacuerdo.humedad.diferencia =
        static_cast<float>(entradas.segundo_humedad_pct - entradas.humedad_pct);
    desacuerdo.humedad.umbral = static_cast<float>(umbral_humedad);
    desacuerdo.temperatura.diferencia =
        static_cast<float>(entradas.segundo_temperatura_c - entradas.temperatura_c);
    desacuerdo.temperatura.umbral = static_cast<float>(umbral_temperatura);
  } else {
    desacuerdo_humedad_.olvidar();
    desacuerdo_temperatura_.olvidar();
  }
  if (desacuerdo.hay && !en_pausa) {
    // Como el principal: entre dos ráfagas la humedad no se mira, y con el autoajuste el punto de
    // apagado es el objetivo.
    if (!hay_humedad) {
      segundo_pide_humedad_.olvidar();
    } else if (!rafagas_.en_reposo()) {
      segundo_pide_humedad_.mirar(entradas.segundo_humedad_pct, consignas.humedad_objetivo_pct,
                                  autoajuste ? consignas.humedad_objetivo_pct
                                             : consignas.humedad_objetivo_pct +
                                                   consignas.humedad_banda_pct);
    }
    if (consignas.regula_temperatura) {
      segundo_pide_calor_.mirar(entradas.segundo_temperatura_c, consignas.temperatura_objetivo_c,
                                consignas.temperatura_objetivo_c + consignas.temperatura_banda_c);
    } else {
      segundo_pide_calor_.olvidar();
    }
  } else {
    segundo_pide_humedad_.olvidar();
    segundo_pide_calor_.olvidar();
  }
  desacuerdo.humedad.en_desacuerdo = desacuerdo_humedad_.en_desacuerdo();
  desacuerdo.temperatura.en_desacuerdo = desacuerdo_temperatura_.en_desacuerdo();
  const bool frena_humedad =
      desacuerdo.humedad.en_desacuerdo && pide_humedad_ && !segundo_pide_humedad_.pide();
  const bool frena_calor =
      desacuerdo.temperatura.en_desacuerdo && pide_calor_ && !segundo_pide_calor_.pide();
  desacuerdo.humedad.frena = frena_humedad;
  desacuerdo.temperatura.frena = frena_calor;
  salidas_.desacuerdo_clima = desacuerdo;
  // Lo que se pide a la niebla en este ciclo: nunca más que lo que pide el principal.
  const bool pide_niebla = pide_humedad_ && !frena_humedad;

  // Con el autoajuste, la duración de cada ráfaga se calcula al empezarla.
  uint32_t rafaga_ahora = rafaga;
  if (con_ajuste) {
    if (pide_niebla && !rafagas_.en_rafaga() && !rafagas_.en_reposo()) {
      rafaga_ahora = autoajuste_.empezar(entradas.humedad_pct, consignas.humedad_objetivo_pct,
                                         rafaga, ahora);
    } else if (autoajuste_.rafaga_s() > 0) {
      rafaga_ahora = std::min(rafaga, autoajuste_.rafaga_s());
    }
  }
  rafagas_.decidir(pide_niebla, ahora, rafaga_ahora, reposo);
  const bool en_reposo = rafagas_.en_reposo();

  const uint32_t max_atomizadores = segundos(consignas.max_atomizadores_s);
  // Una de las de siempre que la caja no lleva: apagada, sin vigilante, y su guarda cuenta el
  // tiempo apagado como cualquier otra.
  auto ausente = [&](GuardaTiempo& guarda, VigilanteEfecto* efecto, uint32_t maximo) {
    if (efecto != nullptr) efecto->reiniciar();
    guarda.actualizar(false, ahora, maximo, pausa);
    return apagado(false, motivo::NO_INSTALADO);
  };
  if (entradas.atomizador_a_instalado) {
    salidas_.atomizador_a = decidir_por_sensor(
        guarda_atomizador_a_, efecto_atomizador_a_, entradas.sht45_ok,
        consignas.regula_humedad, pide_humedad_,
        motivo_parada, en_reposo, entradas.sin_agua, false, frena_humedad,
        mando_de(entradas, Actuador::AtomizadorA), entradas.humedad_pct,
        SUBIDA_MINIMA_HUMEDAD_PCT, ahora, max_atomizadores, pausa);
  } else {
    salidas_.atomizador_a = ausente(guarda_atomizador_a_, &efecto_atomizador_a_, max_atomizadores);
  }
  if (entradas.atomizador_b_instalado) {
    salidas_.atomizador_b = decidir_por_sensor(
        guarda_atomizador_b_, efecto_atomizador_b_, entradas.sht45_ok,
        consignas.regula_humedad, pide_humedad_,
        motivo_parada, en_reposo, entradas.sin_agua, false, frena_humedad,
        mando_de(entradas, Actuador::AtomizadorB), entradas.humedad_pct,
        SUBIDA_MINIMA_HUMEDAD_PCT, ahora, max_atomizadores, pausa);
  } else {
    salidas_.atomizador_b = ausente(guarda_atomizador_b_, &efecto_atomizador_b_, max_atomizadores);
  }
  bool atomizando = salidas_.atomizador_a.encendido || salidas_.atomizador_b.encendido;
  // Los atomizadores añadidos: la misma decisión (histéresis, ráfagas, agua), cada uno con su
  // tiempo máximo y su vigilante.
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Humedad) continue;
    if (!config_extras_[i].instalada) {
      sin_instalar(i, ahora, max_atomizadores, pausa);
      continue;
    }
    ActuadorExtra& extra = salidas_.extras[i];
    extra.estado = decidir_por_sensor(
        guarda_extras_[i], efecto_extras_[i], entradas.sht45_ok,
        consignas.regula_humedad, pide_humedad_, motivo_parada,
        en_reposo, entradas.sin_agua, false, frena_humedad,
        mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i)),
        entradas.humedad_pct, SUBIDA_MINIMA_HUMEDAD_PCT, ahora, max_atomizadores, pausa);
    atomizando = atomizando || extra.estado.encendido;
  }
  rafagas_.atomizando(atomizando);

  // Techo de las salidas de calor a mano o en prueba. Sin lecturas se queda como estaba (el
  // manual ya está apagado por el sensor, y la prueba no tiene temperatura que mirar).
  if (entradas.sht45_ok) {
    if (entradas.temperatura_c > TEMPERATURA_TECHO_MANUAL_C) {
      sobre_techo_ = true;
    } else if (entradas.temperatura_c < TEMPERATURA_TECHO_MANUAL_C - HISTERESIS_TECHO_MANUAL_C) {
      sobre_techo_ = false;
    }
  }
  const bool sobre_techo = entradas.sht45_ok && sobre_techo_;
  if (entradas.calentador_instalado) {
    salidas_.calentador = decidir_por_sensor(
        guarda_calentador_, efecto_calentador_, entradas.sht45_ok,
        consignas.regula_temperatura, pide_calor_, motivo_parada,
        false, false, sobre_techo, frena_calor, mando_de(entradas, Actuador::Calentador),
        entradas.temperatura_c, SUBIDA_MINIMA_TEMPERATURA_C, ahora,
        segundos(consignas.max_calentador_s), pausa);
  } else {
    efecto_calentador_.reiniciar();
    guarda_calentador_.actualizar(false, ahora, segundos(consignas.max_calentador_s), pausa);
    salidas_.calentador = apagado(false, motivo::NO_INSTALADO);
  }
  bool calentando = salidas_.calentador.encendido;
  // Los calentadores añadidos: la misma histéresis, cada uno con su guarda y su vigilante.
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Calor) continue;
    if (!config_extras_[i].instalada) {
      sin_instalar(i, ahora, segundos(consignas.max_calentador_s), pausa);
      continue;
    }
    salidas_.extras[i].estado = decidir_por_sensor(
        guarda_extras_[i], efecto_extras_[i], entradas.sht45_ok,
        consignas.regula_temperatura, pide_calor_, motivo_parada,
        false, false, sobre_techo, frena_calor,
        mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i)),
        entradas.temperatura_c, SUBIDA_MINIMA_TEMPERATURA_C, ahora,
        segundos(consignas.max_calentador_s), pausa);
    calentando = calentando || salidas_.extras[i].estado.encendido;
  }

  // Ventilador: extra por CO2 (solo con el SCD40 bien) y por los máximos de humedad y temperatura
  // (con el SHT45 bien), más la renovación periódica, que no depende de ningún sensor. Con un
  // atomizador o un calentador encendido a mano o en prueba no se ventila contra él. Tampoco por un
  // máximo que el aire de fuera no bajaría (aire_exterior.h): eso solo quita esa extracción, nunca
  // la del CO2 ni la renovación.
  repartir_humedad(entradas);
  const bool quiere_por_humedad = maximo_humedad_.pide() && ventila_humedad_ && !atomizando;
  const bool por_humedad = quiere_por_humedad && !fuera_no_seca_;
  repartir_temperatura(entradas, calentando);
  const bool quiere_por_temperatura =
      maximo_temperatura_.pide() && ventila_temperatura_ && !calentando;
  const bool por_temperatura = quiere_por_temperatura && !fuera_no_enfria_;
  // Con «solo secar», el máximo de humedad no es cosa del ventilador; ni el de temperatura con
  // «solo enfriar».
  const bool humedad_se_ventila = unica_instalada(Funcion::Secado) < 0 ||
                                  entradas.funciones.secado.orden != OrdenSecado::SoloSecar;
  const bool temperatura_se_ventila = unica_instalada(Funcion::Frio) < 0 ||
                                      entradas.funciones.frio.orden != OrdenFrio::SoloEnfriar;
  const bool hay_maximo = (consignas.hay_humedad_maxima() && humedad_se_ventila) ||
                          (consignas.hay_temperatura_maxima() && temperatura_se_ventila);
  // Con válvula de CO2, por encima de su techo se ventila siempre, diga lo que diga la consigna.
  const bool con_techo = unica_instalada(Funcion::Co2) >= 0;
  const int co2_maximo = !con_techo              ? consignas.co2_maximo_ppm
                         : !consignas.regula_co2 ? CO2_TECHO_PPM
                                                 : std::min(consignas.co2_maximo_ppm, CO2_TECHO_PPM);
  const bool vigila_co2 = consignas.regula_co2 || con_techo;
  if (!scd40_ok || en_pausa || !vigila_co2) {
    co2_alto_ = false;
  } else if (entradas.co2_ppm > co2_maximo) {
    co2_alto_ = true;
  } else if (entradas.co2_ppm < co2_maximo - HISTERESIS_CO2_PPM) {
    co2_alto_ = false;
  }

  bool en_renovacion = consignas.regula_renovacion && hubo_renovacion_ &&
                       ahora - renovacion_desde_s_ < segundos(consignas.renovacion_duracion_s);
  // Toca empezar otra: la primera nada más arrancar y luego una por periodo. Si el
  // ventilador está bloqueado, se queda pendiente hasta que pueda encenderse.
  // Sin renovación periódica no toca nunca; al volver a encenderla se hace si ya pasó el periodo.
  bool toca_renovar = consignas.regula_renovacion &&
                      (!hubo_renovacion_ ||
                       ahora - renovacion_desde_s_ >= segundos(consignas.renovacion_periodo_s));
  // La pausa de mantenimiento corta también la renovación. La que estaba a medias se
  // da por no hecha, y la que tocaba sigue pendiente: al terminar se hace entera.
  if (en_pausa && en_renovacion) hubo_renovacion_ = false;
  // Con una prueba de salida el ventilador hace lo que diga la prueba. Una renovación
  // que tocaba empezar espera a que termine; la que estaba en marcha sigue contando su
  // tiempo y pierde como mucho esos segundos. Los ventiladores añadidos comparten la
  // decisión (CO2 y renovación), cada uno con su tiempo máximo y su prueba; la renovación
  // cuenta como hecha si alguno ventila por el lazo.
  const bool pedido_lazo = !en_pausa && (co2_alto_ || por_humedad || por_temperatura ||
                                         en_renovacion || toca_renovar);
  // Solo se querría ventilar por un máximo y se ha dejado de insistir: `sin_efecto`, con lo que
  // falta para el primer reintento.
  const bool humedad_desistida = ventila_humedad_ && maximo_humedad_.desistido();
  const bool temperatura_desistida = ventila_temperatura_ && maximo_temperatura_.desistido();
  const bool desistido = !pedido_lazo && (humedad_desistida || temperatura_desistida);
  uint32_t resto_desistido = 0;
  if (desistido) {
    resto_desistido = BLOQUEO_SIN_EFECTO_S;
    if (humedad_desistida) resto_desistido = maximo_humedad_.bloqueo_restante_s(ahora);
    if (temperatura_desistida) {
      resto_desistido = std::min(resto_desistido, maximo_temperatura_.bloqueo_restante_s(ahora));
    }
  }
  // Solo se querría ventilar por un máximo y el aire de fuera no lo bajaría: `exterior_no_ayuda`.
  const bool sin_ayuda = !pedido_lazo && ((quiere_por_humedad && fuera_no_seca_) ||
                                          (quiere_por_temperatura && fuera_no_enfria_));
  const uint32_t max_ventilador = segundos(consignas.max_ventilador_s);
  bool renovando = false;
  auto ventilar = [&](GuardaTiempo& guarda, Actuador actuador) {
    const Mando mando = mando_de(entradas, actuador);
    if (es_manual(mando)) {
      // A mano no cuenta como renovación: la que toque se hará al volver a `auto`.
      guarda.manual(mando == Mando::ManualEncendido, ahora);
      return foto(guarda, ahora, motivo::MANUAL);
    }
    const bool en_prueba = mando != Mando::Lazo;
    bool pedido = en_prueba ? mando == Mando::PruebaEncendida : pedido_lazo;
    bool ventilando = guarda.actualizar(pedido, ahora, max_ventilador, pausa);
    if (ventilando && !en_prueba) renovando = true;
    const char* motivo_ventilador =
        ventilando ? (en_prueba         ? motivo::PRUEBA
                      : co2_alto_       ? motivo::CO2_ALTO
                      : por_humedad     ? motivo::HUMEDAD_ALTA
                      : por_temperatura ? motivo::TEMPERATURA_ALTA
                                        : motivo::RENOVACION)
        : en_pausa                ? motivo_parada
        : desistido && !en_prueba ? motivo::SIN_EFECTO
        : guarda.bloqueado()      ? motivo::TIEMPO_MAXIMO
        : en_prueba               ? motivo::PRUEBA
        : sin_ayuda               ? motivo::EXTERIOR_NO_AYUDA
        : !vigila_co2 && !consignas.regula_renovacion && !hay_maximo
            ? motivo::SIN_REGULAR
        // Sin SCD40 declarado, o sin límite de CO2, no falla ningún sensor: solo hay renovación.
        : vigila_co2 && entradas.scd40_instalado && !scd40_ok ? motivo::FALLO_SENSOR
        : hay_maximo && !entradas.sht45_ok                              ? motivo::FALLO_SENSOR
                                                                        : motivo::EN_CONSIGNA;
    EstadoActuador estado = foto(guarda, ahora, motivo_ventilador);
    if (desistido && !en_prueba && !ventilando) {
      estado.bloqueo_restante_s = std::max(estado.bloqueo_restante_s, resto_desistido);
    }
    return estado;
  };
  salidas_.ventilador = entradas.ventilador_instalado
                            ? ventilar(guarda_ventilador_, Actuador::Ventilador)
                            : ausente(guarda_ventilador_, nullptr, max_ventilador);
  salidas_.ventilador_potencia_pct = salidas_.ventilador.encendido
                                         ? potencia_ventilador_valida(entradas.ventilador_potencia_pct)
                                         : 0;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Extraccion) continue;
    if (!config_extras_[i].instalada) {
      sin_instalar(i, ahora, max_ventilador, pausa);
      continue;
    }
    salidas_.extras[i].estado = ventilar(guarda_extras_[i], actuador_de_indice(SALIDAS_FIJAS + i));
    salidas_.extras[i].potencia_pct = potencia_extra(i, entradas);
  }
  if (renovando && toca_renovar) {
    hubo_renovacion_ = true;
    renovacion_desde_s_ = ahora;
  }

  // Para la válvula de CO2, extraer es también a mano o en prueba, y una renovación pendiente.
  ventilando_ = pedido_lazo || en_renovacion || salidas_.ventilador.encendido;
  for (int i = 0; i < cuantas_extras_; i++) {
    ventilando_ = ventilando_ || (config_extras_[i].funcion == Funcion::Extraccion &&
                                  salidas_.extras[i].estado.encendido);
  }

  // Cualquier ventilación del lazo cuenta para el vigilante, también la del CO2 o la renovación:
  // el aire que entra es el mismo. Mientras seca el deshumidificador, la humedad no dice nada de ella;
  // ni la temperatura mientras enfría el aparato de frío. Tampoco cuenta la ventilación con un aire
  // de fuera que se sabe que no la baja: no es un ciclo sin efecto, es uno que no se esperaba que
  // lo tuviera.
  maximo_humedad_.anotar(renovando && !atomizando && ventila_humedad_ && !fuera_no_seca_,
                         entradas.humedad_pct, ahora, max_ventilador, BAJADA_MINIMA_HUMEDAD_PCT);
  maximo_temperatura_.anotar(renovando && !calentando && ventila_temperatura_ && !fuera_no_enfria_,
                             entradas.temperatura_c, ahora, max_ventilador,
                             BAJADA_MINIMA_TEMPERATURA_C);
  salidas_.humedad_maxima = humedad_se_ventila ? maximo_humedad_.estado() : EstadoMaximo();
  salidas_.temperatura_maxima =
      temperatura_se_ventila ? maximo_temperatura_.estado() : EstadoMaximo();

  decidir_secado(entradas, consignas, motivo_parada, atomizando);
  decidir_frio(entradas, consignas, motivo_parada, calentando);
  decidir_luces(entradas, motivo_parada);
  // Mientras se extrae por un máximo, la recirculación mueve el aire de dentro hacia la salida.
  decidir_recirculacion(entradas, consignas, motivo_parada, atomizando,
                        !renovando        ? nullptr
                        : por_humedad     ? motivo::HUMEDAD_ALTA
                        : por_temperatura ? motivo::TEMPERATURA_ALTA
                                          : nullptr);
  decidir_rellenado(entradas, motivo_parada);
  decidir_riego(entradas, motivo_parada);
  decidir_co2(entradas, consignas, motivo_parada);
  return salidas_;
}

int LazoControl::unica_instalada(Funcion funcion) const {
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].instalada && config_extras_[i].funcion == funcion) return i;
  }
  return -1;
}

bool LazoControl::hay_extraccion(const EntradasControl& entradas) const {
  return (entradas.ventilador_instalado &&
          entradas.manual.de(INDICE_VENTILADOR) == ModoManual::Auto) ||
         unica_instalada(Funcion::Extraccion) >= 0;
}

bool LazoControl::frio_en_minimo(uint32_t ahora_s) const {
  const int i = unica_instalada(Funcion::Frio);
  return i >= 0 && config_extras_[i].compresor && frio_por_lazo_ && guarda_extras_[i].encendido() &&
         guarda_extras_[i].encendido_s(ahora_s) < FRIO_MINIMO_ENCENDIDO_S;
}

// Quién baja la humedad por encima de su máximo (`secado.orden`). Sin deshumidificador montado,
// ventilar, como siempre. En «ventilar primero» se pasa a secar cuando un ciclo entero de
// ventilación no la ha bajado, no hay extracción que el lazo pueda usar o se sabe que el aire de
// fuera no es más seco (aire_exterior.h: entonces se seca directamente, con las mismas protecciones
// del deshumidificador), y se vuelve a ventilar si el deshumidificador no puede (por temperatura
// alta o porque ya se dejó de insistir); con ese aire de fuera, ni eso.
void LazoControl::repartir_humedad(const EntradasControl& entradas) {
  ventila_humedad_ = true;
  seca_humedad_ = false;
  const int secado = unica_instalada(Funcion::Secado);
  if (secado < 0) return;
  const bool alta = entradas.sht45_ok && maximo_humedad_.alta();
  const bool puede = efecto_extras_[secado].permite(entradas.ahora_s) &&
                     !maximo_temperatura_.alta() && !sobre_techo_;
  switch (entradas.funciones.secado.orden) {
    case OrdenSecado::SoloSecar:
      ventila_humedad_ = false;
      seca_humedad_ = alta;
      break;
    case OrdenSecado::ALaVez:
      seca_humedad_ = alta;
      break;
    case OrdenSecado::VentilarPrimero:
      seca_humedad_ = alta && (!hay_extraccion(entradas) || maximo_humedad_.no_basta() ||
                               fuera_no_seca_);
      ventila_humedad_ = !seca_humedad_ || !puede;
      break;
  }
}

// Deshumidificador (secado.h): todo o nada por encima de `humedad.maxima_pct` y hasta una banda por
// debajo, cuando le toca (repartir_humedad()). Va después de los atomizadores: si nebuliza alguno,
// también a mano o en prueba, se apaga en ese mismo ciclo. El reposo del compresor vale también
// para una prueba. El vigilante es el de los atomizadores con la humedad cambiada de signo.
void LazoControl::decidir_secado(const EntradasControl& entradas, const Consignas& consignas,
                                 const char* motivo_parada, bool atomizando) {
  const uint32_t ahora = entradas.ahora_s;
  const bool en_pausa = motivo_parada != nullptr;
  const ParamSecado& param = entradas.funciones.secado;
  // Los topes, valga lo que valga lo guardado.
  const uint32_t maximo = segundos(std::min(param.max_s, SECADO_MAX_MAXIMO_S));
  const uint32_t pausa = segundos(std::max(param.pausa_s, SECADO_PAUSA_MINIMA_S));
  bool atendida = false;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Secado) continue;
    // Como mucho una (composicion.h); si hubiera otra, apagada.
    if (!config_extras_[i].instalada || atendida) {
      sin_instalar(i, ahora, maximo, pausa);
      continue;
    }
    atendida = true;
    GuardaTiempo& guarda = guarda_extras_[i];
    VigilanteEfecto& efecto = efecto_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const bool en_prueba = mando != Mando::Lazo;
    const bool caliente = entradas.sht45_ok && (maximo_temperatura_.alta() || sobre_techo_);
    const bool pide = en_prueba ? mando == Mando::PruebaEncendida
                                : entradas.sht45_ok && !en_pausa && seca_humedad_;
    const uint32_t apagado_s = ahora - secado_apagado_desde_s_;
    const uint32_t reposo = guarda.encendido() || apagado_s >= SECADO_REPOSO_COMPRESOR_S
                                ? 0
                                : SECADO_REPOSO_COMPRESOR_S - apagado_s;
    const bool permitido = efecto.permite(ahora) && !caliente && !atomizando && reposo == 0;
    const bool estaba_encendido = guarda.encendido();
    const bool estaba_bloqueado = guarda.bloqueado();
    const bool encendido = guarda.actualizar(pide && permitido, ahora, maximo, pausa);
    if (estaba_encendido && !encendido) secado_apagado_desde_s_ = ahora;
    if (en_prueba) {
      // Nada que apuntar en el vigilante.
    } else if (!consignas.hay_humedad_maxima()) {
      efecto.reiniciar();
    } else if (encendido) {
      efecto.encendido(-entradas.humedad_pct);
    } else if (!estaba_bloqueado && guarda.bloqueado()) {
      efecto.agotado(-entradas.humedad_pct, ahora, BAJADA_MINIMA_HUMEDAD_PCT);
    } else if (entradas.sht45_ok && !en_pausa && !maximo_humedad_.alta()) {
      efecto.en_consigna();
    }
    const char* motivo_secado =
        encendido ? (en_prueba ? motivo::PRUEBA : motivo::HUMEDAD_ALTA)
        : en_pausa                        ? motivo_parada
        : pide && caliente                ? motivo::SOBRETEMPERATURA
        : efecto.bloqueado()              ? motivo::SIN_EFECTO
        : guarda.bloqueado()              ? motivo::TIEMPO_MAXIMO
        : pide && atomizando              ? motivo::NIEBLA
        : pide                            ? motivo::REPOSO
        : en_prueba                       ? motivo::PRUEBA
        : !consignas.hay_humedad_maxima() ? motivo::SIN_REGULAR
        : !entradas.sht45_ok              ? motivo::FALLO_SENSOR
        : maximo_humedad_.alta()          ? motivo::VENTILANDO
                                          : motivo::EN_CONSIGNA;
    EstadoActuador estado = foto(guarda, ahora, motivo_secado);
    // Lo que falta para poder arrancar: el mayor de los bloqueos, contando el del compresor.
    const uint32_t reposo_ahora = estaba_encendido && !encendido ? SECADO_REPOSO_COMPRESOR_S : reposo;
    estado.bloqueo_restante_s = std::max(
        {estado.bloqueo_restante_s, efecto.bloqueo_restante_s(ahora), reposo_ahora});
    estado.sin_efecto = efecto.sin_efecto();
    estado.sin_efecto_desde_s = efecto.sin_efecto_desde_s();
    salidas_.extras[i].estado = estado;
    salidas_.extras[i].potencia_pct = 0;
  }
}

// Quién baja la temperatura por encima de su máximo (`frio.orden`): lo mismo que
// repartir_humedad(), también con el aire de fuera: si no es más fresco, se enfría directamente. El
// frío no puede con un calentador encendido (a mano o en prueba), bajo su suelo o si ya se dejó de
// insistir.
void LazoControl::repartir_temperatura(const EntradasControl& entradas, bool calentando) {
  ventila_temperatura_ = true;
  enfria_temperatura_ = false;
  const int frio = unica_instalada(Funcion::Frio);
  if (frio < 0) return;
  const bool alta = entradas.sht45_ok && maximo_temperatura_.alta();
  const bool puede =
      efecto_extras_[frio].permite(entradas.ahora_s) && !calentando && !bajo_suelo_frio_;
  switch (entradas.funciones.frio.orden) {
    case OrdenFrio::SoloEnfriar:
      ventila_temperatura_ = false;
      enfria_temperatura_ = alta;
      break;
    case OrdenFrio::ALaVez:
      enfria_temperatura_ = alta;
      break;
    case OrdenFrio::VentilarPrimero:
      enfria_temperatura_ = alta && (!hay_extraccion(entradas) ||
                                     maximo_temperatura_.no_basta() || fuera_no_enfria_);
      ventila_temperatura_ = !enfria_temperatura_ || !puede;
      break;
  }
}

// Aparato de frío (frio.h): todo o nada por encima de `temperatura.maxima_c` y hasta una banda por
// debajo, cuando le toca (repartir_temperatura()). Va después de los calentadores: si calienta
// alguno, también a mano o en prueba, se apaga en ese mismo ciclo. Con compresor, el mínimo apagado
// vale también para una prueba, y el mínimo encendido, solo para lo que arranca el lazo: alarga el
// tramo, pero no pasa por encima de ninguna salvaguarda. El vigilante es el del calentador con la
// temperatura cambiada de signo.
void LazoControl::decidir_frio(const EntradasControl& entradas, const Consignas& consignas,
                               const char* motivo_parada, bool calentando) {
  const uint32_t ahora = entradas.ahora_s;
  const bool en_pausa = motivo_parada != nullptr;
  const ParamFrio& param = entradas.funciones.frio;
  // Los topes, valga lo que valga lo guardado.
  const uint32_t maximo =
      segundos(std::min(std::max(param.max_s, FRIO_MAX_MINIMO_S), FRIO_MAX_MAXIMO_S));
  const uint32_t pausa = segundos(std::max(param.pausa_s, FRIO_PAUSA_MINIMA_S));
  const int elegida = unica_instalada(Funcion::Frio);
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Frio) continue;
    // Como mucho una (composicion.h); si hubiera otra, apagada.
    if (i != elegida) {
      sin_instalar(i, ahora, maximo, pausa);
      continue;
    }
    GuardaTiempo& guarda = guarda_extras_[i];
    VigilanteEfecto& efecto = efecto_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const bool en_prueba = mando != Mando::Lazo;
    const bool helada = entradas.sht45_ok && bajo_suelo_frio_;
    const bool pide_lazo = entradas.sht45_ok && !en_pausa && enfria_temperatura_;
    const bool minimo = entradas.sht45_ok && !en_pausa && frio_en_minimo(ahora);
    const bool pide = en_prueba ? mando == Mando::PruebaEncendida : pide_lazo || minimo;
    // Lo que el compresor tiene que llevar apagado: su reposo o, si lo que le queda del tiempo
    // máximo no da para el mínimo encendido, la pausa entera, que pone la cuenta a cero.
    const uint32_t espera = !config_extras_[i].compresor ? 0
                            : guarda.acumulado_s() + FRIO_MINIMO_ENCENDIDO_S > maximo
                                ? pausa
                                : FRIO_REPOSO_COMPRESOR_S;
    const uint32_t apagado_s = ahora - frio_apagado_desde_s_;
    const uint32_t reposo = guarda.encendido() || apagado_s >= espera ? 0 : espera - apagado_s;
    const bool permitido = efecto.permite(ahora) && !helada && !calentando && reposo == 0;
    const bool estaba_encendido = guarda.encendido();
    const bool estaba_bloqueado = guarda.bloqueado();
    const bool encendido = guarda.actualizar(pide && permitido, ahora, maximo, pausa);
    const bool recien_apagado = estaba_encendido && !encendido;
    if (recien_apagado) frio_apagado_desde_s_ = ahora;
    if (!encendido || en_prueba) {
      frio_por_lazo_ = false;
    } else if (!estaba_encendido) {
      frio_por_lazo_ = true;
    }
    if (en_prueba) {
      // Nada que apuntar en el vigilante.
    } else if (!consignas.hay_temperatura_maxima()) {
      efecto.reiniciar();
    } else if (encendido) {
      efecto.encendido(-entradas.temperatura_c);
    } else if (!estaba_bloqueado && guarda.bloqueado()) {
      efecto.agotado(-entradas.temperatura_c, ahora, BAJADA_MINIMA_TEMPERATURA_C);
    } else if (entradas.sht45_ok && !en_pausa && !maximo_temperatura_.alta()) {
      efecto.en_consigna();
    }
    const char* motivo_frio =
        encendido ? (en_prueba   ? motivo::PRUEBA
                     : pide_lazo ? motivo::TEMPERATURA_ALTA
                                 : motivo::MINIMO_COMPRESOR)
        : en_pausa                            ? motivo_parada
        : pide && helada                      ? motivo::TEMPERATURA_MINIMA
        : efecto.bloqueado()                  ? motivo::SIN_EFECTO
        : guarda.bloqueado()                  ? motivo::TIEMPO_MAXIMO
        : pide && calentando                  ? motivo::CALENTANDO
        : pide                                ? motivo::REPOSO
        : en_prueba                           ? motivo::PRUEBA
        : !consignas.hay_temperatura_maxima() ? motivo::SIN_REGULAR
        : !entradas.sht45_ok                  ? motivo::FALLO_SENSOR
        : maximo_temperatura_.alta()          ? motivo::VENTILANDO
                                              : motivo::EN_CONSIGNA;
    EstadoActuador estado = foto(guarda, ahora, motivo_frio);
    // Lo que falta para poder arrancar: el mayor de los bloqueos, contando el del compresor.
    const uint32_t reposo_ahora =
        recien_apagado && config_extras_[i].compresor ? FRIO_REPOSO_COMPRESOR_S : reposo;
    estado.bloqueo_restante_s =
        std::max({estado.bloqueo_restante_s, efecto.bloqueo_restante_s(ahora), reposo_ahora});
    estado.sin_efecto = efecto.sin_efecto();
    estado.sin_efecto_desde_s = efecto.sin_efecto_desde_s();
    salidas_.extras[i].estado = estado;
    salidas_.extras[i].potencia_pct = 0;
  }
}

// Luz: encendida dentro de su horario (el suyo o el común, horario_de_luz()) si la placa tiene
// hora, a su brillo y con su rampa si se regula por PWM. La pausa de mantenimiento no la apaga (quien abre la caja necesita ver); fuera
// de servicio sí. El SHT45 solo puede apagarla: por encima de `luz.corte_c` (también en una
// prueba, con histéresis) y, si está declarada como que calienta, sin lecturas. Si el sensor cae
// con la luz cortada, sigue cortada hasta que vuelva a medir. Sin hora, apagada (`sin_hora`): es el estado seguro y se arregla en el
// siguiente sondeo de la web. El GuardaTiempo la corta a las LUZ_MAXIMA_S seguidas. A mano (luces_a_mano.h) hace lo que pidió la
// persona, con esos mismos cortes, a la hora que sea y también en pausa y fuera de servicio.
void LazoControl::decidir_luces(const EntradasControl& entradas, const char* motivo_parada) {
  const uint32_t ahora = entradas.ahora_s;
  const bool fuera = entradas.fuera_de_servicio;
  if (entradas.sht45_ok) {
    const double corte = std::min<double>(entradas.funciones.luz.corte_c, TEMPERATURA_TECHO_LUZ_C);
    if (entradas.temperatura_c > corte) {
      sobre_corte_luz_ = true;
    } else if (entradas.temperatura_c <= corte - HISTERESIS_CORTE_LUZ_C) {
      sobre_corte_luz_ = false;
    }
  }
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Luz) continue;
    if (!config_extras_[i].instalada) {
      sin_instalar(i, ahora, LUZ_MAXIMA_S, LUZ_PAUSA_S);
      continue;
    }
    const HorarioLuz horario = horario_de_luz(entradas.funciones, config_extras_[i].id);
    const bool dentro = entradas.hora_valida && luz_dentro(horario, entradas.minuto_del_dia);
    const int brillo =
        brillo_luz_pct(horario, entradas.minuto_del_dia * 60 + entradas.segundo_del_minuto);
    GuardaTiempo& guarda = guarda_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const LuzAMano& a_mano = entradas.luces_a_mano.luz[i];
    const ModoManual modo = a_mano.modo_ahora(ahora);
    const bool manual = modo != ModoManual::Auto;
    // A mano gana a la prueba (la API no deja probar una luz a mano).
    const bool en_prueba = !manual && mando != Mando::Lazo;
    // Un foco que calienta no se deja encendido sin medir la temperatura.
    const bool a_ciegas = config_extras_[i].calienta && !entradas.sht45_ok;
    const bool pedido =
        !sobre_corte_luz_ && (manual      ? modo == ModoManual::Encendido && !a_ciegas
                              : en_prueba ? mando == Mando::PruebaEncendida
                                          : !fuera && dentro && !a_ciegas);
    const bool encendida = guarda.actualizar(pedido, ahora, LUZ_MAXIMA_S, LUZ_PAUSA_S);
    const char* motivo_luz =
        encendida ? (manual      ? motivo::MANUAL
                     : en_prueba ? motivo::PRUEBA
                                 : motivo::HORARIO)
        : manual && modo == ModoManual::Apagado ? motivo::MANUAL
        : manual && guarda.bloqueado()          ? motivo::TIEMPO_MAXIMO
        : manual  ? (a_ciegas ? motivo::FALLO_SENSOR : motivo::SOBRETEMPERATURA)
        : fuera   ? motivo_parada
        : guarda.bloqueado()     ? motivo::TIEMPO_MAXIMO
        : mando == Mando::PruebaEncendida ? motivo::SOBRETEMPERATURA
        : en_prueba              ? motivo::PRUEBA
        : !entradas.hora_valida  ? motivo::SIN_HORA
        : !dentro                ? motivo::FUERA_DE_HORARIO
        : a_ciegas               ? motivo::FALLO_SENSOR
                                 : motivo::SOBRETEMPERATURA;
    ActuadorExtra& extra = salidas_.extras[i];
    extra.estado = foto(guarda, ahora, motivo_luz);
    // En una prueba, el brillo de día: a la hora que sea y sin rampa.
    extra.potencia_pct = !encendida                     ? 0
                         : !config_extras_[i].regulable ? LUZ_BRILLO_MAXIMO_PCT
                         : manual                       ? a_mano.brillo_pct
                         : en_prueba                    ? horario.brillo_pct
                                                        : brillo;
    const bool corte = !en_prueba && !encendida && motivo_luz == motivo::SOBRETEMPERATURA;
    if (corte && !extra.corte) extra.corte_desde_s = ahora;
    extra.corte = corte;
  }
}

// Recirculación del aire de dentro: `duracion_s` cada `periodo_s` (la primera nada más arrancar)
// y, con `con_niebla`, mientras nebuliza algún atomizador; también mientras se extrae por un máximo
// de humedad o temperatura (`motivo_maximo`, o nullptr si no). No depende de ningún sensor. Apagada
// en pausa y fuera de servicio; el ciclo que quedó a medias se hace entero al terminar, como la
// renovación. Lleva el tiempo máximo y la pausa del ventilador, salvo con `continua`: entonces está
// siempre encendida, sin ninguno de los dos (excepción aprobada solo para esta función: ni calienta
// ni moja), y solo la paran la pausa, el fuera de servicio y su propia prueba, que sí cuenta el
// tiempo máximo. Al quitarla empieza por un ciclo.
void LazoControl::decidir_recirculacion(const EntradasControl& entradas,
                                        const Consignas& consignas, const char* motivo_parada,
                                        bool atomizando, const char* motivo_maximo) {
  const uint32_t ahora = entradas.ahora_s;
  const bool en_pausa = motivo_parada != nullptr;
  const ParamRecirculacion& param = entradas.funciones.recirculacion;
  const uint32_t maximo = segundos(consignas.max_ventilador_s);
  const uint32_t pausa = segundos(consignas.max_pausa_s);
  if (param.continua) hubo_recirculacion_ = false;
  bool en_ciclo =
      hubo_recirculacion_ && ahora - recirculacion_desde_s_ < segundos(param.duracion_s);
  const bool toca = !hubo_recirculacion_ ||
                    ahora - recirculacion_desde_s_ >= segundos(param.periodo_s);
  if (en_pausa && en_ciclo) {
    hubo_recirculacion_ = false;
    en_ciclo = false;
  }
  const bool periodica = !en_pausa && (en_ciclo || toca);
  const bool niebla = !en_pausa && param.con_niebla && atomizando;
  const bool por_maximo = !en_pausa && motivo_maximo != nullptr;
  bool recirculando = false;
  bool hay = false;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Recirculacion) continue;
    if (!config_extras_[i].instalada) {
      sin_instalar(i, ahora, maximo, pausa);
      continue;
    }
    hay = true;
    GuardaTiempo& guarda = guarda_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const bool en_prueba = mando != Mando::Lazo;
    if (param.continua && !en_prueba) {
      guarda.manual(!en_pausa, ahora);
      salidas_.extras[i].estado = foto(guarda, ahora, en_pausa ? motivo_parada : motivo::CONTINUA);
      salidas_.extras[i].potencia_pct = potencia_extra(i, entradas);
      continue;
    }
    const bool pedido = en_prueba ? mando == Mando::PruebaEncendida : periodica || niebla || por_maximo;
    const bool encendida = guarda.actualizar(pedido, ahora, maximo, pausa);
    if (encendida && !en_prueba && periodica) recirculando = true;
    const char* motivo_aire =
        encendida ? (en_prueba   ? motivo::PRUEBA
                     : periodica ? motivo::RECIRCULACION
                     : niebla    ? motivo::NIEBLA
                                 : motivo_maximo)
        : en_pausa           ? motivo_parada
        : guarda.bloqueado() ? motivo::TIEMPO_MAXIMO
        : en_prueba          ? motivo::PRUEBA
                             : motivo::EN_CONSIGNA;
    salidas_.extras[i].estado = foto(guarda, ahora, motivo_aire);
    salidas_.extras[i].potencia_pct = potencia_extra(i, entradas);
  }
  // El ciclo cuenta como empezado si alguna recirculó por él; si todas están bloqueadas, sigue
  // pendiente hasta que puedan.
  if (hay && recirculando && toca && !en_ciclo) {
    hubo_recirculacion_ = true;
    recirculacion_desde_s_ = ahora;
  }
}

// Bomba de rellenado (rellenado.h): la decide BombaRellenado con el flotador y su GuardaTiempo
// (`rellenado.max_s`, `rellenado.pausa_s`) la acota, también en la prueba de salidas. Sin
// flotador nunca enciende (`fallo_sensor`); apagada en pausa y fuera de servicio; bloqueada
// (`sin_efecto`) hasta que la rearmen.
void LazoControl::decidir_rellenado(const EntradasControl& entradas, const char* motivo_parada) {
  const uint32_t ahora = entradas.ahora_s;
  const bool en_pausa = motivo_parada != nullptr;
  const ParamRellenado& param = entradas.funciones.rellenado;
  const uint32_t maximo = segundos(param.max_s);
  const uint32_t pausa = segundos(param.pausa_s);
  bool atendida = false;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Rellenado) continue;
    // Como mucho una (composicion.h); si hubiera otra, apagada.
    if (!config_extras_[i].instalada || atendida) {
      sin_instalar(i, ahora, maximo, pausa);
      continue;
    }
    atendida = true;
    GuardaTiempo& guarda = guarda_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const bool en_prueba = mando != Mando::Lazo;
    EntradasRellenado e;
    e.ahora_s = ahora;
    e.sensor = entradas.deposito_sensor;
    e.sin_agua = entradas.sin_agua;
    e.agua_confirmada = entradas.agua_confirmada;
    e.permiso = !en_pausa && !en_prueba && guarda.bloqueo_restante_s(ahora) == 0;
    e.max_s = maximo;
    e.pausa_s = pausa;
    e.dia_max = segundos(param.rellenados_dia_max);
    const bool pide = bomba_.actualizar(e);
    const bool estaba_bloqueada = guarda.bloqueado();
    const bool pedido = en_prueba ? mando == Mando::PruebaEncendida : pide;
    const bool encendida = guarda.actualizar(pedido, ahora, maximo, pausa);
    // El GuardaTiempo la cortó llenando (una prueba se comió parte del máximo): como agotar el
    // tiempo sin que el flotador dijera agua.
    if (pide && !encendida && !estaba_bloqueada && guarda.bloqueado()) {
      bomba_.cortada_por_tiempo(ahora);
    }
    const char* motivo_bomba =
        encendida ? (en_prueba ? motivo::PRUEBA : motivo::RELLENANDO)
        : en_pausa                ? motivo_parada
        : bomba_.bloqueada()      ? motivo::SIN_EFECTO
        : guarda.bloqueado()      ? motivo::TIEMPO_MAXIMO
        : en_prueba               ? motivo::PRUEBA
        : !entradas.deposito_sensor ? motivo::FALLO_SENSOR
        : entradas.sin_agua         ? motivo::REPOSO
                                    : motivo::EN_CONSIGNA;
    EstadoActuador estado = foto(guarda, ahora, motivo_bomba);
    estado.sin_efecto = bomba_.bloqueada();
    estado.sin_efecto_desde_s = bomba_.bloqueada_desde_s();
    salidas_.extras[i].estado = estado;
    salidas_.extras[i].potencia_pct = 0;
  }
}

// Riego del suelo (riego.h): lo decide BombaRiego y un GuardaTiempo con el tope absoluto de la dosis
// lo acota por si aquella fallara. Una prueba de salida suma al tope diario y no enciende con el
// riego bloqueado, sin agua, con agua en la bandeja ni con el tope gastado. No tiene modo manual.
void LazoControl::decidir_riego(const EntradasControl& entradas, const char* motivo_parada) {
  const uint32_t ahora = entradas.ahora_s;
  const bool en_pausa = motivo_parada != nullptr;
  bool atendida = false;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Riego) continue;
    // Como mucho una (composicion.h); si hubiera otra, apagada.
    if (!config_extras_[i].instalada || atendida) {
      sin_instalar(i, ahora, RIEGO_DOSIS_MAXIMA_S, RIEGO_PAUSA_MINIMA_S);
      continue;
    }
    atendida = true;
    GuardaTiempo& guarda = guarda_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const bool en_prueba = mando != Mando::Lazo;
    EntradasRiego e;
    e.ahora_s = ahora;
    e.hora_valida = entradas.hora_valida;
    e.utc_s = entradas.utc_s;
    e.dia = entradas.dia_local;
    e.minuto_del_dia = entradas.minuto_del_dia;
    e.permiso = !en_pausa && !en_prueba && guarda.bloqueo_restante_s(ahora) == 0;
    e.sin_agua = entradas.sin_agua;
    e.bandeja_con_agua = entradas.bandeja_con_agua;
    e.param = entradas.funciones.riego;
    if (e.param.sonda >= 0 && e.param.sonda < MAX_SONDAS_SUELO) {
      e.sonda_ok = entradas.suelo_ok[e.param.sonda];
      e.humedad_pct = entradas.suelo_pct[e.param.sonda];
    }
    const bool riega = riego_.actualizar(e);
    const bool pedido =
        en_prueba ? mando == Mando::PruebaEncendida && riego_.admite_prueba(e) : riega;
    const bool encendida =
        guarda.actualizar(pedido, ahora, RIEGO_DOSIS_MAXIMA_S, RIEGO_PAUSA_MINIMA_S);
    riego_.anotar_prueba(en_prueba && encendida, ahora);
    if (riega && !encendida) riego_.cortada(e);
    const char* apagada = riego_.motivo_apagada(e);
    const bool impide = riego_.bloqueada() || e.sin_agua || e.bandeja_con_agua;
    const char* motivo_riego =
        encendida ? (en_prueba ? motivo::PRUEBA : motivo::REGANDO)
        : en_pausa           ? motivo_parada
        : impide             ? apagada
        : guarda.bloqueado() ? motivo::TIEMPO_MAXIMO
        : en_prueba ? (mando == Mando::PruebaEncendida ? motivo::TOPE_DIARIO : motivo::PRUEBA)
                    : apagada;
    EstadoActuador estado = foto(guarda, ahora, motivo_riego);
    estado.sin_efecto = riego_.bloqueada();
    estado.sin_efecto_desde_s = riego_.bloqueada_desde_s();
    salidas_.extras[i].estado = estado;
    salidas_.extras[i].potencia_pct = 0;
  }
}

// Válvula de CO2 (co2.h): la decide DosificadorCo2 y un GuardaTiempo con el pulso y la pausa fijos la
// acota por si aquel fallara. «Con la luz encendida» es dentro de su horario y, si la caja lleva
// alguna luz, con alguna encendida: cortada por temperatura no hay nada que enriquecer. No tiene
// modo manual, y una prueba tampoco abre bloqueada, por encima del techo ni mientras se extrae.
void LazoControl::decidir_co2(const EntradasControl& entradas, const Consignas& consignas,
                              const char* motivo_parada) {
  const uint32_t ahora = entradas.ahora_s;
  const bool en_pausa = motivo_parada != nullptr;
  bool hay_luces = false;
  bool alguna_luz = false;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Luz || !config_extras_[i].instalada) continue;
    hay_luces = true;
    alguna_luz = alguna_luz ||
                 (salidas_.extras[i].estado.encendido &&
                  luz_dentro(horario_de_luz(entradas.funciones, config_extras_[i].id),
                             entradas.minuto_del_dia));
  }
  bool atendida = false;
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Co2) continue;
    // Como mucho una (composicion.h); si hubiera otra, cerrada.
    if (!config_extras_[i].instalada || atendida) {
      sin_instalar(i, ahora, CO2_PULSO_MAXIMO_S, CO2_PAUSA_MINIMA_S);
      continue;
    }
    atendida = true;
    GuardaTiempo& guarda = guarda_extras_[i];
    const Mando mando = mando_de(entradas, actuador_de_indice(SALIDAS_FIJAS + i));
    const bool en_prueba = mando != Mando::Lazo;
    EntradasCo2 e;
    e.ahora_s = ahora;
    e.hora_valida = entradas.hora_valida;
    e.dia = entradas.dia_local;
    e.permiso = !en_pausa && !en_prueba && guarda.bloqueo_restante_s(ahora) == 0;
    e.sensor_ok = entradas.scd40_instalado && entradas.scd40_ok;
    e.co2_ppm = entradas.co2_ppm;
    e.autocalibracion = entradas.co2_autocalibracion;
    // Con luces, alguna encendida dentro de su horario; sin ninguna, manda el horario común.
    e.luz = entradas.hora_valida &&
            (hay_luces ? alguna_luz
                       : luz_dentro(entradas.funciones.luz, entradas.minuto_del_dia));
    e.hay_extraccion = hay_extraccion(entradas);
    e.ventilando = ventilando_;
    e.minimo_ppm = consignas.co2_minimo_ppm;
    e.param = entradas.funciones.co2;
    const bool dosifica = co2_.actualizar(e);
    const bool admite = co2_.admite_prueba(e);
    const bool pedido = en_prueba ? mando == Mando::PruebaEncendida && admite : dosifica;
    const bool abierta = guarda.actualizar(pedido, ahora, CO2_PULSO_MAXIMO_S, CO2_PAUSA_MINIMA_S);
    co2_.anotar_prueba(en_prueba && abierta, ahora);
    if (dosifica && !abierta) co2_.cortada(ahora);
    const char* cerrada = co2_.motivo_cerrada(e);
    const char* motivo_co2 =
        abierta ? (en_prueba ? motivo::PRUEBA : motivo::CO2_BAJO)
        : en_pausa           ? motivo_parada
        : co2_.bloqueada()   ? cerrada
        : guarda.bloqueado() ? motivo::TIEMPO_MAXIMO
        : en_prueba && e.sensor_ok && e.co2_ppm >= CO2_TECHO_PPM ? motivo::CO2_ALTO
        : en_prueba && ventilando_                               ? motivo::VENTILANDO
        : en_prueba                                              ? motivo::PRUEBA
                                                                 : cerrada;
    EstadoActuador estado = foto(guarda, ahora, motivo_co2);
    // Lo que falta para poder abrir, también para una prueba.
    estado.bloqueo_restante_s = std::max(estado.bloqueo_restante_s, co2_.espera_s(ahora, e.param));
    estado.sin_efecto = co2_.bloqueada();
    estado.sin_efecto_desde_s = co2_.bloqueada_desde_s();
    salidas_.extras[i].estado = estado;
    salidas_.extras[i].potencia_pct = 0;
  }
}

void LazoControl::co2_no_guardado(uint32_t ahora_s) {
  co2_.no_guardado(ahora_s);
  for (int i = 0; i < cuantas_extras_; i++) {
    if (config_extras_[i].funcion != Funcion::Co2) continue;
    guarda_extras_[i].actualizar(false, ahora_s, CO2_PULSO_MAXIMO_S, CO2_PAUSA_MINIMA_S);
    if (!config_extras_[i].instalada) continue;
    salidas_.extras[i].estado = apagado(true, motivo::SIN_EFECTO);
    salidas_.extras[i].estado.sin_efecto = true;
    salidas_.extras[i].estado.sin_efecto_desde_s = co2_.bloqueada_desde_s();
  }
}

}  // namespace setops
