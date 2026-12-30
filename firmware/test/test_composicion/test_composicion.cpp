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
  c.salidas[INDICE_CALENTADOR].instalada = false;
  SalidaComposicion salidas[MAX_SALIDAS] = {{false}, {false}, {false}, {false}};
  JsonDocument documento;
  composicion_a_json(c, SALIDA_CALENTADOR, salidas, documento.to<JsonObject>());
  std::string texto;
  serializeJson(documento, texto);
  TEST_ASSERT_EQUAL_STRING(
      "{\"salidas\":{"
      "\"atomizador_a\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":25,\"instalada\":true,\"funcion\":\"humedad\",\"fija\":true,\"pin_pulso\":null},"
      "\"atomizador_b\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":26,\"instalada\":true,\"funcion\":\"humedad\",\"fija\":true,\"pin_pulso\":null},"
      "\"ventilador\":{\"conmutador\":\"rele\",\"activo_bajo\":false,\"admite_pwm\":false,\"pwm\":false,\"pin\":27,\"instalada\":true,\"funcion\":\"extraccion\",\"fija\":true,\"pide_pwm\":true},"
      "\"calentador\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":true,\"admite_pwm\":false,\"pwm\":false,\"pin\":33,\"instalada\":false,\"funcion\":\"calor\",\"fija\":true}},"
      "\"sensores\":{\"deposito\":{\"pin\":32},\"sustrato\":{\"pin\":4},\"sht45\":{\"modelo\":\"sht45\"},\"scd40\":{\"instalado\":true},\"clima_2\":{\"instalado\":false,\"modelo\":\"sht31\",\"sitio\":\"caja\"},"
      "\"suelo_1\":{\"pin\":null},\"suelo_2\":{\"pin\":null},\"bandeja\":{\"pin\":null}},"
      "\"i2c\":{\"sda\":21,\"scl\":22},"
      "\"limites\":{\"salidas\":10,\"pwm\":4},"
      "\"funciones\":[\"humedad\",\"extraccion\",\"calor\",\"luz\",\"recirculacion\",\"rellenado\",\"riego\",\"secado\",\"frio\",\"co2\"]}",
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

void test_las_sondas_de_humedad_del_suelo() {
  Composicion actual;
  // Sin ellas, lo guardado es lo mismo que en un firmware anterior.
  TEST_ASSERT_TRUE(serializar_composicion(actual).find("suelo") == std::string::npos);
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"sensores\":{\"suelo_1\":{\"pin\":34},\"suelo_2\":{\"pin\":39}}}",
                            actual, 0, c, bajo, errores));
  TEST_ASSERT_EQUAL(34, c.pin_suelo[0]);
  TEST_ASSERT_EQUAL(39, c.pin_suelo[1]);
  TEST_ASSERT_TRUE(c != actual);
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(c), leida));
  TEST_ASSERT_TRUE(leida == c);
  // Con null se quita, y la otra sigue.
  TEST_ASSERT_TRUE(combinar("{\"sensores\":{\"suelo_1\":{\"pin\":null}}}", c, 0, leida, bajo, errores));
  TEST_ASSERT_EQUAL(-1, leida.pin_suelo[0]);
  TEST_ASSERT_EQUAL(39, leida.pin_suelo[1]);
  // El 33 vale si el calentador no está: su pin guardado se aparta a otro.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"calentador\":{\"instalada\":false}},"
                            "\"sensores\":{\"suelo_1\":{\"pin\":33}}}",
                            actual, 0, c, bajo, errores));
  TEST_ASSERT_EQUAL(33, c.pin_suelo[0]);
  TEST_ASSERT_TRUE(c.salidas[INDICE_CALENTADOR].pin != 33);
}

