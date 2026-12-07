// Hora de pared que pone la web (PUT /api/hora): minuto del día con su desfase, medianoche,
// cambio de hora, sin hora, la lectura del cuerpo y el grupo `hora` de /api/estado.
#include <unity.h>

#include <cstring>
#include <string>

#include "api.h"
#include "hora.h"

using namespace setops;

namespace {

// 2026-06-15T00:00:00Z.
constexpr int64_t JUNIO = 1781481600;
// 2026-10-25T01:00:00Z: en Madrid, las 03:00 de verano pasan a ser las 02:00.
constexpr int64_t CAMBIO_OTONO = 1792890000;

RelojPared reloj;
uint32_t ahora = 0;
Entorno entorno;

Respuesta put_hora(const std::string& cuerpo, const char* autorizacion = nullptr) {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/hora";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

bool leer(const char* json, int64_t& epoch, int& desfase, CambioHora& cambio,
          std::vector<DetalleError>& errores) {
  JsonDocument d;
  deserializeJson(d, json);
  return leer_hora(d.as<JsonObjectConst>(), epoch, desfase, cambio, errores);
}

bool hay_error(const std::vector<DetalleError>& errores, const char* campo) {
  for (const DetalleError& e : errores) {
    if (e.campo == campo) return true;
  }
  return false;
}

}  // namespace

void setUp() {
  reloj = RelojPared();
  ahora = 5000;
  entorno = Entorno();
  entorno.hora = &reloj;
  entorno.reloj_s = []() { return ahora; };
}

void tearDown() {}

void test_sin_hora_no_hay_minuto_ni_epoch() {
  TEST_ASSERT_FALSE(reloj.valida());
  TEST_ASSERT_EQUAL(-1, reloj.minuto_del_dia(100));
  TEST_ASSERT_EQUAL(0, reloj.edad_s(100));
  TEST_ASSERT_EQUAL(0, (int)reloj.epoch_s(100));
}

void test_minuto_del_dia_con_el_desfase_y_la_edad() {
  // 10:30 UTC, en Madrid en verano (UTC+2) son las 12:30.
  reloj.poner(JUNIO + 10 * 3600 + 30 * 60, 120, CambioHora(), 1000);
  TEST_ASSERT_TRUE(reloj.valida());
  TEST_ASSERT_EQUAL(12 * 60 + 30, reloj.minuto_del_dia(1000));
  TEST_ASSERT_EQUAL(12 * 60 + 31, reloj.minuto_del_dia(1060));
  TEST_ASSERT_EQUAL(60, reloj.edad_s(1060));
  TEST_ASSERT_TRUE(reloj.epoch_s(1060) == JUNIO + 10 * 3600 + 31 * 60);
  // Un desfase negativo: UTC−5.
  reloj.poner(JUNIO + 3 * 3600, -300, CambioHora(), 0);
  TEST_ASSERT_EQUAL(22 * 60, reloj.minuto_del_dia(0));
}

void test_la_medianoche_vuelve_a_cero() {
  // 21:59:30 UTC con UTC+2: las 23:59:30 locales.
  reloj.poner(JUNIO + 21 * 3600 + 59 * 60 + 30, 120, CambioHora(), 0);
  TEST_ASSERT_EQUAL(1439, reloj.minuto_del_dia(0));
  TEST_ASSERT_EQUAL(1439, reloj.minuto_del_dia(29));
  TEST_ASSERT_EQUAL(0, reloj.minuto_del_dia(30));
  TEST_ASSERT_EQUAL(1, reloj.minuto_del_dia(90));
}

void test_el_cambio_de_hora_se_aplica_solo_a_su_hora() {
  CambioHora cambio;
  cambio.hay = true;
  cambio.epoch_s = CAMBIO_OTONO;
  cambio.desfase_min = 60;
  // Media hora antes del cambio: las 02:30 de verano.
  reloj.poner(CAMBIO_OTONO - 1800, 120, cambio, 0);
  TEST_ASSERT_EQUAL(2 * 60 + 30, reloj.minuto_del_dia(0));
  CambioHora pendiente;
  TEST_ASSERT_TRUE(reloj.cambio_pendiente(0, pendiente));
  TEST_ASSERT_EQUAL(60, pendiente.desfase_min);
  TEST_ASSERT_EQUAL(2 * 60 + 59, reloj.minuto_del_dia(1799));
  // A su hora las 03:00 son las 02:00, sin que la web diga nada.
  TEST_ASSERT_EQUAL(2 * 60, reloj.minuto_del_dia(1800));
  TEST_ASSERT_EQUAL(60, reloj.desfase_min(1800));
  TEST_ASSERT_FALSE(reloj.cambio_pendiente(1800, pendiente));
  // Y un día después siguen en invierno.
  TEST_ASSERT_EQUAL(2 * 60, reloj.minuto_del_dia(1800 + 86400));
}

void test_leer_hora_valida_con_y_sin_cambio() {
  int64_t epoch = 0;
  int desfase = 0;
  CambioHora cambio;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(leer("{\"epoch_s\":1781481600,\"desfase_min\":120}", epoch, desfase, cambio,
                        errores));
  TEST_ASSERT_TRUE(epoch == JUNIO);
  TEST_ASSERT_EQUAL(120, desfase);
  TEST_ASSERT_FALSE(cambio.hay);
  TEST_ASSERT_TRUE(leer("{\"epoch_s\":1781481600,\"desfase_min\":120,\"cambio\":null}", epoch,
                        desfase, cambio, errores));
  TEST_ASSERT_FALSE(cambio.hay);
  TEST_ASSERT_TRUE(leer("{\"epoch_s\":1781481600,\"desfase_min\":120,"
                        "\"cambio\":{\"epoch_s\":1792890000,\"desfase_min\":60}}",
                        epoch, desfase, cambio, errores));
  TEST_ASSERT_TRUE(cambio.hay);
  TEST_ASSERT_TRUE(cambio.epoch_s == CAMBIO_OTONO);
  TEST_ASSERT_EQUAL(60, cambio.desfase_min);
  TEST_ASSERT_TRUE(errores.empty());
}

void test_leer_hora_rechaza_lo_que_no_vale() {
  struct Caso {
    const char* json;
    const char* campo;
  } const casos[] = {
      // Un reloj sin poner (1970, o cualquier cosa anterior a 2026).
      {"{\"epoch_s\":0,\"desfase_min\":0}", "epoch_s"},
      {"{\"epoch_s\":1767225599,\"desfase_min\":0}", "epoch_s"},
      {"{\"epoch_s\":\"1781481600\",\"desfase_min\":0}", "epoch_s"},
      {"{\"epoch_s\":1781481600.5,\"desfase_min\":0}", "epoch_s"},
      {"{\"desfase_min\":0}", "epoch_s"},
      {"{\"epoch_s\":1781481600}", "desfase_min"},
      {"{\"epoch_s\":1781481600,\"desfase_min\":900}", "desfase_min"},
      {"{\"epoch_s\":1781481600,\"desfase_min\":-721}", "desfase_min"},
      {"{\"epoch_s\":1781481600,\"desfase_min\":0,\"zona\":\"Europe/Madrid\"}", "zona"},
      {"{\"epoch_s\":1781481600,\"desfase_min\":0,\"cambio\":3}", "cambio"},
      {"{\"epoch_s\":1781481600,\"desfase_min\":0,\"cambio\":{\"desfase_min\":60}}",
       "cambio.epoch_s"},
      {"{\"epoch_s\":1781481600,\"desfase_min\":0,\"cambio\":{\"epoch_s\":1792890000}}",
       "cambio.desfase_min"},
      {"{\"epoch_s\":1792890000,\"desfase_min\":0,\"cambio\":{\"epoch_s\":1781481600,"
       "\"desfase_min\":60}}",
       "cambio.epoch_s"},
      {"{\"epoch_s\":1767225600,\"desfase_min\":0,\"cambio\":{\"epoch_s\":1802000000,"
       "\"desfase_min\":60}}",
       "cambio.epoch_s"},
  };
  for (const Caso& caso : casos) {
    int64_t epoch = 0;
    int desfase = 0;
    CambioHora cambio;
    std::vector<DetalleError> errores;
    TEST_ASSERT_FALSE_MESSAGE(leer(caso.json, epoch, desfase, cambio, errores), caso.json);
    TEST_ASSERT_TRUE_MESSAGE(hay_error(errores, caso.campo), caso.json);
    TEST_ASSERT_FALSE_MESSAGE(cambio.hay, caso.json);
  }
}

void test_put_hora_la_pone_y_la_devuelve() {
  Respuesta r = put_hora("{\"epoch_s\":1792888200,\"desfase_min\":120,"
                         "\"cambio\":{\"epoch_s\":1792890000,\"desfase_min\":60}}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"valida\":true,\"epoch_s\":1792888200,\"desfase_min\":120,\"minuto_del_dia\":150,"
      "\"edad_s\":0,\"cambio\":{\"epoch_s\":1792890000,\"desfase_min\":60}}",
      r.cuerpo.c_str());
  TEST_ASSERT_TRUE(reloj.valida());
  ahora += 1800;
  Peticion p;
  p.metodo = "GET";
  p.ruta = "/api/hora";
  r = atender(p, entorno);
  TEST_ASSERT_EQUAL_STRING(
      "{\"valida\":true,\"epoch_s\":1792890000,\"desfase_min\":60,\"minuto_del_dia\":120,"
      "\"edad_s\":1800,\"cambio\":null}",
      r.cuerpo.c_str());
}

void test_put_hora_que_no_vale_no_toca_la_que_habia() {
  reloj.poner(JUNIO, 120, CambioHora(), ahora);
  Respuesta r = put_hora("{\"epoch_s\":100,\"desfase_min\":0}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"hora_invalida\""));
  TEST_ASSERT_TRUE(reloj.epoch_s(ahora) == JUNIO);
  TEST_ASSERT_EQUAL(120, reloj.desfase_min(ahora));
  Peticion p;
  p.metodo = "DELETE";
  p.ruta = "/api/hora";
  TEST_ASSERT_EQUAL(405, atender(p, entorno).codigo);
}

