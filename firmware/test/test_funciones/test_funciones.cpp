// Luz con horario y recirculación del aire: sus parámetros (`/api/funciones`) y lo que decide el
// lazo. La luz solo depende de la hora: sin hora, apagada; en pausa de mantenimiento, encendida;
// fuera de servicio, apagada; nunca más de 20 h seguidas. La recirculación no depende de ningún
// sensor y se apaga en pausa y fuera de servicio. Y el grupo `ciclo`: el ciclo día y noche de
// las consignas (lo que hace el lazo con él está en test_control).
#include <unity.h>

#include <cstring>
#include <string>

#include "api.h"
#include "control.h"
#include "estado.h"
#include "funciones.h"
#include "hora.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

constexpr int LUZ = 0;
constexpr int AIRE = 1;
const Actuador ACT_LUZ = actuador_de_indice(SALIDAS_FIJAS + LUZ);
const Actuador ACT_AIRE = actuador_de_indice(SALIDAS_FIJAS + AIRE);

void configurar(bool luz_montada = true) {
  ConfigExtraLazo extras[2];
  extras[0].id = "luz";
  extras[0].funcion = Funcion::Luz;
  extras[0].instalada = luz_montada;
  extras[1].id = "aire";
  extras[1].funcion = Funcion::Recirculacion;
  lazo->configurar_extras(extras, 2);
}

const SalidasControl& ciclo(uint32_t ahora_s) {
  entradas.ahora_s = ahora_s;
  return lazo->actualizar(entradas, consignas);
}

void espera(const EstadoActuador& actuador, bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL(encendido, actuador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo, actuador.motivo);
}

const EstadoActuador& luz(const SalidasControl& s) { return s.extras[LUZ].estado; }
const EstadoActuador& aire(const SalidasControl& s) { return s.extras[AIRE].estado; }

// Con hora a ese minuto del día.
void a_las(int minuto) {
  entradas.hora_valida = true;
  entradas.minuto_del_dia = minuto;
}

bool leer_texto(const char* json, Funciones& f) { return funciones_desde_texto(json, f); }

bool combinar(const char* json, const Funciones& actuales, Funciones& resultado,
              std::vector<DetalleError>& errores) {
  JsonDocument d;
  deserializeJson(d, json);
  return combinar_funciones(actuales, d.as<JsonObjectConst>(), consignas, resultado, errores);
}

bool hay_error(const std::vector<DetalleError>& errores, const char* campo) {
  for (const DetalleError& e : errores) {
    if (e.campo == campo) return true;
  }
  return false;
}

// Para la API.
Entorno entorno;
Funciones funciones_api;
int guardadas = 0;
bool guardado_ok = true;

Respuesta put_funciones(const std::string& cuerpo, const char* autorizacion = nullptr) {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/funciones";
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

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  delete lazo;
  lazo = new LazoControl();
  configurar();
  entradas = EntradasControl();
  // De fábrica: luz de 08:00 a 20:00; recirculación 120 s cada 1800 s y con la niebla.
  funciones_api = funciones_de_fabrica();
  guardadas = 0;
  guardado_ok = true;
  entorno = Entorno();
  entorno.consignas = &consignas;
  entorno.funciones = &funciones_api;
  entorno.guardar_funciones = [](const Funciones&) {
    guardadas++;
    return guardado_ok;
  };
}

void tearDown() {}

// --- Parámetros ---

void test_de_fabrica_valen_y_la_luz_va_de_8_a_20() {
  Funciones f = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_funciones(f, &consignas, errores));
  TEST_ASSERT_EQUAL(720, duracion_luz_min(f.luz));
  TEST_ASSERT_FALSE(luz_dentro(f.luz, 479));
  TEST_ASSERT_TRUE(luz_dentro(f.luz, 480));
  TEST_ASSERT_TRUE(luz_dentro(f.luz, 1199));
  TEST_ASSERT_FALSE(luz_dentro(f.luz, 1200));
  TEST_ASSERT_FALSE(luz_dentro(f.luz, -1));
}

void test_el_horario_puede_cruzar_la_medianoche() {
  HorarioLuz noche;
  noche.encender_min = 20 * 60;
  noche.apagar_min = 8 * 60;
  TEST_ASSERT_EQUAL(720, duracion_luz_min(noche));
  TEST_ASSERT_FALSE(luz_dentro(noche, 1199));
  TEST_ASSERT_TRUE(luz_dentro(noche, 1200));
  TEST_ASSERT_TRUE(luz_dentro(noche, 1439));
  TEST_ASSERT_TRUE(luz_dentro(noche, 0));
  TEST_ASSERT_TRUE(luz_dentro(noche, 479));
  TEST_ASSERT_FALSE(luz_dentro(noche, 480));
}

void test_siempre_apagada_no_enciende_ningun_minuto() {
  const Funciones fabrica = funciones_de_fabrica();
  TEST_ASSERT_FALSE(fabrica.luz.apagada);
  Funciones f;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"luz\":{\"apagada\":true}}", fabrica, f, errores));
  TEST_ASSERT_TRUE(f.luz.apagada);
  TEST_ASSERT_TRUE(f != fabrica);
  // El tramo se conserva para cuando se quite.
  TEST_ASSERT_EQUAL(480, f.luz.encender_min);
  TEST_ASSERT_EQUAL(1200, f.luz.apagar_min);
  for (int m = 0; m < MINUTOS_DIA; m++) {
    TEST_ASSERT_FALSE(luz_dentro(f.luz, m));
    TEST_ASSERT_EQUAL(0, brillo_luz_pct(f.luz, m * 60));
  }
  // Va y vuelve por la NVS; lo guardado por un firmware anterior, sin el campo, no la apaga.
  Funciones leidas;
  TEST_ASSERT_TRUE(funciones_desde_texto(serializar_funciones_para_anterior(f), leidas));
  TEST_ASSERT_TRUE(leidas.luz.apagada);
  TEST_ASSERT_TRUE(funciones_desde_texto("{\"luz\":{\"encender_min\":720,\"apagar_min\":721}}", leidas));
  TEST_ASSERT_FALSE(leidas.luz.apagada);
  // Cambiar solo las horas no la enciende; quitarla, sí.
  Funciones otras;
  TEST_ASSERT_TRUE(combinar("{\"luz\":{\"encender_min\":420}}", f, otras, errores));
  TEST_ASSERT_TRUE(otras.luz.apagada);
  TEST_ASSERT_TRUE(combinar("{\"luz\":{\"apagada\":false}}", otras, otras, errores));
  TEST_ASSERT_TRUE(luz_dentro(otras.luz, 420));
}

void test_combinar_parcial_y_todo_o_nada() {
  Funciones actual = funciones_de_fabrica();
  Funciones nuevas;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"luz\":{\"encender_min\":1200,\"apagar_min\":360},"
                            "\"recirculacion\":{\"con_niebla\":false}}",
                            actual, nuevas, errores));
  TEST_ASSERT_EQUAL(1200, nuevas.luz.encender_min);
  TEST_ASSERT_EQUAL(360, nuevas.luz.apagar_min);
  TEST_ASSERT_FALSE(nuevas.recirculacion.con_niebla);
  TEST_ASSERT_EQUAL(1800, nuevas.recirculacion.periodo_s);
  TEST_ASSERT_EQUAL(30, nuevas.rellenado.max_s);

  struct Caso {
    const char* json;
    const char* campo;
  } const casos[] = {
      {"{\"luz\":{\"encender_min\":480,\"apagar_min\":480}}", "luz.apagar_min"},
      {"{\"luz\":{\"encender_min\":0,\"apagar_min\":1201}}", "luz.apagar_min"},
      {"{\"luz\":{\"encender_min\":1440}}", "luz.encender_min"},
      {"{\"luz\":{\"encender_min\":-1}}", "luz.encender_min"},
      {"{\"luz\":{\"encender_min\":\"08:00\"}}", "luz.encender_min"},
      {"{\"luz\":{\"color\":1}}", "luz.color"},
      {"{\"luz\":{\"apagada\":1}}", "luz.apagada"},
      {"{\"luz\":{\"apagada\":\"si\"}}", "luz.apagada"},
      {"{\"luz\":{\"apagada\":true,\"apagar_min\":480}}", "luz.apagar_min"},
      {"{\"pulverizado\":{}}", "pulverizado"},
      {"{\"co2\":{\"pulso_s\":11}}", "co2.pulso_s"},
      {"{\"co2\":{\"pausa_s\":119}}", "co2.pausa_s"},
      {"{\"co2\":{\"max_dia_s\":1801}}", "co2.max_dia_s"},
      {"{\"co2\":{\"techo_ppm\":2000}}", "co2.techo_ppm"},
      {"{\"co2\":{\"caudal_l_h\":3001}}", "co2.caudal_l_h"},
      {"{\"riego\":{\"dosis_s\":121}}", "riego.dosis_s"},
      {"{\"riego\":{\"dosis_s\":0}}", "riego.dosis_s"},
      {"{\"riego\":{\"pausa_s\":599}}", "riego.pausa_s"},
      {"{\"riego\":{\"max_dia_s\":1201}}", "riego.max_dia_s"},
      {"{\"riego\":{\"dosis_s\":60,\"max_dia_s\":50}}", "riego.max_dia_s"},
      {"{\"riego\":{\"umbral_pct\":81}}", "riego.umbral_pct"},
      {"{\"riego\":{\"modo\":\"manual\"}}", "riego.modo"},
      {"{\"riego\":{\"sonda\":\"sustrato\"}}", "riego.sonda"},
      {"{\"riego\":{\"modo\":\"horario\"}}", "riego.horas_min"},
      {"{\"riego\":{\"horas_min\":[1440]}}", "riego.horas_min"},
      {"{\"riego\":{\"horas_min\":[1,200,400,600,800]}}", "riego.horas_min"},
      {"{\"riego\":{\"horas_min\":[480,500]}}", "riego.horas_min"},
      {"{\"riego\":{\"horas_min\":[1430,5]}}", "riego.horas_min"},
      {"{\"riego\":{\"litros\":1}}", "riego.litros"},
      {"{\"secado\":{\"max_s\":7201}}", "secado.max_s"},
      {"{\"secado\":{\"pausa_s\":179}}", "secado.pausa_s"},
      {"{\"secado\":{\"orden\":\"secar\"}}", "secado.orden"},
      {"{\"secado\":{\"orden\":1}}", "secado.orden"},
      {"{\"secado\":{\"modo\":1}}", "secado.modo"},
      {"{\"frio\":{\"max_s\":7201}}", "frio.max_s"},
      {"{\"frio\":{\"max_s\":299}}", "frio.max_s"},
      {"{\"frio\":{\"pausa_s\":179}}", "frio.pausa_s"},
      {"{\"frio\":{\"orden\":\"solo_secar\"}}", "frio.orden"},
      {"{\"frio\":{\"suelo_c\":4}}", "frio.suelo_c"},
      {"{\"luz\":3}", "luz"},
      {"{\"recirculacion\":{\"duracion_s\":1800}}", "recirculacion.duracion_s"},
      {"{\"recirculacion\":{\"periodo_s\":600,\"duracion_s\":901}}", "recirculacion.duracion_s"},
      {"{\"recirculacion\":{\"con_niebla\":1}}", "recirculacion.con_niebla"},
      {"{\"recirculacion\":{\"continua\":1}}", "recirculacion.continua"},
      {"{\"recirculacion\":{\"periodo_s\":59}}", "recirculacion.periodo_s"},
      {"{\"rellenado\":{\"max_s\":4}}", "rellenado.max_s"},
      {"{\"rellenado\":{\"max_s\":301}}", "rellenado.max_s"},
      {"{\"rellenado\":{\"pausa_s\":59}}", "rellenado.pausa_s"},
      {"{\"rellenado\":{\"rellenados_dia_max\":0}}", "rellenado.rellenados_dia_max"},
      {"{\"rellenado\":{\"rellenados_dia_max\":49}}", "rellenado.rellenados_dia_max"},
  };
  for (const Caso& caso : casos) {
    Funciones r = actual;
    r.luz.encender_min = 7;
    Funciones antes = r;
    std::vector<DetalleError> e;
    TEST_ASSERT_FALSE_MESSAGE(combinar(caso.json, actual, r, e), caso.json);
    TEST_ASSERT_TRUE_MESSAGE(hay_error(e, caso.campo), caso.json);
    TEST_ASSERT_TRUE_MESSAGE(r == antes, caso.json);
  }
}

