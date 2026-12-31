// El sensor de temperatura y humedad en sus tres modelos (clima.h), con un chip simulado de cada
// uno en un bus simulado: que se lee bien, que el declarado no se confunde con otro, y que las
// salvaguardas por sensor caído valen igual con los tres. Y lo propio del SCD41.
#include <string.h>
#include <unity.h>

#include <initializer_list>

#include <string>

#include "clima.h"
#include "clima_2.h"
#include "control.h"

using namespace setops;

namespace {

void poner_palabra(uint8_t* destino, uint16_t valor) {
  destino[0] = static_cast<uint8_t>(valor >> 8);
  destino[1] = static_cast<uint8_t>(valor & 0xFF);
  destino[2] = crc8_sensirion(destino, 2);
}

// Un chip en su dirección. Contesta como su hoja de datos; a lo que no conoce, NACK.
class BusSimulado : public BusI2c {
 public:
  ModeloClima montado = ModeloClima::Sht45;
  uint8_t direccion = 0x44;
  bool conectado = true;
  bool corromper = false;       // un bit cambiado en cada segunda lectura
  bool sin_corriente = false;   // se reinicia entre la orden y la lectura
  bool siempre_midiendo = false;
  double temperatura = 21.0;
  double humedad = 90.0;
  uint8_t id_bosch = bme280::ID;
  uint16_t bruta_h = 30000;  // la humedad del BME280, sin compensar
  int calentador_sht45 = 0;  // veces que se ha encendido el de un SHT45
  int medidas = 0;
  uint32_t esperado_ms = 0;

  BusSimulado() {
    memset(registros, 0, sizeof(registros));
    // La calibración de ejemplo de Bosch para T y P, y una habitual de humedad.
    const int16_t tp[12] = {27504,  26435, -1000, static_cast<int16_t>(36477), -10685, 3024,
                            2855,   140,   -7,    15500, -14600, 6000};
    for (int i = 0; i < 12; i++) {
      registros[0x88 + 2 * i] = static_cast<uint8_t>(tp[i] & 0xFF);
      registros[0x89 + 2 * i] = static_cast<uint8_t>((tp[i] >> 8) & 0xFF);
    }
    registros[0xA1] = 75;           // h1
    registros[0xE1] = 362 & 0xFF;   // h2
    registros[0xE2] = 362 >> 8;
    registros[0xE3] = 0;            // h3
    registros[0xE4] = 313 >> 4;     // h4
    registros[0xE5] = (313 & 0x0F) | ((50 & 0x0F) << 4);
    registros[0xE6] = 50 >> 4;      // h5
    registros[0xE7] = 30;           // h6
    de_fabrica();
  }

  bool escribir(uint8_t a, const uint8_t* datos, size_t cuantos) override {
    respuesta_ = 0;
    if (!conectado || a != direccion) return false;
    switch (montado) {
      case ModeloClima::Sht45:
        if (datos[0] == 0x24 || datos[0] == 0x2F) calentador_sht45++;
        if (cuantos != 1 || datos[0] != 0xFD) return cuantos == 1;
        medidas++;
        preparar_sensirion((humedad + 6.0) / 125.0);
        return true;
      case ModeloClima::Sht31: {
        if (cuantos != 2) return true;  // comando a medias: lo acepta y no da nada
        const uint16_t comando = static_cast<uint16_t>((datos[0] << 8) | datos[1]);
        if (comando == 0xF32D) {
          poner_palabra(trama_, 0x8010);
          respuesta_ = 3;
        } else if (comando == 0x2400) {
          medidas++;
          preparar_sensirion(humedad / 100.0);
        }
        return true;
      }
      case ModeloClima::Bme280:
        puntero_ = datos[0];
        if (cuantos == 1) return true;
        for (size_t i = 0; i + 1 < cuantos; i += 2) escribir_registro(datos[i], datos[i + 1]);
        return true;
    }
    return false;
  }

  bool leer(uint8_t a, uint8_t* destino, size_t cuantos) override {
    if (!conectado || a != direccion) return false;
    if (montado == ModeloClima::Bme280) {
      registros[0xD0] = id_bosch;
      for (size_t i = 0; i < cuantos; i++) destino[i] = registros[(puntero_ + i) & 0xFF];
    } else {
      if (respuesta_ != cuantos || esperado_ms < pendiente_ms_) return false;
      memcpy(destino, trama_, cuantos);
    }
    if (corromper && (lecturas_++ % 2 == 1 || montado != ModeloClima::Bme280)) destino[0] ^= 0x04;
    return true;
  }

  void esperar(uint32_t ms) override {
    esperado_ms += ms;
    if (sin_corriente) de_fabrica();
  }

 private:
  uint8_t registros[256];
  uint8_t puntero_ = 0;
  uint8_t trama_[6] = {0};
  size_t respuesta_ = 0;
  uint32_t pendiente_ms_ = 0;
  int lecturas_ = 0;

  void preparar_sensirion(double fraccion_h) {
    if (fraccion_h > 1.0) fraccion_h = 1.0;
    poner_palabra(trama_, static_cast<uint16_t>((temperatura + 45.0) / 175.0 * 65535.0 + 0.5));
    poner_palabra(trama_ + 3, static_cast<uint16_t>(fraccion_h * 65535.0 + 0.5));
    respuesta_ = 6;
    // Lo que tarda como mucho: antes, el sensor no da nada.
    pendiente_ms_ = esperado_ms + (montado == ModeloClima::Sht31 ? 15 : 9);
  }

  void de_fabrica() {
    for (int r = 0xF2; r <= 0xFE; r++) registros[r] = 0;
    registros[0xF7] = registros[0xFA] = registros[0xFD] = 0x80;
  }

