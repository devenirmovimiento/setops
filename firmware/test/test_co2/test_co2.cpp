// Válvula de CO2 (co2.h) con el lazo de verdad: cuándo dosifica y cada uno de sus cortes. Un ciclo por
// segundo.
#include <unity.h>

#include <string>

#include "api.h"
#include "co2.h"
#include "control.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;
ParamCo2& param = entradas.funciones.co2;

constexpr int CO2 = 0;
constexpr int LUZ = 1;
constexpr int EXTRACTOR_B = 2;
const Actuador ACT_CO2 = actuador_de_indice(SALIDAS_FIJAS + CO2);

uint32_t abierta_seguida = 0;
uint32_t cerrada_seguida = 0;
bool hubo_apertura = false;

const EstadoActuador& valvula() { return lazo->salidas().extras[CO2].estado; }

bool extrae() {
  return lazo->salidas().ventilador.encendido ||
         lazo->salidas().extras[EXTRACTOR_B].estado.encendido;
}

const EstadoActuador& paso(uint32_t t) {
  entradas.ahora_s = t;
  lazo->actualizar(entradas, consignas);
  // Lo que no puede pasar nunca, en todos los ciclos de todos los tests.
  if (valvula().encendido) {
    TEST_ASSERT_FALSE(extrae());
    TEST_ASSERT_FALSE(entradas.scd40_ok && entradas.co2_ppm >= CO2_TECHO_PPM);
    TEST_ASSERT_FALSE(entradas.en_pausa);
    if (abierta_seguida == 0 && hubo_apertura) {
      TEST_ASSERT_TRUE(cerrada_seguida >= static_cast<uint32_t>(CO2_PAUSA_MINIMA_S));
    }
    abierta_seguida++;
    cerrada_seguida = 0;
    hubo_apertura = true;
    TEST_ASSERT_TRUE(abierta_seguida <= static_cast<uint32_t>(CO2_PULSO_MAXIMO_S));
  } else {
    abierta_seguida = 0;
    cerrada_seguida++;
  }
  return valvula();
}

// Avanza `segundos` ciclos y devuelve cuántos ha estado abierta. Con `sube`, cada segundo abierta
// sube el CO2 y luego baja solo, como con plantas.
uint32_t avanzar(uint32_t segundos, bool sube = false) {
  uint32_t abierta = 0;
  for (uint32_t i = 0; i < segundos; i++) {
    const bool estaba = valvula().encendido;
    if (paso(entradas.ahora_s + 1).encendido) {
      abierta++;
      if (sube) entradas.co2_ppm = 760;
    } else if (sube && !estaba && entradas.co2_ppm > 700) {
      entradas.co2_ppm--;
    }
  }
  return abierta;
}

void espera(bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL_STRING(motivo, valvula().motivo);
  TEST_ASSERT_EQUAL(encendido, valvula().encendido);
}

void montar(bool instalada = true, const Co2Guardado& guardado = Co2Guardado()) {
  delete lazo;
  lazo = new LazoControl();
  ConfigExtraLazo extras[3];
  extras[CO2].id = "valvula";
  extras[CO2].funcion = Funcion::Co2;
  extras[CO2].instalada = instalada;
  extras[LUZ].id = "luz";
  extras[LUZ].funcion = Funcion::Luz;
  extras[EXTRACTOR_B].id = "extractor_b";
  extras[EXTRACTOR_B].funcion = Funcion::Extraccion;
  lazo->configurar_extras(extras, 3);
  lazo->restaurar_co2(guardado, 0);
  abierta_seguida = cerrada_seguida = 0;
  hubo_apertura = false;
  paso(0);
}

// Hasta justo después de abrir el primer pulso.
void dosificando() {
  avanzar(param.pausa_s);
  espera(true, motivo::CO2_BAJO);
}

