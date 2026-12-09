// La ficha de la placa de GET /api/placa contra el contrato de docs/api.md: el cuerpo
// exacto, qué sale como null y cómo se decide `detectado`.
#include <unity.h>

#include <ArduinoJson.h>

#include <string>

#include "placa.h"
#include "sensores.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

// Una caja completa y en orden, recién escaneada en el segundo 100 y vista en el 112.
FichaPlaca ficha_base() {
  FichaPlaca f;
  f.ahora_s = 112;
  f.chip.modelo = "ESP32-D0WD-V3";
  f.chip.revision = 301;
  f.chip.nucleos = 2;
  f.chip.frecuencia_mhz = 240;
  f.chip.flash_bytes = 4194304;
  f.chip.particion = "app0";
  f.chip.sdk = "v5.5.1";
  f.red.conectada = true;
  f.red.ip = "192.168.1.50";
  f.red.mdns = "setops-caja1.local";
  f.red.ssid = "MiWifi";
  f.red.canal = 6;
  f.red.rssi_dbm = -58;
  f.i2c_pin_sda = 21;
  f.i2c_pin_scl = 22;
  f.i2c_frecuencia_hz = 100000;
  f.escaneo.empezar(100);
  f.escaneo.responde(DIRECCION_I2C_SCD40);
  f.escaneo.responde(DIRECCION_I2C_SHT45);
  f.escaneo.terminar(true);
  f.sht45.responde = true;
  f.sht45.serie = "0F3A9C21";
  f.scd40.responde = true;
  f.scd40.serie = "F896B3A70713";
  f.scd40.fallos = 3;
  f.deposito.instalado = false;
  f.deposito_pin = 32;
  f.sustrato.instalado = false;
  f.sustrato_pin = 4;
  f.atomizador_a.pin = 25;
  f.atomizador_b.pin = 26;
  f.ventilador.pin = 27;
  f.ventilador.pwm = true;
  f.ventilador.canal = 0;
  f.calentador.pin = 33;
  f.reservados = {{2, uso_pin::LED}, {0, uso_pin::BOTON_BOOT}};
  return f;
}

JsonDocument json_de(const FichaPlaca& ficha) {
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_placa(ficha)) == DeserializationError::Ok);
  return d;
}

}  // namespace

void test_cuerpo_exacto_de_una_caja_en_orden() {
  TEST_ASSERT_EQUAL_STRING(
      "{\"chip\":{\"modelo\":\"ESP32-D0WD-V3\",\"revision\":301,\"nucleos\":2,"
      "\"frecuencia_mhz\":240,\"flash_bytes\":4194304,\"particion\":\"app0\",\"sdk\":\"v5.5.1\"},"
      "\"red\":{\"conectada\":true,\"ip\":\"192.168.1.50\",\"mdns\":\"setops-caja1.local\","
      "\"ssid\":\"MiWifi\",\"canal\":6,\"rssi_dbm\":-58},"
      "\"i2c\":{\"sda\":21,\"scl\":22,\"frecuencia_hz\":100000,"
      "\"escaneo\":{\"edad_s\":12,\"completo\":true,\"direcciones\":[\"0x44\",\"0x62\"]}},"
      "\"sensores\":{"
      "\"sht45\":{\"instalado\":true,\"detectado\":true,\"conexion\":\"i2c\","
      "\"direccion\":\"0x44\",\"serie\":\"0F3A9C21\",\"fallos\":0},"
      "\"scd40\":{\"instalado\":true,\"detectado\":true,\"conexion\":\"i2c\","
      "\"direccion\":\"0x62\",\"serie\":\"F896B3A70713\",\"fallos\":3},"
      "\"deposito\":{\"instalado\":false,\"detectado\":null,\"conexion\":\"digital\","
      "\"pin\":32,\"serie\":null,\"fallos\":0},"
      "\"sustrato\":{\"instalado\":false,\"detectado\":null,\"conexion\":\"un_hilo\","
      "\"pin\":4,\"serie\":null,\"fallos\":0}},"
      "\"salidas\":{"
      "\"atomizador_a\":{\"pin\":25,\"instalado\":true,\"activo_bajo\":false,\"pwm\":false,\"canal\":null},"
      "\"atomizador_b\":{\"pin\":26,\"instalado\":true,\"activo_bajo\":false,\"pwm\":false,\"canal\":null},"
      "\"ventilador\":{\"pin\":27,\"instalado\":true,\"activo_bajo\":false,\"pwm\":true,\"canal\":0},"
      "\"calentador\":{\"pin\":33,\"instalado\":true,\"activo_bajo\":false,\"pwm\":false,\"canal\":null}},"
      "\"pines_reservados\":[{\"pin\":0,\"uso\":\"boton_boot\"},{\"pin\":2,\"uso\":\"led\"}]}",
      serializar_placa(ficha_base()).c_str());
}