  void escribir_registro(uint8_t registro, uint8_t valor) {
    registros[registro] = valor;
    if (registro != 0xF4 || (valor & 0x03) != 1) return;
    medidas++;
    registros[0xF4] = valor & 0xFC;
    registros[0xF3] = siempre_midiendo ? 0x08 : 0;
    const uint32_t p = 415148, t = 519888;  // el ejemplo de Bosch: 1006,53 hPa y 25,08 °C
    registros[0xF7] = static_cast<uint8_t>(p >> 12);
    registros[0xF8] = static_cast<uint8_t>(p >> 4);
    registros[0xF9] = static_cast<uint8_t>(p << 4);
    registros[0xFA] = static_cast<uint8_t>(t >> 12);
    registros[0xFB] = static_cast<uint8_t>(t >> 4);
    registros[0xFC] = static_cast<uint8_t>(t << 4);
    registros[0xFD] = static_cast<uint8_t>(bruta_h >> 8);
    registros[0xFE] = static_cast<uint8_t>(bruta_h);
  }
};

const ModeloClima TODOS[] = {ModeloClima::Sht45, ModeloClima::Sht31, ModeloClima::Bme280};

BusSimulado con_chip(ModeloClima modelo) {
  BusSimulado bus;
  bus.montado = modelo;
  bus.direccion = direcciones_clima(modelo).primera;
  return bus;
}

void espera_codigo(CodigoFallo esperado, CodigoFallo real, const char* modelo) {
  TEST_ASSERT_EQUAL_STRING_MESSAGE(texto_codigo(esperado), texto_codigo(real), modelo);
}

}  // namespace

void setUp() {}
void tearDown() {}

void test_ids_y_direcciones() {
  for (ModeloClima m : TODOS) {
    ModeloClima leido = ModeloClima::Sht45;
    TEST_ASSERT_TRUE(modelo_clima_desde_id(id_modelo_clima(m), leido));
    TEST_ASSERT_TRUE(m == leido);
  }
  ModeloClima leido = ModeloClima::Sht31;
  TEST_ASSERT_FALSE(modelo_clima_desde_id("dht22", leido));
  TEST_ASSERT_TRUE(ModeloClima::Sht31 == leido);
  TEST_ASSERT_EQUAL_STRING("0x44", texto_direcciones_clima(ModeloClima::Sht45).c_str());
  TEST_ASSERT_EQUAL_STRING("0x44 ni en 0x45", texto_direcciones_clima(ModeloClima::Sht31).c_str());
  TEST_ASSERT_EQUAL_STRING("0x76 ni en 0x77", texto_direcciones_clima(ModeloClima::Bme280).c_str());
}

void test_cada_sensirion_con_su_formula() {
  for (ModeloClima m : {ModeloClima::Sht45, ModeloClima::Sht31}) {
    BusSimulado bus = con_chip(m);
    LectorClima lector(m);
    LecturaSht45 lectura;
    espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), nombre_modelo_clima(m));
    TEST_ASSERT_EQUAL_DOUBLE(21.0, lectura.temperatura_c);
    TEST_ASSERT_EQUAL_DOUBLE(90.0, lectura.humedad_pct);
    TEST_ASSERT_FALSE(lectura.al_limite);
    double hpa = 0;
    TEST_ASSERT_FALSE(lector.presion_hpa(hpa));
  }
}

// El ejemplo numérico de Bosch (temperatura y presión) y, para la humedad, lo que da la fórmula
// entera de la hoja de datos con los mismos valores: 55,0 %.
void test_bme280_con_el_ejemplo_de_bosch() {
  BusSimulado bus = con_chip(ModeloClima::Bme280);
  LectorClima lector(ModeloClima::Bme280);
  LecturaSht45 lectura;
  espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), "BME280");
  TEST_ASSERT_EQUAL_DOUBLE(25.1, lectura.temperatura_c);
  TEST_ASSERT_DOUBLE_WITHIN(0.11, 55.0, lectura.humedad_pct);
  double hpa = 0;
  TEST_ASSERT_TRUE(lector.presion_hpa(hpa));
  TEST_ASSERT_EQUAL_DOUBLE(1006.5, hpa);
}

void test_calibracion_del_bme280_con_signo() {
  uint8_t bytes[bme280::BYTES_CALIBRACION] = {0};
  bytes[2] = 0xFF;  // t2 = -1
  bytes[3] = 0xFF;
  bytes[25] = 200;  // h1 sin signo
  bytes[29] = 0xFF;  // h4 = 0xFF5 = -11
  bytes[30] = 0xE5;  // h5 = 0xFFE = -2
  bytes[31] = 0xFF;
  bytes[32] = 0x80;  // h6 = -128
  const bme280::Calibracion c = bme280::interpretar_calibracion(bytes);
  TEST_ASSERT_EQUAL(-1, c.t2);
  TEST_ASSERT_EQUAL(200, c.h1);
  TEST_ASSERT_EQUAL(-11, c.h4);
  TEST_ASSERT_EQUAL(-2, c.h5);
  TEST_ASSERT_EQUAL(-128, c.h6);
}

void test_segunda_direccion() {
  for (ModeloClima m : {ModeloClima::Sht31, ModeloClima::Bme280}) {
    BusSimulado bus = con_chip(m);
    bus.direccion = direcciones_clima(m).segunda;
    LectorClima lector(m);
    TEST_ASSERT_EQUAL(direcciones_clima(m).primera, lector.direccion());
    LecturaSht45 lectura;
    espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), nombre_modelo_clima(m));
    TEST_ASSERT_EQUAL(bus.direccion, lector.direccion());
  }
}

// Declarar uno y montar otro nunca da una lectura, y a un SHT45 no se le enciende el calentador
// con la orden de medir del SHT31.
void test_un_modelo_por_otro_no_responde() {
  for (ModeloClima declarado : TODOS) {
    for (ModeloClima montado : TODOS) {
      if (declarado == montado) continue;
      BusSimulado bus = con_chip(montado);
      LectorClima lector(declarado);
      LecturaSht45 lectura;
      for (int i = 0; i < 5; i++) {
        espera_codigo(CodigoFallo::SinRespuesta, lector.medir(bus, lectura),
                      nombre_modelo_clima(declarado));
      }
      TEST_ASSERT_EQUAL(0, bus.calentador_sht45);
      TEST_ASSERT_EQUAL(0, bus.medidas);
    }
  }
}

void test_un_bmp280_no_vale() {
  BusSimulado bus = con_chip(ModeloClima::Bme280);
  bus.id_bosch = 0x58;
  LectorClima lector(ModeloClima::Bme280);
  LecturaSht45 lectura;
  espera_codigo(CodigoFallo::SinRespuesta, lector.medir(bus, lectura), "BMP280");
}

void test_una_trama_corrupta_es_crc_en_todos() {
  for (ModeloClima m : TODOS) {
    BusSimulado bus = con_chip(m);
    LectorClima lector(m);
    LecturaSht45 lectura;
    lector.medir(bus, lectura);
    const double antes = lectura.humedad_pct;
    bus.corromper = true;
    espera_codigo(CodigoFallo::Crc, lector.medir(bus, lectura), nombre_modelo_clima(m));
    TEST_ASSERT_EQUAL_DOUBLE(antes, lectura.humedad_pct);
    double hpa = 0;
    TEST_ASSERT_FALSE(lector.presion_hpa(hpa));
  }
}

