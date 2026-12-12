// Decide si merece la pena escribir un texto en la NVS: si lo guardado ya es lo mismo, no
// se escribe (cada escritura gasta ciclos de la flash). Lógica pura (sin Arduino).
#pragma once

#include <string>

namespace setops {

// true si la clave existe y su texto guardado es idéntico al nuevo. Una clave que no existe
// nunca cuenta como igual, ni siquiera para un texto vacío: hay que crearla.
bool texto_ya_guardado(bool hay_guardado, const std::string& guardado, const std::string& nuevo);

}  // namespace setops
