// Cuándo no se escribe en la NVS: solo si la clave existe y guarda ya el mismo texto.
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

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_mismo_texto_no_se_escribe);
  RUN_TEST(test_otro_texto_se_escribe);
  RUN_TEST(test_sin_clave_se_escribe_aunque_el_texto_sea_vacio);
  return UNITY_END();
}
