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

// La de fábrica con los conmutadores de `c`: para comprobar que los pines son los de fábrica.
Composicion composicion_con(const Composicion& c) {
  Composicion f;
  for (int i = 0; i < SALIDAS_FIJAS; i++) f.salidas[i].conmutador = c.salidas[i].conmutador;
  return f;
}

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
      TEST_ASSERT_FALSE(a.invalida);
      // Los pines de fábrica y ninguna salida añadida.
      TEST_ASSERT_TRUE(a.composicion == composicion_con(a.composicion));
      for (int i = 0; i < SALIDAS_FIJAS; i++) {
        bool bajo = salida_activa_bajo(static_cast<uint8_t>(mascara), ACTUADORES_FIJOS[i]);
        Conmutador c = a.composicion.salidas[i].conmutador;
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
      bool ahora_pwm = admite_pwm(a.composicion.salidas[INDICE_VENTILADOR].conmutador, ventilador_bajo);
      TEST_ASSERT_EQUAL(antes_con_pulsos, ahora_pwm);
    }
  }
}

void test_las_dos_cajas_reales_quedan_sin_declarar() {
  // Primula y Subtula el 2026-12-07: ninguna salida a nivel bajo y el ventilador al 100 %.
  ComposicionArranque a = composicion_de_arranque(false, "", 0, 100);
  for (int i = 0; i < SALIDAS_FIJAS; i++) TEST_ASSERT_TRUE(a.composicion.salidas[i].conmutador == Conmutador::SinDeclarar);
}

void test_con_composicion_guardada_no_se_deduce_nada() {
  Composicion guardada;
  guardada.salidas[0].conmutador = Conmutador::Rele;
  guardada.salidas[2].conmutador = Conmutador::Rele;
  std::string texto = serializar_composicion(guardada);
  // Aunque la potencia diga otra cosa: manda lo guardado.
  ComposicionArranque a = composicion_de_arranque(true, texto, SALIDA_VENTILADOR, 50);
  TEST_ASSERT_FALSE(a.guardar);
  TEST_ASSERT_TRUE(a.composicion == guardada);
}

// Una guardada que no se entiende: las cuatro de siempre con la deducción de la migración y
// los pines de fábrica, ninguna añadida, y `invalida` para el fallo de /api/estado. No se
// sobrescribe: lo guardado se queda para quien lo arregle con un PUT.
void test_composicion_guardada_que_no_vale_se_vuelve_a_deducir() {
  const char* malas[] = {"", "no es json", "[]", "{}", "{\"conmutadores\":3}",
                         "{\"conmutadores\":{\"ventilador\":\"triac\"}}",
                         "{\"conmutadores\":{\"ventilador\":1}}",
                         // Un pin reservado, dos salidas en el mismo pin, un pulso en un ventilador.
                         "{\"conmutadores\":{},\"fijas\":{\"ventilador\":{\"pin\":12}}}",
                         "{\"conmutadores\":{},\"fijas\":{\"ventilador\":{\"pin\":25}}}",
                         "{\"conmutadores\":{},\"fijas\":{\"ventilador\":{\"pin\":27,\"pulso\":18}}}",
                         // Una añadida de una función que este firmware no conoce.
                         "{\"conmutadores\":{},\"extras\":[{\"id\":\"riego\",\"funcion\":\"riego\","
                         "\"conmutador\":\"rele\",\"activo_bajo\":false,\"pin\":13,\"pulso\":-1,"
                         "\"instalada\":true}]}",
                         // Le falta el pin.
                         "{\"conmutadores\":{},\"extras\":[{\"id\":\"atomizador_c\",\"funcion\":"
                         "\"humedad\",\"conmutador\":\"rele\",\"activo_bajo\":false,\"instalada\":true}]}",
                         "{\"conmutadores\":{},\"sensores\":{\"sda\":34}}"};
  for (const char* mala : malas) {
    ComposicionArranque a = composicion_de_arranque(true, mala, SALIDA_CALENTADOR, 100);
    TEST_ASSERT_FALSE_MESSAGE(a.guardar, mala);
    TEST_ASSERT_TRUE_MESSAGE(a.invalida, mala);
    TEST_ASSERT_TRUE_MESSAGE(a.composicion.salidas[3].conmutador == Conmutador::Rele, mala);
    TEST_ASSERT_EQUAL_MESSAGE(SALIDAS_FIJAS, a.composicion.cuantas, mala);
    TEST_ASSERT_TRUE_MESSAGE(a.composicion == composicion_con(a.composicion), mala);
  }
}

