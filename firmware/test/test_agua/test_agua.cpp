// Sondas de pH y de conductividad del agua: el protocolo EZO, la detección, el ritmo sin bloquear, la
// compensación por temperatura, los fallos y la calibración.
#include <unity.h>

#include <cstring>
#include <map>
#include <string>
#include <vector>

#include "agua.h"
#include "ezo.h"

using namespace setops;

namespace {

// Una placa EZO en el bus: contesta lo que dicte `respuestas` a cada orden, pasado su tiempo.
class PlacaEzo : public BusI2c {
 public:
  uint8_t direccion = ezo::DIRECCION_PH;
  bool conectada = true;
  uint8_t ocupada = 0;  // cuántas lecturas contesta «sigo ocupada»
  std::map<std::string, std::string> respuestas = {
      {"I", "?I,pH,2.14"}, {"R", "6.021"}, {"Cal,?", "?CAL,2"}};
  std::vector<std::string> rechaza;
  std::vector<std::string> ordenes;
  int esperas = 0;

  bool escribir(uint8_t a, const uint8_t* datos, size_t cuantos) override {
    if (!conectada || a != direccion) return false;
    ordenes.emplace_back(reinterpret_cast<const char*>(datos), cuantos);
    return true;
  }
  bool leer(uint8_t a, uint8_t* destino, size_t cuantos) override {
    if (!conectada || a != direccion) return false;
    std::memset(destino, 0, cuantos);
    if (ordenes.empty()) {
      destino[0] = 255;
      return true;
    }
    if (ocupada > 0) {
      ocupada--;
      destino[0] = 254;
      return true;
    }
    const std::string& orden = ordenes.back();
    for (const std::string& mala : rechaza) {
      if (orden == mala) {
        destino[0] = 2;
        return true;
      }
    }
    destino[0] = 1;
    auto it = respuestas.find(orden);
    if (it != respuestas.end()) std::memcpy(destino + 1, it->second.data(), it->second.size());
    return true;
  }
  void esperar(uint32_t) override { esperas++; }
};

const ProtocoloEzo protocolo;
PlacaEzo placa;
bool hay_temperatura;
double temperatura_c;
uint32_t reloj_ms;

void vueltas(SondaAgua& sonda, uint32_t segundos) {
  for (uint32_t fin = reloj_ms + segundos * 1000; reloj_ms < fin; reloj_ms += 10) {
    sonda.atender(placa, true, hay_temperatura, temperatura_c, reloj_ms, reloj_ms / 1000);
  }
}
uint32_t ahora_s() { return reloj_ms / 1000; }

PeticionCalibracionAgua pedir(MagnitudAgua sonda, PuntoAgua punto, double valor = 0) {
  PeticionCalibracionAgua p;
  p.sonda = sonda;
  p.punto = punto;
  p.valor = valor;
  return p;
}

bool leer(const char* json, PeticionCalibracionAgua& p, std::vector<DetalleError>& errores) {
  JsonDocument d;
  deserializeJson(d, json);
  errores.clear();
  return leer_calibracion_agua(d.as<JsonObjectConst>(), p, errores);
}

}  // namespace

void setUp() {
  placa = PlacaEzo();
  hay_temperatura = false;
  temperatura_c = 0;
  reloj_ms = 60000;
}
void tearDown() {}

void test_respuestas_del_protocolo() {
  double v = -1;
  TEST_ASSERT_TRUE(protocolo.valor(MagnitudAgua::Ph, "6.021", v));
  TEST_ASSERT_EQUAL_DOUBLE(6.02, v);
  // La de EC puede traer detrás sólidos, salinidad y densidad.
  TEST_ASSERT_TRUE(protocolo.valor(MagnitudAgua::Ec, "1413.26,763,0.70,1.000", v));
  TEST_ASSERT_EQUAL_DOUBLE(1413.3, v);
  for (const char* mala : {"", "nan", "14.5", "-1", "6.0x", "hola"}) {
    TEST_ASSERT_FALSE_MESSAGE(protocolo.valor(MagnitudAgua::Ph, mala, v), mala);
  }
  int puntos = -1;
  TEST_ASSERT_TRUE(protocolo.puntos("?Cal,3", puntos));
  TEST_ASSERT_EQUAL(3, puntos);
  TEST_ASSERT_FALSE(protocolo.puntos("?CAL,", puntos));
  TEST_ASSERT_TRUE(protocolo.es(MagnitudAgua::Ph, "?I,PH,1.0"));
  TEST_ASSERT_FALSE(protocolo.es(MagnitudAgua::Ph, "?I,EC,2.1"));
  TEST_ASSERT_TRUE(protocolo.es(MagnitudAgua::Ec, "?i,EC,2.1"));
}

