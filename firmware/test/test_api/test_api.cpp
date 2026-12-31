// La API contra el contrato de docs/api.md: cuerpos exactos, códigos y cabeceras.
#include <unity.h>

#include <cstring>
#include <string>

#include "api.h"
#include "nombre.h"

using namespace setops;

namespace {

Consignas consignas;
Instantanea foto;
ModosManuales manual_api;
LucesAMano luces_api;
bool guardado_ok;
int guardados;
Consignas ultimas_guardadas;
Ajustes ajustes;
bool ajustes_guardados_ok;
int ajustes_guardados;
Ajustes ultimos_ajustes_guardados;
Entorno entorno;
ResultadoCalibracionCo2 resultado_calibracion;
int calibraciones;
int ultima_referencia_ppm;
PausaMantenimiento pausa;
uint32_t reloj;
PruebaSalidas prueba;
uint64_t reloj_ms;
bool fuera_de_servicio;
bool servicio_guardado_ok;
int servicios_guardados;
bool ultimo_servicio_guardado;
Historial historial;  // estático, como en el firmware
RegistroArranques registro;
bool nombre_guardado_ok;
int nombres_guardados;
std::string ultimo_nombre_guardado;
bool nombre_anunciado_ok;
int nombres_anunciados;
std::string ultimo_nombre_anunciado;
FichaPlaca ficha;
int fichas_pedidas;
Composicion composicion;
bool composicion_guardada_ok;
int composiciones_guardadas;
uint8_t ultima_polaridad_guardada;
bool clave_guardada_ok;
int claves_guardadas;
CalibracionesSuelo calibraciones_suelo;
bool suelo_guardado_ok;
int suelos_guardados;
bool agua_preparada;
std::vector<PeticionCalibracionAgua> calibraciones_agua;
std::string ultima_clave_guardada;

Instantanea foto_base() {
  Instantanea f;
  f.nombre = "caja1";
  f.mac = "24:6F:28:A1:B2:C3";
  f.version = "0.1.0";
  f.uptime_s = 86412;
  f.wifi_conectada = true;
  f.wifi_rssi_dbm = -61;
  f.sht45 = SeguimientoSensor(0);
  f.scd40 = SeguimientoSensor(0);
  f.sht45.lectura_valida(86410);
  f.lectura_sht45.temperatura_c = 21.4;
  f.lectura_sht45.humedad_pct = 91.2;
  f.scd40.lectura_valida(86409);
  f.lectura_scd40.co2_ppm = 734;
  f.lectura_scd40.temperatura_c = 21.9;
  f.lectura_scd40.humedad_pct = 88.5;
  f.scd40_configurado = true;
  f.atomizador_a = actuador_sin_control(true);
  f.atomizador_b = actuador_sin_control(true);
  f.ventilador = actuador_sin_control(true);
  f.calentador = actuador_sin_control(true);
  f.diagnostico.motivo_reinicio = motivo_reinicio::ENCENDIDO;
  f.diagnostico.memoria_libre_bytes = 182340;
  f.diagnostico.memoria_minima_bytes = 151208;
  f.diagnostico.hay_ciclo = true;
  f.diagnostico.ciclo_maximo_ms = 262;
  f.diagnostico.arranques = 7;
  return f;
}

Respuesta pedir(const char* metodo, const char* ruta) {
  Peticion p;
  p.metodo = metodo;
  p.ruta = ruta;
  return atender(p, entorno);
}

Respuesta put(const std::string& cuerpo, const char* tipo = "application/json",
              const char* ruta = "/api/consignas") {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = ruta;
  if (tipo != nullptr) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = tipo;
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  return atender(p, entorno);
}

void espera_error(const Respuesta& r, int http, const char* codigo) {
  TEST_ASSERT_EQUAL(http, r.codigo);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING(codigo, d["error"]["codigo"].as<const char*>());
  TEST_ASSERT_TRUE(d["error"]["mensaje"].is<const char*>());
  TEST_ASSERT_TRUE(d["error"]["detalles"].is<JsonArrayConst>());
}

// GET /api/historial con esa cadena de consulta, ya troceada como la entrega el servidor.
Respuesta pedir_historial(std::vector<Parametro> consulta = {}) {
  Peticion p;
  p.metodo = "GET";
  p.ruta = "/api/historial";
  p.consulta = std::move(consulta);
  return atender(p, entorno);
}

// Una muestra por minuto, de los minutos 1 a `cuantas`.
void llenar_historial(uint32_t cuantas) {
  for (uint32_t minuto = 1; minuto <= cuantas; minuto++) {
    MuestraHistorial m;
    m.uptime_s = minuto * 60;
    m.hay_temperatura = true;
    m.temperatura_c = 21.5;
    m.hay_humedad = true;
    m.humedad_pct = 91.2;
    m.hay_co2 = minuto != 2;
    m.co2_ppm = 800;
    m.atomizador_a = 0.25;
    m.ventilador = 1;
    historial.anadir(m);
  }
}

const char* const FABRICA =
    "{\"humedad\":{\"objetivo_pct\":90,\"banda_pct\":5,\"maxima_pct\":null,\"vpd_objetivo_kpa\":null,\"modo\":\"humedad\",\"regular\":true},"
    "\"co2\":{\"maximo_ppm\":800,\"minimo_ppm\":null,\"regular\":true},"
    "\"temperatura\":{\"objetivo_c\":21,\"banda_c\":1.5,\"maxima_c\":null,\"regular\":true},"
    "\"renovacion\":{\"periodo_s\":900,\"duracion_s\":60,\"regular\":true},"
    "\"tiempos_maximos\":{\"atomizadores_s\":120,\"ventilador_s\":900,"
    "\"calentador_s\":600,\"pausa_s\":300}}";

const char* const ACTUADORES_SIN_CONTROL =
    "\"actuadores\":{"
    "\"atomizador_a\":{\"instalado\":true,\"encendido\":false,\"motivo\":\"sin_control\","
    "\"encendido_s\":0,\"bloqueo_restante_s\":0},"
    "\"atomizador_b\":{\"instalado\":true,\"encendido\":false,\"motivo\":\"sin_control\","
    "\"encendido_s\":0,\"bloqueo_restante_s\":0},"
    "\"ventilador\":{\"instalado\":true,\"encendido\":false,\"potencia_pct\":0,"
    "\"motivo\":\"sin_control\",\"encendido_s\":0,\"bloqueo_restante_s\":0},"
    "\"calentador\":{\"instalado\":true,\"encendido\":false,\"motivo\":\"sin_control\","
    "\"encendido_s\":0,\"bloqueo_restante_s\":0}},";

}  // namespace

void setUp() {
  consignas = consignas_de_fabrica();
  foto = foto_base();
  guardado_ok = true;
  guardados = 0;
  entorno = Entorno();
  entorno.identidad = {"caja1", "24:6F:28:A1:B2:C3", "0.1.0", "esp32-devkit-38"};
  entorno.consignas = &consignas;
  entorno.guardar = [](const Consignas& c) {
    guardados++;
    ultimas_guardadas = c;
    return guardado_ok;
  };
  entorno.instantanea = []() { return foto; };
  ficha = FichaPlaca();
  ficha.ahora_s = 1000;
  ficha.chip.modelo = "ESP32-D0WD-V3";
  ficha.escaneo.empezar(990);
  ficha.escaneo.responde(DIRECCION_I2C_SHT45);
  ficha.escaneo.terminar(true);
  ficha.ventilador.pin = 27;
  ficha.reservados = {{0, uso_pin::BOTON_BOOT}};
  fichas_pedidas = 0;
  entorno.placa = []() {
    fichas_pedidas++;
    return ficha;
  };
  ajustes = ajustes_de_fabrica();
  ajustes_guardados_ok = true;
  ajustes_guardados = 0;
  entorno.ajustes = &ajustes;
  entorno.guardar_ajustes = [](const Ajustes& a) {
    ajustes_guardados++;
    ultimos_ajustes_guardados = a;
    return ajustes_guardados_ok;
  };
  resultado_calibracion = {EstadoCalibracionCo2::Hecha, -50};
  calibraciones = 0;
  ultima_referencia_ppm = 0;
  entorno.calibrar_co2 = [](int referencia_ppm) {
    calibraciones++;
    ultima_referencia_ppm = referencia_ppm;
    return resultado_calibracion;
  };
  pausa = PausaMantenimiento();
  reloj = 1000;
  entorno.pausa = &pausa;
  entorno.reloj_s = []() { return reloj; };
  prueba = PruebaSalidas();
  reloj_ms = 1000000;
  entorno.prueba = &prueba;
  entorno.reloj_ms = []() { return reloj_ms; };
  entorno.clave_actualizacion = "clave-de-la-caja";
  manual_api = ModosManuales();
  entorno.manual = &manual_api;
  luces_api = LucesAMano();
  entorno.luces_a_mano = &luces_api;
  clave_guardada_ok = true;
  claves_guardadas = 0;
  ultima_clave_guardada = "sin-llamar";
  entorno.guardar_clave = [](const std::string& nueva) {
    claves_guardadas++;
    if (clave_guardada_ok) ultima_clave_guardada = nueva;
    return clave_guardada_ok;
  };
  calibraciones_agua.clear();
  agua_preparada = true;
  entorno.calibrar_agua = [](const PeticionCalibracionAgua& peticion) {
    if (agua_preparada) calibraciones_agua.push_back(peticion);
    return agua_preparada;
  };
  calibraciones_suelo = CalibracionesSuelo();
  suelo_guardado_ok = true;
  suelos_guardados = 0;
  entorno.calibraciones_suelo = &calibraciones_suelo;
  entorno.guardar_calibraciones_suelo = [](const CalibracionesSuelo&) {
    suelos_guardados++;
    return suelo_guardado_ok;
  };
  composicion = Composicion();
  composicion_guardada_ok = true;
  composiciones_guardadas = 0;
  ultima_polaridad_guardada = 0xFF;
  entorno.composicion = &composicion;
  entorno.guardar_composicion = [](const Composicion&, uint8_t activas_bajo) {
    composiciones_guardadas++;
    ultima_polaridad_guardada = activas_bajo;
    return composicion_guardada_ok;
  };
  entorno.salidas_composicion = [](const Composicion& c, SalidaComposicion* lista) {
    for (int i = 0; i < c.cuantas; i++) lista[i] = {false};
  };
  entorno.columnas_extra.clear();
  entorno.composicion_invalida = false;
  fuera_de_servicio = false;
  servicio_guardado_ok = true;
  servicios_guardados = 0;
  ultimo_servicio_guardado = false;
  entorno.fuera_de_servicio = &fuera_de_servicio;
  entorno.guardar_fuera_de_servicio = [](bool fuera) {
    servicios_guardados++;
    ultimo_servicio_guardado = fuera;
    return servicio_guardado_ok;
  };
  historial = Historial();
  entorno.historial = &historial;
  registro = RegistroArranques();
  entorno.registro = &registro;
  nombre_guardado_ok = true;
  nombres_guardados = 0;
  ultimo_nombre_guardado.clear();
  nombre_anunciado_ok = true;
  nombres_anunciados = 0;
  ultimo_nombre_anunciado.clear();
  entorno.guardar_nombre = [](const std::string& nombre) {
    nombres_guardados++;
    ultimo_nombre_guardado = nombre;
    return nombre_guardado_ok;
  };
  entorno.anunciar_nombre = [](const std::string& nombre) {
    nombres_anunciados++;
    ultimo_nombre_anunciado = nombre;
    return nombre_anunciado_ok;
  };
}

void tearDown() {}

void test_info() {
  entorno.ota.habilitado = true;
  entorno.ota.particion = "app1";
  entorno.ota.confirmado = false;
  Respuesta r = pedir("GET", "/api/info");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"nombre\":\"caja1\",\"mac\":\"24:6F:28:A1:B2:C3\",\"version\":\"0.1.0\",\"api\":1,"
      "\"hardware\":\"esp32-devkit-38\",\"auth\":\"ninguna\",\"capacidades\":[\"consignas\",\"ota\",\"diagnostico\",\"ajustes\",\"calibracion_co2\",\"pausa\",\"prueba\",\"fuera_de_servicio\",\"rafagas_caja\",\"historial\",\"nombre\",\"registro\",\"deposito\",\"sustrato\",\"ventilador_pwm\",\"polaridad\",\"prueba_fuera_de_servicio\",\"placa\",\"correccion_sht45\",\"composicion\",\"composicion_pines\",\"salidas_extra\",\"hora\",\"luz\",\"recirculacion\",\"rellenado\",\"manual\",\"nvs\",\"autoajuste_rafaga\",\"diagnostico_red\",\"ciclo\",\"correccion_sustrato\",\"cambiar_clave\",\"piezas_ausentes\",\"lazos_apagables\",\"maximos_clima\",\"luz_regulable\",\"potencia_propia\",\"bh1750\",\"suelo\",\"riego\",\"modelos_sensor\",\"secado\",\"frio\",\"co2\",\"ph_ec\",\"luz_apagada\",\"luz_por_canal\",\"recuperacion_red\",\"luces_a_mano\",\"humedad_vpd\",\"clima_2\",\"aire_exterior\",\"desacuerdo_clima\",\"recirculacion_continua\",\"tramos\"],"
      "\"sensores\":{\"sht45\":{\"modelo\":\"sht45\"},\"scd40\":{\"modelo\":null}},"
      "\"ota\":{\"habilitado\":true,"
      "\"particion\":\"app1\",\"confirmado\":false}}",
      r.cuerpo.c_str());
}

