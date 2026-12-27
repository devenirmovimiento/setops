#include "ezo.h"

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>

namespace setops {

namespace {

// Unas versiones contestan «?I,pH,2.1» y otras «?I,PH,1.0»: se compara en mayúsculas.
bool empieza_por(const std::string& texto, const char* prefijo) {
  size_t i = 0;
  for (; prefijo[i] != '\0'; i++) {
    if (i >= texto.size() ||
        std::toupper(static_cast<unsigned char>(texto[i])) != prefijo[i]) {
      return false;
    }
  }
  return true;
}

std::string con_dos_decimales(const char* orden, double valor) {
  char texto[32];
  std::snprintf(texto, sizeof(texto), "%s%.2f", orden, valor);
  return texto;
}

}  // namespace

uint8_t ProtocoloEzo::direccion(MagnitudAgua sonda) const {
  return sonda == MagnitudAgua::Ph ? ezo::DIRECCION_PH : ezo::DIRECCION_EC;
}

OrdenAgua ProtocoloEzo::identificar() const { return {"I", ezo::ESPERA_CORTA_MS}; }

bool ProtocoloEzo::es(MagnitudAgua sonda, const std::string& respuesta) const {
  return empieza_por(respuesta, sonda == MagnitudAgua::Ph ? "?I,PH," : "?I,EC,");
}

OrdenAgua ProtocoloEzo::compensar(double temperatura_c) const {
  return {con_dos_decimales("T,", temperatura_c), ezo::ESPERA_CORTA_MS};
}

OrdenAgua ProtocoloEzo::medir() const { return {"R", ezo::ESPERA_MEDIDA_MS}; }

OrdenAgua ProtocoloEzo::consultar_calibracion() const { return {"Cal,?", ezo::ESPERA_CORTA_MS}; }

OrdenAgua ProtocoloEzo::calibrar(const PeticionCalibracionAgua& peticion, int intento) const {
  if (intento > 0) {
    // El patrón de EC es «Cal,n», y «Cal,one,n» en las versiones antiguas.
    if (intento == 1 && peticion.punto == PuntoAgua::Patron) {
      return {con_dos_decimales("Cal,one,", peticion.valor), ezo::ESPERA_CALIBRACION_MS};
    }
    return {};
  }
  switch (peticion.punto) {
    case PuntoAgua::Medio:
      return {con_dos_decimales("Cal,mid,", peticion.valor), ezo::ESPERA_CALIBRACION_MS};
    case PuntoAgua::Bajo:
      return {con_dos_decimales("Cal,low,", peticion.valor), ezo::ESPERA_CALIBRACION_MS};
    case PuntoAgua::Alto:
      return {con_dos_decimales("Cal,high,", peticion.valor), ezo::ESPERA_CALIBRACION_MS};
    case PuntoAgua::Seco: return {"Cal,dry", ezo::ESPERA_CALIBRACION_MS};
    case PuntoAgua::Patron:
      return {con_dos_decimales("Cal,", peticion.valor), ezo::ESPERA_CALIBRACION_MS};
    case PuntoAgua::Borrar: return {"Cal,clear", ezo::ESPERA_CORTA_MS};
  }
  return {};
}

RespuestaAgua ProtocoloEzo::interpretar(const uint8_t* datos, size_t cuantos,
                                        std::string& texto) const {
  texto.clear();
  if (cuantos == 0) return RespuestaAgua::SinDatos;
  switch (datos[0]) {
    case ezo::BIEN: break;
    case ezo::RECHAZADA: return RespuestaAgua::Rechazada;
    case ezo::OCUPADA: return RespuestaAgua::Ocupada;
    default: return RespuestaAgua::SinDatos;
  }
  for (size_t i = 1; i < cuantos && datos[i] != 0; i++) texto += static_cast<char>(datos[i]);
  return RespuestaAgua::Bien;
}

// La de EC puede traer detrás los sólidos disueltos, la salinidad y la densidad, separados por
// comas: la conductividad va siempre primero. Si se le ha quitado (orden «O»), no se distingue de
// otra: docs/hardware.md dice que no se toque.
bool ProtocoloEzo::valor(MagnitudAgua sonda, const std::string& respuesta, double& valor) const {
  const char* inicio = respuesta.c_str();
  char* fin = nullptr;
  const double leido = std::strtod(inicio, &fin);
  if (fin == inicio || (*fin != '\0' && *fin != ',') || !std::isfinite(leido)) return false;
  if (sonda == MagnitudAgua::Ph) {
    if (leido < 0 || leido > agua::PH_MAXIMO) return false;
    valor = std::round(leido * 100.0) / 100.0;
  } else {
    if (leido < 0 || leido > agua::EC_MAXIMA_US_CM) return false;
    valor = std::round(leido * 10.0) / 10.0;
  }
  return true;
}

bool ProtocoloEzo::puntos(const std::string& respuesta, int& puntos) const {
  if (!empieza_por(respuesta, "?CAL,") || respuesta.size() < 6) return false;
  const char cifra = respuesta[5];
  if (cifra < '0' || cifra > '9') return false;
  puntos = cifra - '0';
  return true;
}

}  // namespace setops