void prueba(bool encendida) {
  entradas.prueba = encendida ? ACT_CO2 : Actuador::Ninguno;
  entradas.prueba_encendida = encendida;
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  consignas.regula_renovacion = false;
  consignas.regula_humedad = false;
  consignas.regula_temperatura = false;
  consignas.co2_maximo_ppm = 1200;
  consignas.co2_minimo_ppm = 800;
  entradas = EntradasControl();
  entradas.sht45_ok = true;
  entradas.temperatura_c = 22;
  entradas.humedad_pct = 60;
  entradas.scd40_ok = true;
  entradas.co2_ppm = 700;
  entradas.hora_valida = true;
  entradas.dia_local = 20000;
  entradas.minuto_del_dia = 12 * 60;  // la luz, de 8 a 20
  param.pulso_s = 5;
  param.pausa_s = 120;
  montar();
}

void tearDown() {}

// --- Cuándo dosifica ---

void test_dosifica_en_pulsos_por_debajo_del_minimo() {
  TEST_ASSERT_EQUAL(0, avanzar(119));
  espera(false, motivo::REPOSO);
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
  TEST_ASSERT_EQUAL(4, avanzar(5, true));
  espera(false, motivo::REPOSO);
  entradas.co2_ppm = 799;
  // Cerrada la pausa entera y otro pulso.
  TEST_ASSERT_EQUAL(0, avanzar(119));
  TEST_ASSERT_EQUAL(5, avanzar(10));
}

void test_en_el_minimo_o_sin_minimo_no_abre() {
  entradas.co2_ppm = 800;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::EN_CONSIGNA);
  consignas.co2_minimo_ppm = 0;
  entradas.co2_ppm = 400;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_REGULAR);
}

void test_llegar_al_minimo_cierra_a_medio_pulso() {
  dosificando();
  entradas.co2_ppm = 810;
  avanzar(1);
  espera(false, motivo::EN_CONSIGNA);
}

void test_los_topes_mandan_sobre_lo_guardado() {
  param.pulso_s = 600;
  param.pausa_s = 1;
  param.max_dia_s = 100000;
  consignas.co2_minimo_ppm = 9000;
  consignas.co2_maximo_ppm = 9999;
  // paso() comprueba el pulso y la pausa. Sube siempre, para que no se bloquee.
  uint32_t abierta = 0;
  for (int i = 0; i < 40000; i++) {
    const bool estaba = valvula().encendido;
    if (paso(entradas.ahora_s + 1).encendido) abierta++;
    if (valvula().encendido != estaba) entradas.co2_ppm = estaba ? 700 : 800;
  }
  TEST_ASSERT_TRUE(abierta > 1700);
  TEST_ASSERT_TRUE(abierta <= static_cast<uint32_t>(CO2_DIA_MAXIMO_S));
  espera(false, motivo::TOPE_DIARIO);
  // Ni un mínimo imposible lleva la caja más allá del mayor que se admite.
  entradas.dia_local++;
  entradas.co2_ppm = CO2_MINIMO_MAYOR_PPM;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
}

// --- Cortes ---

void test_por_encima_del_techo_no_abre_y_se_ventila() {
  consignas.co2_maximo_ppm = 5000;
  consignas.co2_minimo_ppm = 1200;
  dosificando();
  entradas.co2_ppm = CO2_TECHO_PPM + 1;
  avanzar(1);
  espera(false, motivo::CO2_ALTO);
  TEST_ASSERT_TRUE(lazo->salidas().ventilador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo::CO2_ALTO, lazo->salidas().ventilador.motivo);
  TEST_ASSERT_EQUAL(0, avanzar(500));
  // También en una prueba.
  prueba(true);
  TEST_ASSERT_EQUAL(0, avanzar(3));
  espera(false, motivo::CO2_ALTO);
  prueba(false);
  entradas.co2_ppm = CO2_TECHO_PPM - HISTERESIS_CO2_PPM - 1;
  avanzar(1);
  TEST_ASSERT_FALSE(lazo->salidas().ventilador.encendido);
}

