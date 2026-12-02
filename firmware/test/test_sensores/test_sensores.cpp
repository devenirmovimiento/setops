// Tramas del SHT45 y del SCD40, seguimiento de fallos, saturación y nombre.
#include <unity.h>

#include "nombre.h"
#include "sensores.h"

using namespace setops;

void setUp() {}
void tearDown() {}

namespace {

// Escribe una palabra de 16 bits con su CRC en tres bytes.
void poner_palabra(uint8_t* destino, uint16_t valor) {
  destino[0] = static_cast<uint8_t>(valor >> 8);
  destino[1] = static_cast<uint8_t>(valor & 0xFF);
  destino[2] = crc8_sensirion(destino, 2);
}

}  // namespace

void test_crc_del_ejemplo_de_la_hoja_de_datos() {
  // Sensirion: CRC de 0xBEEF = 0x92.
  const uint8_t datos[] = {0xBE, 0xEF};
  TEST_ASSERT_EQUAL_HEX8(0x92, crc8_sensirion(datos, 2));
}

void test_sht45_lectura_normal() {
  uint8_t trama[6];
  // T = -45 + 175 * 24860 / 65535 = 21.38 -> 21.4; HR = -6 + 125 * 50963 / 65535 = 91.2
  poner_palabra(trama, 24860);
  poner_palabra(trama + 3, 50963);
  LecturaSht45 lectura;
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL_DOUBLE(21.4, lectura.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(91.2, lectura.humedad_pct);
  TEST_ASSERT_FALSE(lectura.al_limite);
}

void test_sht45_crc_incorrecto() {
  uint8_t trama[6];
  poner_palabra(trama, 24860);
  poner_palabra(trama + 3, 50963);
  trama[5] ^= 0x01;
  LecturaSht45 lectura;
  lectura.temperatura_c = 7;
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::Crc);
  TEST_ASSERT_EQUAL_DOUBLE(7, lectura.temperatura_c);
}

void test_sht45_todo_ceros_no_pasa_por_lectura() {
  // Un bus a masa da ceros: el CRC de 0x0000 es 0x81, así que no cuela.
  const uint8_t trama[6] = {0, 0, 0, 0, 0, 0};
  LecturaSht45 lectura;
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::Crc);
}

void test_sht45_fuera_de_rango() {
  uint8_t trama[6];
  poner_palabra(trama, 0);  // -45 °C, por debajo del rango del sensor
  poner_palabra(trama + 3, 30000);
  LecturaSht45 lectura;
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::FueraDeRango);
  poner_palabra(trama, 24860);
  poner_palabra(trama + 3, 65535);  // 119 %
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::FueraDeRango);
}

