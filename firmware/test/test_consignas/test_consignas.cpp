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
      "{\"humedad\":{\"objetivo_pct\":90,\"banda_pct\":5,\"maxima_pct\":null,\"vpd_objetivo_kpa\":null,\"modo\":\"humedad\",\"regular\":true},"
      "\"co2\":{\"maximo_ppm\":800,\"minimo_ppm\":null,\"regular\":true},"
      "\"temperatura\":{\"objetivo_c\":21,\"banda_c\":1.5,\"maxima_c\":null,\"regular\":true},"
      "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60,\"regular\":true},"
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
  espera_error("{\"humedad\":{\"objetivo_pct\":29.5}}", "humedad.objetivo_pct",
               "debe estar entre 30 y 98");
  espera_error("{\"humedad\":{\"objetivo_pct\":98.5}}", "humedad.objetivo_pct",
               "debe estar entre 30 y 98");
  espera_error("{\"humedad\":{\"banda_pct\":0.5}}", "humedad.banda_pct",
               "debe estar entre 1 y 10");
  espera_error("{\"humedad\":{\"banda_pct\":10.5}}", "humedad.banda_pct",
               "debe estar entre 1 y 10");
  espera_error("{\"co2\":{\"maximo_ppm\":399}}", "co2.maximo_ppm", "debe estar entre 400 y 5000");
  espera_error("{\"co2\":{\"maximo_ppm\":5001}}", "co2.maximo_ppm",
               "debe estar entre 400 y 5000");
  espera_error("{\"temperatura\":{\"objetivo_c\":4.9}}", "temperatura.objetivo_c",
               "debe estar entre 5 y 30");
  espera_error("{\"temperatura\":{\"objetivo_c\":30.1}}", "temperatura.objetivo_c",
               "debe estar entre 5 y 30");
  espera_error("{\"temperatura\":{\"banda_c\":0.4}}", "temperatura.banda_c",
               "debe estar entre 0.5 y 5");
  espera_error("{\"temperatura\":{\"banda_c\":5.1}}", "temperatura.banda_c",
               "debe estar entre 0.5 y 5");
  espera_error("{\"renovacion\":{\"periodo_s\":59}}", "renovacion.periodo_s",
               "debe estar entre 60 y 86400");
  espera_error("{\"renovacion\":{\"periodo_s\":86401}}", "renovacion.periodo_s",
               "debe estar entre 60 y 86400");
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
  TEST_ASSERT_TRUE(aplicar("{\"humedad\":{\"objetivo_pct\":30,\"banda_pct\":10},"
                           "\"co2\":{\"maximo_ppm\":5000},"
                           "\"temperatura\":{\"objetivo_c\":30,\"banda_c\":2},"
                           "\"renovacion\":{\"periodo_s\":86400,\"duracion_s\":600},"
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
      "{\"humedad\":{\"objetivo_pct\":91.5,\"banda_pct\":2.5,\"maxima_pct\":null,\"vpd_objetivo_kpa\":null,\"modo\":\"humedad\",\"regular\":true},"
      "\"co2\":{\"maximo_ppm\":800,\"minimo_ppm\":null,\"regular\":true},"
      "\"temperatura\":{\"objetivo_c\":21.4,\"banda_c\":1.3,\"maxima_c\":null,\"regular\":true},"
      "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60,\"regular\":true},"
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

// --- La ráfaga y el reposo ya no son consignas (son ajustes de la caja, ajustes.h) ---

void test_la_rafaga_y_el_reposo_ya_no_se_admiten_en_las_consignas() {
  espera_error("{\"humedad\":{\"rafaga_s\":30}}", "humedad.rafaga_s", "campo desconocido");
  espera_error("{\"humedad\":{\"reposo_s\":90}}", "humedad.reposo_s", "campo desconocido");
  std::string texto = serializar_consignas(consignas_de_fabrica());
  TEST_ASSERT_EQUAL(std::string::npos, texto.find("rafaga_s"));
  TEST_ASSERT_EQUAL(std::string::npos, texto.find("reposo_s"));
}

void test_la_pausa_tiene_que_ser_mayor_que_el_reposo_de_la_caja() {
  JsonDocument documento;
  deserializeJson(documento, "{\"tiempos_maximos\":{\"pausa_s\":90}}");
  Consignas resultado = consignas_de_fabrica();
  std::vector<DetalleError> errores;
  // Con el reposo de fábrica (90 s), una pausa de 90 no vale: el error va en la pausa.
  TEST_ASSERT_FALSE(combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(),
                                       resultado, errores, 90));
  TEST_ASSERT_TRUE(tiene_error(errores, "tiempos_maximos.pausa_s",
                               "debe ser mayor que el reposo de la niebla de la caja "
                               "(atomizadores_reposo_s en /api/ajustes: 90)"));
  TEST_ASSERT_EQUAL(300, resultado.max_pausa_s);
  // Con 91, sí.
  errores.clear();
  deserializeJson(documento, "{\"tiempos_maximos\":{\"pausa_s\":91}}");
  TEST_ASSERT_TRUE(combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(),
                                      resultado, errores, 90));
  TEST_ASSERT_EQUAL(91, resultado.max_pausa_s);
  // Sin reposo de la caja (negativo) no se mira: la pausa más corta vale.
  deserializeJson(documento, "{\"tiempos_maximos\":{\"pausa_s\":30}}");
  TEST_ASSERT_TRUE(combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(),
                                      resultado, errores));
  // Con reposo 0 (niebla seguida), también.
  TEST_ASSERT_TRUE(combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(),
                                      resultado, errores, 0));
  // Una pausa fuera de rango da solo su error de rango, no además el de la regla.
  errores.clear();
  deserializeJson(documento, "{\"tiempos_maximos\":{\"pausa_s\":10}}");
  TEST_ASSERT_FALSE(combinar_consignas(consignas_de_fabrica(), documento.as<JsonObjectConst>(),
                                       resultado, errores, 90));
  TEST_ASSERT_EQUAL(1, errores.size());
}

