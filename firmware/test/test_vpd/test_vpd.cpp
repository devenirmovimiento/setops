// Regular la humedad por VPD (vpd.h): la traducción a humedad relativa, sus recortes, el
// suavizado, el lazo con sus salvaguardas de siempre, el tramo de noche, el estado y lo que se
// guarda para un firmware anterior.
#include <unity.h>

#include <cmath>
#include <cstring>
#include <string>
#include <vector>

#include "consignas.h"
#include "control.h"
#include "estado.h"
#include "funciones.h"
#include "vpd.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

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

bool aplicar(const Consignas& sobre, const char* json, Consignas& resultado,
             std::vector<DetalleError>& errores) {
  JsonDocument documento;
  TEST_ASSERT_TRUE(deserializeJson(documento, json) == DeserializationError::Ok);
  return combinar_consignas(sobre, documento.as<JsonObjectConst>(), resultado, errores);
}

Consignas con(const char* json) {
  Consignas c = consignas_de_fabrica();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE_MESSAGE(aplicar(consignas_de_fabrica(), json, c, errores), json);
  return c;
}

void espera_error(const char* json, const char* campo, const char* motivo) {
  Consignas resultado;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE_MESSAGE(aplicar(consignas_de_fabrica(), json, resultado, errores), json);
  for (const DetalleError& e : errores) {
    if (e.campo == campo && e.motivo == motivo) return;
  }
  std::string texto = std::string("falta el error ") + campo + ": " + motivo + ". Hay:";
  for (const DetalleError& e : errores) texto += " [" + e.campo + ": " + e.motivo + "]";
  TEST_FAIL_MESSAGE(texto.c_str());
}

// Un VPD de 0,8 kPa con la banda de fábrica (5 puntos).
const char* const VPD_08 = "{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.8}}";

// Un lazo nuevo con la caja a esa temperatura desde el primer ciclo.
void caja_a(double temperatura_c) {
  delete lazo;
  lazo = new LazoControl();
  entradas.temperatura_c = temperatura_c;
}

// Las reglas con las que el firmware 0.31.0 leía las consignas de la NVS (las mismas de
// test_consignas): un campo desconocido o un valor fuera de rango las tiraba todas a las de fábrica.
bool las_entiende_el_0_31_0(const std::string& texto) {
  struct Rango { const char* grupo; const char* campo; double minimo; double maximo; };
  const Rango rangos[] = {
      {"humedad", "objetivo_pct", 60, 98},          {"humedad", "banda_pct", 1, 10},
      {"co2", "maximo_ppm", 400, 5000},             {"temperatura", "objetivo_c", 10, 30},
      {"temperatura", "banda_c", 0.5, 5},           {"renovacion", "periodo_s", 60, 7200},
      {"renovacion", "duracion_s", 10, 600},        {"tiempos_maximos", "atomizadores_s", 10, 600},
      {"tiempos_maximos", "ventilador_s", 30, 3600}, {"tiempos_maximos", "calentador_s", 60, 1800},
      {"tiempos_maximos", "pausa_s", 30, 1800}};
  JsonDocument d;
  if (deserializeJson(d, texto) != DeserializationError::Ok) return false;
  for (JsonPairConst grupo : d.as<JsonObjectConst>()) {
    for (JsonPairConst campo : grupo.value().as<JsonObjectConst>()) {
      bool vale = false;
      for (const Rango& r : rangos) {
        if (grupo.key() != r.grupo || campo.key() != r.campo) continue;
        double v = campo.value().as<double>();
        vale = campo.value().is<double>() && v >= r.minimo && v <= r.maximo;
      }
      if (!vale) return false;
    }
  }
  double h = d["humedad"]["objetivo_pct"], hb = d["humedad"]["banda_pct"];
  return h + hb <= 99 && h - hb >= 50;
}

// Lo que hacen con la clave de las exactas los firmwares del 0.33.0 al 0.46.1: leen `huella`,
// `consignas`, `maximos` y `minimos`, y un campo que no conocen dentro de uno de ellos lo tira
// entero. Lo de fuera (`vpd`) no lo miran. Devuelve si `consignas` solo trae lo que conocen.
bool las_exactas_las_entiende_el_0_46_1(const std::string& texto) {
  JsonDocument d;
  if (deserializeJson(d, texto) != DeserializationError::Ok) return false;
  if (!d["huella"].is<uint32_t>() || !d["consignas"].is<JsonObjectConst>()) return false;
  for (const char* seccion : {"consignas", "maximos", "minimos"}) {
    JsonObjectConst humedad = d[seccion]["humedad"];
    if (humedad.isNull()) continue;
    if (!humedad["modo"].isNull() || !humedad["vpd_objetivo_kpa"].isNull()) return false;
  }
  return true;
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  delete lazo;
  lazo = new LazoControl();
  entradas = EntradasControl();
  entradas.sht45_ok = true;
  entradas.temperatura_c = 22.0;
  entradas.humedad_pct = 90.0;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
}

void tearDown() {}

// --- La traducción ---

void test_la_formula_es_la_de_la_web() {
  // Tetens: 2,338 kPa a 20 °C. A 20 °C y 95 %, 0,12 kPa (docs/especies-delicadas.md).
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 2.338, presion_saturacion_kpa(20));
  TEST_ASSERT_DOUBLE_WITHIN(0.005, 0.12, vpd_de(20, 95));
  // Ida y vuelta.
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 0.8, vpd_de(22, humedad_para_vpd(0.8, 22)));
  // Nunca fuera de 0 a 100.
  TEST_ASSERT_EQUAL_DOUBLE(0, humedad_para_vpd(3.0, 10));
  TEST_ASSERT_EQUAL_DOUBLE(100, humedad_para_vpd(0, 20));
}

