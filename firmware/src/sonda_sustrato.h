// Sonda DS18B20 de temperatura del sustrato, en un bus de un hilo (el pin de la composición;
// de fábrica, PIN_SONDA_SUSTRATO).
// El ritmo de pedir y leer y el filtro de lecturas imposibles están en lib/setops_core
// (sustrato.h), con tests nativos. Solo informa: ningún actuador depende de ella.
#pragma once

#include <stdint.h>

#include <string>

#include "sustrato.h"

namespace sonda_sustrato {

// El pin del bus, el de la composición del arranque. Se llama una vez en setup(), antes de
// atender(); deja el pin como entrada (como hacía el constructor con el pin fijo).
void iniciar(int pin);

// Se llama en cada vuelta de loop(). `instalada` es el ajuste `sonda_sustrato`: con false
// no toca el bus. No espera a la conversión (unos 750 ms): la pide y la recoge en una
// vuelta posterior, y cada paso ocupa el bus unos pocos milisegundos.
void atender(bool instalada, uint32_t ahora_ms, uint32_t ahora_s);

const setops::SondaSustrato& sonda();

// Para GET /api/placa: si hay una sonda localizada en el bus y su código ROM (16 cifras
// hexadecimales; vacío si no hay ninguna).
bool detectada();
std::string serie();

}  // namespace sonda_sustrato
