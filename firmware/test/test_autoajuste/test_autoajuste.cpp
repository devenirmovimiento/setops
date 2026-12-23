// Autoajuste de la ráfaga de niebla (autoajuste.h y su uso en el lazo, control.cpp): la
// clase sola y el lazo contra una caja simulada en la que la niebla tarda en llegar al
// sensor, como la de la .80 (unos 0,6 puntos de HR por segundo de niebla).

#include <unity.h>

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <deque>

#include "ajustes.h"
#include "autoajuste.h"
#include "control.h"

using namespace setops;

namespace {

// Una caja: la humedad sube `ganancia` puntos por segundo de niebla, pero `retardo_s`
// después, y se escapa `perdida` puntos por segundo.
struct CajaSimulada {
  double humedad = 69.0;
  double ganancia = 0.6;
  double perdida = 0.01;
  double perdida_ventilando = 0.0;  // lo que se lleva de más un ventilador de extracción
  std::deque<bool> camino = std::deque<bool>(15, false);  // la niebla de camino al sensor

  void paso(bool nebulizando, bool ventilando = false) {
    camino.push_back(nebulizando);
    const bool llega = camino.front();
    camino.pop_front();
    humedad = std::min(100.0, humedad + (llega ? ganancia : 0.0) - perdida -
                                  (ventilando ? perdida_ventilando : 0.0));
  }
};

Consignas consignas_de_prueba() {
  Consignas c = consignas_de_fabrica();
  c.humedad_objetivo_pct = 80;
  c.humedad_banda_pct = 5;
  return c;
}

EntradasControl entradas_con(double humedad, bool autoajuste) {
  EntradasControl e;
  e.sht45_ok = true;
  e.temperatura_c = 24.0;
  e.humedad_pct = humedad;
  e.scd40_ok = true;
  e.co2_ppm = 600;
  e.calentador_instalado = false;
  e.autoajuste_rafaga = autoajuste;
  // Ráfaga de 120 s como máximo y reposo 0 (REPOSO_AUTO_S con el autoajuste).
  e.atomizadores_rafaga_s = 120;
  e.atomizadores_reposo_s = 0;
  return e;
}

struct Resultado {
  double maximo = 0;      // humedad más alta tras `desde_s`
  double minimo = 100;    // y más baja
  double ganancia = 0;    // la aprendida al final
  uint32_t ciclos = 0;
};

// Hace correr el lazo `segundos` contra la caja; mide desde `desde_s`.
// `rafaga_s` y `reposo_s`, los ajustes de la caja; negativos, los de entradas_con().
Resultado correr(bool autoajuste, uint32_t segundos, uint32_t desde_s, int rafaga_s = -1,
                 int reposo_s = -1) {
  LazoControl lazo;
  CajaSimulada caja;
  Consignas consignas = consignas_de_prueba();
  Resultado r;
  bool nebulizando = false;
  for (uint32_t t = 0; t < segundos; t++) {
    caja.paso(nebulizando);
    EntradasControl e = entradas_con(caja.humedad, autoajuste);
    if (rafaga_s >= 0) e.atomizadores_rafaga_s = rafaga_s;
    if (reposo_s >= 0) e.atomizadores_reposo_s = reposo_s;
    e.ahora_s = t;
    const SalidasControl& s = lazo.actualizar(e, consignas);
    nebulizando = s.atomizador_a.encendido || s.atomizador_b.encendido;
    if (t >= desde_s) {
      r.maximo = std::max(r.maximo, caja.humedad);
      r.minimo = std::min(r.minimo, caja.humedad);
    }
  }
  r.ganancia = lazo.autoajuste().ganancia_pct_s();
  r.ciclos = lazo.autoajuste().ciclos();
  return r;
}

}  // namespace

void setUp() {}
void tearDown() {}

// --- La clase ---

void test_sin_saber_nada_la_primera_rafaga_es_corta() {
  AutoajusteRafaga a;
  // De 69 a 80 con la ganancia inicial (1 punto/s): 11 × 0,8 = 9 s (redondeado).
  TEST_ASSERT_EQUAL(9, a.empezar(69.0, 80.0, 120, 0));
  TEST_ASSERT_FALSE(a.aprendida());
  TEST_ASSERT_TRUE(a.abierto());
}