void test_nvs_tolera_lo_de_un_firmware_posterior() {
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(
      "{\"v\":3,\"conmutadores\":{\"ventilador\":\"rele\",\"luz\":\"ssr\"},\"pines\":{}}", leida));
  TEST_ASSERT_TRUE(leida.salidas[INDICE_VENTILADOR].conmutador == Conmutador::Rele);
  TEST_ASSERT_TRUE(leida.salidas[0].conmutador == Conmutador::SinDeclarar);
}

void test_nvs_ida_y_vuelta() {
  Composicion c;
  c.salidas[0].conmutador = Conmutador::Mosfet;
  c.salidas[1].conmutador = Conmutador::Ssr;
  c.salidas[2].conmutador = Conmutador::Rele;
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
  TEST_ASSERT_TRUE(nueva.salidas[INDICE_VENTILADOR].conmutador == Conmutador::Rele);
  TEST_ASSERT_TRUE(nueva.salidas[3].conmutador == Conmutador::Rele);
  TEST_ASSERT_TRUE(nueva.salidas[0].conmutador == Conmutador::SinDeclarar);
  TEST_ASSERT_EQUAL(SALIDA_ATOMIZADOR_A | SALIDA_CALENTADOR, bajo);
  // Y quitar una polaridad.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"atomizador_a\":{\"activo_bajo\":false}}}", actual,
                            SALIDA_ATOMIZADOR_A, nueva, bajo, errores));
  TEST_ASSERT_EQUAL(0, bajo);
}

void test_combinar_todo_o_nada() {
  Composicion actual;
  actual.salidas[0].conmutador = Conmutador::Rele;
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
  c.salidas[INDICE_VENTILADOR].conmutador = Conmutador::Rele;
  SalidaComposicion salidas[MAX_SALIDAS] = {{true, false}, {true, false}, {true, false}, {false, false}};
  JsonDocument documento;
  composicion_a_json(c, SALIDA_CALENTADOR, salidas, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  TEST_ASSERT_EQUAL_STRING(
      "{\"salidas\":{"
      "\"atomizador_a\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":25,\"instalada\":true,\"funcion\":\"humedad\",\"fija\":true,\"pin_pulso\":null},"
      "\"atomizador_b\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":26,\"instalada\":true,\"funcion\":\"humedad\",\"fija\":true,\"pin_pulso\":null},"
      "\"ventilador\":{\"conmutador\":\"rele\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":27,\"instalada\":true,\"funcion\":\"extraccion\",\"fija\":true},"
      "\"calentador\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":true,\"admite_pwm\":false,\"pwm\":false,\"pin\":33,\"instalada\":false,\"funcion\":\"calor\",\"fija\":true}},"
      "\"sensores\":{\"deposito\":{\"pin\":32},\"sustrato\":{\"pin\":4}},"
      "\"i2c\":{\"sda\":21,\"scl\":22},"
      "\"limites\":{\"salidas\":10,\"pwm\":4},"
      "\"funciones\":[\"humedad\",\"extraccion\",\"calor\",\"luz\",\"recirculacion\",\"rellenado\"]}",
      texto.c_str());
}

// --- Pines, salidas añadidas y NVS (fase 2) ---

const char* const C_JSON =
    "{\"salidas\":{\"atomizador_c\":{\"funcion\":\"humedad\",\"pin\":13,\"conmutador\":\"rele\","
    "\"activo_bajo\":true,\"pin_pulso\":18}}}";

void test_la_de_fabrica_vale_y_usa_los_pines_de_config_h() {
  Composicion f = composicion_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_composicion(f, errores));
  TEST_ASSERT_EQUAL(4, f.cuantas);
  const int pines[] = {25, 26, 27, 33};
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    TEST_ASSERT_EQUAL_STRING(IDS_SALIDAS_FIJAS[i], f.salidas[i].id.c_str());
    TEST_ASSERT_EQUAL(pines[i], f.salidas[i].pin);
    TEST_ASSERT_EQUAL(-1, f.salidas[i].pin_pulso);
    TEST_ASSERT_TRUE(f.salidas[i].funcion == FUNCIONES_FIJAS[i]);
  }
  TEST_ASSERT_EQUAL(32, f.pin_deposito);
  TEST_ASSERT_EQUAL(4, f.pin_sustrato);
  TEST_ASSERT_EQUAL(21, f.pin_sda);
  TEST_ASSERT_EQUAL(22, f.pin_scl);
  TEST_ASSERT_TRUE(f == Composicion());
  // Con atomizadores por pulso de fábrica, en 18 y 19.
  PinesFabrica pulso;
  pulso.pulso_atomizador_a = 18;
  pulso.pulso_atomizador_b = 19;
  Composicion p = composicion_de_fabrica(pulso);
  TEST_ASSERT_TRUE(validar_composicion(p, errores));
  TEST_ASSERT_EQUAL(18, p.salidas[0].pin_pulso);
}