void test_sin_placa_no_hay_sonda_ni_fallo() {
  placa.conectada = false;
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  vueltas(sonda, 300);
  TEST_ASSERT_FALSE(sonda.instalada());
  TEST_ASSERT_EQUAL(0, sonda.seguimiento().fallos_totales());
  // Conectada en marcha, aparece sola.
  placa.conectada = true;
  vueltas(sonda, 65);
  TEST_ASSERT_TRUE(sonda.instalada());
}

void test_otro_aparato_en_esa_direccion_no_es_la_sonda() {
  placa.respuestas["I"] = "?I,EC,2.1";
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  vueltas(sonda, 130);
  TEST_ASSERT_FALSE(sonda.instalada());
  for (const std::string& orden : placa.ordenes) TEST_ASSERT_EQUAL_STRING("I", orden.c_str());
}

void test_mide_cada_30_s_sin_esperar_dentro() {
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  vueltas(sonda, 5);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(ahora_s()));
  TEST_ASSERT_EQUAL_DOUBLE(6.02, sonda.valor());
  int puntos = 0;
  TEST_ASSERT_TRUE(sonda.puntos(puntos));
  TEST_ASSERT_EQUAL(2, puntos);
  // Sin sonda en el agua se le manda la de referencia, y no se dice que esté compensada.
  TEST_ASSERT_EQUAL_STRING("T,25.00", placa.ordenes[1].c_str());
  double c = 0;
  TEST_ASSERT_FALSE(sonda.compensacion_c(c));
  placa.ordenes.clear();
  vueltas(sonda, 300);
  int medidas = 0;
  for (const std::string& orden : placa.ordenes) medidas += orden == "R";
  TEST_ASSERT_TRUE(medidas >= 9 && medidas <= 10);
  TEST_ASSERT_EQUAL(0, placa.esperas);
  // Entre dos medidas sigue bien: se mide cada 30 s y la lectura vale 120.
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(ahora_s()));
  TEST_ASSERT_EQUAL(0, sonda.seguimiento().fallos_totales());
}

void test_compensa_con_la_temperatura_del_agua() {
  hay_temperatura = true;
  temperatura_c = 18.4375;
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  vueltas(sonda, 5);
  TEST_ASSERT_EQUAL_STRING("T,18.44", placa.ordenes[1].c_str());
  TEST_ASSERT_EQUAL_STRING("R", placa.ordenes[2].c_str());
  double c = 0;
  TEST_ASSERT_TRUE(sonda.compensacion_c(c));
  TEST_ASSERT_EQUAL_DOUBLE(18.44, c);
  // La sonda de temperatura falla: vuelve a la de referencia, no se queda con la última.
  hay_temperatura = false;
  placa.ordenes.clear();
  vueltas(sonda, 40);
  TEST_ASSERT_EQUAL_STRING("T,25.00", placa.ordenes[0].c_str());
  TEST_ASSERT_FALSE(sonda.compensacion_c(c));
  // Y una temperatura que no puede ser la del agua no se usa.
  hay_temperatura = true;
  temperatura_c = 85;
  vueltas(sonda, 40);
  TEST_ASSERT_FALSE(sonda.compensacion_c(c));
}

void test_una_placa_ocupada_se_espera_y_una_que_calla_cae() {
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  vueltas(sonda, 5);
  placa.ocupada = 3;
  vueltas(sonda, 40);
  TEST_ASSERT_EQUAL(0, sonda.seguimiento().fallos_totales());

  placa.conectada = false;
  vueltas(sonda, 65);
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(ahora_s()));
  CodigoFallo codigo = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  TEST_ASSERT_TRUE(sonda.seguimiento().fallo_activo(ahora_s(), codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::SinRespuesta);
  TEST_ASSERT_TRUE(sonda.instalada());
  placa.conectada = true;
  vueltas(sonda, 15);
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(ahora_s()));

  placa.respuestas["R"] = "nan";
  vueltas(sonda, 65);
  TEST_ASSERT_TRUE(sonda.seguimiento().fallo_activo(ahora_s(), codigo, desde));
  TEST_ASSERT_TRUE(codigo == CodigoFallo::FueraDeRango);
}

