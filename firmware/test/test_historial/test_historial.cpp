// Historial de lecturas: búfer circular de 24 h, su JSON paginado y la muestra de cada minuto.
#include <unity.h>

#include <ArduinoJson.h>

#include <cstring>
#include <string>

#include "historial.h"

using namespace setops;

namespace {

// Estático, como en el firmware: son 33,8 KiB.
Historial historial;

MuestraHistorial muestra_del_minuto(uint32_t minuto) {
  MuestraHistorial m;
  m.uptime_s = minuto * 60;
  m.hay_temperatura = true;
  m.temperatura_c = 21.0;
  m.hay_humedad = true;
  m.humedad_pct = 90.0;
  m.hay_co2 = true;
  m.co2_ppm = static_cast<int>(400 + minuto);
  return m;
}

// Minutos 1..cuantas.
void llenar(uint32_t cuantas) {
  for (uint32_t minuto = 1; minuto <= cuantas; minuto++) historial.anadir(muestra_del_minuto(minuto));
}

ObservacionHistorial observacion(bool atomizador_a = false) {
  ObservacionHistorial o;
  o.sht45_ok = true;
  o.temperatura_c = 21.0;
  o.humedad_pct = 90.0;
  o.scd40_ok = true;
  o.co2_ppm = 800;
  o.atomizador_a = atomizador_a;
  return o;
}

}  // namespace

void setUp() { historial = Historial(); }
void tearDown() {}

void test_vacio() {
  TEST_ASSERT_EQUAL(0, historial.tamano());
  TEST_ASSERT_EQUAL(0, historial.primera_desde(0));
  TEST_ASSERT_EQUAL_STRING(
      "{\"uptime_s\":42,\"periodo_s\":60,\"campos\":[\"uptime_s\",\"temperatura_c\","
      "\"humedad_pct\",\"co2_ppm\",\"atomizador_a\",\"atomizador_b\",\"ventilador\","
      "\"calentador\"],\"muestras\":[],\"siguiente_s\":null}",
      serializar_historial(historial, 42, 0, 240).c_str());
}

void test_se_llena_en_orden() {
  llenar(10);
  TEST_ASSERT_EQUAL(10, historial.tamano());
  for (size_t i = 0; i < 10; i++) {
    TEST_ASSERT_EQUAL_UINT32((i + 1) * 60, historial.muestra(i).uptime_s);
    TEST_ASSERT_EQUAL(401 + static_cast<int>(i), historial.muestra(i).co2_ppm);
  }
}

void test_tras_1500_muestras_quedan_las_ultimas_1440() {
  llenar(1500);
  TEST_ASSERT_EQUAL(1440, historial.tamano());
  TEST_ASSERT_EQUAL(CAPACIDAD_HISTORIAL, historial.tamano());
  // Las 60 primeras se han pisado: quedan los minutos 61 a 1500, en orden.
  for (size_t i = 0; i < 1440; i++) {
    TEST_ASSERT_EQUAL_UINT32((61 + i) * 60, historial.muestra(i).uptime_s);
  }
  TEST_ASSERT_EQUAL(0, historial.primera_desde(0));
  TEST_ASSERT_EQUAL(0, historial.primera_desde(61 * 60));
  TEST_ASSERT_EQUAL(1, historial.primera_desde(61 * 60 + 1));
  TEST_ASSERT_EQUAL(1439, historial.primera_desde(1500 * 60));
  TEST_ASSERT_EQUAL(1440, historial.primera_desde(1500 * 60 + 1));
}

void test_da_varias_vueltas() {
  llenar(1440 * 3 + 7);
  TEST_ASSERT_EQUAL(1440, historial.tamano());
  TEST_ASSERT_EQUAL_UINT32((1440 * 2 + 8) * 60, historial.muestra(0).uptime_s);
  TEST_ASSERT_EQUAL_UINT32((1440 * 3 + 7) * 60, historial.muestra(1439).uptime_s);
}

void test_una_muestra_que_no_es_posterior_se_ignora() {
  llenar(3);
  historial.anadir(muestra_del_minuto(3));
  historial.anadir(muestra_del_minuto(2));
  TEST_ASSERT_EQUAL(3, historial.tamano());
  historial.anadir(muestra_del_minuto(5));  // un minuto sin muestra en medio sí vale
  TEST_ASSERT_EQUAL(4, historial.tamano());
  TEST_ASSERT_EQUAL(3, historial.primera_desde(181));
  TEST_ASSERT_EQUAL(3, historial.primera_desde(300));
}