void test_bme280_que_no_ha_medido() {
  BusSimulado bus = con_chip(ModeloClima::Bme280);
  LectorClima lector(ModeloClima::Bme280);
  LecturaSht45 lectura;
  bus.siempre_midiendo = true;
  espera_codigo(CodigoFallo::SinRespuesta, lector.medir(bus, lectura), "midiendo");
  bus.siempre_midiendo = false;
  bus.sin_corriente = true;
  espera_codigo(CodigoFallo::SinRespuesta, lector.medir(bus, lectura), "reiniciado");
  bus.sin_corriente = false;
  // 0x8000 es lo que da un canal sin medir, pero también una medida buena de un 70 %.
  bus.bruta_h = 0x8000;
  espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), "70 %");
  bus.bruta_h = 0xFFFF;
  espera_codigo(CodigoFallo::FueraDeRango, lector.medir(bus, lectura), "imposible");
  bus.bruta_h = 30000;
  espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), "recuperado");
}

// Tras caerse se vuelve a buscar: puede volver en la otra dirección.
void test_vuelve_en_otra_direccion() {
  for (ModeloClima m : {ModeloClima::Sht31, ModeloClima::Bme280}) {
    BusSimulado bus = con_chip(m);
    LectorClima lector(m);
    LecturaSht45 lectura;
    lector.medir(bus, lectura);
    bus.direccion = direcciones_clima(m).segunda;
    for (int i = 0; i < 3; i++) {
      espera_codigo(CodigoFallo::SinRespuesta, lector.medir(bus, lectura), nombre_modelo_clima(m));
    }
    espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), nombre_modelo_clima(m));
  }
}

void test_al_limite_al_marcar_100() {
  for (ModeloClima m : TODOS) {
    BusSimulado bus = con_chip(m);
    bus.humedad = 100.0;
    bus.bruta_h = 39000;
    LectorClima lector(m);
    LecturaSht45 lectura;
    espera_codigo(CodigoFallo::Ninguno, lector.medir(bus, lectura), nombre_modelo_clima(m));
    TEST_ASSERT_EQUAL_DOUBLE(100.0, lectura.humedad_pct);
    TEST_ASSERT_TRUE(lectura.al_limite);
  }
}

// --- Las salvaguardas, con los tres modelos ---

namespace {

// La placa entera, cada 2 s como src/bus_sensores.cpp: lector, saturación, seguimiento y lazo.
struct Placa {
  explicit Placa(ModeloClima m) : bus(con_chip(m)), lector(m) {
    consignas = consignas_de_fabrica();
    // Cualquier lectura buena pide niebla y calor.
    consignas.humedad_objetivo_pct = 95;
    consignas.humedad_banda_pct = 3;
    consignas.temperatura_objetivo_c = 28;
  }
  const SalidasControl& hasta(uint32_t hasta_s) {
    for (; ahora <= hasta_s; ahora += 2) {
      LecturaSht45 leida;
      const CodigoFallo codigo = lector.medir(bus, leida);
      if (codigo != CodigoFallo::Ninguno) {
        sensor.fallo(ahora, codigo);
      } else if (saturacion.actualizar(leida.al_limite, ahora)) {
        sensor.fallo(ahora, CodigoFallo::Saturado);
      } else {
        lectura = leida;
        sensor.lectura_valida(ahora);
      }
      EntradasControl e;
      e.ahora_s = ahora;
      e.sht45_ok = sensor.ok(ahora);
      e.temperatura_c = lectura.temperatura_c;
      e.humedad_pct = lectura.humedad_pct;
      e.scd40_ok = true;
      e.co2_ppm = 600;
      e.calentador_instalado = true;
      lazo.actualizar(e, consignas);
    }
    return lazo.salidas();
  }
  BusSimulado bus;
  LectorClima lector;
  SeguimientoSensor sensor;
  DetectorSaturacion saturacion;
  LecturaSht45 lectura;
  LazoControl lazo;
  Consignas consignas;
  uint32_t ahora = 0;
};

void espera_todo_apagado(const SalidasControl& s, const char* modelo) {
  for (const EstadoActuador* a : {&s.atomizador_a, &s.atomizador_b, &s.calentador}) {
    TEST_ASSERT_FALSE_MESSAGE(a->encendido, modelo);
    TEST_ASSERT_EQUAL_STRING_MESSAGE(motivo::FALLO_SENSOR, a->motivo, modelo);
  }
}

}  // namespace

void test_sensor_suelto_apaga_niebla_y_calor() {
  for (ModeloClima m : TODOS) {
    Placa placa(m);
    const char* nombre = nombre_modelo_clima(m);
    const SalidasControl& s = placa.hasta(4);
    TEST_ASSERT_TRUE_MESSAGE(s.atomizador_a.encendido, nombre);
    TEST_ASSERT_EQUAL_STRING_MESSAGE(motivo::BAJO_CONSIGNA, s.calentador.motivo, nombre);
    TEST_ASSERT_TRUE_MESSAGE(s.calentador.encendido, nombre);
    placa.bus.conectado = false;
    // Dos fallos sueltos no cortan; el tercero sí.
    TEST_ASSERT_TRUE_MESSAGE(placa.hasta(8).calentador.encendido, nombre);
    espera_todo_apagado(placa.hasta(10), nombre);
    // Al volver, vuelve a regular.
    placa.bus.conectado = true;
    placa.hasta(14);
    TEST_ASSERT_TRUE_MESSAGE(placa.sensor.ok(14), nombre);
  }
}

void test_tramas_corruptas_apagan_niebla_y_calor() {
  for (ModeloClima m : TODOS) {
    Placa placa(m);
    placa.hasta(4);
    placa.bus.corromper = true;
    espera_todo_apagado(placa.hasta(10), nombre_modelo_clima(m));
  }
}

void test_modelo_equivocado_no_enciende_nunca() {
  for (ModeloClima m : TODOS) {
    Placa placa(m);
    placa.bus = con_chip(m == ModeloClima::Sht45 ? ModeloClima::Sht31 : ModeloClima::Sht45);
    for (uint32_t t = 0; t < 120; t += 2) {
      const SalidasControl& s = placa.hasta(t);
      TEST_ASSERT_FALSE(s.atomizador_a.encendido);
      TEST_ASSERT_FALSE(s.calentador.encendido);
    }
  }
}

