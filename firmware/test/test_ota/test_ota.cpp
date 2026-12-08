// Actualización por WiFi (`POST /api/ota`): contraseña, cabeceras y la máquina de
// estados de la subida, con un escritor de mentira en vez de la flash.
#include <unity.h>

#include <ArduinoJson.h>

#include <string>
#include <vector>

#include "ota.h"

using namespace setops;

namespace {

const char* const CLAVE = "clave-de-pruebas";
const char* const MD5 = "0123456789abcdef0123456789ABCDEF";

class EscritorFalso : public EscritorOta {
 public:
  size_t capacidad() const override { return capacidad_; }
  bool pendiente_de_confirmar() const override { return pendiente_; }
  bool iniciar(size_t tamano, const std::string& md5, std::string& error) override {
    inicios++;
    tamano_pedido = tamano;
    md5_pedido = md5;
    if (!iniciar_ok) error = "sin espacio";
    abierto = iniciar_ok;
    return iniciar_ok;
  }
  bool escribir(const uint8_t* datos, size_t cuantos, std::string& error) override {
    if (!escribir_ok) {
      error = "fallo de flash";
      return false;
    }
    escrito.insert(escrito.end(), datos, datos + cuantos);
    return true;
  }
  bool terminar(std::string& error) override {
    terminados++;
    if (!terminar_ok) {
      error = "MD5 Check Failed";
      return false;
    }
    abierto = false;
    marcado_para_arrancar = true;
    return true;
  }
  void abortar() override {
    abortos++;
    abierto = false;
  }

  size_t capacidad_ = 1000;
  bool pendiente_ = false;
  bool iniciar_ok = true;
  bool escribir_ok = true;
  bool terminar_ok = true;
  bool abierto = false;
  bool marcado_para_arrancar = false;
  int inicios = 0;
  int terminados = 0;
  int abortos = 0;
  size_t tamano_pedido = 0;
  std::string md5_pedido;
  std::vector<uint8_t> escrito;
};

EscritorFalso* escritor = nullptr;
int apagados = 0;
int alimentados = 0;

ActualizacionOta nueva(const char* clave = CLAVE) {
  return ActualizacionOta(
      *escritor, clave, []() { apagados++; }, []() { alimentados++; });
}

CabecerasOta cabeceras(long long longitud = 10) {
  CabecerasOta c;
  c.metodo = "POST";
  c.tiene_autorizacion = true;
  c.autorizacion = std::string("Bearer ") + CLAVE;
  c.tipo_contenido = "application/octet-stream";
  c.longitud = longitud;
  c.md5 = MD5;
  return c;
}

std::vector<uint8_t> firmware(size_t cuantos) {
  std::vector<uint8_t> datos(cuantos, 0x55);
  if (cuantos > 0) datos[0] = OTA_BYTE_MAGICO;
  return datos;
}

std::string codigo_error(const Respuesta& r) {
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  return d["error"]["codigo"] | "";
}

// Rechazo antes de escribir: ni se apagan los actuadores ni se toca la flash.
void espera_rechazo(ActualizacionOta& ota, const CabecerasOta& c, int http, const char* codigo) {
  TEST_ASSERT_FALSE(ota.empezar(c, 0));
  TEST_ASSERT_EQUAL(http, ota.respuesta().codigo);
  TEST_ASSERT_EQUAL_STRING(codigo, codigo_error(ota.respuesta()).c_str());
  TEST_ASSERT_FALSE(ota.en_curso());
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_EQUAL(0, escritor->inicios);
  TEST_ASSERT_EQUAL(0, apagados);
  TEST_ASSERT_EQUAL(0, escritor->escrito.size());
}

}  // namespace

void setUp() {
  delete escritor;
  escritor = new EscritorFalso();
  apagados = 0;
  alimentados = 0;
}

void tearDown() {}

void test_clave_valida() {
  TEST_ASSERT_TRUE(clave_ota_valida("12345678"));
  TEST_ASSERT_TRUE(clave_ota_valida(std::string(64, 'a')));
  TEST_ASSERT_TRUE(clave_ota_valida("Con~Simbolos!#$%&/()=?"));
  TEST_ASSERT_FALSE(clave_ota_valida(""));
  TEST_ASSERT_FALSE(clave_ota_valida("1234567"));
  TEST_ASSERT_FALSE(clave_ota_valida(std::string(65, 'a')));
  TEST_ASSERT_FALSE(clave_ota_valida("con espacio dentro"));
  TEST_ASSERT_FALSE(clave_ota_valida("contrase\xC3\xB1" "a"));
  TEST_ASSERT_FALSE(clave_ota_valida("salto\nde-linea"));
}

