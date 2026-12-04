// Registro de arranques: anillo de los últimos 16, texto de la NVS y JSON de /api/registro.
#include <unity.h>

#include <ArduinoJson.h>

#include <string>

#include "arranques.h"
#include "diagnostico.h"

using namespace setops;

namespace {

RegistroArranques registro;

// Simula `veces` arranques seguidos, cada uno cerrando el anterior con 3600 * su número.
void arrancar_varias(uint32_t veces) {
  for (uint32_t i = 0; i < veces; i++) {
    registro.arrancar(motivo_reinicio::ENCENDIDO, registro.arranques() > 0,
                      registro.arranques() * 3600);
  }
}

}  // namespace

void setUp() { registro = RegistroArranques(); }
void tearDown() {}

void test_vacio() {
  TEST_ASSERT_EQUAL(0, registro.arranques());
  TEST_ASSERT_EQUAL(0, registro.cantidad());
  TEST_ASSERT_EQUAL_STRING("1;0", registro.serializar().c_str());
  TEST_ASSERT_EQUAL_STRING("{\"arranques\":0,\"reinicios\":[]}",
                           serializar_registro(registro).c_str());
}

void test_primer_arranque_queda_abierto() {
  registro.arrancar(motivo_reinicio::ENCENDIDO, false, 0);
  TEST_ASSERT_EQUAL(1, registro.arranques());
  TEST_ASSERT_EQUAL(1, registro.cantidad());
  TEST_ASSERT_EQUAL(1, registro.arranque(0).n);
  TEST_ASSERT_EQUAL_STRING("encendido", registro.arranque(0).motivo.c_str());
  TEST_ASSERT_FALSE(registro.arranque(0).cerrado);
  TEST_ASSERT_EQUAL_STRING("1;1;1,encendido,-", registro.serializar().c_str());
  TEST_ASSERT_EQUAL_STRING(
      "{\"arranques\":1,\"reinicios\":[{\"n\":1,\"motivo\":\"encendido\",\"duracion_s\":null}]}",
      serializar_registro(registro).c_str());
}

void test_cierra_el_anterior_con_la_duracion_guardada() {
  registro.arrancar(motivo_reinicio::ENCENDIDO, false, 0);
  // La placa guardó 7200 s (dos horas) y se reinició por el perro guardián.
  registro.arrancar(motivo_reinicio::PERRO_GUARDIAN, true, 7200);
  TEST_ASSERT_EQUAL(2, registro.arranques());
  TEST_ASSERT_EQUAL(2, registro.cantidad());
  TEST_ASSERT_TRUE(registro.arranque(0).cerrado);
  TEST_ASSERT_EQUAL(7200, registro.arranque(0).duracion_s);
  TEST_ASSERT_EQUAL(2, registro.arranque(1).n);
  TEST_ASSERT_EQUAL_STRING("perro_guardian", registro.arranque(1).motivo.c_str());
  TEST_ASSERT_FALSE(registro.arranque(1).cerrado);
  TEST_ASSERT_EQUAL_STRING(
      "{\"arranques\":2,\"reinicios\":[{\"n\":1,\"motivo\":\"encendido\",\"duracion_s\":7200},"
      "{\"n\":2,\"motivo\":\"perro_guardian\",\"duracion_s\":null}]}",
      serializar_registro(registro).c_str());
}

void test_un_arranque_de_menos_de_una_hora_dura_cero() {
  // Al arrancar se guarda uptime 0; si cae antes de la primera hora, eso es lo que hay.
  registro.arrancar(motivo_reinicio::ENCENDIDO, false, 0);
  registro.arrancar(motivo_reinicio::CAIDA_TENSION, true, 0);
  TEST_ASSERT_TRUE(registro.arranque(0).cerrado);
  TEST_ASSERT_EQUAL(0, registro.arranque(0).duracion_s);
}

void test_sin_uptime_guardado_el_anterior_queda_sin_duracion() {
  registro.arrancar(motivo_reinicio::ENCENDIDO, false, 0);
  registro.arrancar(motivo_reinicio::OTRO, false, 0);
  TEST_ASSERT_FALSE(registro.arranque(0).cerrado);
  TEST_ASSERT_EQUAL_STRING("1;2;1,encendido,-;2,otro,-", registro.serializar().c_str());
}