void test_saturado_apaga_y_se_recupera() {
  for (ModeloClima m : TODOS) {
    Placa placa(m);
    const char* nombre = nombre_modelo_clima(m);
    placa.hasta(4);
    placa.bus.humedad = 100.0;
    placa.bus.bruta_h = 39000;
    TEST_ASSERT_TRUE_MESSAGE((placa.hasta(60), placa.sensor.ok(60)), nombre);
    espera_todo_apagado(placa.hasta(70), nombre);
    placa.bus.humedad = 90.0;
    placa.bus.bruta_h = 30000;
    placa.hasta(74);
    TEST_ASSERT_TRUE_MESSAGE(placa.sensor.ok(74), nombre);
  }
}

// --- SCD41 y presión ---

void test_variante_del_scd4x() {
  const struct {
    uint16_t palabra;
    const char* id;
  } casos[] = {{0x0440, "scd40"}, {0x1440, "scd41"}, {0x5441, "scd43"}};
  uint8_t trama[3];
  for (const auto& caso : casos) {
    poner_palabra(trama, caso.palabra);
    TEST_ASSERT_EQUAL_STRING(caso.id, id_variante_scd4x(interpretar_variante_scd4x(trama)));
  }
  poner_palabra(trama, 0x9000);
  TEST_ASSERT_NULL(id_variante_scd4x(interpretar_variante_scd4x(trama)));
  poner_palabra(trama, 0x1440);
  trama[2] ^= 1;
  TEST_ASSERT_TRUE(VarianteScd4x::Desconocida == interpretar_variante_scd4x(trama));
  TEST_ASSERT_EQUAL_STRING("SCD40", nombre_variante_scd4x(VarianteScd4x::Desconocida));
}

void test_presion_para_el_scd4x() {
  uint8_t trama[TRAMA_ESCRITURA_SCD40];
  trama_presion_scd40(951.6, trama);
  TEST_ASSERT_EQUAL_HEX8(0xE0, trama[0]);
  TEST_ASSERT_EQUAL_HEX8(0x00, trama[1]);
  TEST_ASSERT_EQUAL(952, (trama[2] << 8) | trama[3]);
  TEST_ASSERT_EQUAL_HEX8(crc8_sensirion(trama + 2, 2), trama[4]);
  trama_presion_scd40(400, trama);
  TEST_ASSERT_EQUAL(700, (trama[2] << 8) | trama[3]);

  PresionScd40 presion;
  TEST_ASSERT_TRUE(presion.pendiente(951.6));
  presion.enviada(951.6);
  TEST_ASSERT_FALSE(presion.pendiente(952.0));
  TEST_ASSERT_TRUE(presion.pendiente(950.5));
  // Al rearrancar, la configuración vuelve a poner la altitud.
  presion.olvidar();
  TEST_ASSERT_TRUE(presion.pendiente(951.6));
}

// --- El segundo sensor de clima (clima_2.h): solo informa ---

namespace {

// El bus con los dos chips, cada uno en su dirección, y la cuenta de a cuál se le habla.
class BusDoble : public BusI2c {
 public:
  BusSimulado principal;
  BusSimulado segundo;
  int al_principal = 0;
  int al_segundo = 0;
  int a_nadie = 0;

  bool escribir(uint8_t a, const uint8_t* datos, size_t cuantos) override {
    BusSimulado* chip = de(a);
    return chip != nullptr && chip->escribir(a, datos, cuantos);
  }
  bool leer(uint8_t a, uint8_t* destino, size_t cuantos) override {
    BusSimulado* chip = de(a);
    return chip != nullptr && chip->leer(a, destino, cuantos);
  }
  void esperar(uint32_t ms) override {
    principal.esperar(ms);
    segundo.esperar(ms);
  }

 private:
  BusSimulado* de(uint8_t a) {
    if (a == principal.direccion) {
      al_principal++;
      return &principal;
    }
    if (a == segundo.direccion) {
      al_segundo++;
      return &segundo;
    }
    a_nadie++;
    return nullptr;
  }
};

BusDoble con_dos(ModeloClima principal, ModeloClima segundo) {
  BusDoble bus;
  bus.principal = con_chip(principal);
  bus.segundo.montado = segundo;
  bus.segundo.direccion = direcciones_clima_2(segundo).primera;
  return bus;
}

SegundoClima declarado(ModeloClima modelo, SitioClima sitio = SitioClima::Caja) {
  SegundoClima segundo;
  segundo.instalado = true;
  segundo.modelo = modelo;
  segundo.sitio = sitio;
  return segundo;
}

// La placa entera con los dos sensores, como src/bus_sensores.cpp y src/main.cpp: el principal
// cada 2 s, el segundo cuando dice su ritmo, y el lazo con lo único que recibe: el principal.
struct PlacaDoble {
  PlacaDoble(ModeloClima m, const SegundoClima& segundo)
      : bus(con_dos(m, segundo.modelo)), lector(m), clima_2(segundo, 0) {
    consignas = consignas_de_fabrica();
  }
  // Avanza hasta `hasta_s` y apunta en `traza` lo que decide el lazo en cada ciclo.
  void hasta(uint32_t hasta_s) {
    for (; ahora <= hasta_s; ahora += 2) {
      LecturaSht45 leida;
      const CodigoFallo codigo = lector.medir(bus, leida);
      if (codigo != CodigoFallo::Ninguno) {
        sensor.fallo(ahora, codigo);
      } else if (saturacion.actualizar(leida.al_limite, ahora)) {
        sensor.fallo(ahora, CodigoFallo::Saturado);
      } else {
        lectura = leida;
        sensor.lectura_valida(ahora);
      }
      clima_2.atender(bus, bus_bien, ahora * 1000, ahora);
      EntradasControl e;
      e.ahora_s = ahora;
      e.sht45_ok = sensor.ok(ahora);
      e.temperatura_c = lectura.temperatura_c;
      e.humedad_pct = lectura.humedad_pct;
      e.scd40_ok = true;
      e.co2_ppm = 600;
      e.calentador_instalado = true;
      // Como src/main.cpp: el segundo, dentro de la caja y con lectura válida, llega al lazo solo
      // para frenar (desacuerdo.h).
      LecturaSht45 segunda;
      e.segundo_ok = clima_2.aire_de_la_caja(CorreccionSht45(), ahora, segunda);
      if (e.segundo_ok) {
        e.segundo_temperatura_c = segunda.temperatura_c;
        e.segundo_humedad_pct = segunda.humedad_pct;
      }
      e.modelo_clima = lector.modelo();
      e.segundo_modelo = clima_2.modelo();
      const SalidasControl& s = lazo.actualizar(e, consignas);
      for (const EstadoActuador* a :
           {&s.atomizador_a, &s.atomizador_b, &s.ventilador, &s.calentador}) {
        traza += a->encendido ? '1' : '0';
        traza += a->motivo;
        traza += ';';
      }
      traza += std::to_string(s.ventilador_potencia_pct) + (e.sht45_ok ? "|ok\n" : "|mal\n");
    }
  }
  BusDoble bus;
  bool bus_bien = true;
  LectorClima lector;
  SeguimientoSensor sensor;
  DetectorSaturacion saturacion;
  LecturaSht45 lectura;
  SensorClima2 clima_2;
  LazoControl lazo;
  Consignas consignas;
  uint32_t ahora = 0;
  std::string traza;
};

// Media hora de caja en la que el principal pide de todo: niebla, luego ventilar por humedad,
// frío, y al final se cae y vuelve. `en_cada_tramo` deja tocar el segundo sensor entre medias.
template <typename Tocar>
std::string media_hora(PlacaDoble& placa, Tocar en_cada_tramo) {
  const struct {
    uint32_t hasta_s;
    double humedad;
    double temperatura;
    bool conectado;
  } tramos[] = {{300, 78.0, 21.0, true},  {600, 99.0, 21.0, true}, {900, 90.0, 17.0, true},
                {1200, 90.0, 26.0, true}, {1260, 90.0, 21.0, false}, {1800, 82.0, 20.0, true}};
  int i = 0;
  for (const auto& tramo : tramos) {
    placa.bus.principal.humedad = tramo.humedad;
    placa.bus.principal.temperatura = tramo.temperatura;
    placa.bus.principal.conectado = tramo.conectado;
    en_cada_tramo(placa, i++);
    placa.hasta(tramo.hasta_s);
  }
  return placa.traza;
}

std::string sin_segundo() {
  PlacaDoble placa(ModeloClima::Sht45, SegundoClima());
  return media_hora(placa, [](PlacaDoble&, int) {});
}

}  // namespace

