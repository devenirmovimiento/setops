// Formulario del portal de configuración: las reglas de guardar_portal() y la
// contraseña de actualización actual que piden los cambios de la contraseña y del token.
#include <unity.h>

#include <string>

#include "polaridad.h"
#include "portal.h"

using namespace setops;

namespace {

const char* const GUARDADA = "clave-guardada";
const char* const DE_SECRETS = "clave-de-secrets";

// Formulario que no cambia nada de lo guardado en estado_con_clave().
FormularioPortal formulario_base() {
  FormularioPortal f;
  f.ssid = "casa";
  f.nombre = "caja1";
  return f;
}

EstadoPortal estado_sin_clave() {
  EstadoPortal e;
  e.ssid = "casa";
  return e;
}

// Sin contraseña en la NVS y con la de secrets.h en vigor.
EstadoPortal estado_con_clave_de_secrets() {
  EstadoPortal e = estado_sin_clave();
  e.clave_ota_fija = DE_SECRETS;
  return e;
}

EstadoPortal estado_con_clave(bool api_protegida = false) {
  EstadoPortal e = estado_sin_clave();
  e.clave_ota = GUARDADA;
  e.api_protegida = api_protegida;
  return e;
}

void rechazado(const CambiosPortal& cambios) {
  TEST_ASSERT_FALSE(cambios.valido);
  TEST_ASSERT_FALSE(cambios.error.empty());
}

void aceptado(const CambiosPortal& cambios) {
  TEST_ASSERT_TRUE_MESSAGE(cambios.valido, cambios.error.c_str());
  TEST_ASSERT_TRUE(cambios.error.empty());
}

}  // namespace

void setUp() {}
void tearDown() {}

// --- Reglas de siempre ---

void test_nombre_se_normaliza_y_se_valida() {
  FormularioPortal f = formulario_base();
  f.nombre = "  Caja-2 ";
  CambiosPortal c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_EQUAL_STRING("caja-2", c.nombre.c_str());

  const char* malos[] = {"", "   ", "-caja", "caja-", "caja 1", "caja_1", "ñu",
                         "abcdefghijklmnopqrstuvwxy"};
  for (const char* nombre : malos) {
    f.nombre = nombre;
    TEST_ASSERT_FALSE_MESSAGE(validar_portal(f, estado_sin_clave()).valido, nombre);
  }
}

void test_ssid_obligatorio_recortado_y_de_32_como_mucho() {
  FormularioPortal f = formulario_base();
  f.ssid = "  otra red \t";
  CambiosPortal c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_EQUAL_STRING("otra red", c.ssid.c_str());

  f.ssid = "   ";
  rechazado(validar_portal(f, estado_sin_clave()));
  f.ssid = std::string(33, 'a');
  rechazado(validar_portal(f, estado_sin_clave()));
  f.ssid = std::string(32, 'a');
  aceptado(validar_portal(f, estado_sin_clave()));
}

void test_clave_wifi_vacia_o_de_8_a_63() {
  FormularioPortal f = formulario_base();
  f.clave = "";
  aceptado(validar_portal(f, estado_sin_clave()));
  f.clave = "1234567";
  rechazado(validar_portal(f, estado_sin_clave()));
  f.clave = "12345678";
  aceptado(validar_portal(f, estado_sin_clave()));
  f.clave = std::string(63, 'x');
  aceptado(validar_portal(f, estado_sin_clave()));
  f.clave = std::string(64, 'x');
  rechazado(validar_portal(f, estado_sin_clave()));
}

void test_misma_red_sin_clave_conserva_la_wifi() {
  FormularioPortal f = formulario_base();
  CambiosPortal c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_FALSE(c.guardar_wifi);

  f.clave = "nueva-clave";
  c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.guardar_wifi);
  TEST_ASSERT_EQUAL_STRING("nueva-clave", c.clave.c_str());

  f = formulario_base();
  f.ssid = "vecina";
  c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.guardar_wifi);

  // Primera configuración: no hay red guardada.
  EstadoPortal vacio;
  c = validar_portal(formulario_base(), vacio);
  aceptado(c);
  TEST_ASSERT_TRUE(c.guardar_wifi);
}

void test_calentador_pasa_tal_cual() {
  FormularioPortal f = formulario_base();
  f.calentador = true;
  CambiosPortal c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.calentador);
}