void test_el_cerrado_no_se_vuelve_a_cerrar() {
  RegistroArranques cargado;
  TEST_ASSERT_TRUE(cargado.cargar("1;3;2,encendido,100;3,panico,250"));
  cargado.arrancar(motivo_reinicio::ENCENDIDO, true, 999);
  TEST_ASSERT_EQUAL(250, cargado.arranque(1).duracion_s);
  TEST_ASSERT_FALSE(cargado.arranque(2).cerrado);
}

void test_conserva_los_ultimos_16() {
  arrancar_varias(20);
  TEST_ASSERT_EQUAL(20, registro.arranques());
  TEST_ASSERT_EQUAL(RegistroArranques::CAPACIDAD, registro.cantidad());
  TEST_ASSERT_EQUAL(5, registro.arranque(0).n);
  TEST_ASSERT_EQUAL(20, registro.arranque(15).n);
  for (size_t i = 0; i + 1 < registro.cantidad(); i++) {
    TEST_ASSERT_EQUAL(registro.arranque(i).n + 1, registro.arranque(i + 1).n);
    TEST_ASSERT_TRUE(registro.arranque(i).cerrado);
    // El arranque k se cerró en el arranque k + 1 con k * 3600.
    TEST_ASSERT_EQUAL(registro.arranque(i).n * 3600, registro.arranque(i).duracion_s);
  }
  TEST_ASSERT_FALSE(registro.arranque(15).cerrado);

  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_registro(registro)) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL(20, d["arranques"].as<int>());
  TEST_ASSERT_EQUAL(16, d["reinicios"].size());
  TEST_ASSERT_EQUAL(5, d["reinicios"][0]["n"].as<int>());
  TEST_ASSERT_TRUE(d["reinicios"][15]["duracion_s"].isNull());
}

void test_el_texto_vuelve_a_dar_el_mismo_registro() {
  arrancar_varias(18);
  registro.arrancar(motivo_reinicio::REINICIO_PEDIDO, true, 42);
  std::string texto = registro.serializar();
  RegistroArranques cargado;
  TEST_ASSERT_TRUE(cargado.cargar(texto.c_str()));
  TEST_ASSERT_EQUAL(registro.arranques(), cargado.arranques());
  TEST_ASSERT_EQUAL(registro.cantidad(), cargado.cantidad());
  for (size_t i = 0; i < registro.cantidad(); i++) {
    TEST_ASSERT_EQUAL(registro.arranque(i).n, cargado.arranque(i).n);
    TEST_ASSERT_EQUAL_STRING(registro.arranque(i).motivo.c_str(), cargado.arranque(i).motivo.c_str());
    TEST_ASSERT_EQUAL(registro.arranque(i).cerrado, cargado.arranque(i).cerrado);
    TEST_ASSERT_EQUAL(registro.arranque(i).duracion_s, cargado.arranque(i).duracion_s);
  }
  TEST_ASSERT_EQUAL_STRING(texto.c_str(), cargado.serializar().c_str());
  // Y sigue contando donde lo dejó.
  cargado.arrancar(motivo_reinicio::ENCENDIDO, true, 3600);
  TEST_ASSERT_EQUAL(20, cargado.arranques());
  TEST_ASSERT_EQUAL(3600, cargado.arranque(15 - 1).duracion_s);
}

