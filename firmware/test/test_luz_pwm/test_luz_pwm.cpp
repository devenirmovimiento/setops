// Luz regulada por PWM (brillo, amanecer y atardecer), su corte por temperatura alta, la potencia
// propia de cada ventilador añadido y el reparto de los canales PWM. El corte solo apaga: nada de
// lo de aquí enciende una luz fuera de su horario.
#include <unity.h>

#include <cstring>
#include <string>
#include <vector>

#include <ArduinoJson.h>

#include "api.h"
#include "composicion.h"
#include "control.h"
#include "estado.h"
#include "funciones.h"
#include "hora.h"
#include "prueba.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

constexpr int LUZ = 0;
constexpr int VENTILADOR_2 = 1;
constexpr int AIRE = 2;
const Actuador ACT_LUZ = actuador_de_indice(SALIDAS_FIJAS + LUZ);

void configurar(bool regulable, bool calienta) {
  ConfigExtraLazo extras[3];
  extras[LUZ].id = "luz_1";
  extras[LUZ].funcion = Funcion::Luz;
  extras[LUZ].regulable = regulable;
  extras[LUZ].calienta = calienta;
  extras[VENTILADOR_2].id = "ventilador_2";
  extras[VENTILADOR_2].funcion = Funcion::Extraccion;
  extras[VENTILADOR_2].regulable = regulable;
  extras[AIRE].id = "aire";
  extras[AIRE].funcion = Funcion::Recirculacion;
  extras[AIRE].regulable = regulable;
  lazo->configurar_extras(extras, 3);
}

const SalidasControl& ciclo(uint32_t ahora_s) {
  entradas.ahora_s = ahora_s;
  return lazo->actualizar(entradas, consignas);
}

const ActuadorExtra& luz(const SalidasControl& s) { return s.extras[LUZ]; }

void espera_luz(const SalidasControl& s, bool encendida, const char* motivo, int potencia) {
  TEST_ASSERT_EQUAL(encendida, luz(s).estado.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo, luz(s).estado.motivo);
  TEST_ASSERT_EQUAL(potencia, luz(s).potencia_pct);
}

void a_las(int minuto, int segundo = 0) {
  entradas.hora_valida = true;
  entradas.minuto_del_dia = minuto;
  entradas.segundo_del_minuto = segundo;
}

bool combinar(const char* json, const Composicion& actual, uint8_t activas_bajo, Composicion& nueva,
              std::vector<DetalleError>& errores) {
  JsonDocument d;
  deserializeJson(d, json);
  uint8_t bajo = 0;
  errores.clear();
  return combinar_composicion(actual, activas_bajo, d.as<JsonObjectConst>(), nueva, bajo, errores);
}

bool poner(const char* json, const Funciones& actuales, Funciones& nuevas,
           std::vector<DetalleError>& errores) {
  JsonDocument d;
  deserializeJson(d, json);
  errores.clear();
  return combinar_funciones(actuales, d.as<JsonObjectConst>(), consignas, nuevas, errores);
}

// Una caja con luz, segundo ventilador y recirculación, los tres con MOSFET.
Composicion con_extras() {
  Composicion c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{"
      "\"luz_1\":{\"funcion\":\"luz\",\"pin\":13,\"conmutador\":\"mosfet\"},"
      "\"ventilador_2\":{\"funcion\":\"extraccion\",\"pin\":14,\"conmutador\":\"mosfet\"},"
      "\"aire\":{\"funcion\":\"recirculacion\",\"pin\":16,\"conmutador\":\"mosfet\"}}}",
      Composicion(), 0, c, errores));
  return c;
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  delete lazo;
  lazo = new LazoControl();
  configurar(true, false);
  entradas = EntradasControl();
  entradas.sht45_ok = true;
  entradas.temperatura_c = 22;
  entradas.humedad_pct = 90;
  a_las(12 * 60);
}

void tearDown() {}

// --- Brillo y rampa ---

void test_brillo_y_rampa_dentro_del_tramo() {
  HorarioLuz h;  // de 08:00 a 20:00
  TEST_ASSERT_EQUAL(100, brillo_luz_pct(h, 8 * 3600));
  h.brillo_pct = 60;
  h.rampa_min = 30;
  TEST_ASSERT_EQUAL(0, brillo_luz_pct(h, 8 * 3600 - 1));
  TEST_ASSERT_EQUAL(1, brillo_luz_pct(h, 8 * 3600));
  TEST_ASSERT_EQUAL(30, brillo_luz_pct(h, 8 * 3600 + 15 * 60));
  // Dentro de un minuto también sube: 2 % por minuto.
  TEST_ASSERT_EQUAL(31, brillo_luz_pct(h, 8 * 3600 + 15 * 60 + 30));
  TEST_ASSERT_EQUAL(60, brillo_luz_pct(h, 8 * 3600 + 30 * 60));
  TEST_ASSERT_EQUAL(60, brillo_luz_pct(h, 14 * 3600));
  TEST_ASSERT_EQUAL(30, brillo_luz_pct(h, 20 * 3600 - 15 * 60));
  TEST_ASSERT_EQUAL(1, brillo_luz_pct(h, 20 * 3600 - 1));
  TEST_ASSERT_EQUAL(0, brillo_luz_pct(h, 20 * 3600));
  TEST_ASSERT_EQUAL(0, brillo_luz_pct(h, -60));
}

