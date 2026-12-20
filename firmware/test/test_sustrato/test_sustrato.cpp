// Sonda de temperatura del sustrato: filtro de las lecturas imposibles (−127 °C y los
// 85 °C de arranque), ritmo de pedir y leer sin bloquear, y que una sonda que falla no
// cambia la decisión de ningún actuador.
#include <unity.h>

#include <cmath>
#include <cstring>

#include "consignas.h"
#include "control.h"
#include "sustrato.h"

using namespace setops;

namespace {

SondaSustrato sonda;

// Da vueltas de loop() cada 10 ms de `desde_ms` a `hasta_ms` (incluidos) y contesta a cada
// Leer con `bruta_c`. Devuelve cuántas veces se pidió y se leyó.
struct Cuenta {
  int pedidas = 0;
  int leidas = 0;
};
Cuenta dar_vueltas(uint32_t desde_ms, uint32_t hasta_ms, double bruta_c) {
  Cuenta cuenta;
  for (uint32_t t = desde_ms; t <= hasta_ms; t += 10) {
    switch (sonda.atender(true, t, t / 1000)) {
      case AccionSustrato::Pedir:
        cuenta.pedidas++;
        break;
      case AccionSustrato::Leer:
        cuenta.leidas++;
        sonda.lectura(bruta_c, t / 1000);
        break;
      case AccionSustrato::Nada:
        break;
    }
  }
  return cuenta;
}

void iguales(const EstadoActuador& a, const EstadoActuador& b) {
  TEST_ASSERT_EQUAL(a.encendido, b.encendido);
  TEST_ASSERT_EQUAL_STRING(a.motivo, b.motivo);
  TEST_ASSERT_EQUAL_UINT32(a.encendido_s, b.encendido_s);
  TEST_ASSERT_EQUAL_UINT32(a.bloqueo_restante_s, b.bloqueo_restante_s);
  TEST_ASSERT_EQUAL(a.sin_efecto, b.sin_efecto);
}

}  // namespace

void setUp() { sonda = SondaSustrato(); }
void tearDown() {}

void test_una_lectura_normal_vale() {
  double t = -1;
  TEST_ASSERT_TRUE(interpretar_sustrato(24.5625, t) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL_DOUBLE(24.5625, t);
  TEST_ASSERT_TRUE(interpretar_sustrato(-3.5, t) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL_DOUBLE(-3.5, t);
  TEST_ASSERT_TRUE(interpretar_sustrato(0.0, t) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, t);
}

void test_menos_127_es_que_la_sonda_no_contesta() {
  double t = 21.0;
  TEST_ASSERT_TRUE(interpretar_sustrato(-127.0, t) == CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(interpretar_sustrato(-200.0, t) == CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(interpretar_sustrato(NAN, t) == CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(interpretar_sustrato(INFINITY, t) == CodigoFallo::SinRespuesta);
  // Una lectura descartada no pisa la anterior.
  TEST_ASSERT_EQUAL_DOUBLE(21.0, t);
}

void test_los_85_grados_de_arranque_se_descartan() {
  double t = 21.0;
  TEST_ASSERT_TRUE(interpretar_sustrato(85.0, t) == CodigoFallo::FueraDeRango);
  TEST_ASSERT_EQUAL_DOUBLE(21.0, t);
  // Un escalón de la sonda (1/16 °C) a cada lado sí es una medida.
  TEST_ASSERT_TRUE(interpretar_sustrato(84.9375, t) == CodigoFallo::Ninguno);
  TEST_ASSERT_TRUE(interpretar_sustrato(85.0625, t) == CodigoFallo::Ninguno);
}

void test_fuera_del_rango_de_la_sonda_se_descarta() {
  double t = 21.0;
  TEST_ASSERT_TRUE(interpretar_sustrato(-55.0, t) == CodigoFallo::Ninguno);
  TEST_ASSERT_TRUE(interpretar_sustrato(125.0, t) == CodigoFallo::Ninguno);
  t = 21.0;
  TEST_ASSERT_TRUE(interpretar_sustrato(-55.5, t) == CodigoFallo::FueraDeRango);
  TEST_ASSERT_TRUE(interpretar_sustrato(125.5, t) == CodigoFallo::FueraDeRango);
  TEST_ASSERT_TRUE(interpretar_sustrato(-126.9, t) == CodigoFallo::FueraDeRango);
  TEST_ASSERT_EQUAL_DOUBLE(21.0, t);
}

void test_sin_el_ajuste_no_pide_nada() {
  for (uint32_t t = 0; t < 60000; t += 10) {
    TEST_ASSERT_TRUE(sonda.atender(false, t, t / 1000) == AccionSustrato::Nada);
  }
  TEST_ASSERT_FALSE(sonda.instalada());
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(60));
  // Una lectura que llegue sin sonda instalada no cuenta.
  sonda.lectura(25.0, 60);
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(60));
}

void test_pide_al_activarse_y_lee_cuando_acaba_la_conversion() {
  TEST_ASSERT_TRUE(sonda.atender(true, 1000, 1) == AccionSustrato::Pedir);
  TEST_ASSERT_TRUE(sonda.instalada());
  // Mientras convierte (750 ms) el bucle sigue dando vueltas sin que la sonda lo pare.
  for (uint32_t t = 1010; t < 1000 + sustrato::CONVERSION_MS; t += 10) {
    TEST_ASSERT_TRUE(sonda.atender(true, t, t / 1000) == AccionSustrato::Nada);
  }
  TEST_ASSERT_TRUE(sonda.atender(true, 1000 + sustrato::CONVERSION_MS, 1) ==
                   AccionSustrato::Leer);
  sonda.lectura(23.25, 1);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(2));
  TEST_ASSERT_EQUAL_DOUBLE(23.25, sonda.temperatura_c());
  // Y no vuelve a pedir hasta el siguiente periodo, contado desde la petición.
  for (uint32_t t = 1810; t < 1000 + sustrato::PERIODO_MS; t += 10) {
    TEST_ASSERT_TRUE(sonda.atender(true, t, t / 1000) == AccionSustrato::Nada);
  }
  TEST_ASSERT_TRUE(sonda.atender(true, 1000 + sustrato::PERIODO_MS, 6) == AccionSustrato::Pedir);
}

void test_una_medida_por_periodo() {
  Cuenta cuenta = dar_vueltas(0, 60000, 22.0);
  // Pide en 0, 5000… 60000 y lee 800 ms después de cada una menos la última.
  TEST_ASSERT_EQUAL(13, cuenta.pedidas);
  TEST_ASSERT_EQUAL(12, cuenta.leidas);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(60));
}

void test_un_bucle_lento_no_se_salta_la_lectura() {
  TEST_ASSERT_TRUE(sonda.atender(true, 0, 0) == AccionSustrato::Pedir);
  // Un cliente lento retiene loop() 3 s: se lee al volver, no se pide otra vez sin leer.
  TEST_ASSERT_TRUE(sonda.atender(true, 3000, 3) == AccionSustrato::Leer);
  sonda.lectura(22.0, 3);
  TEST_ASSERT_TRUE(sonda.atender(true, 3010, 3) == AccionSustrato::Nada);
  TEST_ASSERT_TRUE(sonda.atender(true, 5000, 5) == AccionSustrato::Pedir);
}

void test_recien_activada_ni_ok_ni_fallo() {
  sonda.atender(true, 100000, 100);
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(100));
  TEST_ASSERT_FALSE(sonda.seguimiento().fallo_activo(100, codigo, desde));
}