void test_el_riego_y_el_flotador_de_la_bandeja() {
  Composicion actual;
  TEST_ASSERT_TRUE(serializar_composicion(actual).find("bandeja") == std::string::npos);
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"bomba_riego\":{\"funcion\":\"riego\",\"pin\":13}},"
                            "\"sensores\":{\"bandeja\":{\"pin\":14}}}",
                            actual, 0, c, bajo, errores));
  TEST_ASSERT_TRUE(c.salidas[4].funcion == Funcion::Riego);
  TEST_ASSERT_EQUAL(14, c.pin_bandeja);
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(c), leida));
  TEST_ASSERT_TRUE(leida == c);
  TEST_ASSERT_TRUE(combinar("{\"sensores\":{\"bandeja\":{\"pin\":null}}}", c, 0, leida, bajo, errores));
  TEST_ASSERT_EQUAL(-1, leida.pin_bandeja);
  // Necesita la resistencia a positivo (el 34 no la tiene) y un pin para él solo.
  TEST_ASSERT_FALSE(combinar("{\"sensores\":{\"bandeja\":{\"pin\":34}}}", c, 0, leida, bajo, errores));
  TEST_ASSERT_FALSE(combinar("{\"sensores\":{\"bandeja\":{\"pin\":13}}}", c, 0, leida, bajo, errores));
}

void test_el_deshumidificador_y_la_vuelta_a_un_firmware_anterior() {
  Composicion actual;
  TEST_ASSERT_TRUE(serializar_composicion(actual).find("extras_nuevas") == std::string::npos);
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  // Entre dos añadidas de siempre: conserva su sitio, del que depende el historial.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"luz\":{\"funcion\":\"luz\",\"pin\":13},"
                            "\"secador\":{\"funcion\":\"secado\",\"pin\":14,\"conmutador\":\"rele\","
                            "\"activo_bajo\":true},"
                            "\"bomba\":{\"funcion\":\"riego\",\"pin\":16}}}",
                            actual, 0, c, bajo, errores));
  TEST_ASSERT_TRUE(c.salidas[5].funcion == Funcion::Secado);
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(c), leida));
  TEST_ASSERT_TRUE(leida == c);
  // Lo que ve un firmware anterior: `extras` no trae ninguna función que no conozca.
  JsonDocument documento;
  deserializeJson(documento, serializar_composicion(c));
  TEST_ASSERT_EQUAL(2, documento["extras"].size());
  for (JsonObjectConst extra : documento["extras"].as<JsonArrayConst>()) {
    TEST_ASSERT_TRUE(extra["funcion"] != "secado");
  }
  documento.remove("extras_nuevas");
  std::string anterior;
  serializeJson(documento, anterior);
  TEST_ASSERT_TRUE(composicion_desde_texto(anterior, leida));
  TEST_ASSERT_EQUAL(6, leida.cuantas);
  TEST_ASSERT_EQUAL_STRING("bomba", leida.salidas[5].id.c_str());
  // Y este firmware, con una función aún más nueva, pierde solo esa salida.
  deserializeJson(documento, serializar_composicion(c));
  documento["extras_nuevas"][0]["funcion"] = "pulverizado";
  std::string posterior;
  serializeJson(documento, posterior);
  TEST_ASSERT_TRUE(composicion_desde_texto(posterior, leida));
  TEST_ASSERT_EQUAL(6, leida.cuantas);
  // Uno solo, y todo o nada.
  Composicion otra;
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"secador_2\":{\"funcion\":\"secado\",\"pin\":17}}}", c, 0,
                             otra, bajo, errores));
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"secador\":{\"pide_pwm\":true}}}", c, 0, otra, bajo, errores));
}

void test_la_valvula_de_co2_necesita_extraccion() {
  Composicion actual;
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"valvula\":{\"funcion\":\"co2\",\"pin\":13,\"conmutador\":\"mosfet\"}}}",
                            actual, 0, c, bajo, errores));
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(c), leida));
  TEST_ASSERT_TRUE(leida == c);
  // Un firmware anterior no la ve en `extras`, y no invalida lo demás.
  JsonDocument documento;
  deserializeJson(documento, serializar_composicion(c));
  TEST_ASSERT_EQUAL(0, documento["extras"].size());
  TEST_ASSERT_TRUE(documento["extras_nuevas"][0]["funcion"] == "co2");
  // Una sola, sin PWM, y nunca sin extracción: ni al ponerla ni al quitar después el ventilador.
  for (const char* malo : {"{\"salidas\":{\"valvula_2\":{\"funcion\":\"co2\",\"pin\":17}}}",
                           "{\"salidas\":{\"valvula\":{\"pide_pwm\":true}}}",
                           "{\"salidas\":{\"ventilador\":{\"instalada\":false}}}"}) {
    errores.clear();
    TEST_ASSERT_FALSE_MESSAGE(combinar(malo, c, 0, leida, bajo, errores), malo);
    TEST_ASSERT_EQUAL_MESSAGE(1, errores.size(), malo);
  }
  // Con otro ventilador de extracción, o sin montar la válvula, sí.
  for (const char* bueno : {"{\"salidas\":{\"ventilador\":{\"instalada\":false},"
                            "\"extractor\":{\"funcion\":\"extraccion\",\"pin\":17}}}",
                            "{\"salidas\":{\"ventilador\":{\"instalada\":false},"
                            "\"valvula\":{\"instalada\":false}}}"}) {
    errores.clear();
    TEST_ASSERT_TRUE_MESSAGE(combinar(bueno, c, 0, leida, bajo, errores), bueno);
  }
}