void test_la_rampa_cruza_la_medianoche_y_se_acorta_si_no_cabe() {
  HorarioLuz h;
  h.encender_min = 23 * 60 + 50;
  h.apagar_min = 10;  // 20 min de tramo
  h.rampa_min = 120;
  TEST_ASSERT_EQUAL(50, brillo_luz_pct(h, 23 * 3600 + 55 * 60));
  TEST_ASSERT_EQUAL(100, brillo_luz_pct(h, 0));
  TEST_ASSERT_EQUAL(50, brillo_luz_pct(h, 5 * 60));
  for (int s = 0; s < 86400; s += 7) {
    int brillo = brillo_luz_pct(h, s);
    TEST_ASSERT_TRUE(brillo >= 0 && brillo <= 100);
    TEST_ASSERT_EQUAL(luz_dentro(h, s / 60), brillo > 0);
  }
}

void test_el_lazo_no_enciende_una_luz_siempre_apagada() {
  a_las(12 * 60);
  espera_luz(ciclo(1), true, motivo::HORARIO, 100);
  entradas.funciones.luz.apagada = true;
  espera_luz(ciclo(2), false, motivo::FUERA_DE_HORARIO, 0);
  for (int m = 0; m < MINUTOS_DIA; m++) {
    a_las(m);
    espera_luz(ciclo(3 + m * 60), false, motivo::FUERA_DE_HORARIO, 0);
  }
}

void test_el_lazo_lleva_la_luz_regulada_a_su_brillo() {
  entradas.funciones.luz.brillo_pct = 60;
  entradas.funciones.luz.rampa_min = 30;
  espera_luz(ciclo(0), true, motivo::HORARIO, 60);
  a_las(8 * 60 + 15);
  espera_luz(ciclo(1), true, motivo::HORARIO, 30);
  a_las(8 * 60 + 15, 30);
  espera_luz(ciclo(2), true, motivo::HORARIO, 31);
  a_las(7 * 60);
  espera_luz(ciclo(3), false, motivo::FUERA_DE_HORARIO, 0);
}

void test_una_luz_sin_pwm_va_todo_o_nada() {
  configurar(false, false);
  entradas.funciones.luz.brillo_pct = 40;
  entradas.funciones.luz.rampa_min = 60;
  a_las(8 * 60 + 1);
  espera_luz(ciclo(0), true, motivo::HORARIO, 100);
}

// --- Corte por temperatura ---

void test_el_corte_apaga_la_luz_con_histeresis() {
  entradas.funciones.luz.corte_c = 30;
  entradas.temperatura_c = 30.0;
  espera_luz(ciclo(0), true, motivo::HORARIO, 100);
  entradas.temperatura_c = 30.1;
  espera_luz(ciclo(1), false, motivo::SOBRETEMPERATURA, 0);
  entradas.temperatura_c = 28.5;
  espera_luz(ciclo(2), false, motivo::SOBRETEMPERATURA, 0);
  entradas.temperatura_c = 28.0;
  espera_luz(ciclo(3), true, motivo::HORARIO, 100);
}

void test_el_corte_vale_tambien_sin_pwm_y_en_pausa() {
  configurar(false, false);
  entradas.en_pausa = true;
  espera_luz(ciclo(0), true, motivo::HORARIO, 100);
  entradas.temperatura_c = 35.1;
  espera_luz(ciclo(1), false, motivo::SOBRETEMPERATURA, 0);
}

void test_el_corte_no_pasa_nunca_de_35_grados() {
  // Aunque llegara un ajuste imposible: el tope es fijo.
  entradas.funciones.luz.corte_c = 60;
  entradas.temperatura_c = 35.0;
  espera_luz(ciclo(0), true, motivo::HORARIO, 100);
  entradas.temperatura_c = 35.1;
  espera_luz(ciclo(1), false, motivo::SOBRETEMPERATURA, 0);

  Funciones nuevas;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(poner("{\"luz\":{\"corte_c\":36}}", Funciones(), nuevas, errores));
  TEST_ASSERT_EQUAL_STRING("luz.corte_c", errores[0].campo.c_str());
  TEST_ASSERT_TRUE(poner("{\"luz\":{\"corte_c\":35}}", Funciones(), nuevas, errores));
}

