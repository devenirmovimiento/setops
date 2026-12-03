// El lazo de control: histéresis, CO2, renovación, fallos de sensor, tiempos máximos
// y estado seguro al arrancar. Con las consignas de fábrica salvo que se diga:
// HR 90 ± 5 %, CO2 800 ppm, 21 ± 1,5 °C, renovación 60 s cada 900 s, máximos 120 s
// (atomizadores), 900 s (ventilador), 600 s (calentador) y 300 s de pausa.
#include <unity.h>

#include "control.h"
#include "sensores.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

// Todo en consigna y los dos sensores bien.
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

// Avanza segundo a segundo hasta `hasta_s` (incluido) y devuelve el último ciclo.
const SalidasControl& avanzar(uint32_t desde_s, uint32_t hasta_s) {
  for (uint32_t t = desde_s; t < hasta_s; t++) ciclo(t);
  return ciclo(hasta_s);
}

void espera(const EstadoActuador& actuador, bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL(encendido, actuador.encendido);
  TEST_ASSERT_EQUAL_STRING(motivo, actuador.motivo);
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  delete lazo;
  lazo = new LazoControl();
  entradas = entradas_en_consigna();
}

void tearDown() {}

// --- Arranque ---

void test_recien_creado_esta_todo_apagado() {
  const SalidasControl& s = lazo->salidas();
  TEST_ASSERT_FALSE(s.atomizador_a.encendido);
  TEST_ASSERT_FALSE(s.atomizador_b.encendido);
  TEST_ASSERT_FALSE(s.ventilador.encendido);
  TEST_ASSERT_FALSE(s.calentador.encendido);
  TEST_ASSERT_EQUAL(0, s.ventilador_potencia_pct);
}

void test_al_arrancar_solo_funciona_la_renovacion() {
  // Sin lecturas todavía, con la caja fría, seca y cargada de CO2.
  entradas.sht45_ok = false;
  entradas.scd40_ok = false;
  entradas.humedad_pct = 40;
  entradas.temperatura_c = 5;
  entradas.co2_ppm = 3000;
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(s.atomizador_b, false, motivo::FALLO_SENSOR);
  espera(s.calentador, false, motivo::FALLO_SENSOR);
  espera(s.ventilador, true, motivo::RENOVACION);
  TEST_ASSERT_EQUAL(100, s.ventilador_potencia_pct);
}

void test_arranca_igual_con_un_uptime_que_no_empieza_en_cero() {
  espera(ciclo(5000).ventilador, true, motivo::RENOVACION);
  espera(ciclo(5059).ventilador, true, motivo::RENOVACION);
  espera(ciclo(5060).ventilador, false, motivo::EN_CONSIGNA);
}

// --- Humedad ---