void test_el_aparato_de_frio_y_la_vuelta_a_un_firmware_anterior() {
  Composicion actual;
  Composicion c;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"nevera\":{\"funcion\":\"frio\",\"pin\":13,\"conmutador\":\"rele\"},"
                            "\"secador\":{\"funcion\":\"secado\",\"pin\":14},"
                            "\"luz\":{\"funcion\":\"luz\",\"pin\":16}}}",
                            actual, 0, c, bajo, errores));
  // Sin decirlo es un compresor: lo que no estropea ningún aparato.
  TEST_ASSERT_TRUE(c.salidas[4].funcion == Funcion::Frio);
  TEST_ASSERT_TRUE(c.salidas[4].compresor);
  Composicion otro;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"nevera\":{\"aparato\":\"otro\"}}}", c, 0, otro, bajo, errores));
  TEST_ASSERT_FALSE(otro.salidas[4].compresor);
  TEST_ASSERT_TRUE(otro != c);
  Composicion leida;
  for (const Composicion* una : {&c, &otro}) {
    TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(*una), leida));
    TEST_ASSERT_TRUE(leida == *una);
  }
  // Lo que ve un firmware anterior al 0.39.0: `extras` sin funciones que no conozca.
  JsonDocument documento;
  deserializeJson(documento, serializar_composicion(otro));
  TEST_ASSERT_EQUAL(1, documento["extras"].size());
  TEST_ASSERT_TRUE(documento["extras"][0]["funcion"] == "luz");
  TEST_ASSERT_TRUE(documento["extras_nuevas"][0]["aparato"] == "otro");
  // Un aparato que no se entiende se trata como un compresor.
  documento["extras_nuevas"][0]["aparato"] = "absorcion";
  std::string raro;
  serializeJson(documento, raro);
  TEST_ASSERT_TRUE(composicion_desde_texto(raro, leida));
  TEST_ASSERT_TRUE(leida.salidas[4].compresor);
  // Uno solo, todo o nada, y `aparato` solo en él y con uno de sus dos valores.
  for (const char* malo : {"{\"salidas\":{\"nevera_2\":{\"funcion\":\"frio\",\"pin\":17}}}",
                           "{\"salidas\":{\"nevera\":{\"pide_pwm\":true}}}",
                           "{\"salidas\":{\"nevera\":{\"aparato\":\"peltier\"}}}",
                           "{\"salidas\":{\"nevera\":{\"aparato\":true}}}",
                           "{\"salidas\":{\"luz\":{\"aparato\":\"otro\"}}}",
                           "{\"salidas\":{\"luz\":{\"aparato\":\"compresor\"}}}"}) {
    errores.clear();
    TEST_ASSERT_FALSE_MESSAGE(combinar(malo, c, 0, leida, bajo, errores), malo);
    TEST_ASSERT_EQUAL_MESSAGE(1, errores.size(), malo);
  }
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
      // Las sondas de humedad del suelo, solo en el ADC1 y sin compartir pin.
      {"{\"sensores\":{\"suelo_1\":{\"pin\":13}}}", "sensores.suelo_1.pin"},
      {"{\"sensores\":{\"suelo_1\":{\"pin\":33}}}", "sensores.suelo_1.pin"},
      {"{\"sensores\":{\"suelo_1\":{\"pin\":34},\"suelo_2\":{\"pin\":34}}}", "sensores.suelo_2.pin"},
      {"{\"sensores\":{\"suelo_1\":{\"pin\":34,\"seco_mv\":1}}}", "sensores.suelo_1.seco_mv"},
      {"{\"sensores\":{\"suelo_3\":{\"pin\":34}}}", "sensores.suelo_3"},
      {"{\"salidas\":{\"suelo_1\":{\"funcion\":\"luz\",\"pin\":13}}}", "salidas.suelo_1"},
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
      {"{\"salidas\":{\"atomizador_a\":{\"instalada\":1}}}", "salidas.atomizador_a.instalada"},
      {"{\"sensores\":{\"scd40\":{\"instalado\":\"no\"}}}", "sensores.scd40.instalado"},
      {"{\"sensores\":{\"scd40\":{\"pin\":13}}}", "sensores.scd40.pin"},
      {"{\"sensores\":{\"sht45\":{\"instalado\":false}}}", "sensores.sht45.instalado"},
      {"{\"sensores\":{\"sht45\":{\"modelo\":\"dht22\"}}}", "sensores.sht45.modelo"},
      {"{\"sensores\":{\"sht45\":{\"modelo\":null}}}", "sensores.sht45.modelo"},
      {"{\"sensores\":{\"sht45\":null}}", "sensores.sht45"},
      // El segundo sensor de clima: un modelo que valga, un sitio conocido y nada más.
      {"{\"sensores\":{\"clima_2\":{\"instalado\":true,\"modelo\":\"sht45\"}}}",
       "sensores.clima_2.modelo"},
      {"{\"sensores\":{\"clima_2\":{\"modelo\":\"dht22\"}}}", "sensores.clima_2.modelo"},
      {"{\"sensores\":{\"clima_2\":{\"sitio\":\"nevera\"}}}", "sensores.clima_2.sitio"},
      {"{\"sensores\":{\"clima_2\":{\"instalado\":1}}}", "sensores.clima_2.instalado"},
      {"{\"sensores\":{\"clima_2\":{\"pin\":13}}}", "sensores.clima_2.pin"},
      {"{\"sensores\":{\"clima_2\":null}}", "sensores.clima_2"},
      {"{\"salidas\":{\"clima_2\":{\"funcion\":\"humedad\",\"pin\":13}}}", "salidas.clima_2"},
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

