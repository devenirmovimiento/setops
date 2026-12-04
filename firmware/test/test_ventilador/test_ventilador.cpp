// Potencia del ventilador por PWM: el ciclo de trabajo (arranque al 100 % y después la
// potencia del ajuste), su paso a cuentas del PWM y que el lazo decide lo mismo con
// cualquier potencia: solo cambia `ventilador_potencia_pct`.
#include <string.h>
#include <unity.h>

#include "control.h"
#include "ventilador.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

EntradasControl entradas_en_consigna() {
  EntradasControl e;
  e.sht45_ok = true;
  e.temperatura_c = 21.0;
  e.humedad_pct = 90.0;
  e.scd40_ok = true;
  e.co2_ppm = 600;
  e.calentador_instalado = true;
  return e;
}

bool iguales(const EstadoActuador& a, const EstadoActuador& b) {
  return a.instalado == b.instalado && a.encendido == b.encendido &&
         strcmp(a.motivo, b.motivo) == 0 && a.encendido_s == b.encendido_s &&
         a.bloqueo_restante_s == b.bloqueo_restante_s && a.sin_efecto == b.sin_efecto;
}

}  // namespace

// --- Ciclo de trabajo ---

void test_apagado_da_cero() {
  TEST_ASSERT_EQUAL(0, ciclo_ventilador_pct(false, 0, 100));
  TEST_ASSERT_EQUAL(0, ciclo_ventilador_pct(false, 100, 50));
  TEST_ASSERT_EQUAL(0, ciclo_ventilador_pct(false, 10000, 30));
}

void test_el_primer_medio_segundo_va_al_100_y_despues_a_la_potencia_del_ajuste() {
  TEST_ASSERT_EQUAL(500, VENTILADOR_ARRANQUE_MS);
  TEST_ASSERT_EQUAL(100, ciclo_ventilador_pct(true, 0, 40));
  TEST_ASSERT_EQUAL(100, ciclo_ventilador_pct(true, 250, 40));
  TEST_ASSERT_EQUAL(100, ciclo_ventilador_pct(true, 499, 40));
  TEST_ASSERT_EQUAL(40, ciclo_ventilador_pct(true, 500, 40));
  TEST_ASSERT_EQUAL(40, ciclo_ventilador_pct(true, 501, 40));
  TEST_ASSERT_EQUAL(40, ciclo_ventilador_pct(true, 3600000, 40));
  for (int potencia = 30; potencia <= 100; potencia += 5) {
    TEST_ASSERT_EQUAL(100, ciclo_ventilador_pct(true, 0, potencia));
    TEST_ASSERT_EQUAL(potencia, ciclo_ventilador_pct(true, 500, potencia));
  }
}

void test_con_100_es_todo_o_nada_como_hasta_ahora() {
  // Encendido es 100 desde el primer milisegundo y apagado es 0: lo que hacía la
  // salida digital.
  const uint32_t tiempos[] = {0, 1, 499, 500, 501, 60000, 0xFFFFFFFFu};
  for (uint32_t t : tiempos) {
    TEST_ASSERT_EQUAL(100, ciclo_ventilador_pct(true, t, 100));
    TEST_ASSERT_EQUAL(0, ciclo_ventilador_pct(false, t, 100));
  }
}

void test_una_potencia_de_fuera_del_rango_se_lleva_al_extremo() {
  TEST_ASSERT_EQUAL(30, potencia_ventilador_valida(0));
  TEST_ASSERT_EQUAL(30, potencia_ventilador_valida(-5));
  TEST_ASSERT_EQUAL(30, potencia_ventilador_valida(29));
  TEST_ASSERT_EQUAL(30, potencia_ventilador_valida(30));
  TEST_ASSERT_EQUAL(65, potencia_ventilador_valida(65));
  TEST_ASSERT_EQUAL(100, potencia_ventilador_valida(100));
  TEST_ASSERT_EQUAL(100, potencia_ventilador_valida(250));
  // Nunca queda encendido con un ciclo con el que no giraría.
  TEST_ASSERT_EQUAL(30, ciclo_ventilador_pct(true, 1000, 0));
  TEST_ASSERT_EQUAL(100, ciclo_ventilador_pct(true, 1000, 400));
}