// Una placa del 0.21.0 (sin pines en `compos`) conserva sus conmutadores y toma los pines de
// fábrica; una del 0.20.0 (sin `compos`) se deduce. En las dos no cambia ningún nivel.
void test_migracion_desde_la_composicion_del_0_21_0() {
  const char* v1 =
      "{\"v\":1,\"conmutadores\":{\"atomizador_a\":\"rele\",\"atomizador_b\":\"rele\","
      "\"ventilador\":\"mosfet\",\"calentador\":\"ssr\"}}";
  ComposicionArranque a = composicion_de_arranque(true, v1, 0, 100);
  TEST_ASSERT_FALSE(a.guardar);
  TEST_ASSERT_FALSE(a.invalida);
  TEST_ASSERT_TRUE(a.composicion.salidas[0].conmutador == Conmutador::Rele);
  TEST_ASSERT_TRUE(a.composicion.salidas[2].conmutador == Conmutador::Mosfet);
  TEST_ASSERT_TRUE(a.composicion.salidas[3].conmutador == Conmutador::Ssr);
  TEST_ASSERT_TRUE(a.composicion == composicion_con(a.composicion));
  // El ventilador sigue regulándose exactamente igual.
  TEST_ASSERT_TRUE(salida_con_pwm(a.composicion, 0, INDICE_VENTILADOR));
  TEST_ASSERT_FALSE(salida_con_pwm(a.composicion, SALIDA_VENTILADOR, INDICE_VENTILADOR));
  // Y escrita en la forma nueva se lee igual.
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(a.composicion), leida));
  TEST_ASSERT_TRUE(leida == a.composicion);
}