void test_sin_wifi_la_red_sale_a_null_menos_el_nombre_mdns() {
  FichaPlaca f = ficha_base();
  f.red.conectada = false;
  // Lo que quedara de la última conexión no se cuenta.
  JsonDocument d = json_de(f);
  TEST_ASSERT_FALSE(d["red"]["conectada"].as<bool>());
  TEST_ASSERT_TRUE(d["red"]["ip"].isNull());
  TEST_ASSERT_TRUE(d["red"]["ssid"].isNull());
  TEST_ASSERT_TRUE(d["red"]["canal"].isNull());
  TEST_ASSERT_TRUE(d["red"]["rssi_dbm"].isNull());
  TEST_ASSERT_EQUAL_STRING("setops-caja1.local", d["red"]["mdns"].as<const char*>());

  // Y si mDNS no arrancó, tampoco hay nombre.
  f.red.mdns.clear();
  f.chip.particion.clear();
  d = json_de(f);
  TEST_ASSERT_TRUE(d["red"]["mdns"].isNull());
  TEST_ASSERT_TRUE(d["chip"]["particion"].isNull());
}

void test_sin_escaneo_todavia() {
  FichaPlaca f = ficha_base();
  f.escaneo = EscaneoI2c();
  f.sht45.responde = false;
  f.scd40.responde = false;
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["i2c"]["escaneo"]["edad_s"].isNull());
  TEST_ASSERT_FALSE(d["i2c"]["escaneo"]["completo"].as<bool>());
  TEST_ASSERT_EQUAL(0, d["i2c"]["escaneo"]["direcciones"].size());
  // Sin escaneo y sin lecturas no se puede decir ni que sí ni que no.
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["detectado"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["detectado"].isNull());
}

void test_un_sensor_i2c_que_no_contesta_al_escaneo_completo_no_esta_detectado() {
  FichaPlaca f = ficha_base();
  f.escaneo.empezar(110);
  f.escaneo.responde(DIRECCION_I2C_SHT45);
  f.escaneo.terminar(true);
  f.scd40.responde = false;
  f.scd40.serie.clear();
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["detectado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["detectado"].is<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["detectado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["serie"].isNull());
  TEST_ASSERT_EQUAL(1, d["i2c"]["escaneo"]["direcciones"].size());
  TEST_ASSERT_EQUAL(2, d["i2c"]["escaneo"]["edad_s"].as<int>());
}

void test_un_sensor_que_da_lecturas_esta_detectado_aunque_no_saliera_en_el_escaneo() {
  FichaPlaca f = ficha_base();
  // El escaneo lo pilló a media medida.
  f.escaneo.empezar(110);
  f.escaneo.responde(DIRECCION_I2C_SCD40);
  f.escaneo.terminar(true);
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["detectado"].as<bool>());
}

