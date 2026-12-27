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

// Las palabras de 16 bits de una trama (cada una con su CRC detrás), en hexadecimal.
bool palabras_a_hex(const uint8_t* trama, size_t palabras, std::string& texto) {
  static const char CIFRAS[] = "0123456789ABCDEF";
  std::string hex;
  for (size_t i = 0; i < palabras; i++) {
    const uint8_t* bytes = trama + i * 3;
    if (!palabra_valida(bytes)) return false;
    for (int b = 0; b < 2; b++) {
      hex += CIFRAS[bytes[b] >> 4];
      hex += CIFRAS[bytes[b] & 0x0F];
    }
  }
  texto = hex;
  return true;
}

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

LecturaSht45 corregir_sht45(const LecturaSht45& medida, const CorreccionSht45& correccion) {
  LecturaSht45 corregida = medida;
  double humedad = medida.humedad_pct + correccion.humedad_pct;
  if (humedad < 0.0) humedad = 0.0;
  if (humedad > 100.0) humedad = 100.0;
  corregida.humedad_pct = un_decimal(humedad);
  corregida.temperatura_c = un_decimal(medida.temperatura_c + correccion.temperatura_c);
  return corregida;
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

bool interpretar_serie_sht45(const uint8_t trama[6], std::string& serie) {
  return palabras_a_hex(trama, 2, serie);
}

bool interpretar_serie_scd40(const uint8_t trama[9], std::string& serie) {
  return palabras_a_hex(trama, 3, serie);
}

const char* id_variante_scd4x(VarianteScd4x variante) {
  switch (variante) {
    case VarianteScd4x::Scd40: return "scd40";
    case VarianteScd4x::Scd41: return "scd41";
    case VarianteScd4x::Scd43: return "scd43";
    case VarianteScd4x::Desconocida: break;
  }
  return nullptr;
}

const char* nombre_variante_scd4x(VarianteScd4x variante) {
  if (variante == VarianteScd4x::Scd41) return "SCD41";
  return variante == VarianteScd4x::Scd43 ? "SCD43" : "SCD40";
}

VarianteScd4x interpretar_variante_scd4x(const uint8_t trama[3]) {
  if (!palabra_valida(trama)) return VarianteScd4x::Desconocida;
  switch (palabra(trama) >> 12) {
    case 0x0: return VarianteScd4x::Scd40;
    case 0x1: return VarianteScd4x::Scd41;
    case 0x5: return VarianteScd4x::Scd43;
    default: return VarianteScd4x::Desconocida;
  }
}

void codificar_escritura_scd40(uint16_t comando, uint16_t argumento,
                               uint8_t trama[TRAMA_ESCRITURA_SCD40]) {
  trama[0] = static_cast<uint8_t>(comando >> 8);
  trama[1] = static_cast<uint8_t>(comando & 0xFF);
  trama[2] = static_cast<uint8_t>(argumento >> 8);
  trama[3] = static_cast<uint8_t>(argumento & 0xFF);
  trama[4] = crc8_sensirion(trama + 2, 2);
}

void trama_altitud_scd40(int altitud_m, uint8_t trama[TRAMA_ESCRITURA_SCD40]) {
  if (altitud_m < 0) altitud_m = 0;
  if (altitud_m > scd40::ALTITUD_MAXIMA_M) altitud_m = scd40::ALTITUD_MAXIMA_M;
  codificar_escritura_scd40(scd40::ALTITUD, static_cast<uint16_t>(altitud_m), trama);
}

void trama_autocalibracion_scd40(bool activa, uint8_t trama[TRAMA_ESCRITURA_SCD40]) {
  codificar_escritura_scd40(scd40::AUTOCALIBRACION, activa ? 1 : 0, trama);
}

void trama_recalibracion_scd40(int referencia_ppm, uint8_t trama[TRAMA_ESCRITURA_SCD40]) {
  // La API ya valida el rango; aquí solo se evita que un valor imposible dé la vuelta.
  if (referencia_ppm < 0) referencia_ppm = 0;
  if (referencia_ppm > 0xFFFF) referencia_ppm = 0xFFFF;
  codificar_escritura_scd40(scd40::RECALIBRAR, static_cast<uint16_t>(referencia_ppm), trama);
}

void trama_presion_scd40(double presion_hpa, uint8_t trama[TRAMA_ESCRITURA_SCD40]) {
  if (!(presion_hpa >= 700.0)) presion_hpa = 700.0;
  if (presion_hpa > 1200.0) presion_hpa = 1200.0;
  codificar_escritura_scd40(scd40::PRESION, static_cast<uint16_t>(std::lround(presion_hpa)), trama);
}

bool PresionScd40::pendiente(double presion_hpa) const {
  return !hay_enviada_ || std::fabs(presion_hpa - enviada_hpa_) >= CAMBIO_HPA;
}

void PresionScd40::enviada(double presion_hpa) {
  hay_enviada_ = true;
  enviada_hpa_ = presion_hpa;
}

RespuestaRecalibracion interpretar_recalibracion_scd40(const uint8_t trama[3],
                                                       int& correccion_ppm) {
  if (!palabra_valida(trama)) return RespuestaRecalibracion::Crc;
  uint16_t valor = palabra(trama);
  if (valor == 0xFFFF) return RespuestaRecalibracion::Rechazada;
  correccion_ppm = static_cast<int>(valor) - 0x8000;
  return RespuestaRecalibracion::Aceptada;
}

void ConfiguracionScd40::aceptada(const ConfigScd40& config) {
  aplicada_ = config;
  hay_aplicada_ = true;
}

void EstabilidadScd40::arranca(uint32_t ahora_s) {
  midiendo_ = true;
  desde_s_ = ahora_s;
}

void EstabilidadScd40::fallo(uint32_t ahora_s) { desde_s_ = ahora_s; }

uint32_t EstabilidadScd40::estable_s(uint32_t ahora_s) const {
  return midiendo_ ? ahora_s - desde_s_ : 0;
}

void SeguimientoSensor::invalidar(uint32_t ahora_s) {
  const SeguimientoSensor antes = *this;
  *this = SeguimientoSensor(ahora_s, antes.edad_maxima_s_);
  fallos_totales_ = antes.fallos_totales_;
  for (int i = 0; i < 4; i++) fallos_por_codigo_[i] = antes.fallos_por_codigo_[i];
}

uint32_t SeguimientoSensor::fallos_de(CodigoFallo codigo) const {
  if (codigo == CodigoFallo::Ninguno) return 0;
  return fallos_por_codigo_[static_cast<int>(codigo) - 1];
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
  // Las dos cuentas se paran a la vez: el desglose siempre suma el total.
  if (fallos_totales_ < UINT32_MAX) {
    fallos_totales_++;
    fallos_por_codigo_[static_cast<int>(codigo) - 1]++;
  }
  if (codigo == CodigoFallo::Saturado) saturado_ = true;
}

bool SeguimientoSensor::caido() const {
  return saturado_ || fallos_seguidos_ >= FALLOS_SEGUIDOS_PARA_CAIDO;
}

bool SeguimientoSensor::ok(uint32_t ahora_s) const {
  return tiene_valida_ && !caido() && ahora_s - ultima_valida_s_ <= edad_maxima_s_;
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
  if (ahora_s - referencia > edad_maxima_s_) {
    if (codigo_ != CodigoFallo::Ninguno) {
      // Fallos sueltos que no llegaron a la cuenta, pero sin lectura válida desde entonces.
      codigo = codigo_;
      desde_s = fallo_desde_s_;
    } else {
      codigo = CodigoFallo::SinRespuesta;
      desde_s = referencia + edad_maxima_s_;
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