void test_comparacion_en_tiempo_constante() {
  TEST_ASSERT_TRUE(iguales_tiempo_constante("secreto-1", "secreto-1"));
  TEST_ASSERT_FALSE(iguales_tiempo_constante("secreto-1", "secreto-2"));
  TEST_ASSERT_FALSE(iguales_tiempo_constante("secreto-1", "Xecreto-1"));
  TEST_ASSERT_FALSE(iguales_tiempo_constante("secreto-1", "secreto-"));
  TEST_ASSERT_FALSE(iguales_tiempo_constante("secreto-1", "secreto-1 "));
  // Un prefijo repetido no vale aunque la comparación dé la vuelta a la clave.
  TEST_ASSERT_FALSE(iguales_tiempo_constante("abc", "abcabc"));
  TEST_ASSERT_FALSE(iguales_tiempo_constante("secreto-1", ""));
  TEST_ASSERT_FALSE(iguales_tiempo_constante("", "algo"));
  TEST_ASSERT_TRUE(iguales_tiempo_constante("", ""));
}

void test_token_bearer() {
  std::string token;
  TEST_ASSERT_TRUE(token_bearer("Bearer abc123", token));
  TEST_ASSERT_EQUAL_STRING("abc123", token.c_str());
  TEST_ASSERT_TRUE(token_bearer("bearer   abc123  ", token));
  TEST_ASSERT_EQUAL_STRING("abc123", token.c_str());
  TEST_ASSERT_FALSE(token_bearer("", token));
  TEST_ASSERT_FALSE(token_bearer("Bearer", token));
  TEST_ASSERT_FALSE(token_bearer("Bearer ", token));
  TEST_ASSERT_FALSE(token_bearer("Bearerabc123", token));
  TEST_ASSERT_FALSE(token_bearer("Basic YTpi", token));
  TEST_ASSERT_FALSE(token_bearer("abc123", token));
}

void test_md5_valido() {
  TEST_ASSERT_TRUE(md5_valido("d41d8cd98f00b204e9800998ecf8427e"));
  TEST_ASSERT_TRUE(md5_valido("D41D8CD98F00B204E9800998ECF8427E"));
  TEST_ASSERT_FALSE(md5_valido(""));
  TEST_ASSERT_FALSE(md5_valido("d41d8cd98f00b204e9800998ecf8427"));
  TEST_ASSERT_FALSE(md5_valido("d41d8cd98f00b204e9800998ecf8427e0"));
  TEST_ASSERT_FALSE(md5_valido("g41d8cd98f00b204e9800998ecf8427e"));
}

void test_sin_clave_responde_403_y_no_escribe() {
  ActualizacionOta ota = nueva("");
  TEST_ASSERT_FALSE(ota.habilitado());
  espera_rechazo(ota, cabeceras(), 403, "ota_desactivado");
  // Tampoco con una cabecera vacía que «coincida» con la clave vacía.
  CabecerasOta c = cabeceras();
  c.autorizacion = "Bearer ";
  espera_rechazo(ota, c, 403, "ota_desactivado");
  c.tiene_autorizacion = false;
  c.autorizacion = "";
  espera_rechazo(ota, c, 403, "ota_desactivado");
}

void test_clave_incorrecta_o_ausente_responde_401() {
  ActualizacionOta ota = nueva();
  TEST_ASSERT_TRUE(ota.habilitado());

  CabecerasOta c = cabeceras();
  c.autorizacion = "Bearer otra-clave-distinta";
  espera_rechazo(ota, c, 401, "no_autorizado");
  TEST_ASSERT_EQUAL_STRING("Bearer", ota.respuesta().autenticar.c_str());

  c.autorizacion = std::string("Bearer ") + CLAVE + "x";
  espera_rechazo(ota, c, 401, "no_autorizado");

  c.autorizacion = std::string("Basic ") + CLAVE;
  espera_rechazo(ota, c, 401, "no_autorizado");

  c.autorizacion = CLAVE;
  espera_rechazo(ota, c, 401, "no_autorizado");

  c.tiene_autorizacion = false;
  c.autorizacion = "";
  espera_rechazo(ota, c, 401, "no_autorizado");
}