void test_guarda_con_la_resolucion_del_bufer() {
  MuestraHistorial m;
  m.uptime_s = 60;
  m.hay_temperatura = true;
  m.temperatura_c = 21.537;
  m.hay_humedad = true;
  m.humedad_pct = 91.26;
  m.hay_co2 = true;
  m.co2_ppm = 812;
  m.atomizador_a = 0.254;
  m.atomizador_b = 0;
  m.ventilador = 1;
  m.calentador = 0.5;
  historial.anadir(m);
  MuestraHistorial g = historial.muestra(0);
  TEST_ASSERT_TRUE(g.hay_temperatura && g.hay_humedad && g.hay_co2);
  TEST_ASSERT_EQUAL_DOUBLE(21.5, g.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(91.3, g.humedad_pct);
  TEST_ASSERT_EQUAL(812, g.co2_ppm);
  TEST_ASSERT_EQUAL_DOUBLE(0.25, g.atomizador_a);
  TEST_ASSERT_EQUAL_DOUBLE(0, g.atomizador_b);
  TEST_ASSERT_EQUAL_DOUBLE(1, g.ventilador);
  TEST_ASSERT_EQUAL_DOUBLE(0.5, g.calentador);
}

void test_lo_que_no_se_midio_es_nulo() {
  MuestraHistorial m;
  m.uptime_s = 60;
  // Los valores sin `hay_` no cuentan, aunque sean cero o un valor válido.
  m.temperatura_c = 0;
  m.humedad_pct = 55;
  m.co2_ppm = 0;
  m.ventilador = 1;
  historial.anadir(m);
  m.uptime_s = 120;
  m.hay_temperatura = true;
  m.hay_humedad = true;
  m.hay_co2 = true;  // un cero medido no es un nulo
  m.humedad_pct = 0;
  historial.anadir(m);

  MuestraHistorial sin = historial.muestra(0);
  TEST_ASSERT_FALSE(sin.hay_temperatura);
  TEST_ASSERT_FALSE(sin.hay_humedad);
  TEST_ASSERT_FALSE(sin.hay_co2);
  TEST_ASSERT_EQUAL_DOUBLE(1, sin.ventilador);
  MuestraHistorial con = historial.muestra(1);
  TEST_ASSERT_TRUE(con.hay_temperatura && con.hay_humedad && con.hay_co2);
  TEST_ASSERT_EQUAL_DOUBLE(0, con.temperatura_c);
  TEST_ASSERT_EQUAL(0, con.co2_ppm);

  TEST_ASSERT_EQUAL_STRING(
      "{\"uptime_s\":130,\"periodo_s\":60,\"campos\":[\"uptime_s\",\"temperatura_c\","
      "\"humedad_pct\",\"co2_ppm\",\"atomizador_a\",\"atomizador_b\",\"ventilador\","
      "\"calentador\"],\"muestras\":[[60,null,null,null,0,0,1,0],[120,0,0,0,0,0,1,0]],"
      "\"siguiente_s\":null}",
      serializar_historial(historial, 130, 0, 240).c_str());
}

void test_valores_fuera_de_lo_que_cabe_se_recortan() {
  MuestraHistorial m;
  m.uptime_s = 60;
  m.hay_temperatura = true;
  m.temperatura_c = -5000;
  m.hay_humedad = true;
  m.humedad_pct = 140;
  m.hay_co2 = true;
  m.co2_ppm = 90000;
  m.atomizador_a = 1.7;
  m.atomizador_b = -0.2;
  historial.anadir(m);
  MuestraHistorial g = historial.muestra(0);
  // Recortados, pero nunca convertidos en «sin dato».
  TEST_ASSERT_TRUE(g.hay_temperatura && g.hay_humedad && g.hay_co2);
  TEST_ASSERT_EQUAL_DOUBLE(-3276.7, g.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(100, g.humedad_pct);
  TEST_ASSERT_EQUAL(65534, g.co2_ppm);
  TEST_ASSERT_EQUAL_DOUBLE(1, g.atomizador_a);
  TEST_ASSERT_EQUAL_DOUBLE(0, g.atomizador_b);
}

void test_json_con_los_decimales_justos() {
  MuestraHistorial m;
  m.uptime_s = 86460;
  m.hay_temperatura = true;
  m.temperatura_c = 21.5;
  m.hay_humedad = true;
  m.humedad_pct = 91.2;
  m.hay_co2 = true;
  m.co2_ppm = 812;
  m.atomizador_a = 0.25;
  m.ventilador = 1;
  m.calentador = 0.07;
  historial.anadir(m);
  m.uptime_s = 86520;
  m.temperatura_c = -0.5;
  m.humedad_pct = 100;
  historial.anadir(m);
  std::string texto = serializar_historial(historial, 86530, 0, 240);
  TEST_ASSERT_NOT_NULL(std::strstr(
      texto.c_str(),
      "\"muestras\":[[86460,21.5,91.2,812,0.25,0,1,0.07],[86520,-0.5,100,812,0.25,0,1,0.07]]"));
}

// Recorre el historial como lo haría la web: cada página pide desde `siguiente_s`.
void test_desde_s_y_limite_paginan_sin_repetir_ni_saltar() {
  llenar(1500);
  uint32_t desde_s = 0;
  uint32_t esperado_s = 61 * 60;
  int paginas = 0;
  size_t total = 0;
  while (true) {
    std::string texto = serializar_historial(historial, 90000, desde_s, 100);
    JsonDocument d;
    TEST_ASSERT_TRUE(deserializeJson(d, texto) == DeserializationError::Ok);
    TEST_ASSERT_EQUAL_UINT32(90000, d["uptime_s"].as<uint32_t>());
    TEST_ASSERT_EQUAL(60, d["periodo_s"].as<int>());
    JsonArrayConst muestras = d["muestras"].as<JsonArrayConst>();
    paginas++;
    for (JsonArrayConst fila : muestras) {
      TEST_ASSERT_EQUAL(8, fila.size());
      TEST_ASSERT_EQUAL_UINT32(esperado_s, fila[0].as<uint32_t>());
      esperado_s += 60;
      total++;
    }
    if (d["siguiente_s"].isNull()) break;
    TEST_ASSERT_EQUAL(100, muestras.size());
    TEST_ASSERT_EQUAL_UINT32(esperado_s, d["siguiente_s"].as<uint32_t>());
    desde_s = d["siguiente_s"].as<uint32_t>();
  }
  TEST_ASSERT_EQUAL(1440, total);
  TEST_ASSERT_EQUAL(15, paginas);  // 14 de 100 y una de 40
}

void test_paginar_mientras_el_bufer_sigue_girando() {
  llenar(1440);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_historial(historial, 86400, 0, 240)) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL_UINT32(241 * 60, d["siguiente_s"].as<uint32_t>());
  // Entre dos páginas entran muestras nuevas y se pisan las más viejas: la siguiente
  // página sigue justo donde se quedó.
  for (uint32_t minuto = 1441; minuto <= 1500; minuto++) historial.anadir(muestra_del_minuto(minuto));
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_historial(historial, 90000, 241 * 60, 240)) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL_UINT32(241 * 60, d["muestras"][0][0].as<uint32_t>());
  // Y si lo pedido ya se pisó, empieza por la más vieja que queda.
  for (uint32_t minuto = 1501; minuto <= 2000; minuto++) historial.anadir(muestra_del_minuto(minuto));
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_historial(historial, 120000, 241 * 60, 240)) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL_UINT32(561 * 60, d["muestras"][0][0].as<uint32_t>());
}

