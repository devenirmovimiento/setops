// Hora de pared que pone la web (PUT /api/hora): minuto del día con su desfase, medianoche,
// cambio de hora, sin hora, la lectura del cuerpo, el grupo `hora` de /api/estado y la copia en
// la memoria RTC que la restaura tras un reinicio por software.
#include <unity.h>

#include <cstddef>
#include <cstring>
#include <string>

#include "api.h"
#include "diagnostico.h"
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
      "\"edad_s\":0,\"cambio\":{\"epoch_s\":1792890000,\"desfase_min\":60},"
      "\"origen\":\"web\"}",
      r.cuerpo.c_str());
  TEST_ASSERT_TRUE(reloj.valida());
  ahora += 1800;
  Peticion p;
  p.metodo = "GET";
  p.ruta = "/api/hora";
  r = atender(p, entorno);
  TEST_ASSERT_EQUAL_STRING(
      "{\"valida\":true,\"epoch_s\":1792890000,\"desfase_min\":60,\"minuto_del_dia\":120,"
      "\"edad_s\":1800,\"cambio\":null,\"origen\":\"web\"}",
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

// --- Copia en la memoria RTC ---

constexpr uint64_t RTC_US = 7000000000ULL;  // lectura del reloj RTC al guardar (unas 2 h)

HoraGuardada copia_con_hora() {
  RelojPared antes;
  CambioHora cambio;
  cambio.hay = true;
  cambio.epoch_s = CAMBIO_OTONO;
  cambio.desfase_min = 60;
  antes.poner(JUNIO, 120, cambio, 100);
  // Guardada 300 s después de ponerla.
  return guardar_hora(antes, 400, RTC_US);
}

void test_restaura_tras_un_reinicio_pedido_sumando_lo_avanzado() {
  HoraGuardada copia = copia_con_hora();
  RelojPared despues;
  // El reinicio tardó 4,5 s de reloj RTC; la placa lleva 1 s de marcha.
  ResultadoRestaurar r = restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US + 4500000ULL,
                                        1, despues);
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::Restaurada), static_cast<int>(r));
  TEST_ASSERT_TRUE(despues.valida());
  TEST_ASSERT_EQUAL(static_cast<int>(OrigenHora::Restaurada), static_cast<int>(despues.origen()));
  TEST_ASSERT_EQUAL_INT64(JUNIO + 300 + 4, despues.epoch_s(1));
  TEST_ASSERT_EQUAL(120, despues.desfase_min(1));
  // La edad sigue contando desde el PUT de la web: la web la renueva a las 6 h igual.
  TEST_ASSERT_EQUAL_UINT32(304, despues.edad_s(1));
  CambioHora cambio;
  TEST_ASSERT_TRUE(despues.cambio_pendiente(1, cambio));
  TEST_ASSERT_EQUAL_INT64(CAMBIO_OTONO, cambio.epoch_s);
  TEST_ASSERT_EQUAL(60, cambio.desfase_min);
}

void test_restaura_tras_panico_y_perro_guardian() {
  HoraGuardada copia = copia_con_hora();
  const int causas[] = {causa_reinicio::PANICO, causa_reinicio::PERRO_INT,
                        causa_reinicio::PERRO_TAREA, causa_reinicio::PERRO_OTRO,
                        causa_reinicio::CPU_BLOQUEADA};
  for (int causa : causas) {
    RelojPared despues;
    TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::Restaurada),
                      static_cast<int>(restaurar_hora(copia, causa, RTC_US, 0, despues)));
    TEST_ASSERT_TRUE(despues.valida());
  }
}

void test_no_restaura_tras_encendido_ni_caida_de_tension() {
  HoraGuardada copia = copia_con_hora();
  const int causas[] = {causa_reinicio::ENCENDIDO, causa_reinicio::CAIDA_TENSION,
                        causa_reinicio::PICO_TENSION, causa_reinicio::DESCONOCIDA,
                        causa_reinicio::PIN_EXTERNO, causa_reinicio::SUENO_PROFUNDO};
  for (int causa : causas) {
    RelojPared despues;
    TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::MotivoArranque),
                      static_cast<int>(restaurar_hora(copia, causa, RTC_US + 1000000ULL, 1,
                                                      despues)));
    TEST_ASSERT_FALSE(despues.valida());
  }
}

