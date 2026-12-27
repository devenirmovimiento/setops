#include "prueba.h"

#include <cstring>

namespace setops {

namespace {

struct Nombre {
  Actuador actuador;
  const char* id;
};

const Nombre NOMBRES[] = {
    {Actuador::AtomizadorA, "atomizador_a"},
    {Actuador::AtomizadorB, "atomizador_b"},
    {Actuador::Ventilador, "ventilador"},
    {Actuador::Calentador, "calentador"},
};

}  // namespace

const char* id_actuador(Actuador actuador) {
  for (const Nombre& nombre : NOMBRES) {
    if (nombre.actuador == actuador) return nombre.id;
  }
  return nullptr;
}

Actuador actuador_por_id(const char* id) {
  if (id == nullptr) return Actuador::Ninguno;
  for (const Nombre& nombre : NOMBRES) {
    if (std::strcmp(nombre.id, id) == 0) return nombre.actuador;
  }
  return Actuador::Ninguno;
}

uint32_t prueba_maxima_s(Actuador actuador) {
  if (!es_fija(actuador)) return 0;
  return prueba_maxima_funcion_s(FUNCIONES_FIJAS[indice_de(actuador)]);
}

namespace {

bool prueba_valida_hasta(uint32_t maximo_s, uint32_t duracion_s, uint32_t repeticiones) {
  if (duracion_s < 1 || duracion_s > maximo_s) return false;
  if (repeticiones < 1 || repeticiones > PRUEBA_REPETICIONES_MAXIMAS) return false;
  return duracion_s * repeticiones <= maximo_s;
}

}  // namespace

bool prueba_valida(Actuador actuador, uint32_t duracion_s, uint32_t repeticiones) {
  return prueba_valida_hasta(prueba_maxima_s(actuador), duracion_s, repeticiones);
}

bool prueba_valida(Funcion funcion, uint32_t duracion_s, uint32_t repeticiones, bool calienta) {
  // Un compresor no se enciende y apaga seguido (secado.h, frio.h).
  if ((funcion == Funcion::Secado || funcion == Funcion::Frio) && repeticiones != 1) return false;
  // Entre dos aperturas de la válvula del CO2 pasan minutos (co2.h).
  if (funcion == Funcion::Co2 && repeticiones != 1) return false;
  return prueba_valida_hasta(prueba_maxima_funcion_s(funcion, calienta), duracion_s, repeticiones);
}

ResultadoPrueba PruebaSalidas::pedir(Actuador actuador, uint32_t duracion_s,
                                     uint32_t repeticiones, uint64_t ahora_ms,
                                     const EstadoActuador& estado, bool en_pausa) {
  // Sin su función, una añadida no vale: la de las cuatro de siempre la da la posición.
  if (!es_fija(actuador)) return ResultadoPrueba::Invalida;
  return pedir(actuador, FUNCIONES_FIJAS[indice_de(actuador)], duracion_s, repeticiones, ahora_ms,
               estado, en_pausa);
}

ResultadoPrueba PruebaSalidas::pedir(Actuador actuador, Funcion funcion, uint32_t duracion_s,
                                     uint32_t repeticiones, uint64_t ahora_ms,
                                     const EstadoActuador& estado, bool en_pausa,
                                     bool calienta) {
  if (actuador_de_indice(indice_de(actuador)) == Actuador::Ninguno) {
    return ResultadoPrueba::Invalida;
  }
  // Una de las cuatro de siempre tiene su función: no se puede probar con otro máximo.
  if (es_fija(actuador) && FUNCIONES_FIJAS[indice_de(actuador)] != funcion) {
    return ResultadoPrueba::Invalida;
  }
  if (!prueba_valida(funcion, duracion_s, repeticiones, calienta)) return ResultadoPrueba::Invalida;
  if (activa(ahora_ms)) return ResultadoPrueba::EnCurso;
  if (!estado.instalado) return ResultadoPrueba::NoInstalado;
  if (en_pausa) return ResultadoPrueba::EnPausa;
  if (estado.bloqueo_restante_s > 0) return ResultadoPrueba::Bloqueado;
  if (espera_restante_s(actuador, ahora_ms) > 0) return ResultadoPrueba::Espera;

  actuador_ = actuador;
  desde_ms_ = ahora_ms;
  duracion_ms_ = duracion_s * 1000;
  repeticiones_ = repeticiones;
  hubo_[indice_de(actuador)] = true;
  fin_ms_[indice_de(actuador)] = ahora_ms + total_ms();
  return ResultadoPrueba::Aceptada;
}

void PruebaSalidas::cortar(uint64_t ahora_ms) {
  if (!activa(ahora_ms)) return;
  fin_ms_[indice_de(actuador_)] = ahora_ms;
  actuador_ = Actuador::Ninguno;
}

uint64_t PruebaSalidas::total_ms() const {
  if (repeticiones_ == 0) return 0;
  return static_cast<uint64_t>(duracion_ms_) * repeticiones_ +
         static_cast<uint64_t>(PRUEBA_APAGADO_MS) * (repeticiones_ - 1);
}

Actuador PruebaSalidas::actuador(uint64_t ahora_ms) const {
  if (actuador_ == Actuador::Ninguno) return Actuador::Ninguno;
  return ahora_ms - desde_ms_ < total_ms() ? actuador_ : Actuador::Ninguno;
}

bool PruebaSalidas::encendida(uint64_t ahora_ms) const {
  if (!activa(ahora_ms)) return false;
  // Cada repetición es un tramo encendido seguido de uno apagado; el último apagado
  // queda fuera de total_ms().
  uint64_t en_el_ciclo = (ahora_ms - desde_ms_) % (duracion_ms_ + PRUEBA_APAGADO_MS);
  return en_el_ciclo < duracion_ms_;
}

uint32_t PruebaSalidas::restante_s(uint64_t ahora_ms) const {
  if (!activa(ahora_ms)) return 0;
  uint64_t resto_ms = total_ms() - (ahora_ms - desde_ms_);
  return static_cast<uint32_t>((resto_ms + 999) / 1000);
}

uint32_t PruebaSalidas::espera_restante_s(Actuador actuador, uint64_t ahora_ms) const {
  int indice = indice_de(actuador);
  if (indice < 0 || indice >= MAX_SALIDAS || !hubo_[indice]) return 0;
  uint64_t libre_ms = fin_ms_[indice] + static_cast<uint64_t>(PRUEBA_ESPERA_S) * 1000;
  if (ahora_ms >= libre_ms) return 0;
  return static_cast<uint32_t>((libre_ms - ahora_ms + 999) / 1000);
}

}  // namespace setops
