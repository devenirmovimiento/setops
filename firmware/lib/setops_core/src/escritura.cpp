#include "escritura.h"

namespace setops {

bool texto_ya_guardado(bool hay_guardado, const std::string& guardado, const std::string& nuevo) {
  return hay_guardado && guardado == nuevo;
}

}  // namespace setops
