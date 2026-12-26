// Salidas añadidas a la composición: un tercer atomizador, un segundo ventilador y un segundo
// calentador. Cada una comparte con las de siempre la decisión de su función (histéresis,
// ráfagas, CO2 y renovación) pero lleva sus propias salvaguardas: tiempo máximo y pausa,
// `sin_efecto`, prueba de salidas con su máximo, pausa de mantenimiento, fuera de servicio,
// depósito sin agua y apagado por fallo de su sensor. Las de siempre se prueban en
// test_control, que no cambia con las añadidas.
#include <string.h>
#include <unity.h>

#include <ArduinoJson.h>

#include "control.h"
#include "estado.h"
#include "prueba.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

// Posiciones en la composición y en `extras`.
constexpr int ATOMIZADOR_C = 0;
constexpr int VENTILADOR_2 = 1;
constexpr int CALENTADOR_2 = 2;
const Actuador ACT_ATOMIZADOR_C = actuador_de_indice(SALIDAS_FIJAS + ATOMIZADOR_C);
const Actuador ACT_VENTILADOR_2 = actuador_de_indice(SALIDAS_FIJAS + VENTILADOR_2);
const Actuador ACT_CALENTADOR_2 = actuador_de_indice(SALIDAS_FIJAS + CALENTADOR_2);

void configurar(bool ventilador_regulable = false, bool calentador_instalado = true) {
  ConfigExtraLazo extras[3];
  extras[0].id = "atomizador_c";
  extras[0].funcion = Funcion::Humedad;
  extras[1].id = "ventilador_2";
  extras[1].funcion = Funcion::Extraccion;
  extras[1].regulable = ventilador_regulable;
  extras[2].id = "calentador_2";
  extras[2].funcion = Funcion::Calor;
  extras[2].instalada = calentador_instalado;
  lazo->configurar_extras(extras, 3);
}

// La potencia propia del segundo ventilador (`potencias` de /api/funciones).
void poner_potencia(int pct) {
  entradas.funciones.cuantas_potencias = 1;
  strcpy(entradas.funciones.potencias[0].id, "ventilador_2");
  entradas.funciones.potencias[0].pct = pct;
}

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

const SalidasControl& ciclo(uint32_t ahora_s) {
  entradas.ahora_s = ahora_s;
  return lazo->actualizar(entradas, consignas);
}

const SalidasControl& avanzar(uint32_t desde_s, uint32_t hasta_s) {
  for (uint32_t t = desde_s; t < hasta_s; t++) ciclo(t);
  return ciclo(hasta_s);
}

void espera(const EstadoActuador& actuador, bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL(encendido, actuador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo, actuador.motivo);
}

const EstadoActuador& extra(const SalidasControl& s, int i) { return s.extras[i].estado; }

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  delete lazo;
  lazo = new LazoControl();
  configurar();
  entradas = entradas_en_consigna();
}

void tearDown() {}

// --- Configuración ---

void test_sin_configurar_no_hay_salidas_anadidas() {
  LazoControl solo;
  const SalidasControl& s = solo.actualizar(entradas, consignas);
  TEST_ASSERT_EQUAL(0, s.cuantas_extras);
  for (int i = 0; i < MAX_EXTRAS; i++) TEST_ASSERT_FALSE(s.extras[i].estado.encendido);
}

void test_las_anadidas_empiezan_apagadas_con_su_id_y_su_funcion() {
  const SalidasControl& s = lazo->salidas();
  TEST_ASSERT_EQUAL(3, s.cuantas_extras);
  TEST_ASSERT_EQUAL_STRING("atomizador_c", s.extras[ATOMIZADOR_C].id);
  TEST_ASSERT_TRUE(s.extras[VENTILADOR_2].funcion == Funcion::Extraccion);
  TEST_ASSERT_TRUE(s.extras[CALENTADOR_2].funcion == Funcion::Calor);
  for (int i = 0; i < 3; i++) TEST_ASSERT_FALSE(s.extras[i].estado.encendido);
  // Una copia del lazo apunta a sus propios ids.
  LazoControl copia = *lazo;
  const SalidasControl& c = copia.actualizar(entradas, consignas);
  TEST_ASSERT_EQUAL_STRING("ventilador_2", c.extras[VENTILADOR_2].id);
}

// --- Tercer atomizador ---