void test_sht45_recorta_la_humedad_y_avisa_del_limite() {
  uint8_t trama[6];
  poner_palabra(trama, 24860);
  poner_palabra(trama + 3, 56000);  // -6 + 125 * 56000 / 65535 = 100.8 %
  LecturaSht45 lectura;
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL_DOUBLE(100.0, lectura.humedad_pct);
  TEST_ASSERT_TRUE(lectura.al_limite);

  poner_palabra(trama + 3, 2000);  // -6 + 3.8 = -2.2 % -> 0
  TEST_ASSERT_TRUE(interpretar_sht45(trama, lectura) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL_DOUBLE(0.0, lectura.humedad_pct);
  TEST_ASSERT_FALSE(lectura.al_limite);
}

void test_scd40_lectura_normal() {
  uint8_t trama[9];
  // Ejemplo de la hoja de datos: 500 ppm, 0x6667 -> 25.0 °C, 0x5EB9 -> 37.0 %.
  poner_palabra(trama, 500);
  poner_palabra(trama + 3, 0x6667);
  poner_palabra(trama + 6, 0x5EB9);
  LecturaScd40 lectura;
  TEST_ASSERT_TRUE(interpretar_scd40(trama, lectura) == CodigoFallo::Ninguno);
  TEST_ASSERT_EQUAL(500, lectura.co2_ppm);
  TEST_ASSERT_EQUAL_DOUBLE(25.0, lectura.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(37.0, lectura.humedad_pct);
}

void test_scd40_crc_y_rango() {
  uint8_t trama[9];
  poner_palabra(trama, 500);
  poner_palabra(trama + 3, 0x6667);
  poner_palabra(trama + 6, 0x5EB9);
  trama[2] ^= 0xFF;
  LecturaScd40 lectura;
  TEST_ASSERT_TRUE(interpretar_scd40(trama, lectura) == CodigoFallo::Crc);

  poner_palabra(trama, 0);
  TEST_ASSERT_TRUE(interpretar_scd40(trama, lectura) == CodigoFallo::FueraDeRango);
  poner_palabra(trama, 40001);
  TEST_ASSERT_TRUE(interpretar_scd40(trama, lectura) == CodigoFallo::FueraDeRango);
}

void test_scd40_dato_listo() {
  uint8_t trama[3];
  bool listo = true;
  poner_palabra(trama, 0x8000);  // bits bajos a cero: no hay dato
  TEST_ASSERT_TRUE(interpretar_dato_listo_scd40(trama, listo));
  TEST_ASSERT_FALSE(listo);
  poner_palabra(trama, 0x8006);
  TEST_ASSERT_TRUE(interpretar_dato_listo_scd40(trama, listo));
  TEST_ASSERT_TRUE(listo);
  trama[2] ^= 0x10;
  TEST_ASSERT_FALSE(interpretar_dato_listo_scd40(trama, listo));
}

void test_seguimiento_recien_arrancado() {
  SeguimientoSensor s(0);
  uint32_t edad = 99;
  CodigoFallo codigo;
  uint32_t desde;
  TEST_ASSERT_FALSE(s.ok(3));
  TEST_ASSERT_FALSE(s.edad_s(3, edad));
  // Margen de arranque: sin lectura aún, pero todavía no es un fallo.
  TEST_ASSERT_FALSE(s.fallo_activo(30, codigo, desde));
  // Pasado el margen sin una sola lectura, sí.
  TEST_ASSERT_TRUE(s.fallo_activo(31, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  TEST_ASSERT_EQUAL_UINT32(30, desde);
}

void test_seguimiento_lectura_y_edad() {
  SeguimientoSensor s(0);
  s.lectura_valida(10);
  uint32_t edad = 0;
  CodigoFallo codigo;
  uint32_t desde;
  TEST_ASSERT_TRUE(s.ok(12));
  TEST_ASSERT_TRUE(s.edad_s(12, edad));
  TEST_ASSERT_EQUAL_UINT32(2, edad);
  TEST_ASSERT_FALSE(s.fallo_activo(12, codigo, desde));
  TEST_ASSERT_TRUE(s.ok(40));
  // Más de 30 s sin lectura nueva: deja de estar bien aunque nadie avise.
  TEST_ASSERT_FALSE(s.ok(41));
  TEST_ASSERT_TRUE(s.fallo_activo(41, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  TEST_ASSERT_EQUAL_UINT32(40, desde);
}

// Da el sensor por caído con FALLOS_SEGUIDOS_PARA_CAIDO fallos en el mismo segundo.
void tumbar(SeguimientoSensor& s, uint32_t ahora_s, CodigoFallo codigo) {
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) s.fallo(ahora_s, codigo);
}

void test_seguimiento_fallo_y_recuperacion() {
  SeguimientoSensor s(0);
  s.lectura_valida(100);
  tumbar(s, 102, CodigoFallo::Crc);
  CodigoFallo codigo;
  uint32_t desde;
  uint32_t edad;
  // Caído aunque la última lectura válida sea reciente.
  TEST_ASSERT_FALSE(s.ok(102));
  TEST_ASSERT_TRUE(s.fallo_activo(102, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::Crc);
  TEST_ASSERT_EQUAL_UINT32(102, desde);
  // El código puede cambiar; el inicio de la racha, no.
  s.fallo(104, CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(s.fallo_activo(176, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  TEST_ASSERT_EQUAL_UINT32(102, desde);
  TEST_ASSERT_TRUE(s.edad_s(176, edad));
  TEST_ASSERT_EQUAL_UINT32(76, edad);

  s.lectura_valida(180);
  TEST_ASSERT_TRUE(s.ok(180));
  TEST_ASSERT_FALSE(s.fallo_activo(180, codigo, desde));
}

void test_seguimiento_tolera_fallos_sueltos() {
  TEST_ASSERT_EQUAL_UINT8(3, FALLOS_SEGUIDOS_PARA_CAIDO);
  SeguimientoSensor s(0);
  s.lectura_valida(100);
  CodigoFallo codigo;
  uint32_t desde;
  // Uno y dos fallos sueltos no cambian ok(): vale la última lectura.
  s.fallo(102, CodigoFallo::Crc);
  TEST_ASSERT_TRUE(s.ok(102));
  TEST_ASSERT_FALSE(s.fallo_activo(102, codigo, desde));
  s.fallo(104, CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(s.ok(104));
  TEST_ASSERT_FALSE(s.fallo_activo(104, codigo, desde));
  TEST_ASSERT_EQUAL_UINT8(2, s.fallos_seguidos());
  // El tercero seguido, sí. La racha empezó con el primero.
  s.fallo(106, CodigoFallo::SinRespuesta);
  TEST_ASSERT_FALSE(s.ok(106));
  TEST_ASSERT_TRUE(s.fallo_activo(106, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  TEST_ASSERT_EQUAL_UINT32(102, desde);
}

void test_seguimiento_una_lectura_valida_pone_la_cuenta_a_cero() {
  SeguimientoSensor s(0);
  s.lectura_valida(100);
  s.fallo(102, CodigoFallo::Crc);
  s.fallo(104, CodigoFallo::Crc);
  s.lectura_valida(106);
  TEST_ASSERT_EQUAL_UINT8(0, s.fallos_seguidos());
  // Otros dos sueltos tras la lectura válida: siguen sin tumbarlo.
  s.fallo(108, CodigoFallo::Crc);
  s.fallo(110, CodigoFallo::Crc);
  TEST_ASSERT_TRUE(s.ok(110));
  CodigoFallo codigo;
  uint32_t desde;
  TEST_ASSERT_FALSE(s.fallo_activo(110, codigo, desde));
  s.fallo(112, CodigoFallo::Crc);
  TEST_ASSERT_FALSE(s.ok(112));
  TEST_ASSERT_TRUE(s.fallo_activo(112, codigo, desde));
  TEST_ASSERT_EQUAL_UINT32(108, desde);
}

void test_seguimiento_sin_lectura_valida_en_30_s_no_vale_aunque_no_haya_tres_fallos() {
  SeguimientoSensor s(0);
  s.lectura_valida(100);
  s.fallo(110, CodigoFallo::Crc);
  CodigoFallo codigo;
  uint32_t desde;
  TEST_ASSERT_TRUE(s.ok(100 + EDAD_MAXIMA_S));
  // Un solo fallo y luego silencio: pasados 30 s desde la última válida, deja de valer.
  TEST_ASSERT_FALSE(s.ok(100 + EDAD_MAXIMA_S + 1));
  TEST_ASSERT_TRUE(s.fallo_activo(100 + EDAD_MAXIMA_S + 1, codigo, desde));
  // Se informa con el código del fallo suelto y desde cuándo empezó.
  TEST_ASSERT_TRUE(codigo == CodigoFallo::Crc);
  TEST_ASSERT_EQUAL_UINT32(110, desde);
}

void test_seguimiento_la_saturacion_es_inmediata() {
  SeguimientoSensor s(0);
  s.lectura_valida(100);
  s.fallo(102, CodigoFallo::Saturado);
  CodigoFallo codigo;
  uint32_t desde;
  TEST_ASSERT_FALSE(s.ok(102));
  TEST_ASSERT_TRUE(s.fallo_activo(102, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::Saturado);
  // Un fallo suelto de otro tipo tras la saturación no la levanta.
  s.fallo(104, CodigoFallo::Crc);
  TEST_ASSERT_FALSE(s.ok(104));
  s.lectura_valida(106);
  TEST_ASSERT_TRUE(s.ok(106));
}

void test_detector_de_saturacion() {
  DetectorSaturacion d;
  TEST_ASSERT_FALSE(d.actualizar(false, 0));
  TEST_ASSERT_FALSE(d.actualizar(true, 10));
  TEST_ASSERT_FALSE(d.actualizar(true, 69));
  TEST_ASSERT_TRUE(d.actualizar(true, 70));
  TEST_ASSERT_TRUE(d.actualizar(true, 200));
  // Una lectura por debajo del 100 % lo da por recuperado y la cuenta empieza de cero.
  TEST_ASSERT_FALSE(d.actualizar(false, 202));
  TEST_ASSERT_FALSE(d.actualizar(true, 204));
  TEST_ASSERT_TRUE(d.actualizar(true, 264));
}

void test_nombre_valido() {
  TEST_ASSERT_TRUE(nombre_valido("caja1"));
  TEST_ASSERT_TRUE(nombre_valido("a"));
  TEST_ASSERT_TRUE(nombre_valido("caja-de-arriba"));
  TEST_ASSERT_TRUE(nombre_valido("123456789012345678901234"));
  TEST_ASSERT_FALSE(nombre_valido(""));
  TEST_ASSERT_FALSE(nombre_valido("1234567890123456789012345"));
  TEST_ASSERT_FALSE(nombre_valido("-caja"));
  TEST_ASSERT_FALSE(nombre_valido("caja-"));
  TEST_ASSERT_FALSE(nombre_valido("Caja1"));
  TEST_ASSERT_FALSE(nombre_valido("caja 1"));
  TEST_ASSERT_FALSE(nombre_valido("caja_1"));
  TEST_ASSERT_FALSE(nombre_valido("caj\xC3\xB3n"));
}

void test_nombre_normalizado_y_de_fabrica() {
  TEST_ASSERT_EQUAL_STRING("caja1", normalizar_nombre("  Caja1 \n").c_str());
  const uint8_t mac[6] = {0x24, 0x6F, 0x28, 0xA1, 0xB2, 0xC3};
  TEST_ASSERT_EQUAL_STRING("b2c3", nombre_por_defecto(mac).c_str());
  TEST_ASSERT_TRUE(nombre_valido(nombre_por_defecto(mac)));
  TEST_ASSERT_EQUAL_STRING("24:6F:28:A1:B2:C3", formatear_mac(mac).c_str());
}

void test_escapar_html() {
  TEST_ASSERT_EQUAL_STRING("a&lt;b&gt; &amp; &quot;c&quot; &#39;d&#39;",
                           escapar_html("a<b> & \"c\" 'd'").c_str());
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_crc_del_ejemplo_de_la_hoja_de_datos);
  RUN_TEST(test_sht45_lectura_normal);
  RUN_TEST(test_sht45_crc_incorrecto);
  RUN_TEST(test_sht45_todo_ceros_no_pasa_por_lectura);
  RUN_TEST(test_sht45_fuera_de_rango);
  RUN_TEST(test_sht45_recorta_la_humedad_y_avisa_del_limite);
  RUN_TEST(test_scd40_lectura_normal);
  RUN_TEST(test_scd40_crc_y_rango);
  RUN_TEST(test_scd40_dato_listo);
  RUN_TEST(test_seguimiento_recien_arrancado);
  RUN_TEST(test_seguimiento_lectura_y_edad);
  RUN_TEST(test_seguimiento_fallo_y_recuperacion);
  RUN_TEST(test_seguimiento_tolera_fallos_sueltos);
  RUN_TEST(test_seguimiento_una_lectura_valida_pone_la_cuenta_a_cero);
  RUN_TEST(test_seguimiento_sin_lectura_valida_en_30_s_no_vale_aunque_no_haya_tres_fallos);
  RUN_TEST(test_seguimiento_la_saturacion_es_inmediata);
  RUN_TEST(test_detector_de_saturacion);
  RUN_TEST(test_nombre_valido);
  RUN_TEST(test_nombre_normalizado_y_de_fabrica);
  RUN_TEST(test_escapar_html);
  return UNITY_END();
}
