// Dos sensores de clima que no coinciden (desacuerdo.h), con el lazo de verdad: cuándo se da por
// sostenido, qué se deja de encender y qué no cambia nunca. Un ciclo por segundo.
#include <unity.h>

#include <cstring>
#include <string>

#include "api.h"
#include "control.h"
#include "desacuerdo.h"

using namespace setops;

namespace {

Consignas consignas;
LazoControl* lazo = nullptr;
EntradasControl entradas;

const SalidasControl& paso(uint32_t t) {
  entradas.ahora_s = t;
  return lazo->actualizar(entradas, consignas);
}

const SalidasControl& avanzar(uint32_t segundos) {
  for (uint32_t i = 0; i < segundos; i++) paso(entradas.ahora_s + 1);
  return lazo->salidas();
}

void espera(const EstadoActuador& a, bool encendido, const char* motivo) {
  TEST_ASSERT_EQUAL_STRING(motivo, a.motivo);
  TEST_ASSERT_EQUAL(encendido, a.encendido);
}

void principal(double temperatura_c, double humedad_pct) {
  entradas.sht45_ok = true;
  entradas.temperatura_c = temperatura_c;
  entradas.humedad_pct = humedad_pct;
}

void segundo(double temperatura_c, double humedad_pct) {
  entradas.segundo_ok = true;
  entradas.segundo_temperatura_c = temperatura_c;
  entradas.segundo_humedad_pct = humedad_pct;
}

ConfigExtraLazo extra(const char* id, Funcion funcion) {
  ConfigExtraLazo e;
  e.id = id;
  e.funcion = funcion;
  return e;
}

void montar(const ConfigExtraLazo* extras, int cuantas) {
  delete lazo;
  lazo = new LazoControl();
  if (cuantas > 0) lazo->configurar_extras(extras, cuantas);
  paso(0);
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

// Generador fijo: las mismas series en cada ejecución.
uint32_t semilla = 1;
uint32_t azar() {
  semilla = semilla * 1664525u + 1013904223u;
  return semilla >> 8;
}
double paso_al_azar(double valor, double minimo, double maximo, double salto) {
  valor += (static_cast<double>(azar() % 2001) / 1000.0 - 1.0) * salto;
  return valor < minimo ? minimo : valor > maximo ? maximo : valor;
}

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  // 60 ± 5 % y 21 ± 1,5 °C. Sin renovación periódica ni máximos: solo niebla y calor.
  consignas.humedad_objetivo_pct = 60;
  consignas.humedad_banda_pct = 5;
  consignas.regula_renovacion = false;
  entradas = EntradasControl();
  // Tiempos largos, para que lo encendido sea lo pedido salvo en los tests que miran los máximos.
  consignas.max_atomizadores_s = 3600;
  consignas.max_calentador_s = 3600;
  principal(22, 62);
  entradas.scd40_ok = true;
  entradas.co2_ppm = 600;
  semilla = 1;
  montar(nullptr, 0);
}

void tearDown() {}

// --- Las piezas ---

void test_el_umbral_sale_de_la_exactitud_de_cada_modelo() {
  using namespace desacuerdo;
  // SHT45 (±2) con SHT31 (±2,5): 4,5 puntos; con BME280 (±3): 5.
  TEST_ASSERT_EQUAL_DOUBLE(4.5, umbral_humedad_pct(ModeloClima::Sht45, ModeloClima::Sht31, 60, 62));
  TEST_ASSERT_EQUAL_DOUBLE(5.0, umbral_humedad_pct(ModeloClima::Sht45, ModeloClima::Bme280, 60, 62));
  TEST_ASSERT_EQUAL_DOUBLE(5.5, umbral_humedad_pct(ModeloClima::Bme280, ModeloClima::Sht31, 60, 62));
  // Con los dos por encima del 80 %, la deriva que admite la hoja de datos: 3 puntos más.
  TEST_ASSERT_EQUAL_DOUBLE(7.5, umbral_humedad_pct(ModeloClima::Sht45, ModeloClima::Sht31, 90, 85));
  // Con uno solo ahí arriba, no.
  TEST_ASSERT_EQUAL_DOUBLE(4.5, umbral_humedad_pct(ModeloClima::Sht45, ModeloClima::Sht31, 90, 80));
  // Temperatura: las dos exactitudes y medio grado por el sitio.
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 1.0, umbral_temperatura_c(ModeloClima::Sht45, ModeloClima::Sht31));
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 1.7, umbral_temperatura_c(ModeloClima::Sht45, ModeloClima::Bme280));
}

