// Riego del suelo (riego.h) con el lazo de verdad: por humedad y por horario, y cada una de sus
// salvaguardas, con los límites aprobados por el usuario el 2026-12-23. Un ciclo por segundo.
#include <unity.h>

#include <string>

#include "api.h"
#include "control.h"
#include "deposito.h"
#include "riego.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;
ParamRiego& param = entradas.funciones.riego;

const Actuador ACT_RIEGO = actuador_de_indice(SALIDAS_FIJAS);
// Un día cualquiera a las 00:00 UTC, que aquí es también la hora local.
constexpr int32_t DIA = 20800;

void configurar(LazoControl& l) {
  ConfigExtraLazo extras[1];
  extras[0].id = "bomba_riego";
  extras[0].funcion = Funcion::Riego;
  l.configurar_extras(extras, 1);
}

const EstadoActuador& riego() { return lazo->salidas().extras[0].estado; }

// Pone la hora de pared: `segundo` del día `dia`.
void poner_hora(int32_t dia, int segundo) {
  entradas.hora_valida = true;
  entradas.dia_local = dia;
  entradas.utc_s = static_cast<int64_t>(dia) * 86400 + segundo;
  entradas.minuto_del_dia = segundo / 60;
}

const EstadoActuador& paso(uint32_t t) {
  if (entradas.hora_valida && t > entradas.ahora_s) {
    const int64_t utc = entradas.utc_s + (t - entradas.ahora_s);
    poner_hora(static_cast<int32_t>(utc / 86400), static_cast<int>(utc % 86400));
  }
  entradas.ahora_s = t;
  lazo->actualizar(entradas, consignas);
  return riego();
}

// Avanza `segundos` ciclos y devuelve cuántos ha estado encendida.
uint32_t avanzar(uint32_t segundos) {
  uint32_t encendida = 0;
  for (uint32_t i = 0; i < segundos; i++) {
    if (paso(entradas.ahora_s + 1).encendido) encendida++;
  }
  return encendida;
}

void espera(bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL_STRING(motivo, riego().motivo);
  TEST_ASSERT_EQUAL(encendido, riego().encendido);
}

void tierra(double pct) {
  entradas.suelo_ok[0] = true;
  entradas.suelo_pct[0] = pct;
}

// Un reinicio: lazo nuevo con lo guardado, pasado por el texto de la NVS.
void reiniciar() {
  const RiegoGuardado guardado = riego_desde_texto(serializar_riego(lazo->riego().guardado()));
  delete lazo;
  lazo = new LazoControl();
  configurar(*lazo);
  lazo->restaurar_riego(guardado, 0);
  entradas.ahora_s = 0;
}

// Dos riegos sin que la sonda se mueva: bloqueado.
void bloquear() {
  tierra(20);
  paso(1);
  avanzar(2 * (30 + 1800) + 5);
  TEST_ASSERT_TRUE(lazo->riego().bloqueada());
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  entradas = EntradasControl();
  param.modo = ModoRiego::Humedad;
  delete lazo;
  lazo = new LazoControl();
  configurar(*lazo);
}
void tearDown() {}

void test_de_fabrica_los_limites_aprobados_y_apagado() {
  const ParamRiego p;
  TEST_ASSERT_TRUE(p.modo == ModoRiego::Apagado);
  TEST_ASSERT_EQUAL(30, p.dosis_s);
  TEST_ASSERT_EQUAL(1800, p.pausa_s);
  TEST_ASSERT_EQUAL(600, p.max_dia_s);
  TEST_ASSERT_EQUAL(120, RIEGO_DOSIS_MAXIMA_S);
  TEST_ASSERT_EQUAL(600, RIEGO_PAUSA_MINIMA_S);
  TEST_ASSERT_EQUAL(1200, RIEGO_DIA_MAXIMO_S);
  param = p;
  tierra(5);
  paso(1);
  espera(false, motivo::SIN_REGULAR);
  TEST_ASSERT_EQUAL(0, avanzar(4000));
}