void test_info_dice_el_modelo_de_cada_sensor() {
  foto.modelo_clima = ModeloClima::Bme280;
  foto.variante_scd4x = VarianteScd4x::Scd41;
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/info").cuerpo);
  TEST_ASSERT_EQUAL_STRING("bme280", d["sensores"]["sht45"]["modelo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("scd41", d["sensores"]["scd40"]["modelo"].as<const char*>());
  foto.scd40_instalado = false;
  deserializeJson(d, pedir("GET", "/api/info").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["modelo"].isNull());
}

void test_los_fallos_nombran_el_modelo_montado() {
  foto.modelo_clima = ModeloClima::Bme280;
  foto.variante_scd4x = VarianteScd4x::Scd41;
  for (int i = 0; i < 3; i++) {
    foto.sht45.fallo(foto.uptime_s, CodigoFallo::SinRespuesta);
    foto.scd40.fallo(foto.uptime_s, CodigoFallo::SinRespuesta);
  }
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  // El id es el de siempre: la web y el historial no cambian con el modelo.
  TEST_ASSERT_EQUAL_STRING("sht45", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El BME280 no responde en 0x76 ni en 0x77",
                           d["fallos"][0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El SCD41 no responde en 0x62",
                           d["fallos"][1]["mensaje"].as<const char*>());
}

void test_capacidades_en_info_y_en_el_txt_de_mdns() {
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/info").cuerpo) == DeserializationError::Ok);
  JsonArrayConst lista = d["capacidades"].as<JsonArrayConst>();
  TEST_ASSERT_EQUAL(56, lista.size());
  TEST_ASSERT_EQUAL_STRING(capacidad::TRAMOS, lista[55].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::RECIRCULACION_CONTINUA, lista[54].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::DESACUERDO_CLIMA, lista[53].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::AIRE_EXTERIOR, lista[52].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CLIMA_2, lista[51].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::HUMEDAD_VPD, lista[50].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::RECUPERACION_RED, lista[48].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::LUZ_POR_CANAL, lista[47].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::LUZ_APAGADA, lista[46].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::FRIO, lista[43].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CO2, lista[44].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::PH_EC, lista[45].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::SECADO, lista[42].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::MODELOS_SENSOR, lista[41].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::RIEGO, lista[40].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::SUELO, lista[39].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::BH1750, lista[38].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::POTENCIA_PROPIA, lista[37].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::LUZ_REGULABLE, lista[36].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::MAXIMOS_CLIMA, lista[35].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::LAZOS_APAGABLES, lista[34].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::PIEZAS_AUSENTES, lista[33].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CONSIGNAS, lista[0].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::OTA, lista[1].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::DIAGNOSTICO, lista[2].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::AJUSTES, lista[3].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CALIBRACION_CO2, lista[4].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::PAUSA, lista[5].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::PRUEBA, lista[6].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::FUERA_DE_SERVICIO, lista[7].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::RAFAGAS_CAJA, lista[8].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::HISTORIAL, lista[9].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::NOMBRE, lista[10].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::REGISTRO, lista[11].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::DEPOSITO, lista[12].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::SUSTRATO, lista[13].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::VENTILADOR_PWM, lista[14].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::POLARIDAD, lista[15].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::PRUEBA_FUERA_DE_SERVICIO, lista[16].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::PLACA, lista[17].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CORRECCION_SHT45, lista[18].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::COMPOSICION, lista[19].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::HORA, lista[22].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::LUZ, lista[23].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::RECIRCULACION, lista[24].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::RELLENADO, lista[25].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::MANUAL, lista[26].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::NVS, lista[27].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::DIAGNOSTICO_RED, lista[29].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CICLO, lista[30].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CORRECCION_SUSTRATO, lista[31].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(capacidad::CAMBIAR_CLAVE, lista[32].as<const char*>());
  // `rafagas` ya no se anuncia: una web anterior mandaría la ráfaga en las consignas.
  for (JsonVariantConst c : lista) {
    TEST_ASSERT_NOT_EQUAL(0, std::strcmp(capacidad::RAFAGAS, c.as<const char*>()));
  }
  // Sin contraseña de OTA la capacidad sigue: es lo que sabe hacer el firmware.
  TEST_ASSERT_FALSE(d["ota"]["habilitado"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("consignas,ota,diagnostico,ajustes,calibracion_co2,pausa,prueba,fuera_de_servicio,rafagas_caja,historial,nombre,registro,deposito,sustrato,ventilador_pwm,polaridad,prueba_fuera_de_servicio,placa,correccion_sht45,composicion,composicion_pines", capacidades_txt().c_str());
  // El TXT de mDNS no pasa de 255 bytes con su clave: `salidas_extra` ya no cabe y solo sale
  // en /api/info.
  TEST_ASSERT_TRUE(std::string("capacidades=").size() + capacidades_txt().size() <= 255);
  TEST_ASSERT_EQUAL_STRING(capacidad::SALIDAS_EXTRA, lista[21].as<const char*>());
}

void test_estado_lleva_la_misma_mac_que_info() {
  JsonDocument info;
  JsonDocument estado;
  deserializeJson(info, pedir("GET", "/api/info").cuerpo);
  deserializeJson(estado, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL_STRING(info["mac"].as<const char*>(), estado["mac"].as<const char*>());
}

void test_estado_con_todo_en_orden() {
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_EQUAL(200, r.codigo);
  std::string esperado =
      std::string("{\"nombre\":\"caja1\",\"mac\":\"24:6F:28:A1:B2:C3\",\"version\":\"0.1.0\","
                  "\"uptime_s\":86412,"
                  "\"wifi_rssi_dbm\":-61,"
                  "\"sensores\":{"
                  "\"sht45\":{\"ok\":true,\"temperatura_c\":21.4,\"humedad_pct\":91.2,"
                  "\"edad_s\":2,\"medido\":{\"temperatura_c\":21.4,\"humedad_pct\":91.2}},"
                  "\"scd40\":{\"instalado\":true,\"ok\":true,\"co2_ppm\":734,\"temperatura_c\":21.9,"
                  "\"humedad_pct\":88.5,\"edad_s\":3,\"configurado\":true},"
                  "\"deposito\":{\"instalado\":false,\"ok\":null}},"
                  "\"control\":{\"temperatura_c\":21.4,\"humedad_pct\":91.2,\"co2_ppm\":734},") +
      ACTUADORES_SIN_CONTROL + "\"fallos\":[],"
      "\"ota\":{\"habilitado\":false,\"particion\":null,\"confirmado\":true},"
      "\"diagnostico\":{\"motivo_reinicio\":\"encendido\",\"memoria_libre_bytes\":182340,"
      "\"memoria_minima_bytes\":151208,\"ciclo_maximo_ms\":262,\"arranques\":7},"
      "\"pausa\":{\"activa\":false,\"restante_s\":0},"
      "\"prueba\":{\"activa\":false,\"actuador\":null,\"restante_s\":0},"
      "\"fuera_de_servicio\":false,"
      "\"hora\":{\"valida\":false,\"epoch_s\":null,\"desfase_min\":null,"
      "\"minuto_del_dia\":null,\"edad_s\":null,\"cambio\":null,\"origen\":null},"
      "\"ciclo\":{\"activo\":false,\"tramo\":\"dia\",\"sin_hora\":false,\"extra\":null},"
      "\"humedad_objetivo\":{\"modo\":\"humedad\",\"objetivo_pct\":null,\"motivo\":\"sin_regular\",\"vpd_objetivo_kpa\":null,\"temperatura_c\":null},"
      "\"manual\":{\"atomizador_a\":\"auto\",\"atomizador_b\":\"auto\",\"ventilador\":\"auto\",\"calentador\":\"auto\"},"
      "\"autoajuste\":{\"activo\":false,\"ganancia_pct_s\":0,\"aprendida\":false,\"ciclos\":0,\"rafaga_s\":0}}";
  TEST_ASSERT_EQUAL_STRING(esperado.c_str(), r.cuerpo.c_str());
}

void test_estado_con_el_sht45_caido_da_null_y_no_ceros() {
  foto.ota.habilitado = true;
  foto.ota.particion = "app0";
  // El ejemplo del contrato: última lectura válida en 90047, falla desde entonces.
  foto.uptime_s = 90121;
  foto.wifi_rssi_dbm = -63;
  foto.sht45 = SeguimientoSensor(0);
  foto.sht45.lectura_valida(90047);
  // Caído: FALLOS_SEGUIDOS_PARA_CAIDO fallos seguidos.
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sht45.fallo(90047, CodigoFallo::SinRespuesta);
  }
  foto.scd40.lectura_valida(90117);
  foto.lectura_scd40.co2_ppm = 812;
  foto.lectura_scd40.temperatura_c = 19.8;
  foto.lectura_scd40.humedad_pct = 86.1;

  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_EQUAL(200, r.codigo);
  std::string esperado =
      std::string("{\"nombre\":\"caja1\",\"mac\":\"24:6F:28:A1:B2:C3\",\"version\":\"0.1.0\","
                  "\"uptime_s\":90121,"
                  "\"wifi_rssi_dbm\":-63,"
                  "\"sensores\":{"
                  "\"sht45\":{\"ok\":false,\"temperatura_c\":null,\"humedad_pct\":null,"
                  "\"edad_s\":74,\"medido\":{\"temperatura_c\":null,\"humedad_pct\":null}},"
                  "\"scd40\":{\"instalado\":true,\"ok\":true,\"co2_ppm\":812,\"temperatura_c\":19.8,"
                  "\"humedad_pct\":86.1,\"edad_s\":4,\"configurado\":true},"
                  "\"deposito\":{\"instalado\":false,\"ok\":null}},"
                  "\"control\":{\"temperatura_c\":null,\"humedad_pct\":null,\"co2_ppm\":812},") +
      ACTUADORES_SIN_CONTROL +
      "\"fallos\":[{\"sensor\":\"sht45\",\"codigo\":\"sin_respuesta\","
      "\"mensaje\":\"El SHT45 no responde en 0x44\",\"desde_s\":90047}],"
      "\"ota\":{\"habilitado\":true,\"particion\":\"app0\",\"confirmado\":true},"
      "\"diagnostico\":{\"motivo_reinicio\":\"encendido\",\"memoria_libre_bytes\":182340,"
      "\"memoria_minima_bytes\":151208,\"ciclo_maximo_ms\":262,\"arranques\":7},"
      "\"pausa\":{\"activa\":false,\"restante_s\":0},"
      "\"prueba\":{\"activa\":false,\"actuador\":null,\"restante_s\":0},"
      "\"fuera_de_servicio\":false,"
      "\"hora\":{\"valida\":false,\"epoch_s\":null,\"desfase_min\":null,"
      "\"minuto_del_dia\":null,\"edad_s\":null,\"cambio\":null,\"origen\":null},"
      "\"ciclo\":{\"activo\":false,\"tramo\":\"dia\",\"sin_hora\":false,\"extra\":null},"
      "\"humedad_objetivo\":{\"modo\":\"humedad\",\"objetivo_pct\":null,\"motivo\":\"sin_regular\",\"vpd_objetivo_kpa\":null,\"temperatura_c\":null},"
      "\"manual\":{\"atomizador_a\":\"auto\",\"atomizador_b\":\"auto\",\"ventilador\":\"auto\",\"calentador\":\"auto\"},"
      "\"autoajuste\":{\"activo\":false,\"ganancia_pct_s\":0,\"aprendida\":false,\"ciclos\":0,\"rafaga_s\":0}}";
  TEST_ASSERT_EQUAL_STRING(esperado.c_str(), r.cuerpo.c_str());
}

void test_estado_sin_ninguna_lectura_todavia() {
  foto.uptime_s = 3;
  foto.wifi_conectada = false;
  foto.sht45 = SeguimientoSensor(0);
  foto.scd40 = SeguimientoSensor(0);
  // El SHT45 ni contesta; el SCD40 aún no ha dado su primer dato.
  // Caído: FALLOS_SEGUIDOS_PARA_CAIDO fallos seguidos.
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sht45.fallo(1, CodigoFallo::SinRespuesta);
  }

  Respuesta r = pedir("GET", "/api/estado");
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["wifi_rssi_dbm"].isNull());
  TEST_ASSERT_FALSE(d["sensores"]["sht45"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["temperatura_c"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["humedad_pct"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["edad_s"].isNull());
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["co2_ppm"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["edad_s"].isNull());
  TEST_ASSERT_TRUE(d["control"]["co2_ppm"].isNull());
  TEST_ASSERT_EQUAL(1, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("sht45", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL(1, d["fallos"][0]["desde_s"].as<int>());
  // Ningún valor desconocido sale como 0.
  TEST_ASSERT_NULL(strstr(r.cuerpo.c_str(), "\"temperatura_c\":0"));
  TEST_ASSERT_NULL(strstr(r.cuerpo.c_str(), "\"co2_ppm\":0"));
}

void test_estado_con_lectura_vieja_y_cada_codigo_de_fallo() {
  foto.uptime_s = 86500;  // el SCD40 lleva 91 s callado
  foto.sht45.fallo(86480, CodigoFallo::Saturado);
  Respuesta r = pedir("GET", "/api/estado");
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["co2_ppm"].isNull());
  TEST_ASSERT_EQUAL(91, d["sensores"]["scd40"]["edad_s"].as<int>());
  TEST_ASSERT_EQUAL(2, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("saturado", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El SHT45 está saturado por condensación",
                           d["fallos"][0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("scd40", d["fallos"][1]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_respuesta", d["fallos"][1]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El SCD40 no responde en 0x62",
                           d["fallos"][1]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL(86439, d["fallos"][1]["desde_s"].as<int>());

  foto.scd40.fallo(86500, CodigoFallo::Crc);
  d.clear();
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL_STRING("crc", d["fallos"][1]["codigo"].as<const char*>());
  foto.scd40.fallo(86500, CodigoFallo::FueraDeRango);
  d.clear();
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL_STRING("fuera_de_rango", d["fallos"][1]["codigo"].as<const char*>());
}

void test_estado_actuador_no_instalado_y_encendido() {
  foto.calentador = actuador_sin_control(false);
  // Como lo rellenará el lazo de control: ventilador renovando al 100 %.
  foto.ventilador.encendido = true;
  foto.ventilador.motivo = motivo::RENOVACION;
  foto.ventilador.encendido_s = 37;
  foto.ventilador_potencia_pct = 100;
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  JsonObjectConst calentador = d["actuadores"]["calentador"];
  TEST_ASSERT_FALSE(calentador["instalado"].as<bool>());
  TEST_ASSERT_FALSE(calentador["encendido"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("no_instalado", calentador["motivo"].as<const char*>());
  TEST_ASSERT_TRUE(calentador["potencia_pct"].isNull());
  JsonObjectConst ventilador = d["actuadores"]["ventilador"];
  TEST_ASSERT_TRUE(ventilador["encendido"].as<bool>());
  TEST_ASSERT_EQUAL(100, ventilador["potencia_pct"].as<int>());
  TEST_ASSERT_EQUAL_STRING("renovacion", ventilador["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(37, ventilador["encendido_s"].as<int>());
}

void test_estado_lleva_el_grupo_diagnostico() {
  // Tras un reinicio del perro guardián y sin ningún ciclo medido todavía.
  foto.diagnostico = Diagnostico();
  foto.diagnostico.motivo_reinicio = texto_motivo_reinicio(causa_reinicio::PERRO_TAREA);
  foto.diagnostico.memoria_libre_bytes = 190000;
  foto.diagnostico.memoria_minima_bytes = 188500;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/estado").cuerpo) ==
                   DeserializationError::Ok);
  JsonObjectConst diagnostico = d["diagnostico"];
  TEST_ASSERT_FALSE(diagnostico.isNull());
  TEST_ASSERT_EQUAL(5, diagnostico.size());
  TEST_ASSERT_EQUAL_STRING("perro_guardian", diagnostico["motivo_reinicio"].as<const char*>());
  TEST_ASSERT_EQUAL(190000, diagnostico["memoria_libre_bytes"].as<int>());
  TEST_ASSERT_EQUAL(188500, diagnostico["memoria_minima_bytes"].as<int>());
  TEST_ASSERT_TRUE(diagnostico["ciclo_maximo_ms"].isNull());
  TEST_ASSERT_EQUAL(0, diagnostico["arranques"].as<int>());

  // Con un ciclo largo medido por la ventana de 60 s.
  MaximoVentana ventana;
  ventana.registrar(1000, 251);
  ventana.registrar(1250, 2400);
  foto.diagnostico.hay_ciclo = ventana.maximo(1300, foto.diagnostico.ciclo_maximo_ms);
  d.clear();
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL(2400, d["diagnostico"]["ciclo_maximo_ms"].as<int>());
  // No sube la versión del contrato: es aditivo.
  d.clear();
  deserializeJson(d, pedir("GET", "/api/info").cuerpo);
  TEST_ASSERT_EQUAL(1, d["api"].as<int>());
}

void test_get_consignas() {
  Respuesta r = pedir("GET", "/api/consignas");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(FABRICA, r.cuerpo.c_str());
}

void test_put_parcial_del_contrato() {
  Respuesta r = put("{\"humedad\": { \"objetivo_pct\": 92 },\"renovacion\": { \"periodo_s\": 600 }}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  const char* esperado =
      "{\"humedad\":{\"objetivo_pct\":92,\"banda_pct\":5,\"maxima_pct\":null,\"vpd_objetivo_kpa\":null,\"modo\":\"humedad\",\"regular\":true},"
      "\"co2\":{\"maximo_ppm\":800,\"minimo_ppm\":null,\"regular\":true},"
      "\"temperatura\":{\"objetivo_c\":21,\"banda_c\":1.5,\"maxima_c\":null,\"regular\":true},"
      "\"renovacion\":{\"periodo_s\":600,\"duracion_s\":60,\"regular\":true},"
      "\"tiempos_maximos\":{\"atomizadores_s\":120,\"ventilador_s\":900,"
      "\"calentador_s\":600,\"pausa_s\":300}}";
  TEST_ASSERT_EQUAL_STRING(esperado, r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, guardados);
  TEST_ASSERT_EQUAL_DOUBLE(92, ultimas_guardadas.humedad_objetivo_pct);
  // El siguiente GET ya las devuelve.
  TEST_ASSERT_EQUAL_STRING(esperado, pedir("GET", "/api/consignas").cuerpo.c_str());
}

void test_put_acepta_content_type_con_charset() {
  TEST_ASSERT_EQUAL(200, put("{}", "Application/JSON; charset=utf-8").codigo);
}

void test_put_rechazado_del_contrato() {
  Respuesta r = put("{\"humedad\":{\"objetivo_pct\":97,\"banda_pct\":4},"
                    "\"tiempos_maximos\":{\"calentador_s\":3600}}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"error\":{\"codigo\":\"consigna_invalida\","
      "\"mensaje\":\"Hay consignas que no valen; no se ha cambiado nada\","
      "\"detalles\":["
      "{\"campo\":\"tiempos_maximos.calentador_s\",\"motivo\":\"debe estar entre 60 y 1800\"},"
      "{\"campo\":\"humedad\",\"motivo\":\"objetivo_pct + banda_pct debe ser como mucho 99 "
      "(es 101)\"}]}}",
      r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(0, guardados);
  TEST_ASSERT_EQUAL_STRING(FABRICA, pedir("GET", "/api/consignas").cuerpo.c_str());
}

void test_put_campo_desconocido() {
  Respuesta r = put("{\"humedad\":{\"objetivo\":92}}");
  espera_error(r, 422, "consigna_invalida");
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL_STRING("humedad.objetivo", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("campo desconocido",
                           d["error"]["detalles"][0]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(0, guardados);
}

void test_put_json_invalido() {
  espera_error(put("{\"humedad\":"), 400, "json_invalido");
  espera_error(put(""), 400, "json_invalido");
  espera_error(put("[1,2,3]"), 400, "json_invalido");
  espera_error(put("\"hola\""), 400, "json_invalido");
  espera_error(put("null"), 400, "json_invalido");
  TEST_ASSERT_EQUAL(0, guardados);
}

void test_put_sin_content_type_json() {
  espera_error(put("{}", nullptr), 415, "tipo_no_soportado");
  espera_error(put("{}", "text/plain"), 415, "tipo_no_soportado");
  espera_error(put("humedad=92", "application/x-www-form-urlencoded"), 415, "tipo_no_soportado");
  TEST_ASSERT_EQUAL(0, guardados);
}

void test_put_cuerpo_demasiado_grande() {
  // CUERPO_MAXIMO bytes justos pasan el control de tamaño.
  std::string justo = "{\"humedad\":{\"objetivo_pct\":92}" + std::string(CUERPO_MAXIMO - 31, ' ') + "}";
  TEST_ASSERT_EQUAL(CUERPO_MAXIMO, justo.size());
  TEST_ASSERT_EQUAL(200, put(justo).codigo);
  espera_error(put(justo + " "), 413, "cuerpo_demasiado_grande");

  // Basta con que lo declare Content-Length, aunque el cuerpo no se haya leído.
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/consignas";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.longitud_cuerpo = 1000000;
  espera_error(atender(p, entorno), 413, "cuerpo_demasiado_grande");
}

void test_put_fallo_al_guardar() {
  guardado_ok = false;
  espera_error(put("{\"co2\":{\"maximo_ppm\":1000}}"), 500, "error_interno");
  // Las anteriores siguen en uso.
  TEST_ASSERT_EQUAL_STRING(FABRICA, pedir("GET", "/api/consignas").cuerpo.c_str());
}

void test_metodo_no_permitido_lleva_allow() {
  Respuesta r = pedir("POST", "/api/consignas");
  TEST_ASSERT_EQUAL_STRING(
      "{\"error\":{\"codigo\":\"metodo_no_permitido\","
      "\"mensaje\":\"Esta ruta solo admite GET y PUT\",\"detalles\":[]}}",
      r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(405, r.codigo);
  TEST_ASSERT_EQUAL_STRING("GET, PUT", r.allow.c_str());

  r = pedir("DELETE", "/api/consignas");
  espera_error(r, 405, "metodo_no_permitido");
  r = pedir("PUT", "/api/estado");
  espera_error(r, 405, "metodo_no_permitido");
  TEST_ASSERT_EQUAL_STRING("GET", r.allow.c_str());
  r = pedir("POST", "/api/info");
  espera_error(r, 405, "metodo_no_permitido");
  TEST_ASSERT_EQUAL_STRING("GET", r.allow.c_str());
}

// --- /api/ajustes ---

const char* const AJUSTES_FABRICA =
    "{\"calentador_instalado\":true,\"altitud_m\":0,\"co2_autocalibracion\":false,"
    "\"deposito_sensor\":false,\"sonda_sustrato\":false,"
    "\"ventilador_potencia_pct\":100,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,\"correccion_humedad_pct\":0,\"correccion_temperatura_c\":0,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\",\"salidas_activas_bajo\":[]}";

Respuesta put_ajustes(const std::string& cuerpo, const char* tipo = "application/json") {
  return put(cuerpo, tipo, "/api/ajustes");
}

void test_get_ajustes() {
  Respuesta r = pedir("GET", "/api/ajustes");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(AJUSTES_FABRICA, r.cuerpo.c_str());
  TEST_ASSERT_EQUAL_STRING("", r.allow.c_str());
}

void test_put_ajustes_parcial() {
  Respuesta r = put_ajustes("{\"calentador_instalado\": false, \"altitud_m\": 620}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  const char* esperado =
      "{\"calentador_instalado\":false,\"altitud_m\":620,\"co2_autocalibracion\":false,"
      "\"deposito_sensor\":false,\"sonda_sustrato\":false,"
    "\"ventilador_potencia_pct\":100,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,\"correccion_humedad_pct\":0,\"correccion_temperatura_c\":0,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\",\"salidas_activas_bajo\":[]}";
  TEST_ASSERT_EQUAL_STRING(esperado, r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
  TEST_ASSERT_FALSE(ultimos_ajustes_guardados.calentador_instalado);
  TEST_ASSERT_EQUAL(620, ultimos_ajustes_guardados.altitud_m);
  // En uso desde ya (el lazo los lee en el siguiente ciclo) y en el siguiente GET.
  TEST_ASSERT_FALSE(ajustes.calentador_instalado);
  TEST_ASSERT_EQUAL_STRING(esperado, pedir("GET", "/api/ajustes").cuerpo.c_str());
  // Las consignas no se tocan.
  TEST_ASSERT_EQUAL(0, guardados);
  TEST_ASSERT_EQUAL_STRING(FABRICA, pedir("GET", "/api/consignas").cuerpo.c_str());
}

void test_put_ajustes_rechazado() {
  Respuesta r = put_ajustes("{\"calentador_instalado\":false,\"altitud_m\":4000,"
                            "\"co2_autocalibracion\":1,\"altitud\":10}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"error\":{\"codigo\":\"ajuste_invalido\","
      "\"mensaje\":\"Hay ajustes que no valen; no se ha cambiado nada\","
      "\"detalles\":["
      "{\"campo\":\"altitud_m\",\"motivo\":\"debe estar entre 0 y 3000\"},"
      "{\"campo\":\"co2_autocalibracion\",\"motivo\":\"debe ser true o false\"},"
      "{\"campo\":\"altitud\",\"motivo\":\"campo desconocido\"}]}}",
      r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
  TEST_ASSERT_TRUE(ajustes.calentador_instalado);
  TEST_ASSERT_EQUAL_STRING(AJUSTES_FABRICA, pedir("GET", "/api/ajustes").cuerpo.c_str());
}

void test_put_ajustes_rafaga_y_reposo_de_la_caja() {
  // Sin ciclo de noche en el entorno (funciones), solo la pausa de día (300 s).
  Respuesta r = put_ajustes("{\"atomizadores_rafaga_s\":20,\"atomizadores_reposo_s\":120}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(20, ajustes.atomizadores_rafaga_s);
  TEST_ASSERT_EQUAL(120, ajustes.atomizadores_reposo_s);
  TEST_ASSERT_EQUAL(120, ultimos_ajustes_guardados.atomizadores_reposo_s);
  // Un reposo igual a la pausa de día: 422 en el reposo y nada guardado.
  r = put_ajustes("{\"atomizadores_reposo_s\":300}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"campo\":\"atomizadores_reposo_s\""));
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
  TEST_ASSERT_EQUAL(120, ajustes.atomizadores_reposo_s);
  // Con el ciclo de noche, también su pausa.
  Funciones funciones = funciones_de_fabrica();
  funciones.ciclo.noche.max_pausa_s = 100;
  entorno.funciones = &funciones;
  r = put_ajustes("{\"atomizadores_reposo_s\":100}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "consignas de noche (100)"));
  r = put_ajustes("{\"atomizadores_reposo_s\":99}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(99, ajustes.atomizadores_reposo_s);
  entorno.funciones = nullptr;
}

void test_put_consignas_no_baja_la_pausa_hasta_el_reposo_de_la_caja() {
  // El reposo de fábrica de la caja es 90 s.
  Respuesta r = put("{\"tiempos_maximos\":{\"pausa_s\":90}}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"campo\":\"tiempos_maximos.pausa_s\""));
  TEST_ASSERT_EQUAL(0, guardados);
  TEST_ASSERT_EQUAL(300, consignas.max_pausa_s);
  r = put("{\"tiempos_maximos\":{\"pausa_s\":91}}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(91, consignas.max_pausa_s);
  // La ráfaga y el reposo ya no son consignas.
  r = put("{\"humedad\":{\"reposo_s\":30}}");
  TEST_ASSERT_EQUAL(422, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"humedad.reposo_s\""));
  // Con la niebla seguida (reposo 0), la pausa más corta vale.
  ajustes.atomizadores_reposo_s = 0;
  r = put("{\"tiempos_maximos\":{\"pausa_s\":30}}");
  TEST_ASSERT_EQUAL(200, r.codigo);
}

void test_put_ajustes_campo_desconocido() {
  espera_error(put_ajustes("{\"calentador\":false}"), 422, "ajuste_invalido");
  // Un grupo de consignas no es un ajuste.
  espera_error(put_ajustes("{\"humedad\":{\"objetivo_pct\":92}}"), 422, "ajuste_invalido");
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
}

void test_put_ajustes_json_invalido_y_tipo() {
  espera_error(put_ajustes("{\"altitud_m\":"), 400, "json_invalido");
  espera_error(put_ajustes("[true]"), 400, "json_invalido");
  espera_error(put_ajustes("{}", nullptr), 415, "tipo_no_soportado");
  espera_error(put_ajustes("{}", "text/plain"), 415, "tipo_no_soportado");
  TEST_ASSERT_EQUAL(200, put_ajustes("{}", "application/json; charset=utf-8").codigo);
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
}

void test_put_ajustes_cuerpo_demasiado_grande() {
  std::string grande = "{\"altitud_m\":100" + std::string(CUERPO_MAXIMO, ' ') + "}";
  espera_error(put_ajustes(grande), 413, "cuerpo_demasiado_grande");
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/ajustes";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.longitud_cuerpo = 1000000;
  espera_error(atender(p, entorno), 413, "cuerpo_demasiado_grande");
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
}

void test_put_ajustes_fallo_al_guardar() {
  ajustes_guardados_ok = false;
  espera_error(put_ajustes("{\"calentador_instalado\":false}"), 500, "error_interno");
  TEST_ASSERT_TRUE(ajustes.calentador_instalado);
  TEST_ASSERT_EQUAL_STRING(AJUSTES_FABRICA, pedir("GET", "/api/ajustes").cuerpo.c_str());
}

// --- Polaridad de las salidas en /api/ajustes ---

const char* const POLARIDAD_RELES = "{\"salidas_activas_bajo\":[\"ventilador\",\"calentador\"]}";

Respuesta put_polaridad(const std::string& cuerpo, const char* autorizacion) {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/ajustes";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

void test_cambiar_la_polaridad_pide_la_contrasena_de_actualizacion() {
  // Sin token de escrituras: el resto de ajustes se cambia sin cabecera, la polaridad no.
  const char* malas[] = {nullptr, "Bearer otra-clave-mas", "clave-de-la-caja", "Bearer ", ""};
  for (const char* mala : malas) {
    Respuesta r = put_polaridad(POLARIDAD_RELES, mala);
    espera_error(r, 401, "no_autorizado");
    TEST_ASSERT_EQUAL_STRING("Bearer", r.autenticar.c_str());
  }
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
  TEST_ASSERT_EQUAL(0, ajustes.salidas_activas_bajo);
  // Con ella a medias tampoco se aplica el resto del cuerpo: todo o nada.
  espera_error(put_polaridad("{\"altitud_m\":700,\"salidas_activas_bajo\":[\"calentador\"]}",
                             nullptr),
               401, "no_autorizado");
  TEST_ASSERT_EQUAL(0, ajustes.altitud_m);
  TEST_ASSERT_EQUAL(0, ajustes_guardados);

  Respuesta r = put_polaridad(POLARIDAD_RELES, "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(),
                              "\"salidas_activas_bajo\":[\"ventilador\",\"calentador\"]"));
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR,
                    ultimos_ajustes_guardados.salidas_activas_bajo);
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, ajustes.salidas_activas_bajo);
  TEST_ASSERT_EQUAL_STRING(r.cuerpo.c_str(), pedir("GET", "/api/ajustes").cuerpo.c_str());
}

void test_sin_contrasena_de_actualizacion_la_polaridad_no_se_cambia_por_la_api() {
  entorno.clave_actualizacion = "";
  espera_error(put_polaridad(POLARIDAD_RELES, nullptr), 403, "polaridad_protegida");
  espera_error(put_polaridad(POLARIDAD_RELES, "Bearer "), 403, "polaridad_protegida");
  espera_error(put_polaridad(POLARIDAD_RELES, "Bearer loquesea1"), 403, "polaridad_protegida");
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
  TEST_ASSERT_EQUAL(0, ajustes.salidas_activas_bajo);
  // El resto de ajustes sigue como siempre.
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"altitud_m\":300}").codigo);
}

void test_repetir_la_polaridad_que_hay_no_pide_contrasena() {
  // Quien reenvía los ajustes enteros tal como los leyó no cambia la polaridad.
  ajustes.salidas_activas_bajo = SALIDA_CALENTADOR;
  Respuesta r = put_polaridad("{\"altitud_m\":450,\"salidas_activas_bajo\":[\"calentador\"]}",
                              nullptr);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(450, ajustes.altitud_m);
  TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, ajustes.salidas_activas_bajo);
  // Y cambiar otro ajuste no la toca.
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"calentador_instalado\":false}").codigo);
  TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, ajustes.salidas_activas_bajo);
  TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, ultimos_ajustes_guardados.salidas_activas_bajo);
}

void test_una_polaridad_que_no_vale_da_422_antes_de_pedir_nada() {
  Respuesta r = put_polaridad("{\"salidas_activas_bajo\":[\"horno\"]}", nullptr);
  espera_error(r, 422, "ajuste_invalido");
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "salidas_activas_bajo"));
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
}

void test_si_la_polaridad_no_se_guarda_no_cambia() {
  ajustes_guardados_ok = false;
  espera_error(put_polaridad(POLARIDAD_RELES, "Bearer clave-de-la-caja"), 500, "error_interno");
  TEST_ASSERT_EQUAL(0, ajustes.salidas_activas_bajo);
}

void test_con_token_la_polaridad_se_cambia_con_la_misma_contrasena() {
  // El token de las escrituras es la contraseña de actualización: una cabecera vale para
  // las dos comprobaciones.
  entorno.token = "clave-de-la-caja";
  espera_error(put_polaridad(POLARIDAD_RELES, nullptr), 401, "no_autorizado");
  TEST_ASSERT_EQUAL(200, put_polaridad(POLARIDAD_RELES, "Bearer clave-de-la-caja").codigo);
  TEST_ASSERT_EQUAL(SALIDA_VENTILADOR | SALIDA_CALENTADOR, ajustes.salidas_activas_bajo);
}

void test_ajustes_metodo_no_permitido_lleva_allow() {
  const char* metodos[] = {"POST", "DELETE", "PATCH"};
  for (const char* metodo : metodos) {
    Respuesta r = pedir(metodo, "/api/ajustes");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("GET, PUT", r.allow.c_str());
  }
}

void test_ajustes_mientras_arranca() {
  entorno.ajustes = nullptr;
  espera_error(pedir("GET", "/api/ajustes"), 503, "ocupado");
  espera_error(put_ajustes("{}"), 503, "ocupado");
}

Respuesta post_calibracion(const std::string& cuerpo, const char* tipo = "application/json") {
  Peticion p;
  p.metodo = "POST";
  p.ruta = "/api/calibracion/co2";
  if (tipo != nullptr) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = tipo;
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  return atender(p, entorno);
}

void test_estado_dice_si_el_scd40_esta_configurado() {
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["configurado"].as<bool>());
  foto.scd40_configurado = false;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["configurado"].is<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["configurado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["configurado"].isNull());
}

void test_calibracion_co2_hecha() {
  Respuesta r = post_calibracion("{\"referencia_ppm\":480}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"referencia_ppm\":480,\"correccion_ppm\":-50}", r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, calibraciones);
  TEST_ASSERT_EQUAL(480, ultima_referencia_ppm);

  // Los dos extremos del rango valen, y un entero escrito con decimales también.
  TEST_ASSERT_EQUAL(200, post_calibracion("{\"referencia_ppm\":400}").codigo);
  TEST_ASSERT_EQUAL(200, post_calibracion("{\"referencia_ppm\":2000.0}",
                                          "application/json; charset=utf-8").codigo);
  TEST_ASSERT_EQUAL(2000, ultima_referencia_ppm);
}

void test_calibracion_co2_referencia_fuera_de_rango() {
  const char* cuerpos[] = {"{\"referencia_ppm\":399}", "{\"referencia_ppm\":2001}",
                           "{\"referencia_ppm\":0}", "{\"referencia_ppm\":-420}",
                           "{\"referencia_ppm\":40000}"};
  for (const char* cuerpo : cuerpos) {
    Respuesta r = post_calibracion(cuerpo);
    espera_error(r, 422, "calibracion_invalida");
    JsonDocument d;
    deserializeJson(d, r.cuerpo);
    TEST_ASSERT_EQUAL(1, d["error"]["detalles"].size());
    TEST_ASSERT_EQUAL_STRING("referencia_ppm", d["error"]["detalles"][0]["campo"].as<const char*>());
    TEST_ASSERT_EQUAL_STRING("debe estar entre 400 y 2000",
                             d["error"]["detalles"][0]["motivo"].as<const char*>());
  }
  TEST_ASSERT_EQUAL(0, calibraciones);
}

void test_calibracion_co2_referencia_que_no_es_un_entero_o_falta() {
  const char* no_enteros[] = {"{\"referencia_ppm\":420.5}", "{\"referencia_ppm\":\"420\"}",
                              "{\"referencia_ppm\":true}", "{\"referencia_ppm\":null}",
                              "{\"referencia_ppm\":[420]}"};
  for (const char* cuerpo : no_enteros) {
    Respuesta r = post_calibracion(cuerpo);
    espera_error(r, 422, "calibracion_invalida");
    JsonDocument d;
    deserializeJson(d, r.cuerpo);
    TEST_ASSERT_EQUAL_STRING("debe ser un número entero",
                             d["error"]["detalles"][0]["motivo"].as<const char*>());
  }

  Respuesta vacio = post_calibracion("{}");
  espera_error(vacio, 422, "calibracion_invalida");
  JsonDocument d;
  deserializeJson(d, vacio.cuerpo);
  TEST_ASSERT_EQUAL_STRING("referencia_ppm", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("falta", d["error"]["detalles"][0]["motivo"].as<const char*>());

  // Un campo desconocido invalida la petición aunque la referencia valga.
  Respuesta errata = post_calibracion("{\"referencia_ppm\":420,\"referencia\":420}");
  espera_error(errata, 422, "calibracion_invalida");
  deserializeJson(d, errata.cuerpo);
  TEST_ASSERT_EQUAL_STRING("referencia", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("campo desconocido", d["error"]["detalles"][0]["motivo"].as<const char*>());
  TEST_ASSERT_EQUAL(0, calibraciones);
}

void test_calibracion_co2_sin_sensor_preparado() {
  resultado_calibracion = {EstadoCalibracionCo2::NoPreparado, 0};
  Respuesta r = post_calibracion("{\"referencia_ppm\":420}");
  espera_error(r, 409, "no_preparado");
  TEST_ASSERT_EQUAL(1, calibraciones);
  TEST_ASSERT_EQUAL_STRING("", r.allow.c_str());
}

void test_calibracion_co2_rechazada_por_el_sensor_o_sin_respuesta() {
  resultado_calibracion = {EstadoCalibracionCo2::Rechazada, 0};
  espera_error(post_calibracion("{\"referencia_ppm\":420}"), 500, "calibracion_rechazada");
  resultado_calibracion = {EstadoCalibracionCo2::FalloBus, 0};
  espera_error(post_calibracion("{\"referencia_ppm\":420}"), 500, "error_interno");
}

void test_calibracion_co2_metodo_incorrecto() {
  const char* metodos[] = {"GET", "PUT", "DELETE", "PATCH"};
  for (const char* metodo : metodos) {
    Respuesta r = pedir(metodo, "/api/calibracion/co2");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("POST", r.allow.c_str());
  }
  TEST_ASSERT_EQUAL(0, calibraciones);
}

void test_calibracion_co2_errores_de_forma() {
  espera_error(post_calibracion("{\"referencia_ppm\":420}", nullptr), 415, "tipo_no_soportado");
  espera_error(post_calibracion("{\"referencia_ppm\":420}", "text/plain"), 415, "tipo_no_soportado");
  espera_error(post_calibracion("{\"referencia_ppm\":"), 400, "json_invalido");
  espera_error(post_calibracion("[420]"), 400, "json_invalido");
  espera_error(post_calibracion(""), 400, "json_invalido");
  Peticion p;
  p.metodo = "POST";
  p.ruta = "/api/calibracion/co2";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.longitud_cuerpo = 1000000;
  espera_error(atender(p, entorno), 413, "cuerpo_demasiado_grande");
  TEST_ASSERT_EQUAL(0, calibraciones);
}

void test_calibracion_co2_mientras_arranca() {
  entorno.calibrar_co2 = nullptr;
  espera_error(post_calibracion("{\"referencia_ppm\":420}"), 503, "ocupado");
  // La referencia se valida antes: una petición mala es mala aunque la estación arranque.
  espera_error(post_calibracion("{\"referencia_ppm\":1}"), 422, "calibracion_invalida");
}

void test_historial_vacio_y_con_muestras() {
  reloj = 200;
  const std::string cabecera =
      "{\"uptime_s\":200,\"periodo_s\":60,\"campos\":[\"uptime_s\",\"temperatura_c\","
      "\"humedad_pct\",\"co2_ppm\",\"atomizador_a\",\"atomizador_b\",\"ventilador\","
      "\"calentador\"],\"muestras\":[";
  Respuesta r = pedir_historial();
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING((cabecera + "],\"siguiente_s\":null}").c_str(), r.cuerpo.c_str());

  llenar_historial(3);
  r = pedir_historial();
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      (cabecera +
       "[60,21.5,91.2,800,0.25,0,1,0],[120,21.5,91.2,null,0.25,0,1,0],"
       "[180,21.5,91.2,800,0.25,0,1,0]],\"siguiente_s\":null}")
          .c_str(),
      r.cuerpo.c_str());
}

void test_historial_pagina_con_desde_s_y_limite() {
  llenar_historial(10);
  JsonDocument d;
  Respuesta r = pedir_historial({{"limite", "4"}});
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL(4, d["muestras"].size());
  TEST_ASSERT_EQUAL_UINT32(60, d["muestras"][0][0].as<uint32_t>());
  TEST_ASSERT_EQUAL_UINT32(300, d["siguiente_s"].as<uint32_t>());

  r = pedir_historial({{"desde_s", "300"}, {"limite", "4"}});
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL(4, d["muestras"].size());
  TEST_ASSERT_EQUAL_UINT32(300, d["muestras"][0][0].as<uint32_t>());
  TEST_ASSERT_EQUAL_UINT32(540, d["siguiente_s"].as<uint32_t>());

  // El orden de los parámetros da igual, y los que no se conocen se ignoran.
  r = pedir_historial({{"limite", "4"}, {"otro", "x"}, {"desde_s", "540"}});
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL(2, d["muestras"].size());
  TEST_ASSERT_EQUAL_UINT32(600, d["muestras"][1][0].as<uint32_t>());
  TEST_ASSERT_TRUE(d["siguiente_s"].isNull());

  // Más allá de la última, o el mayor valor que cabe: ninguna muestra, sin error.
  for (const char* desde : {"601", "4294967295"}) {
    r = pedir_historial({{"desde_s", desde}});
    TEST_ASSERT_EQUAL(200, r.codigo);
    TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
    TEST_ASSERT_EQUAL(0, d["muestras"].size());
    TEST_ASSERT_TRUE(d["siguiente_s"].isNull());
  }
}

void test_historial_limite_por_encima_de_240_se_recorta() {
  llenar_historial(1500);
  JsonDocument d;
  for (const char* limite : {"241", "1440", "100000", "4294967295"}) {
    Respuesta r = pedir_historial({{"limite", limite}});
    TEST_ASSERT_EQUAL(200, r.codigo);
    TEST_ASSERT_TRUE(r.cuerpo.size() <= RESPUESTA_HISTORIAL_MAXIMA);
    TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
    TEST_ASSERT_EQUAL(240, d["muestras"].size());
    // Quedan las últimas 1 440: de la 61 a la 1 500.
    TEST_ASSERT_EQUAL_UINT32(61 * 60, d["muestras"][0][0].as<uint32_t>());
    TEST_ASSERT_EQUAL_UINT32(301 * 60, d["siguiente_s"].as<uint32_t>());
  }
  // Sin `limite`, lo mismo: 240.
  TEST_ASSERT_TRUE(deserializeJson(d, pedir_historial().cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL(240, d["muestras"].size());
  // Y justo 240 no se toca.
  TEST_ASSERT_TRUE(deserializeJson(d, pedir_historial({{"limite", "240"}}).cuerpo) ==
                   DeserializationError::Ok);
  TEST_ASSERT_EQUAL(240, d["muestras"].size());
}

void test_historial_desde_s_que_no_vale_da_422() {
  llenar_historial(3);
  for (const char* desde : {"", "abc", "-1", "+5", "1.5", "1e3", " 60", "60s", "4294967296",
                            "99999999999999999999"}) {
    Respuesta r = pedir_historial({{"desde_s", desde}});
    espera_error(r, 422, "historial_invalido");
    JsonDocument d;
    deserializeJson(d, r.cuerpo);
    TEST_ASSERT_EQUAL(1, d["error"]["detalles"].size());
    TEST_ASSERT_EQUAL_STRING("desde_s", d["error"]["detalles"][0]["campo"].as<const char*>());
  }
}

void test_historial_limite_que_no_vale_da_422() {
  llenar_historial(3);
  for (const char* limite : {"", "0", "-3", "diez", "2.5", "4294967296"}) {
    Respuesta r = pedir_historial({{"limite", limite}});
    espera_error(r, 422, "historial_invalido");
    JsonDocument d;
    deserializeJson(d, r.cuerpo);
    TEST_ASSERT_EQUAL_STRING("limite", d["error"]["detalles"][0]["campo"].as<const char*>());
  }
  // Los dos mal: los dos en los detalles.
  Respuesta r = pedir_historial({{"desde_s", "x"}, {"limite", "0"}});
  espera_error(r, 422, "historial_invalido");
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(2, d["error"]["detalles"].size());
}

void test_historial_con_otros_metodos_da_405_y_mientras_arranca_503() {
  for (const char* metodo : {"POST", "PUT", "DELETE"}) {
    Respuesta r = pedir(metodo, "/api/historial");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("GET", r.allow.c_str());
  }
  entorno.historial = nullptr;
  espera_error(pedir("GET", "/api/historial"), 503, "ocupado");
}

void test_historial_sigue_abierto_con_token() {
  entorno.token = "clave-secreta-123";
  llenar_historial(2);
  Respuesta r = pedir_historial();
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("", r.autenticar.c_str());
}

void test_registro_de_arranques() {
  Respuesta r = pedir("GET", "/api/registro");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"arranques\":0,\"reinicios\":[]}", r.cuerpo.c_str());

  registro.arrancar(motivo_reinicio::ENCENDIDO, false, 0);
  registro.arrancar(motivo_reinicio::PERRO_GUARDIAN, true, 10800);
  r = pedir("GET", "/api/registro");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"arranques\":2,\"reinicios\":[{\"n\":1,\"motivo\":\"encendido\",\"duracion_s\":10800},"
      "{\"n\":2,\"motivo\":\"perro_guardian\",\"duracion_s\":null}]}",
      r.cuerpo.c_str());

  // /api/estado lleva el mismo contador.
  foto.diagnostico.arranques = registro.arranques();
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL(2, d["diagnostico"]["arranques"].as<int>());
}

void test_registro_con_otros_metodos_da_405_mientras_arranca_503_y_sin_token() {
  for (const char* metodo : {"POST", "PUT", "DELETE"}) {
    Respuesta r = pedir(metodo, "/api/registro");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("GET", r.allow.c_str());
  }
  // Una lectura: con token sigue abierta.
  entorno.token = "clave-secreta-123";
  Respuesta r = pedir("GET", "/api/registro");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("", r.autenticar.c_str());
  entorno.registro = nullptr;
  espera_error(pedir("GET", "/api/registro"), 503, "ocupado");
}

void test_placa_devuelve_la_ficha_que_da_el_entorno() {
  Respuesta r = pedir("GET", "/api/placa");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, fichas_pedidas);
  TEST_ASSERT_EQUAL_STRING(serializar_placa(ficha).c_str(), r.cuerpo.c_str());
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  for (const char* grupo : {"chip", "red", "i2c", "sensores", "salidas"}) {
    TEST_ASSERT_TRUE(d[grupo].is<JsonObjectConst>());
  }
  TEST_ASSERT_TRUE(d["pines_reservados"].is<JsonArrayConst>());
  TEST_ASSERT_EQUAL_STRING("ESP32-D0WD-V3", d["chip"]["modelo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("0x44", d["i2c"]["escaneo"]["direcciones"][0].as<const char*>());
  TEST_ASSERT_EQUAL(27, d["salidas"]["ventilador"]["pin"].as<int>());
}

void test_placa_con_otros_metodos_da_405_mientras_arranca_503_y_sin_token() {
  for (const char* metodo : {"POST", "PUT", "DELETE"}) {
    Respuesta r = pedir(metodo, "/api/placa");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("GET", r.allow.c_str());
  }
  // Un método equivocado no llega a pedir la ficha (que puede escanear el bus).
  TEST_ASSERT_EQUAL(0, fichas_pedidas);
  // Una lectura: con token sigue abierta.
  entorno.token = "clave-secreta-123";
  Respuesta r = pedir("GET", "/api/placa");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("", r.autenticar.c_str());
  // La ficha no lleva ni el token ni la contraseña de actualización.
  TEST_ASSERT_TRUE(r.cuerpo.find("clave-secreta-123") == std::string::npos);
  TEST_ASSERT_TRUE(r.cuerpo.find(entorno.clave_actualizacion) == std::string::npos);
  entorno.placa = nullptr;
  espera_error(pedir("GET", "/api/placa"), 503, "ocupado");
}

void test_ruta_que_no_existe() {
  espera_error(pedir("GET", "/api/nada"), 404, "no_encontrado");
  espera_error(pedir("GET", "/api"), 404, "no_encontrado");
  espera_error(pedir("GET", "/api/estado/"), 404, "no_encontrado");
  espera_error(pedir("PUT", "/api/consignas/humedad"), 404, "no_encontrado");
  espera_error(pedir("GET", "/api/ajustes/altitud_m"), 404, "no_encontrado");
  espera_error(pedir("POST", "/api/calibracion"), 404, "no_encontrado");
  espera_error(pedir("POST", "/api/calibracion/co2/"), 404, "no_encontrado");
  TEST_ASSERT_EQUAL_STRING("", pedir("GET", "/api/nada").allow.c_str());
}

// --- /api/pausa ---

Respuesta post_pausa(const std::string& cuerpo, const char* tipo = "application/json") {
  Peticion p;
  p.metodo = "POST";
  p.ruta = "/api/pausa";
  if (tipo != nullptr) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = tipo;
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  return atender(p, entorno);
}

void test_pausa_empieza_se_alarga_y_termina() {
  Respuesta r = post_pausa("{\"duracion_s\":600}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"activa\":true,\"restante_s\":600}", r.cuerpo.c_str());
  TEST_ASSERT_TRUE(pausa.activa(reloj));

  // Otra petición la alarga desde ahora; una más corta no la acorta.
  reloj += 100;
  r = post_pausa("{\"duracion_s\":1800}");
  TEST_ASSERT_EQUAL_STRING("{\"activa\":true,\"restante_s\":1800}", r.cuerpo.c_str());
  reloj += 100;
  r = post_pausa("{\"duracion_s\":60}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"activa\":true,\"restante_s\":1700}", r.cuerpo.c_str());

  r = pedir("DELETE", "/api/pausa");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"activa\":false,\"restante_s\":0}", r.cuerpo.c_str());
  TEST_ASSERT_FALSE(pausa.activa(reloj));
  // Terminar sin pausa en curso no es un error.
  r = pedir("DELETE", "/api/pausa");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"activa\":false,\"restante_s\":0}", r.cuerpo.c_str());
}

void test_pausa_acepta_los_limites_y_los_enteros_con_decimales_a_cero() {
  TEST_ASSERT_EQUAL(200, post_pausa("{\"duracion_s\":60}").codigo);
  TEST_ASSERT_EQUAL_UINT32(60, pausa.restante_s(reloj));
  TEST_ASSERT_EQUAL(200, post_pausa("{\"duracion_s\":1800.0}").codigo);
  TEST_ASSERT_EQUAL_UINT32(1800, pausa.restante_s(reloj));
}

void test_pausa_fuera_de_rango_da_422() {
  const char* const malas[] = {"{\"duracion_s\":59}", "{\"duracion_s\":1801}",
                               "{\"duracion_s\":0}", "{\"duracion_s\":-600}",
                               "{\"duracion_s\":86400}"};
  for (const char* mala : malas) {
    Respuesta r = post_pausa(mala);
    espera_error(r, 422, "pausa_invalida");
    JsonDocument d;
    deserializeJson(d, r.cuerpo);
    TEST_ASSERT_EQUAL_STRING("duracion_s", d["error"]["detalles"][0]["campo"].as<const char*>());
    TEST_ASSERT_EQUAL_STRING("debe estar entre 60 y 1800",
                             d["error"]["detalles"][0]["motivo"].as<const char*>());
  }
  TEST_ASSERT_FALSE(pausa.activa(reloj));
}

void test_pausa_que_no_es_un_entero_falta_o_lleva_otros_campos_da_422() {
  const char* const malas[] = {"{\"duracion_s\":600.5}", "{\"duracion_s\":\"600\"}",
                               "{\"duracion_s\":true}",  "{\"duracion_s\":null}",
                               "{}",                       "{\"minutos\":10}",
                               "{\"duracion_s\":600,\"otro\":1}"};
  for (const char* mala : malas) espera_error(post_pausa(mala), 422, "pausa_invalida");
  TEST_ASSERT_FALSE(pausa.activa(reloj));

  // Una duración que no vale no toca la pausa que hubiera.
  post_pausa("{\"duracion_s\":600}");
  espera_error(post_pausa("{\"duracion_s\":5}"), 422, "pausa_invalida");
  TEST_ASSERT_EQUAL_UINT32(600, pausa.restante_s(reloj));
}

void test_pausa_errores_de_forma() {
  espera_error(post_pausa("{no es json"), 400, "json_invalido");
  espera_error(post_pausa("[600]"), 400, "json_invalido");
  espera_error(post_pausa("{\"duracion_s\":600}", nullptr), 415, "tipo_no_soportado");
  espera_error(post_pausa("{\"duracion_s\":600}", "text/plain"), 415, "tipo_no_soportado");
  espera_error(post_pausa(std::string(CUERPO_MAXIMO + 1, ' ')), 413, "cuerpo_demasiado_grande");
  TEST_ASSERT_FALSE(pausa.activa(reloj));
}

void test_pausa_con_otros_metodos_da_405() {
  const char* const metodos[] = {"GET", "PUT", "PATCH", "HEAD"};
  for (const char* metodo : metodos) {
    Respuesta r = pedir(metodo, "/api/pausa");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("POST, DELETE", r.allow.c_str());
  }
  espera_error(pedir("POST", "/api/pausa/"), 404, "no_encontrado");
}

void test_pausa_mientras_arranca() {
  entorno.pausa = nullptr;
  espera_error(post_pausa("{\"duracion_s\":600}"), 503, "ocupado");
  espera_error(pedir("DELETE", "/api/pausa"), 503, "ocupado");
  entorno.pausa = &pausa;
  entorno.reloj_s = nullptr;
  espera_error(post_pausa("{\"duracion_s\":600}"), 503, "ocupado");
  TEST_ASSERT_FALSE(pausa.activa(reloj));
}

void test_estado_lleva_la_pausa() {
  foto.pausa_activa = true;
  foto.pausa_restante_s = 432;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/estado").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["pausa"]["activa"].as<bool>());
  TEST_ASSERT_EQUAL(432, d["pausa"]["restante_s"].as<int>());
}

// --- /api/prueba ---

const char* const CLAVE_PRUEBA = "Bearer clave-de-la-caja";

Respuesta post_prueba(const std::string& cuerpo, const char* autorizacion = CLAVE_PRUEBA,
                      const char* tipo = "application/json") {
  Peticion p;
  p.metodo = "POST";
  p.ruta = "/api/prueba";
  if (tipo != nullptr) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = tipo;
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

void test_prueba_aceptada_dice_que_actuador_y_cuanto_queda() {
  Respuesta r = post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":10}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"activa\":true,\"actuador\":\"ventilador\",\"restante_s\":10}",
                           r.cuerpo.c_str());
  TEST_ASSERT_TRUE(prueba.actuador(reloj_ms) == Actuador::Ventilador);
  TEST_ASSERT_TRUE(prueba.encendida(reloj_ms));
  // Se apaga sola.
  reloj_ms += 10000;
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
}

void test_prueba_con_repeticiones_parpadea() {
  Respuesta r = post_prueba("{\"actuador\":\"calentador\",\"duracion_s\":1,\"repeticiones\":3}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  // Tres tramos de 1 s encendido con 1 s apagado entre medias.
  TEST_ASSERT_EQUAL_STRING("{\"activa\":true,\"actuador\":\"calentador\",\"restante_s\":5}",
                           r.cuerpo.c_str());
}

void test_prueba_sin_contrasena_configurada_da_403() {
  entorno.clave_actualizacion = "";
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 403,
               "prueba_desactivada");
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}", nullptr), 403,
               "prueba_desactivada");
  // Ni con el token de las escrituras puesto a mano: lo que cuenta es la contraseña.
  entorno.token = "otra-cosa-1234";
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}", "Bearer otra-cosa-1234"),
               403, "prueba_desactivada");
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
}

void test_prueba_con_contrasena_incorrecta_o_sin_ella_da_401() {
  const char* const malas[] = {nullptr, "Bearer otra-clave-1234", "Bearer ", "Basic clave-de-la-caja",
                               "clave-de-la-caja", "Bearer clave-de-la-caj"};
  for (const char* mala : malas) {
    Respuesta r = post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}", mala);
    espera_error(r, 401, "no_autorizado");
    TEST_ASSERT_EQUAL_STRING("Bearer", r.autenticar.c_str());
  }
  // Antes de mirar el cuerpo: sin la contraseña no se dice si la prueba valdría.
  espera_error(post_prueba("{no es json", "Bearer otra-clave-1234"), 401, "no_autorizado");
  espera_error(post_prueba("{\"actuador\":\"nada\"}", nullptr), 401, "no_autorizado");
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
}

void test_prueba_pide_la_contrasena_aunque_las_escrituras_vayan_sin_token() {
  // De fábrica (`auth: "ninguna"`) las demás escrituras van abiertas; esta no.
  TEST_ASSERT_EQUAL_STRING("", entorno.token.c_str());
  TEST_ASSERT_EQUAL(200, post_pausa("{\"duracion_s\":60}").codigo);
  pedir("DELETE", "/api/pausa");
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}", nullptr), 401,
               "no_autorizado");
  TEST_ASSERT_FALSE(es_escritura("POST", "/api/prueba"));
}

void test_prueba_duraciones_fuera_de_rango_dan_422() {
  const char* const malas[] = {
      "{\"actuador\":\"ventilador\",\"duracion_s\":0}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":11}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":-5}",
      "{\"actuador\":\"atomizador_a\",\"duracion_s\":6}",
      "{\"actuador\":\"atomizador_b\",\"duracion_s\":10}",
      "{\"actuador\":\"calentador\",\"duracion_s\":6}",
      "{\"actuador\":\"calentador\",\"duracion_s\":3600}",
      // Las repeticiones suman: 2 × 3 s pasa de los 5 s del calentador.
      "{\"actuador\":\"calentador\",\"duracion_s\":3,\"repeticiones\":2}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":4,\"repeticiones\":3}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":1,\"repeticiones\":4}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":1,\"repeticiones\":0}",
  };
  for (const char* mala : malas) {
    espera_error(post_prueba(mala), 422, "prueba_invalida");
    TEST_ASSERT_FALSE_MESSAGE(prueba.activa(reloj_ms), mala);
  }
  JsonDocument d;
  deserializeJson(d, post_prueba("{\"actuador\":\"calentador\",\"duracion_s\":6}").cuerpo);
  TEST_ASSERT_EQUAL_STRING("duracion_s", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("debe estar entre 1 y 5",
                           d["error"]["detalles"][0]["motivo"].as<const char*>());
  deserializeJson(d, post_prueba("{\"duracion_s\":11,\"actuador\":\"ventilador\"}").cuerpo);
  TEST_ASSERT_EQUAL_STRING("debe estar entre 1 y 10",
                           d["error"]["detalles"][0]["motivo"].as<const char*>());
}

void test_prueba_acepta_los_limites() {
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":10}").codigo);
  reloj_ms += 10000;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"atomizador_a\",\"duracion_s\":5.0}").codigo);
  reloj_ms += 5000;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"atomizador_b\",\"duracion_s\":1}").codigo);
  reloj_ms += 1000;
  TEST_ASSERT_EQUAL(
      200, post_prueba("{\"duracion_s\":1,\"repeticiones\":3,\"actuador\":\"calentador\"}").codigo);
}