void test_el_corte_nunca_enciende_fuera_de_horario() {
  a_las(2 * 60);
  const double temperaturas[] = {22, 36, 34, 33, 20, 40, 10};
  uint32_t t = 0;
  for (double temperatura : temperaturas) {
    entradas.temperatura_c = temperatura;
    const SalidasControl& s = ciclo(t++);
    espera_luz(s, false, motivo::FUERA_DE_HORARIO, 0);
    TEST_ASSERT_FALSE(luz(s).corte);
  }
}

void test_sin_sht45_se_apaga_solo_la_luz_que_calienta() {
  entradas.sht45_ok = false;
  espera_luz(ciclo(0), true, motivo::HORARIO, 100);
  configurar(true, true);
  espera_luz(ciclo(1), false, motivo::FALLO_SENSOR, 0);
  entradas.sht45_ok = true;
  espera_luz(ciclo(2), true, motivo::HORARIO, 100);
}

void test_si_el_sensor_cae_con_la_luz_cortada_sigue_cortada() {
  entradas.temperatura_c = 36;
  ciclo(0);
  entradas.sht45_ok = false;
  entradas.temperatura_c = 0;
  espera_luz(ciclo(1), false, motivo::SOBRETEMPERATURA, 0);
  entradas.sht45_ok = true;
  entradas.temperatura_c = 25;
  espera_luz(ciclo(2), true, motivo::HORARIO, 100);
}

void test_el_corte_manda_tambien_en_la_prueba() {
  entradas.funciones.luz.brillo_pct = 45;
  entradas.funciones.luz.rampa_min = 30;
  a_las(2 * 60);
  entradas.prueba = ACT_LUZ;
  entradas.prueba_encendida = true;
  // De madrugada y sin rampa: el brillo de día.
  espera_luz(ciclo(0), true, motivo::PRUEBA, 45);
  entradas.temperatura_c = 35.5;
  espera_luz(ciclo(1), false, motivo::SOBRETEMPERATURA, 0);
}

void test_una_luz_que_calienta_se_prueba_cinco_segundos() {
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Luz, 10, 1));
  TEST_ASSERT_FALSE(prueba_valida(Funcion::Luz, 6, 1, true));
  TEST_ASSERT_TRUE(prueba_valida(Funcion::Luz, 5, 1, true));
  PruebaSalidas prueba;
  TEST_ASSERT_TRUE(prueba.pedir(ACT_LUZ, Funcion::Luz, 6, 1, 1000, EstadoActuador(), false, true) ==
                   ResultadoPrueba::Invalida);
}

void test_el_corte_va_en_fallos_y_el_brillo_en_el_estado() {
  entradas.funciones.luz.brillo_pct = 70;
  ciclo(5);
  Instantanea foto;
  foto.hora.poner(1764590400, 0, CambioHora(), 0);
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_EQUAL(70, d["actuadores"]["luz_1"]["potencia_pct"].as<int>());
  auto fallo = [](const JsonDocument& estado) {
    for (JsonObjectConst f : estado["fallos"].as<JsonArrayConst>()) {
      if (f["sensor"] == "luz_1") return f;
    }
    return JsonObjectConst();
  };
  TEST_ASSERT_TRUE(fallo(d).isNull());

  entradas.temperatura_c = 36;
  ciclo(9);
  ciclo(12);
  volcar_actuadores(lazo->salidas(), foto);
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_EQUAL(0, d["actuadores"]["luz_1"]["potencia_pct"].as<int>());
  TEST_ASSERT_EQUAL_STRING("sobretemperatura", d["actuadores"]["luz_1"]["motivo"]);
  TEST_ASSERT_EQUAL_STRING("sobretemperatura", fallo(d)["codigo"]);
  TEST_ASSERT_EQUAL(9, fallo(d)["desde_s"].as<int>());
}

void test_segundo_del_minuto() {
  RelojPared reloj;
  TEST_ASSERT_EQUAL(0, reloj.segundo_del_minuto(10));
  reloj.poner(1764590400 + 42, -90, CambioHora(), 100);
  TEST_ASSERT_EQUAL(42, reloj.segundo_del_minuto(100));
  TEST_ASSERT_EQUAL(2, reloj.segundo_del_minuto(120));
}

// --- Potencia de cada ventilador ---

void test_cada_ventilador_gira_a_la_suya() {
  Funciones f;
  TEST_ASSERT_TRUE(ajustar_potencias(con_extras(), 100, f));
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(
      poner("{\"potencias\":{\"ventilador_2\":40,\"aire\":65}}", f, entradas.funciones, errores));
  entradas.ventilador_potencia_pct = 80;
  // Al arrancar toca renovación y recirculación.
  const SalidasControl& s = ciclo(0);
  TEST_ASSERT_EQUAL(80, s.ventilador_potencia_pct);
  TEST_ASSERT_EQUAL(40, s.extras[VENTILADOR_2].potencia_pct);
  TEST_ASSERT_EQUAL(65, s.extras[AIRE].potencia_pct);
  // Sin PWM, al 100 %.
  configurar(false, false);
  const SalidasControl& fijo = ciclo(1);
  TEST_ASSERT_EQUAL(100, fijo.extras[VENTILADOR_2].potencia_pct);
  TEST_ASSERT_EQUAL(100, fijo.extras[AIRE].potencia_pct);
}

