// Ajustes de la instalación: valores de fábrica, cambios parciales, rangos, campos
// desconocidos, tipos incorrectos e ida y vuelta por texto (NVS).
#include <unity.h>

#include <cstring>
#include <string>
#include <vector>

#include "ajustes.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

bool aplicar_sobre(const Ajustes& base, const char* json, Ajustes& resultado,
                   std::vector<DetalleError>& errores) {
  JsonDocument documento;
  TEST_ASSERT_TRUE(deserializeJson(documento, json) == DeserializationError::Ok);
  return combinar_ajustes(base, documento.as<JsonObjectConst>(), resultado, errores);
}

bool tiene_error(const std::vector<DetalleError>& errores, const char* campo,
                 const char* motivo) {
  for (const DetalleError& e : errores) {
    if (e.campo == campo && e.motivo == motivo) return true;
  }
  return false;
}

// El cambio se rechaza con ese error y `resultado` no se toca.
void espera_error(const char* json, const char* campo, const char* motivo) {
  Ajustes resultado = ajustes_de_fabrica();
  resultado.altitud_m = 1234;  // centinela: no debe cambiar
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE_MESSAGE(aplicar_sobre(ajustes_de_fabrica(), json, resultado, errores), json);
  TEST_ASSERT_EQUAL(1234, resultado.altitud_m);
  if (!tiene_error(errores, campo, motivo)) {
    std::string texto = std::string("falta el error ") + campo + ": " + motivo + ". Hay:";
    for (const DetalleError& e : errores) texto += " [" + e.campo + ": " + e.motivo + "]";
    TEST_FAIL_MESSAGE(texto.c_str());
  }
}

}  // namespace

void test_fabrica() {
  Ajustes a = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(a.calentador_instalado);
  TEST_ASSERT_EQUAL(0, a.altitud_m);
  TEST_ASSERT_FALSE(a.co2_autocalibracion);
  // Sin sensor de nivel: una caja sin flotador se leería siempre «sin agua».
  TEST_ASSERT_FALSE(a.deposito_sensor);
  // Sin sonda en el sustrato: una caja sin ella daría siempre fallo.
  TEST_ASSERT_FALSE(a.sonda_sustrato);
  // El ventilador, al 100 %: todo o nada, como antes de poder regularlo.
  TEST_ASSERT_EQUAL(100, a.ventilador_potencia_pct);
  TEST_ASSERT_EQUAL_STRING(
      "{\"calentador_instalado\":true,\"altitud_m\":0,\"co2_autocalibracion\":false,"
      "\"deposito_sensor\":false,\"sonda_sustrato\":false,\"ventilador_potencia_pct\":100,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,\"correccion_humedad_pct\":0,\"correccion_temperatura_c\":0,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\",\"salidas_activas_bajo\":[]}",
      serializar_ajustes(a).c_str());
}

void test_cambio_parcial_conserva_lo_demas() {
  Ajustes base = ajustes_de_fabrica();
  base.altitud_m = 250;
  Ajustes r;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar_sobre(base, "{\"calentador_instalado\":false}", r, errores));
  TEST_ASSERT_EQUAL(0, errores.size());
  TEST_ASSERT_FALSE(r.calentador_instalado);
  TEST_ASSERT_EQUAL(250, r.altitud_m);
  TEST_ASSERT_FALSE(r.co2_autocalibracion);

  TEST_ASSERT_TRUE(aplicar_sobre(r, "{\"altitud_m\":620,\"co2_autocalibracion\":true}", r, errores));
  TEST_ASSERT_FALSE(r.calentador_instalado);
  TEST_ASSERT_EQUAL(620, r.altitud_m);
  TEST_ASSERT_TRUE(r.co2_autocalibracion);
  TEST_ASSERT_FALSE(r.deposito_sensor);

  TEST_ASSERT_TRUE(aplicar_sobre(r, "{\"deposito_sensor\":true}", r, errores));
  TEST_ASSERT_TRUE(r.deposito_sensor);
  TEST_ASSERT_EQUAL(620, r.altitud_m);
  TEST_ASSERT_TRUE(aplicar_sobre(r, "{\"deposito_sensor\":false}", r, errores));
  TEST_ASSERT_FALSE(r.deposito_sensor);
}

void test_objeto_vacio_no_cambia_nada() {
  Ajustes r;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(), "{}", r, errores));
  TEST_ASSERT_EQUAL_STRING(serializar_ajustes(ajustes_de_fabrica()).c_str(),
                           serializar_ajustes(r).c_str());
}

