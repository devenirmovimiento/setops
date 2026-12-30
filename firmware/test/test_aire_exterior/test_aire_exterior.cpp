// No ventilar por un máximo cuando el aire de fuera no lo bajaría (aire_exterior.h), con el lazo de
// verdad: qué se compara, qué se deja de encender y qué no cambia nunca. Un ciclo por segundo.
#include <unity.h>

#include <string>

#include "aire_exterior.h"
#include "api.h"
#include "co2.h"
#include "control.h"
#include "frio.h"
#include "secado.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

const EstadoActuador& ventilador() { return lazo->salidas().ventilador; }

const SalidasControl& paso(uint32_t t) {
  entradas.ahora_s = t;
  return lazo->actualizar(entradas, consignas);
}

// Avanza `segundos` ciclos y devuelve cuántos ha estado encendido el ventilador.
uint32_t avanzar(uint32_t segundos) {
  uint32_t encendido = 0;
  for (uint32_t i = 0; i < segundos; i++) {
    if (paso(entradas.ahora_s + 1).ventilador.encendido) encendido++;
  }
  return encendido;
}

void espera(const EstadoActuador& a, bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL_STRING(motivo, a.motivo);
  TEST_ASSERT_EQUAL(encendido, a.encendido);
}

void fuera(double temperatura_c, double humedad_pct) {
  entradas.exterior_ok = true;
  entradas.exterior_temperatura_c = temperatura_c;
  entradas.exterior_humedad_pct = humedad_pct;
}

// Dentro, 22 °C y 80 %: 15,5 g/m³. Fuera, 30 °C y 55 %: 16,7 g/m³, más húmedo en términos
// absolutos aunque su humedad relativa sea 25 puntos menor.
void fuera_mas_humedo() { fuera(30, 55); }
// 20 °C y 50 %: 8,6 g/m³.
void fuera_mas_seco() { fuera(20, 50); }

void montar(const ConfigExtraLazo* extras, int cuantas) {
  delete lazo;
  lazo = new LazoControl();
  if (cuantas > 0) lazo->configurar_extras(extras, cuantas);
  paso(0);
}

ConfigExtraLazo extra(const char* id, Funcion funcion) {
  ConfigExtraLazo e;
  e.id = id;
  e.funcion = funcion;
  return e;
}

// Lo que decide el lazo en un ciclo, para comparar dos lazos.
std::string decision(const SalidasControl& s) {
  std::string texto;
  const auto uno = [&](const EstadoActuador& a) {
    texto += a.encendido ? "1" : "0";
    texto += a.motivo;
    texto += ":" + std::to_string(a.bloqueo_restante_s) + (a.sin_efecto ? "!" : "") + " ";
  };
  uno(s.atomizador_a);
  uno(s.atomizador_b);
  uno(s.ventilador);
  uno(s.calentador);
  for (int i = 0; i < s.cuantas_extras; i++) uno(s.extras[i].estado);
  texto += s.humedad_maxima.sin_efecto ? "H" : "h";
  texto += s.temperatura_maxima.sin_efecto ? "T" : "t";
  return texto;
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  // 60 ± 5 % con máximo de 70 (vuelve al 65) y 21 ± 1,5 °C con máximo de 26 (vuelve a 24,5). Sin
  // renovación periódica, para que el ventilador solo encienda por ellos.
  consignas.humedad_objetivo_pct = 60;
  consignas.humedad_banda_pct = 5;
  consignas.humedad_maxima_pct = 70;
  consignas.temperatura_maxima_c = 26;
  consignas.regula_renovacion = false;
  entradas = EntradasControl();
  entradas.sht45_ok = true;
  entradas.temperatura_c = 22;
  entradas.humedad_pct = 62;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  montar(nullptr, 0);
}

void tearDown() {}

// --- La cuenta ---

void test_humedad_absoluta() {
  TEST_ASSERT_DOUBLE_WITHIN(0.1, 13.8, humedad_absoluta_g_m3(25, 60));
  TEST_ASSERT_DOUBLE_WITHIN(0.1, 17.3, humedad_absoluta_g_m3(20, 100));
  TEST_ASSERT_DOUBLE_WITHIN(0.2, 30.4, humedad_absoluta_g_m3(30, 100));
  TEST_ASSERT_DOUBLE_WITHIN(0.1, 4.8, humedad_absoluta_g_m3(0, 100));
  TEST_ASSERT_EQUAL_DOUBLE(0, humedad_absoluta_g_m3(25, 0));
  // Fuera de rango se recorta: nunca negativa ni por encima de la saturación.
  TEST_ASSERT_EQUAL_DOUBLE(0, humedad_absoluta_g_m3(25, -5));
  TEST_ASSERT_EQUAL_DOUBLE(humedad_absoluta_g_m3(25, 100), humedad_absoluta_g_m3(25, 120));
  // El aire caliente con poca humedad relativa lleva más agua que el templado con mucha.
  TEST_ASSERT_TRUE(humedad_absoluta_g_m3(30, 55) > humedad_absoluta_g_m3(22, 80));
}