void test_el_techo_ventila_con_el_maximo_apagado() {
  consignas.regula_co2 = false;
  entradas.co2_ppm = 1499;
  avanzar(1);
  TEST_ASSERT_FALSE(extrae());
  entradas.co2_ppm = 1501;
  avanzar(1);
  TEST_ASSERT_TRUE(extrae());
  // Sin válvula, con el máximo apagado no se ventila por CO2, como siempre.
  montar(false);
  avanzar(1);
  TEST_ASSERT_FALSE(extrae());
}

void test_sensor_caido_no_instalado_o_dudoso() {
  dosificando();
  entradas.scd40_ok = false;
  avanzar(1);
  espera(false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  entradas.scd40_ok = true;
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
  entradas.scd40_instalado = false;
  avanzar(1);
  espera(false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  entradas.scd40_instalado = true;
  entradas.co2_ppm = CO2_DUDOSO_PPM - 1;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::LECTURA_DUDOSA);
  entradas.co2_ppm = 700;
  entradas.co2_autocalibracion = true;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::LECTURA_DUDOSA);
  entradas.co2_autocalibracion = false;
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
}

void test_solo_con_la_luz_encendida_y_con_hora() {
  dosificando();
  entradas.minuto_del_dia = 20 * 60;
  avanzar(1);
  espera(false, motivo::SIN_LUZ);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  entradas.minuto_del_dia = 8 * 60;
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
  entradas.hora_valida = false;
  avanzar(1);
  espera(false, motivo::SIN_HORA);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  // En su horario, pero cortada por temperatura.
  entradas.hora_valida = true;
  entradas.temperatura_c = 36;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_LUZ);
}

void test_nunca_mientras_se_extrae() {
  dosificando();
  // La extracción a mano la cierra en ese mismo ciclo (lo comprueba paso()).
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Encendido;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::VENTILANDO);
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Auto;
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
  // La de un ventilador añadido, en prueba.
  entradas.prueba = actuador_de_indice(SALIDAS_FIJAS + EXTRACTOR_B);
  entradas.prueba_encendida = true;
  avanzar(1);
  espera(false, motivo::VENTILANDO);
}

void test_nunca_durante_la_renovacion_ni_si_toca() {
  consignas.regula_renovacion = true;
  consignas.renovacion_periodo_s = 300;
  consignas.renovacion_duracion_s = 200;
  montar();
  TEST_ASSERT_TRUE(extrae());
  TEST_ASSERT_EQUAL(0, avanzar(199));
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
  avanzar(100);
  espera(false, motivo::VENTILANDO);
  // Toca renovar pero los ventiladores no pueden (tiempo máximo agotado): tampoco abre.
  consignas.max_ventilador_s = 30;
  consignas.renovacion_duracion_s = 200;
  TEST_ASSERT_EQUAL(0, avanzar(60));
  TEST_ASSERT_FALSE(extrae());
  espera(false, motivo::VENTILANDO);
}

void test_sin_extraccion_que_usar_no_abre() {
  entradas.ventilador_instalado = false;
  delete lazo;
  lazo = new LazoControl();
  ConfigExtraLazo extra;
  extra.id = "valvula";
  extra.funcion = Funcion::Co2;
  lazo->configurar_extras(&extra, 1);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_EXTRACCION);
  // Con el ventilador apagado a mano, tampoco.
  entradas.ventilador_instalado = true;
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Apagado;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_EXTRACCION);
}

void test_tope_diario_hasta_el_dia_siguiente() {
  param.pulso_s = 10;
  param.max_dia_s = 25;
  TEST_ASSERT_EQUAL(20, avanzar(5000, true));
  entradas.co2_ppm = 700;
  avanzar(1);
  espera(false, motivo::TOPE_DIARIO);
  TEST_ASSERT_TRUE(lazo->co2().tope_alcanzado(param, entradas.ahora_s));
  // El tope sobrevive a un reinicio.
  const Co2Guardado guardado = lazo->co2().guardado();
  TEST_ASSERT_EQUAL(20, guardado.segundos);
  montar(true, co2_desde_texto(serializar_co2(guardado)));
  TEST_ASSERT_EQUAL(0, avanzar(5000));
  entradas.dia_local++;
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
}