void test_prueba_con_campos_que_no_valen_da_422() {
  const char* const malas[] = {
      "{}",
      "{\"actuador\":\"ventilador\"}",
      "{\"duracion_s\":5}",
      "{\"actuador\":\"luz\",\"duracion_s\":5}",
      "{\"actuador\":7,\"duracion_s\":5}",
      "{\"actuador\":null,\"duracion_s\":5}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":2.5}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":\"5\"}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":true}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":5,\"repeticiones\":1.5}",
      "{\"actuador\":\"ventilador\",\"duracion_s\":5,\"potencia\":100}",
  };
  for (const char* mala : malas) {
    espera_error(post_prueba(mala), 422, "prueba_invalida");
    TEST_ASSERT_FALSE_MESSAGE(prueba.activa(reloj_ms), mala);
  }
}

void test_prueba_errores_de_forma() {
  espera_error(post_prueba("{no es json"), 400, "json_invalido");
  espera_error(post_prueba("[\"ventilador\"]"), 400, "json_invalido");
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}", CLAVE_PRUEBA, nullptr),
               415, "tipo_no_soportado");
  espera_error(post_prueba(std::string(CUERPO_MAXIMO + 1, ' ')), 413, "cuerpo_demasiado_grande");
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
}

void test_prueba_una_sola_a_la_vez_y_espera_entre_dos_del_mismo() {
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}").codigo);
  reloj_ms += 2000;
  // Ni del mismo actuador ni de otro.
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 409, "prueba_en_curso");
  espera_error(post_prueba("{\"actuador\":\"calentador\",\"duracion_s\":5}"), 409, "prueba_en_curso");
  TEST_ASSERT_TRUE(prueba.actuador(reloj_ms) == Actuador::Ventilador);

  // Terminada: el mismo tiene que esperar 60 s; otro puede ya.
  reloj_ms += 3000;
  Respuesta r = post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}");
  espera_error(r, 409, "espera");
  TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(), "faltan 60 s"));
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"atomizador_a\",\"duracion_s\":1}").codigo);
  reloj_ms += 59999;
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 409, "espera");
  reloj_ms += 1;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}").codigo);
}

void test_prueba_no_se_admite_bloqueado_no_instalado_ni_en_pausa() {
  foto.calentador = actuador_sin_control(false);
  espera_error(post_prueba("{\"actuador\":\"calentador\",\"duracion_s\":5}"), 409, "no_instalado");

  foto.atomizador_a.motivo = motivo::TIEMPO_MAXIMO;
  foto.atomizador_a.bloqueo_restante_s = 212;
  Respuesta r = post_prueba("{\"actuador\":\"atomizador_a\",\"duracion_s\":5}");
  espera_error(r, 409, "bloqueado");
  TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(), "faltan 212 s"));
  foto.atomizador_b.motivo = motivo::SIN_EFECTO;
  foto.atomizador_b.sin_efecto = true;
  foto.atomizador_b.bloqueo_restante_s = 1700;
  espera_error(post_prueba("{\"actuador\":\"atomizador_b\",\"duracion_s\":5}"), 409, "bloqueado");
  // El bloqueo de uno no impide probar otro.
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));

  foto.pausa_activa = true;
  foto.pausa_restante_s = 300;
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 409, "en_pausa");
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
  foto.pausa_activa = false;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}").codigo);
}

void test_prueba_de_un_atomizador_sin_agua_da_409_y_las_demas_siguen() {
  foto.deposito_instalado = true;
  foto.deposito_sin_agua = true;
  espera_error(post_prueba("{\"actuador\":\"atomizador_a\",\"duracion_s\":5}"), 409, "sin_agua");
  espera_error(post_prueba("{\"actuador\":\"atomizador_b\",\"duracion_s\":5}"), 409, "sin_agua");
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
  // El ventilador no moja: se prueba igual.
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}").codigo);
}

void test_prueba_de_un_atomizador_con_agua_o_sin_sensor_se_admite() {
  foto.deposito_instalado = true;
  foto.deposito_sin_agua = false;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"atomizador_a\",\"duracion_s\":5}").codigo);
  // Sin sensor no hay nada que mirar, diga lo que diga el resto de la foto.
  reloj_ms += 6000;  // la primera ya terminó
  foto.deposito_instalado = false;
  foto.deposito_sin_agua = true;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"atomizador_b\",\"duracion_s\":5}").codigo);
}

void test_put_ajustes_pone_la_correccion_del_sht45() {
  Respuesta r =
      put_ajustes("{\"correccion_humedad_pct\": -2.5, \"correccion_temperatura_c\": 0.4}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"calentador_instalado\":true,\"altitud_m\":0,\"co2_autocalibracion\":false,"
      "\"deposito_sensor\":false,\"sonda_sustrato\":false,\"ventilador_potencia_pct\":100,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,"
      "\"correccion_humedad_pct\":-2.5,\"correccion_temperatura_c\":0.4,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\","
      "\"salidas_activas_bajo\":[]}",
      r.cuerpo.c_str());
  TEST_ASSERT_EQUAL_DOUBLE(-2.5, ajustes.correccion_humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.4, ultimos_ajustes_guardados.correccion_temperatura_c);
  // Fuera de rango no cambia nada, ni lo que venía bien en la misma petición.
  r = put_ajustes("{\"correccion_humedad_pct\": 12, \"correccion_temperatura_c\": 1}");
  espera_error(r, 422, "ajuste_invalido");
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL_STRING("correccion_humedad_pct",
                           d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_DOUBLE(-2.5, ajustes.correccion_humedad_pct);
  TEST_ASSERT_EQUAL_DOUBLE(0.4, ajustes.correccion_temperatura_c);
  // No pide la contraseña de actualización, como los demás ajustes que no son la polaridad.
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"correccion_humedad_pct\": 0}").codigo);
}