void test_consignas_guardadas_por_un_firmware_anterior_apartan_la_rafaga() {
  // Lo que dejó en la NVS un firmware anterior al 0.29.0: con `rafaga_s` y `reposo_s`.
  Consignas c = consignas_de_fabrica();
  RafagaAntigua antigua;
  TEST_ASSERT_TRUE(consignas_desde_texto(
      "{\"humedad\":{\"objetivo_pct\":87.5,\"banda_pct\":4,\"rafaga_s\":15,\"reposo_s\":45},"
      "\"co2\":{\"maximo_ppm\":1200},"
      "\"temperatura\":{\"objetivo_c\":18,\"banda_c\":2},"
      "\"renovacion\":{\"periodo_s\":1200,\"duracion_s\":90},"
      "\"tiempos_maximos\":{\"atomizadores_s\":240,\"ventilador_s\":600,"
      "\"calentador_s\":900,\"pausa_s\":60}}",
      c, &antigua));
  TEST_ASSERT_TRUE(antigua.hay);
  TEST_ASSERT_EQUAL(15, antigua.rafaga_s);
  TEST_ASSERT_EQUAL(45, antigua.reposo_s);
  // Lo demás se conserva tal cual.
  TEST_ASSERT_EQUAL_DOUBLE(87.5, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL(240, c.max_atomizadores_s);
  TEST_ASSERT_EQUAL(60, c.max_pausa_s);
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_consignas(c, errores));
  // Sin `antigua`, también se leen.
  Consignas otra = consignas_de_fabrica();
  TEST_ASSERT_TRUE(consignas_desde_texto(
      "{\"humedad\":{\"objetivo_pct\":88,\"rafaga_s\":120,\"reposo_s\":0}}", otra));
  TEST_ASSERT_EQUAL_DOUBLE(88, otra.humedad_objetivo_pct);
}

void test_consignas_guardadas_sin_rafaga_no_traen_antigua() {
  Consignas c = consignas_de_fabrica();
  RafagaAntigua antigua;
  antigua.hay = true;
  TEST_ASSERT_TRUE(consignas_desde_texto(serializar_consignas(consignas_de_fabrica()), c, &antigua));
  TEST_ASSERT_FALSE(antigua.hay);
  // Una ráfaga antigua que no vale (fuera de su rango de entonces) no se migra, pero no tira
  // las consignas.
  TEST_ASSERT_TRUE(consignas_desde_texto(
      "{\"humedad\":{\"objetivo_pct\":88,\"rafaga_s\":2,\"reposo_s\":30}}", c, &antigua));
  TEST_ASSERT_FALSE(antigua.hay);
  TEST_ASSERT_EQUAL_DOUBLE(88, c.humedad_objetivo_pct);
}

