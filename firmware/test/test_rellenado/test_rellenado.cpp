// Bomba de rellenado del depósito: lo único que puede inundar. Llena con el flotador «sin agua»,
// para con 2 s seguidos de agua, al agotar su máximo o al perder el permiso, espera entre
// llenados y se BLOQUEA (y lo deja guardado para el siguiente arranque) si agota el tiempo sin
// que el flotador diga agua, si se reinicia a medio llenado o si pasa del límite diario. El
// flotador roto se lee «sin agua»: el lado peligroso. Aquí con el lazo y el filtro del flotador
// de verdad (deposito.h).
#include <unity.h>

#include <cstring>
#include <string>

#include "api.h"
#include "control.h"
#include "deposito.h"
#include "rellenado.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
NivelDeposito deposito;
EntradasControl entradas;
bool flotador = true;  // con el ajuste `deposito_sensor`

constexpr int BOMBA = 0;
const Actuador ACT_BOMBA = actuador_de_indice(SALIDAS_FIJAS + BOMBA);

void configurar(LazoControl& l) {
  ConfigExtraLazo extras[1];
  extras[0].id = "bomba";
  extras[0].funcion = Funcion::Rellenado;
  l.configurar_extras(extras, 1);
}

// Un ciclo con el flotador cerrado (`agua`) o abierto.
const SalidasControl& paso(uint32_t t, bool agua) {
  deposito.actualizar(flotador, agua, t);
  entradas.ahora_s = t;
  entradas.deposito_sensor = deposito.instalado();
  entradas.sin_agua = deposito.sin_agua();
  entradas.agua_confirmada = deposito.agua_confirmada();
  return lazo->actualizar(entradas, consignas);
}

// De `desde` a `hasta`, ambos incluidos, con el flotador igual.
const SalidasControl& pasos(uint32_t desde, uint32_t hasta, bool agua) {
  for (uint32_t t = desde; t < hasta; t++) paso(t, agua);
  return paso(hasta, agua);
}

const EstadoActuador& bomba(const SalidasControl& s) { return s.extras[BOMBA].estado; }

void espera(const EstadoActuador& actuador, bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL(encendido, actuador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo, actuador.motivo);
}

// Un llenado entero: vacío hasta `t`, el agua llega a los `llega_s` y se queda.
uint32_t llenado(uint32_t t, uint32_t llega_s) {
  espera(bomba(paso(t, false)), true, motivo::RELLENANDO);
  pasos(t + 1, t + llega_s - 1, false);
  paso(t + llega_s, true);
  paso(t + llega_s + 1, true);
  espera(bomba(paso(t + llega_s + 2, true)), false, motivo::REPOSO);
  return t + llega_s + 2;
}

Instantanea foto_de(const LazoControl& l, uint32_t ahora) {
  Instantanea foto;
  foto.uptime_s = ahora;
  volcar_actuadores(l.salidas(), foto);
  foto.deposito_instalado = deposito.instalado();
  foto.deposito_sin_agua = deposito.sin_agua();
  foto.hay_rellenado = true;
  foto.rellenado = l.rellenado();
  foto.rellenado_pausa_s = 1800;
  return foto;
}

// Para la API.
Entorno entorno;
PruebaSalidas prueba;
int rearmes = 0;
bool rearme_ok = true;
bool hay_bomba = true;

Respuesta post(const char* ruta, const std::string& cuerpo, const char* autorizacion) {
  Peticion p;
  p.metodo = "POST";
  p.ruta = ruta;
  if (!cuerpo.empty()) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = "application/json";
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  delete lazo;
  lazo = new LazoControl();
  configurar(*lazo);
  deposito = NivelDeposito();
  flotador = true;
  // De fábrica: 30 s como mucho, 1800 s entre llenados, 4 al día.
  entradas = EntradasControl();
  prueba = PruebaSalidas();
  rearmes = 0;
  rearme_ok = true;
  hay_bomba = true;
  entorno = Entorno();
  entorno.clave_actualizacion = "clave-de-la-caja";
  entorno.prueba = &prueba;
  entorno.reloj_ms = []() { return static_cast<uint64_t>(entradas.ahora_s) * 1000; };
  entorno.instantanea = []() {
    Instantanea foto = foto_de(*lazo, entradas.ahora_s);
    foto.hay_rellenado = hay_bomba;
    return foto;
  };
  entorno.rearmar_rellenado = []() {
    rearmes++;
    if (!rearme_ok) return false;
    lazo->rearmar_rellenado();
    return true;
  };
}