void test_una_lectura_imposible_suelta_no_tira_la_sonda() {
  dar_vueltas(0, 10000, 22.5);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(10));
  // Un 85 de arranque entre dos buenas: vale la última válida y no hay fallo.
  dar_vueltas(10010, 15000, 85.0);
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(15));
  TEST_ASSERT_FALSE(sonda.seguimiento().fallo_activo(15, codigo, desde));
  TEST_ASSERT_EQUAL_DOUBLE(22.5, sonda.temperatura_c());
  dar_vueltas(15010, 20000, 22.75);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(20));
  TEST_ASSERT_EQUAL_DOUBLE(22.75, sonda.temperatura_c());
}

void test_tres_fallos_seguidos_la_dan_por_caida_y_una_lectura_la_recupera() {
  dar_vueltas(0, 10000, 22.5);
  dar_vueltas(10010, 30000, sustrato::DESCONECTADA_C);
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(30));
  TEST_ASSERT_TRUE(sonda.seguimiento().fallo_activo(30, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  dar_vueltas(30010, 36000, 23.0);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(36));
  TEST_ASSERT_FALSE(sonda.seguimiento().fallo_activo(36, codigo, desde));
  TEST_ASSERT_EQUAL_DOUBLE(23.0, sonda.temperatura_c());
}

void test_desactivarla_lo_olvida_y_activarla_empieza_de_cero() {
  dar_vueltas(0, 10000, 22.5);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(10));
  TEST_ASSERT_TRUE(sonda.atender(false, 10010, 10) == AccionSustrato::Nada);
  TEST_ASSERT_FALSE(sonda.instalada());
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(10));
  // Al activarla pide enseguida, sin esperar al periodo.
  TEST_ASSERT_TRUE(sonda.atender(true, 10020, 10) == AccionSustrato::Pedir);
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(10));
}

void test_aguanta_el_desbordamiento_de_millis() {
  const uint32_t inicio = UINT32_MAX - 300;
  TEST_ASSERT_TRUE(sonda.atender(true, inicio, 4294967) == AccionSustrato::Pedir);
  TEST_ASSERT_TRUE(sonda.atender(true, inicio + 200, 4294967) == AccionSustrato::Nada);
  // inicio + 800 ya ha dado la vuelta al contador.
  TEST_ASSERT_TRUE(sonda.atender(true, inicio + sustrato::CONVERSION_MS, 4294968) ==
                   AccionSustrato::Leer);
  sonda.lectura(22.0, 4294968);
  TEST_ASSERT_TRUE(sonda.atender(true, inicio + 4000, 4294971) == AccionSustrato::Nada);
  TEST_ASSERT_TRUE(sonda.atender(true, inicio + sustrato::PERIODO_MS, 4294972) ==
                   AccionSustrato::Pedir);
}

