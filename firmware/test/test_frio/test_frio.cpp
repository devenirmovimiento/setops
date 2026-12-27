// Aparato de frío (frio.h) con el lazo de verdad: cuándo enfría según el orden con la ventilación y
// cada una de sus salvaguardas. Un ciclo por segundo.
#include <unity.h>

#include <string>

#include "api.h"
#include "control.h"
#include "frio.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;
ParamFrio& param = entradas.funciones.frio;

constexpr int FRIO = 0;
constexpr int CALENTADOR_B = 1;
const Actuador ACT_FRIO = actuador_de_indice(SALIDAS_FIJAS + FRIO);

const EstadoActuador& frio() { return lazo->salidas().extras[FRIO].estado; }

bool calienta() {
  const SalidasControl& s = lazo->salidas();
  return s.calentador.encendido || s.extras[CALENTADOR_B].estado.encendido;
}

const EstadoActuador& paso(uint32_t t) {
  entradas.ahora_s = t;
  lazo->actualizar(entradas, consignas);
  // Lo que no puede pasar nunca, en todos los ciclos de todos los tests.
  TEST_ASSERT_FALSE(frio().encendido && calienta());
  TEST_ASSERT_FALSE(frio().encendido && entradas.sht45_ok &&
                    entradas.temperatura_c <= FRIO_SUELO_C);
  return frio();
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
  TEST_ASSERT_EQUAL_STRING(motivo, frio().motivo);
  TEST_ASSERT_EQUAL(encendido, frio().encendido);
}

void montar(bool compresor, bool instalada = true) {
  delete lazo;
  lazo = new LazoControl();
  ConfigExtraLazo extras[2];
  extras[FRIO].id = "frio";
  extras[FRIO].funcion = Funcion::Frio;
  extras[FRIO].compresor = compresor;
  extras[FRIO].instalada = instalada;
  extras[CALENTADOR_B].id = "calentador_b";
  extras[CALENTADOR_B].funcion = Funcion::Calor;
  lazo->configurar_extras(extras, 2);
  paso(0);
}

// Enfría ya: solo enfriar y con el reposo del arranque cumplido.
void enfriando() {
  param.orden = OrdenFrio::SoloEnfriar;
  avanzar(FRIO_REPOSO_COMPRESOR_S);
  entradas.temperatura_c = 27;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  // 20 ± 1 °C con máximo de 24: enfría por encima de 24 y para al bajar a 23.
  consignas.temperatura_objetivo_c = 20;
  consignas.temperatura_banda_c = 1;
  consignas.temperatura_maxima_c = 24;
  consignas.regula_renovacion = false;
  consignas.regula_humedad = false;
  entradas = EntradasControl();
  entradas.sht45_ok = true;
  entradas.temperatura_c = 21;
  entradas.humedad_pct = 80;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  montar(true);
}

void tearDown() {}

// --- Cuándo enfría ---

void test_enciende_sobre_el_maximo_y_apaga_al_bajar_una_banda() {
  param.orden = OrdenFrio::SoloEnfriar;
  avanzar(200);
  espera(false, motivo::EN_CONSIGNA);
  entradas.temperatura_c = 24;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  entradas.temperatura_c = 24.1;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  TEST_ASSERT_EQUAL(0, lazo->salidas().extras[FRIO].potencia_pct);
  entradas.temperatura_c = 23.1;
  avanzar(200);
  espera(true, motivo::TEMPERATURA_ALTA);
  entradas.temperatura_c = 23;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
}

void test_sin_temperatura_maxima_no_enfria_nunca() {
  param.orden = OrdenFrio::SoloEnfriar;
  consignas.temperatura_maxima_c = 0;
  entradas.temperatura_c = 39;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_REGULAR);
}

void test_enfria_con_el_lazo_de_la_temperatura_apagado() {
  consignas.regula_temperatura = false;
  enfriando();
}