void test_la_recirculacion_no_pasa_del_maximo_del_ventilador() {
  consignas.max_ventilador_s = 60;
  Funciones nuevas;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(combinar("{\"recirculacion\":{\"duracion_s\":61}}", funciones_de_fabrica(),
                             nuevas, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "recirculacion.duracion_s"));
  errores.clear();
  TEST_ASSERT_TRUE(combinar("{\"recirculacion\":{\"duracion_s\":60}}", funciones_de_fabrica(),
                            nuevas, errores));
}

void test_nvs_ida_y_vuelta_y_tolerante_con_lo_desconocido() {
  Funciones f = funciones_de_fabrica();
  f.luz.encender_min = 1320;
  f.luz.apagar_min = 600;
  f.recirculacion.con_niebla = false;
  f.recirculacion.continua = true;
  f.rellenado.max_s = 45;
  f.secado.orden = OrdenSecado::ALaVez;
  f.secado.max_s = 1800;
  f.secado.pausa_s = 900;
  f.frio.orden = OrdenFrio::SoloEnfriar;
  f.frio.max_s = 1200;
  f.frio.pausa_s = 300;
  f.co2.pulso_s = 7;
  f.co2.pausa_s = 240;
  f.co2.max_dia_s = 1200;
  f.co2.caudal_l_h = 90;
  f.riego.modo = ModoRiego::Horario;
  f.riego.sonda = 1;
  f.riego.cuantas_horas = 2;
  f.riego.horas_min[0] = 480;
  f.riego.horas_min[1] = 1200;
  Funciones leida;
  TEST_ASSERT_TRUE(leer_texto(serializar_funciones(f).c_str(), leida));
  TEST_ASSERT_TRUE(leida == f);
  // Lo de un firmware posterior se ignora; lo que falta, de fábrica.
  TEST_ASSERT_TRUE(leer_texto("{\"luz\":{\"encender_min\":600,\"brillo\":3},\"frio\":{}}", leida));
  TEST_ASSERT_EQUAL(600, leida.luz.encender_min);
  TEST_ASSERT_EQUAL(1200, leida.luz.apagar_min);
  // Lo que no vale deja `resultado` como estaba.
  Funciones antes = leida;
  TEST_ASSERT_FALSE(leer_texto("no es json", leida));
  TEST_ASSERT_FALSE(leer_texto("[]", leida));
  TEST_ASSERT_FALSE(leer_texto("{\"rellenado\":{\"max_s\":3000}}", leida));
  TEST_ASSERT_FALSE(leer_texto("{\"luz\":{\"encender_min\":0,\"apagar_min\":1300}}", leida));
  TEST_ASSERT_TRUE(leida == antes);
}

// --- API ---

void test_get_y_put_de_funciones() {
  Peticion p;
  p.metodo = "GET";
  p.ruta = "/api/funciones";
  Respuesta r = atender(p, entorno);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"luz\":{\"encender_min\":480,\"apagar_min\":1200,\"brillo_pct\":100,\"rampa_min\":0,\"corte_c\":35,\"apagada\":false},"
      "\"recirculacion\":{\"periodo_s\":1800,\"duracion_s\":120,\"con_niebla\":true,\"continua\":false},"
      "\"rellenado\":{\"max_s\":30,\"pausa_s\":1800,\"rellenados_dia_max\":4},"
      "\"riego\":{\"modo\":\"apagado\",\"sonda\":\"suelo_1\",\"umbral_pct\":30,\"dosis_s\":30,"
      "\"pausa_s\":1800,\"max_dia_s\":600,\"horas_min\":[]},"
      "\"secado\":{\"orden\":\"ventilar_primero\",\"max_s\":3600,\"pausa_s\":600},"
      "\"frio\":{\"orden\":\"ventilar_primero\",\"max_s\":3600,\"pausa_s\":600},"
      "\"co2\":{\"pulso_s\":2,\"pausa_s\":180,\"max_dia_s\":600,\"caudal_l_h\":0},"
      "\"ciclo\":{\"activo\":false,\"dia_desde_min\":480,\"noche_desde_min\":1200,\"noche\":"
      "{\"humedad\":{\"objetivo_pct\":90,\"banda_pct\":5,\"maxima_pct\":null,\"vpd_objetivo_kpa\":null,\"modo\":\"humedad\",\"regular\":true},"
      "\"co2\":{\"maximo_ppm\":800,\"minimo_ppm\":null,\"regular\":true},\"temperatura\":{\"objetivo_c\":21,\"banda_c\":1.5,\"maxima_c\":null,\"regular\":true},"
      "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60,\"regular\":true},"
      "\"tiempos_maximos\":{\"atomizadores_s\":120,\"ventilador_s\":900,\"calentador_s\":600,"
      "\"pausa_s\":300}},\"tramos\":[]},\"potencias\":{},\"luces\":{}}",
      r.cuerpo.c_str());
  r = put_funciones("{\"luz\":{\"encender_min\":420}}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, guardadas);
  TEST_ASSERT_EQUAL(420, funciones_api.luz.encender_min);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"encender_min\":420"));
  // Repetir lo que hay no escribe en la NVS.
  TEST_ASSERT_EQUAL(200, put_funciones("{\"luz\":{\"encender_min\":420}}").codigo);
  TEST_ASSERT_EQUAL(1, guardadas);
}

void test_put_de_funciones_que_no_vale_o_no_se_guarda() {
  Respuesta r = put_funciones("{\"luz\":{\"apagar_min\":480}}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"funcion_invalida\""));
  TEST_ASSERT_EQUAL(0, guardadas);
  guardado_ok = false;
  r = put_funciones("{\"luz\":{\"encender_min\":420}}");
  TEST_ASSERT_EQUAL(500, r.codigo);
  TEST_ASSERT_EQUAL(480, funciones_api.luz.encender_min);
}

void test_put_de_funciones_pide_el_token_de_escrituras() {
  entorno.token = "token-de-la-caja";
  TEST_ASSERT_EQUAL(401, put_funciones("{\"luz\":{\"encender_min\":420}}").codigo);
  TEST_ASSERT_EQUAL(0, guardadas);
  TEST_ASSERT_EQUAL(200, put_funciones("{\"luz\":{\"encender_min\":420}}",
                                       "Bearer token-de-la-caja")
                             .codigo);
  TEST_ASSERT_TRUE(es_escritura("PUT", "/api/funciones"));
}

// --- Luz ---

void test_la_luz_sigue_su_horario() {
  a_las(479);
  espera(luz(ciclo(0)), false, motivo::FUERA_DE_HORARIO);
  a_las(480);
  espera(luz(ciclo(60)), true, motivo::HORARIO);
  a_las(1199);
  espera(luz(ciclo(120)), true, motivo::HORARIO);
  a_las(1200);
  espera(luz(ciclo(180)), false, motivo::FUERA_DE_HORARIO);
}

void test_la_luz_cruza_la_medianoche() {
  entradas.funciones.luz.encender_min = 22 * 60;
  entradas.funciones.luz.apagar_min = 6 * 60;
  a_las(1439);
  espera(luz(ciclo(0)), true, motivo::HORARIO);
  a_las(0);
  espera(luz(ciclo(60)), true, motivo::HORARIO);
  a_las(359);
  espera(luz(ciclo(120)), true, motivo::HORARIO);
  a_las(360);
  espera(luz(ciclo(180)), false, motivo::FUERA_DE_HORARIO);
}

void test_la_luz_sigue_el_cambio_de_hora_sin_la_web() {
  // 29 de marzo de 2026: a las 01:00 UTC, en Madrid, las 02:00 pasan a ser las 03:00. La luz
  // enciende a las 03:00 locales: con el salto, en el mismo instante.
  RelojPared reloj;
  CambioHora cambio;
  cambio.hay = true;
  cambio.epoch_s = 1774746000;
  cambio.desfase_min = 120;
  reloj.poner(1774746000 - 60, 60, cambio, 0);
  entradas.funciones.luz.encender_min = 3 * 60;
  entradas.funciones.luz.apagar_min = 23 * 60;
  entradas.hora_valida = true;
  entradas.minuto_del_dia = reloj.minuto_del_dia(59);
  espera(luz(ciclo(59)), false, motivo::FUERA_DE_HORARIO);
  entradas.minuto_del_dia = reloj.minuto_del_dia(60);
  TEST_ASSERT_EQUAL(180, entradas.minuto_del_dia);
  espera(luz(ciclo(60)), true, motivo::HORARIO);
}