void test_desde_s_entre_dos_muestras_y_mas_alla_de_la_ultima() {
  llenar(5);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_historial(historial, 400, 121, 240)) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL(3, d["muestras"].size());
  TEST_ASSERT_EQUAL_UINT32(180, d["muestras"][0][0].as<uint32_t>());
  TEST_ASSERT_TRUE(d["siguiente_s"].isNull());
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_historial(historial, 400, 301, 240)) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL(0, d["muestras"].size());
  TEST_ASSERT_TRUE(d["siguiente_s"].isNull());
  TEST_ASSERT_TRUE(deserializeJson(d, serializar_historial(historial, 400, UINT32_MAX, 240)) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL(0, d["muestras"].size());
}

void test_el_limite_nunca_pasa_de_240_y_la_respuesta_cabe() {
  // Las filas más largas posibles.
  for (uint32_t i = 0; i < 1440; i++) {
    MuestraHistorial m;
    m.uptime_s = UINT32_MAX - 1440 * 60 + i * 60;
    m.hay_temperatura = true;
    m.temperatura_c = -3276.7;
    m.hay_humedad = true;
    m.humedad_pct = 99.9;
    m.hay_co2 = true;
    m.co2_ppm = 65534;
    m.atomizador_a = m.atomizador_b = m.ventilador = m.calentador = 0.25;
    historial.anadir(m);
  }
  std::string texto = serializar_historial(historial, UINT32_MAX, 0, 100000);
  TEST_ASSERT_TRUE(texto.size() <= RESPUESTA_HISTORIAL_MAXIMA);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, texto) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL(240, d["muestras"].size());
  TEST_ASSERT_EQUAL(LIMITE_HISTORIAL, d["muestras"].size());
  TEST_ASSERT_FALSE(d["siguiente_s"].isNull());
  TEST_ASSERT_DOUBLE_WITHIN(1e-3, -3276.7, d["muestras"][0][1].as<double>());
}