void test_rango_de_la_altitud() {
  Ajustes r;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(), "{\"altitud_m\":0}", r, errores));
  TEST_ASSERT_EQUAL(0, r.altitud_m);
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(), "{\"altitud_m\":3000}", r, errores));
  TEST_ASSERT_EQUAL(3000, r.altitud_m);
  // Un entero escrito con decimal cero vale.
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(), "{\"altitud_m\":700.0}", r, errores));
  TEST_ASSERT_EQUAL(700, r.altitud_m);

  espera_error("{\"altitud_m\":-1}", "altitud_m", "debe estar entre 0 y 3000");
  espera_error("{\"altitud_m\":3001}", "altitud_m", "debe estar entre 0 y 3000");
  espera_error("{\"altitud_m\":1e9}", "altitud_m", "debe estar entre 0 y 3000");
  espera_error("{\"altitud_m\":120.5}", "altitud_m", "debe ser un número entero");
}

void test_rango_y_paso_de_la_potencia_del_ventilador() {
  Ajustes r;
  std::vector<DetalleError> errores;
  for (int potencia = 30; potencia <= 100; potencia += 5) {
    std::string json = "{\"ventilador_potencia_pct\":" + std::to_string(potencia) + "}";
    TEST_ASSERT_TRUE_MESSAGE(aplicar_sobre(ajustes_de_fabrica(), json.c_str(), r, errores),
                             json.c_str());
    TEST_ASSERT_EQUAL(potencia, r.ventilador_potencia_pct);
  }
  // Un entero escrito con decimal cero vale.
  TEST_ASSERT_TRUE(
      aplicar_sobre(ajustes_de_fabrica(), "{\"ventilador_potencia_pct\":65.0}", r, errores));
  TEST_ASSERT_EQUAL(65, r.ventilador_potencia_pct);
  // Lo demás no se toca.
  TEST_ASSERT_TRUE(r.calentador_instalado);
  TEST_ASSERT_EQUAL(0, errores.size());

  const char* campo = "ventilador_potencia_pct";
  espera_error("{\"ventilador_potencia_pct\":25}", campo, "debe estar entre 30 y 100");
  espera_error("{\"ventilador_potencia_pct\":0}", campo, "debe estar entre 30 y 100");
  espera_error("{\"ventilador_potencia_pct\":-50}", campo, "debe estar entre 30 y 100");
  espera_error("{\"ventilador_potencia_pct\":105}", campo, "debe estar entre 30 y 100");
  espera_error("{\"ventilador_potencia_pct\":1e9}", campo, "debe estar entre 30 y 100");
  espera_error("{\"ventilador_potencia_pct\":31}", campo, "debe ser múltiplo de 5");
  espera_error("{\"ventilador_potencia_pct\":99}", campo, "debe ser múltiplo de 5");
  espera_error("{\"ventilador_potencia_pct\":52.5}", campo, "debe ser un número entero");
  espera_error("{\"ventilador_potencia_pct\":\"50\"}", campo, "debe ser un número entero");
  espera_error("{\"ventilador_potencia_pct\":true}", campo, "debe ser un número entero");
  espera_error("{\"ventilador_potencia_pct\":null}", campo, "debe ser un número entero");
}

void test_la_correccion_del_sht45_de_fabrica_es_cero() {
  Ajustes a = ajustes_de_fabrica();
  TEST_ASSERT_EQUAL_DOUBLE(0.0, a.correccion_humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, a.correccion_temperatura_c);
  CorreccionSht45 c = correccion_sht45(a);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, c.humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, c.temperatura_c);
}