void test_por_humedad_una_dosis_y_la_pausa() {
  tierra(30);
  paso(1);
  espera(false, motivo::EN_CONSIGNA);
  tierra(29.9);
  paso(2);
  espera(true, motivo::REGANDO);
  TEST_ASSERT_EQUAL(29, avanzar(29));
  TEST_ASSERT_EQUAL(0, avanzar(1));
  espera(false, motivo::REPOSO);
  // Sube, pero sigue por debajo del umbral: espera la pausa entera antes del siguiente.
  param.umbral_pct = 50;
  tierra(40);
  TEST_ASSERT_EQUAL(0, avanzar(1799));
  TEST_ASSERT_EQUAL(1, avanzar(1));
  espera(true, motivo::REGANDO);
}

void test_dosis_maxima_fija_en_el_codigo() {
  param.dosis_s = 5000;
  param.max_dia_s = 5000;
  tierra(10);
  paso(1);
  TEST_ASSERT_EQUAL(119, avanzar(600));
  TEST_ASSERT_EQUAL(120, lazo->riego().segundos_hoy(entradas.ahora_s));
}

void test_pausa_minima_fija_en_el_codigo() {
  param.pausa_s = 1;
  tierra(10);
  paso(1);
  avanzar(30);
  tierra(20);  // sube, sin llegar al umbral
  TEST_ASSERT_EQUAL(0, avanzar(599));
  TEST_ASSERT_EQUAL(1, avanzar(1));
}

void test_alargar_la_dosis_a_medio_riego_no_vale_y_acortarla_si() {
  tierra(10);
  paso(1);
  param.dosis_s = 120;
  TEST_ASSERT_EQUAL(29, avanzar(200));
  tierra(20);
  param.pausa_s = 600;
  avanzar(450);
  TEST_ASSERT_TRUE(riego().encendido);
  param.dosis_s = 5;
  avanzar(10);
  TEST_ASSERT_FALSE(riego().encendido);
}

// Seca siempre, pero la sonda responde a cada riego: solo lo para el tope del día.
uint32_t regar_un_dia(uint32_t segundos) {
  uint32_t total = 0;
  double pct = 10;
  bool antes = riego().encendido;
  for (uint32_t i = 0; i < segundos; i++) {
    const bool ahora = paso(entradas.ahora_s + 1).encendido;
    if (ahora) total++;
    if (antes && !ahora) pct = pct > 15 ? 10 : 20;
    // Sube tras el riego y se seca antes del siguiente.
    tierra(ahora ? pct : 25);
    if (!ahora && lazo->riego().espera_s(entradas.ahora_s, param) < 5) tierra(10);
    antes = ahora;
  }
  return total;
}

void test_tope_diario_sin_hora_son_24_h_de_reloj_interno() {
  param.pausa_s = 600;
  tierra(10);
  paso(1);
  TEST_ASSERT_EQUAL(599, regar_un_dia(86390));
  espera(false, motivo::TOPE_DIARIO);
  TEST_ASSERT_TRUE(lazo->riego().tope_alcanzado(param, entradas.ahora_s));
  TEST_ASSERT_FALSE(lazo->riego().bloqueada());
  avanzar(20);
  espera(true, motivo::REGANDO);
}

void test_tope_diario_maximo_fijo_en_el_codigo() {
  param.pausa_s = 600;
  param.dosis_s = 120;
  param.max_dia_s = 90000;
  tierra(10);
  paso(1);
  TEST_ASSERT_EQUAL(1199, regar_un_dia(86390));
  espera(false, motivo::TOPE_DIARIO);
}

void test_tope_diario_con_hora_hasta_medianoche() {
  param.pausa_s = 600;
  param.max_dia_s = 60;
  poner_hora(DIA, 22 * 3600);
  tierra(10);
  paso(1);
  TEST_ASSERT_EQUAL(59, regar_un_dia(7198));
  espera(false, motivo::TOPE_DIARIO);
  avanzar(5);
  espera(true, motivo::REGANDO);
}