void test_el_mismo_vpd_pide_mas_humedad_cuanto_mas_calor() {
  Consignas c = con(VPD_08);
  ObjetivoHumedad a18 = objetivo_humedad(c, true, 18);
  ObjetivoHumedad a22 = objetivo_humedad(c, true, 22);
  ObjetivoHumedad a27 = objetivo_humedad(c, true, 27);
  TEST_ASSERT_TRUE(a18.hay && a22.hay && a27.hay);
  TEST_ASSERT_EQUAL_DOUBLE(61.2, a18.objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(69.7, a22.objetivo_pct);
  TEST_ASSERT_EQUAL_DOUBLE(77.6, a27.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::VPD, a18.motivo);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::VPD, a27.motivo);
  TEST_ASSERT_TRUE(a22.por_vpd);
  TEST_ASSERT_EQUAL_DOUBLE(0.8, a22.vpd_objetivo_kpa);
  TEST_ASSERT_EQUAL_DOUBLE(22, a22.temperatura_c);
}

void test_de_fabrica_sigue_siendo_por_humedad_relativa() {
  Consignas c = consignas_de_fabrica();
  TEST_ASSERT_FALSE(c.humedad_por_vpd);
  ObjetivoHumedad o = objetivo_humedad(c, true, 27);
  TEST_ASSERT_FALSE(o.por_vpd);
  TEST_ASSERT_TRUE(o.hay);
  TEST_ASSERT_EQUAL_DOUBLE(90, o.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::CONSIGNA, o.motivo);
  // Y no depende del sensor: es la consigna.
  TEST_ASSERT_EQUAL_DOUBLE(90, objetivo_humedad(c, false, 0).objetivo_pct);
}

void test_la_equivalente_se_recorta_a_los_rangos_de_siempre() {
  // 0,1 kPa a 27 °C serían 97,2 %: con banda 5, objetivo + banda no pasa de 99.
  Consignas c = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.1}}");
  ObjetivoHumedad o = objetivo_humedad(c, true, 27);
  TEST_ASSERT_EQUAL_DOUBLE(94, o.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::LIMITE_MAXIMO, o.motivo);
  // Con la banda más estrecha, el tope del campo: 98 %. Nunca más.
  c = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.1,\"objetivo_pct\":95,"
          "\"banda_pct\":1}}");
  for (double t = 5; t <= 40; t += 0.5) {
    ObjetivoHumedad cualquiera = objetivo_humedad(c, true, t);
    TEST_ASSERT_TRUE(cualquiera.objetivo_pct <= HUMEDAD_OBJETIVO_MAXIMA_PCT);
    TEST_ASSERT_TRUE(cualquiera.objetivo_pct + c.humedad_banda_pct <= HUMEDAD_TECHO_BANDA_PCT);
  }
  TEST_ASSERT_EQUAL_DOUBLE(98, objetivo_humedad(c, true, 40).objetivo_pct);
  // Por abajo: 3 kPa a 10 °C no existen; se queda en el mínimo del rango.
  c = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":3}}");
  o = objetivo_humedad(c, true, 10);
  TEST_ASSERT_EQUAL_DOUBLE(30, o.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::LIMITE_MINIMO, o.motivo);
}

void test_la_equivalente_respeta_la_humedad_maxima() {
  // Máxima 85 con banda 5: el lazo que sube no pasa de 85 − 5 − 2 = 78, como al ponerla a mano.
  Consignas c = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.3,\"objetivo_pct\":70,"
                    "\"maxima_pct\":85}}");
  ObjetivoHumedad o = objetivo_humedad(c, true, 27);  // 91,6 % sin recortar
  TEST_ASSERT_EQUAL_DOUBLE(78, o.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::HUMEDAD_MAXIMA, o.motivo);
  // Si la equivalente ya queda por debajo, no se toca.
  c.humedad_vpd_objetivo_kpa = 1.2;
  o = objetivo_humedad(c, true, 27);
  TEST_ASSERT_EQUAL_DOUBLE(66.3, o.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::VPD, o.motivo);
  // Y con cualquier temperatura cumple la regla entre objetivo, banda y máxima.
  c.humedad_vpd_objetivo_kpa = 0.1;
  for (double t = 5; t <= 40; t += 0.5) {
    Consignas efectiva = c;
    efectiva.humedad_por_vpd = false;
    efectiva.humedad_objetivo_pct = objetivo_humedad(c, true, t).objetivo_pct;
    std::vector<DetalleError> errores;
    TEST_ASSERT_TRUE(validar_consignas(efectiva, errores));
  }
}

void test_sin_lecturas_o_sin_regular_no_hay_objetivo() {
  Consignas c = con(VPD_08);
  ObjetivoHumedad o = objetivo_humedad(c, false, 0);
  TEST_ASSERT_FALSE(o.hay);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::FALLO_SENSOR, o.motivo);
  c.regula_humedad = false;
  o = objetivo_humedad(c, true, 22);
  TEST_ASSERT_FALSE(o.hay);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::SIN_REGULAR, o.motivo);
}

// --- El suavizado ---