void test_la_rafaga_queda_entre_el_minimo_y_el_maximo() {
  AutoajusteRafaga a;
  TEST_ASSERT_EQUAL(RAFAGA_AUTO_MINIMA_S, a.empezar(79.9, 80.0, 120, 0));
  TEST_ASSERT_EQUAL(RAFAGA_AUTO_MINIMA_S, a.empezar(85.0, 80.0, 120, 0));
  TEST_ASSERT_EQUAL(5, a.empezar(20.0, 80.0, 5, 0));
}

void test_aprende_lo_que_subio_por_segundo_de_niebla_al_acabar_el_reposo() {
  AutoajusteRafaga a;
  a.empezar(70.0, 80.0, 120, 100);
  // 10 s de niebla...
  for (uint32_t t = 101; t <= 110; t++) a.observar(70.0, true, t, 60);
  // ...y la niebla llega después: sube a 76 con los atomizadores ya apagados.
  a.observar(74.0, false, 130, 60);
  a.observar(76.0, false, 150, 60);
  TEST_ASSERT_TRUE(a.abierto());  // aún no han pasado los 60 s de reposo
  a.observar(75.5, false, 170, 60);
  TEST_ASSERT_FALSE(a.abierto());
  TEST_ASSERT_TRUE(a.aprendida());
  TEST_ASSERT_EQUAL(1, a.ciclos());
  // (76 − 70) / 10 s: la primera medida sustituye a la inicial.
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 0.6, a.ganancia_pct_s());
  // La siguiente ráfaga, con lo aprendido: (80 − 75,5) × 0,8 / 0,6 = 6 s.
  TEST_ASSERT_EQUAL(6, a.empezar(75.5, 80.0, 120, 200));
}

void test_una_medida_rara_no_mueve_la_ganancia_de_golpe() {
  AutoajusteRafaga a;
  a.empezar(70.0, 80.0, 120, 0);
  for (uint32_t t = 1; t <= 10; t++) a.observar(70.0, true, t, 60);
  a.observar(76.0, false, 70, 60);  // 0,6
  // Una renovación de aire a mitad de la espera: no sube nada.
  a.empezar(70.0, 80.0, 120, 100);
  for (uint32_t t = 101; t <= 110; t++) a.observar(70.0, true, t, 60);
  a.observar(70.0, false, 170, 60);
  // Como mucho a la mitad, y luego la media: 0,5 × 0,6 + 0,5 × 0,3.
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 0.45, a.ganancia_pct_s());
}

void test_cancelado_no_aprende_y_con_poca_niebla_tampoco() {
  AutoajusteRafaga a;
  a.empezar(70.0, 80.0, 120, 0);
  for (uint32_t t = 1; t <= 10; t++) a.observar(70.0, true, t, 60);
  a.cancelar();
  a.observar(90.0, false, 100, 60);
  TEST_ASSERT_FALSE(a.aprendida());
  a.empezar(70.0, 80.0, 120, 200);
  a.observar(70.0, true, 201, 60);  // 1 s de niebla
  a.observar(75.0, false, 300, 60);
  TEST_ASSERT_FALSE(a.abierto());
  TEST_ASSERT_FALSE(a.aprendida());
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, GANANCIA_INICIAL_PCT_S, a.ganancia_pct_s());
}

// --- En el lazo, contra la caja simulada ---

void test_sin_autoajuste_la_niebla_seguida_se_pasa_de_la_consigna() {
  // Lo que pasaba en la .80: hasta objetivo + banda y la niebla de camino encima.
  Resultado r = correr(false, 3600, 0);
  TEST_ASSERT_TRUE(r.maximo > 88.0);
}

void test_con_autoajuste_llega_al_objetivo_sin_pasarse_y_aprende_la_ganancia() {
  Resultado r = correr(true, 3600, 600);
  // Tras los primeros diez minutos, dentro de la banda: ni se pasa ni se queda corta.
  TEST_ASSERT_TRUE(r.maximo <= 85.0);
  TEST_ASSERT_TRUE(r.minimo >= 74.0);
  TEST_ASSERT_TRUE(r.ciclos >= 3);
  // La de la caja es 0,6 menos lo que se escapa durante la espera.
  TEST_ASSERT_DOUBLE_WITHIN(0.15, 0.55, r.ganancia);
}