void test_estado_publica_el_sht45_corregido_y_aparte_lo_medido() {
  foto.correccion_sht45.humedad_pct = -2.5;
  foto.correccion_sht45.temperatura_c = 0.4;
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  JsonObject sht45 = d["sensores"]["sht45"];
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 88.7, sht45["humedad_pct"].as<double>());
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 21.8, sht45["temperatura_c"].as<double>());
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 91.2, sht45["medido"]["humedad_pct"].as<double>());
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 21.4, sht45["medido"]["temperatura_c"].as<double>());
  // El lazo usa el corregido.
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 88.7, d["control"]["humedad_pct"].as<double>());
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 21.8, d["control"]["temperatura_c"].as<double>());
  // El SCD40 no se corrige.
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 88.5, d["sensores"]["scd40"]["humedad_pct"].as<double>());
}

void test_una_correccion_no_da_valores_con_el_sht45_caido() {
  foto.correccion_sht45.humedad_pct = 10;
  foto.correccion_sht45.temperatura_c = 3;
  for (int i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sht45.fallo(foto.uptime_s, CodigoFallo::SinRespuesta);
  }
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  JsonObject sht45 = d["sensores"]["sht45"];
  TEST_ASSERT_FALSE(sht45["ok"].as<bool>());
  TEST_ASSERT_TRUE(sht45["humedad_pct"].isNull());
  TEST_ASSERT_TRUE(sht45["temperatura_c"].isNull());
  TEST_ASSERT_TRUE(sht45["medido"]["humedad_pct"].isNull());
  TEST_ASSERT_TRUE(sht45["medido"]["temperatura_c"].isNull());
  TEST_ASSERT_TRUE(d["control"]["humedad_pct"].isNull());
  TEST_ASSERT_TRUE(d["control"]["temperatura_c"].isNull());
  TEST_ASSERT_EQUAL_STRING("sht45", d["fallos"][0]["sensor"].as<const char*>());
}

void test_put_ajustes_activa_el_sensor_de_nivel() {
  Respuesta r = put_ajustes("{\"deposito_sensor\": true}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"calentador_instalado\":true,\"altitud_m\":0,\"co2_autocalibracion\":false,"
      "\"deposito_sensor\":true,\"sonda_sustrato\":false,"
    "\"ventilador_potencia_pct\":100,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,\"correccion_humedad_pct\":0,\"correccion_temperatura_c\":0,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\",\"salidas_activas_bajo\":[]}",
      r.cuerpo.c_str());
  TEST_ASSERT_TRUE(ajustes.deposito_sensor);
  TEST_ASSERT_TRUE(ultimos_ajustes_guardados.deposito_sensor);
  espera_error(put_ajustes("{\"deposito_sensor\": \"si\"}"), 422, "ajuste_invalido");
  TEST_ASSERT_TRUE(ajustes.deposito_sensor);
}

void test_put_ajustes_cambia_la_potencia_del_ventilador() {
  Respuesta r = put_ajustes("{\"ventilador_potencia_pct\": 60}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"calentador_instalado\":true,\"altitud_m\":0,\"co2_autocalibracion\":false,"
      "\"deposito_sensor\":false,\"sonda_sustrato\":false,\"ventilador_potencia_pct\":60,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,\"correccion_humedad_pct\":0,\"correccion_temperatura_c\":0,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\",\"salidas_activas_bajo\":[]}",
      r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(60, ajustes.ventilador_potencia_pct);
  TEST_ASSERT_EQUAL(60, ultimos_ajustes_guardados.ventilador_potencia_pct);
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
  // Los dos extremos valen.
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"ventilador_potencia_pct\": 30}").codigo);
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"ventilador_potencia_pct\": 100}").codigo);
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"ventilador_potencia_pct\": 60}").codigo);
  TEST_ASSERT_EQUAL(4, ajustes_guardados);
}

void test_put_ajustes_rechaza_una_potencia_del_ventilador_que_no_vale() {
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"ventilador_potencia_pct\": 60}").codigo);
  // Fuera de 30–100, con un paso que no vale o con otro tipo: 422 y no cambia nada.
  const char* malos[] = {"25", "29", "0", "-30", "101", "105", "1000", "31", "62", "99",
                         "47.5", "\"60\"", "true", "null", "[60]"};
  for (const char* valor : malos) {
    std::string cuerpo = std::string("{\"ventilador_potencia_pct\": ") + valor + "}";
    Respuesta r = put_ajustes(cuerpo);
    TEST_ASSERT_EQUAL_MESSAGE(422, r.codigo, cuerpo.c_str());
    JsonDocument d;
    TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
    TEST_ASSERT_EQUAL_STRING("ajuste_invalido", d["error"]["codigo"].as<const char*>());
    TEST_ASSERT_EQUAL_STRING("ventilador_potencia_pct",
                             d["error"]["detalles"][0]["campo"].as<const char*>());
    TEST_ASSERT_EQUAL(60, ajustes.ventilador_potencia_pct);
  }
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
  JsonDocument d;
  Respuesta r = put_ajustes("{\"ventilador_potencia_pct\": 25}");
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING("debe estar entre 30 y 100",
                           d["error"]["detalles"][0]["motivo"].as<const char*>());
  r = put_ajustes("{\"ventilador_potencia_pct\": 62}");
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING("debe ser múltiplo de 5",
                           d["error"]["detalles"][0]["motivo"].as<const char*>());
  // Un cambio que mezcla un campo bueno con la potencia mala tampoco se aplica.
  espera_error(put_ajustes("{\"altitud_m\":500,\"ventilador_potencia_pct\":20}"), 422,
               "ajuste_invalido");
  TEST_ASSERT_EQUAL(0, ajustes.altitud_m);
}

void test_estado_con_el_deposito_con_agua_y_sin_agua() {
  foto.deposito_instalado = true;
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["instalado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["ok"].as<bool>());
  TEST_ASSERT_EQUAL(0, d["fallos"].size());

  foto.deposito_sin_agua = true;
  foto.deposito_sin_agua_desde_s = 86000;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["ok"].is<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["deposito"]["ok"].as<bool>());
  TEST_ASSERT_EQUAL(1, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("deposito", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_agua", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(
      "El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo",
      d["fallos"][0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL(86000, d["fallos"][0]["desde_s"].as<int>());

  // Sin sensor, ni fallo ni nada que decir del agua.
  foto.deposito_instalado = false;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_FALSE(d["sensores"]["deposito"]["instalado"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["deposito"]["ok"].isNull());
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
}

void test_put_ajustes_activa_la_sonda_del_sustrato() {
  Respuesta r = put_ajustes("{\"sonda_sustrato\": true}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"calentador_instalado\":true,\"altitud_m\":0,\"co2_autocalibracion\":false,"
      "\"deposito_sensor\":false,\"sonda_sustrato\":true,"
    "\"ventilador_potencia_pct\":100,\"atomizadores_autoajuste\":true,\"atomizadores_rafaga_s\":30,\"atomizadores_reposo_s\":90,\"correccion_humedad_pct\":0,\"correccion_temperatura_c\":0,\"correccion_sustrato_c\":0,\"correccion_humedad_2_pct\":0,\"correccion_temperatura_2_c\":0,\"sonda_sustrato_en\":\"sustrato\",\"salidas_activas_bajo\":[]}",
      r.cuerpo.c_str());
  TEST_ASSERT_TRUE(ajustes.sonda_sustrato);
  TEST_ASSERT_TRUE(ultimos_ajustes_guardados.sonda_sustrato);
  espera_error(put_ajustes("{\"sonda_sustrato\": 1}"), 422, "ajuste_invalido");
  TEST_ASSERT_TRUE(ajustes.sonda_sustrato);
}

void test_estado_sin_sonda_del_sustrato_no_trae_el_grupo() {
  // Con el ajuste apagado /api/estado es el de antes, aunque la foto traiga restos.
  foto.sustrato_instalada = false;
  foto.sustrato = SeguimientoSensor(0);
  foto.sustrato.lectura_valida(86410);
  foto.sustrato_c = 27.5;
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"].isUnbound());
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
  // Y una sonda que «falla» sin estar instalada tampoco sale en los fallos.
  foto.sustrato = SeguimientoSensor(0);
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"].isUnbound());
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
}

void test_estado_con_la_sonda_del_sustrato_leyendo() {
  foto.sustrato_instalada = true;
  foto.sustrato = SeguimientoSensor(0);
  foto.sustrato.lectura_valida(86408);
  foto.sustrato_c = 24.5625;
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"deposito\":{\"instalado\":false,\"ok\":null},"
      "\"sustrato\":{\"ok\":true,\"temperatura_c\":24.5625,\"edad_s\":4,"
      "\"medido\":{\"temperatura_c\":24.5625}}},"
      "\"control\":{\"temperatura_c\":21.4,\"humedad_pct\":91.2,\"co2_ppm\":734},"));
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
}

// El segundo sensor de clima: su grupo, con la corrección sumada, y sin tocar lo que usa el lazo.
void test_estado_con_el_segundo_sensor_de_clima() {
  const Respuesta sin = pedir("GET", "/api/estado");
  TEST_ASSERT_NULL(std::strstr(sin.cuerpo.c_str(), "clima_2"));
  JsonDocument antes;
  deserializeJson(antes, sin.cuerpo);

  foto.clima_2.instalado = true;
  foto.clima_2.modelo = ModeloClima::Sht31;
  foto.clima_2.sitio = SitioClima::Caja;
  foto.clima_2_direccion = 0x45;
  foto.seguimiento_clima_2 = SeguimientoSensor(0);
  foto.seguimiento_clima_2.lectura_valida(86408);
  // Dice otra cosa que el principal: 12 puntos menos de humedad y 4 °C más.
  foto.lectura_clima_2.temperatura_c = 25.4;
  foto.lectura_clima_2.humedad_pct = 79.2;
  foto.correccion_clima_2.humedad_pct = -1.5;
  foto.correccion_clima_2.temperatura_c = 0.3;
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"clima_2\":{\"modelo\":\"sht31\",\"sitio\":\"caja\",\"ok\":true,"
      "\"temperatura_c\":25.7,\"humedad_pct\":77.7,\"edad_s\":4,"
      "\"medido\":{\"temperatura_c\":25.4,\"humedad_pct\":79.2}},\"scd40\":{"));
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
  // Discrepante o no, `control`, el principal y los actuadores son los de antes.
  for (const char* grupo : {"control", "actuadores"}) {
    TEST_ASSERT_EQUAL_STRING_MESSAGE(antes[grupo].as<std::string>().c_str(),
                                     d[grupo].as<std::string>().c_str(), grupo);
  }
  TEST_ASSERT_EQUAL_STRING(antes["sensores"]["sht45"].as<std::string>().c_str(),
                           d["sensores"]["sht45"].as<std::string>().c_str());

  // Caído: null, nunca su último valor, y un aviso que tampoco cambia nada de eso.
  for (int i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.seguimiento_clima_2.fallo(86410, CodigoFallo::SinRespuesta);
  }
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_FALSE(d["sensores"]["clima_2"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["clima_2"]["humedad_pct"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["clima_2"]["medido"]["temperatura_c"].isNull());
  TEST_ASSERT_EQUAL(1, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("clima_2", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_respuesta", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El segundo sensor de clima (SHT31) no responde en 0x45",
                           d["fallos"][0]["mensaje"].as<const char*>());
  for (const char* grupo : {"control", "actuadores"}) {
    TEST_ASSERT_EQUAL_STRING_MESSAGE(antes[grupo].as<std::string>().c_str(),
                                     d[grupo].as<std::string>().c_str(), grupo);
  }
}

// El grupo `aire_exterior`: solo con el segundo sensor declarado fuera, con lo que comparó el lazo.
void test_estado_con_el_aire_exterior() {
  TEST_ASSERT_NULL(std::strstr(pedir("GET", "/api/estado").cuerpo.c_str(), "aire_exterior"));
  foto.clima_2.instalado = true;
  foto.clima_2.modelo = ModeloClima::Sht31;
  foto.clima_2.sitio = SitioClima::Caja;
  // Dentro de la caja no es el aire de fuera: no hay grupo.
  TEST_ASSERT_NULL(std::strstr(pedir("GET", "/api/estado").cuerpo.c_str(), "aire_exterior"));

  foto.clima_2.sitio = SitioClima::Exterior;
  foto.aire_exterior.hay = true;
  foto.aire_exterior.humedad_absoluta_g_m3 = 14.04;
  foto.aire_exterior.interior_humedad_absoluta_g_m3 = 11.96;
  foto.aire_exterior.ventilar_seca = false;
  foto.aire_exterior.ventilar_enfria = true;
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"aire_exterior\":{\"ok\":true,\"humedad_absoluta_g_m3\":14,"
      "\"interior_humedad_absoluta_g_m3\":12,\"ventilar_seca\":false,"
      "\"ventilar_enfria\":true}"));

  // Sin comparación (el de fuera o el principal sin lecturas): todo a null.
  foto.aire_exterior = EstadoExterior();
  r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"aire_exterior\":{\"ok\":false,\"humedad_absoluta_g_m3\":null,"
      "\"interior_humedad_absoluta_g_m3\":null,\"ventilar_seca\":null,"
      "\"ventilar_enfria\":null}"));
}

// El grupo `desacuerdo_clima`: solo con el segundo sensor declarado dentro de la caja, con lo que
// comparó el lazo.
void test_estado_con_el_desacuerdo_de_los_sensores_de_clima() {
  TEST_ASSERT_NULL(std::strstr(pedir("GET", "/api/estado").cuerpo.c_str(), "desacuerdo_clima"));
  foto.clima_2.instalado = true;
  foto.clima_2.modelo = ModeloClima::Sht31;
  foto.clima_2.sitio = SitioClima::Exterior;
  // Fuera de la caja mide otro aire: no hay grupo.
  TEST_ASSERT_NULL(std::strstr(pedir("GET", "/api/estado").cuerpo.c_str(), "desacuerdo_clima"));

  foto.clima_2.sitio = SitioClima::Caja;
  foto.desacuerdo_clima.hay = true;
  foto.desacuerdo_clima.humedad.en_desacuerdo = true;
  foto.desacuerdo_clima.humedad.diferencia = 8.24f;
  foto.desacuerdo_clima.humedad.umbral = 4.5;
  foto.desacuerdo_clima.humedad.frena = true;
  foto.desacuerdo_clima.temperatura.diferencia = -0.31f;
  foto.desacuerdo_clima.temperatura.umbral = 1.0;
  foto.atomizador_a.motivo = motivo::SENSORES_EN_DESACUERDO;
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"desacuerdo_clima\":{\"ok\":true,"
      "\"humedad\":{\"en_desacuerdo\":true,\"diferencia_pct\":8.2,\"umbral_pct\":4.5,"
      "\"frena\":true},"
      "\"temperatura\":{\"en_desacuerdo\":false,\"diferencia_c\":-0.3,\"umbral_c\":1,"
      "\"frena\":false}}"));
  TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(), "\"motivo\":\"sensores_en_desacuerdo\""));

  // Sin comparación (uno de los dos sin lecturas): todo a null.
  foto.desacuerdo_clima = EstadoDesacuerdo();
  r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"desacuerdo_clima\":{\"ok\":false,"
      "\"humedad\":{\"en_desacuerdo\":null,\"diferencia_pct\":null,\"umbral_pct\":null,"
      "\"frena\":null},"
      "\"temperatura\":{\"en_desacuerdo\":null,\"diferencia_c\":null,\"umbral_c\":null,"
      "\"frena\":null}}"));
}

// GET /api/historial lleva sus dos columnas solo en la caja que lo declara.
void test_historial_con_el_segundo_sensor_de_clima() {
  llenar_historial(2);
  TEST_ASSERT_NULL(std::strstr(pedir_historial().cuerpo.c_str(), "clima_2"));
  entorno.historial_clima_2 = true;
  const Respuesta r = pedir_historial();
  entorno.historial_clima_2 = false;
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(), "\"calentador\",\"clima_2_temperatura_c\",\"clima_2_humedad_pct\"]"));
  TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(), ",null,null]"));
}

void test_estado_sin_sensor_de_luz_es_el_de_antes() {
  // Un seguimiento que «falla» sin haberse encontrado el sensor no cuenta.
  foto.bh1750_instalado = false;
  foto.bh1750 = SeguimientoSensor(0);
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["bh1750"].isUnbound());
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
}