void test_el_detector_pide_que_sea_sostenido_y_hacia_el_mismo_lado() {
  DetectorDesacuerdo d;
  uint32_t t = 0;
  // Justo en el umbral no discrepan.
  for (; t < 2000; t++) d.comparar(60, 64.5, 4.5, 1.0, t);
  TEST_ASSERT_FALSE(d.en_desacuerdo());
  // Por encima, pero un pico de menos de la espera no basta.
  for (uint32_t i = 0; i < desacuerdo::ESPERA_S - 1; i++) d.comparar(60, 70, 4.5, 1.0, t++);
  d.comparar(60, 61, 4.5, 1.0, t++);
  for (uint32_t i = 0; i < desacuerdo::ESPERA_S; i++) d.comparar(60, 70, 4.5, 1.0, t++);
  TEST_ASSERT_FALSE(d.en_desacuerdo());
  d.comparar(60, 70, 4.5, 1.0, t++);
  TEST_ASSERT_TRUE(d.en_desacuerdo());

  // Una diferencia que cambia de lado es ruido: cada cambio vuelve a empezar.
  DetectorDesacuerdo ruido;
  for (t = 0; t < 5000; t++) ruido.comparar(60, (t / 400) % 2 == 0 ? 70 : 50, 4.5, 1.0, t);
  TEST_ASSERT_FALSE(ruido.en_desacuerdo());
  // Hacia abajo cuenta igual que hacia arriba.
  DetectorDesacuerdo abajo;
  for (t = 0; t <= desacuerdo::ESPERA_S; t++) abajo.comparar(60, 50, 4.5, 1.0, t);
  TEST_ASSERT_TRUE(abajo.en_desacuerdo());
}

void test_el_detector_sale_con_histeresis_y_espera() {
  DetectorDesacuerdo d;
  uint32_t t = 0;
  for (; t <= desacuerdo::ESPERA_S; t++) d.comparar(60, 70, 4.5, 1.0, t);
  TEST_ASSERT_TRUE(d.en_desacuerdo());
  // Dentro del umbral pero no la histéresis por debajo: sigue.
  for (uint32_t i = 0; i < 1000; i++) d.comparar(60, 64, 4.5, 1.0, t++);
  TEST_ASSERT_TRUE(d.en_desacuerdo());
  // Coinciden, pero no lo bastante seguido.
  for (uint32_t i = 0; i < desacuerdo::ESPERA_VUELTA_S; i++) d.comparar(60, 63, 4.5, 1.0, t++);
  TEST_ASSERT_TRUE(d.en_desacuerdo());
  d.comparar(60, 64, 4.5, 1.0, t++);
  for (uint32_t i = 0; i < desacuerdo::ESPERA_VUELTA_S; i++) d.comparar(60, 63, 4.5, 1.0, t++);
  TEST_ASSERT_TRUE(d.en_desacuerdo());
  d.comparar(60, 63, 4.5, 1.0, t++);
  TEST_ASSERT_FALSE(d.en_desacuerdo());
  // Y para volver a entrar, la espera entera otra vez.
  for (uint32_t i = 0; i < desacuerdo::ESPERA_S; i++) d.comparar(60, 70, 4.5, 1.0, t++);
  TEST_ASSERT_FALSE(d.en_desacuerdo());
  d.comparar(60, 70, 4.5, 1.0, t++);
  TEST_ASSERT_TRUE(d.en_desacuerdo());
  // Sin lecturas se olvida todo.
  d.olvidar();
  TEST_ASSERT_FALSE(d.en_desacuerdo());
}

void test_el_detector_aguanta_el_desbordamiento_del_reloj() {
  DetectorDesacuerdo d;
  uint32_t t = 0xFFFFFFFFu - 300;
  for (uint32_t i = 0; i < desacuerdo::ESPERA_S; i++) d.comparar(60, 70, 4.5, 1.0, t++);
  TEST_ASSERT_FALSE(d.en_desacuerdo());
  d.comparar(60, 70, 4.5, 1.0, t++);
  TEST_ASSERT_TRUE(d.en_desacuerdo());
}

void test_lo_que_pediria_el_segundo() {
  PeticionSegundo p;
  TEST_ASSERT_FALSE(p.pide());
  // Entre el objetivo y el punto de apagado, recién creado, no pide.
  p.mirar(62, 60, 65);
  TEST_ASSERT_FALSE(p.pide());
  p.mirar(60, 60, 65);
  TEST_ASSERT_FALSE(p.pide());
  p.mirar(59.9, 60, 65);
  TEST_ASSERT_TRUE(p.pide());
  // Sigue pidiendo hasta el punto de apagado.
  p.mirar(64.9, 60, 65);
  TEST_ASSERT_TRUE(p.pide());
  p.mirar(65, 60, 65);
  TEST_ASSERT_FALSE(p.pide());
  p.mirar(61, 60, 65);
  TEST_ASSERT_FALSE(p.pide());
  p.mirar(50, 60, 65);
  p.olvidar();
  TEST_ASSERT_FALSE(p.pide());
}

// --- Con el lazo ---