void test_modelos_y_direcciones_del_segundo() {
  TEST_ASSERT_FALSE(modelo_vale_de_segundo(ModeloClima::Sht45));
  TEST_ASSERT_TRUE(modelo_vale_de_segundo(ModeloClima::Sht31));
  TEST_ASSERT_TRUE(modelo_vale_de_segundo(ModeloClima::Bme280));
  // El SHT31 de segundo, solo en la 0x45: en la 0x44 está el principal.
  TEST_ASSERT_EQUAL_HEX8(0x45, direcciones_clima_2(ModeloClima::Sht31).primera);
  TEST_ASSERT_EQUAL_HEX8(0, direcciones_clima_2(ModeloClima::Sht31).segunda);
  TEST_ASSERT_EQUAL_HEX8(0x76, direcciones_clima_2(ModeloClima::Bme280).primera);
  TEST_ASSERT_EQUAL_HEX8(0x77, direcciones_clima_2(ModeloClima::Bme280).segunda);
  TEST_ASSERT_EQUAL_STRING("0x45", texto_direcciones_clima_2(ModeloClima::Sht31).c_str());
  TEST_ASSERT_EQUAL_STRING("0x76 ni en 0x77",
                           texto_direcciones_clima_2(ModeloClima::Bme280).c_str());

  TEST_ASSERT_FALSE(comparten_direccion(ModeloClima::Sht45, ModeloClima::Sht31));
  TEST_ASSERT_FALSE(comparten_direccion(ModeloClima::Sht45, ModeloClima::Bme280));
  TEST_ASSERT_FALSE(comparten_direccion(ModeloClima::Sht31, ModeloClima::Bme280));
  TEST_ASSERT_FALSE(comparten_direccion(ModeloClima::Bme280, ModeloClima::Sht31));
  // Un SHT31 principal vale en la 0x44 y en la 0x45; dos BME280, en las mismas dos.
  TEST_ASSERT_TRUE(comparten_direccion(ModeloClima::Sht31, ModeloClima::Sht31));
  TEST_ASSERT_TRUE(comparten_direccion(ModeloClima::Bme280, ModeloClima::Bme280));

  SitioClima sitio = SitioClima::Caja;
  TEST_ASSERT_TRUE(sitio_clima_desde_id("exterior", sitio));
  TEST_ASSERT_TRUE(sitio == SitioClima::Exterior);
  TEST_ASSERT_EQUAL_STRING("exterior", id_sitio_clima(sitio));
  TEST_ASSERT_EQUAL_STRING("caja", id_sitio_clima(SitioClima::Caja));
  TEST_ASSERT_FALSE(sitio_clima_desde_id("fuera", sitio));
}

void test_el_segundo_mide_a_su_ritmo_con_los_dos_modelos() {
  for (ModeloClima m : {ModeloClima::Sht31, ModeloClima::Bme280}) {
    const char* nombre = nombre_modelo_clima(m);
    BusDoble bus = con_dos(ModeloClima::Sht45, m);
    bus.segundo.temperatura = 19.5;
    bus.segundo.humedad = 88.0;
    SensorClima2 segundo(declarado(m, SitioClima::Exterior), 0);
    TEST_ASSERT_TRUE_MESSAGE(segundo.instalado(), nombre);
    TEST_ASSERT_TRUE(segundo.sitio() == SitioClima::Exterior);
    TEST_ASSERT_FALSE_MESSAGE(segundo.seguimiento().ok(0), nombre);

    TEST_ASSERT_TRUE_MESSAGE(segundo.atender(bus, true, 1000, 1), nombre);
    TEST_ASSERT_TRUE_MESSAGE(segundo.seguimiento().ok(1), nombre);
    TEST_ASSERT_EQUAL_HEX8(direcciones_clima_2(m).primera, segundo.direccion());
    if (m == ModeloClima::Sht31) {
      TEST_ASSERT_EQUAL_DOUBLE(19.5, segundo.lectura().temperatura_c);
      TEST_ASSERT_EQUAL_DOUBLE(88.0, segundo.lectura().humedad_pct);
    } else {
      TEST_ASSERT_DOUBLE_WITHIN(0.05, 25.1, segundo.lectura().temperatura_c);
    }
    // Hasta que pasa su periodo no vuelve a tocar el bus.
    const int medidas = bus.segundo.medidas;
    TEST_ASSERT_FALSE(segundo.atender(bus, true, 1000 + clima_2::PERIODO_MS - 1, 5));
    TEST_ASSERT_EQUAL(medidas, bus.segundo.medidas);
    TEST_ASSERT_TRUE(segundo.atender(bus, true, 1000 + clima_2::PERIODO_MS, 6));
    TEST_ASSERT_EQUAL(medidas + 1, bus.segundo.medidas);
    // Al principal, ni una palabra.
    TEST_ASSERT_EQUAL_MESSAGE(0, bus.al_principal, nombre);
    TEST_ASSERT_EQUAL_MESSAGE(0, bus.principal.calentador_sht45, nombre);
  }
}