void test_primero_ventila_y_enfria_si_no_baja() {
  TEST_ASSERT_TRUE(param.orden == OrdenFrio::VentilarPrimero);
  avanzar(200);
  entradas.temperatura_c = 27;
  avanzar(1);
  espera(false, motivo::VENTILANDO);
  TEST_ASSERT_TRUE(lazo->salidas().ventilador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo::TEMPERATURA_ALTA, lazo->salidas().ventilador.motivo);
  // Un ciclo entero (900 s) sin que baje: pasa a enfriar y deja de ventilar por la temperatura.
  avanzar(910);
  espera(true, motivo::TEMPERATURA_ALTA);
  avanzar(400);
  TEST_ASSERT_FALSE(lazo->salidas().ventilador.encendido);
  // Al volver, la próxima vez se empieza otra vez ventilando.
  entradas.temperatura_c = 22;
  avanzar(400);
  entradas.temperatura_c = 27;
  avanzar(1);
  espera(false, motivo::VENTILANDO);
  TEST_ASSERT_TRUE(lazo->salidas().ventilador.encendido);
}

void test_si_ventilar_la_baja_no_enfria() {
  avanzar(200);
  entradas.temperatura_c = 27;
  for (int i = 0; i < 90; i++) {
    entradas.temperatura_c -= 0.05;
    TEST_ASSERT_EQUAL(0, avanzar(30));
  }
}

void test_sin_extraccion_que_usar_enfria_directamente() {
  avanzar(200);
  entradas.temperatura_c = 27;
  entradas.ventilador_instalado = false;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
}

void test_solo_enfriar_no_ventila_por_la_temperatura_pero_si_por_co2() {
  enfriando();
  avanzar(100);
  TEST_ASSERT_FALSE(lazo->salidas().ventilador.encendido);
  entradas.co2_ppm = 2000;
  avanzar(1);
  TEST_ASSERT_EQUAL_STRING(motivo::CO2_ALTO, lazo->salidas().ventilador.motivo);
  // Que no baje no es cosa de ventilar.
  avanzar(4000);
  TEST_ASSERT_FALSE(lazo->salidas().temperatura_maxima.sin_efecto);
}

void test_las_dos_a_la_vez() {
  param.orden = OrdenFrio::ALaVez;
  avanzar(200);
  entradas.temperatura_c = 27;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  TEST_ASSERT_EQUAL_STRING(motivo::TEMPERATURA_ALTA, lazo->salidas().ventilador.motivo);
}

void test_sin_aparato_montado_ventila_como_siempre() {
  param.orden = OrdenFrio::SoloEnfriar;
  montar(true, false);
  entradas.temperatura_c = 27;
  avanzar(300);
  espera(false, motivo::NO_INSTALADO);
  TEST_ASSERT_EQUAL_STRING(motivo::TEMPERATURA_ALTA, lazo->salidas().ventilador.motivo);
}

// --- El compresor ---

void test_minimo_apagado_del_compresor() {
  enfriando();
  avanzar(FRIO_MINIMO_ENCENDIDO_S);
  entradas.temperatura_c = 23;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(FRIO_REPOSO_COMPRESOR_S, frio().bloqueo_restante_s);
  entradas.temperatura_c = 27;
  TEST_ASSERT_EQUAL(0, avanzar(FRIO_REPOSO_COMPRESOR_S - 1));
  espera(false, motivo::REPOSO);
  TEST_ASSERT_EQUAL(1, avanzar(1));
}

void test_minimo_encendido_del_compresor() {
  enfriando();
  // La temperatura vuelve enseguida: sigue hasta cumplir los 120 s y entonces para.
  entradas.temperatura_c = 22;
  TEST_ASSERT_EQUAL(FRIO_MINIMO_ENCENDIDO_S - 1, avanzar(FRIO_MINIMO_ENCENDIDO_S - 1));
  espera(true, motivo::MINIMO_COMPRESOR);
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
}

void test_tras_un_reinicio_espera_el_minimo_apagado_y_cumple_el_encendido() {
  enfriando();
  avanzar(30);
  // Se reinicia a mitad de un tramo: la placa no sabe cuándo se apagó.
  entradas.ahora_s = 0;
  montar(true);
  TEST_ASSERT_EQUAL(0, avanzar(FRIO_REPOSO_COMPRESOR_S - 1));
  espera(false, motivo::REPOSO);
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  entradas.temperatura_c = 20;
  TEST_ASSERT_EQUAL(FRIO_MINIMO_ENCENDIDO_S - 1, avanzar(FRIO_MINIMO_ENCENDIDO_S + 60));
}

