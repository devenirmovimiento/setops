#include "sensores.h"

#include <cmath>

namespace setops {

namespace {

uint16_t palabra(const uint8_t* bytes) {
  return static_cast<uint16_t>((bytes[0] << 8) | bytes[1]);
}

bool palabra_valida(const uint8_t* bytes) {
  return crc8_sensirion(bytes, 2) == bytes[2];
}

double un_decimal(double valor) { return std::round(valor * 10.0) / 10.0; }

}  // namespace

uint8_t crc8_sensirion(const uint8_t* datos, size_t longitud) {
  uint8_t crc = 0xFF;
  for (size_t i = 0; i < longitud; i++) {
    crc ^= datos[i];
    for (int bit = 0; bit < 8; bit++) {
      crc = (crc & 0x80) ? static_cast<uint8_t>((crc << 1) ^ 0x31)
                         : static_cast<uint8_t>(crc << 1);
    }
  }
  return crc;
}

const char* texto_codigo(CodigoFallo codigo) {
  switch (codigo) {
    case CodigoFallo::SinRespuesta: return "sin_respuesta";
    case CodigoFallo::Crc: return "crc";
    case CodigoFallo::FueraDeRango: return "fuera_de_rango";
    case CodigoFallo::Saturado: return "saturado";
    case CodigoFallo::Ninguno: break;
  }
  return "";
}

CodigoFallo interpretar_sht45(const uint8_t trama[6], LecturaSht45& lectura) {
  if (!palabra_valida(trama) || !palabra_valida(trama + 3)) return CodigoFallo::Crc;

  // Fórmulas de la hoja de datos del SHT4x.
  double temperatura = -45.0 + 175.0 * palabra(trama) / 65535.0;
  double humedad = -6.0 + 125.0 * palabra(trama + 3) / 65535.0;

  // Rango de trabajo del sensor: -40 a 125 °C. La HR bruta puede salirse un poco de
  // 0-100 y se recorta, pero más allá de la tolerancia es una lectura rota.
  if (temperatura < -40.0 || temperatura > 125.0) return CodigoFallo::FueraDeRango;
  if (humedad < -5.0 || humedad > 118.0) return CodigoFallo::FueraDeRango;

  lectura.al_limite = humedad >= 100.0;
  if (humedad < 0.0) humedad = 0.0;
  if (humedad > 100.0) humedad = 100.0;
  lectura.temperatura_c = un_decimal(temperatura);
  lectura.humedad_pct = un_decimal(humedad);
  return CodigoFallo::Ninguno;
}

CodigoFallo interpretar_scd40(const uint8_t trama[9], LecturaScd40& lectura) {
  if (!palabra_valida(trama) || !palabra_valida(trama + 3) || !palabra_valida(trama + 6)) {
    return CodigoFallo::Crc;
  }
  uint16_t co2 = palabra(trama);
  // El SCD40 da 0 ppm cuando la medida no vale y nunca pasa de 40000.
  if (co2 == 0 || co2 > 40000) return CodigoFallo::FueraDeRango;

  lectura.co2_ppm = co2;
  lectura.temperatura_c = un_decimal(-45.0 + 175.0 * palabra(trama + 3) / 65535.0);
  lectura.humedad_pct = un_decimal(100.0 * palabra(trama + 6) / 65535.0);
  return CodigoFallo::Ninguno;
}

bool interpretar_dato_listo_scd40(const uint8_t trama[3], bool& listo) {
  if (!palabra_valida(trama)) return false;
  // Hay dato nuevo si alguno de los 11 bits bajos está a 1.
  listo = (palabra(trama) & 0x07FF) != 0;
  return true;
}

void SeguimientoSensor::lectura_valida(uint32_t ahora_s) {
  tiene_valida_ = true;
  ultima_valida_s_ = ahora_s;
  codigo_ = CodigoFallo::Ninguno;
  fallos_seguidos_ = 0;
  saturado_ = false;
}

void SeguimientoSensor::fallo(uint32_t ahora_s, CodigoFallo codigo) {
  if (codigo == CodigoFallo::Ninguno) return;
  // `desde` es el inicio de la racha de fallos, aunque el código cambie por el camino.
  if (codigo_ == CodigoFallo::Ninguno) fallo_desde_s_ = ahora_s;
  codigo_ = codigo;
  if (fallos_seguidos_ < 255) fallos_seguidos_++;
  if (codigo == CodigoFallo::Saturado) saturado_ = true;
}

bool SeguimientoSensor::caido() const {
  return saturado_ || fallos_seguidos_ >= FALLOS_SEGUIDOS_PARA_CAIDO;
}

bool SeguimientoSensor::ok(uint32_t ahora_s) const {
  return tiene_valida_ && !caido() && ahora_s - ultima_valida_s_ <= EDAD_MAXIMA_S;
}

bool SeguimientoSensor::edad_s(uint32_t ahora_s, uint32_t& edad) const {
  if (!tiene_valida_) return false;
  edad = ahora_s - ultima_valida_s_;
  return true;
}

bool SeguimientoSensor::fallo_activo(uint32_t ahora_s, CodigoFallo& codigo,
                                     uint32_t& desde_s) const {
  if (caido()) {
    codigo = codigo_;
    desde_s = fallo_desde_s_;
    return true;
  }
  uint32_t referencia = tiene_valida_ ? ultima_valida_s_ : inicio_s_;
  if (ahora_s - referencia > EDAD_MAXIMA_S) {
    if (codigo_ != CodigoFallo::Ninguno) {
      // Fallos sueltos que no llegaron a la cuenta, pero sin lectura válida desde entonces.
      codigo = codigo_;
      desde_s = fallo_desde_s_;
    } else {
      codigo = CodigoFallo::SinRespuesta;
      desde_s = referencia + EDAD_MAXIMA_S;
    }
    return true;
  }
  return false;
}

bool DetectorSaturacion::actualizar(bool al_limite, uint32_t ahora_s) {
  if (!al_limite) {
    al_limite_ = false;
    return false;
  }
  if (!al_limite_) {
    al_limite_ = true;
    desde_s_ = ahora_s;
  }
  return ahora_s - desde_s_ >= SATURACION_TRAS_S;
}

}  // namespace setops
