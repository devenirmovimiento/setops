#include "clima.h"

#include <cmath>
#include <cstring>

#include "bus.h"

namespace setops {

namespace {

constexpr uint8_t SHT45_MEDIR = 0xFD;  // repetibilidad alta, 8,3 ms como mucho
constexpr uint32_t SHT45_CONVERSION_MS = 10;

uint16_t palabra(const uint8_t* bytes) {
  return static_cast<uint16_t>((bytes[0] << 8) | bytes[1]);
}

bool palabra_valida(const uint8_t* bytes) { return crc8_sensirion(bytes, 2) == bytes[2]; }

double un_decimal(double valor) { return std::round(valor * 10.0) / 10.0; }

// El BME280 guarda la calibración con el byte bajo primero.
uint16_t sin_signo(const uint8_t* bytes) {
  return static_cast<uint16_t>(bytes[0] | (bytes[1] << 8));
}
int16_t con_signo(const uint8_t* bytes) { return static_cast<int16_t>(sin_signo(bytes)); }

// 12 bits en complemento a dos.
int16_t doce_bits(int valor) { return static_cast<int16_t>(valor >= 2048 ? valor - 4096 : valor); }

bool escribir_comando(BusI2c& bus, uint8_t direccion, uint16_t comando) {
  const uint8_t bytes[2] = {static_cast<uint8_t>(comando >> 8),
                            static_cast<uint8_t>(comando & 0xFF)};
  return bus.escribir(direccion, bytes, sizeof(bytes));
}

bool leer_registros(BusI2c& bus, uint8_t direccion, uint8_t registro, uint8_t* destino,
                    size_t cuantos) {
  return bus.escribir(direccion, &registro, 1) && bus.leer(direccion, destino, cuantos);
}

// Las tramas del BME280 no llevan CRC: se leen dos veces y tienen que salir iguales. Los
// registros no cambian solos, porque el sensor duerme entre medidas.
CodigoFallo leer_dos_veces(BusI2c& bus, uint8_t direccion, uint8_t registro, uint8_t* destino,
                           size_t cuantos) {
  uint8_t otra[bme280::BYTES_CALIBRACION];
  if (!leer_registros(bus, direccion, registro, destino, cuantos) ||
      !leer_registros(bus, direccion, registro, otra, cuantos)) {
    return CodigoFallo::SinRespuesta;
  }
  return std::memcmp(destino, otra, cuantos) == 0 ? CodigoFallo::Ninguno : CodigoFallo::Crc;
}

// Humedad de un sensor que no pasa del 100 %: marcarlo ya es estar al límite.
void anotar(double temperatura, double humedad, LecturaSht45& lectura) {
  if (humedad < 0.0) humedad = 0.0;
  if (humedad > 100.0) humedad = 100.0;
  lectura.temperatura_c = un_decimal(temperatura);
  lectura.humedad_pct = un_decimal(humedad);
  lectura.al_limite = lectura.humedad_pct >= 100.0;
}

std::string texto_direcciones(const DireccionesClima& direcciones) {
  std::string texto = texto_direccion_i2c(direcciones.primera);
  if (direcciones.segunda != 0) texto += " ni en " + texto_direccion_i2c(direcciones.segunda);
  return texto;
}

}  // namespace

const char* id_modelo_clima(ModeloClima modelo) {
  switch (modelo) {
    case ModeloClima::Sht31: return "sht31";
    case ModeloClima::Bme280: return "bme280";
    case ModeloClima::Sht45: break;
  }
  return "sht45";
}

bool modelo_clima_desde_id(const std::string& id, ModeloClima& modelo) {
  for (ModeloClima m : {ModeloClima::Sht45, ModeloClima::Sht31, ModeloClima::Bme280}) {
    if (id != id_modelo_clima(m)) continue;
    modelo = m;
    return true;
  }
  return false;
}

const char* nombre_modelo_clima(ModeloClima modelo) {
  switch (modelo) {
    case ModeloClima::Sht31: return "SHT31";
    case ModeloClima::Bme280: return "BME280";
    case ModeloClima::Sht45: break;
  }
  return "SHT45";
}

DireccionesClima direcciones_clima(ModeloClima modelo) {
  switch (modelo) {
    case ModeloClima::Sht31: return {sht31::DIRECCION_BAJA, sht31::DIRECCION_ALTA};
    case ModeloClima::Bme280: return {bme280::DIRECCION_BAJA, bme280::DIRECCION_ALTA};
    case ModeloClima::Sht45: break;
  }
  return {DIRECCION_I2C_SHT45, 0};
}

std::string texto_direcciones_clima(ModeloClima modelo) {
  return texto_direcciones(direcciones_clima(modelo));
}

const char* id_sitio_clima(SitioClima sitio) {
  return sitio == SitioClima::Exterior ? "exterior" : "caja";
}

bool sitio_clima_desde_id(const std::string& id, SitioClima& sitio) {
  for (SitioClima s : {SitioClima::Caja, SitioClima::Exterior}) {
    if (id != id_sitio_clima(s)) continue;
    sitio = s;
    return true;
  }
  return false;
}

bool operator==(const SegundoClima& a, const SegundoClima& b) {
  return a.instalado == b.instalado && a.modelo == b.modelo && a.sitio == b.sitio;
}

bool modelo_vale_de_segundo(ModeloClima modelo) {
  return modelo == ModeloClima::Sht31 || modelo == ModeloClima::Bme280;
}

DireccionesClima direcciones_clima_2(ModeloClima modelo) {
  if (modelo == ModeloClima::Sht31) return {sht31::DIRECCION_ALTA, 0};
  return direcciones_clima(modelo);
}

std::string texto_direcciones_clima_2(ModeloClima modelo) {
  return texto_direcciones(direcciones_clima_2(modelo));
}

bool comparten_direccion(ModeloClima principal, ModeloClima segundo) {
  const DireccionesClima suyas = direcciones_clima(principal);
  const DireccionesClima otras = direcciones_clima_2(segundo);
  for (uint8_t a : {suyas.primera, suyas.segunda}) {
    for (uint8_t b : {otras.primera, otras.segunda}) {
      if (a != 0 && a == b) return true;
    }
  }
  return false;
}

CodigoFallo interpretar_sht31(const uint8_t trama[6], LecturaSht45& lectura) {
  if (!palabra_valida(trama) || !palabra_valida(trama + 3)) return CodigoFallo::Crc;
  const double temperatura = -45.0 + 175.0 * palabra(trama) / 65535.0;
  if (temperatura < -40.0 || temperatura > 125.0) return CodigoFallo::FueraDeRango;
  // La fórmula del SHT3x ya va de 0 a 100 (la del SHT4x, de -6 a 119).
  anotar(temperatura, 100.0 * palabra(trama + 3) / 65535.0, lectura);
  return CodigoFallo::Ninguno;
}

bme280::Calibracion bme280::interpretar_calibracion(const uint8_t bytes[BYTES_CALIBRACION]) {
  Calibracion c;
  c.t1 = sin_signo(bytes);
  c.t2 = con_signo(bytes + 2);
  c.t3 = con_signo(bytes + 4);
  c.p1 = sin_signo(bytes + 6);
  c.p2 = con_signo(bytes + 8);
  c.p3 = con_signo(bytes + 10);
  c.p4 = con_signo(bytes + 12);
  c.p5 = con_signo(bytes + 14);
  c.p6 = con_signo(bytes + 16);
  c.p7 = con_signo(bytes + 18);
  c.p8 = con_signo(bytes + 20);
  c.p9 = con_signo(bytes + 22);
  c.h1 = bytes[25];  // 0xA1; el 0xA0 no se usa
  const uint8_t* h = bytes + BYTES_CALIBRACION_1;
  c.h2 = con_signo(h);
  c.h3 = h[2];
  // h4 y h5 son de 12 bits y comparten el byte 0xE5.
  c.h4 = doce_bits((h[3] << 4) | (h[4] & 0x0F));
  c.h5 = doce_bits((h[5] << 4) | (h[4] >> 4));
  c.h6 = static_cast<int8_t>(h[6]);
  return c;
}

CodigoFallo interpretar_bme280(const uint8_t trama[bme280::BYTES_MEDIDA],
                               const bme280::Calibracion& c, LecturaSht45& lectura,
                               double& presion_hpa) {
  // Lo pedido tiene que seguir en los registros (los dos bits bajos, el modo, ya a cero): si se
  // quedó sin corriente a media medida están como de fábrica y los datos no son de ahora.
  if ((trama[0] & 0x07) != bme280::CTRL_HUM || trama[2] != (bme280::CTRL_MEAS & 0xFC) ||
      (trama[1] & bme280::MIDIENDO) != 0) {
    return CodigoFallo::SinRespuesta;
  }
  const uint8_t* datos = trama + 5;  // 0xF7
  const int32_t cruda_p = (datos[0] << 12) | (datos[1] << 4) | (datos[2] >> 4);
  const int32_t cruda_t = (datos[3] << 12) | (datos[4] << 4) | (datos[5] >> 4);
  const int32_t cruda_h = (datos[6] << 8) | datos[7];
  // Un canal sin medir da 0x80000 (0x8000 en humedad), pero no se rechaza ese valor: cae en medio
  // del rango, y lo daría a veces una medida buena. Que se ha medido lo dicen los registros de
  // arriba, leídos en la misma ráfaga.

  // Compensación de la hoja de datos (4.2.3), en coma flotante.
  double a = (cruda_t / 16384.0 - c.t1 / 1024.0) * c.t2;
  double b = cruda_t / 131072.0 - c.t1 / 8192.0;
  const double t_fina = a + b * b * c.t3;
  const double temperatura = t_fina / 5120.0;

  a = t_fina / 2.0 - 64000.0;
  b = a * a * c.p6 / 32768.0 + a * c.p5 * 2.0;
  b = b / 4.0 + c.p4 * 65536.0;
  a = (c.p3 * a * a / 524288.0 + c.p2 * a) / 524288.0;
  a = (1.0 + a / 32768.0) * c.p1;
  if (!(a > 0.0)) return CodigoFallo::FueraDeRango;  // calibración imposible: dividiría por cero
  double presion = (1048576.0 - cruda_p - b / 4096.0) * 6250.0 / a;
  a = c.p9 * presion * presion / 2147483648.0;
  b = presion * c.p8 / 32768.0;
  presion = (presion + (a + b + c.p7) / 16.0) / 100.0;

  const double x = t_fina - 76800.0;
  const double lineal = (cruda_h - (c.h4 * 64.0 + c.h5 / 16384.0 * x)) *
                        (c.h2 / 65536.0 *
                         (1.0 + c.h6 / 67108864.0 * x * (1.0 + c.h3 / 67108864.0 * x)));
  const double humedad = lineal * (1.0 - c.h1 * lineal / 524288.0);

  // El rango de trabajo del sensor; en humedad, con la misma tolerancia que el SHT45. Escrito
  // para que un NaN tampoco pase.
  if (!(temperatura >= -40.0 && temperatura <= 85.0)) return CodigoFallo::FueraDeRango;
  if (!(presion >= 300.0 && presion <= 1100.0)) return CodigoFallo::FueraDeRango;
  if (!(humedad >= -5.0 && humedad <= 118.0)) return CodigoFallo::FueraDeRango;
  anotar(temperatura, humedad, lectura);
  presion_hpa = un_decimal(presion);
  return CodigoFallo::Ninguno;
}

LectorClima::LectorClima(ModeloClima modelo) : LectorClima(modelo, direcciones_clima(modelo)) {}

LectorClima::LectorClima(ModeloClima modelo, DireccionesClima donde)
    : modelo_(modelo), donde_(donde), direccion_(donde.primera) {}

bool LectorClima::presion_hpa(double& hpa) const {
  if (!hay_presion_) return false;
  hpa = presion_hpa_;
  return true;
}

CodigoFallo LectorClima::medir(BusI2c& bus, LecturaSht45& lectura) {
  hay_presion_ = false;
  if (!localizado_ && !localizar(bus)) return CodigoFallo::SinRespuesta;
  const CodigoFallo codigo = medir_localizado(bus, lectura);
  if (codigo != CodigoFallo::SinRespuesta) {
    sin_respuesta_ = 0;
  } else if (++sin_respuesta_ >= FALLOS_SEGUIDOS_PARA_CAIDO) {
    sin_respuesta_ = 0;
    localizado_ = false;
    hay_calibracion_ = false;
  }
  return codigo;
}

bool LectorClima::localizar(BusI2c& bus) {
  for (uint8_t direccion : {donde_.primera, donde_.segunda}) {
    if (direccion == 0 || !es_el_declarado(bus, direccion)) continue;
    direccion_ = direccion;
    localizado_ = true;
    return true;
  }
  return false;
}

bool LectorClima::es_el_declarado(BusI2c& bus, uint8_t direccion) const {
  switch (modelo_) {
    case ModeloClima::Sht31: {
      uint8_t estado[3];
      if (!escribir_comando(bus, direccion, sht31::ESTADO)) return false;
      bus.esperar(1);
      return bus.leer(direccion, estado, sizeof(estado)) && palabra_valida(estado);
    }
    case ModeloClima::Bme280: {
      uint8_t id = 0;
      return leer_registros(bus, direccion, bme280::REG_ID, &id, 1) && id == bme280::ID;
    }
    case ModeloClima::Sht45: break;
  }
  // El SHT45 no necesita prueba: la orden de medir (0xFD) no existe en el SHT31.
  return true;
}

CodigoFallo LectorClima::medir_localizado(BusI2c& bus, LecturaSht45& lectura) {
  return modelo_ == ModeloClima::Bme280 ? medir_bme280(bus, lectura)
                                        : medir_sensirion(bus, lectura);
}

CodigoFallo LectorClima::medir_sensirion(BusI2c& bus, LecturaSht45& lectura) {
  const bool es_sht31 = modelo_ == ModeloClima::Sht31;
  const bool pedida = es_sht31 ? escribir_comando(bus, direccion_, sht31::MEDIR)
                               : bus.escribir(direccion_, &SHT45_MEDIR, 1);
  if (!pedida) return CodigoFallo::SinRespuesta;
  bus.esperar(es_sht31 ? sht31::CONVERSION_MS : SHT45_CONVERSION_MS);
  uint8_t trama[6];
  if (!bus.leer(direccion_, trama, sizeof(trama))) return CodigoFallo::SinRespuesta;
  return es_sht31 ? interpretar_sht31(trama, lectura) : interpretar_sht45(trama, lectura);
}

CodigoFallo LectorClima::medir_bme280(BusI2c& bus, LecturaSht45& lectura) {
  if (!hay_calibracion_) {
    uint8_t bytes[bme280::BYTES_CALIBRACION];
    CodigoFallo codigo = leer_dos_veces(bus, direccion_, bme280::REG_CALIBRACION_1, bytes,
                                        bme280::BYTES_CALIBRACION_1);
    if (codigo == CodigoFallo::Ninguno) {
      codigo = leer_dos_veces(bus, direccion_, bme280::REG_CALIBRACION_2,
                              bytes + bme280::BYTES_CALIBRACION_1, bme280::BYTES_CALIBRACION_2);
    }
    if (codigo != CodigoFallo::Ninguno) return codigo;
    calibracion_ = bme280::interpretar_calibracion(bytes);
    hay_calibracion_ = true;
  }
  // Se pide entera cada vez: si el sensor se reinició, vuelve a tener lo que necesita. ctrl_hum
  // no vale hasta que se escribe ctrl_meas (5.4.3), así que va antes.
  const uint8_t orden[4] = {bme280::REG_CTRL_HUM, bme280::CTRL_HUM, bme280::REG_CTRL_MEAS,
                            bme280::CTRL_MEAS};
  if (!bus.escribir(direccion_, orden, sizeof(orden))) return CodigoFallo::SinRespuesta;
  bus.esperar(bme280::CONVERSION_MS);
  uint8_t trama[bme280::BYTES_MEDIDA];
  CodigoFallo codigo =
      leer_dos_veces(bus, direccion_, bme280::REG_CTRL_HUM, trama, sizeof(trama));
  if (codigo != CodigoFallo::Ninguno) return codigo;
  codigo = interpretar_bme280(trama, calibracion_, lectura, presion_hpa_);
  hay_presion_ = codigo == CodigoFallo::Ninguno;
  // Con una calibración leída a medio arrancar saldría todo fuera de rango para siempre.
  if (codigo == CodigoFallo::FueraDeRango) hay_calibracion_ = false;
  return codigo;
}

}  // namespace setops