void tearDown() {}

void test_llena_y_para_con_dos_segundos_de_agua() {
  const SalidasControl& s = paso(0, false);
  espera(bomba(s), true, motivo::RELLENANDO);
  TEST_ASSERT_EQUAL(RELLENADO_GUARDADO_LLENANDO, lazo->rellenado().guardado());
  pasos(1, 9, false);
  espera(bomba(paso(10, true)), true, motivo::RELLENANDO);
  espera(bomba(paso(11, true)), true, motivo::RELLENANDO);
  // A los 2 s seguidos con agua para, aunque el filtro largo aún diga «sin agua».
  const SalidasControl& lleno = paso(12, true);
  espera(bomba(lleno), false, motivo::REPOSO);
  TEST_ASSERT_TRUE(deposito.sin_agua());
  TEST_ASSERT_EQUAL(0, lazo->rellenado().guardado());
  TEST_ASSERT_EQUAL(1, lazo->rellenado().llenados_24h(12));
  // Con el filtro largo ya con agua, en consigna.
  espera(bomba(pasos(13, 60, true)), false, motivo::EN_CONSIGNA);
}

void test_el_vaiven_del_agua_no_la_para_a_medias() {
  paso(0, false);
  // El chorro salpica el flotador: contactos de 1 s no la paran.
  for (uint32_t t = 1; t <= 20; t++) {
    espera(bomba(paso(t, t % 2 == 0)), true, motivo::RELLENANDO);
  }
  paso(21, true);
  paso(22, true);
  espera(bomba(paso(23, true)), false, motivo::REPOSO);
  TEST_ASSERT_FALSE(lazo->rellenado().bloqueada());
}