void test_con_el_bus_mal_no_se_toca() {
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  vueltas(sonda, 5);
  placa.ordenes.clear();
  TEST_ASSERT_TRUE(sonda.calibrar(pedir(MagnitudAgua::Ph, PuntoAgua::Medio, 7), ahora_s()));
  for (int i = 0; i < 20000; i++, reloj_ms += 10) {
    sonda.atender(placa, false, false, 0, reloj_ms, ahora_s());
  }
  TEST_ASSERT_EQUAL(0, placa.ordenes.size());
  TEST_ASSERT_FALSE(sonda.seguimiento().ok(ahora_s()));
  // La calibración pedida no se queda en cola para más tarde.
  TEST_ASSERT_FALSE(sonda.calibrando());
  TEST_ASSERT_TRUE(sonda.ultimo_resultado() == ResultadoCalibracionAgua::SinRespuesta);
}

void test_calibrar_el_ph() {
  hay_temperatura = true;
  temperatura_c = 18;
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  // Sin sonda o sin una lectura buena no se calibra.
  TEST_ASSERT_FALSE(sonda.calibrar(pedir(MagnitudAgua::Ph, PuntoAgua::Medio, 7), ahora_s()));
  vueltas(sonda, 5);
  placa.ordenes.clear();
  placa.respuestas["Cal,?"] = "?CAL,1";
  TEST_ASSERT_TRUE(sonda.calibrar(pedir(MagnitudAgua::Ph, PuntoAgua::Medio, 6.86), ahora_s()));
  TEST_ASSERT_FALSE(sonda.calibrar(pedir(MagnitudAgua::Ph, PuntoAgua::Bajo, 4), ahora_s()));
  TEST_ASSERT_TRUE(sonda.calibrando());
  vueltas(sonda, 5);
  TEST_ASSERT_FALSE(sonda.calibrando());
  TEST_ASSERT_TRUE(sonda.ultimo_resultado() == ResultadoCalibracionAgua::Hecha);
  // A 25 °C, que es donde vale el número de la botella; y se mide otra vez sin esperar 30 s.
  TEST_ASSERT_EQUAL_STRING("T,25.00", placa.ordenes[0].c_str());
  TEST_ASSERT_EQUAL_STRING("Cal,mid,6.86", placa.ordenes[1].c_str());
  TEST_ASSERT_EQUAL_STRING("T,18.00", placa.ordenes[2].c_str());
  TEST_ASSERT_EQUAL_STRING("R", placa.ordenes[3].c_str());
  int puntos = 0;
  TEST_ASSERT_TRUE(sonda.puntos(puntos));
  TEST_ASSERT_EQUAL(1, puntos);
}

void test_calibrar_la_ec_en_una_placa_antigua_y_un_rechazo() {
  placa.direccion = ezo::DIRECCION_EC;
  placa.respuestas["I"] = "?I,EC,1.0";
  placa.respuestas["R"] = "1500,810,0.75,1.000";
  placa.rechaza = {"Cal,1413.00"};
  SondaAgua sonda(MagnitudAgua::Ec, protocolo);
  vueltas(sonda, 5);
  TEST_ASSERT_EQUAL_DOUBLE(1500, sonda.valor());
  TEST_ASSERT_TRUE(sonda.calibrar(pedir(MagnitudAgua::Ec, PuntoAgua::Patron, 1413), ahora_s()));
  vueltas(sonda, 6);
  TEST_ASSERT_TRUE(sonda.ultimo_resultado() == ResultadoCalibracionAgua::Hecha);
  placa.rechaza = {"Cal,1413.00", "Cal,one,1413.00"};
  TEST_ASSERT_TRUE(sonda.calibrar(pedir(MagnitudAgua::Ec, PuntoAgua::Patron, 1413), ahora_s()));
  vueltas(sonda, 6);
  TEST_ASSERT_TRUE(sonda.ultimo_resultado() == ResultadoCalibracionAgua::Rechazada);
  TEST_ASSERT_TRUE(sonda.ultimo_punto() == PuntoAgua::Patron);
  // Un rechazo no es un fallo de la sonda.
  TEST_ASSERT_EQUAL(0, sonda.seguimiento().fallos_totales());
  // En seco no lleva valor.
  placa.ordenes.clear();
  TEST_ASSERT_TRUE(sonda.calibrar(pedir(MagnitudAgua::Ec, PuntoAgua::Seco), ahora_s()));
  vueltas(sonda, 6);
  TEST_ASSERT_EQUAL_STRING("Cal,dry", placa.ordenes[1].c_str());
}

