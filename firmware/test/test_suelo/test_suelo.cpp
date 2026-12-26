// Sondas de humedad del suelo: el filtro de la ráfaga, la calibración de dos puntos, la detección
// de una sonda suelta o con una lectura imposible y el ritmo de medir sin bloquear.
#include <unity.h>

#include "suelo.h"

using namespace setops;

namespace {

const CalibracionSuelo CAL = {2700, 1300};
SondaSuelo sonda;

// Da vueltas de loop() cada 2 ms de `desde_ms` a `hasta_ms` con el pin a esa tensión. Devuelve
// cuántas muestras ha pedido.
int dar_vueltas(uint32_t desde_ms, uint32_t hasta_ms, int mv) {
  int pedidas = 0;
  for (uint32_t t = desde_ms; t < hasta_ms; t += 2) {
    if (!sonda.atender(true, t, t / 1000)) continue;
    pedidas++;
    sonda.muestra(mv, t / 1000);
  }
  return pedidas;
}

CodigoFallo filtrar(int base, int zumbido, int picos, int& mediana) {
  int m[suelo::MUESTRAS];
  for (int i = 0; i < suelo::MUESTRAS; i++) m[i] = base + (i % 2 ? zumbido : -zumbido);
  for (int i = 0; i < picos; i++) m[i * 3] = 3150;
  return filtrar_suelo(m, mediana);
}

CalibracionesSuelo unas() {
  CalibracionesSuelo c;
  c.sondas[0] = CAL;
  return c;
}

bool combinar(const char* json, CalibracionesSuelo& nuevas, std::vector<DetalleError>& errores) {
  JsonDocument d;
  deserializeJson(d, json);
  return combinar_calibraciones(unas(), d.as<JsonObjectConst>(), nuevas, errores);
}

void espera_fallo(uint32_t ahora_s, CodigoFallo esperado) {
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(ahora_s));
  TEST_ASSERT_TRUE(sonda.seguimiento().fallo_activo(ahora_s, codigo, desde));
  TEST_ASSERT_TRUE(codigo == esperado);
  double pct = -1;
  TEST_ASSERT_FALSE(sonda.humedad_pct(ahora_s, pct));
  TEST_ASSERT_EQUAL_DOUBLE(-1, pct);
}

}  // namespace

void setUp() { sonda = SondaSuelo(); }
void tearDown() {}

void test_la_mediana_quita_los_picos() {
  int mediana = 0;
  TEST_ASSERT_TRUE(filtrar(2000, 20, 0, mediana) == CodigoFallo::Ninguno);
  TEST_ASSERT_INT_WITHIN(20, 2000, mediana);
  // Dos picos de la WiFi no mueven la medida ni la dan por mala.
  TEST_ASSERT_TRUE(filtrar(2000, 20, 2, mediana) == CodigoFallo::Ninguno);
  TEST_ASSERT_INT_WITHIN(20, 2000, mediana);
}