void test_bloqueo_tras_cinco_pulsos_sin_subir() {
  uint32_t abierta = avanzar(5000);
  TEST_ASSERT_EQUAL(CO2_PULSOS_SIN_SUBIDA * param.pulso_s, abierta);
  espera(false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(valvula().sin_efecto);
  TEST_ASSERT_TRUE(lazo->co2().causa() == CausaCo2::SinEfecto);
  // Ni pasa solo, ni con otro día, ni con un reinicio, ni lo abre una prueba.
  entradas.dia_local++;
  montar(true, co2_desde_texto(serializar_co2(lazo->co2().guardado())));
  TEST_ASSERT_EQUAL(0, avanzar(5000));
  prueba(true);
  TEST_ASSERT_EQUAL(0, avanzar(3));
  espera(false, motivo::SIN_EFECTO);
  prueba(false);
  lazo->desbloquear_co2();
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
}

void test_cuatro_pulsos_y_uno_que_sube_vuelven_a_cero() {
  avanzar(120 + 4 * 125 - 10);
  TEST_ASSERT_EQUAL(4, lazo->co2().guardado().sin_subida);
  entradas.co2_ppm = 700 + CO2_SUBIDA_MINIMA_PPM;
  avanzar(1);
  TEST_ASSERT_EQUAL(0, lazo->co2().guardado().sin_subida);
  TEST_ASSERT_FALSE(lazo->co2().bloqueada());
}

void test_un_pulso_que_no_se_puede_comprobar_no_cuenta() {
  dosificando();
  avanzar(20);
  TEST_ASSERT_EQUAL(1, lazo->co2().guardado().sin_subida);
  TEST_ASSERT_EQUAL(0, lazo->co2().pulsos_sin_subida());
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Encendido;
  avanzar(1);
  TEST_ASSERT_EQUAL(0, lazo->co2().guardado().sin_subida);
}

void test_cerrada_al_arrancar_y_tras_cualquier_reinicio() {
  espera(false, motivo::REPOSO);
  dosificando();
  // Se reinicia con la válvula abierta: lo guardado ya contaba el pulso entero, y sin demostrar.
  Co2Guardado guardado = lazo->co2().guardado();
  TEST_ASSERT_EQUAL(5, guardado.segundos);
  TEST_ASSERT_EQUAL(1, guardado.sin_subida);
  montar(true, guardado);
  TEST_ASSERT_FALSE(valvula().encendido);
  TEST_ASSERT_EQUAL(0, avanzar(119));
  // Reinicios en bucle al abrir (la válvula tira la fuente): a los cinco se bloquea.
  for (int i = 1; i < CO2_PULSOS_SIN_SUBIDA; i++) {
    montar(true, lazo->co2().guardado());
    dosificando();
  }
  montar(true, lazo->co2().guardado());
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::SIN_EFECTO);
}