void test_no_restaura_con_magico_o_crc_malos() {
  RelojPared despues;
  HoraGuardada copia = copia_con_hora();
  copia.magico ^= 1;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::SinCopia),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  // Cualquier byte cambiado detrás del mágico: la hora, el desfase, la lectura del RTC o el CRC.
  copia = copia_con_hora();
  copia.epoch_s += 3600;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::CrcMalo),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  copia = copia_con_hora();
  copia.desfase_min = 60;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::CrcMalo),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  copia = copia_con_hora();
  copia.crc ^= 0x80000000u;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::CrcMalo),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  // Memoria sin inicializar (lo que queda tras encender): ni mágico.
  HoraGuardada basura;
  std::memset(&basura, 0xA5, sizeof(basura));
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::SinCopia),
                    static_cast<int>(restaurar_hora(basura, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  TEST_ASSERT_FALSE(despues.valida());
}

void test_sin_hora_la_copia_no_vale() {
  RelojPared sin_hora;
  HoraGuardada copia = guardar_hora(sin_hora, 50, RTC_US);
  TEST_ASSERT_NOT_EQUAL(HORA_GUARDADA_MAGICO, copia.magico);
  RelojPared despues;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::SinCopia),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  TEST_ASSERT_FALSE(despues.valida());
}

void test_rechaza_saltos_absurdos_del_reloj_rtc() {
  HoraGuardada copia = copia_con_hora();
  RelojPared despues;
  // El reloj RTC va por detrás: se reinició (encendido mal contado).
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::RelojAtras),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US - 1, 1,
                                                    despues)));
  // Más de 15 min entre la copia y el arranque no es un reinicio.
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::SaltoAbsurdo),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE,
                                                    RTC_US + (HORA_AVANCE_MAXIMO_S + 1) * 1000000ULL,
                                                    1, despues)));
  TEST_ASSERT_FALSE(despues.valida());
  // Justo en el límite, vale.
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::Restaurada),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE,
                                                    RTC_US + HORA_AVANCE_MAXIMO_S * 1000000ULL, 1,
                                                    despues)));
  TEST_ASSERT_EQUAL_INT64(JUNIO + 300 + static_cast<int64_t>(HORA_AVANCE_MAXIMO_S),
                          despues.epoch_s(1));
}

void test_rechaza_una_copia_con_valores_imposibles_aunque_el_crc_cuadre() {
  HoraGuardada copia = copia_con_hora();
  copia.desfase_min = 5000;
  copia.crc = crc32_ieee(&copia, offsetof(HoraGuardada, crc));
  RelojPared despues;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::FueraDeRango),
                    static_cast<int>(restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US, 1,
                                                    despues)));
  TEST_ASSERT_FALSE(despues.valida());
}

void test_hora_coherente_tras_n_segundos_y_reinicios_seguidos() {
  HoraGuardada copia = copia_con_hora();
  RelojPared primera;
  // 10 s de reinicio y luego 1000 s de marcha: lo mismo que si no se hubiera reiniciado.
  restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US + 10000000ULL, 2, primera);
  TEST_ASSERT_EQUAL_INT64(JUNIO + 300 + 10 + 1000, primera.epoch_s(1002));
  TEST_ASSERT_EQUAL_UINT32(310 + 1000, primera.edad_s(1002));
  // 02:00 UTC+2 + 1310 s = 02:21:50 local en la placa.
  TEST_ASSERT_EQUAL(2 * 60 + 21, primera.minuto_del_dia(1002));
  // Se vuelve a copiar y a reiniciar (un pánico): sigue siendo `restaurada` y sigue contando.
  uint64_t rtc_segunda = RTC_US + 1010000000ULL;
  HoraGuardada otra = guardar_hora(primera, 1002, rtc_segunda);
  RelojPared segunda;
  TEST_ASSERT_EQUAL(static_cast<int>(ResultadoRestaurar::Restaurada),
                    static_cast<int>(restaurar_hora(otra, causa_reinicio::PANICO,
                                                    rtc_segunda + 3000000ULL, 0, segunda)));
  TEST_ASSERT_EQUAL_INT64(JUNIO + 1313, segunda.epoch_s(0));
  TEST_ASSERT_EQUAL_UINT32(1313, segunda.edad_s(0));
  TEST_ASSERT_EQUAL(static_cast<int>(OrigenHora::Restaurada), static_cast<int>(segunda.origen()));
  // Un PUT de la web la vuelve a `web` con la edad a cero.
  segunda.poner(JUNIO + 2000, 120, CambioHora(), 50);
  TEST_ASSERT_EQUAL(static_cast<int>(OrigenHora::Web), static_cast<int>(segunda.origen()));
  TEST_ASSERT_EQUAL_UINT32(0, segunda.edad_s(50));
}

