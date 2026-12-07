// Composición de la estación: qué conmuta cada salida. Lo importante aquí es la migración del
// primer arranque (una placa del 0.20.0 que se actualiza sola no puede cambiar ni un nivel de
// pin ni lo que hace su ventilador) y que un relé nunca se regule por PWM, sea cual sea su
// polaridad: el KY-019 es un relé activo a nivel alto.
#include <unity.h>

#include <string>

#include "composicion.h"
#include "polaridad.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

bool combinar(const char* json, const Composicion& actual, uint8_t bajo_actual, Composicion& nueva,
              uint8_t& bajo, std::vector<DetalleError>& errores) {
  JsonDocument documento;
  TEST_ASSERT_TRUE(deserializeJson(documento, json) == DeserializationError::Ok);
  return combinar_composicion(actual, bajo_actual, documento.as<JsonObjectConst>(), nueva, bajo,
                              errores);
}

}  // namespace

void test_solo_un_mosfet_activo_a_nivel_alto_admite_pwm() {
  TEST_ASSERT_TRUE(admite_pwm(Conmutador::Mosfet, false));
  TEST_ASSERT_FALSE(admite_pwm(Conmutador::Mosfet, true));
  // El KY-019: relé activo a nivel alto. Nunca PWM.
  TEST_ASSERT_FALSE(admite_pwm(Conmutador::Rele, false));
  TEST_ASSERT_FALSE(admite_pwm(Conmutador::Rele, true));
  TEST_ASSERT_FALSE(admite_pwm(Conmutador::Ssr, false));
  TEST_ASSERT_FALSE(admite_pwm(Conmutador::SinDeclarar, false));
}

void test_ids_de_ida_y_vuelta() {
  const Conmutador todos[] = {Conmutador::SinDeclarar, Conmutador::Mosfet, Conmutador::Rele,
                              Conmutador::Ssr};
  for (Conmutador c : todos) {
    Conmutador leido = Conmutador::Ssr;
    TEST_ASSERT_TRUE(conmutador_desde_id(id_conmutador(c), leido));
    TEST_ASSERT_TRUE(c == leido);
  }
  Conmutador c = Conmutador::Rele;
  TEST_ASSERT_FALSE(conmutador_desde_id("MOSFET", c));
  TEST_ASSERT_FALSE(conmutador_desde_id("", c));
  TEST_ASSERT_TRUE(c == Conmutador::Rele);
}

// Las 16 polaridades × potencia 100 y por debajo: lo activo a nivel bajo es relé, el ventilador
// con potencia < 100 a nivel alto sigue siendo un MOSFET con PWM y lo demás queda sin declarar.
// En ningún caso la composición deducida cambia si el ventilador se regula o no.
void test_migracion_sin_composicion_guardada() {
  for (unsigned mascara = 0; mascara <= SALIDAS_TODAS; mascara++) {
    for (int potencia : {100, 95, 30}) {
      ComposicionArranque a = composicion_de_arranque(false, "", static_cast<uint8_t>(mascara), potencia);
      TEST_ASSERT_TRUE(a.guardar);
      for (int i = 0; i < SALIDAS_FIJAS; i++) {
        bool bajo = salida_activa_bajo(static_cast<uint8_t>(mascara), ACTUADORES_FIJOS[i]);
        Conmutador c = a.composicion.conmutador[i];
        if (bajo) {
          TEST_ASSERT_TRUE(c == Conmutador::Rele);
        } else if (i == INDICE_VENTILADOR && potencia < 100) {
          TEST_ASSERT_TRUE(c == Conmutador::Mosfet);
        } else {
          TEST_ASSERT_TRUE(c == Conmutador::SinDeclarar);
        }
      }
      // El ventilador se regula exactamente cuando lo hacía el 0.20.0 con la potencia por
      // debajo del 100 % (enganchaba el PWM si no era activo a nivel bajo); con el 100 % el
      // PWM daba un nivel fijo, igual que la salida digital de ahora.
      bool ventilador_bajo = (mascara & SALIDA_VENTILADOR) != 0;
      bool antes_con_pulsos = !ventilador_bajo && potencia < 100;
      bool ahora_pwm = admite_pwm(a.composicion.conmutador[INDICE_VENTILADOR], ventilador_bajo);
      TEST_ASSERT_EQUAL(antes_con_pulsos, ahora_pwm);
    }
  }
}

void test_las_dos_cajas_reales_quedan_sin_declarar() {
  // Primula y Subtula el 2026-12-07: ninguna salida a nivel bajo y el ventilador al 100 %.
  ComposicionArranque a = composicion_de_arranque(false, "", 0, 100);
  for (int i = 0; i < SALIDAS_FIJAS; i++) TEST_ASSERT_TRUE(a.composicion.conmutador[i] == Conmutador::SinDeclarar);
}

void test_con_composicion_guardada_no_se_deduce_nada() {
  Composicion guardada;
  guardada.conmutador[0] = Conmutador::Rele;
  guardada.conmutador[2] = Conmutador::Rele;
  std::string texto = serializar_composicion(guardada);
  // Aunque la potencia diga otra cosa: manda lo guardado.
  ComposicionArranque a = composicion_de_arranque(true, texto, SALIDA_VENTILADOR, 50);
  TEST_ASSERT_FALSE(a.guardar);
  TEST_ASSERT_TRUE(a.composicion == guardada);
}