void test_no_arranca_si_no_le_cabe_el_minimo_antes_del_maximo() {
  param.max_s = 300;
  enfriando();
  // 200 s de 300: le quedan 100, menos de su mínimo.
  avanzar(199);
  entradas.temperatura_c = 22;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  entradas.temperatura_c = 27;
  TEST_ASSERT_EQUAL(0, avanzar(599));
  espera(false, motivo::REPOSO);
  // Tras la pausa entera, un tramo completo.
  TEST_ASSERT_EQUAL(300, avanzar(310));
}

void test_en_un_vaiven_cada_tramo_cumple_los_dos_minimos() {
  param.orden = OrdenFrio::ALaVez;
  param.max_s = 700;
  uint32_t desde = 0;
  bool antes = false;
  int tramos = 0;
  for (int i = 0; i < 40000; i++) {
    // Cruza el máximo cada pocos segundos, a ritmos distintos.
    entradas.temperatura_c = (i / (7 + (i / 3000) * 23)) % 2 == 0 ? 25 : 22;
    avanzar(1);
    if (frio().encendido == antes) continue;
    const uint32_t duro = entradas.ahora_s - desde;
    TEST_ASSERT_TRUE(duro >= (antes ? FRIO_MINIMO_ENCENDIDO_S : FRIO_REPOSO_COMPRESOR_S));
    desde = entradas.ahora_s;
    antes = frio().encendido;
    tramos++;
  }
  TEST_ASSERT_TRUE(tramos > 40);
}

void test_otro_aparato_no_lleva_minimos() {
  montar(false);
  param.orden = OrdenFrio::SoloEnfriar;
  entradas.temperatura_c = 27;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  entradas.temperatura_c = 23;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(0, frio().bloqueo_restante_s);
  entradas.temperatura_c = 27;
  TEST_ASSERT_EQUAL(1, avanzar(1));
}

// --- Salvaguardas ---