void test_lecturas_que_no_son_de_una_sonda() {
  int mediana = 0;
  // Suelta, con la resistencia a masa: el ADC no baja de unos 142 mV.
  TEST_ASSERT_TRUE(filtrar(142, 0, 0, mediana) == CodigoFallo::SinRespuesta);
  TEST_ASSERT_EQUAL(142, mediana);
  TEST_ASSERT_TRUE(filtrar(suelo::MINIMA_MV - 1, 0, 0, mediana) == CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(filtrar(suelo::MINIMA_MV, 0, 0, mediana) == CodigoFallo::Ninguno);
  // Al aire, sin la resistencia: la mediana parece buena, pero se mueve demasiado.
  TEST_ASSERT_TRUE(filtrar(1500, 400, 0, mediana) == CodigoFallo::SinRespuesta);
  // En corto con 3V3.
  TEST_ASSERT_TRUE(filtrar(suelo::MAXIMA_MV, 0, 0, mediana) == CodigoFallo::Ninguno);
  TEST_ASSERT_TRUE(filtrar(3150, 0, 0, mediana) == CodigoFallo::FueraDeRango);
}

void test_el_porcentaje_sale_de_los_dos_puntos() {
  TEST_ASSERT_EQUAL_DOUBLE(0.0, humedad_suelo(2700, CAL));
  TEST_ASSERT_EQUAL_DOUBLE(100.0, humedad_suelo(1300, CAL));
  TEST_ASSERT_EQUAL_DOUBLE(50.0, humedad_suelo(2000, CAL));
  TEST_ASSERT_EQUAL_DOUBLE(33.4, humedad_suelo(2233, CAL));
  // Un poco fuera se queda en el extremo; mucho, es imposible (el margen son 350 mV).
  TEST_ASSERT_EQUAL_DOUBLE(0.0, humedad_suelo(2900, CAL));
  TEST_ASSERT_EQUAL_DOUBLE(100.0, humedad_suelo(1200, CAL));
  TEST_ASSERT_FALSE(lectura_imposible(3050, CAL));
  TEST_ASSERT_TRUE(lectura_imposible(3051, CAL));
  TEST_ASSERT_FALSE(lectura_imposible(950, CAL));
  TEST_ASSERT_TRUE(lectura_imposible(949, CAL));
  TEST_ASSERT_FALSE(lectura_imposible(3051, CalibracionSuelo()));
}

void test_mide_en_rafagas_cada_cinco_segundos_sin_bloquear() {
  sonda.calibrar(CAL, 0);
  // La primera ráfaga empieza al arrancar: 15 muestras a 5 ms o más.
  TEST_ASSERT_TRUE(sonda.atender(true, 1000, 1));
  sonda.muestra(2000, 1);
  TEST_ASSERT_FALSE(sonda.atender(true, 1000 + suelo::MUESTRA_MS - 1, 1));
  TEST_ASSERT_EQUAL(suelo::MUESTRAS - 1, dar_vueltas(1006, 6000, 2000));
  double pct = 0;
  TEST_ASSERT_TRUE(sonda.humedad_pct(6, pct));
  TEST_ASSERT_EQUAL_DOUBLE(50.0, pct);
  TEST_ASSERT_EQUAL(suelo::MUESTRAS, dar_vueltas(6000, 11000, 2000));
}

void test_una_sonda_que_se_suelta_falla_y_vuelve_sola() {
  sonda.calibrar(CAL, 0);
  dar_vueltas(0, 10000, 2000);
  double pct = 0;
  TEST_ASSERT_TRUE(sonda.humedad_pct(10, pct));
  // Una medida mala suelta no la da por caída y vale la última buena; la tercera seguida, sí.
  dar_vueltas(10000, 15000, 142);
  TEST_ASSERT_TRUE(sonda.humedad_pct(15, pct));
  TEST_ASSERT_EQUAL_DOUBLE(50.0, pct);
  dar_vueltas(15000, 21000, 142);
  espera_fallo(21, CodigoFallo::SinRespuesta);
  int mv = 0;
  TEST_ASSERT_TRUE(sonda.lectura_mv(mv));
  TEST_ASSERT_EQUAL(142, mv);
  dar_vueltas(21000, 26000, 1300);
  TEST_ASSERT_TRUE(sonda.humedad_pct(26, pct));
  TEST_ASSERT_EQUAL_DOUBLE(100.0, pct);
}

void test_lejos_de_su_calibracion_es_un_fallo_y_no_un_porcentaje() {
  sonda.calibrar(CAL, 0);
  dar_vueltas(0, 16000, 700);
  espera_fallo(16, CodigoFallo::FueraDeRango);
}

void test_sin_calibrar_esta_bien_pero_no_tiene_porcentaje() {
  dar_vueltas(0, 1000, 2000);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(1));
  double pct = 0;
  TEST_ASSERT_FALSE(sonda.humedad_pct(1, pct));
}

void test_recalibrar_descarta_la_lectura_y_mide_ya() {
  sonda.calibrar(CAL, 0);
  dar_vueltas(0, 16000, 700);
  espera_fallo(16, CodigoFallo::FueraDeRango);
  sonda.calibrar({2000, 700}, 16);
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(16));
  double pct = 0;
  TEST_ASSERT_FALSE(sonda.humedad_pct(16, pct));
  dar_vueltas(16000, 16200, 700);
  TEST_ASSERT_TRUE(sonda.humedad_pct(16, pct));
  TEST_ASSERT_EQUAL_DOUBLE(100.0, pct);
  // Poner la misma no la interrumpe.
  sonda.calibrar({2000, 700}, 16);
  TEST_ASSERT_TRUE(sonda.humedad_pct(16, pct));
}

void test_sin_pin_no_mide_ni_falla() {
  sonda.calibrar(CAL, 0);
  for (uint32_t t = 0; t < 60000; t += 50) TEST_ASSERT_FALSE(sonda.atender(false, t, t / 1000));
  TEST_ASSERT_FALSE(sonda.instalada());
  TEST_ASSERT_EQUAL_UINT32(0, sonda.seguimiento().fallos_totales());
  TEST_ASSERT_TRUE(sonda.calibracion() == CAL);
}

void test_aguanta_el_desbordamiento_de_millis() {
  const uint32_t inicio = UINT32_MAX - 20;
  int pedidas = 0;
  for (uint32_t i = 0; i < 400; i += 2) {
    if (!sonda.atender(true, inicio + i, 4294967)) continue;
    pedidas++;
    sonda.muestra(2000, 4294967);
  }
  TEST_ASSERT_EQUAL(suelo::MUESTRAS, pedidas);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(4294967));
}