void test_restaurada_cruza_el_cambio_de_hora() {
  // Guardada 10 s antes del cambio de otoño; el reinicio tarda 20 s.
  RelojPared antes;
  CambioHora cambio;
  cambio.hay = true;
  cambio.epoch_s = CAMBIO_OTONO;
  cambio.desfase_min = 60;
  antes.poner(CAMBIO_OTONO - 10, 120, cambio, 0);
  HoraGuardada copia = guardar_hora(antes, 0, RTC_US);
  RelojPared despues;
  restaurar_hora(copia, causa_reinicio::SOFTWARE, RTC_US + 20000000ULL, 1, despues);
  TEST_ASSERT_EQUAL(60, despues.desfase_min(1));
  CambioHora pendiente;
  TEST_ASSERT_FALSE(despues.cambio_pendiente(1, pendiente));
}

void test_get_hora_dice_el_origen() {
  JsonDocument d;
  hora_a_json(reloj, ahora, d.to<JsonObject>());
  TEST_ASSERT_TRUE(d["origen"].isNull());
  reloj.poner(JUNIO, 0, CambioHora(), ahora);
  d.clear();
  hora_a_json(reloj, ahora, d.to<JsonObject>());
  TEST_ASSERT_EQUAL_STRING("web", d["origen"].as<const char*>());
  reloj.restaurar(JUNIO, 30, 0, CambioHora(), ahora);
  d.clear();
  hora_a_json(reloj, ahora, d.to<JsonObject>());
  TEST_ASSERT_EQUAL_STRING("restaurada", d["origen"].as<const char*>());
  TEST_ASSERT_EQUAL(30, d["edad_s"].as<int>());
}

void test_put_hora_avisa_para_guardar_la_copia() {
  int avisos = 0;
  entorno.hora_puesta = [&avisos]() { avisos++; };
  TEST_ASSERT_EQUAL(422, put_hora("{\"epoch_s\":1,\"desfase_min\":0}").codigo);
  TEST_ASSERT_EQUAL(0, avisos);
  TEST_ASSERT_EQUAL(200, put_hora("{\"epoch_s\":1781481600,\"desfase_min\":0}").codigo);
  TEST_ASSERT_EQUAL(1, avisos);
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
  RUN_TEST(test_restaura_tras_un_reinicio_pedido_sumando_lo_avanzado);
  RUN_TEST(test_restaura_tras_panico_y_perro_guardian);
  RUN_TEST(test_no_restaura_tras_encendido_ni_caida_de_tension);
  RUN_TEST(test_no_restaura_con_magico_o_crc_malos);
  RUN_TEST(test_sin_hora_la_copia_no_vale);
  RUN_TEST(test_rechaza_saltos_absurdos_del_reloj_rtc);
  RUN_TEST(test_rechaza_una_copia_con_valores_imposibles_aunque_el_crc_cuadre);
  RUN_TEST(test_hora_coherente_tras_n_segundos_y_reinicios_seguidos);
  RUN_TEST(test_restaurada_cruza_el_cambio_de_hora);
  RUN_TEST(test_get_hora_dice_el_origen);
  RUN_TEST(test_put_hora_avisa_para_guardar_la_copia);
  return UNITY_END();
}
