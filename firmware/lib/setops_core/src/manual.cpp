#include "manual.h"

#include <cstring>

namespace setops {

const char* texto_modo_manual(ModoManual modo) {
  switch (modo) {
    case ModoManual::Encendido: return "encendido";
    case ModoManual::Apagado: return "apagado";
    case ModoManual::Auto: break;
  }
  return "auto";
}

bool modo_manual_por_texto(const char* texto, ModoManual& modo) {
  if (texto == nullptr) return false;
  if (std::strcmp(texto, "auto") == 0) {
    modo = ModoManual::Auto;
  } else if (std::strcmp(texto, "encendido") == 0) {
    modo = ModoManual::Encendido;
  } else if (std::strcmp(texto, "apagado") == 0) {
    modo = ModoManual::Apagado;
  } else {
    return false;
  }
  return true;
}

bool ModosManuales::alguna() const {
  for (ModoManual m : modo) {
    if (m != ModoManual::Auto) return true;
  }
  return false;
}

bool ModosManuales::operator==(const ModosManuales& otros) const {
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    if (modo[i] != otros.modo[i]) return false;
  }
  return true;
}

}  // namespace setops