// --- Piezas que la caja no lleva (0.31.0) ---

void test_una_de_siempre_no_instalada_deja_libre_su_pin() {
  Composicion nueva;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"atomizador_a\":{\"instalada\":false},\"atomizador_b\":{\"instalada\":false},"
      "\"ventilador\":{\"instalada\":false},\"calentador\":{\"instalada\":false}},"
      "\"sensores\":{\"scd40\":{\"instalado\":false}}}",
      Composicion(), 0, nueva, bajo, errores));
  for (int i = 0; i < SALIDAS_FIJAS; i++) TEST_ASSERT_FALSE(nueva.salidas[i].instalada);
  TEST_ASSERT_FALSE(nueva.scd40_instalado);
  // Solo quedan el flotador, la sonda y el bus I2C: el SHT45 es obligatorio.
  std::vector<UsoPin> usos = usos_pin(nueva);
  TEST_ASSERT_EQUAL(4, usos.size());
  std::vector<int> libres = pines_libres(usos);
  TEST_ASSERT_EQUAL(11, libres.size());
  for (int pin : {25, 26, 27, 33}) {
    bool libre = false;
    for (int l : libres) libre = libre || l == pin;
    TEST_ASSERT_TRUE(libre);
  }
  // Nadie ha tomado sus pines: se quedan guardados para volver a instalarlas.
  TEST_ASSERT_EQUAL(25, nueva.salidas[0].pin);
  TEST_ASSERT_EQUAL(33, nueva.salidas[INDICE_CALENTADOR].pin);
  // Y ninguna se regula, aunque su conmutador lo admita.
  nueva.salidas[INDICE_VENTILADOR].conmutador = Conmutador::Mosfet;
  TEST_ASSERT_FALSE(salida_con_pwm(nueva, 0, INDICE_VENTILADOR));
}

