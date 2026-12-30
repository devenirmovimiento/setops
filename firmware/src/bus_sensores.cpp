#include "bus_sensores.h"

#include <Arduino.h>
#include <Wire.h>

#include "config.h"
#include "ezo.h"

namespace bus_sensores {

namespace {

// Pines del bus: los de la composición del arranque (iniciar()); de fábrica, los de config.h.
int pin_sda = PIN_I2C_SDA;
int pin_scl = PIN_I2C_SCL;

using setops::CodigoFallo;

const uint8_t DIR_SHT45 = setops::DIRECCION_I2C_SHT45;
const uint8_t DIR_SCD40 = setops::DIRECCION_I2C_SCD40;

// SHT4x: pulso del calentador interno (110 mW durante 1 s) para secar el sensor cuando se
// condensa. Solo el SHT45: el del SHT31 es de unos pocos mW y el BME280 no tiene. La medida de
// cada modelo está en clima.h.
const uint8_t SHT45_CALENTAR = 0x2F;

// Los comandos del SCD40 y sus tiempos están en sensores.h (setops::scd40), con la
// sección de la hoja de datos de cada uno.
namespace scd4x = setops::scd40;

const uint32_t PERIODO_SHT45_MS = 2000;
// El calentador interno no debe pasar del 10 % del tiempo: un pulso de 1 s por minuto.
const uint32_t PAUSA_ENTRE_PULSOS_MS = 60000;
// Tras un pulso el sensor queda caliente y mide HR de menos: no se lee hasta que enfría.
const uint32_t ENFRIAMIENTO_MS = 20000;

const uint32_t PERIODO_SCD40_MS = 1000;
// Margen sobre los tiempos de la hoja de datos en las esperas con delay(), que puede
// quedarse un tic corto.
const uint32_t SCD40_MARGEN_MS = 10;
const uint32_t SCD40_REINTENTO_MS = 10000;
// El SCD40 da un dato cada 5 s. Si pasan 20 s sin ninguno es que se reinició y ya no
// está midiendo: hay que volver a arrancarlo.
const uint32_t SCD40_SIN_DATO_MS = 20000;
const uint8_t SCD40_FALLOS_PARA_REINICIAR = 3;

// Si los dos sensores fallan en el bus tantas veces seguidas, lo más probable es que un
// esclavo se haya quedado a medio byte sujetando SDA a 0: se libera el bus (ver
// recuperar_bus) y se mide cómo quedan las líneas (ver medir_lineas). Mismo umbral que
// el que da un sensor por caído.
const uint8_t FALLOS_DE_BUS_PARA_RECUPERAR = setops::FALLOS_SEGUIDOS_PARA_CAIDO;
const uint16_t I2C_TIEMPO_MAXIMO_MS = 50;
// Medio periodo de los pulsos manuales de SCL: 5 us, unos 100 kHz.
const uint32_t MEDIO_PULSO_US = 5;
// Lo que se espera a que una línea se asiente tras cambiarle el pull-up o el pull-down
// interno (unos 45 kΩ) antes de leerla: de sobra para el cable más largo.
const uint32_t ASIENTO_LINEA_MS = 1;

// El de temperatura y humedad, del modelo que diga la composición. `sht45` en los nombres es el
// hueco («sht45» en la API), no el modelo.
setops::LectorClima clima;
setops::SeguimientoSensor sht45;
setops::LecturaSht45 ultima_sht45;
setops::DetectorSaturacion saturacion;
uint32_t sht45_ultima_ms = 0;
bool sht45_enfriando = false;
uint32_t sht45_pulso_ms = 0;
bool sht45_hubo_pulso = false;

setops::SeguimientoSensor scd40;
setops::LecturaScd40 ultima_scd40;
enum class EstadoScd40 { Parado, EsperandoParada, Midiendo };
EstadoScd40 scd40_estado = EstadoScd40::Parado;
uint32_t scd40_siguiente_ms = 0;
uint32_t scd40_ultimo_dato_ms = 0;
uint8_t scd40_fallos_seguidos = 0;
// Lo que piden los ajustes frente a lo que el sensor ha aceptado, y cuánto lleva midiendo
// sin fallos (para recalibrar). La decisión es de setops_core; aquí solo se obedece.
setops::ConfiguracionScd40 scd40_config;
setops::EstabilidadScd40 scd40_estable;
// La presión que mide un BME280 y que ya se le ha dicho al SCD4x.
setops::PresionScd40 scd40_presion;
setops::VarianteScd4x scd40_variante = setops::VarianteScd4x::Desconocida;

// Fallos de bus (sin respuesta o CRC) seguidos de cada sensor, para recuperar el bus.
uint8_t sht45_fallos_de_bus = 0;
// La caja lleva SCD40 (composición del arranque). Sin él no se le habla.
bool hay_scd40 = true;
uint8_t scd40_fallos_de_bus = 0;
// Cómo estaban SDA y SCL la última vez que no contestó ninguno (bus.h).
setops::DiagnosticoBus bus;

// Sensor de luz opcional (bh1750.h): solo informa.
setops::SensorBh1750 bh1750;

// Segundo sensor de temperatura y humedad (clima_2.h): solo informa.
setops::SensorClima2 segundo_clima;

// Sondas opcionales de pH y de conductividad del agua (agua.h): solo informan.
const setops::ProtocoloEzo protocolo_agua;
setops::SondaAgua sondas_agua[setops::SONDAS_AGUA] = {
    {setops::MagnitudAgua::Ph, protocolo_agua}, {setops::MagnitudAgua::Ec, protocolo_agua}};

// --- Lo que solo cuenta GET /api/placa: nada de esto decide sobre los actuadores -----
// Direcciones que contestaron en el último escaneo del bus (escanear()).
setops::EscaneoI2c escaneo_i2c;
// Un escaneo normal son unos 25 ms (112 direcciones que no contestan). Si se alarga es
// que el bus está mal: se corta para no retrasar el lazo de control.
const uint32_t ESCANEO_MAXIMO_MS = 250;
// Códigos de Wire.endTransmission(): 0 = contesta, 2 = nadie en esa dirección.
const uint8_t WIRE_CONTESTA = 0;
const uint8_t WIRE_NADIE = 2;
// Números de serie; vacíos mientras no se han leído. El del SHT45 se pide tras una
// lectura válida y el del SCD40 al configurarlo, en reposo (midiendo no lo da). Si el
// sensor deja de contestar se olvidan: puede que al volver sea otro.
std::string sht45_serie;
uint8_t sht45_intentos_serie = 0;
std::string scd40_serie;
const uint8_t INTENTOS_SERIE = 3;

void arrancar_wire() {
  Wire.begin(pin_sda, pin_scl, I2C_FRECUENCIA_HZ);
  Wire.setTimeOut(I2C_TIEMPO_MAXIMO_MS);
}

// Mide SDA y SCL en reposo, con Wire parado: primero con el pull-up interno (si aun así
// lee 0, la línea está sujeta a masa) y después con el pull-down interno (si lee 0, no
// tiene resistencia de subida externa: cable suelto o sensor sin alimentar). Las deja
// como entradas con pull-up. Bloquea 2 ms.
setops::LineasBus medir_lineas() {
  pinMode(pin_sda, INPUT_PULLUP);
  pinMode(pin_scl, INPUT_PULLUP);
  delay(ASIENTO_LINEA_MS);
  const bool sda_con_subida = digitalRead(pin_sda) == HIGH;
  const bool scl_con_subida = digitalRead(pin_scl) == HIGH;
  pinMode(pin_sda, INPUT_PULLDOWN);
  pinMode(pin_scl, INPUT_PULLDOWN);
  delay(ASIENTO_LINEA_MS);
  const bool sda_con_bajada = digitalRead(pin_sda) == HIGH;
  const bool scl_con_bajada = digitalRead(pin_scl) == HIGH;
  pinMode(pin_sda, INPUT_PULLUP);
  pinMode(pin_scl, INPUT_PULLUP);
  setops::LineasBus lineas;
  lineas.sda = setops::clasificar_linea(sda_con_subida, sda_con_bajada);
  lineas.scl = setops::clasificar_linea(scl_con_subida, scl_con_bajada);
  return lineas;
}

// Anota el diagnóstico de las líneas; por el puerto serie solo cuando cambia.
void diagnosticar_bus(uint32_t ahora_s) {
  const setops::LineasBus antes = bus.lineas();
  const setops::LineasBus lineas = medir_lineas();
  bus.medido(lineas, ahora_s);
  if (lineas == antes) return;
  if (lineas.bien()) {
    Serial.println("[sensores] bus I2C: SDA y SCL en reposo están bien");
  } else {
    Serial.printf("[sensores] bus I2C: %s\n",
                  setops::mensaje_bus(lineas, pin_sda, pin_scl).c_str());
  }
}

// Recuperación del bus de la especificación I2C (UM10204, 3.1.16): con SDA suelta, 9
// pulsos de SCL hacen que el esclavo que la sujeta termine su byte y la suelte; después
// una condición de parada deja el bus libre. Antes de volver a arrancar Wire igual que
// al principio se mide cómo han quedado las líneas: si el esclavo soltó SDA, están bien
// y no hay nada que contar; si no, el diagnóstico dice cuál falla y cómo.
void recuperar_bus(uint32_t ahora_s) {
  if (hay_scd40) {
    Serial.println("[sensores] los dos sensores fallan en el bus: se libera el I2C");
  } else {
    Serial.printf("[sensores] el %s falla en el bus: se libera el I2C\n",
                  setops::nombre_modelo_clima(clima.modelo()));
  }
  bus.recuperado();
  Wire.end();
  pinMode(pin_sda, INPUT_PULLUP);
  pinMode(pin_scl, OUTPUT_OPEN_DRAIN);
  digitalWrite(pin_scl, HIGH);
  delayMicroseconds(MEDIO_PULSO_US);
  for (int i = 0; i < 9; i++) {
    digitalWrite(pin_scl, LOW);
    delayMicroseconds(MEDIO_PULSO_US);
    digitalWrite(pin_scl, HIGH);
    delayMicroseconds(MEDIO_PULSO_US);
  }
  // Parada: SDA sube mientras SCL está alta.
  pinMode(pin_sda, OUTPUT_OPEN_DRAIN);
  digitalWrite(pin_sda, LOW);
  delayMicroseconds(MEDIO_PULSO_US);
  digitalWrite(pin_sda, HIGH);
  delayMicroseconds(MEDIO_PULSO_US);
  pinMode(pin_sda, INPUT_PULLUP);
  pinMode(pin_scl, INPUT_PULLUP);
  diagnosticar_bus(ahora_s);
  arrancar_wire();
  sht45_fallos_de_bus = 0;
  scd40_fallos_de_bus = 0;
}

// Cuenta un fallo de bus del sensor y, si los dos llevan el umbral, recupera el bus.
void fallo_de_bus(uint8_t& contador, uint32_t ahora_s) {
  if (contador < 255) contador++;
  if (sht45_fallos_de_bus >= FALLOS_DE_BUS_PARA_RECUPERAR &&
      (!hay_scd40 || scd40_fallos_de_bus >= FALLOS_DE_BUS_PARA_RECUPERAR)) {
    recuperar_bus(ahora_s);
  }
}

bool escribir_byte(uint8_t direccion, uint8_t comando) {
  Wire.beginTransmission(direccion);
  Wire.write(comando);
  return Wire.endTransmission() == 0;
}

bool escribir_comando(uint8_t direccion, uint16_t comando) {
  Wire.beginTransmission(direccion);
  Wire.write(static_cast<uint8_t>(comando >> 8));
  Wire.write(static_cast<uint8_t>(comando & 0xFF));
  return Wire.endTransmission() == 0;
}

bool escribir_trama(uint8_t direccion, const uint8_t* trama, size_t longitud) {
  Wire.beginTransmission(direccion);
  Wire.write(trama, longitud);
  return Wire.endTransmission() == 0;
}

bool leer(uint8_t direccion, uint8_t* destino, uint8_t cuantos) {
  if (Wire.requestFrom(direccion, cuantos) != cuantos) {
    while (Wire.available()) Wire.read();
    return false;
  }
  for (uint8_t i = 0; i < cuantos; i++) destino[i] = static_cast<uint8_t>(Wire.read());
  return true;
}

// El bus de verdad, para el lector del sensor de temperatura y humedad.
class BusWire : public setops::BusI2c {
 public:
  bool escribir(uint8_t direccion, const uint8_t* datos, size_t cuantos) override {
    return escribir_trama(direccion, datos, cuantos);
  }
  bool leer(uint8_t direccion, uint8_t* destino, size_t cuantos) override {
    return bus_sensores::leer(direccion, destino, static_cast<uint8_t>(cuantos));
  }
  void esperar(uint32_t ms) override { delay(ms); }
};
BusWire bus_clima;

const char* nombre_clima() { return setops::nombre_modelo_clima(clima.modelo()); }

// Anota el fallo en el seguimiento del sensor. Solo lo escribe por el puerto serie
// cuando pasa a ser un fallo activo o cambia de código; los sueltos, con su cuenta.
void anotar_fallo(setops::SeguimientoSensor& sensor, const char* nombre, CodigoFallo codigo,
                  uint32_t ahora_s) {
  CodigoFallo anterior = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  bool ya_fallaba = sensor.fallo_activo(ahora_s, anterior, desde);
  sensor.fallo(ahora_s, codigo);
  CodigoFallo ahora = CodigoFallo::Ninguno;
  if (sensor.fallo_activo(ahora_s, ahora, desde)) {
    if (!ya_fallaba || anterior != ahora) {
      Serial.printf("[sensores] %s: %s\n", nombre, setops::texto_codigo(ahora));
    }
  } else {
    Serial.printf("[sensores] %s: %s suelto (%u de %u)\n", nombre, setops::texto_codigo(codigo),
                  sensor.fallos_seguidos(), setops::FALLOS_SEGUIDOS_PARA_CAIDO);
  }
}

// Fallo de comunicación (sin respuesta o CRC): cuenta para el sensor y para el bus.
void anotar_fallo_de_bus(setops::SeguimientoSensor& sensor, const char* nombre,
                         CodigoFallo codigo, uint32_t ahora_s, uint8_t& contador) {
  anotar_fallo(sensor, nombre, codigo, ahora_s);
  fallo_de_bus(contador, ahora_s);
}

// Pide al SHT45 su número de serie, como mucho INTENTOS_SERIE veces. No es una medida:
// si falla no cuenta como fallo del sensor ni del bus. Bloquea unos 10 ms, una vez.
void leer_serie_sht45() {
  if (clima.modelo() != setops::ModeloClima::Sht45) return;
  if (!sht45_serie.empty() || sht45_intentos_serie >= INTENTOS_SERIE) return;
  sht45_intentos_serie++;
  uint8_t trama[6];
  if (!escribir_byte(DIR_SHT45, setops::SHT45_LEER_SERIE)) return;
  delay(10);
  if (!leer(DIR_SHT45, trama, sizeof(trama))) return;
  setops::interpretar_serie_sht45(trama, sht45_serie);
}

void olvidar_serie_sht45() {
  sht45_serie.clear();
  sht45_intentos_serie = 0;
}

// Pide al SCD40 su número de serie. Solo en reposo: lo llama scd40_configurar(). Si falla
// no pasa nada: la serie queda vacía hasta la próxima vez que se arranque la medida.
void leer_serie_scd40() {
  uint8_t trama[9];
  if (!escribir_comando(DIR_SCD40, scd4x::SERIE)) return;
  delay(scd4x::ESPERA_AJUSTE_MS + 1);
  if (!leer(DIR_SCD40, trama, sizeof(trama))) return;
  setops::interpretar_serie_scd40(trama, scd40_serie);
}

// Le pregunta al SCD4x cuál es. Como la serie: solo en reposo, y si no contesta no pasa nada.
void leer_variante_scd40() {
  scd40_variante = setops::VarianteScd4x::Desconocida;
  uint8_t trama[3];
  if (!escribir_comando(DIR_SCD40, scd4x::VARIANTE)) return;
  delay(scd4x::ESPERA_AJUSTE_MS + 1);
  if (!leer(DIR_SCD40, trama, sizeof(trama))) return;
  scd40_variante = setops::interpretar_variante_scd4x(trama);
}

// Con un BME280, la presión real en vez de la que sale de la altitud. Si no la acepta se vuelve
// a intentar con el dato siguiente.
void compensar_presion_scd40() {
  double hpa = 0;
  if (!clima.presion_hpa(hpa) || !scd40_presion.pendiente(hpa)) return;
  uint8_t trama[setops::TRAMA_ESCRITURA_SCD40];
  setops::trama_presion_scd40(hpa, trama);
  if (!escribir_trama(DIR_SCD40, trama, sizeof(trama))) return;
  delay(scd4x::ESPERA_AJUSTE_MS + 1);
  scd40_presion.enviada(hpa);
}

void atender_sht45(uint32_t ahora_ms, uint32_t ahora_s) {
  if (sht45_enfriando) {
    if (ahora_ms - sht45_pulso_ms < ENFRIAMIENTO_MS) return;
    sht45_enfriando = false;
  }
  if (ahora_ms - sht45_ultima_ms < PERIODO_SHT45_MS) return;
  sht45_ultima_ms = ahora_ms;

  setops::LecturaSht45 lectura;
  const CodigoFallo codigo = clima.medir(bus_clima, lectura);
  if (codigo == CodigoFallo::SinRespuesta || codigo == CodigoFallo::Crc) {
    if (codigo == CodigoFallo::SinRespuesta) olvidar_serie_sht45();
    anotar_fallo_de_bus(sht45, nombre_clima(), codigo, ahora_s, sht45_fallos_de_bus);
    return;
  }
  // Ha contestado con una trama íntegra: el bus funciona.
  sht45_fallos_de_bus = 0;
  bus.responde();
  if (codigo != CodigoFallo::Ninguno) {
    anotar_fallo(sht45, nombre_clima(), codigo, ahora_s);
    return;
  }

  if (!saturacion.actualizar(lectura.al_limite, ahora_s)) {
    ultima_sht45 = lectura;
    sht45.lectura_valida(ahora_s);
    leer_serie_sht45();
    return;
  }

  // Lleva un minuto clavado en el 100 %: está mojado y su lectura no vale. Sin calentador interno
  // solo queda esperar a que se seque: se sigue midiendo, y en cuanto baje vuelve a valer.
  anotar_fallo(sht45, nombre_clima(), CodigoFallo::Saturado, ahora_s);
  if (clima.modelo() != setops::ModeloClima::Sht45) return;
  if (!sht45_hubo_pulso || ahora_ms - sht45_pulso_ms >= PAUSA_ENTRE_PULSOS_MS) {
    if (escribir_byte(DIR_SHT45, SHT45_CALENTAR)) {
      sht45_hubo_pulso = true;
      sht45_enfriando = true;
      sht45_pulso_ms = ahora_ms;
    }
  }
}

// Vuelve a pasar por parar, configurar y arrancar. Lo que el sensor tuviera configurado
// se da por perdido: puede haberse reiniciado.
void scd40_reiniciar(uint32_t ahora_ms, uint32_t espera_ms) {
  scd40_estado = EstadoScd40::Parado;
  scd40_siguiente_ms = ahora_ms + espera_ms;
  scd40_fallos_seguidos = 0;
  scd40_config.olvidar();
  scd40_estable.parada();
  scd40_serie.clear();
  scd40_presion.olvidar();
}

// Envía al sensor, en reposo, la altitud y la autocalibración que piden los ajustes.
bool scd40_configurar() {
  const setops::ConfigScd40 config = scd40_config.deseada();
  uint8_t trama[setops::TRAMA_ESCRITURA_SCD40];
  setops::trama_altitud_scd40(config.altitud_m, trama);
  if (!escribir_trama(DIR_SCD40, trama, sizeof(trama))) return false;
  delay(scd4x::ESPERA_AJUSTE_MS + 1);
  setops::trama_autocalibracion_scd40(config.autocalibracion, trama);
  if (!escribir_trama(DIR_SCD40, trama, sizeof(trama))) return false;
  delay(scd4x::ESPERA_AJUSTE_MS + 1);
  scd40_config.aceptada(config);
  Serial.printf("[sensores] SCD40 configurado: altitud %d m, autocalibración %s\n",
                config.altitud_m, config.autocalibracion ? "activa" : "apagada");
  // Ya configurado y todavía en reposo: el único momento en que da su número de serie.
  leer_serie_scd40();
  leer_variante_scd40();
  return true;
}

// Un fallo de lectura del SCD40 que no es del bus (valor fuera de rango).
void scd40_fallo(CodigoFallo codigo, uint32_t ahora_s) {
  anotar_fallo(scd40, "SCD40", codigo, ahora_s);
  scd40_estable.fallo(ahora_s);
}

void scd40_fallo_crc(uint32_t ahora_s) {
  anotar_fallo_de_bus(scd40, "SCD40", CodigoFallo::Crc, ahora_s, scd40_fallos_de_bus);
  scd40_estable.fallo(ahora_s);
}

void scd40_fallo_de_bus(uint32_t ahora_ms, uint32_t ahora_s) {
  anotar_fallo_de_bus(scd40, "SCD40", CodigoFallo::SinRespuesta, ahora_s, scd40_fallos_de_bus);
  scd40_estable.fallo(ahora_s);
  if (++scd40_fallos_seguidos >= SCD40_FALLOS_PARA_REINICIAR) {
    scd40_reiniciar(ahora_ms, SCD40_REINTENTO_MS);
  }
}

void atender_scd40(uint32_t ahora_ms, uint32_t ahora_s) {
  // Resta con signo: aguanta el desbordamiento de millis() a los 49 días.
  if (static_cast<int32_t>(ahora_ms - scd40_siguiente_ms) < 0) return;

  switch (scd40_estado) {
    case EstadoScd40::Parado:
      // Tras un reinicio del ESP32 el sensor puede seguir midiendo y no aceptaría
      // «empezar»: primero se para (tarda 500 ms) y luego se arranca.
      if (!escribir_comando(DIR_SCD40, scd4x::PARAR)) {
        anotar_fallo_de_bus(scd40, "SCD40", CodigoFallo::SinRespuesta, ahora_s,
                            scd40_fallos_de_bus);
        scd40_siguiente_ms = ahora_ms + SCD40_REINTENTO_MS;
        return;
      }
      scd40_estado = EstadoScd40::EsperandoParada;
      scd40_siguiente_ms = ahora_ms + scd4x::ESPERA_PARADA_MS;
      return;

    case EstadoScd40::EsperandoParada:
      // En reposo: es el único momento en que el sensor acepta la configuración.
      if (!scd40_configurar() || !escribir_comando(DIR_SCD40, scd4x::EMPEZAR)) {
        anotar_fallo_de_bus(scd40, "SCD40", CodigoFallo::SinRespuesta, ahora_s,
                            scd40_fallos_de_bus);
        scd40_reiniciar(ahora_ms, SCD40_REINTENTO_MS);
        return;
      }
      compensar_presion_scd40();
      scd40_estado = EstadoScd40::Midiendo;
      scd40_estable.arranca(ahora_s);
      scd40_ultimo_dato_ms = ahora_ms;
      scd40_fallos_seguidos = 0;
      scd40_siguiente_ms = ahora_ms + PERIODO_SCD40_MS;
      return;

    case EstadoScd40::Midiendo:
      if (scd40_config.pendiente()) {
        Serial.println("[sensores] SCD40: ajustes nuevos, se para la medida para aplicarlos");
        scd40_reiniciar(ahora_ms, 0);
        return;
      }
      break;
  }

  scd40_siguiente_ms = ahora_ms + PERIODO_SCD40_MS;

  uint8_t estado[3];
  if (!escribir_comando(DIR_SCD40, scd4x::DATO_LISTO)) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  delay(1);
  if (!leer(DIR_SCD40, estado, sizeof(estado))) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  bool listo = false;
  if (!setops::interpretar_dato_listo_scd40(estado, listo)) return scd40_fallo_crc(ahora_s);
  scd40_fallos_seguidos = 0;
  scd40_fallos_de_bus = 0;
  bus.responde();
  if (!listo) {
    if (ahora_ms - scd40_ultimo_dato_ms >= SCD40_SIN_DATO_MS) {
      Serial.println("[sensores] SCD40: sin datos, se vuelve a arrancar la medida");
      scd40_reiniciar(ahora_ms, 0);
    }
    return;
  }

  uint8_t trama[9];
  if (!escribir_comando(DIR_SCD40, scd4x::LEER)) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  delay(1);
  if (!leer(DIR_SCD40, trama, sizeof(trama))) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  scd40_ultimo_dato_ms = ahora_ms;
  setops::LecturaScd40 lectura;
  CodigoFallo codigo = setops::interpretar_scd40(trama, lectura);
  if (codigo == CodigoFallo::Crc) return scd40_fallo_crc(ahora_s);
  if (codigo != CodigoFallo::Ninguno) return scd40_fallo(codigo, ahora_s);
  ultima_scd40 = lectura;
  scd40.lectura_valida(ahora_s);
  compensar_presion_scd40();
}

// Busca el sensor de luz, le pide una medida o la recoge, según toque. Sus fallos van solo a
// su seguimiento: no pasan por fallo_de_bus(), así que un BH1750 suelto no hace liberar el
// bus ni retrasa a los sensores del lazo.
void atender_bh1750(uint32_t ahora_ms, uint32_t ahora_s) {
  namespace luz = setops::bh1750;
  switch (bh1750.atender(!bus.hay_fallo(), ahora_ms)) {
    case setops::AccionBh1750::Buscar:
      for (uint8_t direccion : {luz::DIRECCION_BAJA, luz::DIRECCION_ALTA}) {
        if (!escribir_byte(direccion, luz::ENCENDER)) continue;
        bh1750.encontrado(direccion, ahora_s);
        Serial.printf("[sensores] BH1750 (luz) encontrado en 0x%02X\n", direccion);
        break;
      }
      break;
    case setops::AccionBh1750::Pedir:
      if (!escribir_byte(bh1750.direccion(), luz::ENCENDER) ||
          !escribir_byte(bh1750.direccion(), luz::MEDIR)) {
        bh1750.sin_respuesta(ahora_s);
      }
      break;
    case setops::AccionBh1750::Leer: {
      uint8_t trama[2];
      if (leer(bh1750.direccion(), trama, sizeof(trama))) {
        bh1750.lectura(trama, ahora_s);
      } else {
        bh1750.sin_respuesta(ahora_s);
      }
      break;
    }
    case setops::AccionBh1750::Nada:
      break;
  }
}

// El segundo de temperatura y humedad mide cuando le toca. Sus fallos van solo a su seguimiento:
// no pasan por fallo_de_bus() ni por bus.responde(), así que ni hace liberar el bus ni tapa un
// fallo de los sensores del lazo. Con el bus diagnosticado como mal no se toca.
void atender_clima_2(uint32_t ahora_ms, uint32_t ahora_s) {
  if (!segundo_clima.instalado()) return;
  const bool estaba_bien = segundo_clima.seguimiento().ok(ahora_s);
  if (!segundo_clima.atender(bus_clima, !bus.hay_fallo(), ahora_ms, ahora_s)) return;
  const bool esta_bien = segundo_clima.seguimiento().ok(ahora_s);
  if (estaba_bien == esta_bien) return;
  Serial.printf("[sensores] Segundo sensor de clima (%s): %s\n",
                setops::nombre_modelo_clima(segundo_clima.modelo()),
                esta_bien ? "da lecturas" : "ha dejado de dar lecturas");
}

}  // namespace

void iniciar(uint32_t ahora_s, int sda, int scl, bool con_scd40, setops::ModeloClima modelo,
             const setops::SegundoClima& segundo) {
  clima = setops::LectorClima(modelo);
  segundo_clima = setops::SensorClima2(segundo, ahora_s);
  hay_scd40 = con_scd40;
  pin_sda = sda;
  pin_scl = scl;
  arrancar_wire();
  sht45 = setops::SeguimientoSensor(ahora_s);
  scd40 = setops::SeguimientoSensor(ahora_s);
  uint32_t ahora_ms = millis();
  sht45_ultima_ms = ahora_ms - PERIODO_SHT45_MS;
  scd40_reiniciar(ahora_ms, 0);
}

void atender(uint32_t ahora_ms, uint32_t ahora_s) {
  atender_sht45(ahora_ms, ahora_s);
  if (hay_scd40) atender_scd40(ahora_ms, ahora_s);
  atender_bh1750(ahora_ms, ahora_s);
  atender_clima_2(ahora_ms, ahora_s);
}

void configurar_scd40(const setops::ConfigScd40& config) { scd40_config.desear(config); }

bool scd40_configurado() { return scd40_config.aplicada(); }

// Recalibración forzada, con los pasos de la hoja de datos (3.8.1): parar la medida,
// esperar, mandar la referencia, esperar y leer la corrección. Bloquea cerca de un
// segundo; el perro guardián da 30.
setops::ResultadoCalibracionCo2 recalibrar_co2(int referencia_ppm, uint32_t ahora_s) {
  setops::ResultadoCalibracionCo2 resultado;
  if (!hay_scd40 || scd40_estado != EstadoScd40::Midiendo || scd40_config.pendiente() ||
      !scd40_estable.preparado(ahora_s) || !scd40.ok(ahora_s)) {
    return resultado;  // NoPreparado: no se ha tocado el sensor
  }

  // Desde aquí el sensor deja de medir y su última lectura es de antes de calibrar: se
  // descarta, y el lazo trata el SCD40 como caído hasta que dé la siguiente.
  scd40.invalidar(ahora_s);
  resultado.estado = setops::EstadoCalibracionCo2::FalloBus;
  uint8_t trama[setops::TRAMA_ESCRITURA_SCD40];
  uint8_t respuesta[3];
  setops::trama_recalibracion_scd40(referencia_ppm, trama);
  if (escribir_comando(DIR_SCD40, scd4x::PARAR)) {
    delay(scd4x::ESPERA_PARADA_MS + SCD40_MARGEN_MS);
    if (escribir_trama(DIR_SCD40, trama, sizeof(trama))) {
      delay(scd4x::ESPERA_RECALIBRACION_MS + SCD40_MARGEN_MS);
      if (leer(DIR_SCD40, respuesta, sizeof(respuesta))) {
        switch (setops::interpretar_recalibracion_scd40(respuesta, resultado.correccion_ppm)) {
          case setops::RespuestaRecalibracion::Aceptada:
            resultado.estado = setops::EstadoCalibracionCo2::Hecha;
            break;
          case setops::RespuestaRecalibracion::Rechazada:
            resultado.estado = setops::EstadoCalibracionCo2::Rechazada;
            break;
          case setops::RespuestaRecalibracion::Crc:
            break;
        }
      }
    }
  }
  Serial.printf("[sensores] SCD40: recalibración con %d ppm: %s (corrección %d ppm)\n",
                referencia_ppm,
                resultado.estado == setops::EstadoCalibracionCo2::Hecha ? "hecha"
                : resultado.estado == setops::EstadoCalibracionCo2::Rechazada ? "rechazada"
                                                                              : "sin respuesta",
                resultado.correccion_ppm);
  // Haya ido bien o mal, el sensor está parado (o no se sabe): se vuelve a configurar y
  // a arrancar por el camino de siempre.
  scd40_reiniciar(millis(), 0);
  return resultado;
}

// Pregunta a cada dirección del bus si hay alguien (una escritura vacía: dirección y
// parada, que no cambia nada en ningún sensor). Con el bus diagnosticado como mal no se
// toca: cada dirección agotaría su tiempo de espera, y ya se sabe que no contesta nadie.
const setops::EscaneoI2c& escanear(uint32_t ahora_s) {
  if (!escaneo_i2c.toca(ahora_s)) return escaneo_i2c;
  escaneo_i2c.empezar(ahora_s);
  if (bus.hay_fallo()) {
    escaneo_i2c.terminar(false);
    return escaneo_i2c;
  }
  const uint32_t inicio_ms = millis();
  bool completo = true;
  for (uint8_t direccion = setops::I2C_PRIMERA_DIRECCION;
       direccion <= setops::I2C_ULTIMA_DIRECCION; direccion++) {
    Wire.beginTransmission(direccion);
    const uint8_t resultado = Wire.endTransmission();
    if (resultado == WIRE_CONTESTA) {
      escaneo_i2c.responde(direccion);
    } else if (resultado != WIRE_NADIE) {
      // Error del bus o tiempo agotado: seguir sería repetirlo en cada dirección.
      completo = false;
      break;
    }
    if (millis() - inicio_ms > ESCANEO_MAXIMO_MS) {
      completo = direccion == setops::I2C_ULTIMA_DIRECCION;
      break;
    }
  }
  escaneo_i2c.terminar(completo);
  return escaneo_i2c;
}

const std::string& serie_sht45() { return sht45_serie; }
const std::string& serie_scd40() { return scd40_serie; }
setops::VarianteScd4x variante_scd4x() { return scd40_variante; }
const setops::LectorClima& lector_clima() { return clima; }

const setops::DiagnosticoBus& diagnostico_bus() { return bus; }
const setops::SensorBh1750& sensor_bh1750() { return bh1750; }
const setops::SensorClima2& sensor_clima_2() { return segundo_clima; }

void atender_agua(bool hay_temperatura, double temperatura_c, uint32_t ahora_ms, uint32_t ahora_s) {
  for (setops::SondaAgua& sonda : sondas_agua) {
    const bool estaba = sonda.instalada();
    sonda.atender(bus_clima, !bus.hay_fallo(), hay_temperatura, temperatura_c, ahora_ms, ahora_s);
    if (!estaba && sonda.instalada()) {
      Serial.printf("[sensores] Sonda del agua (%s) encontrada en 0x%02X\n", sonda.modelo(),
                    sonda.direccion());
    }
  }
}

const setops::SondaAgua& sonda_agua(int indice) { return sondas_agua[indice]; }

bool calibrar_agua(const setops::PeticionCalibracionAgua& peticion, uint32_t ahora_s) {
  return sondas_agua[static_cast<int>(peticion.sonda)].calibrar(peticion, ahora_s);
}

const setops::SeguimientoSensor& seguimiento_sht45() { return sht45; }
const setops::LecturaSht45& lectura_sht45() { return ultima_sht45; }
const setops::SeguimientoSensor& seguimiento_scd40() { return scd40; }
const setops::LecturaScd40& lectura_scd40() { return ultima_scd40; }

}  // namespace bus_sensores