void test_nvs_ida_y_vuelta_con_pines_y_anadidas() {
  Composicion actual;
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"ventilador\":{\"pin\":14,\"conmutador\":\"mosfet\"},"
      "\"atomizador_c\":{\"funcion\":\"humedad\",\"pin\":13,\"conmutador\":\"rele\",\"activo_bajo\":true,"
      "\"pin_pulso\":18},"
      "\"ventilador_2\":{\"funcion\":\"extraccion\",\"pin\":16,\"conmutador\":\"mosfet\"},"
      "\"calentador_2\":{\"funcion\":\"calor\",\"pin\":17,\"instalada\":false}},"
      "\"sensores\":{\"deposito\":{\"pin\":23},\"sustrato\":{\"pin\":19}},"
      "\"i2c\":{\"sda\":4,\"scl\":32}}",
      actual, 0, c, bajo, errores));
  TEST_ASSERT_EQUAL(7, c.cuantas);
  TEST_ASSERT_EQUAL(14, c.salidas[INDICE_VENTILADOR].pin);
  TEST_ASSERT_EQUAL_STRING("atomizador_c", c.salidas[4].id.c_str());
  TEST_ASSERT_TRUE(c.salidas[4].activo_bajo);
  TEST_ASSERT_EQUAL(18, c.salidas[4].pin_pulso);
  TEST_ASSERT_TRUE(c.salidas[5].funcion == Funcion::Extraccion);
  TEST_ASSERT_FALSE(c.salidas[6].instalada);
  TEST_ASSERT_EQUAL(23, c.pin_deposito);
  TEST_ASSERT_EQUAL(4, c.pin_sda);
  // La polaridad de las añadidas no va a `sal_bajo`.
  TEST_ASSERT_EQUAL(0, bajo);
  TEST_ASSERT_TRUE(salida_activa_bajo(c, bajo, 4));
  TEST_ASSERT_TRUE(salida_con_pwm(c, bajo, INDICE_VENTILADOR));
  TEST_ASSERT_TRUE(salida_con_pwm(c, bajo, 5));
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(c), leida));
  TEST_ASSERT_TRUE(leida == c);
  ComposicionArranque a = composicion_de_arranque(true, serializar_composicion(c), 0, 100);
  TEST_ASSERT_FALSE(a.invalida);
  TEST_ASSERT_TRUE(a.composicion == c);
  // Cabe en una clave de la NVS (4000 bytes) también llena.
  TEST_ASSERT_TRUE(serializar_composicion(c).size() < 1500);
}

void test_quitar_una_anadida_y_las_de_siempre_no_se_quitan() {
  Composicion actual;
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(C_JSON, actual, 0, c, bajo, errores));
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"ventilador_2\":{\"funcion\":\"extraccion\",\"pin\":16}}}", c, 0, actual,
      bajo, errores));
  TEST_ASSERT_EQUAL(6, actual.cuantas);
  Composicion sin;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"atomizador_c\":null}}", actual, 0, sin, bajo, errores));
  TEST_ASSERT_EQUAL(5, sin.cuantas);
  TEST_ASSERT_EQUAL_STRING("ventilador_2", sin.salidas[4].id.c_str());
  Composicion nada = sin;
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"calentador\":null}}", sin, 0, nada, bajo, errores));
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"horno\":null}}", sin, 0, nada, bajo, errores));
  TEST_ASSERT_TRUE(nada == sin);
}