void test_el_reloj_que_va_y_viene_por_la_medianoche_no_regala_otro_tope() {
  param.pausa_s = 600;
  param.max_dia_s = 30;
  poner_hora(DIA + 1, 60);
  tierra(10);
  paso(1);
  avanzar(40);
  tierra(20);
  for (int i = 0; i < 10; i++) {
    poner_hora(i % 2 == 0 ? DIA : DIA + 1, i % 2 == 0 ? 86000 : 60);
    TEST_ASSERT_EQUAL(0, avanzar(300));
  }
}

void test_una_dosis_que_no_cabe_no_se_riega() {
  param.max_dia_s = 50;
  param.pausa_s = 600;
  tierra(10);
  paso(1);
  avanzar(30);
  tierra(20);
  TEST_ASSERT_EQUAL(0, avanzar(3000));
  espera(false, motivo::TOPE_DIARIO);
  TEST_ASSERT_EQUAL(30, lazo->riego().segundos_hoy(entradas.ahora_s));
}

void test_dos_riegos_sin_efecto_bloquean_y_un_reinicio_no_lo_quita() {
  bloquear();
  espera(false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(riego().sin_efecto);
  TEST_ASSERT_EQUAL(0, avanzar(90000));
  reiniciar();
  TEST_ASSERT_TRUE(lazo->riego().causa() == CausaRiego::SinEfecto);
  TEST_ASSERT_EQUAL(0, avanzar(90000));
  espera(false, motivo::SIN_EFECTO);
  // Lo quita una persona: vuelve a regar.
  lazo->desbloquear_riego();
  avanzar(1);
  espera(true, motivo::REGANDO);
}

void test_un_riego_con_efecto_pone_la_cuenta_a_cero() {
  tierra(20);
  paso(1);
  avanzar(1830);  // el primero no sube: riega otra vez
  TEST_ASSERT_EQUAL(1, lazo->riego().riegos_sin_subida());
  avanzar(60);
  tierra(23);  // sube un momento y vuelve a bajar
  avanzar(5);
  tierra(20);
  TEST_ASSERT_EQUAL(0, lazo->riego().riegos_sin_subida());
  avanzar(1830);
  TEST_ASSERT_FALSE(lazo->riego().bloqueada());
}

void test_un_riego_cortado_no_cuenta_como_sin_efecto() {
  tierra(20);
  paso(1);
  avanzar(5);
  entradas.en_pausa = true;
  avanzar(1);
  espera(false, motivo::PAUSA);
  avanzar(1900);
  entradas.en_pausa = false;
  TEST_ASSERT_EQUAL(0, lazo->riego().riegos_sin_subida());
}

void test_con_la_sonda_en_fallo_no_riega_por_humedad() {
  entradas.suelo_ok[0] = false;
  entradas.suelo_pct[0] = 0;
  paso(1);
  espera(false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, avanzar(4000));
  // Y si falla regando, para.
  tierra(10);
  avanzar(5);
  espera(true, motivo::REGANDO);
  entradas.suelo_ok[0] = false;
  avanzar(1);
  espera(false, motivo::FALLO_SENSOR);
}

void test_mira_la_sonda_elegida() {
  param.sonda = 1;
  tierra(5);
  entradas.suelo_ok[1] = true;
  entradas.suelo_pct[1] = 80;
  paso(1);
  espera(false, motivo::EN_CONSIGNA);
}

void test_sin_agua_en_el_deposito_no_riega() {
  tierra(10);
  entradas.sin_agua = true;
  paso(1);
  espera(false, motivo::SIN_AGUA);
  entradas.sin_agua = false;
  avanzar(5);
  espera(true, motivo::REGANDO);
  entradas.sin_agua = true;
  avanzar(1);
  espera(false, motivo::SIN_AGUA);
}

void test_con_agua_en_la_bandeja_no_riega() {
  tierra(10);
  // El flotador cierra en seco: abierto (agua o cable suelto) desde la primera lectura.
  NivelDeposito bandeja;
  bandeja.actualizar(true, false, 1);
  entradas.bandeja_con_agua = bandeja.sin_agua();
  paso(1);
  espera(false, motivo::BANDEJA_CON_AGUA);
  entradas.bandeja_con_agua = false;
  avanzar(5);
  espera(true, motivo::REGANDO);
  entradas.bandeja_con_agua = true;
  avanzar(1);
  espera(false, motivo::BANDEJA_CON_AGUA);
}

void test_ni_en_pausa_ni_fuera_de_servicio() {
  tierra(10);
  entradas.en_pausa = true;
  paso(1);
  espera(false, motivo::PAUSA);
  entradas.en_pausa = false;
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(false, motivo::FUERA_DE_SERVICIO);
  entradas.fuera_de_servicio = false;
  avanzar(1);
  espera(true, motivo::REGANDO);
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(false, motivo::FUERA_DE_SERVICIO);
}

void test_por_horario_sin_sonda_una_dosis_por_hora() {
  param.modo = ModoRiego::Horario;
  param.cuantas_horas = 2;
  param.horas_min[0] = 8 * 60;
  param.horas_min[1] = 20 * 60;
  param.pausa_s = 600;
  paso(1);
  espera(false, motivo::SIN_HORA);
  TEST_ASSERT_EQUAL(0, avanzar(100));
  poner_hora(DIA, 7 * 3600);
  avanzar(1);
  espera(false, motivo::FUERA_DE_HORARIO);
  TEST_ASSERT_EQUAL(0, avanzar(3598));
  TEST_ASSERT_EQUAL(30, avanzar(3600));
  TEST_ASSERT_EQUAL(30, avanzar(12 * 3600));
  TEST_ASSERT_EQUAL(60, avanzar(86400));
  TEST_ASSERT_FALSE(lazo->riego().bloqueada());
}

void test_por_horario_una_hora_perdida_se_salta() {
  param.modo = ModoRiego::Horario;
  param.cuantas_horas = 1;
  param.horas_min[0] = 8 * 60;
  poner_hora(DIA, 8 * 3600 - 10);
  entradas.en_pausa = true;
  paso(1);
  avanzar(620);
  entradas.en_pausa = false;
  TEST_ASSERT_EQUAL(0, avanzar(3600));
}

void test_por_horario_con_sonda_tambien_bloquea_sin_efecto() {
  param.modo = ModoRiego::Horario;
  param.cuantas_horas = 2;
  param.horas_min[0] = 8 * 60;
  param.horas_min[1] = 9 * 60;
  poner_hora(DIA, 8 * 3600);
  tierra(20);
  paso(1);
  avanzar(3 * 3600);
  TEST_ASSERT_TRUE(lazo->riego().bloqueada());
  // Con la tierra ya empapada no puede subir: no cuenta.
  setUp();
  param.modo = ModoRiego::Horario;
  param.cuantas_horas = 2;
  param.horas_min[0] = 8 * 60;
  param.horas_min[1] = 9 * 60;
  poner_hora(DIA, 8 * 3600);
  tierra(99);
  paso(1);
  avanzar(3 * 3600);
  TEST_ASSERT_EQUAL(0, lazo->riego().riegos_sin_subida());
}

void test_un_reinicio_a_medio_riego_no_regala_agua() {
  tierra(10);
  param.max_dia_s = 60;
  paso(1);
  avanzar(3);
  // La dosis entera ya está contada, y la pausa empieza en el arranque.
  TEST_ASSERT_EQUAL(30, lazo->riego().guardado().segundos);
  reiniciar();
  paso(1);
  espera(false, motivo::REPOSO);
  TEST_ASSERT_EQUAL(0, avanzar(1798));
  TEST_ASSERT_EQUAL(30, lazo->riego().segundos_hoy(entradas.ahora_s));
  // Tampoco subió: va uno sin efecto.
  avanzar(2);
  TEST_ASSERT_EQUAL(1, lazo->riego().riegos_sin_subida());
  espera(true, motivo::REGANDO);
  reiniciar();
  tierra(20);
  paso(1);
  espera(false, motivo::TOPE_DIARIO);
}

void test_tras_reiniciar_la_hora_dice_cuanto_hace_del_ultimo() {
  poner_hora(DIA, 10 * 3600);
  tierra(10);
  paso(1);
  avanzar(30);
  reiniciar();
  uint32_t hace = 0;
  TEST_ASSERT_FALSE(lazo->riego().ultimo_hace_s(0, hace));
  // Apagada tres horas: la pausa ya ha pasado y ese riego no se juzga.
  poner_hora(DIA, 13 * 3600 + 30);
  entradas.ahora_s = 4;
  paso(5);
  espera(true, motivo::REGANDO);
  TEST_ASSERT_EQUAL(0, lazo->riego().riegos_sin_subida());
  TEST_ASSERT_EQUAL(30, lazo->riego().segundos_hoy(entradas.ahora_s));
}

void test_lo_guardado_que_no_se_entiende_bloquea() {
  TEST_ASSERT_TRUE(riego_desde_texto("") == RiegoGuardado());
  for (const char* texto : {"nada", "[]", "{}", "{\"causa\":9,\"hubo\":true,\"fin\":0,\"seg\":0,"
                                                "\"dia\":0,\"sin\":0}"}) {
    TEST_ASSERT_TRUE(riego_desde_texto(texto).causa == CausaRiego::Ilegible);
  }
}

void test_no_tiene_modo_manual() {
  // Ningún modo de los que hay enciende el riego, y la API no admite su id.
  for (int i = 0; i < SALIDAS_FIJAS; i++) entradas.manual.modo[i] = ModoManual::Encendido;
  tierra(80);
  paso(1);
  espera(false, motivo::EN_CONSIGNA);
  TEST_ASSERT_TRUE(entradas.manual.de(indice_de(ACT_RIEGO)) == ModoManual::Auto);
}

void test_la_prueba_suma_al_tope_diario() {
  tierra(80);
  param.max_dia_s = 32;
  paso(1);
  entradas.prueba = ACT_RIEGO;
  entradas.prueba_encendida = true;
  avanzar(1);
  espera(true, motivo::PRUEBA);
  TEST_ASSERT_EQUAL(5, lazo->riego().guardado().segundos);
  avanzar(4);
  entradas.prueba = Actuador::Ninguno;
  entradas.prueba_encendida = false;
  avanzar(1);
  espera(false, motivo::TOPE_DIARIO);
  TEST_ASSERT_EQUAL(5, lazo->riego().segundos_hoy(entradas.ahora_s));
  TEST_ASSERT_EQUAL(5, prueba_maxima_funcion_s(Funcion::Riego));
}

void test_la_prueba_no_salta_las_salvaguardas() {
  tierra(80);
  entradas.prueba = ACT_RIEGO;
  entradas.prueba_encendida = true;
  entradas.sin_agua = true;
  paso(1);
  espera(false, motivo::SIN_AGUA);
  entradas.sin_agua = false;
  entradas.bandeja_con_agua = true;
  avanzar(1);
  espera(false, motivo::BANDEJA_CON_AGUA);
  entradas.bandeja_con_agua = false;
  entradas.en_pausa = true;
  avanzar(1);
  espera(false, motivo::PAUSA);
  entradas.en_pausa = false;
  // Fuera de servicio sí: es cuando se comprueba el cableado.
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(true, motivo::PRUEBA);
  entradas.fuera_de_servicio = false;
  // Ni gastando más del tope del día.
  param.max_dia_s = 10;
  TEST_ASSERT_EQUAL(9, avanzar(100));
  espera(false, motivo::TOPE_DIARIO);
}

void test_bloqueado_tampoco_se_prueba() {
  bloquear();
  entradas.prueba = ACT_RIEGO;
  entradas.prueba_encendida = true;
  TEST_ASSERT_EQUAL(0, avanzar(10));
  espera(false, motivo::SIN_EFECTO);
}

void test_no_instalada_no_riega() {
  ConfigExtraLazo extra;
  extra.id = "bomba_riego";
  extra.funcion = Funcion::Riego;
  extra.instalada = false;
  lazo->configurar_extras(&extra, 1);
  tierra(5);
  paso(1);
  espera(false, motivo::NO_INSTALADO);
}

void test_json_del_estado_y_fallos() {
  bloquear();
  Instantanea foto;
  foto.uptime_s = entradas.ahora_s;
  volcar_actuadores(lazo->salidas(), foto);
  foto.hay_riego = true;
  foto.riego = lazo->riego();
  foto.riego_param = param;
  foto.bandeja_instalada = true;
  foto.bandeja_con_agua = true;
  JsonDocument d;
  estado_a_json(foto, d.to<JsonObject>());
  std::string texto;
  serializeJson(d["riego"], texto);
  TEST_ASSERT_EQUAL_STRING(
      "{\"estado\":\"bloqueado\",\"modo\":\"humedad\",\"causa\":\"sin_efecto\",\"regando_s\":0,"
      "\"segundos_hoy\":60,\"max_dia_s\":600,\"tope_diario\":false,\"espera_s\":0,"
      "\"ultimo_hace_s\":1805,\"riegos_sin_subida\":2}",
      texto.c_str());
  TEST_ASSERT_FALSE(d["sensores"]["bandeja"]["ok"].as<bool>());
  bool bloqueo = false, agua = false, sin_sonda = false;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    const std::string sensor = fallo["sensor"].as<const char*>();
    const std::string codigo = fallo["codigo"].as<const char*>();
    if (sensor == "riego" && codigo == "sin_efecto") bloqueo = true;
    if (sensor == "riego" && codigo == "sin_sonda") sin_sonda = true;
    if (sensor == "bandeja" && codigo == "bandeja_con_agua") agua = true;
  }
  TEST_ASSERT_TRUE(bloqueo);
  TEST_ASSERT_TRUE(agua);
  TEST_ASSERT_TRUE(sin_sonda);  // la foto no lleva ninguna sonda montada
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_de_fabrica_los_limites_aprobados_y_apagado);
  RUN_TEST(test_por_humedad_una_dosis_y_la_pausa);
  RUN_TEST(test_dosis_maxima_fija_en_el_codigo);
  RUN_TEST(test_pausa_minima_fija_en_el_codigo);
  RUN_TEST(test_alargar_la_dosis_a_medio_riego_no_vale_y_acortarla_si);
  RUN_TEST(test_tope_diario_sin_hora_son_24_h_de_reloj_interno);
  RUN_TEST(test_tope_diario_maximo_fijo_en_el_codigo);
  RUN_TEST(test_tope_diario_con_hora_hasta_medianoche);
  RUN_TEST(test_el_reloj_que_va_y_viene_por_la_medianoche_no_regala_otro_tope);
  RUN_TEST(test_una_dosis_que_no_cabe_no_se_riega);
  RUN_TEST(test_dos_riegos_sin_efecto_bloquean_y_un_reinicio_no_lo_quita);
  RUN_TEST(test_un_riego_con_efecto_pone_la_cuenta_a_cero);
  RUN_TEST(test_un_riego_cortado_no_cuenta_como_sin_efecto);
  RUN_TEST(test_con_la_sonda_en_fallo_no_riega_por_humedad);
  RUN_TEST(test_mira_la_sonda_elegida);
  RUN_TEST(test_sin_agua_en_el_deposito_no_riega);
  RUN_TEST(test_con_agua_en_la_bandeja_no_riega);
  RUN_TEST(test_ni_en_pausa_ni_fuera_de_servicio);
  RUN_TEST(test_por_horario_sin_sonda_una_dosis_por_hora);
  RUN_TEST(test_por_horario_una_hora_perdida_se_salta);
  RUN_TEST(test_por_horario_con_sonda_tambien_bloquea_sin_efecto);
  RUN_TEST(test_un_reinicio_a_medio_riego_no_regala_agua);
  RUN_TEST(test_tras_reiniciar_la_hora_dice_cuanto_hace_del_ultimo);
  RUN_TEST(test_lo_guardado_que_no_se_entiende_bloquea);
  RUN_TEST(test_no_tiene_modo_manual);
  RUN_TEST(test_la_prueba_suma_al_tope_diario);
  RUN_TEST(test_la_prueba_no_salta_las_salvaguardas);
  RUN_TEST(test_bloqueado_tampoco_se_prueba);
  RUN_TEST(test_no_instalada_no_riega);
  RUN_TEST(test_json_del_estado_y_fallos);
  return UNITY_END();
}