void test_fuera_de_servicio_pasa_tal_cual_y_no_pide_la_actual() {
  FormularioPortal f = formulario_base();
  CambiosPortal c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_FALSE(c.fuera_de_servicio);
  f.fuera_de_servicio = true;
  c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.fuera_de_servicio);
}

void test_formato_de_la_clave_ota_nueva() {
  FormularioPortal f = formulario_base();
  const char* malas[] = {"corta", "con espacio", "con\ttab", "tíldes-aquí"};
  for (const char* clave : malas) {
    f.clave_ota = clave;
    TEST_ASSERT_FALSE_MESSAGE(validar_portal(f, estado_sin_clave()).valido, clave);
  }
  f.clave_ota = std::string(65, 'a');
  rechazado(validar_portal(f, estado_sin_clave()));
  f.clave_ota = std::string(64, 'a');
  aceptado(validar_portal(f, estado_sin_clave()));
}

void test_sin_clave_guardada_todo_como_antes() {
  FormularioPortal f = formulario_base();
  f.clave_ota = "clave-nueva";
  f.api_protegida = true;
  CambiosPortal c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::guardar);
  TEST_ASSERT_EQUAL_STRING("clave-nueva", c.clave_ota_nueva.c_str());
  TEST_ASSERT_TRUE(c.api_protegida);

  // Sin campo nuevo, no se toca.
  c = validar_portal(formulario_base(), estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::conservar);
}

void test_token_sin_clave_no_se_puede_marcar() {
  FormularioPortal f = formulario_base();
  f.api_protegida = true;
  rechazado(validar_portal(f, estado_sin_clave()));

  // Con la de secrets.h sí (sabiéndola: marcar la casilla también la pide).
  f.clave_ota_actual = DE_SECRETS;
  CambiosPortal c = validar_portal(f, estado_con_clave_de_secrets());
  aceptado(c);
  TEST_ASSERT_TRUE(c.api_protegida);
}

void test_quitar_la_clave_y_pedir_token_no_vale() {
  FormularioPortal f = formulario_base();
  f.quitar_ota = true;
  f.api_protegida = true;
  f.clave_ota_actual = GUARDADA;
  rechazado(validar_portal(f, estado_con_clave(true)));

  // Quitarla y desmarcar el token, con la actual, sí.
  f.api_protegida = false;
  CambiosPortal c = validar_portal(f, estado_con_clave(true));
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::borrar);
  TEST_ASSERT_FALSE(c.api_protegida);
}

void test_quitar_manda_sobre_la_nueva() {
  FormularioPortal f = formulario_base();
  f.quitar_ota = true;
  f.clave_ota = "x";  // no se valida: se va a borrar
  f.clave_ota_actual = GUARDADA;
  CambiosPortal c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::borrar);
}

// --- Contraseña de actualización actual ---

void test_cambiar_la_clave_sin_la_actual_no_guarda_nada() {
  FormularioPortal f = formulario_base();
  f.ssid = "vecina";  // también cambia la WiFi en la misma petición
  f.nombre = "otra";
  f.clave_ota = "la-del-intruso";
  CambiosPortal c = validar_portal(f, estado_con_clave());
  rechazado(c);
  TEST_ASSERT_FALSE(c.guardar_wifi);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::conservar);
  TEST_ASSERT_TRUE(c.nombre.empty());
}

void test_cambiar_la_clave_con_una_incorrecta_no_guarda_nada() {
  FormularioPortal f = formulario_base();
  f.ssid = "vecina";
  f.clave_ota = "la-del-intruso";
  const char* malas[] = {"clave-guardadx", "clave-guardad", "clave-guardada-", "CLAVE-GUARDADA",
                         "x"};
  for (const char* actual : malas) {
    f.clave_ota_actual = actual;
    CambiosPortal c = validar_portal(f, estado_con_clave());
    TEST_ASSERT_FALSE_MESSAGE(c.valido, actual);
    TEST_ASSERT_FALSE(c.guardar_wifi);
    TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::conservar);
  }
}