void test_tiempo_maximo_y_pausa() {
  enfriando();
  TEST_ASSERT_EQUAL(3599, avanzar(3599));
  avanzar(1);
  espera(false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(600, frio().bloqueo_restante_s);
  TEST_ASSERT_EQUAL(0, avanzar(599));
  TEST_ASSERT_EQUAL(1, avanzar(1));
}

void test_los_topes_valen_aunque_lo_guardado_no() {
  param.max_s = 100000;
  param.pausa_s = 1;
  enfriando();
  TEST_ASSERT_EQUAL(FRIO_MAX_MAXIMO_S - 1, avanzar(FRIO_MAX_MAXIMO_S));
  TEST_ASSERT_EQUAL(0, avanzar(FRIO_PAUSA_MINIMA_S - 1));
}

void test_se_apaga_con_el_sensor_caido_aunque_no_cumpla_el_minimo() {
  enfriando();
  entradas.sht45_ok = false;
  avanzar(1);
  espera(false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  entradas.sht45_ok = true;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
}

void test_nunca_a_la_vez_que_un_calentador() {
  enfriando();
  // A mano gana el calor, en el mismo ciclo (paso() comprueba que no coinciden).
  entradas.manual.modo[INDICE_CALENTADOR] = ModoManual::Encendido;
  avanzar(1);
  TEST_ASSERT_TRUE(calienta());
  espera(false, motivo::CALENTANDO);
  TEST_ASSERT_EQUAL(0, avanzar(500));
  entradas.manual.modo[INDICE_CALENTADOR] = ModoManual::Auto;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  // Y con un calentador añadido en prueba.
  entradas.prueba = actuador_de_indice(SALIDAS_FIJAS + CALENTADOR_B);
  entradas.prueba_encendida = true;
  avanzar(1);
  TEST_ASSERT_TRUE(calienta());
  espera(false, motivo::CALENTANDO);
}

void test_el_calor_del_lazo_espera_al_minimo_del_compresor() {
  enfriando();
  // Un cambio de consignas pide calor con el compresor recién arrancado.
  consignas.temperatura_objetivo_c = 29;
  consignas.temperatura_maxima_c = 35;
  avanzar(FRIO_MINIMO_ENCENDIDO_S - 1);
  espera(true, motivo::MINIMO_COMPRESOR);
  TEST_ASSERT_FALSE(calienta());
  avanzar(2);
  TEST_ASSERT_FALSE(frio().encendido);
  TEST_ASSERT_TRUE(calienta());
}

void test_el_lazo_no_pelea_con_el_calor() {
  // La temperatura recorre todo el rango, también con el ciclo de noche con otras consignas.
  param.orden = OrdenFrio::ALaVez;
  entradas.hora_valida = true;
  entradas.funciones.ciclo.activo = true;
  entradas.funciones.ciclo.noche = consignas;
  entradas.funciones.ciclo.noche.temperatura_objetivo_c = 12;
  entradas.funciones.ciclo.noche.temperatura_maxima_c = 15;
  bool enfrio = false;
  bool calento = false;
  double sube = 1;
  for (int i = 0; i < 40000; i++) {
    entradas.minuto_del_dia = (i / 7) % 1440;
    entradas.temperatura_c += 0.02 * sube;
    if (entradas.temperatura_c > 30) sube = -1;
    if (entradas.temperatura_c < 5) sube = 1;
    avanzar(1);
    enfrio = enfrio || frio().encendido;
    calento = calento || calienta();
  }
  TEST_ASSERT_TRUE(enfrio && calento);
}

void test_la_banda_muerta_entre_calentar_y_enfriar_se_valida() {
  consignas.temperatura_maxima_c = 21.9;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(validar_consignas(consignas, errores));
  TEST_ASSERT_EQUAL_STRING("temperatura.maxima_c", errores[0].campo.c_str());
  // Y se deja de enfriar como poco en el objetivo, una banda por encima de donde se empieza a
  // calentar.
  consignas.temperatura_maxima_c = 22;
  errores.clear();
  TEST_ASSERT_TRUE(validar_consignas(consignas, errores));
  TEST_ASSERT_TRUE(temperatura_de_vuelta(consignas) >= consignas.temperatura_objetivo_c);
}

void test_suelo_fijo_de_ocho_grados() {
  // Lo más frío que dejan las consignas: máximo de 8 °C y vuelta por debajo del suelo.
  consignas.temperatura_objetivo_c = 5;
  consignas.temperatura_maxima_c = 8;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(validar_consignas(consignas, errores));
  param.orden = OrdenFrio::SoloEnfriar;
  avanzar(200);
  entradas.temperatura_c = 9;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  // A 8 °C se apaga, aunque ni la consigna ni el mínimo del compresor lo pidan.
  entradas.temperatura_c = 8;
  avanzar(1);
  espera(false, motivo::TEMPERATURA_MINIMA);
  entradas.temperatura_c = 8.5;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  // En una prueba tampoco.
  entradas.temperatura_c = 7;
  entradas.prueba = ACT_FRIO;
  entradas.prueba_encendida = true;
  TEST_ASSERT_EQUAL(0, avanzar(5));
  espera(false, motivo::TEMPERATURA_MINIMA);
  entradas.prueba = Actuador::Ninguno;
  entradas.temperatura_c = 8.6;
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
}

void test_sin_efecto_deja_de_insistir_y_lo_dice() {
  enfriando();
  // Tres tiempos máximos seguidos sin bajar medio grado.
  avanzar(3 * 3600 + 2 * 600);
  espera(false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(frio().sin_efecto);
  TEST_ASSERT_TRUE(frio().bloqueo_restante_s > BLOQUEO_SIN_EFECTO_S - 10);
  Instantanea foto;
  foto.uptime_s = entradas.ahora_s;
  volcar_actuadores(lazo->salidas(), foto);
  const std::string json = serializar_estado(foto);
  TEST_ASSERT_TRUE(json.find("{\"sensor\":\"frio\",\"codigo\":\"sin_efecto\"") !=
                   std::string::npos);
  TEST_ASSERT_EQUAL(0, avanzar(BLOQUEO_SIN_EFECTO_S - 5));
  // Un reintento; si esta vez baja, se olvida.
  avanzar(10);
  espera(true, motivo::TEMPERATURA_ALTA);
  TEST_ASSERT_TRUE(frio().sin_efecto);
  entradas.temperatura_c = 22;
  avanzar(FRIO_MINIMO_ENCENDIDO_S);
  TEST_ASSERT_FALSE(frio().encendido);
  TEST_ASSERT_FALSE(frio().sin_efecto);
}

void test_si_no_puede_enfriar_vuelve_a_ventilar() {
  avanzar(200);
  entradas.temperatura_c = 27;
  // Ventila sin efecto, enfría sin efecto y deja de insistir: ventila otra vez.
  bool vuelve = false;
  for (int i = 0; i < 20000 && !vuelve; i++) {
    avanzar(1);
    vuelve = frio().sin_efecto && lazo->salidas().ventilador.encendido;
  }
  TEST_ASSERT_TRUE(vuelve);
}

void test_apagado_en_pausa_y_fuera_de_servicio() {
  enfriando();
  entradas.en_pausa = true;
  avanzar(1);
  espera(false, motivo::PAUSA);
  entradas.en_pausa = false;
  TEST_ASSERT_EQUAL(0, avanzar(FRIO_REPOSO_COMPRESOR_S - 1));
  avanzar(1);
  espera(true, motivo::TEMPERATURA_ALTA);
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(false, motivo::FUERA_DE_SERVICIO);
  TEST_ASSERT_EQUAL(0, avanzar(5000));
}

void test_la_prueba_respeta_el_reposo_y_no_se_alarga() {
  entradas.prueba = ACT_FRIO;
  entradas.prueba_encendida = true;
  avanzar(10);
  espera(false, motivo::REPOSO);
  avanzar(FRIO_REPOSO_COMPRESOR_S);
  espera(true, motivo::PRUEBA);
  // Al acabar se apaga: el mínimo encendido es de lo que arranca el lazo.
  entradas.prueba = Actuador::Ninguno;
  entradas.prueba_encendida = false;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(FRIO_REPOSO_COMPRESOR_S, frio().bloqueo_restante_s);
  // De una sola vez y como mucho 5 s.
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Frio, 5, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Frio, 6, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Frio, 1, 2));
}

void test_todo_o_nada_y_sin_modo_manual() {
  TEST_ASSERT_FALSE(funcion_regulable(Funcion::Frio));
  // Los modos manuales son solo de las cuatro de siempre: ninguno lo mueve.
  for (ModoManual& modo : entradas.manual.modo) modo = ModoManual::Encendido;
  entradas.sht45_ok = false;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_enciende_sobre_el_maximo_y_apaga_al_bajar_una_banda);
  RUN_TEST(test_sin_temperatura_maxima_no_enfria_nunca);
  RUN_TEST(test_enfria_con_el_lazo_de_la_temperatura_apagado);
  RUN_TEST(test_primero_ventila_y_enfria_si_no_baja);
  RUN_TEST(test_si_ventilar_la_baja_no_enfria);
  RUN_TEST(test_sin_extraccion_que_usar_enfria_directamente);
  RUN_TEST(test_solo_enfriar_no_ventila_por_la_temperatura_pero_si_por_co2);
  RUN_TEST(test_las_dos_a_la_vez);
  RUN_TEST(test_sin_aparato_montado_ventila_como_siempre);
  RUN_TEST(test_minimo_apagado_del_compresor);
  RUN_TEST(test_minimo_encendido_del_compresor);
  RUN_TEST(test_tras_un_reinicio_espera_el_minimo_apagado_y_cumple_el_encendido);
  RUN_TEST(test_no_arranca_si_no_le_cabe_el_minimo_antes_del_maximo);
  RUN_TEST(test_en_un_vaiven_cada_tramo_cumple_los_dos_minimos);
  RUN_TEST(test_otro_aparato_no_lleva_minimos);
  RUN_TEST(test_tiempo_maximo_y_pausa);
  RUN_TEST(test_los_topes_valen_aunque_lo_guardado_no);
  RUN_TEST(test_se_apaga_con_el_sensor_caido_aunque_no_cumpla_el_minimo);
  RUN_TEST(test_nunca_a_la_vez_que_un_calentador);
  RUN_TEST(test_el_calor_del_lazo_espera_al_minimo_del_compresor);
  RUN_TEST(test_el_lazo_no_pelea_con_el_calor);
  RUN_TEST(test_la_banda_muerta_entre_calentar_y_enfriar_se_valida);
  RUN_TEST(test_suelo_fijo_de_ocho_grados);
  RUN_TEST(test_sin_efecto_deja_de_insistir_y_lo_dice);
  RUN_TEST(test_si_no_puede_enfriar_vuelve_a_ventilar);
  RUN_TEST(test_apagado_en_pausa_y_fuera_de_servicio);
  RUN_TEST(test_la_prueba_respeta_el_reposo_y_no_se_alarga);
  RUN_TEST(test_todo_o_nada_y_sin_modo_manual);
  return UNITY_END();
}