// Cada PUT malo da su error en su campo y no cambia nada.
void test_combinar_rechaza_pines_ids_funciones_y_limites() {
  Composicion actual;
  struct Caso {
    const char* json;
    const char* campo;
  } const casos[] = {
      // Pines repetidos, reservados, solo de entrada o que no existen.
      {"{\"salidas\":{\"ventilador\":{\"pin\":25}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":12}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":15}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":0}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":7}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":34}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":39}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":20}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":40}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":\"27\"}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin\":27.5}}}", "salidas.ventilador.pin"},
      {"{\"salidas\":{\"atomizador_a\":{\"pin_pulso\":26}}}", "salidas.atomizador_b.pin"},
      {"{\"salidas\":{\"ventilador\":{\"pin_pulso\":18}}}", "salidas.ventilador.pin_pulso"},
      {"{\"sensores\":{\"deposito\":{\"pin\":35}}}", "sensores.deposito.pin"},
      {"{\"sensores\":{\"sustrato\":{\"pin\":36}}}", "sensores.sustrato.pin"},
      {"{\"sensores\":{\"deposito\":{\"pin\":4}}}", "sensores.sustrato.pin"},
      {"{\"sensores\":{\"flotador\":{\"pin\":13}}}", "sensores.flotador"},
      {"{\"i2c\":{\"sda\":22}}", "i2c.scl"},
      {"{\"i2c\":{\"scl\":2}}", "i2c.scl"},
      {"{\"i2c\":{\"velocidad\":1}}", "i2c.velocidad"},
      // Salidas nuevas mal dichas.
      {"{\"salidas\":{\"atomizador_c\":{\"pin\":13}}}", "salidas.atomizador_c.funcion"},
      {"{\"salidas\":{\"atomizador_c\":{\"funcion\":\"humedad\"}}}", "salidas.atomizador_c.pin"},
      // Una sola bomba de rellenado, y el pulso solo en los atomizadores.
      {"{\"salidas\":{\"bomba\":{\"funcion\":\"rellenado\",\"pin\":13},"
       "\"bomba_2\":{\"funcion\":\"rellenado\",\"pin\":14}}}",
       "salidas.bomba_2.funcion"},
      {"{\"salidas\":{\"luz\":{\"funcion\":\"luz\",\"pin\":13,\"pin_pulso\":14}}}",
       "salidas.luz.pin_pulso"},
      {"{\"salidas\":{\"horno\":{\"funcion\":\"horno\",\"pin\":13}}}", "salidas.horno.funcion"},
      {"{\"salidas\":{\"Atomizador\":{\"funcion\":\"humedad\",\"pin\":13}}}", "salidas.Atomizador"},
      {"{\"salidas\":{\"a\":{\"funcion\":\"humedad\",\"pin\":13}}}", "salidas.a"},
      {"{\"salidas\":{\"x234567890123456z\":{\"funcion\":\"humedad\",\"pin\":13}}}",
       "salidas.x234567890123456z"},
      {"{\"salidas\":{\"sht45\":{\"funcion\":\"humedad\",\"pin\":13}}}", "salidas.sht45"},
      {"{\"salidas\":{\"co2_ppm\":{\"funcion\":\"humedad\",\"pin\":13}}}", "salidas.co2_ppm"},
      {"{\"salidas\":{\"calentador_2\":{\"funcion\":\"calor\",\"pin\":13,\"pin_pulso\":14}}}",
       "salidas.calentador_2.pin_pulso"},
      {"{\"salidas\":{\"atomizador_c\":{\"funcion\":\"humedad\",\"pin\":13,\"color\":1}}}",
       "salidas.atomizador_c.color"},
      // Lo que no se cambia en las de siempre.
      {"{\"salidas\":{\"ventilador\":{\"funcion\":\"calor\"}}}", "salidas.ventilador.funcion"},
      {"{\"salidas\":{\"calentador\":{\"instalada\":false}}}", "salidas.calentador.instalada"},
      {"{\"salidas\":{\"atomizador_a\":{\"instalada\":false}}}", "salidas.atomizador_a.instalada"},
      {"{\"sensores\":[]}", "sensores"},
  };
  for (const Caso& caso : casos) {
    Composicion nueva = actual;
    uint8_t bajo = 7;
    std::vector<DetalleError> errores;
    TEST_ASSERT_FALSE_MESSAGE(combinar(caso.json, actual, 0, nueva, bajo, errores), caso.json);
    TEST_ASSERT_TRUE_MESSAGE(nueva == actual, caso.json);
    TEST_ASSERT_EQUAL_MESSAGE(7, bajo, caso.json);
    bool visto = false;
    for (const DetalleError& e : errores) visto = visto || e.campo == caso.campo;
    TEST_ASSERT_TRUE_MESSAGE(visto, caso.json);
  }
}

void test_la_funcion_de_una_anadida_no_cambia() {
  Composicion actual;
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(C_JSON, actual, 0, c, bajo, errores));
  Composicion otra = c;
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"atomizador_c\":{\"funcion\":\"calor\"}}}", c, 0, otra,
                             bajo, errores));
  // Repetir la que tiene sí vale.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"atomizador_c\":{\"funcion\":\"humedad\",\"pin\":14}}}",
                            c, 0, otra, bajo, errores));
  TEST_ASSERT_EQUAL(14, otra.salidas[4].pin);
}

