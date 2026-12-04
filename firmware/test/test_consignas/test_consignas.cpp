// Consignas: valores de fábrica, rangos, reglas entre campos y cambios parciales.
#include <unity.h>

#include <string>
#include <vector>

#include "consignas.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

// Aplica un PUT parcial sobre las de fábrica.
bool aplicar(const char* json, Consignas& resultado, std::vector<DetalleError>& errores) {
  JsonDocument documento;
  TEST_ASSERT_TRUE(deserializeJson(documento, json) == DeserializationError::Ok);
  return combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(), resultado,
                            errores);
}

bool tiene_error(const std::vector<DetalleError>& errores, const char* campo,
                 const char* motivo) {
  for (const DetalleError& e : errores) {
    if (e.campo == campo && e.motivo == motivo) return true;
  }
  return false;
}

void espera_error(const char* json, const char* campo, const char* motivo) {
  Consignas resultado = consignas_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE_MESSAGE(aplicar(json, resultado, errores), json);
  if (!tiene_error(errores, campo, motivo)) {
    std::string texto = std::string("falta el error ") + campo + ": " + motivo + ". Hay:";
    for (const DetalleError& e : errores) texto += " [" + e.campo + ": " + e.motivo + "]";
    TEST_FAIL_MESSAGE(texto.c_str());
  }
}

}  // namespace

void test_fabrica_serializa_como_el_contrato() {
  TEST_ASSERT_EQUAL_STRING(
      "{\"humedad\":{\"objetivo_pct\":90,\"banda_pct\":5,\"rafaga_s\":120,\"reposo_s\":0},"
      "\"co2\":{\"maximo_ppm\":800},"
      "\"temperatura\":{\"objetivo_c\":21,\"banda_c\":1.5},"
      "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60},"
      "\"tiempos_maximos\":{\"atomizadores_s\":120,\"ventilador_s\":900,"
      "\"calentador_s\":600,\"pausa_s\":300}}",
      serializar_consignas(consignas_de_fabrica()).c_str());
}

void test_fabrica_es_valida() {
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_consignas(consignas_de_fabrica(), errores));
  TEST_ASSERT_EQUAL(0, errores.size());
}