void test_limites_de_la_correccion_del_sht45() {
  Ajustes r;
  std::vector<DetalleError> errores;
  // Humedad: de -10 a 10 %, los dos extremos incluidos.
  for (const char* valor : {"-10", "-0.1", "0", "2.5", "4.3", "-9.7", "10", "10.0"}) {
    std::string json = std::string("{\"correccion_humedad_pct\":") + valor + "}";
    TEST_ASSERT_TRUE_MESSAGE(aplicar_sobre(ajustes_de_fabrica(), json.c_str(), r, errores),
                             json.c_str());
    TEST_ASSERT_DOUBLE_WITHIN(1e-9, std::stod(valor), r.correccion_humedad_pct);
  }
  // Temperatura: de -3 a 3 °C.
  for (const char* valor : {"-3", "-1.2", "0", "0.3", "3"}) {
    std::string json = std::string("{\"correccion_temperatura_c\":") + valor + "}";
    TEST_ASSERT_TRUE_MESSAGE(aplicar_sobre(ajustes_de_fabrica(), json.c_str(), r, errores),
                             json.c_str());
    TEST_ASSERT_DOUBLE_WITHIN(1e-9, std::stod(valor), r.correccion_temperatura_c);
  }
  TEST_ASSERT_TRUE(errores.empty());

  const char* humedad = "correccion_humedad_pct";
  espera_error("{\"correccion_humedad_pct\":10.1}", humedad, "debe estar entre -10 y 10");
  espera_error("{\"correccion_humedad_pct\":-10.1}", humedad, "debe estar entre -10 y 10");
  espera_error("{\"correccion_humedad_pct\":50}", humedad, "debe estar entre -10 y 10");
  espera_error("{\"correccion_humedad_pct\":1e9}", humedad, "debe estar entre -10 y 10");
  espera_error("{\"correccion_humedad_pct\":1.25}", humedad, "debe tener un decimal como mucho");
  const char* temperatura = "correccion_temperatura_c";
  espera_error("{\"correccion_temperatura_c\":3.1}", temperatura, "debe estar entre -3 y 3");
  espera_error("{\"correccion_temperatura_c\":-3.1}", temperatura, "debe estar entre -3 y 3");
  espera_error("{\"correccion_temperatura_c\":10}", temperatura, "debe estar entre -3 y 3");
  espera_error("{\"correccion_temperatura_c\":0.05}", temperatura,
               "debe tener un decimal como mucho");
  for (const char* malo : {"\"1\"", "true", "null", "[1]", "{}"}) {
    std::string json = std::string("{\"correccion_humedad_pct\":") + malo + "}";
    espera_error(json.c_str(), humedad, "debe ser un número");
    json = std::string("{\"correccion_temperatura_c\":") + malo + "}";
    espera_error(json.c_str(), temperatura, "debe ser un número");
  }
}

void test_la_correccion_del_sht45_se_guarda_y_se_vuelve_a_leer() {
  // Lo que va a la NVS (sin la polaridad) y lo que se lee al arrancar.
  Ajustes a = ajustes_de_fabrica();
  a.correccion_humedad_pct = -2.5;
  a.correccion_temperatura_c = 0.4;
  std::string texto = serializar_ajustes(a, false);
  TEST_ASSERT_NOT_NULL(strstr(texto.c_str(), "\"correccion_humedad_pct\":-2.5"));
  TEST_ASSERT_NOT_NULL(strstr(texto.c_str(), "\"correccion_temperatura_c\":0.4"));
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto(texto, ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL_DOUBLE(-2.5, leidos.correccion_humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.4, leidos.correccion_temperatura_c);
  // Cambiar otra cosa no la toca, y volver a 0 no deja un «-0» en el JSON.
  Ajustes otros;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar_sobre(leidos, "{\"altitud_m\":300}", otros, errores));
  TEST_ASSERT_EQUAL_DOUBLE(-2.5, otros.correccion_humedad_pct);
  TEST_ASSERT_TRUE(aplicar_sobre(leidos, "{\"correccion_humedad_pct\":-0.0}", otros, errores));
  TEST_ASSERT_NOT_NULL(strstr(serializar_ajustes(otros).c_str(), "\"correccion_humedad_pct\":0,"));
  // Una corrección guardada fuera de rango (NVS tocada a mano) no se usa: de fábrica.
  leidos = ajustes_de_fabrica();
  TEST_ASSERT_FALSE(ajustes_desde_texto("{\"correccion_humedad_pct\":40}", ajustes_de_fabrica(),
                                        leidos));
  TEST_ASSERT_EQUAL_DOUBLE(0.0, leidos.correccion_humedad_pct);
}