void test_la_potencia_unica_se_migra_a_todos() {
  // Lo que guardaba un firmware anterior.
  Funciones f;
  TEST_ASSERT_TRUE(funciones_desde_texto("{\"luz\":{\"encender_min\":60,\"apagar_min\":120}}", f));
  TEST_ASSERT_FALSE(f.hay_potencias);
  TEST_ASSERT_EQUAL(100, f.luz.brillo_pct);
  TEST_ASSERT_EQUAL(35, f.luz.corte_c);
  TEST_ASSERT_TRUE(ajustar_potencias(con_extras(), 55, f));
  TEST_ASSERT_EQUAL(2, f.cuantas_potencias);
  TEST_ASSERT_EQUAL(55, potencia_de(f, "ventilador_2"));
  TEST_ASSERT_EQUAL(55, potencia_de(f, "aire"));
  // Solo la primera vez: cambiar después la del ventilador de siempre no arrastra a las demás.
  TEST_ASSERT_FALSE(ajustar_potencias(con_extras(), 90, f));

  // Un ventilador nuevo sale al 100 % y el que se quita se olvida.
  Composicion c;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"aire\":null,"
                            "\"ventilador_3\":{\"funcion\":\"extraccion\",\"pin\":17}}}",
                            con_extras(), 0, c, errores));
  TEST_ASSERT_TRUE(ajustar_potencias(c, 90, f));
  TEST_ASSERT_EQUAL(2, f.cuantas_potencias);
  TEST_ASSERT_EQUAL(55, potencia_de(f, "ventilador_2"));
  TEST_ASSERT_EQUAL_STRING("ventilador_3", f.potencias[1].id);
  TEST_ASSERT_EQUAL(100, f.potencias[1].pct);
}

void test_potencias_ida_y_vuelta_y_lo_que_no_vale() {
  Funciones f;
  ajustar_potencias(con_extras(), 100, f);
  Funciones nuevas;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(poner("{\"potencias\":{\"aire\":30},"
                         "\"luz\":{\"brillo_pct\":35,\"rampa_min\":45,\"corte_c\":28}}",
                         f, nuevas, errores));
  Funciones leidas;
  TEST_ASSERT_TRUE(funciones_desde_texto(serializar_funciones_para_anterior(nuevas), leidas));
  TEST_ASSERT_TRUE(leidas == nuevas);

  const char* const malos[] = {
      "{\"potencias\":{\"aire\":25}}",     "{\"potencias\":{\"aire\":101}}",
      "{\"potencias\":{\"aire\":52}}",     "{\"potencias\":{\"aire\":null}}",
      "{\"potencias\":{\"ventilador\":50}}", "{\"potencias\":{\"luz_1\":50}}",
      "{\"potencias\":7}",                 "{\"luz\":{\"brillo_pct\":4}}",
      "{\"luz\":{\"brillo_pct\":101}}",    "{\"luz\":{\"rampa_min\":121}}",
      "{\"luz\":{\"corte_c\":19}}",
  };
  for (const char* malo : malos) {
    TEST_ASSERT_FALSE_MESSAGE(poner(malo, f, nuevas, errores), malo);
    TEST_ASSERT_EQUAL_MESSAGE(1, errores.size(), malo);
  }
}

void test_unas_potencias_guardadas_ilegibles_no_tiran_lo_demas() {
  Funciones f;
  TEST_ASSERT_TRUE(funciones_desde_texto(
      "{\"recirculacion\":{\"periodo_s\":900},"
      "\"potencias\":{\"aire\":\"x\",\"ID MALO\":50,\"ventilador_2\":45}}",
      f));
  TEST_ASSERT_EQUAL(900, f.recirculacion.periodo_s);
  TEST_ASSERT_EQUAL(1, f.cuantas_potencias);
  TEST_ASSERT_EQUAL(45, potencia_de(f, "ventilador_2"));
  TEST_ASSERT_EQUAL(100, potencia_de(f, "aire"));
}

// --- Reparto de los canales PWM ---

void test_la_luz_y_la_recirculacion_solo_se_regulan_si_lo_piden() {
  Composicion c = con_extras();
  TEST_ASSERT_FALSE(salida_con_pwm(c, 0, 4));  // luz_1
  TEST_ASSERT_TRUE(salida_con_pwm(c, 0, 5));   // ventilador_2, como siempre
  TEST_ASSERT_FALSE(salida_con_pwm(c, 0, 6));  // aire
  Composicion nueva;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"luz_1\":{\"pide_pwm\":true},\"aire\":{\"pide_pwm\":true},"
                            "\"ventilador_2\":{\"pide_pwm\":false}}}",
                            c, 0, nueva, errores));
  TEST_ASSERT_TRUE(salida_con_pwm(nueva, 0, 4));
  TEST_ASSERT_FALSE(salida_con_pwm(nueva, 0, 5));
  TEST_ASSERT_TRUE(salida_con_pwm(nueva, 0, 6));
}