void test_otra_salida_toma_el_pin_y_el_guardado_se_aparta() {
  Composicion sin_niebla;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"atomizador_a\":{\"instalada\":false,\"pin_pulso\":13},"
      "\"luz\":{\"funcion\":\"luz\",\"pin\":25}}}",
      Composicion(), 0, sin_niebla, bajo, errores));
  TEST_ASSERT_EQUAL(25, sin_niebla.salidas[4].pin);
  // El guardado del atomizador pasa al primer GPIO libre y pierde el pulso: un firmware
  // anterior, que lo da por instalado, leería una composición válida y movería un pin sin
  // nada conectado.
  TEST_ASSERT_EQUAL(13, sin_niebla.salidas[0].pin);
  TEST_ASSERT_EQUAL(-1, sin_niebla.salidas[0].pin_pulso);
  Composicion como_antes = sin_niebla;
  como_antes.salidas[0].instalada = true;
  errores.clear();
  TEST_ASSERT_TRUE(validar_composicion(como_antes, errores));
  // Volver a instalarlo lo deja en ese pin.
  Composicion otra_vez;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"atomizador_a\":{\"instalada\":true}}}", sin_niebla,
                            0, otra_vez, bajo, errores));
  TEST_ASSERT_TRUE(otra_vez.salidas[0].instalada);
  TEST_ASSERT_EQUAL(13, otra_vez.salidas[0].pin);
  // O en el que se pida, si está libre; el de la luz, no.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"atomizador_a\":{\"instalada\":true,\"pin\":14}}}",
                            sin_niebla, 0, otra_vez, bajo, errores));
  TEST_ASSERT_EQUAL(14, otra_vez.salidas[0].pin);
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"atomizador_a\":{\"instalada\":true,\"pin\":25}}}",
                             sin_niebla, 0, otra_vez, bajo, errores));
  TEST_ASSERT_EQUAL_STRING("salidas.luz.pin", errores.back().campo.c_str());
}

void test_dos_ausentes_no_comparten_el_pin_guardado() {
  Composicion nueva;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"atomizador_a\":{\"instalada\":false},\"atomizador_b\":{\"instalada\":false},"
      "\"l1\":{\"funcion\":\"luz\",\"pin\":25},\"l2\":{\"funcion\":\"luz\",\"pin\":26}}}",
      Composicion(), 0, nueva, bajo, errores));
  TEST_ASSERT_EQUAL(13, nueva.salidas[0].pin);
  TEST_ASSERT_EQUAL(14, nueva.salidas[1].pin);
}

void test_nvs_de_lo_ausente_ida_y_vuelta_y_hacia_atras() {
  // Con todo instalado se escribe como antes del 0.31.0: sin `ausentes`.
  TEST_ASSERT_TRUE(serializar_composicion(Composicion()).find("ausentes") == std::string::npos);
  Composicion c;
  c.salidas[0].instalada = false;
  c.salidas[INDICE_VENTILADOR].instalada = false;
  c.scd40_instalado = false;
  std::string texto = serializar_composicion(c);
  TEST_ASSERT_TRUE(texto.find("\"ausentes\":[\"atomizador_a\",\"ventilador\",\"scd40\"]") !=
                   std::string::npos);
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(texto, leida));
  TEST_ASSERT_TRUE(leida == c);
  // El calentador no va en la composición: lo dicen los ajustes.
  c.salidas[INDICE_CALENTADOR].instalada = false;
  TEST_ASSERT_TRUE(serializar_composicion(c) == texto);
  TEST_ASSERT_TRUE(composicion_desde_texto(texto, leida, PinesFabrica(), false));
  TEST_ASSERT_TRUE(leida == c);
  ComposicionArranque arranque = composicion_de_arranque(true, texto, 0, 100, PinesFabrica(), false);
  TEST_ASSERT_FALSE(arranque.invalida);
  TEST_ASSERT_TRUE(arranque.composicion == c);
  // Una guardada por un firmware anterior: todo instalado.
  TEST_ASSERT_TRUE(composicion_desde_texto(
      "{\"v\":2,\"conmutadores\":{\"ventilador\":\"rele\"}}", leida));
  for (int i = 0; i < SALIDAS_FIJAS; i++) TEST_ASSERT_TRUE(leida.salidas[i].instalada);
  TEST_ASSERT_TRUE(leida.scd40_instalado);
  // Algo ausente que este firmware no conoce (uno posterior) se ignora; lo mal formado, no.
  TEST_ASSERT_TRUE(composicion_desde_texto(
      "{\"conmutadores\":{},\"ausentes\":[\"bh1750\",\"scd40\"]}", leida));
  TEST_ASSERT_FALSE(leida.scd40_instalado);
  TEST_ASSERT_FALSE(composicion_desde_texto("{\"conmutadores\":{},\"ausentes\":\"scd40\"}", leida));
  TEST_ASSERT_FALSE(composicion_desde_texto("{\"conmutadores\":{},\"ausentes\":[1]}", leida));
}