void test_con_el_escaneo_incompleto_lo_que_falta_es_null_y_no_false() {
  FichaPlaca f = ficha_base();
  f.escaneo.empezar(110);
  f.escaneo.terminar(false);
  f.sht45.responde = false;
  f.scd40.responde = false;
  JsonDocument d = json_de(f);
  TEST_ASSERT_FALSE(d["i2c"]["escaneo"]["completo"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["detectado"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["detectado"].isNull());
}

void test_sensores_opcionales_activados() {
  FichaPlaca f = ficha_base();
  f.deposito.instalado = true;
  f.deposito.fallos = 2;
  // Un flotador no se puede detectar ni tiene número de serie, se diga lo que se diga.
  f.deposito.detectado = Deteccion::Si;
  f.deposito.serie = "no-vale";
  f.sustrato.instalado = true;
  f.sustrato.detectado = Deteccion::Si;
  f.sustrato.serie = "28FF641E0F1A2B3C";
  f.sustrato.fallos = 5;
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["instalado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["detectado"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["serie"].isNull());
  TEST_ASSERT_EQUAL(2, d["sensores"]["deposito"]["fallos"].as<int>());
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["detectado"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("28FF641E0F1A2B3C", d["sensores"]["sustrato"]["serie"].as<const char*>());
  TEST_ASSERT_EQUAL(5, d["sensores"]["sustrato"]["fallos"].as<int>());

  // Activada pero sin sonda en el bus.
  f.sustrato.detectado = Deteccion::No;
  f.sustrato.serie.clear();
  d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["detectado"].is<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["sustrato"]["detectado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["serie"].isNull());
}

void test_una_sonda_desactivada_no_cuenta_lo_que_quedara_de_antes() {
  FichaPlaca f = ficha_base();
  f.sustrato.instalado = false;
  f.sustrato.detectado = Deteccion::Si;
  f.sustrato.serie = "28FF641E0F1A2B3C";
  f.sustrato.fallos = 9;
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["detectado"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["serie"].isNull());
  TEST_ASSERT_EQUAL(0, d["sensores"]["sustrato"]["fallos"].as<int>());
}

void test_salidas_con_rele_y_sin_calentador() {
  FichaPlaca f = ficha_base();
  // Ventilador en relé activo a nivel bajo: sin PWM, y entonces no hay canal que contar.
  f.ventilador.activo_bajo = true;
  f.ventilador.pwm = false;
  f.ventilador.canal = 0;
  f.calentador.instalado = false;
  f.calentador.activo_bajo = true;
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["salidas"]["ventilador"]["activo_bajo"].as<bool>());
  TEST_ASSERT_FALSE(d["salidas"]["ventilador"]["pwm"].as<bool>());
  TEST_ASSERT_TRUE(d["salidas"]["ventilador"]["canal"].isNull());
  TEST_ASSERT_FALSE(d["salidas"]["calentador"]["instalado"].as<bool>());
  // El pin se cuenta igual: sigue ocupado aunque la caja no lleve calentador.
  TEST_ASSERT_EQUAL(33, d["salidas"]["calentador"]["pin"].as<int>());
  TEST_ASSERT_TRUE(d["salidas"]["calentador"]["activo_bajo"].as<bool>());
}

void test_conmutador_de_cada_salida_solo_si_se_sabe() {
  FichaPlaca f = ficha_base();
  // Sin composición (firmware o entorno que no la rellena) no se dice nada.
  JsonDocument sin = json_de(f);
  TEST_ASSERT_TRUE(sin["salidas"]["ventilador"]["conmutador"].isNull());
  // Un KY-019: relé activo a nivel alto.
  f.ventilador.conmutador = "rele";
  f.ventilador.activo_bajo = false;
  f.ventilador.pwm = false;
  JsonDocument d = json_de(f);
  TEST_ASSERT_EQUAL_STRING("rele", d["salidas"]["ventilador"]["conmutador"].as<const char*>());
  TEST_ASSERT_FALSE(d["salidas"]["ventilador"]["activo_bajo"].as<bool>());
  TEST_ASSERT_FALSE(d["salidas"]["ventilador"]["pwm"].as<bool>());
}

void test_los_pines_reservados_salen_ordenados() {
  FichaPlaca f = ficha_base();
  f.reservados = {{11, uso_pin::FLASH}, {3, uso_pin::SERIE_RX}, {0, uso_pin::BOTON_BOOT},
                  {6, uso_pin::FLASH},  {1, uso_pin::SERIE_TX}, {2, uso_pin::LED}};
  JsonDocument d = json_de(f);
  JsonArrayConst lista = d["pines_reservados"].as<JsonArrayConst>();
  TEST_ASSERT_EQUAL(6, lista.size());
  const int pines[] = {0, 1, 2, 3, 6, 11};
  const char* usos[] = {"boton_boot", "serie_tx", "led", "serie_rx", "flash", "flash"};
  for (size_t i = 0; i < 6; i++) {
    TEST_ASSERT_EQUAL(pines[i], lista[i]["pin"].as<int>());
    TEST_ASSERT_EQUAL_STRING(usos[i], lista[i]["uso"].as<const char*>());
  }
}

void test_la_ficha_no_lleva_nada_que_parezca_una_contrasena() {
  std::string cuerpo = serializar_placa(ficha_base());
  for (const char* palabra : {"clave", "contras", "token", "password"}) {
    TEST_ASSERT_TRUE(cuerpo.find(palabra) == std::string::npos);
  }
}

void test_salidas_anadidas_funcion_y_pines_libres() {
  FichaPlaca f = ficha_base();
  f.ventilador.funcion = "extraccion";
  SalidaPlacaExtra extra;
  extra.id = "ventilador_2";
  extra.salida.pin = 13;
  extra.salida.pwm = true;
  extra.salida.canal = 1;
  extra.salida.conmutador = "mosfet";
  extra.salida.funcion = "extraccion";
  f.extras.push_back(extra);
  f.reservados.push_back({18, std::string(uso_pin::PREFIJO_BOTON) + "atomizador_c"});
  f.hay_pines = true;
  f.libres_salida = {14, 16};
  f.solo_entrada = {34, 35, 36, 39};
  JsonDocument d = json_de(f);
  JsonObjectConst salidas = d["salidas"];
  // Las cuatro de siempre primero, la añadida detrás.
  const char* const orden[] = {"atomizador_a", "atomizador_b", "ventilador", "calentador",
                               "ventilador_2"};
  int i = 0;
  for (JsonPairConst par : salidas) TEST_ASSERT_EQUAL_STRING(orden[i++], par.key().c_str());
  TEST_ASSERT_EQUAL(5, i);
  TEST_ASSERT_EQUAL_STRING("extraccion", salidas["ventilador"]["funcion"].as<const char*>());
  TEST_ASSERT_FALSE(salidas["atomizador_a"]["funcion"].is<const char*>());
  TEST_ASSERT_EQUAL(13, salidas["ventilador_2"]["pin"].as<int>());
  TEST_ASSERT_EQUAL(1, salidas["ventilador_2"]["canal"].as<int>());
  TEST_ASSERT_EQUAL_STRING("mosfet", salidas["ventilador_2"]["conmutador"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("boton_atomizador_c", d["pines_reservados"][2]["uso"].as<const char*>());
  TEST_ASSERT_EQUAL(2, d["pines"]["libres_salida"].size());
  TEST_ASSERT_EQUAL(14, d["pines"]["libres_salida"][0].as<int>());
  TEST_ASSERT_EQUAL(39, d["pines"]["solo_entrada"][3].as<int>());
  // Sin `hay_pines` el grupo no sale (firmware sin la capacidad).
  f.hay_pines = false;
  TEST_ASSERT_TRUE(json_de(f)["pines"].isNull());
}


void test_el_grupo_nvs_solo_sale_si_lo_hay() {
  FichaPlaca ficha = ficha_base();
  JsonDocument d;
  deserializeJson(d, serializar_placa(ficha));
  TEST_ASSERT_FALSE(d["nvs"].is<JsonObjectConst>());

  ficha.hay_nvs = true;
  deserializeJson(d, serializar_placa(ficha));
  // Sin estadísticas ni error: todo null, nunca falta.
  TEST_ASSERT_TRUE(d["nvs"]["entradas_usadas"].isNull());
  TEST_ASSERT_TRUE(d["nvs"]["entradas_libres"].isNull());
  TEST_ASSERT_TRUE(d["nvs"]["entradas_total"].isNull());
  TEST_ASSERT_TRUE(d["nvs"]["ultimo_error"].isNull());
  TEST_ASSERT_TRUE(serializar_placa(ficha).find("\"nvs\":{\"entradas_usadas\":null,"
                                                 "\"entradas_libres\":null,\"entradas_total\":null,"
                                                 "\"ultimo_error\":null}") != std::string::npos);

  ficha.nvs.hay_estadisticas = true;
  ficha.nvs.entradas_usadas = 113;
  ficha.nvs.entradas_libres = 391;
  ficha.nvs.entradas_total = 504;
  ficha.nvs.hay_error = true;
  ficha.nvs.error_codigo = "ESP_FAIL";
  ficha.nvs.error_clave = "fuera_serv";
  ficha.nvs.error_desde_s = ficha.ahora_s - 42;
  deserializeJson(d, serializar_placa(ficha));
  TEST_ASSERT_EQUAL(113, d["nvs"]["entradas_usadas"].as<int>());
  TEST_ASSERT_EQUAL(391, d["nvs"]["entradas_libres"].as<int>());
  TEST_ASSERT_EQUAL(504, d["nvs"]["entradas_total"].as<int>());
  TEST_ASSERT_EQUAL_STRING("ESP_FAIL", d["nvs"]["ultimo_error"]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("fuera_serv", d["nvs"]["ultimo_error"]["clave"].as<const char*>());
  TEST_ASSERT_EQUAL(42, d["nvs"]["ultimo_error"]["hace_s"].as<int>());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_cuerpo_exacto_de_una_caja_en_orden);
  RUN_TEST(test_sin_wifi_la_red_sale_a_null_menos_el_nombre_mdns);
  RUN_TEST(test_sin_escaneo_todavia);
  RUN_TEST(test_un_sensor_i2c_que_no_contesta_al_escaneo_completo_no_esta_detectado);
  RUN_TEST(test_un_sensor_que_da_lecturas_esta_detectado_aunque_no_saliera_en_el_escaneo);
  RUN_TEST(test_con_el_escaneo_incompleto_lo_que_falta_es_null_y_no_false);
  RUN_TEST(test_sensores_opcionales_activados);
  RUN_TEST(test_una_sonda_desactivada_no_cuenta_lo_que_quedara_de_antes);
  RUN_TEST(test_salidas_con_rele_y_sin_calentador);
  RUN_TEST(test_conmutador_de_cada_salida_solo_si_se_sabe);
  RUN_TEST(test_los_pines_reservados_salen_ordenados);
  RUN_TEST(test_la_ficha_no_lleva_nada_que_parezca_una_contrasena);
  RUN_TEST(test_salidas_anadidas_funcion_y_pines_libres);
  RUN_TEST(test_el_grupo_nvs_solo_sale_si_lo_hay);
  return UNITY_END();
}