void test_estado_con_el_sensor_de_luz() {
  foto.bh1750_instalado = true;
  foto.bh1750_direccion = 0x5C;
  foto.bh1750 = SeguimientoSensor(0);
  foto.bh1750.lectura_valida(86409);
  foto.luz_lux = 1234.2;
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(), "\"bh1750\":{\"ok\":true,\"luz_lux\":1234.2,\"edad_s\":3}},\"control\":{"));
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(0, d["fallos"].size());
  // Solo informa: no entra en lo que usa el lazo.
  TEST_ASSERT_TRUE(d["control"]["luz_lux"].isUnbound());

  // Caído: null, nunca el último valor, y un aviso que no cambia los actuadores.
  const std::string antes = d["actuadores"].as<std::string>();
  for (int i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.bh1750.fallo(86410, CodigoFallo::SinRespuesta);
  }
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_FALSE(d["sensores"]["bh1750"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["bh1750"]["luz_lux"].isNull());
  TEST_ASSERT_EQUAL(1, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("bh1750", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_respuesta", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El BH1750 no responde en 0x5C", d["fallos"][0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(antes.c_str(), d["actuadores"].as<std::string>().c_str());
}

// Una sonda de suelo que lleva `medidas` ráfagas a esa tensión, la última en ese segundo.
SondaSuelo sonda_suelo(int mv, uint32_t ultima_s, const CalibracionSuelo& cal, int medidas = 1) {
  SondaSuelo s;
  s.calibrar(cal, 0);
  for (int m = medidas - 1; m >= 0; m--) {
    const uint32_t seg = ultima_s - 5 * m;
    for (int i = 0; i < suelo::MUESTRAS; i++) {
      if (s.atender(true, seg * 1000 + i * suelo::MUESTRA_MS, seg)) s.muestra(mv, seg);
    }
  }
  return s;
}

void test_estado_con_las_sondas_de_suelo() {
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["suelo_1"].isUnbound());
  const std::string antes = d["actuadores"].as<std::string>();

  foto.suelo[0] = sonda_suelo(2000, 86409, {2700, 1300});
  foto.suelo[1] = sonda_suelo(1900, 86409, CalibracionSuelo());
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"suelo_1\":{\"ok\":true,\"humedad_pct\":50,\"edad_s\":3,\"calibrada\":true,\"lectura_mv\":2000},"
      "\"suelo_2\":{\"ok\":true,\"humedad_pct\":null,\"edad_s\":3,\"calibrada\":false,\"lectura_mv\":1900}},"
      "\"control\":{"));
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(0, d["fallos"].size());

  // Suelta y con una lectura imposible: sin porcentaje, con su fallo y sin tocar los actuadores.
  foto.suelo[0] = sonda_suelo(142, 86410, {2700, 1300}, 3);
  foto.suelo[1] = sonda_suelo(700, 86410, {2700, 1300}, 3);
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_FALSE(d["sensores"]["suelo_1"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["suelo_1"]["humedad_pct"].isNull());
  TEST_ASSERT_EQUAL(142, d["sensores"]["suelo_1"]["lectura_mv"].as<int>());
  TEST_ASSERT_TRUE(d["sensores"]["suelo_2"]["humedad_pct"].isNull());
  TEST_ASSERT_EQUAL(2, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("suelo_1", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_respuesta", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(
      "La sonda de humedad del suelo 1 no responde: revisa el cable y la alimentación",
      d["fallos"][0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("suelo_2", d["fallos"][1]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("fuera_de_rango", d["fallos"][1]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(antes.c_str(), d["actuadores"].as<std::string>().c_str());
}

Respuesta put_suelo(const char* cuerpo, const char* autorizacion = "Bearer clave-de-la-caja") {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/calibracion/suelo";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = p.cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

void test_calibrar_las_sondas_de_suelo() {
  const char* BUENA = "{\"suelo_1\":{\"seco_mv\":2700,\"mojado_mv\":1300}}";
  foto.suelo[0] = sonda_suelo(2700, 86409, CalibracionSuelo());
  TEST_ASSERT_EQUAL_STRING("{\"suelo_1\":null,\"suelo_2\":null}",
                           pedir("GET", "/api/calibracion/suelo").cuerpo.c_str());
  // Siempre con la contraseña, esté o no protegida la API, y antes de mirar el cuerpo.
  espera_error(put_suelo("nada", nullptr), 401, "no_autorizado");
  espera_error(put_suelo(BUENA, "Bearer otra"), 401, "no_autorizado");
  espera_error(put_suelo("{\"suelo_1\":{\"seco_mv\":2700}}"), 422, "calibracion_invalida");
  espera_error(put_suelo("{\"suelo_2\":{\"seco_mv\":2700,\"mojado_mv\":1300}}"), 409, "no_instalado");
  TEST_ASSERT_EQUAL(0, suelos_guardados);
  suelo_guardado_ok = false;
  espera_error(put_suelo(BUENA), 500, "error_interno");
  TEST_ASSERT_FALSE(calibraciones_suelo.sondas[0].hecha());
  suelo_guardado_ok = true;

  Respuesta r = put_suelo(BUENA);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"suelo_1\":{\"seco_mv\":2700,\"mojado_mv\":1300},\"suelo_2\":null}",
                           r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1300, calibraciones_suelo.sondas[0].mojado_mv);
  // Repetirla no escribe en la NVS.
  const int guardados_antes = suelos_guardados;
  TEST_ASSERT_EQUAL(200, put_suelo(BUENA).codigo);
  TEST_ASSERT_EQUAL(guardados_antes, suelos_guardados);
  // Borrarla vale aunque la sonda ya no esté.
  foto.suelo[0] = SondaSuelo();
  TEST_ASSERT_EQUAL(200, put_suelo("{\"suelo_1\":null}").codigo);
  TEST_ASSERT_FALSE(calibraciones_suelo.sondas[0].hecha());

  entorno.clave_actualizacion.clear();
  espera_error(put_suelo(BUENA), 403, "calibracion_protegida");
  espera_error(pedir("POST", "/api/calibracion/suelo"), 405, "metodo_no_permitido");
}

// Una caja con el riego montado y, si se pide, bloqueado.
void montar_riego(bool bloqueado) {
  foto.cuantas_extras = 1;
  foto.extras[0].id = "bomba_riego";
  foto.extras[0].funcion = Funcion::Riego;
  foto.extras[0].estado = EstadoActuador();
  foto.hay_riego = true;
  RiegoGuardado guardado;
  if (bloqueado) guardado.causa = CausaRiego::SinEfecto;
  foto.riego = BombaRiego();
  foto.riego.restaurar(guardado, 0);
}

Respuesta post_con_clave(const char* ruta, const char* cuerpo, const char* autorizacion) {
  Peticion p;
  p.metodo = "POST";
  p.ruta = ruta;
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = p.cuerpo.size();
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  entorno.clave_actualizacion = "clave-de-la-caja";
  return atender(p, entorno);
}

void test_quitar_el_bloqueo_del_riego() {
  const char* RUTA = "/api/riego/desbloquear";
  const char* CLAVE = "Bearer clave-de-la-caja";
  static bool se_guarda;
  static int veces;
  se_guarda = false;
  veces = 0;
  entorno.desbloquear_riego = [] {
    veces++;
    if (se_guarda) foto.riego.desbloquear();
    return se_guarda;
  };
  espera_error(post_con_clave(RUTA, "", CLAVE), 409, "sin_riego");
  montar_riego(true);
  // Siempre con la contraseña de actualización, también sin el token de las escrituras.
  espera_error(post_con_clave(RUTA, "", nullptr), 401, "no_autorizado");
  espera_error(post_con_clave(RUTA, "", "Bearer otra"), 401, "no_autorizado");
  espera_error(post_con_clave(RUTA, "{\"x\":1}", CLAVE), 422, "desbloqueo_invalido");
  TEST_ASSERT_EQUAL(0, veces);
  espera_error(post_con_clave(RUTA, "", CLAVE), 500, "error_interno");
  TEST_ASSERT_TRUE(foto.riego.bloqueada());
  se_guarda = true;
  Respuesta r = post_con_clave(RUTA, "{}", CLAVE);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"estado\":\"reposo\""));
  // Sin bloqueo no hace nada.
  TEST_ASSERT_EQUAL(200, post_con_clave(RUTA, "", CLAVE).codigo);
  TEST_ASSERT_EQUAL(2, veces);
  espera_error(pedir("GET", RUTA), 405, "metodo_no_permitido");
  entorno.clave_actualizacion.clear();
  espera_error(pedir("POST", RUTA), 403, "riego_protegido");
}

void test_probar_el_riego_con_sus_salvaguardas() {
  const char* CLAVE = "Bearer clave-de-la-caja";
  const char* CINCO = "{\"actuador\":\"bomba_riego\",\"duracion_s\":5}";
  montar_riego(true);
  espera_error(post_con_clave("/api/prueba", CINCO, CLAVE), 409, "riego_bloqueado");
  montar_riego(false);
  espera_error(post_con_clave("/api/prueba", "{\"actuador\":\"bomba_riego\",\"duracion_s\":6}", CLAVE),
               422, "prueba_invalida");
  foto.deposito_instalado = true;
  foto.deposito_sin_agua = true;
  espera_error(post_con_clave("/api/prueba", CINCO, CLAVE), 409, "sin_agua");
  foto.deposito_sin_agua = false;
  foto.bandeja_instalada = true;
  foto.bandeja_con_agua = true;
  espera_error(post_con_clave("/api/prueba", CINCO, CLAVE), 409, "bandeja_con_agua");
  foto.bandeja_con_agua = false;
  RiegoGuardado gastado;
  gastado.segundos = 596;
  foto.riego.restaurar(gastado, 0);
  espera_error(post_con_clave("/api/prueba", CINCO, CLAVE), 409, "tope_diario");
  gastado.segundos = 595;
  foto.riego.restaurar(gastado, 0);
  TEST_ASSERT_EQUAL(200, post_con_clave("/api/prueba", CINCO, CLAVE).codigo);
}

void test_probar_el_deshumidificador() {
  const char* CLAVE = "Bearer clave-de-la-caja";
  foto.cuantas_extras = 1;
  foto.extras[0].id = "deshumidificador";
  foto.extras[0].funcion = Funcion::Secado;
  foto.extras[0].estado = EstadoActuador();
  const char* UNO = "{\"actuador\":\"deshumidificador\",\"duracion_s\":1}";
  // Dos encendidos seguidos no: su compresor necesita descansar.
  espera_error(post_con_clave("/api/prueba",
                              "{\"actuador\":\"deshumidificador\",\"duracion_s\":1,\"repeticiones\":2}",
                              CLAVE),
               422, "prueba_invalida");
  foto.extras[0].estado.bloqueo_restante_s = 100;
  espera_error(post_con_clave("/api/prueba", UNO, CLAVE), 409, "bloqueado");
  foto.extras[0].estado.bloqueo_restante_s = 0;
  foto.atomizador_b.encendido = true;
  espera_error(post_con_clave("/api/prueba", UNO, CLAVE), 409, "con_niebla");
  foto.atomizador_b.encendido = false;
  TEST_ASSERT_EQUAL(200, post_con_clave("/api/prueba", UNO, CLAVE).codigo);
  // No tiene modo manual.
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/manual";
  p.cuerpo = "{\"deshumidificador\":\"encendido\"}";
  p.longitud_cuerpo = p.cuerpo.size();
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.tiene_autorizacion = true;
  p.autorizacion = CLAVE;
  TEST_ASSERT_EQUAL(422, atender(p, entorno).codigo);
}

void test_probar_la_valvula_de_co2() {
  const char* CLAVE = "Bearer clave-de-la-caja";
  foto.cuantas_extras = 1;
  foto.extras[0].id = "valvula";
  foto.extras[0].funcion = Funcion::Co2;
  foto.extras[0].estado = EstadoActuador();
  foto.hay_co2 = true;
  const char* DOS = "{\"actuador\":\"valvula\",\"duracion_s\":2}";
  espera_error(post_con_clave("/api/prueba", "{\"actuador\":\"valvula\",\"duracion_s\":3}", CLAVE), 422,
               "prueba_invalida");
  espera_error(post_con_clave("/api/prueba",
                              "{\"actuador\":\"valvula\",\"duracion_s\":1,\"repeticiones\":2}", CLAVE),
               422, "prueba_invalida");
  foto.co2_ventila = true;
  espera_error(post_con_clave("/api/prueba", DOS, CLAVE), 409, "ventilando");
  foto.co2_ventila = false;
  foto.co2_param.max_dia_s = 1;
  espera_error(post_con_clave("/api/prueba", DOS, CLAVE), 409, "tope_diario");
  foto.co2_param.max_dia_s = 600;
  foto.extras[0].estado.bloqueo_restante_s = 100;
  espera_error(post_con_clave("/api/prueba", DOS, CLAVE), 409, "bloqueado");
  foto.extras[0].estado.bloqueo_restante_s = 0;
  Co2Guardado bloqueo;
  bloqueo.causa = CausaCo2::SinEfecto;
  foto.co2.restaurar(bloqueo, 0);
  espera_error(post_con_clave("/api/prueba", DOS, CLAVE), 409, "co2_bloqueado");
  foto.co2.restaurar(Co2Guardado(), 0);
  TEST_ASSERT_EQUAL(200, post_con_clave("/api/prueba", DOS, CLAVE).codigo);
  // No tiene modo manual.
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/manual";
  p.cuerpo = "{\"valvula\":\"encendido\"}";
  p.longitud_cuerpo = p.cuerpo.size();
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.tiene_autorizacion = true;
  p.autorizacion = CLAVE;
  TEST_ASSERT_EQUAL(422, atender(p, entorno).codigo);
}

void test_desbloquear_el_co2() {
  const char* CLAVE = "Bearer clave-de-la-caja";
  const char* RUTA = "/api/co2/desbloquear";
  espera_error(post_con_clave(RUTA, "{}", CLAVE), 409, "sin_co2");
  foto.hay_co2 = true;
  Co2Guardado bloqueo;
  bloqueo.causa = CausaCo2::SinEfecto;
  foto.co2.restaurar(bloqueo, 0);
  espera_error(post_con_clave(RUTA, "{}", "Bearer otra"), 401, "no_autorizado");
  espera_error(post_con_clave(RUTA, "{\"a\":1}", CLAVE), 422, "desbloqueo_invalido");
  entorno.desbloquear_co2 = []() { return false; };
  TEST_ASSERT_EQUAL(500, post_con_clave(RUTA, "{}", CLAVE).codigo);
  TEST_ASSERT_TRUE(foto.co2.bloqueada());
  entorno.desbloquear_co2 = []() {
    foto.co2.desbloquear();
    return true;
  };
  TEST_ASSERT_EQUAL(200, post_con_clave(RUTA, "{}", CLAVE).codigo);
  TEST_ASSERT_FALSE(foto.co2.bloqueada());
  entorno.clave_actualizacion.clear();
  espera_error(pedir("POST", RUTA), 403, "co2_protegido");
}

void test_probar_el_aparato_de_frio() {
  const char* CLAVE = "Bearer clave-de-la-caja";
  foto.cuantas_extras = 2;
  foto.extras[0].id = "frio";
  foto.extras[0].funcion = Funcion::Frio;
  foto.extras[0].estado = EstadoActuador();
  foto.extras[1].id = "calentador_b";
  foto.extras[1].funcion = Funcion::Calor;
  foto.extras[1].estado = EstadoActuador();
  const char* UNO = "{\"actuador\":\"frio\",\"duracion_s\":1}";
  espera_error(post_con_clave("/api/prueba",
                              "{\"actuador\":\"frio\",\"duracion_s\":1,\"repeticiones\":2}", CLAVE),
               422, "prueba_invalida");
  espera_error(post_con_clave("/api/prueba", "{\"actuador\":\"frio\",\"duracion_s\":6}", CLAVE), 422,
               "prueba_invalida");
  foto.extras[0].estado.bloqueo_restante_s = 100;
  espera_error(post_con_clave("/api/prueba", UNO, CLAVE), 409, "bloqueado");
  foto.extras[0].estado.bloqueo_restante_s = 0;
  foto.calentador.encendido = true;
  espera_error(post_con_clave("/api/prueba", UNO, CLAVE), 409, "con_calor");
  foto.calentador.encendido = false;
  foto.extras[1].estado.encendido = true;
  espera_error(post_con_clave("/api/prueba", UNO, CLAVE), 409, "con_calor");
  foto.extras[1].estado.encendido = false;
  TEST_ASSERT_EQUAL(200, post_con_clave("/api/prueba", UNO, CLAVE).codigo);
  // No tiene modo manual.
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/manual";
  p.cuerpo = "{\"frio\":\"encendido\"}";
  p.longitud_cuerpo = p.cuerpo.size();
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.tiene_autorizacion = true;
  p.autorizacion = CLAVE;
  TEST_ASSERT_EQUAL(422, atender(p, entorno).codigo);
}

void test_el_riego_no_entra_en_el_modo_manual() {
  montar_riego(false);
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/manual";
  p.cuerpo = "{\"bomba_riego\":\"encendido\"}";
  p.longitud_cuerpo = p.cuerpo.size();
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.tiene_autorizacion = true;
  p.autorizacion = "Bearer clave-de-la-caja";
  entorno.clave_actualizacion = "clave-de-la-caja";
  TEST_ASSERT_EQUAL(422, atender(p, entorno).codigo);
}

FotoAgua sonda_agua(uint8_t direccion, double valor, int puntos) {
  FotoAgua f;
  f.instalada = true;
  f.direccion = direccion;
  f.seguimiento = SeguimientoSensor(0, agua::EDAD_MAXIMA_AGUA_S);
  f.seguimiento.lectura_valida(86400);
  f.valor = valor;
  f.hay_puntos = true;
  f.puntos = puntos;
  return f;
}

void test_estado_con_las_sondas_del_agua() {
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["ph"].isUnbound());
  TEST_ASSERT_TRUE(d["sensores"]["ec"].isUnbound());
  const std::string antes = d["actuadores"].as<std::string>();

  foto.agua[0] = sonda_agua(0x63, 6.02, 3);
  foto.agua[0].compensada = true;
  foto.agua[0].compensacion_c = 18.44;
  foto.agua[1] = sonda_agua(0x64, 1413.3, 0);
  foto.agua[1].hay_puntos = false;
  Respuesta r = pedir("GET", "/api/estado");
  TEST_ASSERT_NOT_NULL(std::strstr(
      r.cuerpo.c_str(),
      "\"ph\":{\"ok\":true,\"ph\":6.02,\"edad_s\":12,\"puntos_calibracion\":3,\"compensacion_c\":18.44},"
      "\"ec\":{\"ok\":true,\"ec_us_cm\":1413.3,\"edad_s\":12,\"puntos_calibracion\":null,"
      "\"compensacion_c\":null}},\"control\":{"));

  for (int i = 0; i < 3; i++) foto.agua[0].seguimiento.fallo(86405, CodigoFallo::SinRespuesta);
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["ph"]["ph"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["ph"]["compensacion_c"].isNull());
  TEST_ASSERT_EQUAL(1, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("ph", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("El sensor de pH no responde en 0x63",
                           d["fallos"][0]["mensaje"].as<const char*>());
  // Ningún actuador las mira.
  TEST_ASSERT_EQUAL_STRING(antes.c_str(), d["actuadores"].as<std::string>().c_str());
}

Respuesta post_agua(const char* cuerpo, const char* autorizacion = "Bearer clave-de-la-caja") {
  Peticion p;
  p.metodo = "POST";
  p.ruta = "/api/calibracion/agua";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = p.cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

void test_calibrar_las_sondas_del_agua() {
  const char* MEDIO = "{\"sonda\":\"ph\",\"punto\":\"medio\"}";
  const char* BAJO = "{\"sonda\":\"ph\",\"punto\":\"bajo\",\"valor\":4.01}";
  TEST_ASSERT_EQUAL_STRING("{\"ph\":null,\"ec\":null}",
                           pedir("GET", "/api/calibracion/agua").cuerpo.c_str());
  // Siempre con la contraseña, y antes de mirar el cuerpo.
  espera_error(post_agua("nada", nullptr), 401, "no_autorizado");
  espera_error(post_agua(MEDIO, "Bearer otra"), 401, "no_autorizado");
  espera_error(post_agua("{\"sonda\":\"ph\"}"), 422, "calibracion_invalida");
  espera_error(post_agua(MEDIO), 409, "no_instalado");

  foto.agua[0] = sonda_agua(0x63, 6.5, 0);
  espera_error(post_agua(BAJO), 409, "falta_punto_medio");
  agua_preparada = false;
  espera_error(post_agua(MEDIO), 409, "no_preparado");
  agua_preparada = true;
  TEST_ASSERT_EQUAL(0, calibraciones_agua.size());

  Respuesta r = post_agua(MEDIO);
  TEST_ASSERT_EQUAL(202, r.codigo);
  TEST_ASSERT_EQUAL(1, calibraciones_agua.size());
  foto.agua[0].calibrando = true;
  espera_error(post_agua(MEDIO), 409, "no_preparado");
  foto.agua[0].calibrando = false;
  foto.agua[0].puntos = 1;
  foto.agua[0].resultado = ResultadoCalibracionAgua::Hecha;
  TEST_ASSERT_EQUAL_STRING("{\"ph\":{\"puntos\":1,\"en_curso\":false,\"ultima\":{\"punto\":\"medio\","
                           "\"resultado\":\"hecha\"}},\"ec\":null}",
                           pedir("GET", "/api/calibracion/agua").cuerpo.c_str());
  TEST_ASSERT_EQUAL(202, post_agua(BAJO).codigo);
  TEST_ASSERT_DOUBLE_WITHIN(1e-5, 4.01, calibraciones_agua[1].valor);

  entorno.clave_actualizacion.clear();
  espera_error(post_agua(MEDIO), 403, "calibracion_protegida");
  espera_error(pedir("DELETE", "/api/calibracion/agua"), 405, "metodo_no_permitido");
}

void test_put_ajustes_pone_la_correccion_de_la_sonda_del_sustrato() {
  Respuesta r = put_ajustes("{\"correccion_sustrato_c\": 4.3}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(), "\"correccion_sustrato_c\":4.3,"));
  TEST_ASSERT_EQUAL_DOUBLE(4.3, ajustes.correccion_sustrato_c);
  TEST_ASSERT_EQUAL_DOUBLE(4.3, ultimos_ajustes_guardados.correccion_sustrato_c);
  // Fuera de rango o con dos decimales, 422 como las del SHT45, y no cambia nada.
  r = put_ajustes("{\"correccion_sustrato_c\": 10.5, \"altitud_m\": 300}");
  espera_error(r, 422, "ajuste_invalido");
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL_STRING("correccion_sustrato_c",
                           d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("debe estar entre -10 y 10",
                           d["error"]["detalles"][0]["motivo"].as<const char*>());
  espera_error(put_ajustes("{\"correccion_sustrato_c\": -4.35}"), 422, "ajuste_invalido");
  TEST_ASSERT_EQUAL_DOUBLE(4.3, ajustes.correccion_sustrato_c);
  TEST_ASSERT_EQUAL(0, ajustes.altitud_m);
}

void test_estado_publica_la_sonda_del_sustrato_corregida_y_aparte_lo_medido() {
  JsonDocument sin_correccion;
  foto.sustrato_instalada = true;
  foto.sustrato = SeguimientoSensor(0);
  foto.sustrato.lectura_valida(86408);
  foto.sustrato_c = 20.0625;
  deserializeJson(sin_correccion, pedir("GET", "/api/estado").cuerpo);

  foto.correccion_sustrato_c = 4.3;
  Respuesta r = pedir("GET", "/api/estado");
  // Cuatro decimales como mucho, sin ruido binario.
  TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(),
                                   "\"sustrato\":{\"ok\":true,\"temperatura_c\":24.3625,"
                                   "\"edad_s\":4,\"medido\":{\"temperatura_c\":20.0625}}"));
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  // La sonda solo informa: ni los actuadores ni lo que usa el lazo cambian.
  TEST_ASSERT_TRUE(d["actuadores"] == sin_correccion["actuadores"]);
  TEST_ASSERT_TRUE(d["control"] == sin_correccion["control"]);
  TEST_ASSERT_TRUE(d["sensores"]["sht45"] == sin_correccion["sensores"]["sht45"]);

  // Caída: null en las dos, nunca la última lectura ni la corrección sola.
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sustrato.fallo(86409, CodigoFallo::SinRespuesta);
  }
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["temperatura_c"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["medido"]["temperatura_c"].isNull());
}

void test_estado_con_la_sonda_del_sustrato_caida_avisa_y_no_toca_los_actuadores() {
  // Los actuadores, tal como los deja el lazo con todo en orden.
  foto.atomizador_a.encendido = true;
  foto.atomizador_a.motivo = motivo::BAJO_CONSIGNA;
  foto.atomizador_a.encendido_s = 12;
  foto.calentador.encendido = true;
  foto.calentador.motivo = motivo::BAJO_CONSIGNA;
  JsonDocument sin_sonda;
  deserializeJson(sin_sonda, pedir("GET", "/api/estado").cuerpo);

  foto.sustrato_instalada = true;
  foto.sustrato = SeguimientoSensor(0);
  foto.sustrato.lectura_valida(86300);
  foto.sustrato_c = 26.0;
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sustrato.fallo(86350, CodigoFallo::SinRespuesta);
  }
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_FALSE(d["sensores"]["sustrato"]["ok"].as<bool>());
  // Null, nunca la última lectura.
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["temperatura_c"].isNull());
  TEST_ASSERT_EQUAL(112, d["sensores"]["sustrato"]["edad_s"].as<int>());
  TEST_ASSERT_EQUAL(1, d["fallos"].size());
  TEST_ASSERT_EQUAL_STRING("sustrato", d["fallos"][0]["sensor"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("sin_respuesta", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(
      "La sonda del sustrato no responde: revisa el cable y la resistencia de 4,7 kΩ",
      d["fallos"][0]["mensaje"].as<const char*>());
  TEST_ASSERT_EQUAL(86350, d["fallos"][0]["desde_s"].as<int>());
  // Ni los actuadores ni lo que usa el lazo cambian por la sonda.
  TEST_ASSERT_TRUE(d["actuadores"] == sin_sonda["actuadores"]);
  TEST_ASSERT_TRUE(d["control"] == sin_sonda["control"]);
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["ok"].as<bool>());

  // Los 85 °C de arranque, repetidos: fuera de rango.
  foto.sustrato = SeguimientoSensor(0);
  for (uint8_t i = 0; i < FALLOS_SEGUIDOS_PARA_CAIDO; i++) {
    foto.sustrato.fallo(86400, CodigoFallo::FueraDeRango);
  }
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["sensores"]["sustrato"]["edad_s"].isNull());
  TEST_ASSERT_EQUAL_STRING("fuera_de_rango", d["fallos"][0]["codigo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(
      "La sonda del sustrato da valores imposibles: revisa su alimentación",
      d["fallos"][0]["mensaje"].as<const char*>());
}

void test_pausar_corta_la_prueba_en_curso() {
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"calentador\",\"duracion_s\":5}").codigo);
  reloj_ms += 1000;
  TEST_ASSERT_EQUAL(200, post_pausa("{\"duracion_s\":60}").codigo);
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
  TEST_ASSERT_FALSE(prueba.encendida(reloj_ms));
}

void test_prueba_con_otros_metodos_da_405_y_mientras_arranca_503() {
  const char* const metodos[] = {"GET", "PUT", "DELETE", "PATCH"};
  for (const char* metodo : metodos) {
    Respuesta r = pedir(metodo, "/api/prueba");
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("POST", r.allow.c_str());
  }
  espera_error(pedir("POST", "/api/prueba/"), 404, "no_encontrado");
  entorno.prueba = nullptr;
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 503, "ocupado");
  entorno.prueba = &prueba;
  entorno.reloj_ms = nullptr;
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 503, "ocupado");
}

void test_estado_lleva_la_prueba_y_la_salida_de_cada_actuador() {
  foto.prueba_actuador = "ventilador";
  foto.prueba_restante_s = 4;
  foto.ventilador.encendido = true;
  foto.ventilador.motivo = motivo::PRUEBA;
  foto.ventilador.pin = 27;
  foto.ventilador.activo_bajo = true;
  foto.calentador.pin = 33;
  foto.calentador.activo_bajo = true;
  foto.atomizador_a.pin = 25;
  foto.atomizador_a.encendido = true;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/estado").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["prueba"]["activa"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("ventilador", d["prueba"]["actuador"].as<const char*>());
  TEST_ASSERT_EQUAL(4, d["prueba"]["restante_s"].as<int>());
  TEST_ASSERT_EQUAL_STRING("prueba", d["actuadores"]["ventilador"]["motivo"].as<const char*>());
  // Activo a nivel bajo: encendido es el pin a masa, y apagado, a nivel alto.
  TEST_ASSERT_EQUAL(27, d["actuadores"]["ventilador"]["salida"]["pin"].as<int>());
  TEST_ASSERT_TRUE(d["actuadores"]["ventilador"]["salida"]["activo_bajo"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("bajo", d["actuadores"]["ventilador"]["salida"]["nivel"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("alto", d["actuadores"]["calentador"]["salida"]["nivel"].as<const char*>());
  TEST_ASSERT_FALSE(d["actuadores"]["atomizador_a"]["salida"]["activo_bajo"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("alto", d["actuadores"]["atomizador_a"]["salida"]["nivel"].as<const char*>());
  // Sin pin conocido, el grupo no sale.
  TEST_ASSERT_TRUE(d["actuadores"]["atomizador_b"]["salida"].isNull());
}

// ---- Token de las escrituras -------------------------------------------------------

// --- /api/servicio ---

const char* const RUTA_NOMBRE = "/api/nombre";

void test_nombre_se_guarda_se_anuncia_y_sale_en_info() {
  Respuesta r = put("{\"nombre\":\"caja2\"}", "application/json", RUTA_NOMBRE);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"nombre\":\"caja2\",\"host\":\"setops-caja2.local\",\"reinicio\":false}",
                           r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, nombres_guardados);
  TEST_ASSERT_EQUAL_STRING("caja2", ultimo_nombre_guardado.c_str());
  TEST_ASSERT_EQUAL(1, nombres_anunciados);
  TEST_ASSERT_EQUAL_STRING("caja2", ultimo_nombre_anunciado.c_str());
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/info").cuerpo);
  TEST_ASSERT_EQUAL_STRING("caja2", d["nombre"].as<const char*>());
}

void test_nombre_se_normaliza_como_en_el_portal() {
  // Espacios en los extremos y mayúsculas, como lo que escribe la persona en el portal.
  Respuesta r = put("{\"nombre\":\"  Caja-Norte\\t\"}", "application/json", RUTA_NOMBRE);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("caja-norte", ultimo_nombre_guardado.c_str());
  TEST_ASSERT_EQUAL_STRING("caja-norte", entorno.identidad.nombre.c_str());
}

void test_nombre_igual_no_escribe_en_la_nvs() {
  Respuesta r = put("{\"nombre\":\"CAJA1\"}", "application/json", RUTA_NOMBRE);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"nombre\":\"caja1\",\"host\":\"setops-caja1.local\",\"reinicio\":false}",
                           r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(0, nombres_guardados);
  TEST_ASSERT_EQUAL(0, nombres_anunciados);
}

void test_nombre_sin_mdns_pide_reinicio() {
  nombre_anunciado_ok = false;
  Respuesta r = put("{\"nombre\":\"caja2\"}", "application/json", RUTA_NOMBRE);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"nombre\":\"caja2\",\"host\":\"setops-caja2.local\",\"reinicio\":true}",
                           r.cuerpo.c_str());
  // Guardado igual: tras el reinicio se anuncia con él.
  TEST_ASSERT_EQUAL(1, nombres_guardados);
}

void test_nombre_si_no_se_puede_guardar_no_cambia_nada() {
  nombre_guardado_ok = false;
  espera_error(put("{\"nombre\":\"caja2\"}", "application/json", RUTA_NOMBRE), 500, "error_interno");
  TEST_ASSERT_EQUAL_STRING("caja1", entorno.identidad.nombre.c_str());
  TEST_ASSERT_EQUAL(0, nombres_anunciados);
  entorno.guardar_nombre = nullptr;
  espera_error(put("{\"nombre\":\"caja2\"}", "application/json", RUTA_NOMBRE), 500, "error_interno");
  TEST_ASSERT_EQUAL_STRING("caja1", entorno.identidad.nombre.c_str());
}

void test_nombre_que_no_vale_da_422_con_el_criterio_del_portal() {
  const char* const malos[] = {
      "{}",                                               // falta
      "{\"nombre\":\"\"}",                               // vacío
      "{\"nombre\":\"   \"}",                            // solo espacios
      "{\"nombre\":\"-caja\"}",                          // guion al principio
      "{\"nombre\":\"caja-\"}",                          // guion al final
      "{\"nombre\":\"caja_1\"}",                         // guion bajo
      "{\"nombre\":\"caja 1\"}",                         // espacio en medio
      "{\"nombre\":\"caja.1\"}",                         // punto
      "{\"nombre\":\"ca\u00f1a\"}",                     // fuera de [a-z0-9-]
      "{\"nombre\":\"abcdefghijklmnopqrstuvwxy\"}",       // 25 caracteres
      "{\"nombre\":1}",                                  // no es un texto
      "{\"nombre\":null}",
      "{\"nombre\":true}",
      "{\"nombre\":\"caja2\",\"otro\":1}",               // campo desconocido
      "{\"nombe\":\"caja2\"}",                           // errata
  };
  for (const char* malo : malos) {
    espera_error(put(malo, "application/json", RUTA_NOMBRE), 422, "nombre_invalido");
  }
  TEST_ASSERT_EQUAL_STRING("caja1", entorno.identidad.nombre.c_str());
  TEST_ASSERT_EQUAL(0, nombres_guardados);
  TEST_ASSERT_EQUAL(0, nombres_anunciados);

  JsonDocument d;
  deserializeJson(d, put("{\"nombre\":\"-caja\"}", "application/json", RUTA_NOMBRE).cuerpo);
  TEST_ASSERT_EQUAL_STRING("nombre", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING(MOTIVO_NOMBRE_INVALIDO, d["error"]["detalles"][0]["motivo"].as<const char*>());
  // 24 caracteres sí valen.
  TEST_ASSERT_EQUAL(200, put("{\"nombre\":\"abcdefghijklmnopqrstuvwx\"}", "application/json", RUTA_NOMBRE).codigo);
}

void test_nombre_errores_de_forma_y_metodos() {
  espera_error(put("{no es json", "application/json", RUTA_NOMBRE), 400, "json_invalido");
  espera_error(put("[\"caja2\"]", "application/json", RUTA_NOMBRE), 400, "json_invalido");
  espera_error(put("{\"nombre\":\"caja2\"}", "text/plain", RUTA_NOMBRE), 415, "tipo_no_soportado");
  espera_error(put(std::string(CUERPO_MAXIMO + 1, ' '), "application/json", RUTA_NOMBRE), 413,
               "cuerpo_demasiado_grande");
  const char* const metodos[] = {"GET", "POST", "DELETE"};
  for (const char* metodo : metodos) {
    Respuesta r = pedir(metodo, RUTA_NOMBRE);
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("PUT", r.allow.c_str());
  }
  TEST_ASSERT_EQUAL(0, nombres_guardados);
}

const char* const RUTA_SERVICIO = "/api/servicio";
const char* const FUERA = "{\"fuera_de_servicio\":true}";
const char* const EN_SERVICIO = "{\"fuera_de_servicio\":false}";

void test_servicio_se_lee_se_pone_fuera_y_se_reactiva() {
  Respuesta r = pedir("GET", RUTA_SERVICIO);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(EN_SERVICIO, r.cuerpo.c_str());

  r = put(FUERA, "application/json", RUTA_SERVICIO);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(FUERA, r.cuerpo.c_str());
  TEST_ASSERT_TRUE(fuera_de_servicio);
  TEST_ASSERT_EQUAL(1, servicios_guardados);
  TEST_ASSERT_TRUE(ultimo_servicio_guardado);
  TEST_ASSERT_EQUAL_STRING(FUERA, pedir("GET", RUTA_SERVICIO).cuerpo.c_str());

  r = put(EN_SERVICIO, "application/json; charset=utf-8", RUTA_SERVICIO);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(EN_SERVICIO, r.cuerpo.c_str());
  TEST_ASSERT_FALSE(fuera_de_servicio);
  TEST_ASSERT_EQUAL(2, servicios_guardados);
  TEST_ASSERT_FALSE(ultimo_servicio_guardado);
}

void test_servicio_pedir_lo_que_ya_hay_no_escribe_en_la_nvs() {
  TEST_ASSERT_EQUAL(200, put(EN_SERVICIO, "application/json", RUTA_SERVICIO).codigo);
  TEST_ASSERT_EQUAL(0, servicios_guardados);
  TEST_ASSERT_EQUAL(200, put(FUERA, "application/json", RUTA_SERVICIO).codigo);
  Respuesta r = put(FUERA, "application/json", RUTA_SERVICIO);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(FUERA, r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, servicios_guardados);
}

void test_servicio_si_no_se_puede_guardar_no_cambia_nada() {
  // Si no queda en la NVS no se aplica: lo que hace la caja ahora y lo que hará tras un
  // reinicio no pueden diferir.
  servicio_guardado_ok = false;
  espera_error(put(FUERA, "application/json", RUTA_SERVICIO), 500, "error_interno");
  TEST_ASSERT_FALSE(fuera_de_servicio);
  // Tampoco al revés: una caja fuera de servicio no vuelve a regular «solo en memoria».
  fuera_de_servicio = true;
  espera_error(put(EN_SERVICIO, "application/json", RUTA_SERVICIO), 500, "error_interno");
  TEST_ASSERT_TRUE(fuera_de_servicio);
  entorno.guardar_fuera_de_servicio = nullptr;
  espera_error(put(EN_SERVICIO, "application/json", RUTA_SERVICIO), 500, "error_interno");
  TEST_ASSERT_TRUE(fuera_de_servicio);
}

void test_servicio_con_cuerpos_que_no_valen_da_422() {
  const char* const malos[] = {
      "{}",                                            // falta
      "{\"fuera_de_servicio\":1}",                     // un número no es un booleano
      "{\"fuera_de_servicio\":0}",
      "{\"fuera_de_servicio\":\"true\"}",
      "{\"fuera_de_servicio\":null}",
      "{\"fuera_de_servicio\":true,\"otro\":1}",       // campo desconocido
      "{\"fuera_servicio\":true}",                     // errata
  };
  for (const char* malo : malos) {
    espera_error(put(malo, "application/json", RUTA_SERVICIO), 422, "servicio_invalido");
  }
  TEST_ASSERT_FALSE(fuera_de_servicio);
  TEST_ASSERT_EQUAL(0, servicios_guardados);
  // Y fuera de servicio, una petición que no vale no la reactiva.
  fuera_de_servicio = true;
  for (const char* malo : malos) {
    espera_error(put(malo, "application/json", RUTA_SERVICIO), 422, "servicio_invalido");
  }
  TEST_ASSERT_TRUE(fuera_de_servicio);
  TEST_ASSERT_EQUAL(0, servicios_guardados);

  JsonDocument d;
  deserializeJson(d, put("{\"fuera_de_servicio\":\"si\"}", "application/json", RUTA_SERVICIO).cuerpo);
  TEST_ASSERT_EQUAL_STRING("fuera_de_servicio", d["error"]["detalles"][0]["campo"].as<const char*>());
}

void test_servicio_errores_de_forma_metodos_y_arranque() {
  espera_error(put("{no es json", "application/json", RUTA_SERVICIO), 400, "json_invalido");
  espera_error(put("[true]", "application/json", RUTA_SERVICIO), 400, "json_invalido");
  espera_error(put(FUERA, "text/plain", RUTA_SERVICIO), 415, "tipo_no_soportado");
  espera_error(put(FUERA, nullptr, RUTA_SERVICIO), 415, "tipo_no_soportado");
  espera_error(put(std::string(CUERPO_MAXIMO + 1, ' '), "application/json", RUTA_SERVICIO), 413,
               "cuerpo_demasiado_grande");
  TEST_ASSERT_FALSE(fuera_de_servicio);
  const char* const metodos[] = {"POST", "DELETE", "PATCH"};
  for (const char* metodo : metodos) {
    Respuesta r = pedir(metodo, RUTA_SERVICIO);
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("GET, PUT", r.allow.c_str());
  }
  entorno.fuera_de_servicio = nullptr;
  espera_error(pedir("GET", RUTA_SERVICIO), 503, "ocupado");
  espera_error(put(FUERA, "application/json", RUTA_SERVICIO), 503, "ocupado");
  TEST_ASSERT_EQUAL(0, servicios_guardados);
}

void test_poner_fuera_de_servicio_corta_la_prueba_y_termina_la_pausa() {
  // Una prueba recién pedida y, además, una pausa en curso.
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}").codigo);
  TEST_ASSERT_TRUE(prueba.encendida(reloj_ms));
  pausa.empezar(reloj, 1800);

  TEST_ASSERT_EQUAL(200, put(FUERA, "application/json", RUTA_SERVICIO).codigo);
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
  TEST_ASSERT_FALSE(prueba.encendida(reloj_ms));
  TEST_ASSERT_FALSE(pausa.activa(reloj));
  // Al reactivarla no vuelve la pausa vieja.
  TEST_ASSERT_EQUAL(200, put(EN_SERVICIO, "application/json", RUTA_SERVICIO).codigo);
  TEST_ASSERT_FALSE(pausa.activa(reloj));
}

void test_fuera_de_servicio_se_admite_la_prueba_pero_no_la_pausa() {
  fuera_de_servicio = true;
  // Fuera de servicio es cuando se comprueba el cableado: la prueba se admite.
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":1}").codigo);
  TEST_ASSERT_TRUE(prueba.activa(reloj_ms));
  TEST_ASSERT_TRUE(prueba.encendida(reloj_ms));
  // Y la caja sigue fuera de servicio.
  TEST_ASSERT_TRUE(fuera_de_servicio);
  prueba.cortar(reloj_ms);
  // Sin la contraseña sigue siendo un 401: no se dice nada más a quien no la tiene.
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":1}", nullptr), 401,
               "no_autorizado");
  espera_error(post_pausa("{\"duracion_s\":600}"), 409, "fuera_de_servicio");
  TEST_ASSERT_FALSE(pausa.activa(reloj));
  // Terminar una pausa (que no hay) sigue sin ser un error.
  TEST_ASSERT_EQUAL(200, pedir("DELETE", "/api/pausa").codigo);

  // En servicio otra vez, las dos vuelven a valer (pasado el minuto entre dos pruebas).
  fuera_de_servicio = false;
  reloj_ms += 61000;
  reloj += 61;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":1}").codigo);
  TEST_ASSERT_EQUAL(200, post_pausa("{\"duracion_s\":600}").codigo);
}

