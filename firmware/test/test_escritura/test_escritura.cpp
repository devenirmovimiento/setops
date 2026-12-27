// Cuándo no se escribe en la NVS: solo si la clave existe y guarda ya el mismo valor.
#include <unity.h>

#include "escritura.h"

using namespace setops;

void setUp() {}
void tearDown() {}

void test_mismo_texto_no_se_escribe() {
  TEST_ASSERT_TRUE(texto_ya_guardado(true, "a=1", "a=1"));
}

void test_otro_texto_se_escribe() {
  TEST_ASSERT_FALSE(texto_ya_guardado(true, "a=1", "a=2"));
}

void test_sin_clave_se_escribe_aunque_el_texto_sea_vacio() {
  TEST_ASSERT_FALSE(texto_ya_guardado(false, "", ""));
  TEST_ASSERT_FALSE(texto_ya_guardado(false, "a=1", "a=1"));
}

void test_mismo_numero_no_se_escribe() {
  TEST_ASSERT_TRUE(numero_ya_guardado(true, 0, 0));
  TEST_ASSERT_TRUE(numero_ya_guardado(true, 1, 1));
  TEST_ASSERT_TRUE(numero_ya_guardado(true, 4294967295u, 4294967295u));
}

void test_otro_numero_se_escribe() {
  TEST_ASSERT_FALSE(numero_ya_guardado(true, 3600, 0));
  TEST_ASSERT_FALSE(numero_ya_guardado(true, 3600, 7200));
  // Sin recortar a 8 bits: 256 no es 0.
  TEST_ASSERT_FALSE(numero_ya_guardado(true, 256, 0));
}

void test_sin_clave_se_escribe_aunque_el_numero_sea_cero() {
  TEST_ASSERT_FALSE(numero_ya_guardado(false, 0, 0));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_mismo_texto_no_se_escribe);
  RUN_TEST(test_otro_texto_se_escribe);
  RUN_TEST(test_sin_clave_se_escribe_aunque_el_texto_sea_vacio);
  RUN_TEST(test_mismo_numero_no_se_escribe);
  RUN_TEST(test_otro_numero_se_escribe);
  RUN_TEST(test_sin_clave_se_escribe_aunque_el_numero_sea_cero);
  return UNITY_END();
}