void test_la_correccion_de_la_sonda_del_sustrato() {
  // De fábrica 0.
  TEST_ASSERT_EQUAL_DOUBLE(0.0, ajustes_de_fabrica().correccion_sustrato_c);
  Ajustes r;
  std::vector<DetalleError> errores;
  // De -10 a 10 °C, los dos extremos incluidos.
  for (const char* valor : {"-10", "-4.3", "0", "0.1", "10", "10.0"}) {
    std::string json = std::string("{\"correccion_sustrato_c\":") + valor + "}";
    TEST_ASSERT_TRUE_MESSAGE(aplicar_sobre(ajustes_de_fabrica(), json.c_str(), r, errores),
                             json.c_str());
    TEST_ASSERT_DOUBLE_WITHIN(1e-9, std::stod(valor), r.correccion_sustrato_c);
    // No toca las del SHT45.
    TEST_ASSERT_EQUAL_DOUBLE(0.0, r.correccion_temperatura_c);
  }
  TEST_ASSERT_TRUE(errores.empty());
  const char* campo = "correccion_sustrato_c";
  espera_error("{\"correccion_sustrato_c\":10.1}", campo, "debe estar entre -10 y 10");
  espera_error("{\"correccion_sustrato_c\":-10.1}", campo, "debe estar entre -10 y 10");
  espera_error("{\"correccion_sustrato_c\":1e9}", campo, "debe estar entre -10 y 10");
  espera_error("{\"correccion_sustrato_c\":4.35}", campo, "debe tener un decimal como mucho");
  for (const char* malo : {"\"1\"", "true", "null", "[1]", "{}"}) {
    std::string json = std::string("{\"correccion_sustrato_c\":") + malo + "}";
    espera_error(json.c_str(), campo, "debe ser un número");
  }

  // Va a la NVS con los demás ajustes y se vuelve a leer al arrancar.
  Ajustes a = ajustes_de_fabrica();
  a.correccion_sustrato_c = -4.3;
  std::string texto = serializar_ajustes(a, false);
  TEST_ASSERT_NOT_NULL(strstr(texto.c_str(), "\"correccion_sustrato_c\":-4.3"));
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto(texto, ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL_DOUBLE(-4.3, leidos.correccion_sustrato_c);
  // Unos ajustes guardados antes de que existiera no la traen: queda en 0.
  TEST_ASSERT_TRUE(ajustes_desde_texto("{\"sonda_sustrato\":true}", ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL_DOUBLE(0.0, leidos.correccion_sustrato_c);
  // Volver a 0 no deja un «-0» en el JSON.
  TEST_ASSERT_TRUE(aplicar_sobre(a, "{\"correccion_sustrato_c\":-0.0}", r, errores));
  TEST_ASSERT_NOT_NULL(strstr(serializar_ajustes(r).c_str(), "\"correccion_sustrato_c\":0,"));
}

void test_la_correccion_del_segundo_sensor_de_clima() {
  TEST_ASSERT_EQUAL_DOUBLE(0.0, ajustes_de_fabrica().correccion_humedad_2_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, ajustes_de_fabrica().correccion_temperatura_2_c);
  Ajustes r;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar_sobre(
      ajustes_de_fabrica(), "{\"correccion_humedad_2_pct\":-3.5,\"correccion_temperatura_2_c\":0.4}",
      r, errores));
  TEST_ASSERT_EQUAL_DOUBLE(-3.5, correccion_clima_2(r).humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.4, correccion_clima_2(r).temperatura_c);
  // Es la suya: la del principal, que es con la que regula la caja, no se mueve.
  TEST_ASSERT_EQUAL_DOUBLE(0.0, correccion_sht45(r).humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, correccion_sht45(r).temperatura_c);
  // Mismos límites que la del principal.
  espera_error("{\"correccion_humedad_2_pct\":10.1}", "correccion_humedad_2_pct",
               "debe estar entre -10 y 10");
  espera_error("{\"correccion_temperatura_2_c\":-3.1}", "correccion_temperatura_2_c",
               "debe estar entre -3 y 3");
  espera_error("{\"correccion_humedad_2_pct\":1.25}", "correccion_humedad_2_pct",
               "debe tener un decimal como mucho");

  // En la NVS solo va si no es 0: un firmware anterior que vuelva tras una reversión no conoce el
  // campo y, al verlo, tomaría todos los ajustes de fábrica.
  TEST_ASSERT_NULL(strstr(serializar_ajustes(ajustes_de_fabrica(), false).c_str(), "_2_"));
  const std::string texto = serializar_ajustes(r, false);
  TEST_ASSERT_NOT_NULL(strstr(texto.c_str(), "\"correccion_humedad_2_pct\":-3.5"));
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto(texto, ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL_DOUBLE(-3.5, leidos.correccion_humedad_2_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.4, leidos.correccion_temperatura_2_c);
  // Con una sola distinta de 0 van las dos; GET /api/ajustes las cuenta siempre.
  Ajustes una = ajustes_de_fabrica();
  una.correccion_temperatura_2_c = -0.2;
  TEST_ASSERT_TRUE(ajustes_desde_texto(serializar_ajustes(una, false), ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL_DOUBLE(-0.2, leidos.correccion_temperatura_2_c);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, leidos.correccion_humedad_2_pct);
}

void test_campos_desconocidos() {
  espera_error("{\"calentador\":false}", "calentador", "campo desconocido");
  espera_error("{\"altitud\":300}", "altitud", "campo desconocido");
  // Un campo de consignas tampoco cuela aquí.
  espera_error("{\"humedad\":{\"objetivo_pct\":92}}", "humedad", "campo desconocido");
}

void test_tipos_incorrectos() {
  espera_error("{\"calentador_instalado\":1}", "calentador_instalado", "debe ser true o false");
  espera_error("{\"calentador_instalado\":\"true\"}", "calentador_instalado",
               "debe ser true o false");
  espera_error("{\"calentador_instalado\":null}", "calentador_instalado",
               "debe ser true o false");
  espera_error("{\"co2_autocalibracion\":0}", "co2_autocalibracion", "debe ser true o false");
  espera_error("{\"deposito_sensor\":1}", "deposito_sensor", "debe ser true o false");
  espera_error("{\"deposito_sensor\":\"si\"}", "deposito_sensor", "debe ser true o false");
  espera_error("{\"deposito_sensor\":null}", "deposito_sensor", "debe ser true o false");
  espera_error("{\"sonda_sustrato\":1}", "sonda_sustrato", "debe ser true o false");
  espera_error("{\"sonda_sustrato\":\"si\"}", "sonda_sustrato", "debe ser true o false");
  espera_error("{\"sonda_sustrato\":null}", "sonda_sustrato", "debe ser true o false");
  for (const char* malo : {"true", "null", "\"agua\"", "1"}) {
    espera_error((std::string("{\"sonda_sustrato_en\":") + malo + "}").c_str(), "sonda_sustrato_en",
                 "debe ser sustrato o deposito");
  }
  espera_error("{\"altitud_m\":\"300\"}", "altitud_m", "debe ser un número entero");
  espera_error("{\"altitud_m\":true}", "altitud_m", "debe ser un número entero");
  espera_error("{\"altitud_m\":null}", "altitud_m", "debe ser un número entero");
  espera_error("{\"altitud_m\":[300]}", "altitud_m", "debe ser un número entero");
}

void test_todo_o_nada_y_todos_los_errores() {
  Ajustes r = ajustes_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(aplicar_sobre(ajustes_de_fabrica(),
                                  "{\"calentador_instalado\":false,\"altitud_m\":5000,"
                                  "\"co2_autocalibracion\":\"si\",\"otro\":1}",
                                  r, errores));
  TEST_ASSERT_EQUAL(3, errores.size());
  TEST_ASSERT_TRUE(tiene_error(errores, "altitud_m", "debe estar entre 0 y 3000"));
  TEST_ASSERT_TRUE(tiene_error(errores, "co2_autocalibracion", "debe ser true o false"));
  TEST_ASSERT_TRUE(tiene_error(errores, "otro", "campo desconocido"));
  // El campo que sí valía tampoco se aplica.
  TEST_ASSERT_TRUE(r.calentador_instalado);
}

void test_ida_y_vuelta_por_texto() {
  Ajustes a = ajustes_de_fabrica();
  a.calentador_instalado = false;
  a.altitud_m = 2750;
  a.co2_autocalibracion = true;
  a.deposito_sensor = true;
  a.sonda_sustrato = true;
  a.sonda_en_deposito = true;
  a.ventilador_potencia_pct = 45;
  a.salidas_activas_bajo = SALIDA_VENTILADOR | SALIDA_CALENTADOR;
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto(serializar_ajustes(a), ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, leidos.salidas_activas_bajo);
  TEST_ASSERT_FALSE(leidos.calentador_instalado);
  TEST_ASSERT_EQUAL(2750, leidos.altitud_m);
  TEST_ASSERT_TRUE(leidos.co2_autocalibracion);
  TEST_ASSERT_TRUE(leidos.deposito_sensor);
  TEST_ASSERT_TRUE(leidos.sonda_sustrato);
  TEST_ASSERT_TRUE(leidos.sonda_en_deposito);
  TEST_ASSERT_EQUAL(45, leidos.ventilador_potencia_pct);
}

void test_los_ajustes_guardados_por_un_firmware_anterior_quedan_sin_sensor_de_nivel() {
  // Lo que hay en la NVS de una caja que se actualiza: sin `deposito_sensor`.
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto(
      "{\"calentador_instalado\":false,\"altitud_m\":620,\"co2_autocalibracion\":true}",
      ajustes_de_fabrica(), leidos));
  TEST_ASSERT_FALSE(leidos.calentador_instalado);
  TEST_ASSERT_EQUAL(620, leidos.altitud_m);
  TEST_ASSERT_TRUE(leidos.co2_autocalibracion);
  TEST_ASSERT_FALSE(leidos.deposito_sensor);
  // Y sin `sonda_sustrato`: tampoco aparece una sonda que no hay.
  TEST_ASSERT_FALSE(leidos.sonda_sustrato);
  // Y sin `ventilador_potencia_pct`: el ventilador sigue al 100 %, como estaba.
  TEST_ASSERT_EQUAL(100, leidos.ventilador_potencia_pct);
  // Y sin corrección del SHT45: se sigue publicando lo que mide.
  TEST_ASSERT_EQUAL_DOUBLE(0.0, leidos.correccion_humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, leidos.correccion_temperatura_c);
}

void test_texto_incompleto_toma_lo_que_falta_de_la_base() {
  Ajustes base = ajustes_de_fabrica();
  base.calentador_instalado = false;
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto("{\"altitud_m\":90}", base, leidos));
  TEST_ASSERT_FALSE(leidos.calentador_instalado);
  TEST_ASSERT_EQUAL(90, leidos.altitud_m);
  TEST_ASSERT_FALSE(leidos.co2_autocalibracion);
}

void test_texto_que_no_vale_no_toca_el_resultado() {
  const char* malos[] = {"", "{", "[]", "null", "\"hola\"", "{\"altitud_m\":-5}",
                         "{\"calentador_instalado\":\"no\"}", "{\"desconocido\":1}"};
  for (const char* texto : malos) {
    Ajustes leidos = ajustes_de_fabrica();
    leidos.altitud_m = 77;
    TEST_ASSERT_FALSE_MESSAGE(ajustes_desde_texto(texto, ajustes_de_fabrica(), leidos), texto);
    TEST_ASSERT_EQUAL(77, leidos.altitud_m);
  }
}

// --- Polaridad de las salidas ---

void test_la_polaridad_se_lee_como_lista_de_salidas() {
  Ajustes r = ajustes_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_EQUAL(0, r.salidas_activas_bajo);
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(),
                                 "{\"salidas_activas_bajo\":[\"calentador\",\"ventilador\"]}", r,
                                 errores));
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, r.salidas_activas_bajo);
  // Sale siempre en el orden de la API, no en el que llegó.
  TEST_ASSERT_NOT_NULL(strstr(serializar_ajustes(r).c_str(),
                              "\"salidas_activas_bajo\":[\"ventilador\",\"calentador\"]"));
  // La lista sustituye a la anterior entera: vacía = todas a nivel alto.
  Ajustes vacia = r;
  TEST_ASSERT_TRUE(aplicar_sobre(r, "{\"salidas_activas_bajo\":[]}", vacia, errores));
  TEST_ASSERT_EQUAL(0, vacia.salidas_activas_bajo);
  // Y un cambio de otro campo no la toca.
  Ajustes otra = r;
  TEST_ASSERT_TRUE(aplicar_sobre(r, "{\"altitud_m\":300}", otra, errores));
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, otra.salidas_activas_bajo);
}

