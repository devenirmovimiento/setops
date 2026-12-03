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
  if (actuador == Actuador::Ninguno) return 0;
  return actuador == Actuador::Ventilador ? PRUEBA_MAXIMA_VENTILADOR_S : PRUEBA_MAXIMA_OTROS_S;
}

bool prueba_valida(Actuador actuador, uint32_t duracion_s, uint32_t repeticiones) {
  uint32_t maximo_s = prueba_maxima_s(actuador);
  if (duracion_s < 1 || duracion_s > maximo_s) return false;
  if (repeticiones < 1 || repeticiones > PRUEBA_REPETICIONES_MAXIMAS) return false;
  return duracion_s * repeticiones <= maximo_s;
}

ResultadoPrueba PruebaSalidas::pedir(Actuador actuador, uint32_t duracion_s,
                                     uint32_t repeticiones, uint64_t ahora_ms,
                                     const EstadoActuador& estado, bool en_pausa) {
  if (!prueba_valida(actuador, duracion_s, repeticiones)) return ResultadoPrueba::Invalida;
  if (activa(ahora_ms)) return ResultadoPrueba::EnCurso;
  if (!estado.instalado) return ResultadoPrueba::NoInstalado;
  if (en_pausa) return ResultadoPrueba::EnPausa;
  if (estado.bloqueo_restante_s > 0) return ResultadoPrueba::Bloqueado;
  if (espera_restante_s(actuador, ahora_ms) > 0) return ResultadoPrueba::Espera;

  actuador_ = actuador;
  desde_ms_ = ahora_ms;
  duracion_ms_ = duracion_s * 1000;
  repeticiones_ = repeticiones;
  hubo_[static_cast<int>(actuador)] = true;
  fin_ms_[static_cast<int>(actuador)] = ahora_ms + total_ms();
  return ResultadoPrueba::Aceptada;
}

void PruebaSalidas::cortar(uint64_t ahora_ms) {
  if (!activa(ahora_ms)) return;
  fin_ms_[static_cast<int>(actuador_)] = ahora_ms;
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
  int indice = static_cast<int>(actuador);
  if (actuador == Actuador::Ninguno || !hubo_[indice]) return 0;
  uint64_t libre_ms = fin_ms_[indice] + static_cast<uint64_t>(PRUEBA_ESPERA_S) * 1000;
  if (ahora_ms >= libre_ms) return 0;
  return static_cast<uint32_t>((libre_ms - ahora_ms + 999) / 1000);
}

}  // namespace setops