void test_sin_hora_la_luz_queda_apagada_y_va_en_fallos() {
  entradas.hora_valida = false;
  entradas.minuto_del_dia = 600;  // sin hora, el minuto no se mira
  const SalidasControl& s = ciclo(0);
  espera(luz(s), false, motivo::SIN_HORA);
  Instantanea foto;
  volcar_actuadores(s, foto);
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  JsonArrayConst fallos = d["fallos"].as<JsonArrayConst>();
  TEST_ASSERT_EQUAL(1, fallos.size());
  TEST_ASSERT_EQUAL_STRING("hora", fallos[0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_hora", fallos[0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("luz", d["actuadores"]["luz"]["funcion"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_hora", d["actuadores"]["luz"]["motivo"].as<const char*>());
  // Con hora, el fallo se va.
  foto.hora.poner(1781481600, 120, CambioHora(), 0);
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_EQUAL(0, d["fallos"].as<JsonArrayConst>().size());
}

void test_sin_luz_montada_no_hay_fallo_de_hora() {
  configurar(false);
  const SalidasControl& s = ciclo(0);
  espera(luz(s), false, motivo::NO_INSTALADO);
  a_las(600);
  espera(luz(ciclo(1)), false, motivo::NO_INSTALADO);
  Instantanea foto;
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_EQUAL(0, d["fallos"].as<JsonArrayConst>().size());
}

void test_la_luz_sigue_encendida_en_la_pausa_de_mantenimiento() {
  a_las(600);
  entradas.en_pausa = true;
  const SalidasControl& s = ciclo(0);
  espera(luz(s), true, motivo::HORARIO);
  espera(aire(s), false, motivo::PAUSA);
  espera(s.atomizador_a, false, motivo::PAUSA);
}

void test_fuera_de_servicio_la_luz_se_apaga_pero_se_puede_probar() {
  a_las(600);
  entradas.fuera_de_servicio = true;
  espera(luz(ciclo(0)), false, motivo::FUERA_DE_SERVICIO);
  entradas.prueba = ACT_LUZ;
  entradas.prueba_encendida = true;
  espera(luz(ciclo(1)), true, motivo::PRUEBA);
  entradas.prueba_encendida = false;
  espera(luz(ciclo(2)), false, motivo::FUERA_DE_SERVICIO);
  // La prueba de la luz dura como mucho 10 s.
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Luz, 10, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Luz, 11, 1));
}