void test_cambiar_la_clave_con_la_correcta_guarda() {
  FormularioPortal f = formulario_base();
  f.ssid = "vecina";
  f.clave_ota = "clave-nueva";
  f.clave_ota_actual = GUARDADA;
  CambiosPortal c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::guardar);
  TEST_ASSERT_EQUAL_STRING("clave-nueva", c.clave_ota_nueva.c_str());
  TEST_ASSERT_TRUE(c.guardar_wifi);
  TEST_ASSERT_EQUAL_STRING("vecina", c.ssid.c_str());
}

void test_quitar_la_clave_pide_la_actual() {
  FormularioPortal f = formulario_base();
  f.quitar_ota = true;
  rechazado(validar_portal(f, estado_con_clave()));
  f.clave_ota_actual = "otra-cualquiera";
  rechazado(validar_portal(f, estado_con_clave()));
  f.clave_ota_actual = GUARDADA;
  CambiosPortal c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::borrar);
}

void test_marcar_o_desmarcar_el_token_pide_la_actual() {
  // Marcar.
  FormularioPortal f = formulario_base();
  f.api_protegida = true;
  rechazado(validar_portal(f, estado_con_clave(false)));
  f.clave_ota_actual = "mala-mala";
  rechazado(validar_portal(f, estado_con_clave(false)));
  f.clave_ota_actual = GUARDADA;
  CambiosPortal c = validar_portal(f, estado_con_clave(false));
  aceptado(c);
  TEST_ASSERT_TRUE(c.api_protegida);

  // Desmarcar.
  f = formulario_base();
  f.api_protegida = false;
  rechazado(validar_portal(f, estado_con_clave(true)));
  f.clave_ota_actual = GUARDADA;
  c = validar_portal(f, estado_con_clave(true));
  aceptado(c);
  TEST_ASSERT_FALSE(c.api_protegida);
}

void test_wifi_nombre_y_calentador_sin_la_actual() {
  // La casilla del token se queda como está (marcada) y no hace falta la contraseña.
  FormularioPortal f = formulario_base();
  f.ssid = "vecina";
  f.clave = "clave-wifi";
  f.nombre = "caja9";
  f.calentador = true;
  f.api_protegida = true;
  CambiosPortal c = validar_portal(f, estado_con_clave(true));
  aceptado(c);
  TEST_ASSERT_TRUE(c.guardar_wifi);
  TEST_ASSERT_EQUAL_STRING("vecina", c.ssid.c_str());
  TEST_ASSERT_EQUAL_STRING("clave-wifi", c.clave.c_str());
  TEST_ASSERT_EQUAL_STRING("caja9", c.nombre.c_str());
  TEST_ASSERT_TRUE(c.calentador);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::conservar);
  TEST_ASSERT_TRUE(c.api_protegida);

  // Y con la casilla desmarcada guardada, también.
  f.api_protegida = false;
  aceptado(validar_portal(f, estado_con_clave(false)));
}

void test_la_actual_de_mas_no_estorba() {
  // Una contraseña actual escrita (aunque sea mala) cuando no cambia nada de la
  // contraseña no impide guardar la WiFi.
  FormularioPortal f = formulario_base();
  f.ssid = "vecina";
  f.clave_ota_actual = "lo-que-sea";
  aceptado(validar_portal(f, estado_con_clave()));
}

void test_clave_de_secrets_pide_la_actual_para_sustituirla() {
  // Sin contraseña en la NVS pero con la de secrets.h, guardar otra en la NVS (que manda
  // sobre ella) exige saberla: si no, cualquiera cerca del portal subiría su firmware.
  FormularioPortal f = formulario_base();
  f.clave_ota = "la-del-intruso";
  CambiosPortal c = validar_portal(f, estado_con_clave_de_secrets());
  rechazado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::conservar);

  f.clave_ota_actual = "otra-clave-distinta";
  rechazado(validar_portal(f, estado_con_clave_de_secrets()));

  f.clave_ota = "clave-nueva";
  f.clave_ota_actual = DE_SECRETS;
  c = validar_portal(f, estado_con_clave_de_secrets());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::guardar);
  TEST_ASSERT_EQUAL_STRING("clave-nueva", c.clave_ota_nueva.c_str());
}