void test_una_polaridad_que_no_vale_se_rechaza() {
  const char* malas[] = {"true",
                         "\"calentador\"",
                         "null",
                         "12",
                         "{\"calentador\":true}",
                         "[\"horno\"]",
                         "[\"calentador\",\"calentador\"]",
                         "[\"calentador\",1]",
                         "[true]",
                         "[\"Calentador\"]",
                         "[\"\"]"};
  for (const char* mala : malas) {
    std::string json = std::string("{\"salidas_activas_bajo\":") + mala + "}";
    espera_error(json.c_str(), "salidas_activas_bajo", MOTIVO_POLARIDAD_INVALIDA);
  }
}

void test_el_texto_de_la_nvs_no_lleva_la_polaridad() {
  // La polaridad se guarda en su propia clave: el texto de los ajustes sigue siendo el
  // que entiende un firmware anterior, y leerlo no cambia la polaridad de la base.
  Ajustes a = ajustes_de_fabrica();
  a.salidas_activas_bajo = SALIDA_CALENTADOR;
  std::string texto = serializar_ajustes(a, false);
  TEST_ASSERT_NULL(strstr(texto.c_str(), "salidas_activas_bajo"));
  Ajustes base = ajustes_de_fabrica();
  base.salidas_activas_bajo = SALIDA_VENTILADOR;
  Ajustes leidos = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(ajustes_desde_texto(texto, base, leidos));
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR, leidos.salidas_activas_bajo);
}