void test_aguanta_el_desbordamiento_de_millis() {
  SondaAgua sonda(MagnitudAgua::Ph, protocolo);
  uint32_t s = 4294960;
  for (uint32_t i = 0; i < 6000; i++) {
    const uint32_t ms = 4294960000u + i * 10;
    sonda.atender(placa, true, false, 0, ms, s + i / 100);
  }
  TEST_ASSERT_TRUE(sonda.seguimiento().ok(s + 60));
  TEST_ASSERT_EQUAL(0, sonda.seguimiento().fallos_totales());
}

void test_el_cuerpo_de_una_calibracion() {
  PeticionCalibracionAgua p;
  std::vector<DetalleError> e;
  TEST_ASSERT_TRUE(leer("{\"sonda\":\"ph\",\"punto\":\"medio\"}", p, e));
  TEST_ASSERT_EQUAL_DOUBLE(7, p.valor);
  TEST_ASSERT_TRUE(leer("{\"sonda\":\"ph\",\"punto\":\"alto\",\"valor\":9.18}", p, e));
  TEST_ASSERT_DOUBLE_WITHIN(1e-5, 9.18, p.valor);
  TEST_ASSERT_TRUE(leer("{\"sonda\":\"ec\",\"punto\":\"seco\"}", p, e));
  TEST_ASSERT_TRUE(p.sonda == MagnitudAgua::Ec && p.punto == PuntoAgua::Seco);
  for (const char* malo : {
           "{}",
           "{\"sonda\":\"cloro\",\"punto\":\"medio\"}",
           "{\"sonda\":\"ph\"}",
           "{\"sonda\":\"ph\",\"punto\":\"seco\"}",
           "{\"sonda\":\"ec\",\"punto\":\"medio\"}",
           "{\"sonda\":\"ph\",\"punto\":\"medio\",\"valor\":4}",
           "{\"sonda\":\"ph\",\"punto\":\"bajo\",\"valor\":\"4\"}",
           "{\"sonda\":\"ph\",\"punto\":\"bajo\",\"valor\":null}",
           "{\"sonda\":\"ec\",\"punto\":\"patron\"}",
           "{\"sonda\":\"ec\",\"punto\":\"patron\",\"valor\":10}",
           "{\"sonda\":\"ec\",\"punto\":\"seco\",\"valor\":1}",
           "{\"sonda\":\"ph\",\"punto\":\"medio\",\"dosis\":1}",
       }) {
    TEST_ASSERT_FALSE_MESSAGE(leer(malo, p, e), malo);
    TEST_ASSERT_TRUE(!e.empty());
  }
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_respuestas_del_protocolo);
  RUN_TEST(test_sin_placa_no_hay_sonda_ni_fallo);
  RUN_TEST(test_otro_aparato_en_esa_direccion_no_es_la_sonda);
  RUN_TEST(test_mide_cada_30_s_sin_esperar_dentro);
  RUN_TEST(test_compensa_con_la_temperatura_del_agua);
  RUN_TEST(test_una_placa_ocupada_se_espera_y_una_que_calla_cae);
  RUN_TEST(test_con_el_bus_mal_no_se_toca);
  RUN_TEST(test_calibrar_el_ph);
  RUN_TEST(test_calibrar_la_ec_en_una_placa_antigua_y_un_rechazo);
  RUN_TEST(test_aguanta_el_desbordamiento_de_millis);
  RUN_TEST(test_el_cuerpo_de_una_calibracion);
  return UNITY_END();
}