void test_el_calentador_que_vuelve_con_su_pin_ocupado_invalida_la_composicion() {
  // Sin calentador y con su pin dado a una luz (como quedaría sin ningún GPIO libre donde
  // apartar el guardado).
  Composicion c;
  c.salidas[INDICE_CALENTADOR].instalada = false;
  c.cuantas = 5;
  c.salidas[4].id = "luz";
  c.salidas[4].funcion = Funcion::Luz;
  c.salidas[4].pin = 33;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_composicion(c, errores));
  std::string texto = serializar_composicion(c);
  TEST_ASSERT_FALSE(composicion_de_arranque(true, texto, 0, 100, PinesFabrica(), false).invalida);
  // Un firmware anterior activó `calentador_instalado`: dos salidas en el GPIO 33 no arrancan.
  ComposicionArranque arranque = composicion_de_arranque(true, texto, 0, 100, PinesFabrica(), true);
  TEST_ASSERT_TRUE(arranque.invalida);
  TEST_ASSERT_EQUAL(SALIDAS_FIJAS, arranque.composicion.cuantas);
}

void test_modelo_del_sensor_de_clima() {
  const Composicion fabrica;
  TEST_ASSERT_TRUE(ModeloClima::Sht45 == fabrica.modelo_clima);
  // Con el de siempre, la NVS se escribe igual que antes.
  TEST_ASSERT_TRUE(serializar_composicion(fabrica).find("clima") == std::string::npos);

  JsonDocument cambio;
  deserializeJson(cambio, "{\"sensores\":{\"sht45\":{\"modelo\":\"bme280\"}}}");
  Composicion nueva;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(
      combinar_composicion(fabrica, 0, cambio.as<JsonObjectConst>(), nueva, bajo, errores));
  TEST_ASSERT_TRUE(ModeloClima::Bme280 == nueva.modelo_clima);
  // Es una composición distinta: guardarla reinicia la placa.
  TEST_ASSERT_TRUE(nueva != fabrica);

  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(nueva), leida));
  TEST_ASSERT_TRUE(ModeloClima::Bme280 == leida.modelo_clima);
  // Un modelo que este firmware no conoce no se toma por otro.
  TEST_ASSERT_FALSE(composicion_desde_texto(
      "{\"conmutadores\":{},\"sensores\":{\"clima\":\"dht22\"}}", leida));
}

