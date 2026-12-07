// Antirrebote del sensor de nivel del depósito: 5 s seguidos sin agua para darlo por
// vacío, 30 s seguidos con agua para volver, y nada de nada si la caja no lo lleva.
#include <unity.h>

#include "deposito.h"

using namespace setops;

namespace {

NivelDeposito deposito;

// Lee `contacto_agua` una vez por segundo de `desde_s` a `hasta_s`, los dos incluidos.
void leer(bool contacto_agua, uint32_t desde_s, uint32_t hasta_s) {
  for (uint32_t t = desde_s; t <= hasta_s; t++) deposito.actualizar(true, contacto_agua, t);
}

}  // namespace

void setUp() { deposito = NivelDeposito(); }
void tearDown() {}

void test_sin_sensor_nunca_falta_el_agua() {
  TEST_ASSERT_FALSE(deposito.instalado());
  TEST_ASSERT_FALSE(deposito.sin_agua());
  // El pin sin flotador se lee «sin agua» siempre: con el ajuste apagado no cuenta.
  for (uint32_t t = 0; t < 600; t++) {
    deposito.actualizar(false, false, t);
    TEST_ASSERT_FALSE(deposito.instalado());
    TEST_ASSERT_FALSE(deposito.sin_agua());
  }
}

void test_la_primera_lectura_vale_tal_cual() {
  deposito.actualizar(true, true, 100);
  TEST_ASSERT_TRUE(deposito.instalado());
  TEST_ASSERT_FALSE(deposito.sin_agua());

  deposito = NivelDeposito();
  deposito.actualizar(true, false, 100);
  // Sin agua al arrancar (o cable roto): no se espera a nada para apagar.
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL(100, deposito.sin_agua_desde_s());
}

void test_sin_agua_5_s_seguidos_lo_da_por_vacio() {
  leer(true, 0, 10);
  leer(false, 11, 15);  // 4 s sin agua: de 11 a 15
  TEST_ASSERT_FALSE(deposito.sin_agua());
  deposito.actualizar(true, false, 16);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  // Falta desde la primera lectura sin agua, no desde que se confirma.
  TEST_ASSERT_EQUAL(11, deposito.sin_agua_desde_s());
}

void test_un_parpadeo_de_2_s_se_ignora() {
  leer(true, 0, 10);
  leer(false, 11, 13);  // 2 s sin agua
  leer(true, 14, 100);
  TEST_ASSERT_FALSE(deposito.sin_agua());
}

void test_parpadeos_cortos_seguidos_no_se_suman() {
  leer(true, 0, 10);
  uint32_t t = 11;
  // 4 s sin agua y 1 s con agua, una y otra vez: nunca llegan a ser 5 s seguidos.
  for (int i = 0; i < 20; i++) {
    leer(false, t, t + 3);
    deposito.actualizar(true, true, t + 4);
    t += 5;
    TEST_ASSERT_FALSE(deposito.sin_agua());
  }
}

void test_vuelve_con_agua_30_s_seguidos() {
  leer(false, 0, 10);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  leer(true, 11, 40);  // 29 s con agua
  TEST_ASSERT_TRUE(deposito.sin_agua());
  deposito.actualizar(true, true, 41);
  TEST_ASSERT_FALSE(deposito.sin_agua());
}

void test_al_rellenar_un_vaiven_del_agua_reinicia_la_cuenta() {
  leer(false, 0, 10);
  leer(true, 11, 35);   // 24 s con agua
  leer(false, 36, 37);  // el flotador baila
  leer(true, 38, 67);   // 29 s desde que vuelve a marcar agua
  TEST_ASSERT_TRUE(deposito.sin_agua());
  // Durante el baile no dejó de faltar: sigue contando desde el principio.
  TEST_ASSERT_EQUAL(0, deposito.sin_agua_desde_s());
  deposito.actualizar(true, true, 68);
  TEST_ASSERT_FALSE(deposito.sin_agua());
}

void test_cada_vez_que_falta_el_agua_cuenta_desde_su_inicio() {
  leer(false, 0, 10);
  leer(true, 11, 50);
  TEST_ASSERT_FALSE(deposito.sin_agua());
  leer(false, 200, 205);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL(200, deposito.sin_agua_desde_s());
}

void test_desactivar_el_sensor_lo_olvida_y_activarlo_empieza_de_cero() {
  leer(false, 0, 10);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  deposito.actualizar(false, false, 11);
  TEST_ASSERT_FALSE(deposito.instalado());
  TEST_ASSERT_FALSE(deposito.sin_agua());
  // Al activarlo otra vez, la primera lectura vuelve a valer tal cual.
  deposito.actualizar(true, true, 12);
  TEST_ASSERT_FALSE(deposito.sin_agua());
  deposito.actualizar(false, true, 13);
  deposito.actualizar(true, false, 14);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL(14, deposito.sin_agua_desde_s());
}