// --- Ráfaga y reposo de la niebla (`atomizadores_rafaga_s` y `atomizadores_reposo_s`) ---

void test_de_fabrica_la_niebla_va_por_rafagas() {
  Ajustes a = ajustes_de_fabrica();
  TEST_ASSERT_EQUAL(30, a.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(90, a.atomizadores_reposo_s);
  // Y valen con las consignas de fábrica, de día y de noche.
  Consignas c = consignas_de_fabrica();
  Ajustes resultado;
  std::vector<DetalleError> errores;
  JsonDocument documento;
  deserializeJson(documento, "{}");
  TEST_ASSERT_TRUE(
      combinar_ajustes(a, documento.as<JsonObjectConst>(), resultado, errores, &c, &c));
}

void test_rangos_de_la_rafaga_y_el_reposo() {
  espera_error("{\"atomizadores_rafaga_s\":4}", "atomizadores_rafaga_s", "debe estar entre 5 y 600");
  espera_error("{\"atomizadores_rafaga_s\":601}", "atomizadores_rafaga_s",
               "debe estar entre 5 y 600");
  espera_error("{\"atomizadores_rafaga_s\":10.5}", "atomizadores_rafaga_s",
               "debe ser un número entero");
  espera_error("{\"atomizadores_rafaga_s\":true}", "atomizadores_rafaga_s",
               "debe ser un número entero");
  espera_error("{\"atomizadores_reposo_s\":-1}", "atomizadores_reposo_s",
               "debe estar entre 0 y 600");
  espera_error("{\"atomizadores_reposo_s\":601}", "atomizadores_reposo_s",
               "debe estar entre 0 y 600");
  espera_error("{\"atomizadores_reposo_s\":\"30\"}", "atomizadores_reposo_s",
               "debe ser un número entero");
  Ajustes r;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(),
                                 "{\"atomizadores_rafaga_s\":5,\"atomizadores_reposo_s\":0}", r,
                                 errores));
  TEST_ASSERT_EQUAL(5, r.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(0, r.atomizadores_reposo_s);
  // Sin consignas no hay regla con la pausa: los topes del rango valen.
  TEST_ASSERT_TRUE(aplicar_sobre(ajustes_de_fabrica(),
                                 "{\"atomizadores_rafaga_s\":600,\"atomizadores_reposo_s\":600}",
                                 r, errores));
  TEST_ASSERT_EQUAL(600, r.atomizadores_reposo_s);
}