void test_estado_lleva_el_fuera_de_servicio() {
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/estado").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["fuera_de_servicio"].is<bool>());
  TEST_ASSERT_FALSE(d["fuera_de_servicio"].as<bool>());
  foto.fuera_de_servicio = true;
  foto.ventilador.motivo = motivo::FUERA_DE_SERVICIO;
  d.clear();
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_TRUE(d["fuera_de_servicio"].as<bool>());
  TEST_ASSERT_EQUAL_STRING("fuera_de_servicio",
                           d["actuadores"]["ventilador"]["motivo"].as<const char*>());
  // Los sensores siguen midiendo y saliendo.
  TEST_ASSERT_TRUE(d["sensores"]["sht45"]["ok"].as<bool>());
  TEST_ASSERT_DOUBLE_WITHIN(0.001, 91.2, d["sensores"]["sht45"]["humedad_pct"].as<double>());
  TEST_ASSERT_EQUAL(734, d["control"]["co2_ppm"].as<int>());
}

const char* const TOKEN = "clave-secreta-123";

Respuesta escribir(const char* metodo, const char* ruta, const std::string& cuerpo,
                   const char* autorizacion) {
  Peticion p;
  p.metodo = metodo;
  p.ruta = ruta;
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

struct Escritura {
  const char* metodo;
  const char* ruta;
  const char* cuerpo;
};

const Escritura ESCRITURAS[] = {
    {"PUT", "/api/consignas", "{\"humedad\":{\"objetivo_pct\":85}}"},
    {"PUT", "/api/ajustes", "{\"altitud_m\":650}"},
    {"POST", "/api/calibracion/co2", "{\"referencia_ppm\":420}"},
    {"POST", "/api/pausa", "{\"duracion_s\":600}"},
    {"DELETE", "/api/pausa", ""},
    {"PUT", "/api/nombre", "{\"nombre\":\"caja2\"}"},
};

void espera_no_autorizado(const Respuesta& r) {
  espera_error(r, 401, "no_autorizado");
  TEST_ASSERT_EQUAL_STRING("Bearer", r.autenticar.c_str());
  TEST_ASSERT_NULL(std::strstr(r.cuerpo.c_str(), TOKEN));
}

void test_token_de_las_escrituras_sale_de_la_clave_de_actualizacion() {
  TEST_ASSERT_EQUAL_STRING("", token_escrituras(false, "").c_str());
  TEST_ASSERT_EQUAL_STRING("", token_escrituras(false, TOKEN).c_str());
  // Protección marcada pero sin contraseña: no hay qué pedir.
  TEST_ASSERT_EQUAL_STRING("", token_escrituras(true, "").c_str());
  TEST_ASSERT_EQUAL_STRING(TOKEN, token_escrituras(true, TOKEN).c_str());
  TEST_ASSERT_EQUAL_STRING("ninguna", texto_auth(""));
  TEST_ASSERT_EQUAL_STRING("token", texto_auth(TOKEN));

  TEST_ASSERT_TRUE(es_escritura("PUT", "/api/consignas"));
  TEST_ASSERT_TRUE(es_escritura("PUT", "/api/ajustes"));
  TEST_ASSERT_TRUE(es_escritura("POST", "/api/calibracion/co2"));
  TEST_ASSERT_TRUE(es_escritura("PUT", "/api/servicio"));
  TEST_ASSERT_TRUE(es_escritura("PUT", "/api/nombre"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/nombre"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/servicio"));
  TEST_ASSERT_TRUE(es_escritura("POST", "/api/pausa"));
  TEST_ASSERT_TRUE(es_escritura("DELETE", "/api/pausa"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/pausa"));
  TEST_ASSERT_FALSE(es_escritura("DELETE", "/api/consignas"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/consignas"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/ajustes"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/estado"));
  TEST_ASSERT_FALSE(es_escritura("GET", "/api/info"));
}

void test_con_token_las_escrituras_sin_cabecera_o_con_otro_dan_401() {
  entorno.token = TOKEN;
  const char* const malas[] = {
      nullptr,                          // sin cabecera
      "",                               // vacía
      "Bearer",                         // sin token
      "Bearer otra-clave-distinta",     // otro
      "Bearer clave-secreta-12",        // prefijo del bueno
      "Bearer clave-secreta-1234",      // el bueno y algo más
      "Bearer CLAVE-SECRETA-123",       // distingue mayúsculas
      "Basic Y2xhdmUtc2VjcmV0YS0xMjM=", // otro esquema
      "clave-secreta-123",              // sin esquema
  };
  for (const Escritura& e : ESCRITURAS) {
    for (const char* mala : malas) {
      espera_no_autorizado(escribir(e.metodo, e.ruta, e.cuerpo, mala));
    }
  }
  // Nada se ha tocado: ni guardado, ni cambiado en memoria, ni calibrado.
  TEST_ASSERT_EQUAL(0, guardados);
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
  TEST_ASSERT_EQUAL(0, calibraciones);
  TEST_ASSERT_FALSE(pausa.activa(reloj));
  // Ni se renombra la estación.
  TEST_ASSERT_EQUAL(0, nombres_guardados);
  TEST_ASSERT_EQUAL_STRING("caja1", entorno.identidad.nombre.c_str());
  // Ni se pone fuera de servicio ni, sobre todo, se reactiva una caja que lo está.
  espera_no_autorizado(escribir("PUT", "/api/servicio", FUERA, nullptr));
  espera_no_autorizado(escribir("PUT", "/api/servicio", FUERA, "Bearer otra-clave-distinta"));
  TEST_ASSERT_FALSE(fuera_de_servicio);
  fuera_de_servicio = true;
  espera_no_autorizado(escribir("PUT", "/api/servicio", EN_SERVICIO, nullptr));
  espera_no_autorizado(escribir("PUT", "/api/servicio", "{no es json", nullptr));
  TEST_ASSERT_TRUE(fuera_de_servicio);
  TEST_ASSERT_EQUAL(0, servicios_guardados);
  fuera_de_servicio = false;
  // Tampoco se termina sin token una pausa en curso.
  pausa.empezar(reloj, 600);
  espera_no_autorizado(escribir("DELETE", "/api/pausa", "", nullptr));
  TEST_ASSERT_TRUE(pausa.activa(reloj));
  TEST_ASSERT_EQUAL_STRING(FABRICA, serializar_consignas(consignas).c_str());
  TEST_ASSERT_EQUAL(ajustes_de_fabrica().altitud_m, ajustes.altitud_m);
}

void test_con_token_el_401_va_antes_de_mirar_el_cuerpo() {
  entorno.token = TOKEN;
  // Un cuerpo que sin token daría 400, 413, 415 o 422 no dice nada a quien no lo tiene.
  espera_no_autorizado(escribir("PUT", "/api/consignas", "{no es json", nullptr));
  espera_no_autorizado(escribir("PUT", "/api/consignas", "{\"humedad\":{\"objetivo_pct\":10}}", nullptr));
  espera_no_autorizado(escribir("PUT", "/api/ajustes", std::string(CUERPO_MAXIMO + 1, ' '), nullptr));
  Peticion sin_tipo;
  sin_tipo.metodo = "POST";
  sin_tipo.ruta = "/api/calibracion/co2";
  espera_no_autorizado(atender(sin_tipo, entorno));
  // Y con el token bueno, el error de siempre.
  espera_error(escribir("PUT", "/api/consignas", "{no es json", "Bearer clave-secreta-123"), 400,
               "json_invalido");
}

void test_con_token_correcto_las_escrituras_funcionan() {
  entorno.token = TOKEN;
  Respuesta r = escribir("PUT", "/api/consignas", ESCRITURAS[0].cuerpo, "Bearer clave-secreta-123");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("", r.autenticar.c_str());
  TEST_ASSERT_EQUAL(1, guardados);
  TEST_ASSERT_EQUAL_DOUBLE(85, consignas.humedad_objetivo_pct);

  // El esquema no distingue mayúsculas y se toleran espacios de más (como en /api/ota).
  r = escribir("PUT", "/api/ajustes", ESCRITURAS[1].cuerpo, "bearer   clave-secreta-123 ");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, ajustes_guardados);
  TEST_ASSERT_EQUAL(650, ajustes.altitud_m);

  r = escribir("POST", "/api/calibracion/co2", ESCRITURAS[2].cuerpo, "Bearer clave-secreta-123");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, calibraciones);
  TEST_ASSERT_EQUAL(420, ultima_referencia_ppm);

  r = escribir("POST", "/api/pausa", ESCRITURAS[3].cuerpo, "Bearer clave-secreta-123");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_TRUE(pausa.activa(reloj));
  r = escribir("DELETE", "/api/pausa", "", "Bearer clave-secreta-123");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_FALSE(pausa.activa(reloj));

  r = escribir("PUT", "/api/servicio", FUERA, "Bearer clave-secreta-123");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_TRUE(fuera_de_servicio);
  // Leerlo sigue abierto, como los demás GET.
  TEST_ASSERT_EQUAL(200, pedir("GET", "/api/servicio").codigo);

  r = escribir("PUT", "/api/nombre", ESCRITURAS[5].cuerpo, "Bearer clave-secreta-123");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("caja2", entorno.identidad.nombre.c_str());
}

void test_con_token_los_get_siguen_abiertos_y_no_lo_ensenan() {
  entorno.token = TOKEN;
  entorno.ota.habilitado = true;
  entorno.ota.particion = "app0";
  const char* const rutas[] = {"/api/info", "/api/estado", "/api/consignas", "/api/ajustes"};
  for (const char* ruta : rutas) {
    Respuesta r = pedir("GET", ruta);
    TEST_ASSERT_EQUAL(200, r.codigo);
    TEST_ASSERT_EQUAL_STRING("", r.autenticar.c_str());
    TEST_ASSERT_NULL(std::strstr(r.cuerpo.c_str(), TOKEN));
  }
  // Tampoco en las respuestas de las escrituras, aceptadas o no, ni en los demás errores.
  for (const Escritura& e : ESCRITURAS) {
    TEST_ASSERT_NULL(std::strstr(
        escribir(e.metodo, e.ruta, e.cuerpo, "Bearer clave-secreta-123").cuerpo.c_str(), TOKEN));
    TEST_ASSERT_NULL(std::strstr(
        escribir(e.metodo, e.ruta, e.cuerpo, "Bearer clave-secreta-124").cuerpo.c_str(), TOKEN));
  }
  TEST_ASSERT_NULL(std::strstr(pedir("GET", "/api/nada").cuerpo.c_str(), TOKEN));

  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/info").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING("token", d["auth"].as<const char*>());
}

void test_con_token_el_metodo_equivocado_y_la_ruta_que_no_existe_no_piden_token() {
  entorno.token = TOKEN;
  Respuesta r = pedir("DELETE", "/api/consignas");
  espera_error(r, 405, "metodo_no_permitido");
  TEST_ASSERT_EQUAL_STRING("GET, PUT", r.allow.c_str());
  espera_error(pedir("GET", "/api/calibracion/co2"), 405, "metodo_no_permitido");
  espera_error(pedir("GET", "/api/pausa"), 405, "metodo_no_permitido");
  espera_error(pedir("PUT", "/api/pausa"), 405, "metodo_no_permitido");
  espera_error(pedir("PUT", "/api/estado"), 405, "metodo_no_permitido");
  espera_error(pedir("PUT", "/api/nada"), 404, "no_encontrado");
}

void test_sin_token_todo_funciona_como_antes() {
  // De fábrica: sin token, con o sin cabecera Authorization.
  TEST_ASSERT_EQUAL_STRING("", entorno.token.c_str());
  for (const Escritura& e : ESCRITURAS) {
    TEST_ASSERT_EQUAL(200, escribir(e.metodo, e.ruta, e.cuerpo, nullptr).codigo);
    TEST_ASSERT_EQUAL(200, escribir(e.metodo, e.ruta, e.cuerpo, "Bearer lo-que-sea").codigo);
  }
  TEST_ASSERT_EQUAL(2, guardados);
  TEST_ASSERT_EQUAL(2, ajustes_guardados);
  TEST_ASSERT_EQUAL(2, calibraciones);
  // La segunda vez el nombre ya es el pedido: no se vuelve a escribir.
  TEST_ASSERT_EQUAL(1, nombres_guardados);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/info").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING("ninguna", d["auth"].as<const char*>());
}

void test_es_ruta_api() {
  TEST_ASSERT_TRUE(es_ruta_api("/api"));
  TEST_ASSERT_TRUE(es_ruta_api("/api/estado"));
  TEST_ASSERT_FALSE(es_ruta_api("/"));
  TEST_ASSERT_FALSE(es_ruta_api("/apiario"));
  TEST_ASSERT_FALSE(es_ruta_api("/guardar"));
}

// --- Composición: qué conmuta cada salida ---

Respuesta put_composicion(const std::string& cuerpo, const char* autorizacion) {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/composicion";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

const char* const KY019 =
    "{\"salidas\":{\"ventilador\":{\"conmutador\":\"rele\"},\"calentador\":{\"conmutador\":\"rele\"}}}";

void test_get_composicion() {
  Respuesta r = pedir("GET", "/api/composicion");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(),
                              "\"ventilador\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,"
                              "\"admite_pwm\":false,\"pwm\":false,\"pin\":27,\"instalada\":true,"
                              "\"funcion\":\"extraccion\",\"fija\":true,\"pide_pwm\":true}"));
  TEST_ASSERT_NULL(strstr(r.cuerpo.c_str(), "reinicio"));
  TEST_ASSERT_NOT_NULL(strstr(pedir("GET", "/api/info").cuerpo.c_str(), "\"composicion\""));
}

void test_cambiar_la_composicion_pide_la_contrasena_y_reinicia() {
  const char* malas[] = {nullptr, "Bearer otra-clave-mas", "clave-de-la-caja", "Bearer "};
  for (const char* mala : malas) {
    Respuesta r = put_composicion(KY019, mala);
    espera_error(r, 401, "no_autorizado");
    TEST_ASSERT_EQUAL_STRING("Bearer", r.autenticar.c_str());
  }
  TEST_ASSERT_EQUAL(0, composiciones_guardadas);
  TEST_ASSERT_TRUE(composicion.salidas[INDICE_VENTILADOR].conmutador == Conmutador::SinDeclarar);

  Respuesta r = put_composicion(KY019, "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, composiciones_guardadas);
  TEST_ASSERT_TRUE(composicion.salidas[INDICE_VENTILADOR].conmutador == Conmutador::Rele);
  TEST_ASSERT_TRUE(composicion.salidas[3].conmutador == Conmutador::Rele);
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "\"reinicio\":true"));
  // Repetir lo que ya hay no pide nada ni guarda.
  TEST_ASSERT_EQUAL(200, put_composicion(KY019, nullptr).codigo);
  TEST_ASSERT_EQUAL(1, composiciones_guardadas);
}

void test_la_composicion_cambia_tambien_la_polaridad() {
  Respuesta r = put_composicion("{\"salidas\":{\"calentador\":{\"conmutador\":\"rele\",\"activo_bajo\":true}}}",
                                "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, ultima_polaridad_guardada);
  TEST_ASSERT_EQUAL(SALIDA_CALENTADOR, ajustes.salidas_activas_bajo);
  TEST_ASSERT_NOT_NULL(strstr(pedir("GET", "/api/ajustes").cuerpo.c_str(),
                              "\"salidas_activas_bajo\":[\"calentador\"]"));
}

void test_composicion_sin_contrasena_de_actualizacion() {
  entorno.clave_actualizacion = "";
  espera_error(put_composicion(KY019, "Bearer loquesea1"), 403, "composicion_protegida");
  TEST_ASSERT_EQUAL(0, composiciones_guardadas);
}

void test_composicion_que_no_vale_da_422_y_no_toca_nada() {
  Respuesta r = put_composicion("{\"salidas\":{\"ventilador\":{\"conmutador\":\"triac\"}}}",
                                "Bearer clave-de-la-caja");
  espera_error(r, 422, "composicion_invalida");
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "salidas.ventilador.conmutador"));
  TEST_ASSERT_EQUAL(0, composiciones_guardadas);
  composicion_guardada_ok = false;
  espera_error(put_composicion(KY019, "Bearer clave-de-la-caja"), 500, "error_interno");
  TEST_ASSERT_TRUE(composicion.salidas[INDICE_VENTILADOR].conmutador == Conmutador::SinDeclarar);
}

// --- Piezas que la caja no lleva ---

void test_composicion_declara_no_instaladas_las_de_siempre_y_el_scd40() {
  const char* sin_niebla =
      "{\"salidas\":{\"atomizador_a\":{\"instalada\":false},\"atomizador_b\":{\"instalada\":false}},"
      "\"sensores\":{\"scd40\":{\"instalado\":false}}}";
  espera_error(put_composicion(sin_niebla, nullptr), 401, "no_autorizado");
  Respuesta r = put_composicion(sin_niebla, "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["reinicio"].as<bool>());
  TEST_ASSERT_FALSE(d["salidas"]["atomizador_a"]["instalada"].as<bool>());
  TEST_ASSERT_TRUE(d["salidas"]["ventilador"]["instalada"].as<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["instalado"].as<bool>());
  TEST_ASSERT_FALSE(composicion.salidas[0].instalada);
  TEST_ASSERT_FALSE(composicion.scd40_instalado);
  // Los ajustes no se tocan: el calentador sigue igual.
  TEST_ASSERT_EQUAL(0, ajustes_guardados);
  // Su pin queda libre para otra salida.
  TEST_ASSERT_EQUAL(200, put_composicion("{\"salidas\":{\"luz\":{\"funcion\":\"luz\",\"pin\":25}}}",
                                         "Bearer clave-de-la-caja")
                             .codigo);
}

void test_composicion_y_ajustes_dicen_lo_mismo_del_calentador() {
  // Quitarlo desde la composición lo guarda en los ajustes, que es donde vive.
  Respuesta r = put_composicion("{\"salidas\":{\"calentador\":{\"instalada\":false}}}",
                                "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_FALSE(ajustes.calentador_instalado);
  TEST_ASSERT_FALSE(ultimos_ajustes_guardados.calentador_instalado);
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/composicion").cuerpo);
  TEST_ASSERT_FALSE(d["salidas"]["calentador"]["instalada"].as<bool>());
  // Y desde los ajustes se ve en la composición.
  TEST_ASSERT_EQUAL(200, put_ajustes("{\"calentador_instalado\":true}").codigo);
  deserializeJson(d, pedir("GET", "/api/composicion").cuerpo);
  TEST_ASSERT_TRUE(d["salidas"]["calentador"]["instalada"].as<bool>());
  // Con su pin dado a otra salida y sin sitio donde apartarlo, los ajustes no lo reinstalan.
  ajustes.calentador_instalado = false;
  composicion.cuantas = 5;
  composicion.salidas[4].id = "luz";
  composicion.salidas[4].funcion = Funcion::Luz;
  composicion.salidas[4].pin = 33;
  Respuesta choque = put_ajustes("{\"calentador_instalado\":true}");
  espera_error(choque, 422, "ajuste_invalido");
  TEST_ASSERT_NOT_NULL(strstr(choque.cuerpo.c_str(), "calentador_instalado"));
  TEST_ASSERT_FALSE(ajustes.calentador_instalado);
  // Con otro pin, desde la composición, sí.
  TEST_ASSERT_EQUAL(200, put_composicion("{\"salidas\":{\"calentador\":{\"instalada\":true,\"pin\":13}}}",
                                         "Bearer clave-de-la-caja")
                             .codigo);
  TEST_ASSERT_TRUE(ajustes.calentador_instalado);
  TEST_ASSERT_EQUAL(13, composicion.salidas[INDICE_CALENTADOR].pin);
}

void test_estado_sin_scd40_no_da_fallo_ni_lecturas() {
  foto.scd40_instalado = false;
  // Aunque el seguimiento lleve tiempo sin lecturas (nadie le habla).
  foto.uptime_s += 600;
  foto.sht45.lectura_valida(foto.uptime_s);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/estado").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["instalado"].as<bool>());
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["ok"].as<bool>());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["co2_ppm"].isNull());
  TEST_ASSERT_TRUE(d["sensores"]["scd40"]["edad_s"].isNull());
  TEST_ASSERT_FALSE(d["sensores"]["scd40"]["configurado"].as<bool>());
  TEST_ASSERT_TRUE(d["control"]["co2_ppm"].isNull());
  for (JsonObjectConst fallo : d["fallos"].as<JsonArrayConst>()) {
    TEST_ASSERT_NOT_EQUAL(0, strcmp("scd40", fallo["sensor"].as<const char*>()));
  }
  // Y no se calibra lo que no hay.
  espera_error(post_calibracion("{\"referencia_ppm\":480}"), 409, "no_instalado");
}

void test_composicion_solo_get_y_put() {
  espera_error(pedir("POST", "/api/composicion"), 405, "metodo_no_permitido");
}

// --- Composición: pines y salidas añadidas (fase 2) ---

const char* const TERCER_ATOMIZADOR =
    "{\"salidas\":{\"atomizador_c\":{\"funcion\":\"humedad\",\"pin\":13,\"conmutador\":\"rele\"}}}";