void test_clave_de_secrets_pide_la_actual_para_el_token_y_la_polaridad() {
  FormularioPortal f = formulario_base();
  f.api_protegida = true;
  rechazado(validar_portal(f, estado_con_clave_de_secrets()));

  FormularioPortal p = formulario_base();
  p.salidas_activas_bajo = SALIDA_CALENTADOR;
  rechazado(validar_portal(p, estado_con_clave_de_secrets()));
  p.clave_ota_actual = DE_SECRETS;
  aceptado(validar_portal(p, estado_con_clave_de_secrets()));
}

void test_clave_de_secrets_no_pide_nada_para_la_wifi_y_el_nombre() {
  FormularioPortal f = formulario_base();
  f.ssid = "vecina";
  f.nombre = "caja2";
  f.calentador = true;
  CambiosPortal c = validar_portal(f, estado_con_clave_de_secrets());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::conservar);
}

void test_con_clave_en_la_nvs_la_de_secrets_no_vale_como_actual() {
  // La de la NVS manda: la de secrets.h ya no abre nada.
  EstadoPortal e = estado_con_clave();
  e.clave_ota_fija = DE_SECRETS;
  FormularioPortal f = formulario_base();
  f.clave_ota = "clave-nueva";
  f.clave_ota_actual = DE_SECRETS;
  rechazado(validar_portal(f, e));
  f.clave_ota_actual = GUARDADA;
  aceptado(validar_portal(f, e));
}

void test_la_clave_de_secrets_tambien_se_quita_con_la_actual() {
  // Quien guarda deja la marca de «quitada a propósito»: la de secrets.h no vuelve.
  FormularioPortal f = formulario_base();
  f.quitar_ota = true;
  rechazado(validar_portal(f, estado_con_clave_de_secrets()));
  f.clave_ota_actual = "otra-clave-distinta";
  rechazado(validar_portal(f, estado_con_clave_de_secrets()));
  f.clave_ota_actual = DE_SECRETS;
  CambiosPortal c = validar_portal(f, estado_con_clave_de_secrets());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::borrar);
  TEST_ASSERT_FALSE(c.api_protegida);

  // Quitarla y pedir el token a la vez no vale: no quedaría contraseña que pedir.
  f.api_protegida = true;
  rechazado(validar_portal(f, estado_con_clave_de_secrets()));
}

void test_tras_quitarla_el_portal_vuelve_a_poner_una_sin_pedir_nada() {
  // Quitada a propósito (por el portal o por PUT /api/clave) no hay ninguna en vigor, ni
  // la de secrets.h: poner otra es como la primera vez.
  FormularioPortal f = formulario_base();
  f.clave_ota = "clave-nueva";
  f.api_protegida = true;
  CambiosPortal c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_TRUE(c.clave_ota == CambioClaveOta::guardar);
  TEST_ASSERT_EQUAL_STRING("clave-nueva", c.clave_ota_nueva.c_str());
  TEST_ASSERT_TRUE(c.api_protegida);
}

void test_toca_la_clave() {
  EstadoPortal e = estado_con_clave(true);
  FormularioPortal f = formulario_base();
  f.api_protegida = true;
  TEST_ASSERT_FALSE(portal_toca_la_clave_ota(f, e));
  f.calentador = true;
  f.ssid = "otra";
  TEST_ASSERT_FALSE(portal_toca_la_clave_ota(f, e));
  f.api_protegida = false;
  TEST_ASSERT_TRUE(portal_toca_la_clave_ota(f, e));
  f.api_protegida = true;
  f.quitar_ota = true;
  TEST_ASSERT_TRUE(portal_toca_la_clave_ota(f, e));
  f.quitar_ota = false;
  f.clave_ota = "algo-nuevo";
  TEST_ASSERT_TRUE(portal_toca_la_clave_ota(f, e));
}

// --- Polaridad de las salidas ---

void test_la_polaridad_se_guarda_sin_contrasena_si_no_hay_ninguna() {
  FormularioPortal f = formulario_base();
  f.salidas_activas_bajo = SALIDA_VENTILADOR | SALIDA_CALENTADOR;
  TEST_ASSERT_TRUE(portal_cambia_la_polaridad(f, estado_sin_clave()));
  CambiosPortal c = validar_portal(f, estado_sin_clave());
  aceptado(c);
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, c.salidas_activas_bajo);
}