void test_el_reposo_tiene_que_ser_menor_que_las_dos_pausas() {
  Consignas dia = consignas_de_fabrica();    // pausa 300
  Consignas noche = consignas_de_fabrica();
  noche.max_pausa_s = 120;
  JsonDocument documento;
  Ajustes r = ajustes_de_fabrica();
  std::vector<DetalleError> errores;
  // Por debajo de las dos, vale.
  deserializeJson(documento, "{\"atomizadores_reposo_s\":119}");
  TEST_ASSERT_TRUE(combinar_ajustes(ajustes_de_fabrica(), documento.as<JsonObjectConst>(), r,
                                    errores, &dia, &noche));
  TEST_ASSERT_EQUAL(119, r.atomizadores_reposo_s);
  // Igual que la de noche, no: el error va en el reposo.
  r = ajustes_de_fabrica();
  deserializeJson(documento, "{\"atomizadores_reposo_s\":120}");
  TEST_ASSERT_FALSE(combinar_ajustes(ajustes_de_fabrica(), documento.as<JsonObjectConst>(), r,
                                     errores, &dia, &noche));
  TEST_ASSERT_TRUE(tiene_error(errores, "atomizadores_reposo_s",
                               "debe ser menor que tiempos_maximos.pausa_s de las consignas de "
                               "noche (120)"));
  TEST_ASSERT_EQUAL(90, r.atomizadores_reposo_s);
  // Igual que la de día, los dos errores.
  errores.clear();
  noche.max_pausa_s = 200;
  deserializeJson(documento, "{\"atomizadores_reposo_s\":300}");
  TEST_ASSERT_FALSE(combinar_ajustes(ajustes_de_fabrica(), documento.as<JsonObjectConst>(), r,
                                     errores, &dia, &noche));
  TEST_ASSERT_TRUE(tiene_error(errores, "atomizadores_reposo_s",
                               "debe ser menor que tiempos_maximos.pausa_s de las consignas de "
                               "día (300)"));
  TEST_ASSERT_EQUAL(2, errores.size());
  // Un reposo fuera de rango da solo su error de rango.
  errores.clear();
  deserializeJson(documento, "{\"atomizadores_reposo_s\":700}");
  TEST_ASSERT_FALSE(combinar_ajustes(ajustes_de_fabrica(), documento.as<JsonObjectConst>(), r,
                                     errores, &dia, &noche));
  TEST_ASSERT_EQUAL(1, errores.size());
}

