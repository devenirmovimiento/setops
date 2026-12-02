#include "bus_sensores.h"

#include <Arduino.h>
#include <Wire.h>

#include "config.h"

namespace bus_sensores {

namespace {

using setops::CodigoFallo;

const uint8_t DIR_SHT45 = 0x44;
const uint8_t DIR_SCD40 = 0x62;

// SHT4x: medida de alta repetibilidad (8,3 ms) y pulso del calentador interno
// (110 mW durante 1 s) para secar el sensor cuando se condensa.
const uint8_t SHT45_MEDIR = 0xFD;
const uint8_t SHT45_CALENTAR = 0x2F;

const uint16_t SCD40_PARAR = 0x3F86;
const uint16_t SCD40_EMPEZAR = 0x21B1;
const uint16_t SCD40_DATO_LISTO = 0xE4B8;
const uint16_t SCD40_LEER = 0xEC05;

const uint32_t PERIODO_SHT45_MS = 2000;
// El calentador interno no debe pasar del 10 % del tiempo: un pulso de 1 s por minuto.
const uint32_t PAUSA_ENTRE_PULSOS_MS = 60000;
// Tras un pulso el sensor queda caliente y mide HR de menos: no se lee hasta que enfría.
const uint32_t ENFRIAMIENTO_MS = 20000;

const uint32_t PERIODO_SCD40_MS = 1000;
const uint32_t SCD40_ESPERA_PARADA_MS = 500;
const uint32_t SCD40_REINTENTO_MS = 10000;
// El SCD40 da un dato cada 5 s. Si pasan 20 s sin ninguno es que se reinició y ya no
// está midiendo: hay que volver a arrancarlo.
const uint32_t SCD40_SIN_DATO_MS = 20000;
const uint8_t SCD40_FALLOS_PARA_REINICIAR = 3;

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

bool leer(uint8_t direccion, uint8_t* destino, uint8_t cuantos) {
  if (Wire.requestFrom(direccion, cuantos) != cuantos) {
    while (Wire.available()) Wire.read();
    return false;
  }
  for (uint8_t i = 0; i < cuantos; i++) destino[i] = static_cast<uint8_t>(Wire.read());
  return true;
}

void anotar_fallo(setops::SeguimientoSensor& sensor, const char* nombre, CodigoFallo codigo,
                  uint32_t ahora_s) {
  CodigoFallo anterior = CodigoFallo::Ninguno;
  uint32_t desde = 0;
  bool ya_fallaba = sensor.fallo_activo(ahora_s, anterior, desde);
  sensor.fallo(ahora_s, codigo);
  if (!ya_fallaba || anterior != codigo) {
    Serial.printf("[sensores] %s: %s\n", nombre, setops::texto_codigo(codigo));
  }
}

void atender_sht45(uint32_t ahora_ms, uint32_t ahora_s) {
  if (sht45_enfriando) {
    if (ahora_ms - sht45_pulso_ms < ENFRIAMIENTO_MS) return;
    sht45_enfriando = false;
  }
  if (ahora_ms - sht45_ultima_ms < PERIODO_SHT45_MS) return;
  sht45_ultima_ms = ahora_ms;

  uint8_t trama[6];
  if (!escribir_byte(DIR_SHT45, SHT45_MEDIR)) {
    anotar_fallo(sht45, "SHT45", CodigoFallo::SinRespuesta, ahora_s);
    return;
  }
  delay(10);
  if (!leer(DIR_SHT45, trama, sizeof(trama))) {
    anotar_fallo(sht45, "SHT45", CodigoFallo::SinRespuesta, ahora_s);
    return;
  }
  setops::LecturaSht45 lectura;
  CodigoFallo codigo = setops::interpretar_sht45(trama, lectura);
  if (codigo != CodigoFallo::Ninguno) {
    anotar_fallo(sht45, "SHT45", codigo, ahora_s);
    return;
  }

  if (!saturacion.actualizar(lectura.al_limite, ahora_s)) {
    ultima_sht45 = lectura;
    sht45.lectura_valida(ahora_s);
    return;
  }

  // Lleva un minuto clavado en el 100 %: está mojado y su lectura no vale.
  anotar_fallo(sht45, "SHT45", CodigoFallo::Saturado, ahora_s);
  if (!sht45_hubo_pulso || ahora_ms - sht45_pulso_ms >= PAUSA_ENTRE_PULSOS_MS) {
    if (escribir_byte(DIR_SHT45, SHT45_CALENTAR)) {
      sht45_hubo_pulso = true;
      sht45_enfriando = true;
      sht45_pulso_ms = ahora_ms;
    }
  }
}

void scd40_reiniciar(uint32_t ahora_ms, uint32_t espera_ms) {
  scd40_estado = EstadoScd40::Parado;
  scd40_siguiente_ms = ahora_ms + espera_ms;
  scd40_fallos_seguidos = 0;
}

void scd40_fallo_de_bus(uint32_t ahora_ms, uint32_t ahora_s) {
  anotar_fallo(scd40, "SCD40", CodigoFallo::SinRespuesta, ahora_s);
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
      if (!escribir_comando(DIR_SCD40, SCD40_PARAR)) {
        anotar_fallo(scd40, "SCD40", CodigoFallo::SinRespuesta, ahora_s);
        scd40_siguiente_ms = ahora_ms + SCD40_REINTENTO_MS;
        return;
      }
      scd40_estado = EstadoScd40::EsperandoParada;
      scd40_siguiente_ms = ahora_ms + SCD40_ESPERA_PARADA_MS;
      return;

    case EstadoScd40::EsperandoParada:
      if (!escribir_comando(DIR_SCD40, SCD40_EMPEZAR)) {
        anotar_fallo(scd40, "SCD40", CodigoFallo::SinRespuesta, ahora_s);
        scd40_reiniciar(ahora_ms, SCD40_REINTENTO_MS);
        return;
      }
      scd40_estado = EstadoScd40::Midiendo;
      scd40_ultimo_dato_ms = ahora_ms;
      scd40_fallos_seguidos = 0;
      scd40_siguiente_ms = ahora_ms + PERIODO_SCD40_MS;
      return;

    case EstadoScd40::Midiendo:
      break;
  }