void test_cambio_parcial_conserva_el_resto() {
  Consignas c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(
      aplicar("{\"humedad\":{\"objetivo_pct\":92},\"renovacion\":{\"periodo_s\":600}}", c,
              errores));
  TEST_ASSERT_EQUAL_DOUBLE(92, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(5, c.humedad_banda_pct);
  TEST_ASSERT_EQUAL(600, c.renovacion_periodo_s);
  TEST_ASSERT_EQUAL(60, c.renovacion_duracion_s);
  TEST_ASSERT_EQUAL(800, c.co2_maximo_ppm);
}

void test_objeto_vacio_no_cambia_nada() {
  Consignas c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{}", c, errores));
  TEST_ASSERT_EQUAL_STRING(serializar_consignas(consignas_de_fabrica()).c_str(),
                           serializar_consignas(c).c_str());
}

void test_ejemplo_de_rechazo_del_contrato() {
  Consignas c = consignas_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(aplicar("{\"humedad\":{\"objetivo_pct\":97,\"banda_pct\":4},"
                            "\"tiempos_maximos\":{\"calentador_s\":3600}}",
                            c, errores));
  TEST_ASSERT_EQUAL(2, errores.size());
  TEST_ASSERT_TRUE(tiene_error(errores, "humedad",
                               "objetivo_pct + banda_pct debe ser como mucho 99 (es 101)"));
  TEST_ASSERT_TRUE(
      tiene_error(errores, "tiempos_maximos.calentador_s", "debe estar entre 60 y 1800"));
  // Todo o nada: el resultado no se toca.
  TEST_ASSERT_EQUAL_DOUBLE(90, c.humedad_objetivo_pct);
}

void test_rangos_de_cada_campo() {
  espera_error("{\"humedad\":{\"objetivo_pct\":59.5}}", "humedad.objetivo_pct",
               "debe estar entre 60 y 98");
  espera_error("{\"humedad\":{\"objetivo_pct\":98.5}}", "humedad.objetivo_pct",
               "debe estar entre 60 y 98");
  espera_error("{\"humedad\":{\"banda_pct\":0.5}}", "humedad.banda_pct",
               "debe estar entre 1 y 10");
  espera_error("{\"humedad\":{\"banda_pct\":10.5}}", "humedad.banda_pct",
               "debe estar entre 1 y 10");
  espera_error("{\"co2\":{\"maximo_ppm\":399}}", "co2.maximo_ppm", "debe estar entre 400 y 5000");
  espera_error("{\"co2\":{\"maximo_ppm\":5001}}", "co2.maximo_ppm",
               "debe estar entre 400 y 5000");
  espera_error("{\"temperatura\":{\"objetivo_c\":9.9}}", "temperatura.objetivo_c",
               "debe estar entre 10 y 30");
  espera_error("{\"temperatura\":{\"objetivo_c\":30.1}}", "temperatura.objetivo_c",
               "debe estar entre 10 y 30");
  espera_error("{\"temperatura\":{\"banda_c\":0.4}}", "temperatura.banda_c",
               "debe estar entre 0.5 y 5");
  espera_error("{\"temperatura\":{\"banda_c\":5.1}}", "temperatura.banda_c",
               "debe estar entre 0.5 y 5");
  espera_error("{\"renovacion\":{\"periodo_s\":59}}", "renovacion.periodo_s",
               "debe estar entre 60 y 7200");
  espera_error("{\"renovacion\":{\"periodo_s\":7201}}", "renovacion.periodo_s",
               "debe estar entre 60 y 7200");
  espera_error("{\"renovacion\":{\"duracion_s\":9}}", "renovacion.duracion_s",
               "debe estar entre 10 y 600");
  espera_error("{\"renovacion\":{\"duracion_s\":601}}", "renovacion.duracion_s",
               "debe estar entre 10 y 600");
  espera_error("{\"tiempos_maximos\":{\"atomizadores_s\":9}}", "tiempos_maximos.atomizadores_s",
               "debe estar entre 10 y 600");
  espera_error("{\"tiempos_maximos\":{\"atomizadores_s\":601}}",
               "tiempos_maximos.atomizadores_s", "debe estar entre 10 y 600");
  espera_error("{\"tiempos_maximos\":{\"ventilador_s\":29}}", "tiempos_maximos.ventilador_s",
               "debe estar entre 30 y 3600");
  espera_error("{\"tiempos_maximos\":{\"ventilador_s\":3601}}", "tiempos_maximos.ventilador_s",
               "debe estar entre 30 y 3600");
  espera_error("{\"tiempos_maximos\":{\"calentador_s\":59}}", "tiempos_maximos.calentador_s",
               "debe estar entre 60 y 1800");
  espera_error("{\"tiempos_maximos\":{\"calentador_s\":1801}}", "tiempos_maximos.calentador_s",
               "debe estar entre 60 y 1800");
  espera_error("{\"tiempos_maximos\":{\"pausa_s\":29}}", "tiempos_maximos.pausa_s",
               "debe estar entre 30 y 1800");
  espera_error("{\"tiempos_maximos\":{\"pausa_s\":1801}}", "tiempos_maximos.pausa_s",
               "debe estar entre 30 y 1800");
}

void test_limites_incluidos() {
  Consignas c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"objetivo_pct\":60,\"banda_pct\":10},"
                           "\"co2\":{\"maximo_ppm\":5000},"
                           "\"temperatura\":{\"objetivo_c\":30,\"banda_c\":2},"
                           "\"renovacion\":{\"periodo_s\":7200,\"duracion_s\":600},"
                           "\"tiempos_maximos\":{\"atomizadores_s\":600,\"ventilador_s\":3600,"
                           "\"calentador_s\":1800,\"pausa_s\":1800}}",
                           c, errores));
  TEST_ASSERT_EQUAL(1800, c.max_calentador_s);
  // 98 + 1 = 99 justo en el límite de la regla.
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"objetivo_pct\":98,\"banda_pct\":1}}", c, errores));
}

