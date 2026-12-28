// La vuelta a la WiFi: cuándo se reintenta, cuándo se reinicia la radio y cuándo la placa, y lo
// que queda guardado de una caída larga.
#include <unity.h>

#include "placa.h"
#include "recuperacion_red.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

constexpr uint32_t MINUTO = 60000;

struct Cuenta {
  int reintentos = 0;
  int radio = 0;
  int placa = 0;
};

struct Caja {
  RecuperacionRed red;
  EntradaRed e;
  Caja() {
    e.hay_credenciales = true;
    e.puede_reiniciar = true;
    red.atender(e);
  }
  // Vueltas de 100 ms.
  Cuenta pasar(uint32_t ms) {
    Cuenta c;
    for (uint32_t t = 0; t < ms; t += 100) {
      e.ahora_ms += 100;
      switch (red.atender(e)) {
        case AccionRed::Reintentar: c.reintentos++; break;
        case AccionRed::ReiniciarRadio: c.radio++; break;
        case AccionRed::ReiniciarPlaca: c.placa++; break;
        case AccionRed::Nada: break;
      }
    }
    return c;
  }
};

void test_reintenta_y_reinicia_la_radio_a_los_tres_minutos() {
  Caja caja;
  Cuenta c = caja.pasar(3 * MINUTO - 100);
  TEST_ASSERT_EQUAL(5, c.reintentos);
  TEST_ASSERT_EQUAL(0, c.radio);
  TEST_ASSERT_FALSE(caja.red.hay_ultima());
  TEST_ASSERT_EQUAL(1, caja.pasar(100).radio);
  TEST_ASSERT_TRUE(caja.red.hay_ultima());
  TEST_ASSERT_TRUE(caja.red.toca_guardar());
  TEST_ASSERT_FALSE(caja.red.toca_guardar());
  // Y después, cada cinco.
  TEST_ASSERT_EQUAL(0, caja.pasar(5 * MINUTO - 100).radio);
  TEST_ASSERT_EQUAL(1, caja.pasar(100).radio);
}

void test_conectada_o_sin_credenciales_no_hace_nada() {
  Caja caja;
  caja.e.conectada = true;
  Cuenta c = caja.pasar(60 * MINUTO);
  TEST_ASSERT_EQUAL(0, c.reintentos + c.radio + c.placa);
  caja.e.conectada = false;
  caja.e.hay_credenciales = false;
  c = caja.pasar(60 * MINUTO);
  TEST_ASSERT_EQUAL(0, c.reintentos + c.radio + c.placa);
}

void test_un_movil_en_el_portal_no_para_los_intentos() {
  Caja caja;
  caja.e.clientes_portal = 1;
  Cuenta c = caja.pasar(10 * MINUTO);
  TEST_ASSERT_EQUAL(4, c.reintentos);
  TEST_ASSERT_EQUAL(1, c.radio);
  TEST_ASSERT_EQUAL(1, caja.red.ultima().clientes_portal);
  TEST_ASSERT_EQUAL(1, caja.pasar(20 * MINUTO).placa);
}

void test_con_el_portal_abierto_a_mano_no_molesta() {
  Caja caja;
  caja.e.portal_manual = true;
  caja.e.clientes_portal = 1;
  Cuenta c = caja.pasar(60 * MINUTO);
  TEST_ASSERT_EQUAL(0, c.reintentos + c.radio + c.placa);
}

void test_la_placa_solo_se_reinicia_en_un_momento_seguro() {
  Caja caja;
  caja.e.puede_reiniciar = false;
  TEST_ASSERT_EQUAL(0, caja.pasar(90 * MINUTO).placa);
  caja.e.puede_reiniciar = true;
  TEST_ASSERT_EQUAL(1, caja.pasar(100).placa);
  // No se pide dos veces mientras llega.
  TEST_ASSERT_EQUAL(0, caja.pasar(2000).placa);
}