  scd40_siguiente_ms = ahora_ms + PERIODO_SCD40_MS;

  uint8_t estado[3];
  if (!escribir_comando(DIR_SCD40, SCD40_DATO_LISTO)) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  delay(1);
  if (!leer(DIR_SCD40, estado, sizeof(estado))) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  bool listo = false;
  if (!setops::interpretar_dato_listo_scd40(estado, listo)) {
    anotar_fallo(scd40, "SCD40", CodigoFallo::Crc, ahora_s);
    return;
  }
  scd40_fallos_seguidos = 0;
  if (!listo) {
    if (ahora_ms - scd40_ultimo_dato_ms >= SCD40_SIN_DATO_MS) {
      Serial.println("[sensores] SCD40: sin datos, se vuelve a arrancar la medida");
      scd40_reiniciar(ahora_ms, 0);
    }
    return;
  }

  uint8_t trama[9];
  if (!escribir_comando(DIR_SCD40, SCD40_LEER)) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  delay(1);
  if (!leer(DIR_SCD40, trama, sizeof(trama))) return scd40_fallo_de_bus(ahora_ms, ahora_s);
  scd40_ultimo_dato_ms = ahora_ms;
  setops::LecturaScd40 lectura;
  CodigoFallo codigo = setops::interpretar_scd40(trama, lectura);
  if (codigo != CodigoFallo::Ninguno) {
    anotar_fallo(scd40, "SCD40", codigo, ahora_s);
    return;
  }
  ultima_scd40 = lectura;
  scd40.lectura_valida(ahora_s);
}

}  // namespace

void iniciar(uint32_t ahora_s) {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, 100000);
  Wire.setTimeOut(50);
  sht45 = setops::SeguimientoSensor(ahora_s);
  scd40 = setops::SeguimientoSensor(ahora_s);
  uint32_t ahora_ms = millis();
  sht45_ultima_ms = ahora_ms - PERIODO_SHT45_MS;
  scd40_reiniciar(ahora_ms, 0);
}

void atender(uint32_t ahora_ms, uint32_t ahora_s) {
  atender_sht45(ahora_ms, ahora_s);
  atender_scd40(ahora_ms, ahora_s);
}

const setops::SeguimientoSensor& seguimiento_sht45() { return sht45; }
const setops::LecturaSht45& lectura_sht45() { return ultima_sht45; }
const setops::SeguimientoSensor& seguimiento_scd40() { return scd40; }
const setops::LecturaScd40& lectura_scd40() { return ultima_scd40; }

}  // namespace bus_sensores