void test_cuentas_del_pwm() {
  // 10 bits: 0 es siempre a nivel bajo y 1024, siempre a nivel alto.
  TEST_ASSERT_EQUAL_UINT32(0, cuentas_pwm(0, 10));
  TEST_ASSERT_EQUAL_UINT32(1024, cuentas_pwm(100, 10));
  TEST_ASSERT_EQUAL_UINT32(512, cuentas_pwm(50, 10));
  TEST_ASSERT_EQUAL_UINT32(307, cuentas_pwm(30, 10));
  TEST_ASSERT_EQUAL_UINT32(973, cuentas_pwm(95, 10));
  TEST_ASSERT_EQUAL_UINT32(0, cuentas_pwm(-10, 10));
  TEST_ASSERT_EQUAL_UINT32(1024, cuentas_pwm(180, 10));
  TEST_ASSERT_EQUAL_UINT32(128, cuentas_pwm(50, 8));
  // Crece con el ciclo y nunca se sale.
  uint32_t anterior = 0;
  for (int pct = 1; pct <= 100; pct++) {
    uint32_t cuentas = cuentas_pwm(pct, 10);
    TEST_ASSERT_TRUE(cuentas > anterior);
    TEST_ASSERT_TRUE(cuentas <= 1024);
    anterior = cuentas;
  }
}

// --- Arranque, vuelta a vuelta ---

void test_arranque_al_encender_y_luego_la_potencia() {
  ArranqueVentilador arranque;
  TEST_ASSERT_EQUAL(0, arranque.actualizar(false, 1000, 40));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 2000, 40));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 2300, 40));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 2499, 40));
  TEST_ASSERT_EQUAL(40, arranque.actualizar(true, 2500, 40));
  TEST_ASSERT_EQUAL(40, arranque.actualizar(true, 90000, 40));
  // Cambiar el ajuste con el ventilador en marcha se nota ya, sin otro arranque.
  TEST_ASSERT_EQUAL(70, arranque.actualizar(true, 90010, 70));
  TEST_ASSERT_EQUAL(0, arranque.actualizar(false, 90020, 70));
}

void test_cada_encendido_tiene_su_arranque() {
  ArranqueVentilador arranque;
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 0, 50));
  TEST_ASSERT_EQUAL(50, arranque.actualizar(true, 600, 50));
  TEST_ASSERT_EQUAL(0, arranque.actualizar(false, 700, 50));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 710, 50));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 1209, 50));
  TEST_ASSERT_EQUAL(50, arranque.actualizar(true, 1210, 50));
  // Un encendido que se corta antes de acabar el arranque también empieza de cero.
  TEST_ASSERT_EQUAL(0, arranque.actualizar(false, 1300, 50));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 1310, 50));
  TEST_ASSERT_EQUAL(0, arranque.actualizar(false, 1400, 50));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 1410, 50));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 1900, 50));
  TEST_ASSERT_EQUAL(50, arranque.actualizar(true, 1910, 50));
}

void test_con_100_el_arranque_no_se_nota() {
  ArranqueVentilador arranque;
  for (uint32_t t = 0; t < 2000; t += 50) {
    TEST_ASSERT_EQUAL(100, arranque.actualizar(true, t, 100));
  }
  TEST_ASSERT_EQUAL(0, arranque.actualizar(false, 2000, 100));
}

void test_aguanta_el_desbordamiento_de_millis() {
  // Encendido justo antes de que millis() dé la vuelta: el arranque dura lo mismo.
  ArranqueVentilador arranque;
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 0xFFFFFF00u, 35));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 0xFFFFFFFFu, 35));
  TEST_ASSERT_EQUAL(100, arranque.actualizar(true, 100, 35));
  TEST_ASSERT_EQUAL(35, arranque.actualizar(true, 300, 35));
  // Y uno ya arrancado no vuelve al 100 % cuando el reloj pasa por el mismo valor.
  ArranqueVentilador largo;
  TEST_ASSERT_EQUAL(100, largo.actualizar(true, 1000, 35));
  TEST_ASSERT_EQUAL(35, largo.actualizar(true, 2000, 35));
  TEST_ASSERT_EQUAL(35, largo.actualizar(true, 1000, 35));
  TEST_ASSERT_EQUAL(35, largo.actualizar(true, 1200, 35));
}