void test_segundo_sensor_de_clima() {
  const Composicion fabrica;
  TEST_ASSERT_FALSE(fabrica.clima_2.instalado);
  // Sin él, la NVS se escribe igual que antes.
  TEST_ASSERT_TRUE(serializar_composicion(fabrica).find("clima") == std::string::npos);

  Composicion nueva;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"sensores\":{\"clima_2\":{\"instalado\":true,\"modelo\":\"bme280\",\"sitio\":\"exterior\"}}}",
      fabrica, 0, nueva, bajo, errores));
  TEST_ASSERT_TRUE(nueva.clima_2.instalado);
  TEST_ASSERT_TRUE(ModeloClima::Bme280 == nueva.clima_2.modelo);
  TEST_ASSERT_TRUE(SitioClima::Exterior == nueva.clima_2.sitio);
  // Es otra composición (guardarla reinicia la placa) y no toca nada más.
  TEST_ASSERT_TRUE(nueva != fabrica);
  TEST_ASSERT_TRUE(ModeloClima::Sht45 == nueva.modelo_clima);
  TEST_ASSERT_EQUAL(fabrica.cuantas, nueva.cuantas);

  // Va a la NVS dentro de `sensores` y vuelve.
  const std::string texto = serializar_composicion(nueva);
  TEST_ASSERT_NOT_NULL(
      strstr(texto.c_str(), "\"clima_2\":{\"modelo\":\"bme280\",\"sitio\":\"exterior\"}"));
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(texto, leida));
  TEST_ASSERT_TRUE(leida == nueva);

  // El PUT es parcial: cambiar solo el sitio conserva lo demás, y se puede quitar.
  Composicion otra;
  TEST_ASSERT_TRUE(
      combinar("{\"sensores\":{\"clima_2\":{\"sitio\":\"caja\"}}}", nueva, 0, otra, bajo, errores));
  TEST_ASSERT_TRUE(otra.clima_2.instalado);
  TEST_ASSERT_TRUE(ModeloClima::Bme280 == otra.clima_2.modelo);
  TEST_ASSERT_TRUE(SitioClima::Caja == otra.clima_2.sitio);
  TEST_ASSERT_TRUE(combinar("{\"sensores\":{\"clima_2\":{\"instalado\":false}}}", nueva, 0, otra,
                            bajo, errores));
  TEST_ASSERT_FALSE(otra.clima_2.instalado);
  TEST_ASSERT_TRUE(serializar_composicion(otra).find("clima_2") == std::string::npos);
  TEST_ASSERT_TRUE(errores.empty());

  // GET /api/composicion lo cuenta siempre.
  JsonDocument d;
  const SalidaComposicion salidas[MAX_SALIDAS] = {};
  composicion_a_json(nueva, 0, salidas, d.to<JsonObject>());
  TEST_ASSERT_EQUAL_STRING("{\"instalado\":true,\"modelo\":\"bme280\",\"sitio\":\"exterior\"}",
                           d["sensores"]["clima_2"].as<std::string>().c_str());
}

// Dos sensores en la misma dirección contestarían a la vez: no valdría la lectura de ninguno,
// tampoco la del que regula.
void test_el_segundo_sensor_no_comparte_direccion_con_el_principal() {
  struct Caso {
    const char* principal;
    const char* segundo;
    bool vale;
  } const casos[] = {
      {"sht45", "sht31", true},  {"sht45", "bme280", true},  {"sht31", "bme280", true},
      {"bme280", "sht31", true}, {"sht31", "sht31", false}, {"bme280", "bme280", false},
  };
  for (const Caso& caso : casos) {
    const std::string nombre = std::string(caso.principal) + " + " + caso.segundo;
    const std::string json = std::string("{\"sensores\":{\"sht45\":{\"modelo\":\"") + caso.principal +
                             "\"},\"clima_2\":{\"instalado\":true,\"modelo\":\"" + caso.segundo +
                             "\"}}}";
    const Composicion actual;
    Composicion nueva = actual;
    uint8_t bajo = 0;
    std::vector<DetalleError> errores;
    TEST_ASSERT_EQUAL_MESSAGE(caso.vale, combinar(json.c_str(), actual, 0, nueva, bajo, errores),
                              nombre.c_str());
    if (caso.vale) continue;
    TEST_ASSERT_TRUE_MESSAGE(nueva == actual, nombre.c_str());
    TEST_ASSERT_EQUAL_MESSAGE(1, errores.size(), nombre.c_str());
    TEST_ASSERT_EQUAL_STRING("sensores.clima_2.modelo", errores[0].campo.c_str());
    TEST_ASSERT_NOT_NULL(strstr(errores[0].motivo.c_str(), "compartiría dirección I2C"));
  }

  // Tampoco cambiando después el principal a un modelo que choque con el segundo ya declarado.
  Composicion con_segundo;
  con_segundo.clima_2.instalado = true;
  con_segundo.clima_2.modelo = ModeloClima::Sht31;
  Composicion nueva;
  uint8_t bajo = 0;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(combinar("{\"sensores\":{\"sht45\":{\"modelo\":\"sht31\"}}}", con_segundo, 0,
                             nueva, bajo, errores));
  TEST_ASSERT_EQUAL_STRING("sensores.clima_2.modelo", errores[0].campo.c_str());
  // Sin instalar no se mira: el modelo guardado de un segundo que no está no estorba.
  con_segundo.clima_2.instalado = false;
  errores.clear();
  TEST_ASSERT_TRUE(combinar("{\"sensores\":{\"sht45\":{\"modelo\":\"sht31\"}}}", con_segundo, 0,
                            nueva, bajo, errores));
  // Y validar_composicion() lo dice igual de una composición hecha a mano.
  Composicion mala;
  mala.modelo_clima = ModeloClima::Bme280;
  mala.clima_2.instalado = true;
  mala.clima_2.modelo = ModeloClima::Bme280;
  errores.clear();
  TEST_ASSERT_FALSE(validar_composicion(mala, errores));
  mala.modelo_clima = ModeloClima::Sht45;
  mala.clima_2.modelo = ModeloClima::Sht45;
  errores.clear();
  TEST_ASSERT_FALSE(validar_composicion(mala, errores));
  TEST_ASSERT_EQUAL_STRING("debe ser sht31 o bme280", errores[0].motivo.c_str());
}