void test_put_hora_pide_el_token_de_escrituras() {
  entorno.token = "token-de-la-caja";
  Respuesta r = put_hora("{\"epoch_s\":1781481600,\"desfase_min\":0}");
  TEST_ASSERT_EQUAL(401, r.codigo);
  TEST_ASSERT_FALSE(reloj.valida());
  r = put_hora("{\"epoch_s\":1781481600,\"desfase_min\":0}", "Bearer token-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_TRUE(reloj.valida());
  TEST_ASSERT_TRUE(es_escritura("PUT", "/api/hora"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/hora"));
}

void test_el_estado_lleva_el_grupo_hora() {
  Instantanea foto;
  foto.uptime_s = 200;
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_FALSE(d["hora"]["valida"].as<bool>());
  TEST_ASSERT_TRUE(d["hora"]["edad_s"].isNull());
  TEST_ASSERT_TRUE(d["hora"]["minuto_del_dia"].isNull());
  foto.hora.poner(JUNIO, 120, CambioHora(), 100);
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_TRUE(d["hora"]["valida"].as<bool>());
  TEST_ASSERT_EQUAL(100, d["hora"]["edad_s"].as<int>());
  TEST_ASSERT_EQUAL(121, d["hora"]["minuto_del_dia"].as<int>());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_sin_hora_no_hay_minuto_ni_epoch);
  RUN_TEST(test_minuto_del_dia_con_el_desfase_y_la_edad);
  RUN_TEST(test_la_medianoche_vuelve_a_cero);
  RUN_TEST(test_el_cambio_de_hora_se_aplica_solo_a_su_hora);
  RUN_TEST(test_leer_hora_valida_con_y_sin_cambio);
  RUN_TEST(test_leer_hora_rechaza_lo_que_no_vale);
  RUN_TEST(test_put_hora_la_pone_y_la_devuelve);
  RUN_TEST(test_put_hora_que_no_vale_no_toca_la_que_habia);
  RUN_TEST(test_put_hora_pide_el_token_de_escrituras);
  RUN_TEST(test_el_estado_lleva_el_grupo_hora);
  return UNITY_END();
}
