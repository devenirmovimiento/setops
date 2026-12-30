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

void test_modelo_direccion_y_presion_de_un_bme280() {
  FichaPlaca f = ficha_base();
  f.modelo_clima = ModeloClima::Bme280;
  f.sht45_direccion = 0x77;
  f.sht45.responde = false;
  f.variante_scd4x = VarianteScd4x::Scd41;
  JsonDocument d;
  deserializeJson(d, serializar_placa(f));
  TEST_ASSERT_EQUAL_STRING("bme280", d["sensores"]["sht45"]["modelo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("0x77", d["sensores"]["sht45"]["direccion"].as<const char*>());
  // El 0x44 que contesta en el escaneo es otra cosa: no cuenta como el BME280.
  TEST_ASSERT_FALSE(d["sensores"]["sht45"]["detectado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["presion_hpa"].isNull());
  TEST_ASSERT_FALSE(d["sensores"]["sht45"]["presion_hpa"].isUnbound());
  TEST_ASSERT_EQUAL_STRING("scd41", d["sensores"]["scd40"]["modelo"].as<const char*>());
  f.hay_presion = true;
  f.presion_hpa = 951.3;
  deserializeJson(d, serializar_placa(f));
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 951.3, d["sensores"]["sht45"]["presion_hpa"].as<double>());
}

void test_cuerpo_exacto_de_una_caja_en_orden() {
  TEST_ASSERT_EQUAL_STRING(
      "{\"chip\":{\"modelo\":\"ESP32-D0WD-V3\",\"revision\":301,\"nucleos\":2,"
      "\"frecuencia_mhz\":240,\"flash_bytes\":4194304,\"particion\":\"app0\",\"sdk\":\"v5.5.1\"},"
      "\"red\":{\"conectada\":true,\"ip\":\"192.168.1.50\",\"mdns\":\"setops-caja1.local\","
      "\"ssid\":\"MiWifi\",\"canal\":6,\"rssi_dbm\":-58},"
      "\"i2c\":{\"sda\":21,\"scl\":22,\"frecuencia_hz\":100000,"
      "\"escaneo\":{\"edad_s\":12,\"completo\":true,\"direcciones\":[\"0x44\",\"0x62\"]}},"
      "\"sensores\":{"
      "\"sht45\":{\"instalado\":true,\"modelo\":\"sht45\",\"detectado\":true,\"conexion\":\"i2c\","
      "\"direccion\":\"0x44\",\"serie\":\"0F3A9C21\",\"fallos\":0},"
      "\"scd40\":{\"instalado\":true,\"detectado\":true,\"conexion\":\"i2c\","
      "\"direccion\":\"0x62\",\"serie\":\"F896B3A70713\",\"fallos\":3,\"modelo\":null},"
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

void test_el_sensor_de_luz_sale_solo_si_se_ha_encontrado() {
  FichaPlaca f = ficha_base();
  TEST_ASSERT_TRUE(json_de(f)["sensores"]["bh1750"].isUnbound());
  f.bh1750.instalado = true;
  f.bh1750.responde = true;
  f.bh1750.fallos = 2;
  f.bh1750_direccion = 0x23;
  JsonDocument d = json_de(f);
  TEST_ASSERT_EQUAL_STRING(
      "{\"instalado\":true,\"detectado\":true,\"conexion\":\"i2c\",\"direccion\":\"0x23\","
      "\"serie\":null,\"fallos\":2}",
      d["sensores"]["bh1750"].as<std::string>().c_str());
}

void test_el_segundo_sensor_de_clima_sale_solo_si_esta_declarado() {
  FichaPlaca f = ficha_base();
  TEST_ASSERT_TRUE(json_de(f)["sensores"]["clima_2"].isUnbound());
  f.clima_2.instalado = true;
  f.clima_2.responde = true;
  f.clima_2.fallos = 4;
  f.clima_2.hay_fallos_por_tipo = true;
  f.clima_2.fallos_sin_respuesta = 3;
  f.clima_2.fallos_saturado = 1;
  f.clima_2_modelo = ModeloClima::Sht31;
  f.clima_2_sitio = SitioClima::Exterior;
  f.clima_2_direccion = 0x45;
  JsonDocument d = json_de(f);
  TEST_ASSERT_EQUAL_STRING(
      "{\"instalado\":true,\"modelo\":\"sht31\",\"detectado\":true,\"conexion\":\"i2c\","
      "\"direccion\":\"0x45\",\"serie\":null,\"fallos\":4,\"fallos_por_tipo\":{\"sin_respuesta\":3,"
      "\"crc\":0,\"fuera_de_rango\":0,\"saturado\":1},\"sitio\":\"exterior\"}",
      d["sensores"]["clima_2"].as<std::string>().c_str());
}

void test_las_sondas_de_suelo_salen_solo_si_la_caja_las_lleva() {
  FichaPlaca f = ficha_base();
  TEST_ASSERT_TRUE(json_de(f)["sensores"]["suelo_1"].isUnbound());
  f.suelo[1].instalado = true;
  f.suelo[1].detectado = Deteccion::No;
  f.suelo[1].fallos = 3;
  f.suelo_pin[1] = 35;
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["suelo_1"].isUnbound());
  TEST_ASSERT_EQUAL_STRING(
      "{\"instalado\":true,\"detectado\":false,\"conexion\":\"analogica\",\"pin\":35,"
      "\"serie\":null,\"fallos\":3}",
      d["sensores"]["suelo_2"].as<std::string>().c_str());
}

void test_las_sondas_del_agua_salen_solo_si_se_han_encontrado() {
  FichaPlaca f = ficha_base();
  TEST_ASSERT_TRUE(json_de(f)["sensores"]["ph"].isUnbound());
  f.agua[1].instalado = true;
  f.agua[1].responde = true;
  f.agua_direccion[1] = 0x64;
  f.agua_modelo[1] = "ezo";
  JsonDocument d = json_de(f);
  TEST_ASSERT_TRUE(d["sensores"]["ph"].isUnbound());
  TEST_ASSERT_EQUAL_STRING(
      "{\"instalado\":true,\"modelo\":\"ezo\",\"detectado\":true,\"conexion\":\"i2c\","
      "\"direccion\":\"0x64\",\"serie\":null,\"fallos\":0}",
      d["sensores"]["ec"].as<std::string>().c_str());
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

void test_sin_los_contadores_de_diagnostico_la_ficha_queda_como_antes() {
  JsonDocument d = json_de(ficha_base());
  TEST_ASSERT_TRUE(d["red"]["caidas"].isUnbound());
  TEST_ASSERT_TRUE(d["red"]["ultima_caida_s"].isUnbound());
  TEST_ASSERT_TRUE(d["red"]["sin_red_s"].isUnbound());
  TEST_ASSERT_TRUE(d["red"]["portales_sin_red"].isUnbound());
  TEST_ASSERT_TRUE(d["i2c"]["recuperaciones"].isUnbound());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["fallos_por_tipo"].isUnbound());
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["fallos_por_tipo"].isUnbound());
}

void test_seguimiento_de_la_red_cuenta_caidas_duracion_y_tiempo_sin_red() {
  SeguimientoRed red;
  uint32_t ultima = 99;
  red.actualizar(false, 1000);  // arranque: todavía sin conexión
  TEST_ASSERT_EQUAL_UINT32(0, red.caidas());
  TEST_ASSERT_FALSE(red.ultima_caida_s(ultima));
  // Tarda 4 s en conectar: cuenta como tiempo sin red, no como caída.
  red.actualizar(true, 5000);
  TEST_ASSERT_EQUAL_UINT32(0, red.caidas());
  TEST_ASSERT_EQUAL_UINT32(4, red.sin_red_s());
  TEST_ASSERT_FALSE(red.ultima_caida_s(ultima));
  // Conectada un minuto: no suma nada.
  red.actualizar(true, 65000);
  TEST_ASSERT_EQUAL_UINT32(4, red.sin_red_s());
  // Primera caída, de 30 s. Mientras dura, la última caída es lo que lleva.
  red.actualizar(false, 65000);
  TEST_ASSERT_EQUAL_UINT32(1, red.caidas());
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(0, ultima);
  red.actualizar(false, 77000);
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(12, ultima);
  red.actualizar(true, 95000);
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(30, ultima);
  TEST_ASSERT_EQUAL_UINT32(34, red.sin_red_s());
  // Ya conectada, la duración de la última se queda como estaba.
  red.actualizar(true, 200000);
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(30, ultima);
  // Segunda caída, de 7 s: la última es esta, y el total suma las dos.
  red.actualizar(false, 200000);
  red.actualizar(true, 207000);
  TEST_ASSERT_EQUAL_UINT32(2, red.caidas());
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(7, ultima);
  TEST_ASSERT_EQUAL_UINT32(41, red.sin_red_s());
}

void test_seguimiento_de_la_red_suma_vueltas_cortas_sin_perder_milisegundos() {
  // Mil vueltas de 7 ms sin red son 7 s, aunque ninguna llegue al segundo.
  SeguimientoRed red;
  red.actualizar(true, 0);
  red.actualizar(false, 10);
  uint32_t ahora = 10;
  for (int i = 0; i < 1000; i++) {
    ahora += 7;
    red.actualizar(false, ahora);
  }
  uint32_t ultima = 0;
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(7, ultima);
  TEST_ASSERT_EQUAL_UINT32(7, red.sin_red_s());
  TEST_ASSERT_EQUAL_UINT32(1, red.caidas());
}

void test_seguimiento_de_la_red_aguanta_el_desbordamiento_de_millis() {
  SeguimientoRed red;
  red.actualizar(true, 0xFFFFFFFFu - 4999);  // 5 s antes de dar la vuelta
  red.actualizar(false, 0xFFFFFFFFu - 1999);
  red.actualizar(false, 3000);  // ya ha dado la vuelta: han pasado 5 s
  uint32_t ultima = 0;
  TEST_ASSERT_TRUE(red.ultima_caida_s(ultima));
  TEST_ASSERT_EQUAL_UINT32(5, ultima);
  TEST_ASSERT_EQUAL_UINT32(5, red.sin_red_s());
}

void test_seguimiento_de_la_red_cuenta_los_portales_y_rellena_la_ficha() {
  SeguimientoRed red;
  red.actualizar(false, 0);
  red.actualizar(true, 2000);
  red.actualizar(false, 10000);
  red.actualizar(false, 70000);
  red.portal_abierto();
  red.actualizar(true, 105000);
  TEST_ASSERT_EQUAL_UINT32(1, red.portales_sin_red());

  FichaPlaca ficha = ficha_base();
  red.rellenar(ficha.red);
  JsonDocument d = json_de(ficha);
  TEST_ASSERT_EQUAL(1, d["red"]["caidas"].as<int>());
  TEST_ASSERT_EQUAL(95, d["red"]["ultima_caida_s"].as<int>());
  TEST_ASSERT_EQUAL(97, d["red"]["sin_red_s"].as<int>());
  TEST_ASSERT_EQUAL(1, d["red"]["portales_sin_red"].as<int>());
  TEST_ASSERT_TRUE(serializar_placa(ficha).find(
                       "\"rssi_dbm\":-58,\"caidas\":1,\"ultima_caida_s\":95,"
                       "\"sin_red_s\":97,\"portales_sin_red\":1}") != std::string::npos);

  // Sin ninguna caída, la duración de la última es null y lo demás, cero. Y salen también
  // sin conexión: es cuando más falta hacen (por el portal).
  FichaPlaca sin_caidas = ficha_base();
  sin_caidas.red.conectada = false;
  SeguimientoRed().rellenar(sin_caidas.red);
  d = json_de(sin_caidas);
  TEST_ASSERT_EQUAL(0, d["red"]["caidas"].as<int>());
  TEST_ASSERT_TRUE(d["red"]["ultima_caida_s"].isNull());
  TEST_ASSERT_FALSE(d["red"]["ultima_caida_s"].isUnbound());
  TEST_ASSERT_EQUAL(0, d["red"]["sin_red_s"].as<int>());
  TEST_ASSERT_EQUAL(0, d["red"]["portales_sin_red"].as<int>());
}

void test_fallos_por_tipo_y_recuperaciones_del_bus() {
  SeguimientoSensor seguimiento(0);
  seguimiento.fallo(1, CodigoFallo::SinRespuesta);
  seguimiento.fallo(2, CodigoFallo::Crc);
  seguimiento.fallo(3, CodigoFallo::Crc);
  seguimiento.fallo(4, CodigoFallo::FueraDeRango);
  FichaPlaca ficha = ficha_base();
  rellenar_fallos(seguimiento, ficha.sht45);
  rellenar_fallos(SeguimientoSensor(0), ficha.scd40);
  ficha.hay_recuperaciones = true;
  ficha.i2c_recuperaciones = 2;
  JsonDocument d = json_de(ficha);
  TEST_ASSERT_EQUAL(4, d["sensores"]["sht45"]["fallos"].as<int>());
  JsonObjectConst tipos = d["sensores"]["sht45"]["fallos_por_tipo"];
  TEST_ASSERT_EQUAL(4, tipos.size());
  TEST_ASSERT_EQUAL(1, tipos["sin_respuesta"].as<int>());
  TEST_ASSERT_EQUAL(2, tipos["crc"].as<int>());
  TEST_ASSERT_EQUAL(1, tipos["fuera_de_rango"].as<int>());
  TEST_ASSERT_EQUAL(0, tipos["saturado"].as<int>());
  TEST_ASSERT_EQUAL(0, d["sensores"]["scd40"]["fallos"].as<int>());
  TEST_ASSERT_EQUAL(0, d["sensores"]["scd40"]["fallos_por_tipo"]["crc"].as<int>());
  // El depósito no lleva desglose: sus `fallos` son las veces que se quedó sin agua.
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["fallos_por_tipo"].isUnbound());
  TEST_ASSERT_EQUAL(2, d["i2c"]["recuperaciones"].as<int>());
  TEST_ASSERT_TRUE(serializar_placa(ficha).find(
                       "\"frecuencia_hz\":100000,\"recuperaciones\":2,\"escaneo\"") !=
                   std::string::npos);

  // Una sonda desactivada sale con el desglose a cero, como `fallos`.
  ficha.sustrato.instalado = false;
  rellenar_fallos(seguimiento, ficha.sustrato);
  d = json_de(ficha);
  TEST_ASSERT_EQUAL(0, d["sensores"]["sustrato"]["fallos"].as<int>());
  TEST_ASSERT_EQUAL(0, d["sensores"]["sustrato"]["fallos_por_tipo"]["crc"].as<int>());
  ficha.sustrato.instalado = true;
  d = json_de(ficha);
  TEST_ASSERT_EQUAL(4, d["sensores"]["sustrato"]["fallos"].as<int>());
  TEST_ASSERT_EQUAL(2, d["sensores"]["sustrato"]["fallos_por_tipo"]["crc"].as<int>());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_modelo_direccion_y_presion_de_un_bme280);
  RUN_TEST(test_cuerpo_exacto_de_una_caja_en_orden);
  RUN_TEST(test_sin_wifi_la_red_sale_a_null_menos_el_nombre_mdns);
  RUN_TEST(test_sin_escaneo_todavia);
  RUN_TEST(test_un_sensor_i2c_que_no_contesta_al_escaneo_completo_no_esta_detectado);
  RUN_TEST(test_un_sensor_que_da_lecturas_esta_detectado_aunque_no_saliera_en_el_escaneo);
  RUN_TEST(test_con_el_escaneo_incompleto_lo_que_falta_es_null_y_no_false);
  RUN_TEST(test_sensores_opcionales_activados);
  RUN_TEST(test_el_sensor_de_luz_sale_solo_si_se_ha_encontrado);
  RUN_TEST(test_el_segundo_sensor_de_clima_sale_solo_si_esta_declarado);
  RUN_TEST(test_las_sondas_del_agua_salen_solo_si_se_han_encontrado);
  RUN_TEST(test_las_sondas_de_suelo_salen_solo_si_la_caja_las_lleva);
  RUN_TEST(test_una_sonda_desactivada_no_cuenta_lo_que_quedara_de_antes);
  RUN_TEST(test_salidas_con_rele_y_sin_calentador);
  RUN_TEST(test_conmutador_de_cada_salida_solo_si_se_sabe);
  RUN_TEST(test_los_pines_reservados_salen_ordenados);
  RUN_TEST(test_la_ficha_no_lleva_nada_que_parezca_una_contrasena);
  RUN_TEST(test_salidas_anadidas_funcion_y_pines_libres);
  RUN_TEST(test_el_grupo_nvs_solo_sale_si_lo_hay);
  RUN_TEST(test_sin_los_contadores_de_diagnostico_la_ficha_queda_como_antes);
  RUN_TEST(test_seguimiento_de_la_red_cuenta_caidas_duracion_y_tiempo_sin_red);
  RUN_TEST(test_seguimiento_de_la_red_suma_vueltas_cortas_sin_perder_milisegundos);
  RUN_TEST(test_seguimiento_de_la_red_aguanta_el_desbordamiento_de_millis);
  RUN_TEST(test_seguimiento_de_la_red_cuenta_los_portales_y_rellena_la_ficha);
  RUN_TEST(test_fallos_por_tipo_y_recuperaciones_del_bus);
  return UNITY_END();
}