void test_el_segundo_sht31_no_le_habla_nunca_a_la_0x44() {
  // No hay segundo montado y el principal es un SHT45: buscarlo en la 0x44 sería mandarle al
  // principal una orden que no es suya (el 0x24 del SHT31 enciende su calentador).
  BusDoble bus = con_dos(ModeloClima::Sht45, ModeloClima::Sht31);
  bus.segundo.conectado = false;
  SensorClima2 segundo(declarado(ModeloClima::Sht31), 0);
  for (uint32_t t = 0; t < 600; t += 1) segundo.atender(bus, true, t * 1000, t);
  TEST_ASSERT_EQUAL(0, bus.al_principal);
  TEST_ASSERT_EQUAL(0, bus.principal.calentador_sht45);
  TEST_ASSERT_EQUAL(0, bus.principal.medidas);
  TEST_ASSERT_EQUAL(0, bus.a_nadie);
  TEST_ASSERT_TRUE(bus.al_segundo > 0);
  // Y sale como sensor que no responde.
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_TRUE(segundo.seguimiento().fallo_activo(600, codigo, desde));
  espera_codigo(CodigoFallo::SinRespuesta, codigo, "SHT31");
}

void test_el_segundo_se_cae_se_satura_y_vuelve() {
  BusDoble bus = con_dos(ModeloClima::Sht45, ModeloClima::Sht31);
  SensorClima2 segundo(declarado(ModeloClima::Sht31), 0);
  uint32_t t = 0;
  const auto hasta = [&](uint32_t hasta_s) {
    for (; t <= hasta_s; t++) segundo.atender(bus, true, t * 1000, t);
  };
  hasta(10);
  TEST_ASSERT_TRUE(segundo.seguimiento().ok(10));
  // Suelto: dos fallos no lo dan por caído; el tercero sí.
  bus.segundo.conectado = false;
  hasta(20);
  TEST_ASSERT_TRUE(segundo.seguimiento().ok(20));
  hasta(25);
  TEST_ASSERT_FALSE(segundo.seguimiento().ok(25));
  bus.segundo.conectado = true;
  hasta(30);
  TEST_ASSERT_TRUE(segundo.seguimiento().ok(30));
  // Un minuto clavado en el 100 %: mojado, su lectura no vale.
  bus.segundo.humedad = 100.0;
  hasta(85);
  TEST_ASSERT_TRUE(segundo.seguimiento().ok(85));
  hasta(95);
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_TRUE(segundo.seguimiento().fallo_activo(95, codigo, desde));
  espera_codigo(CodigoFallo::Saturado, codigo, "SHT31");
  bus.segundo.humedad = 92.0;
  hasta(100);
  TEST_ASSERT_TRUE(segundo.seguimiento().ok(100));
  TEST_ASSERT_EQUAL_DOUBLE(92.0, segundo.lectura().humedad_pct);
}

void test_el_segundo_no_toca_un_bus_averiado_ni_si_no_esta_declarado() {
  BusDoble bus = con_dos(ModeloClima::Sht45, ModeloClima::Sht31);
  SensorClima2 segundo(declarado(ModeloClima::Sht31), 0);
  for (uint32_t t = 0; t < 60; t++) TEST_ASSERT_FALSE(segundo.atender(bus, false, t * 1000, t));
  TEST_ASSERT_EQUAL(0, bus.al_segundo + bus.al_principal + bus.a_nadie);
  // Sin lecturas, caduca solo.
  TEST_ASSERT_FALSE(segundo.seguimiento().ok(60));

  SensorClima2 ninguno;
  TEST_ASSERT_FALSE(ninguno.instalado());
  for (uint32_t t = 0; t < 60; t++) TEST_ASSERT_FALSE(ninguno.atender(bus, true, t * 1000, t));
  TEST_ASSERT_EQUAL(0, bus.al_segundo + bus.al_principal + bus.a_nadie);
}