// --- El lazo ---

void test_el_lazo_dice_la_potencia_del_ajuste_cuando_ventila() {
  LazoControl lazo;
  Consignas consignas = consignas_de_fabrica();
  EntradasControl e = entradas_en_consigna();
  e.ventilador_potencia_pct = 45;
  e.ahora_s = 0;
  // La renovación del arranque.
  const SalidasControl& s = lazo.actualizar(e, consignas);
  TEST_ASSERT_TRUE(s.ventilador.encendido);
  TEST_ASSERT_EQUAL(45, s.ventilador_potencia_pct);
  // Terminada, apagado y 0.
  e.ahora_s = 61;
  lazo.actualizar(e, consignas);
  TEST_ASSERT_FALSE(lazo.salidas().ventilador.encendido);
  TEST_ASSERT_EQUAL(0, lazo.salidas().ventilador_potencia_pct);
  // Por CO2 alto, la misma potencia.
  e.ahora_s = 62;
  e.co2_ppm = 1500;
  lazo.actualizar(e, consignas);
  TEST_ASSERT_TRUE(lazo.salidas().ventilador.encendido);
  TEST_ASSERT_EQUAL(45, lazo.salidas().ventilador_potencia_pct);
  // Y cambiar el ajuste se nota en el siguiente ciclo.
  e.ahora_s = 63;
  e.ventilador_potencia_pct = 80;
  lazo.actualizar(e, consignas);
  TEST_ASSERT_EQUAL(80, lazo.salidas().ventilador_potencia_pct);
}

void test_sin_decir_nada_el_lazo_ventila_al_100() {
  TEST_ASSERT_EQUAL(100, EntradasControl().ventilador_potencia_pct);
  LazoControl lazo;
  EntradasControl e = entradas_en_consigna();
  e.ahora_s = 0;
  TEST_ASSERT_EQUAL(100, lazo.actualizar(e, consignas_de_fabrica()).ventilador_potencia_pct);
}

void test_el_lazo_no_pasa_una_potencia_de_fuera_del_rango() {
  LazoControl lazo;
  EntradasControl e = entradas_en_consigna();
  e.ahora_s = 0;
  e.ventilador_potencia_pct = 0;
  TEST_ASSERT_EQUAL(30, lazo.actualizar(e, consignas_de_fabrica()).ventilador_potencia_pct);
  e.ahora_s = 1;
  e.ventilador_potencia_pct = 900;
  TEST_ASSERT_EQUAL(100, lazo.actualizar(e, consignas_de_fabrica()).ventilador_potencia_pct);
}

void test_la_potencia_no_cambia_cuando_se_enciende_ni_los_tiempos_maximos() {
  // Dos lazos con las mismas lecturas, uno al 100 % y otro al 30 %, durante dos horas
  // con CO2 alto a ratos: renovaciones, tiempo máximo del ventilador y su pausa caen en
  // los mismos segundos. Solo cambia la potencia que se anuncia.
  LazoControl al_100;
  LazoControl al_30;
  Consignas consignas = consignas_de_fabrica();
  int encendidos = 0;
  int bloqueos = 0;
  for (uint32_t t = 0; t < 7200; t++) {
    EntradasControl e = entradas_en_consigna();
    e.ahora_s = t;
    e.co2_ppm = (t >= 1000 && t < 3500) ? 1500 : 600;
    e.humedad_pct = (t % 600 < 200) ? 80.0 : 92.0;
    EntradasControl e30 = e;
    e30.ventilador_potencia_pct = 30;
    const SalidasControl& a = al_100.actualizar(e, consignas);
    const SalidasControl& b = al_30.actualizar(e30, consignas);
    TEST_ASSERT_TRUE(iguales(a.ventilador, b.ventilador));
    TEST_ASSERT_TRUE(iguales(a.atomizador_a, b.atomizador_a));
    TEST_ASSERT_TRUE(iguales(a.atomizador_b, b.atomizador_b));
    TEST_ASSERT_TRUE(iguales(a.calentador, b.calentador));
    TEST_ASSERT_EQUAL(a.ventilador.encendido ? 100 : 0, a.ventilador_potencia_pct);
    TEST_ASSERT_EQUAL(b.ventilador.encendido ? 30 : 0, b.ventilador_potencia_pct);
    if (a.ventilador.encendido) encendidos++;
    if (strcmp(a.ventilador.motivo, motivo::TIEMPO_MAXIMO) == 0) bloqueos++;
  }
  // La prueba ha pasado de verdad por los dos casos.
  TEST_ASSERT_TRUE(encendidos > 0);
  TEST_ASSERT_TRUE(bloqueos > 0);
}