void test_el_minuto_se_cierra_al_empezar_el_siguiente() {
  MinutoHistorial minuto;
  MuestraHistorial m;
  // Un ciclo cada 250 ms durante el primer minuto: ninguna muestra todavía.
  for (uint64_t ms = 0; ms < 60000; ms += 250) {
    TEST_ASSERT_FALSE(minuto.observar(ms, observacion(), m));
  }
  TEST_ASSERT_TRUE(minuto.observar(60000, observacion(), m));
  TEST_ASSERT_EQUAL_UINT32(60, m.uptime_s);
  TEST_ASSERT_TRUE(m.hay_temperatura && m.hay_humedad && m.hay_co2);
  TEST_ASSERT_EQUAL_DOUBLE(21.0, m.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(90.0, m.humedad_pct);
  TEST_ASSERT_EQUAL(800, m.co2_ppm);
  TEST_ASSERT_EQUAL_DOUBLE(0, m.atomizador_a);
  // Y el siguiente, un minuto después.
  for (uint64_t ms = 60250; ms < 120000; ms += 250) {
    TEST_ASSERT_FALSE(minuto.observar(ms, observacion(), m));
  }
  TEST_ASSERT_TRUE(minuto.observar(120100, observacion(), m));
  TEST_ASSERT_EQUAL_UINT32(120, m.uptime_s);
}

void test_fraccion_del_minuto_que_estuvo_encendido_cada_actuador() {
  MinutoHistorial minuto;
  MuestraHistorial m;
  // Atomizador A encendido de 0 a 15 s; el ventilador, de 30 a 60 s; el calentador, siempre.
  for (uint64_t ms = 0; ms < 60000; ms += 250) {
    ObservacionHistorial o = observacion(ms < 15000);
    o.ventilador = ms >= 30000;
    o.calentador = true;
    TEST_ASSERT_FALSE(minuto.observar(ms, o, m));
  }
  ObservacionHistorial apagado = observacion();
  TEST_ASSERT_TRUE(minuto.observar(60000, apagado, m));
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 0.25, m.atomizador_a);
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 0, m.atomizador_b);
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 0.5, m.ventilador);
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 1, m.calentador);

  // El tramo que cruza el cambio de minuto se reparte: encendido de 110 a 130 s.
  for (uint64_t ms = 60250; ms < 180000; ms += 250) {
    bool muestra = minuto.observar(ms, observacion(ms >= 110000 && ms < 130000), m);
    if (ms == 120000) {
      TEST_ASSERT_TRUE(muestra);
      TEST_ASSERT_EQUAL_UINT32(120, m.uptime_s);
      TEST_ASSERT_DOUBLE_WITHIN(1e-9, 10.0 / 60.0, m.atomizador_a);
    } else {
      TEST_ASSERT_FALSE(muestra);
    }
  }
  TEST_ASSERT_TRUE(minuto.observar(180000, observacion(), m));
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 10.0 / 60.0, m.atomizador_a);
}