// El aire de fuera para el lazo (aire_exterior.h): solo el declarado como exterior, con lectura
// válida y reciente, y ya corregida. Caído, saturado, viejo o dentro de la caja, no hay.
void test_el_aire_de_fuera_solo_vale_con_lectura_valida_y_reciente() {
  BusDoble bus = con_dos(ModeloClima::Sht45, ModeloClima::Sht31);
  bus.segundo.temperatura = 30.0;
  bus.segundo.humedad = 55.0;
  CorreccionSht45 correccion;
  correccion.humedad_pct = -2.0;
  correccion.temperatura_c = 0.5;
  LecturaSht45 aire;
  aire.temperatura_c = -99;

  SensorClima2 fuera(declarado(ModeloClima::Sht31, SitioClima::Exterior), 0);
  uint32_t t = 0;
  const auto hasta = [&](uint32_t hasta_s) {
    for (; t <= hasta_s; t++) fuera.atender(bus, true, t * 1000, t);
  };
  // Antes de la primera lectura no hay nada, y `aire` no se toca.
  TEST_ASSERT_FALSE(fuera.aire_exterior(correccion, 0, aire));
  TEST_ASSERT_EQUAL_DOUBLE(-99, aire.temperatura_c);
  hasta(10);
  TEST_ASSERT_TRUE(fuera.aire_exterior(correccion, 10, aire));
  TEST_ASSERT_EQUAL_DOUBLE(30.5, aire.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(53.0, aire.humedad_pct);
  // Caído.
  bus.segundo.conectado = false;
  hasta(30);
  TEST_ASSERT_FALSE(fuera.aire_exterior(correccion, 30, aire));
  bus.segundo.conectado = true;
  hasta(40);
  TEST_ASSERT_TRUE(fuera.aire_exterior(correccion, 40, aire));
  // Saturado (un minuto clavado en el 100 %).
  bus.segundo.humedad = 100.0;
  hasta(110);
  TEST_ASSERT_FALSE(fuera.aire_exterior(correccion, 110, aire));
  bus.segundo.humedad = 55.0;
  hasta(120);
  TEST_ASSERT_TRUE(fuera.aire_exterior(correccion, 120, aire));
  // Vieja: nadie lo atiende (el bus dado por averiado) y la lectura caduca sola.
  TEST_ASSERT_TRUE(fuera.aire_exterior(correccion, 120 + EDAD_MAXIMA_S, aire));
  TEST_ASSERT_FALSE(fuera.aire_exterior(correccion, 121 + EDAD_MAXIMA_S, aire));

  // Dentro de la caja, o sin declarar, nunca: no es el aire de fuera.
  SensorClima2 dentro(declarado(ModeloClima::Sht31, SitioClima::Caja), 0);
  for (uint32_t i = 0; i <= 10; i++) dentro.atender(bus, true, i * 1000, i);
  TEST_ASSERT_TRUE(dentro.seguimiento().ok(10));
  TEST_ASSERT_FALSE(dentro.aire_exterior(correccion, 10, aire));
  SensorClima2 ninguno;
  TEST_ASSERT_FALSE(ninguno.aire_exterior(correccion, 10, aire));
}

// El aire de la caja medido por segunda vez, para el lazo (desacuerdo.h): solo el declarado dentro
// de la caja, con lectura válida y reciente, y ya corregida. Caído, saturado, viejo, fuera de la
// caja o sin declarar, no hay: el lazo decide como sin él.
void test_la_segunda_lectura_de_la_caja_solo_vale_valida_y_reciente() {
  BusDoble bus = con_dos(ModeloClima::Sht45, ModeloClima::Sht31);
  bus.segundo.temperatura = 22.0;
  bus.segundo.humedad = 70.0;
  CorreccionSht45 correccion;
  correccion.humedad_pct = -2.0;
  correccion.temperatura_c = 0.5;
  LecturaSht45 aire;
  aire.temperatura_c = -99;

  SensorClima2 dentro(declarado(ModeloClima::Sht31, SitioClima::Caja), 0);
  uint32_t t = 0;
  const auto hasta = [&](uint32_t hasta_s) {
    for (; t <= hasta_s; t++) dentro.atender(bus, true, t * 1000, t);
  };
  TEST_ASSERT_FALSE(dentro.aire_de_la_caja(correccion, 0, aire));
  TEST_ASSERT_EQUAL_DOUBLE(-99, aire.temperatura_c);
  hasta(10);
  TEST_ASSERT_TRUE(dentro.aire_de_la_caja(correccion, 10, aire));
  TEST_ASSERT_EQUAL_DOUBLE(22.5, aire.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(68.0, aire.humedad_pct);
  // Caído.
  bus.segundo.conectado = false;
  hasta(30);
  TEST_ASSERT_FALSE(dentro.aire_de_la_caja(correccion, 30, aire));
  bus.segundo.conectado = true;
  hasta(40);
  TEST_ASSERT_TRUE(dentro.aire_de_la_caja(correccion, 40, aire));
  // Saturado (un minuto clavado en el 100 %).
  bus.segundo.humedad = 100.0;
  hasta(110);
  TEST_ASSERT_FALSE(dentro.aire_de_la_caja(correccion, 110, aire));
  bus.segundo.humedad = 70.0;
  hasta(120);
  TEST_ASSERT_TRUE(dentro.aire_de_la_caja(correccion, 120, aire));
  // Vieja: nadie lo atiende y la lectura caduca sola.
  TEST_ASSERT_TRUE(dentro.aire_de_la_caja(correccion, 120 + EDAD_MAXIMA_S, aire));
  TEST_ASSERT_FALSE(dentro.aire_de_la_caja(correccion, 121 + EDAD_MAXIMA_S, aire));

  // Fuera de la caja, o sin declarar, nunca: mide otro aire.
  SensorClima2 fuera(declarado(ModeloClima::Sht31, SitioClima::Exterior), 0);
  for (uint32_t i = 0; i <= 10; i++) fuera.atender(bus, true, i * 1000, i);
  TEST_ASSERT_TRUE(fuera.seguimiento().ok(10));
  TEST_ASSERT_FALSE(fuera.aire_de_la_caja(correccion, 10, aire));
  SensorClima2 ninguno;
  TEST_ASSERT_FALSE(ninguno.aire_de_la_caja(correccion, 10, aire));
}

// Cada ciclo de `traza` enciende, como mucho, lo que encendía `base`: una línea por ciclo y, en
// cada una, el primer carácter de cada salida dice si está encendida.
bool solo_quita_encendidos(const std::string& base, const std::string& traza) {
  size_t a = 0, b = 0;
  while (a < base.size() && b < traza.size()) {
    const size_t fin_a = base.find('\n', a);
    const size_t fin_b = traza.find('\n', b);
    if (fin_a == std::string::npos || fin_b == std::string::npos) return false;
    size_t ia = a, ib = b;
    for (int salida = 0; salida < 4; salida++) {
      if (traza[ib] == '1' && base[ia] != '1') return false;
      ia = base.find(';', ia) + 1;
      ib = traza.find(';', ib) + 1;
      if (ia > fin_a || ib > fin_b) return false;
    }
    a = fin_a + 1;
    b = fin_b + 1;
  }
  return a == base.size() && b == traza.size();
}

// Con el segundo sensor de acuerdo con el principal, caído, saturado o corrupto, el lazo decide
// en cada ciclo exactamente lo mismo que sin él. Discrepante dentro de la caja, lo único que hace
// es quitar encendidos (desacuerdo.h, test_desacuerdo); discrepante fuera de la caja, nada.
void test_el_lazo_decide_igual_con_el_segundo_sensor_o_sin_el() {
  const std::string base = sin_segundo();
  // La media hora hace de todo: si no, comparar no probaría nada.
  for (const char* motivo : {motivo::BAJO_CONSIGNA, motivo::FALLO_SENSOR, "1"}) {
    TEST_ASSERT_NOT_NULL_MESSAGE(strstr(base.c_str(), motivo), motivo);
  }
  TEST_ASSERT_NOT_NULL(strstr(base.c_str(), "|mal"));

  for (ModeloClima m : {ModeloClima::Sht31, ModeloClima::Bme280}) {
    const char* nombre = nombre_modelo_clima(m);
    // El BME280 simulado da siempre la lectura de su ejemplo de Bosch: no puede seguir al
    // principal, así que con él «de acuerdo» es, como mucho, quitar encendidos.
    const auto igual = [&](const std::string& traza) {
      return m == ModeloClima::Bme280 ? solo_quita_encendidos(base, traza) : base == traza;
    };
    {
      PlacaDoble placa(ModeloClima::Sht45, declarado(m));
      const std::string traza = media_hora(placa, [](PlacaDoble& p, int) {
        // De acuerdo con el principal.
        p.bus.segundo.humedad = p.bus.principal.humedad;
        p.bus.segundo.temperatura = p.bus.principal.temperatura;
      });
      TEST_ASSERT_TRUE_MESSAGE(placa.clima_2.seguimiento().ok(placa.ahora - 2), nombre);
      TEST_ASSERT_TRUE_MESSAGE(igual(traza), nombre);
    }
    {
      PlacaDoble placa(ModeloClima::Sht45, declarado(m));
      placa.bus.segundo.conectado = false;
      const std::string traza = media_hora(placa, [](PlacaDoble&, int) {});
      TEST_ASSERT_FALSE_MESSAGE(placa.clima_2.seguimiento().ok(placa.ahora - 2), nombre);
      TEST_ASSERT_TRUE_MESSAGE(base == traza, nombre);
    }
    for (SitioClima sitio : {SitioClima::Caja, SitioClima::Exterior}) {
      // Discrepante: dice lo contrario que el principal en humedad y en temperatura.
      PlacaDoble placa(ModeloClima::Sht45, declarado(m, sitio));
      const std::string traza = media_hora(placa, [](PlacaDoble& p, int) {
        p.bus.segundo.humedad = p.bus.principal.humedad > 90.0 ? 40.0 : 99.0;
        p.bus.segundo.temperatura = p.bus.principal.temperatura > 21.0 ? 5.0 : 38.0;
        p.bus.segundo.bruta_h = p.bus.principal.humedad > 90.0 ? 20000 : 36000;
      });
      TEST_ASSERT_TRUE_MESSAGE(placa.clima_2.seguimiento().ok(placa.ahora - 2), nombre);
      if (sitio == SitioClima::Exterior) {
        // Fuera mide otro aire: no se compara con el principal.
        TEST_ASSERT_TRUE_MESSAGE(base == traza, nombre);
      } else {
        // Dentro, tras diez minutos sin coincidir frena el calentador, y nada enciende de más.
        TEST_ASSERT_NOT_NULL_MESSAGE(strstr(traza.c_str(), motivo::SENSORES_EN_DESACUERDO), nombre);
        TEST_ASSERT_NULL_MESSAGE(strstr(base.c_str(), motivo::SENSORES_EN_DESACUERDO), nombre);
        TEST_ASSERT_TRUE_MESSAGE(solo_quita_encendidos(base, traza), nombre);
      }
    }
    {
      // Saturado, luego corrupto, luego se cae a medias y vuelve.
      PlacaDoble placa(ModeloClima::Sht45, declarado(m));
      const std::string traza = media_hora(placa, [](PlacaDoble& p, int tramo) {
        p.bus.segundo.humedad = tramo < 2 ? 100.0 : 90.0;
        p.bus.segundo.bruta_h = tramo < 2 ? 39000 : 30000;
        p.bus.segundo.corromper = tramo == 2;
        p.bus.segundo.conectado = tramo != 3;
        p.bus.segundo.sin_corriente = tramo == 4;
      });
      TEST_ASSERT_TRUE_MESSAGE(igual(traza), nombre);
    }
    {
      // Con el bus dado por averiado para el segundo, tampoco.
      PlacaDoble placa(ModeloClima::Sht45, declarado(m));
      placa.bus_bien = false;
      TEST_ASSERT_TRUE_MESSAGE(base == media_hora(placa, [](PlacaDoble&, int) {}), nombre);
    }
  }
}

// Y con el principal de otro modelo: un BME280 principal con un SHT31 de segundo.
void test_el_segundo_tampoco_cambia_nada_con_otro_principal() {
  PlacaDoble sin(ModeloClima::Bme280, SegundoClima());
  sin.hasta(600);
  PlacaDoble con(ModeloClima::Bme280, declarado(ModeloClima::Sht31));
  con.bus.segundo.humedad = 35.0;
  con.bus.segundo.temperatura = 31.0;
  con.hasta(300);
  con.bus.segundo.conectado = false;
  con.hasta(600);
  TEST_ASSERT_TRUE(sin.traza == con.traza);
  TEST_ASSERT_TRUE(sin.sensor.ok(600));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_ids_y_direcciones);
  RUN_TEST(test_cada_sensirion_con_su_formula);
  RUN_TEST(test_bme280_con_el_ejemplo_de_bosch);
  RUN_TEST(test_calibracion_del_bme280_con_signo);
  RUN_TEST(test_segunda_direccion);
  RUN_TEST(test_un_modelo_por_otro_no_responde);
  RUN_TEST(test_un_bmp280_no_vale);
  RUN_TEST(test_una_trama_corrupta_es_crc_en_todos);
  RUN_TEST(test_bme280_que_no_ha_medido);
  RUN_TEST(test_vuelve_en_otra_direccion);
  RUN_TEST(test_al_limite_al_marcar_100);
  RUN_TEST(test_sensor_suelto_apaga_niebla_y_calor);
  RUN_TEST(test_tramas_corruptas_apagan_niebla_y_calor);
  RUN_TEST(test_modelo_equivocado_no_enciende_nunca);
  RUN_TEST(test_saturado_apaga_y_se_recupera);
  RUN_TEST(test_variante_del_scd4x);
  RUN_TEST(test_presion_para_el_scd4x);
  RUN_TEST(test_modelos_y_direcciones_del_segundo);
  RUN_TEST(test_el_segundo_mide_a_su_ritmo_con_los_dos_modelos);
  RUN_TEST(test_el_segundo_sht31_no_le_habla_nunca_a_la_0x44);
  RUN_TEST(test_el_segundo_se_cae_se_satura_y_vuelve);
  RUN_TEST(test_el_segundo_no_toca_un_bus_averiado_ni_si_no_esta_declarado);
  RUN_TEST(test_el_aire_de_fuera_solo_vale_con_lectura_valida_y_reciente);
  RUN_TEST(test_la_segunda_lectura_de_la_caja_solo_vale_valida_y_reciente);
  RUN_TEST(test_el_lazo_decide_igual_con_el_segundo_sensor_o_sin_el);
  RUN_TEST(test_el_segundo_tampoco_cambia_nada_con_otro_principal);
  return UNITY_END();
}