void test_con_la_rafaga_y_el_reposo_de_fabrica_llega_al_objetivo_sin_pasarse() {
  // Los ajustes de fábrica (30 s de ráfaga como máximo y 90 s de reposo) con el autoajuste,
  // también de fábrica: la caja llega a la banda y no se pasa, y aprende la ganancia.
  const Ajustes fabrica = ajustes_de_fabrica();
  TEST_ASSERT_TRUE(fabrica.atomizadores_autoajuste);
  Resultado r = correr(true, 3600, 900, fabrica.atomizadores_rafaga_s,
                       fabrica.atomizadores_reposo_s);
  TEST_ASSERT_TRUE(r.maximo <= 85.0);
  TEST_ASSERT_TRUE(r.minimo >= 74.0);
  TEST_ASSERT_TRUE(r.ciclos >= 3);
  TEST_ASSERT_DOUBLE_WITHIN(0.15, 0.55, r.ganancia);
}

void test_con_la_rafaga_de_fabrica_sin_autoajuste_se_pasa_menos_que_la_niebla_seguida() {
  // Aunque lo aprendido no valga (aquí, sin autoajuste: cada ráfaga dura el máximo), los 30 s
  // de tope y el reposo limitan lo que se pasa: en esta caja, unos 92,5 frente a 94,3 con la
  // niebla seguida. Con el autoajuste (de fábrica) no se pasa de la banda.
  const Ajustes fabrica = ajustes_de_fabrica();
  Resultado seguida = correr(false, 3600, 0);
  Resultado por_rafagas = correr(false, 3600, 0, fabrica.atomizadores_rafaga_s,
                                 fabrica.atomizadores_reposo_s);
  char texto[96];
  snprintf(texto, sizeof(texto), "seguida %.2f, por rafagas %.2f-%.2f", seguida.maximo,
           por_rafagas.minimo, por_rafagas.maximo);
  TEST_MESSAGE(texto);
  TEST_ASSERT_TRUE(por_rafagas.maximo < seguida.maximo);
}

void test_con_autoajuste_deja_de_pedir_al_llegar_al_objetivo() {
  LazoControl lazo;
  Consignas c = consignas_de_prueba();
  EntradasControl e = entradas_con(70.0, true);
  e.atomizadores_reposo_s = 30;
  e.ahora_s = 0;
  TEST_ASSERT_TRUE(lazo.actualizar(e, c).atomizador_a.encendido);
  // Llega al objetivo en plena ráfaga: se apaga ya, sin esperar a objetivo + banda.
  e.humedad_pct = 80.0;
  e.ahora_s = 1;
  const SalidasControl& s = lazo.actualizar(e, c);
  TEST_ASSERT_FALSE(s.atomizador_a.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo::EN_CONSIGNA, s.atomizador_a.motivo);
}

void test_el_tiempo_maximo_sigue_mandando_con_el_autoajuste() {
  // Una caja que no sube (sin agua y sin flotador): las ráfagas crecen hasta `rafaga_s`, pero
  // la niebla acumulada nunca pasa de `atomizadores_s` antes de la pausa de seguridad.
  LazoControl lazo;
  Consignas c = consignas_de_prueba();
  EntradasControl e = entradas_con(60.0, true);
  uint32_t niebla_s = 0;
  bool bloqueado_antes = false;
  int bloqueos = 0;
  for (uint32_t t = 0; t < 4000; t++) {
    e.ahora_s = t;
    const EstadoActuador a = lazo.actualizar(e, c).atomizador_a;
    const bool bloqueado = std::strcmp(a.motivo, motivo::TIEMPO_MAXIMO) == 0 ||
                           std::strcmp(a.motivo, motivo::SIN_EFECTO) == 0;
    if (bloqueado && !bloqueado_antes) {
      TEST_ASSERT_TRUE(niebla_s <= static_cast<uint32_t>(c.max_atomizadores_s));
      niebla_s = 0;
      bloqueos++;
    }
    if (a.encendido) niebla_s++;
    bloqueado_antes = bloqueado;
  }
  TEST_ASSERT_TRUE(bloqueos >= 1);
}

