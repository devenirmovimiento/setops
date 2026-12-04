// Polaridad de las salidas: qué nivel lleva cada pin, con qué polaridad arranca la placa
// (la guardada, nunca la del binario una vez que hay una) y la lista de la API. Lo que
// aquí se comprueba es lo que impide que una carga quede encendida sin que el lazo lo
// pida tras un reinicio o una actualización con otro binario.
#include <unity.h>

#include <string>

#include "polaridad.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

const Actuador SALIDAS[] = {Actuador::AtomizadorA, Actuador::AtomizadorB, Actuador::Ventilador,
                            Actuador::Calentador};

// Lo que hace la etapa de potencia con ese nivel en el pin: un módulo activo a nivel bajo
// cierra con el pin bajo; un MOSFET o un relé normal, con el pin alto.
bool carga_encendida(bool pin_alto, bool modulo_activo_bajo) {
  return modulo_activo_bajo ? !pin_alto : pin_alto;
}

std::string lista(uint8_t activas_bajo) {
  JsonDocument documento;
  polaridad_a_json(activas_bajo, documento.to<JsonArray>());
  std::string texto;
  serializeJson(documento, texto);
  return texto;
}

bool leer(const char* json, uint8_t& activas_bajo) {
  JsonDocument documento;
  TEST_ASSERT_TRUE(deserializeJson(documento, json) == DeserializationError::Ok);
  return polaridad_desde_json(documento.as<JsonVariantConst>(), activas_bajo);
}

}  // namespace

void test_cada_salida_tiene_su_bit() {
  uint8_t vistos = 0;
  for (Actuador salida : SALIDAS) {
    uint8_t bit = bit_salida(salida);
    TEST_ASSERT_NOT_EQUAL(0, bit);
    TEST_ASSERT_EQUAL(0, vistos & bit);
    vistos |= bit;
  }
  TEST_ASSERT_EQUAL(SALIDAS_TODAS, vistos);
  TEST_ASSERT_EQUAL(0, bit_salida(Actuador::Ninguno));
  TEST_ASSERT_FALSE(salida_activa_bajo(SALIDAS_TODAS, Actuador::Ninguno));
}

void test_nivel_del_pin() {
  TEST_ASSERT_TRUE(nivel_alto(true, false));    // MOSFET encendido: pin alto
  TEST_ASSERT_FALSE(nivel_alto(false, false));  // MOSFET apagado: pin bajo
  TEST_ASSERT_FALSE(nivel_alto(true, true));    // relé activo a nivel bajo encendido: pin bajo
  TEST_ASSERT_TRUE(nivel_alto(false, true));    // y apagado: pin alto
}

void test_apagado_es_carga_apagada_con_cualquier_polaridad_guardada() {
  // Con las 16 combinaciones: si lo guardado describe lo que hay montado, «apagado» deja
  // todas las cargas apagadas y «encendido» solo enciende la que se pide.
  for (unsigned guardada = 0; guardada <= SALIDAS_TODAS; guardada++) {
    for (Actuador salida : SALIDAS) {
      bool activo_bajo = salida_activa_bajo(static_cast<uint8_t>(guardada), salida);
      TEST_ASSERT_FALSE(carga_encendida(nivel_alto(false, activo_bajo), activo_bajo));
      TEST_ASSERT_TRUE(carga_encendida(nivel_alto(true, activo_bajo), activo_bajo));
    }
  }
}

void test_con_polaridad_guardada_el_binario_no_cuenta() {
  // La placa .80 del PR #46: ventilador y calentador en relés activos a nivel bajo. Una
  // vez guardado, da igual con qué macros se compiló el binario que arranca (el normal,
  // el de relés o cualquier otro): la polaridad es la guardada y no se reescribe.
  for (unsigned guardada = 0; guardada <= SALIDAS_TODAS; guardada++) {
    for (unsigned de_fabrica = 0; de_fabrica <= SALIDAS_TODAS; de_fabrica++) {
      PolaridadArranque arranque =
          polaridad_de_arranque(true, guardada, static_cast<uint8_t>(de_fabrica));
      TEST_ASSERT_EQUAL(guardada, arranque.activas_bajo);
      TEST_ASSERT_FALSE(arranque.guardar);
      // Y con ella, lo que el arranque escribe en cada pin (apagado) apaga la carga.
      for (Actuador salida : SALIDAS) {
        bool montado_activo_bajo = salida_activa_bajo(static_cast<uint8_t>(guardada), salida);
        bool usado = salida_activa_bajo(arranque.activas_bajo, salida);
        TEST_ASSERT_FALSE(carga_encendida(nivel_alto(false, usado), montado_activo_bajo));
      }
    }
  }
}