void test_la_luz_no_pasa_de_20_horas_seguidas() {
  // Un horario de 20 h y la hora parada dentro (un cambio de hora o un horario nuevo a medio
  // tramo podrían alargarlo): a las 20 h se apaga y descansa una hora.
  entradas.funciones.luz.encender_min = 0;
  entradas.funciones.luz.apagar_min = 1200;
  a_las(600);
  espera(luz(ciclo(0)), true, motivo::HORARIO);
  for (uint32_t t = 60; t < LUZ_MAXIMA_S; t += 60) ciclo(t);
  const SalidasControl& casi = ciclo(LUZ_MAXIMA_S - 1);
  espera(luz(casi), true, motivo::HORARIO);
  const SalidasControl& tope = ciclo(LUZ_MAXIMA_S);
  espera(luz(tope), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(LUZ_PAUSA_S, luz(tope).bloqueo_restante_s);
  espera(luz(ciclo(LUZ_MAXIMA_S + LUZ_PAUSA_S - 1)), false, motivo::TIEMPO_MAXIMO);
  espera(luz(ciclo(LUZ_MAXIMA_S + LUZ_PAUSA_S)), true, motivo::HORARIO);
}

// --- Recirculación ---

void test_la_recirculacion_funciona_con_los_sensores_caidos() {
  // Sin SHT45 ni SCD40: los atomizadores, el calentador y el CO2 no hacen nada; la
  // recirculación sigue su ciclo.
  entradas.sht45_ok = false;
  entradas.scd40_ok = false;
  entradas.funciones.recirculacion.periodo_s = 600;
  entradas.funciones.recirculacion.duracion_s = 60;
  const SalidasControl& s = ciclo(0);
  espera(aire(s), true, motivo::RECIRCULACION);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(aire(ciclo(59)), true, motivo::RECIRCULACION);
  espera(aire(ciclo(60)), false, motivo::EN_CONSIGNA);
  espera(aire(ciclo(599)), false, motivo::EN_CONSIGNA);
  espera(aire(ciclo(600)), true, motivo::RECIRCULACION);
}

void test_la_recirculacion_acompana_a_la_niebla() {
  entradas.sht45_ok = true;
  entradas.temperatura_c = 21;
  entradas.humedad_pct = 90;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  ciclo(0);
  ciclo(120);
  espera(aire(ciclo(121)), false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 60;
  const SalidasControl& niebla = ciclo(200);
  espera(niebla.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(aire(niebla), true, motivo::NIEBLA);
  entradas.humedad_pct = 96;
  espera(aire(ciclo(210)), false, motivo::EN_CONSIGNA);
  // Sin `con_niebla`, solo el ciclo periódico.
  entradas.funciones.recirculacion.con_niebla = false;
  entradas.humedad_pct = 60;
  const SalidasControl& sin = ciclo(220);
  espera(sin.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(aire(sin), false, motivo::EN_CONSIGNA);
}

void test_la_recirculacion_se_apaga_en_pausa_y_fuera_de_servicio() {
  espera(aire(ciclo(0)), true, motivo::RECIRCULACION);
  entradas.en_pausa = true;
  espera(aire(ciclo(30)), false, motivo::PAUSA);
  // La prueba no se admite en pausa: el lazo ni la mira.
  entradas.prueba = ACT_AIRE;
  entradas.prueba_encendida = true;
  espera(aire(ciclo(31)), false, motivo::PAUSA);
  entradas.prueba = Actuador::Ninguno;
  entradas.en_pausa = false;
  // El ciclo cortado a medias se hace entero al terminar la pausa.
  espera(aire(ciclo(100)), true, motivo::RECIRCULACION);
  espera(aire(ciclo(219)), true, motivo::RECIRCULACION);
  espera(aire(ciclo(220)), false, motivo::EN_CONSIGNA);
  entradas.fuera_de_servicio = true;
  espera(aire(ciclo(1900)), false, motivo::FUERA_DE_SERVICIO);
}

void test_la_recirculacion_lleva_el_tiempo_maximo_del_ventilador() {
  // Una consigna bajada después: el GuardaTiempo la corta aunque el ciclo pida más.
  consignas.max_ventilador_s = 30;
  entradas.funciones.recirculacion.duracion_s = 120;
  espera(aire(ciclo(0)), true, motivo::RECIRCULACION);
  const SalidasControl& tope = ciclo(30);
  espera(aire(tope), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, aire(tope).bloqueo_restante_s);
}

// --- Recirculación continua ---

void test_continua_la_recirculacion_no_para_en_24_horas() {
  // Un ciclo que sin `continua` se corta, y un máximo que también la cortaría.
  consignas.max_ventilador_s = 60;
  entradas.funciones.recirculacion.duracion_s = 60;
  entradas.funciones.recirculacion.continua = true;
  for (uint32_t t = 0; t <= 86400; t++) {
    // Con los sensores que van y vienen, y con niebla o sin ella.
    entradas.sht45_ok = (t / 1000) % 2 == 0;
    entradas.temperatura_c = 21;
    entradas.humedad_pct = (t / 500) % 2 == 0 ? 60 : 97;
    const EstadoActuador& a = aire(ciclo(t));
    if (!a.encendido || std::strcmp(a.motivo, motivo::CONTINUA) != 0 || a.encendido_s != t ||
        a.bloqueo_restante_s != 0 || lazo->salidas().extras[AIRE].potencia_pct != 100) {
      TEST_FAIL_MESSAGE("la recirculación continua ha parado");
    }
  }
  // Al quitarla decide de nuevo, sin bloqueo por lo que llevaba: un ciclo y para.
  entradas.funciones.recirculacion.continua = false;
  entradas.funciones.recirculacion.duracion_s = 30;
  entradas.funciones.recirculacion.con_niebla = false;
  espera(aire(ciclo(86401)), true, motivo::RECIRCULACION);
  espera(aire(ciclo(86430)), true, motivo::RECIRCULACION);
  espera(aire(ciclo(86431)), false, motivo::EN_CONSIGNA);
}

void test_continua_enciende_aunque_estuviera_en_su_pausa_de_seguridad() {
  consignas.max_ventilador_s = 30;
  ciclo(0);
  espera(aire(ciclo(30)), false, motivo::TIEMPO_MAXIMO);
  entradas.funciones.recirculacion.continua = true;
  const SalidasControl& s = ciclo(31);
  espera(aire(s), true, motivo::CONTINUA);
  TEST_ASSERT_EQUAL(0, aire(s).bloqueo_restante_s);
}

void test_continua_gira_a_su_potencia_si_se_regula() {
  ConfigExtraLazo extra;
  extra.id = "aire";
  extra.funcion = Funcion::Recirculacion;
  extra.regulable = true;
  lazo->configurar_extras(&extra, 1);
  entradas.funciones.cuantas_potencias = 1;
  std::strcpy(entradas.funciones.potencias[0].id, "aire");
  entradas.funciones.potencias[0].pct = 45;
  entradas.funciones.recirculacion.continua = true;
  TEST_ASSERT_EQUAL(45, ciclo(0).extras[0].potencia_pct);
  entradas.en_pausa = true;
  TEST_ASSERT_EQUAL(0, ciclo(1).extras[0].potencia_pct);
}

void test_continua_se_apaga_en_pausa_y_fuera_de_servicio_y_vuelve() {
  entradas.funciones.recirculacion.continua = true;
  espera(aire(ciclo(0)), true, motivo::CONTINUA);
  entradas.en_pausa = true;
  espera(aire(ciclo(5000)), false, motivo::PAUSA);
  espera(aire(ciclo(5600)), false, motivo::PAUSA);
  entradas.en_pausa = false;
  const SalidasControl& s = ciclo(5601);
  espera(aire(s), true, motivo::CONTINUA);
  TEST_ASSERT_EQUAL(0, aire(s).encendido_s);
  entradas.fuera_de_servicio = true;
  espera(aire(ciclo(5700)), false, motivo::FUERA_DE_SERVICIO);
  espera(aire(ciclo(90000)), false, motivo::FUERA_DE_SERVICIO);
  entradas.fuera_de_servicio = false;
  espera(aire(ciclo(90001)), true, motivo::CONTINUA);
}

void test_continua_sin_montar_no_enciende() {
  ConfigExtraLazo extra;
  extra.id = "aire";
  extra.funcion = Funcion::Recirculacion;
  extra.instalada = false;
  lazo->configurar_extras(&extra, 1);
  entradas.funciones.recirculacion.continua = true;
  espera(ciclo(0).extras[0].estado, false, motivo::NO_INSTALADO);
}

void test_continua_y_la_prueba_de_salidas() {
  entradas.funciones.recirculacion.continua = true;
  ciclo(0);
  // La suya manda mientras dura, también para apagarla entre dos repeticiones, y luego sigue.
  entradas.prueba = ACT_AIRE;
  entradas.prueba_encendida = true;
  espera(aire(ciclo(4000)), true, motivo::PRUEBA);
  entradas.prueba_encendida = false;
  espera(aire(ciclo(4005)), false, motivo::PRUEBA);
  entradas.prueba = Actuador::Ninguno;
  espera(aire(ciclo(4010)), true, motivo::CONTINUA);
  // La de otra salida no la toca, como antes.
  entradas.prueba = ACT_LUZ;
  entradas.prueba_encendida = true;
  const SalidasControl& s = ciclo(4011);
  espera(luz(s), true, motivo::PRUEBA);
  espera(aire(s), true, motivo::CONTINUA);
}

// Dos lazos iguales salvo `continua`, 24 h con lo que haga falta para que todo agote sus tiempos:
// ninguna otra salida cambia ni un segundo, y ninguna pasa seguida de su máximo.
void comparar_con_y_sin_continua(const Funcion* funciones, int cuantas, bool humeda_y_caliente) {
  ConfigExtraLazo extras[MAX_EXTRAS];
  const char* const ids[MAX_EXTRAS] = {"e0", "e1", "e2", "e3", "e4", "e5"};
  TEST_ASSERT_TRUE(cuantas <= MAX_EXTRAS);
  for (int i = 0; i < cuantas; i++) {
    extras[i].id = ids[i];
    extras[i].funcion = funciones[i];
  }
  LazoControl* con = new LazoControl();
  LazoControl* sin = new LazoControl();
  con->configurar_extras(extras, cuantas);
  sin->configurar_extras(extras, cuantas);
  consignas.max_ventilador_s = 300;
  consignas.renovacion_periodo_s = 7200;
  consignas.humedad_maxima_pct = 95.5;
  consignas.temperatura_maxima_c = 26;
  EntradasControl e;
  e.sht45_ok = true;
  e.scd40_ok = true;
  e.humedad_pct = humeda_y_caliente ? 98 : 50;
  e.temperatura_c = humeda_y_caliente ? 30 : 12;
  e.co2_ppm = 3000;
  e.hora_valida = true;
  e.deposito_sensor = true;
  e.sin_agua = humeda_y_caliente;
  e.suelo_ok[0] = true;
  e.suelo_pct[0] = 10;
  e.funciones.riego.modo = ModoRiego::Humedad;
  // Sin esto no apagaría nunca: el tope de la luz es de 20 h seguidas.
  e.funciones.luz.encender_min = 0;
  e.funciones.luz.apagar_min = 1200;
  uint32_t maximos_extraccion = 0;
  bool antes_bloqueado = false;
  for (uint32_t t = 0; t < 86400; t++) {
    e.ahora_s = t;
    e.minuto_del_dia = static_cast<int>(t / 60);
    e.utc_s = 1800000000 + static_cast<int64_t>(t);
    e.funciones.recirculacion.continua = true;
    const SalidasControl& a = con->actualizar(e, consignas);
    e.funciones.recirculacion.continua = false;
    const SalidasControl& b = sin->actualizar(e, consignas);
    auto iguales = [](const EstadoActuador& x, const EstadoActuador& y) {
      return x.encendido == y.encendido && std::strcmp(x.motivo, y.motivo) == 0 &&
             x.encendido_s == y.encendido_s && x.bloqueo_restante_s == y.bloqueo_restante_s;
    };
    bool vale = iguales(a.atomizador_a, b.atomizador_a) && iguales(a.atomizador_b, b.atomizador_b) &&
                iguales(a.ventilador, b.ventilador) && iguales(a.calentador, b.calentador) &&
                a.ventilador.encendido_s < 300 && a.atomizador_a.encendido_s < 120 &&
                a.calentador.encendido_s < 600;
    for (int i = 0; i < cuantas; i++) {
      if (funciones[i] == Funcion::Recirculacion) {
        vale = vale && a.extras[i].estado.encendido;
      } else {
        vale = vale && iguales(a.extras[i].estado, b.extras[i].estado);
      }
      if (funciones[i] == Funcion::Extraccion) vale = vale && a.extras[i].estado.encendido_s < 300;
    }
    if (!vale) TEST_FAIL_MESSAGE("la recirculación continua ha cambiado otra salida");
    const bool bloqueado = std::strcmp(a.ventilador.motivo, motivo::TIEMPO_MAXIMO) == 0;
    if (bloqueado && !antes_bloqueado) maximos_extraccion++;
    antes_bloqueado = bloqueado;
  }
  // 300 s encendido y 300 s de pausa, con el CO2 siempre alto: uno cada 10 min.
  TEST_ASSERT_UINT32_WITHIN(1, 144, maximos_extraccion);
  delete con;
  delete sin;
}

void test_continua_ninguna_otra_funcion_se_salta_su_maximo_ni_su_pausa() {
  const Funcion fria[] = {Funcion::Recirculacion, Funcion::Extraccion, Funcion::Humedad,
                          Funcion::Calor,         Funcion::Luz,        Funcion::Riego};
  comparar_con_y_sin_continua(fria, 6, false);
  setUp();
  const Funcion caliente[] = {Funcion::Extraccion, Funcion::Secado, Funcion::Frio,
                              Funcion::Rellenado,  Funcion::Co2,    Funcion::Recirculacion};
  comparar_con_y_sin_continua(caliente, 6, true);
}

void test_continua_volver_a_un_firmware_anterior_deja_parametros_validos() {
  Funciones f = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"recirculacion\":{\"periodo_s\":600,\"duracion_s\":60,\"continua\":true}}",
                            f, f, errores));
  JsonDocument d;
  deserializeJson(d, serializar_funciones_para_anterior(f));
  // El ciclo que tenía va entero al lado, y el campo nuevo es uno que no conoce: los ignora todos
  // al leer la NVS (como aquí `otro`), sin tirar el grupo.
  JsonObject r = d["recirculacion"];
  TEST_ASSERT_TRUE(r["continua"].as<bool>());
  r.remove("continua");
  r["otro"] = true;
  std::string texto;
  serializeJson(d, texto);
  Funciones anterior;
  TEST_ASSERT_TRUE(leer_texto(texto.c_str(), anterior));
  TEST_ASSERT_EQUAL(600, anterior.recirculacion.periodo_s);
  TEST_ASSERT_EQUAL(60, anterior.recirculacion.duracion_s);
  TEST_ASSERT_TRUE(anterior.recirculacion.con_niebla);
  // Y lo que ese guarde, sin el campo, vuelve por ciclos.
  TEST_ASSERT_FALSE(anterior.recirculacion.continua);
  // Con `continua` el ciclo se sigue validando: no puede quedar guardado uno que aquel rechace.
  TEST_ASSERT_FALSE(combinar("{\"recirculacion\":{\"duracion_s\":600}}", f, f, errores));
}

// --- Ciclo día y noche de las consignas ---

void test_ciclo_de_fabrica_apagado_y_tramo_de_dia() {
  Funciones f = funciones_de_fabrica();
  TEST_ASSERT_FALSE(f.ciclo.activo);
  TEST_ASSERT_EQUAL(480, f.ciclo.dia_desde_min);
  TEST_ASSERT_EQUAL(1200, f.ciclo.noche_desde_min);
  // Apagado, siempre de día, sea la hora que sea.
  TEST_ASSERT_TRUE(tramo_en_vigor(f.ciclo, true, 0) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(f.ciclo, true, 1300) == Tramo::Dia);
  TEST_ASSERT_EQUAL_STRING("dia", texto_tramo(Tramo::Dia));
  TEST_ASSERT_EQUAL_STRING("noche", texto_tramo(Tramo::Noche));
}

void test_ciclo_cambia_de_tramo_a_su_hora_y_cruza_la_medianoche() {
  CicloDiaNoche c;
  c.activo = true;  // día desde las 08:00, noche desde las 20:00: la noche cruza la medianoche
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 479) == Tramo::Noche);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 480) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 1199) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 1200) == Tramo::Noche);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 1439) == Tramo::Noche);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 0) == Tramo::Noche);
  // Al revés: el día cruza la medianoche (día desde las 22:00, noche desde las 06:00).
  c.dia_desde_min = 1320;
  c.noche_desde_min = 360;
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 0) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 359) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 360) == Tramo::Noche);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 1319) == Tramo::Noche);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 1320) == Tramo::Dia);
}

void test_ciclo_sin_hora_o_con_un_minuto_absurdo_es_de_dia() {
  CicloDiaNoche c;
  c.activo = true;
  TEST_ASSERT_TRUE(tramo_en_vigor(c, false, 0) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, false, -1) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, -1) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 1440) == Tramo::Dia);
  // Un ciclo con las dos horas iguales no pasa la validación; si llegara, de día.
  c.noche_desde_min = c.dia_desde_min;
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 0) == Tramo::Dia);
  // Las consignas en vigor son las de día: la misma referencia.
  c = CicloDiaNoche();
  c.activo = true;
  c.noche.humedad_objetivo_pct = 80;
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, false, 0) == &consignas);
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, true, 600) == &consignas);
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, true, 0) == &c.noche);
}