// Una NVS con un segundo sensor que este firmware no entiende no invalida la composición: de él
// no depende nada, y las salidas añadidas siguen en su sitio.
void test_un_segundo_sensor_que_no_se_entiende_se_da_por_no_instalado() {
  for (const char* segundo :
       {"{\"modelo\":\"sht85\",\"sitio\":\"caja\"}", "{\"modelo\":\"sht31\",\"sitio\":\"nevera\"}",
        "{\"modelo\":\"sht45\",\"sitio\":\"caja\"}", "{\"modelo\":\"sht31\"}", "\"sht31\"", "7"}) {
    const std::string texto =
        std::string("{\"conmutadores\":{},\"extras\":[{\"id\":\"luz\",\"funcion\":\"luz\","
                    "\"conmutador\":\"rele\",\"activo_bajo\":false,\"pin\":13,\"pulso\":-1,"
                    "\"instalada\":true}],\"sensores\":{\"clima_2\":") +
        segundo + "}}";
    Composicion leida;
    TEST_ASSERT_TRUE_MESSAGE(composicion_desde_texto(texto, leida), segundo);
    TEST_ASSERT_FALSE_MESSAGE(leida.clima_2.instalado, segundo);
    TEST_ASSERT_EQUAL_MESSAGE(SALIDAS_FIJAS + 1, leida.cuantas, segundo);
  }
  // Ni uno que comparta dirección con el principal guardado.
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(
      "{\"conmutadores\":{},\"sensores\":{\"clima\":\"sht31\","
      "\"clima_2\":{\"modelo\":\"sht31\",\"sitio\":\"caja\"}}}",
      leida));
  TEST_ASSERT_TRUE(ModeloClima::Sht31 == leida.modelo_clima);
  TEST_ASSERT_FALSE(leida.clima_2.instalado);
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
  RUN_TEST(test_las_sondas_de_humedad_del_suelo);
  RUN_TEST(test_el_riego_y_el_flotador_de_la_bandeja);
  RUN_TEST(test_el_deshumidificador_y_la_vuelta_a_un_firmware_anterior);
  RUN_TEST(test_el_aparato_de_frio_y_la_vuelta_a_un_firmware_anterior);
  RUN_TEST(test_la_valvula_de_co2_necesita_extraccion);
  RUN_TEST(test_nvs_ida_y_vuelta_con_pines_y_anadidas);
  RUN_TEST(test_quitar_una_anadida_y_las_de_siempre_no_se_quitan);
  RUN_TEST(test_combinar_rechaza_pines_ids_funciones_y_limites);
  RUN_TEST(test_la_funcion_de_una_anadida_no_cambia);
  RUN_TEST(test_como_mucho_diez_salidas_y_cuatro_con_pwm);
  RUN_TEST(test_ids_validos_de_salida);
  RUN_TEST(test_una_de_siempre_no_instalada_deja_libre_su_pin);
  RUN_TEST(test_otra_salida_toma_el_pin_y_el_guardado_se_aparta);
  RUN_TEST(test_dos_ausentes_no_comparten_el_pin_guardado);
  RUN_TEST(test_nvs_de_lo_ausente_ida_y_vuelta_y_hacia_atras);
  RUN_TEST(test_el_calentador_que_vuelve_con_su_pin_ocupado_invalida_la_composicion);
  RUN_TEST(test_modelo_del_sensor_de_clima);
  RUN_TEST(test_segundo_sensor_de_clima);
  RUN_TEST(test_el_segundo_sensor_no_comparte_direccion_con_el_principal);
  RUN_TEST(test_un_segundo_sensor_que_no_se_entiende_se_da_por_no_instalado);
  return UNITY_END();
}
