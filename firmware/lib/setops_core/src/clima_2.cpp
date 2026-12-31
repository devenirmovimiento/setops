#include "clima_2.h"

namespace setops {

SensorClima2::SensorClima2(const SegundoClima& declarado, uint32_t ahora_s)
    : declarado_(declarado),
      lector_(declarado.modelo, direcciones_clima_2(declarado.modelo)),
      seguimiento_(ahora_s) {}

bool SensorClima2::atender(BusI2c& bus, bool bus_bien, uint32_t ahora_ms, uint32_t ahora_s) {
  if (!declarado_.instalado || !bus_bien) return false;
  // Resta sin signo: aguanta el desbordamiento de millis() a los 49 días.
  if (empezado_ && ahora_ms - ultima_ms_ < clima_2::PERIODO_MS) return false;
  empezado_ = true;
  ultima_ms_ = ahora_ms;

  LecturaSht45 lectura;
  const CodigoFallo codigo = lector_.medir(bus, lectura);
  if (codigo != CodigoFallo::Ninguno) {
    seguimiento_.fallo(ahora_s, codigo);
    return true;
  }
  // Clavado en el 100 %: está mojado y su lectura no vale, como la del principal.
  if (saturacion_.actualizar(lectura.al_limite, ahora_s)) {
    seguimiento_.fallo(ahora_s, CodigoFallo::Saturado);
    return true;
  }
  lectura_ = lectura;
  seguimiento_.lectura_valida(ahora_s);
  return true;
}

bool SensorClima2::aire_exterior(const CorreccionSht45& correccion, uint32_t ahora_s,
                                 LecturaSht45& aire) const {
  if (!declarado_.instalado || declarado_.sitio != SitioClima::Exterior) return false;
  if (!seguimiento_.ok(ahora_s)) return false;
  aire = corregir_sht45(lectura_, correccion);
  return true;
}

bool SensorClima2::aire_de_la_caja(const CorreccionSht45& correccion, uint32_t ahora_s,
                                   LecturaSht45& aire) const {
  if (!declarado_.instalado || declarado_.sitio != SitioClima::Caja) return false;
  if (!seguimiento_.ok(ahora_s)) return false;
  aire = corregir_sht45(lectura_, correccion);
  return true;
}

}  // namespace setops