void test_como_mucho_diez_salidas_y_cuatro_con_pwm() {
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  // Seis añadidas: llega a diez.
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"s1\":{\"funcion\":\"humedad\",\"pin\":13},\"s2\":{\"funcion\":\"humedad\",\"pin\":14},"
      "\"s3\":{\"funcion\":\"calor\",\"pin\":16},\"s4\":{\"funcion\":\"calor\",\"pin\":17},"
      "\"s5\":{\"funcion\":\"extraccion\",\"pin\":18},\"s6\":{\"funcion\":\"extraccion\",\"pin\":19}}}",
      Composicion(), 0, c, bajo, errores));
  TEST_ASSERT_EQUAL(MAX_SALIDAS, c.cuantas);
  Composicion once = c;
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"s7\":{\"funcion\":\"humedad\",\"pin\":23}}}", c, 0,
                             once, bajo, errores));
  TEST_ASSERT_EQUAL_STRING("salidas.s7", errores[0].campo.c_str());
  // Cuatro de extracción con MOSFET a nivel alto, sí; cinco, no.
  Composicion pwm;
  errores.clear();
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"ventilador\":{\"conmutador\":\"mosfet\"},"
      "\"v2\":{\"funcion\":\"extraccion\",\"pin\":13,\"conmutador\":\"mosfet\"},"
      "\"v3\":{\"funcion\":\"extraccion\",\"pin\":14,\"conmutador\":\"mosfet\"},"
      "\"v4\":{\"funcion\":\"extraccion\",\"pin\":16,\"conmutador\":\"mosfet\"}}}",
      Composicion(), 0, pwm, bajo, errores));
  Composicion cinco = pwm;
  TEST_ASSERT_FALSE(combinar(
      "{\"salidas\":{\"v5\":{\"funcion\":\"extraccion\",\"pin\":17,\"conmutador\":\"mosfet\"}}}",
      pwm, 0, cinco, bajo, errores));
  // Un quinto con relé no se regula: cabe.
  errores.clear();
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"v5\":{\"funcion\":\"extraccion\",\"pin\":17,\"conmutador\":\"rele\"}}}",
      pwm, 0, cinco, bajo, errores));
  // Un MOSFET activo a nivel bajo tampoco.
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"v6\":{\"funcion\":\"extraccion\",\"pin\":18,\"conmutador\":\"mosfet\",\"activo_bajo\":true}}}",
      cinco, 0, once, bajo, errores));
}

void test_ids_validos_de_salida() {
  TEST_ASSERT_TRUE(id_salida_valido("atomizador_c"));
  TEST_ASSERT_TRUE(id_salida_valido("v2"));
  TEST_ASSERT_TRUE(id_salida_valido("abcdefghijklmnop"));
  TEST_ASSERT_FALSE(id_salida_valido("abcdefghijklmnopq"));
  TEST_ASSERT_FALSE(id_salida_valido("v"));
  TEST_ASSERT_FALSE(id_salida_valido("2v"));
  TEST_ASSERT_FALSE(id_salida_valido("_v"));
  TEST_ASSERT_FALSE(id_salida_valido("vé"));
  TEST_ASSERT_FALSE(id_salida_valido("v-2"));
  TEST_ASSERT_FALSE(id_salida_valido("ventilador"));
  TEST_ASSERT_FALSE(id_salida_valido("deposito"));
  TEST_ASSERT_FALSE(id_salida_valido("uptime_s"));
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
  RUN_TEST(test_la_de_fabrica_vale_y_usa_los_pines_de_config_h);
  RUN_TEST(test_migracion_desde_la_composicion_del_0_21_0);
  RUN_TEST(test_nvs_ida_y_vuelta_con_pines_y_anadidas);
  RUN_TEST(test_quitar_una_anadida_y_las_de_siempre_no_se_quitan);
  RUN_TEST(test_combinar_rechaza_pines_ids_funciones_y_limites);
  RUN_TEST(test_la_funcion_de_una_anadida_no_cambia);
  RUN_TEST(test_como_mucho_diez_salidas_y_cuatro_con_pwm);
  RUN_TEST(test_ids_validos_de_salida);
  return UNITY_END();
}