void test_flotador_roto_un_solo_llenado_y_bloqueada() {
  // Cable cortado: el flotador dice «sin agua» para siempre.
  espera(bomba(paso(0, false)), true, motivo::RELLENANDO);
  espera(bomba(pasos(1, 29, false)), true, motivo::RELLENANDO);
  const SalidasControl& agotada = paso(30, false);
  espera(bomba(agotada), false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->rellenado().bloqueada());
  TEST_ASSERT_TRUE(lazo->rellenado().causa() == CausaBloqueo::SinNivel);
  TEST_ASSERT_EQUAL(static_cast<uint8_t>(CausaBloqueo::SinNivel), lazo->rellenado().guardado());
  // Y así se queda: ni tras la pausa, ni al día siguiente.
  for (uint32_t t = 31; t < 3 * 86400; t += 7) {
    TEST_ASSERT_FALSE(bomba(paso(t, false)).encendido);
  }
  // En /api/estado: el fallo y el grupo `rellenado`.
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto_de(*lazo, 40)));
  bool visto = false;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    if (std::strcmp(fallo["sensor"] | "", "rellenado") == 0) {
      visto = true;
      TEST_ASSERT_EQUAL_STRING("sin_efecto", fallo["codigo"].as<const char*>());
      TEST_ASSERT_EQUAL(30, fallo["desde_s"].as<int>());
    }
  }
  TEST_ASSERT_TRUE(visto);
  TEST_ASSERT_EQUAL_STRING("bloqueada", d["rellenado"]["estado"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_nivel", d["rellenado"]["causa"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("rellenado", d["actuadores"]["bomba"]["funcion"].as<const char*>());
}

void test_deposito_grande_vacio_se_bloquea_aunque_el_agua_llegue_despues() {
  // El depósito es más grande de lo que llena `max_s`: el agua llega a los 40 s.
  pasos(0, 29, false);
  espera(bomba(paso(30, false)), false, motivo::SIN_EFECTO);
  espera(bomba(pasos(31, 100, true)), false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->rellenado().bloqueada());
  // Con más `max_s` no se habría bloqueado: lo ajusta la persona, y la rearma.
  lazo->rearmar_rellenado();
  TEST_ASSERT_EQUAL(0, lazo->rellenado().guardado());
  espera(bomba(paso(101, true)), false, motivo::EN_CONSIGNA);
}

void test_reinicio_a_medio_llenado_queda_bloqueada() {
  pasos(0, 10, false);
  uint8_t guardado = lazo->rellenado().guardado();
  TEST_ASSERT_EQUAL(RELLENADO_GUARDADO_LLENANDO, guardado);
  // La placa se reinicia (una caída de tensión al arrancar la bomba, el perro guardián…).
  LazoControl nuevo;
  configurar(nuevo);
  nuevo.restaurar_rellenado(guardado);
  delete lazo;
  lazo = new LazoControl(nuevo);
  deposito = NivelDeposito();
  espera(bomba(paso(0, false)), false, motivo::SIN_EFECTO);
  espera(bomba(pasos(1, 4000, false)), false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->rellenado().causa() == CausaBloqueo::Reinicio);
  TEST_ASSERT_EQUAL(static_cast<uint8_t>(CausaBloqueo::Reinicio), lazo->rellenado().guardado());
}

void test_reinicio_estando_bloqueada_sigue_bloqueada() {
  const uint8_t valores[] = {1, 2, 3, 0x7F, 0xFF};
  for (uint8_t valor : valores) {
    LazoControl l;
    configurar(l);
    l.restaurar_rellenado(valor);
    TEST_ASSERT_TRUE(l.rellenado().bloqueada());
    deposito = NivelDeposito();
    deposito.actualizar(true, false, 0);
    entradas.ahora_s = 0;
    entradas.deposito_sensor = true;
    entradas.sin_agua = true;
    TEST_ASSERT_FALSE(bomba(l.actualizar(entradas, consignas)).encendido);
    l.rearmar_rellenado();
    TEST_ASSERT_EQUAL(0, l.rellenado().guardado());
  }
  // Sin nada guardado, libre.
  BombaRellenado libre;
  libre.restaurar(0);
  TEST_ASSERT_FALSE(libre.bloqueada());
}

void test_espera_entre_llenados_y_limite_diario() {
  entradas.funciones.rellenado.pausa_s = 600;
  entradas.funciones.rellenado.rellenados_dia_max = 2;
  uint32_t t = llenado(0, 10);
  // El agua vuelve a bajar enseguida (una fuga): espera la pausa entre llenados.
  espera(bomba(pasos(t + 1, t + 40, false)), false, motivo::REPOSO);
  // La pausa cuenta desde el final del llenado (t = 12).
  espera(bomba(pasos(t + 41, 611, false)), false, motivo::REPOSO);
  t = llenado(612, 10);
  // El tercero en 24 h la bloquea.
  pasos(t + 1, t + 600, false);
  const SalidasControl& tope = paso(t + 601, false);
  espera(bomba(tope), false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->rellenado().causa() == CausaBloqueo::LimiteDiario);
  TEST_ASSERT_EQUAL(static_cast<uint8_t>(CausaBloqueo::LimiteDiario), lazo->rellenado().guardado());
  // Pasadas las 24 h sigue bloqueada: solo la rearma una persona.
  TEST_ASSERT_FALSE(bomba(pasos(t + 602, t + 602 + 86400, false)).encendido);
}

void test_sin_flotador_nunca_enciende_y_va_en_fallos() {
  flotador = false;
  for (uint32_t t = 0; t < 100; t++) {
    espera(bomba(paso(t, false)), false, motivo::FALLO_SENSOR);
  }
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto_de(*lazo, 100)));
  // Los del SHT45 y el SCD40 (sin lecturas en esta prueba) aparte, uno de la bomba.
  int de_la_bomba = 0;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    if (std::strcmp(fallo["sensor"] | "", "rellenado") != 0) continue;
    de_la_bomba++;
    TEST_ASSERT_EQUAL_STRING("sin_flotador", fallo["codigo"].as<const char*>());
  }
  TEST_ASSERT_EQUAL(1, de_la_bomba);
}

void test_quitar_el_flotador_a_medio_llenado_la_para() {
  pasos(0, 5, false);
  flotador = false;
  espera(bomba(paso(6, false)), false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, lazo->rellenado().guardado());
}

void test_pausa_y_fuera_de_servicio_la_apagan() {
  pasos(0, 5, false);
  entradas.en_pausa = true;
  espera(bomba(paso(6, false)), false, motivo::PAUSA);
  TEST_ASSERT_EQUAL(0, lazo->rellenado().guardado());
  entradas.en_pausa = false;
  // El llenado cortado cuenta: espera la pausa entre llenados.
  espera(bomba(paso(7, false)), false, motivo::REPOSO);
  espera(bomba(pasos(8, 1805, false)), false, motivo::REPOSO);
  espera(bomba(paso(1806, false)), true, motivo::RELLENANDO);
  entradas.fuera_de_servicio = true;
  espera(bomba(paso(1807, false)), false, motivo::FUERA_DE_SERVICIO);
}