void test_la_prueba_de_salidas_gira_a_la_potencia_del_ajuste() {
  // Así se busca en la puesta en marcha la potencia mínima con la que arranca.
  LazoControl lazo;
  Consignas consignas = consignas_de_fabrica();
  EntradasControl e = entradas_en_consigna();
  e.ventilador_potencia_pct = 35;
  for (uint32_t t = 0; t <= 100; t++) {
    e.ahora_s = t;
    lazo.actualizar(e, consignas);
  }
  TEST_ASSERT_FALSE(lazo.salidas().ventilador.encendido);
  e.ahora_s = 101;
  e.prueba = Actuador::Ventilador;
  e.prueba_encendida = true;
  const SalidasControl& s = lazo.actualizar(e, consignas);
  TEST_ASSERT_TRUE(s.ventilador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo::PRUEBA, s.ventilador.motivo);
  TEST_ASSERT_EQUAL(35, s.ventilador_potencia_pct);
}

void test_el_estado_de_la_api_dice_la_potencia_real() {
  LazoControl lazo;
  EntradasControl e = entradas_en_consigna();
  e.ahora_s = 0;
  e.ventilador_potencia_pct = 55;
  lazo.actualizar(e, consignas_de_fabrica());
  Instantanea foto;
  volcar_actuadores(lazo.salidas(), foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["actuadores"]["ventilador"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL(55, d["actuadores"]["ventilador"]["potencia_pct"].as<int>());
  // Apagado, 0.
  e.ahora_s = 61;
  lazo.actualizar(e, consignas_de_fabrica());
  volcar_actuadores(lazo.salidas(), foto);
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  TEST_ASSERT_FALSE(d["actuadores"]["ventilador"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL(0, d["actuadores"]["ventilador"]["potencia_pct"].as<int>());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_apagado_da_cero);
  RUN_TEST(test_el_primer_medio_segundo_va_al_100_y_despues_a_la_potencia_del_ajuste);
  RUN_TEST(test_con_100_es_todo_o_nada_como_hasta_ahora);
  RUN_TEST(test_una_potencia_de_fuera_del_rango_se_lleva_al_extremo);
  RUN_TEST(test_cuentas_del_pwm);
  RUN_TEST(test_arranque_al_encender_y_luego_la_potencia);
  RUN_TEST(test_cada_encendido_tiene_su_arranque);
  RUN_TEST(test_con_100_el_arranque_no_se_nota);
  RUN_TEST(test_aguanta_el_desbordamiento_de_millis);
  RUN_TEST(test_el_lazo_dice_la_potencia_del_ajuste_cuando_ventila);
  RUN_TEST(test_sin_decir_nada_el_lazo_ventila_al_100);
  RUN_TEST(test_el_lazo_no_pasa_una_potencia_de_fuera_del_rango);
  RUN_TEST(test_la_potencia_no_cambia_cuando_se_enciende_ni_los_tiempos_maximos);
  RUN_TEST(test_la_prueba_de_salidas_gira_a_la_potencia_del_ajuste);
  RUN_TEST(test_el_estado_de_la_api_dice_la_potencia_real);
  return UNITY_END();
}
