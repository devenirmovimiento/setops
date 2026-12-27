// Deshumidificador (secado.h) con el lazo de verdad: cuándo seca según el orden con la ventilación
// y cada una de sus salvaguardas. Un ciclo por segundo.
#include <unity.h>

#include <string>

#include "api.h"
#include "control.h"
#include "secado.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;
ParamSecado& param = entradas.funciones.secado;

constexpr int SECADOR = 0;
constexpr int ATOMIZADOR_C = 1;
const Actuador ACT_SECADOR = actuador_de_indice(SALIDAS_FIJAS + SECADOR);

const EstadoActuador& secador() { return lazo->salidas().extras[SECADOR].estado; }

bool nebuliza() {
  const SalidasControl& s = lazo->salidas();
  return s.atomizador_a.encendido || s.atomizador_b.encendido ||
         s.extras[ATOMIZADOR_C].estado.encendido;
}

const EstadoActuador& paso(uint32_t t) {
  entradas.ahora_s = t;
  lazo->actualizar(entradas, consignas);
  // Lo que no puede pasar nunca, en todos los ciclos de todos los tests.
  TEST_ASSERT_FALSE(secador().encendido && nebuliza());
  return secador();
}

// Avanza `segundos` ciclos y devuelve cuántos ha estado encendido.
uint32_t avanzar(uint32_t segundos) {
  uint32_t encendido = 0;
  for (uint32_t i = 0; i < segundos; i++) {
    if (paso(entradas.ahora_s + 1).encendido) encendido++;
  }
  return encendido;
}

void espera(bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL_STRING(motivo, secador().motivo);
  TEST_ASSERT_EQUAL(encendido, secador().encendido);
}

// Seca ya: solo secar y con el reposo del arranque cumplido.
void secando() {
  param.orden = OrdenSecado::SoloSecar;
  avanzar(SECADO_REPOSO_COMPRESOR_S);
  entradas.humedad_pct = 75;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  // 60 ± 5 % con máximo de 70: seca por encima de 70 y para al bajar a 65.
  consignas.humedad_objetivo_pct = 60;
  consignas.humedad_banda_pct = 5;
  consignas.humedad_maxima_pct = 70;
  consignas.regula_renovacion = false;
  entradas = EntradasControl();
  entradas.sht45_ok = true;
  entradas.temperatura_c = 21;
  entradas.humedad_pct = 62;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  delete lazo;
  lazo = new LazoControl();
  ConfigExtraLazo extras[2];
  extras[SECADOR].id = "deshumidificador";
  extras[SECADOR].funcion = Funcion::Secado;
  extras[ATOMIZADOR_C].id = "atomizador_c";
  extras[ATOMIZADOR_C].funcion = Funcion::Humedad;
  lazo->configurar_extras(extras, 2);
  paso(0);
}

void tearDown() {}

// --- Cuándo seca ---

void test_enciende_sobre_el_maximo_y_apaga_al_bajar_una_banda() {
  param.orden = OrdenSecado::SoloSecar;
  avanzar(200);
  espera(false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 70;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 70.1;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_EQUAL(0, lazo->salidas().extras[SECADOR].potencia_pct);
  entradas.humedad_pct = 65.1;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
  entradas.humedad_pct = 65;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
}

void test_sin_humedad_maxima_no_seca_nunca() {
  param.orden = OrdenSecado::SoloSecar;
  consignas.humedad_maxima_pct = 0;
  entradas.humedad_pct = 99;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_REGULAR);
}

void test_seca_con_el_lazo_de_la_humedad_apagado() {
  consignas.regula_humedad = false;
  secando();
}