void test_anadir_una_salida_pide_la_contrasena_y_reinicia() {
  espera_error(put_composicion(TERCER_ATOMIZADOR, nullptr), 401, "no_autorizado");
  TEST_ASSERT_EQUAL(4, composicion.cuantas);
  Respuesta r = put_composicion(TERCER_ATOMIZADOR, "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, composiciones_guardadas);
  TEST_ASSERT_EQUAL(5, composicion.cuantas);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_TRUE(d["reinicio"].as<bool>());
  JsonObjectConst c = d["salidas"]["atomizador_c"];
  TEST_ASSERT_EQUAL_STRING("humedad", c["funcion"].as<const char*>());
  TEST_ASSERT_FALSE(c["fija"].as<bool>());
  TEST_ASSERT_EQUAL(13, c["pin"].as<int>());
  TEST_ASSERT_TRUE(c["pin_pulso"].isNull());
  // Las cuatro de siempre siguen primero.
  int i = 0;
  for (JsonPairConst par : d["salidas"].as<JsonObjectConst>()) {
    if (i < SALIDAS_FIJAS) TEST_ASSERT_EQUAL_STRING(IDS_SALIDAS_FIJAS[i], par.key().c_str());
    i++;
  }
  TEST_ASSERT_EQUAL(5, i);
  // Quitarla también pide la contraseña.
  espera_error(put_composicion("{\"salidas\":{\"atomizador_c\":null}}", nullptr), 401, "no_autorizado");
  TEST_ASSERT_EQUAL(200, put_composicion("{\"salidas\":{\"atomizador_c\":null}}",
                                         "Bearer clave-de-la-caja").codigo);
  TEST_ASSERT_EQUAL(4, composicion.cuantas);
}

void test_mover_un_pin_pide_la_contrasena() {
  espera_error(put_composicion("{\"salidas\":{\"ventilador\":{\"pin\":14}}}", nullptr), 401,
               "no_autorizado");
  TEST_ASSERT_EQUAL(200, put_composicion("{\"salidas\":{\"ventilador\":{\"pin\":14}},"
                                         "\"i2c\":{\"sda\":16,\"scl\":17}}",
                                         "Bearer clave-de-la-caja")
                             .codigo);
  TEST_ASSERT_EQUAL(14, composicion.salidas[INDICE_VENTILADOR].pin);
  TEST_ASSERT_EQUAL(16, composicion.pin_sda);
}

void test_composicion_con_pines_que_no_valen_o_funciones_futuras_da_422() {
  const char* malas[] = {
      "{\"salidas\":{\"ventilador\":{\"pin\":25}}}",
      "{\"salidas\":{\"ventilador\":{\"pin\":12}}}",
      "{\"salidas\":{\"ventilador\":{\"pin\":35}}}",
      // Un nombre que ya usa la API, dos riegos y una función que este firmware no conoce.
      "{\"salidas\":{\"riego\":{\"funcion\":\"riego\",\"pin\":13}}}",
      "{\"salidas\":{\"riego_a\":{\"funcion\":\"riego\",\"pin\":13},"
      "\"riego_b\":{\"funcion\":\"riego\",\"pin\":14}}}",
      "{\"salidas\":{\"bruma\":{\"funcion\":\"pulverizado\",\"pin\":13}}}",
      "{\"salidas\":{\"bomba\":{\"funcion\":\"rellenado\",\"pin\":13},"
      "\"bomba_2\":{\"funcion\":\"rellenado\",\"pin\":14}}}",
      "{\"salidas\":{\"calentador\":null}}",
  };
  for (const char* mala : malas) {
    Respuesta r = put_composicion(mala, "Bearer clave-de-la-caja");
    espera_error(r, 422, "composicion_invalida");
  }
  TEST_ASSERT_EQUAL(0, composiciones_guardadas);
  TEST_ASSERT_TRUE(composicion == Composicion());
}

// La luz, la recirculación y la bomba de rellenado se crean como las demás; la bomba solo con
// el flotador activado (`deposito_sensor`), porque es lo que la para.
void test_composicion_crea_luz_recirculacion_y_bomba_solo_con_flotador() {
  const char* bomba = "{\"salidas\":{\"bomba\":{\"funcion\":\"rellenado\",\"pin\":13}}}";
  ajustes.deposito_sensor = false;
  Respuesta r = put_composicion(bomba, "Bearer clave-de-la-caja");
  espera_error(r, 422, "composicion_invalida");
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "salidas.bomba.funcion"));
  TEST_ASSERT_NOT_NULL(strstr(r.cuerpo.c_str(), "deposito_sensor"));
  TEST_ASSERT_EQUAL(0, composiciones_guardadas);

  ajustes.deposito_sensor = true;
  r = put_composicion("{\"salidas\":{\"bomba\":{\"funcion\":\"rellenado\",\"pin\":13},"
                      "\"luz\":{\"funcion\":\"luz\",\"pin\":14,\"conmutador\":\"rele\"},"
                      "\"aire\":{\"funcion\":\"recirculacion\",\"pin\":16}}}",
                      "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, composiciones_guardadas);
  TEST_ASSERT_EQUAL(7, composicion.cuantas);
  TEST_ASSERT_TRUE(composicion.salidas[4].funcion == Funcion::Rellenado);
  TEST_ASSERT_TRUE(composicion.salidas[5].funcion == Funcion::Luz);
  TEST_ASSERT_TRUE(composicion.salidas[6].funcion == Funcion::Recirculacion);

  // Quitar después el flotador no impide tocar el resto de la composición: la bomba ya estaba
  // (no enciende y lo dice en `fallos`).
  ajustes.deposito_sensor = false;
  r = put_composicion("{\"salidas\":{\"luz\":{\"conmutador\":\"ssr\"}}}", "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
}

// Una composición completa (diez salidas con todos sus campos e ids de 16 letras, sensores e
// I2C) cabe de sobra en el cuerpo de cualquier PUT (2 KiB hasta el 0.51.0).
void test_una_composicion_completa_cabe_en_el_cuerpo() {
  std::string cuerpo = "{\"salidas\":{";
  const char* const fijas[] = {"atomizador_a", "atomizador_b", "ventilador", "calentador"};
  const int pines_fijas[] = {25, 26, 27, 33};
  for (int i = 0; i < SALIDAS_FIJAS; i++) {
    cuerpo += std::string("\"") + fijas[i] + "\":{\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,"
              "\"pin\":" + std::to_string(pines_fijas[i]) + (i < 2 ? ",\"pin_pulso\":null" : "") + "},";
  }
  const char* const funciones[] = {"extraccion", "extraccion", "extraccion", "humedad", "humedad", "calor"};
  const int pines[] = {13, 14, 16, 17, 18, 19};
  for (int i = 0; i < MAX_EXTRAS; i++) {
    std::string id = std::string("salida_extra_00") + std::to_string(i);  // 16 letras
    cuerpo += "\"" + id + "\":{\"funcion\":\"" + funciones[i] +
              "\",\"conmutador\":\"sin_declarar\",\"activo_bajo\":false,\"pin\":" +
              std::to_string(pines[i]) + (i == 3 || i == 4 ? ",\"pin_pulso\":null" : "") +
              ",\"instalada\":true}";
    cuerpo += i + 1 < MAX_EXTRAS ? "," : "";
  }
  cuerpo += "},\"sensores\":{\"deposito\":{\"pin\":32},\"sustrato\":{\"pin\":4},"
            "\"suelo_1\":{\"pin\":34},\"suelo_2\":{\"pin\":35}},"
            "\"i2c\":{\"sda\":21,\"scl\":22}}";
  TEST_ASSERT_TRUE(cuerpo.size() <= 2048 * 3 / 4);
  Respuesta r = put_composicion(cuerpo, "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL_MESSAGE(200, r.codigo, r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(MAX_SALIDAS, composicion.cuantas);
}

void test_con_la_composicion_invalida_repetir_la_de_uso_la_guarda() {
  entorno.composicion_invalida = true;
  const char* igual = "{\"salidas\":{\"ventilador\":{\"pin\":27}}}";
  espera_error(put_composicion(igual, nullptr), 401, "no_autorizado");
  Respuesta r = put_composicion(igual, "Bearer clave-de-la-caja");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(1, composiciones_guardadas);
  TEST_ASSERT_FALSE(entorno.composicion_invalida);
  // Ya guardada, repetirla no escribe.
  TEST_ASSERT_EQUAL(200, put_composicion(igual, nullptr).codigo);
  TEST_ASSERT_EQUAL(1, composiciones_guardadas);
}

void test_salidas_activas_bajo_sigue_admitiendo_solo_las_cuatro() {
  TEST_ASSERT_EQUAL(200, put_composicion(TERCER_ATOMIZADOR, "Bearer clave-de-la-caja").codigo);
  espera_error(put_ajustes("{\"salidas_activas_bajo\":[\"atomizador_c\"]}"), 422, "ajuste_invalido");
}

// La foto con un tercer atomizador y un segundo ventilador detrás de las de siempre.
void foto_con_anadidas() {
  foto.cuantas_extras = 2;
  foto.extras[0].id = "atomizador_c";
  foto.extras[0].funcion = Funcion::Humedad;
  foto.extras[0].estado.motivo = motivo::EN_CONSIGNA;
  foto.extras[1].id = "ventilador_2";
  foto.extras[1].funcion = Funcion::Extraccion;
  foto.extras[1].estado.motivo = motivo::EN_CONSIGNA;
}

void test_prueba_de_una_salida_anadida_con_el_maximo_de_su_funcion() {
  foto_con_anadidas();
  espera_error(post_prueba("{\"actuador\":\"atomizador_c\",\"duracion_s\":6}"), 422, "prueba_invalida");
  espera_error(post_prueba("{\"actuador\":\"atomizador_d\",\"duracion_s\":1}"), 422, "prueba_invalida");
  Respuesta r = post_prueba("{\"actuador\":\"ventilador_2\",\"duracion_s\":10}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"activa\":true,\"actuador\":\"ventilador_2\",\"restante_s\":10}",
                           r.cuerpo.c_str());
  TEST_ASSERT_TRUE(prueba.actuador(reloj_ms) == actuador_de_indice(SALIDAS_FIJAS + 1));
  reloj_ms += 10000;
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"atomizador_c\",\"duracion_s\":5}").codigo);
  TEST_ASSERT_TRUE(prueba.actuador(reloj_ms) == actuador_de_indice(SALIDAS_FIJAS));
}

void test_prueba_de_un_atomizador_anadido_sin_agua_o_no_instalado_da_409() {
  foto_con_anadidas();
  foto.deposito_instalado = true;
  foto.deposito_sin_agua = true;
  espera_error(post_prueba("{\"actuador\":\"atomizador_c\",\"duracion_s\":1}"), 409, "sin_agua");
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador_2\",\"duracion_s\":1}").codigo);
  reloj_ms += 2000;
  foto.deposito_sin_agua = false;
  foto.extras[0].estado = actuador_sin_control(false);
  espera_error(post_prueba("{\"actuador\":\"atomizador_c\",\"duracion_s\":1}"), 409, "no_instalado");
}

void test_historial_con_columnas_de_las_anadidas() {
  entorno.columnas_extra = {"atomizador_c", "ventilador_2"};
  MuestraHistorial m;
  m.uptime_s = 60;
  m.extras[0] = 0.5;
  m.extras[1] = 1;
  historial.anadir(m);
  Respuesta r = pedir_historial();
  TEST_ASSERT_EQUAL(200, r.codigo);
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, r.cuerpo) == DeserializationError::Ok);
  JsonArrayConst campos = d["campos"];
  TEST_ASSERT_EQUAL(10, campos.size());
  TEST_ASSERT_EQUAL_STRING("calentador", campos[7].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("atomizador_c", campos[8].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("ventilador_2", campos[9].as<const char*>());
  JsonArrayConst ultima = d["muestras"][d["muestras"].size() - 1];
  TEST_ASSERT_EQUAL(10, ultima.size());
  TEST_ASSERT_EQUAL_DOUBLE(0.5, ultima[8].as<double>());
  TEST_ASSERT_EQUAL_DOUBLE(1, ultima[9].as<double>());
}


// --- /api/manual ---

const char* const RUTA_MANUAL = "/api/manual";

Respuesta put_manual(const std::string& cuerpo, const char* autorizacion = CLAVE_PRUEBA,
                     const char* tipo = "application/json") {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = RUTA_MANUAL;
  if (tipo != nullptr) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = tipo;
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

const char* const TODO_AUTO =
    "{\"atomizador_a\":\"auto\",\"atomizador_b\":\"auto\",\"ventilador\":\"auto\",\"calentador\":\"auto\"}";

void test_manual_de_fabrica_todo_en_auto() {
  Respuesta r = pedir("GET", RUTA_MANUAL);
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(TODO_AUTO, r.cuerpo.c_str());
}

void test_manual_cambia_solo_lo_pedido() {
  Respuesta r = put_manual("{\"calentador\":\"encendido\",\"ventilador\":\"apagado\"}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"atomizador_a\":\"auto\",\"atomizador_b\":\"auto\",\"ventilador\":\"apagado\",\"calentador\":\"encendido\"}",
      r.cuerpo.c_str());
  TEST_ASSERT_TRUE(manual_api.de(indice_de(Actuador::Calentador)) == ModoManual::Encendido);
  TEST_ASSERT_TRUE(manual_api.de(indice_de(Actuador::Ventilador)) == ModoManual::Apagado);
  TEST_ASSERT_EQUAL(200, put_manual("{\"ventilador\":\"auto\"}").codigo);
  TEST_ASSERT_TRUE(manual_api.de(indice_de(Actuador::Ventilador)) == ModoManual::Auto);
  TEST_ASSERT_TRUE(manual_api.de(indice_de(Actuador::Calentador)) == ModoManual::Encendido);
  // No toca la NVS.
  TEST_ASSERT_EQUAL(0, guardados);
  TEST_ASSERT_EQUAL(0, servicios_guardados);
}

void test_manual_pide_siempre_la_contrasena() {
  entorno.clave_actualizacion = "";
  espera_error(put_manual("{\"calentador\":\"encendido\"}"), 403, "manual_desactivado");
  entorno.clave_actualizacion = "clave-de-la-caja";
  const char* const malas[] = {nullptr, "Bearer otra-clave-1234", "Bearer ", "clave-de-la-caja"};
  for (const char* mala : malas) {
    Respuesta r = put_manual("{\"calentador\":\"encendido\"}", mala);
    espera_error(r, 401, "no_autorizado");
    TEST_ASSERT_EQUAL_STRING("Bearer", r.autenticar.c_str());
  }
  // Antes de mirar el cuerpo, y también para apagar o volver a auto.
  espera_error(put_manual("{no es json", nullptr), 401, "no_autorizado");
  espera_error(put_manual("{\"calentador\":\"auto\"}", nullptr), 401, "no_autorizado");
  TEST_ASSERT_FALSE(manual_api.alguna());
}

void test_manual_con_cuerpos_que_no_valen_da_422() {
  const char* const malos[] = {
      "{}",
      "{\"calentador\":\"si\"}",
      "{\"calentador\":true}",
      "{\"calentador\":1}",
      "{\"luz\":\"encendido\"}",
      "{\"calentador\":\"encendido\",\"otra\":\"auto\"}",
  };
  for (const char* malo : malos) {
    espera_error(put_manual(malo), 422, "manual_invalido");
  }
  TEST_ASSERT_FALSE(manual_api.alguna());
  espera_error(put_manual("{no es json"), 400, "json_invalido");
  espera_error(put_manual("{\"calentador\":\"auto\"}", CLAVE_PRUEBA, "text/plain"), 415,
               "tipo_no_soportado");
}

void test_manual_no_enciende_un_calentador_que_no_hay() {
  foto.calentador.instalado = false;
  espera_error(put_manual("{\"calentador\":\"encendido\",\"ventilador\":\"encendido\"}"), 409,
               "no_instalado");
  TEST_ASSERT_FALSE(manual_api.alguna());
  // Apagarlo o dejarlo en auto sí vale.
  TEST_ASSERT_EQUAL(200, put_manual("{\"calentador\":\"apagado\"}").codigo);
}

void test_manual_y_prueba_no_encienden_una_de_siempre_que_no_hay() {
  foto.ventilador.instalado = false;
  foto.atomizador_a.instalado = false;
  espera_error(put_manual("{\"ventilador\":\"encendido\"}"), 409, "no_instalado");
  espera_error(put_manual("{\"atomizador_a\":\"encendido\"}"), 409, "no_instalado");
  TEST_ASSERT_FALSE(manual_api.alguna());
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 409, "no_instalado");
  espera_error(post_prueba("{\"actuador\":\"atomizador_a\",\"duracion_s\":2}"), 409,
               "no_instalado");
}

void test_manual_otros_metodos_405_y_sin_entorno_503() {
  Respuesta r = pedir("POST", RUTA_MANUAL);
  espera_error(r, 405, "metodo_no_permitido");
  TEST_ASSERT_EQUAL_STRING("GET, PUT", r.allow.c_str());
  entorno.manual = nullptr;
  espera_error(pedir("GET", RUTA_MANUAL), 503, "ocupado");
}

void test_manual_sale_en_el_estado() {
  foto.manual.modo[indice_de(Actuador::Ventilador)] = ModoManual::Encendido;
  JsonDocument d;
  TEST_ASSERT_TRUE(deserializeJson(d, pedir("GET", "/api/estado").cuerpo) == DeserializationError::Ok);
  TEST_ASSERT_EQUAL_STRING("encendido", d["manual"]["ventilador"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("auto", d["manual"]["calentador"].as<const char*>());
}

void test_prueba_de_una_salida_en_manual_da_409() {
  manual_api.modo[indice_de(Actuador::Ventilador)] = ModoManual::Apagado;
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 409, "manual");
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));
  // Las demás, sí.
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"calentador\",\"duracion_s\":5}").codigo);
}

// --- El código de la NVS en los 500 ---

// --- /api/clave ---

const char* const RUTA_CLAVE = "/api/clave";

Respuesta put_clave(const std::string& cuerpo, const char* autorizacion = CLAVE_PRUEBA,
                    const char* tipo = "application/json") {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = RUTA_CLAVE;
  if (tipo != nullptr) {
    p.tiene_tipo_contenido = true;
    p.tipo_contenido = tipo;
  }
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

void test_clave_se_cambia_con_la_actual_y_la_vieja_deja_de_valer() {
  entorno.ota.habilitado = true;
  Respuesta r = put_clave("{\"nueva\":\"otra-clave-9876\"}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"clave\":true,\"auth\":\"ninguna\",\"ota\":{\"habilitado\":true}}",
                           r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, claves_guardadas);
  TEST_ASSERT_EQUAL_STRING("otra-clave-9876", ultima_clave_guardada.c_str());
  TEST_ASSERT_EQUAL_STRING("otra-clave-9876", entorno.clave_actualizacion.c_str());
  // Sin la casilla del token, las escrituras siguen abiertas.
  TEST_ASSERT_EQUAL_STRING("", entorno.token.c_str());

  // Desde la siguiente petición: la vieja ya no abre nada y la nueva sí.
  espera_error(put_clave("{\"nueva\":\"una-tercera-123\"}"), 401, "no_autorizado");
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 401, "no_autorizado");
  espera_error(put_manual("{\"ventilador\":\"apagado\"}"), 401, "no_autorizado");
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}",
                                     "Bearer otra-clave-9876").codigo);
  TEST_ASSERT_EQUAL(200, put_clave("{\"nueva\":\"una-tercera-123\"}", "Bearer otra-clave-9876").codigo);
  TEST_ASSERT_EQUAL_STRING("una-tercera-123", entorno.clave_actualizacion.c_str());
  // Cambiarla no toca lo que estuviera en marcha.
  TEST_ASSERT_TRUE(prueba.activa(reloj_ms));
}

void test_clave_con_el_token_activado_el_token_pasa_a_ser_la_nueva() {
  entorno.token = "clave-de-la-caja";
  entorno.ota.habilitado = true;
  Respuesta r = put_clave("{\"nueva\":\"otra-clave-9876\"}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"clave\":true,\"auth\":\"token\",\"ota\":{\"habilitado\":true}}",
                           r.cuerpo.c_str());
  TEST_ASSERT_EQUAL_STRING("otra-clave-9876", entorno.token.c_str());
  // Las escrituras piden ya la nueva; la vieja no vale.
  espera_error(escribir("PUT", "/api/servicio", "{\"fuera_de_servicio\":true}",
                        "Bearer clave-de-la-caja"),
               401, "no_autorizado");
  TEST_ASSERT_EQUAL(200, escribir("PUT", "/api/servicio", "{\"fuera_de_servicio\":true}",
                                  "Bearer otra-clave-9876").codigo);
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/info").cuerpo);
  TEST_ASSERT_EQUAL_STRING("token", d["auth"].as<const char*>());
}

void test_clave_se_quita_con_null() {
  entorno.token = "clave-de-la-caja";
  entorno.ota.habilitado = true;
  // Algo encendido a mano y una prueba en curso: sin contraseña no habría cómo apagarlos.
  TEST_ASSERT_EQUAL(200, put_manual("{\"calentador\":\"encendido\"}").codigo);
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":10}").codigo);

  Respuesta r = put_clave("{\"nueva\":null}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING("{\"clave\":false,\"auth\":\"ninguna\",\"ota\":{\"habilitado\":false}}",
                           r.cuerpo.c_str());
  TEST_ASSERT_EQUAL(1, claves_guardadas);
  TEST_ASSERT_EQUAL_STRING("", ultima_clave_guardada.c_str());
  TEST_ASSERT_EQUAL_STRING("", entorno.clave_actualizacion.c_str());
  TEST_ASSERT_EQUAL_STRING("", entorno.token.c_str());
  TEST_ASSERT_FALSE(manual_api.alguna());
  TEST_ASSERT_FALSE(prueba.activa(reloj_ms));

  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/info").cuerpo);
  TEST_ASSERT_EQUAL_STRING("ninguna", d["auth"].as<const char*>());
  TEST_ASSERT_FALSE(d["ota"]["habilitado"].as<bool>());
  // Las escrituras quedan abiertas, y la prueba y el modo manual, cerrados.
  TEST_ASSERT_EQUAL(200, escribir("PUT", "/api/servicio", "{\"fuera_de_servicio\":true}", nullptr).codigo);
  espera_error(post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}"), 403, "prueba_desactivada");
  espera_error(put_manual("{\"calentador\":\"encendido\"}"), 403, "manual_desactivado");
  // Y ya no hay nada que cambiar por aquí: ponerla otra vez es cosa del portal.
  espera_error(put_clave("{\"nueva\":\"otra-clave-9876\"}"), 403, "clave_desactivada");
  espera_error(put_clave("{\"nueva\":\"otra-clave-9876\"}", nullptr), 403, "clave_desactivada");
  TEST_ASSERT_EQUAL(1, claves_guardadas);
}

void test_clave_sin_la_actual_o_con_una_mala_da_401_y_no_cambia_nada() {
  entorno.token = "clave-de-la-caja";
  const char* const malas[] = {nullptr, "Bearer otra-clave-1234", "Bearer ", "clave-de-la-caja"};
  for (const char* mala : malas) {
    Respuesta r = put_clave("{\"nueva\":\"la-del-intruso\"}", mala);
    espera_error(r, 401, "no_autorizado");
    TEST_ASSERT_EQUAL_STRING("Bearer", r.autenticar.c_str());
  }
  TEST_ASSERT_EQUAL(0, claves_guardadas);
  TEST_ASSERT_EQUAL_STRING("clave-de-la-caja", entorno.clave_actualizacion.c_str());
  TEST_ASSERT_EQUAL_STRING("clave-de-la-caja", entorno.token.c_str());
  // No es una escritura de las del token: pide siempre la contraseña, con casilla o sin ella.
  TEST_ASSERT_FALSE(es_escritura("PUT", RUTA_CLAVE));
  setUp();
  // Antes de mirar el cuerpo: sin la contraseña no se dice si el cambio valdría.
  espera_error(put_clave("{no es json", nullptr), 401, "no_autorizado");
  espera_error(put_clave("{\"nueva\":null}", "Bearer otra-clave-1234"), 401, "no_autorizado");
  TEST_ASSERT_EQUAL(0, claves_guardadas);
}

void test_clave_los_intentos_fallidos_se_frenan() {
  for (uint32_t i = 0; i < INTENTOS_CLAVE_MAXIMOS; i++) {
    reloj++;
    espera_error(put_clave("{\"nueva\":null}", "Bearer probando-0000"), 401, "no_autorizado");
  }
  // Con el freno puesto no vale ni la buena, y la respuesta dice cuánto esperar.
  Respuesta r = put_clave("{\"nueva\":null}");
  espera_error(r, 429, "demasiados_intentos");
  TEST_ASSERT_EQUAL(INTENTOS_CLAVE_ESPERA_S, r.reintentar_s);
  reloj += INTENTOS_CLAVE_ESPERA_S - 1;
  r = put_clave("{\"nueva\":null}", "Bearer probando-0001");
  espera_error(r, 429, "demasiados_intentos");
  TEST_ASSERT_EQUAL(1, r.reintentar_s);
  TEST_ASSERT_EQUAL(0, claves_guardadas);
  TEST_ASSERT_EQUAL_STRING("clave-de-la-caja", entorno.clave_actualizacion.c_str());
  // Lo demás no se frena: solo esta ruta.
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"ventilador\",\"duracion_s\":5}").codigo);

  // Pasada la espera se puede otra vez, y acertar pone la cuenta a cero.
  reloj += 1;
  for (uint32_t i = 0; i + 1 < INTENTOS_CLAVE_MAXIMOS; i++) {
    espera_error(put_clave("{\"nueva\":null}", "Bearer probando-0002"), 401, "no_autorizado");
  }
  TEST_ASSERT_EQUAL(200, put_clave("{\"nueva\":\"otra-clave-9876\"}").codigo);
  for (uint32_t i = 0; i + 1 < INTENTOS_CLAVE_MAXIMOS; i++) {
    espera_error(put_clave("{\"nueva\":null}", "Bearer probando-0003"), 401, "no_autorizado");
  }
  TEST_ASSERT_EQUAL(200, put_clave("{\"nueva\":null}", "Bearer otra-clave-9876").codigo);
}