void test_humedad_histeresis() {
  entradas.humedad_pct = 85.0;  // justo en objetivo − banda: aún no enciende
  espera(ciclo(0).atomizador_a, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 84.9;
  const SalidasControl& baja = ciclo(1);
  espera(baja.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(baja.atomizador_b, true, motivo::BAJO_CONSIGNA);
  // Dentro de la banda sigue encendido hasta llegar a objetivo + banda.
  entradas.humedad_pct = 90.0;
  espera(ciclo(2).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.humedad_pct = 94.9;
  const SalidasControl& casi = ciclo(11);
  espera(casi.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(10, casi.atomizador_a.encendido_s);
  entradas.humedad_pct = 95.0;
  const SalidasControl& arriba = ciclo(12);
  espera(arriba.atomizador_a, false, motivo::EN_CONSIGNA);
  espera(arriba.atomizador_b, false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(0, arriba.atomizador_a.encendido_s);
  // Al bajar otra vez dentro de la banda no vuelve a encender.
  entradas.humedad_pct = 88.0;
  espera(ciclo(13).atomizador_a, false, motivo::EN_CONSIGNA);
}

void test_humedad_usa_las_consignas_nuevas_en_el_siguiente_ciclo() {
  entradas.humedad_pct = 88.0;
  espera(ciclo(0).atomizador_a, false, motivo::EN_CONSIGNA);
  consignas.humedad_objetivo_pct = 95;
  consignas.humedad_banda_pct = 3;
  espera(ciclo(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

// --- Temperatura ---

void test_temperatura_histeresis() {
  entradas.temperatura_c = 19.5;  // objetivo − banda
  espera(ciclo(0).calentador, false, motivo::EN_CONSIGNA);
  entradas.temperatura_c = 19.4;
  espera(ciclo(1).calentador, true, motivo::BAJO_CONSIGNA);
  entradas.temperatura_c = 22.4;
  espera(ciclo(2).calentador, true, motivo::BAJO_CONSIGNA);
  entradas.temperatura_c = 22.5;  // objetivo + banda
  espera(ciclo(3).calentador, false, motivo::EN_CONSIGNA);
  entradas.temperatura_c = 20.0;
  espera(ciclo(4).calentador, false, motivo::EN_CONSIGNA);
}

void test_calentador_no_instalado_nunca_enciende() {
  entradas.calentador_instalado = false;
  entradas.temperatura_c = 5.0;
  const SalidasControl& s = avanzar(0, 30);
  TEST_ASSERT_FALSE(s.calentador.instalado);
  espera(s.calentador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_EQUAL(0, s.calentador.bloqueo_restante_s);
}

void test_quitar_el_calentador_encendido_lo_apaga_en_el_siguiente_ciclo() {
  // PUT /api/ajustes con calentador_instalado: false mientras calienta.
  entradas.temperatura_c = 10.0;
  espera(avanzar(0, 50).calentador, true, motivo::BAJO_CONSIGNA);
  entradas.calentador_instalado = false;
  const SalidasControl& quitado = ciclo(51);
  TEST_ASSERT_FALSE(quitado.calentador.instalado);
  espera(quitado.calentador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_EQUAL(0, quitado.calentador.encendido_s);
  TEST_ASSERT_EQUAL(0, quitado.calentador.bloqueo_restante_s);
  espera(avanzar(52, 100).calentador, false, motivo::NO_INSTALADO);

  // Al volver a ponerlo decide de nuevo y el tiempo máximo cuenta desde cero.
  entradas.calentador_instalado = true;
  const SalidasControl& repuesto = ciclo(101);
  espera(repuesto.calentador, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(0, repuesto.calentador.encendido_s);
}

// --- CO2 y renovación ---

void test_co2_alto_enciende_el_ventilador_con_histeresis() {
  avanzar(0, 60);  // pasa la renovación del arranque
  entradas.co2_ppm = 800;  // en el máximo: aún no
  espera(ciclo(61).ventilador, false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(0, lazo->salidas().ventilador_potencia_pct);
  entradas.co2_ppm = 801;
  const SalidasControl& alto = ciclo(62);
  espera(alto.ventilador, true, motivo::CO2_ALTO);
  TEST_ASSERT_EQUAL(100, alto.ventilador_potencia_pct);
  // Sigue hasta bajar de máximo − 100.
  entradas.co2_ppm = 700;
  espera(ciclo(63).ventilador, true, motivo::CO2_ALTO);
  entradas.co2_ppm = 699;
  espera(ciclo(64).ventilador, false, motivo::EN_CONSIGNA);
  entradas.co2_ppm = 790;
  espera(ciclo(65).ventilador, false, motivo::EN_CONSIGNA);
}

void test_renovacion_periodica_aunque_el_co2_este_bien() {
  espera(ciclo(0).ventilador, true, motivo::RENOVACION);
  const SalidasControl& fin = avanzar(1, 59);
  espera(fin.ventilador, true, motivo::RENOVACION);
  TEST_ASSERT_EQUAL(59, fin.ventilador.encendido_s);
  espera(ciclo(60).ventilador, false, motivo::EN_CONSIGNA);
  espera(avanzar(61, 899).ventilador, false, motivo::EN_CONSIGNA);
  espera(ciclo(900).ventilador, true, motivo::RENOVACION);
  espera(avanzar(901, 959).ventilador, true, motivo::RENOVACION);
  espera(ciclo(960).ventilador, false, motivo::EN_CONSIGNA);
  espera(avanzar(961, 1800).ventilador, true, motivo::RENOVACION);
}

void test_renovacion_sigue_el_periodo_nuevo_sin_esperar_al_viejo() {
  consignas.renovacion_periodo_s = 7200;
  avanzar(0, 100);
  consignas.renovacion_periodo_s = 120;
  espera(ciclo(119).ventilador, false, motivo::EN_CONSIGNA);
  espera(ciclo(120).ventilador, true, motivo::RENOVACION);
}

void test_co2_alto_manda_sobre_la_renovacion_en_el_motivo() {
  entradas.co2_ppm = 1500;
  espera(ciclo(0).ventilador, true, motivo::CO2_ALTO);
  entradas.co2_ppm = 600;
  // El CO2 ya está bien pero la renovación del arranque sigue en marcha.
  espera(ciclo(30).ventilador, true, motivo::RENOVACION);
  espera(ciclo(60).ventilador, false, motivo::EN_CONSIGNA);
}

// --- Fallo de sensor ---

void test_fallo_del_sht45_apaga_atomizadores_y_calentador() {
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 15.0;
  const SalidasControl& antes = ciclo(0);
  espera(antes.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(antes.calentador, true, motivo::BAJO_CONSIGNA);

  entradas.sht45_ok = false;
  const SalidasControl& caido = ciclo(10);
  espera(caido.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(caido.atomizador_b, false, motivo::FALLO_SENSOR);
  espera(caido.calentador, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, caido.atomizador_a.encendido_s);
  // El ventilador no depende del SHT45.
  espera(caido.ventilador, true, motivo::RENOVACION);
  // Y sigue apagado mientras dure, por mucho tiempo que pase.
  const SalidasControl& despues = avanzar(11, 2000);
  espera(despues.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(despues.calentador, false, motivo::FALLO_SENSOR);
}

void test_al_volver_el_sht45_se_decide_desde_apagado() {
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 15.0;
  ciclo(0);
  entradas.sht45_ok = false;
  ciclo(10);
  // Vuelve con valores dentro de la banda: no hereda el «encendido» de antes.
  entradas.sht45_ok = true;
  entradas.humedad_pct = 90.0;
  entradas.temperatura_c = 21.0;
  const SalidasControl& dentro = ciclo(400);
  espera(dentro.atomizador_a, false, motivo::EN_CONSIGNA);
  espera(dentro.calentador, false, motivo::EN_CONSIGNA);
  // Y si vuelve por debajo, enciende.
  entradas.humedad_pct = 70.0;
  espera(ciclo(401).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

// El SHT45 tal como lo lee el firmware: cada 2 s una lectura, que puede fallar. El lazo
// ve `sht45_ok` a través de SeguimientoSensor, igual que en main.cpp.
void test_fallos_sueltos_del_sht45_no_cortan_el_ciclo_de_niebla() {
  SeguimientoSensor sht45(0);
  // Caja seca: arranca la niebla.
  sht45.lectura_valida(0);
  entradas.humedad_pct = 80.0;
  entradas.sht45_ok = sht45.ok(0);
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Sube dentro de la banda (85-95 %) con fallos sueltos entre lecturas válidas: uno,
  // dos seguidos, uno... nunca tres. La niebla sigue hasta llegar a objetivo + banda.
  entradas.humedad_pct = 90.0;
  const bool falla[] = {true, false, true, true, false, true, false, false, true, true, false};
  uint32_t t = 0;
  for (bool f : falla) {
    for (uint32_t i = 0; i < 2; i++) {
      t++;
      if (i == 1) {
        if (f) {
          sht45.fallo(t, CodigoFallo::Crc);
        } else {
          sht45.lectura_valida(t);
        }
      }
      entradas.sht45_ok = sht45.ok(t);
      const SalidasControl& s = ciclo(t);
      espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
      espera(s.atomizador_b, true, motivo::BAJO_CONSIGNA);
      TEST_ASSERT_EQUAL(t, s.atomizador_a.encendido_s);
    }
  }
  // Llega arriba: se apaga por consigna, no por fallo.
  t++;
  sht45.lectura_valida(t);
  entradas.humedad_pct = 95.0;
  entradas.sht45_ok = sht45.ok(t);
  espera(ciclo(t).atomizador_a, false, motivo::EN_CONSIGNA);
}

void test_con_el_sht45_caido_de_verdad_la_niebla_se_apaga_en_30_s() {
  // Dos formas de caerse: fallando cada 2 s o sin que nadie avise (lectura vieja).
  for (int avisa = 0; avisa < 2; avisa++) {
    setUp();
    SeguimientoSensor sht45(0);
    entradas.humedad_pct = 80.0;
    entradas.temperatura_c = 15.0;
    sht45.lectura_valida(0);
    entradas.sht45_ok = sht45.ok(0);
    espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
    espera(lazo->salidas().calentador, true, motivo::BAJO_CONSIGNA);
    uint32_t apagado_en = 0;
    for (uint32_t t = 1; t <= 120 && apagado_en == 0; t++) {
      if (avisa && t % 2 == 0) sht45.fallo(t, CodigoFallo::SinRespuesta);
      entradas.sht45_ok = sht45.ok(t);
      const SalidasControl& s = ciclo(t);
      if (!s.atomizador_a.encendido) {
        espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
        espera(s.atomizador_b, false, motivo::FALLO_SENSOR);
        espera(s.calentador, false, motivo::FALLO_SENSOR);
        apagado_en = t;
      }
    }
    TEST_ASSERT_TRUE(apagado_en > 0);
    TEST_ASSERT_TRUE(apagado_en <= EDAD_MAXIMA_S + 1);
    // Fallando de verdad no hace falta esperar a los 30 s: basta con tres fallos.
    if (avisa) TEST_ASSERT_EQUAL_UINT32(2 * FALLOS_SEGUIDOS_PARA_CAIDO, apagado_en);
  }
}

void test_el_calentador_no_usa_otro_sensor_de_respaldo() {
  // SHT45 caído y SCD40 bien: aunque el lazo tenga una temperatura baja a mano, el
  // calentador no enciende.
  entradas.sht45_ok = false;
  entradas.temperatura_c = 10.0;
  entradas.scd40_ok = true;
  espera(avanzar(0, 100).calentador, false, motivo::FALLO_SENSOR);
}

void test_fallo_del_scd40_deja_solo_la_renovacion() {
  avanzar(0, 60);
  entradas.co2_ppm = 2000;
  espera(ciclo(61).ventilador, true, motivo::CO2_ALTO);
  // Se cae el SCD40: deja de reaccionar al CO2 (el valor que quede no se usa).
  entradas.scd40_ok = false;
  espera(ciclo(62).ventilador, false, motivo::FALLO_SENSOR);
  espera(avanzar(63, 899).ventilador, false, motivo::FALLO_SENSOR);
  // Pero la renovación mínima sigue.
  espera(ciclo(900).ventilador, true, motivo::RENOVACION);
  espera(ciclo(959).ventilador, true, motivo::RENOVACION);
  espera(ciclo(960).ventilador, false, motivo::FALLO_SENSOR);
  // Atomizadores y calentador no dependen del SCD40.
  entradas.humedad_pct = 70.0;
  espera(ciclo(961).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

// --- Tiempo máximo ---

void test_tiempo_maximo_de_los_atomizadores_y_pausa() {
  entradas.humedad_pct = 60.0;  // la humedad no sube nunca
  espera(ciclo(1000).atomizador_a, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& casi = avanzar(1001, 1119);
  espera(casi.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(119, casi.atomizador_a.encendido_s);

  const SalidasControl& tope = ciclo(1120);
  espera(tope.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(tope.atomizador_b, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(0, tope.atomizador_a.encendido_s);
  TEST_ASSERT_EQUAL(300, tope.atomizador_a.bloqueo_restante_s);

  const SalidasControl& pausa = avanzar(1121, 1419);
  espera(pausa.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(1, pausa.atomizador_a.bloqueo_restante_s);

  // Pasada la pausa vuelve a encender, y vuelve a tener su tope.
  const SalidasControl& otra = ciclo(1420);
  espera(otra.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(0, otra.atomizador_a.bloqueo_restante_s);
  espera(avanzar(1421, 1539).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(1540).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_tiempo_maximo_del_calentador() {
  entradas.temperatura_c = 10.0;
  espera(avanzar(0, 599).calentador, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& tope = ciclo(600);
  espera(tope.calentador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, tope.calentador.bloqueo_restante_s);
  espera(ciclo(899).calentador, false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(900).calentador, true, motivo::BAJO_CONSIGNA);
}

void test_tiempo_maximo_del_ventilador_y_renovacion_pendiente() {
  entradas.co2_ppm = 3000;  // el CO2 no baja nunca
  espera(avanzar(0, 899).ventilador, true, motivo::CO2_ALTO);
  const SalidasControl& tope = ciclo(900);
  espera(tope.ventilador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(0, tope.ventilador_potencia_pct);
  TEST_ASSERT_EQUAL(300, tope.ventilador.bloqueo_restante_s);
  // Durante la pausa baja el CO2: la renovación que tocaba en 900 queda pendiente...
  entradas.co2_ppm = 600;
  espera(avanzar(901, 1199).ventilador, false, motivo::TIEMPO_MAXIMO);
  // ...y se hace entera en cuanto acaba el bloqueo.
  espera(ciclo(1200).ventilador, true, motivo::RENOVACION);
  espera(ciclo(1259).ventilador, true, motivo::RENOVACION);
  espera(ciclo(1260).ventilador, false, motivo::EN_CONSIGNA);
}

void test_el_bloqueo_manda_sobre_el_fallo_de_sensor() {
  // El caso del ejemplo de docs/api.md: el calentador agota su tiempo y después se cae
  // el SHT45. Mientras dura la pausa el motivo sigue siendo `tiempo_maximo`.
  entradas.temperatura_c = 10.0;
  avanzar(0, 600);
  entradas.sht45_ok = false;
  const SalidasControl& bloqueado = ciclo(700);
  espera(bloqueado.calentador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(200, bloqueado.calentador.bloqueo_restante_s);
  const SalidasControl& libre = ciclo(900);
  espera(libre.calentador, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_EQUAL(0, libre.calentador.bloqueo_restante_s);
}

void test_un_corte_breve_no_pone_a_cero_el_tiempo_maximo() {
  // Un SHT45 que parpadea no puede servir para tener el atomizador encendido sin fin:
  // 100 s encendido, 5 s de fallo y otros 20 s agotan los 120 s.
  entradas.humedad_pct = 60.0;
  espera(avanzar(0, 99).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.sht45_ok = false;
  espera(avanzar(100, 104).atomizador_a, false, motivo::FALLO_SENSOR);
  entradas.sht45_ok = true;
  const SalidasControl& vuelve = ciclo(105);
  espera(vuelve.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(0, vuelve.atomizador_a.encendido_s);  // tramo nuevo
  espera(ciclo(124).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(125).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_una_pausa_completa_apagado_si_pone_a_cero_el_tiempo_maximo() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 99);
  entradas.humedad_pct = 96.0;
  espera(avanzar(100, 399).atomizador_a, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 60.0;
  espera(avanzar(400, 519).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(520).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_bajar_el_tiempo_maximo_apaga_lo_que_ya_lo_supera() {
  entradas.temperatura_c = 10.0;
  espera(avanzar(0, 200).calentador, true, motivo::BAJO_CONSIGNA);
  consignas.max_calentador_s = 60;
  espera(ciclo(201).calentador, false, motivo::TIEMPO_MAXIMO);
}

void test_nunca_se_supera_el_tiempo_maximo_en_una_simulacion_larga() {
  // Un día entero con todo pidiendo sin parar y un SHT45 que falla a ratos: ningún
  // actuador pasa de su máximo en un tramo y los fallos siempre apagan.
  entradas.humedad_pct = 50.0;
  entradas.temperatura_c = 8.0;
  entradas.co2_ppm = 4000;
  for (uint32_t t = 0; t < 86400; t++) {
    entradas.sht45_ok = (t / 97) % 5 != 0;
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_TRUE(s.atomizador_a.encendido_s < 120);
    TEST_ASSERT_TRUE(s.atomizador_b.encendido_s < 120);
    TEST_ASSERT_TRUE(s.calentador.encendido_s < 600);
    TEST_ASSERT_TRUE(s.ventilador.encendido_s < 900);
    if (!entradas.sht45_ok) {
      TEST_ASSERT_FALSE(s.atomizador_a.encendido);
      TEST_ASSERT_FALSE(s.atomizador_b.encendido);
      TEST_ASSERT_FALSE(s.calentador.encendido);
    }
    TEST_ASSERT_EQUAL(s.ventilador.encendido ? 100 : 0, s.ventilador_potencia_pct);
  }
}

void test_guarda_de_tiempo_aguanta_el_desbordamiento_del_reloj() {
  GuardaTiempo guarda;
  uint32_t inicio = 0xFFFFFFF0u;
  TEST_ASSERT_TRUE(guarda.actualizar(true, inicio, 120, 300));
  TEST_ASSERT_TRUE(guarda.actualizar(true, inicio + 100, 120, 300));  // ya desbordó
  TEST_ASSERT_EQUAL(100, guarda.encendido_s(inicio + 100));
  TEST_ASSERT_FALSE(guarda.actualizar(true, inicio + 120, 120, 300));
  TEST_ASSERT_TRUE(guarda.bloqueado());
  TEST_ASSERT_EQUAL(250, guarda.bloqueo_restante_s(inicio + 170));
  TEST_ASSERT_TRUE(guarda.actualizar(true, inicio + 420, 120, 300));
}

// --- Lo que ve la web ---

void test_el_estado_de_la_api_refleja_la_decision_y_su_motivo() {
  // Caja seca y sin calentador, CO2 alto; el SHT45 da lecturas y el SCD40 también.
  entradas.humedad_pct = 70.0;
  entradas.co2_ppm = 1200;
  entradas.calentador_instalado = false;
  avanzar(0, 37);

  Instantanea foto;
  foto.nombre = "caja2";
  foto.version = "0.2.0";
  foto.uptime_s = 37;
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  JsonObjectConst actuadores = d["actuadores"];
  TEST_ASSERT_TRUE(actuadores["atomizador_a"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("bajo_consigna", actuadores["atomizador_a"]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(37, actuadores["atomizador_a"]["encendido_s"].as<int>());
  TEST_ASSERT_TRUE(actuadores["atomizador_b"]["encendido"].as<bool>());
  TEST_ASSERT_TRUE(actuadores["ventilador"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL(100, actuadores["ventilador"]["potencia_pct"].as<int>());
  TEST_ASSERT_EQUAL_STRING("co2_alto", actuadores["ventilador"]["motivo"].as<const char*>());
  TEST_ASSERT_FALSE(actuadores["calentador"]["instalado"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("no_instalado", actuadores["calentador"]["motivo"].as<const char*>());

  // Agotado el tiempo de los atomizadores, la web ve el bloqueo y lo que le queda.
  avanzar(38, 150);
  foto.uptime_s = 150;
  volcar_actuadores(lazo->salidas(), foto);
  d.clear();
  deserializeJson(d, serializar_estado(foto));
  actuadores = d["actuadores"];
  TEST_ASSERT_FALSE(actuadores["atomizador_a"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("tiempo_maximo", actuadores["atomizador_a"]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(0, actuadores["atomizador_a"]["encendido_s"].as<int>());
  TEST_ASSERT_EQUAL(270, actuadores["atomizador_a"]["bloqueo_restante_s"].as<int>());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_recien_creado_esta_todo_apagado);
  RUN_TEST(test_al_arrancar_solo_funciona_la_renovacion);
  RUN_TEST(test_arranca_igual_con_un_uptime_que_no_empieza_en_cero);
  RUN_TEST(test_humedad_histeresis);
  RUN_TEST(test_humedad_usa_las_consignas_nuevas_en_el_siguiente_ciclo);
  RUN_TEST(test_temperatura_histeresis);
  RUN_TEST(test_calentador_no_instalado_nunca_enciende);
  RUN_TEST(test_quitar_el_calentador_encendido_lo_apaga_en_el_siguiente_ciclo);
  RUN_TEST(test_co2_alto_enciende_el_ventilador_con_histeresis);
  RUN_TEST(test_renovacion_periodica_aunque_el_co2_este_bien);
  RUN_TEST(test_renovacion_sigue_el_periodo_nuevo_sin_esperar_al_viejo);
  RUN_TEST(test_co2_alto_manda_sobre_la_renovacion_en_el_motivo);
  RUN_TEST(test_fallo_del_sht45_apaga_atomizadores_y_calentador);
  RUN_TEST(test_al_volver_el_sht45_se_decide_desde_apagado);
  RUN_TEST(test_fallos_sueltos_del_sht45_no_cortan_el_ciclo_de_niebla);
  RUN_TEST(test_con_el_sht45_caido_de_verdad_la_niebla_se_apaga_en_30_s);
  RUN_TEST(test_el_calentador_no_usa_otro_sensor_de_respaldo);
  RUN_TEST(test_fallo_del_scd40_deja_solo_la_renovacion);
  RUN_TEST(test_tiempo_maximo_de_los_atomizadores_y_pausa);
  RUN_TEST(test_tiempo_maximo_del_calentador);
  RUN_TEST(test_tiempo_maximo_del_ventilador_y_renovacion_pendiente);
  RUN_TEST(test_el_bloqueo_manda_sobre_el_fallo_de_sensor);
  RUN_TEST(test_un_corte_breve_no_pone_a_cero_el_tiempo_maximo);
  RUN_TEST(test_una_pausa_completa_apagado_si_pone_a_cero_el_tiempo_maximo);
  RUN_TEST(test_bajar_el_tiempo_maximo_apaga_lo_que_ya_lo_supera);
  RUN_TEST(test_nunca_se_supera_el_tiempo_maximo_en_una_simulacion_larga);
  RUN_TEST(test_guarda_de_tiempo_aguanta_el_desbordamiento_del_reloj);
  RUN_TEST(test_el_estado_de_la_api_refleja_la_decision_y_su_motivo);
  return UNITY_END();
}