void test_el_comparador_lleva_margen_e_histeresis() {
  ComparadorExterior c;
  TEST_ASSERT_FALSE(c.no_ayuda());
  // Hace falta que fuera sea al menos el margen mejor: 0,5 menos sí, 0,4 menos no.
  c.comparar(12.0, 11.5, 0.5, 0.5);
  TEST_ASSERT_FALSE(c.no_ayuda());
  c.comparar(12.0, 11.6, 0.5, 0.5);
  TEST_ASSERT_TRUE(c.no_ayuda());
  // Y para volver, la histéresis de más.
  c.comparar(12.0, 11.5, 0.5, 0.5);
  TEST_ASSERT_TRUE(c.no_ayuda());
  c.comparar(12.0, 11.1, 0.5, 0.5);
  TEST_ASSERT_TRUE(c.no_ayuda());
  c.comparar(12.0, 11.0, 0.5, 0.5);
  TEST_ASSERT_FALSE(c.no_ayuda());
  c.comparar(12.0, 14.0, 0.5, 0.5);
  TEST_ASSERT_TRUE(c.no_ayuda());
  c.olvidar();
  TEST_ASSERT_FALSE(c.no_ayuda());
}

// --- Humedad ---

void test_con_fuera_mas_humedo_en_absoluto_no_ventila_por_humedad() {
  fuera_mas_humedo();
  // Su humedad relativa es mucho menor que la de dentro: no es lo que se mira.
  TEST_ASSERT_TRUE(entradas.exterior_humedad_pct < 62);
  avanzar(10);
  espera(ventilador(), false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 80;
  TEST_ASSERT_EQUAL(0, avanzar(1));
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  TEST_ASSERT_EQUAL(0, ventilador().bloqueo_restante_s);
  // Pase el tiempo que pase: ni ventila ni lo cuenta como ciclos sin efecto.
  TEST_ASSERT_EQUAL(0, avanzar(3 * 3600));
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
  // Lo comparado sale en la decisión.
  const EstadoExterior& aire = lazo->salidas().aire_exterior;
  TEST_ASSERT_TRUE(aire.hay);
  TEST_ASSERT_DOUBLE_WITHIN(0.1, 16.7, aire.humedad_absoluta_g_m3);
  TEST_ASSERT_DOUBLE_WITHIN(0.1, 15.5, aire.interior_humedad_absoluta_g_m3);
  TEST_ASSERT_FALSE(aire.ventilar_seca);
  // Y los atomizadores siguen sin nebulizar por encima del máximo.
  TEST_ASSERT_FALSE(lazo->salidas().atomizador_a.encendido);
  // Al volver la humedad, en consigna.
  entradas.humedad_pct = 64;
  avanzar(1);
  espera(ventilador(), false, motivo::EN_CONSIGNA);
}

void test_con_fuera_mas_seco_ventila_como_siempre() {
  fuera_mas_seco();
  entradas.humedad_pct = 80;
  TEST_ASSERT_EQUAL(1, avanzar(1));
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_TRUE(lazo->salidas().aire_exterior.ventilar_seca);
  // Con su tiempo máximo y su pausa de siempre.
  TEST_ASSERT_EQUAL(899, avanzar(899));
  TEST_ASSERT_EQUAL(0, avanzar(1));
  espera(ventilador(), false, motivo::TIEMPO_MAXIMO);
}

void test_el_aire_de_fuera_cambia_con_histeresis() {
  entradas.humedad_pct = 80;  // 15,5 g/m³
  fuera(22, 77);              // 14,9: algo más que el margen
  avanzar(1);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
  fuera(22, 78);  // 15,1: ya no es el margen más seco
  avanzar(1);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  fuera(22, 76);  // 14,8: más seco, pero dentro de la histéresis
  avanzar(1);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  fuera(22, 74);  // 14,4: un gramo menos
  avanzar(1);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
}

// --- Temperatura ---

void test_con_fuera_mas_caliente_no_ventila_por_temperatura() {
  fuera(31, 30);
  entradas.temperatura_c = 28;
  TEST_ASSERT_EQUAL(0, avanzar(3600));
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  TEST_ASSERT_FALSE(lazo->salidas().temperatura_maxima.sin_efecto);
  TEST_ASSERT_FALSE(lazo->salidas().aire_exterior.ventilar_enfria);
  // Medio grado menos fuera no basta para volver (histéresis); un grado sí.
  fuera(27.4, 30);
  avanzar(1);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  fuera(27, 30);
  avanzar(1);
  espera(ventilador(), true, motivo::TEMPERATURA_ALTA);
}

void test_cada_maximo_mira_lo_suyo() {
  // Fuera más caliente pero más seco en absoluto (30 °C y 20 %: 6,1 g/m³): la humedad alta sí se
  // ventila y la temperatura alta no.
  fuera(30, 20);
  entradas.humedad_pct = 80;
  avanzar(1);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
  entradas.humedad_pct = 62;
  entradas.temperatura_c = 27;
  avanzar(1);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  // Con los dos altos, ventila por el que sí ayuda.
  entradas.humedad_pct = 80;
  avanzar(1);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
}

// --- Lo que no cambia nunca ---

void test_el_co2_alto_y_la_renovacion_ventilan_igual() {
  fuera_mas_humedo();
  entradas.exterior_temperatura_c = 35;
  entradas.humedad_pct = 80;
  entradas.temperatura_c = 28;
  avanzar(5);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  // CO2 por encima de su máximo: se extrae, y el motivo es el suyo.
  entradas.co2_ppm = consignas.co2_maximo_ppm + 1;
  avanzar(1);
  espera(ventilador(), true, motivo::CO2_ALTO);
  entradas.co2_ppm = 600;
  avanzar(1);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  // La renovación periódica: entera, a su hora.
  consignas.regula_renovacion = true;
  avanzar(1);
  espera(ventilador(), true, motivo::RENOVACION);
  const uint32_t duracion = static_cast<uint32_t>(consignas.renovacion_duracion_s);
  TEST_ASSERT_EQUAL(duracion - 1, avanzar(duracion - 1));
  avanzar(1);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  // Y esa ventilación no cuenta como un intento fallido de bajar el máximo.
  avanzar(4 * static_cast<uint32_t>(consignas.renovacion_periodo_s));
  TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
  TEST_ASSERT_FALSE(lazo->salidas().temperatura_maxima.sin_efecto);
}

void test_la_renovacion_se_hace_igual_que_sin_sensor_exterior() {
  // Dos lazos con renovación periódica y los dos máximos pasados: uno con el aire de fuera peor
  // y otro sin sensor y sin máximos. La renovación cae en los mismos segundos.
  consignas.regula_renovacion = true;
  Consignas sin_maximos = consignas;
  sin_maximos.humedad_maxima_pct = 0;
  sin_maximos.temperatura_maxima_c = 0;
  sin_maximos.regula_humedad = false;
  sin_maximos.regula_temperatura = false;
  consignas.regula_humedad = false;
  consignas.regula_temperatura = false;
  LazoControl otro;
  EntradasControl ciegas = entradas;
  fuera(35, 60);
  entradas.humedad_pct = ciegas.humedad_pct = 80;
  entradas.temperatura_c = ciegas.temperatura_c = 28;
  delete lazo;
  lazo = new LazoControl();
  for (uint32_t t = 0; t < 3 * 3600; t++) {
    ciegas.ahora_s = t;
    const bool sin_sensor = otro.actualizar(ciegas, sin_maximos).ventilador.encendido;
    TEST_ASSERT_EQUAL_MESSAGE(sin_sensor, paso(t).ventilador.encendido, "renovación");
  }
}

void test_el_techo_del_co2_para_plantas_ventila_igual() {
  ConfigExtraLazo valvula = extra("co2", Funcion::Co2);
  montar(&valvula, 1);
  consignas.regula_co2 = false;
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  avanzar(5);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  entradas.co2_ppm = CO2_TECHO_PPM + 1;
  avanzar(1);
  espera(ventilador(), true, motivo::CO2_ALTO);
}

void test_con_el_sensor_exterior_caido_todo_es_como_antes() {
  // Un lazo sin sensor exterior y otro con él caído (con su última lectura, la peor posible,
  // todavía en las entradas): deciden lo mismo en cada ciclo, sin_efecto incluido.
  LazoControl sin_sensor;
  EntradasControl ciegas = entradas;
  fuera(38, 99);
  entradas.exterior_ok = false;
  delete lazo;
  lazo = new LazoControl();
  bool ventilo = false;
  bool desistio = false;
  for (uint32_t t = 0; t < 4 * 3600; t++) {
    const double humedad = t < 60 ? 62 : t < 9000 ? 85 : 62;
    const double temperatura = t > 10000 && t < 12000 ? 29 : 22;
    entradas.humedad_pct = ciegas.humedad_pct = humedad;
    entradas.temperatura_c = ciegas.temperatura_c = temperatura;
    ciegas.ahora_s = t;
    const std::string antes = decision(sin_sensor.actualizar(ciegas, consignas));
    const std::string ahora = decision(paso(t));
    TEST_ASSERT_EQUAL_STRING(antes.c_str(), ahora.c_str());
    ventilo = ventilo || ventilador().encendido;
    desistio = desistio || lazo->salidas().humedad_maxima.sin_efecto;
    TEST_ASSERT_FALSE(lazo->salidas().aire_exterior.hay);
  }
  // Ha pasado de todo: ventilar a ciegas y dejar de insistir tras tres ciclos.
  TEST_ASSERT_TRUE(ventilo);
  TEST_ASSERT_TRUE(desistio);
}

void test_al_caerse_el_sensor_exterior_vuelve_a_ventilar_a_ciegas() {
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  avanzar(10);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
  entradas.exterior_ok = false;
  avanzar(1);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_FALSE(lazo->salidas().aire_exterior.hay);
  // Y al volver no arrastra lo de antes: decide con la lectura nueva.
  fuera_mas_seco();
  avanzar(1);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
}

void test_sin_el_sensor_principal_no_hay_comparacion() {
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  avanzar(5);
  entradas.sht45_ok = false;
  avanzar(1);
  espera(ventilador(), false, motivo::FALLO_SENSOR);
  TEST_ASSERT_FALSE(lazo->salidas().aire_exterior.hay);
}

void test_la_pausa_el_fuera_de_servicio_la_prueba_y_el_manual_mandan_igual() {
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  avanzar(5);
  entradas.en_pausa = true;
  avanzar(1);
  espera(ventilador(), false, motivo::PAUSA);
  entradas.en_pausa = false;
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(ventilador(), false, motivo::FUERA_DE_SERVICIO);
  entradas.fuera_de_servicio = false;
  entradas.prueba = Actuador::Ventilador;
  entradas.prueba_encendida = true;
  avanzar(1);
  espera(ventilador(), true, motivo::PRUEBA);
  entradas.prueba = Actuador::Ninguno;
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Encendido;
  avanzar(1);
  espera(ventilador(), true, motivo::MANUAL);
}

void test_los_ventiladores_anadidos_comparten_la_decision() {
  ConfigExtraLazo otro = extra("extractor_b", Funcion::Extraccion);
  montar(&otro, 1);
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  avanzar(5);
  espera(lazo->salidas().extras[0].estado, false, motivo::EXTERIOR_NO_AYUDA);
  fuera_mas_seco();
  avanzar(1);
  espera(lazo->salidas().extras[0].estado, true, motivo::HUMEDAD_ALTA);
}

// --- Deshumidificador y frío: entran directamente, con sus protecciones ---

void test_ventilar_primero_pasa_directamente_a_secar_con_sus_pausas_y_topes() {
  ConfigExtraLazo secador = extra("deshumidificador", Funcion::Secado);
  montar(&secador, 1);
  ParamSecado& param = entradas.funciones.secado;
  TEST_ASSERT_TRUE(param.orden == OrdenSecado::VentilarPrimero);
  const auto seca = [] { return lazo->salidas().extras[0].estado; };
  const auto contar = [&](uint32_t segundos) {
    uint32_t encendido = 0;
    for (uint32_t i = 0; i < segundos; i++) {
      paso(entradas.ahora_s + 1);
      if (seca().encendido) encendido++;
      // Sin ventilar ni un segundo por la humedad.
      TEST_ASSERT_FALSE(ventilador().encendido);
    }
    return encendido;
  };
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  // El compresor descansa sus 3 min desde el arranque, también entrando directamente.
  TEST_ASSERT_EQUAL(0, contar(SECADO_REPOSO_COMPRESOR_S - 1));
  espera(seca(), false, motivo::REPOSO);
  TEST_ASSERT_EQUAL(1, contar(1));
  espera(seca(), true, motivo::HUMEDAD_ALTA);
  // Su tiempo máximo y su pausa, los de sus parámetros.
  const uint32_t maximo = static_cast<uint32_t>(param.max_s);
  const uint32_t pausa = static_cast<uint32_t>(param.pausa_s);
  TEST_ASSERT_EQUAL(maximo - 1, contar(maximo - 1));
  TEST_ASSERT_EQUAL(0, contar(1));
  espera(seca(), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(0, contar(pausa - 1));
  TEST_ASSERT_EQUAL(1, contar(1));
  // Si baja y vuelve a subir enseguida, otra vez los 3 min de reposo.
  entradas.humedad_pct = 64;
  contar(1);
  espera(seca(), false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 80;
  TEST_ASSERT_EQUAL(0, contar(SECADO_REPOSO_COMPRESOR_S - 1));
  TEST_ASSERT_EQUAL(1, contar(1));
  // Los topes valen aunque lo guardado no.
  param.max_s = 99999;
  param.pausa_s = 0;
  entradas.humedad_pct = 64;
  contar(SECADO_PAUSA_MINIMA_S);
  entradas.humedad_pct = 80;
  uint32_t seguidos = 0;
  uint32_t mas_largo = 0;
  for (int i = 0; i < 3 * SECADO_MAX_MAXIMO_S; i++) {
    seguidos = contar(1) == 1 ? seguidos + 1 : 0;
    if (seguidos > mas_largo) mas_largo = seguidos;
  }
  TEST_ASSERT_TRUE(mas_largo <= static_cast<uint32_t>(SECADO_MAX_MAXIMO_S));
  // Con calor de más no seca (su protección), y tampoco se ventila por la humedad.
  param = ParamSecado();
  entradas.humedad_pct = 64;
  contar(SECADO_PAUSA_MINIMA_S * 10);
  entradas.humedad_pct = 80;
  contar(1);
  espera(seca(), true, motivo::HUMEDAD_ALTA);
  entradas.temperatura_c = 27;
  entradas.exterior_temperatura_c = 35;
  entradas.exterior_humedad_pct = 60;
  paso(entradas.ahora_s + 1);
  espera(seca(), false, motivo::SOBRETEMPERATURA);
  espera(ventilador(), false, motivo::EXTERIOR_NO_AYUDA);
}

void test_si_fuera_pasa_a_ser_mas_seco_se_vuelve_a_ventilar_primero() {
  ConfigExtraLazo secador = extra("deshumidificador", Funcion::Secado);
  montar(&secador, 1);
  fuera_mas_humedo();
  entradas.humedad_pct = 80;
  avanzar(SECADO_REPOSO_COMPRESOR_S + 5);
  espera(lazo->salidas().extras[0].estado, true, motivo::HUMEDAD_ALTA);
  fuera_mas_seco();
  avanzar(1);
  espera(lazo->salidas().extras[0].estado, false, motivo::VENTILANDO);
  espera(ventilador(), true, motivo::HUMEDAD_ALTA);
}

void test_sin_deshumidificador_ni_frio_no_se_enciende_nada_por_el_maximo() {
  ConfigExtraLazo extras[2] = {extra("luz", Funcion::Luz), extra("aire", Funcion::Recirculacion)};
  montar(extras, 2);
  entradas.funciones.recirculacion.periodo_s = 86400;
  entradas.funciones.recirculacion.duracion_s = 1;
  avanzar(600);
  fuera(35, 70);
  entradas.humedad_pct = 80;
  entradas.temperatura_c = 28;
  for (int i = 0; i < 3600; i++) {
    const SalidasControl& s = paso(entradas.ahora_s + 1);
    TEST_ASSERT_FALSE(s.ventilador.encendido);
    TEST_ASSERT_FALSE(s.atomizador_a.encendido || s.atomizador_b.encendido);
    TEST_ASSERT_FALSE(s.calentador.encendido);
    // La recirculación solo acompaña a una extracción por un máximo: sin ella, tampoco.
    TEST_ASSERT_FALSE(s.extras[1].estado.encendido);
  }
}

void test_ventilar_primero_pasa_directamente_a_enfriar_con_sus_pausas_y_topes() {
  ConfigExtraLazo aparato = extra("frio", Funcion::Frio);
  aparato.compresor = true;
  montar(&aparato, 1);
  ParamFrio& param = entradas.funciones.frio;
  TEST_ASSERT_TRUE(param.orden == OrdenFrio::VentilarPrimero);
  const auto enfria = [] { return lazo->salidas().extras[0].estado; };
  const auto contar = [&](uint32_t segundos) {
    uint32_t encendido = 0;
    for (uint32_t i = 0; i < segundos; i++) {
      paso(entradas.ahora_s + 1);
      if (enfria().encendido) encendido++;
      TEST_ASSERT_FALSE(ventilador().encendido);
      TEST_ASSERT_FALSE(enfria().encendido && lazo->salidas().calentador.encendido);
    }
    return encendido;
  };
  fuera(31, 40);
  entradas.temperatura_c = 28;
  // El compresor descansa sus 3 min desde el arranque, también entrando directamente.
  TEST_ASSERT_EQUAL(0, contar(FRIO_REPOSO_COMPRESOR_S - 1));
  espera(enfria(), false, motivo::REPOSO);
  TEST_ASSERT_EQUAL(1, contar(1));
  espera(enfria(), true, motivo::TEMPERATURA_ALTA);
  // Su tiempo máximo y su pausa.
  const uint32_t maximo = static_cast<uint32_t>(param.max_s);
  const uint32_t pausa = static_cast<uint32_t>(param.pausa_s);
  TEST_ASSERT_EQUAL(maximo - 1, contar(maximo - 1));
  TEST_ASSERT_EQUAL(0, contar(1));
  espera(enfria(), false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(0, contar(pausa - 1));
  TEST_ASSERT_EQUAL(1, contar(1));
  // El mínimo encendido del compresor: aunque la temperatura vuelva, no para antes de 2 min.
  entradas.temperatura_c = 22;
  contar(1);
  espera(enfria(), true, motivo::MINIMO_COMPRESOR);
  TEST_ASSERT_EQUAL(FRIO_MINIMO_ENCENDIDO_S - 2, contar(FRIO_MINIMO_ENCENDIDO_S - 2));
  contar(1);
  TEST_ASSERT_FALSE(enfria().encendido);
  // Y otra vez los 3 min parado antes de volver a arrancar.
  entradas.temperatura_c = 28;
  TEST_ASSERT_EQUAL(0, contar(FRIO_REPOSO_COMPRESOR_S - 1));
  TEST_ASSERT_EQUAL(1, contar(1));
  // El suelo fijo sigue mandando.
  entradas.temperatura_c = FRIO_SUELO_C;
  contar(FRIO_MINIMO_ENCENDIDO_S + 5);
  TEST_ASSERT_FALSE(enfria().encendido);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_humedad_absoluta);
  RUN_TEST(test_el_comparador_lleva_margen_e_histeresis);
  RUN_TEST(test_con_fuera_mas_humedo_en_absoluto_no_ventila_por_humedad);
  RUN_TEST(test_con_fuera_mas_seco_ventila_como_siempre);
  RUN_TEST(test_el_aire_de_fuera_cambia_con_histeresis);
  RUN_TEST(test_con_fuera_mas_caliente_no_ventila_por_temperatura);
  RUN_TEST(test_cada_maximo_mira_lo_suyo);
  RUN_TEST(test_el_co2_alto_y_la_renovacion_ventilan_igual);
  RUN_TEST(test_la_renovacion_se_hace_igual_que_sin_sensor_exterior);
  RUN_TEST(test_el_techo_del_co2_para_plantas_ventila_igual);
  RUN_TEST(test_con_el_sensor_exterior_caido_todo_es_como_antes);
  RUN_TEST(test_al_caerse_el_sensor_exterior_vuelve_a_ventilar_a_ciegas);
  RUN_TEST(test_sin_el_sensor_principal_no_hay_comparacion);
  RUN_TEST(test_la_pausa_el_fuera_de_servicio_la_prueba_y_el_manual_mandan_igual);
  RUN_TEST(test_los_ventiladores_anadidos_comparten_la_decision);
  RUN_TEST(test_ventilar_primero_pasa_directamente_a_secar_con_sus_pausas_y_topes);
  RUN_TEST(test_si_fuera_pasa_a_ser_mas_seco_se_vuelve_a_ventilar_primero);
  RUN_TEST(test_sin_deshumidificador_ni_frio_no_se_enciende_nada_por_el_maximo);
  RUN_TEST(test_ventilar_primero_pasa_directamente_a_enfriar_con_sus_pausas_y_topes);
  return UNITY_END();
}