void test_la_respuesta_no_lleva_la_clave() {
  ActualizacionOta ota = nueva();
  CabecerasOta c = cabeceras();
  c.autorizacion = "Bearer otra-clave-distinta";
  ota.empezar(c, 0);
  TEST_ASSERT_TRUE(ota.respuesta().cuerpo.find(CLAVE) == std::string::npos);
}

void test_solo_post() {
  ActualizacionOta ota = nueva();
  CabecerasOta c = cabeceras();
  c.metodo = "GET";
  espera_rechazo(ota, c, 405, "metodo_no_permitido");
  TEST_ASSERT_EQUAL_STRING("POST", ota.respuesta().allow.c_str());
  c.metodo = "PUT";
  espera_rechazo(ota, c, 405, "metodo_no_permitido");
}

void test_cabeceras_invalidas() {
  ActualizacionOta ota = nueva();

  CabecerasOta c = cabeceras();
  c.tipo_contenido = "multipart/form-data; boundary=x";
  espera_rechazo(ota, c, 415, "tipo_no_soportado");
  c.tipo_contenido = "";
  espera_rechazo(ota, c, 415, "tipo_no_soportado");

  c = cabeceras(-1);
  espera_rechazo(ota, c, 400, "cabecera_invalida");
  c = cabeceras(0);
  espera_rechazo(ota, c, 400, "cabecera_invalida");

  c = cabeceras();
  c.md5 = "";
  espera_rechazo(ota, c, 400, "cabecera_invalida");
  c.md5 = "no-es-un-md5";
  espera_rechazo(ota, c, 400, "cabecera_invalida");

  c = cabeceras(1001);  // la partición de mentira tiene 1000 bytes
  espera_rechazo(ota, c, 413, "cuerpo_demasiado_grande");

  escritor->capacidad_ = 0;
  espera_rechazo(ota, cabeceras(), 500, "error_interno");
}

void test_firmware_a_prueba_no_admite_otro() {
  escritor->pendiente_ = true;
  ActualizacionOta ota = nueva();
  espera_rechazo(ota, cabeceras(), 503, "ocupado");
}

void test_subida_completa() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);
  CabecerasOta c = cabeceras(1000);
  c.tipo_contenido = "Application/Octet-Stream; x=1";

  TEST_ASSERT_TRUE(ota.empezar(c, 5000));
  // Los actuadores se apagan antes de escribir el primer byte.
  TEST_ASSERT_EQUAL(1, apagados);
  TEST_ASSERT_TRUE(ota.en_curso());
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Recibiendo, ota.fase());
  TEST_ASSERT_EQUAL(1000, escritor->tamano_pedido);
  TEST_ASSERT_EQUAL_STRING("0123456789abcdef0123456789abcdef", escritor->md5_pedido.c_str());
  TEST_ASSERT_EQUAL(0, escritor->escrito.size());

  int antes = alimentados;
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 400, 6000));
  TEST_ASSERT_TRUE(ota.recibir(datos.data() + 400, 600, 7000));
  // El perro guardián se alimenta con cada trozo.
  TEST_ASSERT_EQUAL(antes + 2, alimentados);
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());

  ota.terminar();
  TEST_ASSERT_EQUAL(200, ota.respuesta().codigo);
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Completa, ota.fase());
  TEST_ASSERT_TRUE(ota.reinicio_pendiente());
  TEST_ASSERT_FALSE(ota.en_curso());
  TEST_ASSERT_TRUE(escritor->marcado_para_arrancar);
  TEST_ASSERT_EQUAL(0, escritor->abortos);
  TEST_ASSERT_TRUE(escritor->escrito == datos);
  // `reinicio_s` es el mismo plazo con el que servidor.cpp programa el reinicio.
  TEST_ASSERT_EQUAL_UINT32(2000, OTA_REINICIO_MS);
  TEST_ASSERT_EQUAL_STRING(
      "{\"ok\":true,\"bytes\":1000,\"md5\":\"0123456789abcdef0123456789abcdef\","
      "\"reinicio_s\":2}",
      ota.respuesta().cuerpo.c_str());

  // Mientras espera el reinicio no acepta otra subida.
  TEST_ASSERT_FALSE(ota.empezar(cabeceras(1000), 8000));
  TEST_ASSERT_EQUAL(503, ota.respuesta().codigo);
  TEST_ASSERT_TRUE(ota.reinicio_pendiente());
}