void test_media_de_las_lecturas_validas_y_nulo_si_no_hubo_ninguna() {
  MinutoHistorial minuto;
  MuestraHistorial m;
  // Medio minuto a 20 °C y 80 %, medio a 22 °C y 90 %; el SCD40, caído todo el minuto.
  for (uint64_t ms = 0; ms < 60000; ms += 250) {
    ObservacionHistorial o = observacion();
    o.temperatura_c = ms < 30000 ? 20.0 : 22.0;
    o.humedad_pct = ms < 30000 ? 80.0 : 90.0;
    o.scd40_ok = false;
    o.co2_ppm = 5000;  // no se usa
    minuto.observar(ms, o, m);
  }
  // Minuto siguiente: el SHT45 falla salvo en una lectura; el SCD40 vuelve.
  for (uint64_t ms = 60000; ms < 120000; ms += 250) {
    ObservacionHistorial o = observacion();
    o.sht45_ok = ms == 90000;
    o.temperatura_c = ms == 90000 ? 23.5 : 99.0;
    o.humedad_pct = ms == 90000 ? 70.0 : 1.0;
    o.co2_ppm = ms < 90000 ? 700 : 901;
    bool muestra = minuto.observar(ms, o, m);
    if (ms == 60000) {
      TEST_ASSERT_TRUE(muestra);
      TEST_ASSERT_DOUBLE_WITHIN(1e-9, 21.0, m.temperatura_c);
      TEST_ASSERT_DOUBLE_WITHIN(1e-9, 85.0, m.humedad_pct);
      TEST_ASSERT_FALSE(m.hay_co2);
    }
  }
  ObservacionHistorial sin;
  TEST_ASSERT_TRUE(minuto.observar(120000, sin, m));
  TEST_ASSERT_TRUE(m.hay_temperatura && m.hay_humedad && m.hay_co2);
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 23.5, m.temperatura_c);
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 70.0, m.humedad_pct);
  TEST_ASSERT_EQUAL(801, m.co2_ppm);  // 800,5 redondeado

  // Y un minuto sin ningún sensor: todo nulo.
  for (uint64_t ms = 120250; ms < 180000; ms += 250) minuto.observar(ms, sin, m);
  TEST_ASSERT_TRUE(minuto.observar(180000, sin, m));
  TEST_ASSERT_FALSE(m.hay_temperatura);
  TEST_ASSERT_FALSE(m.hay_humedad);
  TEST_ASSERT_FALSE(m.hay_co2);
}

void test_si_el_lazo_se_para_varios_minutos_esos_no_tienen_muestra() {
  MinutoHistorial minuto;
  MuestraHistorial m;
  for (uint64_t ms = 0; ms < 30000; ms += 250) minuto.observar(ms, observacion(true), m);
  // Parado desde el segundo 30 hasta el 290 (p. ej. una subida de firmware cortada).
  TEST_ASSERT_TRUE(minuto.observar(290000, observacion(), m));
  TEST_ASSERT_EQUAL_UINT32(60, m.uptime_s);
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 1, m.atomizador_a);
  // La siguiente es la del minuto en que volvió, no una por cada minuto perdido.
  TEST_ASSERT_FALSE(minuto.observar(299750, observacion(), m));
  TEST_ASSERT_TRUE(minuto.observar(300000, observacion(), m));
  TEST_ASSERT_EQUAL_UINT32(300, m.uptime_s);
  // De ese minuto solo se vio el final: el atomizador seguía como en la última observación.
  TEST_ASSERT_DOUBLE_WITHIN(1e-9, 50.0 / 60.0, m.atomizador_a);
}

void test_el_reloj_no_se_desborda_a_los_49_dias() {
  MinutoHistorial minuto;
  MuestraHistorial m;
  uint64_t base_ms = 50ULL * 24 * 3600 * 1000;  // más de 2^32 ms
  TEST_ASSERT_FALSE(minuto.observar(base_ms, observacion(), m));
  TEST_ASSERT_FALSE(minuto.observar(base_ms + 59750, observacion(), m));
  TEST_ASSERT_TRUE(minuto.observar(base_ms + 60000, observacion(), m));
  TEST_ASSERT_EQUAL_UINT32(50UL * 24 * 3600 + 60, m.uptime_s);
}

void test_alimentado_minuto_a_minuto_llena_el_historial() {
  MinutoHistorial minuto;
  MuestraHistorial m;
  // 1 500 minutos con un ciclo por segundo.
  for (uint64_t s = 0; s <= 1500 * 60; s++) {
    if (minuto.observar(s * 1000, observacion(), m)) historial.anadir(m);
  }
  TEST_ASSERT_EQUAL(1440, historial.tamano());
  TEST_ASSERT_EQUAL_UINT32(61 * 60, historial.muestra(0).uptime_s);
  TEST_ASSERT_EQUAL_UINT32(1500 * 60, historial.muestra(1439).uptime_s);
}