void test_la_renovacion_del_arranque_no_falsea_la_primera_medida() {
  // Caja seca recién arrancada: la primera ráfaga coincide con la renovación del arranque y
  // el ventilador se lleva la niebla mientras se mide. Aprendiendo de ese ciclo la ganancia
  // caía al mínimo (la primera medida sustituye a la inicial sin límite) y la ráfaga
  // siguiente iba al máximo.
  LazoControl lazo;
  CajaSimulada caja;
  caja.humedad = 50.0;
  caja.perdida_ventilando = 0.7;
  Consignas c = consignas_de_prueba();
  bool nebulizando = false;
  bool ventilando = false;
  bool hubo_renovacion = false;
  double maximo = 0;
  double ganancia_minima = GANANCIA_INICIAL_PCT_S;
  for (uint32_t t = 0; t < 1800; t++) {
    caja.paso(nebulizando, ventilando);
    EntradasControl e = entradas_con(caja.humedad, true);
    e.ahora_s = t;
    const SalidasControl& s = lazo.actualizar(e, c);
    nebulizando = s.atomizador_a.encendido || s.atomizador_b.encendido;
    ventilando = s.ventilador.encendido;
    hubo_renovacion = hubo_renovacion || ventilando;
    maximo = std::max(maximo, caja.humedad);
    ganancia_minima = std::min(ganancia_minima, lazo.autoajuste().ganancia_pct_s());
  }
  TEST_ASSERT_TRUE(hubo_renovacion);
  TEST_ASSERT_TRUE(lazo.autoajuste().aprendida());
  // Nunca cae al mínimo: aprende la de la caja con el ventilador ya parado.
  TEST_ASSERT_TRUE(ganancia_minima > 0.3);
  TEST_ASSERT_DOUBLE_WITHIN(0.15, 0.55, lazo.autoajuste().ganancia_pct_s());
  TEST_ASSERT_TRUE(maximo <= 85.0);
}

void test_lo_encendido_a_mano_no_cuenta_para_aprender() {
  LazoControl lazo;
  Consignas c = consignas_de_prueba();
  EntradasControl e = entradas_con(70.0, true);
  e.manual.modo[0] = ModoManual::Encendido;
  for (uint32_t t = 0; t < 400; t++) {
    e.ahora_s = t;
    lazo.actualizar(e, c);
  }
  TEST_ASSERT_FALSE(lazo.autoajuste().aprendida());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_sin_saber_nada_la_primera_rafaga_es_corta);
  RUN_TEST(test_la_rafaga_queda_entre_el_minimo_y_el_maximo);
  RUN_TEST(test_aprende_lo_que_subio_por_segundo_de_niebla_al_acabar_el_reposo);
  RUN_TEST(test_una_medida_rara_no_mueve_la_ganancia_de_golpe);
  RUN_TEST(test_cancelado_no_aprende_y_con_poca_niebla_tampoco);
  RUN_TEST(test_sin_autoajuste_la_niebla_seguida_se_pasa_de_la_consigna);
  RUN_TEST(test_con_autoajuste_llega_al_objetivo_sin_pasarse_y_aprende_la_ganancia);
  RUN_TEST(test_con_la_rafaga_y_el_reposo_de_fabrica_llega_al_objetivo_sin_pasarse);
  RUN_TEST(test_con_la_rafaga_de_fabrica_sin_autoajuste_se_pasa_menos_que_la_niebla_seguida);
  RUN_TEST(test_con_autoajuste_deja_de_pedir_al_llegar_al_objetivo);
  RUN_TEST(test_el_tiempo_maximo_sigue_mandando_con_el_autoajuste);
  RUN_TEST(test_la_renovacion_del_arranque_no_falsea_la_primera_medida);
  RUN_TEST(test_lo_encendido_a_mano_no_cuenta_para_aprender);
  return UNITY_END();
}