void test_ciclo_put_parcial_y_las_de_noche_se_validan_enteras() {
  Funciones r = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"ciclo\":{\"activo\":true,\"dia_desde_min\":420,\"noche_desde_min\":1260,"
      "\"noche\":{\"humedad\":{\"objetivo_pct\":85},\"temperatura\":{\"objetivo_c\":17.5}}}}",
      r, r, errores));
  TEST_ASSERT_TRUE(r.ciclo.activo);
  TEST_ASSERT_EQUAL(420, r.ciclo.dia_desde_min);
  TEST_ASSERT_EQUAL(1260, r.ciclo.noche_desde_min);
  TEST_ASSERT_EQUAL_DOUBLE(85, r.ciclo.noche.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(17.5, r.ciclo.noche.temperatura_objetivo_c);
  // Lo que no se nombra de la noche se queda como estaba; los demás grupos, también.
  TEST_ASSERT_EQUAL_DOUBLE(5, r.ciclo.noche.humedad_banda_pct);
  TEST_ASSERT_EQUAL(800, r.ciclo.noche.co2_maximo_ppm);
  TEST_ASSERT_EQUAL(480, r.luz.encender_min);
  // Un cambio parcial posterior de la noche parte de lo que hay.
  TEST_ASSERT_TRUE(combinar("{\"ciclo\":{\"noche\":{\"co2\":{\"maximo_ppm\":1200}}}}", r, r, errores));
  TEST_ASSERT_EQUAL(1200, r.ciclo.noche.co2_maximo_ppm);
  TEST_ASSERT_EQUAL_DOUBLE(85, r.ciclo.noche.humedad_objetivo_pct);

  const Funciones antes = r;
  // Rangos de las consignas, con el campo detrás de `ciclo.noche.`.
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"humedad\":{\"objetivo_pct\":25}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.humedad.objetivo_pct"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"temperatura\":{\"objetivo_c\":31}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.temperatura.objetivo_c"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"tiempos_maximos\":{\"calentador_s\":1801}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.tiempos_maximos.calentador_s"));
  // Reglas entre campos: objetivo + banda, renovación más corta que su periodo y que el
  // máximo del ventilador de la noche, reposo más corto que la pausa de la noche.
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"humedad\":{\"objetivo_pct\":96}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.humedad"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"temperatura\":{\"objetivo_c\":30,\"banda_c\":3}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.temperatura"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"renovacion\":{\"periodo_s\":60,\"duracion_s\":60}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.renovacion"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"tiempos_maximos\":{\"ventilador_s\":30}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.renovacion.duracion_s"));
  errores.clear();
  // La ráfaga y el reposo ya no son consignas (ni de día ni de noche): son ajustes de la caja.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"humedad\":{\"reposo_s\":30}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.humedad.reposo_s"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"humedad\":{\"rafaga_s\":30}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.humedad.rafaga_s"));
  // Campos y tipos.
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":{\"luz\":{\"lux\":3}}}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.luz"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche\":7}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"activo\":1}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.activo"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"dia_desde_min\":1440}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.dia_desde_min"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramo\":\"noche\"}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramo"));
  // El día y la noche no pueden empezar a la vez.
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"noche_desde_min\":420}}", r, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche_desde_min"));
  // Todo o nada: un grupo bueno no entra si el ciclo no vale.
  errores.clear();
  TEST_ASSERT_FALSE(combinar(
      "{\"luz\":{\"encender_min\":420},\"ciclo\":{\"noche\":{\"co2\":{\"maximo_ppm\":399}}}}", r, r, errores));
  TEST_ASSERT_TRUE(r == antes);
}

void test_ciclo_nvs_ida_y_vuelta_y_una_noche_ilegible_lo_deja_apagado() {
  Funciones f = funciones_de_fabrica();
  f.ciclo.activo = true;
  f.ciclo.dia_desde_min = 390;
  f.ciclo.noche_desde_min = 1290;
  f.ciclo.noche.humedad_objetivo_pct = 86.5;
  f.ciclo.noche.temperatura_objetivo_c = 16.2;
  f.ciclo.noche.max_calentador_s = 300;
  f.luz.encender_min = 600;
  Funciones leida;
  TEST_ASSERT_TRUE(leer_texto(serializar_funciones(f).c_str(), leida));
  TEST_ASSERT_TRUE(leida == f);
  // Un guardado de antes del ciclo: apagado y con las de noche de fábrica.
  TEST_ASSERT_TRUE(leer_texto("{\"luz\":{\"encender_min\":600}}", leida));
  TEST_ASSERT_FALSE(leida.ciclo.activo);
  TEST_ASSERT_EQUAL_DOUBLE(90, leida.ciclo.noche.humedad_objetivo_pct);
  // Unas de noche que no se entienden (otro firmware): el ciclo queda apagado y de fábrica,
  // y los demás grupos se conservan. Se regula con las de día.
  TEST_ASSERT_TRUE(leer_texto(
      "{\"luz\":{\"encender_min\":660},\"ciclo\":{\"activo\":true,\"dia_desde_min\":300,"
      "\"noche\":{\"humedad\":{\"objetivo_pct\":20}}}}",
      leida));
  TEST_ASSERT_EQUAL(660, leida.luz.encender_min);
  TEST_ASSERT_FALSE(leida.ciclo.activo);
  TEST_ASSERT_EQUAL(480, leida.ciclo.dia_desde_min);
  TEST_ASSERT_EQUAL_DOUBLE(90, leida.ciclo.noche.humedad_objetivo_pct);
  // Unas de noche de un firmware anterior al 0.29.0, con ráfaga y reposo: se descartan
  // (ahora son ajustes de la caja) y lo demás del ciclo se conserva.
  TEST_ASSERT_TRUE(leer_texto(
      "{\"ciclo\":{\"activo\":true,\"dia_desde_min\":300,\"noche\":{\"humedad\":"
      "{\"objetivo_pct\":86,\"banda_pct\":5,\"rafaga_s\":20,\"reposo_s\":40}}}}",
      leida));
  TEST_ASSERT_TRUE(leida.ciclo.activo);
  TEST_ASSERT_EQUAL(300, leida.ciclo.dia_desde_min);
  TEST_ASSERT_EQUAL_DOUBLE(86, leida.ciclo.noche.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL(std::string::npos, serializar_funciones(leida).find("reposo_s"));
  // Un campo de más en el ciclo, de un firmware posterior, se ignora.
  TEST_ASSERT_TRUE(leer_texto("{\"ciclo\":{\"activo\":true,\"atardecer_min\":30}}", leida));
  TEST_ASSERT_TRUE(leida.ciclo.activo);
}

void test_ciclo_el_put_mas_grande_cabe_en_el_cuerpo_y_se_guarda() {
  // El cuerpo más largo que puede mandar un cliente: todos los grupos con todos sus campos, tal
  // como los devuelve el GET (los valores más largos de cada rango).
  Funciones f = funciones_de_fabrica();
  f.luz.encender_min = 1439;
  f.luz.apagar_min = 1000;
  f.recirculacion = {86400, 3600, false, false};
  f.rellenado = {300, 86400, 48};
  f.ciclo.activo = false;
  f.ciclo.dia_desde_min = 1438;
  f.ciclo.noche_desde_min = 1439;
  Consignas& n = f.ciclo.noche;
  n.humedad_objetivo_pct = 88.5;
  n.humedad_banda_pct = 9.5;
  n.co2_maximo_ppm = 5000;
  n.temperatura_objetivo_c = 26.9;
  n.temperatura_banda_c = 4.9;
  n.renovacion_periodo_s = 7200;
  n.renovacion_duracion_s = 600;
  n.max_atomizadores_s = 600;
  n.max_ventilador_s = 3600;
  n.max_calentador_s = 1800;
  n.max_pausa_s = 1800;
  consignas.max_ventilador_s = 3600;
  // Y seis ventiladores añadidos con el id más largo.
  f.cuantas_potencias = MAX_EXTRAS;
  for (int i = 0; i < MAX_EXTRAS; i++) {
    std::strcpy(f.potencias[i].id, "ventilador_larg0");
    f.potencias[i].id[15] = static_cast<char>('0' + i);
    funciones_api.potencias[i] = f.potencias[i];
    f.potencias[i].pct = 95;
  }
  funciones_api.cuantas_potencias = MAX_EXTRAS;
  std::string cuerpo = serializar_funciones(f);
  TEST_ASSERT_TRUE(cuerpo.size() <= 2048 * 3 / 4);
  Respuesta r = put_funciones(cuerpo);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, guardadas);
  TEST_ASSERT_TRUE(funciones_api == f);
  TEST_ASSERT_EQUAL_STRING(cuerpo.c_str(), r.cuerpo.c_str());
}

void test_ciclo_put_que_no_vale_da_422_y_no_guarda() {
  Respuesta r = put_funciones("{\"ciclo\":{\"activo\":true,\"noche\":{\"temperatura\":{\"objetivo_c\":35}}}}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"ciclo.noche.temperatura.objetivo_c\""));
  TEST_ASSERT_EQUAL(0, guardadas);
  TEST_ASSERT_FALSE(funciones_api.ciclo.activo);
}

// Lo que dice /api/estado del ciclo.
void estado_del_ciclo(bool activo, bool noche, bool hora_valida, JsonDocument& d) {
  Instantanea foto;
  foto.ciclo_activo = activo;
  foto.ciclo_noche = noche;
  if (hora_valida) foto.hora.poner(HORA_EPOCH_MINIMO_S + 3600, 60, CambioHora(), 0);
  deserializeJson(d, serializar_estado(foto));
}