void test_migrar_la_rafaga_afinada_de_un_firmware_anterior() {
  Consignas dia = consignas_de_fabrica();
  Consignas noche = consignas_de_fabrica();
  RafagaAntigua antigua;
  antigua.hay = true;
  antigua.rafaga_s = 15;
  antigua.reposo_s = 45;
  Ajustes a = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(migrar_rafaga(antigua, dia, noche, a));
  TEST_ASSERT_EQUAL(15, a.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(45, a.atomizadores_reposo_s);
  // Otra vez lo mismo no cambia nada.
  TEST_ASSERT_FALSE(migrar_rafaga(antigua, dia, noche, a));
}

void test_migrar_sin_reposo_deja_los_de_fabrica() {
  Consignas c = consignas_de_fabrica();
  RafagaAntigua antigua;
  antigua.hay = true;
  antigua.rafaga_s = 120;
  antigua.reposo_s = 0;  // niebla seguida: lo de fábrica de entonces
  Ajustes a = ajustes_de_fabrica();
  TEST_ASSERT_FALSE(migrar_rafaga(antigua, c, c, a));
  TEST_ASSERT_EQUAL(30, a.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(90, a.atomizadores_reposo_s);
  // Sin consignas antiguas, igual.
  TEST_ASSERT_FALSE(migrar_rafaga(RafagaAntigua(), c, c, a));
  TEST_ASSERT_EQUAL(90, a.atomizadores_reposo_s);
}

void test_migrar_recorta_el_reposo_a_la_pausa_mas_corta() {
  Consignas dia = consignas_de_fabrica();
  dia.max_pausa_s = 200;
  Consignas noche = consignas_de_fabrica();
  noche.max_pausa_s = 60;  // la de noche nunca se comparó con el reposo de día
  RafagaAntigua antigua;
  antigua.hay = true;
  antigua.rafaga_s = 20;
  antigua.reposo_s = 150;
  Ajustes a = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(migrar_rafaga(antigua, dia, noche, a));
  TEST_ASSERT_EQUAL(20, a.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(59, a.atomizadores_reposo_s);
  // Y el de fábrica (90) también, con una pausa de 30 s.
  noche.max_pausa_s = 30;
  Ajustes b = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(migrar_rafaga(RafagaAntigua(), dia, noche, b));
  TEST_ASSERT_EQUAL(29, b.atomizadores_reposo_s);
  TEST_ASSERT_EQUAL(30, b.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(29, reposo_maximo_s(dia, noche));
  TEST_ASSERT_FALSE(ajustar_reposo_a_pausas(dia, noche, b));
}

void test_ajustes_guardados_sin_rafaga_toman_los_de_fabrica() {
  // Lo que dejó en la NVS un firmware anterior al 0.29.0.
  Ajustes leidos;
  TEST_ASSERT_TRUE(ajustes_desde_texto("{\"calentador_instalado\":false,\"altitud_m\":300}",
                                       ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL(30, leidos.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(90, leidos.atomizadores_reposo_s);
  // Y los guardados vuelven tal cual.
  Ajustes a = ajustes_de_fabrica();
  a.atomizadores_rafaga_s = 12;
  a.atomizadores_reposo_s = 0;
  TEST_ASSERT_TRUE(ajustes_desde_texto(serializar_ajustes(a, false), ajustes_de_fabrica(), leidos));
  TEST_ASSERT_EQUAL(12, leidos.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(0, leidos.atomizadores_reposo_s);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_fabrica);
  RUN_TEST(test_cambio_parcial_conserva_lo_demas);
  RUN_TEST(test_objeto_vacio_no_cambia_nada);
  RUN_TEST(test_rango_de_la_altitud);
  RUN_TEST(test_rango_y_paso_de_la_potencia_del_ventilador);
  RUN_TEST(test_la_correccion_del_sht45_de_fabrica_es_cero);
  RUN_TEST(test_limites_de_la_correccion_del_sht45);
  RUN_TEST(test_la_correccion_del_sht45_se_guarda_y_se_vuelve_a_leer);
  RUN_TEST(test_la_correccion_de_la_sonda_del_sustrato);
  RUN_TEST(test_la_correccion_del_segundo_sensor_de_clima);
  RUN_TEST(test_campos_desconocidos);
  RUN_TEST(test_tipos_incorrectos);
  RUN_TEST(test_todo_o_nada_y_todos_los_errores);
  RUN_TEST(test_ida_y_vuelta_por_texto);
  RUN_TEST(test_los_ajustes_guardados_por_un_firmware_anterior_quedan_sin_sensor_de_nivel);
  RUN_TEST(test_texto_incompleto_toma_lo_que_falta_de_la_base);
  RUN_TEST(test_texto_que_no_vale_no_toca_el_resultado);
  RUN_TEST(test_la_polaridad_se_lee_como_lista_de_salidas);
  RUN_TEST(test_una_polaridad_que_no_vale_se_rechaza);
  RUN_TEST(test_el_texto_de_la_nvs_no_lleva_la_polaridad);
  RUN_TEST(test_de_fabrica_la_niebla_va_por_rafagas);
  RUN_TEST(test_rangos_de_la_rafaga_y_el_reposo);
  RUN_TEST(test_el_reposo_tiene_que_ser_menor_que_las_dos_pausas);
  RUN_TEST(test_migrar_la_rafaga_afinada_de_un_firmware_anterior);
  RUN_TEST(test_migrar_sin_reposo_deja_los_de_fabrica);
  RUN_TEST(test_migrar_recorta_el_reposo_a_la_pausa_mas_corta);
  RUN_TEST(test_ajustes_guardados_sin_rafaga_toman_los_de_fabrica);
  return UNITY_END();
}
