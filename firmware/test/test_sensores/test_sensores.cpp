// Tramas del SHT45 y del SCD40, seguimiento de fallos, saturación y nombre.
#include <unity.h>

#include <string>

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

void test_correccion_del_sht45_se_suma_a_la_lectura() {
  LecturaSht45 medida;
  medida.temperatura_c = 21.4;
  medida.humedad_pct = 88.3;
  // Sin corrección sale lo medido, tal cual.
  LecturaSht45 igual = corregir_sht45(medida, CorreccionSht45());
  TEST_ASSERT_EQUAL_DOUBLE(21.4, igual.temperatura_c);
  TEST_ASSERT_EQUAL_DOUBLE(88.3, igual.humedad_pct);
  CorreccionSht45 correccion;
  correccion.humedad_pct = 2.5;
  correccion.temperatura_c = -0.3;
  LecturaSht45 corregida = corregir_sht45(medida, correccion);
  TEST_ASSERT_EQUAL_DOUBLE(90.8, corregida.humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(21.1, corregida.temperatura_c);
  // La medida no se toca.
  TEST_ASSERT_EQUAL_DOUBLE(88.3, medida.humedad_pct);
}

void test_correccion_del_sht45_recorta_la_humedad_y_no_toca_el_limite() {
  CorreccionSht45 sube;
  sube.humedad_pct = 10.0;
  LecturaSht45 medida;
  medida.humedad_pct = 96.0;
  medida.temperatura_c = 20.0;
  LecturaSht45 corregida = corregir_sht45(medida, sube);
  TEST_ASSERT_EQUAL_DOUBLE(100.0, corregida.humedad_pct);
  // Llegar a 100 por la corrección no es condensación: el aviso es del sensor.
  TEST_ASSERT_FALSE(corregida.al_limite);

  CorreccionSht45 baja;
  baja.humedad_pct = -10.0;
  medida.humedad_pct = 4.0;
  TEST_ASSERT_EQUAL_DOUBLE(0.0, corregir_sht45(medida, baja).humedad_pct);
  // Y un sensor al 100 % sigue al límite aunque la corrección lo baje: la saturación se
  // decide con lo medido.
  medida.humedad_pct = 100.0;
  medida.al_limite = true;
  corregida = corregir_sht45(medida, baja);
  TEST_ASSERT_EQUAL_DOUBLE(90.0, corregida.humedad_pct);
  TEST_ASSERT_TRUE(corregida.al_limite);
}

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

void test_serie_del_sht45() {
  uint8_t trama[6];
  poner_palabra(trama, 0x0F3A);
  poner_palabra(trama + 3, 0x9C21);
  std::string serie = "antes";
  TEST_ASSERT_TRUE(interpretar_serie_sht45(trama, serie));
  TEST_ASSERT_EQUAL_STRING("0F3A9C21", serie.c_str());
  // Con un CRC que no cuadra no se toca lo que había.
  trama[5] ^= 0x01;
  serie = "antes";
  TEST_ASSERT_FALSE(interpretar_serie_sht45(trama, serie));
  TEST_ASSERT_EQUAL_STRING("antes", serie.c_str());
}

void test_serie_del_scd40() {
  // El ejemplo de la hoja de datos del SCD4x (get_serial_number): las palabras 0xf896,
  // 0x9f07 y 0x3bbe con sus CRC, que dan la serie 0xf8969f073bbe.
  const uint8_t ejemplo[9] = {0xF8, 0x96, 0x31, 0x9F, 0x07, 0xC2, 0x3B, 0xBE, 0x89};
  std::string serie;
  TEST_ASSERT_TRUE(interpretar_serie_scd40(ejemplo, serie));
  TEST_ASSERT_EQUAL_STRING("F8969F073BBE", serie.c_str());

  uint8_t trama[9];
  poner_palabra(trama, 0x0001);
  poner_palabra(trama + 3, 0xABCD);
  poner_palabra(trama + 6, 0x00FF);
  TEST_ASSERT_TRUE(interpretar_serie_scd40(trama, serie));
  TEST_ASSERT_EQUAL_STRING("0001ABCD00FF", serie.c_str());
  trama[2] ^= 0x80;
  TEST_ASSERT_FALSE(interpretar_serie_scd40(trama, serie));
  TEST_ASSERT_EQUAL_STRING("0001ABCD00FF", serie.c_str());
}

void test_seguimiento_cuenta_todos_los_fallos_desde_el_arranque() {
  SeguimientoSensor s(0);
  TEST_ASSERT_EQUAL_UINT32(0, s.fallos_totales());
  s.fallo(1, CodigoFallo::Crc);
  s.fallo(2, CodigoFallo::Ninguno);  // no es un fallo
  TEST_ASSERT_EQUAL_UINT32(1, s.fallos_totales());
  // Una lectura válida borra la racha, no la cuenta total.
  s.lectura_valida(3);
  TEST_ASSERT_EQUAL_UINT8(0, s.fallos_seguidos());
  TEST_ASSERT_EQUAL_UINT32(1, s.fallos_totales());
  // La cuenta total no se queda en 255 como la de fallos seguidos.
  for (int i = 0; i < 300; i++) s.fallo(10, CodigoFallo::SinRespuesta);
  TEST_ASSERT_EQUAL_UINT8(255, s.fallos_seguidos());
  TEST_ASSERT_EQUAL_UINT32(301, s.fallos_totales());
  // Recalibrar descarta la lectura, pero los fallos ya contados siguen contados.
  s.invalidar(20);
  TEST_ASSERT_EQUAL_UINT8(0, s.fallos_seguidos());
  TEST_ASSERT_EQUAL_UINT32(301, s.fallos_totales());
  // Y contar no cambia cuándo se da el sensor por caído.
  TEST_ASSERT_FALSE(s.ok(20));
  s.lectura_valida(21);
  TEST_ASSERT_TRUE(s.ok(21));
}

void test_seguimiento_desglosa_los_fallos_por_codigo_y_suman_el_total() {
  SeguimientoSensor s(0);
  TEST_ASSERT_EQUAL_UINT32(0, s.fallos_de(CodigoFallo::SinRespuesta));
  s.fallo(1, CodigoFallo::SinRespuesta);
  s.fallo(2, CodigoFallo::SinRespuesta);
  s.fallo(3, CodigoFallo::Crc);
  s.lectura_valida(4);  // una lectura válida no borra el desglose
  s.fallo(5, CodigoFallo::FueraDeRango);
  s.fallo(6, CodigoFallo::Saturado);
  s.fallo(7, CodigoFallo::Crc);
  s.fallo(8, CodigoFallo::Crc);
  s.fallo(9, CodigoFallo::Ninguno);  // no es un fallo: no cuenta en ningún sitio
  TEST_ASSERT_EQUAL_UINT32(2, s.fallos_de(CodigoFallo::SinRespuesta));
  TEST_ASSERT_EQUAL_UINT32(3, s.fallos_de(CodigoFallo::Crc));
  TEST_ASSERT_EQUAL_UINT32(1, s.fallos_de(CodigoFallo::FueraDeRango));
  TEST_ASSERT_EQUAL_UINT32(1, s.fallos_de(CodigoFallo::Saturado));
  TEST_ASSERT_EQUAL_UINT32(0, s.fallos_de(CodigoFallo::Ninguno));
  // El total sigue ahí y es la suma de los cuatro.
  TEST_ASSERT_EQUAL_UINT32(7, s.fallos_totales());
  TEST_ASSERT_EQUAL_UINT32(s.fallos_totales(),
                           s.fallos_de(CodigoFallo::SinRespuesta) + s.fallos_de(CodigoFallo::Crc) +
                               s.fallos_de(CodigoFallo::FueraDeRango) +
                               s.fallos_de(CodigoFallo::Saturado));
  // Recalibrar descarta la lectura, pero no el desglose.
  s.invalidar(20);
  TEST_ASSERT_EQUAL_UINT32(3, s.fallos_de(CodigoFallo::Crc));
  TEST_ASSERT_EQUAL_UINT32(2, s.fallos_de(CodigoFallo::SinRespuesta));
  TEST_ASSERT_EQUAL_UINT32(7, s.fallos_totales());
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

// Los ejemplos de escritura de la hoja de datos del SCD4x (v1.7): tablas 15, 20 y 19.
void test_scd40_trama_de_altitud_del_ejemplo() {
  uint8_t trama[TRAMA_ESCRITURA_SCD40];
  trama_altitud_scd40(1950, trama);
  const uint8_t esperada[] = {0x24, 0x27, 0x07, 0x9E, 0x09};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(esperada, trama, sizeof(esperada));
}

void test_scd40_trama_de_altitud_se_recorta_al_rango_del_sensor() {
  uint8_t trama[TRAMA_ESCRITURA_SCD40];
  uint8_t limite[TRAMA_ESCRITURA_SCD40];
  trama_altitud_scd40(-5, trama);
  trama_altitud_scd40(0, limite);
  TEST_ASSERT_EQUAL_HEX8_ARRAY(limite, trama, sizeof(trama));
  TEST_ASSERT_EQUAL_HEX8(0x00, trama[2]);
  TEST_ASSERT_EQUAL_HEX8(0x00, trama[3]);
  TEST_ASSERT_EQUAL_HEX8(0x81, trama[4]);  // CRC de 0x0000 (tabla 21)
  trama_altitud_scd40(70000, trama);
  trama_altitud_scd40(3000, limite);
  TEST_ASSERT_EQUAL_HEX8_ARRAY(limite, trama, sizeof(trama));
  TEST_ASSERT_EQUAL_HEX8(0x0B, trama[2]);  // 3000 = 0x0BB8
  TEST_ASSERT_EQUAL_HEX8(0xB8, trama[3]);
}

void test_scd40_trama_de_autocalibracion() {
  uint8_t trama[TRAMA_ESCRITURA_SCD40];
  trama_autocalibracion_scd40(true, trama);
  const uint8_t activa[] = {0x24, 0x16, 0x00, 0x01, 0xB0};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(activa, trama, sizeof(activa));
  trama_autocalibracion_scd40(false, trama);
  const uint8_t apagada[] = {0x24, 0x16, 0x00, 0x00, 0x81};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(apagada, trama, sizeof(apagada));
}

void test_scd40_trama_de_recalibracion_del_ejemplo() {
  uint8_t trama[TRAMA_ESCRITURA_SCD40];
  trama_recalibracion_scd40(480, trama);
  const uint8_t esperada[] = {0x36, 0x2F, 0x01, 0xE0, 0xB4};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(esperada, trama, sizeof(esperada));
}

void test_scd40_escritura_generica_lleva_el_crc_de_la_palabra() {
  uint8_t trama[TRAMA_ESCRITURA_SCD40];
  codificar_escritura_scd40(0x1234, 0xBEEF, trama);
  const uint8_t esperada[] = {0x12, 0x34, 0xBE, 0xEF, 0x92};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(esperada, trama, sizeof(esperada));
}

void test_scd40_codigos_y_tiempos_de_la_hoja_de_datos() {
  TEST_ASSERT_EQUAL_HEX16(0x21B1, scd40::EMPEZAR);
  TEST_ASSERT_EQUAL_HEX16(0xEC05, scd40::LEER);
  TEST_ASSERT_EQUAL_HEX16(0x3F86, scd40::PARAR);
  TEST_ASSERT_EQUAL_HEX16(0x2427, scd40::ALTITUD);
  TEST_ASSERT_EQUAL_HEX16(0x362F, scd40::RECALIBRAR);
  TEST_ASSERT_EQUAL_HEX16(0x2416, scd40::AUTOCALIBRACION);
  TEST_ASSERT_EQUAL_HEX16(0xE4B8, scd40::DATO_LISTO);
  TEST_ASSERT_EQUAL_UINT32(500, scd40::ESPERA_PARADA_MS);
  TEST_ASSERT_EQUAL_UINT32(400, scd40::ESPERA_RECALIBRACION_MS);
  TEST_ASSERT_EQUAL_UINT32(180, scd40::ESTABLE_TRAS_S);
}

void test_scd40_recalibracion_aceptada() {
  // Ejemplo de la tabla 19: referencia de 480 ppm con el sensor dando 530 -> -50 ppm.
  const uint8_t ejemplo[] = {0x7F, 0xCE, 0x7B};
  int correccion = 999;
  TEST_ASSERT_TRUE(interpretar_recalibracion_scd40(ejemplo, correccion) ==
                   RespuestaRecalibracion::Aceptada);
  TEST_ASSERT_EQUAL(-50, correccion);

  uint8_t trama[3];
  poner_palabra(trama, 0x8000);
  TEST_ASSERT_TRUE(interpretar_recalibracion_scd40(trama, correccion) ==
                   RespuestaRecalibracion::Aceptada);
  TEST_ASSERT_EQUAL(0, correccion);
  poner_palabra(trama, 0x8000 + 37);
  TEST_ASSERT_TRUE(interpretar_recalibracion_scd40(trama, correccion) ==
                   RespuestaRecalibracion::Aceptada);
  TEST_ASSERT_EQUAL(37, correccion);
}

void test_scd40_recalibracion_rechazada_o_corrupta_no_toca_la_correccion() {
  uint8_t trama[3];
  int correccion = 123;
  poner_palabra(trama, 0xFFFF);
  TEST_ASSERT_TRUE(interpretar_recalibracion_scd40(trama, correccion) ==
                   RespuestaRecalibracion::Rechazada);
  TEST_ASSERT_EQUAL(123, correccion);

  poner_palabra(trama, 0x7FCE);
  trama[2] ^= 0x01;
  TEST_ASSERT_TRUE(interpretar_recalibracion_scd40(trama, correccion) ==
                   RespuestaRecalibracion::Crc);
  TEST_ASSERT_EQUAL(123, correccion);
}

void test_configuracion_scd40_pendiente_hasta_que_el_sensor_la_acepta() {
  ConfiguracionScd40 config;
  // Recién arrancado no se sabe qué tiene el sensor: hay que configurarlo aunque los
  // ajustes sean los de fábrica (el sensor trae la autocalibración activa).
  TEST_ASSERT_TRUE(config.pendiente());
  TEST_ASSERT_FALSE(config.aplicada());
  config.desear({620, false});
  TEST_ASSERT_TRUE(config.pendiente());
  config.aceptada(config.deseada());
  TEST_ASSERT_FALSE(config.pendiente());
  TEST_ASSERT_TRUE(config.aplicada());
  // Volver a pedir lo mismo en cada vuelta no reconfigura.
  config.desear({620, false});
  TEST_ASSERT_FALSE(config.pendiente());
}

void test_configuracion_scd40_un_cambio_de_ajustes_pide_reconfigurar() {
  ConfiguracionScd40 config;
  config.desear({620, false});
  config.aceptada(config.deseada());

  config.desear({621, false});  // cambia la altitud
  TEST_ASSERT_TRUE(config.pendiente());
  config.aceptada(config.deseada());
  TEST_ASSERT_FALSE(config.pendiente());

  config.desear({621, true});  // cambia la autocalibración
  TEST_ASSERT_TRUE(config.pendiente());
  // Volver al valor anterior antes de aplicarlo deja de pedirlo.
  config.desear({621, false});
  TEST_ASSERT_FALSE(config.pendiente());
}

void test_configuracion_scd40_lo_aceptado_puede_no_ser_ya_lo_deseado() {
  ConfiguracionScd40 config;
  config.desear({100, false});
  ConfigScd40 enviada = config.deseada();
  config.desear({200, false});  // los ajustes cambian mientras se configura
  config.aceptada(enviada);
  TEST_ASSERT_TRUE(config.pendiente());
}

void test_configuracion_scd40_se_olvida_al_rearrancar_la_medida() {
  ConfiguracionScd40 config;
  config.desear({620, true});
  config.aceptada(config.deseada());
  config.olvidar();
  TEST_ASSERT_TRUE(config.pendiente());
  TEST_ASSERT_FALSE(config.aplicada());
  TEST_ASSERT_EQUAL(620, config.deseada().altitud_m);
}

void test_estabilidad_scd40_tres_minutos_midiendo_sin_fallos() {
  EstabilidadScd40 estable;
  TEST_ASSERT_FALSE(estable.midiendo());
  TEST_ASSERT_FALSE(estable.preparado(10000));
  TEST_ASSERT_EQUAL_UINT32(0, estable.estable_s(10000));

  estable.arranca(100);
  TEST_ASSERT_TRUE(estable.midiendo());
  TEST_ASSERT_FALSE(estable.preparado(100));
  TEST_ASSERT_FALSE(estable.preparado(279));
  TEST_ASSERT_TRUE(estable.preparado(280));
  TEST_ASSERT_EQUAL_UINT32(180, estable.estable_s(280));
}

void test_estabilidad_scd40_un_fallo_o_una_parada_vuelven_a_empezar() {
  EstabilidadScd40 estable;
  estable.arranca(0);
  estable.fallo(170);
  TEST_ASSERT_FALSE(estable.preparado(180));
  TEST_ASSERT_FALSE(estable.preparado(349));
  TEST_ASSERT_TRUE(estable.preparado(350));

  estable.parada();
  TEST_ASSERT_FALSE(estable.preparado(1000));
  estable.arranca(1000);
  TEST_ASSERT_FALSE(estable.preparado(1179));
  TEST_ASSERT_TRUE(estable.preparado(1180));
}

void test_seguimiento_invalidar_deja_el_sensor_como_recien_arrancado() {
  SeguimientoSensor s(0);
  s.lectura_valida(1000);
  TEST_ASSERT_TRUE(s.ok(1001));
  s.invalidar(1001);
  uint32_t edad = 0;
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  // Ni vale ni falla: no hay lectura, pero tampoco es un fallo del sensor...
  TEST_ASSERT_FALSE(s.ok(1001));
  TEST_ASSERT_FALSE(s.edad_s(1001, edad));
  TEST_ASSERT_FALSE(s.fallo_activo(1001 + EDAD_MAXIMA_S, codigo, desde));
  // ...salvo que pase el plazo sin que vuelva a dar una.
  TEST_ASSERT_TRUE(s.fallo_activo(1002 + EDAD_MAXIMA_S, codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  s.lectura_valida(1007);
  TEST_ASSERT_TRUE(s.ok(1008));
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
  RUN_TEST(test_correccion_del_sht45_se_suma_a_la_lectura);
  RUN_TEST(test_correccion_del_sht45_recorta_la_humedad_y_no_toca_el_limite);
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
  RUN_TEST(test_scd40_trama_de_altitud_del_ejemplo);
  RUN_TEST(test_scd40_trama_de_altitud_se_recorta_al_rango_del_sensor);
  RUN_TEST(test_scd40_trama_de_autocalibracion);
  RUN_TEST(test_scd40_trama_de_recalibracion_del_ejemplo);
  RUN_TEST(test_scd40_escritura_generica_lleva_el_crc_de_la_palabra);
  RUN_TEST(test_scd40_codigos_y_tiempos_de_la_hoja_de_datos);
  RUN_TEST(test_scd40_recalibracion_aceptada);
  RUN_TEST(test_scd40_recalibracion_rechazada_o_corrupta_no_toca_la_correccion);
  RUN_TEST(test_configuracion_scd40_pendiente_hasta_que_el_sensor_la_acepta);
  RUN_TEST(test_configuracion_scd40_un_cambio_de_ajustes_pide_reconfigurar);
  RUN_TEST(test_configuracion_scd40_lo_aceptado_puede_no_ser_ya_lo_deseado);
  RUN_TEST(test_configuracion_scd40_se_olvida_al_rearrancar_la_medida);
  RUN_TEST(test_estabilidad_scd40_tres_minutos_midiendo_sin_fallos);
  RUN_TEST(test_estabilidad_scd40_un_fallo_o_una_parada_vuelven_a_empezar);
  RUN_TEST(test_seguimiento_invalidar_deja_el_sensor_como_recien_arrancado);
  RUN_TEST(test_nombre_valido);
  RUN_TEST(test_serie_del_sht45);
  RUN_TEST(test_serie_del_scd40);
  RUN_TEST(test_seguimiento_cuenta_todos_los_fallos_desde_el_arranque);
  RUN_TEST(test_seguimiento_desglosa_los_fallos_por_codigo_y_suman_el_total);
  RUN_TEST(test_nombre_normalizado_y_de_fabrica);
  RUN_TEST(test_escapar_html);
  return UNITY_END();
}