void test_ciclo_el_estado_dice_el_tramo_en_vigor_y_si_falta_la_hora() {
  JsonDocument d;
  estado_del_ciclo(false, false, true, d);
  TEST_ASSERT_FALSE(d["ciclo"]["activo"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("dia", d["ciclo"]["tramo"].as<const char*>());
  TEST_ASSERT_FALSE(d["ciclo"]["sin_hora"].as<bool>());
  estado_del_ciclo(true, true, true, d);
  TEST_ASSERT_TRUE(d["ciclo"]["activo"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("noche", d["ciclo"]["tramo"].as<const char*>());
  TEST_ASSERT_FALSE(d["ciclo"]["sin_hora"].as<bool>());
  // Activo y sin hora de pared: de día, y lo dice.
  estado_del_ciclo(true, false, false, d);
  TEST_ASSERT_EQUAL_STRING("dia", d["ciclo"]["tramo"].as<const char*>());
  TEST_ASSERT_TRUE(d["ciclo"]["sin_hora"].as<bool>());
  // Apagado y sin hora no es un aviso del ciclo.
  estado_del_ciclo(false, false, false, d);
  TEST_ASSERT_FALSE(d["ciclo"]["sin_hora"].as<bool>());
}

void test_ciclo_la_pausa_de_noche_no_baja_hasta_el_reposo_de_la_caja() {
  // Con el reposo de la caja (90 s, de fábrica) una pausa de noche de 90 no vale.
  Funciones r = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  JsonDocument d;
  deserializeJson(d, "{\"ciclo\":{\"noche\":{\"tiempos_maximos\":{\"pausa_s\":90}}}}");
  TEST_ASSERT_FALSE(combinar_funciones(funciones_de_fabrica(), d.as<JsonObjectConst>(), consignas,
                                       r, errores, 90));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche.tiempos_maximos.pausa_s"));
  errores.clear();
  TEST_ASSERT_TRUE(combinar_funciones(funciones_de_fabrica(), d.as<JsonObjectConst>(), consignas,
                                      r, errores, 89));
  TEST_ASSERT_EQUAL(90, r.ciclo.noche.max_pausa_s);
  // Por la API, con los ajustes de la caja en el entorno: 422 en la pausa de noche.
  Ajustes ajustes = ajustes_de_fabrica();
  entorno.ajustes = &ajustes;
  Respuesta respuesta =
      put_funciones("{\"ciclo\":{\"noche\":{\"tiempos_maximos\":{\"pausa_s\":60}}}}");
  TEST_ASSERT_EQUAL(422, respuesta.codigo);
  TEST_ASSERT_NOT_NULL(strstr(respuesta.cuerpo.c_str(), "\"ciclo.noche.tiempos_maximos.pausa_s\""));
  TEST_ASSERT_EQUAL(0, guardadas);
  TEST_ASSERT_EQUAL(300, funciones_api.ciclo.noche.max_pausa_s);
  respuesta = put_funciones("{\"ciclo\":{\"noche\":{\"tiempos_maximos\":{\"pausa_s\":91}}}}");
  TEST_ASSERT_EQUAL(200, respuesta.codigo);
  TEST_ASSERT_EQUAL(91, funciones_api.ciclo.noche.max_pausa_s);
  entorno.ajustes = nullptr;
}

void test_ciclo_la_rafaga_y_el_reposo_de_la_caja_valen_de_dia_y_de_noche() {
  entradas.funciones = funciones_de_fabrica();
  entradas.funciones.ciclo.activo = true;
  entradas.funciones.ciclo.noche.humedad_objetivo_pct = 85;
  entradas.sht45_ok = true;
  entradas.humedad_pct = 60.0;
  entradas.temperatura_c = 22.0;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  // De noche: 10 s de niebla y 30 de reposo.
  a_las(22 * 60);
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(9).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(10).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(39).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(40).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // De día, lo mismo: la ráfaga y el reposo no dependen del tramo.
  a_las(12 * 60);
  espera(ciclo(49).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(50).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(79).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(80).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_ciclo_el_reposo_no_pasa_de_la_pausa_de_las_consignas_en_vigor() {
  // Aunque llegara un reposo que no cabe (la validación no lo deja), el lazo lo recorta a la
  // pausa de seguridad de las consignas en vigor menos 1.
  entradas.funciones = funciones_de_fabrica();
  entradas.funciones.ciclo.activo = true;
  entradas.funciones.ciclo.noche.max_pausa_s = 30;
  entradas.sht45_ok = true;
  entradas.humedad_pct = 60.0;
  entradas.temperatura_c = 22.0;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 90;
  a_las(22 * 60);
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(10).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(38).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(39).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_ciclo_las_de_noche_se_guardan_para_un_firmware_anterior() {
  Funciones f = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"ciclo\":{\"activo\":true,\"noche\":{\"humedad\":{\"objetivo_pct\":50},"
                            "\"renovacion\":{\"regular\":false}}}}",
                            f, f, errores));
  // En la clave de siempre, sin campos nuevos ni valores que ese firmware rechace: si no,
  // apagaría el ciclo.
  std::string texto = serializar_funciones_para_anterior(f);
  TEST_ASSERT_NULL(strstr(texto.c_str(), "regular"));
  Funciones leidas;
  TEST_ASSERT_TRUE(leer_texto(texto.c_str(), leidas));
  TEST_ASSERT_TRUE(leidas.ciclo.activo);
  TEST_ASSERT_EQUAL_DOUBLE(60, leidas.ciclo.noche.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL(7200, leidas.ciclo.noche.renovacion_periodo_s);
  // Y con la clave propia se vuelve a lo guardado, aunque el anterior cambiara la luz.
  leidas.luz.encender_min = 60;
  TEST_ASSERT_TRUE(aplicar_exactas(serializar_exactas(f.ciclo.noche), leidas.ciclo.noche));
  TEST_ASSERT_TRUE(mismas_consignas(f.ciclo.noche, leidas.ciclo.noche));
}

// --- Más de dos tramos al día (`ciclo.tramos`, capacidad `tramos`) ---

// Día 08:00, noche 20:00 y dos tramos de más: 12:00 (HR 60 %) y 23:30 (HR 80 %).
const char* const DOS_TRAMOS =
    "{\"ciclo\":{\"activo\":true,\"tramos\":["
    "{\"desde_min\":1410,\"consignas\":{\"humedad\":{\"objetivo_pct\":80}}},"
    "{\"desde_min\":720,\"consignas\":{\"humedad\":{\"objetivo_pct\":60}}}]}}";

void test_tramos_de_fabrica_no_hay_y_el_ciclo_es_el_de_siempre() {
  Funciones f = funciones_de_fabrica();
  TEST_ASSERT_EQUAL(0, f.ciclo.cuantos_tramos);
  f.ciclo.activo = true;
  for (int minuto = 0; minuto < MINUTOS_DIA; minuto += 7) {
    TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(f.ciclo, true, minuto));
  }
  TEST_ASSERT_NOT_NULL(strstr(serializar_funciones(f).c_str(), "\"tramos\":[]"));
  // Y en la NVS no hay nada que guardar aparte.
  TEST_ASSERT_EQUAL_STRING("", serializar_tramos(f).c_str());
  TEST_ASSERT_NULL(strstr(serializar_funciones_para_anterior(f).c_str(), "tramos"));
}

void test_tramos_put_los_ordena_y_rige_el_que_empezo_el_ultimo() {
  Funciones f = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(DOS_TRAMOS, f, f, errores));
  TEST_ASSERT_EQUAL(2, f.ciclo.cuantos_tramos);
  // Ordenados por su hora, y con lo que no se dijo tomado de las consignas de día.
  TEST_ASSERT_EQUAL(720, f.ciclo.tramos[0].desde_min);
  TEST_ASSERT_EQUAL_DOUBLE(60, f.ciclo.tramos[0].consignas.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL(1410, f.ciclo.tramos[1].desde_min);
  TEST_ASSERT_EQUAL_DOUBLE(80, f.ciclo.tramos[1].consignas.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(consignas.temperatura_objetivo_c,
                           f.ciclo.tramos[1].consignas.temperatura_objetivo_c);
  const CicloDiaNoche& c = f.ciclo;
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, true, 480));
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, true, 719));
  TEST_ASSERT_EQUAL(0, tramo_extra_en_vigor(c, true, 720));
  TEST_ASSERT_EQUAL(0, tramo_extra_en_vigor(c, true, 1199));
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, true, 1200));
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, true, 1409));
  TEST_ASSERT_EQUAL(1, tramo_extra_en_vigor(c, true, 1410));
  TEST_ASSERT_EQUAL(1, tramo_extra_en_vigor(c, true, 0));
  TEST_ASSERT_EQUAL(1, tramo_extra_en_vigor(c, true, 479));
  // El día y la noche de siempre dicen lo mismo que sin tramos: lo que entiende una web anterior.
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 720) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(c, true, 0) == Tramo::Noche);
  // Las consignas en vigor, por referencia.
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, true, 600) == &consignas);
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, true, 800) == &c.tramos[0].consignas);
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, true, 1300) == &c.noche);
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, true, 100) == &c.tramos[1].consignas);
  // Sin hora, con un minuto absurdo o con el ciclo apagado: las de día.
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, false, 800));
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, true, -1));
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(c, true, 1440));
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, c, false, 800) == &consignas);
  f.ciclo.activo = false;
  TEST_ASSERT_EQUAL(-1, tramo_extra_en_vigor(f.ciclo, true, 800));
  // La lista se sustituye entera: una vacía los quita y deja el día y la noche como estaban.
  TEST_ASSERT_TRUE(combinar("{\"ciclo\":{\"tramos\":[]}}", f, f, errores));
  TEST_ASSERT_EQUAL(0, f.ciclo.cuantos_tramos);
  Funciones sin = funciones_de_fabrica();
  TEST_ASSERT_TRUE(sin == f);
}

void test_tramos_cada_uno_dura_al_menos_30_min_y_no_hay_mas_de_cuatro() {
  Funciones f = funciones_de_fabrica();
  Funciones r;
  std::vector<DetalleError> errores;
  // A 29 min del día (08:00), de la noche (20:00) o de otro tramo, también cruzando la medianoche.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":509}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.desde_min"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":1171}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.desde_min"));
  errores.clear();
  TEST_ASSERT_FALSE(
      combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":1430},{\"desde_min\":19}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.1.desde_min"));
  TEST_ASSERT_FALSE(hay_error(errores, "ciclo.tramos.0.desde_min"));
  errores.clear();
  // A 30 justos, vale.
  TEST_ASSERT_TRUE(
      combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":510},{\"desde_min\":1170},{\"desde_min\":1430},"
               "{\"desde_min\":20}]}}",
               f, r, errores));
  TEST_ASSERT_EQUAL(4, r.ciclo.cuantos_tramos);
  TEST_ASSERT_EQUAL(20, r.ciclo.tramos[0].desde_min);
  TEST_ASSERT_EQUAL(1430, r.ciclo.tramos[3].desde_min);
  // Un quinto no cabe: seis tramos al día con el día y la noche.
  TEST_ASSERT_FALSE(
      combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":60},{\"desde_min\":120},{\"desde_min\":180},"
               "{\"desde_min\":240},{\"desde_min\":300}]}}",
               f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos"));
  errores.clear();
  // Con tramos de más, el día y la noche tampoco pueden durar menos de 30 min; sin ellos, como
  // siempre: basta con que sus horas sean distintas.
  TEST_ASSERT_TRUE(combinar("{\"ciclo\":{\"noche_desde_min\":490}}", f, r, errores));
  TEST_ASSERT_FALSE(
      combinar("{\"ciclo\":{\"noche_desde_min\":490,\"tramos\":[{\"desde_min\":900}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.noche_desde_min"));
  errores.clear();
  // Y mover el día o la noche encima de un tramo que ya está tampoco vale.
  TEST_ASSERT_TRUE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":900}]}}", f, f, errores));
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"dia_desde_min\":910}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.desde_min"));
}