void test_la_temperatura_se_suaviza() {
  TemperaturaSuavizada t;
  TEST_ASSERT_FALSE(t.hay());
  t.anotar(20, 100);
  TEST_ASSERT_TRUE(t.hay());
  TEST_ASSERT_EQUAL_DOUBLE(20, t.valor());
  // Un salto de 7 °C: al segundo siguiente casi no se nota.
  t.anotar(27, 101);
  TEST_ASSERT_DOUBLE_WITHIN(0.01, 20.02, t.valor());
  // Pasada una constante de tiempo lleva el 63 % del camino, y luego llega.
  for (uint32_t s = 102; s <= 100 + VPD_SUAVIZADO_S; s++) t.anotar(27, s);
  TEST_ASSERT_DOUBLE_WITHIN(0.05, 20 + 7 * 0.632, t.valor());
  for (uint32_t s = 401; s <= 3700; s++) t.anotar(27, s);
  TEST_ASSERT_DOUBLE_WITHIN(0.01, 27, t.valor());
  // Da igual cada cuánto se llame: un paso largo equivale a muchos cortos.
  TemperaturaSuavizada a_saltos;
  a_saltos.anotar(20, 100);
  a_saltos.anotar(27, 100 + VPD_SUAVIZADO_S);
  TEST_ASSERT_DOUBLE_WITHIN(0.05, 20 + 7 * 0.632, a_saltos.valor());
  // Dos llamadas en el mismo segundo no cuentan dos veces, y aguanta la vuelta del reloj.
  a_saltos.anotar(40, 100 + VPD_SUAVIZADO_S);
  TEST_ASSERT_DOUBLE_WITHIN(0.05, 20 + 7 * 0.632, a_saltos.valor());
  TemperaturaSuavizada vuelta;
  vuelta.anotar(20, 0xFFFFFFF0u);
  vuelta.anotar(27, 0x00000010u);  // 32 s después
  TEST_ASSERT_DOUBLE_WITHIN(0.05, 20 + 7 * (1 - std::exp(-32.0 / VPD_SUAVIZADO_S)), vuelta.valor());
  // Al olvidar, la siguiente lectura vale entera.
  t.olvidar();
  TEST_ASSERT_FALSE(t.hay());
  t.anotar(18, 5000);
  TEST_ASSERT_EQUAL_DOUBLE(18, t.valor());
}

void test_un_salto_de_temperatura_no_mueve_de_golpe_el_objetivo() {
  consignas = con(VPD_08);
  caja_a(22);
  entradas.humedad_pct = 70;
  TEST_ASSERT_EQUAL_DOUBLE(69.7, ciclo(0).humedad_objetivo.objetivo_pct);
  // Se abre la puerta: 5 °C menos de golpe. En modo directo el objetivo caería a 61,2 %.
  entradas.temperatura_c = 17;
  TEST_ASSERT_DOUBLE_WITHIN(0.15, 69.7, ciclo(1).humedad_objetivo.objetivo_pct);
  TEST_ASSERT_DOUBLE_WITHIN(0.6, 69.7, avanzar(2, 10).humedad_objetivo.objetivo_pct);
  // Y vuelve: el objetivo apenas se ha movido.
  entradas.temperatura_c = 22;
  TEST_ASSERT_DOUBLE_WITHIN(0.6, 69.7, avanzar(11, 20).humedad_objetivo.objetivo_pct);
  // Si el cambio se queda, el objetivo lo sigue sin saltos y acaba donde toca.
  entradas.temperatura_c = 27;
  double anterior = lazo->salidas().humedad_objetivo.objetivo_pct;
  for (uint32_t t = 21; t <= 3600; t++) {
    double ahora = ciclo(t).humedad_objetivo.objetivo_pct;
    TEST_ASSERT_TRUE(ahora >= anterior - 1e-9);
    TEST_ASSERT_TRUE(ahora - anterior <= 0.2);
    anterior = ahora;
  }
  TEST_ASSERT_EQUAL_DOUBLE(77.6, anterior);
}

void test_un_cambio_de_consigna_vale_al_momento() {
  consignas = con(VPD_08);
  caja_a(22);
  TEST_ASSERT_EQUAL_DOUBLE(69.7, ciclo(0).humedad_objetivo.objetivo_pct);
  consignas.humedad_vpd_objetivo_kpa = 1.2;
  TEST_ASSERT_EQUAL_DOUBLE(54.6, ciclo(1).humedad_objetivo.objetivo_pct);
  consignas.humedad_por_vpd = false;
  const SalidasControl& s = ciclo(2);
  TEST_ASSERT_EQUAL_DOUBLE(90, s.humedad_objetivo.objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::CONSIGNA, s.humedad_objetivo.motivo);
}

// --- El lazo ---