void test_la_prueba_cuenta_para_su_maximo() {
  // 5 s de prueba con el depósito lleno, y en cuanto acaba el depósito se vacía: el llenado
  // tiene solo lo que queda de `max_s`, y agotarlo la bloquea igual.
  entradas.prueba = ACT_BOMBA;
  entradas.prueba_encendida = true;
  espera(bomba(paso(0, true)), true, motivo::PRUEBA);
  pasos(1, 4, true);
  entradas.prueba = Actuador::Ninguno;
  entradas.prueba_encendida = false;
  espera(bomba(paso(5, true)), false, motivo::EN_CONSIGNA);
  // El flotador se abre: 5 s hasta que el filtro dice «sin agua».
  pasos(6, 10, false);
  espera(bomba(paso(11, false)), true, motivo::RELLENANDO);
  espera(bomba(pasos(12, 35, false)), true, motivo::RELLENANDO);
  const SalidasControl& tope = paso(36, false);
  espera(bomba(tope), false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->rellenado().causa() == CausaBloqueo::SinNivel);
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Rellenado, 5, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Rellenado, 6, 1));
}

void test_la_prueba_no_se_admite_bloqueada() {
  pasos(0, 30, false);
  TEST_ASSERT_TRUE(lazo->rellenado().bloqueada());
  Respuesta r = post("/api/prueba", "{\"actuador\":\"bomba\",\"duracion_s\":5}",
                     "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(409, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"rellenado_bloqueado\""));
  TEST_ASSERT_FALSE(prueba.activa(entradas.ahora_s * 1000ULL));
  // Rearmada (y pasada la espera de su guarda), sí.
  lazo->rearmar_rellenado();
  pasos(31, 31 + 1800, true);
  r = post("/api/prueba", "{\"actuador\":\"bomba\",\"duracion_s\":5}", "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
}

void test_rearmar_por_la_api() {
  pasos(0, 30, false);
  TEST_ASSERT_TRUE(lazo->rellenado().bloqueada());
  // Pide el token de escrituras.
  entorno.token = "token-de-la-caja";
  TEST_ASSERT_EQUAL(401, post("/api/rellenado/rearmar", "", nullptr).codigo);
  TEST_ASSERT_EQUAL(0, rearmes);
  TEST_ASSERT_TRUE(es_escritura("POST", "/api/rellenado/rearmar"));
  // Si no se puede guardar, sigue bloqueada.
  rearme_ok = false;
  TEST_ASSERT_EQUAL(500, post("/api/rellenado/rearmar", "", "Bearer token-de-la-caja").codigo);
  TEST_ASSERT_TRUE(lazo->rellenado().bloqueada());
  rearme_ok = true;
  TEST_ASSERT_EQUAL(422,
                    post("/api/rellenado/rearmar", "{\"ya\":true}", "Bearer token-de-la-caja").codigo);
  Respuesta r = post("/api/rellenado/rearmar", "{}", "Bearer token-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_FALSE(lazo->rellenado().bloqueada());
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"estado\":\"reposo\""));
  // Rearmar una que no está bloqueada no hace nada.
  TEST_ASSERT_EQUAL(200, post("/api/rellenado/rearmar", "", "Bearer token-de-la-caja").codigo);
  TEST_ASSERT_EQUAL(2, rearmes);
  // Sin bomba montada, 409.
  hay_bomba = false;
  r = post("/api/rellenado/rearmar", "", "Bearer token-de-la-caja");
  TEST_ASSERT_EQUAL(409, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"sin_rellenado\""));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_llena_y_para_con_dos_segundos_de_agua);
  RUN_TEST(test_el_vaiven_del_agua_no_la_para_a_medias);
  RUN_TEST(test_flotador_roto_un_solo_llenado_y_bloqueada);
  RUN_TEST(test_deposito_grande_vacio_se_bloquea_aunque_el_agua_llegue_despues);
  RUN_TEST(test_reinicio_a_medio_llenado_queda_bloqueada);
  RUN_TEST(test_reinicio_estando_bloqueada_sigue_bloqueada);
  RUN_TEST(test_espera_entre_llenados_y_limite_diario);
  RUN_TEST(test_sin_flotador_nunca_enciende_y_va_en_fallos);
  RUN_TEST(test_quitar_el_flotador_a_medio_llenado_la_para);
  RUN_TEST(test_pausa_y_fuera_de_servicio_la_apagan);
  RUN_TEST(test_la_prueba_cuenta_para_su_maximo);
  RUN_TEST(test_la_prueba_no_se_admite_bloqueada);
  RUN_TEST(test_rearmar_por_la_api);
  return UNITY_END();
}