void test_composicion_guardada_que_no_vale_se_vuelve_a_deducir() {
  const char* malas[] = {"", "no es json", "[]", "{}", "{\"conmutadores\":3}",
                         "{\"conmutadores\":{\"ventilador\":\"triac\"}}",
                         "{\"conmutadores\":{\"ventilador\":1}}"};
  for (const char* mala : malas) {
    ComposicionArranque a = composicion_de_arranque(true, mala, SALIDA_CALENTADOR, 100);
    TEST_ASSERT_TRUE_MESSAGE(a.guardar, mala);
    TEST_ASSERT_TRUE_MESSAGE(a.composicion.conmutador[3] == Conmutador::Rele, mala);
  }
}

void test_nvs_tolera_lo_de_un_firmware_posterior() {
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(
      "{\"v\":3,\"conmutadores\":{\"ventilador\":\"rele\",\"luz\":\"ssr\"},\"pines\":{}}", leida));
  TEST_ASSERT_TRUE(leida.conmutador[INDICE_VENTILADOR] == Conmutador::Rele);
  TEST_ASSERT_TRUE(leida.conmutador[0] == Conmutador::SinDeclarar);
}

void test_nvs_ida_y_vuelta() {
  Composicion c;
  c.conmutador[0] = Conmutador::Mosfet;
  c.conmutador[1] = Conmutador::Ssr;
  c.conmutador[2] = Conmutador::Rele;
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(c), leida));
  TEST_ASSERT_TRUE(c == leida);
}

void test_combinar_parcial_conmutador_y_polaridad() {
  Composicion actual;
  Composicion nueva;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"ventilador\":{\"conmutador\":\"rele\"},\"calentador\":{\"conmutador\":\"rele\",\"activo_bajo\":true}}}",
      actual, SALIDA_ATOMIZADOR_A, nueva, bajo, errores));
  TEST_ASSERT_TRUE(nueva.conmutador[INDICE_VENTILADOR] == Conmutador::Rele);
  TEST_ASSERT_TRUE(nueva.conmutador[3] == Conmutador::Rele);
  TEST_ASSERT_TRUE(nueva.conmutador[0] == Conmutador::SinDeclarar);
  TEST_ASSERT_EQUAL(SALIDA_ATOMIZADOR_A | SALIDA_CALENTADOR, bajo);
  // Y quitar una polaridad.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"atomizador_a\":{\"activo_bajo\":false}}}", actual,
                            SALIDA_ATOMIZADOR_A, nueva, bajo, errores));
  TEST_ASSERT_EQUAL(0, bajo);
}

void test_combinar_todo_o_nada() {
  Composicion actual;
  actual.conmutador[0] = Conmutador::Rele;
  const char* malos[] = {
      "{}",
      "{\"salidas\":[]}",
      "{\"salidas\":{\"horno\":{\"conmutador\":\"rele\"}}}",
      "{\"salidas\":{\"ventilador\":{\"conmutador\":\"triac\"}}}",
      "{\"salidas\":{\"ventilador\":{\"conmutador\":\"rele\",\"pin\":4}}}",
      "{\"salidas\":{\"ventilador\":{\"activo_bajo\":1}}}",
      "{\"salidas\":{\"ventilador\":\"rele\"}}",
      "{\"salidas\":{\"ventilador\":{\"conmutador\":\"rele\"}},\"otro\":1}",
  };
  for (const char* malo : malos) {
    Composicion nueva = actual;
    uint8_t bajo = 7;
    std::vector<DetalleError> errores;
    TEST_ASSERT_FALSE_MESSAGE(combinar(malo, actual, 0, nueva, bajo, errores), malo);
    TEST_ASSERT_FALSE_MESSAGE(errores.empty(), malo);
    TEST_ASSERT_TRUE_MESSAGE(nueva == actual, malo);
    TEST_ASSERT_EQUAL_MESSAGE(7, bajo, malo);
  }
}

void test_json_de_la_api() {
  Composicion c;
  c.conmutador[INDICE_VENTILADOR] = Conmutador::Rele;
  SalidaComposicion salidas[SALIDAS_FIJAS] = {{25, true, false}, {26, true, false}, {27, true, false}, {33, false, false}};
  JsonDocument documento;
  composicion_a_json(c, SALIDA_CALENTADOR, salidas, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  TEST_ASSERT_EQUAL_STRING(
      "{\"salidas\":{"
      "\"atomizador_a\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":25,\"instalada\":true},"
      "\"atomizador_b\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":26,\"instalada\":true},"
      "\"ventilador\":{\"conmutador\":\"rele\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":27,\"instalada\":true},"
      "\"calentador\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":true,\"admite_pwm\":false,\"pwm\":false,\"pin\":33,\"instalada\":false}}}",
      texto.c_str());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_solo_un_mosfet_activo_a_nivel_alto_admite_pwm);
  RUN_TEST(test_ids_de_ida_y_vuelta);
  RUN_TEST(test_migracion_sin_composicion_guardada);
  RUN_TEST(test_las_dos_cajas_reales_quedan_sin_declarar);
  RUN_TEST(test_con_composicion_guardada_no_se_deduce_nada);
  RUN_TEST(test_composicion_guardada_que_no_vale_se_vuelve_a_deducir);
  RUN_TEST(test_nvs_tolera_lo_de_un_firmware_posterior);
  RUN_TEST(test_nvs_ida_y_vuelta);
  RUN_TEST(test_combinar_parcial_conmutador_y_polaridad);
  RUN_TEST(test_combinar_todo_o_nada);
  RUN_TEST(test_json_de_la_api);
  return UNITY_END();
}
