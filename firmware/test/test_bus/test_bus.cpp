// Diagnóstico de las líneas del bus I2C: clasificación de las lecturas en reposo,
// códigos, mensajes, seguimiento y cómo sale en `fallos` de /api/estado.
#include <unity.h>

#include <ArduinoJson.h>

#include <string>

#include "bus.h"
#include "estado.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

LineasBus lineas(EstadoLinea sda, EstadoLinea scl) {
  LineasBus l;
  l.sda = sda;
  l.scl = scl;
  return l;
}

bool contiene(const std::string& texto, const char* trozo) {
  return texto.find(trozo) != std::string::npos;
}

// Los dos sensores caídos por falta de respuesta desde el segundo 1.
Instantanea foto_sin_sensores(uint32_t ahora_s) {
  Instantanea foto;
  foto.uptime_s = ahora_s;
  foto.bus_pin_sda = 21;
  foto.bus_pin_scl = 22;
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sht45.fallo(1 + i, CodigoFallo::SinRespuesta);
    foto.scd40.fallo(1 + i, CodigoFallo::SinRespuesta);
  }
  return foto;
}

}  // namespace

void test_linea_con_resistencia_de_subida_esta_bien() {
  // El pull-up externo gana al pull-down interno: lee alto en las dos medidas.
  TEST_ASSERT_TRUE(clasificar_linea(true, true) == EstadoLinea::Bien);
}

void test_linea_que_no_sube_ni_con_el_pull_up_esta_sujeta_a_masa() {
  TEST_ASSERT_TRUE(clasificar_linea(false, false) == EstadoLinea::Baja);
  // Baja con pull-up y alta con pull-down no es coherente (ruido entre las dos medidas):
  // manda la lectura con pull-up, que es la que dice que algo la sujeta.
  TEST_ASSERT_TRUE(clasificar_linea(false, true) == EstadoLinea::Baja);
}

void test_linea_que_sigue_al_pull_interno_no_tiene_resistencia_de_subida() {
  TEST_ASSERT_TRUE(clasificar_linea(true, false) == EstadoLinea::SinSubida);
}

void test_codigo_de_cada_combinacion() {
  const EstadoLinea B = EstadoLinea::Bien, M = EstadoLinea::Baja, S = EstadoLinea::SinSubida;
  TEST_ASSERT_EQUAL_STRING("", codigo_bus_de(lineas(B, B)));
  TEST_ASSERT_EQUAL_STRING("bus_sda_bajo", codigo_bus_de(lineas(M, B)));
  TEST_ASSERT_EQUAL_STRING("bus_scl_bajo", codigo_bus_de(lineas(B, M)));
  TEST_ASSERT_EQUAL_STRING("bus_bajo", codigo_bus_de(lineas(M, M)));
  TEST_ASSERT_EQUAL_STRING("bus_sda_sin_subida", codigo_bus_de(lineas(S, B)));
  TEST_ASSERT_EQUAL_STRING("bus_scl_sin_subida", codigo_bus_de(lineas(B, S)));
  TEST_ASSERT_EQUAL_STRING("bus_sin_subida", codigo_bus_de(lineas(S, S)));
  // Cada línea de una manera: manda la que está sujeta a masa.
  TEST_ASSERT_EQUAL_STRING("bus_sda_bajo", codigo_bus_de(lineas(M, S)));
  TEST_ASSERT_EQUAL_STRING("bus_scl_bajo", codigo_bus_de(lineas(S, M)));
}

void test_mensaje_del_scl_desconectado_nombra_la_linea_y_el_gpio() {
  // El caso del 2026-12-03: SDA llega al pull-up del módulo, SCL no tiene nada detrás.
  const std::string m = mensaje_bus(lineas(EstadoLinea::Bien, EstadoLinea::SinSubida), 21, 22);
  TEST_ASSERT_EQUAL_STRING(
      "El SCL (GPIO22) no tiene nada conectado (sin resistencia de subida): revisa el cable "
      "SCL y la masa común",
      m.c_str());
  TEST_ASSERT_FALSE(contiene(m, "SDA"));
}

void test_mensaje_de_una_linea_a_masa_no_habla_de_resistencias() {
  const std::string m = mensaje_bus(lineas(EstadoLinea::Baja, EstadoLinea::Bien), 21, 22);
  TEST_ASSERT_EQUAL_STRING(
      "El SDA (GPIO21) está sujeto a masa: busca un corto con GND o un sensor sin 3V3 que lo "
      "retiene",
      m.c_str());
  TEST_ASSERT_FALSE(contiene(m, "subida"));
}

