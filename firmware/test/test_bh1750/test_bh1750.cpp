// Sensor de luz BH1750: la conversión a lux, la búsqueda en sus dos direcciones, el ritmo de
// pedir y leer sin bloquear, y que sin él no hay fallo.
#include <unity.h>

#include "bh1750.h"

using namespace setops;

namespace {

SensorBh1750 sensor;

// Da vueltas de loop() cada 10 ms de `desde_ms` a `hasta_ms` (incluidos) con el sensor
// contestando 120 cuentas (100 lux) o callado. Cuenta las medidas leídas y las búsquedas.
struct Cuenta {
  int buscadas = 0;
  int leidas = 0;
};
Cuenta dar_vueltas(uint32_t desde_ms, uint32_t hasta_ms, bool contesta) {
  const uint8_t trama[2] = {0, 120};
  Cuenta cuenta;
  for (uint32_t t = desde_ms; t <= hasta_ms; t += 10) {
    switch (sensor.atender(true, t)) {
      case AccionBh1750::Buscar:
        cuenta.buscadas++;
        if (contesta) sensor.encontrado(bh1750::DIRECCION_BAJA, t / 1000);
        break;
      case AccionBh1750::Pedir:
        if (!contesta) sensor.sin_respuesta(t / 1000);
        break;
      case AccionBh1750::Leer:
        cuenta.leidas++;
        if (contesta) {
          sensor.lectura(trama, t / 1000);
        } else {
          sensor.sin_respuesta(t / 1000);
        }
        break;
      case AccionBh1750::Nada:
        break;
    }
  }
  return cuenta;
}

}  // namespace

void setUp() { sensor = SensorBh1750(); }
void tearDown() {}

void test_convierte_las_cuentas_a_lux() {
  const uint8_t cero[2] = {0x00, 0x00};
  const uint8_t ejemplo[2] = {0x83, 0x90};  // el de la hoja de datos: 28067 lux
  const uint8_t una[2] = {0x00, 0x01};
  const uint8_t tope[2] = {0xFF, 0xFF};
  TEST_ASSERT_EQUAL_DOUBLE(0.0, lux_bh1750(cero));
  TEST_ASSERT_DOUBLE_WITHIN(1.0, 28067.0, lux_bh1750(ejemplo));
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 0.8, lux_bh1750(una));
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 54612.5, lux_bh1750(tope));
}

void test_sin_sensor_ni_instalado_ni_fallo_y_busca_una_vez_por_minuto() {
  Cuenta cuenta = dar_vueltas(0, 180000, false);
  TEST_ASSERT_EQUAL(4, cuenta.buscadas);  // en 0, 60, 120 y 180 s
  TEST_ASSERT_EQUAL(0, cuenta.leidas);
  TEST_ASSERT_FALSE(sensor.instalado());
  TEST_ASSERT_EQUAL_UINT32(0, sensor.seguimiento().fallos_totales());
}

void test_lo_encuentra_y_lee_cada_cinco_segundos() {
  TEST_ASSERT_TRUE(sensor.atender(true, 1000) == AccionBh1750::Buscar);
  sensor.encontrado(bh1750::DIRECCION_ALTA, 1);
  TEST_ASSERT_TRUE(sensor.instalado());
  TEST_ASSERT_EQUAL_HEX8(0x5C, sensor.direccion());
  TEST_ASSERT_FALSE(sensor.seguimiento().ok(1));
  // La primera medida, en la vuelta siguiente; mientras convierte no se bloquea.
  TEST_ASSERT_TRUE(sensor.atender(true, 1010) == AccionBh1750::Pedir);
  TEST_ASSERT_TRUE(sensor.atender(true, 1010 + bh1750::CONVERSION_MS - 1) == AccionBh1750::Nada);
  TEST_ASSERT_TRUE(sensor.atender(true, 1010 + bh1750::CONVERSION_MS) == AccionBh1750::Leer);
  const uint8_t trama[2] = {0, 120};
  sensor.lectura(trama, 1);
  TEST_ASSERT_TRUE(sensor.seguimiento().ok(1));
  TEST_ASSERT_EQUAL_DOUBLE(100.0, sensor.lux());
  TEST_ASSERT_TRUE(sensor.atender(true, 1010 + bh1750::PERIODO_MS - 1) == AccionBh1750::Nada);
  TEST_ASSERT_TRUE(sensor.atender(true, 1010 + bh1750::PERIODO_MS) == AccionBh1750::Pedir);
}

void test_enchufado_en_marcha_se_encuentra_en_la_siguiente_busqueda() {
  dar_vueltas(0, 30000, false);
  TEST_ASSERT_FALSE(sensor.instalado());
  dar_vueltas(30010, 61000, true);
  TEST_ASSERT_TRUE(sensor.instalado());
  TEST_ASSERT_TRUE(sensor.seguimiento().ok(61));
}

void test_si_deja_de_contestar_es_un_fallo_y_vuelve_solo() {
  dar_vueltas(0, 10000, true);
  TEST_ASSERT_TRUE(sensor.seguimiento().ok(10));
  Cuenta cuenta = dar_vueltas(10010, 30000, false);
  // La petición que no contesta ya es el fallo: no se va a leer una medida que no se pidió.
  TEST_ASSERT_LESS_OR_EQUAL(1, cuenta.leidas);
  TEST_ASSERT_EQUAL(0, cuenta.buscadas);
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_FALSE(sensor.seguimiento().ok(30));
  TEST_ASSERT_TRUE(sensor.seguimiento().fallo_activo(30, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  dar_vueltas(30010, 36000, true);
  TEST_ASSERT_TRUE(sensor.seguimiento().ok(36));
}

void test_con_el_bus_mal_no_lo_toca_y_la_lectura_caduca() {
  dar_vueltas(0, 10000, true);
  for (uint32_t t = 10010; t < 60000; t += 10) {
    TEST_ASSERT_TRUE(sensor.atender(false, t) == AccionBh1750::Nada);
  }
  TEST_ASSERT_FALSE(sensor.seguimiento().ok(60));
  // Al volver el bus pide una medida nueva: no recoge la que quedó a medias.
  TEST_ASSERT_TRUE(sensor.atender(true, 60000) == AccionBh1750::Pedir);
}

void test_aguanta_el_desbordamiento_de_millis() {
  const uint32_t inicio = UINT32_MAX - 100;
  TEST_ASSERT_TRUE(sensor.atender(true, inicio) == AccionBh1750::Buscar);
  sensor.encontrado(bh1750::DIRECCION_BAJA, 4294967);
  TEST_ASSERT_TRUE(sensor.atender(true, inicio) == AccionBh1750::Pedir);
  TEST_ASSERT_TRUE(sensor.atender(true, inicio + 50) == AccionBh1750::Nada);
  TEST_ASSERT_TRUE(sensor.atender(true, inicio + bh1750::CONVERSION_MS) == AccionBh1750::Leer);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_convierte_las_cuentas_a_lux);
  RUN_TEST(test_sin_sensor_ni_instalado_ni_fallo_y_busca_una_vez_por_minuto);
  RUN_TEST(test_lo_encuentra_y_lee_cada_cinco_segundos);
  RUN_TEST(test_enchufado_en_marcha_se_encuentra_en_la_siguiente_busqueda);
  RUN_TEST(test_si_deja_de_contestar_es_un_fallo_y_vuelve_solo);
  RUN_TEST(test_con_el_bus_mal_no_lo_toca_y_la_lectura_caduca);
  RUN_TEST(test_aguanta_el_desbordamiento_de_millis);
  return UNITY_END();
}