void test_tramos_cada_uno_se_valida_entero_con_las_reglas_de_las_consignas() {
  Funciones f = funciones_de_fabrica();
  Funciones r;
  std::vector<DetalleError> errores;
  // Fuera de rango, con el índice del tramo tal como llegó.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":720},{\"desde_min\":600,"
                             "\"consignas\":{\"temperatura\":{\"objetivo_c\":35}}}]}}",
                             f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.1.consignas.temperatura.objetivo_c"));
  errores.clear();
  // Un tiempo máximo por encima de su tope de siempre: ningún límite cambia en un tramo.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"consignas\":"
                             "{\"tiempos_maximos\":{\"atomizadores_s\":601}}}]}}",
                             f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.consignas.tiempos_maximos.atomizadores_s"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"consignas\":"
                             "{\"tiempos_maximos\":{\"calentador_s\":1801}}}]}}",
                             f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.consignas.tiempos_maximos.calentador_s"));
  errores.clear();
  // Una regla entre campos: el máximo de humedad, con su holgura sobre objetivo + banda.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"consignas\":"
                             "{\"humedad\":{\"objetivo_pct\":90,\"banda_pct\":5,\"maxima_pct\":95}}}]}}",
                             f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.consignas.humedad.maxima_pct"));
  errores.clear();
  // La ráfaga y el reposo son de la caja, y un campo de más no cuela.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"consignas\":"
                             "{\"humedad\":{\"rafaga_s\":20}}}]}}",
                             f, r, errores));
  errores.clear();
  TEST_ASSERT_FALSE(
      combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"nombre\":\"siesta\"}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.nombre"));
  errores.clear();
  // Sin hora de inicio, con una que no existe o sin ser una lista.
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"consignas\":{}}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.desde_min"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":[{\"desde_min\":1440}]}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.desde_min"));
  errores.clear();
  TEST_ASSERT_FALSE(combinar("{\"ciclo\":{\"tramos\":{\"desde_min\":720}}}", f, r, errores));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos"));
  errores.clear();
  // La pausa de un tramo tampoco baja hasta el reposo de la niebla de la caja.
  JsonDocument d;
  deserializeJson(d, "{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"consignas\":"
                     "{\"tiempos_maximos\":{\"pausa_s\":90}}}]}}");
  TEST_ASSERT_FALSE(combinar_funciones(f, d.as<JsonObjectConst>(), consignas, r, errores, 90));
  TEST_ASSERT_TRUE(hay_error(errores, "ciclo.tramos.0.consignas.tiempos_maximos.pausa_s"));
  errores.clear();
  TEST_ASSERT_TRUE(combinar_funciones(f, d.as<JsonObjectConst>(), consignas, r, errores, 89));
  TEST_ASSERT_EQUAL(90, r.ciclo.tramos[0].consignas.max_pausa_s);
  TEST_ASSERT_EQUAL(90, pausa_minima_s(consignas, r.ciclo));
}

// Cuatro tramos de más con los valores más largos de cada campo.
Funciones con_cuatro_tramos_largos() {
  Funciones f = funciones_de_fabrica();
  f.ciclo.activo = true;
  f.ciclo.dia_desde_min = 1000;
  f.ciclo.noche_desde_min = 1100;
  Consignas n = consignas_de_fabrica();
  n.humedad_objetivo_pct = 88.5;
  n.humedad_banda_pct = 5.5;
  n.humedad_maxima_pct = 98.5;
  n.humedad_por_vpd = true;
  n.humedad_vpd_objetivo_kpa = 1.25;
  n.co2_maximo_ppm = 5000;
  n.co2_minimo_ppm = 1200;
  n.temperatura_objetivo_c = 26.9;
  n.temperatura_banda_c = 4.9;
  n.temperatura_maxima_c = 39.9;
  n.renovacion_periodo_s = 86400;
  n.renovacion_duracion_s = 600;
  n.regula_renovacion = false;
  n.max_atomizadores_s = 600;
  n.max_ventilador_s = 3600;
  n.max_calentador_s = 1800;
  n.max_pausa_s = 1800;
  f.ciclo.noche = n;
  f.ciclo.cuantos_tramos = MAX_TRAMOS_EXTRA;
  for (int i = 0; i < MAX_TRAMOS_EXTRA; i++) {
    f.ciclo.tramos[i].desde_min = 1200 + 50 * i;
    f.ciclo.tramos[i].consignas = n;
    f.ciclo.tramos[i].consignas.temperatura_objetivo_c = 20.1 + i;
  }
  return f;
}

void test_tramos_nvs_en_su_clave_ida_y_vuelta() {
  Funciones f = con_cuatro_tramos_largos();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_funciones(f, nullptr, errores));
  // Lo que se guarda: la clave de siempre sin los tramos y la suya con ellos.
  const std::string de_siempre = serializar_funciones_para_anterior(f);
  const std::string tramos = serializar_tramos(f);
  TEST_ASSERT_NULL(strstr(de_siempre.c_str(), "tramos"));
  // Una cadena de la NVS no pasa de 4000 bytes: los cuatro tramos más largos caben con holgura.
  TEST_ASSERT_TRUE(tramos.size() <= 2600);
  Funciones leida;
  TEST_ASSERT_TRUE(leer_texto(de_siempre.c_str(), leida));
  TEST_ASSERT_EQUAL(0, leida.ciclo.cuantos_tramos);
  TEST_ASSERT_TRUE(aplicar_tramos(tramos, leida));
  TEST_ASSERT_TRUE(aplicar_exactas(serializar_exactas(f.ciclo.noche), leida.ciclo.noche));
  TEST_ASSERT_TRUE(leida == f);
  // En el otro orden, igual: la huella es la del día y la noche de la clave de siempre.
  TEST_ASSERT_TRUE(leer_texto(de_siempre.c_str(), leida));
  TEST_ASSERT_TRUE(aplicar_exactas(serializar_exactas(f.ciclo.noche), leida.ciclo.noche));
  TEST_ASSERT_TRUE(aplicar_tramos(tramos, leida));
  TEST_ASSERT_TRUE(leida == f);
  // Un texto roto, vacío o sin huella no toca nada.
  TEST_ASSERT_TRUE(leer_texto(de_siempre.c_str(), leida));
  TEST_ASSERT_FALSE(aplicar_tramos("", leida));
  TEST_ASSERT_FALSE(aplicar_tramos("{\"tramos\":[{\"desde_min\":720}]}", leida));
  TEST_ASSERT_FALSE(aplicar_tramos(tramos.substr(0, tramos.size() / 2), leida));
  TEST_ASSERT_EQUAL(0, leida.ciclo.cuantos_tramos);
}

void test_tramos_volver_al_firmware_anterior_deja_un_dia_y_noche_valido() {
  Funciones f = funciones_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(DOS_TRAMOS, f, f, errores));
  f.ciclo.dia_desde_min = 420;
  f.ciclo.noche.humedad_objetivo_pct = 70;
  // Lo que lee un firmware anterior (el 0.51.0) en la clave `funciones`: su mismo formato, sin
  // ningún campo que no conozca, con el ciclo activo y las horas y las de noche de siempre.
  const std::string de_siempre = serializar_funciones_para_anterior(f);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, de_siempre) == DeserializationError::Ok);
  JsonObjectConst ciclo = d["ciclo"];
  TEST_ASSERT_EQUAL(4, ciclo.size());
  TEST_ASSERT_TRUE(ciclo["activo"].as<bool>());
  TEST_ASSERT_EQUAL(420, ciclo["dia_desde_min"].as<int>());
  TEST_ASSERT_EQUAL(1200, ciclo["noche_desde_min"].as<int>());
  TEST_ASSERT_EQUAL_DOUBLE(70, ciclo["noche"]["humedad"]["objetivo_pct"].as<double>());
  // Leído sin la clave de los tramos (ese firmware no la lee) es un ciclo de día y noche que vale.
  Funciones anterior;
  TEST_ASSERT_TRUE(leer_texto(de_siempre.c_str(), anterior));
  TEST_ASSERT_TRUE(validar_funciones(anterior, nullptr, errores));
  TEST_ASSERT_TRUE(anterior.ciclo.activo);
  TEST_ASSERT_EQUAL(0, anterior.ciclo.cuantos_tramos);
  TEST_ASSERT_TRUE(tramo_en_vigor(anterior.ciclo, true, 800) == Tramo::Dia);
  TEST_ASSERT_TRUE(tramo_en_vigor(anterior.ciclo, true, 100) == Tramo::Noche);
  TEST_ASSERT_TRUE(&consignas_en_vigor(consignas, anterior.ciclo, true, 800) == &consignas);
  TEST_ASSERT_EQUAL_DOUBLE(70, consignas_en_vigor(consignas, anterior.ciclo, true, 100).humedad_objetivo_pct);

  // De vuelta al firmware nuevo sin que el anterior tocara el ciclo: los tramos siguen ahí, aunque
  // cambiara otra cosa (la luz).
  const std::string tramos = serializar_tramos(f);
  Funciones vuelta = anterior;
  vuelta.luz.encender_min = 60;
  TEST_ASSERT_TRUE(aplicar_tramos(tramos, vuelta));
  TEST_ASSERT_EQUAL(2, vuelta.ciclo.cuantos_tramos);
  TEST_ASSERT_EQUAL(60, vuelta.luz.encender_min);
  // Si el anterior cambió el ciclo (una hora, las de noche o lo apagó), mandan su día y su noche:
  // los tramos guardados ya no son de ese ciclo y no se aplican.
  vuelta = anterior;
  vuelta.ciclo.noche_desde_min = 1260;
  TEST_ASSERT_FALSE(aplicar_tramos(tramos, vuelta));
  TEST_ASSERT_EQUAL(0, vuelta.ciclo.cuantos_tramos);
  vuelta = anterior;
  vuelta.ciclo.noche.temperatura_objetivo_c = 15;
  TEST_ASSERT_FALSE(aplicar_tramos(tramos, vuelta));
  vuelta = anterior;
  vuelta.ciclo.activo = false;
  TEST_ASSERT_FALSE(aplicar_tramos(tramos, vuelta));
  TEST_ASSERT_EQUAL(0, vuelta.ciclo.cuantos_tramos);
}

