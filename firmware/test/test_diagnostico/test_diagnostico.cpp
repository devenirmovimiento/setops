// Diagnóstico: traducción del motivo del reinicio y máximo por ventana de 60 s.
#include <unity.h>

#include "diagnostico.h"

using namespace setops;

void setUp() {}
void tearDown() {}

void test_motivo_de_cada_causa_del_esp_idf() {
  TEST_ASSERT_EQUAL_STRING("encendido", texto_motivo_reinicio(causa_reinicio::ENCENDIDO));
  TEST_ASSERT_EQUAL_STRING("perro_guardian", texto_motivo_reinicio(causa_reinicio::PERRO_INT));
  TEST_ASSERT_EQUAL_STRING("perro_guardian", texto_motivo_reinicio(causa_reinicio::PERRO_TAREA));
  TEST_ASSERT_EQUAL_STRING("perro_guardian", texto_motivo_reinicio(causa_reinicio::PERRO_OTRO));
  TEST_ASSERT_EQUAL_STRING("caida_tension", texto_motivo_reinicio(causa_reinicio::CAIDA_TENSION));
  TEST_ASSERT_EQUAL_STRING("caida_tension", texto_motivo_reinicio(causa_reinicio::PICO_TENSION));
  TEST_ASSERT_EQUAL_STRING("reinicio_pedido", texto_motivo_reinicio(causa_reinicio::SOFTWARE));
  TEST_ASSERT_EQUAL_STRING("panico", texto_motivo_reinicio(causa_reinicio::PANICO));
  TEST_ASSERT_EQUAL_STRING("panico", texto_motivo_reinicio(causa_reinicio::CPU_BLOQUEADA));
}

void test_lo_demas_es_otro() {
  const int otros[] = {causa_reinicio::DESCONOCIDA, causa_reinicio::PIN_EXTERNO,
                       causa_reinicio::SUENO_PROFUNDO, causa_reinicio::SDIO,
                       causa_reinicio::USB,         causa_reinicio::JTAG,
                       causa_reinicio::EFUSE,       16, 99, -1};
  for (int causa : otros) TEST_ASSERT_EQUAL_STRING("otro", texto_motivo_reinicio(causa));
}

void test_sin_muestras_no_hay_maximo() {
  MaximoVentana ventana;
  uint32_t valor = 1234;
  TEST_ASSERT_FALSE(ventana.maximo(0, valor));
  TEST_ASSERT_FALSE(ventana.maximo(100000, valor));
  TEST_ASSERT_EQUAL(1234, valor);  // no se toca
}

void test_maximo_de_las_muestras_recientes() {
  MaximoVentana ventana;
  for (uint32_t t = 1000; t < 30000; t += 250) ventana.registrar(t, 251);
  ventana.registrar(12000, 1800);  // un cliente lento
  ventana.registrar(12250, 300);
  uint32_t valor = 0;
  TEST_ASSERT_TRUE(ventana.maximo(30000, valor));
  TEST_ASSERT_EQUAL(1800, valor);
}

void test_el_pico_caduca_a_los_60_s() {
  MaximoVentana ventana;
  ventana.registrar(10000, 5000);
  uint32_t valor = 0;
  for (uint32_t t = 10250; t <= 200000; t += 250) {
    ventana.registrar(t, 252);
    TEST_ASSERT_TRUE(ventana.maximo(t, valor));
    // Hasta 60 s después sigue contando; pasados 65 s, ya no.
    if (t <= 70000) TEST_ASSERT_EQUAL(5000, valor);
    if (t >= 75000) TEST_ASSERT_EQUAL(252, valor);
  }
}

void test_sin_muestras_recientes_no_hay_maximo() {
  MaximoVentana ventana;
  ventana.registrar(1000, 400);
  uint32_t valor = 0;
  TEST_ASSERT_FALSE(ventana.maximo(1000 + 70000, valor));
}

void test_la_cubeta_reutilizada_empieza_de_cero() {
  MaximoVentana ventana;
  ventana.registrar(0, 9000);
  // Misma posición del anillo una vuelta después: no hereda el 9000.
  uint32_t vuelta = MaximoVentana::CUBETAS * MaximoVentana::CUBETA_MS;
  ventana.registrar(vuelta, 260);
  uint32_t valor = 0;
  TEST_ASSERT_TRUE(ventana.maximo(vuelta, valor));
  TEST_ASSERT_EQUAL(260, valor);
}

void test_desborde_de_millis() {
  MaximoVentana ventana;
  ventana.registrar(0xFFFFFFFFu - 1000, 3000);
  ventana.registrar(500, 255);  // millis() dio la vuelta
  uint32_t valor = 0;
  TEST_ASSERT_TRUE(ventana.maximo(600, valor));
  // Lo de antes de la vuelta se descarta: mejor perder un pico que arrastrarlo.
  TEST_ASSERT_EQUAL(255, valor);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_motivo_de_cada_causa_del_esp_idf);
  RUN_TEST(test_lo_demas_es_otro);
  RUN_TEST(test_sin_muestras_no_hay_maximo);
  RUN_TEST(test_maximo_de_las_muestras_recientes);
  RUN_TEST(test_el_pico_caduca_a_los_60_s);
  RUN_TEST(test_sin_muestras_recientes_no_hay_maximo);
  RUN_TEST(test_la_cubeta_reutilizada_empieza_de_cero);
  RUN_TEST(test_desborde_de_millis);
  return UNITY_END();
}