void test_actualizar_una_placa_de_reles_con_el_binario_normal() {
  const uint8_t reles = SALIDA_VENTILADOR | SALIDA_CALENTADOR;
  // Primer arranque del firmware con el ajuste, compilado con esp32dev-reles: no hay nada
  // guardado, toma sus macros y pide guardarlas.
  PolaridadArranque primero = polaridad_de_arranque(false, 0, reles);
  TEST_ASSERT_EQUAL(reles, primero.activas_bajo);
  TEST_ASSERT_TRUE(primero.guardar);
  // Después se actualiza por OTA con el binario normal (macros a 0): sigue con relés.
  PolaridadArranque despues = polaridad_de_arranque(true, primero.activas_bajo, 0);
  TEST_ASSERT_EQUAL(reles, despues.activas_bajo);
  TEST_ASSERT_FALSE(despues.guardar);
  TEST_ASSERT_TRUE(nivel_alto(false, salida_activa_bajo(despues.activas_bajo, Actuador::Calentador)));
  TEST_ASSERT_FALSE(
      nivel_alto(false, salida_activa_bajo(despues.activas_bajo, Actuador::AtomizadorA)));
}

void test_sin_polaridad_guardada_se_toma_la_del_binario_y_se_guarda() {
  for (unsigned de_fabrica = 0; de_fabrica <= SALIDAS_TODAS; de_fabrica++) {
    PolaridadArranque arranque = polaridad_de_arranque(false, 0, static_cast<uint8_t>(de_fabrica));
    TEST_ASSERT_EQUAL(de_fabrica, arranque.activas_bajo);
    TEST_ASSERT_TRUE(arranque.guardar);
  }
  // Una placa normal queda guardada como «ninguna»: flashearle después el binario de
  // relés tampoco le cambia la polaridad.
  PolaridadArranque normal = polaridad_de_arranque(false, 0, 0);
  PolaridadArranque con_otro_binario =
      polaridad_de_arranque(true, normal.activas_bajo, SALIDA_VENTILADOR | SALIDA_CALENTADOR);
  TEST_ASSERT_EQUAL(0, con_otro_binario.activas_bajo);
}

void test_una_polaridad_guardada_que_no_vale_se_sustituye_por_la_del_binario() {
  const unsigned malas[] = {0x10, 0x1F, 0x80, 0xFF, 256, 1000};
  for (unsigned mala : malas) {
    TEST_ASSERT_FALSE(polaridad_valida(mala));
    PolaridadArranque arranque = polaridad_de_arranque(true, mala, SALIDA_CALENTADOR);
    TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, arranque.activas_bajo);
    TEST_ASSERT_TRUE(arranque.guardar);
  }
  for (unsigned buena = 0; buena <= SALIDAS_TODAS; buena++) TEST_ASSERT_TRUE(polaridad_valida(buena));
  // Ni la de fábrica puede traer bits de salidas que no existen.
  TEST_ASSERT_EQUAL(SALIDAS_TODAS, polaridad_de_arranque(false, 0, 0xFF).activas_bajo);
}

void test_lista_de_la_api() {
  TEST_ASSERT_EQUAL_STRING("[]", lista(0).c_str());
  TEST_ASSERT_EQUAL_STRING("[\"ventilador\",\"calentador\"]",
                           lista(SALIDA_CALENTADOR | SALIDA_VENTILADOR).c_str());
  TEST_ASSERT_EQUAL_STRING("[\"atomizador_a\",\"atomizador_b\",\"ventilador\",\"calentador\"]",
                           lista(SALIDAS_TODAS).c_str());
  TEST_ASSERT_EQUAL_STRING("ninguna", texto_polaridad(0).c_str());
  TEST_ASSERT_EQUAL_STRING("ventilador, calentador",
                           texto_polaridad(SALIDA_CALENTADOR | SALIDA_VENTILADOR).c_str());
}

void test_ida_y_vuelta_de_las_16_combinaciones() {
  for (unsigned mascara = 0; mascara <= SALIDAS_TODAS; mascara++) {
    uint8_t leida = 0xFF;
    TEST_ASSERT_TRUE(leer(lista(static_cast<uint8_t>(mascara)).c_str(), leida));
    TEST_ASSERT_EQUAL(mascara, leida);
  }
}

void test_lista_que_no_vale_no_toca_nada() {
  const char* malas[] = {"null",          "true",       "3",
                         "\"ventilador\"", "{}",         "[\"horno\"]",
                         "[\"ventilador\",\"ventilador\"]", "[1]",        "[null]",
                         "[[\"ventilador\"]]", "[\"VENTILADOR\"]", "[\"ventilador \"]"};
  for (const char* mala : malas) {
    uint8_t leida = SALIDA_CALENTADOR;
    TEST_ASSERT_FALSE_MESSAGE(leer(mala, leida), mala);
    TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, leida);
  }
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_cada_salida_tiene_su_bit);
  RUN_TEST(test_nivel_del_pin);
  RUN_TEST(test_apagado_es_carga_apagada_con_cualquier_polaridad_guardada);
  RUN_TEST(test_con_polaridad_guardada_el_binario_no_cuenta);
  RUN_TEST(test_actualizar_una_placa_de_reles_con_el_binario_normal);
  RUN_TEST(test_sin_polaridad_guardada_se_toma_la_del_binario_y_se_guarda);
  RUN_TEST(test_una_polaridad_guardada_que_no_vale_se_sustituye_por_la_del_binario);
  RUN_TEST(test_lista_de_la_api);
  RUN_TEST(test_ida_y_vuelta_de_las_16_combinaciones);
  RUN_TEST(test_lista_que_no_vale_no_toca_nada);
  return UNITY_END();
}