void test_reglas_entre_campos() {
  espera_error("{\"humedad\":{\"objetivo_pct\":95,\"banda_pct\":4.5}}", "humedad",
               "objetivo_pct + banda_pct debe ser como mucho 99 (es 99.5)");
  espera_error("{\"temperatura\":{\"objetivo_c\":30,\"banda_c\":2.1}}", "temperatura",
               "objetivo_c + banda_c debe ser como mucho 32 (es 32.1)");
  espera_error("{\"renovacion\":{\"periodo_s\":60,\"duracion_s\":60}}", "renovacion",
               "duracion_s debe ser menor que periodo_s (60)");
  espera_error("{\"tiempos_maximos\":{\"ventilador_s\":30}}", "renovacion.duracion_s",
               "debe ser como mucho tiempos_maximos.ventilador_s (30)");
}

void test_regla_que_se_rompe_con_un_cambio_parcial() {
  // La banda de fábrica es 5: subir solo el objetivo a 95 da 100 > 99.
  espera_error("{\"humedad\":{\"objetivo_pct\":95}}", "humedad",
               "objetivo_pct + banda_pct debe ser como mucho 99 (es 100)");
}

void test_campos_desconocidos() {
  espera_error("{\"humedad\":{\"objetivo\":92}}", "humedad.objetivo", "campo desconocido");
  espera_error("{\"luz\":{\"horas\":12}}", "luz", "campo desconocido");
}

void test_tipos_incorrectos() {
  espera_error("{\"humedad\":{\"objetivo_pct\":\"92\"}}", "humedad.objetivo_pct",
               "debe ser un número");
  espera_error("{\"humedad\":{\"objetivo_pct\":null}}", "humedad.objetivo_pct",
               "debe ser un número");
  espera_error("{\"humedad\":{\"objetivo_pct\":true}}", "humedad.objetivo_pct",
               "debe ser un número");
  espera_error("{\"co2\":{\"maximo_ppm\":\"800\"}}", "co2.maximo_ppm",
               "debe ser un número entero");
  espera_error("{\"co2\":{\"maximo_ppm\":800.5}}", "co2.maximo_ppm",
               "debe ser un número entero");
  espera_error("{\"humedad\":92}", "humedad", "debe ser un objeto");
  espera_error("{\"humedad\":[92]}", "humedad", "debe ser un objeto");
}

void test_entero_escrito_con_punto_cero_vale() {
  Consignas c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"co2\":{\"maximo_ppm\":1000.0}}", c, errores));
  TEST_ASSERT_EQUAL(1000, c.co2_maximo_ppm);
}

void test_redondeo_al_paso() {
  Consignas c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"objetivo_pct\":91.3,\"banda_pct\":2.26},"
                           "\"temperatura\":{\"objetivo_c\":21.44,\"banda_c\":1.26}}",
                           c, errores));
  TEST_ASSERT_EQUAL_DOUBLE(91.5, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(2.5, c.humedad_banda_pct);
  TEST_ASSERT_EQUAL_DOUBLE(21.4, c.temperatura_objetivo_c);
  TEST_ASSERT_EQUAL_DOUBLE(1.3, c.temperatura_banda_c);
  TEST_ASSERT_EQUAL_STRING(
      "{\"humedad\":{\"objetivo_pct\":91.5,\"banda_pct\":2.5,\"rafaga_s\":120,\"reposo_s\":0},"
      "\"co2\":{\"maximo_ppm\":800},"
      "\"temperatura\":{\"objetivo_c\":21.4,\"banda_c\":1.3},"
      "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60},"
      "\"tiempos_maximos\":{\"atomizadores_s\":120,\"ventilador_s\":900,"
      "\"calentador_s\":600,\"pausa_s\":300}}",
      serializar_consignas(c).c_str());
}

void test_ida_y_vuelta_por_texto() {
  Consignas original;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"objetivo_pct\":87.5},\"co2\":{\"maximo_ppm\":1200},"
                           "\"temperatura\":{\"objetivo_c\":18.3}}",
                           original, errores));
  Consignas leidas = consignas_de_fabrica();
  TEST_ASSERT_TRUE(consignas_desde_texto(serializar_consignas(original), leidas));
  TEST_ASSERT_EQUAL_STRING(serializar_consignas(original).c_str(),
                           serializar_consignas(leidas).c_str());
}