void test_clave_nueva_que_no_vale_da_422() {
  const char* const malos[] = {
      "{\"nueva\":\"corta\"}",          "{\"nueva\":\"con espacios dentro\"}",
      "{\"nueva\":\"contraseña-con-eñe\"}", "{\"nueva\":\"\"}",
      "{\"nueva\":12345678}",           "{\"nueva\":true}",
      "{\"nueva\":[\"clave-de-otra\"]}", "{}",
      "{\"nueva\":\"otra-clave-9876\",\"actual\":\"clave-de-la-caja\"}"};
  for (const char* malo : malos) {
    Respuesta r = put_clave(malo);
    TEST_ASSERT_EQUAL_MESSAGE(422, r.codigo, malo);
    espera_error(r, 422, "clave_invalida");
  }
  Respuesta r = put_clave(std::string("{\"nueva\":\"") + std::string(65, 'a') + "\"}");
  espera_error(r, 422, "clave_invalida");
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL_STRING("nueva", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL(200, put_clave(std::string("{\"nueva\":\"") + std::string(64, 'a') + "\"}").codigo);
  TEST_ASSERT_EQUAL(1, claves_guardadas);
}

void test_clave_cuerpo_que_no_es_json_y_otros_metodos() {
  espera_error(put_clave("{no es json"), 400, "json_invalido");
  espera_error(put_clave("[]"), 400, "json_invalido");
  espera_error(put_clave("{\"nueva\":null}", CLAVE_PRUEBA, "text/plain"), 415, "tipo_no_soportado");
  espera_error(put_clave("{\"nueva\":null}", CLAVE_PRUEBA, nullptr), 415, "tipo_no_soportado");
  espera_error(put_clave(std::string(CUERPO_MAXIMO + 1, ' ')), 413, "cuerpo_demasiado_grande");
  TEST_ASSERT_EQUAL(0, claves_guardadas);
  for (const char* metodo : {"GET", "POST", "DELETE"}) {
    Respuesta r = pedir(metodo, RUTA_CLAVE);
    espera_error(r, 405, "metodo_no_permitido");
    TEST_ASSERT_EQUAL_STRING("PUT", r.allow.c_str());
  }
  entorno.reloj_s = nullptr;
  espera_error(put_clave("{\"nueva\":null}"), 503, "ocupado");
}

void test_clave_si_no_se_puede_guardar_da_500_y_no_cambia_nada() {
  entorno.token = "clave-de-la-caja";
  entorno.ota.habilitado = true;
  TEST_ASSERT_EQUAL(200, put_manual("{\"ventilador\":\"encendido\"}").codigo);
  clave_guardada_ok = false;
  entorno.error_nvs = []() { return std::string("ESP_ERR_NVS_NOT_ENOUGH_SPACE"); };
  for (const char* cuerpo : {"{\"nueva\":\"otra-clave-9876\"}", "{\"nueva\":null}"}) {
    Respuesta r = put_clave(cuerpo);
    espera_error(r, 500, "error_interno");
    TEST_ASSERT_NOT_NULL(std::strstr(r.cuerpo.c_str(), "ESP_ERR_NVS_NOT_ENOUGH_SPACE"));
  }
  TEST_ASSERT_EQUAL(2, claves_guardadas);
  TEST_ASSERT_EQUAL_STRING("clave-de-la-caja", entorno.clave_actualizacion.c_str());
  TEST_ASSERT_EQUAL_STRING("clave-de-la-caja", entorno.token.c_str());
  TEST_ASSERT_TRUE(entorno.ota.habilitado);
  TEST_ASSERT_TRUE(manual_api.alguna());
  // Sin quien guarde, lo mismo.
  entorno.guardar_clave = nullptr;
  espera_error(put_clave("{\"nueva\":null}"), 500, "error_interno");
  TEST_ASSERT_EQUAL_STRING("clave-de-la-caja", entorno.clave_actualizacion.c_str());
}

void test_clave_la_misma_no_gasta_una_escritura() {
  Respuesta r = put_clave("{\"nueva\":\"clave-de-la-caja\"}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL(0, claves_guardadas);
}

void test_clave_nunca_sale_en_las_respuestas() {
  entorno.token = "clave-de-la-caja";
  const char* const NUEVA = "otra-clave-9876";
  std::vector<Respuesta> respuestas;
  respuestas.push_back(put_clave("{\"nueva\":\"la-del-intruso\"}", "Bearer la-que-no-es-1"));
  respuestas.push_back(put_clave("{\"nueva\":\"corta\"}"));
  respuestas.push_back(put_clave("{\"nueva\":\"con espacio\",\"otra-clave-9876\":1}"));
  clave_guardada_ok = false;
  respuestas.push_back(put_clave(std::string("{\"nueva\":\"") + NUEVA + "\"}"));
  clave_guardada_ok = true;
  respuestas.push_back(put_clave(std::string("{\"nueva\":\"") + NUEVA + "\"}"));
  respuestas.push_back(pedir("GET", "/api/info"));
  respuestas.push_back(pedir("GET", "/api/estado"));
  respuestas.push_back(put_clave("{\"nueva\":null}", "Bearer otra-clave-9876"));
  for (const Respuesta& r : respuestas) {
    for (const char* secreto : {"clave-de-la-caja", "la-que-no-es-1", "la-del-intruso", "corta\"",
                                "con espacio"}) {
      TEST_ASSERT_TRUE_MESSAGE(r.cuerpo.find(secreto) == std::string::npos, r.cuerpo.c_str());
    }
  }
  // La nueva solo aparece como nombre de un campo desconocido que mandó el cliente.
  TEST_ASSERT_TRUE(respuestas[4].cuerpo.find(NUEVA) == std::string::npos);
  TEST_ASSERT_TRUE(respuestas[5].cuerpo.find(NUEVA) == std::string::npos);
  TEST_ASSERT_TRUE(respuestas[6].cuerpo.find(NUEVA) == std::string::npos);
}


void test_un_fallo_al_guardar_dice_el_codigo_de_la_nvs() {
  servicio_guardado_ok = false;
  entorno.error_nvs = []() { return std::string("ESP_FAIL"); };
  Respuesta r = put("{\"fuera_de_servicio\":true}", "application/json", "/api/servicio");
  espera_error(r, 500, "error_interno");
  JsonDocument d;
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(1, d["error"]["detalles"].size());
  TEST_ASSERT_EQUAL_STRING("nvs", d["error"]["detalles"][0]["campo"].as<const char*>());
  TEST_ASSERT_EQUAL_STRING("ESP_FAIL", d["error"]["detalles"][0]["motivo"].as<const char*>());
  // Las consignas, igual.
  guardado_ok = false;
  r = put("{\"humedad\":{\"objetivo_pct\":85}}");
  espera_error(r, 500, "error_interno");
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL_STRING("ESP_FAIL", d["error"]["detalles"][0]["motivo"].as<const char*>());
  // Sin código conocido, `detalles` va vacío.
  entorno.error_nvs = []() { return std::string(); };
  r = put("{\"fuera_de_servicio\":true}", "application/json", "/api/servicio");
  deserializeJson(d, r.cuerpo);
  TEST_ASSERT_EQUAL(0, d["error"]["detalles"].size());
}

// --- /api/luces ---

Respuesta put_luces(const std::string& cuerpo, const char* autorizacion = CLAVE_PRUEBA) {
  Peticion p;
  p.metodo = "PUT";
  p.ruta = "/api/luces";
  p.tiene_tipo_contenido = true;
  p.tipo_contenido = "application/json";
  p.cuerpo = cuerpo;
  p.longitud_cuerpo = cuerpo.size();
  if (autorizacion != nullptr) {
    p.tiene_autorizacion = true;
    p.autorizacion = autorizacion;
  }
  return atender(p, entorno);
}

void con_luces() {
  foto.uptime_s = reloj;
  foto.cuantas_extras = 3;
  const char* const ids[] = {"luz_azul", "aire", "luz_roja"};
  for (int i = 0; i < 3; i++) {
    foto.extras[i] = ActuadorExtra();
    foto.extras[i].id = ids[i];
    foto.extras[i].funcion = i == 1 ? Funcion::Recirculacion : Funcion::Luz;
    foto.extras[i].estado.instalado = true;
  }
}

void test_luces_a_mano_ida_y_vuelta() {
  con_luces();
  TEST_ASSERT_EQUAL_STRING(
      "{\"luz_azul\":{\"modo\":\"auto\",\"restante_s\":0,\"brillo_pct\":null},"
      "\"luz_roja\":{\"modo\":\"auto\",\"restante_s\":0,\"brillo_pct\":null}}",
      pedir("GET", "/api/luces").cuerpo.c_str());
  Respuesta r = put_luces(
      "{\"luz_roja\":{\"modo\":\"encendido\",\"duracion_s\":900,\"brillo_pct\":60},"
      "\"luz_azul\":{\"modo\":\"apagado\"}}");
  TEST_ASSERT_EQUAL(200, r.codigo);
  TEST_ASSERT_EQUAL_STRING(
      "{\"luz_azul\":{\"modo\":\"apagado\",\"restante_s\":72000,\"brillo_pct\":null},"
      "\"luz_roja\":{\"modo\":\"encendido\",\"restante_s\":900,\"brillo_pct\":60}}",
      r.cuerpo.c_str());
  // La posición es la de `extras`: la 2, no la segunda luz.
  TEST_ASSERT_TRUE(luces_api.luz[2].modo == ModoManual::Encendido);
  TEST_ASSERT_TRUE(luces_api.luz[1].modo == ModoManual::Auto);
  // En el estado, y al acabarse el tiempo vuelve a auto.
  foto.luces_a_mano = luces_api;
  foto.uptime_s = reloj + 899;
  JsonDocument d;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL(1, d["luces_a_mano"]["luz_roja"]["restante_s"].as<int>());
  foto.uptime_s = reloj + 900;
  deserializeJson(d, pedir("GET", "/api/estado").cuerpo);
  TEST_ASSERT_EQUAL_STRING("auto", d["luces_a_mano"]["luz_roja"]["modo"].as<const char*>());
  // A mano no se prueba; devuelta a auto, sí. Las demás se quedan como estaban.
  espera_error(post_prueba("{\"actuador\":\"luz_roja\",\"duracion_s\":5}"), 409, "manual");
  TEST_ASSERT_EQUAL(200, put_luces("{\"luz_roja\":{\"modo\":\"auto\"}}").codigo);
  TEST_ASSERT_TRUE(luces_api.luz[0].modo == ModoManual::Apagado);
  TEST_ASSERT_EQUAL(200, post_prueba("{\"actuador\":\"luz_roja\",\"duracion_s\":5}").codigo);
}

void test_luces_a_mano_lo_que_no_vale() {
  con_luces();
  for (const char* malo : {
           "{}", "{\"aire\":{\"modo\":\"encendido\"}}", "{\"ventilador\":{\"modo\":\"encendido\"}}",
           "{\"luz_9\":{\"modo\":\"auto\"}}", "{\"luz_azul\":\"encendido\"}", "{\"luz_azul\":{}}",
           "{\"luz_azul\":{\"modo\":\"si\"}}",
           "{\"luz_azul\":{\"modo\":\"encendido\",\"duracion_s\":9}}",
           "{\"luz_azul\":{\"modo\":\"encendido\",\"duracion_s\":72001}}",
           "{\"luz_azul\":{\"modo\":\"encendido\",\"brillo_pct\":0}}",
           "{\"luz_azul\":{\"modo\":\"apagado\",\"brillo_pct\":50}}",
           "{\"luz_azul\":{\"modo\":\"auto\",\"duracion_s\":60}}",
           "{\"luz_roja\":{\"modo\":\"encendido\"},\"luz_azul\":{\"modo\":\"encendido\",\"x\":1}}"}) {
    espera_error(put_luces(malo), 422, "luces_invalidas");
    TEST_ASSERT_FALSE_MESSAGE(luces_api.alguna(reloj), malo);
  }
  foto.extras[0].estado.instalado = false;
  espera_error(put_luces("{\"luz_azul\":{\"modo\":\"encendido\"}}"), 422, "luces_invalidas");
}

void test_luces_a_mano_pide_siempre_la_contrasena() {
  con_luces();
  const char* cuerpo = "{\"luz_azul\":{\"modo\":\"encendido\"}}";
  espera_error(put_luces(cuerpo, nullptr), 401, "no_autorizado");
  espera_error(put_luces(cuerpo, "Bearer otra-clave"), 401, "no_autorizado");
  entorno.clave_actualizacion.clear();
  espera_error(put_luces(cuerpo), 403, "manual_desactivado");
  TEST_ASSERT_FALSE(luces_api.alguna(reloj));
  TEST_ASSERT_EQUAL(405, pedir("DELETE", "/api/luces").codigo);
  entorno.luces_a_mano = nullptr;
  espera_error(pedir("GET", "/api/luces"), 503, "ocupado");
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_info);
  RUN_TEST(test_info_dice_el_modelo_de_cada_sensor);
  RUN_TEST(test_los_fallos_nombran_el_modelo_montado);
  RUN_TEST(test_capacidades_en_info_y_en_el_txt_de_mdns);
  RUN_TEST(test_estado_lleva_la_misma_mac_que_info);
  RUN_TEST(test_estado_con_todo_en_orden);
  RUN_TEST(test_estado_con_el_sht45_caido_da_null_y_no_ceros);
  RUN_TEST(test_estado_sin_ninguna_lectura_todavia);
  RUN_TEST(test_estado_con_lectura_vieja_y_cada_codigo_de_fallo);
  RUN_TEST(test_estado_actuador_no_instalado_y_encendido);
  RUN_TEST(test_estado_lleva_el_grupo_diagnostico);
  RUN_TEST(test_registro_de_arranques);
  RUN_TEST(test_registro_con_otros_metodos_da_405_mientras_arranca_503_y_sin_token);
  RUN_TEST(test_placa_devuelve_la_ficha_que_da_el_entorno);
  RUN_TEST(test_placa_con_otros_metodos_da_405_mientras_arranca_503_y_sin_token);
  RUN_TEST(test_get_consignas);
  RUN_TEST(test_put_parcial_del_contrato);
  RUN_TEST(test_put_acepta_content_type_con_charset);
  RUN_TEST(test_put_rechazado_del_contrato);
  RUN_TEST(test_put_campo_desconocido);
  RUN_TEST(test_put_json_invalido);
  RUN_TEST(test_put_sin_content_type_json);
  RUN_TEST(test_put_cuerpo_demasiado_grande);
  RUN_TEST(test_put_fallo_al_guardar);
  RUN_TEST(test_metodo_no_permitido_lleva_allow);
  RUN_TEST(test_get_ajustes);
  RUN_TEST(test_put_ajustes_parcial);
  RUN_TEST(test_put_ajustes_rechazado);
  RUN_TEST(test_put_ajustes_rafaga_y_reposo_de_la_caja);
  RUN_TEST(test_put_consignas_no_baja_la_pausa_hasta_el_reposo_de_la_caja);
  RUN_TEST(test_put_ajustes_campo_desconocido);
  RUN_TEST(test_put_ajustes_json_invalido_y_tipo);
  RUN_TEST(test_put_ajustes_cuerpo_demasiado_grande);
  RUN_TEST(test_put_ajustes_fallo_al_guardar);
  RUN_TEST(test_cambiar_la_polaridad_pide_la_contrasena_de_actualizacion);
  RUN_TEST(test_get_composicion);
  RUN_TEST(test_cambiar_la_composicion_pide_la_contrasena_y_reinicia);
  RUN_TEST(test_la_composicion_cambia_tambien_la_polaridad);
  RUN_TEST(test_composicion_sin_contrasena_de_actualizacion);
  RUN_TEST(test_composicion_que_no_vale_da_422_y_no_toca_nada);
  RUN_TEST(test_composicion_solo_get_y_put);
  RUN_TEST(test_composicion_declara_no_instaladas_las_de_siempre_y_el_scd40);
  RUN_TEST(test_composicion_y_ajustes_dicen_lo_mismo_del_calentador);
  RUN_TEST(test_estado_sin_scd40_no_da_fallo_ni_lecturas);
  RUN_TEST(test_manual_y_prueba_no_encienden_una_de_siempre_que_no_hay);
  RUN_TEST(test_anadir_una_salida_pide_la_contrasena_y_reinicia);
  RUN_TEST(test_mover_un_pin_pide_la_contrasena);
  RUN_TEST(test_composicion_con_pines_que_no_valen_o_funciones_futuras_da_422);
  RUN_TEST(test_composicion_crea_luz_recirculacion_y_bomba_solo_con_flotador);
  RUN_TEST(test_una_composicion_completa_cabe_en_el_cuerpo);
  RUN_TEST(test_con_la_composicion_invalida_repetir_la_de_uso_la_guarda);
  RUN_TEST(test_salidas_activas_bajo_sigue_admitiendo_solo_las_cuatro);
  RUN_TEST(test_prueba_de_una_salida_anadida_con_el_maximo_de_su_funcion);
  RUN_TEST(test_prueba_de_un_atomizador_anadido_sin_agua_o_no_instalado_da_409);
  RUN_TEST(test_historial_con_columnas_de_las_anadidas);
  RUN_TEST(test_sin_contrasena_de_actualizacion_la_polaridad_no_se_cambia_por_la_api);
  RUN_TEST(test_repetir_la_polaridad_que_hay_no_pide_contrasena);
  RUN_TEST(test_una_polaridad_que_no_vale_da_422_antes_de_pedir_nada);
  RUN_TEST(test_si_la_polaridad_no_se_guarda_no_cambia);
  RUN_TEST(test_con_token_la_polaridad_se_cambia_con_la_misma_contrasena);
  RUN_TEST(test_ajustes_metodo_no_permitido_lleva_allow);
  RUN_TEST(test_ajustes_mientras_arranca);
  RUN_TEST(test_put_ajustes_pone_la_correccion_del_sht45);
  RUN_TEST(test_estado_publica_el_sht45_corregido_y_aparte_lo_medido);
  RUN_TEST(test_una_correccion_no_da_valores_con_el_sht45_caido);
  RUN_TEST(test_estado_dice_si_el_scd40_esta_configurado);
  RUN_TEST(test_calibracion_co2_hecha);
  RUN_TEST(test_calibracion_co2_referencia_fuera_de_rango);
  RUN_TEST(test_calibracion_co2_referencia_que_no_es_un_entero_o_falta);
  RUN_TEST(test_calibracion_co2_sin_sensor_preparado);
  RUN_TEST(test_calibracion_co2_rechazada_por_el_sensor_o_sin_respuesta);
  RUN_TEST(test_calibracion_co2_metodo_incorrecto);
  RUN_TEST(test_calibracion_co2_errores_de_forma);
  RUN_TEST(test_calibracion_co2_mientras_arranca);
  RUN_TEST(test_pausa_empieza_se_alarga_y_termina);
  RUN_TEST(test_pausa_acepta_los_limites_y_los_enteros_con_decimales_a_cero);
  RUN_TEST(test_pausa_fuera_de_rango_da_422);
  RUN_TEST(test_pausa_que_no_es_un_entero_falta_o_lleva_otros_campos_da_422);
  RUN_TEST(test_pausa_errores_de_forma);
  RUN_TEST(test_pausa_con_otros_metodos_da_405);
  RUN_TEST(test_pausa_mientras_arranca);
  RUN_TEST(test_estado_lleva_la_pausa);
  RUN_TEST(test_prueba_aceptada_dice_que_actuador_y_cuanto_queda);
  RUN_TEST(test_prueba_con_repeticiones_parpadea);
  RUN_TEST(test_prueba_sin_contrasena_configurada_da_403);
  RUN_TEST(test_prueba_con_contrasena_incorrecta_o_sin_ella_da_401);
  RUN_TEST(test_prueba_pide_la_contrasena_aunque_las_escrituras_vayan_sin_token);
  RUN_TEST(test_prueba_duraciones_fuera_de_rango_dan_422);
  RUN_TEST(test_prueba_acepta_los_limites);
  RUN_TEST(test_prueba_con_campos_que_no_valen_da_422);
  RUN_TEST(test_prueba_errores_de_forma);
  RUN_TEST(test_prueba_una_sola_a_la_vez_y_espera_entre_dos_del_mismo);
  RUN_TEST(test_prueba_no_se_admite_bloqueado_no_instalado_ni_en_pausa);
  RUN_TEST(test_prueba_de_un_atomizador_sin_agua_da_409_y_las_demas_siguen);
  RUN_TEST(test_prueba_de_un_atomizador_con_agua_o_sin_sensor_se_admite);
  RUN_TEST(test_put_ajustes_activa_el_sensor_de_nivel);
  RUN_TEST(test_put_ajustes_cambia_la_potencia_del_ventilador);
  RUN_TEST(test_put_ajustes_rechaza_una_potencia_del_ventilador_que_no_vale);
  RUN_TEST(test_estado_con_el_deposito_con_agua_y_sin_agua);
  RUN_TEST(test_put_ajustes_activa_la_sonda_del_sustrato);
  RUN_TEST(test_estado_sin_sonda_del_sustrato_no_trae_el_grupo);
  RUN_TEST(test_estado_con_la_sonda_del_sustrato_leyendo);
  RUN_TEST(test_estado_sin_sensor_de_luz_es_el_de_antes);
  RUN_TEST(test_estado_con_el_sensor_de_luz);
  RUN_TEST(test_estado_con_el_segundo_sensor_de_clima);
  RUN_TEST(test_estado_con_el_aire_exterior);
  RUN_TEST(test_estado_con_el_desacuerdo_de_los_sensores_de_clima);
  RUN_TEST(test_historial_con_el_segundo_sensor_de_clima);
  RUN_TEST(test_estado_con_las_sondas_de_suelo);
  RUN_TEST(test_calibrar_las_sondas_de_suelo);
  RUN_TEST(test_estado_con_las_sondas_del_agua);
  RUN_TEST(test_calibrar_las_sondas_del_agua);
  RUN_TEST(test_quitar_el_bloqueo_del_riego);
  RUN_TEST(test_probar_el_riego_con_sus_salvaguardas);
  RUN_TEST(test_probar_el_deshumidificador);
  RUN_TEST(test_probar_el_aparato_de_frio);
  RUN_TEST(test_probar_la_valvula_de_co2);
  RUN_TEST(test_desbloquear_el_co2);
  RUN_TEST(test_el_riego_no_entra_en_el_modo_manual);
  RUN_TEST(test_put_ajustes_pone_la_correccion_de_la_sonda_del_sustrato);
  RUN_TEST(test_estado_publica_la_sonda_del_sustrato_corregida_y_aparte_lo_medido);
  RUN_TEST(test_estado_con_la_sonda_del_sustrato_caida_avisa_y_no_toca_los_actuadores);
  RUN_TEST(test_pausar_corta_la_prueba_en_curso);
  RUN_TEST(test_prueba_con_otros_metodos_da_405_y_mientras_arranca_503);
  RUN_TEST(test_estado_lleva_la_prueba_y_la_salida_de_cada_actuador);
  RUN_TEST(test_nombre_se_guarda_se_anuncia_y_sale_en_info);
  RUN_TEST(test_nombre_se_normaliza_como_en_el_portal);
  RUN_TEST(test_nombre_igual_no_escribe_en_la_nvs);
  RUN_TEST(test_nombre_sin_mdns_pide_reinicio);
  RUN_TEST(test_nombre_si_no_se_puede_guardar_no_cambia_nada);
  RUN_TEST(test_nombre_que_no_vale_da_422_con_el_criterio_del_portal);
  RUN_TEST(test_nombre_errores_de_forma_y_metodos);
  RUN_TEST(test_servicio_se_lee_se_pone_fuera_y_se_reactiva);
  RUN_TEST(test_servicio_pedir_lo_que_ya_hay_no_escribe_en_la_nvs);
  RUN_TEST(test_servicio_si_no_se_puede_guardar_no_cambia_nada);
  RUN_TEST(test_servicio_con_cuerpos_que_no_valen_da_422);
  RUN_TEST(test_servicio_errores_de_forma_metodos_y_arranque);
  RUN_TEST(test_poner_fuera_de_servicio_corta_la_prueba_y_termina_la_pausa);
  RUN_TEST(test_fuera_de_servicio_se_admite_la_prueba_pero_no_la_pausa);
  RUN_TEST(test_estado_lleva_el_fuera_de_servicio);
  RUN_TEST(test_historial_vacio_y_con_muestras);
  RUN_TEST(test_historial_pagina_con_desde_s_y_limite);
  RUN_TEST(test_historial_limite_por_encima_de_240_se_recorta);
  RUN_TEST(test_historial_desde_s_que_no_vale_da_422);
  RUN_TEST(test_historial_limite_que_no_vale_da_422);
  RUN_TEST(test_historial_con_otros_metodos_da_405_y_mientras_arranca_503);
  RUN_TEST(test_historial_sigue_abierto_con_token);
  RUN_TEST(test_ruta_que_no_existe);
  RUN_TEST(test_token_de_las_escrituras_sale_de_la_clave_de_actualizacion);
  RUN_TEST(test_con_token_las_escrituras_sin_cabecera_o_con_otro_dan_401);
  RUN_TEST(test_con_token_el_401_va_antes_de_mirar_el_cuerpo);
  RUN_TEST(test_con_token_correcto_las_escrituras_funcionan);
  RUN_TEST(test_con_token_los_get_siguen_abiertos_y_no_lo_ensenan);
  RUN_TEST(test_con_token_el_metodo_equivocado_y_la_ruta_que_no_existe_no_piden_token);
  RUN_TEST(test_sin_token_todo_funciona_como_antes);
  RUN_TEST(test_es_ruta_api);
  RUN_TEST(test_manual_de_fabrica_todo_en_auto);
  RUN_TEST(test_manual_cambia_solo_lo_pedido);
  RUN_TEST(test_manual_pide_siempre_la_contrasena);
  RUN_TEST(test_manual_con_cuerpos_que_no_valen_da_422);
  RUN_TEST(test_manual_no_enciende_un_calentador_que_no_hay);
  RUN_TEST(test_manual_otros_metodos_405_y_sin_entorno_503);
  RUN_TEST(test_manual_sale_en_el_estado);
  RUN_TEST(test_prueba_de_una_salida_en_manual_da_409);
  RUN_TEST(test_clave_se_cambia_con_la_actual_y_la_vieja_deja_de_valer);
  RUN_TEST(test_clave_con_el_token_activado_el_token_pasa_a_ser_la_nueva);
  RUN_TEST(test_clave_se_quita_con_null);
  RUN_TEST(test_clave_sin_la_actual_o_con_una_mala_da_401_y_no_cambia_nada);
  RUN_TEST(test_clave_los_intentos_fallidos_se_frenan);
  RUN_TEST(test_clave_nueva_que_no_vale_da_422);
  RUN_TEST(test_clave_cuerpo_que_no_es_json_y_otros_metodos);
  RUN_TEST(test_clave_si_no_se_puede_guardar_da_500_y_no_cambia_nada);
  RUN_TEST(test_clave_la_misma_no_gasta_una_escritura);
  RUN_TEST(test_clave_nunca_sale_en_las_respuestas);
  RUN_TEST(test_un_fallo_al_guardar_dice_el_codigo_de_la_nvs);
  RUN_TEST(test_luces_a_mano_ida_y_vuelta);
  RUN_TEST(test_luces_a_mano_lo_que_no_vale);
  RUN_TEST(test_luces_a_mano_pide_siempre_la_contrasena);
  return UNITY_END();
}