void test_cambiar_la_polaridad_pide_la_actual() {
  FormularioPortal f = formulario_base();
  f.salidas_activas_bajo = SALIDA_CALENTADOR;
  rechazado(validar_portal(f, estado_con_clave()));
  f.clave_ota_actual = "otra-clave-distinta";
  rechazado(validar_portal(f, estado_con_clave()));
  f.clave_ota_actual = GUARDADA;
  CambiosPortal c = validar_portal(f, estado_con_clave());
  aceptado(c);
  TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, c.salidas_activas_bajo);

  // También para volver a nivel alto: es el mismo riesgo al revés.
  EstadoPortal con_reles = estado_con_clave();
  con_reles.salidas_activas_bajo = SALIDA_CALENTADOR;
  FormularioPortal quitar = formulario_base();
  rechazado(validar_portal(quitar, con_reles));
  quitar.clave_ota_actual = GUARDADA;
  aceptado(validar_portal(quitar, con_reles));
}

void test_dejar_la_polaridad_como_esta_no_pide_la_actual() {
  EstadoPortal con_reles = estado_con_clave();
  con_reles.salidas_activas_bajo = SALIDA_VENTILADOR | SALIDA_CALENTADOR;
  FormularioPortal f = formulario_base();
  f.salidas_activas_bajo = SALIDA_VENTILADOR | SALIDA_CALENTADOR;
  f.calentador = true;
  TEST_ASSERT_FALSE(portal_cambia_la_polaridad(f, con_reles));
  CambiosPortal c = validar_portal(f, con_reles);
  aceptado(c);
  // Y se conserva tal cual en lo que se guarda.
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, c.salidas_activas_bajo);
}

void test_una_polaridad_con_bits_de_mas_no_se_guarda() {
  FormularioPortal f = formulario_base();
  f.salidas_activas_bajo = 0x10;
  rechazado(validar_portal(f, estado_sin_clave()));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_nombre_se_normaliza_y_se_valida);
  RUN_TEST(test_ssid_obligatorio_recortado_y_de_32_como_mucho);
  RUN_TEST(test_clave_wifi_vacia_o_de_8_a_63);
  RUN_TEST(test_misma_red_sin_clave_conserva_la_wifi);
  RUN_TEST(test_calentador_pasa_tal_cual);
  RUN_TEST(test_fuera_de_servicio_pasa_tal_cual_y_no_pide_la_actual);
  RUN_TEST(test_formato_de_la_clave_ota_nueva);
  RUN_TEST(test_sin_clave_guardada_todo_como_antes);
  RUN_TEST(test_token_sin_clave_no_se_puede_marcar);
  RUN_TEST(test_quitar_la_clave_y_pedir_token_no_vale);
  RUN_TEST(test_quitar_manda_sobre_la_nueva);
  RUN_TEST(test_cambiar_la_clave_sin_la_actual_no_guarda_nada);
  RUN_TEST(test_cambiar_la_clave_con_una_incorrecta_no_guarda_nada);
  RUN_TEST(test_cambiar_la_clave_con_la_correcta_guarda);
  RUN_TEST(test_quitar_la_clave_pide_la_actual);
  RUN_TEST(test_marcar_o_desmarcar_el_token_pide_la_actual);
  RUN_TEST(test_wifi_nombre_y_calentador_sin_la_actual);
  RUN_TEST(test_la_actual_de_mas_no_estorba);
  RUN_TEST(test_clave_de_secrets_pide_la_actual_para_sustituirla);
  RUN_TEST(test_clave_de_secrets_pide_la_actual_para_el_token_y_la_polaridad);
  RUN_TEST(test_clave_de_secrets_no_pide_nada_para_la_wifi_y_el_nombre);
  RUN_TEST(test_con_clave_en_la_nvs_la_de_secrets_no_vale_como_actual);
  RUN_TEST(test_la_clave_de_secrets_tambien_se_quita_con_la_actual);
  RUN_TEST(test_tras_quitarla_el_portal_vuelve_a_poner_una_sin_pedir_nada);
  RUN_TEST(test_toca_la_clave);
  RUN_TEST(test_la_polaridad_se_guarda_sin_contrasena_si_no_hay_ninguna);
  RUN_TEST(test_cambiar_la_polaridad_pide_la_actual);
  RUN_TEST(test_dejar_la_polaridad_como_esta_no_pide_la_actual);
  RUN_TEST(test_una_polaridad_con_bits_de_mas_no_se_guarda);
  return UNITY_END();
}