void test_texto_guardado_corrupto_no_se_acepta() {
  Consignas c = consignas_de_fabrica();
  c.co2_maximo_ppm = 1234;
  TEST_ASSERT_FALSE(consignas_desde_texto("", c));
  TEST_ASSERT_FALSE(consignas_desde_texto("{\"humedad\":", c));
  TEST_ASSERT_FALSE(consignas_desde_texto("[1,2]", c));
  TEST_ASSERT_FALSE(consignas_desde_texto("{\"tiempos_maximos\":{\"calentador_s\":99999}}", c));
  TEST_ASSERT_EQUAL(1234, c.co2_maximo_ppm);
}

// --- Nebulización por ráfagas (`humedad.rafaga_s` y `humedad.reposo_s`) ---

void test_las_rafagas_de_fabrica_no_cambian_nada() {
  // Ráfaga igual al tiempo máximo de fábrica y sin reposo: niebla seguida, como siempre.
  Consignas c = consignas_de_fabrica();
  TEST_ASSERT_EQUAL(c.max_atomizadores_s, c.humedad_rafaga_s);
  TEST_ASSERT_EQUAL(0, c.humedad_reposo_s);
}

void test_rangos_de_rafaga_y_reposo() {
  espera_error("{\"humedad\":{\"rafaga_s\":4}}", "humedad.rafaga_s", "debe estar entre 5 y 600");
  espera_error("{\"humedad\":{\"rafaga_s\":601}}", "humedad.rafaga_s",
               "debe estar entre 5 y 600");
  espera_error("{\"humedad\":{\"rafaga_s\":10.5}}", "humedad.rafaga_s",
               "debe ser un número entero");
  espera_error("{\"humedad\":{\"reposo_s\":-1}}", "humedad.reposo_s",
               "debe estar entre 0 y 600");
  espera_error("{\"humedad\":{\"reposo_s\":601}}", "humedad.reposo_s",
               "debe estar entre 0 y 600");
  espera_error("{\"humedad\":{\"reposo_s\":\"30\"}}", "humedad.reposo_s",
               "debe ser un número entero");

  Consignas c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"rafaga_s\":5,\"reposo_s\":0}}", c, errores));
  TEST_ASSERT_EQUAL(5, c.humedad_rafaga_s);
  TEST_ASSERT_EQUAL(0, c.humedad_reposo_s);
  // Una ráfaga más larga que el tiempo máximo vale: manda el tiempo máximo.
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"rafaga_s\":600,\"reposo_s\":299}}", c, errores));
  TEST_ASSERT_EQUAL(600, c.humedad_rafaga_s);
  TEST_ASSERT_EQUAL(299, c.humedad_reposo_s);
  // El tope del reposo, con una pausa de seguridad que lo admite.
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"reposo_s\":600},"
                           "\"tiempos_maximos\":{\"pausa_s\":601}}",
                           c, errores));
  TEST_ASSERT_EQUAL(600, c.humedad_reposo_s);
  TEST_ASSERT_EQUAL(0, errores.size());
}

void test_el_reposo_tiene_que_ser_menor_que_la_pausa_de_seguridad() {
  // La pausa de fábrica es de 300 s.
  espera_error("{\"humedad\":{\"reposo_s\":300}}", "humedad.reposo_s",
               "debe ser menor que tiempos_maximos.pausa_s (300)");
  // También si lo que cambia es la pausa.
  espera_error("{\"humedad\":{\"reposo_s\":100},\"tiempos_maximos\":{\"pausa_s\":100}}",
               "humedad.reposo_s", "debe ser menor que tiempos_maximos.pausa_s (100)");
  Consignas con_reposo;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"reposo_s\":100}}", con_reposo, errores));
  JsonDocument documento;
  deserializeJson(documento, "{\"tiempos_maximos\":{\"pausa_s\":60}}");
  Consignas resultado = con_reposo;
  TEST_ASSERT_FALSE(combinar_consignas(con_reposo, documento.as<JsonObjectConst>(), resultado,
                                       errores));
  TEST_ASSERT_TRUE(tiene_error(errores, "humedad.reposo_s",
                               "debe ser menor que tiempos_maximos.pausa_s (60)"));
  TEST_ASSERT_EQUAL(300, resultado.max_pausa_s);

  // Un reposo fuera de rango da solo su error de rango, no además el de la regla.
  errores.clear();
  Consignas c;
  TEST_ASSERT_FALSE(aplicar("{\"humedad\":{\"reposo_s\":700}}", c, errores));
  TEST_ASSERT_EQUAL(1, errores.size());

  // Sin reposo (de fábrica), la pausa más corta sigue valiendo.
  errores.clear();
  TEST_ASSERT_TRUE(aplicar("{\"tiempos_maximos\":{\"pausa_s\":30}}", c, errores));
}