void test_un_pico_no_frena_y_el_desacuerdo_sostenido_si() {
  // El principal dice 50 % (falta humedad); el segundo, 70 %: 20 puntos, y no la pediría.
  principal(22, 50);
  segundo(22, 70);
  avanzar(desacuerdo::ESPERA_S - 1);
  espera(lazo->salidas().atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_TRUE(lazo->salidas().desacuerdo_clima.hay);
  TEST_ASSERT_FALSE(lazo->salidas().desacuerdo_clima.humedad.en_desacuerdo);
  // El pico se acaba antes de la espera: nada.
  segundo(22, 52);
  avanzar(5);
  segundo(22, 70);
  avanzar(desacuerdo::ESPERA_S - 1);
  espera(lazo->salidas().atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Sostenido: los atomizadores se apagan con su motivo, y el estado lo cuenta.
  const SalidasControl& s = avanzar(2);
  espera(s.atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  espera(s.atomizador_b, false, motivo::SENSORES_EN_DESACUERDO);
  TEST_ASSERT_TRUE(s.desacuerdo_clima.humedad.en_desacuerdo);
  TEST_ASSERT_TRUE(s.desacuerdo_clima.humedad.frena);
  TEST_ASSERT_EQUAL_FLOAT(20, s.desacuerdo_clima.humedad.diferencia);
  TEST_ASSERT_EQUAL_FLOAT(4.5, s.desacuerdo_clima.humedad.umbral);
  TEST_ASSERT_FALSE(s.desacuerdo_clima.temperatura.en_desacuerdo);
  TEST_ASSERT_FALSE(s.desacuerdo_clima.temperatura.frena);
  // Y siguen así mientras dure, sin bloqueos.
  avanzar(7200);
  espera(lazo->salidas().atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  TEST_ASSERT_EQUAL(0, lazo->salidas().atomizador_a.bloqueo_restante_s);
}

void test_en_desacuerdo_enciende_si_los_dos_lo_piden() {
  // 40 % y 52 %: no coinciden, pero los dos están por debajo del objetivo (60 %).
  principal(22, 40);
  segundo(22, 52);
  const SalidasControl& s = avanzar(desacuerdo::ESPERA_S + 10);
  TEST_ASSERT_TRUE(s.desacuerdo_clima.humedad.en_desacuerdo);
  TEST_ASSERT_FALSE(s.desacuerdo_clima.humedad.frena);
  espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
  // El segundo pasa del objetivo pero no llega al punto de apagado (65 %): sigue.
  segundo(22, 64);
  espera(avanzar(5).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Llega: se apagan aunque el principal siga pidiendo.
  segundo(22, 65);
  espera(avanzar(1).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  // No vuelven hasta que el segundo baja del objetivo.
  segundo(22, 60.5);
  espera(avanzar(5).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  segundo(22, 59);
  espera(avanzar(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Y el punto de apagado del principal sigue mandando igual.
  principal(22, 65);
  segundo(22, 54);
  espera(avanzar(1).atomizador_a, false, motivo::EN_CONSIGNA);
  TEST_ASSERT_FALSE(lazo->salidas().desacuerdo_clima.humedad.frena);
}

void test_cada_variable_por_separado() {
  // Hace frío según los dos (18 °C) y falta humedad solo según el principal.
  principal(18, 50);
  segundo(18.3, 70);
  const SalidasControl& s = avanzar(desacuerdo::ESPERA_S + 10);
  espera(s.atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  // El desacuerdo de humedad no frena el calentador.
  espera(s.calentador, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_FALSE(s.desacuerdo_clima.temperatura.en_desacuerdo);
}

void test_el_desacuerdo_de_temperatura_frena_el_calentador_y_no_la_niebla() {
  // Los dos de acuerdo en la humedad (50 y 52 %); en la temperatura, 18 y 23 °C.
  principal(18, 50);
  segundo(23, 52);
  avanzar(desacuerdo::ESPERA_S - 1);
  espera(lazo->salidas().calentador, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& s = avanzar(2);
  espera(s.calentador, false, motivo::SENSORES_EN_DESACUERDO);
  espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_TRUE(s.desacuerdo_clima.temperatura.en_desacuerdo);
  TEST_ASSERT_TRUE(s.desacuerdo_clima.temperatura.frena);
  TEST_ASSERT_FALSE(s.desacuerdo_clima.humedad.en_desacuerdo);
  // Con los dos por debajo del objetivo (21 °C), calienta, y se apaga cuando el segundo llega a
  // objetivo + banda (22,5 °C).
  segundo(20.5, 52);
  espera(avanzar(1).calentador, true, motivo::BAJO_CONSIGNA);
  segundo(22.4, 52);
  espera(avanzar(1).calentador, true, motivo::BAJO_CONSIGNA);
  segundo(22.5, 52);
  espera(avanzar(1).calentador, false, motivo::SENSORES_EN_DESACUERDO);
}

void test_al_volver_a_coincidir_se_decide_como_siempre() {
  principal(22, 50);
  segundo(22, 70);
  espera(avanzar(desacuerdo::ESPERA_S + 5).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  // Vuelven a coincidir (52 %), pero el segundo... también pide: enciende ya.
  segundo(22, 52);
  espera(avanzar(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Coinciden por encima del objetivo del segundo: 50 y 62 es desacuerdo todavía; 58 y 61,5 ya no,
  // pero hasta que pase la espera de vuelta el segundo sigue frenando.
  segundo(22, 70);
  avanzar(5);
  principal(22, 54);
  segundo(22, 57.4);
  avanzar(2);
  segundo(22, 66);
  avanzar(2);
  segundo(22, 61);  // 7 puntos: sigue discrepando.
  espera(avanzar(30).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  segundo(22, 57);  // 3 puntos: coinciden, y el segundo está por debajo del objetivo.
  espera(avanzar(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
  avanzar(desacuerdo::ESPERA_VUELTA_S + 1);
  TEST_ASSERT_FALSE(lazo->salidas().desacuerdo_clima.humedad.en_desacuerdo);
  // Ya sin desacuerdo, un segundo que no pide no frena nada.
  segundo(22, 58.4);
  avanzar(1);
  segundo(22, 66);
  espera(avanzar(60).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

// Con el segundo caído, saturado, con la lectura vieja, sin montar o fuera de la caja,
// `segundo_ok` es false (SensorClima2::aire_de_la_caja(), test_clima): las decisiones son las de
// siempre, diga lo que diga lo que quedó en sus valores.
void test_sin_segundo_valido_las_decisiones_son_identicas() {
  LazoControl sin;
  LazoControl con;
  EntradasControl e = entradas;
  consignas.max_atomizadores_s = 120;
  consignas.max_calentador_s = 600;
  consignas.humedad_maxima_pct = 75;
  consignas.temperatura_maxima_c = 26;
  consignas.regula_renovacion = true;
  e.atomizadores_rafaga_s = 30;
  e.atomizadores_reposo_s = 90;
  double t = 20, h = 55;
  for (uint32_t s = 0; s < 6 * 3600; s++) {
    t = paso_al_azar(t, 15, 28, 0.05);
    h = paso_al_azar(h, 40, 80, 0.3);
    e.ahora_s = s;
    e.temperatura_c = t;
    e.humedad_pct = h;
    e.sht45_ok = (s / 700) % 9 != 4;
    e.segundo_ok = false;
    const std::string base = decision(sin.actualizar(e, consignas));
    // Lo que quedó de su última lectura no se mira.
    e.segundo_temperatura_c = t + 9;
    e.segundo_humedad_pct = h + 30;
    e.segundo_modelo = ModeloClima::Bme280;
    const SalidasControl& salidas = con.actualizar(e, consignas);
    TEST_ASSERT_EQUAL_STRING(base.c_str(), decision(salidas).c_str());
    TEST_ASSERT_FALSE(salidas.desacuerdo_clima.hay);
    TEST_ASSERT_FALSE(salidas.desacuerdo_clima.humedad.frena);
  }
}

void test_si_el_segundo_se_cae_deja_de_frenar_en_el_acto() {
  principal(18, 50);
  segundo(24, 70);
  const SalidasControl& s = avanzar(desacuerdo::ESPERA_S + 5);
  espera(s.atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  espera(s.calentador, false, motivo::SENSORES_EN_DESACUERDO);
  entradas.segundo_ok = false;
  const SalidasControl& sin = avanzar(1);
  espera(sin.atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(sin.calentador, true, motivo::BAJO_CONSIGNA);
  TEST_ASSERT_FALSE(sin.desacuerdo_clima.hay);
  // Y al volver hace falta la espera entera otra vez.
  entradas.segundo_ok = true;
  espera(avanzar(desacuerdo::ESPERA_S - 1).atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(avanzar(2).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
}

void test_con_el_principal_caido_se_apaga_todo_como_siempre() {
  principal(18, 40);
  segundo(15, 52);  // los dos piden niebla y calor
  avanzar(desacuerdo::ESPERA_S + 5);
  espera(lazo->salidas().atomizador_a, true, motivo::BAJO_CONSIGNA);
  espera(lazo->salidas().calentador, true, motivo::BAJO_CONSIGNA);
  // El segundo no sustituye al principal.
  entradas.sht45_ok = false;
  const SalidasControl& s = avanzar(1);
  espera(s.atomizador_a, false, motivo::FALLO_SENSOR);
  espera(s.atomizador_b, false, motivo::FALLO_SENSOR);
  espera(s.calentador, false, motivo::FALLO_SENSOR);
  TEST_ASSERT_FALSE(s.desacuerdo_clima.hay);
  avanzar(3600);
  espera(lazo->salidas().atomizador_a, false, motivo::FALLO_SENSOR);
  espera(lazo->salidas().calentador, false, motivo::FALLO_SENSOR);
}

// Criterio de la tarea: en ningún caso enciende algo que no encendería solo con el principal.
// Rejilla de combinaciones fijas de las dos lecturas, con las ráfagas y los tiempos de fábrica: un
// lazo con el segundo sensor y otro sin él, ciclo a ciclo.
void test_la_rejilla_nunca_enciende_mas_que_el_principal_solo() {
  consignas = consignas_de_fabrica();
  consignas.humedad_objetivo_pct = 60;
  consignas.humedad_banda_pct = 5;
  consignas.humedad_maxima_pct = 80;
  consignas.temperatura_maxima_c = 27;
  const ConfigExtraLazo extras[] = {extra("niebla_2", Funcion::Humedad),
                                    extra("manta", Funcion::Calor)};
  const double humedades[] = {30, 50, 54.9, 57, 59.9, 60, 62, 65, 70, 85, 99};
  const double temperaturas[] = {12, 19, 19.4, 20.5, 21, 22, 22.5, 24, 30};
  const ModeloClima modelos[] = {ModeloClima::Sht31, ModeloClima::Bme280};
  int frenos = 0;
  int casos = 0;
  for (double h1 : humedades) {
    for (double h2 : humedades) {
      for (int k = 0; k < 9; k++) {
        const double t1 = temperaturas[k];
        // No todas las parejas de temperatura con todas las de humedad: una diagonal desplazada.
        const double t2 = temperaturas[(k + casos) % 9];
        casos++;
        LazoControl sin;
        LazoControl con;
        sin.configurar_extras(extras, 2);
        con.configurar_extras(extras, 2);
        EntradasControl e;
        e.sht45_ok = true;
        e.temperatura_c = t1;
        e.humedad_pct = h1;
        e.scd40_ok = true;
        e.co2_ppm = 600;
        e.atomizadores_rafaga_s = 30;
        e.atomizadores_reposo_s = 90;
        e.autoajuste_rafaga = casos % 5 == 0;
        e.segundo_modelo = modelos[casos % 2];
        for (uint32_t s = 0; s < 1500; s++) {
          e.ahora_s = s;
          e.segundo_ok = false;
          const SalidasControl base = sin.actualizar(e, consignas);
          e.segundo_ok = true;
          e.segundo_temperatura_c = t2;
          e.segundo_humedad_pct = h2;
          const SalidasControl& s2 = con.actualizar(e, consignas);
          const EstadoActuador* antes[] = {&base.atomizador_a, &base.atomizador_b, &base.calentador,
                                           &base.extras[0].estado, &base.extras[1].estado};
          const EstadoActuador* ahora[] = {&s2.atomizador_a, &s2.atomizador_b, &s2.calentador,
                                           &s2.extras[0].estado, &s2.extras[1].estado};
          for (int i = 0; i < 5; i++) {
            if (ahora[i]->encendido && !antes[i]->encendido) {
              char donde[96];
              snprintf(donde, sizeof(donde), "h %.1f/%.1f t %.1f/%.1f s %u salida %d", h1, h2, t1,
                       t2, static_cast<unsigned>(s), i);
              TEST_FAIL_MESSAGE(donde);
            }
            if (!ahora[i]->encendido && antes[i]->encendido) frenos++;
            // Frenar no bloquea ni cuenta como sin efecto.
            TEST_ASSERT_FALSE(ahora[i]->sin_efecto && !antes[i]->sin_efecto);
          }
          // Antes de la espera no hay nada sostenido: idénticos.
          if (s < desacuerdo::ESPERA_S) {
            TEST_ASSERT_EQUAL_STRING(decision(base).c_str(), decision(s2).c_str());
          }
        }
      }
    }
  }
  // La rejilla frena de verdad: si no, no probaría nada.
  TEST_ASSERT_TRUE(frenos > 1000);
}

// Lo mismo con lecturas que se mueven: dos paseos al azar (el segundo deriva respecto del
// principal), sin ráfagas y con tiempos largos, para que lo encendido sea lo pedido y los dos lazos
// no se desfasen por sus tiempos.
void test_con_lecturas_que_se_mueven_tampoco_enciende_mas() {
  consignas.max_atomizadores_s = 14400;
  consignas.max_calentador_s = 14400;
  int frenos_en_total = 0;
  for (int serie = 0; serie < 6; serie++) {
    LazoControl sin;
    LazoControl con;
    EntradasControl e = entradas;
    e.atomizadores_reposo_s = 0;
    // Cada serie empieza con el segundo ya desviado hacia un lado distinto.
    double t = 20, h = 58, deriva_t = serie % 2 == 0 ? 3 : -3, deriva_h = serie % 3 == 0 ? -12 : 12;
    int frenos = 0;
    for (uint32_t s = 0; s < 4 * 3600; s++) {
      t = paso_al_azar(t, 17, 25, 0.03);
      h = paso_al_azar(h, 45, 75, 0.2);
      deriva_t = paso_al_azar(deriva_t, -4, 4, 0.01);
      deriva_h = paso_al_azar(deriva_h, -15, 15, 0.05);
      e.ahora_s = s;
      e.temperatura_c = t;
      e.humedad_pct = h;
      e.segundo_ok = false;
      const SalidasControl base = sin.actualizar(e, consignas);
      e.segundo_ok = (s / 1900) % 7 != 3;
      e.segundo_temperatura_c = t + deriva_t;
      e.segundo_humedad_pct = h + deriva_h;
      const SalidasControl& s2 = con.actualizar(e, consignas);
      TEST_ASSERT_FALSE(s2.atomizador_a.encendido && !base.atomizador_a.encendido);
      TEST_ASSERT_FALSE(s2.atomizador_b.encendido && !base.atomizador_b.encendido);
      TEST_ASSERT_FALSE(s2.calentador.encendido && !base.calentador.encendido);
      if (base.atomizador_a.encendido && !s2.atomizador_a.encendido) frenos++;
      if (base.calentador.encendido && !s2.calentador.encendido) frenos++;
      // Lo frenado lleva su motivo y nada más cambia en esa salida.
      if (base.atomizador_a.encendido && !s2.atomizador_a.encendido) {
        TEST_ASSERT_EQUAL_STRING(motivo::SENSORES_EN_DESACUERDO, s2.atomizador_a.motivo);
      }
      if (base.calentador.encendido && !s2.calentador.encendido) {
        TEST_ASSERT_EQUAL_STRING(motivo::SENSORES_EN_DESACUERDO, s2.calentador.motivo);
      }
    }
    frenos_en_total += frenos;
  }
  TEST_ASSERT_TRUE_MESSAGE(frenos_en_total > 500, "las series no frenan nada");
}

// Lo que no es niebla ni calor decide solo con el principal: con los dos lazos de humedad y de
// temperatura apagados no hay nada que frenar, y el ventilador (CO2, máximos, renovación), el
// deshumidificador y el frío hacen lo mismo con un segundo sensor que discrepa en todo.
void test_la_ventilacion_el_secado_y_el_frio_no_lo_miran() {
  consignas = consignas_de_fabrica();
  consignas.regula_humedad = false;
  consignas.regula_temperatura = false;
  consignas.humedad_maxima_pct = 70;
  consignas.temperatura_maxima_c = 26;
  const ConfigExtraLazo extras[] = {extra("deshumidificador", Funcion::Secado),
                                    extra("frio", Funcion::Frio),
                                    extra("extractor", Funcion::Extraccion)};
  LazoControl sin;
  LazoControl con;
  sin.configurar_extras(extras, 3);
  con.configurar_extras(extras, 3);
  EntradasControl e = entradas;
  double t = 24, h = 65;
  int co2 = 700;
  for (uint32_t s = 0; s < 5 * 3600; s++) {
    t = paso_al_azar(t, 18, 30, 0.05);
    h = paso_al_azar(h, 50, 85, 0.3);
    co2 = static_cast<int>(paso_al_azar(co2, 400, 1200, 15));
    e.ahora_s = s;
    e.temperatura_c = t;
    e.humedad_pct = h;
    e.co2_ppm = co2;
    e.segundo_ok = false;
    const std::string base = decision(sin.actualizar(e, consignas));
    e.segundo_ok = true;
    e.segundo_temperatura_c = t - 6;
    e.segundo_humedad_pct = h - 25;
    const SalidasControl& s2 = con.actualizar(e, consignas);
    TEST_ASSERT_EQUAL_STRING(base.c_str(), decision(s2).c_str());
    if (s > desacuerdo::ESPERA_S) {
      TEST_ASSERT_TRUE(s2.desacuerdo_clima.humedad.en_desacuerdo);
      TEST_ASSERT_TRUE(s2.desacuerdo_clima.temperatura.en_desacuerdo);
      TEST_ASSERT_FALSE(s2.desacuerdo_clima.humedad.frena);
      TEST_ASSERT_FALSE(s2.desacuerdo_clima.temperatura.frena);
    }
  }
}

// Y con ellos encendidos, los máximos siguen siendo cosa del principal: por encima del máximo se
// ventila aunque el segundo diga que no se ha llegado.
void test_los_maximos_deciden_solo_con_el_principal() {
  consignas.humedad_maxima_pct = 70;
  consignas.max_ventilador_s = 3600;
  principal(22, 62);
  segundo(22, 40);
  avanzar(desacuerdo::ESPERA_S + 5);
  TEST_ASSERT_TRUE(lazo->salidas().desacuerdo_clima.humedad.en_desacuerdo);
  principal(22, 72);
  const SalidasControl& s = avanzar(2);
  espera(s.ventilador, true, motivo::HUMEDAD_ALTA);
  espera(s.atomizador_a, false, motivo::EN_CONSIGNA);
}

// --- Frenar no es «sin efecto» ---

void test_frenar_no_cuenta_como_sin_efecto_ni_bloquea() {
  consignas.max_atomizadores_s = 120;
  consignas.max_pausa_s = 300;
  consignas.max_calentador_s = 600;
  // La humedad y la temperatura del principal no se mueven nunca (como con el depósito vacío): sin
  // segundo sensor, a los tres ciclos es `sin_efecto`.
  principal(18, 50);
  LazoControl control;
  EntradasControl e = entradas;
  bool sin_efecto_sin_segundo = false;
  for (uint32_t s = 0; s < 4 * 3600; s++) {
    e.ahora_s = s;
    sin_efecto_sin_segundo =
        sin_efecto_sin_segundo || control.actualizar(e, consignas).atomizador_a.sin_efecto;
  }
  TEST_ASSERT_TRUE(sin_efecto_sin_segundo);

  // Con el segundo en desacuerdo y frenando a ratos (su humedad y su temperatura cruzan el
  // objetivo cada pocos minutos), los ciclos tocados por el freno no cuentan: ni `sin_efecto` ni
  // el bloqueo largo, solo las pausas normales del tiempo máximo.
  segundo(24, 70);
  avanzar(desacuerdo::ESPERA_S + 1);
  uint32_t encendido_s = 0;
  for (uint32_t s = 0; s < 6 * 3600; s++) {
    const bool pide = (s / 100) % 2 == 0;
    segundo(pide ? 20 : 24, pide ? 58 : 70);
    const SalidasControl& salidas = paso(entradas.ahora_s + 1);
    for (const EstadoActuador* a :
         {&salidas.atomizador_a, &salidas.atomizador_b, &salidas.calentador}) {
      TEST_ASSERT_FALSE(a->sin_efecto);
      TEST_ASSERT_TRUE(a->motivo != motivo::SIN_EFECTO);
      TEST_ASSERT_TRUE(a->bloqueo_restante_s <= 300);
    }
    if (salidas.atomizador_a.encendido) encendido_s++;
  }
  // Ha nebulizado de verdad, y ha agotado su tiempo máximo muchas veces.
  TEST_ASSERT_TRUE(encendido_s > 1800);
}

void test_el_tiempo_maximo_y_su_pausa_siguen_igual() {
  consignas.max_atomizadores_s = 120;
  consignas.max_pausa_s = 300;
  // En desacuerdo, pero los dos piden: nebuliza, y el tiempo máximo corta como siempre.
  principal(22, 40);
  segundo(22, 52);
  uint32_t seguido = 0, mas_largo = 0;
  for (uint32_t s = 0; s < 3 * 3600; s++) {
    // La humedad del principal sube un poco con la niebla, para que no sea `sin_efecto`.
    const SalidasControl& salidas = paso(entradas.ahora_s + 1);
    seguido = salidas.atomizador_a.encendido ? seguido + 1 : 0;
    if (seguido > mas_largo) mas_largo = seguido;
    entradas.humedad_pct = salidas.atomizador_a.encendido ? 44 : 40;
  }
  TEST_ASSERT_TRUE(lazo->salidas().desacuerdo_clima.humedad.en_desacuerdo);
  TEST_ASSERT_TRUE(mas_largo > 0);
  TEST_ASSERT_TRUE(mas_largo <= 120);
}

void test_tras_el_desacuerdo_sin_efecto_vuelve_a_contar() {
  consignas.max_atomizadores_s = 120;
  consignas.max_pausa_s = 300;
  principal(22, 50);
  segundo(22, 70);
  avanzar(desacuerdo::ESPERA_S + 600);
  TEST_ASSERT_FALSE(lazo->salidas().atomizador_a.sin_efecto);
  // El segundo se cae: tres ciclos al máximo sin que suba la humedad son `sin_efecto`, como siempre.
  entradas.segundo_ok = false;
  avanzar(4 * (120 + 300));
  TEST_ASSERT_TRUE(lazo->salidas().atomizador_a.sin_efecto);
  espera(lazo->salidas().atomizador_a, false, motivo::SIN_EFECTO);
}

// --- Lo demás ---

void test_con_vpd_el_segundo_se_compara_con_la_misma_humedad_objetivo() {
  // 1,0 kPa a 25 °C son cerca de un 68 % de humedad objetivo.
  consignas.humedad_por_vpd = true;
  consignas.humedad_vpd_objetivo_kpa = 1.0;
  principal(25, 50);
  segundo(25, 66);
  const SalidasControl& s = avanzar(desacuerdo::ESPERA_S + 5);
  TEST_ASSERT_TRUE(s.humedad_objetivo.hay);
  const double objetivo = s.humedad_objetivo.objetivo_pct;
  TEST_ASSERT_DOUBLE_WITHIN(1.5, 68.4, objetivo);
  TEST_ASSERT_TRUE(s.desacuerdo_clima.humedad.en_desacuerdo);
  // 66 % está por debajo de ese objetivo (no del 60 % guardado): los dos piden.
  espera(s.atomizador_a, true, motivo::BAJO_CONSIGNA);
  // Por encima del objetivo efectivo más la banda, se apaga.
  segundo(25, objetivo + consignas.humedad_banda_pct + 0.1);
  espera(avanzar(1).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  segundo(25, objetivo + 0.5);
  espera(avanzar(1).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  segundo(25, objetivo - 0.5);
  espera(avanzar(1).atomizador_a, true, motivo::BAJO_CONSIGNA);
}

void test_con_el_autoajuste_el_punto_de_apagado_es_el_objetivo() {
  entradas.autoajuste_rafaga = true;
  entradas.atomizadores_rafaga_s = 30;
  entradas.atomizadores_reposo_s = 0;
  principal(22, 40);
  segundo(22, 52);
  avanzar(desacuerdo::ESPERA_S + 5);
  TEST_ASSERT_TRUE(lazo->salidas().desacuerdo_clima.humedad.en_desacuerdo);
  TEST_ASSERT_FALSE(lazo->salidas().desacuerdo_clima.humedad.frena);
  // Como el principal con el autoajuste: el segundo deja de pedir al llegar al objetivo.
  segundo(22, 60);
  avanzar(200);
  TEST_ASSERT_TRUE(lazo->salidas().desacuerdo_clima.humedad.frena);
  TEST_ASSERT_FALSE(lazo->salidas().atomizador_a.encendido);
}

void test_el_manual_y_la_prueba_no_se_frenan() {
  principal(18, 50);
  segundo(24, 70);
  avanzar(desacuerdo::ESPERA_S + 5);
  espera(lazo->salidas().atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  // A mano: lo pide una persona.
  entradas.manual.modo[indice_de(Actuador::AtomizadorA)] = ModoManual::Encendido;
  entradas.manual.modo[indice_de(Actuador::Calentador)] = ModoManual::Encendido;
  const SalidasControl& a_mano = avanzar(1);
  espera(a_mano.atomizador_a, true, motivo::MANUAL);
  espera(a_mano.calentador, true, motivo::MANUAL);
  // El otro atomizador sigue con el lazo, frenado.
  espera(a_mano.atomizador_b, false, motivo::SENSORES_EN_DESACUERDO);
  entradas.manual = ModosManuales();
  avanzar(1);
  // La prueba de salidas, igual.
  entradas.prueba = Actuador::AtomizadorB;
  entradas.prueba_encendida = true;
  espera(avanzar(1).atomizador_b, true, motivo::PRUEBA);
  entradas.prueba = Actuador::Calentador;
  espera(avanzar(1).calentador, true, motivo::PRUEBA);
}

void test_en_pausa_y_fuera_de_servicio_mandan_ellas() {
  principal(18, 50);
  segundo(24, 70);
  avanzar(desacuerdo::ESPERA_S + 5);
  entradas.en_pausa = true;
  espera(avanzar(1).atomizador_a, false, motivo::PAUSA);
  espera(lazo->salidas().calentador, false, motivo::PAUSA);
  TEST_ASSERT_FALSE(lazo->salidas().desacuerdo_clima.humedad.frena);
  entradas.en_pausa = false;
  entradas.fuera_de_servicio = true;
  espera(avanzar(1).atomizador_a, false, motivo::FUERA_DE_SERVICIO);
  // Al volver, el desacuerdo sigue ahí (se ha seguido comparando) y frena desde el primer ciclo.
  entradas.fuera_de_servicio = false;
  espera(avanzar(1).atomizador_a, false, motivo::SENSORES_EN_DESACUERDO);
  espera(lazo->salidas().calentador, false, motivo::SENSORES_EN_DESACUERDO);
}

void test_sin_agua_gana_en_el_motivo() {
  principal(22, 50);
  segundo(22, 70);
  avanzar(desacuerdo::ESPERA_S + 5);
  entradas.sin_agua = true;
  espera(avanzar(1).atomizador_a, false, motivo::SIN_AGUA);
}

void test_las_salidas_anadidas_de_niebla_y_de_calor_tambien_se_frenan() {
  const ConfigExtraLazo extras[] = {extra("niebla_2", Funcion::Humedad),
                                    extra("manta", Funcion::Calor),
                                    extra("extractor", Funcion::Extraccion)};
  montar(extras, 3);
  principal(18, 50);
  segundo(24, 70);
  avanzar(desacuerdo::ESPERA_S - 2);
  espera(lazo->salidas().extras[0].estado, true, motivo::BAJO_CONSIGNA);
  espera(lazo->salidas().extras[1].estado, true, motivo::BAJO_CONSIGNA);
  const SalidasControl& s = avanzar(5);
  espera(s.extras[0].estado, false, motivo::SENSORES_EN_DESACUERDO);
  espera(s.extras[1].estado, false, motivo::SENSORES_EN_DESACUERDO);
}

void test_el_motivo_es_el_del_contrato() {
  TEST_ASSERT_EQUAL_STRING("sensores_en_desacuerdo", motivo::SENSORES_EN_DESACUERDO);
  TEST_ASSERT_EQUAL_STRING("desacuerdo_clima", capacidad::DESACUERDO_CLIMA);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_el_umbral_sale_de_la_exactitud_de_cada_modelo);
  RUN_TEST(test_el_detector_pide_que_sea_sostenido_y_hacia_el_mismo_lado);
  RUN_TEST(test_el_detector_sale_con_histeresis_y_espera);
  RUN_TEST(test_el_detector_aguanta_el_desbordamiento_del_reloj);
  RUN_TEST(test_lo_que_pediria_el_segundo);
  RUN_TEST(test_un_pico_no_frena_y_el_desacuerdo_sostenido_si);
  RUN_TEST(test_en_desacuerdo_enciende_si_los_dos_lo_piden);
  RUN_TEST(test_cada_variable_por_separado);
  RUN_TEST(test_el_desacuerdo_de_temperatura_frena_el_calentador_y_no_la_niebla);
  RUN_TEST(test_al_volver_a_coincidir_se_decide_como_siempre);
  RUN_TEST(test_sin_segundo_valido_las_decisiones_son_identicas);
  RUN_TEST(test_si_el_segundo_se_cae_deja_de_frenar_en_el_acto);
  RUN_TEST(test_con_el_principal_caido_se_apaga_todo_como_siempre);
  RUN_TEST(test_la_rejilla_nunca_enciende_mas_que_el_principal_solo);
  RUN_TEST(test_con_lecturas_que_se_mueven_tampoco_enciende_mas);
  RUN_TEST(test_la_ventilacion_el_secado_y_el_frio_no_lo_miran);
  RUN_TEST(test_los_maximos_deciden_solo_con_el_principal);
  RUN_TEST(test_frenar_no_cuenta_como_sin_efecto_ni_bloquea);
  RUN_TEST(test_el_tiempo_maximo_y_su_pausa_siguen_igual);
  RUN_TEST(test_tras_el_desacuerdo_sin_efecto_vuelve_a_contar);
  RUN_TEST(test_con_vpd_el_segundo_se_compara_con_la_misma_humedad_objetivo);
  RUN_TEST(test_con_el_autoajuste_el_punto_de_apagado_es_el_objetivo);
  RUN_TEST(test_el_manual_y_la_prueba_no_se_frenan);
  RUN_TEST(test_en_pausa_y_fuera_de_servicio_mandan_ellas);
  RUN_TEST(test_sin_agua_gana_en_el_motivo);
  RUN_TEST(test_las_salidas_anadidas_de_niebla_y_de_calor_tambien_se_frenan);
  RUN_TEST(test_el_motivo_es_el_del_contrato);
  return UNITY_END();
}
