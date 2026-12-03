#include "diagnostico.h"

namespace setops {

const char* texto_motivo_reinicio(int causa) {
  switch (causa) {
    case causa_reinicio::ENCENDIDO: return motivo_reinicio::ENCENDIDO;
    case causa_reinicio::PERRO_INT:
    case causa_reinicio::PERRO_TAREA:
    case causa_reinicio::PERRO_OTRO: return motivo_reinicio::PERRO_GUARDIAN;
    case causa_reinicio::CAIDA_TENSION:
    case causa_reinicio::PICO_TENSION: return motivo_reinicio::CAIDA_TENSION;
    case causa_reinicio::SOFTWARE: return motivo_reinicio::REINICIO_PEDIDO;
    case causa_reinicio::PANICO:
    case causa_reinicio::CPU_BLOQUEADA: return motivo_reinicio::PANICO;
    default: return motivo_reinicio::OTRO;
  }
}

void MaximoVentana::registrar(uint32_t ahora_ms, uint32_t valor) {
  uint32_t numero = ahora_ms / CUBETA_MS;
  Cubeta& cubeta = cubetas_[numero % CUBETAS];
  if (!cubeta.usada || cubeta.numero != numero) {
    cubeta.usada = true;
    cubeta.numero = numero;
    cubeta.maximo = valor;
  } else if (valor > cubeta.maximo) {
    cubeta.maximo = valor;
  }
}

bool MaximoVentana::maximo(uint32_t ahora_ms, uint32_t& valor) const {
  uint32_t actual = ahora_ms / CUBETA_MS;
  bool hay = false;
  uint32_t mayor = 0;
  for (const Cubeta& cubeta : cubetas_) {
    if (!cubeta.usada) continue;
    // La actual y las CUBETAS - 1 anteriores; la resta sin signo descarta también
    // cubetas "del futuro" que dejaría un reloj que vuelve atrás.
    if (actual - cubeta.numero >= CUBETAS) continue;
    if (!hay || cubeta.maximo > mayor) mayor = cubeta.maximo;
    hay = true;
  }
  if (hay) valor = mayor;
  return hay;
}

}  // namespace setops