void test_validar_detecta_valores_imposibles() {
  Consignas c = consignas_de_fabrica();
  c.max_calentador_s = 5000;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(validar_consignas(c, errores));
  TEST_ASSERT_TRUE(
      tiene_error(errores, "tiempos_maximos.calentador_s", "debe estar entre 60 y 1800"));
}

// --- Lazos que se pueden apagar y rangos para plantas (0.32.0) ---

namespace {

Consignas con(const char* json) {
  Consignas c = consignas_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE_MESSAGE(aplicar(json, c, errores), json);
  return c;
}

// Las reglas con las que el firmware 0.31.0 leía las consignas de la NVS, copiadas aquí a
// propósito: un campo desconocido o un valor fuera de estos rangos tiraba todas a las de fábrica.
bool las_entiende_el_0_31_0(const std::string& texto) {
  struct Rango { const char* grupo; const char* campo; double minimo; double maximo; };
  const Rango rangos[] = {
      {"humedad", "objetivo_pct", 60, 98},          {"humedad", "banda_pct", 1, 10},
      {"co2", "maximo_ppm", 400, 5000},             {"temperatura", "objetivo_c", 10, 30},
      {"temperatura", "banda_c", 0.5, 5},           {"renovacion", "periodo_s", 60, 7200},
      {"renovacion", "duracion_s", 10, 600},        {"tiempos_maximos", "atomizadores_s", 10, 600},
      {"tiempos_maximos", "ventilador_s", 30, 3600}, {"tiempos_maximos", "calentador_s", 60, 1800},
      {"tiempos_maximos", "pausa_s", 30, 1800}};
  JsonDocument d;
  if (deserializeJson(d, texto) != DeserializationError::Ok) return false;
  for (JsonPairConst grupo : d.as<JsonObjectConst>()) {
    for (JsonPairConst campo : grupo.value().as<JsonObjectConst>()) {
      bool vale = false;
      for (const Rango& r : rangos) {
        if (grupo.key() != r.grupo || campo.key() != r.campo) continue;
        double v = campo.value().as<double>();
        vale = campo.value().is<double>() && v >= r.minimo && v <= r.maximo;
      }
      if (!vale) return false;
    }
  }
  double h = d["humedad"]["objetivo_pct"], hb = d["humedad"]["banda_pct"];
  double t = d["temperatura"]["objetivo_c"], tb = d["temperatura"]["banda_c"];
  int periodo = d["renovacion"]["periodo_s"], duracion = d["renovacion"]["duracion_s"];
  int ventilador = d["tiempos_maximos"]["ventilador_s"];
  return h + hb <= 99 && h - hb >= 50 && t + tb <= 32 && duracion < periodo &&
         duracion <= ventilador;
}

// Lo que deja en la NVS guardar unas consignas y lo que lee después este firmware.
Consignas guardar_y_leer(const Consignas& c) {
  Consignas leidas = consignas_de_fabrica();
  TEST_ASSERT_TRUE(consignas_desde_texto(serializar_para_anterior(c), leidas));
  aplicar_exactas(serializar_exactas(c), leidas);
  return leidas;
}

const char* const LECHUGA =
    "{\"humedad\":{\"objetivo_pct\":50},\"temperatura\":{\"objetivo_c\":18.3},"
    "\"co2\":{\"maximo_ppm\":1200}}";
const char* const TODO_APAGADO =
    "{\"humedad\":{\"regular\":false},\"co2\":{\"regular\":false},"
    "\"temperatura\":{\"regular\":false},\"renovacion\":{\"regular\":false}}";

}  // namespace

