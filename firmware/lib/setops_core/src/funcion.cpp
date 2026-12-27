#include "funcion.h"

namespace setops {

namespace {

struct NombreFuncion {
  Funcion funcion;
  const char* id;
};

const NombreFuncion FUNCIONES[] = {
    {Funcion::Humedad, ID_HUMEDAD},           {Funcion::Extraccion, ID_EXTRACCION},
    {Funcion::Calor, ID_CALOR},               {Funcion::Luz, ID_LUZ},
    {Funcion::Recirculacion, ID_RECIRCULACION}, {Funcion::Rellenado, ID_RELLENADO},
    {Funcion::Riego, ID_RIEGO},               {Funcion::Secado, ID_SECADO},
    {Funcion::Frio, ID_FRIO},                 {Funcion::Co2, ID_CO2},
};

}  // namespace

const char* id_funcion(Funcion funcion) {
  for (const NombreFuncion& nombre : FUNCIONES) {
    if (nombre.funcion == funcion) return nombre.id;
  }
  return ID_HUMEDAD;
}

bool funcion_desde_id(const std::string& id, Funcion& funcion) {
  for (const NombreFuncion& nombre : FUNCIONES) {
    if (id == nombre.id) {
      funcion = nombre.funcion;
      return true;
    }
  }
  return false;
}

}  // namespace setops