void test_un_rele_no_recibe_pwm_aunque_lo_pida() {
  const char* const conmutadores[] = {
      "\"conmutador\":\"rele\"", "\"conmutador\":\"rele\",\"activo_bajo\":true",
      "\"conmutador\":\"ssr\"", "\"conmutador\":\"sin_declarar\"",
      "\"conmutador\":\"mosfet\",\"activo_bajo\":true"};
  for (const char* conmutador : conmutadores) {
    Composicion nueva;
    std::vector<DetalleError> errores;
    std::string json = std::string("{\"salidas\":{\"luz_1\":{\"pide_pwm\":true,") + conmutador +
                       "},\"ventilador\":{\"pide_pwm\":true,\"conmutador\":\"rele\"}}}";
    TEST_ASSERT_TRUE_MESSAGE(combinar(json.c_str(), con_extras(), 0, nueva, errores), conmutador);
    TEST_ASSERT_FALSE_MESSAGE(salida_con_pwm(nueva, 0, 4), conmutador);
    TEST_ASSERT_FALSE(salida_con_pwm(nueva, 0, INDICE_VENTILADOR));
  }
}

void test_sin_canales_libres_se_dice_quien_los_pide() {
  Composicion cuatro;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar(
      "{\"salidas\":{\"ventilador\":{\"conmutador\":\"mosfet\"},\"luz_1\":{\"pide_pwm\":true},"
      "\"aire\":{\"pide_pwm\":true}}}",
      con_extras(), 0, cuatro, errores));
  Composicion cinco;
  const char* const quinta =
      "{\"salidas\":{\"luz_2\":{\"funcion\":\"luz\",\"pin\":17,\"conmutador\":\"mosfet\","
      "\"pide_pwm\":true}}}";
  TEST_ASSERT_FALSE(combinar(quinta, cuatro, 0, cinco, errores));
  TEST_ASSERT_EQUAL(1, errores.size());
  TEST_ASSERT_EQUAL_STRING("salidas", errores[0].campo.c_str());
  TEST_ASSERT_TRUE(errores[0].motivo.find("ventilador, luz_1, ventilador_2, aire, luz_2") !=
                   std::string::npos);
  // Soltando uno, cabe.
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"aire\":{\"pide_pwm\":false}}}", cuatro, 0, cuatro, errores));
  TEST_ASSERT_TRUE(combinar(quinta, cuatro, 0, cinco, errores));
}

void test_pide_pwm_y_calienta_solo_donde_tienen_sentido() {
  Composicion nueva;
  std::vector<DetalleError> errores;
  TEST_ASSERT_FALSE(
      combinar("{\"salidas\":{\"calentador\":{\"pide_pwm\":true}}}", Composicion(), 0, nueva, errores));
  TEST_ASSERT_EQUAL_STRING("salidas.calentador.pide_pwm", errores[0].campo.c_str());
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"atomizador_a\":{\"pide_pwm\":true}}}", Composicion(), 0,
                             nueva, errores));
  TEST_ASSERT_FALSE(combinar("{\"salidas\":{\"ventilador\":{\"calienta\":true}}}", Composicion(), 0,
                             nueva, errores));
  TEST_ASSERT_EQUAL_STRING("salidas.ventilador.calienta", errores[0].campo.c_str());
}

void test_la_composicion_guardada_va_y_vuelve_y_la_antigua_no_cambia() {
  Composicion nueva;
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(combinar("{\"salidas\":{\"luz_1\":{\"pide_pwm\":true,\"calienta\":true},"
                            "\"ventilador\":{\"pide_pwm\":false}}}",
                            con_extras(), 0, nueva, errores));
  Composicion leida;
  TEST_ASSERT_TRUE(composicion_desde_texto(serializar_composicion(nueva), leida));
  TEST_ASSERT_TRUE(leida == nueva);
  TEST_ASSERT_TRUE(leida.salidas[4].calienta);
  TEST_ASSERT_FALSE(pide_pwm(leida.salidas[INDICE_VENTILADOR]));
  // Sin nada fuera de lo de fábrica se escribe como antes del 0.34.0.
  std::string antigua = serializar_composicion(con_extras());
  TEST_ASSERT_TRUE(antigua.find("pide_pwm") == std::string::npos);
  TEST_ASSERT_TRUE(antigua.find("calienta") == std::string::npos);
}

// --- Programación propia de cada luz (`luces`) ---