void test_tramos_el_put_del_ciclo_mas_grande_cabe_en_el_cuerpo_y_se_guarda() {
  Funciones f = con_cuatro_tramos_largos();
  consignas.max_ventilador_s = 3600;
  // El grupo `ciclo` entero, que es lo que manda la web al poner un perfil con seis tramos.
  JsonDocument completo;
  deserializeJson(completo, serializar_funciones(f));
  JsonDocument solo_ciclo;
  solo_ciclo["ciclo"] = completo["ciclo"];
  std::string cuerpo;
  serializeJson(solo_ciclo, cuerpo);
  TEST_ASSERT_TRUE(cuerpo.size() <= CUERPO_MAXIMO * 3 / 4);
  Respuesta r = put_funciones(cuerpo);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, guardadas);
  TEST_ASSERT_TRUE(funciones_api == f);
  // Y lo que devuelve el GET, entero, también cabe de vuelta en un PUT.
  TEST_ASSERT_TRUE(r.cuerpo.size() <= CUERPO_MAXIMO);
  TEST_ASSERT_EQUAL(200, put_funciones(r.cuerpo).codigo);
  TEST_ASSERT_EQUAL(1, guardadas);
  // Un tramo que no vale da 422 y no guarda ni cambia nada.
  r = put_funciones("{\"ciclo\":{\"tramos\":[{\"desde_min\":1110}]}}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"ciclo.tramos.0.desde_min\""));
  TEST_ASSERT_EQUAL(1, guardadas);
  TEST_ASSERT_TRUE(funciones_api == f);
}

void test_tramos_el_estado_dice_cual_rige() {
  Instantanea foto;
  foto.ciclo_activo = true;
  foto.ciclo_noche = true;
  foto.ciclo_extra = 2;
  foto.hora.poner(HORA_EPOCH_MINIMO_S + 3600, 60, CambioHora(), 0);
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  // `tramo` sigue siendo día o noche, lo que entiende una web anterior; `extra`, el que rige.
  TEST_ASSERT_EQUAL_STRING("noche", d["ciclo"]["tramo"].as<const char*>());
  TEST_ASSERT_EQUAL(2, d["ciclo"]["extra"].as<int>());
  foto.ciclo_extra = -1;
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_TRUE(d["ciclo"]["extra"].isNull());
  TEST_ASSERT_TRUE(d["ciclo"].as<JsonObjectConst>()["extra"].is<JsonVariantConst>());
  // Con el ciclo apagado o sin hora no rige ninguno.
  foto.ciclo_extra = 1;
  foto.ciclo_activo = false;
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_TRUE(d["ciclo"]["extra"].isNull());
  Instantanea sin_hora;
  sin_hora.ciclo_activo = true;
  sin_hora.ciclo_extra = 1;
  deserializeJson(d, serializar_estado(sin_hora));
  TEST_ASSERT_TRUE(d["ciclo"]["extra"].isNull());
  TEST_ASSERT_TRUE(d["ciclo"]["sin_hora"].as<bool>());
}

void test_tramos_el_reposo_de_la_caja_no_pasa_de_la_pausa_de_ningun_tramo() {
  // Un tramo con la pausa en 120 s: el reposo de la niebla (un ajuste de la caja) no puede llegar a 120.
  Ajustes ajustes = ajustes_de_fabrica();
  entorno.ajustes = &ajustes;
  TEST_ASSERT_EQUAL(200, put_funciones("{\"ciclo\":{\"tramos\":[{\"desde_min\":720,\"consignas\":"
                                       "{\"tiempos_maximos\":{\"pausa_s\":120}}}]}}")
                             .codigo);
  JsonDocument d;
  deserializeJson(d, "{\"atomizadores_reposo_s\":120}");
  Ajustes nuevos;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(combinar_ajustes(ajustes, d.as<JsonObjectConst>(), nuevos, errores, &consignas,
                                     &funciones_api.ciclo.noche, 120));
  TEST_ASSERT_TRUE(hay_error(errores, "atomizadores_reposo_s"));
  errores.clear();
  deserializeJson(d, "{\"atomizadores_reposo_s\":119}");
  TEST_ASSERT_TRUE(combinar_ajustes(ajustes, d.as<JsonObjectConst>(), nuevos, errores, &consignas,
                                    &funciones_api.ciclo.noche, 120));
  // Al arrancar, un reposo que no cabe en la pausa de un tramo se recorta por debajo de ella.
  TEST_ASSERT_EQUAL(120, pausa_minima_s(consignas, funciones_api.ciclo));
  ajustes.atomizadores_reposo_s = 200;
  TEST_ASSERT_TRUE(ajustar_reposo_a_pausa(pausa_minima_s(consignas, funciones_api.ciclo), ajustes));
  TEST_ASSERT_EQUAL(119, ajustes.atomizadores_reposo_s);
  TEST_ASSERT_FALSE(ajustar_reposo_a_pausa(pausa_minima_s(consignas, funciones_api.ciclo), ajustes));
  entorno.ajustes = nullptr;
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_de_fabrica_valen_y_la_luz_va_de_8_a_20);
  RUN_TEST(test_el_horario_puede_cruzar_la_medianoche);
  RUN_TEST(test_siempre_apagada_no_enciende_ningun_minuto);
  RUN_TEST(test_combinar_parcial_y_todo_o_nada);
  RUN_TEST(test_la_recirculacion_no_pasa_del_maximo_del_ventilador);
  RUN_TEST(test_nvs_ida_y_vuelta_y_tolerante_con_lo_desconocido);
  RUN_TEST(test_get_y_put_de_funciones);
  RUN_TEST(test_put_de_funciones_que_no_vale_o_no_se_guarda);
  RUN_TEST(test_put_de_funciones_pide_el_token_de_escrituras);
  RUN_TEST(test_la_luz_sigue_su_horario);
  RUN_TEST(test_la_luz_cruza_la_medianoche);
  RUN_TEST(test_la_luz_sigue_el_cambio_de_hora_sin_la_web);
  RUN_TEST(test_sin_hora_la_luz_queda_apagada_y_va_en_fallos);
  RUN_TEST(test_sin_luz_montada_no_hay_fallo_de_hora);
  RUN_TEST(test_la_luz_sigue_encendida_en_la_pausa_de_mantenimiento);
  RUN_TEST(test_fuera_de_servicio_la_luz_se_apaga_pero_se_puede_probar);
  RUN_TEST(test_la_luz_no_pasa_de_20_horas_seguidas);
  RUN_TEST(test_la_recirculacion_funciona_con_los_sensores_caidos);
  RUN_TEST(test_la_recirculacion_acompana_a_la_niebla);
  RUN_TEST(test_la_recirculacion_se_apaga_en_pausa_y_fuera_de_servicio);
  RUN_TEST(test_la_recirculacion_lleva_el_tiempo_maximo_del_ventilador);
  RUN_TEST(test_continua_la_recirculacion_no_para_en_24_horas);
  RUN_TEST(test_continua_enciende_aunque_estuviera_en_su_pausa_de_seguridad);
  RUN_TEST(test_continua_gira_a_su_potencia_si_se_regula);
  RUN_TEST(test_continua_se_apaga_en_pausa_y_fuera_de_servicio_y_vuelve);
  RUN_TEST(test_continua_sin_montar_no_enciende);
  RUN_TEST(test_continua_y_la_prueba_de_salidas);
  RUN_TEST(test_continua_ninguna_otra_funcion_se_salta_su_maximo_ni_su_pausa);
  RUN_TEST(test_continua_volver_a_un_firmware_anterior_deja_parametros_validos);
  RUN_TEST(test_ciclo_de_fabrica_apagado_y_tramo_de_dia);
  RUN_TEST(test_ciclo_cambia_de_tramo_a_su_hora_y_cruza_la_medianoche);
  RUN_TEST(test_ciclo_sin_hora_o_con_un_minuto_absurdo_es_de_dia);
  RUN_TEST(test_ciclo_put_parcial_y_las_de_noche_se_validan_enteras);
  RUN_TEST(test_ciclo_nvs_ida_y_vuelta_y_una_noche_ilegible_lo_deja_apagado);
  RUN_TEST(test_ciclo_el_put_mas_grande_cabe_en_el_cuerpo_y_se_guarda);
  RUN_TEST(test_ciclo_put_que_no_vale_da_422_y_no_guarda);
  RUN_TEST(test_ciclo_el_estado_dice_el_tramo_en_vigor_y_si_falta_la_hora);
  RUN_TEST(test_ciclo_la_pausa_de_noche_no_baja_hasta_el_reposo_de_la_caja);
  RUN_TEST(test_ciclo_la_rafaga_y_el_reposo_de_la_caja_valen_de_dia_y_de_noche);
  RUN_TEST(test_ciclo_el_reposo_no_pasa_de_la_pausa_de_las_consignas_en_vigor);
  RUN_TEST(test_ciclo_las_de_noche_se_guardan_para_un_firmware_anterior);
  RUN_TEST(test_tramos_de_fabrica_no_hay_y_el_ciclo_es_el_de_siempre);
  RUN_TEST(test_tramos_put_los_ordena_y_rige_el_que_empezo_el_ultimo);
  RUN_TEST(test_tramos_cada_uno_dura_al_menos_30_min_y_no_hay_mas_de_cuatro);
  RUN_TEST(test_tramos_cada_uno_se_valida_entero_con_las_reglas_de_las_consignas);
  RUN_TEST(test_tramos_nvs_en_su_clave_ida_y_vuelta);
  RUN_TEST(test_tramos_volver_al_firmware_anterior_deja_un_dia_y_noche_valido);
  RUN_TEST(test_tramos_el_put_del_ciclo_mas_grande_cabe_en_el_cuerpo_y_se_guarda);
  RUN_TEST(test_tramos_el_estado_dice_cual_rige);
  RUN_TEST(test_tramos_el_reposo_de_la_caja_no_pasa_de_la_pausa_de_ningun_tramo);
  return UNITY_END();
}
