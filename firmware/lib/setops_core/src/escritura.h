// Decide si merece la pena escribir un valor en la NVS: si lo guardado ya es lo mismo, no
// se escribe (cada escritura gasta ciclos de la flash). Lógica pura (sin Arduino).
#pragma once

#include <cstdint>
#include <string>

namespace setops {

// true si la clave existe y su texto guardado es idéntico al nuevo. Una clave que no existe
// nunca cuenta como igual, ni siquiera para un texto vacío: hay que crearla.
bool texto_ya_guardado(bool hay_guardado, const std::string& guardado, const std::string& nuevo);

// Lo mismo para un número (o un sí/no, como 0 y 1).
bool numero_ya_guardado(bool hay_guardado, uint32_t guardado, uint32_t nuevo);

}  // namespace setops