// Las salidas añadidas: una columna más cada una, detrás de las cuatro de siempre, con su
// fracción del minuto; sin añadidas el cuerpo es el de siempre.
void test_columnas_de_las_salidas_anadidas() {
  static Historial historial;
  historial = Historial();
  MinutoHistorial minuto;
  ObservacionHistorial o;
  o.extras[0] = true;
  MuestraHistorial cerrada;
  TEST_ASSERT_FALSE(minuto.observar(0, o, cerrada));
  o.extras[0] = false;
  o.extras[1] = true;
  TEST_ASSERT_FALSE(minuto.observar(30000, o, cerrada));
  TEST_ASSERT_TRUE(minuto.observar(60000, o, cerrada));
  TEST_ASSERT_EQUAL_DOUBLE(0.5, cerrada.extras[0]);
  TEST_ASSERT_EQUAL_DOUBLE(0.5, cerrada.extras[1]);
  TEST_ASSERT_EQUAL_DOUBLE(0, cerrada.extras[2]);
  historial.anadir(cerrada);
  TEST_ASSERT_EQUAL_DOUBLE(0.5, historial.muestra(0).extras[1]);
  TEST_ASSERT_EQUAL_STRING(
      "{\"uptime_s\":61,\"periodo_s\":60,\"campos\":[\"uptime_s\",\"temperatura_c\",\"humedad_pct\","
      "\"co2_ppm\",\"atomizador_a\",\"atomizador_b\",\"ventilador\",\"calentador\",\"atomizador_c\","
      "\"ventilador_2\"],\"muestras\":[[60,null,null,null,0,0,0,0,0.5,0.5]],\"siguiente_s\":null}",
      serializar_historial(historial, 61, 0, 240, {"atomizador_c", "ventilador_2"}).c_str());
  TEST_ASSERT_NULL(strstr(serializar_historial(historial, 61, 0, 240).c_str(), "0.5"));
}

