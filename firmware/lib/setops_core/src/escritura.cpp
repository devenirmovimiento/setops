#include "escritura.h"

namespace setops {

bool texto_ya_guardado(bool hay_guardado, const std::string& guardado, const std::string& nuevo) {
  return hay_guardado && guardado == nuevo;
}

bool numero_ya_guardado(bool hay_guardado, uint32_t guardado, uint32_t nuevo) {
  return hay_guardado && guardado == nuevo;
}

}  // namespace setops