void test_el_lazo_regula_con_la_humedad_equivalente_a_18_22_y_27() {
  consignas = con(VPD_08);
  struct Caso { double temperatura_c; double objetivo_pct; };
  const Caso casos[] = {{18, 61.2}, {22, 69.7}, {27, 77.6}};
  for (const Caso& caso : casos) {
    caja_a(caso.temperatura_c);
    // En objetivo − banda todavía no enciende; una décima por debajo, sí.
    entradas.humedad_pct = caso.objetivo_pct - 5;
    const SalidasControl& justo = ciclo(0);
    TEST_ASSERT_EQUAL_DOUBLE(caso.objetivo_pct, justo.humedad_objetivo.objetivo_pct);
    TEST_ASSERT_EQUAL_STRING(motivo_objetivo::VPD, justo.humedad_objetivo.motivo);
    espera(justo.atomizador_a, false, motivo::EN_CONSIGNA);
    entradas.humedad_pct = caso.objetivo_pct - 5.1;
    espera(ciclo(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
    espera(ciclo(1).atomizador_b, true, motivo::BAJO_CONSIGNA);
    // Sigue hasta objetivo + banda, con la banda de siempre.
    entradas.humedad_pct = caso.objetivo_pct + 4.9;
    espera(ciclo(2).atomizador_a, true, motivo::BAJO_CONSIGNA);
    entradas.humedad_pct = caso.objetivo_pct + 5;
    espera(ciclo(3).atomizador_a, false, motivo::EN_CONSIGNA);
  }
  // La misma humedad, el 70 %, sobra de noche (18 °C) y falta de día (27 °C).
  caja_a(18);
  entradas.humedad_pct = 70;
  espera(ciclo(0).atomizador_a, false, motivo::EN_CONSIGNA);
  caja_a(27);
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_en_modo_humedad_el_lazo_no_cambia_con_la_temperatura() {
  // Con un VPD guardado pero el modo en `humedad`, manda `objetivo_pct`.
  consignas = con("{\"humedad\":{\"vpd_objetivo_kpa\":0.8}}");
  for (double t : {18.0, 27.0}) {
    caja_a(t);
    entradas.humedad_pct = 85;
    espera(ciclo(0).atomizador_a, false, motivo::EN_CONSIGNA);
    entradas.humedad_pct = 84.9;
    espera(ciclo(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
    TEST_ASSERT_EQUAL_DOUBLE(90, ciclo(2).humedad_objetivo.objetivo_pct);
  }
}

void test_sin_sht45_la_niebla_se_apaga_tambien_en_modo_vpd() {
  consignas = con(VPD_08);
  caja_a(27);
  entradas.humedad_pct = 50;
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.sht45_ok = false;
  const SalidasControl& caido = ciclo(1);
  espera(caido.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(caido.atomizador_b, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_FALSE(caido.humedad_objetivo.hay);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::FALLO_SENSOR, caido.humedad_objetivo.motivo);
  // Mientras siga caído no enciende, pase el tiempo que pase y diga lo que diga la última lectura.
  for (uint32_t t = 2; t < 2000; t++) TEST_ASSERT_FALSE(ciclo(t).atomizador_a.encendido);
  // Al volver empieza con la lectura nueva, sin arrastrar la temperatura de antes del fallo.
  entradas.sht45_ok = true;
  entradas.temperatura_c = 18;
  entradas.humedad_pct = 60;  // por encima de 61,2 − 5
  const SalidasControl& vuelve = ciclo(2000);
  TEST_ASSERT_EQUAL_DOUBLE(61.2, vuelve.humedad_objetivo.objetivo_pct);
  espera(vuelve.atomizador_a, false, motivo::EN_CONSIGNA);
}

void test_el_tiempo_maximo_y_la_pausa_son_los_mismos_en_modo_vpd() {
  consignas = con(VPD_08);
  caja_a(27);
  entradas.humedad_pct = 40;  // la humedad no sube nunca
  espera(ciclo(1000).atomizador_a, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& casi = avanzar(1001, 1119);
  espera(casi.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(119, casi.atomizador_a.encendido_s);
  const SalidasControl& tope = ciclo(1120);
  espera(tope.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(tope.atomizador_b, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, tope.atomizador_a.bloqueo_restante_s);
  // La pausa entera, aunque la temperatura (y con ella el objetivo) cambie a mitad.
  entradas.temperatura_c = 30;
  const SalidasControl& pausa = avanzar(1121, 1419);
  espera(pausa.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(1, pausa.atomizador_a.bloqueo_restante_s);
  espera(ciclo(1420).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(1421, 1539).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(1540).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_nunca_se_supera_el_tiempo_maximo_con_la_temperatura_bailando() {
  consignas = con(VPD_08);
  caja_a(22);
  entradas.humedad_pct = 45;
  uint32_t seguidos = 0;
  uint32_t apagados = 0;
  bool hubo_tope = false;
  for (uint32_t t = 0; t < 6 * 3600; t++) {
    // Entre 16 y 28 °C, con saltos: el objetivo se mueve todo el rato.
    entradas.temperatura_c = 22 + 6 * std::sin(t / 97.0) + ((t / 300) % 2 ? 1.5 : -1.5);
    const SalidasControl& s = ciclo(t);
    if (s.atomizador_a.encendido) {
      if (hubo_tope) TEST_ASSERT_TRUE(apagados >= 300);
      hubo_tope = false;
      apagados = 0;
      seguidos++;
      TEST_ASSERT_TRUE(seguidos <= 120);
    } else {
      if (seguidos == 120) hubo_tope = true;
      seguidos = 0;
      apagados++;
    }
    TEST_ASSERT_TRUE(s.humedad_objetivo.objetivo_pct <= 94);
    TEST_ASSERT_TRUE(s.humedad_objetivo.objetivo_pct >= 30);
  }
}

void test_sin_efecto_sigue_bloqueando_en_modo_vpd() {
  consignas = con(VPD_08);
  caja_a(27);
  entradas.humedad_pct = 40;  // depósito vacío: la humedad no sube
  espera(avanzar(0, 120).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(121, 540).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(541, 959).atomizador_a, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& tope = ciclo(960);
  espera(tope.atomizador_a, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(BLOQUEO_SIN_EFECTO_S, tope.atomizador_a.bloqueo_restante_s);
  TEST_ASSERT_TRUE(tope.atomizador_a.sin_efecto);
}

void test_sin_agua_en_pausa_y_fuera_de_servicio_no_nebuliza() {
  consignas = con(VPD_08);
  caja_a(27);
  entradas.humedad_pct = 40;
  entradas.sin_agua = true;
  espera(ciclo(0).atomizador_a, false, motivo::SIN_AGUA);
  entradas.sin_agua = false;
  entradas.en_pausa = true;
  espera(ciclo(1).atomizador_a, false, motivo::PAUSA);
  entradas.en_pausa = false;
  entradas.fuera_de_servicio = true;
  espera(ciclo(2).atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  entradas.fuera_de_servicio = false;
  espera(ciclo(3).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_con_las_rafagas_y_el_autoajuste_tampoco_cambia_nada() {
  consignas = con(VPD_08);
  caja_a(27);
  entradas.atomizadores_rafaga_s = 30;
  entradas.atomizadores_reposo_s = 90;
  entradas.humedad_pct = 60;
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(1, 29).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(30).atomizador_a, false, motivo::REPOSO);
  espera(avanzar(31, 119).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(120).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Con el autoajuste deja de pedir al llegar al objetivo equivalente, no a objetivo + banda.
  caja_a(27);
  entradas.autoajuste_rafaga = true;
  entradas.humedad_pct = 77.7;
  espera(ciclo(0).atomizador_a, false, motivo::EN_CONSIGNA);
}

void test_el_lazo_apagado_no_nebuliza_en_modo_vpd() {
  consignas = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.8,\"regular\":false}}");
  caja_a(27);
  entradas.humedad_pct = 40;
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, false, motivo::SIN_REGULAR);
  TEST_ASSERT_FALSE(s.humedad_objetivo.hay);
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::SIN_REGULAR, s.humedad_objetivo.motivo);
}

void test_por_encima_de_la_maxima_la_niebla_no_pide() {
  consignas = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.3,\"objetivo_pct\":70,"
                  "\"maxima_pct\":85}}");
  caja_a(27);
  entradas.humedad_pct = 72.9;  // objetivo recortado a 78: por debajo de 73 enciende
  const SalidasControl& baja = ciclo(0);
  TEST_ASSERT_EQUAL_DOUBLE(78, baja.humedad_objetivo.objetivo_pct);
  espera(baja.atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Nebuliza hasta 83, dos puntos por debajo de la máxima: los lazos no se pelean.
  entradas.humedad_pct = 83;
  espera(ciclo(1).atomizador_a, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 85.1;
  const SalidasControl& alta = ciclo(2);
  TEST_ASSERT_FALSE(alta.atomizador_a.encendido);
  espera(alta.ventilador, true, motivo::HUMEDAD_ALTA);
}

void test_de_noche_vale_por_separado() {
  // De día por humedad relativa (90 %) y de noche por VPD.
  entradas.funciones.ciclo.activo = true;
  entradas.funciones.ciclo.dia_desde_min = 8 * 60;
  entradas.funciones.ciclo.noche_desde_min = 20 * 60;
  entradas.funciones.ciclo.noche = con(VPD_08);
  entradas.hora_valida = true;
  entradas.temperatura_c = 18;
  entradas.minuto_del_dia = 12 * 60;
  const SalidasControl& dia = ciclo(0);
  TEST_ASSERT_FALSE(dia.humedad_objetivo.por_vpd);
  TEST_ASSERT_EQUAL_DOUBLE(90, dia.humedad_objetivo.objetivo_pct);
  entradas.minuto_del_dia = 23 * 60;
  const SalidasControl& noche = ciclo(1);
  TEST_ASSERT_TRUE(noche.humedad_objetivo.por_vpd);
  TEST_ASSERT_EQUAL_DOUBLE(61.2, noche.humedad_objetivo.objetivo_pct);
  // Sin hora de pared, las de día.
  entradas.hora_valida = false;
  TEST_ASSERT_FALSE(ciclo(2).humedad_objetivo.por_vpd);
  // Y al revés: de día por VPD y de noche por humedad.
  consignas = con(VPD_08);
  entradas.funciones.ciclo.noche = consignas_de_fabrica();
  entradas.hora_valida = true;
  entradas.minuto_del_dia = 12 * 60;
  TEST_ASSERT_TRUE(ciclo(3).humedad_objetivo.por_vpd);
  entradas.minuto_del_dia = 23 * 60;
  TEST_ASSERT_EQUAL_STRING(motivo_objetivo::CONSIGNA, ciclo(4).humedad_objetivo.motivo);
}

// --- Las consignas ---

void test_las_consignas_admiten_el_modo_y_el_vpd() {
  Consignas c = con(VPD_08);
  TEST_ASSERT_TRUE(c.humedad_por_vpd);
  TEST_ASSERT_EQUAL_DOUBLE(0.8, c.humedad_vpd_objetivo_kpa);
  // `objetivo_pct` se queda: es con la que regula un firmware anterior.
  TEST_ASSERT_EQUAL_DOUBLE(90, c.humedad_objetivo_pct);
  TEST_ASSERT_EQUAL_STRING(
      "{\"humedad\":{\"objetivo_pct\":90,\"banda_pct\":5,\"maxima_pct\":null,"
      "\"vpd_objetivo_kpa\":0.8,\"modo\":\"vpd\",\"regular\":true},"
      "\"co2\":{\"maximo_ppm\":800,\"minimo_ppm\":null,\"regular\":true},"
      "\"temperatura\":{\"objetivo_c\":21,\"banda_c\":1.5,\"maxima_c\":null,\"regular\":true},"
      "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60,\"regular\":true},"
      "\"tiempos_maximos\":{\"atomizadores_s\":120,\"ventilador_s\":900,\"calentador_s\":600,"
      "\"pausa_s\":300}}",
      serializar_consignas(c).c_str());
  // De 0,05 en 0,05.
  TEST_ASSERT_EQUAL_DOUBLE(0.85, con("{\"humedad\":{\"vpd_objetivo_kpa\":0.85}}")
                                     .humedad_vpd_objetivo_kpa);
  TEST_ASSERT_EQUAL_DOUBLE(0.4, con("{\"humedad\":{\"vpd_objetivo_kpa\":0.42}}")
                                    .humedad_vpd_objetivo_kpa);
  TEST_ASSERT_EQUAL_DOUBLE(1.15, con("{\"humedad\":{\"vpd_objetivo_kpa\":1.13}}")
                                     .humedad_vpd_objetivo_kpa);
  // Volver al modo de siempre conserva el VPD, y `null` lo quita.
  std::vector<DetalleError> errores;
  Consignas otra;
  TEST_ASSERT_TRUE(aplicar(c, "{\"humedad\":{\"modo\":\"humedad\"}}", otra, errores));
  TEST_ASSERT_FALSE(otra.humedad_por_vpd);
  TEST_ASSERT_EQUAL_DOUBLE(0.8, otra.humedad_vpd_objetivo_kpa);
  TEST_ASSERT_TRUE(aplicar(otra, "{\"humedad\":{\"vpd_objetivo_kpa\":null}}", otra, errores));
  TEST_ASSERT_EQUAL_DOUBLE(0, otra.humedad_vpd_objetivo_kpa);
  TEST_ASSERT_FALSE(mismas_consignas(c, otra));
  TEST_ASSERT_TRUE(mismas_consignas(c, con(VPD_08)));
}

void test_las_consignas_rechazan_lo_que_no_vale() {
  espera_error("{\"humedad\":{\"modo\":\"vpd\"}}", "humedad.vpd_objetivo_kpa",
               "hace falta con modo vpd");
  espera_error("{\"humedad\":{\"modo\":\"rocio\"}}", "humedad.modo",
               "debe ser \"humedad\" o \"vpd\"");
  espera_error("{\"humedad\":{\"modo\":true}}", "humedad.modo", "debe ser \"humedad\" o \"vpd\"");
  espera_error("{\"humedad\":{\"vpd_objetivo_kpa\":0.04}}", "humedad.vpd_objetivo_kpa",
               "debe estar entre 0.1 y 3");
  espera_error("{\"humedad\":{\"vpd_objetivo_kpa\":3.1}}", "humedad.vpd_objetivo_kpa",
               "debe estar entre 0.1 y 3");
  espera_error("{\"humedad\":{\"vpd_objetivo_kpa\":\"0.8\"}}", "humedad.vpd_objetivo_kpa",
               "debe ser un número");
  // El modo solo es de la humedad.
  espera_error("{\"temperatura\":{\"modo\":\"vpd\"}}", "temperatura.modo", "campo desconocido");
  // En modo `vpd` la humedad guardada se valida igual, con sus rangos y su máxima.
  espera_error("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.8,\"objetivo_pct\":99}}",
               "humedad.objetivo_pct", "debe estar entre 30 y 98");
  espera_error("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.8,\"maxima_pct\":96}}",
               "humedad.maxima_pct", "debe ser como mínimo objetivo_pct + banda_pct + 2 (97)");
  // Quitar el VPD con el modo puesto, tampoco.
  Consignas c = con(VPD_08);
  Consignas otra;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(aplicar(c, "{\"humedad\":{\"vpd_objetivo_kpa\":null}}", otra, errores));
  // Y unas completas se validan igual.
  c.humedad_vpd_objetivo_kpa = 0;
  errores.clear();
  TEST_ASSERT_FALSE(validar_consignas(c, errores));
}

// --- Volver a un firmware anterior ---

void test_un_firmware_anterior_lee_unas_consignas_que_entiende_y_regula_por_humedad() {
  const char* casos[] = {
      VPD_08,
      "{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":1.2,\"objetivo_pct\":65,"
      "\"banda_pct\":3}}",
      "{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.3,\"objetivo_pct\":70,"
      "\"maxima_pct\":85},\"co2\":{\"regular\":false}}",
      // Con una humedad de plantas (40 %), que el 0.31.0 no admitía: se lleva a la más cercana.
      "{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":2,\"objetivo_pct\":40}}",
      // El VPD guardado sin usar.
      "{\"humedad\":{\"vpd_objetivo_kpa\":0.5}}"};
  for (const char* json : casos) {
    Consignas c = con(json);
    // La clave de siempre: sin `modo` ni `vpd_objetivo_kpa`, y con una humedad dentro de rango.
    std::string de_siempre = serializar_para_anterior(c);
    TEST_ASSERT_TRUE_MESSAGE(las_entiende_el_0_31_0(de_siempre), json);
    TEST_ASSERT_EQUAL_MESSAGE(std::string::npos, de_siempre.find("modo"), json);
    TEST_ASSERT_EQUAL_MESSAGE(std::string::npos, de_siempre.find("vpd"), json);
    // Es exactamente lo que se guardaría sin el modo `vpd`: ese firmware regula con
    // `objetivo_pct`.
    Consignas por_humedad = c;
    por_humedad.humedad_por_vpd = false;
    por_humedad.humedad_vpd_objetivo_kpa = 0;
    TEST_ASSERT_EQUAL_STRING_MESSAGE(serializar_para_anterior(por_humedad).c_str(),
                                     de_siempre.c_str(), json);
    Consignas las_suyas = consignas_de_fabrica();
    TEST_ASSERT_TRUE_MESSAGE(consignas_desde_texto(de_siempre, las_suyas), json);
    TEST_ASSERT_FALSE(las_suyas.humedad_por_vpd);
    TEST_ASSERT_EQUAL_DOUBLE(std::max(60.0, c.humedad_objetivo_pct),
                             las_suyas.humedad_objetivo_pct);
    // La clave de las exactas: el modo va aparte, donde del 0.32.0 al 0.46.1 no miran.
    std::string exactas = serializar_exactas(c);
    TEST_ASSERT_FALSE_MESSAGE(exactas.empty(), json);
    TEST_ASSERT_TRUE_MESSAGE(las_exactas_las_entiende_el_0_46_1(exactas), json);
    // Y este firmware vuelve a leer exactamente lo que se guardó.
    Consignas leidas = consignas_de_fabrica();
    TEST_ASSERT_TRUE(consignas_desde_texto(de_siempre, leidas));
    TEST_ASSERT_TRUE_MESSAGE(aplicar_exactas(exactas, leidas), json);
    TEST_ASSERT_TRUE_MESSAGE(mismas_consignas(c, leidas), json);
  }
}

void test_el_0_46_1_conserva_lo_demas_de_las_exactas() {
  // Lo que lee el 0.46.1 es lo mismo sin la sección `vpd`: los lazos apagados y la máxima siguen.
  Consignas c = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.3,\"objetivo_pct\":70,"
                    "\"maxima_pct\":85},\"co2\":{\"regular\":false}}");
  JsonDocument d;
  deserializeJson(d, serializar_exactas(c));
  TEST_ASSERT_FALSE(d["vpd"].isNull());
  d.remove("vpd");
  std::string sin_vpd;
  serializeJson(d, sin_vpd);
  Consignas leidas = consignas_de_fabrica();
  TEST_ASSERT_TRUE(consignas_desde_texto(serializar_para_anterior(c), leidas));
  TEST_ASSERT_TRUE(aplicar_exactas(sin_vpd, leidas));
  TEST_ASSERT_FALSE(leidas.humedad_por_vpd);
  TEST_ASSERT_FALSE(leidas.regula_co2);
  TEST_ASSERT_EQUAL_DOUBLE(85, leidas.humedad_maxima_pct);
  TEST_ASSERT_EQUAL_DOUBLE(70, leidas.humedad_objetivo_pct);
}

void test_si_un_firmware_anterior_cambio_las_consignas_el_vpd_no_vuelve() {
  Consignas c = con(VPD_08);
  std::string exactas = serializar_exactas(c);
  // El firmware anterior guardó otra humedad en la clave de siempre: la huella ya no cuadra.
  Consignas suyas = consignas_para_anterior(c);
  suyas.humedad_objetivo_pct = 85;
  Consignas leidas = suyas;
  TEST_ASSERT_FALSE(aplicar_exactas(exactas, leidas));
  TEST_ASSERT_FALSE(leidas.humedad_por_vpd);
  TEST_ASSERT_EQUAL_DOUBLE(85, leidas.humedad_objetivo_pct);
}

void test_un_vpd_guardado_que_no_vale_no_tira_lo_demas() {
  Consignas c = con("{\"humedad\":{\"modo\":\"vpd\",\"vpd_objetivo_kpa\":0.8},"
                    "\"co2\":{\"regular\":false}}");
  JsonDocument d;
  deserializeJson(d, serializar_exactas(c));
  d["vpd"]["humedad"]["vpd_objetivo_kpa"] = 9;
  std::string rota;
  serializeJson(d, rota);
  Consignas leidas = consignas_de_fabrica();
  TEST_ASSERT_TRUE(consignas_desde_texto(serializar_para_anterior(c), leidas));
  TEST_ASSERT_TRUE(aplicar_exactas(rota, leidas));
  TEST_ASSERT_FALSE(leidas.humedad_por_vpd);
  TEST_ASSERT_FALSE(leidas.regula_co2);
}

void test_las_de_noche_tambien_se_guardan_para_un_firmware_anterior() {
  Funciones f = funciones_de_fabrica();
  f.ciclo.activo = true;
  f.ciclo.noche = con(VPD_08);
  std::string texto = serializar_funciones_para_anterior(f);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, texto) == DeserializationError::Ok);
  JsonObjectConst humedad = d["ciclo"]["noche"]["humedad"];
  TEST_ASSERT_EQUAL_DOUBLE(90, humedad["objetivo_pct"].as<double>());
  TEST_ASSERT_TRUE(humedad["modo"].isNull());
  TEST_ASSERT_TRUE(humedad["vpd_objetivo_kpa"].isNull());
  // Este firmware las recupera con sus exactas.
  Funciones leidas = funciones_de_fabrica();
  TEST_ASSERT_TRUE(funciones_desde_texto(texto, leidas));
  TEST_ASSERT_FALSE(leidas.ciclo.noche.humedad_por_vpd);
  TEST_ASSERT_TRUE(aplicar_exactas(serializar_exactas(f.ciclo.noche), leidas.ciclo.noche));
  TEST_ASSERT_TRUE(mismas_consignas(f.ciclo.noche, leidas.ciclo.noche));
  // Y por la API (`ciclo.noche` de /api/funciones) salen enteras.
  JsonDocument api;
  funciones_a_json(f, api.to<JsonObject>());
  TEST_ASSERT_EQUAL_STRING("vpd", api["ciclo"]["noche"]["humedad"]["modo"].as<const char*>());
}

// --- El estado ---

void test_el_estado_dice_el_objetivo_efectivo_y_el_motivo() {
  consignas = con(VPD_08);
  caja_a(22);
  Instantanea foto;
  volcar_actuadores(ciclo(0), foto);
  JsonDocument d;
  estado_a_json(foto, d.to<JsonObject>());
  std::string texto;
  serializeJson(d["humedad_objetivo"], texto);
  TEST_ASSERT_EQUAL_STRING(
      "{\"modo\":\"vpd\",\"objetivo_pct\":69.7,\"motivo\":\"vpd\",\"vpd_objetivo_kpa\":0.8,"
      "\"temperatura_c\":22}",
      texto.c_str());
  // Sin SHT45: sin objetivo, y lo dice.
  entradas.sht45_ok = false;
  volcar_actuadores(ciclo(1), foto);
  estado_a_json(foto, d.to<JsonObject>());
  serializeJson(d["humedad_objetivo"], texto = "");
  TEST_ASSERT_EQUAL_STRING(
      "{\"modo\":\"vpd\",\"objetivo_pct\":null,\"motivo\":\"fallo_sensor\","
      "\"vpd_objetivo_kpa\":0.8,\"temperatura_c\":null}",
      texto.c_str());
  // Por humedad relativa, la consigna.
  consignas = consignas_de_fabrica();
  entradas.sht45_ok = true;
  volcar_actuadores(ciclo(2), foto);
  estado_a_json(foto, d.to<JsonObject>());
  serializeJson(d["humedad_objetivo"], texto = "");
  TEST_ASSERT_EQUAL_STRING(
      "{\"modo\":\"humedad\",\"objetivo_pct\":90,\"motivo\":\"consigna\","
      "\"vpd_objetivo_kpa\":null,\"temperatura_c\":null}",
      texto.c_str());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_la_formula_es_la_de_la_web);
  RUN_TEST(test_el_mismo_vpd_pide_mas_humedad_cuanto_mas_calor);
  RUN_TEST(test_de_fabrica_sigue_siendo_por_humedad_relativa);
  RUN_TEST(test_la_equivalente_se_recorta_a_los_rangos_de_siempre);
  RUN_TEST(test_la_equivalente_respeta_la_humedad_maxima);
  RUN_TEST(test_sin_lecturas_o_sin_regular_no_hay_objetivo);
  RUN_TEST(test_la_temperatura_se_suaviza);
  RUN_TEST(test_un_salto_de_temperatura_no_mueve_de_golpe_el_objetivo);
  RUN_TEST(test_un_cambio_de_consigna_vale_al_momento);
  RUN_TEST(test_el_lazo_regula_con_la_humedad_equivalente_a_18_22_y_27);
  RUN_TEST(test_en_modo_humedad_el_lazo_no_cambia_con_la_temperatura);
  RUN_TEST(test_sin_sht45_la_niebla_se_apaga_tambien_en_modo_vpd);
  RUN_TEST(test_el_tiempo_maximo_y_la_pausa_son_los_mismos_en_modo_vpd);
  RUN_TEST(test_nunca_se_supera_el_tiempo_maximo_con_la_temperatura_bailando);
  RUN_TEST(test_sin_efecto_sigue_bloqueando_en_modo_vpd);
  RUN_TEST(test_sin_agua_en_pausa_y_fuera_de_servicio_no_nebuliza);
  RUN_TEST(test_con_las_rafagas_y_el_autoajuste_tampoco_cambia_nada);
  RUN_TEST(test_el_lazo_apagado_no_nebuliza_en_modo_vpd);
  RUN_TEST(test_por_encima_de_la_maxima_la_niebla_no_pide);
  RUN_TEST(test_de_noche_vale_por_separado);
  RUN_TEST(test_las_consignas_admiten_el_modo_y_el_vpd);
  RUN_TEST(test_las_consignas_rechazan_lo_que_no_vale);
  RUN_TEST(test_un_firmware_anterior_lee_unas_consignas_que_entiende_y_regula_por_humedad);
  RUN_TEST(test_el_0_46_1_conserva_lo_demas_de_las_exactas);
  RUN_TEST(test_si_un_firmware_anterior_cambio_las_consignas_el_vpd_no_vuelve);
  RUN_TEST(test_un_vpd_guardado_que_no_vale_no_tira_lo_demas);
  RUN_TEST(test_las_de_noche_tambien_se_guardan_para_un_firmware_anterior);
  RUN_TEST(test_el_estado_dice_el_objetivo_efectivo_y_el_motivo);
  return UNITY_END();
}