void test_subida_cortada_vuelve_a_reposo_y_admite_otra() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);

  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 0));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 300, 100));
  ota.cortar();
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Reposo, ota.fase());
  TEST_ASSERT_FALSE(ota.en_curso());
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_EQUAL(1, escritor->abortos);
  TEST_ASSERT_FALSE(escritor->abierto);
  TEST_ASSERT_FALSE(escritor->marcado_para_arrancar);
  // Lo que llegue después del corte no se escribe.
  TEST_ASSERT_FALSE(ota.recibir(datos.data(), 300, 200));
  TEST_ASSERT_EQUAL(300, escritor->escrito.size());

  // La siguiente subida empieza de cero.
  escritor->escrito.clear();
  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 1000));
  TEST_ASSERT_EQUAL(2, apagados);
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 1000, 1100));
  ota.terminar();
  TEST_ASSERT_EQUAL(200, ota.respuesta().codigo);
  TEST_ASSERT_TRUE(escritor->escrito == datos);
}

void test_empezar_con_una_subida_a_medias_aborta_la_anterior() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);
  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 0));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 300, 100));
  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 200));
  TEST_ASSERT_EQUAL(1, escritor->abortos);
  TEST_ASSERT_EQUAL(0, ota.recibidos());
}

void test_tiempo_maximo_corta_la_subida() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);
  uint32_t inicio = 0xFFFFF000u;  // con millis() a punto de desbordarse

  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), inicio));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 100, inicio + OTA_TIEMPO_MAXIMO_MS));
  TEST_ASSERT_FALSE(ota.recibir(datos.data() + 100, 100, inicio + OTA_TIEMPO_MAXIMO_MS + 1));
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Reposo, ota.fase());
  TEST_ASSERT_EQUAL(1, escritor->abortos);
  TEST_ASSERT_EQUAL(100, escritor->escrito.size());
  TEST_ASSERT_FALSE(escritor->marcado_para_arrancar);
}

void test_archivo_que_no_es_firmware() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos(1000, 0x55);  // sin el byte mágico

  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 0));
  // Se sigue leyendo el cuerpo (sin escribirlo) para poder responder al final.
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 500, 10));
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Descartando, ota.fase());
  TEST_ASSERT_TRUE(ota.en_curso());
  TEST_ASSERT_TRUE(ota.recibir(datos.data() + 500, 500, 20));
  ota.terminar();

  TEST_ASSERT_EQUAL(422, ota.respuesta().codigo);
  TEST_ASSERT_EQUAL_STRING("firmware_invalido", codigo_error(ota.respuesta()).c_str());
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Reposo, ota.fase());
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_EQUAL(0, escritor->escrito.size());
  TEST_ASSERT_EQUAL(0, escritor->terminados);
  TEST_ASSERT_EQUAL(1, escritor->abortos);
}

void test_md5_o_imagen_incorrectos() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);
  escritor->terminar_ok = false;

  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 0));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 1000, 10));
  ota.terminar();

  TEST_ASSERT_EQUAL(422, ota.respuesta().codigo);
  TEST_ASSERT_EQUAL_STRING("firmware_invalido", codigo_error(ota.respuesta()).c_str());
  TEST_ASSERT_TRUE(ota.respuesta().cuerpo.find("MD5 Check Failed") != std::string::npos);
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_FALSE(escritor->marcado_para_arrancar);
  TEST_ASSERT_EQUAL(ActualizacionOta::Fase::Reposo, ota.fase());
}

void test_fallo_al_escribir() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);

  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 0));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 400, 10));
  escritor->escribir_ok = false;
  TEST_ASSERT_TRUE(ota.recibir(datos.data() + 400, 600, 20));
  ota.terminar();

  TEST_ASSERT_EQUAL(500, ota.respuesta().codigo);
  TEST_ASSERT_EQUAL_STRING("error_interno", codigo_error(ota.respuesta()).c_str());
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_EQUAL(0, escritor->terminados);
  TEST_ASSERT_EQUAL(1, escritor->abortos);
}