void test_texto_corrupto_empieza_vacio() {
  const char* const corruptos[] = {
      "",
      "basura",
      "2;1;1,encendido,-",           // otra versión del formato
      "1;",                          // sin contador
      "1;x",                         // contador que no es un número
      "1;99999999999",               // no cabe en 32 bits
      "1;1",                         // contador sin arranques
      "1;0;1,encendido,-",           // arranque por encima del contador
      "1;2;1,encendido,-",           // el último no es el del contador
      "1;2;2,encendido,5;2,otro,-",  // números que no suben
      "1;1;0,encendido,-",           // el cero no es un arranque
      "1;1;1,Encendido,-",           // motivo con mayúsculas
      "1;1;1,,-",                    // motivo vacío
      "1;1;1,un_motivo_demasiado_largo_para_ser,-",
      "1;1;1,encendido,",            // duración vacía
      "1;1;1,encendido,12a",         // duración que no es un número
      "1;1;1,encendido",             // le falta un campo
      "1;1;1,encendido,-;",          // termina en separador
      "1;2;1,encendido,-,4;2,otro,-",
  };
  for (const char* texto : corruptos) {
    RegistroArranques cargado;
    cargado.arrancar(motivo_reinicio::ENCENDIDO, false, 0);  // lo que hubiera se borra
    TEST_ASSERT_FALSE_MESSAGE(cargado.cargar(texto), texto);
    TEST_ASSERT_EQUAL_MESSAGE(0, cargado.arranques(), texto);
    TEST_ASSERT_EQUAL_MESSAGE(0, cargado.cantidad(), texto);
    // Y el siguiente arranque empieza de uno.
    cargado.arrancar(motivo_reinicio::ENCENDIDO, true, 3600);
    TEST_ASSERT_EQUAL_MESSAGE(1, cargado.arranques(), texto);
    TEST_ASSERT_FALSE_MESSAGE(cargado.arranque(0).cerrado, texto);
  }
  RegistroArranques nulo;
  TEST_ASSERT_FALSE(nulo.cargar(nullptr));
  TEST_ASSERT_EQUAL(0, nulo.arranques());
}

void test_mas_de_16_en_el_texto_no_vale() {
  std::string texto = "1;17";
  for (int n = 1; n <= 17; n++) texto += ";" + std::to_string(n) + ",encendido,10";
  RegistroArranques cargado;
  TEST_ASSERT_FALSE(cargado.cargar(texto.c_str()));
  TEST_ASSERT_EQUAL(0, cargado.cantidad());
}

void test_texto_valido_con_huecos_en_los_numeros() {
  // Tras olvidar los más viejos, el primero guardado no es el 1.
  RegistroArranques cargado;
  TEST_ASSERT_TRUE(cargado.cargar("1;40;30,encendido,3600;40,panico,-"));
  TEST_ASSERT_EQUAL(40, cargado.arranques());
  TEST_ASSERT_EQUAL(2, cargado.cantidad());
  TEST_ASSERT_EQUAL(30, cargado.arranque(0).n);
  TEST_ASSERT_EQUAL_STRING("panico", cargado.arranque(1).motivo.c_str());
}

void test_un_motivo_que_no_vale_se_guarda_como_otro() {
  registro.arrancar("No Vale", false, 0);
  registro.arrancar(nullptr, false, 0);
  TEST_ASSERT_EQUAL_STRING("otro", registro.arranque(0).motivo.c_str());
  TEST_ASSERT_EQUAL_STRING("otro", registro.arranque(1).motivo.c_str());
  RegistroArranques cargado;
  TEST_ASSERT_TRUE(cargado.cargar(registro.serializar().c_str()));
}

void test_el_contador_no_da_la_vuelta() {
  RegistroArranques cargado;
  TEST_ASSERT_TRUE(cargado.cargar("1;4294967295;4294967295,encendido,-"));
  cargado.arrancar(motivo_reinicio::PANICO, true, 60);
  TEST_ASSERT_EQUAL_UINT32(4294967295u, cargado.arranques());
  TEST_ASSERT_EQUAL(1, cargado.cantidad());
  TEST_ASSERT_EQUAL_STRING("panico", cargado.arranque(0).motivo.c_str());
  RegistroArranques otra_vez;
  TEST_ASSERT_TRUE(otra_vez.cargar(cargado.serializar().c_str()));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_vacio);
  RUN_TEST(test_primer_arranque_queda_abierto);
  RUN_TEST(test_cierra_el_anterior_con_la_duracion_guardada);
  RUN_TEST(test_un_arranque_de_menos_de_una_hora_dura_cero);
  RUN_TEST(test_sin_uptime_guardado_el_anterior_queda_sin_duracion);
  RUN_TEST(test_el_cerrado_no_se_vuelve_a_cerrar);
  RUN_TEST(test_conserva_los_ultimos_16);
  RUN_TEST(test_el_texto_vuelve_a_dar_el_mismo_registro);
  RUN_TEST(test_texto_corrupto_empieza_vacio);
  RUN_TEST(test_mas_de_16_en_el_texto_no_vale);
  RUN_TEST(test_texto_valido_con_huecos_en_los_numeros);
  RUN_TEST(test_un_motivo_que_no_vale_se_guarda_como_otro);
  RUN_TEST(test_el_contador_no_da_la_vuelta);
  return UNITY_END();
}