void test_lo_guardado_ilegible_o_sin_guardar_bloquea() {
  for (const char* malo : {"ilegible", "{}", "[]", "{\"causa\":9,\"seg\":0,\"dia\":0,\"sin\":0}",
                           "{\"causa\":0,\"seg\":-1,\"dia\":0,\"sin\":0}"}) {
    TEST_ASSERT_TRUE_MESSAGE(co2_desde_texto(malo).causa == CausaCo2::Ilegible, malo);
  }
  TEST_ASSERT_TRUE(co2_desde_texto("") == Co2Guardado());
  dosificando();
  lazo->co2_no_guardado(entradas.ahora_s);
  espera(false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  TEST_ASSERT_TRUE(lazo->co2().causa() == CausaCo2::Ilegible);
}

void test_cerrada_en_pausa_y_fuera_de_servicio() {
  dosificando();
  entradas.en_pausa = true;
  avanzar(1);
  espera(false, motivo::PAUSA);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  entradas.en_pausa = false;
  avanzar(1);
  espera(true, motivo::CO2_BAJO);
  entradas.fuera_de_servicio = true;
  avanzar(1);
  espera(false, motivo::FUERA_DE_SERVICIO);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
}

void test_sin_montar_no_abre() {
  montar(false);
  TEST_ASSERT_EQUAL(0, avanzar(1000));
  espera(false, motivo::NO_INSTALADO);
}

// --- Prueba de salidas y modo manual ---

void test_la_prueba_dos_segundos_y_cuenta() {
  TEST_ASSERT_EQUAL(2, prueba_maxima_funcion_s(Funcion::Co2));
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Co2, 2, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Co2, 3, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Co2, 1, 2));
  consignas.co2_minimo_ppm = 0;
  // Hasta la pausa del arranque, no.
  prueba(true);
  TEST_ASSERT_EQUAL(0, avanzar(119));
  avanzar(1);
  espera(true, motivo::PRUEBA);
  TEST_ASSERT_EQUAL(2, lazo->co2().guardado().segundos);
  // Aunque la prueba no terminara nunca.
  TEST_ASSERT_EQUAL(2, avanzar(100));
  prueba(false);
  TEST_ASSERT_TRUE(lazo->co2().segundos_hoy(entradas.ahora_s) >= 2);
  // Y el lazo espera la pausa entera después de una prueba.
  consignas.co2_minimo_ppm = 800;
  TEST_ASSERT_TRUE(valvula().bloqueo_restante_s > 0);
  avanzar(200);
  // Fuera de servicio también se puede probar; en pausa de mantenimiento, no.
  entradas.fuera_de_servicio = true;
  avanzar(200);
  prueba(true);
  avanzar(1);
  espera(true, motivo::PRUEBA);
  entradas.en_pausa = true;
  avanzar(1);
  TEST_ASSERT_FALSE(valvula().encendido);
}

void test_la_prueba_no_abre_extrayendo_ni_con_el_tope_gastado() {
  avanzar(200);
  entradas.co2_ppm = 900;
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Encendido;
  avanzar(200);
  prueba(true);
  TEST_ASSERT_EQUAL(0, avanzar(2));
  espera(false, motivo::VENTILANDO);
  entradas.manual.modo[INDICE_VENTILADOR] = ModoManual::Auto;
  param.max_dia_s = 1;
  TEST_ASSERT_EQUAL(0, avanzar(2));
}

void test_sin_modo_manual() {
  TEST_ASSERT_FALSE(funcion_regulable(Funcion::Co2));
  entradas.co2_ppm = 900;
  for (ModoManual& modo : entradas.manual.modo) modo = ModoManual::Encendido;
  TEST_ASSERT_EQUAL(0, avanzar(1000));
}

// --- Avisos ---

void test_aviso_de_dos_mil_ppm() {
  entradas.co2_ppm = 2000;
  avanzar(1);
  TEST_ASSERT_FALSE(lazo->co2().peligro());
  entradas.co2_ppm = 2001;
  // En pausa, fuera de servicio y sin CO2 mínimo, igual.
  entradas.fuera_de_servicio = true;
  consignas.co2_minimo_ppm = 0;
  avanzar(1);
  TEST_ASSERT_TRUE(lazo->co2().peligro());
  const uint32_t desde = lazo->co2().peligro_desde_s();
  // Que caiga el sensor no lo quita.
  entradas.scd40_ok = false;
  avanzar(100);
  TEST_ASSERT_TRUE(lazo->co2().peligro());
  entradas.scd40_ok = true;
  entradas.co2_ppm = 1901;
  avanzar(1);
  TEST_ASSERT_TRUE(lazo->co2().peligro());
  TEST_ASSERT_EQUAL(desde, lazo->co2().peligro_desde_s());

  Instantanea foto;
  volcar_actuadores(lazo->salidas(), foto);
  foto.uptime_s = entradas.ahora_s;
  foto.hay_co2 = true;
  foto.co2 = lazo->co2();
  foto.co2_param = param;
  foto.co2_param.caudal_l_h = 60;
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  bool esta = false;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    esta = esta || (fallo["sensor"] == "valvula" && fallo["codigo"] == "co2_peligroso");
  }
  TEST_ASSERT_TRUE(esta);
  TEST_ASSERT_TRUE(d["co2"]["peligro"].as<bool>());
  TEST_ASSERT_TRUE(d["co2"]["litros_hoy"].is<double>());

  entradas.co2_ppm = 1900;
  avanzar(1);
  TEST_ASSERT_FALSE(lazo->co2().peligro());
}