void test_fallo_al_empezar_a_escribir() {
  escritor->iniciar_ok = false;
  ActualizacionOta ota = nueva();
  TEST_ASSERT_FALSE(ota.empezar(cabeceras(1000), 0));
  TEST_ASSERT_EQUAL(500, ota.respuesta().codigo);
  TEST_ASSERT_FALSE(ota.en_curso());
  TEST_ASSERT_FALSE(escritor->abierto);
}

void test_cuerpo_mas_corto_o_mas_largo_que_lo_declarado() {
  ActualizacionOta ota = nueva();
  std::vector<uint8_t> datos = firmware(1000);

  TEST_ASSERT_TRUE(ota.empezar(cabeceras(1000), 0));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 999, 10));
  ota.terminar();
  TEST_ASSERT_EQUAL(400, ota.respuesta().codigo);
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_EQUAL(0, escritor->terminados);
  TEST_ASSERT_EQUAL(1, escritor->abortos);

  escritor->escrito.clear();
  TEST_ASSERT_TRUE(ota.empezar(cabeceras(500), 0));
  TEST_ASSERT_TRUE(ota.recibir(datos.data(), 400, 10));
  TEST_ASSERT_TRUE(ota.recibir(datos.data() + 400, 400, 20));
  ota.terminar();
  TEST_ASSERT_EQUAL(400, ota.respuesta().codigo);
  TEST_ASSERT_FALSE(ota.reinicio_pendiente());
  TEST_ASSERT_EQUAL(400, escritor->escrito.size());
  TEST_ASSERT_EQUAL(0, escritor->terminados);
}

void test_confirmacion_del_firmware_nuevo() {
  ConfirmacionArranque a_prueba(true);
  TEST_ASSERT_TRUE(a_prueba.pendiente());
  TEST_ASSERT_FALSE(a_prueba.toca_confirmar(0));
  TEST_ASSERT_FALSE(a_prueba.toca_confirmar(OTA_CONFIRMACION_S - 1));
  TEST_ASSERT_TRUE(a_prueba.pendiente());
  TEST_ASSERT_TRUE(a_prueba.toca_confirmar(OTA_CONFIRMACION_S));
  // Solo una vez.
  TEST_ASSERT_FALSE(a_prueba.pendiente());
  TEST_ASSERT_FALSE(a_prueba.toca_confirmar(OTA_CONFIRMACION_S + 1));

  // Un firmware flasheado por USB o ya confirmado no tiene nada que confirmar.
  ConfirmacionArranque normal(false);
  TEST_ASSERT_FALSE(normal.toca_confirmar(OTA_CONFIRMACION_S + 100));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_clave_valida);
  RUN_TEST(test_comparacion_en_tiempo_constante);
  RUN_TEST(test_token_bearer);
  RUN_TEST(test_md5_valido);
  RUN_TEST(test_sin_clave_responde_403_y_no_escribe);
  RUN_TEST(test_clave_incorrecta_o_ausente_responde_401);
  RUN_TEST(test_la_respuesta_no_lleva_la_clave);
  RUN_TEST(test_solo_post);
  RUN_TEST(test_cabeceras_invalidas);
  RUN_TEST(test_firmware_a_prueba_no_admite_otro);
  RUN_TEST(test_subida_completa);
  RUN_TEST(test_subida_cortada_vuelve_a_reposo_y_admite_otra);
  RUN_TEST(test_empezar_con_una_subida_a_medias_aborta_la_anterior);
  RUN_TEST(test_tiempo_maximo_corta_la_subida);
  RUN_TEST(test_archivo_que_no_es_firmware);
  RUN_TEST(test_md5_o_imagen_incorrectos);
  RUN_TEST(test_fallo_al_escribir);
  RUN_TEST(test_fallo_al_empezar_a_escribir);
  RUN_TEST(test_cuerpo_mas_corto_o_mas_largo_que_lo_declarado);
  RUN_TEST(test_confirmacion_del_firmware_nuevo);
  return UNITY_END();
}