void test_cada_reinicio_de_la_placa_espera_el_doble() {
  TEST_ASSERT_EQUAL_UINT32(30 * MINUTO, espera_reinicio_placa_ms(0));
  TEST_ASSERT_EQUAL_UINT32(60 * MINUTO, espera_reinicio_placa_ms(1));
  TEST_ASSERT_EQUAL_UINT32(16 * 60 * MINUTO, espera_reinicio_placa_ms(5));
  TEST_ASSERT_EQUAL_UINT32(24 * 60 * MINUTO, espera_reinicio_placa_ms(6));
  TEST_ASSERT_EQUAL_UINT32(24 * 60 * MINUTO, espera_reinicio_placa_ms(4000000000UL));
}

void test_la_caida_sigue_siendo_la_misma_tras_reiniciar_la_placa() {
  Caja antes;
  antes.red.error(201);
  TEST_ASSERT_EQUAL(1, antes.pasar(30 * MINUTO).placa);
  TEST_ASSERT_TRUE(antes.red.toca_guardar());
  CaidaRed guardada;
  TEST_ASSERT_TRUE(guardada.cargar(antes.red.ultima().serializar().c_str()));
  TEST_ASSERT_TRUE(guardada.reinicio_propio);

  Caja despues;
  despues.red.restaurar(guardada);
  TEST_ASSERT_EQUAL(0, despues.pasar(59 * MINUTO).placa);
  TEST_ASSERT_EQUAL(1, despues.pasar(1 * MINUTO).placa);
  TEST_ASSERT_EQUAL(2, despues.red.ultima().reinicios_placa);
  TEST_ASSERT_EQUAL_UINT32(90 * 60, despues.red.ultima().sin_red_s);
  TEST_ASSERT_EQUAL(201, despues.red.ultima().ultimo_error);
}

void test_dice_con_que_volvio_la_red() {
  Caja reintento;
  reintento.pasar(5 * MINUTO);
  reintento.e.conectada = true;
  reintento.pasar(100);
  TEST_ASSERT_EQUAL_STRING("reintento", id_paso_red(reintento.red.ultima().resuelta_con));
  TEST_ASSERT_TRUE(reintento.red.toca_guardar());

  Caja radio;
  radio.pasar(3 * MINUTO + 5000);
  radio.e.conectada = true;
  radio.pasar(100);
  TEST_ASSERT_EQUAL_STRING("reinicio_radio", id_paso_red(radio.red.ultima().resuelta_con));

  CaidaRed abierta;
  abierta.sin_red_s = 1900;
  Caja desenchufada;
  desenchufada.red.restaurar(abierta);
  desenchufada.pasar(3000);
  desenchufada.e.conectada = true;
  desenchufada.pasar(100);
  TEST_ASSERT_EQUAL_STRING("arranque", id_paso_red(desenchufada.red.ultima().resuelta_con));

  abierta.reinicio_propio = true;
  Caja propia;
  propia.red.restaurar(abierta);
  propia.pasar(3000);
  propia.e.conectada = true;
  propia.pasar(100);
  TEST_ASSERT_EQUAL_STRING("reinicio_placa", id_paso_red(propia.red.ultima().resuelta_con));
}

void test_una_caida_corta_no_escribe_en_la_memoria() {
  Caja caja;
  caja.pasar(2 * MINUTO);
  caja.e.conectada = true;
  caja.pasar(MINUTO);
  TEST_ASSERT_FALSE(caja.red.toca_guardar());
  // Y la siguiente empieza de cero.
  caja.e.conectada = false;
  TEST_ASSERT_EQUAL(0, caja.pasar(2 * MINUTO).radio);
}

void test_una_caida_larga_se_guarda_cada_hora() {
  Caja caja;
  caja.e.puede_reiniciar = false;
  int veces = 0;
  for (int i = 0; i < 24 * 60; i++) {
    caja.pasar(MINUTO);
    if (caja.red.toca_guardar()) veces++;
  }
  TEST_ASSERT_EQUAL(24, veces);
}

void test_aguanta_el_desbordamiento_de_millis() {
  RecuperacionRed red;
  EntradaRed e;
  e.hay_credenciales = true;
  e.ahora_ms = UINT32_MAX - 1000;
  red.atender(e);
  e.ahora_ms += 2000;
  TEST_ASSERT_TRUE(red.atender(e) == AccionRed::Nada);
  e.ahora_ms += 28000;
  TEST_ASSERT_TRUE(red.atender(e) == AccionRed::Reintentar);
}