void test_primero_ventila_y_seca_si_no_baja() {
  TEST_ASSERT_TRUE(param.orden == OrdenSecado::VentilarPrimero);
  avanzar(200);
  entradas.humedad_pct = 75;
  avanzar(1);
  espera(false, motivo::VENTILANDO);
  TEST_ASSERT_EQUAL_STRING(motivo::HUMEDAD_ALTA, lazo->salidas().ventilador.motivo);
  TEST_ASSERT_TRUE(lazo->salidas().ventilador.encendido);
  // Un ciclo entero (900 s) sin que baje: pasa a secar y deja de ventilar por la humedad.
  avanzar(910);
  espera(true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_FALSE(lazo->salidas().ventilador.encendido);
  avanzar(400);
  TEST_ASSERT_FALSE(lazo->salidas().ventilador.encendido);
  // Al volver, la próxima vez se empieza otra vez ventilando.
  entradas.humedad_pct = 64;
  avanzar(400);
  entradas.humedad_pct = 75;
  avanzar(1);
  espera(false, motivo::VENTILANDO);
  TEST_ASSERT_TRUE(lazo->salidas().ventilador.encendido);
}

void test_si_ventilar_la_baja_no_seca() {
  avanzar(200);
  entradas.humedad_pct = 80;
  for (int i = 0; i < 90; i++) {
    entradas.humedad_pct -= 0.1;
    TEST_ASSERT_EQUAL(0, avanzar(30));
  }
}

void test_sin_extraccion_que_usar_seca_directamente() {
  avanzar(200);
  entradas.humedad_pct = 75;
  entradas.ventilador_instalado = false;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
  // Con el ventilador apagado a mano, igual.
  entradas.humedad_pct = 60;
  avanzar(400);
  entradas.ventilador_instalado = true;
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Apagado;
  entradas.humedad_pct = 75;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
}

void test_solo_secar_no_ventila_por_la_humedad_pero_si_por_co2() {
  secando();
  avanzar(100);
  TEST_ASSERT_FALSE(lazo->salidas().ventilador.encendido);
  entradas.co2_ppm = 2000;
  avanzar(1);
  TEST_ASSERT_EQUAL_STRING(motivo::CO2_ALTO, lazo->salidas().ventilador.motivo);
  // Que no baje no es cosa de ventilar.
  avanzar(4000);
  TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
}

void test_las_dos_a_la_vez() {
  param.orden = OrdenSecado::ALaVez;
  avanzar(200);
  entradas.humedad_pct = 75;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_EQUAL_STRING(motivo::HUMEDAD_ALTA, lazo->salidas().ventilador.motivo);
}

void test_sin_deshumidificador_montado_ventila_como_siempre() {
  param.orden = OrdenSecado::SoloSecar;
  ConfigExtraLazo extra;
  extra.id = "deshumidificador";
  extra.funcion = Funcion::Secado;
  extra.instalada = false;
  lazo->configurar_extras(&extra, 1);
  entradas.humedad_pct = 75;
  avanzar(300);
  espera(false, motivo::NO_INSTALADO);
  TEST_ASSERT_EQUAL_STRING(motivo::HUMEDAD_ALTA, lazo->salidas().ventilador.motivo);
}

// --- Salvaguardas ---

void test_tiempo_maximo_y_pausa() {
  secando();
  TEST_ASSERT_EQUAL(3599, avanzar(3599));
  avanzar(1);
  espera(false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(600, secador().bloqueo_restante_s);
  TEST_ASSERT_EQUAL(0, avanzar(599));
  TEST_ASSERT_EQUAL(1, avanzar(1));
}

void test_los_topes_valen_aunque_lo_guardado_no() {
  param.max_s = 100000;
  param.pausa_s = 1;
  secando();
  TEST_ASSERT_EQUAL(SECADO_MAX_MAXIMO_S - 1, avanzar(SECADO_MAX_MAXIMO_S));
  TEST_ASSERT_EQUAL(0, avanzar(SECADO_PAUSA_MINIMA_S - 1));
}

void test_el_compresor_descansa_tres_minutos() {
  secando();
  entradas.humedad_pct = 65;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(SECADO_REPOSO_COMPRESOR_S, secador().bloqueo_restante_s);
  entradas.humedad_pct = 75;
  TEST_ASSERT_EQUAL(0, avanzar(SECADO_REPOSO_COMPRESOR_S - 1));
  espera(false, motivo::REPOSO);
  TEST_ASSERT_EQUAL(1, avanzar(1));
}

void test_tras_un_reinicio_tambien_descansa() {
  param.orden = OrdenSecado::SoloSecar;
  entradas.humedad_pct = 75;
  TEST_ASSERT_EQUAL(0, avanzar(SECADO_REPOSO_COMPRESOR_S - 1));
  espera(false, motivo::REPOSO);
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
}

void test_se_apaga_con_el_sensor_caido() {
  secando();
  entradas.sht45_ok = false;
  avanzar(1);
  espera(false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  // Al volver decide de nuevo.
  entradas.sht45_ok = true;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
}

void test_nunca_a_la_vez_que_un_atomizador() {
  secando();
  // A mano gana la niebla, en el mismo ciclo (paso() comprueba que no coinciden).
  entradas.manual.modo[0] = ModoManual::Encendido;
  avanzar(1);
  TEST_ASSERT_TRUE(nebuliza());
  espera(false, motivo::NIEBLA);
  TEST_ASSERT_EQUAL(0, avanzar(500));
  entradas.manual.modo[0] = ModoManual::Auto;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
  // Y con un atomizador en prueba, también uno añadido.
  entradas.prueba = actuador_de_indice(SALIDAS_FIJAS + ATOMIZADOR_C);
  entradas.prueba_encendida = true;
  avanzar(1);
  TEST_ASSERT_TRUE(nebuliza());
  espera(false, motivo::NIEBLA);
}

void test_el_lazo_no_pelea_con_la_niebla() {
  // La humedad recorre todo el rango, también con el ciclo de noche con otras consignas.
  param.orden = OrdenSecado::ALaVez;
  entradas.hora_valida = true;
  entradas.funciones.ciclo.activo = true;
  entradas.funciones.ciclo.noche = consignas;
  entradas.funciones.ciclo.noche.humedad_objetivo_pct = 80;
  entradas.funciones.ciclo.noche.humedad_maxima_pct = 90;
  bool seco = false;
  bool mojo = false;
  double sube = 1;
  for (int i = 0; i < 40000; i++) {
    entradas.minuto_del_dia = (i / 7) % 1440;
    entradas.humedad_pct += 0.05 * sube;
    if (entradas.humedad_pct > 97) sube = -1;
    if (entradas.humedad_pct < 45) sube = 1;
    avanzar(1);
    seco = seco || secador().encendido;
    mojo = mojo || nebuliza();
  }
  TEST_ASSERT_TRUE(seco && mojo);
}

void test_la_banda_muerta_entre_mojar_y_secar_se_valida() {
  consignas.humedad_maxima_pct = 66.5;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(validar_consignas(consignas, errores));
  TEST_ASSERT_EQUAL_STRING("humedad.maxima_pct", errores[0].campo.c_str());
  // Y se deja de secar como poco en el objetivo, una banda por encima de donde se empieza a mojar.
  consignas.humedad_maxima_pct = 67;
  errores.clear();
  TEST_ASSERT_TRUE(validar_consignas(consignas, errores));
  TEST_ASSERT_TRUE(humedad_de_vuelta(consignas) >= consignas.humedad_objetivo_pct);
}

void test_se_apaga_por_temperatura_alta() {
  consignas.temperatura_maxima_c = 26;
  secando();
  entradas.temperatura_c = 26.1;
  avanzar(1);
  espera(false, motivo::SOBRETEMPERATURA);
  // Vuelve cuando la temperatura baja su banda, no antes.
  entradas.temperatura_c = 25;
  TEST_ASSERT_EQUAL(0, avanzar(400));
  entradas.temperatura_c = 24.5;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
}

void test_sin_temperatura_maxima_manda_el_techo() {
  secando();
  entradas.temperatura_c = 35.1;
  avanzar(1);
  espera(false, motivo::SOBRETEMPERATURA);
  entradas.temperatura_c = 34;
  TEST_ASSERT_EQUAL(0, avanzar(400));
  entradas.temperatura_c = 33.9;
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
}

void test_si_no_puede_secar_vuelve_a_ventilar() {
  avanzar(200);
  entradas.humedad_pct = 75;
  avanzar(1300);
  espera(true, motivo::HUMEDAD_ALTA);
  entradas.temperatura_c = 36;
  avanzar(1);
  espera(false, motivo::SOBRETEMPERATURA);
  TEST_ASSERT_TRUE(lazo->salidas().ventilador.encendido);
}

void test_sin_efecto_deja_de_insistir_y_lo_dice() {
  secando();
  // Tres tiempos máximos seguidos sin bajar 2 puntos.
  avanzar(3 * 3600 + 2 * 600);
  espera(false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(secador().sin_efecto);
  TEST_ASSERT_TRUE(secador().bloqueo_restante_s > BLOQUEO_SIN_EFECTO_S - 10);
  Instantanea foto;
  foto.uptime_s = entradas.ahora_s;
  volcar_actuadores(lazo->salidas(), foto);
  const std::string json = serializar_estado(foto);
  TEST_ASSERT_TRUE(json.find("{\"sensor\":\"deshumidificador\",\"codigo\":\"sin_efecto\"") !=
                   std::string::npos);
  TEST_ASSERT_EQUAL(0, avanzar(BLOQUEO_SIN_EFECTO_S - 5));
  // Un reintento; si esta vez baja, se olvida.
  avanzar(10);
  espera(true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_TRUE(secador().sin_efecto);
  entradas.humedad_pct = 64;
  avanzar(1);
  TEST_ASSERT_FALSE(secador().sin_efecto);
}

void test_bajando_despacio_no_es_sin_efecto() {
  param.orden = OrdenSecado::SoloSecar;
  entradas.humedad_pct = 95;
  for (int i = 0; i < 5 * 4200; i++) {
    entradas.humedad_pct -= 0.001;
    avanzar(1);
    TEST_ASSERT_FALSE(secador().sin_efecto);
  }
}

void test_apagado_en_pausa_y_fuera_de_servicio() {
  secando();
  entradas.en_pausa = true;
  avanzar(1);
  espera(false, motivo::PAUSA);
  entradas.en_pausa = false;
  TEST_ASSERT_EQUAL(0, avanzar(SECADO_REPOSO_COMPRESOR_S - 1));
  avanzar(1);
  espera(true, motivo::HUMEDAD_ALTA);
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(false, motivo::FUERA_DE_SERVICIO);
  TEST_ASSERT_EQUAL(0, avanzar(5000));
}

void test_la_prueba_respeta_el_reposo_el_techo_y_la_niebla() {
  entradas.prueba = ACT_SECADOR;
  entradas.prueba_encendida = true;
  avanzar(10);
  espera(false, motivo::REPOSO);
  avanzar(SECADO_REPOSO_COMPRESOR_S);
  espera(true, motivo::PRUEBA);
  entradas.temperatura_c = 36;
  avanzar(1);
  espera(false, motivo::SOBRETEMPERATURA);
  entradas.temperatura_c = 21;
  avanzar(1);
  espera(false, motivo::REPOSO);
  // Una sola vez: el compresor no se enciende y apaga seguido.
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Secado, 5, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Secado, 6, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Secado, 1, 2));
}

void test_todo_o_nada_y_sin_modo_manual() {
  TEST_ASSERT_FALSE(funcion_regulable(Funcion::Secado));
  // Los modos manuales son solo de las cuatro de siempre: ninguno la mueve.
  for (ModoManual& modo : entradas.manual.modo) modo = ModoManual::Encendido;
  entradas.sht45_ok = false;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_enciende_sobre_el_maximo_y_apaga_al_bajar_una_banda);
  RUN_TEST(test_sin_humedad_maxima_no_seca_nunca);
  RUN_TEST(test_seca_con_el_lazo_de_la_humedad_apagado);
  RUN_TEST(test_primero_ventila_y_seca_si_no_baja);
  RUN_TEST(test_si_ventilar_la_baja_no_seca);
  RUN_TEST(test_sin_extraccion_que_usar_seca_directamente);
  RUN_TEST(test_solo_secar_no_ventila_por_la_humedad_pero_si_por_co2);
  RUN_TEST(test_las_dos_a_la_vez);
  RUN_TEST(test_sin_deshumidificador_montado_ventila_como_siempre);
  RUN_TEST(test_tiempo_maximo_y_pausa);
  RUN_TEST(test_los_topes_valen_aunque_lo_guardado_no);
  RUN_TEST(test_el_compresor_descansa_tres_minutos);
  RUN_TEST(test_tras_un_reinicio_tambien_descansa);
  RUN_TEST(test_se_apaga_con_el_sensor_caido);
  RUN_TEST(test_nunca_a_la_vez_que_un_atomizador);
  RUN_TEST(test_el_lazo_no_pelea_con_la_niebla);
  RUN_TEST(test_la_banda_muerta_entre_mojar_y_secar_se_valida);
  RUN_TEST(test_se_apaga_por_temperatura_alta);
  RUN_TEST(test_sin_temperatura_maxima_manda_el_techo);
  RUN_TEST(test_si_no_puede_secar_vuelve_a_ventilar);
  RUN_TEST(test_sin_efecto_deja_de_insistir_y_lo_dice);
  RUN_TEST(test_bajando_despacio_no_es_sin_efecto);
  RUN_TEST(test_apagado_en_pausa_y_fuera_de_servicio);
  RUN_TEST(test_la_prueba_respeta_el_reposo_el_techo_y_la_niebla);
  RUN_TEST(test_todo_o_nada_y_sin_modo_manual);
  return UNITY_END();
}
