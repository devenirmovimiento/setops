// Señales del atomizador: por alimentación (lo normal) o con pulso en el botón de la
// placa de excitación.
#include <unity.h>

#include "atomizador.h"

using namespace setops;

void setUp() {}
void tearDown() {}

void espera(SenalesAtomizador senales, bool alimentacion, bool boton) {
  TEST_ASSERT_EQUAL(alimentacion, senales.alimentacion);
  TEST_ASSERT_EQUAL(boton, senales.boton);
}

void test_por_alimentacion_nunca_pulsa_el_boton() {
  SecuenciaAtomizador atomizador;
  espera(atomizador.actualizar(false, 0), false, false);
  for (uint32_t t = 10; t < 3000; t += 10) espera(atomizador.actualizar(true, t), true, false);
  espera(atomizador.actualizar(false, 3000), false, false);
}

void test_por_pulso_alimenta_espera_y_pulsa_una_vez() {
  SecuenciaAtomizador atomizador(true, 500, 200);
  espera(atomizador.actualizar(false, 1000), false, false);
  espera(atomizador.actualizar(true, 1010), true, false);
  espera(atomizador.actualizar(true, 1509), true, false);
  espera(atomizador.actualizar(true, 1510), true, true);
  espera(atomizador.actualizar(true, 1709), true, true);
  espera(atomizador.actualizar(true, 1710), true, false);
  // Encendido estable: no vuelve a pulsar (un segundo pulso lo apagaría).
  for (uint32_t t = 1720; t < 60000; t += 10) espera(atomizador.actualizar(true, t), true, false);
}

void test_por_pulso_apagar_corta_la_alimentacion_en_cualquier_fase() {
  SecuenciaAtomizador atomizador(true, 500, 200);
  atomizador.actualizar(true, 0);
  espera(atomizador.actualizar(false, 100), false, false);  // esperando
  atomizador.actualizar(true, 200);
  espera(atomizador.actualizar(true, 700), true, true);
  espera(atomizador.actualizar(false, 750), false, false);  // a medio pulso
  // Cada encendido repite la secuencia entera.
  espera(atomizador.actualizar(true, 800), true, false);
  espera(atomizador.actualizar(true, 1300), true, true);
  espera(atomizador.actualizar(true, 1500), true, false);
  espera(atomizador.actualizar(false, 1501), false, false);
}

void test_por_pulso_aguanta_el_desbordamiento_de_millis() {
  SecuenciaAtomizador atomizador(true, 500, 200);
  uint32_t inicio = 0xFFFFFF00u;
  espera(atomizador.actualizar(true, inicio), true, false);
  espera(atomizador.actualizar(true, inicio + 499), true, false);
  espera(atomizador.actualizar(true, inicio + 500), true, true);
  espera(atomizador.actualizar(true, inicio + 700), true, false);
  espera(atomizador.actualizar(true, inicio + 100000), true, false);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_por_alimentacion_nunca_pulsa_el_boton);
  RUN_TEST(test_por_pulso_alimenta_espera_y_pulsa_una_vez);
  RUN_TEST(test_por_pulso_apagar_corta_la_alimentacion_en_cualquier_fase);
  RUN_TEST(test_por_pulso_aguanta_el_desbordamiento_de_millis);
  return UNITY_END();
}