void test_aguanta_el_desbordamiento_del_reloj() {
  uint32_t inicio = 0xFFFFFFFCu;
  deposito.actualizar(true, true, inicio);
  deposito.actualizar(true, false, inicio + 1);
  deposito.actualizar(true, false, inicio + 5);  // ya desbordó: 4 s
  TEST_ASSERT_FALSE(deposito.sin_agua());
  deposito.actualizar(true, false, inicio + 6);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL_UINT32(inicio + 1, deposito.sin_agua_desde_s());
}

void test_lecturas_espaciadas_tambien_cuentan_el_tiempo() {
  // El lazo puede tardar más de un segundo entre dos ciclos (un cliente lento).
  deposito.actualizar(true, true, 0);
  deposito.actualizar(true, false, 10);
  TEST_ASSERT_FALSE(deposito.sin_agua());
  deposito.actualizar(true, false, 17);
  TEST_ASSERT_TRUE(deposito.sin_agua());
}

void test_cuenta_las_veces_que_se_queda_sin_agua() {
  leer(true, 0, 10);
  TEST_ASSERT_EQUAL_UINT32(0, deposito.veces_sin_agua());
  // Un parpadeo que no llega a durar no cuenta.
  leer(false, 11, 13);
  leer(true, 14, 20);
  TEST_ASSERT_EQUAL_UINT32(0, deposito.veces_sin_agua());
  leer(false, 21, 21 + DEPOSITO_SIN_AGUA_S);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL_UINT32(1, deposito.veces_sin_agua());
  // Mientras sigue vacío no vuelve a contar.
  leer(false, 30, 100);
  TEST_ASSERT_EQUAL_UINT32(1, deposito.veces_sin_agua());
  leer(true, 101, 101 + DEPOSITO_CON_AGUA_S);
  TEST_ASSERT_FALSE(deposito.sin_agua());
  leer(false, 200, 200 + DEPOSITO_SIN_AGUA_S);
  TEST_ASSERT_EQUAL_UINT32(2, deposito.veces_sin_agua());
  // Quitar el sensor lo olvida todo.
  deposito.actualizar(false, false, 300);
  TEST_ASSERT_EQUAL_UINT32(0, deposito.veces_sin_agua());
  // Y arrancar (o activarlo) ya sin agua cuenta como una.
  deposito.actualizar(true, false, 301);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL_UINT32(1, deposito.veces_sin_agua());
}

// El filtro corto de la bomba de rellenado: 2 s seguidos de contacto, sin el filtro largo.
void test_agua_confirmada_con_dos_segundos_seguidos() {
  NivelDeposito nivel;
  nivel.actualizar(true, false, 0);
  TEST_ASSERT_FALSE(nivel.agua_confirmada());
  nivel.actualizar(true, true, 10);
  TEST_ASSERT_FALSE(nivel.agua_confirmada());
  nivel.actualizar(true, false, 11);  // una salpicadura: vuelve a empezar
  nivel.actualizar(true, true, 12);
  nivel.actualizar(true, true, 13);
  TEST_ASSERT_FALSE(nivel.agua_confirmada());
  nivel.actualizar(true, true, 14);
  TEST_ASSERT_TRUE(nivel.agua_confirmada());
  // El filtro largo sigue diciendo «sin agua» hasta los 30 s.
  TEST_ASSERT_TRUE(nivel.sin_agua());
  // Sin sensor, nunca.
  nivel.actualizar(false, true, 15);
  TEST_ASSERT_FALSE(nivel.agua_confirmada());
  nivel.actualizar(true, true, 16);
  TEST_ASSERT_FALSE(nivel.agua_confirmada());
  nivel.actualizar(true, true, 18);
  TEST_ASSERT_TRUE(nivel.agua_confirmada());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_sin_sensor_nunca_falta_el_agua);
  RUN_TEST(test_la_primera_lectura_vale_tal_cual);
  RUN_TEST(test_sin_agua_5_s_seguidos_lo_da_por_vacio);
  RUN_TEST(test_un_parpadeo_de_2_s_se_ignora);
  RUN_TEST(test_parpadeos_cortos_seguidos_no_se_suman);
  RUN_TEST(test_vuelve_con_agua_30_s_seguidos);
  RUN_TEST(test_al_rellenar_un_vaiven_del_agua_reinicia_la_cuenta);
  RUN_TEST(test_cada_vez_que_falta_el_agua_cuenta_desde_su_inicio);
  RUN_TEST(test_desactivar_el_sensor_lo_olvida_y_activarlo_empieza_de_cero);
  RUN_TEST(test_aguanta_el_desbordamiento_del_reloj);
  RUN_TEST(test_lecturas_espaciadas_tambien_cuentan_el_tiempo);
  RUN_TEST(test_cuenta_las_veces_que_se_queda_sin_agua);
  RUN_TEST(test_agua_confirmada_con_dos_segundos_seguidos);
  return UNITY_END();
}