void test_fallos_de_bloqueo_tope_sensor_y_hora() {
  Instantanea foto;
  volcar_actuadores(lazo->salidas(), foto);
  foto.hay_co2 = true;
  foto.co2_activo = true;
  foto.scd40_instalado = false;
  foto.uptime_s = 100;
  Co2Guardado guardado;
  guardado.causa = CausaCo2::SinEfecto;
  guardado.segundos = 1800;
  foto.co2.restaurar(guardado, 0);
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  std::string codigos;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    if (fallo["sensor"] == "valvula" || fallo["sensor"] == "hora") {
      codigos += std::string(fallo["codigo"].as<const char*>()) + " ";
    }
  }
  TEST_ASSERT_EQUAL_STRING("sin_hora sin_efecto tope_diario sin_sensor ", codigos.c_str());
  TEST_ASSERT_TRUE(d["co2"]["estado"] == "bloqueado");
  TEST_ASSERT_TRUE(d["co2"]["causa"] == "sin_efecto");
  TEST_ASSERT_TRUE(d["co2"]["litros_hoy"].isNull());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_dosifica_en_pulsos_por_debajo_del_minimo);
  RUN_TEST(test_en_el_minimo_o_sin_minimo_no_abre);
  RUN_TEST(test_llegar_al_minimo_cierra_a_medio_pulso);
  RUN_TEST(test_los_topes_mandan_sobre_lo_guardado);
  RUN_TEST(test_por_encima_del_techo_no_abre_y_se_ventila);
  RUN_TEST(test_el_techo_ventila_con_el_maximo_apagado);
  RUN_TEST(test_sensor_caido_no_instalado_o_dudoso);
  RUN_TEST(test_solo_con_la_luz_encendida_y_con_hora);
  RUN_TEST(test_nunca_mientras_se_extrae);
  RUN_TEST(test_nunca_durante_la_renovacion_ni_si_toca);
  RUN_TEST(test_sin_extraccion_que_usar_no_abre);
  RUN_TEST(test_tope_diario_hasta_el_dia_siguiente);
  RUN_TEST(test_bloqueo_tras_cinco_pulsos_sin_subir);
  RUN_TEST(test_cuatro_pulsos_y_uno_que_sube_vuelven_a_cero);
  RUN_TEST(test_un_pulso_que_no_se_puede_comprobar_no_cuenta);
  RUN_TEST(test_cerrada_al_arrancar_y_tras_cualquier_reinicio);
  RUN_TEST(test_lo_guardado_ilegible_o_sin_guardar_bloquea);
  RUN_TEST(test_cerrada_en_pausa_y_fuera_de_servicio);
  RUN_TEST(test_sin_montar_no_abre);
  RUN_TEST(test_la_prueba_dos_segundos_y_cuenta);
  RUN_TEST(test_la_prueba_no_abre_extrayendo_ni_con_el_tope_gastado);
  RUN_TEST(test_sin_modo_manual);
  RUN_TEST(test_aviso_de_dos_mil_ppm);
  RUN_TEST(test_fallos_de_bloqueo_tope_sensor_y_hora);
  return UNITY_END();
}