void test_combinar_calibraciones() {
  CalibracionesSuelo nuevas;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"suelo_2\":{\"seco_mv\":2500,\"mojado_mv\":1100}}", nuevas, errores));
  TEST_ASSERT_TRUE(nuevas.sondas[0] == CAL);
  TEST_ASSERT_EQUAL(2500, nuevas.sondas[1].seco_mv);
  TEST_ASSERT_TRUE(combinar("{\"suelo_1\":null}", nuevas, errores));
  TEST_ASSERT_FALSE(nuevas.sondas[0].hecha());

  struct {
    const char* json;
    const char* campo;
  } const malos[] = {
      {"{}", "suelo_1"},
      {"{\"suelo_3\":null}", "suelo_3"},
      {"{\"suelo_1\":2500}", "suelo_1"},
      {"{\"suelo_1\":{\"seco_mv\":2500}}", "suelo_1.mojado_mv"},
      {"{\"suelo_1\":{\"mojado_mv\":1200}}", "suelo_1.seco_mv"},
      {"{\"suelo_1\":{\"seco_mv\":2500.5,\"mojado_mv\":1200}}", "suelo_1.seco_mv"},
      {"{\"suelo_1\":{\"seco_mv\":true,\"mojado_mv\":1200}}", "suelo_1.seco_mv"},
      {"{\"suelo_1\":{\"seco_mv\":3001,\"mojado_mv\":1200}}", "suelo_1.seco_mv"},
      {"{\"suelo_1\":{\"seco_mv\":2500,\"mojado_mv\":299}}", "suelo_1.mojado_mv"},
      {"{\"suelo_1\":{\"seco_mv\":2500,\"mojado_mv\":1200,\"ph\":7}}", "suelo_1.ph"},
      // La sonda no se metió en el agua, o los puntos van al revés.
      {"{\"suelo_1\":{\"seco_mv\":2500,\"mojado_mv\":2201}}", "suelo_1"},
      {"{\"suelo_1\":{\"seco_mv\":1200,\"mojado_mv\":2500}}", "suelo_1"},
  };
  for (const auto& malo : malos) {
    errores.clear();
    nuevas = unas();
    TEST_ASSERT_FALSE_MESSAGE(combinar(malo.json, nuevas, errores), malo.json);
    TEST_ASSERT_TRUE_MESSAGE(nuevas == unas(), malo.json);
    TEST_ASSERT_EQUAL_MESSAGE(1, errores.size(), malo.json);
    TEST_ASSERT_EQUAL_STRING_MESSAGE(malo.campo, errores[0].campo.c_str(), malo.json);
  }
}

void test_calibracion_guardada_ida_y_vuelta() {
  const std::string texto = serializar_calibraciones(unas());
  TEST_ASSERT_EQUAL_STRING("{\"suelo_1\":{\"seco_mv\":2700,\"mojado_mv\":1300},\"suelo_2\":null}",
                           texto.c_str());
  CalibracionesSuelo leidas;
  TEST_ASSERT_TRUE(calibraciones_desde_texto(texto, leidas));
  TEST_ASSERT_TRUE(leidas == unas());
  // Lo que no vale queda sin calibrar, nunca con un porcentaje falso.
  TEST_ASSERT_FALSE(calibraciones_desde_texto("[]", leidas));
  TEST_ASSERT_TRUE(calibraciones_desde_texto(
      "{\"suelo_1\":{\"seco_mv\":1300,\"mojado_mv\":2700},\"suelo_2\":7}", leidas));
  TEST_ASSERT_TRUE(leidas == CalibracionesSuelo());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_la_mediana_quita_los_picos);
  RUN_TEST(test_lecturas_que_no_son_de_una_sonda);
  RUN_TEST(test_el_porcentaje_sale_de_los_dos_puntos);
  RUN_TEST(test_mide_en_rafagas_cada_cinco_segundos_sin_bloquear);
  RUN_TEST(test_una_sonda_que_se_suelta_falla_y_vuelve_sola);
  RUN_TEST(test_lejos_de_su_calibracion_es_un_fallo_y_no_un_porcentaje);
  RUN_TEST(test_sin_calibrar_esta_bien_pero_no_tiene_porcentaje);
  RUN_TEST(test_recalibrar_descarta_la_lectura_y_mide_ya);
  RUN_TEST(test_sin_pin_no_mide_ni_falla);
  RUN_TEST(test_aguanta_el_desbordamiento_de_millis);
  RUN_TEST(test_combinar_calibraciones);
  RUN_TEST(test_calibracion_guardada_ida_y_vuelta);
  return UNITY_END();
}