void test_mensaje_de_las_dos_lineas() {
  std::string m = mensaje_bus(lineas(EstadoLinea::SinSubida, EstadoLinea::SinSubida), 21, 22);
  TEST_ASSERT_TRUE(contiene(m, "Ni el SDA (GPIO21) ni el SCL (GPIO22)"));
  TEST_ASSERT_TRUE(contiene(m, "sin resistencias de subida"));
  m = mensaje_bus(lineas(EstadoLinea::Baja, EstadoLinea::Baja), 21, 22);
  TEST_ASSERT_TRUE(contiene(m, "El SDA (GPIO21) y el SCL (GPIO22) están sujetos a masa"));
  // Mezcla: las dos frases, primero la línea sujeta a masa.
  m = mensaje_bus(lineas(EstadoLinea::SinSubida, EstadoLinea::Baja), 4, 5);
  TEST_ASSERT_TRUE(contiene(m, "El SCL (GPIO5) está sujeto a masa"));
  TEST_ASSERT_TRUE(contiene(m, "El SDA (GPIO4) no tiene nada conectado"));
  TEST_ASSERT_TRUE(m.find("SCL (GPIO5)") < m.find("SDA (GPIO4)"));
  TEST_ASSERT_EQUAL_STRING("", mensaje_bus(LineasBus(), 21, 22).c_str());
}

void test_seguimiento_guarda_desde_cuando_y_se_borra_al_responder() {
  DiagnosticoBus bus;
  LineasBus l;
  uint32_t desde = 0;
  TEST_ASSERT_FALSE(bus.fallo(l, desde));

  bus.medido(lineas(EstadoLinea::Bien, EstadoLinea::SinSubida), 20);
  TEST_ASSERT_TRUE(bus.fallo(l, desde));
  TEST_ASSERT_EQUAL(20, desde);
  TEST_ASSERT_TRUE(l.scl == EstadoLinea::SinSubida);

  // Otra medida mala, distinta: cambian las líneas, no el comienzo de la racha.
  bus.medido(lineas(EstadoLinea::Baja, EstadoLinea::SinSubida), 50);
  TEST_ASSERT_TRUE(bus.fallo(l, desde));
  TEST_ASSERT_EQUAL(20, desde);
  TEST_ASSERT_TRUE(l.sda == EstadoLinea::Baja);

  // Un sensor contesta: el fallo desaparece sin reiniciar.
  bus.responde();
  TEST_ASSERT_FALSE(bus.fallo(l, desde));
  TEST_ASSERT_FALSE(bus.hay_fallo());
  TEST_ASSERT_TRUE(bus.lineas().bien());

  // Una racha nueva empieza a contar de nuevo.
  bus.medido(lineas(EstadoLinea::Baja, EstadoLinea::Bien), 300);
  TEST_ASSERT_TRUE(bus.fallo(l, desde));
  TEST_ASSERT_EQUAL(300, desde);
}

void test_seguimiento_una_medida_buena_tambien_borra_el_fallo() {
  // Las líneas vuelven a estar bien pero los sensores aún no han contestado (o es que
  // están rotos): ya no es un fallo de bus.
  DiagnosticoBus bus;
  bus.medido(lineas(EstadoLinea::SinSubida, EstadoLinea::SinSubida), 20);
  TEST_ASSERT_TRUE(bus.hay_fallo());
  bus.medido(LineasBus(), 50);
  TEST_ASSERT_FALSE(bus.hay_fallo());
}