// Dos luces en el lazo (las posiciones 0 y 1), la segunda con lo que diga `luces`.
void dos_luces() {
  ConfigExtraLazo extras[2];
  const char* const ids[] = {"luz_azul", "luz_roja"};
  for (int i = 0; i < 2; i++) {
    extras[i].id = ids[i];
    extras[i].funcion = Funcion::Luz;
    extras[i].regulable = true;
    std::strcpy(entradas.funciones.luces[i].id, ids[i]);
  }
  entradas.funciones.cuantas_luces = 2;
  lazo->configurar_extras(extras, 2);
}

void test_cada_luz_sigue_su_programacion_y_la_que_no_tiene_la_comun() {
  dos_luces();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(poner("{\"luces\":{\"luz_roja\":{\"encender_min\":1080,\"apagar_min\":1320,"
                         "\"brillo_pct\":40}}}",
                         entradas.funciones, entradas.funciones, errores));
  a_las(12 * 60);
  const SalidasControl& de_dia = ciclo(1);
  TEST_ASSERT_EQUAL(100, de_dia.extras[0].potencia_pct);
  TEST_ASSERT_FALSE(de_dia.extras[1].estado.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo::FUERA_DE_HORARIO, de_dia.extras[1].estado.motivo);
  a_las(21 * 60);
  const SalidasControl& de_noche = ciclo(2);
  TEST_ASSERT_FALSE(de_noche.extras[0].estado.encendido);
  TEST_ASSERT_TRUE(de_noche.extras[1].estado.encendido);
  TEST_ASSERT_EQUAL(40, de_noche.extras[1].potencia_pct);
  TEST_ASSERT_EQUAL_STRING(motivo::HORARIO, de_noche.extras[1].estado.motivo);
}

void test_la_programacion_propia_no_salta_ninguna_salvaguarda() {
  dos_luces();
  std::vector<DetalleError> errores;
  TEST_ASSERT_TRUE(poner("{\"luces\":{\"luz_azul\":{},\"luz_roja\":{\"brillo_pct\":50}}}",
                         entradas.funciones, entradas.funciones, errores));
  a_las(12 * 60);
  TEST_ASSERT_TRUE(ciclo(1).extras[1].estado.encendido);
  // El corte por temperatura es el común y las apaga todas.
  entradas.funciones.luz.corte_c = 28;
  entradas.temperatura_c = 28.5;
  for (int i = 0; i < 2; i++) {
    TEST_ASSERT_FALSE(ciclo(2).extras[i].estado.encendido);
    TEST_ASSERT_EQUAL_STRING(motivo::SOBRETEMPERATURA, ciclo(2).extras[i].estado.motivo);
  }
  entradas.temperatura_c = 22;
  TEST_ASSERT_TRUE(ciclo(3).extras[1].estado.encendido);
  // `luz.apagada` es de la común: las que tienen la suya llevan su propia `apagada`.
  entradas.funciones.luz.apagada = true;
  entradas.funciones.luces[1].horario.apagada = true;
  TEST_ASSERT_TRUE(ciclo(4).extras[0].estado.encendido);
  TEST_ASSERT_FALSE(ciclo(4).extras[1].estado.encendido);
  entradas.hora_valida = false;
  for (int i = 0; i < 2; i++) {
    TEST_ASSERT_EQUAL_STRING(motivo::SIN_HORA, ciclo(5).extras[i].estado.motivo);
  }
}