void test_el_tercer_atomizador_sigue_la_misma_histeresis() {
  entradas.humedad_pct = 85.0;
  espera(extra(ciclo(0), ATOMIZADOR_C), false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 84.9;
  const SalidasControl& baja = ciclo(1);
  espera(extra(baja, ATOMIZADOR_C), true, motivo::BAJO_CONSIGNA);
  espera(baja.atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.humedad_pct = 95.0;
  const SalidasControl& arriba = ciclo(12);
  espera(extra(arriba, ATOMIZADOR_C), false, motivo::EN_CONSIGNA);
  espera(arriba.atomizador_b, false, motivo::EN_CONSIGNA);
}

void test_el_tercer_atomizador_tiene_su_tiempo_maximo_y_su_pausa() {
  entradas.humedad_pct = 60.0;
  espera(extra(ciclo(1000), ATOMIZADOR_C), true, motivo::BAJO_CONSIGNA);
  const SalidasControl& casi = avanzar(1001, 1119);
  TEST_ASSERT_EQUAL(119, extra(casi, ATOMIZADOR_C).encendido_s);
  const SalidasControl& tope = ciclo(1120);
  espera(extra(tope, ATOMIZADOR_C), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, extra(tope, ATOMIZADOR_C).bloqueo_restante_s);
  espera(extra(avanzar(1121, 1419), ATOMIZADOR_C), false, motivo::TIEMPO_MAXIMO);
  espera(extra(ciclo(1420), ATOMIZADOR_C), true, motivo::BAJO_CONSIGNA);
}

void test_cada_atomizador_lleva_su_guarda_y_la_prueba_cuenta_para_el_suyo() {
  // Prueba de 5 s del tercer atomizador con la humedad en consigna: solo se enciende él.
  entradas.prueba = ACT_ATOMIZADOR_C;
  entradas.prueba_encendida = true;
  const SalidasControl& prueba = ciclo(0);
  espera(extra(prueba, ATOMIZADOR_C), true, motivo::PRUEBA);
  espera(prueba.atomizador_a, false, motivo::EN_CONSIGNA);
  avanzar(1, 4);
  entradas.prueba = Actuador::Ninguno;
  entradas.prueba_encendida = false;
  espera(extra(ciclo(5), ATOMIZADOR_C), false, motivo::EN_CONSIGNA);
  // Baja la humedad: nebulizan los tres, pero al tercero le quedan 5 s menos de su máximo.
  entradas.humedad_pct = 60.0;
  avanzar(6, 120);
  const SalidasControl& antes = ciclo(121);
  espera(extra(antes, ATOMIZADOR_C), false, motivo::TIEMPO_MAXIMO);
  espera(antes.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(126).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_tres_ciclos_sin_efecto_bloquean_tambien_el_tercer_atomizador() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 959);
  TEST_ASSERT_FALSE(extra(lazo->salidas(), ATOMIZADOR_C).sin_efecto);
  const SalidasControl& tope = ciclo(960);
  espera(extra(tope, ATOMIZADOR_C), false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(extra(tope, ATOMIZADOR_C).sin_efecto);
  TEST_ASSERT_EQUAL(1800, extra(tope, ATOMIZADOR_C).bloqueo_restante_s);
  for (uint32_t t = 961; t < 2760; t++) TEST_ASSERT_FALSE(extra(ciclo(t), ATOMIZADOR_C).encendido);
  // Y /api/estado lo cuenta en `fallos` con su id.
  Instantanea foto;
  foto.uptime_s = 2759;
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  bool visto = false;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    if (strcmp(fallo["sensor"].as<const char*>(), "atomizador_c") != 0) continue;
    visto = true;
    TEST_ASSERT_EQUAL_STRING("sin_efecto", fallo["codigo"].as<const char*>());
    TEST_ASSERT_EQUAL(960, fallo["desde_s"].as<int>());
    TEST_ASSERT_NOT_NULL(strstr(fallo["mensaje"].as<const char*>(), "atomizador_c"));
  }
  TEST_ASSERT_TRUE(visto);
}

void test_sin_agua_el_tercer_atomizador_no_enciende_ni_en_prueba() {
  entradas.humedad_pct = 60.0;
  entradas.sin_agua = true;
  espera(extra(ciclo(0), ATOMIZADOR_C), false, motivo::SIN_AGUA);
  entradas.prueba = ACT_ATOMIZADOR_C;
  entradas.prueba_encendida = true;
  espera(extra(ciclo(1), ATOMIZADOR_C), false, motivo::SIN_AGUA);
  entradas.prueba = Actuador::Ninguno;
  entradas.sin_agua = false;
  espera(extra(ciclo(2), ATOMIZADOR_C), true, motivo::BAJO_CONSIGNA);
}

void test_la_prueba_del_segundo_calentador_respeta_el_techo_de_temperatura() {
  entradas.temperatura_c = 36.0;
  entradas.prueba = ACT_CALENTADOR_2;
  entradas.prueba_encendida = true;
  espera(extra(ciclo(0), CALENTADOR_2), false, motivo::SOBRETEMPERATURA);
  entradas.temperatura_c = 33.9;
  espera(extra(ciclo(1), CALENTADOR_2), true, motivo::PRUEBA);
}

void test_las_rafagas_se_comparten_con_el_tercer_atomizador() {
  entradas.atomizadores_rafaga_s = 30;
  entradas.atomizadores_reposo_s = 60;
  entradas.humedad_pct = 60.0;
  espera(extra(avanzar(0, 29), ATOMIZADOR_C), true, motivo::BAJO_CONSIGNA);
  const SalidasControl& reposo = ciclo(30);
  espera(extra(reposo, ATOMIZADOR_C), false, motivo::REPOSO);
  espera(reposo.atomizador_a, false, motivo::REPOSO);
}

// --- Fallos de sensor ---

void test_fallo_del_sht45_apaga_el_tercer_atomizador_y_el_segundo_calentador() {
  entradas.humedad_pct = 60.0;
  entradas.temperatura_c = 10.0;
  const SalidasControl& todo = ciclo(0);
  espera(extra(todo, ATOMIZADOR_C), true, motivo::BAJO_CONSIGNA);
  espera(extra(todo, CALENTADOR_2), true, motivo::BAJO_CONSIGNA);
  entradas.sht45_ok = false;
  const SalidasControl& caido = ciclo(1);
  espera(extra(caido, ATOMIZADOR_C), false, motivo::FALLO_SENSOR);
  espera(extra(caido, CALENTADOR_2), false, motivo::FALLO_SENSOR);
}

void test_fallo_del_scd40_deja_al_segundo_ventilador_solo_la_renovacion() {
  entradas.scd40_ok = false;
  entradas.co2_ppm = 3000;
  espera(extra(ciclo(0), VENTILADOR_2), true, motivo::RENOVACION);
  espera(extra(avanzar(1, 60), VENTILADOR_2), false, motivo::FALLO_SENSOR);
}

// --- Segundo ventilador ---

void test_el_segundo_ventilador_comparte_co2_y_renovacion() {
  espera(extra(ciclo(0), VENTILADOR_2), true, motivo::RENOVACION);
  espera(extra(avanzar(1, 60), VENTILADOR_2), false, motivo::EN_CONSIGNA);
  entradas.co2_ppm = 1200;
  const SalidasControl& alto = ciclo(61);
  espera(extra(alto, VENTILADOR_2), true, motivo::CO2_ALTO);
  espera(alto.ventilador, true, motivo::CO2_ALTO);
  // Sin regular, gira al 100 %.
  TEST_ASSERT_EQUAL(100, alto.extras[VENTILADOR_2].potencia_pct);
  entradas.co2_ppm = 650;
  const SalidasControl& bajo = ciclo(62);
  espera(extra(bajo, VENTILADOR_2), false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(0, bajo.extras[VENTILADOR_2].potencia_pct);
}

void test_el_segundo_ventilador_regulable_gira_a_la_potencia_del_ajuste() {
  configurar(true);
  poner_potencia(52);  // se lleva al rango del ajuste
  const SalidasControl& s = ciclo(0);
  TEST_ASSERT_EQUAL(potencia_ventilador_valida(52), s.extras[VENTILADOR_2].potencia_pct);
  // El de siempre va con lo suyo.
  TEST_ASSERT_EQUAL(100, s.ventilador_potencia_pct);
}

void test_el_segundo_ventilador_tiene_su_tiempo_maximo() {
  entradas.co2_ppm = 3000;
  espera(extra(avanzar(0, 899), VENTILADOR_2), true, motivo::CO2_ALTO);
  const SalidasControl& tope = ciclo(900);
  espera(extra(tope, VENTILADOR_2), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, extra(tope, VENTILADOR_2).bloqueo_restante_s);
}

void test_la_renovacion_cuenta_si_ventila_cualquiera() {
  // El de siempre, en una prueba apagada: no ventila. El segundo hace la renovación.
  entradas.prueba = Actuador::Ventilador;
  entradas.prueba_encendida = false;
  const SalidasControl& s = ciclo(0);
  espera(s.ventilador, false, motivo::PRUEBA);
  espera(extra(s, VENTILADOR_2), true, motivo::RENOVACION);
  avanzar(1, 10);
  entradas.prueba = Actuador::Ninguno;
  // Termina la prueba: el de siempre se suma a la renovación que ya estaba en marcha, que
  // acaba a su hora (60 s desde el 0), no 60 s después.
  espera(ciclo(11).ventilador, true, motivo::RENOVACION);
  const SalidasControl& fin = avanzar(12, 60);
  espera(fin.ventilador, false, motivo::EN_CONSIGNA);
  espera(extra(fin, VENTILADOR_2), false, motivo::EN_CONSIGNA);
}

// --- Segundo calentador ---

void test_el_segundo_calentador_sigue_la_temperatura_y_su_tiempo_maximo() {
  entradas.temperatura_c = 10.0;
  espera(extra(avanzar(0, 599), CALENTADOR_2), true, motivo::BAJO_CONSIGNA);
  const SalidasControl& tope = ciclo(600);
  espera(extra(tope, CALENTADOR_2), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, extra(tope, CALENTADOR_2).bloqueo_restante_s);
}

void test_el_segundo_calentador_sin_efecto_se_bloquea_30_min() {
  entradas.temperatura_c = 10.0;
  avanzar(0, 2399);
  const SalidasControl& tope = ciclo(2400);
  espera(extra(tope, CALENTADOR_2), false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1800, extra(tope, CALENTADOR_2).bloqueo_restante_s);
  for (uint32_t t = 2401; t < 4200; t++) TEST_ASSERT_FALSE(extra(ciclo(t), CALENTADOR_2).encendido);
}

void test_el_segundo_calentador_sin_montar_no_enciende_nunca() {
  configurar(false, false);
  entradas.temperatura_c = 10.0;
  entradas.prueba = ACT_CALENTADOR_2;
  entradas.prueba_encendida = true;
  for (uint32_t t = 0; t < 100; t++) {
    const SalidasControl& s = ciclo(t);
    espera(extra(s, CALENTADOR_2), false, motivo::NO_INSTALADO);
    TEST_ASSERT_FALSE(extra(s, CALENTADOR_2).instalado);
  }
  // El de siempre sí calienta.
  TEST_ASSERT_TRUE(lazo->salidas().calentador.encendido);
}

// --- Pausas ---

void test_la_pausa_de_mantenimiento_apaga_las_anadidas_y_gana_a_la_prueba() {
  entradas.humedad_pct = 60.0;
  entradas.temperatura_c = 10.0;
  entradas.co2_ppm = 3000;
  ciclo(0);
  entradas.en_pausa = true;
  entradas.prueba = ACT_VENTILADOR_2;
  entradas.prueba_encendida = true;
  const SalidasControl& s = ciclo(1);
  for (int i = 0; i < 3; i++) espera(extra(s, i), false, motivo::PAUSA);
}

void test_fuera_de_servicio_las_anadidas_se_apagan_pero_se_pueden_probar() {
  entradas.humedad_pct = 60.0;
  entradas.temperatura_c = 10.0;
  entradas.co2_ppm = 3000;
  entradas.fuera_de_servicio = true;
  const SalidasControl& s = ciclo(0);
  for (int i = 0; i < 3; i++) espera(extra(s, i), false, motivo::FUERA_DE_SERVICIO);
  entradas.prueba = ACT_VENTILADOR_2;
  entradas.prueba_encendida = true;
  const SalidasControl& p = ciclo(1);
  espera(extra(p, VENTILADOR_2), true, motivo::PRUEBA);
  espera(extra(p, CALENTADOR_2), false, motivo::FUERA_DE_SERVICIO);
  espera(p.ventilador, false, motivo::FUERA_DE_SERVICIO);
}

void test_la_prueba_del_segundo_calentador_cuenta_para_su_maximo() {
  consignas.max_calentador_s = 60;
  entradas.prueba = ACT_CALENTADOR_2;
  entradas.prueba_encendida = true;
  espera(extra(avanzar(0, 4), CALENTADOR_2), true, motivo::PRUEBA);
  entradas.prueba = Actuador::Ninguno;
  entradas.temperatura_c = 10.0;
  // 5 s de prueba + 55 s de lazo = el máximo de 60.
  espera(extra(avanzar(5, 59), CALENTADOR_2), true, motivo::BAJO_CONSIGNA);
  espera(extra(ciclo(60), CALENTADOR_2), false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(61).calentador, true, motivo::BAJO_CONSIGNA);
}

// --- Prueba de salidas: máximos por función ---

EstadoActuador libre() {
  EstadoActuador estado;
  estado.motivo = motivo::EN_CONSIGNA;
  return estado;
}

void test_la_prueba_de_una_anadida_usa_el_maximo_de_su_funcion() {
  PruebaSalidas prueba;
  // Lo que moja o calienta, 5 s; un ventilador, 10.
  TEST_ASSERT_TRUE(prueba.pedir(ACT_ATOMIZADOR_C, Funcion::Humedad, 6, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(ACT_CALENTADOR_2, Funcion::Calor, 6, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(ACT_CALENTADOR_2, Funcion::Calor, 2, 3, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(ACT_VENTILADOR_2, Funcion::Extraccion, 11, 1, 1000, libre(),
                                false) == ResultadoPrueba::Invalida);
  // Sin su función no hay forma de saber el máximo: la firma de siempre no la admite.
  TEST_ASSERT_TRUE(prueba.pedir(ACT_ATOMIZADOR_C, 1, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  // Una de siempre no se prueba con el máximo de otra función.
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, Funcion::Extraccion, 10, 1, 1000, libre(),
                                false) == ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(actuador_de_indice(MAX_SALIDAS), Funcion::Humedad, 1, 1, 1000,
                                libre(), false) == ResultadoPrueba::Invalida);
  TEST_ASSERT_FALSE(prueba.activa(1000));

  TEST_ASSERT_TRUE(prueba.pedir(ACT_VENTILADOR_2, Funcion::Extraccion, 10, 1, 1000, libre(),
                                false) == ResultadoPrueba::Aceptada);
  TEST_ASSERT_TRUE(prueba.actuador(1000) == ACT_VENTILADOR_2);
  TEST_ASSERT_EQUAL_UINT32(60, prueba.espera_restante_s(ACT_VENTILADOR_2, 11000));
  // La espera es de cada salida.
  TEST_ASSERT_EQUAL_UINT32(0, prueba.espera_restante_s(ACT_ATOMIZADOR_C, 11000));
  TEST_ASSERT_TRUE(prueba.pedir(ACT_ATOMIZADOR_C, Funcion::Humedad, 5, 1, 11000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
}

void test_la_prueba_de_una_anadida_respeta_bloqueo_y_pausa() {
  PruebaSalidas prueba;
  EstadoActuador bloqueado = libre();
  bloqueado.bloqueo_restante_s = 30;
  TEST_ASSERT_TRUE(prueba.pedir(ACT_ATOMIZADOR_C, Funcion::Humedad, 5, 1, 1000, bloqueado,
                                false) == ResultadoPrueba::Bloqueado);
  TEST_ASSERT_TRUE(prueba.pedir(ACT_CALENTADOR_2, Funcion::Calor, 5, 1, 1000,
                                actuador_sin_control(false), false) == ResultadoPrueba::NoInstalado);
  TEST_ASSERT_TRUE(prueba.pedir(ACT_VENTILADOR_2, Funcion::Extraccion, 5, 1, 1000, libre(), true) ==
                   ResultadoPrueba::EnPausa);
}

// --- Lo que ve la web ---

void test_el_estado_lleva_las_anadidas_detras_con_su_funcion() {
  configurar(true);
  entradas.humedad_pct = 60.0;
  poner_potencia(60);
  ciclo(0);
  Instantanea foto;
  foto.uptime_s = 0;
  volcar_actuadores(lazo->salidas(), foto);
  foto.atomizador_a.funcion = id_funcion(Funcion::Humedad);
  std::string texto = serializar_estado(foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, texto) == DeserializationError::Ok);
  JsonObjectConst actuadores = d["actuadores"];
  // Las cuatro de siempre primero, luego las añadidas en su orden.
  const char* const orden[] = {"atomizador_a", "atomizador_b", "ventilador", "calentador",
                               "atomizador_c", "ventilador_2", "calentador_2"};
  int i = 0;
  for (JsonPairConst par : actuadores) {
    TEST_ASSERT_LESS_THAN(7, i);
    TEST_ASSERT_EQUAL_STRING(orden[i++], par.key().c_str());
  }
  TEST_ASSERT_EQUAL(7, i);
  TEST_ASSERT_EQUAL_STRING("humedad", actuadores["atomizador_a"]["funcion"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("humedad", actuadores["atomizador_c"]["funcion"].as<const char*>());
  TEST_ASSERT_TRUE(actuadores["atomizador_c"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("bajo_consigna", actuadores["atomizador_c"]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("extraccion", actuadores["ventilador_2"]["funcion"].as<const char*>());
  TEST_ASSERT_EQUAL(60, actuadores["ventilador_2"]["potencia_pct"].as<int>());
  TEST_ASSERT_FALSE(actuadores["atomizador_c"]["potencia_pct"].is<int>());
  TEST_ASSERT_EQUAL_STRING("calor", actuadores["calentador_2"]["funcion"].as<const char*>());
}

void test_la_composicion_invalida_va_en_fallos() {
  Instantanea foto;
  foto.composicion_invalida = true;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  JsonArrayConst fallos = d["fallos"];
  TEST_ASSERT_EQUAL(1, fallos.size());
  TEST_ASSERT_EQUAL_STRING("composicion", fallos[0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("invalida", fallos[0]["codigo"].as<const char*>());
  TEST_ASSERT_TRUE(fallos[0]["mensaje"].is<const char*>());
  TEST_ASSERT_EQUAL(0, fallos[0]["desde_s"].as<int>());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_sin_configurar_no_hay_salidas_anadidas);
  RUN_TEST(test_las_anadidas_empiezan_apagadas_con_su_id_y_su_funcion);
  RUN_TEST(test_el_tercer_atomizador_sigue_la_misma_histeresis);
  RUN_TEST(test_el_tercer_atomizador_tiene_su_tiempo_maximo_y_su_pausa);
  RUN_TEST(test_cada_atomizador_lleva_su_guarda_y_la_prueba_cuenta_para_el_suyo);
  RUN_TEST(test_tres_ciclos_sin_efecto_bloquean_tambien_el_tercer_atomizador);
  RUN_TEST(test_sin_agua_el_tercer_atomizador_no_enciende_ni_en_prueba);
  RUN_TEST(test_la_prueba_del_segundo_calentador_respeta_el_techo_de_temperatura);
  RUN_TEST(test_las_rafagas_se_comparten_con_el_tercer_atomizador);
  RUN_TEST(test_fallo_del_sht45_apaga_el_tercer_atomizador_y_el_segundo_calentador);
  RUN_TEST(test_fallo_del_scd40_deja_al_segundo_ventilador_solo_la_renovacion);
  RUN_TEST(test_el_segundo_ventilador_comparte_co2_y_renovacion);
  RUN_TEST(test_el_segundo_ventilador_regulable_gira_a_la_potencia_del_ajuste);
  RUN_TEST(test_el_segundo_ventilador_tiene_su_tiempo_maximo);
  RUN_TEST(test_la_renovacion_cuenta_si_ventila_cualquiera);
  RUN_TEST(test_el_segundo_calentador_sigue_la_temperatura_y_su_tiempo_maximo);
  RUN_TEST(test_el_segundo_calentador_sin_efecto_se_bloquea_30_min);
  RUN_TEST(test_el_segundo_calentador_sin_montar_no_enciende_nunca);
  RUN_TEST(test_la_pausa_de_mantenimiento_apaga_las_anadidas_y_gana_a_la_prueba);
  RUN_TEST(test_fuera_de_servicio_las_anadidas_se_apagan_pero_se_pueden_probar);
  RUN_TEST(test_la_prueba_del_segundo_calentador_cuenta_para_su_maximo);
  RUN_TEST(test_la_prueba_de_una_anadida_usa_el_maximo_de_su_funcion);
  RUN_TEST(test_la_prueba_de_una_anadida_respeta_bloqueo_y_pausa);
  RUN_TEST(test_el_estado_lleva_las_anadidas_detras_con_su_funcion);
  RUN_TEST(test_la_composicion_invalida_va_en_fallos);
  return UNITY_END();
}