void test_se_puede_fijar_una_humedad_del_50_por_ciento() {
  Consignas c = con(LECHUGA);
  TEST_ASSERT_EQUAL_DOUBLE(50, c.humedad_objetivo_pct);
  espera_error("{\"humedad\":{\"objetivo_pct\":30,\"banda_pct\":10.5}}", "humedad.banda_pct",
               "debe estar entre 1 y 10");
  TEST_ASSERT_EQUAL_DOUBLE(5, con("{\"temperatura\":{\"objetivo_c\":5,\"banda_c\":5}}")
                                  .temperatura_objetivo_c);
}

void test_los_techos_de_temperatura_no_han_subido() {
  espera_error("{\"temperatura\":{\"objetivo_c\":30.1}}", "temperatura.objetivo_c",
               "debe estar entre 5 y 30");
  espera_error("{\"temperatura\":{\"objetivo_c\":30,\"banda_c\":2.1}}", "temperatura",
               "objetivo_c + banda_c debe ser como mucho 32 (es 32.1)");
  // Con el lazo apagado los valores se validan igual: volver a encenderlo no los descubre.
  espera_error("{\"temperatura\":{\"regular\":false,\"objetivo_c\":31}}",
               "temperatura.objetivo_c", "debe estar entre 5 y 30");
}

void test_cada_lazo_se_apaga_por_separado_y_conserva_sus_valores() {
  Consignas c = con("{\"humedad\":{\"regular\":false}}");
  TEST_ASSERT_FALSE(c.regula_humedad);
  TEST_ASSERT_TRUE(c.regula_co2 && c.regula_temperatura && c.regula_renovacion);
  TEST_ASSERT_EQUAL_DOUBLE(90, c.humedad_objetivo_pct);
  TEST_ASSERT_FALSE(con("{\"co2\":{\"regular\":false}}").regula_co2);
  TEST_ASSERT_FALSE(con("{\"temperatura\":{\"regular\":false}}").regula_temperatura);
  c = con("{\"renovacion\":{\"regular\":false}}");
  TEST_ASSERT_FALSE(c.regula_renovacion);
  TEST_ASSERT_TRUE(c.regula_humedad && c.regula_co2 && c.regula_temperatura);
}

void test_regular_solo_admite_un_booleano_y_en_los_cuatro_lazos() {
  espera_error("{\"humedad\":{\"regular\":0}}", "humedad.regular", "debe ser true o false");
  espera_error("{\"co2\":{\"regular\":\"no\"}}", "co2.regular", "debe ser true o false");
  espera_error("{\"renovacion\":{\"regular\":null}}", "renovacion.regular",
               "debe ser true o false");
  espera_error("{\"tiempos_maximos\":{\"regular\":false}}", "tiempos_maximos.regular",
               "campo desconocido");
}

void test_volver_a_un_firmware_anterior_no_pierde_las_consignas() {
  const char* const casos[] = {
      "{}", LECHUGA, TODO_APAGADO,
      "{\"humedad\":{\"objetivo_pct\":30,\"banda_pct\":10},"
      "\"temperatura\":{\"objetivo_c\":5,\"banda_c\":5},"
      "\"renovacion\":{\"periodo_s\":86400,\"duracion_s\":600}}"};
  for (const char* json : casos) {
    Consignas c = con(json);
    TEST_ASSERT_TRUE_MESSAGE(las_entiende_el_0_31_0(serializar_para_anterior(c)), json);
    // Y este firmware vuelve a leer exactamente lo que se guardó.
    TEST_ASSERT_TRUE_MESSAGE(mismas_consignas(c, guardar_y_leer(c)), json);
  }
  // El texto de la API, en la clave de siempre, sí lo habría perdido todo.
  TEST_ASSERT_FALSE(las_entiende_el_0_31_0(serializar_consignas(con(LECHUGA))));
}