void test_luces_ida_y_vuelta_y_lo_que_no_vale() {
  Funciones f = funciones_de_fabrica();
  TEST_ASSERT_FALSE(ajustar_luces(con_extras(), f));
  TEST_ASSERT_EQUAL(1, f.cuantas_luces);
  std::vector<DetalleError> errores;
  // Sin la suya, no se guarda nada nuevo.
  TEST_ASSERT_NULL(strstr(serializar_funciones_para_anterior(f).c_str(), "luces"));
  TEST_ASSERT_NOT_NULL(strstr(serializar_funciones(f).c_str(), "\"luces\":{\"luz_1\":null}"));
  // La que estrena la suya parte de la común, con lo que cambie en la misma petición.
  Funciones nuevas;
  TEST_ASSERT_TRUE(poner("{\"luces\":{\"luz_1\":{\"brillo_pct\":30}},\"luz\":{\"encender_min\":360,"
                         "\"apagada\":true}}",
                         f, nuevas, errores));
  TEST_ASSERT_TRUE(nuevas.luces[0].propia);
  TEST_ASSERT_EQUAL(360, nuevas.luces[0].horario.encender_min);
  TEST_ASSERT_EQUAL(30, nuevas.luces[0].horario.brillo_pct);
  TEST_ASSERT_FALSE(nuevas.luces[0].horario.apagada);
  TEST_ASSERT_FALSE(horario_de_luz(nuevas, "luz_1").apagada);
  TEST_ASSERT_TRUE(horario_de_luz(nuevas, "luz_9").apagada);
  TEST_ASSERT_TRUE(nuevas != f);
  Funciones leidas;
  TEST_ASSERT_TRUE(funciones_desde_texto(serializar_funciones_para_anterior(nuevas), leidas));
  TEST_ASSERT_TRUE(leidas.luces[0].propia);
  TEST_ASSERT_EQUAL(30, leidas.luces[0].horario.brillo_pct);
  TEST_ASSERT_FALSE(ajustar_luces(con_extras(), leidas));
  TEST_ASSERT_TRUE(leidas.luces[0].propia);
  // De vuelta a la común.
  Funciones vuelta;
  TEST_ASSERT_TRUE(poner("{\"luces\":{\"luz_1\":null}}", nuevas, vuelta, errores));
  TEST_ASSERT_FALSE(vuelta.luces[0].propia);
  // La de una salida que ya no es una luz se olvida.
  TEST_ASSERT_TRUE(ajustar_luces(Composicion(), nuevas));
  TEST_ASSERT_EQUAL(0, nuevas.cuantas_luces);
  for (const char* malo : {
           "{\"luces\":7}", "{\"luces\":null}", "{\"luces\":{\"luz_9\":null}}",
           "{\"luces\":{\"aire\":{\"brillo_pct\":50}}}", "{\"luces\":{\"luz_1\":5}}",
           "{\"luces\":{\"luz_1\":{\"brillo_pct\":4}}}", "{\"luces\":{\"luz_1\":{\"corte_c\":30}}}",
           "{\"luces\":{\"luz_1\":{\"rampa_min\":121}}}", "{\"luces\":{\"luz_1\":{\"apagada\":1}}}",
           "{\"luces\":{\"luz_1\":{\"apagar_min\":480}}}",
           "{\"luces\":{\"luz_1\":{\"encender_min\":0,\"apagar_min\":1201}}}"}) {
    TEST_ASSERT_FALSE_MESSAGE(poner(malo, f, nuevas, errores), malo);
    TEST_ASSERT_TRUE(errores.size() == 1);
  }
}

void test_una_programacion_guardada_ilegible_deja_la_comun() {
  Funciones f;
  TEST_ASSERT_TRUE(funciones_desde_texto(
      "{\"luz\":{\"brillo_pct\":70},\"luces\":{\"luz_1\":{\"brillo_pct\":300},"
      "\"ID MALO\":{},\"luz_azul\":{\"brillo_pct\":20,\"de_otro\":1}}}",
      f));
  TEST_ASSERT_EQUAL(1, f.cuantas_luces);
  TEST_ASSERT_EQUAL(70, horario_de_luz(f, "luz_1").brillo_pct);
  TEST_ASSERT_EQUAL(20, horario_de_luz(f, "luz_azul").brillo_pct);
}

// --- Luces a mano (PUT /api/luces) ---

void a_mano(ModoManual modo, uint32_t desde_s, uint32_t duracion_s, int brillo = 100) {
  LuzAMano& l = entradas.luces_a_mano.luz[LUZ];
  l.modo = modo;
  l.desde_s = desde_s;
  l.duracion_s = duracion_s;
  l.brillo_pct = brillo;
}

void test_a_mano_enciende_a_cualquier_hora_y_vuelve_sola_al_horario() {
  entradas.funciones.luz.brillo_pct = 40;
  a_las(2 * 60);
  espera_luz(ciclo(0), false, motivo::FUERA_DE_HORARIO, 0);
  a_mano(ModoManual::Encendido, 10, 600, 80);
  espera_luz(ciclo(10), true, motivo::MANUAL, 80);
  espera_luz(ciclo(609), true, motivo::MANUAL, 80);
  espera_luz(ciclo(610), false, motivo::FUERA_DE_HORARIO, 0);
  // Sin hora de pared, también.
  entradas.hora_valida = false;
  a_mano(ModoManual::Encendido, 700, 60);
  espera_luz(ciclo(700), true, motivo::MANUAL, 100);
  espera_luz(ciclo(760), false, motivo::SIN_HORA, 0);
}

void test_a_mano_apaga_una_luz_de_su_horario() {
  a_mano(ModoManual::Apagado, 5, 60);
  espera_luz(ciclo(5), false, motivo::MANUAL, 0);
  espera_luz(ciclo(65), true, motivo::HORARIO, 100);
}

void test_a_mano_vale_en_pausa_fuera_de_servicio_y_sin_pwm() {
  configurar(false, false);
  a_las(2 * 60);
  a_mano(ModoManual::Encendido, 0, 600, 30);
  entradas.en_pausa = true;
  espera_luz(ciclo(1), true, motivo::MANUAL, 100);
  entradas.en_pausa = false;
  entradas.fuera_de_servicio = true;
  espera_luz(ciclo(2), true, motivo::MANUAL, 100);
}