void test_estado_el_fallo_de_bus_va_delante_de_los_sin_respuesta() {
  Instantanea foto = foto_sin_sensores(60);
  foto.bus.medido(lineas(EstadoLinea::Bien, EstadoLinea::SinSubida), 20);
  JsonDocument d;
  estado_a_json(foto, d.to<JsonObject>());
  JsonArrayConst fallos = d["fallos"];
  TEST_ASSERT_EQUAL(3, fallos.size());
  TEST_ASSERT_EQUAL_STRING("bus", fallos[0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("bus_scl_sin_subida", fallos[0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(
      "El SCL (GPIO22) no tiene nada conectado (sin resistencia de subida): revisa el cable "
      "SCL y la masa común",
      fallos[0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL(20, fallos[0]["desde_s"].as<int>());
  // Los de los sensores siguen: es por ellos por lo que `ok` va a false.
  TEST_ASSERT_EQUAL_STRING("sht45", fallos[1]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_respuesta", fallos[1]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("scd40", fallos[2]["sensor"].as<const char*>());
  TEST_ASSERT_FALSE(d["sensores"]["sht45"]["ok"].as<bool>());
}

void test_estado_distingue_sujeta_a_masa_de_sin_subida() {
  Instantanea foto = foto_sin_sensores(60);
  foto.bus.medido(lineas(EstadoLinea::Baja, EstadoLinea::Bien), 20);
  JsonDocument d;
  estado_a_json(foto, d.to<JsonObject>());
  TEST_ASSERT_EQUAL_STRING("bus_sda_bajo", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_TRUE(contiene(d["fallos"][0]["mensaje"].as<std::string>(), "SDA (GPIO21)"));
}

void test_estado_sin_fallo_de_bus_no_cambia() {
  // Sensores caídos con las líneas bien (o sin medir todavía): solo sus sin_respuesta.
  Instantanea foto = foto_sin_sensores(60);
  JsonDocument d;
  estado_a_json(foto, d.to<JsonObject>());
  TEST_ASSERT_EQUAL(2, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("sht45", d["fallos"][0]["sensor"].as<const char*>());

  // Y al volver el bus, la entrada desaparece.
  foto.bus.medido(lineas(EstadoLinea::Bien, EstadoLinea::SinSubida), 20);
  foto.bus.responde();
  JsonDocument d2;
  estado_a_json(foto, d2.to<JsonObject>());
  TEST_ASSERT_EQUAL(2, d2["fallos"].size());
}

void test_escaneo_toca_la_primera_vez_y_despues_una_vez_por_minuto() {
  EscaneoI2c escaneo;
  TEST_ASSERT_FALSE(escaneo.hecho());
  TEST_ASSERT_FALSE(escaneo.completo());
  TEST_ASSERT_TRUE(escaneo.toca(0));
  TEST_ASSERT_TRUE(escaneo.toca(500));
  escaneo.empezar(500);
  escaneo.terminar(true);
  TEST_ASSERT_TRUE(escaneo.hecho());
  TEST_ASSERT_FALSE(escaneo.toca(500));
  TEST_ASSERT_FALSE(escaneo.toca(500 + PERIODO_ESCANEO_I2C_S - 1));
  TEST_ASSERT_TRUE(escaneo.toca(500 + PERIODO_ESCANEO_I2C_S));
  TEST_ASSERT_EQUAL_UINT32(59, escaneo.edad_s(559));
  // Uno que no se pudo completar tampoco se repite antes del minuto.
  escaneo.empezar(560);
  escaneo.terminar(false);
  TEST_ASSERT_FALSE(escaneo.toca(600));
  TEST_ASSERT_TRUE(escaneo.toca(620));
}

void test_escaneo_guarda_las_direcciones_ordenadas_y_olvida_las_del_anterior() {
  EscaneoI2c escaneo;
  escaneo.empezar(10);
  escaneo.responde(0x62);
  escaneo.responde(0x44);
  escaneo.responde(0x44);  // repetida: una sola vez
  // Hasta terminar() no cuenta como completo.
  TEST_ASSERT_FALSE(escaneo.completo());
  escaneo.terminar(true);
  TEST_ASSERT_TRUE(escaneo.completo());
  std::vector<uint8_t> lista = escaneo.direcciones();
  TEST_ASSERT_EQUAL(2, lista.size());
  TEST_ASSERT_EQUAL_HEX8(0x44, lista[0]);
  TEST_ASSERT_EQUAL_HEX8(0x62, lista[1]);
  TEST_ASSERT_TRUE(escaneo.respondio(0x44));
  TEST_ASSERT_FALSE(escaneo.respondio(0x45));

  escaneo.empezar(80);
  escaneo.responde(0x62);
  escaneo.terminar(false);
  TEST_ASSERT_FALSE(escaneo.completo());
  TEST_ASSERT_FALSE(escaneo.respondio(0x44));
  TEST_ASSERT_EQUAL(1, escaneo.direcciones().size());
}

void test_escaneo_ignora_las_direcciones_reservadas_y_las_que_no_existen() {
  EscaneoI2c escaneo;
  escaneo.empezar(0);
  for (int d = 0; d < 256; d++) escaneo.responde(static_cast<uint8_t>(d));
  escaneo.terminar(true);
  std::vector<uint8_t> lista = escaneo.direcciones();
  TEST_ASSERT_EQUAL(I2C_ULTIMA_DIRECCION - I2C_PRIMERA_DIRECCION + 1, lista.size());
  TEST_ASSERT_EQUAL_HEX8(I2C_PRIMERA_DIRECCION, lista.front());
  TEST_ASSERT_EQUAL_HEX8(I2C_ULTIMA_DIRECCION, lista.back());
  TEST_ASSERT_FALSE(escaneo.respondio(0x00));
  TEST_ASSERT_FALSE(escaneo.respondio(0x78));
  TEST_ASSERT_FALSE(escaneo.respondio(0xFF));
}

void test_escaneo_aguanta_el_desbordamiento_del_reloj() {
  EscaneoI2c escaneo;
  escaneo.empezar(UINT32_MAX - 10);
  escaneo.terminar(true);
  TEST_ASSERT_FALSE(escaneo.toca(UINT32_MAX));
  TEST_ASSERT_FALSE(escaneo.toca(20));  // han pasado 31 s
  TEST_ASSERT_TRUE(escaneo.toca(49));   // 60 s
  TEST_ASSERT_EQUAL_UINT32(31, escaneo.edad_s(20));
}

void test_texto_de_una_direccion_i2c() {
  TEST_ASSERT_EQUAL_STRING("0x44", texto_direccion_i2c(0x44).c_str());
  TEST_ASSERT_EQUAL_STRING("0x08", texto_direccion_i2c(0x08).c_str());
  TEST_ASSERT_EQUAL_STRING("0x6F", texto_direccion_i2c(0x6F).c_str());
}

void test_seguimiento_cuenta_las_veces_que_se_libera_el_bus() {
  DiagnosticoBus bus;
  TEST_ASSERT_EQUAL_UINT32(0, bus.recuperaciones());
  bus.recuperado();
  LineasBus mal;
  mal.sda = EstadoLinea::Baja;
  bus.medido(mal, 10);
  TEST_ASSERT_EQUAL_UINT32(1, bus.recuperaciones());
  // Que un sensor vuelva a contestar borra el fallo, no la cuenta.
  bus.responde();
  TEST_ASSERT_FALSE(bus.hay_fallo());
  TEST_ASSERT_EQUAL_UINT32(1, bus.recuperaciones());
  // Tampoco la borra una medida con las dos líneas bien.
  bus.recuperado();
  bus.medido(LineasBus(), 20);
  TEST_ASSERT_EQUAL_UINT32(2, bus.recuperaciones());
  // Y contar no cambia el diagnóstico.
  bus.medido(mal, 30);
  bus.recuperado();
  LineasBus lineas;
  uint32_t desde = 0;
  TEST_ASSERT_TRUE(bus.fallo(lineas, desde));
  TEST_ASSERT_EQUAL_UINT32(30, desde);
  TEST_ASSERT_TRUE(lineas == mal);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_linea_con_resistencia_de_subida_esta_bien);
  RUN_TEST(test_linea_que_no_sube_ni_con_el_pull_up_esta_sujeta_a_masa);
  RUN_TEST(test_linea_que_sigue_al_pull_interno_no_tiene_resistencia_de_subida);
  RUN_TEST(test_codigo_de_cada_combinacion);
  RUN_TEST(test_mensaje_del_scl_desconectado_nombra_la_linea_y_el_gpio);
  RUN_TEST(test_mensaje_de_una_linea_a_masa_no_habla_de_resistencias);
  RUN_TEST(test_mensaje_de_las_dos_lineas);
  RUN_TEST(test_seguimiento_guarda_desde_cuando_y_se_borra_al_responder);
  RUN_TEST(test_seguimiento_una_medida_buena_tambien_borra_el_fallo);
  RUN_TEST(test_seguimiento_cuenta_las_veces_que_se_libera_el_bus);
  RUN_TEST(test_estado_el_fallo_de_bus_va_delante_de_los_sin_respuesta);
  RUN_TEST(test_estado_distingue_sujeta_a_masa_de_sin_subida);
  RUN_TEST(test_estado_sin_fallo_de_bus_no_cambia);
  RUN_TEST(test_escaneo_toca_la_primera_vez_y_despues_una_vez_por_minuto);
  RUN_TEST(test_escaneo_guarda_las_direcciones_ordenadas_y_olvida_las_del_anterior);
  RUN_TEST(test_escaneo_ignora_las_direcciones_reservadas_y_las_que_no_existen);
  RUN_TEST(test_escaneo_aguanta_el_desbordamiento_del_reloj);
  RUN_TEST(test_texto_de_una_direccion_i2c);
  return UNITY_END();
}