void test_el_firmware_anterior_se_queda_con_lo_mas_parecido() {
  Consignas c = consignas_para_anterior(con(LECHUGA));
  TEST_ASSERT_EQUAL_DOUBLE(60, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(5, c.humedad_banda_pct);
  // Lo que ya entendía no cambia.
  TEST_ASSERT_EQUAL_DOUBLE(18.3, c.temperatura_objetivo_c);
  TEST_ASSERT_EQUAL(1200, c.co2_maximo_ppm);
  // Un lazo apagado, a lo que menos hace actuar a su salida.
  c = consignas_para_anterior(con(TODO_APAGADO));
  TEST_ASSERT_EQUAL_DOUBLE(60, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(10, c.humedad_banda_pct);
  TEST_ASSERT_EQUAL_DOUBLE(10, c.temperatura_objetivo_c);
  TEST_ASSERT_EQUAL_DOUBLE(5, c.temperatura_banda_c);
  TEST_ASSERT_EQUAL(5000, c.co2_maximo_ppm);
  TEST_ASSERT_EQUAL(7200, c.renovacion_periodo_s);
  TEST_ASSERT_EQUAL(10, c.renovacion_duracion_s);
}

void test_unas_consignas_de_antes_se_guardan_como_antes() {
  Consignas c = consignas_de_fabrica();
  TEST_ASSERT_EQUAL_STRING("", serializar_exactas(c).c_str());
  TEST_ASSERT_EQUAL(std::string::npos, serializar_para_anterior(c).find("regular"));
}

void test_si_un_firmware_anterior_cambio_las_consignas_mandan_las_suyas() {
  Consignas c = con(LECHUGA);
  std::string exactas = serializar_exactas(c);
  Consignas suyas = consignas_para_anterior(c);
  suyas.humedad_objetivo_pct = 85;
  Consignas leidas = suyas;
  TEST_ASSERT_FALSE(aplicar_exactas(exactas, leidas));
  TEST_ASSERT_TRUE(mismas_consignas(suyas, leidas));
  // Unas exactas corruptas o que no valen tampoco tocan nada.
  leidas = consignas_para_anterior(c);
  TEST_ASSERT_FALSE(aplicar_exactas("", leidas));
  TEST_ASSERT_FALSE(aplicar_exactas("{\"huella\":", leidas));
  TEST_ASSERT_FALSE(aplicar_exactas("{\"huella\":1,\"consignas\":{}}", leidas));
  TEST_ASSERT_EQUAL_DOUBLE(60, leidas.humedad_objetivo_pct);
}

// --- Máximos de humedad y de temperatura (0.33.0) ---

namespace {

const char* const CON_MAXIMOS =
    "{\"humedad\":{\"objetivo_pct\":60,\"maxima_pct\":75},\"temperatura\":{\"maxima_c\":26.5}}";

// Lo que hacía el 0.32.0 con la clave de las exactas: un campo que no conoce dentro de
// `consignas` las tiraba enteras (y con ellas los lazos apagados); lo de fuera no lo miraba.
bool las_exactas_las_entiende_el_0_32_0(const std::string& texto) {
  JsonDocument d;
  if (deserializeJson(d, texto) != DeserializationError::Ok) return false;
  if (!d["huella"].is<uint32_t>() || !d["consignas"].is<JsonObject>()) return false;
  quitar_nuevos(d["consignas"].as<JsonObject>());
  JsonDocument original;
  deserializeJson(original, texto);
  for (JsonPairConst grupo : original["consignas"].as<JsonObjectConst>()) {
    for (JsonPairConst campo : grupo.value().as<JsonObjectConst>()) {
      if (campo.key() == "regular") continue;
      if (d["consignas"][grupo.key()][campo.key()].isNull()) return false;
    }
  }
  return true;
}

}  // namespace

void test_los_maximos_son_opcionales_y_se_quitan_con_null() {
  Consignas c = consignas_de_fabrica();
  TEST_ASSERT_FALSE(c.hay_humedad_maxima() || c.hay_temperatura_maxima());
  c = con(CON_MAXIMOS);
  TEST_ASSERT_EQUAL_DOUBLE(75, c.humedad_maxima_pct);
  TEST_ASSERT_EQUAL_DOUBLE(26.5, c.temperatura_maxima_c);
  JsonDocument d;
  deserializeJson(d, "{\"humedad\":{\"maxima_pct\":null}}");
  std::vector<DetalleError> errores;
  Consignas sin;
  TEST_ASSERT_TRUE(combinar_consignas(c, d.as<JsonObjectConst>(), sin, errores));
  TEST_ASSERT_FALSE(sin.hay_humedad_maxima());
  TEST_ASSERT_TRUE(sin.hay_temperatura_maxima());
  TEST_ASSERT_FALSE(mismas_consignas(c, sin));
}

void test_rangos_de_los_maximos() {
  for (const char* valor : {"0", "34.5", "99.5"}) {
    std::string json = std::string("{\"humedad\":{\"maxima_pct\":") + valor + "}}";
    espera_error(json.c_str(), "humedad.maxima_pct", "debe estar entre 35 y 99");
  }
  espera_error("{\"temperatura\":{\"maxima_c\":0}}", "temperatura.maxima_c",
               "debe estar entre 8 y 40");
  espera_error("{\"temperatura\":{\"maxima_c\":40.1}}", "temperatura.maxima_c",
               "debe estar entre 8 y 40");
  espera_error("{\"temperatura\":{\"maxima_c\":\"26\"}}", "temperatura.maxima_c",
               "debe ser un número");
  // Solo los máximos admiten null.
  espera_error("{\"humedad\":{\"banda_pct\":null}}", "humedad.banda_pct", "debe ser un número");
}

void test_el_maximo_deja_una_banda_muerta_sobre_el_objetivo() {
  espera_error("{\"humedad\":{\"maxima_pct\":96.5}}", "humedad.maxima_pct",
               "debe ser como mínimo objetivo_pct + banda_pct + 2 (97)");
  TEST_ASSERT_EQUAL_DOUBLE(97, con("{\"humedad\":{\"maxima_pct\":97}}").humedad_maxima_pct);
  espera_error("{\"temperatura\":{\"maxima_c\":23.4}}", "temperatura.maxima_c",
               "debe ser como mínimo objetivo_c + banda_c + 1 (23.5)");
  TEST_ASSERT_EQUAL_DOUBLE(23.5, con("{\"temperatura\":{\"maxima_c\":23.5}}").temperatura_maxima_c);
  // Con el lazo que sube apagado no hay pelea posible.
  Consignas c = con("{\"humedad\":{\"regular\":false,\"maxima_pct\":70}}");
  TEST_ASSERT_EQUAL_DOUBLE(65, humedad_de_vuelta(c));
  // Con él encendido nunca se baja por debajo del objetivo.
  c = con("{\"humedad\":{\"objetivo_pct\":60,\"banda_pct\":10,\"maxima_pct\":72}}");
  TEST_ASSERT_EQUAL_DOUBLE(62, humedad_de_vuelta(c));
  c = con("{\"temperatura\":{\"objetivo_c\":20,\"banda_c\":0.5,\"maxima_c\":21.5}}");
  TEST_ASSERT_EQUAL_DOUBLE(21, temperatura_de_vuelta(c));
}

void test_los_maximos_no_estropean_la_vuelta_a_un_firmware_anterior() {
  const char* const casos[] = {
      CON_MAXIMOS,
      "{\"humedad\":{\"regular\":false,\"maxima_pct\":70},\"co2\":{\"regular\":false}}"};
  for (const char* json : casos) {
    Consignas c = con(json);
    TEST_ASSERT_TRUE_MESSAGE(las_entiende_el_0_31_0(serializar_para_anterior(c)), json);
    TEST_ASSERT_TRUE_MESSAGE(las_exactas_las_entiende_el_0_32_0(serializar_exactas(c)), json);
    TEST_ASSERT_TRUE_MESSAGE(mismas_consignas(c, guardar_y_leer(c)), json);
  }
}

void test_unos_maximos_guardados_que_no_valen_no_tiran_lo_demas() {
  Consignas c = con("{\"humedad\":{\"objetivo_pct\":50,\"maxima_pct\":70}}");
  std::string exactas = serializar_exactas(c);
  size_t donde = exactas.find("\"maxima_pct\":70");
  TEST_ASSERT_TRUE(donde != std::string::npos);
  exactas.replace(donde, 15, "\"maxima_pct\":10");
  Consignas leidas = consignas_para_anterior(c);
  TEST_ASSERT_TRUE(aplicar_exactas(exactas, leidas));
  TEST_ASSERT_EQUAL_DOUBLE(50, leidas.humedad_objetivo_pct);
  TEST_ASSERT_FALSE(leidas.hay_humedad_maxima());
}

void test_el_minimo_de_co2_es_opcional_y_tiene_sus_limites() {
  Consignas c = consignas_de_fabrica();
  TEST_ASSERT_EQUAL(0, c.co2_minimo_ppm);
  for (const char* valor : {"599", "1201", "0"}) {
    std::string json = std::string("{\"co2\":{\"maximo_ppm\":1900,\"minimo_ppm\":") + valor + "}}";
    espera_error(json.c_str(), "co2.minimo_ppm", "debe estar entre 600 y 1200");
  }
  // 200 ppm por debajo del máximo, también si lo que cambia es el máximo.
  c = con("{\"co2\":{\"maximo_ppm\":1400,\"minimo_ppm\":1200}}");
  TEST_ASSERT_EQUAL(1200, c.co2_minimo_ppm);
  for (const char* json : {"{\"co2\":{\"maximo_ppm\":1399}}", "{\"co2\":{\"minimo_ppm\":1201}}"}) {
    JsonDocument d;
    deserializeJson(d, json);
    std::vector<DetalleError> errores;
    Consignas otra;
    TEST_ASSERT_FALSE_MESSAGE(combinar_consignas(c, d.as<JsonObjectConst>(), otra, errores), json);
    TEST_ASSERT_EQUAL(1, errores.size());
    TEST_ASSERT_EQUAL_STRING("co2.minimo_ppm", errores[0].campo.c_str());
  }
  TEST_ASSERT_TRUE(mismas_consignas(c, guardar_y_leer(c)));
  TEST_ASSERT_TRUE(las_entiende_el_0_31_0(serializar_para_anterior(c)));
  // El 0.40.0 no conoce el campo: en las exactas va aparte y no se lleva por delante lo demás.
  JsonDocument exactas;
  deserializeJson(exactas, serializar_exactas(c));
  TEST_ASSERT_TRUE(exactas["consignas"]["co2"]["minimo_ppm"].isUnbound());
  JsonDocument d;
  deserializeJson(d, "{\"co2\":{\"minimo_ppm\":null}}");
  std::vector<DetalleError> errores;
  Consignas sin;
  TEST_ASSERT_TRUE(combinar_consignas(c, d.as<JsonObjectConst>(), sin, errores));
  TEST_ASSERT_EQUAL(0, sin.co2_minimo_ppm);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_el_minimo_de_co2_es_opcional_y_tiene_sus_limites);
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
  RUN_TEST(test_la_rafaga_y_el_reposo_ya_no_se_admiten_en_las_consignas);
  RUN_TEST(test_la_pausa_tiene_que_ser_mayor_que_el_reposo_de_la_caja);
  RUN_TEST(test_consignas_guardadas_por_un_firmware_anterior_apartan_la_rafaga);
  RUN_TEST(test_consignas_guardadas_sin_rafaga_no_traen_antigua);
  RUN_TEST(test_validar_detecta_valores_imposibles);
  RUN_TEST(test_se_puede_fijar_una_humedad_del_50_por_ciento);
  RUN_TEST(test_los_techos_de_temperatura_no_han_subido);
  RUN_TEST(test_cada_lazo_se_apaga_por_separado_y_conserva_sus_valores);
  RUN_TEST(test_regular_solo_admite_un_booleano_y_en_los_cuatro_lazos);
  RUN_TEST(test_volver_a_un_firmware_anterior_no_pierde_las_consignas);
  RUN_TEST(test_el_firmware_anterior_se_queda_con_lo_mas_parecido);
  RUN_TEST(test_unas_consignas_de_antes_se_guardan_como_antes);
  RUN_TEST(test_si_un_firmware_anterior_cambio_las_consignas_mandan_las_suyas);
  RUN_TEST(test_los_maximos_son_opcionales_y_se_quitan_con_null);
  RUN_TEST(test_rangos_de_los_maximos);
  RUN_TEST(test_el_maximo_deja_una_banda_muerta_sobre_el_objetivo);
  RUN_TEST(test_los_maximos_no_estropean_la_vuelta_a_un_firmware_anterior);
  RUN_TEST(test_unos_maximos_guardados_que_no_valen_no_tiran_lo_demas);
  return UNITY_END();
}
