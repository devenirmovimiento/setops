// Los GPIO de la ESP32 DevKit de 38 pines: cuáles valen para una salida, un sensor o el bus
// I2C, y que la composición nunca use uno reservado, uno de solo entrada ni el mismo dos veces.
#include <unity.h>

#include "composicion.h"
#include "pines.h"

using namespace setops;

void setUp() {}
void tearDown() {}

void test_tabla_de_la_devkit_de_38_pines() {
  const int libres[] = {4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};
  for (int pin : libres) TEST_ASSERT_TRUE_MESSAGE(tipo_pin(pin) == TipoPin::Libre, std::to_string(pin).c_str());
  const int reservados[] = {0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 15};
  for (int pin : reservados) TEST_ASSERT_TRUE(tipo_pin(pin) == TipoPin::Reservado);
  const int entrada[] = {34, 35, 36, 39};
  for (int pin : entrada) TEST_ASSERT_TRUE(tipo_pin(pin) == TipoPin::SoloEntrada);
  const int no_existen[] = {-1, 20, 24, 28, 29, 30, 31, 37, 38, 40, 255};
  for (int pin : no_existen) TEST_ASSERT_TRUE(tipo_pin(pin) == TipoPin::NoExiste);
  // Los 40 GPIO del chip, cada uno en un sitio.
  int cuenta = 0;
  for (int pin = 0; pin < 40; pin++) cuenta += tipo_pin(pin) == TipoPin::Libre ? 1 : 0;
  TEST_ASSERT_EQUAL(15, cuenta);
  std::vector<int> solo = pines_solo_entrada();
  TEST_ASSERT_EQUAL(4, solo.size());
  TEST_ASSERT_EQUAL(34, solo[0]);
  TEST_ASSERT_EQUAL(39, solo[3]);
}

void test_validar_usos_apunta_cada_error_en_su_campo() {
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_usos_pin({{"a", 25}, {"b", 26}}, errores));
  TEST_ASSERT_TRUE(errores.empty());
  TEST_ASSERT_FALSE(validar_usos_pin({{"a", 25}, {"b", 25}, {"c", 12}, {"d", 34}, {"e", 20}}, errores));
  TEST_ASSERT_EQUAL(4, errores.size());
  TEST_ASSERT_EQUAL_STRING("b", errores[0].campo.c_str());
  TEST_ASSERT_TRUE(errores[0].motivo.find("ya lo usa a") != std::string::npos);
  TEST_ASSERT_EQUAL_STRING("c", errores[1].campo.c_str());
  TEST_ASSERT_EQUAL_STRING("d", errores[2].campo.c_str());
  TEST_ASSERT_EQUAL_STRING("e", errores[3].campo.c_str());
}

void test_una_entrada_analogica_va_en_el_adc1() {
  for (int pin : {32, 33, 34, 35, 36, 39}) TEST_ASSERT_TRUE(es_pin_adc1(pin));
  for (int pin : {-1, 4, 13, 25, 26, 27, 37, 38}) TEST_ASSERT_FALSE(es_pin_adc1(pin));
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_usos_pin({{"a", 25}, {"b", 34, true}, {"c", 32, true}}, errores));
  // Los del ADC2 no miden con la WiFi, y tampoco se comparte pin.
  TEST_ASSERT_FALSE(validar_usos_pin({{"a", 33}, {"b", 25, true}, {"c", 33, true}}, errores));
  TEST_ASSERT_EQUAL(2, errores.size());
  TEST_ASSERT_EQUAL_STRING("b", errores[0].campo.c_str());
  TEST_ASSERT_TRUE(errores[0].motivo.find("ADC1") != std::string::npos);
  TEST_ASSERT_EQUAL_STRING("c", errores[1].campo.c_str());
}

void test_pines_libres_con_la_composicion_de_fabrica() {
  // De fábrica quedan libres 13, 14, 16, 17, 18, 19 y 23 (18 y 19 sin atomizador por pulso).
  std::vector<int> libres = pines_libres(usos_pin(composicion_de_fabrica()));
  const int esperados[] = {13, 14, 16, 17, 18, 19, 23};
  TEST_ASSERT_EQUAL(7, libres.size());
  for (size_t i = 0; i < libres.size(); i++) TEST_ASSERT_EQUAL(esperados[i], libres[i]);
  PinesFabrica pulso;
  pulso.pulso_atomizador_a = 18;
  pulso.pulso_atomizador_b = 19;
  TEST_ASSERT_EQUAL(5, pines_libres(usos_pin(composicion_de_fabrica(pulso))).size());
}

void test_la_composicion_no_admite_pines_repetidos_ni_reservados() {
  std::vector<DetalleError> errores;
  Composicion c;
  c.pin_sda = 25;  // el del atomizador A
  TEST_ASSERT_FALSE(validar_composicion(c, errores));
  TEST_ASSERT_EQUAL_STRING("i2c.sda", errores.back().campo.c_str());
  c = Composicion();
  c.pin_deposito = 34;  // sin resistencia interna: el flotador no se puede leer
  errores.clear();
  TEST_ASSERT_FALSE(validar_composicion(c, errores));
  TEST_ASSERT_EQUAL_STRING("sensores.deposito.pin", errores.back().campo.c_str());
  c = Composicion();
  c.salidas[3].pin = 5;
  errores.clear();
  TEST_ASSERT_FALSE(validar_composicion(c, errores));
  TEST_ASSERT_EQUAL_STRING("salidas.calentador.pin", errores.back().campo.c_str());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_tabla_de_la_devkit_de_38_pines);
  RUN_TEST(test_validar_usos_apunta_cada_error_en_su_campo);
  RUN_TEST(test_una_entrada_analogica_va_en_el_adc1);
  RUN_TEST(test_pines_libres_con_la_composicion_de_fabrica);
  RUN_TEST(test_la_composicion_no_admite_pines_repetidos_ni_reservados);
  return UNITY_END();
}