void test_consignas_guardadas_sin_rafagas_las_toman_de_fabrica() {
  // Lo que dejó en NVS un firmware anterior: sin `rafaga_s` ni `reposo_s`.
  Consignas c = consignas_de_fabrica();
  c.humedad_rafaga_s = 7;
  c.humedad_reposo_s = 7;
  TEST_ASSERT_TRUE(consignas_desde_texto(
      "{\"humedad\":{\"objetivo_pct\":87.5,\"banda_pct\":4},"
      "\"co2\":{\"maximo_ppm\":1200},"
      "\"temperatura\":{\"objetivo_c\":18,\"banda_c\":2},"
      "\"renovacion\":{\"periodo_s\":1200,\"duracion_s\":90},"
      "\"tiempos_maximos\":{\"atomizadores_s\":240,\"ventilador_s\":600,"
      "\"calentador_s\":900,\"pausa_s\":30}}",
      c));
  TEST_ASSERT_EQUAL(120, c.humedad_rafaga_s);
  TEST_ASSERT_EQUAL(0, c.humedad_reposo_s);
  // Lo guardado se conserva tal cual.
  TEST_ASSERT_EQUAL_DOUBLE(87.5, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL(240, c.max_atomizadores_s);
  TEST_ASSERT_EQUAL(30, c.max_pausa_s);
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_consignas(c, errores));
}

void test_las_rafagas_van_y_vuelven_por_texto() {
  Consignas original;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"rafaga_s\":15,\"reposo_s\":45}}", original, errores));
  Consignas leidas = consignas_de_fabrica();
  TEST_ASSERT_TRUE(consignas_desde_texto(serializar_consignas(original), leidas));
  TEST_ASSERT_EQUAL(15, leidas.humedad_rafaga_s);
  TEST_ASSERT_EQUAL(45, leidas.humedad_reposo_s);
}

void test_validar_detecta_valores_imposibles() {
  Consignas c = consignas_de_fabrica();
  c.max_calentador_s = 5000;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(validar_consignas(c, errores));
  TEST_ASSERT_TRUE(
      tiene_error(errores, "tiempos_maximos.calentador_s", "debe estar entre 60 y 1800"));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_fabrica_serializa_como_el_contrato);
  RUN_TEST(test_fabrica_es_valida);
  RUN_TEST(test_cambio_parcial_conserva_el_resto);
  RUN_TEST(test_objeto_vacio_no_cambia_nada);
  RUN_TEST(test_ejemplo_de_rechazo_del_contrato);
  RUN_TEST(test_rangos_de_cada_campo);
  RUN_TEST(test_limites_incluidos);
  RUN_TEST(test_reglas_entre_campos);
  RUN_TEST(test_regla_que_se_rompe_con_un_cambio_parcial);
  RUN_TEST(test_campos_desconocidos);
  RUN_TEST(test_tipos_incorrectos);
  RUN_TEST(test_entero_escrito_con_punto_cero_vale);
  RUN_TEST(test_redondeo_al_paso);
  RUN_TEST(test_ida_y_vuelta_por_texto);
  RUN_TEST(test_texto_guardado_corrupto_no_se_acepta);
  RUN_TEST(test_las_rafagas_de_fabrica_no_cambian_nada);
  RUN_TEST(test_rangos_de_rafaga_y_reposo);
  RUN_TEST(test_el_reposo_tiene_que_ser_menor_que_la_pausa_de_seguridad);
  RUN_TEST(test_consignas_guardadas_sin_rafagas_las_toman_de_fabrica);
  RUN_TEST(test_las_rafagas_van_y_vuelven_por_texto);
  RUN_TEST(test_validar_detecta_valores_imposibles);
  return UNITY_END();
}