// El segundo sensor de clima: su media del minuto, nula si no dio lecturas, y sus dos columnas al
// final solo si la caja lo lleva.
void test_columnas_del_segundo_sensor_de_clima() {
  static Historial historial;
  historial = Historial();
  MinutoHistorial minuto;
  MuestraHistorial cerrada;
  for (uint64_t ms = 0; ms < 60000; ms += 250) {
    ObservacionHistorial o = observacion();
    o.clima_2_ok = ms >= 30000;  // medio minuto caído: cuentan solo las válidas
    o.temperatura_2_c = ms < 45000 ? 18.0 : 19.0;
    o.humedad_2_pct = ms < 45000 ? 60.0 : 61.0;
    TEST_ASSERT_FALSE(minuto.observar(ms, o, cerrada));
  }
  // Y un minuto entero sin él.
  for (uint64_t ms = 60000; ms < 120000; ms += 250) {
    ObservacionHistorial o = observacion();
    o.temperatura_2_c = 99;
    o.humedad_2_pct = 99;
    if (minuto.observar(ms, o, cerrada)) historial.anadir(cerrada);
  }
  TEST_ASSERT_TRUE(minuto.observar(120000, observacion(), cerrada));
  historial.anadir(cerrada);
  TEST_ASSERT_EQUAL(2, historial.tamano());
  TEST_ASSERT_TRUE(historial.muestra(0).hay_clima_2);
  TEST_ASSERT_EQUAL_DOUBLE(18.5, historial.muestra(0).temperatura_2_c);
  TEST_ASSERT_EQUAL_DOUBLE(60.5, historial.muestra(0).humedad_2_pct);
  TEST_ASSERT_FALSE(historial.muestra(1).hay_clima_2);
  // Lo del principal no cambia por tener o no al segundo.
  TEST_ASSERT_EQUAL_DOUBLE(21.0, historial.muestra(0).temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(90.0, historial.muestra(1).humedad_pct);

  TEST_ASSERT_EQUAL_STRING(
      "{\"uptime_s\":121,\"periodo_s\":60,\"campos\":[\"uptime_s\",\"temperatura_c\",\"humedad_pct\","
      "\"co2_ppm\",\"atomizador_a\",\"atomizador_b\",\"ventilador\",\"calentador\",\"luz\","
      "\"clima_2_temperatura_c\",\"clima_2_humedad_pct\"],\"muestras\":["
      "[60,21,90,800,0,0,0,0,0,18.5,60.5],[120,21,90,800,0,0,0,0,0,null,null]],"
      "\"siguiente_s\":null}",
      serializar_historial(historial, 121, 0, 240, {"luz"}, true).c_str());
  // Una caja sin él da la respuesta de siempre, aunque el búfer guarde el hueco.
  TEST_ASSERT_EQUAL_STRING(
      "{\"uptime_s\":121,\"periodo_s\":60,\"campos\":[\"uptime_s\",\"temperatura_c\",\"humedad_pct\","
      "\"co2_ppm\",\"atomizador_a\",\"atomizador_b\",\"ventilador\",\"calentador\"],\"muestras\":["
      "[60,21,90,800,0,0,0,0],[120,21,90,800,0,0,0,0]],\"siguiente_s\":null}",
      serializar_historial(historial, 121, 0, 240).c_str());
}

// Con las seis añadidas y todo al máximo, la respuesta sigue cabiendo en lo previsto.
void test_la_fila_mas_larga_con_todas_las_salidas_cabe() {
  static Historial historial;
  historial = Historial();
  for (uint32_t i = 0; i < LIMITE_HISTORIAL + 1; i++) {
    MuestraHistorial m;
    m.uptime_s = 4000000000u + i;
    m.hay_temperatura = true;
    m.temperatura_c = -12.34;
    m.hay_humedad = true;
    m.humedad_pct = 99.99;
    m.hay_co2 = true;
    m.co2_ppm = 40000;
    m.atomizador_a = m.atomizador_b = m.ventilador = m.calentador = 0.55;
    for (double& f : m.extras) f = 0.55;
    m.hay_clima_2 = true;
    m.temperatura_2_c = -12.34;
    m.humedad_2_pct = 100.0;
    historial.anadir(m);
  }
  std::vector<std::string> ids;
  for (int i = 0; i < MAX_EXTRAS; i++) ids.push_back("abcdefghijklmno" + std::to_string(i));
  std::string texto = serializar_historial(historial, 4294967295u, 0, LIMITE_HISTORIAL, ids, true);
  TEST_ASSERT_TRUE(texto.size() <= RESPUESTA_HISTORIAL_MAXIMA);
  TEST_ASSERT_NOT_NULL(strstr(texto.c_str(), ",0.55,-12.3,100]"));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_vacio);
  RUN_TEST(test_se_llena_en_orden);
  RUN_TEST(test_tras_1500_muestras_quedan_las_ultimas_1440);
  RUN_TEST(test_da_varias_vueltas);
  RUN_TEST(test_una_muestra_que_no_es_posterior_se_ignora);
  RUN_TEST(test_guarda_con_la_resolucion_del_bufer);
  RUN_TEST(test_lo_que_no_se_midio_es_nulo);
  RUN_TEST(test_valores_fuera_de_lo_que_cabe_se_recortan);
  RUN_TEST(test_json_con_los_decimales_justos);
  RUN_TEST(test_desde_s_y_limite_paginan_sin_repetir_ni_saltar);
  RUN_TEST(test_paginar_mientras_el_bufer_sigue_girando);
  RUN_TEST(test_desde_s_entre_dos_muestras_y_mas_alla_de_la_ultima);
  RUN_TEST(test_el_limite_nunca_pasa_de_240_y_la_respuesta_cabe);
  RUN_TEST(test_el_minuto_se_cierra_al_empezar_el_siguiente);
  RUN_TEST(test_fraccion_del_minuto_que_estuvo_encendido_cada_actuador);
  RUN_TEST(test_media_de_las_lecturas_validas_y_nulo_si_no_hubo_ninguna);
  RUN_TEST(test_si_el_lazo_se_para_varios_minutos_esos_no_tienen_muestra);
  RUN_TEST(test_el_reloj_no_se_desborda_a_los_49_dias);
  RUN_TEST(test_alimentado_minuto_a_minuto_llena_el_historial);
  RUN_TEST(test_columnas_de_las_salidas_anadidas);
  RUN_TEST(test_columnas_del_segundo_sensor_de_clima);
  RUN_TEST(test_la_fila_mas_larga_con_todas_las_salidas_cabe);
  return UNITY_END();
}