// La sonda solo informa: con las mismas lecturas del aire, el lazo decide lo mismo con la
// sonda bien, caída o dando valores imposibles, ciclo a ciclo durante una hora.
void test_una_sonda_que_falla_no_cambia_la_decision_de_ningun_actuador() {
  Consignas consignas = consignas_de_fabrica();
  LazoControl sin_sonda;
  LazoControl con_sonda;
  SondaSustrato caida;
  for (uint32_t s = 0; s <= 3600; s++) {
    EntradasControl entradas;
    entradas.ahora_s = s;
    entradas.sht45_ok = true;
    // Aire frío y seco con CO2 alto a ratos: todos los actuadores tienen algo que decidir.
    entradas.temperatura_c = (s / 600) % 2 == 0 ? 15.0 : 26.0;
    entradas.humedad_pct = (s / 400) % 2 == 0 ? 60.0 : 97.0;
    entradas.scd40_ok = true;
    entradas.co2_ppm = (s / 500) % 2 == 0 ? 2500 : 500;
    entradas.calentador_instalado = true;

    // La sonda va por su cuenta: primero bien, luego muda y luego con el valor de arranque.
    for (uint32_t ms = 0; ms < 1000; ms += 250) {
      if (caida.atender(true, s * 1000 + ms, s) == AccionSustrato::Leer) {
        caida.lectura(s < 600 ? 24.0 : s < 2000 ? sustrato::DESCONECTADA_C : 85.0, s);
      }
    }

    const SalidasControl& a = sin_sonda.actualizar(entradas, consignas);
    const SalidasControl& b = con_sonda.actualizar(entradas, consignas);
    iguales(a.atomizador_a, b.atomizador_a);
    iguales(a.atomizador_b, b.atomizador_b);
    iguales(a.ventilador, b.ventilador);
    iguales(a.calentador, b.calentador);
  }
  // Y la sonda, mientras tanto, sí estaba caída.
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_TRUE(caida.seguimiento().fallo_activo(3600, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::FueraDeRango);
}

void test_la_correccion_se_suma_a_la_lectura() {
  // A 0, la medida tal cual (dieciseisavos incluidos).
  TEST_ASSERT_EQUAL_DOUBLE(24.5625, corregir_sustrato(24.5625, 0.0));
  TEST_ASSERT_EQUAL_DOUBLE(-3.5, corregir_sustrato(-3.5, 0.0));
  // El caso de la Estación 1: la sonda daba 4,3 °C de menos.
  TEST_ASSERT_EQUAL_DOUBLE(24.3625, corregir_sustrato(20.0625, 4.3));
  TEST_ASSERT_EQUAL_DOUBLE(15.7625, corregir_sustrato(20.0625, -4.3));
  TEST_ASSERT_EQUAL_DOUBLE(0.0, corregir_sustrato(-0.1, 0.1));
  TEST_ASSERT_FALSE(std::signbit(corregir_sustrato(-0.1, 0.1)));
  TEST_ASSERT_EQUAL_DOUBLE(10.0, sustrato::CORRECCION_MAXIMA_C);
}

void test_serie_de_una_sonda_de_un_hilo() {
  const uint8_t rom[8] = {0x28, 0xFF, 0x64, 0x1E, 0x0F, 0x1A, 0x2B, 0x0C};
  TEST_ASSERT_EQUAL_STRING("28FF641E0F1A2B0C", serie_un_hilo(rom).c_str());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_una_lectura_normal_vale);
  RUN_TEST(test_menos_127_es_que_la_sonda_no_contesta);
  RUN_TEST(test_los_85_grados_de_arranque_se_descartan);
  RUN_TEST(test_fuera_del_rango_de_la_sonda_se_descarta);
  RUN_TEST(test_sin_el_ajuste_no_pide_nada);
  RUN_TEST(test_pide_al_activarse_y_lee_cuando_acaba_la_conversion);
  RUN_TEST(test_una_medida_por_periodo);
  RUN_TEST(test_un_bucle_lento_no_se_salta_la_lectura);
  RUN_TEST(test_recien_activada_ni_ok_ni_fallo);
  RUN_TEST(test_una_lectura_imposible_suelta_no_tira_la_sonda);
  RUN_TEST(test_tres_fallos_seguidos_la_dan_por_caida_y_una_lectura_la_recupera);
  RUN_TEST(test_desactivarla_lo_olvida_y_activarla_empieza_de_cero);
  RUN_TEST(test_aguanta_el_desbordamiento_de_millis);
  RUN_TEST(test_una_sonda_que_falla_no_cambia_la_decision_de_ningun_actuador);
  RUN_TEST(test_la_correccion_se_suma_a_la_lectura);
  RUN_TEST(test_serie_de_una_sonda_de_un_hilo);
  return UNITY_END();
}