void test_a_mano_no_salta_ninguna_salvaguarda() {
  a_mano(ModoManual::Encendido, 0, LUZ_A_MANO_MAXIMO_S);
  entradas.temperatura_c = 35.1;
  espera_luz(ciclo(1), false, motivo::SOBRETEMPERATURA, 0);
  entradas.temperatura_c = 22;
  espera_luz(ciclo(2), true, motivo::MANUAL, 100);
  // La que calienta, a ciegas no.
  configurar(true, true);
  entradas.sht45_ok = false;
  espera_luz(ciclo(3), false, motivo::FALLO_SENSOR, 0);
  entradas.sht45_ok = true;
  espera_luz(ciclo(4), true, motivo::MANUAL, 100);
}

void test_a_mano_no_pasa_de_20_horas_seguidas() {
  a_las(12 * 60);
  ciclo(0);  // ya encendida por su horario
  a_mano(ModoManual::Encendido, 3600, LUZ_A_MANO_MAXIMO_S);
  espera_luz(ciclo(3600), true, motivo::MANUAL, 100);
  espera_luz(ciclo(LUZ_MAXIMA_S - 1), true, motivo::MANUAL, 100);
  espera_luz(ciclo(LUZ_MAXIMA_S), false, motivo::TIEMPO_MAXIMO, 0);
}

void test_a_mano_solo_cambia_la_suya() {
  a_mano(ModoManual::Apagado, 0, 600);
  entradas.luces_a_mano.luz[AIRE].modo = ModoManual::Encendido;  // no es una luz
  entradas.luces_a_mano.luz[AIRE].duracion_s = 90000;
  const bool aire = ciclo(5).extras[AIRE].estado.encendido;
  entradas.luces_a_mano.luz[AIRE] = LuzAMano();
  TEST_ASSERT_EQUAL(aire, ciclo(6).extras[AIRE].estado.encendido);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_brillo_y_rampa_dentro_del_tramo);
  RUN_TEST(test_la_rampa_cruza_la_medianoche_y_se_acorta_si_no_cabe);
  RUN_TEST(test_el_lazo_no_enciende_una_luz_siempre_apagada);
  RUN_TEST(test_el_lazo_lleva_la_luz_regulada_a_su_brillo);
  RUN_TEST(test_una_luz_sin_pwm_va_todo_o_nada);
  RUN_TEST(test_el_corte_apaga_la_luz_con_histeresis);
  RUN_TEST(test_el_corte_vale_tambien_sin_pwm_y_en_pausa);
  RUN_TEST(test_el_corte_no_pasa_nunca_de_35_grados);
  RUN_TEST(test_el_corte_nunca_enciende_fuera_de_horario);
  RUN_TEST(test_sin_sht45_se_apaga_solo_la_luz_que_calienta);
  RUN_TEST(test_si_el_sensor_cae_con_la_luz_cortada_sigue_cortada);
  RUN_TEST(test_el_corte_manda_tambien_en_la_prueba);
  RUN_TEST(test_una_luz_que_calienta_se_prueba_cinco_segundos);
  RUN_TEST(test_el_corte_va_en_fallos_y_el_brillo_en_el_estado);
  RUN_TEST(test_segundo_del_minuto);
  RUN_TEST(test_cada_ventilador_gira_a_la_suya);
  RUN_TEST(test_la_potencia_unica_se_migra_a_todos);
  RUN_TEST(test_potencias_ida_y_vuelta_y_lo_que_no_vale);
  RUN_TEST(test_cada_luz_sigue_su_programacion_y_la_que_no_tiene_la_comun);
  RUN_TEST(test_la_programacion_propia_no_salta_ninguna_salvaguarda);
  RUN_TEST(test_luces_ida_y_vuelta_y_lo_que_no_vale);
  RUN_TEST(test_una_programacion_guardada_ilegible_deja_la_comun);
  RUN_TEST(test_unas_potencias_guardadas_ilegibles_no_tiran_lo_demas);
  RUN_TEST(test_la_luz_y_la_recirculacion_solo_se_regulan_si_lo_piden);
  RUN_TEST(test_un_rele_no_recibe_pwm_aunque_lo_pida);
  RUN_TEST(test_sin_canales_libres_se_dice_quien_los_pide);
  RUN_TEST(test_pide_pwm_y_calienta_solo_donde_tienen_sentido);
  RUN_TEST(test_la_composicion_guardada_va_y_vuelve_y_la_antigua_no_cambia);
  RUN_TEST(test_a_mano_enciende_a_cualquier_hora_y_vuelve_sola_al_horario);
  RUN_TEST(test_a_mano_apaga_una_luz_de_su_horario);
  RUN_TEST(test_a_mano_vale_en_pausa_fuera_de_servicio_y_sin_pwm);
  RUN_TEST(test_a_mano_no_salta_ninguna_salvaguarda);
  RUN_TEST(test_a_mano_no_pasa_de_20_horas_seguidas);
  RUN_TEST(test_a_mano_solo_cambia_la_suya);
  return UNITY_END();
}