void test_lo_guardado_que_no_vale_no_se_usa() {
  CaidaRed c;
  for (const char* malo : {"", "1;2;3", "2;1;1;1;1;1;1;1;0", "1;1;1;1;1;300;1;1;0",
                           "1;1;1;1;1;1;1;9;0", "1;1;1;1;1;1;1;1;0;x"}) {
    TEST_ASSERT_FALSE(c.cargar(malo));
  }
  TEST_ASSERT_FALSE(c.cargar(nullptr));
  TEST_ASSERT_EQUAL(0, c.reintentos);
}

void test_reinicio_seguro() {
  SalidasControl s;
  TEST_ASSERT_TRUE(reinicio_seguro(s));
  s.ventilador.encendido = true;
  s.cuantas_extras = 1;
  s.extras[0].funcion = Funcion::Luz;
  s.extras[0].estado.encendido = true;
  TEST_ASSERT_TRUE(reinicio_seguro(s));
  s.extras[0].funcion = Funcion::Riego;
  TEST_ASSERT_FALSE(reinicio_seguro(s));
  s.extras[0].estado.encendido = false;
  s.calentador.encendido = true;
  TEST_ASSERT_FALSE(reinicio_seguro(s));
  s.calentador.encendido = false;
  // Su pausa de seguridad se perdería al reiniciar.
  s.calentador.bloqueo_restante_s = 40;
  TEST_ASSERT_FALSE(reinicio_seguro(s));
  s.calentador.instalado = false;
  TEST_ASSERT_TRUE(reinicio_seguro(s));
}

void test_sale_en_la_ficha() {
  Caja caja;
  caja.red.error(201);
  caja.e.clientes_portal = 0;
  FichaPlaca ficha;
  caja.red.rellenar(ficha.red);
  std::string texto = serializar_placa(ficha);
  TEST_ASSERT_TRUE(texto.find("\"recuperacion\":{\"reintentos\":0,\"reinicios_radio\":0,"
                              "\"clientes_portal\":0,\"ultimo_error\":{\"codigo\":201,"
                              "\"clase\":\"red_no_vista\"},\"ultima_larga\":null}") !=
                   std::string::npos);
  caja.pasar(3 * MINUTO);
  caja.red.rellenar(ficha.red);
  texto = serializar_placa(ficha);
  TEST_ASSERT_TRUE(texto.find("\"ultima_larga\":{\"sin_red_s\":180,\"reintentos\":5,"
                              "\"reinicios_radio\":1,\"reinicios_placa\":0,\"clientes_portal\":0,"
                              "\"ultimo_error\":{\"codigo\":201,\"clase\":\"red_no_vista\"},"
                              "\"resuelta_con\":null}") != std::string::npos);
}

}  // namespace

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_reintenta_y_reinicia_la_radio_a_los_tres_minutos);
  RUN_TEST(test_conectada_o_sin_credenciales_no_hace_nada);
  RUN_TEST(test_un_movil_en_el_portal_no_para_los_intentos);
  RUN_TEST(test_con_el_portal_abierto_a_mano_no_molesta);
  RUN_TEST(test_la_placa_solo_se_reinicia_en_un_momento_seguro);
  RUN_TEST(test_cada_reinicio_de_la_placa_espera_el_doble);
  RUN_TEST(test_la_caida_sigue_siendo_la_misma_tras_reiniciar_la_placa);
  RUN_TEST(test_dice_con_que_volvio_la_red);
  RUN_TEST(test_una_caida_corta_no_escribe_en_la_memoria);
  RUN_TEST(test_una_caida_larga_se_guarda_cada_hora);
  RUN_TEST(test_aguanta_el_desbordamiento_de_millis);
  RUN_TEST(test_lo_guardado_que_no_vale_no_se_usa);
  RUN_TEST(test_reinicio_seguro);
  RUN_TEST(test_sale_en_la_ficha);
  return UNITY_END();
}
