// El lazo de control: histéresis, CO2, renovación, fallos de sensor, tiempos máximos
// y estado seguro al arrancar. Con las consignas de fábrica salvo que se diga:
// HR 90 ± 5 %, CO2 800 ppm, 21 ± 1,5 °C, renovación 60 s cada 900 s, máximos 120 s
// (atomizadores), 900 s (ventilador), 600 s (calentador) y 300 s de pausa.
#include <string.h>
#include <unity.h>

#include "control.h"
#include "deposito.h"
#include "hora.h"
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

// Los motivos son cadenas: se comparan por contenido, no por puntero.
bool es(const EstadoActuador& actuador, const char* motivo) {
  return strcmp(actuador.motivo, motivo) == 0;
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

// --- Corrección de calibración del SHT45 ---

// Lo que hace src/main.cpp en cada ciclo: el lazo recibe la lectura ya corregida.
void poner_sht45(double humedad_medida, double temperatura_medida,
                 const CorreccionSht45& correccion) {
  LecturaSht45 medida;
  medida.humedad_pct = humedad_medida;
  medida.temperatura_c = temperatura_medida;
  LecturaSht45 corregida = corregir_sht45(medida, correccion);
  entradas.humedad_pct = corregida.humedad_pct;
  entradas.temperatura_c = corregida.temperatura_c;
}

void test_el_lazo_regula_la_humedad_con_la_lectura_corregida() {
  // El sensor mide 84 %, bajo la banda (85 %): sin corrección, nebuliza.
  poner_sht45(84.0, 21.0, CorreccionSht45());
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);

  // Con +2 % la caja está a 86 %: en consigna, no nebuliza.
  delete lazo;
  lazo = new LazoControl();
  CorreccionSht45 sube;
  sube.humedad_pct = 2.0;
  poner_sht45(84.0, 21.0, sube);
  espera(ciclo(0).atomizador_a, false, motivo::EN_CONSIGNA);

  // Y al revés: mide 86 %, con -2 % está a 84 % y nebuliza.
  delete lazo;
  lazo = new LazoControl();
  CorreccionSht45 baja;
  baja.humedad_pct = -2.0;
  poner_sht45(86.0, 21.0, baja);
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Se apaga cuando la corregida llega a objetivo + banda (95 %): el sensor mide 97 %.
  poner_sht45(96.9, 21.0, baja);
  espera(ciclo(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
  poner_sht45(97.0, 21.0, baja);
  espera(ciclo(2).atomizador_a, false, motivo::EN_CONSIGNA);
}

void test_el_lazo_regula_la_temperatura_con_la_lectura_corregida() {
  // Mide 19,0 °C, bajo la banda (19,5 °C): sin corrección, calienta.
  poner_sht45(90.0, 19.0, CorreccionSht45());
  espera(ciclo(0).calentador, true, motivo::BAJO_CONSIGNA);

  // Con +1 °C está a 20,0 °C: en consigna.
  delete lazo;
  lazo = new LazoControl();
  CorreccionSht45 sube;
  sube.temperatura_c = 1.0;
  poner_sht45(90.0, 19.0, sube);
  espera(ciclo(0).calentador, false, motivo::EN_CONSIGNA);

  // Con -1 °C, midiendo 20,0 °C, está a 19,0 °C y calienta.
  delete lazo;
  lazo = new LazoControl();
  CorreccionSht45 baja;
  baja.temperatura_c = -1.0;
  poner_sht45(90.0, 20.0, baja);
  espera(ciclo(0).calentador, true, motivo::BAJO_CONSIGNA);
}

void test_una_correccion_no_salva_un_sensor_que_falla() {
  // La mayor corrección posible, hacia donde más pediría niebla y calor: con el SHT45
  // caído nada que caliente o moje enciende.
  CorreccionSht45 maxima;
  maxima.humedad_pct = -CORRECCION_HUMEDAD_MAXIMA_PCT;
  maxima.temperatura_c = -CORRECCION_TEMPERATURA_MAXIMA_C;
  poner_sht45(60.0, 10.0, maxima);
  entradas.sht45_ok = false;
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(s.atomizador_b, false, motivo::FALLO_SENSOR);
  espera(s.calentador, false, motivo::FALLO_SENSOR);
  // Y si falla mientras nebulizaba y calentaba, se apagan en ese ciclo.
  delete lazo;
  lazo = new LazoControl();
  entradas.sht45_ok = true;
  const SalidasControl& encendidos = ciclo(0);
  TEST_ASSERT_TRUE(encendidos.atomizador_a.encendido);
  TEST_ASSERT_TRUE(encendidos.calentador.encendido);
  entradas.sht45_ok = false;
  const SalidasControl& apagados = ciclo(1);
  espera(apagados.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(apagados.calentador, false, motivo::FALLO_SENSOR);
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

// --- Piezas que la caja no lleva (composición) ---

void test_atomizadores_no_instalados_nunca_encienden_ni_por_prueba_ni_a_mano() {
  entradas.atomizador_a_instalado = false;
  entradas.atomizador_b_instalado = false;
  entradas.humedad_pct = 40.0;
  const SalidasControl& s = avanzar(0, 400);
  TEST_ASSERT_FALSE(s.atomizador_a.instalado);
  espera(s.atomizador_a, false, motivo::NO_INSTALADO);
  espera(s.atomizador_b, false, motivo::NO_INSTALADO);
  TEST_ASSERT_EQUAL(0, s.atomizador_a.bloqueo_restante_s);
  TEST_ASSERT_FALSE(s.atomizador_a.sin_efecto);
  // Sin nada que nebulice no hay ráfagas que calcular.
  TEST_ASSERT_EQUAL(0, lazo->autoajuste().rafaga_s());
  entradas.prueba = Actuador::AtomizadorA;
  entradas.prueba_encendida = true;
  espera(ciclo(401).atomizador_a, false, motivo::NO_INSTALADO);
  entradas.prueba = Actuador::Ninguno;
  entradas.manual.modo[indice_de(Actuador::AtomizadorB)] = ModoManual::Encendido;
  espera(ciclo(402).atomizador_b, false, motivo::NO_INSTALADO);
  // El calentador y el ventilador, que sí están, siguen con el lazo.
  entradas.temperatura_c = 10.0;
  espera(ciclo(403).calentador, true, motivo::BAJO_CONSIGNA);
}

void test_solo_un_atomizador_instalado_sigue_con_sus_salvaguardas() {
  entradas.atomizador_a_instalado = false;
  entradas.humedad_pct = 40.0;
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, false, motivo::NO_INSTALADO);
  espera(s.atomizador_b, true, motivo::BAJO_CONSIGNA);
  // Tiempo máximo (120 s) y pausa, como siempre.
  const SalidasControl& agotado = avanzar(1, 121);
  espera(agotado.atomizador_b, false, motivo::TIEMPO_MAXIMO);
  espera(agotado.atomizador_a, false, motivo::NO_INSTALADO);
  // Sin SHT45 no enciende.
  entradas.sht45_ok = false;
  espera(avanzar(122, 500).atomizador_b, false, motivo::FALLO_SENSOR);
}

void test_ventilador_no_instalado_nunca_enciende() {
  entradas.ventilador_instalado = false;
  entradas.co2_ppm = 2000;
  const SalidasControl& s = avanzar(0, 30);
  TEST_ASSERT_FALSE(s.ventilador.instalado);
  espera(s.ventilador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_EQUAL(0, s.ventilador_potencia_pct);
  entradas.prueba = Actuador::Ventilador;
  entradas.prueba_encendida = true;
  espera(ciclo(31).ventilador, false, motivo::NO_INSTALADO);
  entradas.prueba = Actuador::Ninguno;
  entradas.manual.modo[indice_de(Actuador::Ventilador)] = ModoManual::Encendido;
  espera(ciclo(32).ventilador, false, motivo::NO_INSTALADO);
}

void test_sin_scd40_declarado_no_hay_lazo_de_co2_ni_fallo_y_la_renovacion_sigue() {
  entradas.scd40_instalado = false;
  // Lo que quede en la lectura no se mira, ni aunque alguien lo dé por bueno.
  entradas.scd40_ok = true;
  entradas.co2_ppm = 5000;
  // La renovación del arranque (60 s) y nada más.
  espera(ciclo(0).ventilador, true, motivo::RENOVACION);
  espera(avanzar(1, 59).ventilador, true, motivo::RENOVACION);
  // En reposo no dice `fallo_sensor`: a la caja no le falta ningún sensor.
  espera(ciclo(60).ventilador, false, motivo::EN_CONSIGNA);
  entradas.scd40_ok = false;
  espera(avanzar(61, 899).ventilador, false, motivo::EN_CONSIGNA);
  // Y la periódica vuelve a su hora.
  espera(ciclo(900).ventilador, true, motivo::RENOVACION);
  espera(ciclo(960).ventilador, false, motivo::EN_CONSIGNA);
}

void test_caja_solo_con_sensor_no_enciende_nada() {
  entradas.atomizador_a_instalado = false;
  entradas.atomizador_b_instalado = false;
  entradas.ventilador_instalado = false;
  entradas.calentador_instalado = false;
  entradas.scd40_instalado = false;
  entradas.humedad_pct = 30.0;
  entradas.temperatura_c = 5.0;
  for (uint32_t t = 0; t < 2000; t++) {
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.atomizador_a.encendido || s.atomizador_b.encendido ||
                      s.ventilador.encendido || s.calentador.encendido);
  }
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

// --- Actuador sin efecto (depósito vacío) ---

void test_tres_ciclos_sin_subir_la_humedad_bloquean_los_atomizadores_30_min() {
  entradas.humedad_pct = 60.0;  // depósito vacío: la humedad no sube
  // Dos ciclos al máximo todavía son el bloqueo normal.
  espera(avanzar(0, 120).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(121, 540).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_FALSE(lazo->salidas().atomizador_a.sin_efecto);
  espera(avanzar(541, 959).atomizador_a, true, motivo::BAJO_CONSIGNA);

  // El tercero sin efecto: bloqueo largo en los dos atomizadores.
  const SalidasControl& tope = ciclo(960);
  espera(tope.atomizador_a, false, motivo::SIN_EFECTO);
  espera(tope.atomizador_b, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1800, tope.atomizador_a.bloqueo_restante_s);
  TEST_ASSERT_TRUE(tope.atomizador_a.sin_efecto);
  TEST_ASSERT_TRUE(tope.atomizador_b.sin_efecto);
  TEST_ASSERT_EQUAL(960, tope.atomizador_a.sin_efecto_desde_s);
  // El calentador y el ventilador no tienen nada que ver.
  TEST_ASSERT_FALSE(tope.calentador.sin_efecto);

  // Media hora entera apagados, también pasada la pausa normal de 300 s.
  for (uint32_t t = 961; t < 2760; t++) {
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.atomizador_a.encendido);
    TEST_ASSERT_FALSE(s.atomizador_b.encendido);
    TEST_ASSERT_EQUAL_STRING(motivo::SIN_EFECTO, s.atomizador_a.motivo);
    TEST_ASSERT_EQUAL(2760 - t, s.atomizador_a.bloqueo_restante_s);
  }
}

void test_tras_el_bloqueo_largo_se_reintenta_un_ciclo_y_se_repite_si_sigue_sin_efecto() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 2759);
  // Reintento: un ciclo normal, con el aviso todavía activo.
  const SalidasControl& reintento = ciclo(2760);
  espera(reintento.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(0, reintento.atomizador_a.bloqueo_restante_s);
  TEST_ASSERT_TRUE(reintento.atomizador_a.sin_efecto);
  espera(avanzar(2761, 2879).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Un solo ciclo sin efecto basta para volver al bloqueo largo.
  const SalidasControl& otra = ciclo(2880);
  espera(otra.atomizador_a, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1800, otra.atomizador_a.bloqueo_restante_s);
  // El aviso cuenta desde el primer bloqueo, no desde el último.
  TEST_ASSERT_EQUAL(960, otra.atomizador_a.sin_efecto_desde_s);
  espera(avanzar(2881, 4679).atomizador_a, false, motivo::SIN_EFECTO);
  espera(ciclo(4680).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_si_el_reintento_tiene_efecto_se_quita_el_aviso() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 2760);
  // Han rellenado el depósito: en el reintento la humedad sube.
  entradas.humedad_pct = 63.0;
  avanzar(2761, 2879);
  const SalidasControl& tope = ciclo(2880);
  espera(tope.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, tope.atomizador_a.bloqueo_restante_s);
  TEST_ASSERT_FALSE(tope.atomizador_a.sin_efecto);
  // Y la cuenta empieza de cero: harían falta otros tres ciclos sin efecto.
  espera(avanzar(2881, 3300).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(3301, 3720).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(3721, 4140).atomizador_a, false, motivo::SIN_EFECTO);
}

void test_con_subida_suficiente_de_humedad_no_hay_sin_efecto() {
  // Caja muy seca que sube 2 puntos por ciclo: nunca llega a consigna, pero los
  // atomizadores funcionan. Seis horas sin un solo bloqueo largo.
  entradas.humedad_pct = 40.0;
  bool antes = false;
  for (uint32_t t = 0; t < 6 * 3600; t++) {
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.atomizador_a.sin_efecto);
    TEST_ASSERT_TRUE(s.atomizador_a.bloqueo_restante_s <= 300);
    if (antes && !s.atomizador_a.encendido) entradas.humedad_pct = 40.0;  // se seca en la pausa
    if (s.atomizador_a.encendido && s.atomizador_a.encendido_s == 100) entradas.humedad_pct = 42.0;
    antes = s.atomizador_a.encendido;
  }
}

void test_la_subida_se_mide_desde_el_inicio_del_primer_ciclo() {
  // Sube 1 punto por ciclo: al final del segundo ya suma los 2 y la cuenta vuelve a cero.
  entradas.humedad_pct = 60.0;
  avanzar(0, 119);
  entradas.humedad_pct = 61.0;
  espera(avanzar(120, 539).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.humedad_pct = 62.0;
  espera(ciclo(540).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Desde aquí no sube más: el bloqueo largo llega tres ciclos después, no uno.
  espera(avanzar(541, 960).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(961, 1380).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(1381, 1800).atomizador_a, false, motivo::SIN_EFECTO);
}

void test_llegar_a_consigna_pone_la_cuenta_a_cero() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 540);  // dos ciclos sin efecto
  entradas.humedad_pct = 96.0;  // llega a consigna por lo que sea
  espera(ciclo(841).atomizador_a, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 60.0;
  avanzar(842, 961);
  espera(ciclo(962).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(963, 1382).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(1383, 1802).atomizador_a, false, motivo::SIN_EFECTO);
}

void test_estar_en_consigna_no_acorta_el_bloqueo_largo() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 960);
  entradas.humedad_pct = 96.0;
  espera(avanzar(961, 1500).atomizador_a, false, motivo::SIN_EFECTO);
  entradas.humedad_pct = 60.0;
  espera(avanzar(1501, 2759).atomizador_a, false, motivo::SIN_EFECTO);
  espera(ciclo(2760).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_el_fallo_del_sensor_no_acorta_el_bloqueo_largo_ni_permite_el_reintento() {
  entradas.humedad_pct = 60.0;
  avanzar(0, 960);
  entradas.sht45_ok = false;
  const SalidasControl& s = avanzar(961, 2759);
  espera(s.atomizador_a, false, motivo::SIN_EFECTO);
  // Acabado el bloqueo, sin sensor sigue apagado.
  espera(avanzar(2760, 3000).atomizador_a, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_TRUE(lazo->salidas().atomizador_a.sin_efecto);
  entradas.sht45_ok = true;
  espera(ciclo(3001).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Sigue siendo el ciclo de reintento.
  espera(avanzar(3002, 3121).atomizador_a, false, motivo::SIN_EFECTO);
}

void test_tres_ciclos_sin_subir_la_temperatura_bloquean_el_calentador_30_min() {
  entradas.temperatura_c = 10.0;  // el calentador no calienta
  espera(avanzar(0, 600).calentador, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(601, 1500).calentador, false, motivo::TIEMPO_MAXIMO);
  entradas.temperatura_c = 10.4;  // 0,4 °C no llegan a la subida mínima
  espera(avanzar(1501, 2399).calentador, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& tope = ciclo(2400);
  espera(tope.calentador, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1800, tope.calentador.bloqueo_restante_s);
  TEST_ASSERT_TRUE(tope.calentador.sin_efecto);
  TEST_ASSERT_EQUAL(2400, tope.calentador.sin_efecto_desde_s);
  for (uint32_t t = 2401; t < 4200; t++) {
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.calentador.encendido);
    TEST_ASSERT_EQUAL_STRING(motivo::SIN_EFECTO, s.calentador.motivo);
  }
  // Reintento de un ciclo y, sin efecto, otro bloqueo largo.
  espera(ciclo(4200).calentador, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(4201, 4799).calentador, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& otra = ciclo(4800);
  espera(otra.calentador, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1800, otra.calentador.bloqueo_restante_s);
  // Si en el siguiente reintento calienta, se acaba el aviso.
  avanzar(4801, 6600);
  entradas.temperatura_c = 11.0;
  const SalidasControl& bien = avanzar(6601, 7200);
  espera(bien.calentador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_FALSE(bien.calentador.sin_efecto);
}

void test_con_subida_suficiente_de_temperatura_no_hay_sin_efecto() {
  // Sube medio grado por ciclo y lo pierde en la pausa: calienta, aunque no llegue.
  entradas.temperatura_c = 10.0;
  bool antes = false;
  for (uint32_t t = 0; t < 12 * 3600; t++) {
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.calentador.sin_efecto);
    TEST_ASSERT_TRUE(s.calentador.bloqueo_restante_s <= 300);
    if (antes && !s.calentador.encendido) entradas.temperatura_c = 10.0;
    if (s.calentador.encendido && s.calentador.encendido_s == 500) entradas.temperatura_c = 10.5;
    antes = s.calentador.encendido;
  }
}

void test_quitar_el_calentador_olvida_su_sin_efecto() {
  entradas.temperatura_c = 10.0;
  espera(avanzar(0, 2400).calentador, false, motivo::SIN_EFECTO);
  entradas.calentador_instalado = false;
  const SalidasControl& quitado = ciclo(2401);
  espera(quitado.calentador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_FALSE(quitado.calentador.sin_efecto);
  TEST_ASSERT_EQUAL(0, quitado.calentador.bloqueo_restante_s);
}

void test_sin_efecto_nunca_supera_los_maximos_ni_acorta_las_pausas() {
  // Dos días sin agua ni calor, con un SHT45 que falla a ratos y la humedad dando
  // bandazos (a veces sube, a veces no): cada tramo encendido respeta su máximo, entre
  // dos tramos agotados pasa al menos la pausa, y tras un sin_efecto, media hora.
  entradas.co2_ppm = 4000;
  uint32_t fin_tramo[2] = {0, 0};
  uint32_t espera_minima[2] = {0, 0};
  uint32_t encendido_total[2] = {0, 0};
  bool antes[2] = {false, false};
  int bloqueos_largos = 0;
  for (uint32_t t = 0; t < 2 * 86400; t++) {
    entradas.sht45_ok = (t / 1013) % 7 != 0;
    entradas.humedad_pct = 50.0 + ((t / 5000) % 3 == 0 ? (t % 700) / 100.0 : 0.0);
    entradas.temperatura_c = 8.0 + ((t / 9000) % 2 == 0 ? (t % 900) / 1000.0 : 0.0);
    const SalidasControl& s = ciclo(t);
    const EstadoActuador* actuadores[2] = {&s.atomizador_a, &s.calentador};
    const uint32_t maximos[2] = {120, 600};
    for (int i = 0; i < 2; i++) {
      const EstadoActuador& a = *actuadores[i];
      TEST_ASSERT_TRUE(a.encendido_s < maximos[i]);
      if (!entradas.sht45_ok) TEST_ASSERT_FALSE(a.encendido);
      if (a.encendido) {
        encendido_total[i]++;
        // No vuelve a encender antes de lo que tocaba.
        if (!antes[i]) TEST_ASSERT_TRUE(t - fin_tramo[i] >= espera_minima[i]);
      } else if (antes[i]) {
        fin_tramo[i] = t;
        bool sin_efecto = es(a, motivo::SIN_EFECTO);
        bool tope = es(a, motivo::TIEMPO_MAXIMO);
        espera_minima[i] = sin_efecto ? 1800 : tope ? 300 : 0;
        if (sin_efecto) bloqueos_largos++;
      }
      // Un bloqueo largo nunca anuncia menos espera que la pausa normal en curso.
      if (es(a, motivo::SIN_EFECTO)) TEST_ASSERT_TRUE(a.bloqueo_restante_s > 0);
      antes[i] = a.encendido;
    }
    TEST_ASSERT_EQUAL(s.atomizador_a.encendido, s.atomizador_b.encendido);
    TEST_ASSERT_TRUE(s.ventilador.encendido_s < 900);
  }
  TEST_ASSERT_GREATER_THAN(10, bloqueos_largos);
  // Con la salvaguarda trabajan mucho menos que el 120/420 y el 600/900 de antes.
  TEST_ASSERT_TRUE(encendido_total[0] < 2 * 86400 * 120 / 420);
  TEST_ASSERT_TRUE(encendido_total[1] < 2 * 86400 * 600 / 900);
}

void test_el_estado_de_la_api_cuenta_el_sin_efecto_en_fallos() {
  entradas.humedad_pct = 60.0;
  entradas.temperatura_c = 10.0;
  avanzar(0, 2400);

  Instantanea foto;
  foto.uptime_s = 2400;
  foto.sht45.lectura_valida(2400);
  foto.scd40.lectura_valida(2400);
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  JsonObjectConst atomizador = d["actuadores"]["atomizador_a"];
  TEST_ASSERT_FALSE(atomizador["encendido"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("sin_efecto", atomizador["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(360, atomizador["bloqueo_restante_s"].as<int>());
  TEST_ASSERT_EQUAL_STRING("sin_efecto", d["actuadores"]["calentador"]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(1800, d["actuadores"]["calentador"]["bloqueo_restante_s"].as<int>());

  JsonArrayConst fallos = d["fallos"];
  TEST_ASSERT_EQUAL(3, fallos.size());
  TEST_ASSERT_EQUAL_STRING("atomizador_a", fallos[0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_efecto", fallos[0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL(960, fallos[0]["desde_s"].as<int>());
  TEST_ASSERT_TRUE(fallos[0]["mensaje"].as<std::string>().find("depósito") != std::string::npos);
  TEST_ASSERT_EQUAL_STRING("atomizador_b", fallos[1]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("calentador", fallos[2]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_efecto", fallos[2]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL(2400, fallos[2]["desde_s"].as<int>());

  // Una caja sin calentador no arrastra su aviso.
  foto.calentador = actuador_sin_control(false);
  foto.calentador.sin_efecto = true;
  d.clear();
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_EQUAL(2, d["fallos"].as<JsonArrayConst>().size());
}

// --- Pausa de mantenimiento ---

void espera_todo_en_pausa(const SalidasControl& s) {
  espera(s.atomizador_a, false, motivo::PAUSA);
  espera(s.atomizador_b, false, motivo::PAUSA);
  espera(s.ventilador, false, motivo::PAUSA);
  espera(s.calentador, false, motivo::PAUSA);
  TEST_ASSERT_EQUAL(0, s.ventilador_potencia_pct);
}

void test_la_pausa_empieza_se_alarga_y_termina() {
  PausaMantenimiento pausa;
  TEST_ASSERT_FALSE(pausa.activa(0));
  TEST_ASSERT_EQUAL_UINT32(0, pausa.restante_s(0));
  pausa.empezar(100, 600);
  TEST_ASSERT_TRUE(pausa.activa(100));
  TEST_ASSERT_EQUAL_UINT32(600, pausa.restante_s(100));
  TEST_ASSERT_EQUAL_UINT32(1, pausa.restante_s(699));
  TEST_ASSERT_TRUE(pausa.activa(699));
  // Se acaba sola.
  TEST_ASSERT_FALSE(pausa.activa(700));
  TEST_ASSERT_EQUAL_UINT32(0, pausa.restante_s(5000));

  // Pedirla otra vez la alarga desde ese momento...
  pausa.empezar(400, 600);
  TEST_ASSERT_EQUAL_UINT32(600, pausa.restante_s(400));
  // ...pero nunca la acorta.
  pausa.empezar(500, 60);
  TEST_ASSERT_EQUAL_UINT32(500, pausa.restante_s(500));
  pausa.terminar();
  TEST_ASSERT_FALSE(pausa.activa(500));
  // Terminada o caducada, la siguiente empieza de cero.
  pausa.empezar(501, 60);
  TEST_ASSERT_EQUAL_UINT32(60, pausa.restante_s(501));
  pausa.empezar(2000, 60);
  TEST_ASSERT_EQUAL_UINT32(60, pausa.restante_s(2000));

  // Aguanta el desbordamiento del reloj.
  PausaMantenimiento otra;
  otra.empezar(UINT32_MAX - 10, 100);
  TEST_ASSERT_EQUAL_UINT32(80, otra.restante_s(9));
  TEST_ASSERT_FALSE(otra.activa(89));
}

void test_en_pausa_todo_queda_apagado_con_motivo_pausa() {
  // Caja seca, fría y cargada de CO2: sin pausa estaría todo encendido.
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 15.0;
  entradas.co2_ppm = 2000;
  const SalidasControl& antes = avanzar(0, 10);
  TEST_ASSERT_TRUE(antes.atomizador_a.encendido);
  TEST_ASSERT_TRUE(antes.atomizador_b.encendido);
  TEST_ASSERT_TRUE(antes.ventilador.encendido);
  TEST_ASSERT_TRUE(antes.calentador.encendido);

  entradas.en_pausa = true;
  espera_todo_en_pausa(ciclo(11));
  // Ni la renovación periódica (900 s) ni nada enciende mientras dure.
  for (uint32_t t = 12; t <= 2000; t++) {
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.atomizador_a.encendido || s.atomizador_b.encendido ||
                      s.ventilador.encendido || s.calentador.encendido);
  }
  espera_todo_en_pausa(lazo->salidas());
  TEST_ASSERT_EQUAL_UINT32(0, lazo->salidas().atomizador_a.encendido_s);
}

void test_en_pausa_el_calentador_no_instalado_sigue_diciendo_no_instalado() {
  entradas.calentador_instalado = false;
  entradas.en_pausa = true;
  const SalidasControl& s = ciclo(0);
  espera(s.calentador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_FALSE(s.calentador.instalado);
  espera(s.ventilador, false, motivo::PAUSA);
}

void test_la_pausa_manda_sobre_el_fallo_de_sensor_en_el_motivo() {
  entradas.sht45_ok = false;
  entradas.scd40_ok = false;
  entradas.en_pausa = true;
  espera_todo_en_pausa(avanzar(0, 5));
}

void test_al_terminar_la_pausa_se_retoma_desde_apagado() {
  // Humedad y temperatura dentro de la banda pero con los actuadores pidiendo (venían
  // de abajo), y el CO2 dentro de su histéresis con el ventilador extrayendo.
  entradas.humedad_pct = 80.0;
  entradas.temperatura_c = 15.0;
  avanzar(0, 61);  // pasa la renovación del arranque
  entradas.co2_ppm = 900;
  ciclo(62);
  entradas.humedad_pct = 88.0;
  entradas.temperatura_c = 20.5;
  entradas.co2_ppm = 750;
  const SalidasControl& antes = ciclo(63);
  espera(antes.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(antes.calentador, true, motivo::BAJO_CONSIGNA);
  espera(antes.ventilador, true, motivo::CO2_ALTO);

  entradas.en_pausa = true;
  espera_todo_en_pausa(avanzar(64, 100));

  // Termina: dentro de la banda, desde apagado no se pide nada.
  entradas.en_pausa = false;
  const SalidasControl& despues = ciclo(101);
  espera(despues.atomizador_a, false, motivo::EN_CONSIGNA);
  espera(despues.atomizador_b, false, motivo::EN_CONSIGNA);
  espera(despues.calentador, false, motivo::EN_CONSIGNA);
  espera(despues.ventilador, false, motivo::EN_CONSIGNA);

  // Y por debajo de la banda vuelve a encender como siempre.
  entradas.humedad_pct = 80.0;
  entradas.temperatura_c = 15.0;
  entradas.co2_ppm = 1200;
  const SalidasControl& luego = ciclo(102);
  espera(luego.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(luego.calentador, true, motivo::BAJO_CONSIGNA);
  espera(luego.ventilador, true, motivo::CO2_ALTO);
}

void test_la_renovacion_cortada_por_la_pausa_se_hace_entera_al_terminar() {
  // La del arranque va por el segundo 20 de 60 cuando empieza la pausa.
  espera(avanzar(0, 20).ventilador, true, motivo::RENOVACION);
  entradas.en_pausa = true;
  espera(avanzar(21, 80).ventilador, false, motivo::PAUSA);
  entradas.en_pausa = false;
  // Entera: 60 s desde que termina la pausa, no los 40 que faltaban.
  espera(ciclo(81).ventilador, true, motivo::RENOVACION);
  espera(avanzar(82, 140).ventilador, true, motivo::RENOVACION);
  espera(ciclo(141).ventilador, false, motivo::EN_CONSIGNA);
  // Y el periodo cuenta desde esa renovación.
  espera(avanzar(142, 980).ventilador, false, motivo::EN_CONSIGNA);
  espera(ciclo(981).ventilador, true, motivo::RENOVACION);
}

void test_la_renovacion_que_tocaba_durante_la_pausa_queda_pendiente() {
  avanzar(0, 61);
  entradas.en_pausa = true;
  // Toca en el 900, en plena pausa.
  espera(avanzar(62, 1000).ventilador, false, motivo::PAUSA);
  entradas.en_pausa = false;
  espera(ciclo(1001).ventilador, true, motivo::RENOVACION);
  espera(avanzar(1002, 1060).ventilador, true, motivo::RENOVACION);
  espera(ciclo(1061).ventilador, false, motivo::EN_CONSIGNA);
}

void test_una_pausa_sin_renovacion_por_medio_no_cambia_el_periodo() {
  avanzar(0, 61);
  entradas.en_pausa = true;
  avanzar(62, 300);
  entradas.en_pausa = false;
  espera(avanzar(301, 899).ventilador, false, motivo::EN_CONSIGNA);
  espera(ciclo(900).ventilador, true, motivo::RENOVACION);
}

void test_la_pausa_no_acorta_el_bloqueo_por_tiempo_maximo() {
  entradas.humedad_pct = 70.0;
  avanzar(0, 119);
  // Agota los 120 s: bloqueado 300 s, hasta el 420.
  espera(ciclo(120).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL_UINT32(300, lazo->salidas().atomizador_a.bloqueo_restante_s);

  // Pausa de mantenimiento corta en medio del bloqueo: se ve como pausa, pero el
  // bloqueo sigue contando y se sigue diciendo lo que le queda.
  entradas.en_pausa = true;
  const SalidasControl& en_pausa = avanzar(121, 200);
  espera(en_pausa.atomizador_a, false, motivo::PAUSA);
  TEST_ASSERT_EQUAL_UINT32(220, en_pausa.atomizador_a.bloqueo_restante_s);

  // Termina la pausa con la caja todavía seca: el bloqueo no se ha acortado.
  entradas.en_pausa = false;
  const SalidasControl& despues = ciclo(201);
  espera(despues.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(despues.atomizador_b, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL_UINT32(219, despues.atomizador_a.bloqueo_restante_s);
  espera(avanzar(202, 419).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(420).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_una_pausa_breve_no_pone_a_cero_el_tiempo_maximo() {
  entradas.humedad_pct = 70.0;
  avanzar(0, 99);
  // 100 s encendidos de 120 y una pausa de 60 s, menos que los 300 s de la de seguridad.
  entradas.en_pausa = true;
  avanzar(100, 160);
  entradas.en_pausa = false;
  espera(ciclo(161).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Solo le quedaban 20 s.
  espera(avanzar(162, 180).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(181).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_la_pausa_no_acorta_el_bloqueo_sin_efecto_ni_quita_su_aviso() {
  // Depósito vacío: tres ciclos al máximo sin subir la humedad.
  entradas.humedad_pct = 70.0;
  uint32_t t = 0;
  while (!es(ciclo(t).atomizador_a, motivo::SIN_EFECTO)) {
    t++;
    TEST_ASSERT_TRUE(t < 2000);
  }
  uint32_t bloqueado_en = t;
  TEST_ASSERT_TRUE(lazo->salidas().atomizador_a.sin_efecto);

  entradas.en_pausa = true;
  const SalidasControl& en_pausa = avanzar(t + 1, t + 600);
  espera(en_pausa.atomizador_a, false, motivo::PAUSA);
  TEST_ASSERT_TRUE(en_pausa.atomizador_a.sin_efecto);
  TEST_ASSERT_EQUAL_UINT32(BLOQUEO_SIN_EFECTO_S - 600, en_pausa.atomizador_a.bloqueo_restante_s);

  entradas.en_pausa = false;
  espera(ciclo(t + 601).atomizador_a, false, motivo::SIN_EFECTO);
  espera(avanzar(t + 602, bloqueado_en + BLOQUEO_SIN_EFECTO_S - 1).atomizador_a, false,
         motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->salidas().atomizador_a.sin_efecto);
}

void test_la_pausa_no_pone_a_cero_la_cuenta_de_ciclos_sin_efecto() {
  // Dos ciclos al máximo sin efecto (120 s encendido, 300 s de pausa de seguridad).
  entradas.humedad_pct = 70.0;
  avanzar(0, 120);
  avanzar(121, 540);
  espera(lazo->salidas().atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Pausa de mantenimiento con la humedad en consigna (la caja abierta no demuestra
  // que el atomizador funcione).
  entradas.en_pausa = true;
  entradas.humedad_pct = 95.0;
  avanzar(541, 900);
  entradas.en_pausa = false;
  entradas.humedad_pct = 70.0;
  // El tercer ciclo sin efecto sigue siendo el que bloquea.
  espera(ciclo(901).atomizador_a, true, motivo::BAJO_CONSIGNA);
  avanzar(902, 1020);
  espera(ciclo(1021).atomizador_a, false, motivo::SIN_EFECTO);
}

void test_el_estado_de_la_api_lleva_la_pausa_y_su_motivo() {
  entradas.humedad_pct = 70.0;
  entradas.en_pausa = true;
  avanzar(0, 5);
  Instantanea foto;
  foto.uptime_s = 5;
  foto.pausa_activa = true;
  foto.pausa_restante_s = 595;
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  const char* const ids[] = {"atomizador_a", "atomizador_b", "ventilador", "calentador"};
  for (const char* id : ids) {
    TEST_ASSERT_FALSE(d["actuadores"][id]["encendido"].as<bool>());
    TEST_ASSERT_EQUAL_STRING("pausa", d["actuadores"][id]["motivo"].as<const char*>());
  }
  TEST_ASSERT_TRUE(d["pausa"]["activa"].as<bool>());
  TEST_ASSERT_EQUAL(595, d["pausa"]["restante_s"].as<int>());

  // Sin pausa el grupo sigue estando, con restante_s a 0 diga lo que diga quien lo rellenó.
  foto.pausa_activa = false;
  d.clear();
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_FALSE(d["pausa"]["activa"].as<bool>());
  TEST_ASSERT_EQUAL(0, d["pausa"]["restante_s"].as<int>());
}

// --- Fuera de servicio ---

bool algo_encendido(const SalidasControl& s) {
  return s.atomizador_a.encendido || s.atomizador_b.encendido || s.ventilador.encendido ||
         s.calentador.encendido || s.ventilador_potencia_pct != 0;
}

void espera_todo_fuera_de_servicio(const SalidasControl& s) {
  espera(s.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  espera(s.atomizador_b, false, motivo::FUERA_DE_SERVICIO);
  espera(s.ventilador, false, motivo::FUERA_DE_SERVICIO);
  espera(s.calentador, false, motivo::FUERA_DE_SERVICIO);
  TEST_ASSERT_EQUAL(0, s.ventilador_potencia_pct);
  TEST_ASSERT_EQUAL_UINT32(0, s.atomizador_a.encendido_s);
  TEST_ASSERT_EQUAL_UINT32(0, s.ventilador.encendido_s);
  TEST_ASSERT_EQUAL_UINT32(0, s.calentador.encendido_s);
}

// Caja seca, fría y cargada de CO2: en servicio estaría todo encendido.
void caja_que_lo_pide_todo() {
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 15.0;
  entradas.co2_ppm = 2000;
}

void test_fuera_de_servicio_todo_queda_apagado_en_el_mismo_ciclo() {
  caja_que_lo_pide_todo();
  const SalidasControl& antes = avanzar(0, 10);
  TEST_ASSERT_TRUE(antes.atomizador_a.encendido && antes.atomizador_b.encendido &&
                   antes.ventilador.encendido && antes.calentador.encendido);

  entradas.fuera_de_servicio = true;
  espera_todo_fuera_de_servicio(ciclo(11));
}

void test_fuera_de_servicio_no_enciende_nada_en_dias() {
  caja_que_lo_pide_todo();
  entradas.fuera_de_servicio = true;
  // Tres días, con sus renovaciones periódicas (cada 900 s), sus bloqueos y sus pausas
  // de seguridad cumplidos de sobra: nada. De minuto en minuto para no eternizar el test,
  // y con un tramo segundo a segundo.
  for (uint32_t t = 0; t <= 4000; t++) TEST_ASSERT_FALSE(algo_encendido(ciclo(t)));
  for (uint32_t t = 4060; t <= 3 * 86400; t += 60) TEST_ASSERT_FALSE(algo_encendido(ciclo(t)));
  espera_todo_fuera_de_servicio(lazo->salidas());
}

void test_tras_un_reinicio_fuera_de_servicio_no_enciende_ni_la_renovacion_del_arranque() {
  // Un lazo recién creado es lo que hay tras un reinicio o una actualización: en servicio
  // empezaría la renovación de aire en el primer ciclo.
  caja_que_lo_pide_todo();
  entradas.fuera_de_servicio = true;
  TEST_ASSERT_FALSE(algo_encendido(lazo->salidas()));
  espera_todo_fuera_de_servicio(ciclo(0));
  for (uint32_t t = 1; t <= 2000; t++) TEST_ASSERT_FALSE(algo_encendido(ciclo(t)));

  // Reinicios repetidos en cualquier momento, con el uptime que sea y con los sensores
  // todavía sin lecturas o ya con ellas.
  const uint32_t arranques[] = {0, 1, 7, 59, 60, 61, 900, 4000000000u};
  for (uint32_t desde : arranques) {
    for (int con_sensores = 0; con_sensores < 2; con_sensores++) {
      delete lazo;
      lazo = new LazoControl();
      entradas.sht45_ok = con_sensores == 1;
      entradas.scd40_ok = con_sensores == 1;
      for (uint32_t t = 0; t <= 1000; t++) TEST_ASSERT_FALSE(algo_encendido(ciclo(desde + t)));
      espera_todo_fuera_de_servicio(lazo->salidas());
    }
  }
}

void test_fuera_de_servicio_la_prueba_enciende_solo_su_salida() {
  entradas.fuera_de_servicio = true;
  // Fuera de servicio se puede probar el cableado: la prueba enciende su salida y nada
  // más; en su tramo apagado, y al acabar, vuelve a estar todo fuera de servicio.
  uint32_t t = 0;
  entradas.prueba = Actuador::Ventilador;
  entradas.prueba_encendida = true;
  {
    const SalidasControl& s = ciclo(t++);
    espera(s.ventilador, true, motivo::PRUEBA);
    espera(s.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
    espera(s.atomizador_b, false, motivo::FUERA_DE_SERVICIO);
    espera(s.calentador, false, motivo::FUERA_DE_SERVICIO);
  }
  entradas.prueba_encendida = false;
  espera_todo_fuera_de_servicio(ciclo(t++));
  entradas.prueba = Actuador::AtomizadorA;
  entradas.prueba_encendida = true;
  {
    const SalidasControl& s = ciclo(t++);
    espera(s.atomizador_a, true, motivo::PRUEBA);
    espera(s.atomizador_b, false, motivo::FUERA_DE_SERVICIO);
    espera(s.ventilador, false, motivo::FUERA_DE_SERVICIO);
    espera(s.calentador, false, motivo::FUERA_DE_SERVICIO);
  }
  entradas.prueba = Actuador::Calentador;
  {
    const SalidasControl& s = ciclo(t++);
    espera(s.calentador, true, motivo::PRUEBA);
    espera(s.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  }
  // Sin prueba, nada: ni con los sensores pidiendo.
  entradas.prueba = Actuador::Ninguno;
  entradas.prueba_encendida = false;
  espera_todo_fuera_de_servicio(ciclo(t++));
  // La pausa de mantenimiento sí gana a la prueba, también fuera de servicio.
  entradas.en_pausa = true;
  entradas.prueba = Actuador::Ventilador;
  entradas.prueba_encendida = true;
  espera_todo_fuera_de_servicio(ciclo(t++));
}

void test_fuera_de_servicio_gana_a_la_pausa_y_al_fallo_de_sensor() {
  entradas.fuera_de_servicio = true;
  uint32_t t = 0;
  // Con pausa de mantenimiento a la vez, el motivo es el de fuera de servicio.
  entradas.en_pausa = true;
  espera_todo_fuera_de_servicio(ciclo(t++));
  entradas.en_pausa = false;
  // Y con los sensores caídos también.
  entradas.sht45_ok = false;
  entradas.scd40_ok = false;
  espera_todo_fuera_de_servicio(avanzar(t, t + 100));
}

void test_fuera_de_servicio_el_calentador_no_instalado_sigue_diciendo_no_instalado() {
  entradas.calentador_instalado = false;
  entradas.fuera_de_servicio = true;
  const SalidasControl& s = ciclo(0);
  espera(s.calentador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_FALSE(s.calentador.instalado);
  espera(s.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  espera(s.ventilador, false, motivo::FUERA_DE_SERVICIO);
}

void test_al_volver_a_servicio_regula_con_las_consignas_del_momento() {
  entradas.fuera_de_servicio = true;
  avanzar(0, 5000);
  // Mientras tanto alguien cambió las consignas: valen las nuevas, no las de antes.
  consignas.humedad_objetivo_pct = 80.0;
  consignas.temperatura_objetivo_c = 18.0;
  consignas.co2_maximo_ppm = 1500;
  entradas.humedad_pct = 78.0;    // dentro de la banda nueva (80 ± 5)
  entradas.temperatura_c = 17.5;  // dentro de la banda nueva (18 ± 1,5)
  entradas.co2_ppm = 1200;        // por debajo del máximo nuevo
  avanzar(5001, 5100);

  entradas.fuera_de_servicio = false;
  // Desde apagado y dentro de banda no se pide humedad ni calor; lo único que arranca es
  // la renovación de aire que no se hizo, entera.
  const SalidasControl& s = ciclo(5101);
  espera(s.atomizador_a, false, motivo::EN_CONSIGNA);
  espera(s.atomizador_b, false, motivo::EN_CONSIGNA);
  espera(s.calentador, false, motivo::EN_CONSIGNA);
  espera(s.ventilador, true, motivo::RENOVACION);
  espera(avanzar(5102, 5160).ventilador, true, motivo::RENOVACION);
  espera(ciclo(5161).ventilador, false, motivo::EN_CONSIGNA);

  // Por debajo de la banda nueva enciende como siempre.
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 15.0;
  entradas.co2_ppm = 1600;
  const SalidasControl& luego = ciclo(5162);
  espera(luego.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(luego.atomizador_b, true, motivo::BAJO_CONSIGNA);
  espera(luego.calentador, true, motivo::BAJO_CONSIGNA);
  espera(luego.ventilador, true, motivo::CO2_ALTO);
}

void test_al_volver_a_servicio_no_arrastra_lo_que_pedia_antes() {
  // Venía de abajo: dentro de la banda pero con los actuadores pidiendo.
  entradas.humedad_pct = 80.0;
  entradas.temperatura_c = 15.0;
  avanzar(0, 61);
  entradas.co2_ppm = 900;
  ciclo(62);
  entradas.humedad_pct = 88.0;
  entradas.temperatura_c = 20.5;
  entradas.co2_ppm = 750;
  const SalidasControl& antes = ciclo(63);
  espera(antes.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(antes.calentador, true, motivo::BAJO_CONSIGNA);
  espera(antes.ventilador, true, motivo::CO2_ALTO);

  entradas.fuera_de_servicio = true;
  espera_todo_fuera_de_servicio(avanzar(64, 100));
  entradas.fuera_de_servicio = false;
  const SalidasControl& despues = ciclo(101);
  espera(despues.atomizador_a, false, motivo::EN_CONSIGNA);
  espera(despues.atomizador_b, false, motivo::EN_CONSIGNA);
  espera(despues.calentador, false, motivo::EN_CONSIGNA);
  espera(despues.ventilador, false, motivo::EN_CONSIGNA);
}

void test_fuera_de_servicio_no_acorta_el_bloqueo_por_tiempo_maximo() {
  entradas.humedad_pct = 70.0;
  avanzar(0, 119);
  // Agota los 120 s: bloqueado 300 s, hasta el 420.
  espera(ciclo(120).atomizador_a, false, motivo::TIEMPO_MAXIMO);

  entradas.fuera_de_servicio = true;
  const SalidasControl& fuera = avanzar(121, 200);
  espera(fuera.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  TEST_ASSERT_EQUAL_UINT32(220, fuera.atomizador_a.bloqueo_restante_s);

  // Apagar y encender el modo no sirve para saltarse la pausa de seguridad.
  entradas.fuera_de_servicio = false;
  const SalidasControl& despues = ciclo(201);
  espera(despues.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(despues.atomizador_b, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL_UINT32(219, despues.atomizador_a.bloqueo_restante_s);
  espera(avanzar(202, 419).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(420).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_un_rato_breve_fuera_de_servicio_no_pone_a_cero_el_tiempo_maximo() {
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 15.0;
  avanzar(0, 99);
  // 100 s encendidos y 60 s fuera de servicio, menos que los 300 s de la pausa de seguridad.
  entradas.fuera_de_servicio = true;
  avanzar(100, 160);
  entradas.fuera_de_servicio = false;
  espera(ciclo(161).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // A los atomizadores solo les quedaban 20 s de sus 120.
  espera(avanzar(162, 180).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(181).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Y el calentador sigue con su cuenta: 100 s de antes más lo de ahora, de 600.
  espera(avanzar(182, 660).calentador, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(661).calentador, false, motivo::TIEMPO_MAXIMO);
}

void test_fuera_de_servicio_no_acorta_el_bloqueo_sin_efecto_ni_quita_su_aviso() {
  // Depósito vacío: tres ciclos al máximo sin subir la humedad.
  entradas.humedad_pct = 70.0;
  uint32_t t = 0;
  while (!es(ciclo(t).atomizador_a, motivo::SIN_EFECTO)) {
    t++;
    TEST_ASSERT_TRUE(t < 2000);
  }
  uint32_t bloqueado_en = t;

  entradas.fuera_de_servicio = true;
  const SalidasControl& fuera = avanzar(t + 1, t + 600);
  espera(fuera.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  TEST_ASSERT_TRUE(fuera.atomizador_a.sin_efecto);
  TEST_ASSERT_EQUAL_UINT32(BLOQUEO_SIN_EFECTO_S - 600, fuera.atomizador_a.bloqueo_restante_s);

  entradas.fuera_de_servicio = false;
  espera(ciclo(t + 601).atomizador_a, false, motivo::SIN_EFECTO);
  espera(avanzar(t + 602, bloqueado_en + BLOQUEO_SIN_EFECTO_S - 1).atomizador_a, false,
         motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(lazo->salidas().atomizador_a.sin_efecto);
}

void test_entrar_y_salir_de_servicio_nunca_supera_los_tiempos_maximos() {
  // Caja que lo pide todo y alguien que entra y sale del modo cada pocos segundos, con
  // varios ritmos: en ninguna ventana de (máximo + pausa) segundos un actuador pasa
  // encendido más de su máximo, igual que sin tocar el modo.
  caja_que_lo_pide_todo();
  consignas.co2_maximo_ppm = 800;
  const uint32_t ritmos[] = {2, 7, 45, 130, 301};
  for (uint32_t ritmo : ritmos) {
    delete lazo;
    lazo = new LazoControl();
    entradas.fuera_de_servicio = false;
    const uint32_t ventana_atomizadores = 120 + 300;
    const uint32_t ventana_calentador = 600 + 300;
    const uint32_t total = 6000;
    static bool atomizador[6001];
    static bool calentador[6001];
    for (uint32_t t = 0; t <= total; t++) {
      entradas.fuera_de_servicio = (t / ritmo) % 2 == 1;
      const SalidasControl& s = ciclo(t);
      if (entradas.fuera_de_servicio) TEST_ASSERT_FALSE(algo_encendido(s));
      atomizador[t] = s.atomizador_a.encendido || s.atomizador_b.encendido;
      calentador[t] = s.calentador.encendido;
    }
    uint32_t suma_atomizador = 0;
    uint32_t suma_calentador = 0;
    for (uint32_t t = 0; t <= total; t++) {
      suma_atomizador += atomizador[t] ? 1 : 0;
      suma_calentador += calentador[t] ? 1 : 0;
      if (t >= ventana_atomizadores) suma_atomizador -= atomizador[t - ventana_atomizadores] ? 1 : 0;
      if (t >= ventana_calentador) suma_calentador -= calentador[t - ventana_calentador] ? 1 : 0;
      TEST_ASSERT_TRUE(suma_atomizador <= 120);
      TEST_ASSERT_TRUE(suma_calentador <= 600);
    }
  }
}

void test_el_estado_de_la_api_lleva_el_fuera_de_servicio_y_su_motivo() {
  caja_que_lo_pide_todo();
  entradas.fuera_de_servicio = true;
  avanzar(0, 5);
  Instantanea foto;
  foto.uptime_s = 5;
  foto.fuera_de_servicio = true;
  volcar_actuadores(lazo->salidas(), foto);
  // Relés activos a nivel bajo y MOSFET a nivel alto: apagado es el nivel que toca a
  // cada uno.
  foto.atomizador_a.pin = 25;
  foto.atomizador_a.activo_bajo = true;
  foto.ventilador.pin = 27;
  foto.ventilador.activo_bajo = false;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  const char* const ids[] = {"atomizador_a", "atomizador_b", "ventilador", "calentador"};
  for (const char* id : ids) {
    TEST_ASSERT_FALSE(d["actuadores"][id]["encendido"].as<bool>());
    TEST_ASSERT_EQUAL_STRING("fuera_de_servicio", d["actuadores"][id]["motivo"].as<const char*>());
    TEST_ASSERT_EQUAL(0, d["actuadores"][id]["encendido_s"].as<int>());
  }
  TEST_ASSERT_EQUAL(0, d["actuadores"]["ventilador"]["potencia_pct"].as<int>());
  TEST_ASSERT_EQUAL_STRING("alto", d["actuadores"]["atomizador_a"]["salida"]["nivel"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("bajo", d["actuadores"]["ventilador"]["salida"]["nivel"].as<const char*>());
  TEST_ASSERT_TRUE(d["fuera_de_servicio"].as<bool>());
  TEST_ASSERT_FALSE(d["pausa"]["activa"].as<bool>());

  foto.fuera_de_servicio = false;
  d.clear();
  deserializeJson(d, serializar_estado(foto));
  TEST_ASSERT_FALSE(d["fuera_de_servicio"].as<bool>());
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

// --- Prueba de una salida (POST /api/prueba) ---

// Un actuador instalado, apagado y sin bloqueo: lo que ve la prueba cuando todo va bien.
EstadoActuador libre() {
  EstadoActuador estado;
  estado.motivo = motivo::EN_CONSIGNA;
  return estado;
}

void test_la_prueba_se_apaga_sola_al_cumplirse_el_tiempo() {
  PruebaSalidas prueba;
  TEST_ASSERT_FALSE(prueba.activa(10000));
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 5, 1, 10000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
  TEST_ASSERT_TRUE(prueba.actuador(10000) == Actuador::Ventilador);
  TEST_ASSERT_TRUE(prueba.encendida(10000));
  TEST_ASSERT_EQUAL_UINT32(5, prueba.restante_s(10000));
  TEST_ASSERT_TRUE(prueba.encendida(14999));
  TEST_ASSERT_EQUAL_UINT32(1, prueba.restante_s(14999));
  // Cumplido el tiempo, ni activa ni encendida, sin que nadie la termine.
  TEST_ASSERT_FALSE(prueba.activa(15000));
  TEST_ASSERT_FALSE(prueba.encendida(15000));
  TEST_ASSERT_TRUE(prueba.actuador(15000) == Actuador::Ninguno);
  TEST_ASSERT_EQUAL_UINT32(0, prueba.restante_s(15000));
  TEST_ASSERT_FALSE(prueba.encendida(UINT64_C(5000000000)));
}

void test_la_prueba_rechaza_las_duraciones_fuera_de_rango() {
  // Ventilador, de 1 a 10 s; lo que calienta o moja, de 1 a 5 s.
  TEST_ASSERT_TRUE(prueba_valida(Actuador::Ventilador, 1, 1));
  TEST_ASSERT_TRUE(prueba_valida(Actuador::Ventilador, 10, 1));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Ventilador, 0, 1));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Ventilador, 11, 1));
  const Actuador cortos[] = {Actuador::AtomizadorA, Actuador::AtomizadorB, Actuador::Calentador};
  for (Actuador actuador : cortos) {
    TEST_ASSERT_TRUE(prueba_valida(actuador, 1, 1));
    TEST_ASSERT_TRUE(prueba_valida(actuador, 5, 1));
    TEST_ASSERT_FALSE(prueba_valida(actuador, 0, 1));
    TEST_ASSERT_FALSE(prueba_valida(actuador, 6, 1));
    TEST_ASSERT_FALSE(prueba_valida(actuador, 10, 1));
  }
  // Las repeticiones suman: el total encendido no pasa del máximo.
  TEST_ASSERT_TRUE(prueba_valida(Actuador::Calentador, 1, 3));
  TEST_ASSERT_TRUE(prueba_valida(Actuador::Calentador, 2, 2));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Calentador, 2, 3));
  TEST_ASSERT_TRUE(prueba_valida(Actuador::Ventilador, 3, 3));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Ventilador, 4, 3));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Ventilador, 1, 0));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Ventilador, 1, 4));
  TEST_ASSERT_FALSE(prueba_valida(Actuador::Ninguno, 1, 1));

  PruebaSalidas prueba;
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 11, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 6, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::AtomizadorA, 0, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ninguno, 1, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Invalida);
  TEST_ASSERT_FALSE(prueba.activa(1000));
  // Una rechazada no cuenta para la espera.
  TEST_ASSERT_EQUAL_UINT32(0, prueba.espera_restante_s(Actuador::Ventilador, 1000));
}

void test_no_se_admite_una_segunda_prueba_simultanea() {
  PruebaSalidas prueba;
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 10, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
  // Ni del mismo actuador ni de otro, y la que estaba sigue como estaba.
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 10, 1, 4000, libre(), false) ==
                   ResultadoPrueba::EnCurso);
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 4000, libre(), false) ==
                   ResultadoPrueba::EnCurso);
  TEST_ASSERT_TRUE(prueba.actuador(4000) == Actuador::Ventilador);
  TEST_ASSERT_EQUAL_UINT32(7, prueba.restante_s(4000));
  // En cuanto termina, otro actuador puede.
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 11000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
}

void test_no_se_repite_la_prueba_de_un_actuador_antes_de_60_s() {
  PruebaSalidas prueba;
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 1000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
  // La espera cuenta desde el final (6000 ms): hasta 66000 no se puede.
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 6000, libre(), false) ==
                   ResultadoPrueba::Espera);
  TEST_ASSERT_EQUAL_UINT32(60, prueba.espera_restante_s(Actuador::Calentador, 6000));
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 1, 1, 65999, libre(), false) ==
                   ResultadoPrueba::Espera);
  TEST_ASSERT_EQUAL_UINT32(1, prueba.espera_restante_s(Actuador::Calentador, 65999));
  TEST_ASSERT_FALSE(prueba.activa(65999));
  // La espera es de cada actuador: otro no tiene que esperar.
  TEST_ASSERT_EQUAL_UINT32(0, prueba.espera_restante_s(Actuador::Ventilador, 6000));
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 1, 1, 6000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
  TEST_ASSERT_EQUAL_UINT32(0, prueba.espera_restante_s(Actuador::Calentador, 66000));
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 66000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
}

void test_la_prueba_con_repeticiones_parpadea_y_termina_apagada() {
  PruebaSalidas prueba;
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 1, 3, 20000, libre(), false) ==
                   ResultadoPrueba::Aceptada);
  // 1 s encendido, 1 s apagado, tres veces: 5 s en total.
  TEST_ASSERT_EQUAL_UINT32(5, prueba.restante_s(20000));
  const bool esperado[] = {true, false, true, false, true};
  for (int i = 0; i < 5; i++) {
    TEST_ASSERT_TRUE(prueba.activa(20000 + i * 1000));
    TEST_ASSERT_EQUAL(esperado[i], prueba.encendida(20000 + i * 1000));
    TEST_ASSERT_EQUAL(esperado[i], prueba.encendida(20999 + i * 1000));
  }
  TEST_ASSERT_FALSE(prueba.activa(25000));
  TEST_ASSERT_FALSE(prueba.encendida(25000));
  TEST_ASSERT_EQUAL_UINT32(60, prueba.espera_restante_s(Actuador::Ventilador, 25000));
}

void test_la_prueba_no_se_admite_bloqueado_no_instalado_ni_en_pausa() {
  PruebaSalidas prueba;
  EstadoActuador bloqueado = libre();
  bloqueado.motivo = motivo::TIEMPO_MAXIMO;
  bloqueado.bloqueo_restante_s = 120;
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::AtomizadorA, 5, 1, 1000, bloqueado, false) ==
                   ResultadoPrueba::Bloqueado);
  EstadoActuador sin_efecto = libre();
  sin_efecto.motivo = motivo::SIN_EFECTO;
  sin_efecto.sin_efecto = true;
  sin_efecto.bloqueo_restante_s = 1500;
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 1000, sin_efecto, false) ==
                   ResultadoPrueba::Bloqueado);
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Calentador, 5, 1, 1000, actuador_sin_control(false),
                                false) == ResultadoPrueba::NoInstalado);
  TEST_ASSERT_TRUE(prueba.pedir(Actuador::Ventilador, 5, 1, 1000, libre(), true) ==
                   ResultadoPrueba::EnPausa);
  TEST_ASSERT_FALSE(prueba.activa(1000));
}

void test_cortar_la_prueba_la_termina_y_la_espera_cuenta_desde_el_corte() {
  PruebaSalidas prueba;
  prueba.cortar(500);  // sin prueba no hace nada
  TEST_ASSERT_EQUAL_UINT32(0, prueba.espera_restante_s(Actuador::Ventilador, 500));
  prueba.pedir(Actuador::Ventilador, 10, 1, 1000, libre(), false);
  prueba.cortar(3000);
  TEST_ASSERT_FALSE(prueba.activa(3000));
  TEST_ASSERT_FALSE(prueba.encendida(3000));
  TEST_ASSERT_EQUAL_UINT32(60, prueba.espera_restante_s(Actuador::Ventilador, 3000));
  TEST_ASSERT_EQUAL_UINT32(0, prueba.espera_restante_s(Actuador::Ventilador, 63000));
}

void test_los_ids_de_los_actuadores_van_y_vuelven() {
  const Actuador todos[] = {Actuador::AtomizadorA, Actuador::AtomizadorB, Actuador::Ventilador,
                            Actuador::Calentador};
  const char* const ids[] = {"atomizador_a", "atomizador_b", "ventilador", "calentador"};
  for (int i = 0; i < 4; i++) {
    TEST_ASSERT_EQUAL_STRING(ids[i], id_actuador(todos[i]));
    TEST_ASSERT_TRUE(actuador_por_id(ids[i]) == todos[i]);
  }
  TEST_ASSERT_NULL(id_actuador(Actuador::Ninguno));
  TEST_ASSERT_TRUE(actuador_por_id("luz") == Actuador::Ninguno);
  TEST_ASSERT_TRUE(actuador_por_id("") == Actuador::Ninguno);
  TEST_ASSERT_TRUE(actuador_por_id(nullptr) == Actuador::Ninguno);
}

// Pone la prueba en las entradas del lazo.
void probar(Actuador actuador, bool encendida) {
  entradas.prueba = actuador;
  entradas.prueba_encendida = encendida;
}

void test_la_prueba_enciende_sin_mirar_sensores_y_solo_ese_actuador() {
  avanzar(0, 100);  // pasada la renovación del arranque, todo en consigna y apagado
  // Sin ningún sensor y con la caja fría y seca: nada debería encenderse.
  entradas.sht45_ok = false;
  entradas.scd40_ok = false;
  entradas.humedad_pct = 40;
  entradas.temperatura_c = 5;
  const SalidasControl& antes = ciclo(101);
  espera(antes.calentador, false, motivo::FALLO_SENSOR);

  probar(Actuador::Calentador, true);
  const SalidasControl& s = ciclo(102);
  espera(s.calentador, true, motivo::PRUEBA);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(s.atomizador_b, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_FALSE(s.ventilador.encendido);
  TEST_ASSERT_EQUAL_UINT32(3, avanzar(103, 105).calentador.encendido_s);

  // Termina la prueba: vuelve a mandar el lazo, que sin sensor lo quiere apagado.
  probar(Actuador::Ninguno, false);
  espera(ciclo(106).calentador, false, motivo::FALLO_SENSOR);
}

void test_la_prueba_enciende_cada_actuador_con_el_motivo_prueba() {
  avanzar(0, 100);
  probar(Actuador::AtomizadorA, true);
  const SalidasControl& a = ciclo(101);
  espera(a.atomizador_a, true, motivo::PRUEBA);
  espera(a.atomizador_b, false, motivo::EN_CONSIGNA);
  probar(Actuador::AtomizadorB, true);
  const SalidasControl& b = ciclo(102);
  espera(b.atomizador_a, false, motivo::EN_CONSIGNA);
  espera(b.atomizador_b, true, motivo::PRUEBA);
  probar(Actuador::Ventilador, true);
  const SalidasControl& v = ciclo(103);
  espera(v.atomizador_b, false, motivo::EN_CONSIGNA);
  espera(v.ventilador, true, motivo::PRUEBA);
  TEST_ASSERT_EQUAL(100, v.ventilador_potencia_pct);
  probar(Actuador::Ninguno, false);
  const SalidasControl& fin = ciclo(104);
  espera(fin.ventilador, false, motivo::EN_CONSIGNA);
  TEST_ASSERT_EQUAL(0, fin.ventilador_potencia_pct);
}

void test_en_los_tramos_apagados_la_prueba_manda_sobre_el_lazo() {
  // El lazo quiere humedad y ventilación por CO2: en el parpadeo se tienen que apagar.
  entradas.humedad_pct = 70;
  entradas.co2_ppm = 2000;
  const SalidasControl& antes = avanzar(0, 100);
  espera(antes.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(antes.ventilador, true, motivo::CO2_ALTO);

  probar(Actuador::Ventilador, false);
  const SalidasControl& s = ciclo(101);
  espera(s.ventilador, false, motivo::PRUEBA);
  espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
  probar(Actuador::Ventilador, true);
  espera(ciclo(102).ventilador, true, motivo::PRUEBA);
  probar(Actuador::AtomizadorA, false);
  const SalidasControl& t = ciclo(103);
  espera(t.atomizador_a, false, motivo::PRUEBA);
  espera(t.atomizador_b, true, motivo::BAJO_CONSIGNA);
  espera(t.ventilador, true, motivo::CO2_ALTO);
  // Al terminar, el lazo sigue donde estaba.
  probar(Actuador::Ninguno, false);
  espera(ciclo(104).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_el_tiempo_de_la_prueba_cuenta_para_el_tiempo_maximo() {
  avanzar(0, 100);
  // 5 s de prueba del atomizador A y, sin pausa entre medias, el lazo pide humedad.
  probar(Actuador::AtomizadorA, true);
  avanzar(101, 105);
  probar(Actuador::Ninguno, false);
  entradas.humedad_pct = 70;
  const SalidasControl& s = avanzar(106, 220);
  // El B lleva 115 s y sigue; el A, con los 5 de la prueba, ha llegado a los 120.
  espera(s.atomizador_b, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_TRUE(ciclo(220).atomizador_a.encendido);
  const SalidasControl& t = ciclo(221);
  espera(t.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(t.atomizador_b, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(222, 226).atomizador_b, false, motivo::TIEMPO_MAXIMO);
}

void test_la_prueba_tambien_cuenta_si_hubo_un_rato_apagado_mas_corto_que_la_pausa() {
  consignas.max_calentador_s = 60;
  avanzar(0, 100);
  probar(Actuador::Calentador, true);
  avanzar(101, 105);  // encendido de 101 a 106: 5 s
  probar(Actuador::Ninguno, false);
  avanzar(106, 150);  // apagado mucho menos que la pausa de 300 s
  entradas.temperatura_c = 15;
  // Le quedan 55 s de los 60: se enciende en 151 y agota el máximo en 206.
  espera(avanzar(151, 205).calentador, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(206).calentador, false, motivo::TIEMPO_MAXIMO);
}

void test_la_prueba_no_enciende_un_actuador_bloqueado() {
  entradas.humedad_pct = 70;
  const SalidasControl& s = avanzar(0, 121);
  espera(s.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // La API no la admitiría; si llegara al lazo, el bloqueo sigue mandando.
  probar(Actuador::AtomizadorA, true);
  const SalidasControl& t = avanzar(122, 130);
  espera(t.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_TRUE(t.atomizador_a.bloqueo_restante_s > 0);
}

void test_la_prueba_no_se_salta_el_tiempo_maximo() {
  // Con un máximo muy corto, la prueba lo agota como cualquier otro tramo.
  consignas.max_ventilador_s = 3;
  consignas.renovacion_duracion_s = 1;
  avanzar(0, 400);
  probar(Actuador::Ventilador, true);
  espera(avanzar(401, 403).ventilador, true, motivo::PRUEBA);
  const SalidasControl& s = ciclo(404);
  espera(s.ventilador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(0, s.ventilador_potencia_pct);
}

void test_la_pausa_de_mantenimiento_gana_a_la_prueba() {
  avanzar(0, 100);
  probar(Actuador::Calentador, true);
  espera(ciclo(101).calentador, true, motivo::PRUEBA);
  entradas.en_pausa = true;
  const SalidasControl& s = ciclo(102);
  espera(s.calentador, false, motivo::PAUSA);
  probar(Actuador::Ventilador, true);
  espera(ciclo(103).ventilador, false, motivo::PAUSA);
}

void test_la_prueba_no_enciende_un_calentador_no_instalado() {
  entradas.calentador_instalado = false;
  avanzar(0, 100);
  probar(Actuador::Calentador, true);
  const SalidasControl& s = ciclo(101);
  espera(s.calentador, false, motivo::NO_INSTALADO);
  TEST_ASSERT_FALSE(s.calentador.instalado);
}

void test_la_prueba_del_ventilador_no_cuenta_como_renovacion() {
  avanzar(0, 890);
  // La prueba pilla el momento en que tocaba renovar (900 s): la renovación espera.
  probar(Actuador::Ventilador, true);
  espera(avanzar(891, 899).ventilador, true, motivo::PRUEBA);
  probar(Actuador::Ventilador, false);
  espera(avanzar(900, 902).ventilador, false, motivo::PRUEBA);
  probar(Actuador::Ninguno, false);
  // Terminada, se hace entera: 60 s desde ahora.
  espera(ciclo(903).ventilador, true, motivo::RENOVACION);
  espera(avanzar(904, 962).ventilador, true, motivo::RENOVACION);
  espera(ciclo(963).ventilador, false, motivo::EN_CONSIGNA);
}

void test_la_prueba_no_cuenta_ciclos_sin_efecto() {
  // Dos ciclos al máximo sin subir la humedad; el tercero bloquearía 30 min.
  entradas.humedad_pct = 70;
  avanzar(0, 120 + 300 + 120 + 300);
  uint32_t t = 840;
  TEST_ASSERT_FALSE(lazo->salidas().atomizador_a.sin_efecto);
  // Una prueba con el sensor caído no dice nada del efecto: ni cuenta ni perdona.
  entradas.sht45_ok = false;
  probar(Actuador::AtomizadorA, true);
  espera(avanzar(t + 1, t + 5).atomizador_a, true, motivo::PRUEBA);
  probar(Actuador::Ninguno, false);
  const SalidasControl& s = ciclo(t + 6);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_FALSE(s.atomizador_a.sin_efecto);
}

void test_el_estado_de_la_api_lleva_el_motivo_prueba() {
  avanzar(0, 100);
  probar(Actuador::Ventilador, true);
  ciclo(101);
  Instantanea foto;
  foto.uptime_s = 101;
  volcar_actuadores(lazo->salidas(), foto);
  foto.prueba_actuador = id_actuador(Actuador::Ventilador);
  foto.prueba_restante_s = 4;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["actuadores"]["ventilador"]["encendido"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("prueba", d["actuadores"]["ventilador"]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(100, d["actuadores"]["ventilador"]["potencia_pct"].as<int>());
  TEST_ASSERT_EQUAL_STRING("ventilador", d["prueba"]["actuador"].as<const char*>());
  TEST_ASSERT_EQUAL(4, d["prueba"]["restante_s"].as<int>());
}

// --- Nebulización por ráfagas con reposo ---

void test_con_rafaga_y_reposo_el_atomizador_alterna() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  // 10 s de niebla...
  const SalidasControl& empieza = ciclo(0);
  espera(empieza.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(empieza.atomizador_b, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& casi = avanzar(1, 9);
  espera(casi.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(9, casi.atomizador_a.encendido_s);
  // ...30 s de reposo, apagados los dos y sin bloqueo...
  const SalidasControl& reposa = ciclo(10);
  espera(reposa.atomizador_a, false, motivo::REPOSO);
  espera(reposa.atomizador_b, false, motivo::REPOSO);
  TEST_ASSERT_EQUAL(0, reposa.atomizador_a.bloqueo_restante_s);
  for (uint32_t t = 11; t < 40; t++) espera(ciclo(t).atomizador_a, false, motivo::REPOSO);
  // ...y, como sigue faltando humedad, otra ráfaga.
  espera(ciclo(40).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(49).atomizador_b, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(50).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(79).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(80).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // El calentador y el ventilador no saben nada de ráfagas.
  espera(lazo->salidas().calentador, false, motivo::EN_CONSIGNA);
}

void test_durante_el_reposo_no_se_decide_con_la_humedad() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  avanzar(0, 10);
  // La niebla pasa por delante del sensor: un pico por encima de objetivo + banda en
  // pleno reposo no cuenta como «en consigna».
  entradas.humedad_pct = 99.0;
  espera(avanzar(11, 30).atomizador_a, false, motivo::REPOSO);
  // Repartida, la humedad queda dentro de la banda: al acabar el reposo sigue nebulizando
  // hasta objetivo + banda, como sin ráfagas.
  entradas.humedad_pct = 88.0;
  espera(avanzar(31, 39).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(40).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_si_tras_el_reposo_hay_humedad_no_hay_otra_rafaga() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  avanzar(0, 10);
  entradas.humedad_pct = 95.0;  // objetivo + banda
  espera(avanzar(11, 39).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(40).atomizador_a, false, motivo::EN_CONSIGNA);
  espera(avanzar(41, 200).atomizador_a, false, motivo::EN_CONSIGNA);
  // Cuando vuelve a faltar, la ráfaga empieza entera.
  entradas.humedad_pct = 84.0;
  espera(ciclo(201).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(210).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(211).atomizador_a, false, motivo::REPOSO);
}

void test_la_rafaga_se_corta_al_llegar_a_consigna() {
  entradas.atomizadores_rafaga_s = 60;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  espera(avanzar(0, 20).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.humedad_pct = 95.0;
  // En consigna, no en reposo: no queda nada que esperar.
  espera(ciclo(21).atomizador_a, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 84.0;
  espera(ciclo(22).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_con_rafagas_nunca_se_supera_el_tiempo_maximo_acumulado() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 60.0;  // no sube: pide niebla todo el rato
  uint32_t niebla_s = 0;        // segundos encendido desde el último bloqueo
  int rafagas = 0;
  int bloqueos = 0;
  bool antes_encendido = false;
  bool antes_bloqueado = false;
  uint32_t primer_bloqueo_s = 0;
  for (uint32_t t = 0; t < 2000; t++) {
    const EstadoActuador a = ciclo(t).atomizador_a;
    const EstadoActuador b = lazo->salidas().atomizador_b;
    TEST_ASSERT_EQUAL(a.encendido, b.encendido);
    bool bloqueado = es(a, motivo::TIEMPO_MAXIMO) || es(a, motivo::SIN_EFECTO);
    if (bloqueado && !antes_bloqueado) {
      // Ni un segundo más de niebla que `atomizadores_s`, sumando todas las ráfagas.
      TEST_ASSERT_EQUAL(120, niebla_s);
      if (bloqueos++ == 0) primer_bloqueo_s = t;
      niebla_s = 0;
    }
    if (a.encendido) {
      niebla_s++;
      if (!antes_encendido) rafagas++;
    } else if (!bloqueado) {
      TEST_ASSERT_EQUAL_STRING(motivo::REPOSO, a.motivo);
    }
    TEST_ASSERT_TRUE(niebla_s <= 120);
    antes_encendido = a.encendido;
    antes_bloqueado = bloqueado;
  }
  // Doce ráfagas de 10 s hacen los 120 s: la que haría trece ya no enciende, y toca la
  // pausa de seguridad entera (300 s) antes de la siguiente.
  TEST_ASSERT_EQUAL(480, primer_bloqueo_s);
  TEST_ASSERT_TRUE(bloqueos >= 2);
  TEST_ASSERT_TRUE(rafagas >= 24);
}

void test_tras_la_pausa_de_seguridad_las_rafagas_empiezan_de_nuevo() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 60.0;
  const SalidasControl& tope = avanzar(0, 480);
  espera(tope.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, tope.atomizador_a.bloqueo_restante_s);
  espera(avanzar(481, 779).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Sin reposo pendiente: enciende en cuanto acaba el bloqueo, y con la ráfaga entera.
  espera(ciclo(780).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(789).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(790).atomizador_a, false, motivo::REPOSO);
}

void test_sin_efecto_cuenta_rafagas_equivalentes_a_un_ciclo() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 60.0;  // depósito vacío
  // Cada 120 s de niebla (12 ráfagas) cuentan como un ciclo al máximo: 480, 1260 y 2040.
  espera(avanzar(0, 480).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(avanzar(481, 1260).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_FALSE(lazo->salidas().atomizador_a.sin_efecto);
  for (uint32_t t = 1261; t < 2040; t++) {
    TEST_ASSERT_FALSE(ciclo(t).atomizador_a.sin_efecto);
  }
  const SalidasControl& tope = ciclo(2040);
  espera(tope.atomizador_a, false, motivo::SIN_EFECTO);
  espera(tope.atomizador_b, false, motivo::SIN_EFECTO);
  TEST_ASSERT_TRUE(tope.atomizador_a.sin_efecto);
  TEST_ASSERT_EQUAL(1800, tope.atomizador_a.bloqueo_restante_s);
  // Media hora sin una sola ráfaga.
  for (uint32_t t = 2041; t < 3840; t++) {
    TEST_ASSERT_FALSE(ciclo(t).atomizador_a.encendido);
  }
}

void test_con_rafagas_y_subida_suficiente_no_hay_sin_efecto() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 60.0;
  for (uint32_t t = 0; t < 4000; t++) {
    // Sube poco a poco, sin llegar a consigna: 2 puntos o más por cada ciclo de niebla.
    if (t % 400 == 399 && entradas.humedad_pct < 80.0) entradas.humedad_pct += 2.0;
    const SalidasControl& s = ciclo(t);
    TEST_ASSERT_FALSE(s.atomizador_a.sin_efecto);
    TEST_ASSERT_FALSE(es(s.atomizador_a, motivo::SIN_EFECTO));
  }
}

void test_el_reposo_no_cuenta_como_llegar_a_consigna_para_sin_efecto() {
  // Si el reposo borrara la cuenta de ciclos sin efecto, con ráfagas nunca se detectaría
  // el depósito vacío: tiene que saltar igual con una ráfaga larga y pocos reposos.
  entradas.atomizadores_rafaga_s = 60;
  entradas.atomizadores_reposo_s = 60;
  entradas.humedad_pct = 60.0;
  bool sin_efecto = false;
  for (uint32_t t = 0; t < 2000 && !sin_efecto; t++) sin_efecto = ciclo(t).atomizador_a.sin_efecto;
  TEST_ASSERT_TRUE(sin_efecto);
}

void test_sin_sht45_el_reposo_se_olvida_y_manda_el_fallo() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  espera(avanzar(0, 15).atomizador_a, false, motivo::REPOSO);
  entradas.sht45_ok = false;
  espera(ciclo(16).atomizador_a, false, motivo::FALLO_SENSOR);
  espera(ciclo(20).atomizador_a, false, motivo::FALLO_SENSOR);
  // Vuelve el sensor: se decide de nuevo desde apagado, con una ráfaga entera.
  entradas.sht45_ok = true;
  espera(ciclo(21).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(30).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(31).atomizador_a, false, motivo::REPOSO);
  // Y en plena ráfaga, el fallo apaga igual.
  espera(ciclo(61).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.sht45_ok = false;
  espera(ciclo(62).atomizador_a, false, motivo::FALLO_SENSOR);
}

void test_la_pausa_de_mantenimiento_gana_al_reposo() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  espera(avanzar(0, 15).atomizador_a, false, motivo::REPOSO);
  entradas.en_pausa = true;
  espera(ciclo(16).atomizador_a, false, motivo::PAUSA);
  espera(ciclo(100).atomizador_a, false, motivo::PAUSA);
  entradas.en_pausa = false;
  espera(ciclo(101).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_quitar_el_reposo_a_medias_vuelve_a_la_niebla_seguida() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  espera(avanzar(0, 15).atomizador_a, false, motivo::REPOSO);
  entradas.atomizadores_reposo_s = 0;
  espera(ciclo(16).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Sin reposo, `rafaga_s` no hace nada: sigue hasta el tiempo máximo (lleva 10 s).
  espera(avanzar(17, 125).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(126).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_sin_reposo_la_rafaga_no_cambia_nada() {
  // Reposo 0 con una ráfaga corta: niebla seguida hasta el tiempo máximo,
  // pausa de seguridad y vuelta a empezar, sin pasar nunca por `reposo`.
  entradas.humedad_pct = 60.0;
  entradas.atomizadores_reposo_s = 0;
  LazoControl de_otra;
  EntradasControl otra = entradas;
  entradas.atomizadores_rafaga_s = 5;
  otra.atomizadores_rafaga_s = 600;
  for (uint32_t t = 0; t < 1500; t++) {
    const EstadoActuador a = ciclo(t).atomizador_a;
    otra.ahora_s = t;
    const EstadoActuador f = de_otra.actualizar(otra, consignas).atomizador_a;
    TEST_ASSERT_EQUAL(f.encendido, a.encendido);
    TEST_ASSERT_EQUAL_STRING(f.motivo, a.motivo);
    TEST_ASSERT_EQUAL(f.encendido_s, a.encendido_s);
    TEST_ASSERT_EQUAL(f.bloqueo_restante_s, a.bloqueo_restante_s);
    TEST_ASSERT_FALSE(es(a, motivo::REPOSO));
  }
}

void test_una_rafaga_mas_larga_que_el_tiempo_maximo_la_corta_el_tiempo_maximo() {
  entradas.atomizadores_rafaga_s = 600;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 60.0;
  espera(avanzar(0, 119).atomizador_a, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& tope = ciclo(120);
  espera(tope.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, tope.atomizador_a.bloqueo_restante_s);
  espera(avanzar(121, 419).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(420).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_la_prueba_de_una_salida_manda_sobre_el_reposo() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  espera(avanzar(0, 15).atomizador_a, false, motivo::REPOSO);
  entradas.prueba = Actuador::AtomizadorA;
  entradas.prueba_encendida = true;
  const SalidasControl& s = ciclo(16);
  espera(s.atomizador_a, true, motivo::PRUEBA);
  espera(s.atomizador_b, false, motivo::REPOSO);
}

void test_las_rafagas_aguantan_el_desbordamiento_del_reloj() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  uint32_t inicio = 0xFFFFFFF0u;
  espera(ciclo(inicio).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(inicio + 9).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(inicio + 10).atomizador_a, false, motivo::REPOSO);
  espera(ciclo(inicio + 39).atomizador_a, false, motivo::REPOSO);  // ya desbordó
  espera(ciclo(inicio + 40).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

// --- Sensor de nivel del depósito (`sin_agua`) ---

void test_sin_agua_los_atomizadores_no_encienden_y_el_motivo_es_sin_agua() {
  entradas.humedad_pct = 70.0;
  entradas.temperatura_c = 10.0;
  entradas.sin_agua = true;
  for (uint32_t t = 0; t <= 2000; t++) {
    const SalidasControl& s = ciclo(t);
    espera(s.atomizador_a, false, motivo::SIN_AGUA);
    espera(s.atomizador_b, false, motivo::SIN_AGUA);
    TEST_ASSERT_EQUAL(0, s.atomizador_a.bloqueo_restante_s);
    TEST_ASSERT_FALSE(s.atomizador_a.sin_efecto);
  }
  // Lo demás sigue con el lazo: el calentador no depende del agua.
  TEST_ASSERT_TRUE(es(lazo->salidas().calentador, motivo::BAJO_CONSIGNA) ||
                   es(lazo->salidas().calentador, motivo::TIEMPO_MAXIMO) ||
                   es(lazo->salidas().calentador, motivo::SIN_EFECTO));
}

void test_sin_agua_no_toca_el_calentador_ni_el_ventilador() {
  LazoControl otro;
  entradas.humedad_pct = 90.0;
  entradas.temperatura_c = 10.0;
  entradas.co2_ppm = 1500;
  for (uint32_t t = 0; t <= 3000; t++) {
    entradas.ahora_s = t;
    entradas.sin_agua = false;
    SalidasControl con_agua = otro.actualizar(entradas, consignas);
    entradas.sin_agua = true;
    const SalidasControl& sin_agua = lazo->actualizar(entradas, consignas);
    TEST_ASSERT_EQUAL(con_agua.calentador.encendido, sin_agua.calentador.encendido);
    TEST_ASSERT_EQUAL_STRING(con_agua.calentador.motivo, sin_agua.calentador.motivo);
    TEST_ASSERT_EQUAL(con_agua.ventilador.encendido, sin_agua.ventilador.encendido);
    TEST_ASSERT_EQUAL_STRING(con_agua.ventilador.motivo, sin_agua.ventilador.motivo);
  }
}

void test_quedarse_sin_agua_apaga_los_atomizadores_en_ese_ciclo_y_al_volver_siguen() {
  entradas.humedad_pct = 70.0;
  espera(avanzar(0, 30).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.sin_agua = true;
  const SalidasControl& s = ciclo(31);
  espera(s.atomizador_a, false, motivo::SIN_AGUA);
  espera(s.atomizador_b, false, motivo::SIN_AGUA);
  avanzar(32, 60);
  entradas.sin_agua = false;
  espera(ciclo(61).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_sin_agua_y_con_la_humedad_en_consigna_el_motivo_sigue_siendo_sin_agua() {
  entradas.sin_agua = true;
  const SalidasControl& s = ciclo(0);
  // No hace falta niebla, pero la caja dice por qué no la habría: es lo que hay que arreglar.
  espera(s.atomizador_a, false, motivo::SIN_AGUA);
}

void test_sin_agua_no_alarga_ni_acorta_el_tiempo_maximo() {
  entradas.humedad_pct = 70.0;
  // 100 s de niebla, 20 s sin agua (menos que la pausa de 300 s) y otra vez agua: los
  // tramos se suman, y a los 120 s de niebla toca la pausa de seguridad entera.
  espera(avanzar(0, 100).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.sin_agua = true;
  avanzar(101, 120);
  entradas.sin_agua = false;
  espera(avanzar(121, 139).atomizador_a, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& s = ciclo(141);
  espera(s.atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_TRUE(s.atomizador_a.bloqueo_restante_s > 290);
}

void test_sin_agua_tapa_el_motivo_del_bloqueo_pero_el_bloqueo_sigue() {
  entradas.humedad_pct = 70.0;
  espera(avanzar(0, 121).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  entradas.sin_agua = true;
  const SalidasControl& s = ciclo(122);
  espera(s.atomizador_a, false, motivo::SIN_AGUA);
  TEST_ASSERT_TRUE(s.atomizador_a.bloqueo_restante_s > 0);
  // Vuelve el agua antes de acabar la pausa de seguridad: sigue bloqueado.
  entradas.sin_agua = false;
  espera(ciclo(123).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_sin_agua_no_quita_el_aviso_sin_efecto_ni_acorta_su_bloqueo() {
  entradas.humedad_pct = 60.0;
  const SalidasControl& tope = avanzar(0, 960);
  espera(tope.atomizador_a, false, motivo::SIN_EFECTO);
  entradas.sin_agua = true;
  const SalidasControl& s = avanzar(961, 1000);
  espera(s.atomizador_a, false, motivo::SIN_AGUA);
  TEST_ASSERT_TRUE(s.atomizador_a.sin_efecto);
  TEST_ASSERT_EQUAL(1760, s.atomizador_a.bloqueo_restante_s);
  entradas.sin_agua = false;
  const SalidasControl& r = ciclo(1001);
  espera(r.atomizador_a, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1759, r.atomizador_a.bloqueo_restante_s);
}

void test_sin_agua_no_cuenta_ciclos_sin_efecto() {
  entradas.humedad_pct = 60.0;
  entradas.sin_agua = true;
  const SalidasControl& s = avanzar(0, 5000);
  TEST_ASSERT_FALSE(s.atomizador_a.sin_efecto);
  // Al volver el agua, la cuenta empieza de cero: hacen falta los tres ciclos enteros.
  entradas.sin_agua = false;
  espera(ciclo(5001).atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_FALSE(avanzar(5002, 5001 + 800).atomizador_a.sin_efecto);
}

void test_la_pausa_y_el_fuera_de_servicio_ganan_a_sin_agua_en_el_motivo() {
  entradas.humedad_pct = 70.0;
  entradas.sin_agua = true;
  entradas.en_pausa = true;
  espera(ciclo(0).atomizador_a, false, motivo::PAUSA);
  entradas.fuera_de_servicio = true;
  espera(ciclo(1).atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  entradas.en_pausa = false;
  entradas.fuera_de_servicio = false;
  espera(ciclo(2).atomizador_a, false, motivo::SIN_AGUA);
}

void test_sin_agua_gana_al_fallo_del_sensor_y_al_reposo_en_el_motivo() {
  entradas.sin_agua = true;
  entradas.sht45_ok = false;
  espera(ciclo(0).atomizador_a, false, motivo::SIN_AGUA);
  // El calentador sí dice que falla el sensor.
  espera(lazo->salidas().calentador, false, motivo::FALLO_SENSOR);
}

void test_la_prueba_de_una_salida_no_enciende_un_atomizador_sin_agua() {
  entradas.sin_agua = true;
  probar(Actuador::AtomizadorA, true);
  for (uint32_t t = 0; t <= 5; t++) espera(ciclo(t).atomizador_a, false, motivo::SIN_AGUA);
  // El ventilador y el calentador sí se pueden probar sin agua.
  probar(Actuador::Ventilador, true);
  espera(ciclo(6).ventilador, true, motivo::PRUEBA);
}

void test_sin_agua_en_mitad_de_una_rafaga_la_rafaga_empieza_entera_al_volver() {
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 30;
  entradas.humedad_pct = 80.0;
  espera(avanzar(0, 5).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.sin_agua = true;
  espera(avanzar(6, 20).atomizador_a, false, motivo::SIN_AGUA);
  entradas.sin_agua = false;
  espera(ciclo(21).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(30).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(31).atomizador_a, false, motivo::REPOSO);
}

// El guion que más toca el lazo: humedad, temperatura y CO2 fuera de consigna, fallos del
// SHT45, pausa, prueba y ráfagas. Devuelve la decisión de cada ciclo.
void guion(uint32_t t, EntradasControl& e, Consignas& c) {
  e.ahora_s = t;
  e.humedad_pct = t % 1700 < 1200 ? 70.0 : 96.0;
  e.temperatura_c = t % 900 < 500 ? 10.0 : 25.0;
  e.co2_ppm = t % 1300 < 400 ? 1500 : 600;
  e.sht45_ok = t % 2100 >= 40;
  e.en_pausa = t >= 3000 && t < 3200;
  e.prueba = t >= 4000 && t < 4005 ? Actuador::AtomizadorB : Actuador::Ninguno;
  e.prueba_encendida = e.prueba != Actuador::Ninguno;
  e.atomizadores_rafaga_s = t >= 5000 ? 10 : e.atomizadores_rafaga_s;
  e.atomizadores_reposo_s = t >= 5000 ? 30 : 0;
}

void test_con_el_sensor_desactivado_el_lazo_decide_exactamente_lo_mismo() {
  // Un lazo no sabe nada del depósito (como hasta ahora). El otro recibe lo que da
  // NivelDeposito con el ajuste apagado y el pin leyendo «sin agua», que es lo que lee
  // una caja sin flotador.
  LazoControl de_siempre;
  NivelDeposito deposito;
  EntradasControl e = entradas_en_consigna();
  for (uint32_t t = 0; t <= 8000; t++) {
    guion(t, e, consignas);
    e.sin_agua = false;
    SalidasControl antes = de_siempre.actualizar(e, consignas);
    deposito.actualizar(false, false, t);
    e.sin_agua = deposito.sin_agua();
    TEST_ASSERT_FALSE(e.sin_agua);
    const SalidasControl& ahora = lazo->actualizar(e, consignas);
    const EstadoActuador* a[] = {&antes.atomizador_a, &antes.atomizador_b, &antes.ventilador,
                                 &antes.calentador};
    const EstadoActuador* b[] = {&ahora.atomizador_a, &ahora.atomizador_b, &ahora.ventilador,
                                 &ahora.calentador};
    for (int i = 0; i < 4; i++) {
      TEST_ASSERT_EQUAL(a[i]->encendido, b[i]->encendido);
      TEST_ASSERT_EQUAL_STRING(a[i]->motivo, b[i]->motivo);
      TEST_ASSERT_EQUAL(a[i]->encendido_s, b[i]->encendido_s);
      TEST_ASSERT_EQUAL(a[i]->bloqueo_restante_s, b[i]->bloqueo_restante_s);
      TEST_ASSERT_EQUAL(a[i]->sin_efecto, b[i]->sin_efecto);
      TEST_ASSERT_FALSE(es(*b[i], motivo::SIN_AGUA));
    }
  }
}

void test_con_el_sensor_activado_y_agua_el_lazo_decide_lo_mismo_que_sin_sensor() {
  LazoControl de_siempre;
  NivelDeposito deposito;
  EntradasControl e = entradas_en_consigna();
  for (uint32_t t = 0; t <= 8000; t++) {
    guion(t, e, consignas);
    e.sin_agua = false;
    SalidasControl antes = de_siempre.actualizar(e, consignas);
    // Con agua, y un parpadeo de 2 s cada 10 min que el antirrebote se come.
    deposito.actualizar(true, t % 600 != 300 && t % 600 != 301, t);
    e.sin_agua = deposito.sin_agua();
    const SalidasControl& ahora = lazo->actualizar(e, consignas);
    TEST_ASSERT_EQUAL(antes.atomizador_a.encendido, ahora.atomizador_a.encendido);
    TEST_ASSERT_EQUAL_STRING(antes.atomizador_a.motivo, ahora.atomizador_a.motivo);
    TEST_ASSERT_EQUAL(antes.atomizador_b.encendido, ahora.atomizador_b.encendido);
    TEST_ASSERT_EQUAL_STRING(antes.atomizador_b.motivo, ahora.atomizador_b.motivo);
  }
}

void test_del_flotador_al_lazo_5_s_para_apagar_y_30_s_para_volver() {
  NivelDeposito deposito;
  entradas.humedad_pct = 70.0;
  auto paso = [&](uint32_t t, bool contacto_agua) -> const SalidasControl& {
    deposito.actualizar(true, contacto_agua, t);
    entradas.sin_agua = deposito.sin_agua();
    return ciclo(t);
  };
  for (uint32_t t = 0; t <= 20; t++) espera(paso(t, true).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Un parpadeo de 2 s no apaga nada.
  for (uint32_t t = 21; t <= 23; t++) espera(paso(t, false).atomizador_a, true, motivo::BAJO_CONSIGNA);
  for (uint32_t t = 24; t <= 30; t++) espera(paso(t, true).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Se acaba el agua en 31: a los 5 s seguidos, apagados.
  for (uint32_t t = 31; t <= 35; t++) espera(paso(t, false).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(paso(36, false).atomizador_a, false, motivo::SIN_AGUA);
  for (uint32_t t = 37; t <= 400; t++) espera(paso(t, false).atomizador_b, false, motivo::SIN_AGUA);
  // Se rellena en 401: hasta 30 s seguidos con agua no vuelven.
  for (uint32_t t = 401; t <= 430; t++) espera(paso(t, true).atomizador_a, false, motivo::SIN_AGUA);
  espera(paso(431, true).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_el_estado_de_la_api_cuenta_el_deposito_sin_agua() {
  entradas.humedad_pct = 70.0;
  entradas.sin_agua = true;
  avanzar(0, 50);

  Instantanea foto;
  foto.uptime_s = 50;
  foto.sht45.lectura_valida(50);
  foto.scd40.lectura_valida(50);
  foto.deposito_instalado = true;
  foto.deposito_sin_agua = true;
  foto.deposito_sin_agua_desde_s = 12;
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_estado(foto)) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING("sin_agua", d["actuadores"]["atomizador_a"]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_agua", d["actuadores"]["atomizador_b"]["motivo"].as<const char*>());
  TEST_ASSERT_FALSE(d["actuadores"]["atomizador_a"]["encendido"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["instalado"].as<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["deposito"]["ok"].as<bool>());
  JsonArrayConst fallos = d["fallos"];
  TEST_ASSERT_EQUAL(1, fallos.size());
  TEST_ASSERT_EQUAL_STRING("deposito", fallos[0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_agua", fallos[0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL(12, fallos[0]["desde_s"].as<int>());
  TEST_ASSERT_TRUE(fallos[0]["mensaje"].as<std::string>().find("agua") != std::string::npos);
}


// --- Modo manual (PUT /api/manual) ---

void poner_manual(Actuador actuador, ModoManual modo) {
  entradas.manual.modo[indice_de(actuador)] = modo;
}

void test_manual_encendido_no_tiene_tiempo_maximo() {
  // En consigna el lazo no lo encendería; a mano sí, y pasado su máximo (600 s) sigue.
  poner_manual(Actuador::Calentador, ModoManual::Encendido);
  espera(ciclo(0).calentador, true, motivo::MANUAL);
  const SalidasControl& s = avanzar(1, 5000);
  espera(s.calentador, true, motivo::MANUAL);
  TEST_ASSERT_EQUAL(5000, s.calentador.encendido_s);
  TEST_ASSERT_EQUAL(0, s.calentador.bloqueo_restante_s);
  // Los atomizadores, igual: sin máximo de 120 s.
  poner_manual(Actuador::AtomizadorA, ModoManual::Encendido);
  espera(avanzar(5001, 6000).atomizador_a, true, motivo::MANUAL);
  // Los demás siguen con el lazo.
  espera(lazo->salidas().atomizador_b, false, motivo::EN_CONSIGNA);
}

void test_manual_apagado_gana_al_lazo() {
  entradas.humedad_pct = 50;  // el lazo nebulizaría
  poner_manual(Actuador::AtomizadorA, ModoManual::Apagado);
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, false, motivo::MANUAL);
  espera(s.atomizador_b, true, motivo::BAJO_CONSIGNA);
}

void test_manual_encendido_no_enciende_sin_sht45_ni_sin_agua() {
  poner_manual(Actuador::Calentador, ModoManual::Encendido);
  poner_manual(Actuador::AtomizadorA, ModoManual::Encendido);
  poner_manual(Actuador::Ventilador, ModoManual::Encendido);
  espera(ciclo(0).calentador, true, motivo::MANUAL);
  entradas.sht45_ok = false;
  const SalidasControl& s = ciclo(1);
  espera(s.calentador, false, motivo::FALLO_SENSOR);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  // El ventilador no depende de ningún sensor.
  espera(s.ventilador, true, motivo::MANUAL);
  // Vuelve el sensor: vuelve lo pedido.
  entradas.sht45_ok = true;
  espera(ciclo(2).calentador, true, motivo::MANUAL);
  // Sin agua, los atomizadores no encienden ni a mano.
  entradas.sin_agua = true;
  espera(ciclo(3).atomizador_a, false, motivo::SIN_AGUA);
  entradas.sin_agua = false;
  espera(ciclo(4).atomizador_a, true, motivo::MANUAL);
}

void test_manual_el_calentador_se_apaga_por_encima_del_techo_y_vuelve_al_bajar() {
  poner_manual(Actuador::Calentador, ModoManual::Encendido);
  poner_manual(Actuador::AtomizadorA, ModoManual::Encendido);
  poner_manual(Actuador::Ventilador, ModoManual::Encendido);
  entradas.temperatura_c = TEMPERATURA_TECHO_MANUAL_C;  // en el techo, todavía no lo pasa
  espera(ciclo(0).calentador, true, motivo::MANUAL);
  entradas.temperatura_c = TEMPERATURA_TECHO_MANUAL_C + 0.1;
  const SalidasControl& s = ciclo(1);
  espera(s.calentador, false, motivo::SOBRETEMPERATURA);
  TEST_ASSERT_EQUAL(0, s.calentador.bloqueo_restante_s);
  // Los atomizadores y el ventilador no tienen techo.
  espera(s.atomizador_a, true, motivo::MANUAL);
  espera(s.ventilador, true, motivo::MANUAL);
  // Dentro de la histéresis sigue apagado.
  entradas.temperatura_c = TEMPERATURA_TECHO_MANUAL_C - HISTERESIS_TECHO_MANUAL_C;
  espera(ciclo(2).calentador, false, motivo::SOBRETEMPERATURA);
  // Con el SHT45 caído manda el fallo de sensor; al volver por debajo, vuelve lo pedido.
  entradas.sht45_ok = false;
  espera(ciclo(3).calentador, false, motivo::FALLO_SENSOR);
  entradas.sht45_ok = true;
  espera(ciclo(4).calentador, false, motivo::SOBRETEMPERATURA);
  entradas.temperatura_c = TEMPERATURA_TECHO_MANUAL_C - HISTERESIS_TECHO_MANUAL_C - 0.1;
  const SalidasControl& vuelta = ciclo(5);
  espera(vuelta.calentador, true, motivo::MANUAL);
  // Sigue sin tiempo máximo.
  espera(avanzar(6, 5000).calentador, true, motivo::MANUAL);
  // Apagado a mano por encima del techo: el motivo sigue siendo el manual.
  entradas.temperatura_c = 40;
  poner_manual(Actuador::Calentador, ModoManual::Apagado);
  espera(ciclo(5001).calentador, false, motivo::MANUAL);
}

void test_la_prueba_del_calentador_respeta_el_techo_de_temperatura() {
  entradas.temperatura_c = 36;
  entradas.prueba = Actuador::Calentador;
  entradas.prueba_encendida = true;
  const SalidasControl& s = ciclo(0);
  espera(s.calentador, false, motivo::SOBRETEMPERATURA);
  TEST_ASSERT_EQUAL(0, s.calentador.encendido_s);
  // Sin lectura no hay techo que mirar: la prueba no depende de los sensores.
  entradas.sht45_ok = false;
  espera(ciclo(1).calentador, true, motivo::PRUEBA);
  entradas.sht45_ok = true;
  espera(ciclo(2).calentador, false, motivo::SOBRETEMPERATURA);
  entradas.temperatura_c = 33.9;
  espera(ciclo(3).calentador, true, motivo::PRUEBA);
  // La prueba apagada sigue diciendo «prueba», también por encima del techo.
  entradas.temperatura_c = 36;
  entradas.prueba_encendida = false;
  espera(ciclo(4).calentador, false, motivo::PRUEBA);
}

void test_en_automatico_el_techo_no_cambia_nada() {
  // El lazo deja de calentar en objetivo + banda (32 °C como mucho), por debajo del techo:
  // tras pasarlo, en cuanto la temperatura pide calor el lazo enciende como siempre.
  entradas.temperatura_c = 36;
  espera(ciclo(0).calentador, false, motivo::EN_CONSIGNA);
  entradas.temperatura_c = 10;
  espera(ciclo(1).calentador, true, motivo::BAJO_CONSIGNA);
}

void test_la_pausa_de_mantenimiento_apaga_lo_manual_y_al_terminar_vuelve() {
  poner_manual(Actuador::Calentador, ModoManual::Encendido);
  poner_manual(Actuador::Ventilador, ModoManual::Encendido);
  ciclo(0);
  entradas.en_pausa = true;
  const SalidasControl& s = ciclo(1);
  espera(s.calentador, false, motivo::PAUSA);
  espera(s.ventilador, false, motivo::PAUSA);
  entradas.en_pausa = false;
  espera(ciclo(2).calentador, true, motivo::MANUAL);
}

void test_manual_gana_a_fuera_de_servicio() {
  entradas.fuera_de_servicio = true;
  poner_manual(Actuador::Ventilador, ModoManual::Encendido);
  const SalidasControl& s = ciclo(0);
  espera(s.ventilador, true, motivo::MANUAL);
  TEST_ASSERT_EQUAL(100, s.ventilador_potencia_pct);
  espera(s.calentador, false, motivo::FUERA_DE_SERVICIO);
  espera(s.atomizador_a, false, motivo::FUERA_DE_SERVICIO);
}

void test_manual_gana_a_un_bloqueo_por_tiempo_maximo_y_al_volver_empieza_de_cero() {
  entradas.temperatura_c = 10;  // el lazo pide calor
  espera(ciclo(0).calentador, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(1, 600).calentador, false, motivo::TIEMPO_MAXIMO);
  poner_manual(Actuador::Calentador, ModoManual::Encendido);
  espera(ciclo(601).calentador, true, motivo::MANUAL);
  // De vuelta a auto: sin bloqueo y con su máximo entero desde ese momento.
  poner_manual(Actuador::Calentador, ModoManual::Auto);
  const SalidasControl& s = avanzar(602, 1000);
  espera(s.calentador, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_EQUAL(398, s.calentador.encendido_s);
  espera(avanzar(1001, 1202).calentador, false, motivo::TIEMPO_MAXIMO);
}

void test_manual_apagado_y_vuelta_a_auto_decide_desde_apagado() {
  entradas.humedad_pct = 50;
  poner_manual(Actuador::AtomizadorA, ModoManual::Encendido);
  avanzar(0, 3000);
  poner_manual(Actuador::AtomizadorA, ModoManual::Auto);
  // El tiempo a mano no cuenta para el máximo del lazo: 120 s enteros.
  espera(avanzar(3001, 3100).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(3101, 3121).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

void test_ventilador_a_mano_no_cuenta_como_renovacion() {
  poner_manual(Actuador::Ventilador, ModoManual::Encendido);
  avanzar(0, 100);
  poner_manual(Actuador::Ventilador, ModoManual::Auto);
  // La renovación del arranque sigue pendiente: se hace al volver a auto.
  espera(ciclo(101).ventilador, true, motivo::RENOVACION);
}

void test_manual_gana_a_la_prueba() {
  poner_manual(Actuador::Ventilador, ModoManual::Apagado);
  entradas.prueba = Actuador::Ventilador;
  entradas.prueba_encendida = true;
  espera(ciclo(0).ventilador, false, motivo::MANUAL);
}

void test_sin_calentador_instalado_el_manual_no_lo_enciende() {
  entradas.calentador_instalado = false;
  poner_manual(Actuador::Calentador, ModoManual::Encendido);
  espera(ciclo(0).calentador, false, motivo::NO_INSTALADO);
}

// --- Ciclo día y noche de las consignas ---

// Ciclo activo: día desde las 08:00, noche desde las 20:00, y de noche HR 70 ± 5 % y 14 ± 1,5 °C
// (de día, las de fábrica: 90 ± 5 % y 21 ± 1,5 °C).
void con_ciclo() {
  CicloDiaNoche& c = entradas.funciones.ciclo;
  c.activo = true;
  c.dia_desde_min = 8 * 60;
  c.noche_desde_min = 20 * 60;
  c.noche = consignas_de_fabrica();
  c.noche.humedad_objetivo_pct = 70;
  c.noche.temperatura_objetivo_c = 14;
}

void a_las(int minuto) {
  entradas.hora_valida = true;
  entradas.minuto_del_dia = minuto;
}

void test_ciclo_el_lazo_cambia_de_consignas_a_la_hora_del_tramo() {
  con_ciclo();
  // HR 82 % y 18 °C: por debajo de la banda de día (85 % y 19,5 °C) y por encima de la de noche
  // (75 % y 15,5 °C).
  entradas.humedad_pct = 82;
  entradas.temperatura_c = 18;
  a_las(19 * 60 + 59);
  const SalidasControl* s = &avanzar(0, 5);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(s->calentador, true, motivo::BAJO_CONSIGNA);
  // A las 20:00 entran las de noche: 82 % ya pasa de 75 y 18 °C de 15,5; se apagan.
  a_las(20 * 60);
  s = &ciclo(6);
  TEST_ASSERT_FALSE(s->atomizador_a.encendido);
  TEST_ASSERT_FALSE(s->atomizador_b.encendido);
  TEST_ASSERT_FALSE(s->calentador.encendido);
  // A las 08:00 vuelven las de día y vuelven a pedir.
  a_las(8 * 60);
  s = &avanzar(400, 405);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(s->calentador, true, motivo::BAJO_CONSIGNA);
}

void test_ciclo_el_tramo_de_noche_cruza_la_medianoche() {
  con_ciclo();
  entradas.humedad_pct = 82;
  entradas.temperatura_c = 18;
  // 23:59, 00:00 y 07:59 son noche: nada pide. 08:00 ya es día.
  const int de_noche[] = {23 * 60 + 59, 0, 7 * 60 + 59};
  uint32_t t = 0;
  for (int minuto : de_noche) {
    a_las(minuto);
    const SalidasControl& s = ciclo(t++);
    TEST_ASSERT_FALSE(s.atomizador_a.encendido);
    TEST_ASSERT_FALSE(s.calentador.encendido);
  }
  a_las(8 * 60);
  const SalidasControl& s = ciclo(t);
  espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(s.calentador, true, motivo::BAJO_CONSIGNA);
}

void test_ciclo_sin_hora_de_pared_regula_con_las_de_dia() {
  con_ciclo();
  entradas.humedad_pct = 82;
  entradas.temperatura_c = 18;
  // Sin hora, aunque el último minuto conocido fuera de noche.
  entradas.hora_valida = false;
  entradas.minuto_del_dia = -1;
  const SalidasControl* s = &ciclo(0);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(s->calentador, true, motivo::BAJO_CONSIGNA);
  entradas.minuto_del_dia = 23 * 60;
  s = &ciclo(1);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  // En cuanto la web le pone la hora (las 23:00), las de noche.
  a_las(23 * 60);
  s = &ciclo(2);
  TEST_ASSERT_FALSE(s->atomizador_a.encendido);
  TEST_ASSERT_FALSE(s->calentador.encendido);
}

void test_ciclo_apagado_el_lazo_no_mira_las_de_noche() {
  con_ciclo();
  entradas.funciones.ciclo.activo = false;
  entradas.humedad_pct = 82;
  a_las(23 * 60);
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_ciclo_las_salvaguardas_no_cambian_de_noche() {
  con_ciclo();
  // De noche con la humedad muy baja: nebuliza, y el tiempo máximo de las de noche (120 s) y
  // su pausa siguen mandando.
  entradas.humedad_pct = 60;
  a_las(23 * 60);
  const SalidasControl* s = &avanzar(0, 119);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  s = &ciclo(120);
  espera(s->atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Un cambio de tramo a media cuenta no la pone a cero: de día sigue bloqueado hasta cumplir
  // la pausa (300 s).
  a_las(8 * 60);
  s = &avanzar(121, 300);
  espera(s->atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Sin SHT45, de noche tampoco se nebuliza ni se calienta.
  entradas.sht45_ok = false;
  a_las(23 * 60);
  s = &avanzar(301, 800);
  espera(s->atomizador_a, false, motivo::FALLO_SENSOR);
  espera(s->calentador, false, motivo::FALLO_SENSOR);
  // Y la pausa de mantenimiento apaga igual.
  entradas.sht45_ok = true;
  entradas.en_pausa = true;
  s = &ciclo(801);
  espera(s->atomizador_a, false, motivo::PAUSA);
}

void test_ciclo_el_tiempo_maximo_de_noche_es_el_de_las_de_noche() {
  con_ciclo();
  entradas.funciones.ciclo.noche.max_atomizadores_s = 40;
  entradas.humedad_pct = 60;
  a_las(23 * 60);
  const SalidasControl* s = &avanzar(0, 39);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(40).atomizador_a, false, motivo::TIEMPO_MAXIMO);
}

// --- Lazos apagados en las consignas (`regular: false`) ---

void test_sin_regular_la_humedad_los_atomizadores_no_encienden_y_lo_demas_sigue() {
  consignas.regula_humedad = false;
  entradas.humedad_pct = 40;
  entradas.temperatura_c = 15;
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, false, motivo::SIN_REGULAR);
  espera(s.atomizador_b, false, motivo::SIN_REGULAR);
  espera(s.calentador, true, motivo::BAJO_CONSIGNA);
  espera(s.ventilador, true, motivo::RENOVACION);
}

void test_apagar_el_lazo_de_la_humedad_a_mitad_de_niebla_la_corta() {
  entradas.humedad_pct = 40;
  TEST_ASSERT_TRUE(ciclo(0).atomizador_a.encendido);
  consignas.regula_humedad = false;
  espera(ciclo(1).atomizador_a, false, motivo::SIN_REGULAR);
  consignas.regula_humedad = true;
  espera(ciclo(2).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_sin_regular_la_temperatura_el_calentador_no_enciende() {
  consignas.regula_temperatura = false;
  entradas.temperatura_c = 8;
  entradas.humedad_pct = 40;
  const SalidasControl& s = ciclo(0);
  espera(s.calentador, false, motivo::SIN_REGULAR);
  espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_sin_limite_de_co2_solo_queda_la_renovacion() {
  consignas.regula_co2 = false;
  entradas.co2_ppm = 4000;
  espera(ciclo(0).ventilador, true, motivo::RENOVACION);
  espera(avanzar(1, 60).ventilador, false, motivo::EN_CONSIGNA);
  // El SCD40 caído no afecta a un ventilador que no lo mira.
  entradas.scd40_ok = false;
  espera(ciclo(61).ventilador, false, motivo::EN_CONSIGNA);
  espera(avanzar(62, 900).ventilador, true, motivo::RENOVACION);
}

void test_sin_renovacion_solo_queda_el_co2_y_al_volver_se_hace() {
  consignas.regula_renovacion = false;
  espera(ciclo(0).ventilador, false, motivo::EN_CONSIGNA);
  espera(avanzar(1, 2000).ventilador, false, motivo::EN_CONSIGNA);
  entradas.co2_ppm = 900;
  espera(ciclo(2001).ventilador, true, motivo::CO2_ALTO);
  entradas.co2_ppm = 600;
  espera(ciclo(2002).ventilador, false, motivo::EN_CONSIGNA);
  consignas.regula_renovacion = true;
  espera(ciclo(2003).ventilador, true, motivo::RENOVACION);
}

void test_sin_co2_ni_renovacion_el_ventilador_queda_sin_regular() {
  consignas.regula_co2 = false;
  consignas.regula_renovacion = false;
  entradas.co2_ppm = 5000;
  entradas.scd40_ok = false;
  espera(avanzar(0, 1000).ventilador, false, motivo::SIN_REGULAR);
}

void test_con_los_lazos_apagados_las_salvaguardas_siguen() {
  consignas.regula_humedad = false;
  consignas.regula_temperatura = false;
  // A mano el calentador sigue teniendo su techo de 35 °C y los atomizadores, el agua.
  entradas.manual.modo[indice_de(Actuador::Calentador)] = ModoManual::Encendido;
  entradas.manual.modo[indice_de(Actuador::AtomizadorA)] = ModoManual::Encendido;
  espera(ciclo(0).calentador, true, motivo::MANUAL);
  entradas.temperatura_c = 35.5;
  entradas.sin_agua = true;
  espera(ciclo(1).calentador, false, motivo::SOBRETEMPERATURA);
  espera(ciclo(2).atomizador_a, false, motivo::SIN_AGUA);
  entradas.sht45_ok = false;
  espera(ciclo(3).calentador, false, motivo::FALLO_SENSOR);
}

void test_ciclo_un_lazo_apagado_solo_de_noche() {
  entradas.funciones.ciclo.activo = true;
  entradas.funciones.ciclo.noche.regula_humedad = false;
  entradas.humedad_pct = 40;
  entradas.hora_valida = true;
  entradas.minuto_del_dia = 12 * 60;
  espera(ciclo(0).atomizador_a, true, motivo::BAJO_CONSIGNA);
  entradas.minuto_del_dia = 23 * 60;
  espera(ciclo(1).atomizador_a, false, motivo::SIN_REGULAR);
}

// --- Máximos de humedad y de temperatura (`maxima_pct`, `maxima_c`) ---

namespace {

// Una caja de plantas: 60 ± 5 % con máximo de 75 (vuelve al 70) y 21 ± 1,5 °C con máximo de 26
// (vuelve a 24,5). Sin renovación periódica, para que el ventilador solo encienda por ellos.
void con_maximos() {
  consignas.humedad_objetivo_pct = 60;
  consignas.humedad_maxima_pct = 75;
  consignas.temperatura_maxima_c = 26;
  consignas.regula_renovacion = false;
  entradas.humedad_pct = 62;
}

bool ventila_por(const SalidasControl& s, const char* motivo) {
  return s.ventilador.encendido && es(s.ventilador, motivo);
}

}  // namespace

void test_la_humedad_por_encima_del_maximo_ventila_hasta_bajar_una_banda() {
  con_maximos();
  entradas.humedad_pct = 75;
  espera(ciclo(0).ventilador, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 75.1;
  espera(ciclo(1).ventilador, true, motivo::HUMEDAD_ALTA);
  entradas.humedad_pct = 70.1;
  espera(ciclo(2).ventilador, true, motivo::HUMEDAD_ALTA);
  entradas.humedad_pct = 70;
  espera(ciclo(3).ventilador, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 74;
  espera(ciclo(4).ventilador, false, motivo::EN_CONSIGNA);
}

void test_la_temperatura_por_encima_del_maximo_ventila_hasta_bajar_una_banda() {
  con_maximos();
  entradas.temperatura_c = 26.1;
  espera(ciclo(0).ventilador, true, motivo::TEMPERATURA_ALTA);
  entradas.temperatura_c = 24.6;
  espera(ciclo(1).ventilador, true, motivo::TEMPERATURA_ALTA);
  entradas.temperatura_c = 24.5;
  espera(ciclo(2).ventilador, false, motivo::EN_CONSIGNA);
}

void test_sin_maximos_la_humedad_y_el_calor_no_ventilan() {
  consignas.regula_renovacion = false;
  entradas.humedad_pct = 99;
  entradas.temperatura_c = 38;
  espera(ciclo(0).ventilador, false, motivo::EN_CONSIGNA);
}

void test_ventilar_por_un_maximo_respeta_el_tiempo_maximo_y_la_pausa() {
  con_maximos();
  entradas.humedad_pct = 85;
  espera(avanzar(0, 899).ventilador, true, motivo::HUMEDAD_ALTA);
  espera(ciclo(900).ventilador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_EQUAL(300, lazo->salidas().ventilador.bloqueo_restante_s);
  espera(avanzar(901, 1199).ventilador, false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(1200).ventilador, true, motivo::HUMEDAD_ALTA);
}

void test_el_co2_manda_en_el_motivo_y_los_maximos_sobre_la_renovacion() {
  con_maximos();
  consignas.regula_renovacion = true;
  entradas.humedad_pct = 80;
  entradas.temperatura_c = 30;
  espera(ciclo(0).ventilador, true, motivo::HUMEDAD_ALTA);
  entradas.co2_ppm = 1500;
  espera(ciclo(1).ventilador, true, motivo::CO2_ALTO);
}

void test_un_maximo_funciona_con_el_lazo_que_sube_apagado() {
  con_maximos();
  consignas.regula_humedad = false;
  consignas.regula_co2 = false;
  entradas.humedad_pct = 80;
  const SalidasControl& s = ciclo(0);
  espera(s.ventilador, true, motivo::HUMEDAD_ALTA);
  espera(s.atomizador_a, false, motivo::SIN_REGULAR);
  // Hay un máximo que vigilar: el ventilador parado no está «sin regular».
  entradas.humedad_pct = 60;
  espera(ciclo(1).ventilador, false, motivo::EN_CONSIGNA);
}

void test_sin_sht45_no_se_ventila_por_un_maximo() {
  con_maximos();
  entradas.humedad_pct = 90;
  TEST_ASSERT_TRUE(ciclo(0).ventilador.encendido);
  entradas.sht45_ok = false;
  espera(ciclo(1).ventilador, false, motivo::FALLO_SENSOR);
}

void test_la_pausa_y_el_fuera_de_servicio_paran_la_ventilacion_por_maximo() {
  con_maximos();
  entradas.humedad_pct = 90;
  TEST_ASSERT_TRUE(ciclo(0).ventilador.encendido);
  entradas.en_pausa = true;
  espera(ciclo(1).ventilador, false, motivo::PAUSA);
  entradas.en_pausa = false;
  espera(ciclo(2).ventilador, true, motivo::HUMEDAD_ALTA);
  entradas.fuera_de_servicio = true;
  espera(ciclo(3).ventilador, false, motivo::FUERA_DE_SERVICIO);
}

// Un paseo por todo el rango de humedad y temperatura, con ráfagas y con las consignas cambiando
// de día a noche a mitad: nunca se nebuliza y se ventila por humedad, ni se calienta y se ventila
// por calor, en el mismo ciclo.
void test_nunca_se_pelean_los_lazos_que_suben_con_los_que_bajan() {
  con_maximos();
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 40;
  entradas.funciones.ciclo.activo = true;
  entradas.hora_valida = true;
  entradas.funciones.ciclo.noche = consignas;
  entradas.funciones.ciclo.noche.humedad_objetivo_pct = 80;
  entradas.funciones.ciclo.noche.humedad_maxima_pct = 90;
  entradas.funciones.ciclo.noche.temperatura_objetivo_c = 27;
  entradas.funciones.ciclo.noche.temperatura_maxima_c = 29.5;
  bool nebulizo = false, calento = false, seco = false, enfrio = false;
  uint32_t azar = 12345;
  for (uint32_t t = 0; t < 60000; t++) {
    if (t % 7 == 0) {
      azar = azar * 1103515245u + 12345u;
      entradas.humedad_pct = 45 + (azar >> 16) % 51;
      entradas.temperatura_c = 15 + ((azar >> 8) % 200) / 10.0;
    }
    entradas.minuto_del_dia = (t / 500) % 2 == 0 ? 12 * 60 : 23 * 60;
    const SalidasControl& s = ciclo(t);
    const bool niebla = s.atomizador_a.encendido || s.atomizador_b.encendido;
    const bool por_humedad = ventila_por(s, motivo::HUMEDAD_ALTA);
    const bool por_calor = ventila_por(s, motivo::TEMPERATURA_ALTA);
    TEST_ASSERT_FALSE(niebla && por_humedad);
    TEST_ASSERT_FALSE(s.calentador.encendido && por_calor);
    nebulizo = nebulizo || niebla;
    calento = calento || s.calentador.encendido;
    seco = seco || por_humedad;
    enfrio = enfrio || por_calor;
  }
  TEST_ASSERT_TRUE(nebulizo && calento && seco && enfrio);
}

void test_pasar_del_maximo_en_el_reposo_de_la_niebla_no_vuelve_a_nebulizar() {
  con_maximos();
  entradas.atomizadores_rafaga_s = 10;
  entradas.atomizadores_reposo_s = 40;
  entradas.humedad_pct = 50;
  TEST_ASSERT_TRUE(ciclo(0).atomizador_a.encendido);
  espera(avanzar(1, 10).atomizador_a, false, motivo::REPOSO);
  entradas.humedad_pct = 80;
  const SalidasControl& s = ciclo(11);
  espera(s.ventilador, true, motivo::HUMEDAD_ALTA);
  espera(s.atomizador_a, false, motivo::EN_CONSIGNA);
}

void test_no_se_ventila_contra_una_salida_encendida_a_mano() {
  con_maximos();
  entradas.humedad_pct = 90;
  entradas.manual.modo[0] = ModoManual::Encendido;
  const SalidasControl& s = ciclo(0);
  espera(s.atomizador_a, true, motivo::MANUAL);
  espera(s.ventilador, false, motivo::EN_CONSIGNA);
  entradas.manual.modo[0] = ModoManual::Auto;
  espera(ciclo(1).ventilador, true, motivo::HUMEDAD_ALTA);
  entradas.humedad_pct = 62;
  entradas.temperatura_c = 30;
  entradas.manual.modo[3] = ModoManual::Encendido;
  const SalidasControl& calor = ciclo(2);
  espera(calor.calentador, true, motivo::MANUAL);
  TEST_ASSERT_FALSE(calor.ventilador.encendido);
}

void test_si_ventilar_no_baja_la_humedad_deja_de_insistir_y_lo_dice() {
  con_maximos();
  entradas.humedad_pct = 85;
  // Tres ciclos de 900 s con sus pausas de 300 s.
  avanzar(0, 3299);
  TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
  espera(ciclo(3300).ventilador, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_TRUE(lazo->salidas().humedad_maxima.sin_efecto);
  TEST_ASSERT_EQUAL(3300, lazo->salidas().humedad_maxima.sin_efecto_desde_s);
  TEST_ASSERT_FALSE(lazo->salidas().temperatura_maxima.sin_efecto);
  espera(ciclo(3301).ventilador, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(1799, lazo->salidas().ventilador.bloqueo_restante_s);
  espera(avanzar(3302, 5099).ventilador, false, motivo::SIN_EFECTO);
  // Un solo ciclo de reintento y, si tampoco, otro descanso. El aviso no parpadea.
  espera(ciclo(5100).ventilador, true, motivo::HUMEDAD_ALTA);
  TEST_ASSERT_TRUE(lazo->salidas().humedad_maxima.sin_efecto);
  avanzar(5101, 6000);
  espera(ciclo(6001).ventilador, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(3300, lazo->salidas().humedad_maxima.sin_efecto_desde_s);
}

void test_el_co2_y_la_renovacion_siguen_mientras_se_desiste() {
  con_maximos();
  entradas.humedad_pct = 85;
  avanzar(0, 3700);
  espera(lazo->salidas().ventilador, false, motivo::SIN_EFECTO);
  entradas.co2_ppm = 1500;
  espera(ciclo(3701).ventilador, true, motivo::CO2_ALTO);
  entradas.co2_ppm = 600;
  espera(ciclo(3702).ventilador, false, motivo::SIN_EFECTO);
  consignas.regula_renovacion = true;
  espera(ciclo(3703).ventilador, true, motivo::RENOVACION);
  // Y el otro máximo, con su propia cuenta.
  consignas.regula_renovacion = false;
  entradas.temperatura_c = 30;
  espera(ciclo(3704).ventilador, true, motivo::TEMPERATURA_ALTA);
}

void test_si_la_medida_baja_no_hay_aviso_y_uno_que_habia_se_quita() {
  con_maximos();
  // Baja despacio, pero más de 2 puntos por ciclo: no se desiste.
  for (uint32_t t = 0; t <= 5000; t++) {
    entradas.humedad_pct = 90 - t * 0.003;
    ciclo(t);
    TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
  }
  entradas.humedad_pct = 85;
  avanzar(5001, 12000);
  TEST_ASSERT_TRUE(lazo->salidas().humedad_maxima.sin_efecto);
  entradas.humedad_pct = 65;
  avanzar(12001, 14000);
  TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
}

void test_quitar_el_maximo_quita_el_aviso() {
  con_maximos();
  entradas.temperatura_c = 30;
  avanzar(0, 3301);
  TEST_ASSERT_TRUE(lazo->salidas().temperatura_maxima.sin_efecto);
  consignas.temperatura_maxima_c = 0;
  // La pausa de seguridad del último ciclo sigue contando (hasta los 3600 s).
  espera(ciclo(3302).ventilador, false, motivo::TIEMPO_MAXIMO);
  espera(ciclo(3600).ventilador, false, motivo::EN_CONSIGNA);
  TEST_ASSERT_FALSE(lazo->salidas().temperatura_maxima.sin_efecto);
}

void test_los_anadidos_ventilan_por_el_maximo_y_la_recirculacion_acompana() {
  con_maximos();
  ConfigExtraLazo extras[2];
  extras[0].id = "extractor_2";
  extras[0].funcion = Funcion::Extraccion;
  extras[1].id = "aire";
  extras[1].funcion = Funcion::Recirculacion;
  lazo->configurar_extras(extras, 2);
  avanzar(0, 200);  // el ciclo periódico de la recirculación, 120 s al arrancar
  espera(lazo->salidas().extras[1].estado, false, motivo::EN_CONSIGNA);
  entradas.humedad_pct = 80;
  const SalidasControl& s = ciclo(201);
  espera(s.ventilador, true, motivo::HUMEDAD_ALTA);
  espera(s.extras[0].estado, true, motivo::HUMEDAD_ALTA);
  espera(s.extras[1].estado, true, motivo::HUMEDAD_ALTA);
  // Dos ventiladores a la vez son un ciclo, no dos: a los dos ciclos aún se insiste.
  avanzar(202, 2500);
  TEST_ASSERT_FALSE(lazo->salidas().humedad_maxima.sin_efecto);
}

void test_el_estado_de_la_api_dice_que_ventilar_no_baja_la_medida() {
  con_maximos();
  entradas.humedad_pct = 85;
  avanzar(0, 3301);
  Instantanea foto;
  volcar_actuadores(lazo->salidas(), foto);
  JsonDocument d;
  estado_a_json(foto, d.to<JsonObject>());
  TEST_ASSERT_EQUAL_STRING("sin_efecto", d["actuadores"]["ventilador"]["motivo"].as<const char*>());
  bool esta = false;
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    if (fallo["sensor"] != "humedad_maxima") continue;
    esta = true;
    TEST_ASSERT_EQUAL_STRING("sin_efecto", fallo["codigo"].as<const char*>());
    TEST_ASSERT_EQUAL(3300, fallo["desde_s"].as<uint32_t>());
  }
  TEST_ASSERT_TRUE(esta);
}

// --- Más de dos tramos al día (`ciclo.tramos`) ---

// Cuatro tramos: día desde las 08:00 (HR 90 %), uno desde las 12:00 (HR 60 %), noche desde las
// 20:00 (HR 70 %) y otro desde las 23:30 (HR 80 %), que cruza la medianoche hasta las 08:00.
void con_cuatro_tramos() {
  con_ciclo();
  CicloDiaNoche& c = entradas.funciones.ciclo;
  c.cuantos_tramos = 2;
  c.tramos[0].desde_min = 12 * 60;
  c.tramos[0].consignas = consignas_de_fabrica();
  c.tramos[0].consignas.humedad_objetivo_pct = 60;
  c.tramos[1].desde_min = 23 * 60 + 30;
  c.tramos[1].consignas = consignas_de_fabrica();
  c.tramos[1].consignas.humedad_objetivo_pct = 80;
}

// La humedad objetivo con la que regula el lazo a ese minuto del día.
double objetivo_a_las(int minuto, uint32_t ahora_s) {
  a_las(minuto);
  return ciclo(ahora_s).humedad_objetivo.objetivo_pct;
}

void test_tramos_cuatro_tramos_aplican_las_consignas_que_tocan() {
  con_cuatro_tramos();
  uint32_t t = 0;
  TEST_ASSERT_EQUAL_DOUBLE(90, objetivo_a_las(8 * 60, t++));
  TEST_ASSERT_EQUAL_DOUBLE(90, objetivo_a_las(11 * 60 + 59, t++));
  TEST_ASSERT_EQUAL_DOUBLE(60, objetivo_a_las(12 * 60, t++));
  TEST_ASSERT_EQUAL_DOUBLE(60, objetivo_a_las(19 * 60 + 59, t++));
  TEST_ASSERT_EQUAL_DOUBLE(70, objetivo_a_las(20 * 60, t++));
  TEST_ASSERT_EQUAL_DOUBLE(70, objetivo_a_las(23 * 60 + 29, t++));
  // El de las 23:30 cruza la medianoche.
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(23 * 60 + 30, t++));
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(23 * 60 + 59, t++));
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(0, t++));
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(7 * 60 + 59, t++));
  TEST_ASSERT_EQUAL_DOUBLE(90, objetivo_a_las(8 * 60, t++));
  // Y el lazo actúa con ellas: con HR 72 %, a las 23:29 (70 ± 5) no pide y a las 23:30 (80 ± 5) sí.
  entradas.humedad_pct = 72;
  a_las(23 * 60 + 29);
  TEST_ASSERT_FALSE(ciclo(t++).atomizador_a.encendido);
  a_las(23 * 60 + 30);
  espera(ciclo(t++).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_tramos_sin_hora_o_con_el_ciclo_apagado_rigen_las_de_dia() {
  con_cuatro_tramos();
  // Sin hora de pared, las de día, aunque el último minuto conocido cayera en un tramo de más.
  entradas.hora_valida = false;
  entradas.minuto_del_dia = 13 * 60;
  TEST_ASSERT_EQUAL_DOUBLE(90, ciclo(0).humedad_objetivo.objetivo_pct);
  entradas.minuto_del_dia = -1;
  TEST_ASSERT_EQUAL_DOUBLE(90, ciclo(1).humedad_objetivo.objetivo_pct);
  // En cuanto hay hora, el tramo que toca.
  TEST_ASSERT_EQUAL_DOUBLE(60, objetivo_a_las(13 * 60, 2));
  // Con el ciclo apagado no se miran ni la noche ni los tramos de más.
  entradas.funciones.ciclo.activo = false;
  TEST_ASSERT_EQUAL_DOUBLE(90, objetivo_a_las(13 * 60, 3));
  TEST_ASSERT_EQUAL_DOUBLE(90, objetivo_a_las(23 * 60 + 45, 4));
}

void test_tramos_siguen_el_cambio_de_hora_sin_la_web() {
  con_cuatro_tramos();
  entradas.funciones.ciclo.tramos[0].desde_min = 3 * 60;  // HR 60 % desde las 03:00
  entradas.funciones.ciclo.tramos[1].desde_min = 2 * 60;  // HR 80 % desde las 02:00
  // 29 de marzo de 2026: a las 01:00 UTC, en Madrid, las 02:00 pasan a ser las 03:00. El tramo de
  // las 02:00 no llega a existir ese día y el de las 03:00 entra en el mismo instante del salto.
  RelojPared reloj;
  CambioHora cambio;
  cambio.hay = true;
  cambio.epoch_s = 1774746000;
  cambio.desfase_min = 120;
  reloj.poner(1774746000 - 60, 60, cambio, 0);
  TEST_ASSERT_EQUAL(119, reloj.minuto_del_dia(59));
  TEST_ASSERT_EQUAL_DOUBLE(70, objetivo_a_las(reloj.minuto_del_dia(59), 59));
  TEST_ASSERT_EQUAL(180, reloj.minuto_del_dia(60));
  TEST_ASSERT_EQUAL_DOUBLE(60, objetivo_a_las(reloj.minuto_del_dia(60), 60));
  // 25 de octubre de 2026: a las 01:00 UTC las 03:00 vuelven a ser las 02:00. El tramo de las
  // 02:00 rige dos horas de reloj: el de las 03:00 se va y vuelve a entrar una hora después.
  cambio.epoch_s = 1792890000;
  cambio.desfase_min = 60;
  reloj.poner(1792890000 - 3660, 120, cambio, 1000);  // las 01:59 de verano
  TEST_ASSERT_EQUAL(119, reloj.minuto_del_dia(1000));
  TEST_ASSERT_EQUAL_DOUBLE(70, objetivo_a_las(reloj.minuto_del_dia(1000), 1000));
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(reloj.minuto_del_dia(1060), 1060));  // 02:00
  TEST_ASSERT_EQUAL(179, reloj.minuto_del_dia(1000 + 3600));                       // 02:59
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(reloj.minuto_del_dia(4600), 4600));
  TEST_ASSERT_EQUAL(120, reloj.minuto_del_dia(1000 + 3660));  // otra vez las 02:00
  TEST_ASSERT_EQUAL_DOUBLE(80, objetivo_a_las(reloj.minuto_del_dia(4660), 4660));
  TEST_ASSERT_EQUAL(180, reloj.minuto_del_dia(1000 + 7260));  // las 03:00 de invierno
  TEST_ASSERT_EQUAL_DOUBLE(60, objetivo_a_las(reloj.minuto_del_dia(8260), 8260));
}

void test_tramos_cambiar_de_tramo_no_pone_a_cero_el_tiempo_maximo_ni_la_pausa() {
  con_cuatro_tramos();
  // A las 11:58, con la humedad muy baja, la niebla agota su tiempo máximo (120 s) a caballo del
  // cambio al tramo de las 12:00: la cuenta no vuelve a empezar con el tramo nuevo.
  entradas.humedad_pct = 40;
  a_las(11 * 60 + 58);
  const SalidasControl* s = &avanzar(0, 59);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  a_las(11 * 60 + 59);
  s = &avanzar(60, 110);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  a_las(12 * 60);
  s = &avanzar(111, 119);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  s = &ciclo(120);
  espera(s->atomizador_a, false, motivo::TIEMPO_MAXIMO);
  TEST_ASSERT_TRUE(s->atomizador_a.bloqueo_restante_s > 0);
  // Y la pausa (300 s) tampoco: otro cambio de tramo a media pausa (a la noche) no la levanta.
  a_las(20 * 60);
  s = &avanzar(121, 300);
  espera(s->atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Cumplida la pausa vuelve a nebulizar, ya con las del tramo en vigor.
  s = &avanzar(301, 430);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_tramos_el_tiempo_maximo_de_un_tramo_es_el_suyo_y_las_salvaguardas_siguen() {
  con_cuatro_tramos();
  entradas.funciones.ciclo.tramos[0].consignas.max_atomizadores_s = 40;
  entradas.humedad_pct = 40;
  a_las(13 * 60);
  const SalidasControl* s = &avanzar(0, 39);
  espera(s->atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(ciclo(40).atomizador_a, false, motivo::TIEMPO_MAXIMO);
  // Sin SHT45, en un tramo de más tampoco se nebuliza ni se calienta.
  entradas.sht45_ok = false;
  s = &avanzar(41, 600);
  espera(s->atomizador_a, false, motivo::FALLO_SENSOR);
  espera(s->calentador, false, motivo::FALLO_SENSOR);
  // Y la pausa de mantenimiento apaga igual.
  entradas.sht45_ok = true;
  entradas.en_pausa = true;
  espera(ciclo(601).atomizador_a, false, motivo::PAUSA);
}

void test_tramos_cambiar_de_tramo_no_levanta_el_bloqueo_por_falta_de_efecto() {
  con_cuatro_tramos();
  // Tres ciclos al máximo sin que suba la humedad bloquean la niebla 30 min (control.h). El
  // bloqueo se queda al pasar del tramo de las 12:00 a la noche y de la noche al de las 23:30.
  entradas.humedad_pct = 40;
  a_las(13 * 60);
  const SalidasControl* s = &avanzar(0, 1200);
  espera(s->atomizador_a, false, motivo::SIN_EFECTO);
  const uint32_t restante = s->atomizador_a.bloqueo_restante_s;
  TEST_ASSERT_TRUE(restante > 600);
  a_las(20 * 60);
  s = &avanzar(1201, 1260);
  espera(s->atomizador_a, false, motivo::SIN_EFECTO);
  a_las(23 * 60 + 30);
  s = &avanzar(1261, 1320);
  espera(s->atomizador_a, false, motivo::SIN_EFECTO);
  TEST_ASSERT_EQUAL(restante - 120, s->atomizador_a.bloqueo_restante_s);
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
  RUN_TEST(test_atomizadores_no_instalados_nunca_encienden_ni_por_prueba_ni_a_mano);
  RUN_TEST(test_solo_un_atomizador_instalado_sigue_con_sus_salvaguardas);
  RUN_TEST(test_ventilador_no_instalado_nunca_enciende);
  RUN_TEST(test_sin_scd40_declarado_no_hay_lazo_de_co2_ni_fallo_y_la_renovacion_sigue);
  RUN_TEST(test_caja_solo_con_sensor_no_enciende_nada);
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
  RUN_TEST(test_tres_ciclos_sin_subir_la_humedad_bloquean_los_atomizadores_30_min);
  RUN_TEST(test_tras_el_bloqueo_largo_se_reintenta_un_ciclo_y_se_repite_si_sigue_sin_efecto);
  RUN_TEST(test_si_el_reintento_tiene_efecto_se_quita_el_aviso);
  RUN_TEST(test_con_subida_suficiente_de_humedad_no_hay_sin_efecto);
  RUN_TEST(test_la_subida_se_mide_desde_el_inicio_del_primer_ciclo);
  RUN_TEST(test_llegar_a_consigna_pone_la_cuenta_a_cero);
  RUN_TEST(test_estar_en_consigna_no_acorta_el_bloqueo_largo);
  RUN_TEST(test_el_fallo_del_sensor_no_acorta_el_bloqueo_largo_ni_permite_el_reintento);
  RUN_TEST(test_tres_ciclos_sin_subir_la_temperatura_bloquean_el_calentador_30_min);
  RUN_TEST(test_con_subida_suficiente_de_temperatura_no_hay_sin_efecto);
  RUN_TEST(test_quitar_el_calentador_olvida_su_sin_efecto);
  RUN_TEST(test_sin_efecto_nunca_supera_los_maximos_ni_acorta_las_pausas);
  RUN_TEST(test_el_estado_de_la_api_cuenta_el_sin_efecto_en_fallos);
  RUN_TEST(test_guarda_de_tiempo_aguanta_el_desbordamiento_del_reloj);
  RUN_TEST(test_la_pausa_empieza_se_alarga_y_termina);
  RUN_TEST(test_en_pausa_todo_queda_apagado_con_motivo_pausa);
  RUN_TEST(test_en_pausa_el_calentador_no_instalado_sigue_diciendo_no_instalado);
  RUN_TEST(test_la_pausa_manda_sobre_el_fallo_de_sensor_en_el_motivo);
  RUN_TEST(test_al_terminar_la_pausa_se_retoma_desde_apagado);
  RUN_TEST(test_la_renovacion_cortada_por_la_pausa_se_hace_entera_al_terminar);
  RUN_TEST(test_la_renovacion_que_tocaba_durante_la_pausa_queda_pendiente);
  RUN_TEST(test_una_pausa_sin_renovacion_por_medio_no_cambia_el_periodo);
  RUN_TEST(test_la_pausa_no_acorta_el_bloqueo_por_tiempo_maximo);
  RUN_TEST(test_una_pausa_breve_no_pone_a_cero_el_tiempo_maximo);
  RUN_TEST(test_la_pausa_no_acorta_el_bloqueo_sin_efecto_ni_quita_su_aviso);
  RUN_TEST(test_la_pausa_no_pone_a_cero_la_cuenta_de_ciclos_sin_efecto);
  RUN_TEST(test_el_estado_de_la_api_lleva_la_pausa_y_su_motivo);
  RUN_TEST(test_fuera_de_servicio_todo_queda_apagado_en_el_mismo_ciclo);
  RUN_TEST(test_fuera_de_servicio_no_enciende_nada_en_dias);
  RUN_TEST(test_tras_un_reinicio_fuera_de_servicio_no_enciende_ni_la_renovacion_del_arranque);
  RUN_TEST(test_fuera_de_servicio_la_prueba_enciende_solo_su_salida);
  RUN_TEST(test_fuera_de_servicio_gana_a_la_pausa_y_al_fallo_de_sensor);
  RUN_TEST(test_fuera_de_servicio_el_calentador_no_instalado_sigue_diciendo_no_instalado);
  RUN_TEST(test_al_volver_a_servicio_regula_con_las_consignas_del_momento);
  RUN_TEST(test_al_volver_a_servicio_no_arrastra_lo_que_pedia_antes);
  RUN_TEST(test_fuera_de_servicio_no_acorta_el_bloqueo_por_tiempo_maximo);
  RUN_TEST(test_un_rato_breve_fuera_de_servicio_no_pone_a_cero_el_tiempo_maximo);
  RUN_TEST(test_fuera_de_servicio_no_acorta_el_bloqueo_sin_efecto_ni_quita_su_aviso);
  RUN_TEST(test_entrar_y_salir_de_servicio_nunca_supera_los_tiempos_maximos);
  RUN_TEST(test_el_estado_de_la_api_lleva_el_fuera_de_servicio_y_su_motivo);
  RUN_TEST(test_el_estado_de_la_api_refleja_la_decision_y_su_motivo);
  RUN_TEST(test_la_prueba_se_apaga_sola_al_cumplirse_el_tiempo);
  RUN_TEST(test_la_prueba_rechaza_las_duraciones_fuera_de_rango);
  RUN_TEST(test_no_se_admite_una_segunda_prueba_simultanea);
  RUN_TEST(test_no_se_repite_la_prueba_de_un_actuador_antes_de_60_s);
  RUN_TEST(test_la_prueba_con_repeticiones_parpadea_y_termina_apagada);
  RUN_TEST(test_la_prueba_no_se_admite_bloqueado_no_instalado_ni_en_pausa);
  RUN_TEST(test_cortar_la_prueba_la_termina_y_la_espera_cuenta_desde_el_corte);
  RUN_TEST(test_los_ids_de_los_actuadores_van_y_vuelven);
  RUN_TEST(test_la_prueba_enciende_sin_mirar_sensores_y_solo_ese_actuador);
  RUN_TEST(test_la_prueba_enciende_cada_actuador_con_el_motivo_prueba);
  RUN_TEST(test_en_los_tramos_apagados_la_prueba_manda_sobre_el_lazo);
  RUN_TEST(test_el_tiempo_de_la_prueba_cuenta_para_el_tiempo_maximo);
  RUN_TEST(test_la_prueba_tambien_cuenta_si_hubo_un_rato_apagado_mas_corto_que_la_pausa);
  RUN_TEST(test_la_prueba_no_enciende_un_actuador_bloqueado);
  RUN_TEST(test_la_prueba_no_se_salta_el_tiempo_maximo);
  RUN_TEST(test_la_pausa_de_mantenimiento_gana_a_la_prueba);
  RUN_TEST(test_la_prueba_no_enciende_un_calentador_no_instalado);
  RUN_TEST(test_la_prueba_del_ventilador_no_cuenta_como_renovacion);
  RUN_TEST(test_la_prueba_no_cuenta_ciclos_sin_efecto);
  RUN_TEST(test_el_estado_de_la_api_lleva_el_motivo_prueba);
  RUN_TEST(test_con_rafaga_y_reposo_el_atomizador_alterna);
  RUN_TEST(test_durante_el_reposo_no_se_decide_con_la_humedad);
  RUN_TEST(test_si_tras_el_reposo_hay_humedad_no_hay_otra_rafaga);
  RUN_TEST(test_la_rafaga_se_corta_al_llegar_a_consigna);
  RUN_TEST(test_con_rafagas_nunca_se_supera_el_tiempo_maximo_acumulado);
  RUN_TEST(test_tras_la_pausa_de_seguridad_las_rafagas_empiezan_de_nuevo);
  RUN_TEST(test_sin_efecto_cuenta_rafagas_equivalentes_a_un_ciclo);
  RUN_TEST(test_con_rafagas_y_subida_suficiente_no_hay_sin_efecto);
  RUN_TEST(test_el_reposo_no_cuenta_como_llegar_a_consigna_para_sin_efecto);
  RUN_TEST(test_sin_sht45_el_reposo_se_olvida_y_manda_el_fallo);
  RUN_TEST(test_la_pausa_de_mantenimiento_gana_al_reposo);
  RUN_TEST(test_quitar_el_reposo_a_medias_vuelve_a_la_niebla_seguida);
  RUN_TEST(test_sin_reposo_la_rafaga_no_cambia_nada);
  RUN_TEST(test_una_rafaga_mas_larga_que_el_tiempo_maximo_la_corta_el_tiempo_maximo);
  RUN_TEST(test_la_prueba_de_una_salida_manda_sobre_el_reposo);
  RUN_TEST(test_las_rafagas_aguantan_el_desbordamiento_del_reloj);
  RUN_TEST(test_sin_agua_los_atomizadores_no_encienden_y_el_motivo_es_sin_agua);
  RUN_TEST(test_sin_agua_no_toca_el_calentador_ni_el_ventilador);
  RUN_TEST(test_quedarse_sin_agua_apaga_los_atomizadores_en_ese_ciclo_y_al_volver_siguen);
  RUN_TEST(test_sin_agua_y_con_la_humedad_en_consigna_el_motivo_sigue_siendo_sin_agua);
  RUN_TEST(test_sin_agua_no_alarga_ni_acorta_el_tiempo_maximo);
  RUN_TEST(test_sin_agua_tapa_el_motivo_del_bloqueo_pero_el_bloqueo_sigue);
  RUN_TEST(test_sin_agua_no_quita_el_aviso_sin_efecto_ni_acorta_su_bloqueo);
  RUN_TEST(test_sin_agua_no_cuenta_ciclos_sin_efecto);
  RUN_TEST(test_la_pausa_y_el_fuera_de_servicio_ganan_a_sin_agua_en_el_motivo);
  RUN_TEST(test_sin_agua_gana_al_fallo_del_sensor_y_al_reposo_en_el_motivo);
  RUN_TEST(test_la_prueba_de_una_salida_no_enciende_un_atomizador_sin_agua);
  RUN_TEST(test_sin_agua_en_mitad_de_una_rafaga_la_rafaga_empieza_entera_al_volver);
  RUN_TEST(test_con_el_sensor_desactivado_el_lazo_decide_exactamente_lo_mismo);
  RUN_TEST(test_con_el_sensor_activado_y_agua_el_lazo_decide_lo_mismo_que_sin_sensor);
  RUN_TEST(test_del_flotador_al_lazo_5_s_para_apagar_y_30_s_para_volver);
  RUN_TEST(test_el_estado_de_la_api_cuenta_el_deposito_sin_agua);
  RUN_TEST(test_el_lazo_regula_la_humedad_con_la_lectura_corregida);
  RUN_TEST(test_el_lazo_regula_la_temperatura_con_la_lectura_corregida);
  RUN_TEST(test_una_correccion_no_salva_un_sensor_que_falla);
  RUN_TEST(test_manual_encendido_no_tiene_tiempo_maximo);
  RUN_TEST(test_manual_apagado_gana_al_lazo);
  RUN_TEST(test_manual_encendido_no_enciende_sin_sht45_ni_sin_agua);
  RUN_TEST(test_manual_el_calentador_se_apaga_por_encima_del_techo_y_vuelve_al_bajar);
  RUN_TEST(test_la_prueba_del_calentador_respeta_el_techo_de_temperatura);
  RUN_TEST(test_en_automatico_el_techo_no_cambia_nada);
  RUN_TEST(test_la_pausa_de_mantenimiento_apaga_lo_manual_y_al_terminar_vuelve);
  RUN_TEST(test_manual_gana_a_fuera_de_servicio);
  RUN_TEST(test_manual_gana_a_un_bloqueo_por_tiempo_maximo_y_al_volver_empieza_de_cero);
  RUN_TEST(test_manual_apagado_y_vuelta_a_auto_decide_desde_apagado);
  RUN_TEST(test_ventilador_a_mano_no_cuenta_como_renovacion);
  RUN_TEST(test_manual_gana_a_la_prueba);
  RUN_TEST(test_sin_calentador_instalado_el_manual_no_lo_enciende);
  RUN_TEST(test_ciclo_el_lazo_cambia_de_consignas_a_la_hora_del_tramo);
  RUN_TEST(test_ciclo_el_tramo_de_noche_cruza_la_medianoche);
  RUN_TEST(test_ciclo_sin_hora_de_pared_regula_con_las_de_dia);
  RUN_TEST(test_ciclo_apagado_el_lazo_no_mira_las_de_noche);
  RUN_TEST(test_ciclo_las_salvaguardas_no_cambian_de_noche);
  RUN_TEST(test_ciclo_el_tiempo_maximo_de_noche_es_el_de_las_de_noche);
  RUN_TEST(test_sin_regular_la_humedad_los_atomizadores_no_encienden_y_lo_demas_sigue);
  RUN_TEST(test_apagar_el_lazo_de_la_humedad_a_mitad_de_niebla_la_corta);
  RUN_TEST(test_sin_regular_la_temperatura_el_calentador_no_enciende);
  RUN_TEST(test_sin_limite_de_co2_solo_queda_la_renovacion);
  RUN_TEST(test_sin_renovacion_solo_queda_el_co2_y_al_volver_se_hace);
  RUN_TEST(test_sin_co2_ni_renovacion_el_ventilador_queda_sin_regular);
  RUN_TEST(test_con_los_lazos_apagados_las_salvaguardas_siguen);
  RUN_TEST(test_ciclo_un_lazo_apagado_solo_de_noche);
  RUN_TEST(test_tramos_cuatro_tramos_aplican_las_consignas_que_tocan);
  RUN_TEST(test_tramos_sin_hora_o_con_el_ciclo_apagado_rigen_las_de_dia);
  RUN_TEST(test_tramos_siguen_el_cambio_de_hora_sin_la_web);
  RUN_TEST(test_tramos_cambiar_de_tramo_no_pone_a_cero_el_tiempo_maximo_ni_la_pausa);
  RUN_TEST(test_tramos_el_tiempo_maximo_de_un_tramo_es_el_suyo_y_las_salvaguardas_siguen);
  RUN_TEST(test_tramos_cambiar_de_tramo_no_levanta_el_bloqueo_por_falta_de_efecto);
  RUN_TEST(test_la_humedad_por_encima_del_maximo_ventila_hasta_bajar_una_banda);
  RUN_TEST(test_la_temperatura_por_encima_del_maximo_ventila_hasta_bajar_una_banda);
  RUN_TEST(test_sin_maximos_la_humedad_y_el_calor_no_ventilan);
  RUN_TEST(test_ventilar_por_un_maximo_respeta_el_tiempo_maximo_y_la_pausa);
  RUN_TEST(test_el_co2_manda_en_el_motivo_y_los_maximos_sobre_la_renovacion);
  RUN_TEST(test_un_maximo_funciona_con_el_lazo_que_sube_apagado);
  RUN_TEST(test_sin_sht45_no_se_ventila_por_un_maximo);
  RUN_TEST(test_la_pausa_y_el_fuera_de_servicio_paran_la_ventilacion_por_maximo);
  RUN_TEST(test_nunca_se_pelean_los_lazos_que_suben_con_los_que_bajan);
  RUN_TEST(test_pasar_del_maximo_en_el_reposo_de_la_niebla_no_vuelve_a_nebulizar);
  RUN_TEST(test_no_se_ventila_contra_una_salida_encendida_a_mano);
  RUN_TEST(test_si_ventilar_no_baja_la_humedad_deja_de_insistir_y_lo_dice);
  RUN_TEST(test_el_co2_y_la_renovacion_siguen_mientras_se_desiste);
  RUN_TEST(test_si_la_medida_baja_no_hay_aviso_y_uno_que_habia_se_quita);
  RUN_TEST(test_quitar_el_maximo_quita_el_aviso);
  RUN_TEST(test_los_anadidos_ventilan_por_el_maximo_y_la_recirculacion_acompana);
  RUN_TEST(test_el_estado_de_la_api_dice_que_ventilar_no_baja_la_medida);
  return UNITY_END();
}
